/**
 * TCM-M3 (Team Create Minimal Fix plan §15.7 / §15.8) — the creation-time
 * Root initial-work strategy: the narrow Root-only vertical that admits and
 * delivers the ONE creation-time initial work of one team into the Root
 * (leader) session, without the Member machinery.
 *
 * WHAT THIS MODULE IS:
 *
 * The v2 `team.admitInitialWork` command (and the v1 compatibility path,
 * which G1 re-wires onto the SAME entry point) must not run through
 * `TeamRuntime.performAction(follow-up, target=inst-leader)`: that chain
 * is a Member work unit — it needs a durable Leader member record, a
 * `childSessionId`, the activity interval, and the
 * `member-lifecycle-changed` settlement (plan §2.3 / §15.8: none of those
 * may appear here). This module is the narrow alternative:
 *
 *   Phase A, under ONE withTeamLock acquisition (the shared
 *   coordination.chains):
 *     enforceCompatibilityGate (the existing single compatibility
 *     authority — the gate runs BEFORE any scan decision, exactly like
 *     the router's new-work admission) ->
 *     admitRootInitialWorkLocked (the two-fact scanner + strategy: the
 *     replay decision | the typed rejection | the durable admission
 *     fact);
 *   -> the chain is RELEASED
 *   -> Phase B (WITHOUT the chain): the `deliverRootWork` port call —
 *      the ROOT TURN itself (the leader's own team tools can re-enter
 *      the router's facade on the SAME chain during it — the N1
 *      deadlock the split removes);
 *   -> Phase C, RE-ACQUIRING the same chain (no abort signal — this
 *      seam accepts none): the terminal fact (fresh-read convergence —
 *      a concurrent same-token delivery's terminal is never duplicated).
 *
 * DURABLE REPRESENTATION (plan §15.7; NO new schema, NO new ledger
 * category — both fact types map to the existing `team` category):
 *
 *   `team-work-admitted` (the EXISTING fact type; the Root entries are
 *     distinguished by the payload):
 *       { targetKind: 'root', rootSessionId, requestToken,
 *         payloadFingerprint, prompt, attachedContext?, caller, at }
 *   `team-root-work-delivered` (the ONE new fact type; the terminal
 *     SUCCESS record — a delivery failure writes nothing):
 *       { targetKind: 'root', rootSessionId, requestToken,
 *         payloadFingerprint, workOutcome: 'delivered', at }
 *
 * NEITHER payload carries a member addressing key (no `instanceId`, no
 * `targetInstanceId`, no `childSessionId`): the projection/disposed-history
 * attribution (the closed addressing-key table in
 * `src/plugin/projection-source.ts`) therefore never attributes a Root
 * fact to a regular member, and the honest Leader (a Leader row that never
 * got a durable member record) is unaffected — this strategy reads and
 * writes NO member record, runs NO lifecycle transition, and opens NO
 * activity interval.
 *
 * SCANNER (plan §15.6 / §2.4) — over the team's ledger facts filtered to
 * `targetKind === 'root'` and the two fact types above:
 *
 *   same token + terminal `team-root-work-delivered` + same
 *   payloadFingerprint -> TERMINAL REPLAY: zero delivery, zero writes
 *   (the call reports `mode: 'replay'`);
 *   same token + different payloadFingerprint (on the admitted AND/OR the
 *   terminal fact) -> ROOT_WORK_PAYLOAD_MISMATCH (typed; zero writes);
 *   ANY other token's root fact (admitted or delivered) ->
 *   INITIAL_WORK_ALREADY_ADMITTED (typed; zero writes): at most ONE
 *   initial-work slot per creation — the slot is occupied by a non-terminal
 *   admitted fact as well, so a user new operation under a fresh token is
 *   never mistaken for a network replay;
 *   same token + admitted (no terminal) + same payloadFingerprint ->
 *   ADMITTED-ONLY RETRY: delivery is attempted again, NO second admission
 *   fact (the crash window between the admission commit and the terminal
 *   commit recovers exactly from the durable admission);
 *   nothing for the token -> FRESH: the admission fact is committed FIRST
 *   (via the shared `commitDurableFact`), then delivery, then the terminal
 *   fact. A delivery fault propagates as WORK_DELIVERY_FAILED with the
 *   admission fact retained and NO terminal fact — the same-token retry
 *   then recovers (plan §15.7: the ambiguous crash window is explicitly
 *   NOT claimed exactly-once; the model-visible text carries the
 *   requestToken so the model can dedupe).
 *
 * The ORDINARY member scanner (`scanWorkUnitFacts` in
 * `work-execution.ts`) skips every `targetKind === 'root'` fact: a root
 * initial-work fact sharing a token with a member work request must never
 * be resumed (or settled) by a member chain (token-collision guard).
 *
 * LOCK TOPOLOGY (INV-9.1, repair-r1 F3-B: the three-phase lock split —
 * the N1 sibling of F3-A's member work-chain split; the shared per-team
 * chain is NEVER held across the ROOT turn):
 *
 *   Phase A `admitRootInitialWorkLocked` — validation, scan, decision
 *     (replay | typed rejection | fresh admission fact | admitted-only
 *     retry decision). Takes NO lock of its own: the production closure
 *     runs it inside ONE acquisition that also carries the
 *     compatibility gate (the CR-8 analog — the gate may re-probe inline,
 *     a durable compatibility write, and a racing new-work admission for
 *     the same team must not interleave into its read→probe→re-read→admit
 *     window). A replay or a typed rejection completes INSIDE that
 *     acquisition (zero further writes).
 *   Phase B `deliverRootWork` — the port call ONLY. Runs WITHOUT the
 *     shared chain (the chain is released before the ROOT TURN starts),
 *     with NO abort signal (this seam accepts no request signal at all —
 *     the S6 command surface is transport-cancellation-free). This is
 *     what frees the team while the leader's turn runs: the leader's own
 *     team tools (`team_delegate` / `team_follow_up` /
 *     `team_report_progress` — the N1 hang) re-enter the router's facade
 *     and acquire the SAME chain; they must not queue behind the
 *     delivery that started them (the deadlock this split removes).
 *   Phase C `settleRootInitialWorkLocked` — the terminal fact.
 *     RE-ACQUIRES the same chain WITHOUT any abort signal (N6: the
 *     terminal settlement is a durable obligation and is never gated by a
 *     request signal — on this seam there is none to gate it). It
 *     FRESH-READS the durable state first: a concurrent same-token
 *     delivery that already committed the terminal is never duplicated
 *     (zero writes; the existing terminal sequence is reported).
 *
 * THROW-AFTER-SETTLE (N3, preserved): on a delivery fault Phase C does
 * not write (this strategy's fail-closed writes NOTHING — a delivery
 * failure leaves the terminal absent by design) and the typed
 * `WORK_DELIVERY_FAILED` rejection propagates: the leader's rejection
 * always lands on the durable state the same-token retry recovers from
 * (the admission fact retained, the terminal absent), and a half-
 * committed terminal never exists.
 *
 * OVERLAP SEMANTICS (H3-root, documented — the root analog of F3-A's
 * H3, per the round's U6 sub-decision (i) "accept + document"): because
 * Phase B holds no chain, a CONCURRENT same-token admit can pass its
 * Phase A as an ADMITTED-ONLY RETRY while the first call's delivery is
 * still in flight (the pre-fix lock coupling made it a zero-delivery
 * replay — that serialization was the coupling this split removes). Both
 * model-visible deliveries then run at-least-once: plan §15.7 is
 * explicit that the ambiguous window (admission durable, terminal not
 * yet) is NOT claimed exactly-once, and the model-visible text carries
 * the requestToken so the model dedupes. The durable state converges via
 * the Phase C fresh-read — exactly ONE admission fact and exactly ONE
 * terminal fact for the token, no fake state (this strategy owns none),
 * no new error code. The overlap is a documented, convergent interleave,
 * not a race the chain must hide. (A concurrent DIFFERENT-token call
 * still gets the typed INITIAL_WORK_ALREADY_ADMITTED from its Phase A
 * scan — the one-slot rule is untouched.)
 *
 * `executeRootInitialWorkLocked` is the three-phase orchestrator (the
 * direct test seam): with `teamLocks` installed it performs the Phase A
 * acquisition itself and Phase C re-acquires it; without (the pre-F3-B
 * tcm-m3 shape) the phases run without the shared chain — the test
 * world is single-threaded per world. Both paths share the SAME phase
 * bodies — one scan, one admission algorithm, one delivery call, one
 * settlement owner.
 *
 * I/O only through the injected TeamDomain repositories (invariant 41)
 * and the injected delivery port; no member lifecycle, no activity, no
 * node: builtins, no upstream imports.
 *
 * @module @dsh-agent-team/runtime/action-router/root-initial-work
 */
