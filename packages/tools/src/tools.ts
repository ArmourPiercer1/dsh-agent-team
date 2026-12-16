/**
 * P6-T6 — the model-facing team tools: the closed tool set and the factory
 * that wires it over the sanctioned runtime satellite set (SD-DEPS).
 *
 * EVERY tool delegates to the Runtime (the task-card rule — the tool layer
 * holds no team state and performs no durable write of its own):
 *
 * | tool                  | delegate to                                  |
 * | --------------------- | -------------------------------------------- |
 * | team_list_members     | facade `list-members`                        |
 * | team_list_templates   | facade `list-templates`                      |
 * | team_inspect_config   | facade `inspect-config` (instance-targeted)  |
 * | team_create_member    | facade `create-member` (SD-CREATE: unguarded)|
 * | team_delegate         | facade `delegate` (guarded on the target     |
 * |                       | instance for the continue form, SD-GUARD)    |
 * | team_follow_up        | facade `follow-up` (guarded, SD-GUARD)       |
 * | team_send_message     | messaging coordinator `sendTeamMessage`      |
 * |                       | (guarded on the recipient, SD-GUARD)         |
 * | team_report_progress  | activity ledger `recordProgress`             |
 * |                       | (guarded on the instance, SD-GUARD)          |
 * | team_request_control  | control service `requestControl` (the        |
 * |                       | approval-flow entry point: unguarded,        |
 * |                       | idempotent over the scope identity)          |
 * | team_resolve_control  | control service `resolveControl` (unguarded: |
 * |                       | authority is by SCOPE: a MEMBER only via a   |
 * |                       | case/leg-scoped ReviewCapability, never its  |
 * |                       | own operation; `decision=escalate` routes to |
 * |                       | `escalateApprovalLeg` (A4-PR5, PR4 duty b)   |
 * | team_list_pending_control | control service `listControlState`     |
 * |                       | (read-only, zero writes; the Leader sees    |
 * |                       | every open case at its current leg; an      |
 * |                       | assigned Officer its own legs — per-caller) |
 * | team_collect          | facade `work-status` (issue #1 / CCR-3: the  |
 * |                       | durable state read of admitted work units by |
 * |                       | request token — a read: unguarded, zero      |
 * |                       | writes, zero delivery)                       |
 * | team_archive_member   | facade `archive-member` (lifecycle ARCHIVED; |
 * | team_grant_permission | PR4 round 5: governance `grant_instance`       |
 * | team_revoke_permission| PR4 round 5: governance `revoke_permission`    |
 * |                       | guarded on the target, SD-GUARD; leader     |
 * |                       | only — the lifecycle-management surface)    |
 *
 * Async work execution (issue #1 / CCR-2; 2026-09-27 user ruling):
 * `team_delegate` and `team_follow_up` accept an optional `async` argument
 * and are ASYNCHRONOUS BY DEFAULT — with an ABSENT (or `true`) argument
 * the call returns once the Phase A durable admission is committed (the
 * response effect carries `workStatus: 'admitted'`, `settled: false`, NO
 * result) and the work unit runs detached in the Team runtime (its caller
 * signal no longer cancels it — CCR-4). The terminal state is read back
 * through `team_collect` (the durable member result survives a restart —
 * CCR-5). Only an EXPLICIT `async: false` engages the synchronous alpha.2
 * behavior (the call blocks through the full work chain and the effect
 * carries the `memberResult`). The 2026-09-27 user ruling supersedes the
 * CCR-1 default (absent = sync) on the MODEL-FACING surface; the facade's
 * closed `execution` field keeps its own semantics (absent = sync), which
 * the tool layer no longer relies on: it now ALWAYS sends an explicit
 * `execution` value (the model surface is the only production caller).
 *
 * The guarded work operations consult the last-mile guard IMMEDIATELY
 * before execution (see guard.ts, SD-GUARD); a blocked verdict returns the
 * closed reason with zero side effects and the runtime is never called.
 * The guard's scope key is the instance-identity namespace (guardOperation
 * parses targetInstanceId): well-formed instance ids ALWAYS consult the
 * guard and its verdict is final (SD-GUARD-NS). Tokens outside that
 * namespace (labels, template ids) are the runtime's addressing domain —
 * the tool passes them through untouched and the runtime's
 * instance-addressed resolution live-rejects them
 * (TEAM_RUNTIME_ACTION_ADDRESSING_REJECTED, G6 E2), which never executes.
 *
 * Results are lossless JSON ({@link TeamToolsResult}): typed business
 * rejections and guard blocks settle as results (the model sees them as
 * normal control flow); only unexpected errors throw (the host pipeline
 * marks them as tool errors).
 *
 * @module @dsh-agent-team/tools/tools
 */

import {
  ACTION_NAMES,
  PROGRESS_VALUES,
  isTeamRuntimeError,
} from '../../runtime/admission/index.js'
import type { ProgressValue } from '../../runtime/admission/index.js'
import {
  CONTROL_DECISION_VALUES,
  CONTROL_REVIEW_ACTIONS,
  CURRENT_LEG_TRANSFER_CAUSES,
  CONTROL_REQUEST_KIND_VALUES,
  isControlError,
} from '../../runtime/control/index.js'
import type {
  ControlRequestKind,
  ControlRequestRecord,
  ControlService,
} from '../../runtime/control/index.js'
import { isMessagingError } from '../../runtime/messaging/index.js'
// A5b (r141): the ONE non-terminal permission-mutation arm. Imported as a named
// constant so the tool result's two-step hint cannot drift from the governance
// lane's spelling.
import { PERMISSION_MUTATION_PENDING_REASON } from '../../runtime/governance/index.js'
import {
  ACTIVITY_ERROR_CODES,
  isActivityError,
} from '../../runtime/activity/index.js'
import { createHash } from 'node:crypto'
import {
  isArgsRecord,
  isTeamToolArgsError,
  optionalStringField,
  requireStringField,
  validateRequestToken,
} from './tokens.js'
import {
  TEAM_TOOL_ARCHIVE_NOT_LEADER,
  TEAM_TOOL_PERMISSION_CANONICALIZE_FAILED,
  TEAM_TOOL_PERMISSION_NOT_LEADER,
  TEAM_TOOL_PERMISSION_UNWIRED,
  TEAM_TOOL_SHELL_TASK_NOT_MEMBER,
  TEAM_TOOL_SHELL_TASK_UNWIRED,
  TEAM_TOOL_BAD_ARGUMENTS,
  TEAM_TOOL_CALLER_ROOT_MISMATCH,
  TEAM_TOOL_CALLER_UNRESOLVED,
  TEAM_TOOL_PENDING_LIST_NOT_LEADER,
  TEAM_TOOL_REQUEST_TOKEN_MAX_LENGTH,
  TeamToolArgsError,
} from './tokens.js'
import { INSTANCE_ID_PATTERN, LEADER_INSTANCE_ID } from '../../contracts/src/index.js'
import type { RemoteSafeJsonValue } from '../../contracts/src/index.js'
import { consultGuard } from './guard.js'
import type {
  PendingControlDecisionRow,
  PendingControlRecord,
  TeamShellTaskPort,
  TeamToolDefinition,
  TeamToolExecContext,
  TeamToolsOptions,
  TeamToolsResult,
} from './types.js'
import type {
  ActionCaller,
  TeamRuntimeActionOutcome,
  TeamRuntimeActionRequest,
} from '../../runtime/admission/index.js'
import type { SendTeamMessageOutcome } from '../../runtime/messaging/index.js'
import type {
  ControlGuardOperationOptions,
  ControlWaitSignal,
} from '../../runtime/control/index.js'

/** The maximum root-session-id length accepted by the tool layer. */
const ROOT_SESSION_MAX_LENGTH = 255
/** The maximum message-body length accepted by the tool layer. */
const BODY_MAX_LENGTH = 8192
/** The maximum subject / summary / last-action lengths (durable bounds). */
const SUBJECT_MAX_LENGTH = 256
const SUMMARY_MAX_LENGTH = 512
const LAST_ACTION_MAX_LENGTH = 256
const CORRELATION_MAX_LENGTH = 128
const TASK_SUMMARY_MAX_LENGTH = 512
const WORK_PROMPT_MAX_LENGTH = 16384
const ATTACHED_CONTEXT_MAX_LENGTH = 32768
const LABEL_MAX_LENGTH = 256
const TEMPLATE_ID_MAX_LENGTH = 256
const INSTANCE_ID_MAX_LENGTH = 256
const ACTION_NAME_MAX_LENGTH = 128
const TOOL_NAME_MAX_LENGTH = 128
const REQUEST_ID_MAX_LENGTH = 128
const NOTE_MAX_LENGTH = 256

/** C1 — the pending-control list bounds (the first narrow version: no
 *  query language, only the `limit` clamp). */
const PENDING_LIST_LIMIT_DEFAULT = 50
const PENDING_LIST_LIMIT_MIN = 1
const PENDING_LIST_LIMIT_MAX = 100

/** R153 (R149-D2) — how many of the Leader's most recent durable decisions the
 *  pending-control read also reports. Small on purpose: this answers "who
 *  decided the leg I just saw consumed", not "show me the whole history". */
const PENDING_DECISION_HISTORY_LIMIT = 10

// --- shared argument descriptions (model-facing) ---------------------------------

const ROOT_SESSION_ID_ARG = {
  type: 'string',
  description:
    'The TeamSession (root session) id this operation belongs to.',
}
const REQUEST_TOKEN_ARG = {
  type: 'string',
  description:
    'A token unique to THIS logical operation (non-empty, max 128 chars). Reuse the exact same token only when retrying the same logical operation; never reuse it for a different one.',
}
const ASYNC_ARG = {
  type: 'boolean',
  description:
    'Optional (default true when omitted): the DEFAULT is ASYNCHRONOUS — with no argument the call returns as soon as the durable admission is committed (the response effect carries workStatus "admitted", settled false, and NO member result); the terminal result is then read back with team_collect. Pass async: false for the synchronous behavior (the call blocks until the work unit settles and the response carries the member result — reserve it for work you know will not wait on a leader approval, which the Leader cannot resolve from inside a blocked turn).',
}
const REQUEST_TOKENS_ARG = {
  type: 'array',
  items: { type: 'string' },
  description:
    'The work request tokens to read: the requestToken each team_delegate / team_follow_up call was given (1..64 non-empty strings, max 128 chars each).',
}
const TARGET_INSTANCE_ARG = {
  type: 'string',
  description: 'The member INSTANCE id the operation is addressed to (labels and template ids are rejected).',
}
const LABEL_ARG = {
  type: 'string',
  description: 'A short human-readable label for the new member instance (non-empty).',
}

// --- error mapping ----------------------------------------------------------------

/**
 * Map one typed runtime/control/messaging/activity/tool-layer error to the
 * `rejected` result; return `undefined` for anything else (the caller
 * rethrows unexpected errors).
 */
function rejectFromError(error: unknown): TeamToolsResult | undefined {
  if (isTeamRuntimeError(error)) {
    return {
      status: 'rejected',
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    }
  }
  if (isControlError(error)) {
    return {
      status: 'rejected',
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    }
  }
  if (isMessagingError(error)) {
    return {
      status: 'rejected',
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    }
  }
  if (isActivityError(error)) {
    return {
      status: 'rejected',
      code: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    }
  }
  if (isTeamToolArgsError(error)) {
    return {
      status: 'rejected',
      code: TEAM_TOOL_BAD_ARGUMENTS,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    }
  }
  return undefined
}

// --- caller resolution -------------------------------------------------------------

type CallerResolution =
  | {
      readonly ok: true
      readonly caller: ActionCaller
      /** The owning team root of the calling session (P0: the root
       *  equality gate compares it against the requested root). */
      readonly rootSessionId: string
    }
  | { readonly ok: false; readonly result: TeamToolsResult }

/**
 * Resolve the calling authority + owning root from the execution context
 * (SD-CALLER): the calling agent's session id through the injected
 * resolver; any failure (or a malformed resolver answer that omits the
 * owning root) settles as a `rejected` result (the runtime is never
 * called).
 */
async function resolveToolCaller(
  options: TeamToolsOptions,
  exec: TeamToolExecContext,
): Promise<CallerResolution> {
  const agent = exec.agent
  const agentId = agent === undefined ? undefined : agent.id
  const sessionId =
    agentId === undefined ? undefined : typeof agentId === 'string' ? agentId : String(agentId)
  if (sessionId === undefined || sessionId.length === 0) {
    return {
      ok: false,
      result: {
        status: 'rejected',
        code: TEAM_TOOL_CALLER_UNRESOLVED,
        message:
          'team-tools: the tool execution carries no calling agent session; a team caller cannot be resolved',
      },
    }
  }
  try {
    const resolved = await options.resolveCaller(sessionId)
    if (
      resolved === null ||
      typeof resolved !== 'object' ||
      typeof resolved.rootSessionId !== 'string' ||
      resolved.rootSessionId.length === 0
    ) {
      return {
        ok: false,
        result: {
          status: 'rejected',
          code: TEAM_TOOL_CALLER_UNRESOLVED,
          message: `team-tools: the caller resolver for session '${sessionId}' returned no owning team root; the caller-root binding fails closed`,
        },
      }
    }
    return { ok: true, caller: resolved.caller, rootSessionId: resolved.rootSessionId }
  } catch (error) {
    return {
      ok: false,
      result: {
        status: 'rejected',
        code: TEAM_TOOL_CALLER_UNRESOLVED,
        message: `team-tools: cannot resolve a team caller for session '${sessionId}': ${
          error instanceof Error ? error.message : String(error)
        }`,
      },
    }
  }
}

