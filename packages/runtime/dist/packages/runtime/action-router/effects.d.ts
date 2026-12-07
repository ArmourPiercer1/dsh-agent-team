/**
 * P6-T2 — step 6 of the documented enforcement order: durable effects.
 *
 * Every durable write flows ONLY through the injected TeamDomain
 * repositories (invariant 41) — no other write path exists in this module.
 *
 * Durable write boundary (documented ruling): the facade's OWN durable
 * writes are the TeamLedger admission/coordination facts. The facade NEVER
 * rewrites `member_instances` records: the store is append-only per record
 * (P4: a different record at an occupied key is a conflict), member records
 * are written exactly once by the ActivationProvider (invariant 26;
 * CREATED at creation), and the durable commit of lifecycle transitions —
 * including the Architecture §30 quiesce-then-commit procedures — is the
 * P7-T3 lifecycle module's surface (TaskDoc P7-T3: "quiescence 与 durable
 * lifecycle一致"). The facade therefore:
 *
 * - validates every transition with the domain/lifecycle FSM (pure, no
 *   writes) — illegal pairs fail closed with LIFECYCLE_TRANSITION_REJECTED;
 * - commits the transition ONLY through the injected
 *   `LifecycleCommitPort`; without a port (the P6-T2 default wiring)
 *   lifecycle actions fail closed with LIFECYCLE_COMMIT_UNAVAILABLE and
 *   ZERO durable writes, while work admission still commits its evidence
 *   fact and reports `lifecycleCommitted: false`;
 * - keeps STATE FIRST, EVIDENCE SECOND for two-write effects: the port
 *   commit (state) precedes the ledger fact (evidence). A fault between
 *   the two leaves the committed state change without its fact —
 *   detectable and repairable; the inverse order (a fact claiming a change
 *   that never happened) would be false evidence and is avoided by
 *   construction. A fault surfaces as DURABLE_WRITE_FAILED with the exact
 *   downstream fault in `details`.
 *
 * Per-team serialization: all effects of one team are serialized behind a
 * per-team promise chain (the same pattern as the P6-T1 ActivationProvider
 * `withTeamLock`): concurrent actions of the same team see each other's
 * committed state (fresh views), and racing non-creation actions cannot
 * interleave durable writes. Creation actions additionally run inside the
 * provider's own per-team lock (the quota/instance-id protocol), which is
 * nested inside the router lock — no deadlock (the provider never calls
 * back into the router).
 *
 * WORK CHAIN LOCK SCOPE (INV-9.1, repair-r1 F3-A): the P8-S3 work chain
 * no longer runs end-to-end inside the effect acquisition. Its Phase A
 * (admission) runs INSIDE it (the new-work path: compatibility gate +
 * Phase A in one acquisition), the acquisition is then RELEASED, and
 * Phase B (delivery — the member's model turn, during which the member's
 * own team tools re-enter this facade and take the SAME chain — the F3
 * deadlock) + Phase C (settlement — re-acquired WITHOUT the request
 * signal, N6) run outside it, as a {@link WorkChainStage} completed by
 * the router. See `work-execution.ts` for the full topology + the
 * documented H3 overlap semantics.
 */