import type { TeamBlueprint } from '../../domain/blueprint/src/index.js';
import type { EnvironmentFact } from '../../domain/compatibility/src/index.js';
import type { TeamDomainRepositories } from '../../storage/repositories/index.js';
import type { ResolvedCaller } from '../admission/resolve.js';
import type { TemplateFeedContext } from '../admission/types.js';
import type { RequirementScope } from '../requirements/types.js';
import type { TeamOperationChainMap } from '../coordination/index.js';
/**
 * pre-alpha3 W3-C (review fix F8, guide §7.2) — the scope refs of the
 * Leader's real request boundary (the Root initial work): the Team scope
 * ALWAYS + the Leader template scope. The Leader's normal model request
 * depends on the leader template's requirements (the leader IS the
 * resident member of its own template) — not just the team scope.
 *
 * finding I residual (2026-10-01, external review) — the Leader template
 * scope is present UNCONDITIONALLY: a scope exists because the template
 * exists in the blueprint, not because it has requirements (the target
 * design §10 matrix: "Leader normal model turn | Team + Leader template"
 * — version- and requirement-set-agnostic; v1 documents carry no
 * per-template requirements, so a v1 leader template ALWAYS falls in this
 * case). This is what the finding-I availability fix
 * (gateAction derives the disabled set from the action's scope refs + the
 * durable `available:false` INDEPENDENT of the verdicts — a
 * requirement-free template produces no verdict row) needs to key on:
 * before, a requirement-free leader produced NO scope ref, and an
 * accepted durable LEADER disable was invisible to the gate
 * (`admitInitialWork` admitted the initial model/work into a disabled
 * leader). When the leader template is NOT disabled the added ref changes
 * nothing observable (no verdict row → not blocked; the availability fold
 * is empty), so the enabled path is byte-identical in behavior.
 *
 * Member template scopes are NEVER referenced here: an unrelated member
 * requirement down must not block the Leader (guide §7.3 case 4).
 */
