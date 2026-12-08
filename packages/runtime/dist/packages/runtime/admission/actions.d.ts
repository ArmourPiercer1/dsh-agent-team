/**
 * P6-T2 — the closed TeamRuntime action vocabulary.
 *
 * The registry maps every runtime/control action to (a) its category, (b)
 * the mutation operation(s) of the caller's mutation envelope it requires
 * (reads carry no op — they are not mutations and are open to every LIVE
 * caller; documented ruling), and (c) its durable effect.
 *
 * Action vocabulary basis: Development Plan §19.6 first-round tool contract
 * ("authority must go through the Runtime uniformly"): list_team_members /
 * list_team_templates, create/delegate instance, follow_up_instance,
 * send_team_message, report_progress, request_control, resolve_control,
 * archive/restore/dispose where authorized, inspect effective config.
 *
 * The MUTATION OPERATION vocabulary (the envelope op names) is closed for
 * P6-T2: `assign-task`, `create-member`, `send-message`, `report-progress`,
 * `request-control`, `resolve-control`, `archive-member`, `restore-member`,
 * `dispose-member`. Blueprint envelopes allow/deny EXACTLY these op names.
 *
 * Addressing: instance-first everywhere (invariant 18/19). The two
 * delegation fields of the request are the ActivationProvider's own
 * addressing protocol (DevPlan §24.1 M1-M5) for the creation actions —
 * not a second action-addressing vocabulary.
 *
 * Durable fact families (kebab-case, no slashes — census scanner safe):
 * - `team-work-admitted`        (follow-up / delegate-continue)
 * - `member-lifecycle-changed`  (archive / restore / dispose)
 * - `team-coordination-recorded`(send-message / report-progress /
 *                               request-control / resolve-control)
 * Provider-routed creations carry their OWN provider ledger facts.
 */
import type { CallerRole, TeamRuntimeActionRequest, WorkExecutionMode } from './types.js';
import type { ActionImpactClass } from '../requirements/index.js';
/** The closed action names. */
export declare const ACTION_NAMES: {
    /** List the team's member instances (read, team-scoped). */
    readonly LIST_MEMBERS: "list-members";
    /** List the bound blueprint's member templates (read, team-scoped). */
    readonly LIST_TEMPLATES: "list-templates";
    /** Inspect one instance's effective capability policy (read). */
    readonly INSPECT_CONFIG: "inspect-config";
    /** Read the durable state of admitted work units by requestToken
     *  (issue #1 / CCR-3; the async admission receipt's terminal read-back
     *  — a read: open to every live caller, no envelope op). */
    readonly WORK_STATUS: "work-status";
    /** Admit NEW WORK on an existing instance; the SAME child session is
     *  kept (invariant 24); CREATED/SETTLED targets transition to RUNNING
     *  (invariant 55). */
    readonly FOLLOW_UP: "follow-up";
    /** Delegate work (leader only): the provider resolves M1-M5 — continue
     *  an active instance (fresh_per_delegation templates and no-active
     *  instances create a NEW one, invariant 25) or create through the
     *  ActivationProvider (invariant 26). Requires BOTH `assign-task` and
     *  `create-member` envelope ops (a delegation MAY create — fail closed). */
    readonly DELEGATE: "delegate";
    /** Explicit member creation (leader `leader-explicit` or human
     *  `human-ui` source; template-level delegation naming REQUIRED). */
    readonly CREATE_MEMBER: "create-member";
    /** Send a team message to a member instance (coordination fact). */
    readonly SEND_MESSAGE: "send-message";
    /** Report progress on the target instance (coordination fact). */
    readonly REPORT_PROGRESS: "report-progress";
    /** Request a control decision on the target instance (coordination fact). */
    readonly REQUEST_CONTROL: "request-control";
    /** Resolve a control request on the target instance (coordination fact). */
    readonly RESOLVE_CONTROL: "resolve-control";
    /** Archive the target member (lifecycle ARCHIVED; closes admission and
     *  quiesces, invariant 52). */
    readonly ARCHIVE_MEMBER: "archive-member";
    /** Restore the target member ARCHIVED -> SETTLED (invariant 53; no Agent
     *  resume). */
    readonly RESTORE_MEMBER: "restore-member";
    /** Dispose the target member (lifecycle DISPOSED; terminal). */
    readonly DISPOSE_MEMBER: "dispose-member";
};
/** One of the closed action names. */
export type ActionName = (typeof ACTION_NAMES)[keyof typeof ACTION_NAMES];
/** Every action name value, for membership checks. */
export declare const ACTION_NAME_VALUES: readonly string[];
/** The closed action categories. */
export declare const ACTION_CATEGORIES: {
    /** No mutation: open to every live caller (no envelope op). */
    readonly READ: "read";
    /** New work on an existing instance (the compatibility gate applies). */
    readonly WORK: "work";
    /** New instance creation (routed through the ActivationProvider). */
    readonly CREATION: "creation";
    /** Team coordination (message / control / progress facts). */
    readonly COORDINATION: "coordination";
    /** Member lifecycle operations. */
    readonly LIFECYCLE: "lifecycle";
};
/** One of the closed action categories. */
export type ActionCategory = (typeof ACTION_CATEGORIES)[keyof typeof ACTION_CATEGORIES];
/** The closed mutation-operation vocabulary (envelope op names). */
export declare const RUNTIME_OPS: {
    readonly ASSIGN_TASK: "assign-task";
    readonly CREATE_MEMBER: "create-member";
    readonly SEND_MESSAGE: "send-message";
    readonly REPORT_PROGRESS: "report-progress";
    readonly REQUEST_CONTROL: "request-control";
    readonly RESOLVE_CONTROL: "resolve-control";
    readonly ARCHIVE_MEMBER: "archive-member";
    readonly RESTORE_MEMBER: "restore-member";
    readonly DISPOSE_MEMBER: "dispose-member";
};
/** One of the closed runtime mutation operations. */
export type RuntimeOp = (typeof RUNTIME_OPS)[keyof typeof RUNTIME_OPS];
/** The closed coordination payload discriminators. */
export declare const PROGRESS_VALUES: readonly ["in-progress", "completed", "blocked"];
export type ProgressValue = (typeof PROGRESS_VALUES)[number];
export declare const CONTROL_DECISION_VALUES: readonly ["approved", "denied"];
export type ControlDecision = (typeof CONTROL_DECISION_VALUES)[number];
/** One action's admission contract (the closed registry entry). */
export interface ActionSpec {
    /** The action name. */
    readonly name: ActionName;
    /** The action category (gates the compatibility/work state checks). */
    readonly category: ActionCategory;
    /**
     * The mutation operations the caller's envelope must ALL allow
     * (fail closed). ABSENT for reads (open to every live caller).
     */
    readonly ops?: readonly RuntimeOp[];
    /** Instance-targeted: `targetInstanceId` is REQUIRED and must resolve to
     *  an existing member record. */
    readonly instanceTargeted: boolean;
    /**
     * The closed caller roles allowed to act (ABSENT = every live caller role
     * may act, subject to the envelope). A MEMBER caller is never in a
     * creation/delegation role set (invariant 37: no self-escalation).
     */
    readonly roles?: readonly CallerRole[];
    /** Routed through the ActivationProvider (the sole creation path). */
    readonly creates?: boolean;
    /** The durable fact family of the effect (absent for reads and for the
     *  provider-routed creation results — the provider owns those facts). */
    readonly factType?: string;
}
/** The closed action registry (deterministic iteration order). */
export declare const ACTION_SPECS: readonly ActionSpec[];
/** The action spec by name (undefined for names outside the closed set). */
export declare function actionSpecOf(name: string): ActionSpec | undefined;
/**
 * Step 0 — request validation (closed vocabulary + per-action shape).
 *
 * Pure: no repository access. Throws {@link TeamRuntimeError} with
 * REQUEST_MALFORMED or ACTION_UNKNOWN. Zero durable side effects by
 * construction.
 *
 * @param request - the raw action request.
 * @returns the resolved action spec (name guaranteed closed).
 */
