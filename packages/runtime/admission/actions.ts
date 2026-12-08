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

import { TEAM_RUNTIME_ERROR_CODES, TeamRuntimeError } from './errors.js'
import { CALLER_ROLES, WORK_EXECUTION_MODES } from './types.js'
import type { CallerRole, TeamRuntimeActionRequest, WorkExecutionMode } from './types.js'
// pre-alpha3 PR-E §E.7: the action → requirement-impact-class metadata (the
// fine-grained gating axis — the coarse ActionCategory above is FORBIDDEN as
// the sole gate; the impact class + the action's target scopes decide).
import { ACTION_IMPACT_CLASSES } from '../requirements/index.js'
import type { ActionImpactClass } from '../requirements/index.js'

/** The closed action names. */
export const ACTION_NAMES = {
  /** List the team's member instances (read, team-scoped). */
  LIST_MEMBERS: 'list-members',
  /** List the bound blueprint's member templates (read, team-scoped). */
  LIST_TEMPLATES: 'list-templates',
  /** Inspect one instance's effective capability policy (read). */
  INSPECT_CONFIG: 'inspect-config',
  /** Read the durable state of admitted work units by requestToken
   *  (issue #1 / CCR-3; the async admission receipt's terminal read-back
   *  — a read: open to every live caller, no envelope op). */
  WORK_STATUS: 'work-status',
  /** Admit NEW WORK on an existing instance; the SAME child session is
   *  kept (invariant 24); CREATED/SETTLED targets transition to RUNNING
   *  (invariant 55). */
  FOLLOW_UP: 'follow-up',
  /** Delegate work (leader only): the provider resolves M1-M5 — continue
   *  an active instance (fresh_per_delegation templates and no-active
   *  instances create a NEW one, invariant 25) or create through the
   *  ActivationProvider (invariant 26). Requires BOTH `assign-task` and
   *  `create-member` envelope ops (a delegation MAY create — fail closed). */
  DELEGATE: 'delegate',
  /** Explicit member creation (leader `leader-explicit` or human
   *  `human-ui` source; template-level delegation naming REQUIRED). */
  CREATE_MEMBER: 'create-member',
  /** Send a team message to a member instance (coordination fact). */
  SEND_MESSAGE: 'send-message',
  /** Report progress on the target instance (coordination fact). */
  REPORT_PROGRESS: 'report-progress',
  /** Request a control decision on the target instance (coordination fact). */
  REQUEST_CONTROL: 'request-control',
  /** Resolve a control request on the target instance (coordination fact). */
  RESOLVE_CONTROL: 'resolve-control',
  /** Archive the target member (lifecycle ARCHIVED; closes admission and
   *  quiesces, invariant 52). */
  ARCHIVE_MEMBER: 'archive-member',
  /** Restore the target member ARCHIVED -> SETTLED (invariant 53; no Agent
   *  resume). */
  RESTORE_MEMBER: 'restore-member',
  /** Dispose the target member (lifecycle DISPOSED; terminal). */
  DISPOSE_MEMBER: 'dispose-member',
} as const

/** One of the closed action names. */
export type ActionName = (typeof ACTION_NAMES)[keyof typeof ACTION_NAMES]

/** Every action name value, for membership checks. */
export const ACTION_NAME_VALUES: readonly string[] = Object.values(ACTION_NAMES)

/** The closed action categories. */
export const ACTION_CATEGORIES = {
  /** No mutation: open to every live caller (no envelope op). */
  READ: 'read',
  /** New work on an existing instance (the compatibility gate applies). */
  WORK: 'work',
  /** New instance creation (routed through the ActivationProvider). */
  CREATION: 'creation',
  /** Team coordination (message / control / progress facts). */
  COORDINATION: 'coordination',
  /** Member lifecycle operations. */
  LIFECYCLE: 'lifecycle',
} as const

/** One of the closed action categories. */
export type ActionCategory = (typeof ACTION_CATEGORIES)[keyof typeof ACTION_CATEGORIES]

