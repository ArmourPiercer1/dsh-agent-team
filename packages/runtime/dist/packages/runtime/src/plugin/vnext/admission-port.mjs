/**
 * admission-port.mjs — puts the admission point on the host's tool dispatch, for one agent.
 *
 * The host runs, in this order: every `tools/pre-execute` waterfall listener, then every registered
 * guard, then the body. The two stages can do different things and BOTH are needed:
 *
 * - a **guard** returns a denial reason or nothing. It has no "allow", so nothing downstream can
 *   turn a refusal back into permission. That is where enforcement lives.
 * - a **pre-execute listener** can return `{kind: 'ask'}`, which the host turns into an approval
 *   request. A guard cannot ask, which is why the decision is split across the two stages.
 *
 * THE ASK PATH (B stage). An `ask` is only a decision if somebody RECORDS it. The pre-execute stage
 * therefore turns the lane's ask into a durable Control request (the team's ONE approval authority),
 * waits for the durable decision through the EXISTING `ControlService.awaitControlDecision` bridge,
 * and only then mints the one-shot grant the guard spends immediately before the body. Every way that
 * can fail — no binder, no approval authority, a denied decision, a stale (expired) decision, an
 * abandoned wait, a fault — is a REFUSAL with its own code, recorded as the decision that was
 * ENFORCED. The port never turns "nobody answered" into "allowed".
 *
 * The one-shot grant connects the two stages: minted at pre-execute after the approval, spent at the
 * guard exactly once, immediately before the body. A grant that cannot be spent is a refusal never
 * an allow, and the grant is bound to the policy generation the approval named — so a recompiled
 * policy between the approval and the body refuses at the spend (the post-approval recheck).
 *
 * WHAT EVERY DECISION WRITES. One record per call, including allows - after an incident the
 * question is which locator an agent tried under which policy generation, and an allow is as much
 * part of that record as a refusal. The sink is injected so the same port can write to the durable
 * ledger, to a fixture, or to both.
 *
 * R158-D2 — THE APPROVAL IS VISIBLE TO THE CALLER. Measured in rounds 154-157: an approved ask makes
 * the CALL WAIT and then run, so the Worker's tool result was the ordinary output with no trace of
 * the approval it took to get there. The Worker then reported "no control request" about a call the
 * team had in fact approved — the model could not see the authority under which it ran. This port
 * therefore carries the durable decision's own evidence (requestId, decider, decided time, decision
 * sequence) into the `tools/execute` stage and appends ONE text block to the result of that call
 * only. It is evidence, not authority: the block grants nothing, is written after the body, and a
 * call that ran under a lane allow gets no block at all.
 *
 * @module packages/runtime/src/plugin/vnext/admission-port
 */

import { createInvocationBinder } from '../../../member-io-policy/src/invocation.js'
import { bindToolExecution, runWithToolExecution } from '../../../team-services/src/tool-execution.js'
import { admit, invocationFactsOf, TOOL_AXES } from './admission.js'
// Issue #869: the ONE canonical test for a mounted MCP tool's model-visible name
// (`mcp__<serverName>__<rawName>`). The execution-stage classifier below is scoped to that face only.
import { isMcpPublicToolName } from './tool-surface.mjs'
// R847 (issue #847): the NON-AUTHORITATIVE human-readable intent projection. It is written into the
// durable row's `reviewPayload.intent` so the reviewer can read the real command/file size instead of
// only the fingerprint it is asked to allow. Authorization never reads it.
import { buildHumanIntent } from '../../../operation-permission/index.js'
// R3 (owner ruling 20261124-0151 §2): the execution-scoped ApprovedAskReceipt. The centre MINTS it
// after the one-shot grant is consumed and delivers it to the tool body through its own
// `tools/execute` listener; the confined Provider is the only reader. This is a NEW authorization
// carrier, not the attribution-only guard-observability store.
import {
  closeApprovedAskReceipt,
  mintApprovedAskReceipt,
  prepareApprovedFsOperation,
  APPROVED_ASK_PROCESS_TOOL_SHAPES,
  prepareApprovedProcessOperation,
  registerPendingApprovedAskReceipt,
  runWithApprovedAskExecutionScope,
  runWithoutApprovedAskExecutionScope,
  takePendingApprovedAskReceipt,
} from '../../../member-io-policy/src/approved-ask-receipt.js'

export class AdmissionPortError extends TypeError {
  constructor (code, message) {
    super(`admission-port: ${message}`)
    this.name = 'AdmissionPortError'
    this.code = code
  }
}

/** Every Control correlation this port raises starts here: one call, one approval, no reuse. */
export const ADMISSION_CONTROL_CORRELATION_PREFIX = 'admission'

/**
 * STOP PRIORITY (B stage). The refusal code of a call that a Stop/abort cancelled before its body.
 *
 * It is deliberately its own code, not `LANE_DENY`, not `ADMISSION_APPROVAL_EXPIRED` and not a fault:
 * a Stop is an operator's decision, and an operator's decision that is reported as a lane rule, an
 * expiry or a crash is unreviewable. A Stop is checked BEFORE the lane and before any approval is
 * requested, so nothing it interrupted can be re-read as permission afterwards.
 */
export const ADMISSION_STOPPED = 'ADMISSION_STOPPED'

/**
 * LIFECYCLE CLOSE (B stage). The refusal code of a call that reached a centre/member which has been
 * CLOSED. It is its own code so that "this member no longer exists" can never be counted as a lane
 * denial, and so a closed member is never judged against a binding it no longer has.
 */
export const ADMISSION_MEMBER_CLOSED = 'ADMISSION_MEMBER_CLOSED'

/**
 * R1 (owner ruling, review `20261124-0151` §1). The refusal code of an ask that QUALIFIED for
 * Alpha.6 review but whose case leg could not be opened by the ONE leg writer. It is its own code
 * because "the case could not be recorded" is not the ask being denied, not a lane rule and not a
 * fault of the approval wait: an ask that qualified may neither be downgraded to a case-less Leader
 * row (that would silently change its route) nor be given a defaulted identity.
 */
export const ADMISSION_ALPHA6_CASE_LEG_REFUSED = 'ADMISSION_ALPHA6_CASE_LEG_REFUSED'

/**
 * R158-D2: the model-visible line a caller reads after a call that ran under a durable approval.
 *
 * It states ONLY durable facts (request id, decider, decided time, decision sequence) and the
 * one-shot nature of the approval. It never claims the call succeeded: the body's own output says
 * that, and an approved call can still fail.
 * @param {object} notice - the evidence carried from the decision row.
 * @returns {string} the note text.
 */
function approvalNoteText (notice) {
  const tool = typeof notice.toolName === 'string' && notice.toolName !== '' ? `'${notice.toolName}'` : 'This call'
  const at = typeof notice.decidedAt === 'string' && notice.decidedAt !== '' ? ` at ${notice.decidedAt}` : ''
  const sequence = Number.isInteger(notice.decisionSequence) ? ` (decisionSequence ${notice.decisionSequence})` : ''
  return `[team-approval] ${tool} ran under the durable control approval ${String(notice.requestId)}: allowed by ${String(notice.decider)}${at}${sequence}. The approval was ONE-SHOT and is already consumed by this call; it authorizes nothing further and no other call.`
}

/**
 * R158-D2: append the approval note to one call's result, preserving everything else.
 *
 * The note is a separate `text` content block, so the tool's own output stays byte-identical and a
 * reader can drop it mechanically. Total by construction: a malformed result is returned untouched.
 * @param {object} result - the host's `ToolExecutionResult` for the body that just ran.
 * @param {object} notice - the approval evidence for THIS dispatch.
 * @returns {object} the result carrying one extra text block.
 */
function withApprovalNote (result, notice) {
  // Only a result this centre UNDERSTANDS is amended. A body that answered some other shape (a test
  // double, a future contract) is returned untouched rather than given an invented envelope.
  if (result === undefined || result === null || typeof result !== 'object') return result
  if (!Array.isArray(result.content)) return result
  return { ...result, content: [...result.content, { type: 'text', text: approvalNoteText(notice) }] }
}

/**
 * Issue #869: the stable, member-branchable code carried by a CLASSIFIED MCP result failure.
 *
 * It is text, not a new wire field and not a durable fact: the member is a model, and the only channel
 * this seam owns is the tool result it returns. The code names the CAUSE (the V8 single-string limit)
 * so a member can branch without parsing a V8 message that varies by wording.
 */
const MCP_RESULT_EXCEEDS_V8_STRING_LIMIT = 'MCP_RESULT_EXCEEDS_V8_STRING_LIMIT'