export declare function leaderTemplateScopeRefs(blueprint: TeamBlueprint): readonly RequirementScope[];
/** The payload discriminator of a Root initial-work fact (the scanner's filter). */
export declare const ROOT_TARGET_KIND = "root";
/** The EXISTING admission fact type (the Root entries carry `targetKind: 'root'`). */
export declare const FACT_WORK_ADMITTED = "team-work-admitted";
/** The ONE new fact type: the terminal ACCEPTANCE record of one Root initial work. */
export declare const FACT_ROOT_WORK_DELIVERED = "team-root-work-delivered";
/**
 * R139 / ISSUE #824 — the DETACHED-TAIL fault fact. The acceptance boundary
 * (`team-root-work-delivered`) means "the work is in the root's inbox"; this
 * fact records that the accepted turn NEVER settled (rejected, or abandoned
 * by the close-time drain). It is append-only and never rewrites the
 * acceptance fact — a governed create can therefore never report "accepted"
 * for work whose tail silently vanished.
 */
export declare const FACT_ROOT_WORK_DELIVERY_FAULT = "team-root-work-delivery-fault";
/** One durable fact reference (the sequence + the payload record). */
export interface RootWorkFactRef {
    readonly sequence: number;
    readonly payload: Record<string, unknown>;
}
/** The outcome of the Root initial-work scan (plan §15.6 decision table). */
export interface RootInitialWorkScan {
    /** The minimum-sequence `team-work-admitted` Root fact for the REQUESTED token (absent = none). */
    readonly admitted?: RootWorkFactRef;
    /** The minimum-sequence terminal `team-root-work-delivered` Root fact for the REQUESTED token (absent = none). */
    readonly terminal?: RootWorkFactRef;
    /** Every Root initial-work fact (admitted OR delivered) for a token DIFFERENT from the requested one — any entry means the team's one initial-work slot is occupied. */
    readonly foreign: readonly RootWorkFactRef[];
}
/**
 * The model-visible delivery port of the Root initial work (the live glue's
 * thin `deliverRootWork` adapter — the REAL Agent input seam, the same path
 * as the handoff `deliverRootContext`). The port submits the token-leading
 * text (the requestToken is the model-visible dedupe identity) and
 * propagates rejections: at-least-once is owned by the durable side (this
 * module), the glue only submits.
 */