// --- execution core -----------------------------------------------------------------

/** One validated call in flight (common fields shared by every tool). */
interface ToolCallContext {
  readonly options: TeamToolsOptions
  readonly toolName: string
  readonly rootSessionId: string
  readonly requestToken: string
  readonly caller: ActionCaller
  readonly signal?: unknown
}

/**
 * Run one GUARDED work operation (SD-GUARD / SD-GUARD-NS):
 *
 * - a well-formed instance id ALWAYS consults the last-mile guard for the
 *   exact scope first; a blocked verdict returns the closed reason and the
 *   runtime/satellite is never called;
 * - a token outside the instance-identity namespace (a label, a template
 *   id, anything parseInstanceId rejects) cannot form a guard scope — the
 *   guard would throw CONTROL_GUARD_MALFORMED. It is routed straight to
 *   the delegate, whose instance-addressed resolution live-rejects it
 *   (ACTION_ADDRESSING_REJECTED); such a target can never execute.
 */
async function executeGuarded(
  ctx: ToolCallContext,
  targetInstanceId: string,
  actionName: string,
  execute: () => Promise<TeamToolsResult>,
): Promise<TeamToolsResult> {
  if (INSTANCE_ID_PATTERN.test(targetInstanceId)) {
    // A6-STOP-FENCE (owner ruling A, 2026-11-09): this branch is the
    // TEAM-TOOLS guarded path. It used to consult the guard with no
    // cancellation signal (the signal was only forwarded to the runtime
    // action below), so a Stop could not fence its consumption. The SAME
    // invocation signal the tool pipeline already carries now rides the
    // guard's optional second argument; absent it, behaviour is unchanged.
    const guardOptions: ControlGuardOperationOptions | undefined =
      ctx.signal === undefined
        ? undefined
        : { signal: ctx.signal as ControlWaitSignal }
    const decision = await consultGuard(ctx.options.controlService, {
      rootSessionId: ctx.rootSessionId,
      targetInstanceId,
      actionName,
      toolName: ctx.toolName,
      correlation: ctx.requestToken,
    }, guardOptions)
    if (!decision.proceed) {
      return {
        status: 'blocked',
        toolName: ctx.toolName,
        correlation: ctx.requestToken,
        reason: decision.reason,
        ...(decision.requestId !== undefined ? { requestId: decision.requestId } : {}),
        ...(decision.decisionSequence !== undefined
          ? { decisionSequence: decision.decisionSequence }
          : {}),
      }
    }
  }
  return execute()
}

async function performRuntimeAction(
  ctx: ToolCallContext,
  request: Parameters<TeamToolsOptions['teamRuntime']['performAction']>[0],
): Promise<TeamRuntimeActionOutcome> {
  return ctx.options.teamRuntime.performAction({
    ...request,
    ...(ctx.signal !== undefined ? { signal: ctx.signal } : {}),
  })
}

/** Project one facade outcome to the `executed` result (lossless). */
function toExecutedResult(outcome: TeamRuntimeActionOutcome): TeamToolsResult {
  return {
    status: 'executed',
    action: outcome.action,
    rootSessionId: outcome.rootSessionId,
    callerRole: outcome.callerRole,
    ...(outcome.targetInstanceId !== undefined
      ? { targetInstanceId: outcome.targetInstanceId }
      : {}),
    effect: outcome.effect,
    requestToken: outcome.requestToken,
  }
}

/** Project one messaging outcome to the `delivered` result (lossless). */
function toDeliveredResult(outcome: SendTeamMessageOutcome): TeamToolsResult {
  return {
    status: 'delivered',
    rootSessionId: outcome.rootSessionId,
    action: outcome.action,
    callerRole: outcome.callerRole,
    recipientInstanceId: outcome.recipientInstanceId,
    deliveryMode: outcome.deliveryMode,
    deliveredToInstanceId: outcome.deliveredToInstanceId,
    deliveredToSessionId: outcome.deliveredToSessionId,
    factSequence: outcome.factSequence,
    deliveredSequence: outcome.deliveredSequence,
    requestToken: outcome.requestToken,
    // issue #871: the acceptance-instant landing, OPTIONAL end to end. A port
    // that cannot tell leaves all three absent (never a fabricated `false`).
    ...(outcome.landingTarget !== undefined ? { landingTarget: outcome.landingTarget } : {}),
    ...(outcome.recipientStatusAtAcceptance !== undefined
      ? { recipientStatusAtAcceptance: outcome.recipientStatusAtAcceptance }
      : {}),
    ...(outcome.queuedBehindOpenTurn !== undefined
      ? { queuedBehindOpenTurn: outcome.queuedBehindOpenTurn }
      : {}),
  }
}

// --- the tool specs -----------------------------------------------------------------

interface ToolSpec {
  readonly name: string
  readonly description: string
  readonly properties: Record<string, unknown>
  readonly required: readonly string[]
  readonly run: (ctx: ToolCallContext, args: Record<string, unknown>) => Promise<TeamToolsResult>
}

/**
 * Wrap one spec in the registered definition: the common validation
 * (arguments object, rootSessionId, requestToken), the caller resolution
 * + the P0 caller-root binding gate (the caller session's owning root
 * must equal the requested root — a cross-root caller is rejected typed
 * before any downstream effect), and the typed-error mapping.
 */
function makeDefinition(
  options: TeamToolsOptions,
  spec: ToolSpec,
): TeamToolDefinition {
  return {
    name: spec.name,
    description: spec.description,
    parameters: {
      type: 'object',
      properties: spec.properties,
      required: [...spec.required],
      additionalProperties: false,
    },
    output: {
      schema: { type: 'object' },
      render(_args, value) {
        return [{ type: 'text', text: JSON.stringify(value) }]
      },
    },
    async execute(args: unknown, exec: TeamToolExecContext): Promise<TeamToolsResult> {
      try {
        if (!isArgsRecord(args)) {
          throw new TeamToolArgsError('team-tools: the tool arguments must be a JSON object')
        }
        const rootSessionId = requireStringField(
          args,
          'rootSessionId',
          ROOT_SESSION_MAX_LENGTH,
        )
        const requestToken = validateRequestToken(args)
        const callerResolution = await resolveToolCaller(options, exec)
        if (!callerResolution.ok) return callerResolution.result
        // P0 (caller-root binding): the calling session's OWNING root must
        // equal the requested root — enforced here, at the ONE common
        // entry of every team tool, BEFORE `spec.run` and therefore before
        // any downstream effect (ControlService read/write, TeamRuntime,
        // messaging, activity). Every Team's leader resolves to the shared
        // `inst-leader` identity, so without this gate a Leader of Team A
        // addressing root B would be re-validated against Team B's rows as
        // Team B's leader (read / resolve / request on the wrong team).
        if (callerResolution.rootSessionId !== rootSessionId) {
          return {
            status: 'rejected',
            code: TEAM_TOOL_CALLER_ROOT_MISMATCH,
            message: `team-tools: caller session belongs to Team root '${callerResolution.rootSessionId}', but the tool request targets root '${rootSessionId}'`,
            details: {
              callerRootSessionId: callerResolution.rootSessionId,
              requestedRootSessionId: rootSessionId,
            },
          }
        }
        const ctx: ToolCallContext = {
          options,
          toolName: spec.name,
          rootSessionId,
          requestToken,
          caller: callerResolution.caller,
          signal: exec.signal,
        }
        return await spec.run(ctx, args)
      } catch (error) {
        const mapped = rejectFromError(error)
        if (mapped !== undefined) return mapped
        throw error
      }
    },
  }
}

// --- the closed team tools (set grew through the series; see TeamToolSet doc) ---

function listMembersSpec(): ToolSpec {
  return {
    name: 'team_list_members',
    description:
      'List every member instance of the team with its template id, label, lifecycle state, and bound child session id.',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
    },
    required: ['rootSessionId', 'requestToken'],
    async run(ctx) {
      const outcome = await performRuntimeAction(ctx, {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.LIST_MEMBERS,
        caller: ctx.caller,
        requestToken: ctx.requestToken,
      })
      return toExecutedResult(outcome)
    },
  }
}

function listTemplatesSpec(): ToolSpec {
  return {
    name: 'team_list_templates',
    description:
      "List the member templates of the team's bound blueprint (template id, display name, context policy).",
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
    },
    required: ['rootSessionId', 'requestToken'],
    async run(ctx) {
      const outcome = await performRuntimeAction(ctx, {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.LIST_TEMPLATES,
        caller: ctx.caller,
        requestToken: ctx.requestToken,
      })
      return toExecutedResult(outcome)
    },
  }
}

function inspectConfigSpec(): ToolSpec {
  return {
    name: 'team_inspect_config',
    description:
      'Inspect the effective policy configuration of ONE member instance. ' +
      '`effective` = the per-capability effective policy view over model / tools / skills / mcp (the values after overlay and external facts). The generic `permissions` cell is NOT surfaced (pre-alpha3 PR-F, plan §F.4): it is a legacy five-domain cell, and the alpha.2 operation-permission authority is the independent `operationPermissions` field below. ' +
      '`operationPermissions` = the ACTUAL static parameter-aware operation-permission policy enforced by alpha.2 for this instance (the bound template capabilities.permissions: default plus allow/ask/deny rules as stored, plus the managedTools and resourceKinds vocabulary; `mode: "absent"` when the template declares no permissions). ' +
      '`policyState` = the committed PolicyState (the SAME durable read the live boundary and the host projection use: the last committed transition in commit order, or the implicit blueprint default; carries the stateId, source, per-capability cells, and the committing transition origin when durable). ' +
      '`requirement` = the DURABLE requirement facts (the same records the runtime RequirementAuthority consumes: the compatibility verdict + the latest optional-requirement consents + the latest template-availability facts). ' +
      '`recovery` = the DERIVED recovery state (the currently open recovery incidents, the last closed incident per scope, and the `active` flag — derived from the durable PR-E incident facts; no durable "recovery" flag exists).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      targetInstanceId: TARGET_INSTANCE_ARG,
    },
    required: ['rootSessionId', 'requestToken', 'targetInstanceId'],
    async run(ctx, args) {
      const targetInstanceId = requireStringField(args, 'targetInstanceId', INSTANCE_ID_MAX_LENGTH)
      const outcome = await performRuntimeAction(ctx, {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.INSPECT_CONFIG,
        caller: ctx.caller,
        targetInstanceId,
        requestToken: ctx.requestToken,
      })
      return toExecutedResult(outcome)
    },
  }
}

function createMemberSpec(): ToolSpec {
  return {
    name: 'team_create_member',
    description:
      'Create a NEW member instance from a blueprint template (explicit creation; the activation authority enforces quota, envelope, and gates).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      delegationTemplateId: {
        type: 'string',
        description: 'The blueprint template id the new member is created from.',
      },
      label: LABEL_ARG,
      groupId: { type: 'string', description: 'Optional group id for the new member.' },
      workspace: {
        type: 'string',
        description: 'Optional workspace path override for the new member.',
      },
    },
    required: ['rootSessionId', 'requestToken', 'delegationTemplateId', 'label'],
    async run(ctx, args) {
      const delegationTemplateId = requireStringField(args, 'delegationTemplateId', TEMPLATE_ID_MAX_LENGTH)
      const label = requireStringField(args, 'label', LABEL_MAX_LENGTH)
      const payload: Record<string, unknown> = { label }
      const groupId = optionalStringField(args, 'groupId', 256)
      if (groupId !== undefined) payload.groupId = groupId
      const workspace = optionalStringField(args, 'workspace', 512)
      if (workspace !== undefined) payload.workspace = workspace
      const request: TeamRuntimeActionRequest = {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.CREATE_MEMBER,
        caller: ctx.caller,
        delegationTemplateId,
        requestToken: ctx.requestToken,
        payload,
      }
      const outcome = await performRuntimeAction(ctx, request)
      return toExecutedResult(outcome)
    },
  }
}