import type { MemberInstanceRecordDto } from '../../contracts/src/index.js';
import type { TeamBlueprint } from '../../domain/blueprint/src/index.js';
import type { ExternalPolicyFacts } from '../../domain/policy/src/index.js';
import { type ModelSelection } from '../agent-setup/model/index.js';
import type { ActivationProvider } from '../activation/index.js';
import type { TeamDomainRepositories } from '../../storage/repositories/index.js';
import type { ActionSpec } from '../admission/actions.js';
import type { ResolvedCaller } from '../admission/resolve.js';
import type { PolicyReader, PolicyStateTransitionRecord } from '../mutation/index.js';
import type { LifecycleCommitPort, RuntimeActionEffect, TeamRuntimeActionRequest, WorkActivityPort, WorkLivenessPort, WorkDeliveryPort } from '../admission/types.js';
import type { LifecyclePorts } from '../lifecycle/types.js';
/** Everything one effect execution needs (all read-phase outputs). */
export interface EffectContext {
    readonly repositories: TeamDomainRepositories;
    readonly activationProvider: ActivationProvider;
    readonly externalPolicyFacts: () => Promise<ExternalPolicyFacts>;
    /** The deployment default model (the `staticModel`) — REQUIRED (PR #30
     *  review-supplement P2-3; the P6-T2 default wiring always supplies the
     *  deployment baseline): the baseline the bound template's MODEL-ONLY
     *  `modelPreference` shorthand inherits its provider from in the
     *  `team_inspect_config` effective-policy read (the model-preference
     *  routing fix). An ABSENT preference still contributes no inspect-time
     *  model grant (no-preference behavior unchanged). */
    readonly staticModel: ModelSelection;
    /** THE CANONICAL INPUT (pre-alpha3 PR-B, plan §B.2) — the static policy
     *  authority (the production PolicyReader). Absent = the pre-PR-B
     *  legacy inspect input (`externalPolicyFacts` + the template-derived
     *  static grants). */
    readonly policy?: PolicyReader;
    /** THE CANONICAL INPUT (pre-alpha3 PR-B, plan §B.2) — the durable
     *  PolicyState transitions of the addressed root (COMMIT order; the
     *  last entry is the committed state). Absent = the implicit
     *  `default` state. */
    readonly policyStateTransitions?: (rootSessionId: string) => readonly PolicyStateTransitionRecord[];
    readonly now: () => string;
    readonly spec: ActionSpec;
    readonly request: TeamRuntimeActionRequest;
    readonly rootSessionId: string;
    readonly caller: ResolvedCaller;
    readonly blueprint: TeamBlueprint;
    /** The injected lifecycle transition commit port (absent in the P6-T2
     *  default wiring — see the module docs). */
    readonly lifecycleCommit?: LifecycleCommitPort;
    /** The model-visible work delivery port (P8-S3 work chain; absent in the
     *  P6-T2 default wiring). */
    readonly workDelivery?: WorkDeliveryPort;
    /** The in-facade activity interval writer (P8-S3 work chain; absent in
     *  the P6-T2 default wiring). */
    readonly workActivity?: WorkActivityPort;
    /** issue #871: the LIVE work-unit liveness peek (read-only; absent in
     *  factory/unit worlds without a live handle registry). */
    readonly workLiveness?: WorkLivenessPort;
    /** The P7-T3 lifecycle step ports (P8-S3 R7/CR-9): router lifecycle
     *  actions run the P7-T3 step ordering through these ports. */
    readonly lifecyclePorts?: LifecyclePorts;
    /** The read-phase target (instance-targeted actions; re-read fresh in the
     *  effect — the fresh view is authoritative). */
    readonly target?: MemberInstanceRecordDto;
    /** The per-team operation chain map (the runtime's own private map or
     *  the P8-S5B shared coordinator chain — INV-9.1). The work chain's
     *  Phase A runs inside the caller's acquisition of this map; Phase C
     *  (settlement / fail-closed) re-acquires the SAME map after delivery,
     *  without the request signal. */
    readonly teamLocks: Map<string, Promise<unknown>>;
    /**
     * fix-control-authz C (the residual pre-reservation boundary) — the
     * control-service reference (the controlServiceRef pattern; absent
     * when the recovery dispatch is unavailable). The activation
     * provider's pre-reservation abort boundary settles the recovery
     * request's durable close through its LOCK-FREE
     * `persistAbandonCloseLocked` (the caller holds the control lock
     * under the effect-admission unit — no re-acquisition, no deadlock).
     */
    readonly controlServiceRef?: {
        readonly current?: import('../control/index.js').ControlService;
    };
    /**
     * fix-control-authz C (residual-3, the marker move) — the
     * commit-started marker (the router's D2 settle-gate flip). The
     * router wires it for every effect context: each effect calls it at
     * its OWN first durable write (the activation effects through the
     * provider's `markReservationStarted` at the reservation boundary;
     * the work / coordination / lifecycle effects synchronously before
     * their first commit — the marker no longer flips at the unit's
     * closure entry, so the activation unit's pre-reservation region
     * stays pre-commit for the D2 settle). Absent = no-op.
     */
    readonly markEffectCommitStarted?: () => void;
    /**
     * fix-control-authz C (residual-3, defect c — the one-shot
     * close-failure contract) — the close-fault observer: the durable
     * close persist FAULTED on this admission (the typed
     * DURABLE_WRITE_FAILED escapes AS-IS from the `persistAbandonClose`
     * wrapper — no retry, no reclassification). The router's D2 settle
     * must never re-settle (re-attempt the boundary close) after this:
     * a second close attempt would succeed where the first failed and
     * MASK the first fault as a settled close — the first close failure
     * is the terminal outcome.
     */
    readonly markCloseFaultObserved?: () => void;
}
/**
 * A staged work-chain effect (INV-9.1, repair-r1 F3-A). The full P8-S3
 * chain splits its lock scope in three: Phase A (admission — fresh read,
 * dedup scan, CAS + admission fact, activity-interval open) ran INSIDE
 * the caller's chain acquisition (the new-work path: the compatibility
 * gate AND Phase A in one acquisition — the CR-8/R5 rule), and the lock
 * is now RELEASED. `complete` runs Phase B (delivery — NO shared lock;
 * the member's own team tools can proceed on the same chain — the F3
 * hang removed) and Phase C (settlement — re-acquires the SAME chain
 * WITHOUT the request signal, N6) OUTSIDE the caller's acquisition. A
 * delivery fault settles fail-closed FIRST, then throws
 * WORK_DELIVERY_FAILED (N3: throw-after-settle). Plain data effects
 * (every other action, and the P6-T2 evidence wiring) never stage: they
 * complete inside the acquisition.
 */
