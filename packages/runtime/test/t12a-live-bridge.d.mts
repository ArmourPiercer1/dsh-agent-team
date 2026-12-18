/**
 * t12a-live-bridge.d.mts — the tsc type surface of `t12a-live-bridge.mjs`
 * (the same `.mjs` + adjacent `.d.mts` pattern as the testkit
 * `session-event-scan` harness): tsc (NodeNext) resolves these
 * declarations for the `./t12a-live-bridge.mjs` import specifier, while
 * the plain-node runner loads the `.mjs` natively.
 *
 * The doubles are typed structurally against ONLY the service surface the
 * live glue consumes — see the `.mjs` module header for the exact
 * contracts and the self-provisioning rationale.
 *
 * @module t12a-live-bridge
 */

import type { TeamSessionActivationFence } from '../src/plugin/team-session-activation.js'

/** One recorded agents.create request (sessionId + the passed meta). */
export interface RecordedCreate {
  readonly sessionId: string
  readonly meta: Record<string, unknown> | undefined
  readonly setupProvided: boolean
}

/** One recorded agents.resume request. */
export interface RecordedResume {
  readonly sessionId: string
  readonly setupProvided: boolean
}

/** One recorded followup message (the session id + the LLM message). */
export interface RecordedFollowup {
  readonly sessionId: string
  readonly message: unknown
}

/** One recorded cancel call (the session id + the cancel args). */
export interface RecordedCancel {
  readonly sessionId: string
  readonly args: unknown
}

/** One recorded steer message (the session id + the LLM message). */
export interface RecordedSteer {
  readonly sessionId: string
  readonly message: unknown
}

/** One recorded inject message (the session id + the LLM message) —
 *  the DSH rc.2 Agent's NON-WAKING next-step send (`send(input,
 *  'next-step', false)`), modeled for faithful recording; the
 *  work-completion glue must never call it (the glue suite pins it to 0). */
export interface RecordedInject {
  readonly sessionId: string
  readonly message: unknown
}

/** One active listener registration on the agent ctx double. */
export interface AgentListenerEntry {
  readonly event: string
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- waterfall listeners are positional
  listener: (...args: any[]) => unknown
  active: boolean
}

/** One global prompt-layer section (the DSH service registrations). */
export interface GlobalPromptSection {
  readonly name: string
  readonly order: number
  readonly text: string
}

/** One assembled prompt CONTEXT entry (the same-name-shadowing layer). */
export interface GlobalPromptContext {
  readonly name: string
  readonly order: number
  readonly text: string
  readonly required?: boolean
  readonly interpolate?: boolean
}

/** One assembled prompt section (scoped entries shadow same-named globals). */
export interface AssembledPromptSection {
  readonly name: string
  readonly order: number
  readonly text: string
  readonly scope: 'global' | 'scoped'
}

/** One recorded tools.restrict({ deny }) call on the ctx double (alpha.1). */
export interface ToolRestrictionEntry {
  readonly deny: readonly string[]
}

/**
 * One recorded tools.guard registration on the ctx double
 * (H1 / alpha.2 hardening, P0): the monotonic end-cap guard seam the
 * permission adapter's install requires (fail-closed on absence —
 * `alpha2-permission-guard-unavailable`). The composite disposer removes
 * the listener FIRST and the guard LAST (disposers flip `active`).
 */
export interface ToolGuardEntry {
  readonly fn: (exec: { readonly name: string }) => string | undefined
  active: boolean
}

/** One recorded skills register(def) entry on the ctx double (alpha.1). */
export interface RegisteredSkillEntry {
  readonly def: unknown
  disposed: boolean
}

/**
 * The fake upstream `fs` seam double (alpha.2 A6): deterministic, pure path
 * resolution standing in for the public `ctx.fs.resolve` seam — the
 * permission adapter's `resolveTarget` closure basis. Records every call
 * so a test can assert the exact cwd the glue threaded at RESOLVE time.
 */
export interface FakeFsDouble {
  /** Every recorded resolve call, in order ({ path, cwd? }). */
  readonly calls: Array<{ readonly path: string; readonly cwd: string | undefined }>
  resolve(path: string, opts?: { cwd?: string }): Promise<{ targetKey: string; displayPath: string }>
}

/** The agent-scoped ctx double (the service surface the live glue consumes).
 *  A2C-2: the handle factory mints each agent's scope (the public
 *  `createScope` seam, as the real Agent's constructor does), so the
 *  object a setup callback receives is the SCOPE-TAGGED context —
 *  `scopeOf(agentCtx)` is never `undefined` (the Permission Coverage
 *  Gate's fail-closed surface read requires the tag); every member
 *  below resolves through the tag object's prototype chain to the
 *  recording layer. */