/** The closed mutation-operation vocabulary (envelope op names). */
export const RUNTIME_OPS = {
  ASSIGN_TASK: 'assign-task',
  CREATE_MEMBER: 'create-member',
  SEND_MESSAGE: 'send-message',
  REPORT_PROGRESS: 'report-progress',
  REQUEST_CONTROL: 'request-control',
  RESOLVE_CONTROL: 'resolve-control',
  ARCHIVE_MEMBER: 'archive-member',
  RESTORE_MEMBER: 'restore-member',
  DISPOSE_MEMBER: 'dispose-member',
} as const

/** One of the closed runtime mutation operations. */
export type RuntimeOp = (typeof RUNTIME_OPS)[keyof typeof RUNTIME_OPS]

/** The closed coordination payload discriminators. */
export const PROGRESS_VALUES = ['in-progress', 'completed', 'blocked'] as const
export type ProgressValue = (typeof PROGRESS_VALUES)[number]
export const CONTROL_DECISION_VALUES = ['approved', 'denied'] as const
export type ControlDecision = (typeof CONTROL_DECISION_VALUES)[number]

/** One action's admission contract (the closed registry entry). */
export interface ActionSpec {
  /** The action name. */
  readonly name: ActionName
  /** The action category (gates the compatibility/work state checks). */
  readonly category: ActionCategory
  /**
   * The mutation operations the caller's envelope must ALL allow
   * (fail closed). ABSENT for reads (open to every live caller).
   */
  readonly ops?: readonly RuntimeOp[]
  /** Instance-targeted: `targetInstanceId` is REQUIRED and must resolve to
   *  an existing member record. */
  readonly instanceTargeted: boolean
  /**
   * The closed caller roles allowed to act (ABSENT = every live caller role
   * may act, subject to the envelope). A MEMBER caller is never in a
   * creation/delegation role set (invariant 37: no self-escalation).
   */
  readonly roles?: readonly CallerRole[]
  /** Routed through the ActivationProvider (the sole creation path). */
  readonly creates?: boolean
  /** The durable fact family of the effect (absent for reads and for the
   *  provider-routed creation results — the provider owns those facts). */
  readonly factType?: string
}

/** The closed action registry (deterministic iteration order). */
export const ACTION_SPECS: readonly ActionSpec[] = [
  { name: ACTION_NAMES.LIST_MEMBERS, category: ACTION_CATEGORIES.READ, instanceTargeted: false },
  { name: ACTION_NAMES.LIST_TEMPLATES, category: ACTION_CATEGORIES.READ, instanceTargeted: false },
  { name: ACTION_NAMES.INSPECT_CONFIG, category: ACTION_CATEGORIES.READ, instanceTargeted: true },
  { name: ACTION_NAMES.WORK_STATUS, category: ACTION_CATEGORIES.READ, instanceTargeted: false },
  {
    name: ACTION_NAMES.FOLLOW_UP,
    category: ACTION_CATEGORIES.WORK,
    ops: [RUNTIME_OPS.ASSIGN_TASK],
    instanceTargeted: true,
    factType: 'team-work-admitted',
  },
  {
    name: ACTION_NAMES.DELEGATE,
    category: ACTION_CATEGORIES.WORK,
    ops: [RUNTIME_OPS.ASSIGN_TASK, RUNTIME_OPS.CREATE_MEMBER],
    instanceTargeted: false,
    roles: [CALLER_ROLES.LEADER],
    creates: true,
  },
  {
    name: ACTION_NAMES.CREATE_MEMBER,
    category: ACTION_CATEGORIES.CREATION,
    ops: [RUNTIME_OPS.CREATE_MEMBER],
    instanceTargeted: false,
    roles: [CALLER_ROLES.HUMAN, CALLER_ROLES.LEADER],
    creates: true,
  },
  {
    name: ACTION_NAMES.SEND_MESSAGE,
    category: ACTION_CATEGORIES.COORDINATION,
    ops: [RUNTIME_OPS.SEND_MESSAGE],
    instanceTargeted: true,
    factType: 'team-coordination-recorded',
  },
  {
    name: ACTION_NAMES.REPORT_PROGRESS,
    category: ACTION_CATEGORIES.COORDINATION,
    ops: [RUNTIME_OPS.REPORT_PROGRESS],
    instanceTargeted: true,
    factType: 'team-coordination-recorded',
  },
  {
    name: ACTION_NAMES.REQUEST_CONTROL,
    category: ACTION_CATEGORIES.COORDINATION,
    ops: [RUNTIME_OPS.REQUEST_CONTROL],
    instanceTargeted: true,
    factType: 'team-coordination-recorded',
  },
  {
    name: ACTION_NAMES.RESOLVE_CONTROL,
    category: ACTION_CATEGORIES.COORDINATION,
    ops: [RUNTIME_OPS.RESOLVE_CONTROL],
    instanceTargeted: true,
    factType: 'team-coordination-recorded',
  },
  {
    name: ACTION_NAMES.ARCHIVE_MEMBER,
    category: ACTION_CATEGORIES.LIFECYCLE,
    ops: [RUNTIME_OPS.ARCHIVE_MEMBER],
    instanceTargeted: true,
    factType: 'member-lifecycle-changed',
  },
  {
    name: ACTION_NAMES.RESTORE_MEMBER,
    category: ACTION_CATEGORIES.LIFECYCLE,
    ops: [RUNTIME_OPS.RESTORE_MEMBER],
    instanceTargeted: true,
    factType: 'member-lifecycle-changed',
  },
  {
    name: ACTION_NAMES.DISPOSE_MEMBER,
    category: ACTION_CATEGORIES.LIFECYCLE,
    ops: [RUNTIME_OPS.DISPOSE_MEMBER],
    instanceTargeted: true,
    factType: 'member-lifecycle-changed',
  },
] as const

