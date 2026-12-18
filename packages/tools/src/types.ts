/**
 * P6-T6 — @dsh-agent-team/tools types: the model-facing team tool surface.
 *
 * The closed vocabulary of the package:
 * - the structural tool definition (a mirror of the DSH host's public tool
 *   definition shape — this package deliberately imports NO upstream types,
 *   only its own sibling packages);
 * - the lossless-JSON result union every tool settles to;
 * - the factory options (the sanctioned runtime satellite set — the tool
 *   layer holds no team state of its own and performs no durable write).
 *
 * This module contains types only (no runtime code).
 *
 * @module @dsh-agent-team/tools/types
 */

import type {
  ActionCaller,
  RuntimeActionEffect,
  TeamRuntime,
} from '../../runtime/admission/index.js'
import type {
  ControlDecisionRecord,
  ControlEscalationOutcome,
  CurrentLegTransferRecord,
  ControlGuardBlockReason,
  ControlRequestRecord,
  ControlService,
} from '../../runtime/control/index.js'
import type { MessagingCoordinator } from '../../runtime/messaging/index.js'
import type { ActivityFactRow, ActivityLedger } from '../../runtime/activity/index.js'
import type { RemoteSafeJsonValue } from '../../contracts/src/index.js'

/**
 * The JSON-schema object the DSH tool registry accepts for tool parameters
 * (the public parameter shape: an object with named properties).
 */
export interface TeamToolParameterSchema {
  readonly type: 'object'
  readonly properties: Record<string, unknown>
  readonly required: readonly string[]
  readonly additionalProperties: boolean
}

/**
 * The execution context the host pipeline passes to a registered tool's
 * body (structural subset: only what the team tools read — the calling
 * agent's session id and the call identity).
 */
export interface TeamToolExecContext {
  readonly callId?: unknown
  readonly name?: string
  readonly arguments?: unknown
  /** The agent on whose behalf the call runs (its id is the session id). */
  readonly agent?: { readonly id?: unknown }
  readonly signal?: unknown
}

/**
 * One registered team tool definition (structural mirror of the host's
 * public tool definition: name, description, parameter schema, the
 * mandatory canonical output declaration, and the execution body).
 *
 * The body returns ONLY its canonical lossless-JSON value (a
 * {@link TeamToolsResult}); the host pipeline validates it against the
 * permissive output schema and renders it to model content.
 */
export interface TeamToolDefinition {
  readonly name: string
  readonly description: string
  readonly parameters: TeamToolParameterSchema
  readonly output: {
    /** Permissive by design: the result union varies per outcome. */
    readonly schema: Record<string, unknown>
    /** Pure projection from the validated value to model content. */
    render(
      args: unknown,
      value: unknown,
    ): readonly { readonly type: 'text'; readonly text: string }[]
  }
  execute(
    args: unknown,
    exec: TeamToolExecContext,
  ): Promise<TeamToolsResult>
}

/**
 * R847 (issue #847) — one row of the `team_list_pending_control` projection:
 * the durable `ControlRequestRecord` VERBATIM plus the flattened
 * `reviewPayload.intent` display copy (when the durable row carries one).
 *
 * ADDITIVE ONLY: every field of the underlying record is untouched and
 * `intent` is absent exactly when the row stored no intent. The intent is
 * NON-AUTHORITATIVE — authorisation still matches on the durable
 * fingerprint/authority scope — it exists so a reviewer can read the real
 * command / file size instead of only a `sha256:…`.
 */
export interface PendingControlRecord extends ControlRequestRecord {
  readonly intent?: RemoteSafeJsonValue
}