export interface AgentCtxDouble {
  readonly listeners: AgentListenerEntry[]
  /** Every agentCtx.plugin() fiber recorded (the mini-MCP mount point). */
  readonly plugins: unknown[]
  /** Every live tools.register(def) recorded, in order (disposers remove). */
  readonly registeredTools: unknown[]
  /** alpha.1: every tools.restrict({ deny }) call recorded on THIS ctx
   *  (sibling-inert; one entry per call, the seam accumulates). */
  readonly toolRestrictions: ToolRestrictionEntry[]
  /** H1 (alpha.2 hardening, P0): every tools.guard registration recorded
   *  on THIS ctx (the monotonic end-cap seam; disposers flip `active`). */
  readonly toolGuards: ToolGuardEntry[]
  /** P0-3 (hardening §5): the unified operation-order log — the SEQUENCE of
   *  tools.register / tools.restrict / tools.guard calls on THIS ctx
   *  (verifies the frozen setup ordering: builtin deny BEFORE the team tool
   *  registrations). */
  readonly opLog: ReadonlyArray<{ op: 'register' | 'restrict' | 'guard'; toolName?: string }>
  /** alpha.1: every skills register(def) entry recorded on THIS ctx
   *  (disposers flip `disposed`). */
  readonly registeredSkills: RegisteredSkillEntry[]
  /** fix/alpha2-explicit-agent-setup-compat: the scope argument of every
   *  `tools.schemas(scope)` call, in order (identity pin for the
   *  Permission Coverage Gate — WHICH identity the gate enumerated the
   *  surface through; the real seam's scope key IS the Agent). */
  readonly schemaScopeArgs: readonly unknown[]
  /** alpha.2 (A6): the fake upstream `fs` seam double — the permission
   *  adapter's `resolveTarget` closure basis (absent from alpha.1 worlds'
   *  reads: behavior-inert for them). */
  readonly fs: FakeFsDouble
  /** alpha.2 (A6): the agent back-reference (the `ctx.agent` DX accessor
   *  basis for the glue's LAZY `session.header.cwd` read; the handle
   *  factory sets it to the live agent, `undefined` before that — as on a
   *  real context outside an initiator boundary). */
  agent: LiveAgentHandle['agent'] | undefined
  on(event: string, listener: AgentListenerEntry['listener']): () => void
  /** alpha.1: the DSH service accessor (the 'skills' registration seam).
   *  register returns the SkillRegistrationDisposer OBJECT ({ dispose() }),
   *  matching the T3 skill-adapter contract. */
  get(key: string): { register(def: unknown): { dispose(): void } } | undefined
  plugin(pluginSpec: unknown, options?: unknown): unknown
  readonly tools: {
    register(def: unknown): () => void
    execute(name: string, args: unknown, callId?: string): Promise<unknown>
    /** alpha.1: the public Agent-scoped restriction seam. P0-2 (hardening
     *  §4): the real seam returns the exact disposer that lifts this
     *  restriction (the adapter captures + invokes it on close). */
    restrict(opts: { deny: string[] }): () => void
    /** H1 (alpha.2 hardening, P0): the monotonic end-cap guard seam —
     *  the real upstream `tools.guard` registers an agent-scoped
     *  monotonic veto AFTER the extensible tools/pre-execute waterfall
     *  (a guard has no allow result) and returns the exact disposer.
     *  The permission adapter's install REQUIRES this seam (fail-closed
     *  on absence) and returns a composite disposer (listener first,
     *  guard last) that the glue rides its single toolDisposers slot. */
    guard(guard: (exec: { readonly name: string }) => string | undefined): () => void
    /** A2C-2 (alpha.2, plan §7): the public model-facing surface seam
     *  (`tools.schemas(scope)`) — the Permission Coverage Gate's surface
     *  read. Double semantics: one entry per tool registered through
     *  THIS double's `tools.register` (the current set — the register
     *  disposer's unwind removes it), minus every name in the accumulated
     *  `tools.restrict({ deny })` union (the flat-layer approximation of
     *  the real inherited-layer mask — see the inline comment in the
     *  bridge). Deterministic: sorted by name. The `scope` argument is
     *  accepted for signature fidelity (the double is one scope). */
    schemas(scope?: unknown): Array<{ name: string; description: string }>
  }
  /** The DSH systemPrompt builtin double (T12-M2: the persona layer). */
  readonly systemPrompt: {
    /** The world's shared global prompt layer (asserted untouched). */
    readonly globals: GlobalPromptSection[]
    /** Register an agent-scoped section (duplicate scoped name throws). */
    section(spec: { name: string; order: number; text: string | (() => string) }): () => void
    /** The composed prompt layer (globals + active scoped, ordered). */
    assemble(): AssembledPromptSection[]
  }
}

/** One settled live-agent handle (the DSH handle seam the glue stores). */
export interface LiveAgentHandle {
  readonly agent: {
    /** The session id the Agent object carries (0.1.7 explicit-agent setup
     *  contract: `setup(agentCtx, agent)` — the announced Agent IS the
     *  setup's second argument; the fence's exact-generation identity
     *  reads this `id`). */
    readonly id: string
    /** alpha.2 (A6): the session header double (the lazy `cwd` read basis
     *  of the permission adapter's resolveTarget closure, FACT 3b). The
     *  `cwd` is MUTABLE on purpose (the bridge is a plain JS double; the
     *  lazy-read test rewrites it between resolve calls to prove the glue
     *  reads it at RESOLVE time, never captured at install). */
    readonly session: {
      readonly id: string
      header: { cwd?: string }
      /** issue #871: the public Session seam's event log (`ownEvents()`) —
       *  the work-liveness read's only input; scripted per session through
       *  `AgentsDoubleOptions.sessionEvents`. */
      readonly ownEvents?: () => readonly object[]
    }
    /** issue #871: the public `agent.inbox` face (a mutable double of the
     *  next-turn / next-step pending queues; `followup` appends to
     *  `nextTurn`, exactly like upstream's `send(input,'next-turn')`). */
    readonly inbox: {
      readonly nextTurn: unknown[]
      readonly nextStep: unknown[]
    }
    readonly ctx: AgentCtxDouble
    /** Work-completion wake-up: the real Agent's `status` getter
     *  ('idle' | 'running') modeled as a MUTABLE plain property (default
     *  'idle') so a test can pin the busy/idle observation. */
    status: 'idle' | 'running'
    followup(message: unknown): void
    steer(message: unknown): void
    /** The DSH rc.2 Agent's `inject` — the NON-WAKING next-step send
     *  (`send(input, 'next-step', false)` in agent.ts @ fb2c4b9e69, vs
     *  `steer`'s `send(input, 'next-step', true)`), modeled for faithful
     *  recording; the work-completion glue must never call it (the glue
     *  suite pins injects to 0). */
    inject(message: unknown): void
    whenIdle(): Promise<void>
    cancel(args?: unknown): void
  }
  dispose(): Promise<void>
}