export interface RootWorkDeliveryPort {
    /**
     * The AWAITING variant (kept for the B6/handoff class and for factory
     * worlds that do not supply the accepting port). Returns only after the
     * root's turn has idled and the session is materialized.
     */
    deliverRootWork(input: {
        readonly rootSessionId: string;
        readonly requestToken: string;
        readonly prompt: string;
        readonly attachedContext?: string;
    }): Promise<void>;
    /**
     * R139 / ISSUE #824 — the ACCEPTANCE-BOUNDARY variant (round-83 delivery
     * law): submit the same token-leading work input and return at inbox
     * acceptance, with a `settle` continuation for the detached tail. When
     * present the strategy uses THIS path; the awaiting variant above is then
     * never called for creation-time initial work.
     */
    deliverRootWorkAccepted?(input: {
        readonly rootSessionId: string;
        readonly requestToken: string;
        readonly prompt: string;
        readonly attachedContext?: string;
    }): Promise<RootWorkAcceptance>;
}
/**
 * The minimal abort channel the detached tail hands to `settle`.
 *
 * Declared STRUCTURALLY instead of naming the DOM/Node `AbortSignal`: this
 * module is compiled into more than one program, and `packages/tools`'
 * `tsconfig.build.json` loads neither `@types/node` nor the DOM lib, so a
 * direct `AbortSignal` reference there is a hard build failure (TS2304 — the
 * R139 cross-package build gate caught exactly this). A real `AbortSignal`
 * satisfies this shape, so the live glue passes one unchanged.
 */
export interface RootWorkAbortChannel {
    readonly aborted: boolean;
    addEventListener(type: 'abort', listener: () => void, options?: {
        readonly once?: boolean;
    }): void;
    removeEventListener(type: 'abort', listener: () => void): void;
}
/** The acceptance receipt of one Root initial-work delivery. */
export interface RootWorkAcceptance {
    /**
     * The post-acceptance tail: await the accepted turn, then materialize the
     * durable session log. `signal` is the close-time drain's abort channel.
     */
    readonly settle: (signal?: RootWorkAbortChannel) => Promise<void>;
}
/**
 * R139 / ISSUE #824 — the detached-tail registry. The acceptance boundary is
 * weaker than settlement, so the tail that proves the work actually RAN must
 * be owned, drained at close, and its failure recorded durably. One registry
 * per production row (created beside the strategy closure).
 */
export interface RootWorkDetachedTails {
    /**
     * Register one accepted delivery's post-acceptance tail. Never throws:
     * a fault is committed as {@link FACT_ROOT_WORK_DELIVERY_FAULT}.
     */
    run(input: {
        readonly rootSessionId: string;
        readonly requestToken: string;
        readonly payloadFingerprint: string;
        readonly settle: (signal: RootWorkAbortChannel) => Promise<void>;
    }): void;
    /** Abort + await every pending tail, committing a fault fact for each one that never settled. */
    drain(): Promise<void>;
}
/**
 * Everything one execution of the Root initial-work strategy needs.
 *
 * Lock scope (INV-9.1): the phase BODIES (`admitRootInitialWorkLocked`,
 * the `deliverRootWork` port call, `settleRootInitialWorkLocked`) take no
 * lock of their own — the caller owns the acquisition boundary. With
 * `teamLocks` installed, `executeRootInitialWorkLocked` performs the Phase
 * A acquisition and Phase C re-acquires it; the production closure holds
 * the gate + Phase A in ONE acquisition and completes Phase B/C after the
 * lock is released. `teamLocks` is absent ONLY in the direct test seam
 * (the tcm-m3 shape): the phases then run without the shared chain (the
 * test world is single-threaded per world).
 */