function delegateSpec(): ToolSpec {
  return {
    name: 'team_delegate',
    description:
      'Delegate work: either create a NEW member from a template and admit the work on it, or admit new work on an EXISTING member instance. Provide exactly one of delegationTemplateId / delegationInstanceId. Asynchronous by default: with no async argument the work is admitted durably and the call returns immediately (the response carries the admission receipt — workStatus "admitted", settled false, no result); read the terminal result back with team_collect (the same request token). Pass async: false for the synchronous behavior (the call returns when the work unit has settled and the member result is in the response).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      delegationTemplateId: {
        type: 'string',
        description: 'Present: create a new member from this template and delegate to it.',
      },
      delegationInstanceId: {
        type: 'string',
        description: 'Present: delegate new work to this existing member instance (its persistent context is kept).',
      },
      label: LABEL_ARG,
      groupId: { type: 'string', description: 'Optional group id for a new member.' },
      workspace: {
        type: 'string',
        description: 'Optional workspace path override for a new member.',
      },
      taskSummary: {
        type: 'string',
        description: 'Optional short summary of the delegated work unit (audit context).',
      },
      prompt: {
        type: 'string',
        description:
          "REQUIRED: the exact work prompt delivered (model-visible) to the member's bound child session. No default inheritance from the caller or sibling transcripts.",
      },
      attachedContext: {
        type: 'string',
        description: 'Optional explicit context attached to the work unit and delivered with the prompt.',
      },
      async: ASYNC_ARG,
    },
    required: ['rootSessionId', 'requestToken', 'label', 'prompt'],
    async run(ctx, args) {
      const label = requireStringField(args, 'label', LABEL_MAX_LENGTH)
      const prompt = requireStringField(args, 'prompt', WORK_PROMPT_MAX_LENGTH)
      const templateId = optionalStringField(args, 'delegationTemplateId', TEMPLATE_ID_MAX_LENGTH)
      const instanceId = optionalStringField(args, 'delegationInstanceId', INSTANCE_ID_MAX_LENGTH)
      if (templateId === undefined && instanceId === undefined) {
        throw new TeamToolArgsError(
          "team-tools: delegate requires exactly one of delegationTemplateId / delegationInstanceId",
        )
      }
      if (templateId !== undefined && instanceId !== undefined) {
        throw new TeamToolArgsError(
          "team-tools: delegate accepts exactly one of delegationTemplateId / delegationInstanceId, not both",
        )
      }
      const payload: Record<string, unknown> = { label, prompt }
      const groupId = optionalStringField(args, 'groupId', 256)
      if (groupId !== undefined) payload.groupId = groupId
      const workspace = optionalStringField(args, 'workspace', 512)
      if (workspace !== undefined) payload.workspace = workspace
      const taskSummary = optionalStringField(args, 'taskSummary', TASK_SUMMARY_MAX_LENGTH)
      if (taskSummary !== undefined) payload.taskSummary = taskSummary
      const attachedContext = optionalStringField(
        args,
        'attachedContext',
        ATTACHED_CONTEXT_MAX_LENGTH,
      )
      if (attachedContext !== undefined) payload.attachedContext = attachedContext
      // 2026-09-27 user ruling (supersedes CCR-1 on the model surface):
      // an ABSENT `async` argument is the ASYNCHRONOUS default; only an
      // EXPLICIT `async: false` engages the synchronous alpha.2 path.
      const execution = args['async'] === false ? 'sync' as const : 'async' as const
      const request: TeamRuntimeActionRequest = {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.DELEGATE,
        caller: ctx.caller,
        requestToken: ctx.requestToken,
        payload,
        ...(templateId !== undefined ? { delegationTemplateId: templateId } : {}),
        ...(instanceId !== undefined ? { delegationInstanceId: instanceId } : {}),
        // issue #1 / CCR-2: the closed execution-mode field — always set
        // explicitly by the tool layer (absent = the facade's own default
        // sync, CCR-1, no longer reachable through the model surface).
        execution,
      }
      const execute = async (): Promise<TeamToolsResult> =>
        toExecutedResult(await performRuntimeAction(ctx, request))
      // The continue form admits work on an EXISTING instance: it is guarded
      // on that target (SD-GUARD); the create form has no existing target
      // (SD-CREATE: the activation authority is the gate).
      if (instanceId !== undefined) {
        return executeGuarded(ctx, instanceId, ACTION_NAMES.DELEGATE, execute)
      }
      return execute()
    },
  }
}

function followUpSpec(): ToolSpec {
  return {
    name: 'team_follow_up',
    description:
      'Admit a follow-up work unit on an EXISTING member instance (persistent delegation: the same bound child session is kept). Asynchronous by default: with no async argument the work is admitted durably and the call returns immediately (the response carries the admission receipt — workStatus "admitted", settled false, no result); read the terminal result back with team_collect (the same request token). Pass async: false for the synchronous behavior (the call returns when the work unit has settled and the member result is in the response).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      targetInstanceId: TARGET_INSTANCE_ARG,
      taskSummary: {
        type: 'string',
        description: 'Optional short summary of the follow-up work unit (audit context).',
      },
      prompt: {
        type: 'string',
        description:
          "REQUIRED: the exact follow-up work prompt delivered (model-visible) to the member's bound child session. No default inheritance from the caller or sibling transcripts.",
      },
      attachedContext: {
        type: 'string',
        description: 'Optional explicit context attached to the work unit and delivered with the prompt.',
      },
      async: ASYNC_ARG,
    },
    required: ['rootSessionId', 'requestToken', 'targetInstanceId', 'prompt'],
    async run(ctx, args) {
      const targetInstanceId = requireStringField(args, 'targetInstanceId', INSTANCE_ID_MAX_LENGTH)
      const prompt = requireStringField(args, 'prompt', WORK_PROMPT_MAX_LENGTH)
      const payload: Record<string, unknown> = { prompt }
      const taskSummary = optionalStringField(args, 'taskSummary', TASK_SUMMARY_MAX_LENGTH)
      if (taskSummary !== undefined) payload.taskSummary = taskSummary
      const attachedContext = optionalStringField(
        args,
        'attachedContext',
        ATTACHED_CONTEXT_MAX_LENGTH,
      )
      if (attachedContext !== undefined) payload.attachedContext = attachedContext
      // 2026-09-27 user ruling (supersedes CCR-1 on the model surface):
      // an ABSENT `async` argument is the ASYNCHRONOUS default; only an
      // EXPLICIT `async: false` engages the synchronous alpha.2 path.
      const execution = args['async'] === false ? 'sync' as const : 'async' as const
      return executeGuarded(ctx, targetInstanceId, ACTION_NAMES.FOLLOW_UP, async () =>
        toExecutedResult(
          await performRuntimeAction(ctx, {
            rootSessionId: ctx.rootSessionId,
            action: ACTION_NAMES.FOLLOW_UP,
            caller: ctx.caller,
            targetInstanceId,
            requestToken: ctx.requestToken,
            payload,
            // issue #1 / CCR-2: the closed execution-mode field — always
            // set explicitly by the tool layer (absent = the facade's own
            // default sync, CCR-1, no longer reachable through the model
            // surface).
            execution,
          }),
        ),
      )
    },
  }
}

function collectSpec(): ToolSpec {
  return {
    name: 'team_collect',
    description:
      'Read the durable state of admitted work units by their request tokens (the async work-status read-back): each token reports running (the async continuation is still in flight, or the chain crashed before settlement — a same-token re-delegate RESUMES the unit instead of admitting a second one) or the terminal member result (succeeded / failed / unavailable, served verbatim from the durable settlement fact). Read-only: it writes nothing and delivers nothing. For a RUNNING unit it also reports the last observed activity of the child session (lastActivityAt / lastActivityKind), any standing LLM failure (lastStepFailure with its code) and stalledForMs — the difference between actively working and wedged in a dead stream.',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      requestTokens: REQUEST_TOKENS_ARG,
    },
    required: ['rootSessionId', 'requestToken', 'requestTokens'],
    async run(ctx, args) {
      const raw = args['requestTokens']
      if (!Array.isArray(raw) || raw.length === 0 || raw.length > 64) {
        throw new TeamToolArgsError(
          'team-tools: argument \'requestTokens\' must be a non-empty array of at most 64 work request tokens',
        )
      }
      const requestTokens: string[] = []
      for (const token of raw) {
        if (typeof token !== 'string' || token.length === 0) {
          throw new TeamToolArgsError(
            "team-tools: argument 'requestTokens' entries must be non-empty strings",
          )
        }
        if (token.length > TEAM_TOOL_REQUEST_TOKEN_MAX_LENGTH) {
          throw new TeamToolArgsError(
            `team-tools: argument 'requestTokens' entries exceed ${TEAM_TOOL_REQUEST_TOKEN_MAX_LENGTH} characters`,
            { length: token.length },
          )
        }
        requestTokens.push(token)
      }
      const outcome = await performRuntimeAction(ctx, {
        rootSessionId: ctx.rootSessionId,
        action: ACTION_NAMES.WORK_STATUS,
        caller: ctx.caller,
        requestToken: ctx.requestToken,
        payload: { requestTokens },
      })
      return toExecutedResult(outcome)
    },
  }
}

function sendMessageSpec(): ToolSpec {
  return {
    name: 'team_send_message',
    description:
      'Send one message to a member instance (instance-addressed; the relay policy mediates through the leader where required). The recipient receives ordinary attributed input on its bound session. The receipt says WHERE the input landed: queuedBehindOpenTurn / queuedAtIndex plus visibleAfterTurnEnd mean a recipient that was already running cannot show it to its model until that turn ends.',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      recipientInstanceId: TARGET_INSTANCE_ARG,
      body: {
        type: 'string',
        description: 'The message body (non-empty, max 8192 chars; stored verbatim).',
      },
      subject: {
        type: 'string',
        description: 'Optional subject (non-empty, max 256 chars).',
      },
    },
    required: ['rootSessionId', 'requestToken', 'recipientInstanceId', 'body'],
    async run(ctx, args) {
      const recipientInstanceId = requireStringField(args, 'recipientInstanceId', INSTANCE_ID_MAX_LENGTH)
      const body = requireStringField(args, 'body', BODY_MAX_LENGTH)
      const subject = optionalStringField(args, 'subject', SUBJECT_MAX_LENGTH)
      return executeGuarded(ctx, recipientInstanceId, ACTION_NAMES.SEND_MESSAGE, async () =>
        toDeliveredResult(
          await ctx.options.messaging.sendTeamMessage({
            rootSessionId: ctx.rootSessionId,
            caller: ctx.caller,
            recipientInstanceId,
            body,
            ...(subject !== undefined ? { subject } : {}),
            requestToken: ctx.requestToken,
          }),
        ),
      )
    },
  }
}

function reportProgressSpec(): ToolSpec {
  return {
    name: 'team_report_progress',
    description:
      'Report progress on one work subject of a member instance (in-progress | completed | blocked; the per-subject sequence is derived from the durable ledger, with one bounded retry on a stale sequence).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      instanceId: TARGET_INSTANCE_ARG,
      subject: {
        type: 'string',
        description: 'The telemetry subject (the work lane within the instance; max 256 chars).',
      },
      progress: {
        type: 'string',
        enum: [...PROGRESS_VALUES],
        description: 'The closed status: in-progress | completed | blocked.',
      },
      summary: {
        type: 'string',
        description: 'Optional progress summary (max 512 chars).',
      },
      lastAction: {
        type: 'string',
        description: 'Optional last-action label (max 256 chars).',
      },
      correlation: {
        type: 'string',
        description: 'Optional work-unit tag (max 128 chars).',
      },
    },
    required: ['rootSessionId', 'requestToken', 'instanceId', 'subject', 'progress'],
    async run(ctx, args) {
      const instanceId = requireStringField(args, 'instanceId', INSTANCE_ID_MAX_LENGTH)
      const subject = requireStringField(args, 'subject', SUBJECT_MAX_LENGTH)
      const progress = requireStringField(args, 'progress', 32)
      if (!isProgressValue(progress)) {
        throw new TeamToolArgsError(
          "team-tools: argument 'progress' must be one of in-progress | completed | blocked",
          { progress },
        )
      }
      const summary = optionalStringField(args, 'summary', SUMMARY_MAX_LENGTH)
      const lastAction = optionalStringField(args, 'lastAction', LAST_ACTION_MAX_LENGTH)
      const correlation = optionalStringField(args, 'correlation', CORRELATION_MAX_LENGTH)
      const ledger = ctx.options.activity
      const nextSequence = (): number =>
        ledger
          .listActivityFacts({
            rootSessionId: ctx.rootSessionId,
            instanceId,
            subject,
          })
          .reduce((max, row) => Math.max(max, row.sequence), 0) + 1
      const base = {
        rootSessionId: ctx.rootSessionId,
        caller: ctx.caller,
        instanceId,
        subject,
        progress,
        requestToken: ctx.requestToken,
        ...(summary !== undefined ? { summary } : {}),
        ...(lastAction !== undefined ? { lastAction } : {}),
        ...(correlation !== undefined ? { correlation } : {}),
      }
      const recorded = async (): Promise<TeamToolsResult> => {
        // Form the receipt from validated primitives before committing. Never expose
        // the provider's row (or touch its properties after the durable write).
        const row = { subject, sequence: nextSequence(), progress, requestToken: ctx.requestToken }
        await ledger.recordProgress({ ...base, sequence: row.sequence })
        return {
          status: 'progress-recorded',
          rootSessionId: ctx.rootSessionId,
          instanceId,
          row,
        }
      }
      return executeGuarded(ctx, instanceId, ACTION_NAMES.REPORT_PROGRESS, async () => {
        try {
          return await recorded()
        } catch (error) {
          // One bounded retry on a stale per-subject sequence (another
          // reporter advanced the lane between read and write); a fresh
          // head read is the recovery. Anything else rethrows typed.
          if (
            isActivityError(error) &&
            error.code === ACTIVITY_ERROR_CODES.ACTIVITY_SEQUENCE_STALE
          ) {
            return recorded()
          }
          throw error
        }
      })
    },
  }
}