/** The agents service double (the DSH agents create/resume seam). */
export interface AgentsDouble {
  readonly creates: RecordedCreate[]
  readonly resumes: RecordedResume[]
  readonly disposals: string[]
  readonly followups: RecordedFollowup[]
  readonly steers: RecordedSteer[]
  readonly injects: RecordedInject[]
  readonly cancels: RecordedCancel[]
  readonly handles: Map<string, LiveAgentHandle>
  /** The world's shared global prompt layer (T12-M2). */
  readonly globalSections: GlobalPromptSection[]
  /** C1 (guide §8.2): the EXACT-GENERATION identity objects the double
   *  mints per activation (sessionId -> the latest agent identity; the
   *  same object the created and matching disposed events carry). The
   *  FULL agent double is stored (the `LiveAgentHandle['agent']` shape —
   *  the mint happens BEFORE `AgentSetup` runs, so a FATAL setup still
   *  leaves its ctx reachable here, while `handles` only publishes
   *  post-announce — the faithful 0.1.7 ordering). */
  readonly agentIdentities: Map<string, LiveAgentHandle['agent']>
  create(req: { sessionId: unknown; meta?: Record<string, unknown>; setup?: (ctx: object) => unknown }): Promise<object>
  resume(req: { resumeSessionId: unknown; setup?: (ctx: object) => unknown }): Promise<object>
}

/** The agents-double options (see the `.mjs` createAgentsDouble). */
export interface AgentsDoubleOptions {
  /** The per-agent whenIdle() behavior (default: resolves immediately). */
  readonly whenIdleBehavior?: (agent: object) => Promise<void>
  /** issue #871: per-session scripted session logs (`Session.ownEvents()`);
   *  absent = an empty log for every session (the pre-#871 double). */
  readonly sessionEvents?: Record<string, readonly object[]>
  /** work-completion wake-up (G8 teardown-gate regression): a per-resume
   *  SUSPENSION point — awaited after the resume request is recorded,
   *  before the handle is built, so a test can interleave `close()` while
   *  an `agents.resume()` is in flight (absent = settle immediately).
   *  The request carries the RAW resume args — `setup` distinguishes a
   *  Team glue resume (a wrapped AgentSetup is present) from a foreign
   *  raw resume (S1 G7–G10 gate on it). */
  readonly resumeGate?: (req: {
    readonly resumeSessionId: unknown
    readonly setup?: unknown
  }) => Promise<void>
  /** The world's global prompt layer (T12-M2; default: the DSH service pair). */
  readonly systemPromptGlobals?: GlobalPromptSection[]
  /** The world's global CONTEXT layer (`systemPrompt.context`) — the
   *  harness-wide entries a scoped entry shadows by name (issue #846 (1)). */
  readonly systemPromptGlobalContexts?: GlobalPromptContext[]
  /** multi-mcp (Task C, plan §6.7): per-server MCP activation failure
   *  injection — a recorded plugin fiber whose `options.serverName` has an
   *  entry here REJECTS on await with `new Error(<message>)` (the real
   *  mcpClient fiber's failOnStartupError rejection). */
  readonly mcpFailures?: Record<string, string>
  /** multi-mcp (Task C, plan §6.11): per-server MCP tool names —
   *  registered on the agent ctx through the real `tools.register` path at
   *  the fiber's activation (the Permission Coverage Gate's proven-mount
   *  delta basis); unregistered on the fiber's dispose. */
  readonly mcpToolNames?: Record<string, string[]>
  /** E3 (round 49): give each agent ctx a real Cordis Context for service isolation (see
   *  `LiveWorldOptions.realmMount`). Off by default; no other double surface changes. */
  readonly realmMount?: boolean
  /** fix/alpha2-explicit-agent-setup-compat (default false): the DSH
   *  0.1.5+ AgentSetup contract — the setup callback is invoked as
   *  `setup(agentCtx, agent)` (the explicit composed Agent as the second
   *  parameter). Default: the 0.1.2-era one-argument `setup(agentCtx)`. */
  readonly passExplicitAgent?: boolean
  /** fix/alpha2-explicit-agent-setup-compat (default true): the 0.1.2-era
   *  `ctx.agent` reverse association (DSH 0.1.5 removed it). */
  readonly legacyCtxAgent?: boolean
  /** fix/alpha2-explicit-agent-setup-compat (default true): mint each
   *  agent's scope so `scopeOf(agentCtx)` is defined on the setup ctx
   *  (pass false to model the unreadable-tag world). */
  readonly mintScope?: boolean
  /** fix/alpha2-explicit-agent-setup-compat: per-handle identity override
   *  (the three-identity precedence legs): `ctxAgent` replaces the
   *  `ctx.agent` value, `scopeKey` replaces the scope-mint key (both
   *  default to the handle's own agent / legacy options). */
  readonly identityOverride?: (agent: object) => { ctxAgent?: object; scopeKey?: object }
  /** C1 (restart-recovery, guide §13.3): the fake `agent/created` /
   *  `agent/disposed` event hook — fired (awaited) INSIDE create/resume
   *  BEFORE the handle is published (a rejection rejects the activation —
   *  the unpublished-agent rollback shape) and inside handle.dispose()
   *  (a hook fault never breaks the dispose). Absent = no events. */
  readonly activationEvents?: (event: {
    readonly kind: 'created' | 'disposed'
    readonly agent: { readonly id: string }
    readonly source: string
    readonly sessionId: string
  }) => void | Promise<void>
  /** C1 (guide §13.3 G5/G6): per-session resume fault script —
   *  (sessionId, callIndex) => error|undefined; a returned error rejects
   *  that resume AFTER it is recorded, BEFORE the agent is created
   *  (the session-layer writer-held rejection — no created event). */
  readonly resumeFaults?: (sessionId: string, callIndex: number) => unknown
}