/**
 * Issue #869: turn ONE MCP tool-body rejection into a structured, member-readable tool error.
 *
 * WHAT IT IS. A narrow classifier for the measured failure mode: a mounted MCP tool's result is
 * materialised by the third-party `@modelcontextprotocol/client` SDK, and a result large enough that
 * V8 cannot build one string rejects with `RangeError: Cannot create a string longer than
 * 0x1fffffe8 characters` (0x1fffffe8 = 536,870,888 = V8 `MAX_STRING_LENGTH`, i.e. > 512 MiB). The
 * host's own generic handler would render only `Error: <message>` — no `ok` field, no code — so the
 * member cannot tell a size failure from a transport fault. This converts that ONE case into the
 * ordinary tool-error result shape the pipeline already understands.
 *
 * WHAT IT IS NOT. Not a size cap: there is no bound to plumb from this seam (the row config has no
 * incoming-size field, and the SDK's `fetch`/`maxBufferSize` hooks are not passed by the upstream
 * transport), so the allocation and the wait still happen — this only gives the failure a readable,
 * stable face. Not argument rewriting, not a new field, not a durable fact.
 *
 * MATCHING IS DELIBERATELY CONSERVATIVE, AND BRITTLE BY CONSTRUCTION: the message strings are V8
 * internals, not a public contract. Both are matched because they are the same underlying limit
 * (`MAX_STRING_LENGTH`) reported by different V8 paths. The tool name must be a WELL-FORMED public
 * MCP name (`mcp__<serverName>__<rawName>`, the namespace the MCP mount produces); a non-MCP tool, or
 * a malformed name, never matches. A V8 wording change degrades SAFELY: the check returns
 * `undefined`, the catch arm rethrows the original error by identity, and behaviour is exactly the
 * pre-#869 one.
 *
 * @param {unknown} error - the value the tool body rejected with.
 * @param {unknown} toolName - the execution's model-visible tool name (`exec.name`).
 * @returns {object|undefined} the structured tool-error result, or `undefined` when not classified.
 */
function mcpStringLimitErrorResultOf (error, toolName) {
  if (!isMcpPublicToolName(toolName)) return undefined
  const namedRangeError = error instanceof RangeError
    || (typeof error === 'object' && error !== null && error.name === 'RangeError')
  if (!namedRangeError) return undefined
  const message = typeof error === 'object' && error !== null && typeof error.message === 'string'
    ? error.message
    : ''
  if (!message.includes('Cannot create a string longer than') && !message.includes('Invalid string length')) {
    return undefined
  }
  return {
    isError: true,
    content: [{
      type: 'text',
      text: `[${MCP_RESULT_EXCEEDS_V8_STRING_LIMIT}] the MCP tool ${JSON.stringify(String(toolName))} returned a result that exceeded the V8 single-string limit (0x1fffffe8 characters = 536,870,888 = V8's MAX_STRING_LENGTH, i.e. the 512 MiB single-string limit), so the result could not be materialized. The true byte count is UNKNOWN: the response body was never fully read, so the result is >= 512 MiB. Retry with a smaller page - use the tool's own pagination or its "encoding":"summary" option (or an equivalent size-limiting option) instead of requesting the whole result.`,
    }],
  }
}

/**
 * R158-D2: the durable decider, rendered for a model-visible line.
 *
 * Pure presentation over the Control plane's OWN decider ref (`ControlCallerRef`), so the Worker can
 * name who signed the call without guessing and without reading the ledger page. Nothing here
 * authorizes anything.
 * @param {object|undefined} decider - the durable `ControlDecisionRecord.decider`.
 * @returns {string} the decider label.
 */
function deciderLabelOf (decider) {
  if (decider === undefined || decider === null) return 'an unrecorded principal'
  if (decider.kind === 'instance') return `${String(decider.instanceId)} (role ${String(decider.role)})`
  if (decider.kind === 'human') return `human:${String(decider.humanId)}`
  return String(decider.kind)
}

/**
 * The PRODUCT's approval authority, over the durable Control plane.
 *
 * WHAT IT IS: the adapter that turns ONE lane `ask` into a durable Control request, waits for the
 * durable decision through the EXISTING bridge (`ControlService.awaitControlDecision`), and reports
 * that decision to the admission point. It decides NOTHING and owns no state: the request row, the
 * decision row and the abandonment fact are the ControlService's append-only TeamDomain facts.
 *
 * WHAT IT IS NOT: not a second wait bridge (there is exactly one, `awaitControlDecision`), not a
 * grant ledger (the `member-io-policy` invocation binder is), and not a fallback. A Control service
 * that is absent, a request that cannot be written, or a service fault is a REFUSAL with its own
 * code — never "no opinion", and never an allow.
 *
 * THE REQUEST is `executionCoupling: 'inline'`: the request and its wait ARE the invocation's own
 * continuation (the coupling the Control plane already defines for request → wait → decision), so
 * the durable allow is not a reusable guard token and the exactly-once law is the one-shot grant.
 * The correlation is derived from the callId, which the centre has already refused to replay.
 *
 * @param {object} input
 * @param {() => object|undefined} input.controlOf - the LAZY ControlService accessor (the product's
 *   shared `controlServiceRef`); read per request, never captured at install time.
 * @param {(binding: object) => string} [input.rootSessionIdOf] - the owning TeamSession root for one
 *   binding; defaults to the binding's `owner` (the team root the centre was installed for).
 * @param {'leader-approval'|'user-approval'} [input.kind] - the Control request kind. The centre is
 *   installed on MEMBERS only, so the default is the Leader's approval.
 * @param {string} [input.actionName] - the Control action the approval covers.
 * @param {(record: object) => (void|Promise<void>)} [input.onRequested] - observation hook invoked
 *   with the durable request row BEFORE the wait begins (the row exists at this point). A throw is a
 *   refusal, not a warning: an approval nobody could observe is not one this port will spend.
 * @param {() => ({caseFor: (input: object) => Promise<object>}|undefined)} [input.alpha6CaseOf] - R1
 *   (owner ruling, review `20261124-0151` §1): the Alpha.6 CASE PRODUCER, read LAZILY per request.
 *   When it is wired AND the ask qualifies under the closed rule, this port opens the durable
 *   case/leg through the EXISTING `ControlService.requestApprovalLeg` instead of a case-less
 *   `requestControl` row — that is the only difference, and it is what lets the existing router pick
 *   the Officer. Absent = the pre-round behaviour, byte for byte. A `plain` verdict keeps the lawful
 *   Leader/Human path; a `refused` verdict is a TYPED REFUSAL of an ask that HAD qualified (the
 *   producer never defaults a missing identity member to make a case).
 * @returns {{request: (input: object) => Promise<object>}} the approval port.
 */