export interface RootInitialWorkDeps {
    /** The durable authority (ledger list + append). */
    readonly repositories: TeamDomainRepositories;
    /** The deterministic clock (ISO-8601). */
    readonly now: () => string;
    /** The team (root) session id. */
    readonly rootSessionId: string;
    /** The resolved calling authority (evidence only — no member resolution). */
    readonly caller: ResolvedCaller;
    /** The stable operation identity (the client-issued request token). */
    readonly requestToken: string;
    /** The model-visible prompt (non-empty). */
    readonly prompt: string;
    /** The optional attached-context block (absent/empty = no block). */
    readonly attachedContext?: string;
    /** The live Root input delivery port. */
    readonly deliverRootWork: RootWorkDeliveryPort;
    /** R139 / ISSUE #824 — the detached-tail registry (production wiring;
     *  absent in the direct test seam, where the acceptance receipt is
     *  returned without a settle tail). */
    readonly detachedTails?: RootWorkDetachedTails;
    /** The shared per-team operation chain (the production `coordination.
     *  chains` — the same map the production root wires into the router
     *  facade, the activity ledger's guarded commit, the lifecycle service
     *  and this module's closure; INV-9.1). Present: `executeRootInitial-
     *  WorkLocked` acquires it for Phase A and Phase C re-acquires it
     *  (WITHOUT any abort signal — this seam accepts none); Phase B never
     *  holds it. Absent: the direct test seam runs the phases without the
     *  shared chain. */
    readonly teamLocks?: TeamOperationChainMap;
}
/** The outcome of one Root initial-work execution. */
export interface RootInitialWorkResult {
    /** `fresh` = the full chain ran; `retry` = the admission existed (crash
     *  recovery), delivery was re-driven; `replay` = a terminal success
     *  already existed, ZERO delivery and ZERO writes. */
    readonly mode: 'fresh' | 'retry' | 'replay';
    readonly rootSessionId: string;
    readonly requestToken: string;
    readonly payloadFingerprint: string;
    /** The durable sequence of the (original) `team-work-admitted` fact. On a `replay` where the admission fact is somehow absent (unreachable — the terminal is only ever committed after the admission), the terminal sequence stands in. */
    readonly sequence: number;
    /** The durable sequence of the terminal `team-root-work-delivered` fact (committed by this call, or the pre-existing one on a `replay` / a concurrent same-token settlement — the Phase C fresh-read convergence). */
    readonly terminalSequence: number;
    /** Whether this call performed a model-visible delivery (false on `replay`). */
    readonly delivered: boolean;
    /**
     * R139 / ISSUE #824 — the delivery-law acknowledgement. `'accepted'` means
     * the work is in the root's own inbox (returned at acceptance); the
     * root's turn may still be starting. It is NEVER a "the task is done".
     */
    readonly delivery: 'accepted';
}
/**
 * The durable payload fingerprint of one Root initial work: the SHA-256 of
 * the canonical JSON of the model-visible content (`prompt` plus the
 * `attachedContext` when present and non-empty — the exact content the
 * delivery port turns into text). An empty `attachedContext` is equivalent
 * to an absent one (the delivery port applies the same rule).
 */
export declare function computeRootWorkPayloadFingerprint(prompt: string, attachedContext?: string): string;
/**
 * Scan the team's durable ledger for the Root initial-work state of one
 * requested token (plan §15.6 decision table). Reads ONLY
 * `targetKind === 'root'` facts of the two Root fact types for this team —
 * member work facts (no `targetKind`) and other teams' facts are ignored,
 * and the ordinary member scanner (`scanWorkUnitFacts`) mirrors this
 * filter by skipping every `targetKind === 'root'` fact (no token
 * collision between the two worlds).
 */