/**
 * The CANONICAL identity of one shell-task execution (2026-12-11, found in
 * review): what a one-shot allow is actually bound to.
 *
 * WHY THE FINGERPRINT IS THE BINDING. The durable control scope is
 * `{root, subject, actionName, toolName, correlation, operationFingerprint}`
 * and the last-mile guard treats "both fingerprints absent" as a MATCH. So a
 * request row that carries no fingerprint authorizes ANY payload on ANY
 * locator: a Member holding one authored `ask` could file one request, get one
 * allow, and spend it on a different directory, a different command, a
 * different timeout or a background variant — and the Leader who allowed it
 * never saw a target. The fingerprint closes that: it is computed from the
 * execution effect, so a different effect is a different approval.
 *
 * WHAT IS IN IT (the ruling at `docs/design/25-single-call-permission.md`,
 * appendix three: workdir, background flag, sandbox mode/access, explicit
 * timeout) and what is NOT: the `reason`/`summary` prose never enters — two
 * descriptions of the same execution must yield the same fingerprint, or
 * editing one sentence would invalidate an approval the Leader already made.
 * Declared values enter verbatim, so a run whose declared workdir differs from
 * the approved one is a different fingerprint even when the two resolve to the
 * same absolute path (stricter than the ruling, never looser).
 *
 * @param input - the execution effect: tool, command, locator, access axis and
 *   the three optional payload fields.
 * @returns `sha256:<64 hex>` over the canonical tuple.
 */