export function createControlApprovalPort ({
  controlOf,
  rootSessionIdOf,
  kind = 'leader-approval',
  actionName = 'admission-ask',
  onRequested,
  alpha6CaseOf,
} = {}) {
  if (typeof controlOf !== 'function') {
    throw new AdmissionPortError('CONTROL_ACCESSOR_MISSING', 'the approval port needs a lazy control accessor; capturing the service at install time would freeze a reference the product fills later')
  }
  const rootOf = typeof rootSessionIdOf === 'function' ? rootSessionIdOf : (binding) => binding?.owner

  return Object.freeze({
    /**
     * Ask the Control plane for one call and wait for its durable decision.
     *
     * @param {object} input
     * @param {object} input.binding - the binding that raised the ask.
     * @param {string} input.callId - the host call id (the correlation's basis).
     * @param {string} input.toolName - the tool the ask covers.
     * @param {string} [input.laneReason] - the lane's own reason, carried as the request summary.
     * @param {unknown} [input.arguments] - the call's own parsed arguments (the trusted basis of the
     *   canonical operation identity when an Alpha.6 case producer is wired; unused otherwise).
     * @param {AbortSignal} [input.signal] - the CALL's own abort signal (the host's `exec.signal`).
     *   It is forwarded to the ONE wait bridge (`awaitControlDecision`), whose coupling-aware cascade
     *   durably ABANDONS an inline pending request and rejects typed when the signal aborts. That is
     *   what makes a Stop beat a pending ask: the durable close fact is terminal, so a decision that
     *   arrives afterwards can never become an allow (ADM-57).
     * @returns {Promise<{ok: true, approval: {approvalId: string, policyRevision: string}} |
     *   {ok: false, code: string, reason: string}>}
     */
    async request ({ binding, callId, toolName, laneReason, arguments: callArguments, signal } = {}) {
      const service = controlOf()
      if (
        service === undefined || service === null ||
        typeof service.requestControl !== 'function' ||
        typeof service.awaitControlDecision !== 'function'
      ) {
        return {
          ok: false,
          code: 'ADMISSION_APPROVAL_UNAVAILABLE',
          reason: 'no durable ControlService is available on this row; an approval nobody can record is not one this centre will spend',
        }
      }
      const rootSessionId = rootOf(binding)
      const instanceId = binding?.agentId
      if (typeof rootSessionId !== 'string' || rootSessionId === '') {
        return {
          ok: false,
          code: 'ADMISSION_APPROVAL_UNBOUND',
          reason: 'the binding names no owning TeamSession root; a request nobody could address is not an approval',
        }
      }
      if (typeof instanceId !== 'string' || instanceId === '') {
        return {
          ok: false,
          code: 'ADMISSION_APPROVAL_UNBOUND',
          reason: 'the binding names no member instance; a request no reviewer could attribute is not an approval',
        }
      }
      const correlation = `${ADMISSION_CONTROL_CORRELATION_PREFIX}:${String(callId)}`
      const summary = `admission ask: ${String(toolName)}${typeof laneReason === 'string' && laneReason !== '' ? ` (${laneReason})` : ''}`
      // R847 (issue #847): the display copy BOTH paths store (the case path's producer builds its own
      // with the canonical resource key/workdir; this one is for the plain `requestControl` path,
      // which previously carried no reviewPayload at all). Non-authoritative: the lane/lane-scope
      // matching above is already decided, and the durable row's fingerprint stays the authority.
      // `buildHumanIntent` is total — an unsupported tool answers `undefined` and the plain row then
      // stays byte-identical to today.
      const intent = buildHumanIntent({ toolName, arguments: callArguments })
      // R1 — THE CASE, WHEN THE ASK QUALIFIES. One producer, read lazily: an unwired row, an ask that
      // does not qualify, or an Alpha.6-disabled row all answer `plain` and fall through to the
      // UNCHANGED `requestControl` path below. A `refused` verdict is a typed refusal: an ask that had
      // qualified may not be downgraded to a case-less Leader row (that would be the silent route
      // change the ruling forbids), and it may not be given a defaulted identity either.
      let caseLeg
      if (typeof alpha6CaseOf === 'function') {
        const producer = alpha6CaseOf()
        if (producer !== undefined && producer !== null && typeof producer.caseFor === 'function') {
          let verdict
          try {
            verdict = await producer.caseFor({
              binding,
              callId,
              toolName,
              arguments: callArguments,
              correlation,
              actionName,
              summary,
            })
          } catch (error) {
            return {
              ok: false,
              code: 'ADMISSION_APPROVAL_REQUEST_FAULT',
              reason: `the Alpha.6 case producer faulted for ${JSON.stringify(String(callId))} (${String(error?.message ?? error)}); a fault is a refusal, never a case-less downgrade`,
            }
          }
          if (verdict !== undefined && verdict !== null && verdict.kind === 'refused') {
            return { ok: false, code: String(verdict.code), reason: String(verdict.reason) }
          }
          if (verdict !== undefined && verdict !== null && verdict.kind === 'case') caseLeg = verdict.leg
        }
      }
      let record
      if (caseLeg !== undefined) {
        // THE EXISTING LEG WRITER (`ControlService.requestApprovalLeg`, control/service.ts). It is the
        // ONLY case producer the product has: this call adds no writer, no second authority and no new
        // axis — it hands the ONE writer a frozen identity another reviewer can inspect.
        if (typeof service.requestApprovalLeg !== 'function') {
          return {
            ok: false,
            code: ADMISSION_ALPHA6_CASE_LEG_REFUSED,
            reason: 'this ControlService exposes no requestApprovalLeg; an ask that qualified for Alpha.6 review cannot be recorded as a case-less row either',
          }
        }
        let outcome
        try {
          outcome = await service.requestApprovalLeg({
            rootSessionId,
            caller: { kind: 'instance', instanceId },
            ...caseLeg,
          })
        } catch (error) {
          return {
            ok: false,
            code: ADMISSION_ALPHA6_CASE_LEG_REFUSED,
            reason: `the Alpha.6 case leg could not be written (${String(error?.message ?? error)}); a case whose first leg is unreadable is refused`,
          }
        }
        if (outcome === undefined || outcome === null || outcome.kind !== 'leg' || outcome.leg === undefined || outcome.leg === null) {
          return {
            ok: false,
            code: ADMISSION_ALPHA6_CASE_LEG_REFUSED,
            reason: `the case leg writer answered ${JSON.stringify(outcome?.kind ?? null)} instead of a leg; an approval case nobody can address is refused`,
          }
        }
        record = outcome.leg
      } else {
        try {
          record = await service.requestControl({
            rootSessionId,
            caller: { kind: 'instance', instanceId },
            kind,
            targetInstanceId: instanceId,
            actionName,
            ...(typeof toolName === 'string' && toolName !== '' ? { toolName } : {}),
            correlation,
            executionCoupling: 'inline',
            summary,
            // R847: the display copy, additive and optional. A payload with no
            // `schema` is never mistaken for a PA operation manifest, so the strict
            // manifest validator and the digest law are untouched.
            ...(intent === undefined ? {} : { reviewPayload: { intent } }),
          })
        } catch (error) {
          return {
            ok: false,
            code: 'ADMISSION_APPROVAL_REQUEST_FAULT',
            reason: `the durable control request could not be written (${String(error?.message ?? error)}); a call whose approval cannot be recorded is refused`,
          }
        }
      }
      if (typeof onRequested === 'function') {
        try {
          await onRequested(record)
        } catch (error) {
          return {
            ok: false,
            code: 'ADMISSION_APPROVAL_REQUEST_FAULT',
            reason: `the durable control request could not be observed (${String(error?.message ?? error)}); the call is refused rather than approved unseen`,
          }
        }
      }
      let decision
      try {
        decision = await service.awaitControlDecision({
          rootSessionId,
          requestId: record.requestId,
          // The call's own abort signal, so a Stop closes the request on the product's own terms
          // instead of leaving a durable inline request parked for a decision nobody is waiting for.
          ...(signal === undefined ? {} : { signal }),
        })
      } catch (error) {
        const code = typeof error?.code === 'string' ? error.code : ''
        if (code === 'CONTROL_WAIT_ABORTED') {
          return { ok: false, code: 'ADMISSION_APPROVAL_WAIT_ABORTED', reason: `the approval wait was aborted (${String(error?.message ?? error)}); the inline request is durably closed and this call cannot execute` }
        }
        if (code === 'CONTROL_REQUEST_ABANDONED') {
          return { ok: false, code: 'ADMISSION_APPROVAL_ABANDONED', reason: `the approval request was durably abandoned (${String(error?.message ?? error)}); an abandoned request can never become an allow` }
        }
        return { ok: false, code: 'ADMISSION_APPROVAL_WAIT_FAULT', reason: `the durable decision could not be awaited (${String(error?.message ?? error)}); a fault is a refusal` }
      }
      const value = decision?.decision
      if (value === 'allow') {
        return {
          ok: true,
          approval: {
            approvalId: String(record.requestId),
            // The generation the REVIEWER approved. The grant is bound to it, so a policy recompiled
            // between this line and the body refuses at the spend instead of running under an
            // authority that no longer holds.
            policyRevision: String(binding?.policyGeneration ?? ''),
          },
          // R158-D2: the decision row's OWN evidence, carried so the caller can be told which
          // approval authorized its call. Not authority: the grant is the authority, and this block
          // is what a model reads after the fact.
          notice: {
            requestId: String(record.requestId),
            decider: deciderLabelOf(decision?.decider),
            decidedAt: typeof decision?.createdAt === 'string' ? decision.createdAt : '',
            decisionSequence: Number.isInteger(decision?.decisionSequence) ? decision.decisionSequence : null,
            actionName: String(actionName),
            toolName: typeof toolName === 'string' ? toolName : '',
          },
        }
      }
      if (value === 'deny') {
        return { ok: false, code: 'ADMISSION_APPROVAL_DENIED', reason: `the durable control decision for ${JSON.stringify(String(record.requestId))} is deny; the call is refused` }
      }
      if (value === 'stale-denied') {
        return { ok: false, code: 'ADMISSION_APPROVAL_EXPIRED', reason: `the durable control decision for ${JSON.stringify(String(record.requestId))} is stale-denied; an expired approval authorizes nothing` }
      }
      return { ok: false, code: 'ADMISSION_APPROVAL_UNRECOGNIZED', reason: `the durable control decision ${JSON.stringify(value)} is outside the closed decision vocabulary; an unreadable answer is a refusal` }
    },
  })
}