export declare function validateActionRequest(request: TeamRuntimeActionRequest): ActionSpec;
/**
 * Resolve the execution mode of one work-action request (issue #1 /
 * CCR-1 + CCR-2): an ABSENT `execution` (or an explicit `'sync'`)
 * resolves to the alpha.2 blocking default — the frozen contract's
 * unchanged path. Pure; only meaningful for the work actions (the
 * validator rejects `execution` everywhere else).
 */
export declare function workExecutionModeOf(request: TeamRuntimeActionRequest): WorkExecutionMode;
/**
 * The closed action → requirement-impact-class map (plan §E.7).
 *
 * This is the FINE-GRAINED gating axis the requirement / recovery model keys
 * on. The coarse {@link ActionCategory} (`read` / `work` / `creation` /
 * `coordination` / `lifecycle`) is FORBIDDEN as the sole gate — several
 * categories map to the same impact class (`work` and `creation` are both
 * `normalWork`; `read` is `diagnostic`, not a work impact) and the impact
 * class is the one the gate + the action's target scopes decide on.
 *
 * The mapping (by action SEMANTICS, not the category label):
 *
 * - **diagnostic** — the pure reads (`list-members`, `list-templates`,
 *   `inspect-config`, `work-status`): read-only, always allowed.
 * - **normalWork** — the work-starting actions (`follow-up`, `delegate`,
 *   `create-member`): admit / start NEW work. BLOCKED while any target scope
 *   is blocked (a required requirement is down) — the recovery model's core
 *   invariant. (A recovery dispatch of one of these is a SEPARATE invocation
 *   that the integration layer builds with `recoveryWorkImpact` on the
 *   reduced original authority — the static map is the DEFAULT, normal
 *   classification.)
 * - **crossAgentTrigger** — pre-alpha3 W3-D (review fix F9, guide §8):
 *   `send-message` is classified by EFFECT, not tool name: it delivers input
 *   to another agent (it wakes / hands the recipient work), so the gate
 *   consults every scope the trigger was evaluated against and blocks if
 *   ANY is down (the trigger would deliver work a downed scope cannot serve).
 *   `report-progress` / `request-control` / `resolve-control` remain pure
 *   coordination (no cross-agent wake — they are how recovery is REVIEWED).
 * - **coordination** — the pure-coordination actions (`report-progress`,
 *   `request-control`, `resolve-control`): always allowed (coordination is
 *   never blocked by a capability outage — it is how recovery is REVIEWED).
 * - **lifecycle** — the member-lifecycle actions (`archive-member`,
 *   `restore-member`, `dispose-member`): always allowed.
 *
 * The `recoveryWork` / `control` impact classes are NOT static here: a
 * recovery operation is a caller-context choice (the human-reviewed
 * recovery-dispatch Control coupling) and a control operation is the Control
 * surface itself — both are built explicitly at the call site, never a
 * default of a named action.
 */
export declare const ACTION_REQUIREMENT_IMPACT: Readonly<Record<ActionName, ActionImpactClass>>;
/**
 * Resolve the requirement-impact class of a named action (plan §E.7).
 * @returns the closed impact class, or `undefined` for a name outside the
 *   closed action vocabulary (fail-safe: the caller treats an unknown name
 *   as not-admissible, never as a default impact).
 */
export declare function actionImpactClassOf(name: string): ActionImpactClass | undefined;
//# sourceMappingURL=actions.d.ts.map