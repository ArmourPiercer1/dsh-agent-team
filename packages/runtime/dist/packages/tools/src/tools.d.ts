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
import type { TeamShellTaskPort, TeamToolDefinition, TeamToolsOptions } from './types.js';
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
export declare function shellTaskFingerprint(input: {
    readonly tool: string;
    readonly command: string;
    readonly locator: string;
    readonly access: 'read' | 'write';
    readonly workdir: string | null;
    readonly runInBackground: boolean | null;
    readonly timeoutMs: number | null;
}): string;
/** The registered team tool set. */
export interface TeamToolSet {
    /** The closed tool definitions (registration order; the set has GROWN
     *  through the series — C1, the archive round, and PR4 round 5 each
     *  extended it — it is not a frozen thirteen). */
    readonly tools: readonly TeamToolDefinition[];
    /**
     * The Member-side shell-task hub this set was built over (additive,
     * 2026-12-11). The composing glue forwards it to the realm mount, which
     * attaches each Member's entry; `undefined` = the entry is unwired.
     */
    readonly shellTasks?: TeamShellTaskPort;
}
export declare function createTeamTools(options: TeamToolsOptions): TeamToolSet;
//# sourceMappingURL=tools.d.ts.map