export interface WorkChainStage {
    /**
     * issue #1 / CCR-2: the durable admission RECEIPT — the lossless JSON
     * effect the async `performAction` returns once Phase A has committed
     * (`workStatus: 'admitted'`, `settled: false`, NO memberResult — the
     * terminal state is read back through `work-status` / `team_collect`,
     * CCR-3). The sync path (the default — CCR-1) never surfaces the
     * receipt: it completes the chain and returns the terminal effect.
     */
    readonly receipt: RuntimeActionEffect;
    /**
     * Run Phase B (delivery — NO shared lock) + Phase C (settlement —
     * re-acquires the SAME chain WITHOUT the completion signal, N6) OUTSIDE
     * the caller's acquisition. A delivery fault settles fail-closed FIRST,
     * then throws WORK_DELIVERY_FAILED (N3: throw-after-settle).
     *
     * issue #1 / CCR-4: `completionSignal` is the caller's transient
     * cancellation. ABSENT (the async detach) — the continuation runs
     * WITHOUT any caller signal: ownership of the work unit transferred to
     * the Team runtime at the admission commit, and a caller-side abort can
     * no longer cancel the detached delivery. PRESENT (the sync path) — the
     * request signal is honored through Phase A (the caller's acquisition)
     * and the live delivery: the alpha.2 behavior, byte-identical (CCR-1).
     */
    readonly complete: (completionSignal?: unknown) => Promise<RuntimeActionEffect>;
}
/** The type guard for a staged work-chain effect (plain data effects are
 *  closed JSON records — they never carry a `complete` function). */
export declare function isWorkChainStage(value: RuntimeActionEffect | WorkChainStage): value is WorkChainStage;
/**
 * Execute the action's effect under the per-team lock.
 *
 * @param teamLocks - the per-team promise-chain map (owned by the runtime
 *   or shared — INV-9.1).
 * @param ctx - the effect context.
 * @returns the durable effect (lossless JSON) — for a full-wiring work
 *   chain this acquisition completes Phase A only and returns the
 *   {@link WorkChainStage}; the router completes Phase B/C after the lock
 *   is released.
 */
export declare function executeEffect(teamLocks: Map<string, Promise<unknown>>, ctx: EffectContext): Promise<RuntimeActionEffect | WorkChainStage>;
/**
 * Execute the action's effect WITHOUT acquiring the per-team lock — the
 * caller must already hold this runtime's team chain for
 * `ctx.rootSessionId` (P8-S5B: the new-work admission path holds the
 * chain across the compatibility gate AND Phase A of the work effect in
 * one acquisition — the CR-8/R5 rule, preserved by INV-9.1 — so the
 * effect itself must not re-acquire it; chains are not re-entrant).
 *
 * @param ctx - the effect context.
 * @returns the durable effect (lossless JSON), or the staged work chain
 *   (Phase A complete; Phase B/C run after the caller's acquisition
 *   releases — the router's job).
 */
export declare function executeEffectLocked(ctx: EffectContext): Promise<RuntimeActionEffect | WorkChainStage>;
type AbortLike = {
    readonly aborted: boolean;
    readonly reason?: unknown;
    addEventListener(type: 'abort', listener: () => void, options?: {
        readonly once?: boolean;
    }): void;
    removeEventListener(type: 'abort', listener: () => void): void;
};
export declare function asAbortLike(value: unknown): AbortLike | undefined;
export declare function withTeamLock<T>(teamLocks: Map<string, Promise<unknown>>, rootSessionId: string, work: () => Promise<T>, signal?: AbortLike): Promise<T>;
/**
 * Commit one durable fact (the evidence half of a two-write effect, or the
 * whole effect for coordination actions). The sequence is ALLOCATED through
 * the ledger's atomic counter (the repository rejects unallocated or
 * above-counter sequences — `RECORD_INVALID`).
 */
/**
 * Commit one durable fact to the TeamLedger (the evidence half of a
 * two-write effect, or the whole effect for coordination actions). The
 * sequence is ALLOCATED through the ledger's atomic counter (the
 * repository rejects unallocated or above-counter sequences —
 * `RECORD_INVALID`); a durable fault surfaces as
 * `DURABLE_WRITE_FAILED` with the downstream cause in `details`.
 *
 * Exported (P8-S3): the work chain (`work-execution.ts`) commits its
 * admission/settlement facts through the SAME protocol from the same
 * module — one sequence-allocation owner, one fault mapping. The caller
 * must already hold the router's per-team lock for the root session.
 */
export declare function commitDurableFact(repositories: TeamDomainRepositories, rootSessionId: string, now: () => string, factType: string, payload: Record<string, unknown>): Promise<number>;
export {};
//# sourceMappingURL=effects.d.ts.map