export declare function scanRootInitialWorkFacts(repositories: TeamDomainRepositories, rootSessionId: string, requestToken: string): RootInitialWorkScan;
/**
 * The Phase A outcome (INV-9.1): `replay` — the chain is DONE with the
 * result (zero delivery, zero writes; no Phase B/C); `owed` — the unit is
 * durably admitted (fresh: the fact committed by this Phase A; retry: the
 * pre-existing fact) and owes Phase B (delivery) + Phase C (the terminal
 * fact).
 */
export type RootInitialWorkPhaseA = {
    readonly kind: 'replay';
    readonly result: RootInitialWorkResult;
} | {
    readonly kind: 'owed';
    readonly mode: 'fresh' | 'retry';
    readonly sequence: number;
    readonly fingerprint: string;
};
/**
 * Phase A (admission) of the Root initial-work chain (INV-9.1): the
 * validation, the scan, the plan §15.6 decision table, and — on the FRESH
 * branch — the durable admission fact. The complete pre-delivery durable
 * half. Takes NO lock of its own: the caller owns the acquisition
 * boundary (the production closure's gate acquisition; the orchestrator's
 * own Phase A acquisition with `teamLocks` installed).
 *
 * @param deps - the strategy dependencies (ports, identity, content).
 * @returns `replay` — the chain is DONE (zero delivery, zero writes; no
 *   Phase B/C) — or `owed` — the unit is durably admitted and owes
 *   Phase B (delivery) + Phase C (the terminal fact).
 * @throws REQUEST_MALFORMED (input shape); ROOT_WORK_PAYLOAD_MISMATCH
 *   (same token, different payload); INITIAL_WORK_ALREADY_ADMITTED
 *   (another token's slot); DURABLE_WRITE_FAILED on a durable protocol
 *   fault.
 */
export declare function admitRootInitialWorkLocked(deps: RootInitialWorkDeps): Promise<RootInitialWorkPhaseA>;
/**
 * Phase B + Phase C of an ALREADY-ADMITTED Root initial work (INV-9.1):
 * the delivery WITHOUT the shared chain (the ROOT TURN — the leader's own
 * team tools re-enter the router's facade on the same chain during it:
 * the N1 hang the split removes), then the terminal fact re-acquired on
 * the SAME chain WITHOUT any abort signal (N6). Shared by the
 * `executeRootInitialWorkLocked` orchestrator (direct seam) and the
 * production closure (where Phase A ran inside the gate acquisition and
 * the lock is released before this is called).
 *
 * On a delivery fault NO terminal fact is written (this strategy's
 * fail-closed writes nothing — plan §15.7) and the typed
 * `WORK_DELIVERY_FAILED` rejection propagates: the leader's rejection
 * always lands on the durable state the same-token retry recovers from
 * (the admission retained, the terminal absent) — throw-after-settle
 * (N3), never a half-committed terminal.
 *
 * @throws WORK_DELIVERY_FAILED (the durable state is consistent — N3) on
 *   any delivery fault; ROOT_WORK_PAYLOAD_MISMATCH (corrupt terminal)
 *   from the Phase C convergence; DURABLE_WRITE_FAILED on durable
 *   protocol faults.
 */
export declare function completeRootInitialWorkAfterAdmission(deps: RootInitialWorkDeps, admitted: Extract<RootInitialWorkPhaseA, {
    readonly kind: 'owed';
}>): Promise<RootInitialWorkResult>;
/**
 * R139 / ISSUE #824 — build the per-row detached-tail registry for accepted
 * Root initial work.
 *
 * The acceptance boundary is weaker than settlement: `team-work-admitted` +
 * `team-root-work-delivered` prove the handover, not that the root's turn
 * ran. This registry owns the post-acceptance tails, aborts + awaits every
 * pending tail at close, and commits {@link FACT_ROOT_WORK_DELIVERY_FAULT}
 * for each tail that never settled — a governed create can therefore never
 * report "accepted" for work that silently never executed.
 *
 * @param input - the row's durable authority + clock.
 * @returns the registry (one per production row).
 */