/** The sessionPersistence service double (records materializations). */
export interface SessionPersistenceDouble {
  readonly materialized: string[]
  /** C1 (guide §5.1/§13.2): the recorded `exists` calls. */
  readonly existsCalls: string[]
  ensureMaterialized(session: { id: string }): Promise<void>
  /** C1 (guide §5.1/§13.2): the glue's durable-existence seam — default:
   *  the fixture-home analogue of the upstream `stat() !== undefined`
   *  truth (the pre-C1 physical probe's semantics, moved into the test
   *  fixture); overridable through the factory's `options.exists` (a
   *  throwing override models the D4 backend fault). */
  exists(sessionId: string): Promise<boolean>
}

/** The opened-TeamDomain double (repository lists + REAL resolvers). */
export interface DomainDouble {
  readonly repositories: {
    readonly memberInstances: {
      list(rootSessionId: string): Array<Record<string, unknown> & { readonly childSessionId: string }>
    }
    readonly overrides: { list(rootSessionId: string): object[] }
    readonly teamSessions: {
      get(rootSessionId: string): object | undefined
      list(): Array<Record<string, unknown> & { readonly rootSessionId: string }>
    }
    /**
     * ROUND 84: the durable fact ledger, shaped like the REAL `LedgerRepository` contract (list / get /
     * put / atomic allocateSequence). A governed delivery (`member.send`, and now the Alpha.6 review
     * wake) writes a delivery intent + confirmation fact through it; an arm reads them back through the
     * same port the product writes them through.
     */
    readonly ledger: {
      list(): Array<{ readonly sequence: number; readonly factType?: string; readonly payload?: Record<string, unknown> }>
      get(sequence: number): { readonly sequence: number; readonly factType?: string; readonly payload?: Record<string, unknown> } | undefined
      put(entry: object): Promise<object>
      allocateSequence(): Promise<number>
    }
  }
  readonly consumption: {
    readonly model: {
      resolveDurableModelSelection(args: object): {
        readonly policy: unknown
        readonly view: { readonly selection: { readonly provider: string; readonly model: string } | undefined; readonly [k: string]: unknown }
      }
    }
    readonly capability: {
      resolveDurableMcpFacet(args: object): {
        readonly policy: unknown
        readonly view: { readonly allowed: boolean; readonly [k: string]: unknown }
      }
    }
  }
}

/** The domain-double params. */
export interface DomainDoubleParams {
  /** memberInstance rows of the default (boot) root. */
  readonly members?: object[]
  /** TCM-D4: per-root member rows for non-default roots. */
  readonly membersByRoot?: Record<string, object[]>
  /** governance override rows of the default (boot) root. */
  readonly overrides?: object[]
  /** TCM-D4: per-root override rows for non-default roots. */
  readonly overridesByRoot?: Record<string, object[]>
  /** The durable TeamSession row (T12-M2: exposed as repositories.teamSessions). */
  readonly teamSession?: object
  /** TCM-D4: the durable TeamSession rows of every team root (multi-root). */
  readonly teamSessions?: object[]
}

/** The subagents service double options (see the `.mjs` createSubagentsDouble). */
export interface SubagentsDoubleOptions {
  /**
   * Which PUBLIC drain name this double exposes: `'drainDescendants'`
   * (0.2.2-rc.5) or `'drainContinuableDescendants'` (0.2.0-rc.2, the
   * default). Each host generation exposes exactly one of the two.
   */
  readonly drainMethodName?: 'drainDescendants' | 'drainContinuableDescendants'
  /** `'reject'` makes the drain reject (aggregate failure). */
  readonly drainBehavior?: 'reject'
  readonly drainErrorMessage?: string
  /** The listDescendants result entries (the descendant tree). */
  readonly descendants?: object[]
}

/**
 * The subagents service double (the SubagentRuntime drain surface). Only the
 * selected generation's drain name is present.
 */
export interface SubagentsDouble {
  readonly drainCalls: unknown[][]
  readonly listCalls: string[]
  /** 0.2.2-rc.5 public name (present when `drainMethodName` selects it). */
  drainDescendants?(parents: readonly unknown[]): Promise<void>
  /** 0.2.0-rc.2 public name (the default). */
  drainContinuableDescendants?(parents: readonly unknown[]): Promise<void>
  listDescendants(rootSessionId: string): Promise<readonly object[]>
}