export function shellTaskFingerprint(input: {
  readonly tool: string
  readonly command: string
  readonly locator: string
  readonly access: 'read' | 'write'
  readonly workdir: string | null
  readonly runInBackground: boolean | null
  readonly timeoutMs: number | null
}): string {
  const canonical = JSON.stringify([
    'shell-task-fingerprint/1',
    input.tool,
    input.locator,
    input.access,
    input.workdir,
    input.runInBackground,
    input.timeoutMs,
    input.command,
  ])
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`
}

/**
 * Read the ONE execution tuple a `team_shell_ask` call declares, or the typed
 * refusal that says which field is wrong. Shared by the REQUEST side (which
 * records the fingerprint on the durable row) and the RUN side (which must
 * declare the same tuple), so BOTH sides read the same fields by the same rules
 * (unknown keys refused, blank strings refused, `timeoutMs` a positive finite
 * number). The registry parses the payload again with `closedPayload`; where the
 * two differ the registry's refusal wins and the call fails closed — a
 * fingerprint can only ever bind the tuple this reader produced.
 *
 * @param tool - the payload's tool name (`bash` is the closed set today).
 * @param payload - the tool payload object.
 * @param scope - `{locator, access}`.
 * @returns the parsed tuple, or `{code, message}`.
 */
function readShellTaskTuple(
  tool: unknown,
  payload: unknown,
  scope: unknown,
): { readonly ok: true; readonly value: { tool: string; command: string; locator: string; access: 'read' | 'write'; workdir: string | null; runInBackground: boolean | null; timeoutMs: number | null } } | { readonly ok: false; readonly code: string; readonly message: string } {
  if (tool !== 'bash') {
    return { ok: false, code: 'SHELL_TASK_TOOL_UNSUPPORTED', message: `team-tools: the closed tool set for a shell task is ['bash']; '${String(tool)}' is refused` }
  }
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: 'team-tools: the payload must be a closed object' }
  }
  const fields = payload as Record<string, unknown>
  // The payload is a CLOSED object on both sides (`closedPayload` in the
  // registry refuses the same unknown keys), so a typo can never slip into the
  // fingerprint while the run quietly ignores it.
  const allowed = new Set(['command', 'run_in_background', 'timeoutMs', 'workdir'])
  for (const key of Object.keys(fields)) {
    if (!allowed.has(key)) {
      return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: `team-tools: unknown payload field '${key}'` }
    }
  }
  const command = fields['command']
  if (typeof command !== 'string' || command.trim() === '') {
    return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: 'team-tools: payload.command must be a non-blank string' }
  }
  const workdir = fields['workdir']
  if (workdir !== undefined && (typeof workdir !== 'string' || workdir.trim() === '')) {
    return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: 'team-tools: payload.workdir must be a non-blank string when present' }
  }
  const runInBackground = fields['run_in_background']
  if (runInBackground !== undefined && typeof runInBackground !== 'boolean') {
    return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: 'team-tools: payload.run_in_background must be a boolean when present' }
  }
  const timeoutMs = fields['timeoutMs']
  if (timeoutMs !== undefined && (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    return { ok: false, code: 'SHELL_TASK_PAYLOAD_INVALID', message: 'team-tools: payload.timeoutMs must be a positive finite number when present' }
  }
  if (scope === null || typeof scope !== 'object' || Array.isArray(scope)) {
    return { ok: false, code: 'SHELL_TASK_LOCATOR_UNBOUND', message: 'team-tools: the scope must be {locator, access}' }
  }
  const locator = (scope as Record<string, unknown>)['locator']
  const access = (scope as Record<string, unknown>)['access']
  if (typeof locator !== 'string' || locator === '' || !locator.startsWith('/')) {
    return { ok: false, code: 'SHELL_TASK_LOCATOR_UNBOUND', message: 'team-tools: scope.locator must be an absolute path' }
  }
  if (access !== 'read' && access !== 'write') {
    return { ok: false, code: 'SHELL_TASK_LOCATOR_UNBOUND', message: "team-tools: scope.access must be 'read' or 'write'" }
  }
  return {
    ok: true,
    value: {
      tool: 'bash',
      command,
      locator,
      access,
      workdir: workdir === undefined ? null : workdir,
      runInBackground: runInBackground === undefined ? null : runInBackground,
      timeoutMs: timeoutMs === undefined ? null : timeoutMs,
    },
  }
}

/** Type guard over the control request kind vocabulary. */
function isControlRequestKind(value: string): value is ControlRequestKind {
  return (CONTROL_REQUEST_KIND_VALUES as readonly string[]).includes(value)
}

/** Type guard over the progress value vocabulary. */
function isProgressValue(value: string): value is ProgressValue {
  return (PROGRESS_VALUES as readonly string[]).includes(value)
}

function requestControlSpec(): ToolSpec {
  return {
    name: 'team_request_control',
    description:
      "Request approval for one operation scope (kind: leader-approval | user-approval | envelope-mutation). The operation stays blocked until a resolver records a decision — user-approval: the human only; envelope-mutation: the Leader or a human; leader-approval: the Leader or a human, or on an opt-in Alpha.6 team the case/leg's assigned Officer; the executor never decides its own operation. Idempotent over the scope identity: retrying with the same token returns the existing request.",
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      kind: {
        type: 'string',
        enum: [...CONTROL_REQUEST_KIND_VALUES],
        description: 'The request kind: leader-approval | user-approval | envelope-mutation.',
      },
      targetInstanceId: TARGET_INSTANCE_ARG,
      actionName: {
        type: 'string',
        description: 'The logical operation name the approval gates (max 128 chars).',
      },
      toolName: {
        type: 'string',
        description: 'Optional: the tool name the operation runs through (max 128 chars).',
      },
      summary: {
        type: 'string',
        description: 'Optional one-line summary for the resolver (max 512 chars).',
      },
      tool: {
        type: 'string',
        description:
          "The ONE tool whose payload this request covers (all-or-none with payload + scope). Recording the execution tuple is what BINDS the allow: the row's operationFingerprint is computed from it, and a later team_shell_ask run must declare the SAME tuple or be refused APPROVAL_SCOPE_MISMATCH. A request without tool+payload+scope is an UNBOUND allow: usable by no shell task.",
      },
      payload: {
        type: 'object',
        description:
          "The exact tool payload the request covers: {command: <string>, run_in_background?: <boolean>, timeoutMs?: <number>, workdir?: <string>} for 'bash'. All-or-none with tool + scope.",
      },
      scope: {
        type: 'object',
        description:
          "The ONE permission scope the request covers: {locator: <absolute path>, access: 'read'|'write'}. It must be an authored ask locator of your compiled lane, and it is the resource THIS row's allow is bound to: the guard enforces exactly this scope at the last mile. All-or-none with tool + payload. The RESOLVER sees actionName / toolName / summary, not this object — repeat the locator in `summary` when the Leader must see it. ONE row owns ONE correlation: a second row with the same requestToken makes the run refuse APPROVAL_SCOPE_AMBIGUOUS.",
      },
    },
    required: ['rootSessionId', 'requestToken', 'kind', 'targetInstanceId', 'actionName'],
    async run(ctx, args) {
      const kind = requireStringField(args, 'kind', 64)
      if (!isControlRequestKind(kind)) {
        throw new TeamToolArgsError(
          'team-tools: argument \'kind\' must be one of leader-approval | user-approval | envelope-mutation',
          { kind },
        )
      }
      const targetInstanceId = requireStringField(args, 'targetInstanceId', INSTANCE_ID_MAX_LENGTH)
      const actionName = requireStringField(args, 'actionName', ACTION_NAME_MAX_LENGTH)
      const toolName = optionalStringField(args, 'toolName', TOOL_NAME_MAX_LENGTH)
      const summary = optionalStringField(args, 'summary', SUMMARY_MAX_LENGTH)
      // THE EXECUTION TUPLE IS ALL-OR-NONE (2026-12-11, found in review): a row
      // that names a tool but no scope (or a scope but no payload) cannot be
      // bound to anything, and the guard's "both fingerprints absent" match
      // would then let the allow be spent on ANY resource. Either the request
      // declares the whole tuple and the row carries a fingerprint, or the row
      // is explicitly UNBOUND and no shell task can consume it.
      const declaresExecution = args['tool'] !== undefined || args['payload'] !== undefined || args['scope'] !== undefined
      let operationFingerprint: string | undefined
      if (declaresExecution) {
        if (args['tool'] === undefined || args['payload'] === undefined || args['scope'] === undefined) {
          throw new TeamToolArgsError(
            "team-tools: team_request_control takes tool, payload and scope as an all-or-none set — a partial execution tuple cannot be bound",
            { missing: ['tool', 'payload', 'scope'].filter((key) => args[key] === undefined) },
          )
        }
        const tuple = readShellTaskTuple(args['tool'], args['payload'], args['scope'])
        if (!tuple.ok) {
          throw new TeamToolArgsError(tuple.message, { code: tuple.code })
        }
        operationFingerprint = shellTaskFingerprint(tuple.value)
      }
      // The request token IS the correlation: it ties the request, the
      // decision, and the later guarded execution to ONE logical operation.
      const record = await ctx.options.controlService.requestControl({
        rootSessionId: ctx.rootSessionId,
        caller: ctx.caller,
        kind,
        targetInstanceId,
        actionName,
        ...(toolName !== undefined ? { toolName } : {}),
        correlation: ctx.requestToken,
        ...(operationFingerprint === undefined ? {} : { operationFingerprint }),
        ...(summary !== undefined ? { summary } : {}),
      })
      return {
        status: 'control-requested',
        request: record,
        ...(operationFingerprint === undefined
          ? { binding: 'unbound: this row names no tool/payload/scope, so no shell task can consume its allow' }
          : { binding: 'scope-bound', operationFingerprint }),
      }
    },
  }
}

function resolveControlSpec(): ToolSpec {
  return {
    name: 'team_resolve_control',
    description:
      "Record an allow/deny decision on a pending control request, ESCALATE the leg when its reviewer judges the case above its rung (resolver roles per kind: leader-approval -> leader|human, user-approval -> human only, envelope-mutation -> leader|human; an ordinary Member is a resolver only when the service confirms it is the trusted current Officer), or HANDOFF the current leader leg to the Leader. An allow authorizes the exact scope exactly once, consumed by the last-mile guard. Escalate closes THIS leg with a terminal deny(reason 'escalated'), records the reviewer's escalation fact, and passes the case to the next rung on the closed successor ladder; the escalating reviewer can no longer act on the case. Handoff records one durable routing fact; the former Officer loses future signing authority and the Leader takes the current leg.",
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      requestId: {
        type: 'string',
        description: 'The durable control request id to decide (max 128 chars).',
      },
      decision: {
        type: 'string',
        // A2-1 holds: `escalate` is NOT a CONTROL_DECISION_VALUE (a fourth
        // decision value would make the first escalate row an implicit
        // vocabulary change). The TOOL enum carries the third choice from the
        // separate ESCALATION-actions axis; the service routes it to
        // `escalateApprovalLeg`, never to `resolveControl`.
        enum: [
          CONTROL_DECISION_VALUES.ALLOW,
          CONTROL_DECISION_VALUES.DENY,
          CONTROL_REVIEW_ACTIONS.ESCALATE,
          'handoff',
        ],
        description: 'The decision: allow | deny | escalate | handoff.',
      },
      note: {
        type: 'string',
        description: 'Optional decision note (max 256 chars).',
      },
    },
    required: ['rootSessionId', 'requestToken', 'requestId', 'decision'],
    async run(ctx, args) {
      const requestId = requireStringField(args, 'requestId', REQUEST_ID_MAX_LENGTH)
      const decision = requireStringField(args, 'decision', 16)
      if (
        decision !== CONTROL_DECISION_VALUES.ALLOW &&
        decision !== CONTROL_DECISION_VALUES.DENY &&
        decision !== CONTROL_REVIEW_ACTIONS.ESCALATE &&
        decision !== 'handoff'
      ) {
        throw new TeamToolArgsError("team-tools: argument 'decision' must be allow | deny | escalate | handoff", {
          decision,
        })
      }
      const note = optionalStringField(args, 'note', NOTE_MAX_LENGTH)
      if (decision === 'handoff') {
        const transfer = await ctx.options.controlService.transferCurrentLeg({
          rootSessionId: ctx.rootSessionId,
          caller: ctx.caller,
          requestId,
          cause: CURRENT_LEG_TRANSFER_CAUSES.OFFICER_HANDOFF,
          ...(note !== undefined ? { reason: note } : {}),
        })
        return { status: 'control-transferred', transfer }
      }
      if (decision === CONTROL_REVIEW_ACTIONS.ESCALATE) {
        // The escalate arm (PR4 hand-off duty b): the durable law — resolver
        // roles, the `reviewedBy` exclusion, the risen leg or the A1-12
        // termination — is the SERVICE's (`escalateApprovalLeg`); this tool
        // adds no authority of its own and forwards the derived caller.
        const outcome = await ctx.options.controlService.escalateApprovalLeg({
          rootSessionId: ctx.rootSessionId,
          caller: ctx.caller,
          requestId,
          ...(note !== undefined ? { reason: note } : {}),
          // A6-PR5: the service verifies the trusted current-reviewer port;
          // this flag only asks it to evaluate the delegated path.
          ...(ctx.caller.kind === 'instance' && ctx.caller.instanceId !== LEADER_INSTANCE_ID
            ? { assignedOfficer: true }
            : {}),
        })
        return { status: 'control-escalated', outcome }
      }
      const record = await ctx.options.controlService.resolveControl({
        rootSessionId: ctx.rootSessionId,
        caller: ctx.caller,
        requestId,
        decision,
        ...(note !== undefined ? { note } : {}),
        ...(ctx.caller.kind === 'instance' && ctx.caller.instanceId !== LEADER_INSTANCE_ID
          ? { assignedOfficer: true }
          : {}),
      })
      return { status: 'control-resolved', decision: record }
    },
  }
}

/**
 * C1 (leader-approval reachability): the read-only pending list. A Leader
 * that has not been told a request id has no model-facing way to discover
 * it (`team_resolve_control` takes the EXACT requestId) — this tool closes
 * that gap over the existing durable read authority
 * (`ControlService.listControlState`; a fresh ledger read, no cached
 * authority — invariant 45).
 *
 * Authority rules:
 * - a READ: it creates no request, resolves nothing, consumes no allow,
 *   and mutates no member state (the service call is a durable read only);
 * - CALLER-SCOPED (the model-facing surface): the durable ledger is
 *   root-scoped, so the tool layer decides what a caller sees — a
 *   NON-instance caller is refused before any read; an INSTANCE caller
 *   branches below (Leader: every open case; assigned Officer: its own
 *   current legs; unassigned member: refused with zero rows, after the
 *   two reads run — not a pre-read gate);
 * - the list spans what a reviewer can STILL act on, across carriers
 *   (A4-PR4, ADR A1-11). The carrier is NOT the reviewer (`reviewAuthority`
 *   is — spec 19), and a risen leg keeps its carrier, so the old
 *   `kind === 'leader-approval'` filter hid any case whose carrier was
 *   `user-approval` or `envelope-mutation` even while it sat waiting on the
 *   Leader. Two durable sources, both fresh ledger reads:
 *     (a) every approval CASE whose current leg is open
 *         (`ControlService.listOpenApprovalCases`, A4-PR3) — case-derived, so
 *         a leg an escalation CLOSED can never be shown as actionable work;
 *     (b) every PENDING row with no case identity — the pre-Alpha.4 / v1/v2
 *         rows, which are not cases and must keep appearing until PR7 (the
 *         merge gate forbids a v1/v2 behavior change here).
 *   Sorted by durable `requestSequence` ascending, clamped by `limit`. No
 *   target/template/regex filters and no query language in this round.
 */
/**
 * R847 (issue #847) — the flattened display copy of one durable row.
 *
 * The write side stores the bounded, human-readable `intent` under
 * `reviewPayload.intent` (see `buildHumanIntent` in the runtime's
 * operation-permission core). This read only SURFACES it: it never
 * interprets it, never matches on it and never lets it affect a decision —
 * the durable fingerprint/authority scope remain the authority. Any shape
 * other than a plain object answers `undefined` (a row without an intent
 * must project byte-identically to today).
 *
 * @param row - the durable request record (from EITHER source: a Leader's
 *   open-case leg / legacy pending row, or an assigned Officer's leg).
 * @returns the stored intent value, or `undefined`.
 */
function pendingReviewIntentOf(row: ControlRequestRecord): RemoteSafeJsonValue | undefined {
  const payload = row.reviewPayload
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) return undefined
  const intent = payload['intent']
  return intent === undefined ? undefined : (intent as RemoteSafeJsonValue)
}

function listPendingControlSpec(): ToolSpec {
  return {
    name: 'team_list_pending_control',
    description:
      'List the approvals visible to THIS caller: the Leader sees every open case at its CURRENT leg plus pending legacy requests; an assigned Officer sees only the open cases whose current leg is assigned to that Officer. An instance member with no review task assigned right now gets an EMPTY list (`pending: []`, `count: 0`); that is a normal "no task assigned" state, NOT a permission error. Only a non-instance caller is refused here. Read-only: it creates no request and grants no authority. Use the returned exact `requestId` with `team_resolve_control` to allow or deny a request. An ABANDONED request is terminal and is deliberately NOT listed here: its invocation was closed by `control-request-abandoned` (boot settlement of a dead execution ask, or the pre-consumption guard), it can never become an allow, and the projection count excludes it exactly as this list does. Find it by id on the ledger page (`team.getLedgerPage`) and re-issue the ask; do not try to resolve it. A DECIDED leg also leaves this pending list by design; for those, the Leader\'s response carries `recentDecisions` — the last few durable decisions with their `decider` and (for case legs) `approvalCaseId` / `legOrdinal` — so "who signed this leg" is a citation, not an inference. It is history only: it grants nothing and is deliberately absent on the assigned-Officer view.',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      limit: {
        type: 'integer',
        description: `Optional: the maximum number of pending requests to return (default ${PENDING_LIST_LIMIT_DEFAULT}, minimum ${PENDING_LIST_LIMIT_MIN}, maximum ${PENDING_LIST_LIMIT_MAX}).`,
      },
    },
    required: ['rootSessionId', 'requestToken'],
    async run(ctx, args) {
      const limit = args.limit === undefined
        ? PENDING_LIST_LIMIT_DEFAULT
        : (() => {
            if (
              typeof args.limit !== 'number' ||
              !Number.isInteger(args.limit) ||
              args.limit < PENDING_LIST_LIMIT_MIN ||
              args.limit > PENDING_LIST_LIMIT_MAX
            ) {
              throw new TeamToolArgsError(
                `team-tools: argument 'limit' must be an integer in ${PENDING_LIST_LIMIT_MIN}..${PENDING_LIST_LIMIT_MAX}`,
                { limit: args.limit },
              )
            }
            return args.limit
          })()
      // Caller discipline: a NON-instance caller is refused HERE, before any
      // read. An INSTANCE caller branches Leader / assigned Officer below; an
      // instance with no assigned review leg right now gets the normal EMPTY
      // listing (a shared normal state, not a denial of its identity).
      const caller = ctx.caller
      if (caller.kind !== 'instance') {
        return {
          status: 'rejected',
          code: TEAM_TOOL_PENDING_LIST_NOT_LEADER,
          message: 'team-tools: team_list_pending_control requires an instance caller',
        }
      }
      // Both sources are fresh ledger reads (invariant 45 — no cached
      // authority), and neither creates, resolves, or consumes anything.
      const state = await ctx.options.controlService.listControlState(ctx.rootSessionId)
      let caseLegs: ControlRequestRecord[]
      let legacyPending: ControlRequestRecord[]
      if (caller.instanceId === LEADER_INSTANCE_ID) {
        const openCases = await ctx.options.controlService.listOpenApprovalCases({
          rootSessionId: ctx.rootSessionId,
        })
        caseLegs = openCases
          .map((openCase) => openCase.state.currentLeg)
          .filter((leg): leg is ControlRequestRecord => leg !== undefined)
        const caseLegIds = new Set(caseLegs.map((leg) => leg.requestId))
        // A pending row that IS a case leg already appears above; a pending row
        // with no case identity is a pre-Alpha.4 / v1/v2 request and appears
        // here (its absence would be a v1/v2 behavior change, which PR7 owns).
        legacyPending = state.requests.filter(
          (row) =>
            row.status === 'pending' &&
            row.approvalCaseId === undefined &&
            !caseLegIds.has(row.requestId),
        )
      } else {
        // A6-PR5: the restricted Officer view. The service answers only the
        // CURRENT pending legs assigned to this instance. An instance with no
        // assigned leg right now is a NORMAL empty state — not a permission
        // denial and not evidence of a wrong identity bond — so the projection
        // below is simply empty. It never reads the full-team ledger and never
        // surfaces another team's rows (least privilege unchanged).
        const tasks = await ctx.options.controlService.listMyReviewTasks({
          rootSessionId: ctx.rootSessionId,
          caller,
        })
        const byId = new Map(state.requests.map((row) => [row.requestId, row]))
        caseLegs = tasks
          .map((task) => byId.get(task.currentLegRequestId))
          .filter((leg): leg is ControlRequestRecord => leg !== undefined)
        legacyPending = []
      }
      const pending = [...caseLegs, ...legacyPending].sort(
        (a, b) => a.requestSequence - b.requestSequence,
      )
      const truncated = pending.length > limit
      // R847 (issue #847): the durable row is projected VERBATIM and the stored
      // `reviewPayload.intent` is ALSO flattened onto the entry as `intent`, for
      // both sources (Leader: open-case legs + legacy pending rows; assigned
      // Officer: its current legs). Additive only — a row without an intent is
      // the exact object it was before.
      const page: PendingControlRecord[] = (truncated ? pending.slice(0, limit) : pending).map(
        (row) => {
          const intent = pendingReviewIntentOf(row)
          return intent === undefined ? row : { ...row, intent }
        },
      )
      // R153 (R149-D2, additive READ): a consumed leg leaves this projection by
      // design, so a Leader asked "who signed that leg" had nothing but
      // inference — the durable decider lives in facts this tool never showed.
      // The snapshot already reports every decision; projecting the last few
      // grants no authority, consumes nothing, and leaves `pending` untouched.
      // The assigned-Officer view stays scoped (A6-PR5): another case's
      // decisions are not that Officer's to read.
      let recentDecisions: PendingControlDecisionRow[] | undefined
      if (caller.instanceId === LEADER_INSTANCE_ID) {
        const byRequestId = new Map(state.requests.map((row) => [row.requestId, row]))
        recentDecisions = state.decisions
          .slice()
          .sort((a, b) => a.decisionSequence - b.decisionSequence)
          .slice(-PENDING_DECISION_HISTORY_LIMIT)
          .map((decision) => {
            const row = byRequestId.get(decision.requestId)
            return {
              requestId: decision.requestId,
              ...(row?.approvalCaseId !== undefined
                ? { approvalCaseId: row.approvalCaseId }
                : {}),
              ...(row?.legOrdinal !== undefined ? { legOrdinal: row.legOrdinal } : {}),
              decision: decision.decision,
              decider: decision.decider,
              decidedAt: decision.createdAt,
              decisionSequence: decision.decisionSequence,
              ...(decision.reason !== undefined ? { reason: decision.reason } : {}),
              ...(decision.note !== undefined ? { note: decision.note } : {}),
            }
          })
      }
      return {
        status: 'pending-control-listed',
        rootSessionId: ctx.rootSessionId,
        pending: page,
        count: page.length,
        truncated,
        ...(recentDecisions !== undefined
          ? {
              recentDecisions,
              decisionHistoryLimit: PENDING_DECISION_HISTORY_LIMIT,
              decisionHistoryTruncated: state.decisions.length > PENDING_DECISION_HISTORY_LIMIT,
            }
          : {}),
      }
    },
  }
}

function archiveMemberSpec(): ToolSpec {
  return {
    name: 'team_archive_member',
    description:
      'Archive ONE member instance (move it out of the main active work set; durable, Leader-only). For a legal archive target (RUNNING or SETTLED), the lifecycle authority quiesces the member first: new-work admission is closed at the request (no Team dispatch is admitted), and the member\'s NEXT tool boundary is refused with the typed LIFECYCLE_ADMISSION_CLOSED — so no new command, spawn, search or file write starts after the archive request; its resident descendants are drained. The in-flight turn itself is NOT cancelled by that close (a tool call already running finishes, and the member may still be running while the procedure waits), so the call returns once the turn has settled and the quiescence observation holds; then the transition commits durably: a SETTLED member takes one durable ARCHIVE commit, while a RUNNING member takes a durable SETTLE commit followed by the ARCHIVE commit (two durable commits — the frozen lifecycle FSM has no RUNNING → ARCHIVED edge). CREATED, ARCHIVED, and DISPOSED targets are rejected before any live effect. The archived member no longer accepts new Team work until it is explicitly restored. The durable change is committed through the lifecycle authority and recorded as a member-lifecycle-changed fact. Guarded on the target (a pending control request blocks the operation).',
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      targetInstanceId: TARGET_INSTANCE_ARG,
    },
    required: ['rootSessionId', 'requestToken', 'targetInstanceId'],
    async run(ctx, args) {
      // Leader-only (the lifecycle-management surface — the C1 leader-gate
      // precedent): rejected BEFORE the guard consult and any runtime
      // effect, so a blueprint that grants this tool to a member cannot
      // materialize a member-side archive.
      const caller = ctx.caller
      if (caller.kind !== 'instance' || caller.instanceId !== LEADER_INSTANCE_ID) {
        return {
          status: 'rejected',
          code: TEAM_TOOL_ARCHIVE_NOT_LEADER,
          message:
            'team-tools: team_archive_member is Leader-only (member archiving is the Leader lifecycle-management surface; a member caller is rejected before any effect)',
        }
      }
      const targetInstanceId = requireStringField(args, 'targetInstanceId', INSTANCE_ID_MAX_LENGTH)
      return executeGuarded(ctx, targetInstanceId, ACTION_NAMES.ARCHIVE_MEMBER, async () =>
        toExecutedResult(
          await performRuntimeAction(ctx, {
            rootSessionId: ctx.rootSessionId,
            action: ACTION_NAMES.ARCHIVE_MEMBER,
            caller: ctx.caller,
            targetInstanceId,
            requestToken: ctx.requestToken,
          }),
        ),
      )
    },
  }
}

// --- PR4 ROUND 5 (FIX-2a): the Leader permission grant/revoke tools ------

/** The closed matcher grammar of a tool-side permission rule. `exact` and
 *  `subtree` carry FILE PATHS (canonicalized SERVER-SIDE at the target
 *  member's effective workspace); `fingerprint` carries an opaque exec/
 *  resource identity (passed through — it is already an identity). */
// ROUND 7 (parent item 3): the WIRE vocabulary is file kinds + the CLOSED
// structured exec intent. `fingerprint` is the GMS-INTERNAL key grammar — an
// entry client can no longer submit a fingerprint string and self-label it
// canonical; exec scope is expressed ONLY as {kind:'exec', intent:{...}} and
// the SERVER canonicalizes it to the exact fingerprint (canonicalizeShell
// Operation semantics, identical to what pre-execute computes).
const PERMISSION_WIRE_MATCHER_KINDS: readonly string[] = ['exact', 'subtree', 'exec']
const PERMISSION_EXEC_TOOLS: readonly string[] = ['bash', 'pwsh']
const PERMISSION_EFFECTS: readonly string[] = ['allow', 'ask', 'deny']
const PERMISSION_RULES_MAX = 32

interface ParsedPermissionRule {
  readonly operationClass: string
  readonly kind: string
  /** File kinds only (exact|subtree). */
  readonly value: string
  /** Exec kind only (the closed structured intent). */
  readonly intent?: Record<string, unknown>
  readonly effect: string
}

/** Closed parse of the structured exec intent (field names == the shell
 *  tool's own argument names; identity-mapped onto the canonicalizer). */
function parseExecIntent(raw: unknown, label: string): Record<string, unknown> {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TeamToolArgsError(`team-tools: ${label} must be an object {tool, command, ...}`)
  }
  const closed = new Set(['tool', 'command', 'workdir', 'run_in_background', 'timeoutMs', 'sandbox_permissions'])
  const intent = raw as Record<string, unknown>
  for (const key of Object.keys(intent)) {
    if (!closed.has(key)) {
      throw new TeamToolArgsError(`team-tools: ${label} carries the unknown field ${JSON.stringify(key)}`)
    }
  }
  if (intent.tool !== undefined && (typeof intent.tool !== 'string' || !PERMISSION_EXEC_TOOLS.includes(intent.tool))) {
    throw new TeamToolArgsError(`team-tools: ${label}.tool must be one of ${PERMISSION_EXEC_TOOLS.join('|')} (bash/pwsh default applies server-side and must be explicit here)`)
  }
  if (typeof intent.command !== 'string' || intent.command.length === 0 || intent.command.length > 4096) {
    throw new TeamToolArgsError(`team-tools: ${label}.command must be a non-empty string`)
  }
  if (intent.workdir !== undefined && (typeof intent.workdir !== 'string' || intent.workdir.length === 0 || intent.workdir.length > 4096)) {
    throw new TeamToolArgsError(`team-tools: ${label}.workdir must be a non-empty string when present`)
  }
  if (intent.run_in_background !== undefined && typeof intent.run_in_background !== 'boolean') {
    throw new TeamToolArgsError(`team-tools: ${label}.run_in_background must be a boolean when present`)
  }
  if (
    intent.timeoutMs !== undefined &&
    !(typeof intent.timeoutMs === 'number' && Number.isFinite(intent.timeoutMs) && intent.timeoutMs > 0)
  ) {
    throw new TeamToolArgsError(`team-tools: ${label}.timeoutMs must be a finite positive number when present (the EXPLICIT value only — plan §4.4)`)
  }
  if (intent.sandbox_permissions !== undefined && typeof intent.sandbox_permissions !== 'string') {
    throw new TeamToolArgsError(`team-tools: ${label}.sandbox_permissions must be a string when present`)
  }
  return {
    tool: intent.tool ?? 'bash',
    command: intent.command,
    ...(intent.workdir !== undefined ? { workdir: intent.workdir } : {}),
    ...(intent.run_in_background !== undefined ? { run_in_background: intent.run_in_background } : {}),
    ...(intent.timeoutMs !== undefined ? { timeoutMs: intent.timeoutMs } : {}),
    ...(intent.sandbox_permissions !== undefined ? { sandbox_permissions: intent.sandbox_permissions } : {}),
  }
}

function parsePermissionRules(raw: unknown): readonly ParsedPermissionRule[] {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > PERMISSION_RULES_MAX) {
    throw new TeamToolArgsError(
      `team-tools: argument 'rules' must be an array of 1..${PERMISSION_RULES_MAX} permission rules`,
    )
  }
  return raw.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new TeamToolArgsError(`team-tools: rules[${index}] must be an object`)
    }
    const keys = Object.keys(entry as Record<string, unknown>)
    const closed = new Set(['operationClass', 'matcher', 'effect'])
    for (const key of keys) {
      if (!closed.has(key)) {
        throw new TeamToolArgsError(`team-tools: rules[${index}] carries the unknown field ${JSON.stringify(key)}`)
      }
    }
    const rule = entry as Record<string, unknown>
    const operationClass = rule.operationClass
    const matcher = rule.matcher
    const effect = rule.effect
    if (typeof operationClass !== 'string' || operationClass.length === 0 || operationClass.length > 128) {
      throw new TeamToolArgsError(`team-tools: rules[${index}].operationClass must be a non-empty string`)
    }
    if (typeof effect !== 'string' || !PERMISSION_EFFECTS.includes(effect)) {
      throw new TeamToolArgsError(
        `team-tools: rules[${index}].effect must be one of ${PERMISSION_EFFECTS.join('|')}`,
      )
    }
    if (matcher === null || typeof matcher !== 'object' || Array.isArray(matcher)) {
      throw new TeamToolArgsError(`team-tools: rules[${index}].matcher must be an object`)
    }
    const matcherRecord = matcher as Record<string, unknown>
    const matcherKeys = Object.keys(matcherRecord)
    const kind = matcherRecord.kind
    if (typeof kind !== 'string' || !PERMISSION_WIRE_MATCHER_KINDS.includes(kind)) {
      throw new TeamToolArgsError(
        `team-tools: rules[${index}].matcher.kind must be one of ${PERMISSION_WIRE_MATCHER_KINDS.join('|')} (exec scope is a CLOSED structured intent, never a raw fingerprint string)`,
      )
    }
    if (kind === 'exec') {
      if (matcherKeys.length !== 2 || !matcherKeys.includes('intent')) {
        throw new TeamToolArgsError(`team-tools: rules[${index}].matcher with kind 'exec' must carry exactly {kind, intent}`)
      }
      return {
        operationClass,
        kind,
        value: '',
        intent: parseExecIntent(matcherRecord.intent, `rules[${index}].matcher.intent`),
        effect,
      }
    }
    if (matcherKeys.length !== 2 || !matcherKeys.includes('value')) {
      throw new TeamToolArgsError(`team-tools: rules[${index}].matcher must carry exactly {kind, value}`)
    }
    const value = matcherRecord.value
    if (typeof value !== 'string' || value.length === 0 || value.length > 4096) {
      throw new TeamToolArgsError(`team-tools: rules[${index}].matcher.value must be a non-empty string`)
    }
    return { operationClass, kind, value, effect }
  })
}

function permissionSpec(
  verb: 'grant' | 'revoke',
): ToolSpec {
  // ROUND 141: the closed vocabulary is TOOL names, while a runtime lane refusal
  // speaks `fs.read`/`fs.write`. The live trial guessed the lane spelling three times
  // because the schema said only `operationClass: string`; naming the set here costs
  // one line and removes the whole class of retry.
  const PERMISSION_CLASS_VOCABULARY_NOTE =
    ' operationClass is the CLOSED tool-name set (read | read_image | write | edit | lsp | bash | pwsh); the lane names a runtime refusal uses (fs.read / fs.write) are NOT addressable rules.'

  const toolName = verb === 'grant' ? 'team_grant_permission' : 'team_revoke_permission'
  return {
    name: toolName,
    description:
      verb === 'grant'
        ? 'Grant durable permission-overlay rules to ONE member instance (Leader-only; the ONE governance mutation authority). Rules are closed {operationClass, matcher: {kind: exact|subtree, value: <path>} OR {kind: exec, intent: {tool: bash|pwsh, command, workdir?, run_in_background?, timeoutMs?, sandbox_permissions?}}, effect: allow|ask|deny}; file values are canonicalized SERVER-SIDE at the ADDRESSED team\'s TARGET member effective workspace and exec intents are canonicalized SERVER-SIDE to the EXACT execution fingerprint the pre-execute plane computes (a client-supplied key or fingerprint string is never the authority). The target must have a durable row and not be DISPOSED (unknown/DISPOSED refuse typed, zero write; ARCHIVED stays legally mutable and never executes). The mutation is classified against the bound Blueprint\'s permissionMutationEnvelope carrier: a tightening applies immediately; an EXPANSION requires explicit carrier coverage and refuses typed (zero write) otherwise. On a schemaVersion-3 Blueprint the same expansion must ALSO stay inside BOTH authority ceilings — the Team\'s teamHardEnvelope and the Leader\'s own carrier, evaluated separately and never merged; a rise above either refuses typed as PERMISSION_AUTHORITY_CEILING_INSUFFICIENT (needing higher authority is a REFUSAL, never a pending request: no approval case can widen a ceiling — a granted proposal still faces the compiled lane, which refuses the call); a rise the acting caller may not grant itself but the deployment CAN adjudicate becomes a durable approval proposal instead — the result is `changed:false` with `reason: "mutation-proposal-pending"`, NOTHING is written, and the SAME mutation must be redelivered after its assigned reviewer records `allow` to actually commit the rule (a `deny`, or any structural drift since the ask, resolves that redelivery as `denied`/`mutation-stale`); and a ceiling document that cannot be read refuses as a context fault rather than being treated as absent. Replays commit nothing (a rule-set-equal mutation no-ops). Does NOT change the Leader\'s own permissions.'
        : 'Revoke previously granted permission-overlay rules from ONE member instance (Leader-only; the ONE governance mutation authority). Same closed rule grammar as team_grant_permission — the matched rules leave the member\'s durable overlay, so the next pre-execute decision falls back to the lower layers. A removal can itself be an EXPANSION: where a revoke lets a looser remaining rule ANSWER (a reveal) it is classified as an expansion and gated exactly like a grant — carrier coverage on the bound Blueprint, and on a schemaVersion-3 Blueprint both authority ceilings. A replay commits nothing (a rule-set-equal mutation no-ops).' + PERMISSION_CLASS_VOCABULARY_NOTE,
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      targetInstanceId: TARGET_INSTANCE_ARG,
      rules: {
        type: 'array',
        description:
          'One or more closed permission rules {operationClass: read|read_image|write|edit|lsp|bash|pwsh (tool names, NOT lane names like fs.read), matcher: {kind: exact|subtree, value: <path>} OR {kind: exec, intent: {tool: bash|pwsh, command, workdir?, run_in_background?, timeoutMs?, sandbox_permissions?}}, effect: allow|ask|deny}.',
        items: { type: 'object' },
      },
    },
    required: ['rootSessionId', 'requestToken', 'targetInstanceId', 'rules'],
    async run(ctx, args) {
      // Leader-only BEFORE anything else (the C1/archive gate precedent):
      // a blueprint that grants this tool to a member cannot materialize a
      // member-side permission mutation.
      const caller = ctx.caller
      if (caller.kind !== 'instance' || caller.instanceId !== LEADER_INSTANCE_ID) {
        return {
          status: 'rejected',
          code: TEAM_TOOL_PERMISSION_NOT_LEADER,
          message: `team-tools: ${toolName} is Leader-only (the permission grant surface is the Leader's governance authority; a member caller is rejected before any effect)`,
        }
      }
      const permission = ctx.options.permission
      if (permission === undefined) {
        return {
          status: 'rejected',
          code: TEAM_TOOL_PERMISSION_UNWIRED,
          message: `team-tools: ${toolName} is unwired on this host (no governance mutation port) — zero write`,
        }
      }
      const targetInstanceId = requireStringField(args, 'targetInstanceId', INSTANCE_ID_MAX_LENGTH)
      const parsed = parsePermissionRules(args.rules)
      // SERVER-SIDE canonicalization (FIX-2a + round-7 items 2/3): file paths
      // resolve at the ADDRESSED team's TARGET member effective workspace
      // (ctx.rootSessionId — the SAME per-call context the mutation below
      // carries, never a boot-row capture); exec scope arrives ONLY as a
      // CLOSED structured intent and is canonicalized to the EXACT execution
      // fingerprint the pre-execute plane itself computes. The client never
      // supplies an authority key — in either class.
      const rules: Record<string, unknown>[] = []
      for (const rule of parsed) {
        let resource = rule.value
        let matcherKind = rule.kind
        if (rule.kind === 'exec') {
          try {
            resource = await permission.canonicalizeExecIntent(
              ctx.rootSessionId,
              targetInstanceId,
              rule.intent as never,
            )
          } catch (error: unknown) {
            return {
              status: 'rejected',
              code: TEAM_TOOL_PERMISSION_CANONICALIZE_FAILED,
              message: `team-tools: ${toolName} could not canonicalize an exec intent to the execution fingerprint (${
                error instanceof Error ? error.message : String(error)
              }) — refusing, zero write`,
            }
          }
          // The GMS-internal key grammar is the EXACT fingerprint matcher.
          matcherKind = 'fingerprint'
        } else {
          try {
            resource = await permission.canonicalizeFile(ctx.rootSessionId, targetInstanceId, rule.value)
          } catch (error: unknown) {
            return {
              status: 'rejected',
              code: TEAM_TOOL_PERMISSION_CANONICALIZE_FAILED,
              message: `team-tools: ${toolName} could not canonicalize a file rule at the target member's effective workspace (${
                error instanceof Error ? error.message : String(error)
              }) — refusing, zero write`,
            }
          }
        }
        rules.push({
          operationClass: rule.operationClass,
          matcher: { kind: matcherKind, resource },
          effect: rule.effect,
        })
      }
      // The authority is the CALLER identity the host resolved (Leader,
      // gated above) — never an argument. The request token rides into
      // mutationId as PROVENANCE identity; a replay commits nothing because
      // the kernel no-ops on a rule-set-equal plan (changed:false), not
      // because the store dedupes ids (round-7 ledger correction of the
      // earlier "dedupes by mutationId" comment — mutationId is audit
      // provenance, the snapshot comparison is the idempotence).
      const mutationArgs: Record<string, unknown> = {
        authority: { kind: 'leader' },
        teamSessionId: ctx.rootSessionId,
        memberInstanceId: targetInstanceId,
        kind: verb === 'grant' ? 'grant_instance' : 'revoke_permission',
        mutationId: `perm-${verb}-${ctx.requestToken}`,
        reason: `${toolName} via requestToken ${ctx.requestToken}`,
        rules,
      }
      const settled = await permission
        .mutatePermission(mutationArgs)
        .then((value) => ({ ok: true as const, value }))
        .catch((error: unknown) => ({ ok: false as const, error }))
      if (!settled.ok) {
        const error = settled.error as { code?: unknown; reason?: unknown; message?: unknown }
        return {
          status: 'rejected',
          code: typeof error.code === 'string' ? error.code : 'PERMISSION_MUTATION_FAILED',
          message: `team-tools: ${toolName} refused typed (${
            typeof error.reason === 'string' ? error.reason : typeof error.message === 'string' ? error.message : 'unknown'
          }) — zero write`,
        }
      }
      return {
        status: 'permission-mutated',
        rootSessionId: ctx.rootSessionId,
        targetInstanceId,
        verb,
        changed: settled.value['changed'] === true,
        ...(typeof settled.value['code'] === 'string' ? { code: settled.value['code'] } : {}),
        ...(typeof settled.value['reason'] === 'string' ? { reason: settled.value['reason'] } : {}),
        // A5b (r141, measured): a rise the acting caller may not grant itself does
        // NOT fail — it becomes a durable approval case and commits NOTHING
        // (`changed:false`). The result looked terminal in the trial: the Leader
        // recorded the decision on the case and never redelivered the mutation, so
        // the rule was never written and the widening never happened. The two-step
        // contract belongs in the result, not only in the docs.
        ...(settled.value['reason'] === PERMISSION_MUTATION_PENDING_REASON
          ? {
              hint:
                'Nothing was written: a durable approval case was opened for this rise. Once its assigned reviewer records `allow`, REDELIVER the same mutation (same targetInstanceId + the same rules; a fresh requestToken is fine) — it then commits exactly one new overlay generation. A `deny`, or any structural drift since the ask (base generation, ceiling, lifecycle), resolves the redelivery as `denied` / `mutation-stale` instead. The pending result itself is never a grant.',
              ...(typeof settled.value['approvalCaseId'] === 'string'
                ? { approvalCaseId: settled.value['approvalCaseId'] }
                : {}),
              ...(typeof settled.value['requestId'] === 'string'
                ? { controlRequestId: settled.value['requestId'] }
                : {}),
              ...(typeof settled.value['requiredAuthority'] === 'string'
                ? { requiredAuthority: settled.value['requiredAuthority'] }
                : {}),
            }
          : {}),
      }
    },
  }
}

