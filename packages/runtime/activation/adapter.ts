/**
 * The activation child-session adapter (TaskDoc §11.7 P6-T1, step 13 of the
 * DevPlan §19.2 order).
 *
 * The P4-T4 provisioning coordinator takes its one external effect through
 * the narrow {@link AgentFactoryAdapter}. This module adapts the
 * ActivationProvider's {@link ChildSessionFactoryPort} to that seam and
 * makes the SESSION-DURABILITY BARRIER part of the effect: the barrier runs
 * UNCONDITIONALLY between the factory's external effect and the durable
 * recording of the child id (the DevPlan §17.3/§18.5 "Session durable"
 * postcondition — the child artifact is durable BEFORE the MemberInstance
 * record is written, and `ensureDurable` is never called conditionally).
 *
 * Crash-window semantics (Architecture §18, DevPlan §17.3):
 *
 * - factory success + barrier success → the coordinator durably records the
 *   child id (the CHILD_SESSION_CREATED marker);
 * - factory success + barrier FAULT → the adapter throws (mapped to
 *   `ACTIVATION_BARRIER_REJECTED`); the durable recording never happens, so
 *   the operation stays PREPARED; a re-drive of the SAME logical operation
 *   re-calls the factory (its idempotency contract returns the SAME child)
 *   and re-runs the barrier — no second child, no orphan marker;
 * - factory FAULT → `ACTIVATION_CHILD_SESSION_CREATION_FAILED`; the
 *   operation stays PREPARED (nothing durable was written). A TYPED cause
 *   (a refusal that carries its own closed code) keeps the same activation
 *   code — the failure did happen at step 13 — but its identity travels in
 *   `details.causeCode`, which the wire mapping turns into a
 *   policy-resolution refusal rather than a durable-write failure.
 *
 * The adapter is stateless; its idempotency is inherited from the factory
 * port contract (idempotent on `(rootSessionId, instanceId)`).
 *
 * @module @dsh-agent-team/runtime/activation/adapter
 */

import type {
  AgentFactoryAdapter,
  CreateChildSessionRequest,
  CreateChildSessionResult,
} from '../../storage/provisioning/index.js'
import { parseChildSessionId } from '../../contracts/src/index.js'
import {
  ACTIVATION_ERROR_CODES,
  ActivationError,
} from './errors.js'
import type {
  ChildSessionFactoryPort,
} from './types.js'
import type {
  SessionDurabilityPort,
} from '../member-residency/index.js'

/**
 * Step-13 cause codes whose refusal is PERMANENT for the logical operation.
 *
 * The step-13 factory call is also where the governed realm is compiled and
 * the member's service product installed, so a policy/install REFUSAL (a
 * typed error carrying its own closed code) reaches the adapter's catch
 * instead of a transient factory fault. Some of those refusals are
 * properties of the requested authority itself: no amount of retrying the
 * SAME logical operation can change the answer, because only a blueprint or
 * template edit can — a new attempt is a NEW logical operation (a new
 * requestToken). The template's ask and the ceiling lane it collides with are
 * both read from the BOUND blueprint alone (`product-assembly.ts`'s
 * `assertMemberAsksAreEnforceable` takes only the parsed blueprint + its
 * `memberIoCeilings[]` entry), so no durable in-session mutation — no
 * permission override, no policy state, no runtime fact — can make the same
 * operation succeed. The provider settles exactly these refusals to the
 * terminal FAILED row (issue #844) so the reservation cannot sit PREPARED
 * forever (it would keep counting as an in-flight quota reservation).
 *
 * ONLY permanent causes belong here. A retryable fault (an untyped factory
 * fault, a durability-barrier rejection, a binding/commit fault) must keep
 * the row PREPARED: that is the deliberate roll-forward contract
 * (`p6t1-recovery.test.ts` R7/R8) — the same logical operation re-drives
 * the idempotent effects and converges.
 *
 * The set is closed but ADDITIVE: a future cause joins only after the same
 * "retry cannot change the outcome" argument is made for it.
 */