/** One recorded agentPresets.mount call (D1 v2 → v3: the member AND root base tools). */
export interface RecordedPresetMount {
  readonly agentCtx: unknown
  /** The preset id passed through (undefined = the deployment default). */
  readonly presetId: string | undefined
}

/** The agentPresets-double options (see the `.mjs` createAgentPresetsDouble). */
export interface AgentPresetsDoubleOptions {
  /** `'reject'` makes mount() reject (the real service rejects an unknown preset id). */
  readonly mountBehavior?: 'reject'
  readonly mountErrorMessage?: string
}

/** The agentPresets service double (the DSH AgentPresets public service — the
 *  ordinary-preset base-tool substrate for the team-CREATED agents,
 *  D1 v2 → v3: member agents (v2) AND the root agent (v3)). NO composedPreset
 *  method on the double: the glue's v3 already-joined probe sees no method
 *  → unjoined → the mount records as usual. */
export interface AgentPresetsDouble {
  readonly mounts: RecordedPresetMount[]
  mount(agentCtx: unknown, presetId?: string): Promise<object>
}

/** One live-binding test world (see the `.mjs` createLiveWorld). */
export interface LiveWorld {
  readonly rootSessionId: string
  readonly config: Record<string, unknown>
  /** The real glue bundle (structurally the TeamAgentBindings surface). */
  readonly binding: object & {
    childSessionIdFor(rootSessionId: string, instanceId: string): string
    readonly childFactory: {
      createChildSession(request: {
        rootSessionId?: string
        instanceId: string
        templateId: string
        label: string
        workspace?: string
      }): Promise<{ childSessionId: string }>
    }
    drainDescendants(childSessionId: string): Promise<{ drained: number; quiescent: boolean }>
    /**
     * The last-applied consumption views. multi-mcp (contract I4): the
     * singular `mcpView` field is REPLACED by the per-configured-server
     * `mcpViews` record (the EMPTY object when no MCP server is
     * configured — consumers treat {} as "no MCP").
     */
    resolveConsumptionViews(sessionId: string): {
      readonly instanceId: string
      /**
       * PR #23 review fix (P1-A): the OWNING team root the resolution ran
       * under (explicit root arg -> persisted consumption state -> durable
       * domain ownership; ABSENT ownership rejects typed — the boot root
       * is NOT a fallback).
       */
      readonly teamRoot: string
      readonly modelView: { readonly selection: { readonly provider: string; readonly model: string } | undefined; readonly [k: string]: unknown }
      readonly mcpViews: Record<string, {
        readonly allowed: boolean
        readonly source?: { readonly layer?: string; readonly origin?: string; readonly recordId?: unknown }
        readonly deniedBy?: { readonly by: string; readonly reason: string; readonly recordId?: string }
        readonly [k: string]: unknown
      }>
    }
    /**
     * The per-session consumption STATE (contract I4):
     * `{ instanceId, ref, modelView, mcpViews, mcpFibers: Map<string, Fiber>,
     * mcpActivationErrors: Map<string, string>, appliedRecordIds: Set<string> }`
     * (+ the strict-mode `a2c2PreMcpSurface` when set). `undefined` for a
     * session that never ran an agent setup. The Map/Set fields are live
     * references — a close() disposes AND clears `mcpFibers`.
     */
    getConsumptionState(sessionId: string): unknown
    /**
     * Run the request-boundary reconciliation for one session under one
     * team root (re-resolves the durable views, disposes denied servers
     * FIRST, then mounts the newly-allowed ones; throws fail-closed on
     * any activation failure — the boundary never proceeds half-reconciled).
     */
    prepareAgentForRequest(sessionId: string, teamRootSid: string): Promise<void>
    readonly observations: readonly string[]
    /** The REAL scoped-prompt persona surface (T12-M2). */
    readonly personaSurface: {
      installScopedPersona(sessionId: string, identity: unknown): void
      restoreScopedPersona(sessionId: string): void
    }
    /** The caller map (SD-CALLER: the tool layer LOOKS UP the identity +
     *  owning root here; P0 caller-root binding). */
    resolveCaller(sessionId: string): Promise<{
      readonly caller: { readonly kind: 'instance'; readonly instanceId: string }
      readonly rootSessionId: string
    }>
    /** The SessionInputPort over live agents (attributed relay delivery). */
    readonly sessionInput: {
      submitAttributedInput(input: {
        readonly sessionId: string
        readonly text: string
        /** issue #871 (additive): the executed delivery mode (the discard
         *  receipt names it instead of re-deriving it from the text). */
        readonly deliveryMode?: string
        readonly attribution: unknown
      }): Promise<void | {
        readonly inboxTarget?: 'next-turn' | 'next-step'
        readonly recipientStatusAtAcceptance?: 'idle' | 'running' | 'unknown'
        readonly queuedBehindOpenTurn?: boolean
        /** issue #871: the queue index at acceptance (running recipients only). */
        readonly queuedAtIndex?: number
        /** issue #871: the explicit consequence (`false` = visible now). */
        readonly visibleAfterTurnEnd?: boolean
      }>
    }
    /** issue #871: the read-only liveness peek `team_collect` merges into a
     *  running unit's entry (never creates/resumes an agent). */
    readonly workLiveness: {
      inspect(args: {
        readonly rootSessionId: string
        readonly instanceId?: string
        readonly childSessionId?: string
        readonly admittedAt?: string
      }): {
        readonly lastActivityAt?: string
        readonly lastActivityKind?: string
        readonly lastStepFailure?: { readonly code: string; readonly message?: string; readonly at?: string }
      } | undefined
    }
    /** issue #871 (facet 3): the live-residency port (the stop/drain lane). */
    readonly residency: {
      has(sessionId: string): boolean
      dropResidency(sessionId: string): boolean
    }
    /** issue #871 (facet 3): the last residency drop's structured discard
     *  receipts of one session (`outcome: 'canceled'` + `removedCount`). */
    discardedRelayInputs(sessionId: string): readonly {
      readonly requestToken: string
      readonly recipientInstanceId: string
      readonly deliveryMode: string
      readonly senderRef?: string
      readonly senderSessionId?: string
      readonly inboxTarget: string
      readonly start: number
      readonly removedCount: number
      readonly outcome: 'canceled'
      readonly queuedAt?: string
    }[]
    /** The work-delivery port (the ONLY model-visible work path). */
    readonly workDelivery: {
      deliver(args: {
        readonly childSessionId: string
        readonly requestToken: string
        readonly prompt: string
        readonly attachedContext?: string
      }): Promise<void>
    }
    /** Route one tool call onto the session's live agent (the request boundary runs first). */
    executeTool(
      sessionId: string,
      request: { readonly name: string; readonly args?: Record<string, unknown>; readonly callId?: string },
    ): Promise<{ readonly ok: boolean; readonly callId?: string }>
    /** Forget + dispose one live handle ({dropped, disposeError?}). */
    dropResidency(sessionId: string): Promise<{ readonly dropped: boolean; readonly disposeError?: string }>
    /** Whether the session has a live agent (the liveAgents map). */
    hasLive(sessionId: string): boolean
    /** Whether the session's resume is in flight (the resumingSessions set). */
    isResuming(sessionId: string): boolean
    /** The live-agent-or-resume resolver (creates on demand, cold-resumes over durable sessions). */
    ensureLiveAgent(sessionId: string): Promise<LiveAgentHandle>
    /** The Root initial-work delivery (token-leading text into the root agent, no dedupe). */
    deliverRootWork(input: {
      readonly rootSessionId: string
      readonly requestToken: string
      readonly prompt: string
      readonly attachedContext?: string
    }): Promise<void>
    /** The B6 handoff port: start (or re-attach) the team root's REAL DSH Agent (T12-GLUE). */
    createRootAgent(rootSessionId: string): Promise<void>
    /** The B6 handoff port: deliver the frozen context as a REAL model-visible input turn (T12-GLUE). */
    deliverRootContext(input: {
      readonly rootSessionId: string
      readonly contextToken: string
      readonly text: string
    }): Promise<void>
    /** TCM-M3: the creation-time Root initial work port — one token-leading REAL model-visible input turn (the shared `deliverRootInput` path; the durable replay/retry side is the Root initial-work strategy's). */
    deliverRootWork(input: {
      readonly rootSessionId: string
      readonly requestToken: string
      readonly prompt: string
      readonly attachedContext?: string
    }): Promise<void>
    /** C1: the leader-approval liveness notification port — one REAL model-visible input turn on the team root (the shared `deliverRootInput` path; the durable pending request + the pending-list tool are the recovery mechanism, so failures are non-fatal). */
    deliverRootControlNotification(input: {
      readonly reviewStatusOnly?: boolean
      readonly rootSessionId: string
      readonly requestId: string
      readonly text: string
    }): Promise<void>
    /** Work-completion wake-up: the async work-completion notification port — one NEW model-visible input turn on the team root (idle → followup / running → steer; success boundary = acceptance; the durable settlement fact + team_collect are the recovery mechanism, so failures are non-fatal at the router observer). */
    deliverRootWorkCompletionNotification(input: {
      readonly rootSessionId: string
      readonly text: string
    }): Promise<void>
    boot(): Promise<void>
    close(): Promise<void>
    [k: string]: unknown
  }
  readonly agents: AgentsDouble
  readonly sessionPersistence: SessionPersistenceDouble
  readonly domain: DomainDouble
  readonly teamToolsRef: { current: unknown }
  /** alpha.2 (A6): the shared control-service reference (the teamToolsRef
   *  pattern) — the SAME object the caller passed (or `undefined` when the
   *  caller passed none: the glue dep then absent). A test fills
   *  `.current` after construction and before boot to pin the glue's
   *  LAZY read. */
  readonly controlServiceRef: { current: unknown } | undefined
  readonly subagents: SubagentsDouble | undefined
  /** D1 v3: the EFFECTIVE agentPresets service double — the caller's double
   *  when passed, the bridge's default RECORDING double when omitted
   *  (UNDEFINED), or NULL when the caller omitted the glue dep entirely
   *  (the host seam not wired: the first setup fails closed with the typed
   *  member-base-tools-unavailable). */
  readonly agentPresets: AgentPresetsDouble | null
  /** C1 (restart-recovery, guide §13.3): the fence the world wired
   *  (undefined = pre-C1 world) — a test asserts its state (records,
   *  permits, rollbacks) through it. */
  readonly activationFence: LiveWorldOptions['activationFence']
  readonly records: {
    readonly creates: RecordedCreate[]
    readonly resumes: RecordedResume[]
    readonly disposals: string[]
    readonly followups: RecordedFollowup[]
    readonly steers: RecordedSteer[]
    readonly injects: RecordedInject[]
    readonly cancels: RecordedCancel[]
    readonly materialized: string[]
  }
}

