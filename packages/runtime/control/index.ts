/**
 * P6-T4 — the durable control/approval plane of the Team runtime
 * (TaskDoc §11.7 P6-T4; Development Plan §19; Architecture §25).
 *
 * The public surface of the module:
 * - `createControlService` — the durable control plane service over an
 *   open TeamDomain (requestControl / resolveControl / abandonControl-
 *   Request — the pre-alpha3 PR-D inline abort path / listControlState /
 *   guardOperation / checkExternalOperation — the A2C-4 shared read-only
 *   external hard last-mile recheck / awaitControlDecision — the alpha.2
 *   synchronous wait bridge);
 * - the closed vocabulary (request kinds, the canonical subject kinds —
 *   pre-alpha3 PR-D: instance | template | team — the execution
 *   couplings guarded | inline, decision values/reasons, guard block
 *   reasons, the control-service error codes) and the record types
 *   (ControlRequestRecord / ControlDecisionRecord / ControlConsumption-
 *   Record / ControlAbandonmentRecord / ControlCorruptLegRecord /
 *   ControlGuardVerdict / ControlOperationScope).
 *
 * What this module IS (and deliberately is NOT):
 *
 * - It IS the durable authority for control requests/decisions: every
 *   request, decision, allow-consumption and (pre-alpha3 PR-D) abandon
 *   is an append-only TeamDomain ledger fact (`control-request-recorded`
 *   / `control-decision-recorded` / `control-allow-consumed` /
 *   `control-request-abandoned`) — recoverable after a restart by
 *   re-opening the repositories (no in-memory state is authority,
 *   invariant 45), and the last-mile guard is a plain exported function
 *   the P6-T6 tool layer consults BEFORE executing. The request scope is
 *   keyed on the CANONICAL SUBJECT (closed `instance | template | team`;
 *   the legacy `targetInstanceId`-only addressing normalizes to the
 *   instance subject — byte-identical for old rows), and the two
 *   execution couplings (`guarded` — ABSENT = the legacy flow; `inline`
 *   — request → wait → decision, abort durably records the abandon fact,
 *   the terminal mark the guard blocks over) are additive optional
 *   record fields (ABSENT = legacy semantics).
 * - it is NOT a tool executor: the decision only AUTHORIZES the exact
 *   operation scope; the operation itself still runs through the DSH
 *   tool pipeline (Development Plan 19.4);
 * - it is NOT a second authority path: team/target resolution, caller
 *   identity/role and envelope bounds are REUSED from the P6-T2 facade
 *   (`resolveTeamAndTarget` / `resolveCaller` / `callerEnvelope` +
 *   `enforceEnvelope` over the closed `request-control` /
 *   `resolve-control` ops) — the facade's typed TeamRuntimeError codes
 *   surface unchanged;
 * - it is NOT bound to the P6-T2 facade's generic coordination payload
 *   vocabulary (`CONTROL_DECISION_VALUES` = approved/denied there is an
 *   evidence-payload discriminator of the facade's
 *   `team-coordination-recorded` facts; THIS module's `allow` / `deny` /
 *   `stale-denied` are the durable ControlDecision values of the
 *   `control-decision-recorded` rows — two different layers, two
 *   different vocabs).
 *
 * P6-T6 wiring (the last-mile seam — no CORE_SEAM_BLOCKER): the tool
 * layer registers the guarded tool so that, BEFORE the DSH tool pipeline
 * executes the operation, it calls
 *
 * ```
 * const verdict = await controlService.guardOperation({
 *   rootSessionId, targetInstanceId, actionName,
 *   toolName, capabilityDomain?, correlation,
 *   operationFingerprint?,
 * })
 * if (!verdict.allowed) { /* refuse, citing verdict.reason *\/ }
 * // else execute through the tool pipeline — exactly once
 * ```
 *
 * (the characterized `pre-execute` / TOOL_GUARD seam of the Development
 * Plan 15 seam table — a public composition point the tool layer owns;
 * no upstream PRIVATE seam is required). `correlation` is the caller's
 * stable logical-operation token — the same token the requestControl
 * call carried — which is what ties the request, the decision and the
 * guarded execution to ONE logical operation (Architecture 18.2).
 * `operationFingerprint` (alpha.2 exact-scope extension, OPTIONAL) is
 * the resource + payload impact identity of the operation: ABSENT = the
 * legacy scope identity (existing durable Control rows keep working
 * unchanged); PRESENT = the approval is bound to the exact fingerprint
 * (it participates in the scope's identity and in the request
 * idempotency key, and it is strictly SEPARATE from `correlation` — the
 * fingerprint is NOT a correlation substitute: the same write content
 * under a NEW correlation starts a NEW independent approval, and the
 * same correlation under a DIFFERENT fingerprint is a different
 * request that must never reuse the other's approval).
 *
 * Exactly-once: an allow decision is CONSUMED by the guard's
 * check-and-reserve (durable `control-allow-consumed` fact, under the
 * per-team lock). A second attempt with the same scope (same
 * correlation, same fingerprint — including both absent) finds the
 * consumed decision and is blocked (`allow-consumed`); a new attempt
 * must carry a NEW correlation and a NEW control request.
 *
 * Synchronous wait bridge (alpha.2 §9.4): `controlService.
 * awaitControlDecision({ rootSessionId, requestId, signal? })` resolves
 * when a durable ControlDecision for the requestId appears — the
 * authority is ALWAYS the durable control rows (the waiter only solves
 * liveness; it writes nothing and is never consulted by the guard or
 * the resolvers). The alpha.2 implementation polls the durable state at
 * an injectable cadence (default 250 ms — `ControlServiceOptions.
 * waitPollIntervalMs`), rejects with typed CONTROL_WAIT_ABORTED on
 * signal abort and typed CONTROL_WAIT_CLOSED when the durable control
 * plane closes while waiting. Cancellation never decides: the request
 * stays durable and a later resolve is unaffected.
 *
 * @module @dsh-agent-team/runtime/control
 */