/**
 * Install the admission point on `ctx` (the agent's own context, so the host layers both stages by
 * `exec.agent`).
 *
 * @param {object} input
 * @param {object} input.ctx - the agent-scoped Cordis context that owns `tools`.
 * @param {(exec: object) => object|undefined} input.resolveBinding - maps one execution to the
 *   binding that governs it, or `undefined` when the centre has no authority for it.
 * @param {(facts: object) => void} input.record - the fact sink. Called for EVERY decision.
 * @param {() => string} [input.callIdOf] - optional override; defaults to the host's `exec.callId`.
 * @param {(callId: string) => boolean} [input.isReplay] - true when the durable ledger already holds
 *   an admission record for this callId. A replay is refused before `admit`, because admitting it
 *   again would mean the same identity governed twice.
 * @param {(input: {callId: string, toolName: string, reason: string}) => void} [input.recordReplay]
 *   - where the replay refusal itself is recorded; it must outlive the process that observed it.
 * @param {object} [input.settlement] - the settlement writer (`settlement-port`). Optional, because a
 *   port may be installed in a diagnostic context; when present the three transitions follow the
 *   decision, and a fault is reported rather than turning a decision into a different one.
 * @param {(facts: object) => 'deny' | 'no-opinion' | undefined} [input.overlayDecision] - the durable
 *   permission-plane restriction, consulted per call beside the lane verdict (E3, round 38). Absent means
 *   "no overlay wired", which is recorded as such rather than presented as an allow. `no-opinion` means
 *   the overlay's closed vocabulary cannot express this call's face (shape B): it neither denies nor
 *   faults, and the lane's verdict stands. The distinction is recorded as the fact's `overlayOutcome`.
 * @param {{binder: object, memberOf: (binding: object) => object}} [input.grants] - the product's
 *   one-shot grant binder (`member-io-policy`) and the projection from a binding to the trusted
 *   member identity. Without it an ask stays refused: an approval nobody can spend is not one.
 * @param {{request: (input: object) => Promise<object>}} [input.approvals] - the durable approval
 *   authority (`createControlApprovalPort`). REQUIRED for an ask whenever `grants` is wired: a grant
 *   minted without a recorded approval would be an approval nobody gave.
 * @param {object} [input.closedBinding] - the binding a CLOSED centre still names in its refusal fact.
 *   A closed member has no live binding by definition; the fact still has to say WHICH member refused,
 *   so the install-time binding is kept for that purpose only (it is never used to decide).
 * @returns {(() => void) & {close: () => void}} the disposer. Calling it REMOVES the point (rollback).
 *   `dispose.close()` CLOSES it instead: the point stops deciding for the live member, keeps a
 *   refusal tombstone (`ADMISSION_MEMBER_CLOSED`) for every later call, and keeps observing so an
 *   in-flight call still settles. See the lifecycle arm (ADM-59).
 */