/** The live-world options (see the `.mjs` createLiveWorld). */
export interface LiveWorldOptions {
  readonly rootSessionId?: string
  /** memberInstance rows of the world's default (boot) root. */
  readonly members?: object[]
  /** TCM-D4: per-root member rows for non-boot roots. */
  readonly membersByRoot?: Record<string, object[]>
  /** governance override rows of the world's default (boot) root. */
  readonly overrides?: object[]
  /** TCM-D4: per-root override rows for non-boot roots. */
  readonly overridesByRoot?: Record<string, object[]>
  /** The durable TeamSession row of the world's default (boot) root (T12-M2). */
  readonly teamSession?: object
  /** TCM-D4: the durable TeamSession rows of every team root (multi-root). */
  readonly teamSessions?: object[]
  /** The world's global prompt layer (T12-M2; default: the DSH service pair). */
  readonly systemPromptGlobals?: GlobalPromptSection[]
  /** The world's global CONTEXT layer (`systemPrompt.context`) — the
   *  harness-wide entries a scoped entry shadows by name (issue #846 (1)). */
  readonly systemPromptGlobalContexts?: GlobalPromptContext[]
  readonly configOverrides?: Record<string, unknown>
  readonly teamTools?: { readonly tools: readonly unknown[] }
  readonly agents?: AgentsDoubleOptions
  /** multi-mcp (Task C, plan §6.7): per-server MCP activation failure
   *  injection (see AgentsDoubleOptions.mcpFailures). */
  readonly mcpFailures?: Record<string, string>
  /** multi-mcp (Task C, plan §6.11): per-server MCP tool names (see
   *  AgentsDoubleOptions.mcpToolNames). */
  readonly mcpToolNames?: Record<string, string[]>
  readonly subagents?: SubagentsDouble
  /** D1 v2 → v3: the agentPresets service double (the ordinary-preset
   *  base-tool substrate the MEMBER agents (v2) AND the ROOT agent (v3)
   *  mount). UNDEFINED (the default) = the bridge supplies a RECORDING
   *  double (the v3 root mount runs in every world). NULL = the glue dep
   *  is omitted entirely (the typed fail-closed leg). */
  readonly agentPresets?: AgentPresetsDouble | null
  /** alpha.2 (A6): the caller-owned shared control-service reference
   *  (the teamToolsRef pattern) — passed through to the glue verbatim and
   *  returned on the world (see `LiveWorld.controlServiceRef`). Absent =
   *  the glue dep not passed (alpha.1/legacy: never read). */
  readonly controlServiceRef?: { current: unknown }
  /** pre-alpha3 PR4 round 3 (BLOCK-5): the caller-owned shared permission-
   *  plane reference (the controlServiceRef pattern) — forwarded verbatim to
   *  the glue, which installs the REAL dynamic decision seam when `.current`
   *  is filled at agent-setup time. Absent = the glue's pre-PR4 posture
   *  (no seam, static-only decisions — the leg that proves a world without a
   *  plane is unaffected). */
  readonly permissionPlaneRef?: { current: unknown }
  /** E3 (round 49): the durable permission-overlay port handed to the glue verbatim — the SAME object
   *  a production host constructs (`latest`/`append`/`history`). Absent = no overlay is wired, which is
   *  the pre-E3 posture for every other world. */
  readonly permissionOverlay?: object
  /** E3 (round 49): the row's lazy compiled-realm accessor. The production host always passes one; a
   *  world whose declaration supplies the plan answers `undefined` (no `teamA5sfRealm` service). */
  readonly a5sfRealmProvider?: () => object | undefined
  /** E3 (round 49): mount each agent ctx over a real Cordis service scope (the a5sf realm install's
   *  `isolate`/`plugin(Service)`/`get('fs')` seam). Default false: the pre-E3 double only. */
  readonly realmMount?: boolean
  /** alpha.2 (A6, V1-1): override the per-agent fs seam accessor
   *  ((agentCtx) => { resolve(path, { cwd? }) }). Default: routes to each
   *  agent ctx double's own fake fs (makeFakeFs on the double), so
   *  per-agent call-record assertions keep working. The fail-closed legs:
   *  pass an unusable accessor (a resolve-time rejection maps to the typed
   *  canonicalization denial — never a pass-through) or `null` to OMIT the
   *  dep entirely (the install-time typed setup rejection). */
  readonly fsBackend?:
    | ((agentCtx: unknown) => {
        resolve(path: string, options?: { cwd?: string }): Promise<unknown>
      })
    | null
  /** BP-F (issue #2 blueprint-loading, plan §11.1): the world's blueprint
   *  store (the saved-source stand-in the DEFAULT per-root bound-blueprint
   *  resolver strong-parses; the parse's contentHash is verified against
   *  the row's bound snapshot ref — strict, like the host resolver). */
  readonly blueprintSources?: Array<{
    readonly blueprintId: string
    readonly revision: string
    readonly source: string
  }>
  /** BP-F (issue #2 blueprint-loading, plan §11.1): an OVERRIDE per-root
   *  bound-blueprint resolver passed straight through to the glue (e.g. a
   *  production-shaped live-authority resolver). Absent = the bridge's
   *  default strict map resolver over `blueprintSources` + the row-anchor
   *  fallback (exactly like the host resolver). */
  readonly resolveBoundBlueprint?: (teamRootSid: string) => object | null
  /** C1 (restart-recovery, guide §5.1/§13.2): the sessionPersistence
   *  double options (the `exists` override — a throwing exists models
   *  the D4 backend fault that must propagate). Absent = the default
   *  fixture-home analogue of the upstream stat() truth. */
  readonly persistence?: { readonly exists?: (sessionId: string) => boolean | Promise<boolean> }
  /** C1 (guide §4.3/§13.3): the Team session-activation fence passed to
   *  the glue (the auto-wired fake agent/created -> the AWAITED veto,
   *  agent/disposed -> the exact-generation barrier). Absent = the
   *  pre-C1 glue fallback (no guard, no waits — no pre-C1 test world
   *  breaks wholesale). The SAME object is exposed on the world
   *  (`LiveWorld.activationFence`). Typed with the REAL fence interface
   *  (the supplement round reworked the recovery surface — exact
   *  generation claims, `getRollbackEpoch`, and
   *  `recoverWriterConflict({ afterEpoch, deadlineMs })` — so a stale
   *  structural copy here would reject every real fence). */
  readonly activationFence?: TeamSessionActivationFence
  /** C1 (guide §7.2): the bounded writer-conflict recovery window (ms)
   *  the glue passes to recoverWriterConflict (tiny for G5/G6
   *  determinism). Absent = the glue default (10 s). */
  readonly writerHandoffTimeoutMs?: number
  /** C1 (guide §13.3): a CUSTOM fake agent/created + agent/disposed hook
   *  (wins over the fence auto-wire and options.agents.activationEvents). */
  readonly activationEvents?: (event: {
    readonly kind: 'created' | 'disposed'
    readonly agent: { readonly id: string }
    readonly source: string
    readonly sessionId: string
  }) => void | Promise<void>
  /** F15 (plan §11): the durable capability-runtime telemetry hook — the
   *  glue's `capabilityTelemetry` dep (a NO-OP when absent: a test world
   *  without durable telemetry omits it and every emit is silently
   *  dropped). A test supplies a recording double to assert the event
   *  stream (exactly one `capability-lost` on a confirmed loss, exactly
   *  one `mount-restored` on the fresh remount, and NO runtime-loss
   *  events from plugin-initiated removals). The event is the glue's
   *  MCP mount-transition record (emitMcpCapabilityEvent). */
  readonly capabilityTelemetry?: (
    rootSessionId: string,
    event: F15CapabilityTelemetryEvent,
  ) => void | Promise<void>
}