/**
 * The closed lossless-JSON result union of every team tool:
 *
 * - `executed`            — one facade action ran (list/inspect/
 *                           follow-up/delegate/create-member); the durable
 *                           effect travels verbatim;
 * - `delivered`           — one team message was admitted AND delivered
 *                           (the messaging coordinator outcome);
 * - `progress-recorded`   — one activity progress row was durably
 *                           recorded (the ledger row travels verbatim);
 * - `control-requested`   — one durable control request row was recorded
 *                           (idempotent over the scope identity);
 * - `control-resolved`    — one durable control decision row was recorded;
 * - `blocked`             — the last-mile guard refused the guarded
 *                           operation (closed guard block reason; zero
 *                           side effects);
 * - `rejected`            — a typed business rejection (closed runtime /
 *                           control / messaging / activity / tool-layer
 *                           error code) or the caller could not be
 *                           resolved.
 *
 * Typed outcomes settle as RESULTS (the model sees them as normal control
 * flow); only unexpected errors throw (the host marks them tool errors).
 */
export type TeamToolsResult =
  | {
      readonly status: 'permission-mutated'
      readonly rootSessionId: string
      readonly targetInstanceId: string
      /** Which governance verb ran (grant_instance / revoke_instance). */
      readonly verb: 'grant' | 'revoke'
      /** Durable effect (the governance lane's dedupe-aware answer). */
      readonly changed: boolean
      /** Governance lane code when the settled result carries one. */
      readonly code?: string
      readonly reason?: string
    }
  | {
      readonly status: 'executed'
      readonly action: string
      readonly rootSessionId: string
      readonly callerRole: string
      readonly targetInstanceId?: string
      readonly effect: RuntimeActionEffect
      readonly requestToken: string
    }
  | {
      /**
       * `team_shell_ask` — the closed answer of the per-call shell-task entry
       * (additive, 2026-12-11). `run` answers the accepted task; `list` / `read`
       * / `kill` answer the addressed Member's tasks only.
       */
      readonly status: 'shell-task'
      readonly rootSessionId: string
      readonly callerRole: string
      readonly action: 'run' | 'list' | 'read' | 'kill'
      readonly memberInstanceId: string
      readonly task?: TeamShellTaskRunView
      readonly tasks?: readonly TeamShellTaskRecordView[]
      readonly output?: TeamShellTaskReadView
      readonly killed?: boolean
      readonly requestToken: string
    }
  | {
      readonly status: 'delivered'
      readonly rootSessionId: string
      readonly action: 'send-message'
      readonly callerRole: string
      readonly recipientInstanceId: string
      readonly deliveryMode: string
      readonly deliveredToInstanceId: string
      readonly deliveredToSessionId: string
      readonly factSequence: number
      readonly deliveredSequence: number
      readonly requestToken: string
      /** issue #871 (additive): the inbox queue the input joined ('next-turn'). */
      readonly landingTarget?: 'next-turn' | 'next-step'
      /** issue #871 (additive): the recipient status at the acceptance instant. */
      readonly recipientStatusAtAcceptance?: 'idle' | 'running' | 'unknown'
      /**
       * issue #871 (additive): `true` when the input was accepted while the
       * recipient's turn was already OPEN — i.e. it waits behind that turn,
       * which may never end. Absent = the port cannot tell.
       */
      readonly queuedBehindOpenTurn?: boolean
    }
  | {
      readonly status: 'progress-recorded'
      readonly rootSessionId: string
      readonly instanceId: string
      /** Committed scalar receipt. Storage metadata stays in the activity ledger. */
      readonly row: Pick<ActivityFactRow, 'subject' | 'sequence' | 'progress' | 'requestToken'>
    }
  | {
      readonly status: 'control-requested'
      readonly request: ControlRequestRecord
      /**
       * ADDITIVE (2026-12-11, one-shot approvals): whether this row's allow is
       * BOUND to one execution tuple. `'scope-bound'` means the row carries
       * `operationFingerprint` and only a shell task declaring the same tuple
       * can consume it; `'unbound: …'` explains — in one sentence — why no
       * shell task can consume the allow at all (the request named no
       * tool/payload/scope). Absent on rows produced before the field existed.
       */
      readonly binding?: string
      /**
       * ADDITIVE (2026-12-11): the digest `shellTaskFingerprint` recorded on
       * the durable row, echoed so the requester can quote exactly what it
       * bound. Absent exactly when `binding` reports `unbound`.
       */
      readonly operationFingerprint?: string
    }
  | {
      readonly status: 'control-resolved'
      readonly decision: ControlDecisionRecord
    }
  // A4-PR5 (rebase round, PR4 hand-off duty b): the reviewer ESCALATED the
  // leg. This arm is the closed-union admission PR4 named as its seam — the
  // durable escalation is a leg fact + terminal `deny(reason escalated)` +
  // the risen leg (A5-5/A1-12), which is NOT a `ControlDecisionRecord` and
  // must not be laundered into `control-resolved`.
  | {
      readonly status: 'control-escalated'
      readonly outcome: ControlEscalationOutcome
    }
  // A6-PR5: the Officer handed its current leader leg to the Leader. This is
  // a routing fact, never an approval; the union keeps it distinct from both
  // `control-resolved` and `control-escalated`.
  | {
      readonly status: 'control-transferred'
      readonly transfer: CurrentLegTransferRecord
    }
  | {
      readonly status: 'pending-control-listed'
      readonly rootSessionId: string
      readonly pending: readonly PendingControlRecord[]
      readonly count: number
      readonly truncated: boolean
      /**
       * R153 (R149-D2, additive READ only): the LEADER's own recent decision
       * history — the last `decisionHistoryLimit` durable decisions with their
       * decider — so that a Leader asked "who signed this leg" can cite the
       * fact instead of inferring it. A consumed leg leaves the `pending`
       * projection by design, which is exactly why this history exists.
       *
       * ABSENT on the assigned-Officer view: A6-PR5 scopes an Officer to its
       * own pending legs, and another case's decisions are not its to read.
       *
       * History only: it grants no authority, consumes nothing, and changes no
       * `pending` row.
       */
      readonly recentDecisions?: readonly PendingControlDecisionRow[]
      /** The `recentDecisions` window size when the field is present. */
      readonly decisionHistoryLimit?: number
      /** True when older decisions exist beyond the window. */
      readonly decisionHistoryTruncated?: boolean
    }
  | {
      readonly status: 'blocked'
      readonly toolName: string
      readonly correlation: string
      readonly reason: ControlGuardBlockReason
      readonly requestId?: string
      readonly decisionSequence?: number
    }
  | {
      readonly status: 'rejected'
      readonly code: string
      readonly message: string
      readonly details?: Record<string, unknown>
    }