export const PERMANENT_ACTIVATION_CAUSE_CODES: ReadonlySet<string> = new Set([
  // The template asks for a capability the governed realm cannot enforce;
  // the request would fail open. Retrying installs the same unenforceable
  // ask — only a template/blueprint envelope fix (or dropping the ask) can
  // succeed.
  'MEMBER_ASK_UNENFORCEABLE',
])

/**
 * The identity of a factory failure, for `details` (lossless JSON).
 *
 * A `code` is reported only when the thrown value carries a NON-EMPTY string
 * `code` — the convention every closed-vocabulary error in this codebase
 * follows (`TeamServiceInstallError`, the domain/lifecycle errors). A plain
 * `Error`, a thrown string, or any code-less rejection is an UNTYPED fault.
 */
function describeFactoryCause(error: unknown): { name: string; code: string | undefined } {
  if (typeof error === 'object' && error !== null) {
    const candidate = error as { name?: unknown; code?: unknown }
    const name = typeof candidate.name === 'string' && candidate.name.length > 0 ? candidate.name : 'Error'
    const code = typeof candidate.code === 'string' && candidate.code.length > 0 ? candidate.code : undefined
    return { name, code }
  }
  return { name: typeof error, code: undefined }
}

/**
 * Build the activation child-session adapter over the factory + durability
 * ports.
 *
 * @param factory - the child-session factory (the one external effect;
 *   idempotent on `(rootSessionId, instanceId)`).
 * @param durability - the session-durability barrier (UNCONDITIONAL on the
 *   fresh-create path).
 * @returns the P4-T4 adapter the provisioning coordinator consumes.
 */
export function createActivationChildAdapter(
  factory: ChildSessionFactoryPort,
  durability: SessionDurabilityPort,
): AgentFactoryAdapter {
  return {
    async createChildSession(request: CreateChildSessionRequest): Promise<CreateChildSessionResult> {
      let childSessionId: string
      try {
        const result = await factory.createChildSession({
          rootSessionId: request.rootSessionId,
          instanceId: request.instanceId,
          templateId: request.templateId,
          label: request.label,
          ...(request.workspace !== undefined ? { workspace: request.workspace } : {}),
        })
        childSessionId = result.childSessionId
      } catch (error) {
        // Round 187 (the taxonomy fix measured on v0.3.0-trial.43): step 13 is
        // ALSO where the governed realm is compiled and the member's service
        // product is installed, so a policy/install REFUSAL reaches this
        // catch — a typed error carrying its own closed code (e.g. the
        // `MEMBER_ASK_UNENFORCEABLE` install refusal). That is not a factory
        // fault and must not be reported as one: the cause's identity is
        // preserved verbatim in `details` (`causeCode` / `causeName`) so the
        // one wire mapping (`admission/gate.ts#mapActivationError`) can name
        // it as a policy-resolution refusal instead of a durable-write
        // failure. An UNTYPED error is a genuine factory fault and keeps the
        // closed `CHILD_SESSION_CREATION_FAILED` identity (p6t1 R8).
        const cause = describeFactoryCause(error)
        throw new ActivationError(
          ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED,
          `activation: child-session creation failed for member '${request.instanceId}': ${String(error)}`,
          {
            rootSessionId: request.rootSessionId,
            instanceId: request.instanceId,
            causeName: cause.name,
            ...(cause.code !== undefined ? { causeCode: cause.code } : {}),
          },
        )
      }
      try {
        await durability.ensureDurable(childSessionId)
      } catch (error) {
        throw new ActivationError(
          ACTIVATION_ERROR_CODES.BARRIER_REJECTED,
          `activation: the session-durability barrier rejected child session '${childSessionId}' (unconditional barrier — the child artifact must be durable before the member record): ${String(error)}`,
          { childSessionId },
        )
      }
      return { childSessionId: parseChildSessionId(childSessionId) }
    },
  }
}