/** The glue's capability-runtime telemetry event (agent-bindings.mjs
 *  emitMcpCapabilityEvent — the durable capability-runtime-event record
 *  the production wiring persists; `reason` is present on failed slots). */
export interface F15CapabilityTelemetryEvent {
  readonly kind: string
  readonly capabilityType: string
  readonly capabilityName: string
  readonly verdict: string
  readonly source: string
  readonly observedAt: string
  readonly attempt: number
  readonly reason?: string
}

/** The worktree root (the bridge lives at packages/runtime/test). */
export const WORKTREE_ROOT: string

/** Idempotently provision the @deepseek-ai/* junction links. */
export declare function ensureGlueResolvable(): void

/** Import the real glue module (provisions the links first; cached). */
export declare function loadGlueModule(): Promise<{
  createAgentBindings(deps: object): object
  [k: string]: unknown
}>

/** Build the agents service double. */
export declare function createAgentsDouble(options?: AgentsDoubleOptions): AgentsDouble

/** Build the sessionPersistence service double. */
export declare function createSessionPersistenceDouble(options?: {
  readonly exists?: (sessionId: string) => boolean | Promise<boolean>
}): SessionPersistenceDouble

/** Build the opened-TeamDomain double (loads the REAL resolvers). */
export declare function createDomainDouble(params?: DomainDoubleParams): Promise<DomainDouble>