// --- the factory -----------------------------------------------------------------------

/** The registered team tool set. */
export interface TeamToolSet {
  /** The closed tool definitions (registration order; the set has GROWN
   *  through the series — C1, the archive round, and PR4 round 5 each
   *  extended it — it is not a frozen thirteen). */
  readonly tools: readonly TeamToolDefinition[]
  /**
   * The Member-side shell-task hub this set was built over (additive,
   * 2026-12-11). The composing glue forwards it to the realm mount, which
   * attaches each Member's entry; `undefined` = the entry is unwired.
   */
  readonly shellTasks?: TeamShellTaskPort
}

/**
 * Build the model-facing team tool set over one runtime satellite wiring.
 *
 * @param options - the sanctioned runtime ports (facade, control service,
 *   messaging coordinator, activity ledger, caller resolver — SD-DEPS).
 * @returns the tool definitions, ready for the host's public
 *   tool registration (each returns a disposer on register; the caller
 *   owns the effect lifetime).
 */
/**
 * `team_shell_ask` — ONE-SHOT PER-CALL SHELL TASKS (2026-12-11).
 *
 * The Member's own escape hatch from a compiled `ask` lane WITHOUT widening it:
 * the call names the tool + the exact payload + the ONE locator it needs + why
 * it needs it, the existing Control authority consumes ONE durable allow, and
 * the payload runs as a task on the CALLER's own governed shell (its own PTY
 * session, so a long background task never disturbs the resident shell).
 *
 * LAW (all four are refusals, never degradations):
 *  - the scope must be an authored `ask` locator of the caller's compiled lane:
 *    a `deny` locator can never be unlocked, an `allow` locator is refused here
 *    (`APPROVAL_NOT_ASKED`: it needs no one-shot grant, so it runs through your
 *    ordinary `bash`, not through a task domain),
 *    and a CHILD of an ask rule is refused (widening a subtree is not a one-shot);
 *  - the approval is consumed exactly once by the existing authority; a replay
 *    is the authority's own refusal;
 *  - the task's cwd is the granted locator (a file grants its parent), and a
 *    payload `workdir` outside it is refused;
 *  - `list` / `read` / `kill` address the CALLER's own tasks only.
 *
 * DEFAULT ASYNC: `run` answers as soon as the PTY accepted the command, with the
 * `taskId` the caller uses to `read` output and `kill` it.
 *
 * COMPLETION IS THE COMMAND'S OWN END MARKER (2026-12-11, found live): the runner
 * wraps the payload so the shell itself prints an END line carrying `$?`, and a
 * task settles ONLY when that line is on the terminal. The PTY's own "looks idle"
 * signal is NOT evidence a foreground command finished — a silent `sleep 300` reads
 * exactly like a prompt — so `inferred_idle` / `stdin_read` never settle a task.
 * That is also why `payload.run_in_background` no longer changes settlement: both
 * shapes end at the same marker, and a task reported `running` really is running.
 *
 * A CALLER'S `kill` OWNS THE FINAL STATUS: the task goes `killed`, never `failed`,
 * and carries no `exitStatus` — the exit code of our own SIGINT is not the
 * command's outcome and must not be reported as one.
 */