/** The action spec by name (undefined for names outside the closed set). */
export function actionSpecOf(name: string): ActionSpec | undefined {
  for (const spec of ACTION_SPECS) {
    if (spec.name === name) return spec
  }
  return undefined
}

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
export function validateActionRequest(request: TeamRuntimeActionRequest): ActionSpec {
  const fail = (message: string, details?: Record<string, unknown>): never => {
    throw new TeamRuntimeError(TEAM_RUNTIME_ERROR_CODES.REQUEST_MALFORMED, message, details)
  }
  if (request === null || typeof request !== 'object') {
    fail('action request must be an object')
  }
  if (typeof request.action !== 'string' || request.action.length === 0) {
    fail('action: a non-empty action name is required')
  }
  const spec = actionSpecOf(request.action)
  if (spec === undefined) {
    throw new TeamRuntimeError(
      TEAM_RUNTIME_ERROR_CODES.ACTION_UNKNOWN,
      `action '${request.action}' is outside the closed TeamRuntime action vocabulary`,
      { action: request.action, allowed: ACTION_NAME_VALUES },
    )
  }
  if (typeof request.rootSessionId !== 'string' || request.rootSessionId.length === 0) {
    fail('action: a non-empty rootSessionId is required', { action: spec.name })
  }
  if (typeof request.requestToken !== 'string' || request.requestToken.length === 0) {
    fail('action: a non-empty requestToken is required', { action: spec.name })
  }
  const caller = request.caller
  if (caller === null || typeof caller !== 'object') {
    fail('action: a caller is required', { action: spec.name })
  }
  if (caller.kind === 'human') {
    if (typeof caller.humanId !== 'string' || caller.humanId.length === 0) {
      fail('action: the human caller requires a non-empty humanId', { action: spec.name })
    }
  } else if (caller.kind === 'instance') {
    if (typeof caller.instanceId !== 'string' || caller.instanceId.length === 0) {
      fail('action: the instance caller requires a non-empty instanceId', { action: spec.name })
    }
  } else {
    fail('action: the caller kind must be "human" or "instance"', { action: spec.name })
  }
  if (spec.instanceTargeted) {
    if (typeof request.targetInstanceId !== 'string' || request.targetInstanceId.length === 0) {
      fail('action: an instance-targeted action requires targetInstanceId', { action: spec.name })
    }
  } else if (request.targetInstanceId !== undefined) {
    fail('action: a team-scoped action does not accept a targetInstanceId', { action: spec.name })
  }
  // issue #1 / CCR-2: `execution` is a WORK-action field only — the closed
  // set, rejected on every other action (the default sync path never sees
  // it — CCR-1).
  const execution = request.execution
  if (execution !== undefined) {
    if (spec.name !== ACTION_NAMES.FOLLOW_UP && spec.name !== ACTION_NAMES.DELEGATE) {
      fail('action: execution is only accepted by the work actions (delegate / follow-up)', {
        action: spec.name,
      })
    }
    if (typeof execution !== 'string' || !(WORK_EXECUTION_MODES as readonly string[]).includes(execution)) {
      fail('action: execution must be one of sync | async', {
        action: spec.name,
        execution: String(execution),
      })
    }
  }
  const hasTemplate = request.delegationTemplateId !== undefined
  const hasInstance = request.delegationInstanceId !== undefined
  if (spec.name === ACTION_NAMES.CREATE_MEMBER) {
    if (!hasTemplate || hasInstance) {
      fail('create-member: delegationTemplateId is required (exactly one delegation field)', {
        action: spec.name,
      })
    }
    const label = request.payload?.['label']
    if (typeof label !== 'string' || label.length === 0) {
      fail('create-member: payload.label (a non-empty string) is required', { action: spec.name })
    }
  } else if (spec.name === ACTION_NAMES.DELEGATE) {
    if (!hasTemplate && !hasInstance) {
      fail('delegate: exactly one of delegationTemplateId / delegationInstanceId is required', {
        action: spec.name,
      })
    }
    if (hasTemplate && hasInstance) {
      fail('delegate: exactly one of delegationTemplateId / delegationInstanceId is required', {
        action: spec.name,
      })
    }
    if (hasTemplate && typeof request.delegationTemplateId !== 'string') {
      fail('delegate: delegationTemplateId must be a string', { action: spec.name })
    }
    if (hasInstance && typeof request.delegationInstanceId !== 'string') {
      fail('delegate: delegationInstanceId must be a string', { action: spec.name })
    }
    // A delegation that CREATES needs a label for the new instance (the
    // provider protocol requires one); a delegation that CONTINUES carries
    // the label through harmlessly.
    const label = request.payload?.['label']
    if (typeof label !== 'string' || label.length === 0) {
      fail('delegate: payload.label (a non-empty string) is required', { action: spec.name })
    }
  } else if (hasTemplate || hasInstance) {
    fail('action: delegation fields are only accepted by delegate / create-member', {
      action: spec.name,
    })
  }
  // Per-action payload contracts (closed, minimal; the payload is stored
  // verbatim in the durable fact — downstream P6-T3/T4/T5 may extend their
  // own payload fields within these same closed actions).
  if (spec.name === ACTION_NAMES.FOLLOW_UP || spec.name === ACTION_NAMES.DELEGATE) {
    // P8-S3 R2: a work request MUST explicitly carry the model-visible
    // prompt; work requests have NO default transcript context (no
    // Leader/sibling/group transcript inheritance — the closure plan
    // §16.3 minimum semantics). `attachedContext`, when present, is the
    // one explicit context channel and must be a non-empty string.
    const prompt = request.payload?.['prompt']
    if (typeof prompt !== 'string' || prompt.length === 0) {
      fail(`${spec.name}: payload.prompt (a non-empty string) is required`, { action: spec.name })
    }
    const attachedContext = request.payload?.['attachedContext']
    if (attachedContext !== undefined && (typeof attachedContext !== 'string' || attachedContext.length === 0)) {
      fail(`${spec.name}: payload.attachedContext, when present, must be a non-empty string`, { action: spec.name })
    }
  } else if (spec.name === ACTION_NAMES.SEND_MESSAGE) {
    const recipient = request.payload?.['recipientInstanceId']
    if (typeof recipient !== 'string' || recipient.length === 0) {
      fail('send-message: payload.recipientInstanceId is required', { action: spec.name })
    }
  } else if (spec.name === ACTION_NAMES.REPORT_PROGRESS) {
    const progress = request.payload?.['progress']
    if (typeof progress !== 'string' || !(PROGRESS_VALUES as readonly string[]).includes(progress)) {
      fail('report-progress: payload.progress must be one of in-progress | completed | blocked', {
        action: spec.name,
      })
    }
  } else if (spec.name === ACTION_NAMES.RESOLVE_CONTROL) {
    const decision = request.payload?.['decision']
    if (typeof decision !== 'string' || !(CONTROL_DECISION_VALUES as readonly string[]).includes(decision)) {
      fail('resolve-control: payload.decision must be one of approved | denied', { action: spec.name })
    }
  } else if (spec.name === ACTION_NAMES.WORK_STATUS) {
    // issue #1 / CCR-3: the closed read contract — a non-empty string
    // array of requestTokens (1..64).
    const raw = request.payload?.['requestTokens']
    const tokens: string[] = []
    if (Array.isArray(raw)) {
      for (const token of raw) {
        if (typeof token !== 'string' || token.length === 0) {
          fail('work-status: payload.requestTokens entries must be non-empty strings', { action: spec.name })
        }
        tokens.push(token)
      }
    }
    if (tokens.length === 0 || tokens.length > 64) {
      fail('work-status: payload.requestTokens (a non-empty string array of at most 64 tokens) is required', {
        action: spec.name,
      })
    }
  }
  return spec
}