export declare function createRootWorkDetachedTails(input: {
    readonly repositories: TeamDomainRepositories;
    readonly now: () => string;
    /** Where a failed delivery-FAULT write is reported (the live row wires
     *  `console.error`). Optional: this module is also compiled in programs
     *  without the Node/DOM globals, and a fault-write failure must never
     *  become an unhandled rejection. */
    readonly onFaultWriteFailure?: (message: string) => void;
}): RootWorkDetachedTails;
/**
 * Execute the Root initial-work strategy for one team — the THREE-PHASE
 * ORCHESTRATOR (INV-9.1, module docs): Phase A (gate-free — the
 * compatibility gate is the closure's, inside its ONE acquisition) under
 * the chain when `teamLocks` is installed → Phase B without the chain →
 * Phase C re-acquired (without any abort signal). With `teamLocks`
 * absent (the direct test seam — the tcm-m3 shape) the phases run
 * without the shared chain (the test world is single-threaded per world;
 * the pre-F3-B behavior of this seam is preserved exactly).
 *
 * @param deps - the strategy dependencies (ports, identity, content, the
 *        optional shared chain).
 * @returns the strategy outcome (see {@link RootInitialWorkResult}).
 * @throws {@link TeamRuntimeError} REQUEST_MALFORMED (input shape),
 *   ROOT_WORK_PAYLOAD_MISMATCH (same token, different payload),
 *   INITIAL_WORK_ALREADY_ADMITTED (another token's slot),
 *   WORK_DELIVERY_FAILED (the delivery fault, admission retained).
 */