export function installAdmissionPoint ({ ctx, resolveBinding, record, callIdOf, isReplay, recordReplay, grants, approvals, settlement, overlayDecision, onFault, closedBinding, executionIdOf }) {
  if (ctx === undefined || ctx === null) throw new AdmissionPortError('CTX_MISSING', 'no agent context to install on')
  const tools = typeof ctx.get === 'function' ? ctx.get('tools') : undefined
  if (tools === undefined || tools === null || typeof tools.guard !== 'function') {
    throw new AdmissionPortError('TOOLS_UNAVAILABLE', 'the agent context has no tools service with guard(); installing an admission point without one would enforce nothing while looking installed')
  }
  if (typeof resolveBinding !== 'function') throw new AdmissionPortError('RESOLVER_MISSING', 'resolveBinding must be a function: a static binding cannot answer for a resumed or re-bound agent')
  if (typeof record !== 'function') throw new AdmissionPortError('RECORD_MISSING', 'record must be a function: a decision without a fact is unreviewable')

  /**
   * callId -> {preExecute, guard, capability?}. MEASURED: the host consults a guard more than once
   * per execution, so the verdict is decided once and memoized - consulting twice must not append a
   * second authority record, nor change the decision between the consultations.
   */
  const decided = new Map()
  const invocationBinder = grants?.binder ?? createInvocationBinder()
  /** callId -> the in-flight ask (pre-execute is async; the memo is not written until it settles). */
  const pending = new Map()

  /**
   * LIFE, THEN CLOSE. `closed` is the port's terminal lifecycle state: once it is true no call is
   * admitted, and every call that still reaches the point is refused with `ADMISSION_MEMBER_CLOSED`.
   * `closeController` is the port's OWN abort signal, combined with the call's for the approval wait,
   * so a close also ends a pending ask instead of parking it.
   */
  let closed = false
  let closeSignalled = false
  /** Every receipt THIS port minted; a close retires all of them, not just pending ones. */
  const issuedReceipts = new Set()
  /**
   * R158-D2: execution object -> the durable approval evidence for THIS dispatch, written at the
   * grant spend and consumed by the `tools/execute` stage exactly once. Keyed by the HOST EXECUTION
   * OBJECT (never the callId string), so a second execution carrying the same callId finds nothing.
   */
  const approvalNotices = new WeakMap()
  /**
   * RETIRED is the removal state (teardown/rollback). It answers NOTHING — not even a refusal — which
   * is what "the point no longer exists" means (ADM-28 pins it: after a removal no point answers).
   * CLOSED is the lifecycle state (a retired MEMBER, not a retired point): it refuses, and records.
   */
  let retired = false
  const closeController = new AbortController()

  const callIdOfExec = (exec) => (typeof callIdOf === 'function' ? callIdOf(exec) : exec.callId)

  /**
   * The call's own abort signal, if the host gave one. A Stop is the HOST's signal — the same one the
   * execution fact already reads (`execution-facts.mjs`) — so there is no second stop mechanism here.
   */
  const ownSignalOf = (exec) => {
    const own = exec?.signal
    return own !== undefined && own !== null && typeof own.aborted === 'boolean' ? own : undefined
  }

  /** A Stop that has ALREADY landed. Checked before the lane and before any approval. */
  const stoppedOf = (exec) => ownSignalOf(exec)?.aborted === true

  /**
   * The signal handed to the ONE wait bridge: the call's own, the port's close, or both. `AbortSignal.any`
   * is a signal combiner, NOT a second wait bridge — the bridge is still `awaitControlDecision`, and its
   * own coupling-aware cascade decides what an abort means for the durable request.
   */
  const waitSignalOf = (exec) => {
    const own = ownSignalOf(exec)
    if (own === undefined) return closeController.signal
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
      return AbortSignal.any([own, closeController.signal])
    }
    return own
  }

  const stopReasonOf = (callId) => `the execution ${JSON.stringify(callId)} was aborted before its body; a Stop is not a lane denial, an expiry or a fault, and nothing that arrives after it may authorize this call`

  const closedReasonOf = (callId, toolName) => `the centre for ${JSON.stringify(String(closedBinding?.agentId ?? closedBinding?.instanceId ?? ''))} is closed, so the call ${JSON.stringify(callId)} to ${JSON.stringify(String(toolName))} is refused rather than judged against a binding the member no longer has`

  /**
   * Refuse a call because a STOP already landed. It is the ENFORCED decision, so it is written like
   * any other: the durable authority fact names the stop code, and the settlement store closes the
   * record as REFUSED with `dispatch`/`bodyOutcome` `not-started` — never as an execution and never
   * left open to recover as UNKNOWN.
   */
  const refuseStop = (exec) => {
    const callId = callIdOfExec(exec)
    let binding
    try {
      binding = typeof resolveBinding === 'function' ? resolveBinding(exec) : undefined
    } catch (error) {
      return refuseFault(exec, callId, 'ADMISSION_LEDGER_UNREADABLE', error, 'stop-check')
    }
    const decision = { kind: 'deny', code: ADMISSION_STOPPED, reason: stopReasonOf(callId) }
    return commit(exec, { binding, admission: decision, decision })
  }

  /**
   * Refuse a call because the CENTRE IS CLOSED. The decision is recorded for the same reason every
   * other one is: a call that reached a retired member is a governance event, and "no record at all"
   * is how it would later be re-read as an unobserved success.
   *
   * It reads no live binding (`resolveBinding` is not consulted: a closed member's answer is not an
   * authority) and uses the install-time binding for the record's identity only.
   */
  const refuseClosed = (exec) => {
    const callId = callIdOfExec(exec)
    // A callId that already has an authority record is a REPLAY, not a new decision: the ledger
    // forbids a second authority record, and the replay refusal is the honest record for it.
    let replay = false
    try {
      replay = typeof isReplay === 'function' && isReplay(callId) === true
    } catch (error) {
      return refuseFault(exec, callId, 'ADMISSION_LEDGER_UNREADABLE', error, 'closed-check')
    }
    if (replay) return refuseReplay(exec, callId)
    const decision = {
      kind: 'deny',
      code: ADMISSION_MEMBER_CLOSED,
      reason: closedReasonOf(callId, exec?.name),
    }
    return commit(exec, { binding: closedBinding, admission: decision, decision })
  }

  const refuseReplay = (exec, callId) => {
    const reason = `ADMISSION_REPLAY: callId ${JSON.stringify(callId)} already has an admission record; a replay is refused rather than re-judged`
    if (typeof recordReplay === 'function') recordReplay({ callId, toolName: exec.name, reason })
    const entry = { preExecute: { kind: 'deny', reason }, guard: reason, exec }
    decided.set(callId, entry)
    return entry
  }

  /**
   * A FAULT IS A REFUSAL, not an exception. Reading the durable ledger, appending to it, or opening a
   * settlement record can throw (a truncated line, a store conflict, a full disk). Letting that escape
   * from a pre-execute listener leaves it to the HOST to decide what a thrown listener means - and the
   * module's own claim is that a fault is reported rather than turning a decision into a different one.
   * So the decision becomes an explicit deny with the fault's own code, and the fault is reported.
   */
  const refuseFault = (exec, callId, code, error, phase) => {
    const detail = error instanceof Error ? error.message : String(error)
    if (typeof onFault === 'function') onFault(error, { phase, callId, toolName: exec?.name })
    const reason = `${code}: ${phase} failed for ${JSON.stringify(callId)} (${detail}); the call is refused rather than run on an unreadable or unwritable record`
    const entry = { preExecute: { kind: 'deny', reason }, guard: reason, exec }
    decided.set(callId, entry)
    return entry
  }

  /**
   * Record the ENFORCED decision, open/close the settlement record, and memoize the verdict.
   *
   * The settlement record references the decision that was enforced; it does not make one. A deny is
   * terminal at birth: the store's own admission writer closes a refusal as REFUSED, so a denied or
   * expired approval leaves no open record to recover as UNKNOWN.
   */
  const commit = (exec, { binding, admission, decision, capability, wanted, overlayOutcome, receipt }) => {
    const callId = callIdOfExec(exec)
    try {
      record(invocationFactsOf({
        binding,
        toolName: exec.name,
        callId,
        arguments: exec.arguments,
        admission: decision,
        ...(admission.kind === decision.kind ? {} : { laneDecision: admission.kind }),
        // WHY the durable overlay did or did not restrict this call: 'deny' | 'no-opinion' | 'fault'.
        // Absent when the overlay was never consulted (the lane refused first), so a reader never has
        // to guess whether an abstention means "no rule matched" or "this face is outside the overlay".
        ...(overlayOutcome === undefined ? {} : { overlayOutcome }),
      }))
    } catch (error) {
      // The decision was made but cannot be recorded: a decision no reviewer can find is not one this
      // centre is willing to execute under.
      return refuseFault(exec, callId, 'ADMISSION_LEDGER_UNWRITABLE', error, 'record')
    }
    // The settlement record references the decision that was ENFORCED; it does not make one.
    if (settlement !== undefined) {
      try {
        settlement.admitted({ exec, callId, admission: decision })
      } catch (error) {
        return refuseFault(exec, callId, 'ADMISSION_SETTLEMENT_FAULT', error, 'settlement-open')
      }
    }
    const store = (entry) => {
      const name = exec.name
      const memo = { ...entry, exec }
      // Only the axes the centre actually admitted may use the Member's
      // providers. A host/control tool has no implicit Member I/O authority.
      const axis = TOOL_AXES[name]
      const canUseIo = axis === 'fs.read' || axis === 'fs.write' || axis === 'process.exec'
      // The temporary terminal needs its caller's identity, never the
      // Member ceiling. Its separate task authority consumes the approval.
      if (entry.guard === undefined && binding && (canUseIo || name === 'team_shell_ask')) {
        memo.execution = bindToolExecution(invocationBinder, binding, name, callId, canUseIo, () => {
          if (closed || retired || stoppedOf(exec) || exec.name !== name || callIdOfExec(exec) !== callId ||
              decided.get(callId) !== memo || memo.guard !== undefined) return undefined
          return resolveBinding(exec)
        }, decision.artifactLocator)
      }
      decided.set(callId, memo)
      return memo
    }
    if (decision.kind === 'deny') {
      // The code is part of the reason the model and the durable `tool/result` see: a refusal that
      // reads like prose cannot be grepped or counted, and cannot be told from a body failure later.
      const verdict = { kind: 'deny', reason: `${decision.code}: ${decision.reason}` }
      return store({ preExecute: verdict, guard: verdict.reason })
    }
    if (decision.kind === 'ask') {
      return store({ preExecute: { kind: 'ask', reason: decision.reason }, guard: undefined, capability })
    }
    // An APPROVED ask is an allow at pre-execute (the approval was the prompt) whose entry still
    // remembers that the LANE asked: the post-approval recheck must re-ask the lane the same question.
    return store({
      preExecute: { kind: 'allow' },
      guard: undefined,
      capability,
      ...(wanted === undefined ? {} : { wanted }),
      // The R3 receipt MATERIAL is not a receipt yet: it is the approved operation the centre
      // prepared before the wait, and `spend` mints the receipt from it only after the grant was
      // actually consumed. Carrying it here keeps "approved" and "consumed" two separate facts.
      ...(receipt === undefined ? {} : { receipt }),
    })
  }

  /**
   * The ONE decision for one call. `evaluate` is the SYNCHRONOUS half: replay, memo, lane, overlay,
   * and every decision that does not need a human. An ask that is wired to an approval authority is
   * handed back as `{ ask }` for the pre-execute stage to complete; the guard can never do that (it
   * cannot await), so an ask reaching the guard undecided is refused.
   */
  const evaluate = (exec) => {
    const callId = callIdOfExec(exec)
    const memo = decided.get(callId)
    // The memo serves ONE dispatch. The host consults the guard more than once for the SAME execution
    // (the same exec object), which is why the verdict is memoized; a DIFFERENT execution carrying the
    // same callId is a replay and must meet the ledger, not a stale verdict. The identity check is what
    // makes that distinction real - serving the memo on callId alone is how the same call could run
    // twice, and the alternatives (refusing every repeat) would break the double consultation.
    if (memo !== undefined && memo.exec === exec) return { entry: memo }
    if (memo !== undefined) return { entry: refuseReplay(exec, callId) }
    // STOP PRIORITY. A Stop that has ALREADY landed is decided before the lane is even asked: a call
    // an operator cancelled must not be reported as a lane denial (or an ask, or an expiry) that
    // happened to coincide, and it must never reach a reviewer. This is the earliest decision point
    // the host gives the centre, so it is also the one where "before the body" is unambiguous.
    if (stoppedOf(exec)) return { entry: refuseStop(exec) }
    let replay = false
    try {
      replay = typeof isReplay === 'function' && isReplay(callId) === true
    } catch (error) {
      return { entry: refuseFault(exec, callId, 'ADMISSION_LEDGER_UNREADABLE', error, 'replay-check') }
    }
    if (replay) return { entry: refuseReplay(exec, callId) }
    const binding = resolveBinding(exec)
    const admission = admit({ binding, toolName: exec.name, arguments: exec.arguments })
    // THE FINAL DECISION, not the lane's raw answer. `admit` can answer `ask`, and an ask this port
    // cannot turn into a spendable approval is a REFUSAL - so the fact and the settlement must record
    // the refusal that was enforced, never the ask that was overruled. (Getting this backwards made a
    // refused call durably read as `allow` with decisionKind `ask`, then recover as UNKNOWN.)
    let decision = admission
    /** The one-shot grant, minted only when an approval authorizes this exact call. */
    let capability
    // THE DURABLE OVERLAY, consulted per call (round 38 — E3). The retired entry enforced the durable
    // Alpha.4 permission plane through a pre-execute adapter; the A1 cut retired that adapter with the
    // execution route, so a `grantInstance` deny persisted AFTER the member was bound had no decision-side
    // effect at all. The centre stays the ONE decision point: the overlay is a RESTRICTION consulted next
    // to the lane verdict, never a second authority, and it can only ever REMOVE authority.
    //
    // Ordering is deliberate: the overlay is asked only about calls the lane would otherwise ALLOW, so it
    // can never upgrade an `ask` into an `allow`, and a throw is treated as a REFUSAL (fail closed) rather
    // than as "no opinion".
    //
    // SHAPE B (CCR search-face, round 63): an EXPLICIT `no-opinion` is NOT a throw. The overlay's closed
    // vocabulary cannot express some faces (`grep`/`glob`/`web_fetch`); for those it abstains and the
    // compiled LANE alone judges the call. A canonicalization fault on a COVERED face still arrives here
    // as a throw and is still refused below. The enforced/abstained reason is carried into the durable
    // fact as `overlayOutcome`, so "outside the vocabulary" is never conflated with "fault".
    let overlay
    /** The durable overlay's own answer for the fact: 'deny' | 'no-opinion' | 'fault' (absent = not asked). */
    let overlayOutcome
    if (admission.kind === 'allow' && typeof overlayDecision === 'function') {
      try {
        overlay = overlayDecision({
          binding,
          callId,
          toolName: exec.name,
          arguments: exec.arguments,
          policyGeneration: binding === undefined ? undefined : binding.policyGeneration,
        })
      } catch (error) {
        decision = {
          kind: 'deny',
          code: 'ADMISSION_OVERLAY_FAULT',
          reason: `the durable overlay could not be consulted (${String(error?.message ?? error)}); a fault is a refusal, never an absence of opinion`,
        }
        overlayOutcome = 'fault'
      }
      if (overlayOutcome === undefined) {
        if (overlay === 'deny' && decision === admission) {
          decision = {
            kind: 'deny',
            code: 'ADMISSION_OVERLAY_DENY',
            reason: 'a durable permission-plane restriction denies this call; the compiled binding allowed it, so the overlay wins (it can remove authority, never grant it)',
          }
          overlayOutcome = 'deny'
        } else {
          // No restriction: either the overlay named this face as outside its vocabulary, or it was
          // consulted and no stored rule matched. Both are "the overlay imposes nothing"; the fact says
          // so instead of leaving a reader to infer it from an absent refusal code.
          overlayOutcome = 'no-opinion'
        }
      }
    }
    if (admission.kind === 'ask') {
      if (grants === undefined || binding === undefined) {
        // No grant binder: there is no approval anyone could spend, so the ask is a refusal that
        // names itself rather than a prompt nobody can adjudicate, or an allow with a note on it.
        decision = { kind: 'deny', code: 'ADMISSION_ASK_UNWIRED', reason: admission.reason }
      } else if (approvals !== undefined && typeof approvals.request === 'function') {
        // A DURABLE approval authority is wired: the pre-execute stage records the ask as a Control
        // request and waits for the decision, then mints the grant. The guard cannot do that (no
        // await, no human), so the ask is handed back for completion.
        return { ask: { binding, admission } }
      } else {
        // THE HOST-NATIVE ASK. The pre-execute verdict IS the host's approval request, and the grant
        // is minted for exactly this execution to be spent at the guard once the host's approval
        // lands. This is the shape a world WITHOUT a durable Control plane runs (and the product
        // supplies `approvals` on every row that has one, so this path never stands in for it).
        const member = grants.memberOf(binding)
        if (member === undefined || member === null) {
          decision = {
            kind: 'deny',
            code: 'ADMISSION_MEMBER_UNIDENTIFIED',
            reason: 'the binding cannot be projected onto a complete trusted member identity; a grant bound to nobody is not one',
          }
        } else {
          const minted = grants.binder.bind({
            member,
            callId,
            policyRevision: binding.policyGeneration,
            toolBindingIdentity: `${binding.owner}/${exec.name}`,
            approvedOnce: true,
            lease: null,
          })
          if (minted.ok === false) {
            decision = { kind: 'deny', code: 'ADMISSION_GRANT_UNMINTABLE', reason: String(minted.code) }
          } else {
            capability = minted.value
          }
        }
      }
    }
    // THE MINTED GRANT TRAVELS WITH THE ENTRY. The host-native ask minted its one-shot grant above
    // ("spent at the guard once the host's approval lands"); dropping it here left the entry without a
    // capability, so the guard took the no-capability branch — no spend, no `settlement.running`, and a
    // grant nobody could account for. `commit` is what attaches it to the memoized decision, so the
    // spend (and its identity/revision checks) is the ONLY way this call reaches its body.
    return { entry: commit(exec, { binding, admission, decision, capability, overlayOutcome }) }
  }

  /** Complete a wired ask: record the CONTROL decision, then mint the one-shot grant it authorizes. */
  const completeAsk = async (exec, { binding, admission }) => {
    const callId = callIdOfExec(exec)
    // A CLOSE that landed between the hand-back and this line must not ask a reviewer about a call the
    // member can no longer run: the approval would be spent for nothing and the call would be judged
    // against a binding the member no longer has.
    if (closed) {
      const decision = { kind: 'deny', code: ADMISSION_MEMBER_CLOSED, reason: closedReasonOf(callId, exec.name) }
      return commit(exec, { binding: closedBinding ?? binding, admission, decision })
    }
    // THE TRUSTED IDENTITY COMES FIRST. A grant binds a complete member identity, so an incomplete one
    // is refused BEFORE a reviewer is asked: an approval nobody can bind is not one that could spend.
    const member = grants.memberOf(binding)
    if (member === undefined || member === null) {
      return commit(exec, {
        binding,
        admission,
        decision: {
          kind: 'deny',
          code: 'ADMISSION_MEMBER_UNIDENTIFIED',
          reason: 'the binding cannot be projected onto a complete trusted member identity; a grant bound to nobody is not one',
        },
      })
    }
    let approval
    try {
      approval = await approvals.request({
        binding,
        callId,
        toolName: exec.name,
        arguments: exec.arguments,
        laneReason: admission.reason,
        // THE STOP. The wait bridge gets the call's own signal (and the port's close), so an abort
        // durably ABANDONS the pending inline request through the ControlService's own cascade instead
        // of parking a request nobody is left to answer.
        signal: waitSignalOf(exec),
      })
    } catch (error) {
      return commit(exec, {
        binding,
        admission,
        decision: {
          kind: 'deny',
          code: 'ADMISSION_APPROVAL_FAULT',
          reason: `the durable approval authority failed for ${JSON.stringify(callId)} (${String(error?.message ?? error)}); a fault is a refusal`,
        },
      })
    }
    if (approval === undefined || approval === null || approval.ok !== true) {
      const answered = typeof approval?.code === 'string' && approval.code !== '' ? approval.code : 'ADMISSION_APPROVAL_FAULT'
      // THE WAIT ENDED BECAUSE THE CALL WAS STOPPED (or the member closed), not because the reviewer
      // said anything. The bridge can only report its closed outcome (`..._WAIT_ABORTED`); the CENTRE
      // is what knows WHY the wait ended, so it names the enforced cause here. ADM-57/ADM-61.
      const code = answered === 'ADMISSION_APPROVAL_WAIT_ABORTED'
        ? (closed ? ADMISSION_MEMBER_CLOSED : stoppedOf(exec) ? ADMISSION_STOPPED : answered)
        : answered
      return commit(exec, {
        binding: closed ? (closedBinding ?? binding) : binding,
        admission,
        decision: {
          kind: 'deny',
          code,
          reason: code === ADMISSION_STOPPED
            ? stopReasonOf(callId)
            : code === ADMISSION_MEMBER_CLOSED
              ? closedReasonOf(callId, exec.name)
              : typeof approval?.reason === 'string' && approval.reason !== ''
                ? approval.reason
                : 'the durable approval authority answered without a decision; an unreadable answer is a refusal',
        },
      })
    }
    // STOP BEATS A LATE APPROVAL. The wait returns the durable decision; a decision that landed in the
    // same window as the Stop (or after the close) must still not execute the call. The grant is not
    // minted at all, so there is nothing later to spend.
    if (closed || stoppedOf(exec)) {
      const code = closed ? ADMISSION_MEMBER_CLOSED : ADMISSION_STOPPED
      return commit(exec, {
        binding: closed ? (closedBinding ?? binding) : binding,
        admission,
        decision: {
          kind: 'deny',
          code,
          reason: code === ADMISSION_STOPPED ? stopReasonOf(callId) : closedReasonOf(callId, exec.name),
        },
      })
    }
    const revision = typeof approval.approval?.policyRevision === 'string' && approval.approval.policyRevision !== ''
      ? approval.approval.policyRevision
      : binding.policyGeneration
    const minted = grants.binder.bind({
      member,
      callId,
      policyRevision: revision,
      toolBindingIdentity: `${binding.owner}/${exec.name}`,
      approvedOnce: true,
      lease: null,
    })
    if (minted.ok === false) {
      return commit(exec, {
        binding,
        admission,
        decision: { kind: 'deny', code: 'ADMISSION_GRANT_UNMINTABLE', reason: String(minted.code) },
      })
    }
    // R3 PREPARATION. The approved operation is canonicalized NOW, while the approval is still the
    // subject of the decision: the Provider will later re-resolve the real path(s) and must be able
    // to compare them with what was approved. The dispatch is EXACT (closed tables of native tool
    // shapes — write/edit/patch_text/delete_file/move_file for the FS face, `bash` for the PROCESS
    // face); any other tool prepares nothing and keeps the R4 fail-closed
    // `IO_ASK_REQUIRES_APPROVAL` refusal, and a recognised tool whose arguments cannot be
    // canonicalized is refused outright rather than executed under an approval no receipt can name.
    //
    // ROUND 99: the process face is a CLOSED TOOL TABLE (`APPROVED_ASK_PROCESS_TOOL_SHAPES`), exactly
    // like the FS face — NOT a predicate over `execution`. Every declared tool binding carries an
    // `execution` block (`trusted-host` for the FS tools too), so "has an execution" would classify a
    // `write` as a process call; round 99 measured that misclassification: the FS ask then prepared a
    // process operation, minted nothing, and the Provider refused a granted write with
    // `RECEIPT_NOT_IN_SCOPE`. The operation PREPARATION decides the kind, and only the process kind
    // additionally binds the declared `executionBoundary`, the fixed shell class and the command digest
    // — never the OS profile, which the spawn point still compiles from the Member's three lanes.
    const perTool = binding.perTool?.[exec.name]
    const processExecution = APPROVED_ASK_PROCESS_TOOL_SHAPES.includes(exec.name) ? perTool?.execution : undefined
    const isProcessCall = processExecution !== undefined && processExecution !== null &&
      typeof processExecution.executionBoundary === 'string' && processExecution.executionBoundary !== ''
    let receiptMaterial
    const prepared = isProcessCall
      ? prepareApprovedProcessOperation({
        toolName: exec.name,
        arguments: exec.arguments,
        execution: processExecution,
        processClass: binding.processClass,
      })
      : await prepareApprovedFsOperation({
        toolName: exec.name,
        arguments: exec.arguments,
      })
    if (prepared.ok === false) {
      if (prepared.code !== 'IO_ASK_RECEIPT_TOOL_UNSUPPORTED') {
        return commit(exec, {
          binding,
          admission,
          decision: {
            kind: 'deny',
            code: prepared.code,
            reason: `the approved '${String(exec.name)}' call could not be turned into a canonical operation (${prepared.detail}); the call is refused rather than executed under an approval no receipt can name`,
          },
        })
      }
    } else {
      receiptMaterial = {
        executionId: typeof executionIdOf === 'function'
          ? String(executionIdOf(exec))
          : `${String(binding.sessionId ?? '')}:${String(binding.agentId ?? '')}:${callId}`,
        member,
        toolName: exec.name,
        // The ToolDefinition identity the compiled binding carries; the grant's own binder string
        // (`owner/tool`) is not the definition identity and must not be compared with it.
        toolBindingIdentity: perTool?.toolBindingIdentity ?? `${binding.owner}/${exec.name}`,
        operation: prepared.value,
        policyGeneration: revision,
        approval: {
          requestId: String(approval.approval?.approvalId ?? ''),
          decisionId: `control-decision:${String(approval.approval?.approvalId ?? '')}:allow`,
          // An inline admission request is not an Alpha.6 case; null is the honest identity here.
          caseId: null,
          legOrdinal: null,
        },
        // R158-D2: the decision's own evidence rides beside the receipt material (it is NOT part of
        // the frozen receipt the Provider reads) and is handed to the caller after the body.
        ...(approval.notice === undefined ? {} : { notice: approval.notice }),
        bounds: {
          read: perTool?.read ?? binding.read,
          write: perTool?.write ?? binding.write,
        },
      }
    }
    return commit(exec, {
      binding,
      admission,
      // The call RUNS under an approval the Control plane recorded: the enforced decision is an
      // allow whose fact keeps `laneDecision: ask` (the lane's own answer is never erased).
      decision: {
        kind: 'allow',
        reason: `approved by durable control request ${JSON.stringify(String(approval.approval?.approvalId ?? ''))}`,
      },
      capability: minted.value,
      wanted: 'ask',
      ...(receiptMaterial === undefined ? {} : { receipt: receiptMaterial }),
    })
  }

  /**
   * A PRE-BODY REFUSAL AFTER AN ALLOW WRITES ITS DECISION DOWN. The recheck (and the grant spend it
   * feeds) is a decision, not a message: refusing a call that was already admitted is exactly the
   * case the settlement contract cannot infer, so the centre appends a NEW durable deny decision —
   * same callId, same executionId, the policy generation that refused — BEFORE the settlement is
   * terminated. The original `allow` is untouched: both decisions are the history.
   *
   * FAIL-CLOSED. If the durable deny cannot be written, the call is STILL refused (the body does not
   * run) and the persistence fault is reported. The terminal write then finds no durable deny and
   * reports `SETTLEMENT_CONTRACT_GAP` rather than settling a refusal it cannot evidence.
   */
  const refuseBeforeBody = (entry, exec, code, reason, binding) => {
    entry.capability = undefined
    if (settlement !== undefined && entry.running !== true) {
      try {
        settlement.recheckDenied({
          exec,
          callId: callIdOfExec(exec),
          code,
          policyGeneration: binding === undefined ? undefined : binding.policyGeneration,
        })
      } catch (error) {
        if (typeof onFault === 'function') onFault(error, { phase: 'recheck', callId: callIdOfExec(exec), toolName: exec?.name, refusalCode: code })
      }
    }
    entry.guard = reason
    return reason
  }

  /**
   * POST-APPROVAL RECHECK. The pre-execute decision is a moment, not a licence: between the ask and
   * the body the policy can be recompiled, the member revoked, or the lane narrowed. The guard is the
   * LAST place before the body, so it re-decides with the binding as it is NOW and refuses when the
   * answer changed - without spending the grant, because a grant that was not exercised must not be
   * burned by a stale call.
   */
  const recheck = (entry, exec) => {
    const wanted = entry.wanted ?? (entry.preExecute.kind === 'allow' ? 'allow' : 'ask')
    const binding = resolveBinding(exec)
    const now = admit({ binding, toolName: exec.name, arguments: exec.arguments })
    if (now.kind === wanted) return undefined
    const code = now.kind === 'deny' ? now.code : `RECHECK_${String(now.kind).toUpperCase()}`
    return {
      // The PRODUCT's existing recheck code: the composed reason names both the point and the lane
      // answer, and it is what the durable execution fact already carries. No second vocabulary.
      code: `ADMISSION_RECHECK_${code}`,
      reason: `ADMISSION_RECHECK_${code}: the decision for ${JSON.stringify(callIdOfExec(exec))} was ${wanted} at pre-execute and is ${now.kind} now; the call is refused rather than executed under an authority that no longer holds`,
      binding,
    }
  }

  /**
   * Spend the grant once. Returns the guard reason (undefined = allow).
   *
   * The consume request carries the binding's policy generation AS IT IS NOW, so a policy recompiled
   * between the approval and the body is refused by the binder itself (`CAPABILITY_REVISION_MISMATCH`)
   * instead of executing an approval that named a generation nobody is running any more.
   */
  const spend = (entry, callId, exec) => {
    /* c8 ignore next -- callers only invoke this with a minted capability */
    if (entry.capability === undefined) return entry.guard
    const current = resolveBinding(exec)
    const consumed = grants.binder.consume(entry.capability, {
      memberIdentity: entry.capability.memberIdentity,
      callId: entry.capability.callId,
      policyRevision: current === undefined ? '' : String(current.policyGeneration ?? ''),
      toolBindingIdentity: entry.capability.toolBindingIdentity,
    })
    entry.capability = undefined
    if (consumed.ok === true) {
      // R3 MINT. The grant was CONSUMED exactly now, so — and only now — the centre mints this
      // call's receipt from the operation it prepared at approval time. The receipt is registered
      // against the HOST EXECUTION OBJECT (never a callId string) and delivered by the
      // `tools/execute` listener below, for this body only.
      const material = entry.receipt
      if (material !== undefined) {
        const minted = mintApprovedAskReceipt({
          executionId: material.executionId,
          callId,
          member: material.member,
          toolName: material.toolName,
          toolBindingIdentity: material.toolBindingIdentity,
          operation: material.operation,
          policyGeneration: material.policyGeneration,
          approval: material.approval,
          grant: {
            consumed: true,
            memberEpoch: consumed.value.memberEpoch,
            binderEpoch: consumed.value.epoch,
          },
          bounds: material.bounds,
        })
        entry.receipt = undefined
        if (minted.ok !== true) {
          const refused = `ADMISSION_RECEIPT_UNMINTABLE: the consumed approval for ${JSON.stringify(callId)} could not be turned into a receipt (${minted.code}: ${minted.detail})`
          entry.guard = refused
          return refused
        }
        issuedReceipts.add(minted.value)
        registerPendingApprovedAskReceipt(exec, minted.value)
        // R158-D2: the approval evidence for THIS dispatch, consumed by `tools/execute`.
        if (material.notice !== undefined) approvalNotices.set(exec, material.notice)
      }
      return undefined
    }
    const verdict = `ADMISSION_GRANT_${consumed.code}: the approval for ${JSON.stringify(callId)} could not be spent`
    entry.guard = verdict
    return verdict
  }

  const disposePre = typeof ctx.on === 'function'
    ? ctx.on('tools/pre-execute', async (exec, next) => {
      const upstream = await next()
      // Another listener already refused or asked: do not override a verdict that is not ours.
      if (upstream.kind !== 'allow') return upstream
      // A REMOVED point answers nothing (see the guard).
      if (retired) return upstream
      const callId = callIdOfExec(exec)
      // ONE PRE-EXECUTE DECISION PER EXECUTION. The host runs the waterfall once, but an in-flight ask
      // must never be turned into a second durable request by a repeated consultation of the same exec.
      const inFlight = pending.get(callId)
      if (inFlight !== undefined && inFlight.exec === exec) return inFlight.promise
      // A CLOSED centre decides nothing for a live member — but it must still REFUSE, with its own
      // code, and record that refusal: falling through (the listener removed) would run the tool
      // ungoverned, and returning "no verdict" would leave the call unrecorded. ADM-59.
      if (closed) return refuseClosed(exec).preExecute
      const first = evaluate(exec)
      if (first.ask === undefined) return first.entry.preExecute
      const work = (async () => {
        try {
          return (await completeAsk(exec, first.ask)).preExecute
        } finally {
          pending.delete(callId)
        }
      })()
      pending.set(callId, { exec, promise: work })
      return work
    })
    : undefined

  // The memo lives for the DURATION OF ONE EXECUTION, not for the lifetime of the port: the host
  // consults the guard twice within a single dispatch, but a SECOND dispatch carrying the same
  // callId is a replay and must meet the ledger, not a stale verdict. `tools/result` is the
  // execution's end, so that is where the memo entry is dropped.
  /**
   * R3 DELIVERY. The receipt minted at the grant spend is delivered to the tool body through a NEW
   * authorization scope (an `AsyncLocalStorage` owned by the receipt module, NOT the attribution-only
   * guard-observability carrier). The listener takes the receipt by HOST EXECUTION OBJECT identity,
   * so a second execution carrying the same callId finds nothing, and it closes the receipt in
   * `finally`, so completion, a throw and a Stop all end availability. A closed member does not
   * deliver: the receipt is closed unused and the Provider keeps its fail-closed refusal.
   */
  const disposeExecute = typeof ctx.on === 'function'
    ? ctx.on('tools/execute', async (exec, next) => {
      try {
        const memo = decided.get(callIdOfExec(exec))
        const execution = memo?.exec === exec && memo.checked && memo.guard === undefined ? memo.execution : undefined
        if (memo?.exec === exec) memo.execution = undefined
        const body = () => runWithToolExecution(execution, next)
        const receipt = takePendingApprovedAskReceipt(exec)
        // `return await` (not `return next()`) is REQUIRED: a bare `return promise` inside `try`
        // hands the rejection past this catch, which would leave the #869 classifier dead on the
        // common (no-approval-receipt) path.
        if (receipt === undefined) return await runWithoutApprovedAskExecutionScope(body)
        if (retired || closed) {
          closeApprovedAskReceipt(receipt)
          return await runWithoutApprovedAskExecutionScope(body)
        }
        const notice = approvalNotices.get(exec)
        approvalNotices.delete(exec)
        const result = await runWithApprovedAskExecutionScope(receipt, body)
        // R158-D2: the caller is told which approval let its call run. Only after the body, only for
        // this dispatch, and only when the approval actually authorized it.
        return notice === undefined ? result : withApprovalNote(result, notice)
      } catch (error) {
        // Issue #869: the ONE seam that owns a catch around the body. `tools/post-execute` is
        // bypassed on a body throw (pipeline.ts:296-297, :329-331) and `tools/result` observers have
        // their return value discarded (:416-422), so this is the only place the rejection can be
        // classified before the host renders the bare V8 message.
        const classified = mcpStringLimitErrorResultOf(error, exec?.name)
        if (classified !== undefined) return classified
        // EVERY other thrown value passes through COMPLETELY unchanged: same object, by identity.
        // There is deliberately no default branch here that could swallow or rewrap it.
        throw error
      }
    })
    : undefined

  // The memo lives for the DURATION OF ONE EXECUTION, not for the lifetime of the port: the host
  // consults the guard twice within a single dispatch, but a SECOND dispatch carrying the same
  // callId is a replay and must meet the ledger, not a stale verdict. `tools/result` is the
  // execution's end, so that is where the memo entry is dropped.
  const disposeResult = typeof ctx.on === 'function'
    ? ctx.on('tools/result', (exec) => {
      const callId = callIdOfExec(exec)
      decided.delete(callId)
      // A receipt whose body never started (a Stop between the spend and the dispatch) must not
      // survive into any later execution.
      const leftover = takePendingApprovedAskReceipt(exec)
      if (leftover !== undefined) closeApprovedAskReceipt(leftover)
      // R158-D2: an approval note whose body never started must not survive into any later stage.
      approvalNotices.delete(exec)
    })
    : undefined

  /**
   * A STOP THAT LANDS AFTER THE DECISION BUT BEFORE THE BODY. The pre-execute verdict was an allow (an
   * approval, or the lane), and the call has not entered the body yet. The approval must not execute:
   * it is not spent, and the settlement record — opened as `allow` at admission — is closed with the
   * product's OWN Stop vocabulary (a `pre-dispatch` Stop plus CANCELLED, `dispatch`/`bodyOutcome`
   * `not-started`).
   *
   * WHY NOT REFUSED. `REFUSED` is forbidden against a recorded `allow` decision
   * (`SETTLEMENT_ADMISSION_MISMATCH`, execution-settlement.ts:932-955); CANCELLED is the store's own
   * state for a Stop and it REQUIRES exactly this `pre-dispatch` Stop evidence (:1019-1027). Writing
   * REFUSED here would need the open contract change (CONTRACT-CHANGE-REQUEST-settlement-recheck.md,
   * option A); inventing a Stop elsewhere would fabricate an authority signal. This records the Stop
   * that actually happened, so the record is neither UNKNOWN nor an execution.
   */
  const refuseStopAtGuard = (entry, exec, callId) => {
    const reason = `${ADMISSION_STOPPED}: ${stopReasonOf(callId)}`
    entry.capability = undefined
    if (settlement !== undefined && entry.running !== true) {
      try {
        settlement.stoppedBeforeBody({ exec, stopId: `stop:${String(callId)}:pre-dispatch` })
      } catch (error) {
        return refuseFault(exec, callId, 'ADMISSION_SETTLEMENT_FAULT', error, 'stop-close')
      }
    }
    entry.guard = reason
    return reason
  }

  const disposeGuard = tools.guard((exec) => {
    // A REMOVED point answers nothing. The real host honours the guard disposer; a host that does not
    // must not be handed a verdict by a point that no longer exists (ADM-28).
    if (retired) return undefined
    const callId = callIdOfExec(exec)
    const memo = decided.get(callId)
    // STOP PRIORITY at the LAST point before the body. An approval that already holds is not a
    // licence: a Stop that landed after the decision refuses the call here, and the second
    // consultation reads the same refusal (the memo below). ADM-58.
    if (memo !== undefined && memo.exec === exec && memo.guard === undefined && stoppedOf(exec)) {
      return refuseStopAtGuard(memo, exec, callId)
    }
    // A CLOSED centre refuses every call it has not already adjudicated. A call it HAD adjudicated is
    // left to the normal path below: it is in flight, and its record must be allowed to settle rather
    // than be left open (ADM-60).
    if (memo === undefined && closed) {
      return refuseClosed(exec).guard
    }
    const evaluated = evaluate(exec)
    if (evaluated.ask !== undefined) {
      // An ask that reached the guard was never completed: the approval can only be awaited at
      // pre-execute. Refusing here is the fail-closed reading of "no decision was made".
      const reason = `ADMISSION_APPROVAL_PENDING: the ask for ${JSON.stringify(callId)} reached the guard with no recorded approval; a call the centre could not adjudicate is refused rather than run`
      decided.set(callId, { preExecute: { kind: 'deny', reason }, guard: reason, exec })
      return reason
    }
    const entry = evaluated.entry
    // AN ALREADY-REFUSED CALL KEEPS ITS VERDICT. The host consults the guard more than once; a stop or
    // a refusal recorded on the first consultation must not be re-decided into a spend on the second.
    if (entry.guard !== undefined) return entry.guard
    // A REPLAY refusal is already final; rechecking it would ask the lane for a second opinion on a
    // call that must never run.
    if (entry.capability === undefined && entry.guard === undefined) {
      const drift = recheck(entry, exec)
      if (drift !== undefined) return refuseBeforeBody(entry, exec, drift.code, drift.reason, drift.binding)
      // THE BODY IS ABOUT TO RUN, so the settlement leaves ADMITTED exactly once. The host consults
      // the guard twice per execution; entering RUNNING twice would be a transition the store refuses,
      // which is how this was found.
      if (entry.running !== true && settlement !== undefined) {
        settlement.running({ exec })
        entry.running = true
      }
      entry.checked = true
      return undefined
    }
    if (entry.capability !== undefined) {
      const drift = recheck(entry, exec)
      if (drift !== undefined) return refuseBeforeBody(entry, exec, drift.code, drift.reason, drift.binding)
      const spent = spend(entry, callId, exec)
      if (spent !== undefined) {
        // The grant could not be spent (a recompiled policy / a stale approval): still a pre-body
        // refusal of an admitted call, so the durable deny is written here too.
        const spentCode = /^(ADMISSION_GRANT_[A-Z_]+):/u.exec(spent)?.[1] ?? 'ADMISSION_GRANT_UNSPENDABLE'
        return refuseBeforeBody(entry, exec, spentCode, spent, resolveBinding(exec))
      }
      if (settlement !== undefined && entry.running !== true) {
        settlement.running({ exec })
        entry.running = true
      }
      entry.checked = true
      return undefined
    }
    return entry.guard
  })

  if (typeof disposeGuard !== 'function') {
    throw new AdmissionPortError('DISPOSER_MISSING', 'tools.guard() returned no disposer; a guard that cannot be removed outlives the binding it was installed for')
  }
  let didDispose = false
  const dispose = () => {
    // REMOVE (rollback / test teardown). Semantics unchanged: nothing of this point survives, and the
    // two stages answer NOTHING if a host still calls them (ADM-28).
    if (didDispose) return
    didDispose = true
    retired = true
    for (const receipt of issuedReceipts) closeApprovedAskReceipt(receipt)
    issuedReceipts.clear()
    disposeGuard()
    if (typeof disposePre === 'function') disposePre()
    if (typeof disposeExecute === 'function') disposeExecute()
    if (typeof disposeResult === 'function') disposeResult()
  }
  /**
   * CLOSE (lifecycle). NOT removal: a closed member must still refuse, or its tools would run
   * ungoverned. The pre-execute listener and the guard stay installed in their closed mode, the
   * result observer is removed (its only job was memo hygiene for live dispatches), and the port's
   * own signal aborts so a pending ask is abandoned on the ControlService's terms rather than parked.
   *
   * Idempotent: a second close does nothing (ADM-60).
   */
  dispose.close = () => {
    if (closeSignalled) return
    closeSignalled = true
    closed = true
    closeController.abort()
    for (const receipt of issuedReceipts) closeApprovedAskReceipt(receipt)
    issuedReceipts.clear()
    if (typeof disposeResult === 'function') disposeResult()
  }
  return dispose
}