export {
  CONTROL_ERROR_CODES,
  CONTROL_ERROR_CODE_VALUES,
  ControlError,
  isControlError,
} from './errors.js'
export type { ControlErrorCode } from './errors.js'

export {
  APPROVAL_CASE_IDENTITY_PROBLEMS,
  APPROVAL_CASE_READ_PROBLEMS,
  // A4-PR7 Task 7.0 (ADR A1-14): the persisted authority point and the
  // closed verdict of the consumption-point recheck. Barrelled because a
  // type no barrel publishes is a type the assembly layer cannot name.
  CONTROL_AUTHORITY_MATCHER_KINDS,
  CONTROL_AUTHORITY_MATCHER_KIND_VALUES,
  CONTROL_AUTHORITY_RECHECK_KINDS,
  CONTROL_AUTHORITY_RECHECK_KIND_VALUES,
  CONTROL_CASE_OUTCOMES,
  CONTROL_CASE_OUTCOME_VALUES,
  CONTROL_CASE_TERMINAL_OUTCOMES,
  CURRENT_LEG_TRANSFER_CAUSES,
  CONTROL_DECISION_REASON_VALUES,
  CONTROL_DECISION_REASONS,
  CONTROL_DECISION_VALUES,
  CONTROL_DECISION_VALUE_VALUES,
  CONTROL_ESCALATION_SUCCESSOR,
  CONTROL_EXECUTION_COUPLINGS,
  CONTROL_EXECUTION_COUPLING_VALUES,
  CONTROL_GUARD_BLOCK_REASON_VALUES,
  CONTROL_GUARD_BLOCK_REASONS,
  CONTROL_LEG_TERMINAL_REASONS,
  CONTROL_LEG_TERMINAL_REASON_VALUES,
  CONTROL_REQUEST_KIND_VALUES,
  CONTROL_REQUEST_KINDS,
  CONTROL_RESOLVER_ROLES,
  CONTROL_REVIEW_ACTIONS,
  CONTROL_REVIEW_ACTION_VALUES,
  CONTROL_SUBJECT_KINDS,
  CONTROL_SUBJECT_KIND_VALUES,
  CONTROL_UNRESOLVABLE_AUTHORITIES,
  controlEscalationSuccessor,
  hasAuthorityResolver,
  isControlAuthorityScope,
  isControlExecutionCoupling,
  isControlSubjectKind,
  isProposalAuthorityPosition,
} from './types.js'
export type {
  ApprovalCaseIdentity,
  ApprovalCaseIdentityInput,
  ApprovalCaseIdentityLookup,
  ApprovalCaseIdentityProblem,
  ApprovalCaseReadProblem,
  ApprovalCaseReadOutcome,
  ApprovalCaseState,
  ApprovalCaseSummary,
  ControlAbandonmentRecord,
  ControlAuthorityMatcherKind,
  ControlAuthorityRecheck,
  ControlAuthorityRecheckInput,
  ControlAuthorityRecheckPort,
  ControlAuthorityScope,
  ControlCallerRef,
  ControlCaseClosure,
  ControlCaseOutcome,
  ControlCaseTerminalOutcome,
  ControlConsumptionRecord,
  ControlDecisionRecord,
  ControlDecisionReason,
  ControlDecisionValue,
  ControlEscalationOutcome,
  ControlEscalationRecord,
  ControlExecutionCoupling,
  ControlExternalVerdict,
  ControlGuardBlockReason,
  ControlGuardOperationOptions,
  ControlGuardVerdict,
  ControlLegTerminalReason,
  ControlOperationScope,
  ControlRequestKind,
  ControlRequestLegOutcome,
  ControlRequestNotificationPort,
  ControlRequestRecord,
  ControlReviewAction,
  ControlReviewEvent,
  ReviewTaskSummary,
  CurrentLegTransferActor,
  CurrentLegTransferCause,
  CurrentLegTransferRecord,
  TransferCurrentLegInput,
  ControlService,
  ControlServiceOptions,
  ControlStateSnapshot,
  ControlSubject,
  ControlSubjectKind,
  ControlWaitSignal,
} from './types.js'

export {
  createLeaderControlNotifier,
  renderLeaderApprovalNotification,
} from './leader-notification.js'
export type { LeaderControlNotifierDeliver } from './leader-notification.js'

// Round 149 — the TRANSFER notice: the Leader-facing text for a durable
// `control-current-leg-transferred` fact. Separate renderer (and a separate
// dedup token) because the creation-time bytes are pinned by the C1 goldens
// and a transfer is a different message to a different reader.
export { renderLeaderTransferNotification } from './leader-transfer-notification.js'
export type { LeaderTransferNotifierDeliver } from './leader-transfer-notification.js'

export { createControlService } from './service.js'