/**
 * Resolve the EXACT durable approval scope a `team_shell_ask` run consumes.
 *
 * WHY THE DURABLE ROW IS THE SCOPE (2026-12-11, found live in the browser E2E):
 * the last-mile guard matches a control request by its FULL scope identity —
 * root, subject, `actionName`, `toolName`, correlation and fingerprint
 * (`packages/runtime/control/service.ts:1719`). `team_request_control`
 * REQUIRES the requester to name `actionName` (`:1026`), so a hub that
 * synthesized the scope from defaults could never name the row the Leader
 * actually allowed: the allow was durable, unconsumed, and still unusable —
 * every run answered `no-request` / `APPROVAL_DENIED`. The correlation is the
 * ONE token the two calls share, so it is what the run resolves the row by.
 *
 * The read is a REPORT, never authority (`ControlStateSnapshot` grants
 * nothing): it only supplies the identity fields the authority will then match
 * exactly and consume once. Only ZERO rows answer `no-row`, and that is the one
 * outcome the hub may answer with its synthesized defaults; on an `ask` locator
 * the authority's own `no-request` verdict is still fail-closed. (An `allow`
 * locator still never reaches the port: the takeover refuses it
 * `APPROVAL_NOT_ASKED` before the authority is asked.)
 *
 * EVERY OTHER NON-ROW OUTCOME IS A REFUSAL, not a fallback (2026-12-11, review
 * MUST-FIX). Two rows sharing one correlation — or a read that throws — used to
 * answer `undefined` as well, which handed the run the synthesized scope with
 * NO fingerprint; the last-mile guard treats "no fingerprint on either side" as
 * a match, so that same allow could then be spent on any command or locator.
 * An ambiguous set and a read fault therefore carry their own refused kinds and
 * the run refuses them by name before the port is touched.
 *
 * @param controlService - the durable control plane (the same one the guard
 *   is consulted through).
 * @param input - the caller's root, its OWN member instance id and the
 *   correlation of the durable allow.
 * @returns the request row's identity fields, or `undefined` when no single
 *   request matches.
 */
type ShellTaskScopeResolution =
  | {
    readonly kind: 'row'
    readonly actionName: string
    readonly toolName?: string
    readonly operationFingerprint?: string
  }
  | { readonly kind: 'no-row' }
  | { readonly kind: 'ambiguous'; readonly count: number }
  | { readonly kind: 'read-fault'; readonly detail: string }