/**
 * R153 (R149-D2): one row of the Leader's recent-decision history, projected
 * from the durable `control-decision-recorded` facts the control snapshot
 * already reports. The request identity (and, when the row is an Alpha.4 leg,
 * its case + ordinal) is joined from the durable request rows so the Leader can
 * tie a decision back to the case it closed.
 */
export interface PendingControlDecisionRow {
  readonly requestId: string
  /** Present when the decided row is an Alpha.4 leg row. */
  readonly approvalCaseId?: string
  /** Present when the decided row is an Alpha.4 leg row. */
  readonly legOrdinal?: number
  readonly decision: ControlDecisionRecord['decision']
  readonly decider: ControlDecisionRecord['decider']
  /** The durable decision fact's creation time (ISO-8601). */
  readonly decidedAt: string
  readonly decisionSequence: number
  /** The closed special-outcome reason, when the row carries one. */
  readonly reason?: ControlDecisionRecord['reason']
  /** The decider's free-form note (evidence text, never authority data). */
  readonly note?: string
}

/**
 * P0 (caller-root binding): the resolved tool caller — the caller
 * identity AND the owning team root the calling session actually
 * belongs to. The owning root comes from the durable domain (the
 * session's team-root binding / membership row), NEVER from the tool
 * arguments and never inferred by a tool body. The tool layer enforces
 * `rootSessionId === the requested rootSessionId` at the common entry
 * (a cross-root caller is rejected with
 * `TEAM_TOOL_CALLER_ROOT_MISMATCH` before any downstream effect) —
 * otherwise every Team's leader shares `inst-leader` and a Leader of
 * Team A could address Team B's ledger as Team B's leader.
 */