export declare function executeRootInitialWorkLocked(deps: RootInitialWorkDeps): Promise<RootInitialWorkResult>;
/** The closure's per-call arguments (the v1/v2 shared entry point). */
export interface RootInitialWorkArgs {
    /** The TARGET team's root session id (may differ from the row's boot root — the glue delivers into any team root of the row's domain). */
    readonly rootSessionId: string;
    /** The resolved calling authority (the S6 principal derivation). */
    readonly caller: ResolvedCaller;
    /** The stable operation identity (the client-issued request token). */
    readonly requestToken: string;
    /** The model-visible prompt (non-empty). */
    readonly prompt: string;
    /** The optional attached-context block. */
    readonly attachedContext?: string;
    /** The TARGET team's bound blueprint (the compatibility gate's input; the S6 handler resolves it from the target's durable TeamSession row — the gate is the existing single compatibility authority, plan §15.8). */
    readonly blueprint: TeamBlueprint;
}
/** The closure inputs the production root wires (plan §15.8). */
export interface RootInitialWorkClosureInput {
    /** The SHARED per-team operation chain (the production `coordination.chains` — the Phase A (gate + admission) acquisition and the Phase C re-acquisition run on it; Phase B, the ROOT TURN, never holds it — INV-9.1 / N1). */
    readonly teamLocks: TeamOperationChainMap;
    /** The durable authority (the opened TeamDomain repositories). */
    readonly repositories: TeamDomainRepositories;
    /** The environment-facts port (the compatibility gate's fresh-facts read). */
    readonly environmentFacts: () => Promise<readonly EnvironmentFact[]>;
    /**
     * pre-alpha3 W3-A (review fix F1, guide §2.3) — the per-TEMPLATE scope
     * facts port (the live provider's template-boundary feed). Present in the
     * production host entry world; ABSENT in factory worlds (the gate
     * evaluates every scope against the single `environmentFacts` array —
     * the legacy behavior, byte-identical).
     */
    readonly templateEnvironmentFacts?: (templateId: string) => Promise<readonly EnvironmentFact[]>;
    /**
     * PF-1 fix (2026-09-30, adjudicated product defect) — the per-BLUEPRINT
     * live environment-facts source (the SAME seam the remote surface's
     * `intent.probe`, the per-root compatibility prober and the new-work
     * admission gate consume): when PRESENT the Phase A gate resolves the
     * live feed against the TARGET root's bound blueprint's team
     * requirements (the frozen INV-9.4 two-worlds identity on
     * multi-blueprint hosts); when ABSENT the legacy single
     * `environmentFacts` feed stands (byte-identical).
     */
    readonly environmentFactsForBlueprint?: (blueprint: TeamBlueprint) => Promise<readonly EnvironmentFact[]>;
    /**
     * PF-1 fix (2026-09-30) — the per-BLUEPRINT per-template feed (the twin
     * of `templateEnvironmentFacts` scoped to the target root's bound
     * blueprint; ABSENT in factory worlds — legacy behavior, byte-identical).
     */
    readonly templateEnvironmentFactsForBlueprint?: (blueprint: TeamBlueprint, templateId: string, context?: TemplateFeedContext) => Promise<readonly EnvironmentFact[]>;
    /**
     * D-3 fix (2026-09-30, adjudicated product semantics — fail-closed
     * PENDING) — the per-BLUEPRINT FULL-RESOLUTION live read (the atomic
     * 3-state observations + 2-state feed pair of `resolveFacts`). Present →
     * the Phase A gate consumes THIS source (the facts-only ports are not
     * consulted) and the PENDING rule is live (a REQUIRED capability whose
     * live observation is UNKNOWN is a typed PENDING block — never a
     * seed-filled PASS). Absent → legacy byte-identical (the PENDING rule
     * is off).
     */
    readonly environmentFactsReadForBlueprint?: (blueprint: TeamBlueprint) => Promise<import('../requirement-facts/index.js').RequirementFactsResolution>;
    /**
     * D-3 fix (2026-09-30) — the per-BLUEPRINT per-template FULL-RESOLUTION
     * live read (the twin of `templateEnvironmentFactsForBlueprint`; same
     * presence/absence semantics).
     */
    readonly templateEnvironmentFactsReadForBlueprint?: (blueprint: TeamBlueprint, templateId: string, context?: TemplateFeedContext) => Promise<import('../requirement-facts/index.js').RequirementFactsResolution>;
    /** The deterministic clock (ISO-8601). */
    readonly now: () => string;
    /** The live Root input delivery port (the glue's `deliverRootWork` + the acceptance-boundary sibling). */
    readonly deliverRootWork: RootWorkDeliveryPort;
    /** R139 / ISSUE #824 — the row's detached-tail registry (drain + durable delivery-fault facts). */
    readonly detachedTails?: RootWorkDetachedTails;
}
/** One admitted Root initial-work command (the plan §15.8 closure). */
export type AdmitRootInitialWork = (args: RootInitialWorkArgs) => Promise<RootInitialWorkResult>;
/**
 * Build the production `admitRootInitialWork` closure (plan §15.8) — the
 * THREE-PHASE lock scope (INV-9.1, repair-r1 F3-B):
 *
 *   Phase A, in ONE withTeamLock acquisition of the shared
 *   coordination.chains:
 *     enforceRequirementGate (the pre-alpha3 PR-E REQUIREMENT GATE — the
 *     successor of the P6-T2 compatibility gate, INSIDE the lock: the gate
 *     may re-probe inline and a racing new-work admission for the same
 *     team must not interleave — the CR-8 analog, gate + Phase A in ONE
 *     acquisition; a BLOCKED scope blocks the work, a DEGRADED scope
 *     auto-degrades and the work continues) ->
 *     admitRootInitialWorkLocked (scan + decision + the fresh admission
 *     fact; a replay / a typed rejection completes in the same
 *     acquisition).
 *   -> the chain is RELEASED
 *   -> Phase B (WITHOUT the chain): the `deliverRootWork` port call —
 *      the ROOT TURN. The leader's own team tools (`team_delegate` /
 *      `team_follow_up` / `team_report_progress`) re-enter the router's
 *      facade and acquire the SAME chain during it (the N1 deadlock the
 *      pre-fix single-hold caused is removed).
 *   -> Phase C, RE-ACQUIRING the same chain (no abort signal — N6):
 *      the terminal fact (fresh-read convergence).
 *
 * This is NOT a second TeamRuntime facade: the S6 remote handler calls
 * this closure directly (no `performAction`, no Member lifecycle /
 * activity, no second public entry point).
 */
export declare function createAdmitRootInitialWork(input: RootInitialWorkClosureInput): AdmitRootInitialWork;
//# sourceMappingURL=root-initial-work.d.ts.map