async function resolveShellTaskApprovalScope(
  controlService: ControlService,
  input: {
    readonly rootSessionId: string
    readonly memberInstanceId: string
    readonly correlation: string
  },
): Promise<ShellTaskScopeResolution> {
  let state: Awaited<ReturnType<ControlService['readControlState']>>
  try {
    // The non-locking read: the tool call is NOT inside a control operation, so
    // it must not queue behind the per-team lock.
    state = await controlService.readControlState(input.rootSessionId)
  } catch (error) {
    // A read fault is NOT "no row": falling through would let the run proceed
    // with the synthesized, fingerprint-less scope. Refuse instead.
    return { kind: 'read-fault', detail: error instanceof Error ? error.message : String(error) }
  }
  const matches = state.requests.filter((row) =>
    row.rootSessionId === input.rootSessionId
    && row.correlation === input.correlation
    && row.subject.kind === 'instance'
    && row.subject.instanceId === input.memberInstanceId)
  // An ambiguous set is a REFUSAL, not "no row": two rows under one correlation
  // mean this read cannot say which identity the Leader allowed, and guessing
  // would bind the allow to nothing.
  if (matches.length > 1) return { kind: 'ambiguous', count: matches.length }
  if (matches.length === 0) return { kind: 'no-row' }
  const row = matches[0] as ControlRequestRecord
  return {
    kind: 'row',
    actionName: row.actionName,
    ...(row.toolName === undefined ? {} : { toolName: row.toolName }),
    ...(row.operationFingerprint === undefined ? {} : { operationFingerprint: row.operationFingerprint }),
  }
}

function shellTaskSpec(): ToolSpec {
  return {
    name: 'team_shell_ask',
    description:
      "Use team_request_control first to request one approval with toolName 'team_shell_ask', tool 'bash', payload and scope. Once approved, pass that request token as approvalCorrelation with the same tool, payload and scope to run it in your own temporary terminal. "
      + "action='run' takes {tool: 'bash', payload: {command, run_in_background?, timeoutMs?, workdir?}, scope: {locator: <absolute path>, access: read|write}, reason, approvalCorrelation?}: the locator must be an AUTHORED `ask` locator of your compiled lane (a `deny` locator is refused APPROVAL_CANNOT_WIDEN, an `allow` locator is refused APPROVAL_NOT_ASKED because it needs no one-shot grant and belongs in your ordinary `bash`, and a CHILD of an ask rule is refused because that would widen the whole subtree); the EXISTING approval authority consumes ONE durable allow exactly once and a replay is refused. "
      + "The allow it consumes is the durable request row your `approvalCorrelation` names (default: this call's `requestToken`) — the `actionName`/`toolName` on that row are whatever YOU named in `team_request_control`, so the run matches that row as-is instead of inventing its own scope. "
      + "The payload then runs as a task in its OWN shell session (never your resident shell, so a long background task cannot disturb your later calls), using the approved directory or the parent of an approved existing file as its working directory. A single file grant permits in-place writes only. A payload `workdir` outside that root is refused. DEFAULT ASYNC: the call returns as soon as the shell accepted the command. "
      + "COMPLETION IS THE COMMAND'S OWN END MARKER, not the shell going quiet: a task stays `running` until the payload itself finished (a silent long command is not a finished one), and `payload.run_in_background` therefore does not change settlement. "
      + "action='list' lists YOUR running/finished tasks, action='read' returns a task's current output (it does not wait), action='kill' terminates one. A task you killed ends as `killed` with no exitStatus — the exit code of your own SIGINT is never reported as the command's outcome. "
      + "Refusals are typed codes (SHELL_TASK_* from the task lane, APPROVAL_* from the approval lane) and never fall back to an ungoverned shell.",
    properties: {
      rootSessionId: ROOT_SESSION_ID_ARG,
      requestToken: REQUEST_TOKEN_ARG,
      action: {
        type: 'string',
        enum: ['run', 'list', 'read', 'kill'],
        description: "Use 'run' to consume one approval and start the task, 'list' to see your tasks, 'read' to see output, or 'kill' to stop one task.",
      },
      tool: {
        type: 'string',
        description: "The tool whose payload runs as the task. CLOSED set for this slice: 'bash'.",
      },
      payload: {
        type: 'object',
        description:
          "The exact tool payload, passed to the tool unchanged: {command: <string>, run_in_background?: <boolean>, timeoutMs?: <number>, workdir?: <string>} for 'bash'. No other field is accepted.",
      },
      scope: {
        type: 'object',
        description:
          "The ONE-shot permission scope this run consumes: {locator: <absolute path you need>, access: 'read'|'write'}. It must be an authored ask locator of your compiled lane.",
      },
      reason: {
        type: 'string',
        description: 'Why this ONE call needs the grant (recorded on the task record, not a durable rule).',
      },
      approvalCorrelation: {
        type: 'string',
        description:
          'The correlation of the durable allow this run consumes (default: this call\'s requestToken). The run matches that durable request row EXACTLY as the requester wrote it (its actionName/toolName), so a row you filed yourself is the row that gets spent. A replay of a consumed allow is refused.',
      },
      taskId: { type: 'string', description: "The task id (required for 'read' and 'kill')." },
      offset: { type: 'number', description: "Optional output offset for 'read' (characters already seen)." },
      count: { type: 'number', description: "Optional maximum characters for 'read'." },
    },
    required: ['rootSessionId', 'requestToken', 'action'],
    async run(ctx, args) {
      const port = ctx.options.shellTask
      if (port === undefined) {
        return {
          status: 'rejected',
          code: TEAM_TOOL_SHELL_TASK_UNWIRED,
          message:
            'team-tools: team_shell_ask is unwired on this host (no Member-side shell-task hub) — refusing, zero effect',
        }
      }
      // The task lane is the CALLER's own compiled shell: a human / leader caller
      // has no governed Member shell to start a task on, so it is refused rather
      // than silently addressed to some member.
      const caller = ctx.caller
      if (caller.kind !== 'instance') {
        return {
          status: 'rejected',
          code: TEAM_TOOL_SHELL_TASK_NOT_MEMBER,
          message:
            "team-tools: team_shell_ask runs a task on the CALLING MEMBER's own governed shell; a non-instance caller is refused",
        }
      }
      const memberInstanceId = caller.instanceId
      if (!INSTANCE_ID_PATTERN.test(memberInstanceId)) {
        return {
          status: 'rejected',
          code: TEAM_TOOL_SHELL_TASK_NOT_MEMBER,
          message: `team-tools: the calling instance id '${memberInstanceId}' is outside the instance-identity namespace`,
        }
      }
      const rawAction = requireStringField(args, 'action', 16)
      if (rawAction !== 'run' && rawAction !== 'list' && rawAction !== 'read' && rawAction !== 'kill') {
        return {
          status: 'rejected',
          code: TEAM_TOOL_BAD_ARGUMENTS,
          message: "team-tools: team_shell_ask action must be one of 'run' | 'list' | 'read' | 'kill'",
        }
      }
      const action: 'run' | 'list' | 'read' | 'kill' = rawAction
      const base = {
        status: 'shell-task' as const,
        rootSessionId: ctx.rootSessionId,
        callerRole: caller.kind,
        action,
        memberInstanceId,
        requestToken: ctx.requestToken,
      }
      if (action === 'list') {
        return { ...base, tasks: await port.list(memberInstanceId) }
      }
      if (action === 'read' || action === 'kill') {
        const taskId = requireStringField(args, 'taskId', 128)
        if (action === 'kill') {
          const reason = typeof args['reason'] === 'string' ? args['reason'] : undefined
          return { ...base, killed: await port.kill(memberInstanceId, taskId, reason) }
        }
        const offset = typeof args['offset'] === 'number' ? args['offset'] : undefined
        const count = typeof args['count'] === 'number' ? args['count'] : undefined
        return {
          ...base,
          output: await port.read(memberInstanceId, taskId, {
            ...(offset === undefined ? {} : { offset }),
            ...(count === undefined ? {} : { count }),
          }),
        }
      }
      const toolName = requireStringField(args, 'tool', 64)
      // ONE reader for the execution tuple, shared with `team_request_control`:
      // the fingerprint the run declares must be computed from the SAME parse as
      // the one the request recorded, or the two could drift.
      const tuple = readShellTaskTuple(toolName, args['payload'], args['scope'])
      if (!tuple.ok) {
        return { status: 'rejected', code: tuple.code, message: tuple.message }
      }
      const declared = tuple.value
      const payload = args['payload'] as Record<string, unknown>
      const locator = declared.locator
      const access = declared.access
      const runFingerprint = shellTaskFingerprint(declared)
      const reason = requireStringField(args, 'reason', 2000)
      const correlation = typeof args['approvalCorrelation'] === 'string' && args['approvalCorrelation'].trim() !== ''
        ? args['approvalCorrelation']
        : ctx.requestToken
      // The durable request row is the SCOPE (see `resolveShellTaskApprovalScope`):
      // the leader's allow covers THAT identity, not a default the hub invented.
      const resolution = await resolveShellTaskApprovalScope(ctx.options.controlService, {
        rootSessionId: ctx.rootSessionId,
        memberInstanceId,
        correlation,
      })
      // THE ALLOW IS BOUND TO WHAT WAS APPROVED (2026-12-11, found in review).
      // The guard matches a durable request by its full scope identity and it
      // treats "no fingerprint on either side" as a MATCH, so an unbound row is
      // an allow for ANY resource. The refusals here are:
      //  - the durable read itself faulted (no report at all);
      //  - two rows share this correlation (the report cannot name the identity);
      //  - a row with no fingerprint never authorizes this run;
      //  - a row whose fingerprint is another execution effect never does either.
      // Only "no row at all" falls through, and that path is the authority's own
      // `no-request` verdict for an ask locator (an `allow` locator is refused by
      // the takeover as APPROVAL_NOT_ASKED — it needs no grant, not no authority).
      if (resolution.kind === 'read-fault') {
        return {
          ...base,
          status: 'rejected',
          code: 'APPROVAL_SCOPE_UNREADABLE',
          message:
            `team-tools: the durable control state could not be read while resolving '${correlation}', so this run cannot know what the Leader approved (${resolution.detail}). `
            + 'Nothing was spawned and no allow was consumed.',
        }
      }
      if (resolution.kind === 'ambiguous') {
        return {
          ...base,
          status: 'rejected',
          code: 'APPROVAL_SCOPE_AMBIGUOUS',
          message:
            `team-tools: ${resolution.count} durable control requests carry the correlation '${correlation}', so this run cannot name which one was allowed. `
            + 'Nothing was spawned and no allow was consumed; re-file the request so one row owns one correlation.',
        }
      }
      const approvalScope = resolution.kind === 'row'
        ? {
          actionName: resolution.actionName,
          ...(resolution.toolName === undefined ? {} : { toolName: resolution.toolName }),
          ...(resolution.operationFingerprint === undefined ? {} : { operationFingerprint: resolution.operationFingerprint }),
        }
        : undefined
      if (approvalScope !== undefined) {
        if (approvalScope.operationFingerprint === undefined) {
          return {
            ...base,
            status: 'rejected',
            code: 'APPROVAL_SCOPE_UNBOUND',
            message:
              `team-tools: the durable control request '${correlation}' carries no operation fingerprint, so its allow is bound to nothing. `
              + "Re-file it with team_request_control's tool + payload + scope (the same tuple this run declares) and have the Leader allow that row.",
          }
        }
        if (approvalScope.operationFingerprint !== runFingerprint) {
          return {
            ...base,
            status: 'rejected',
            code: 'APPROVAL_SCOPE_MISMATCH',
            message:
              `team-tools: the durable allow '${correlation}' was granted for a DIFFERENT execution `
              + `(approved ${approvalScope.operationFingerprint}, this run ${runFingerprint}). `
              + 'A one-shot allow covers exactly the payload, locator, access axis, workdir, background flag and timeout it was approved for.',
          }
        }
      }
      return {
        ...base,
        task: await port.run({
          memberInstanceId,
          toolName,
          payload,
          scope: { locator, access },
          reason,
          rootSessionId: ctx.rootSessionId,
          correlation,
          ...(approvalScope === undefined ? {} : { approvalScope }),
        }),
      }
    },
  }
}

export function createTeamTools(options: TeamToolsOptions): TeamToolSet {
  const specs: readonly ToolSpec[] = [
    listMembersSpec(),
    listTemplatesSpec(),
    inspectConfigSpec(),
    createMemberSpec(),
    delegateSpec(),
    followUpSpec(),
    collectSpec(),
    sendMessageSpec(),
    reportProgressSpec(),
    requestControlSpec(),
    resolveControlSpec(),
    listPendingControlSpec(),
    archiveMemberSpec(),
    permissionSpec('grant'),
    permissionSpec('revoke'),
    shellTaskSpec(),
  ]
  return {
    tools: specs.map((spec) => makeDefinition(options, spec)),
    ...(options.shellTask === undefined ? {} : { shellTasks: options.shellTask }),
  }
}
