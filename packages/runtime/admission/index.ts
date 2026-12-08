/**
 * P6-T2 — TeamRuntime admission: the authority/envelope/quota/compat
 * resolution layer of the unified runtime/control action facade.
 *
 * Composition:
 *   - `errors.ts`   — the closed TeamRuntime error-code vocabulary
 *   - `types.ts`    — the caller roles, request/result/effect vocabulary,
 *                     the facade ports (TeamRuntimeOptions/TeamRuntime)
 *   - `actions.ts`  — the closed action registry (name -> category/ops/
 *                     effect) + request validation (step 0)
 *   - `resolve.ts`  — steps 1-2: instanceId-first team/target resolution +
 *                     caller identity/role from the TeamDomain
 *   - `envelope.ts` — step 3: the caller's effective mutation envelope
 *                     (team/template/overlay intersection, fail closed)
 *   - `gate.ts`     — step 4: the compatibility/work-state gates (inv 50)
 *                     + the provider error mapping (step 5 quota codes)
 *
 * The documented enforcement order (the facade contract, enforced in
 * `action-router/router.ts`):
 *   (0) request validation (closed action vocabulary, per-action shape);
 *   (1) team + target resolution (instanceId-first; label/template tokens
 *       REJECTED — invariant 19);
 *   (2) caller identity + role from the TeamDomain (human/leader/member;
 *       DISPOSED/ARCHIVED callers are stale);
 *   (3) caller authority + mutation envelope (human: not team-envelope-bound,
 *       inv 34; leader: team envelope, inv 36; member: team ∩ template ∩
 *       instance overlay, fail closed, inv 37);
 *   (4) compatibility/admission (inv 50: the compat gate blocks NEW WORK;
 *       work targets must be work-accepting);
 *   (5) quota (creation actions enforce inside the ActivationProvider step
 *       7 under its per-team lock; boundary: count+1 > limit rejects);
 *   (6) durable effects (TeamDomain repositories only, inv 41).
 *
 * Rejection at steps 0-5 carries ZERO durable side effects (no repository
 * `put` has run); the single effect-phase fault code is
 * DURABLE_WRITE_FAILED (bounded partial-commit semantics documented in
 * `action-router/effects.ts`).
 */

export {
  TEAM_RUNTIME_ERROR_CODES,
  TEAM_RUNTIME_ERROR_CODE_VALUES,
  TeamRuntimeError,
  isTeamRuntimeError,
} from './errors.js'
export type { TeamRuntimeErrorCode } from './errors.js'

// pre-alpha3 PR-F (plan §F.4): the config-inspected same-source fact
// views (the closed effective-capability set minus the generic
// `permissions` cell + the committed-policyState / requirement /
// recovery durable-fact builders) are appended to the types re-export.
export {
  CALLER_ROLES,
  CALLER_ROLE_VALUES,
  WORK_DELIVERY_STATUSES,
  WORK_EXECUTION_MODES,
  effectivePolicyView,
  memberSummary,
  CONFIG_INSPECTED_EFFECTIVE_CAPABILITIES,
  configInspectedPolicyStateView,
  configInspectedRequirementView,
  configInspectedRecoveryView,
} from './types.js'
export type {
  ActionCaller,
  CallerRole,
  LifecycleCommitPort,
  RuntimeActionEffect,
  TeamRuntime,
  TeamRuntimeActionOutcome,
  TeamRuntimeActionRequest,
  TeamRuntimeOptions,
  TemplateFeedContext,
  WorkActivityPort,
  WorkDeliveryPort,
  WorkDeliveryResult,
  WorkDeliveryStatus,
  WorkExecutionMode,
  WorkLivenessPort,
  WorkLivenessSnapshot,
  WorkStatusEntry,
  ConfigInspectedPolicyStateView,
  ConfigInspectedRequirementView,
  ConfigInspectedRecoveryView,
} from './types.js'

export {
  ACTION_NAMES,
  ACTION_NAME_VALUES,
  ACTION_CATEGORIES,
  RUNTIME_OPS,
  PROGRESS_VALUES,
  CONTROL_DECISION_VALUES,
  ACTION_SPECS,
  actionSpecOf,
  validateActionRequest,
  workExecutionModeOf,
} from './actions.js'
export type {
  ActionCategory,
  ActionName,
  ActionSpec,
  ControlDecision,
  ProgressValue,
  RuntimeOp,
} from './actions.js'

export {
  checkCallerRoleAuthority,
  resolveCaller,
  resolveInstanceToken,
  resolveTeamAndTarget,
} from './resolve.js'
export type { ResolvedCaller, ResolvedTeamTarget } from './resolve.js'

export {
  ALL_MUTATION_OPS,
  callerEnvelope,
  ENVELOPE_EXEC_OPS,
  enforceEnvelope,
  leaderExecEnvelopeOps,
  overlayEnvelopeOf,
} from './envelope.js'

export {
  enforceCompatibilityGate,
  enforceWorkAcceptingState,
  isNewWorkAdmission,
  mapActivationError,
} from './gate.js'
// pre-alpha3 PR-E (plan §E.4/§E.7/§E.8/§E.10): the requirement/recovery gate
// (the LIVE new-work admission gate that supersedes `enforceCompatibilityGate`).
export {
  actionImpactOf,
  enforceRequirementGate,
  evaluateAllScopes,
  readRequirementFacts,
} from './requirement-gate.js'
export type {
  OpenIncident,
  RequirementGateOptions,
  RequirementGateOutcome,
} from './requirement-gate.js'