export interface ResolvedTeamToolCaller {
  readonly caller: ActionCaller
  readonly rootSessionId: string
}

/**
 * The factory ports (SD-DEPS): the "TeamRuntime public surface" the tool
 * layer delegates to — the facade plus the sanctioned satellites. Every
 * durable write flows through them; the tool layer itself writes nothing.
 */
/**
 * The CLOSED structured exec intent (round 7, parent item 3): the ONLY
 * way an entry expresses exec (shell-class) scope. The server canonicalizes
 * it into the exact execution fingerprint via the SAME semantics the
 * execution plane uses at pre-execute (`canonicalizeShellOperation`:
 * tool + command hash + canonical workdir KEY + background flag + explicit
 * timeout + sandbox mode) — arbitrary client strings can never self-label
 * as canonical. Field names mirror the shell tool's OWN argument names so
 * the canonicalization is the identity mapping onto the real exec shape.
 */
export interface TeamPermissionExecIntent {
  /** The closed shell-class tool (the resource key IS the tool name). */
  readonly tool: 'bash' | 'pwsh'
  /** The exact command string the exec fingerprint hashes. */
  readonly command: string
  /** Workdir input (absent = the tool's own default '.'). */
  readonly workdir?: string
  readonly run_in_background?: boolean
  /** EXPLICIT timeout only — never a deployment default (plan §4.4). */
  readonly timeoutMs?: number
  /** Requested sandbox mode string only; legality is decided at exec. */
  readonly sandbox_permissions?: string
}

/**
 * ONE-SHOT PER-CALL SHELL TASKS (2026-12-11) — the tool layer's view of the
 * Member-side hub. Structurally narrowed on purpose: the tool layer never
 * imports the runtime's registry, and it never sees a lane, a policy or an
 * approval adapter. It addresses ONE Member instance and gets a closed answer.
 */
export interface TeamShellTaskRecordView {
  readonly taskId: string
  readonly memberIdentity: string
  readonly toolName: string
  readonly sessionId: string
  readonly status: 'running' | 'completed' | 'failed' | 'killed'
  readonly startedAt: number
  readonly endedAt?: number
  readonly exitStatus?: number | null
  readonly reason: string
  readonly scope: { readonly locator: string; readonly access: 'read' | 'write' }
  readonly lastOutput?: string
}

export type TeamShellTaskRunView =
  | {
      readonly ok: true
      readonly taskId: string
      readonly sessionId: string
      readonly status: 'running'
      readonly cwd: string
      readonly writeRoot: string | null
      readonly mode: string
    }
  | { readonly ok: false; readonly code: string; readonly detail: string }

export interface TeamShellTaskReadView {
  readonly text: string
  readonly truncated: boolean
  readonly status: TeamShellTaskRecordView['status']
  readonly taskId: string
}

export interface TeamShellTaskPort {
  /**
   * Run ONE approved payload as a task on the CALLER's own governed shell. The
   * port owns lane selection, the one-shot approval consult and the terminal;
   * the tool owns argument validation only.
   */
  run(input: {
    readonly memberInstanceId: string
    readonly toolName: string
    readonly payload: unknown
    readonly scope: { readonly locator: string; readonly access: 'read' | 'write' }
    readonly reason: string
    readonly rootSessionId: string
    readonly correlation: string
    readonly actionName?: string
    /**
     * The EXACT identity fields of the durable control request this run
     * consumes (resolved from the request row by the tool layer). The hub
     * copies them verbatim into the one-shot scope instead of inventing
     * defaults; ABSENT means no single request matched the correlation.
     */
    readonly approvalScope?: {
      readonly actionName: string
      readonly toolName?: string
      readonly operationFingerprint?: string
    }
  }): Promise<TeamShellTaskRunView>
  list(memberInstanceId: string): Promise<readonly TeamShellTaskRecordView[]>
  read(
    memberInstanceId: string,
    taskId: string,
    opts?: { readonly offset?: number; readonly count?: number },
  ): Promise<TeamShellTaskReadView>
  kill(memberInstanceId: string, taskId: string, reason?: string): Promise<boolean>
}