/** Build the subagents service double. */
export declare function createSubagentsDouble(options?: SubagentsDoubleOptions): SubagentsDouble

/** Build the agentPresets service double (the ordinary-preset base-tool substrate, D1 v2 → v3). */
export declare function createAgentPresetsDouble(options?: AgentPresetsDoubleOptions): AgentPresetsDouble

/**
 * Invoke the real `system-prompt/assemble` waterfall listener the glue's
 * agentSetup registered through installModelSelection: the ACTUAL agent
 * boundary. Returns the assembled payload — `variables.provider` /
 * `variables.model` carry the installed selection, or are absent when no
 * model may be selected.
 */
export declare function observeAssembly(agentCtx: AgentCtxDouble): Promise<{
  readonly variables?: Record<string, unknown>
} | undefined>

/** Build the full live-binding world (real glue over the doubles). */
export declare function createLiveWorld(options?: LiveWorldOptions): Promise<LiveWorld>

/** Run `fn` with DSH_HOME pointed at `home` (restored afterwards). */
export declare function withDshHome<T>(home: string, fn: () => T | Promise<T>): Promise<T>

/** Write an empty durable-session fixture under a fake DSH_HOME. */
export declare function writeDurableFixture(home: string, sessionId: string, profile?: string, logFile?: string): string

/** Remove a whole fixture home tree (idempotent). */
export declare function removeFixtureHome(home: string): void