/**
 * Resolve the execution mode of one work-action request (issue #1 /
 * CCR-1 + CCR-2): an ABSENT `execution` (or an explicit `'sync'`)
 * resolves to the alpha.2 blocking default — the frozen contract's
 * unchanged path. Pure; only meaningful for the work actions (the
 * validator rejects `execution` everywhere else).
 */
export function workExecutionModeOf(request: TeamRuntimeActionRequest): WorkExecutionMode {
  return request.execution === 'async' ? 'async' : 'sync'
}

// ---------------------------------------------------------------------------
// pre-alpha3 PR-E §E.7 — the action → requirement-impact-class metadata
// ---------------------------------------------------------------------------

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
export const ACTION_REQUIREMENT_IMPACT: Readonly<Record<ActionName, ActionImpactClass>> = {
  [ACTION_NAMES.LIST_MEMBERS]: ACTION_IMPACT_CLASSES.diagnostic,
  [ACTION_NAMES.LIST_TEMPLATES]: ACTION_IMPACT_CLASSES.diagnostic,
  [ACTION_NAMES.INSPECT_CONFIG]: ACTION_IMPACT_CLASSES.diagnostic,
  [ACTION_NAMES.WORK_STATUS]: ACTION_IMPACT_CLASSES.diagnostic,
  [ACTION_NAMES.FOLLOW_UP]: ACTION_IMPACT_CLASSES.normalWork,
  [ACTION_NAMES.DELEGATE]: ACTION_IMPACT_CLASSES.normalWork,
  [ACTION_NAMES.CREATE_MEMBER]: ACTION_IMPACT_CLASSES.normalWork,
  // pre-alpha3 W3-D (review fix F9, guide §8): send-message is a CROSS-AGENT
  // EXECUTION TRIGGER (it wakes the recipient — the gate consults every
  // evaluated scope and blocks if any is down). The other coordination
  // actions (report-progress / request-control / resolve-control) do NOT
  // wake a recipient and stay pure coordination.
  [ACTION_NAMES.SEND_MESSAGE]: ACTION_IMPACT_CLASSES.crossAgentTrigger,
  [ACTION_NAMES.REPORT_PROGRESS]: ACTION_IMPACT_CLASSES.coordination,
  [ACTION_NAMES.REQUEST_CONTROL]: ACTION_IMPACT_CLASSES.coordination,
  [ACTION_NAMES.RESOLVE_CONTROL]: ACTION_IMPACT_CLASSES.coordination,
  [ACTION_NAMES.ARCHIVE_MEMBER]: ACTION_IMPACT_CLASSES.lifecycle,
  [ACTION_NAMES.RESTORE_MEMBER]: ACTION_IMPACT_CLASSES.lifecycle,
  [ACTION_NAMES.DISPOSE_MEMBER]: ACTION_IMPACT_CLASSES.lifecycle,
}

/**
 * Resolve the requirement-impact class of a named action (plan §E.7).
 * @returns the closed impact class, or `undefined` for a name outside the
 *   closed action vocabulary (fail-safe: the caller treats an unknown name
 *   as not-admissible, never as a default impact).
 */
export function actionImpactClassOf(name: string): ActionImpactClass | undefined {
  const spec = actionSpecOf(name)
  if (spec === undefined) return undefined
  return ACTION_REQUIREMENT_IMPACT[spec.name]
}