export interface TeamToolsOptions {
  /** The unified runtime/control action facade (all facade actions). */
  readonly teamRuntime: TeamRuntime
  /** The durable control plane (request/resolve + the last-mile guard). */
  readonly controlService: ControlService
  /** The messaging coordinator (facade admission + delivery + confirmation). */
  readonly messaging: MessagingCoordinator
  /** The activity ledger (guarded progress writes + durable reads). */
  readonly activity: ActivityLedger
  /**
   * Resolves the calling authority + its OWNING team root from the
   * calling session id (SD-CALLER, injected mock-first). The tool layer
   * never trusts the session id alone: the runtime re-validates caller
   * identity and role from the durable domain on every call, and the
   * returned `rootSessionId` must be the session's real team ownership
   * (the gate against a cross-root addressing — a tool argument can
   * name any root, the caller can only own one).
   * @throws when the session cannot be resolved to a team caller.
   */
  readonly resolveCaller: (sessionId: string) => Promise<ResolvedTeamToolCaller>
  /**
   * pre-alpha3 PR4 ROUND 5 (FIX-2a) — the Leader's permission grant/revoke
   * entries over the ONE governance mutation authority (the SAME service the
   * human RPC lane reaches). ABSENT by default: the two permission tools
   * then reject typed (`TEAM_TOOL_PERMISSION_UNWIRED`, zero write).
   * SERVER-SIDE everything: the authority rides the caller identity the
   * host resolved (Leader-gated), and file-rule PATHS canonicalize through
   * `canonicalizeFile` at the TARGET member's durable effective workspace —
   * a client-supplied key is never authorization input.
   */
  readonly permission?: {
    /** Routes one closed permission mutation (grant_instance /
     *  revoke_permission) through the SHARED lifecycle mutation lane onto the
     *  governance service; typed refusals THROW errors carrying `code`
     *  (the tool forwards the code verbatim). */
    readonly mutatePermission: (
      mutationArgs: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>
    /** Canonicalizes one file-rule path at the ADDRESSED team's TARGET member
     *  effective workspace through the host's fs provider (throws on any
     *  fault — the tool maps it to a typed rejection, never a raw-path
     *  authority). ROUND 7 (parent BLOCK-2): the TEAM is the per-call
     *  addressed ctx.rootSessionId — never a boot-row capture. */
    readonly canonicalizeFile: (
      teamSessionId: string,
      targetInstanceId: string,
      path: string,
    ) => Promise<string>
    /** Canonicalizes one CLOSED structured exec intent (bash|pwsh + command +
     *  exec params) into the EXACT execution fingerprint the execution plane
     *  itself computes (server-side canonicalizeShellOperation semantics).
     *  ROUND 7 (parent item 3): a client-supplied fingerprint string is NEVER
     *  accepted — the only way to express exec scope through an entry is a
     *  structured intent this seam canonicalizes. Throws on any fault. */
    readonly canonicalizeExecIntent: (
      teamSessionId: string,
      targetInstanceId: string,
      intent: TeamPermissionExecIntent,
    ) => Promise<string>
  }
  /**
   * ONE-SHOT PER-CALL SHELL TASKS (2026-12-11, additive). The Member-side hub
   * the `team_shell_ask` entry addresses. ABSENT by default: the entry then
   * rejects typed (`TEAM_TOOL_SHELL_TASK_UNWIRED`, zero effect).
   *
   * WHY A PORT AND NOT A SERVICE LOOKUP: the lane, the policy revision and the
   * approval authority belong to the ADDRESSED Member's own realm, which is
   * mounted per agent scope; a tool must never resolve another Member's shell.
   * The hub answers only for the Member instance it was asked about, and it
   * refuses an unattached one instead of defaulting.
   */
  readonly shellTask?: TeamShellTaskPort
}
