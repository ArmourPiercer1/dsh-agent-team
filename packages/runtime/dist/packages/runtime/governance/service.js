/**
 * pre-alpha3 PR-A — the production GOVERNANCE MUTATION AUTHORITY (ADR-03):
 * the single production write path for the two durable governance truths
 * of a TeamDomain — the `overrides` store and the PolicyState transitions
 * — with every mutation serialized on the shared per-team operation chain
 * (the P8-S5B coordinator) and committed durably BEFORE the ack.
 *
 * Why this module exists — the PR-A target: before this PR, the
 * production write paths were FORKED:
 *
 * - `override.set` ran a remote-side slot scan + the
 *   `admitGovernanceOverride` glue (no envelope check, no external-hard
 *   check, NOT serialized on the shared chain — a lost-update race on
 *   the same slot);
 * - `override.reset` deleted the durable row directly (a member could
 *   revoke the TEAM-scoped slot — the authority hole), bypassing the
 *   generation guard and the chain;
 * - `policyState.set` ran the pure `MutationService` (synchronous,
 *   process-local store) whose durable write was fire-and-schedule — the
 *   ack could return before the ledger row was durable.
 *
 * This service is the ONE authority all of them converge to:
 *
 * ```
 * remote / tool -> GovernanceMutationService
 *                      -> the shared per-team operation chain
 *                      -> TeamDomain (overrides repository / ledger)
 * ```
 *
 * Semantics (the full rule set lives in the pure slot kernel —
 * {@link module:./slot}): slot closure by authority (leader -> team
 * scope; member -> own instance; operator -> human override), closed
 * cell vocabulary, write-time envelope (agent origins; deny always
 * passes), write-time external hard facts (EVERY origin — the
 * absolute ceiling), the `expectedGeneration` guard, the desired-state
 * no-op, the full-slot re-issue, the reset tombstone, and the
 * commit-before-ack durable write for both the override records and the
 * PolicyState transitions.
 *
 * The old surfaces are demoted, not forked further:
 * `persistGovernanceOverride` (mutation/override-admission) is a narrow
 * persistence primitive the tests exercise directly, and the
 * `MutationService` class stays a pure kernel of the P7-T2 test worlds —
 * NEITHER is a production authority after this PR.
 *
 * Pure with respect to the ports: no node: builtins, no storage import,
 * no DSH imports — the durable homes are injected (see
 * {@link GovernanceMutationServiceDeps}).
 *
 * @module @dsh-agent-team/runtime/governance/service
 */
import { createMemberIdentity, deepFreeze, } from '../../domain/policy/src/index.js';
import { MUTATION_ERROR_CODES, MutationError } from '../mutation/errors.js';
import { normalizeStateView } from '../mutation/service.js';
import { committedPolicyState } from '../effective-policy/index.js';
import { assertCells, buildReissueRecord, buildTombstoneRecord, checkCellsAgainstEnvelope, checkCellsExternalHard, isNoChange, mergedSlotValues, mintRecordId, selectSlotWinner, slotIdentityOf, slotOf, } from './slot.js';
import { PERMISSION_EFFECT_PRECEDENCE, authorizeCeilingBoundedPermissionRise, authorizeLeaderPermissionMutation, classifyPermissionRise, parsePermissionMutation, parsePermissionMutationEnvelope, parsePermissionStaticLayerFacts, permissionRiseClaimedPoints, planPermissionMutation, PERMISSION_MUTATION_ERROR_CODES, PermissionMutationError, } from './permission-mutation.js';
import { AUTHORITY_CEILING_ERROR_CODES, AuthorityBindingError, expansionCeiling, grantCeiling, } from './authority-ceiling.js';
import { evaluateAuthorityCeiling } from './runtime-authority.js';
import { authorityRank } from './authority-ceiling.js';
// A4-PR5 — the durable-proposal path: the pure law module plus the control
// plane's FROZEN tokens (VALUE imports: the case question kind and the
// escalation decision reason are frozen names, never re-spelled strings).
import { PERMISSION_MUTATION_PENDING_REASON, PERMISSION_MUTATION_TERMINAL_OUTCOMES, beneficiaryAuthorityForTarget, buildPermissionMutationApprovalIdentity, encodeRiseSummary, parseRiseSummary, permissionMutationCorrelation, permissionMutationProposalFingerprint, planPermissionMutationApproval, proposalOperationId, riseDigestOf, } from './permission-approval.js';
import { CONTROL_DECISION_REASONS, CONTROL_REQUEST_KINDS } from '../control/index.js';
import { LEADER_INSTANCE_ID } from '../../contracts/src/index.js';
/** The storage duplicate code string (mirrors TEAM_DOMAIN_ERROR_CODES). */
const STORAGE_RECORD_DUPLICATE = 'RECORD_DUPLICATE';
/**
 * The production step pin of the PolicyState transitions (the S5A
 * documented ruling — the production step clock is pinned to 0; the
 * future-boundary fields keep their byte-identical shape. PR-B removes
 * the step fields from the production surface).
 */
const PRODUCTION_REQUESTED_AT_STEP = 0;
const PRODUCTION_EFFECTIVE_FROM_STEP = 1;
function storageErrorCode(error) {
    if (error instanceof Error) {
        const code = error.code;
        if (typeof code === 'string')
            return code;
    }
    return undefined;
}
/**
 * Map the durable store's identity-collision code into the closed
 * mutation surface (the row wiring re-parses through the storage schema;
 * a same-identity different-bytes put is a typed conflict, not a crash).
 */
function mapStoreError(error) {
    if (storageErrorCode(error) === STORAGE_RECORD_DUPLICATE) {
        throw new MutationError(MUTATION_ERROR_CODES.OVERRIDE_IDENTITY_CONFLICT, 'a governance override already exists at the requested identity (the durable store rejected the put)', { problem: 'duplicate-override' });
    }
    throw error;
}
/**
 * The closed-`policyStates` dep, mapped onto the closed mutation surface
 * (pre-alpha3 W1a, review round 2 — the DOCUMENTED service-level mapping
 * boundary for the bound-Blueprint resolution failures of the
 * three-case production resolver contract, bound-blueprint.ts):
 *
 * - the raw authority `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH` (the bound
 *   snapshot ref's content hash the authority cannot reproduce) → the
 *   closed wire code `POLICY_STATE_SNAPSHOT_MISMATCH` with
 *   `reason: 'snapshot-mismatch'`. The raw code is NOT in the remote's
 *   closed backing-code set, so an unmapped pass-through would degrade
 *   to an untyped `internal-error` on the wire (the M1 gap this closes).
 *   The authority's machine details (blueprintId / revision /
 *   expectedContentHash / foundContentHash) are copied from its `detail`
 *   (TeamPluginError's singular detail key, which the dispatcher's
 *   invariant-4b pass-through does NOT surface) into this error's
 *   `details` — the key the wire folds under `details.cause.details`;
 * - every other error is re-thrown UNCHANGED: the authority's
 *   `TEAM_BLUEPRINT_NOT_FOUND` (an unresolvable ref identity) is a closed
 *   wire code the dispatcher passes through as-is (invariant 4b, carrying
 *   its own typed details) — issue #839 replaced the domain's
 *   `MALFORMED_DTO` `blueprint-not-found` wording here precisely because
 *   that domain code was never in the closed backing set — and any other
 *   throw is a programming error that must stay loud.
 *
 * The mapping runs BEFORE the closed-set check and BEFORE any commit —
 * a bound team whose Blueprint cannot be reproduced fails closed with a
 * ZERO write; the row anchor is never consulted for a bound ref.
 */
function boundClosedStates(deps, rootSessionId) {
    try {
        return deps.policyStates(rootSessionId);
    }
    catch (error) {
        if (error instanceof Error && error.code === 'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH') {
            const detail = error.detail;
            const sourceDetails = {};
            for (const key of ['blueprintId', 'revision', 'expectedContentHash', 'foundContentHash']) {
                if (detail !== undefined && key in detail)
                    sourceDetails[key] = detail[key];
            }
            throw new MutationError(MUTATION_ERROR_CODES.POLICY_STATE_SNAPSHOT_MISMATCH, `policyState set on '${rootSessionId}' failed: the bound Blueprint cannot be reproduced by the Blueprint authority — ${error.message}`, {
                reason: 'snapshot-mismatch',
                rootSessionId,
                ...sourceDetails,
            });
        }
        throw error;
    }
}
/** Whether one stored record sits in the addressed slot. */
function inSlot(record, slot) {
    if (record.kind !== slot.kind || record.scope !== slot.scope || record.rootSessionId !== slot.rootSessionId) {
        return false;
    }
    if (slot.scope === 'instance')
        return record.instanceId === slot.instanceId;
    return record.instanceId === undefined;
}
/** Build the admitted view from one committed record (the backend truth). */
function admittedView(args) {
    return deepFreeze({
        recordId: args.recordId,
        kind: args.kind,
        scope: args.scope,
        rootSessionId: args.rootSessionId,
        ...(args.instanceId !== undefined ? { instanceId: args.instanceId } : {}),
        ...(args.origin !== undefined ? { origin: args.origin } : {}),
        values: args.values,
        generation: args.generation,
        updatedAt: args.updatedAt,
        supersededRecordId: args.supersededRecordId,
    });
}
/**
 * Create the production governance mutation authority for one root.
 *
 * @param deps - the injected durable homes (chain / overrides store /
 *   transition cache + commit / policy facts / member roster / closed
 *   state set / clock).
 * @returns the service surface ({@link GovernanceMutationService}).
 */
export function createGovernanceMutationService(deps) {
    /**
     * The write-time checks common to every cell set: the external hard
     * facts (EVERY origin) + the autonomy envelope (agent origins only).
     * Runs inside the chain's critical section (the roster / facts reads
     * are part of the serialized admission).
     */
    const writeTimeChecks = async (rootSessionId, slot, cells) => {
        const external = deps.policy.readExternalFacts(rootSessionId);
        checkCellsExternalHard(cells, rootSessionId, external);
        if (slot.origin !== undefined) {
            const registeredMembers = await deps.registeredMembers(rootSessionId);
            const blueprint = deps.policy.readBlueprintEnvelope(rootSessionId);
            const member = slot.origin === 'member' && slot.instanceId !== undefined
                ? createMemberIdentity(rootSessionId, slot.instanceId)
                : undefined;
            checkCellsAgainstEnvelope(cells, rootSessionId, slot.origin, member, registeredMembers, blueprint, (team, identity) => deps.policy.readTemplatePolicy(team, identity));
        }
    };
    const setOverride = async (args) => {
        // Outside the chain: the authority closure + the cell shapes (pure).
        const slot = slotOf(args.authority, args.scope, args.instanceId);
        const cells = assertCells(args.cells);
        return deps.chain.run(args.rootSessionId, async () => {
            // Load the durable truth (inside the critical section).
            const existing = await deps.overrides.list(args.rootSessionId);
            const slotId = slotIdentityOf(slot, args.rootSessionId);
            const winner = selectSlotWinner(existing, slotId);
            const winnerGeneration = winner === null ? 0 : winner.generation;
            // Optimistic generation guard (stale readers must not clobber).
            if (args.expectedGeneration !== undefined && args.expectedGeneration !== winnerGeneration) {
                throw new MutationError(MUTATION_ERROR_CODES.OVERRIDE_GENERATION_CONFLICT, 'the slot winner moved since the caller read it', { expectedGeneration: args.expectedGeneration, actualGeneration: winnerGeneration });
            }
            const recordId = mintRecordId(Object.keys(cells), slot.scope, slot.instanceId, winnerGeneration);
            // Identity conflict (a same-generation replay at a different cell
            // set — the id is bound to slot + cell set + winner generation).
            const conflict = existing.find((record) => inSlot(record, slotId) && record.recordId === recordId);
            if (conflict !== undefined) {
                throw new MutationError(MUTATION_ERROR_CODES.OVERRIDE_IDENTITY_CONFLICT, `a governance override already exists at recordId ${recordId} (generation ${conflict.generation})`, { recordId, existingGeneration: conflict.generation });
            }
            // Write-time checks (envelope + external hard; every origin).
            await writeTimeChecks(args.rootSessionId, slot, cells);
            // Desired-state no-op (no write, no generation bump).
            if (isNoChange(winner, cells)) {
                return {
                    changed: false,
                    reason: 'no-change',
                    // A no-change set always found a winner (an empty slot can
                    // never be desired-equal to a non-empty cell set), so this is
                    // never undefined in practice — the type keeps it honest.
                    current: winner === null ? undefined : winner,
                };
            }
            // Full-slot re-issue, committed BEFORE the ack.
            const values = mergedSlotValues(winner, cells);
            const updatedAt = deps.now();
            const record = buildReissueRecord({
                slot,
                rootSessionId: args.rootSessionId,
                recordId,
                values,
                winnerGeneration,
                updatedAt,
            });
            try {
                await deps.overrides.put(record);
            }
            catch (error) {
                mapStoreError(error);
            }
            return {
                changed: true,
                record: admittedView({
                    recordId,
                    kind: slot.kind,
                    scope: slot.scope,
                    rootSessionId: args.rootSessionId,
                    ...(slot.instanceId !== undefined ? { instanceId: slot.instanceId } : {}),
                    ...(slot.origin !== undefined ? { origin: slot.origin } : {}),
                    values,
                    generation: winnerGeneration + 1,
                    updatedAt,
                    supersededRecordId: winner === null ? null : winner.recordId,
                }),
            };
        });
    };
    const resetOverride = async (args) => {
        const slot = slotOf(args.authority, args.scope, args.instanceId);
        return deps.chain.run(args.rootSessionId, async () => {
            const existing = await deps.overrides.list(args.rootSessionId);
            const slotId = slotIdentityOf(slot, args.rootSessionId);
            const winner = selectSlotWinner(existing, slotId);
            if (winner === null)
                return { removed: false };
            // The reset's desired state is "no override in force for this
            // slot". When the winner is ALREADY a tombstone (an empty values
            // set) that state holds: a typed no-op — no second tombstone, no
            // generation bump (the idempotent-reset ruling; a retry of the
            // same desired state never writes a new generation).
            if (Object.keys(winner.values).length === 0) {
                return {
                    removed: false,
                    current: admittedView({
                        recordId: winner.recordId,
                        kind: winner.kind,
                        scope: winner.scope,
                        rootSessionId: winner.rootSessionId,
                        ...(winner.instanceId !== undefined ? { instanceId: winner.instanceId } : {}),
                        ...(winner.origin !== undefined ? { origin: winner.origin } : {}),
                        // The stored values were validated on admission; the view
                        // type narrows them back to the closed PolicyEntry shapes.
                        values: winner.values,
                        generation: winner.generation,
                        updatedAt: winner.updatedAt,
                        supersededRecordId: null,
                    }),
                };
            }
            const winnerGeneration = winner.generation;
            if (args.expectedGeneration !== undefined && args.expectedGeneration !== winnerGeneration) {
                throw new MutationError(MUTATION_ERROR_CODES.OVERRIDE_GENERATION_CONFLICT, 'the slot winner moved since the caller read it', { expectedGeneration: args.expectedGeneration, actualGeneration: winnerGeneration });
            }
            // The reset tombstone (kind/origin preserved; empty values).
            const recordId = `ovr-reset-${slot.scope === 'instance' ? slot.instanceId : 'team'}-g${winnerGeneration}`;
            const conflict = existing.find((record) => inSlot(record, slotId) && record.recordId === recordId);
            if (conflict !== undefined) {
                throw new MutationError(MUTATION_ERROR_CODES.OVERRIDE_IDENTITY_CONFLICT, `a governance override already exists at recordId ${recordId} (generation ${conflict.generation})`, { recordId, existingGeneration: conflict.generation });
            }
            const updatedAt = deps.now();
            const tombstone = buildTombstoneRecord({
                slot,
                rootSessionId: args.rootSessionId,
                recordId,
                winnerGeneration,
                updatedAt,
            });
            try {
                await deps.overrides.put(tombstone);
            }
            catch (error) {
                mapStoreError(error);
            }
            return {
                removed: true,
                tombstone: admittedView({
                    recordId,
                    kind: slot.kind,
                    scope: slot.scope,
                    rootSessionId: args.rootSessionId,
                    ...(slot.instanceId !== undefined ? { instanceId: slot.instanceId } : {}),
                    ...(slot.origin !== undefined ? { origin: slot.origin } : {}),
                    values: {},
                    generation: winnerGeneration + 1,
                    updatedAt,
                    supersededRecordId: winner.recordId,
                }),
            };
        });
    };
    const switchPolicyState = async (args) => {
        // Outside the chain: the actor rules + the target shape (pure).
        const actorKind = args.actor.kind;
        if (actorKind === 'member') {
            throw new MutationError(MUTATION_ERROR_CODES.UNAUTHORIZED_TRANSITION, 'a PolicyState transition by an ordinary member is unauthorized (only explicit human / authorized-leader transitions exist, invariant 40)', { allowedActors: ['human', 'leader'] });
        }
        if (args.actor.member !== undefined) {
            throw new MutationError(MUTATION_ERROR_CODES.MALFORMED_MUTATION_INPUT, 'malformed transition request: transition actors are TeamSession-level (no member)', { field: 'actor.member' });
        }
        const target = normalizeStateView(args.target, 'target');
        return deps.chain.run(args.rootSessionId, async () => {
            // The bound Blueprint's closed set — resolved through the
            // production three-case resolver contract (bound-blueprint.ts) and
            // mapped onto the closed mutation surface before the closed-set
            // check and before any commit (see boundClosedStates).
            const closed = boundClosedStates(deps, args.rootSessionId);
            if (!closed.includes(target.stateId)) {
                throw new MutationError(MUTATION_ERROR_CODES.POLICY_STATE_UNKNOWN, `policyState target '${target.stateId}' is outside the bound blueprint's closed set (${closed.join(', ')})`, { reason: 'unknown-state', stateId: target.stateId, closedStates: [...closed] });
            }
            const transitions = deps.transitions.listTransitions(args.rootSessionId);
            // pre-alpha3 PR-B (plan §B.2): the no-change check runs against the
            // COMMITTED state — the last durable transition in commit order
            // (the production step clock is retired as a decision source).
            const committed = committedPolicyState(transitions);
            if (committed.state.stateId === target.stateId) {
                return {
                    changed: false,
                    reason: 'no-change',
                    state: target,
                };
            }
            // Deterministic entry id (state + lane length): a same-request
            // replay after commit is a no-op (the state is already active), so
            // the id can never collide with a different fact.
            const entryId = `ps-${target.stateId}-${transitions.length}`;
            // The transition's origin is the FROZEN team value-origin vocabulary
            // (static/leader/member/human — the durable row is parsed against
            // TEAM_VALUE_ORIGIN_VALUES at boot preload). The mutation-actor
            // vocabulary maps onto it: the human override actor ('operator') is
            // the 'human' value origin; the leader stays 'leader' (members are
            // rejected above — invariant 40).
            const origin = actorKind === 'leader' ? 'leader' : 'human';
            const transition = deepFreeze({
                entryId,
                origin,
                state: target,
                requestedAtStep: PRODUCTION_REQUESTED_AT_STEP,
                effectiveFromStep: PRODUCTION_EFFECTIVE_FROM_STEP,
            });
            // COMMIT-BEFORE-ACK: the durable ledger row is written BEFORE the
            // ack (the R2-1 fire-and-schedule window is closed); only then the
            // in-memory read cache is appended. The row is stamped with the
            // ADDRESSED TeamSession (args.rootSessionId) — the durable read is
            // root-keyed, so stamping anything else would make the committed
            // state invisible to this team and leak it to a foreign root (the
            // overrides lane stamps args.rootSessionId the same way, :266/283).
            await deps.transitionCommit.commit(args.rootSessionId, transition);
            deps.transitions.appendTransition(args.rootSessionId, transition);
            return { changed: true, transition };
        });
    };
    /**
     * Alpha.3 PR3 (additive — the legacy methods above are byte-unchanged):
     * the permission-mutation path of the ONE governance mutation authority
     * (ADR §1: every permission mutation flows through HERE, never around;
     * the PR1 repository port is persistence-only and stays that way — this
     * method validates, the port stores).
     *
     * Pipeline (ADR §1 order, design §2 responsibilities):
     * 1. authenticate authority — the same derived server-side
     *    `MutationAuthority` vocabulary as the legacy methods: leader and
     *    operator act, an ordinary member is unauthorized on this lane;
     * 2. validate the PermissionMutation (grammar, class/matcher pairing,
     *    design §5 exec exactness) and the §6 MutationEnvelope (fail-closed:
     *    no envelope configured = no Leader expansion authority);
     * 3. serialize on the SAME shared per-team chain, read the current
     *    authority snapshot, apply the expectedGeneration CAS;
     * 4. for every Leader EXPANSION (rank UP — ADR §6; ABSENCE counts as
     *    `deny`), require an envelope rule covering matcher + maximum-effect
     *    ceiling; TIGHTENINGS need none (pinned both directions by test);
     *    Human mutations skip the envelope check (ADR §7) and record Human
     *    provenance — which is audit data, never precedence (the port stores
     *    `actor` verbatim; the read side selects authority by GENERATION —
     *    PR2's assembler never interprets `actor`);
     * 5. commit ONE new FULL snapshot through the port (commit-before-ack)
     *    and return the durable row (provenance: actor / mutationId /
     *    timestamp from the injected clock / reason).
     */
    const mutatePermission = async (args) => {
        // 1. Lane configuration (PR3 lands the capability dormant: the
        // production root does not wire the lane, so the refusal is typed).
        const lane = deps.permissionLane;
        if (lane === undefined) {
            throw new PermissionMutationError(PERMISSION_MUTATION_ERROR_CODES.NOT_CONFIGURED, 'the permission-mutation lane is not configured on this governance service (PR3 ships the authority with zero production wiring)', { problem: 'permission-lane-absent' });
        }
        // 2a. Authority closure (pure, outside the chain — same discipline as
        // slotOf above the legacy paths). leader -> expansion-bound actor;
        // operator -> the Human surface (ADR §7); anything else -> refused.
        const actor = (() => {
            switch (args.authority.kind) {
                case 'leader':
                    return 'leader';
                case 'operator':
                    return 'human';
                case 'member':
                default:
                    throw new PermissionMutationError(PERMISSION_MUTATION_ERROR_CODES.UNAUTHORIZED_ACTOR, 'an ordinary member is unauthorized on the permission-mutation lane (the ADR §6 leader / ADR §7 human surfaces only)', { problem: 'actor-outside-closed-set', actorKind: String(args.authority.kind) });
            }
        })();
        // 2b. Structural validation of the mutation (typed refusal, zero write).
        const mutation = parsePermissionMutation({
            kind: args.kind,
            mutationId: args.mutationId,
            teamSessionId: args.teamSessionId,
            memberInstanceId: args.memberInstanceId,
            reason: args.reason,
            rules: args.rules,
            ...(args.expectedGeneration !== undefined ? { expectedGeneration: args.expectedGeneration } : {}),
        });
        // The envelope document is validated the moment it is read (fail-closed:
        // a malformed envelope refuses EVERY Leader expansion attempt, never a
        // silently relaxed one). Human mutations need no envelope (ADR §7) — but
        // the read happens inside the serialized section like every other fact.
        // A4-PR5 — the durable-proposal machinery. Everything below is reachable
        // ONLY from inside the serialized section (identity inputs are read there,
        // never mid-check), and ONLY when the lane is fully wired: an unwired
        // lane never runs a single line of it and answers PR2's throw verbatim.
        const approvalWired = deps.approval !== undefined &&
            deps.proposals !== undefined &&
            lane.authorityCeiling !== undefined &&
            (typeof deps.approval.wired !== 'function' ||
                deps.approval.wired());
        const terminalStale = (approvalCaseId, current, detail) => ({
            changed: false,
            reason: PERMISSION_MUTATION_TERMINAL_OUTCOMES.MUTATION_STALE,
            ...(approvalCaseId === undefined ? {} : { approvalCaseId }),
            current,
            detail,
        });
        /** Field-wise comparison of a DURABLE approval-case identity against the
         *  identity this call computes (review item 7a; A2-7's derivation is
         *  trusted for OPENING, verified here for COMMITTING). */
        const durableIdentityMatches = (durable, current) => durable.subject.kind === current.subject.kind &&
            durable.subject.kind === 'instance' &&
            current.subject.kind === 'instance' &&
            durable.subject.instanceId === current.subject.instanceId &&
            durable.beneficiaryAuthority === current.beneficiaryAuthority &&
            durable.requestedEffect === current.requestedEffect &&
            durable.operationFingerprint === undefined &&
            durable.mutationProposalFingerprint === current.mutationProposalFingerprint &&
            durable.correlation === current.correlation;
        const proposalAstOf = (matcher) => matcher.kind === 'fingerprint'
            ? { kind: 'fingerprint', fingerprint: matcher.resource }
            : { kind: matcher.kind, path: matcher.resource };
        /** Recompute the WHOLE ask from FRESH reads inside the serialized
         *  section: ceiling documents, static facts, the rise classification,
         *  the derived beneficiary, the approval rung, the fingerprint, the
         *  base-pair identity. Used at proposal time AND (with fresh reads) at
         *  the commit boundary — the same code answers both, so "revalidated"
         *  is not a promise, it is a fact about the code path. `undefined`
         *  means "this call has no approvable ask" (no v3 context, no rise,
         *  an undecided/unreadable ceiling) — the callers fail closed. */
        const buildApprovalAsk = async (perm, base, generation, plannedRules, as) => {
            if (lane.authorityCeiling === undefined)
                return undefined;
            const ctx = await lane.authorityCeiling(perm.teamSessionId, perm.memberInstanceId, as);
            if (ctx === undefined)
                return undefined;
            const factsRaw = await lane.staticLayers?.(perm.teamSessionId, perm.memberInstanceId);
            const staticFacts = factsRaw === undefined ? undefined : parsePermissionStaticLayerFacts(factsRaw);
            const rising = classifyPermissionRise({
                latestRules: base === undefined ? [] : base.state.rules,
                plannedRules,
                mutationRules: perm.rules,
                envelope: parsePermissionMutationEnvelope({ rules: [] }),
                staticFacts,
                subtreeContains: lane.subtreeContains,
            }).rising;
            if (rising.length === 0)
                return undefined;
            const beneficiary = beneficiaryAuthorityForTarget(perm.memberInstanceId);
            // THE RUNG IS PRICED OVER THE SAME POINTS THE CEILING GATE JUDGES (A4-PR7
            // §7.3 review, BLOCKING-1). MEASURED, this is not a second fix. On the
            // approval plane a rule that does not match reads as NO NARROWING rather
            // than as no authority, so any cap a document puts on a width it also puts
            // on the cell inside it, and the batch asks the HIGHEST rung any matcher
            // needs: the cell is always the stricter question, and six document shapes
            // priced both ways answer with the same rung
            // (`test/a4p7-approved-retry-ceiling-at-commit.test.ts` pins that algebra).
            // What the shared helper buys is structural, not behavioural: the gate and
            // the ask cannot drift into pricing different point sets, which is the only
            // way this lane could come to sign a width it never priced.
            const planApproval = planPermissionMutationApproval({
                beneficiaryAuthority: beneficiary,
                documents: ctx.documents,
                regions: rising.flatMap((region) => permissionRiseClaimedPoints(region).map((matcher) => ({
                    operationClass: region.operationClass,
                    matcher,
                    risenEffect: region.risenEffect,
                }))),
                ...(lane.subtreeContains === undefined ? {} : { subtreeContains: lane.subtreeContains }),
            });
            if (planApproval.status !== 'required')
                return undefined;
            const fingerprint = permissionMutationProposalFingerprint({
                teamSessionId: perm.teamSessionId,
                targetMemberInstanceId: perm.memberInstanceId,
                beneficiaryAuthority: beneficiary,
                mutationKind: perm.kind,
                rules: perm.rules.map((rule) => ({
                    operationClass: rule.operationClass,
                    matcherKind: rule.matcher.kind,
                    matcherResource: rule.matcher.resource,
                    effect: rule.effect,
                })),
                blueprintContentHash: ctx.blueprintContentHash ?? null,
            });
            const identity = buildPermissionMutationApprovalIdentity({
                targetMemberInstanceId: perm.memberInstanceId,
                beneficiaryAuthority: beneficiary,
                requestedEffect: planApproval.requestedEffect,
                mutationProposalFingerprint: fingerprint,
                correlation: permissionMutationCorrelation({
                    baseGeneration: generation,
                    baseSnapshotId: base === undefined ? null : base.snapshotId,
                }),
            });
            return {
                beneficiary,
                required: planApproval.requiredAuthority,
                requestedEffect: planApproval.requestedEffect,
                rising,
                fingerprint,
                identity,
            };
        };
        /** A lifecycle refusal on a RETRY of the same ask at the same base, with
         *  a decided case behind it, is stale evidence — not a fresh refusal.
         *  Any doubt (including a failure of this helper itself) returns
         *  `undefined` and the original lifecycle refusal propagates. */
        const lifecycleDriftAgainstApprovedAsk = async (perm, as) => {
            if (!approvalWired)
                return undefined;
            try {
                const approval = deps.approval;
                const base = await lane.overlay.latest({
                    teamSessionId: perm.teamSessionId,
                    memberInstanceId: perm.memberInstanceId,
                });
                const generation = base === undefined ? 0 : base.metadata.generation;
                const planned = planPermissionMutation(base, perm);
                if (!planned.changed)
                    return undefined;
                const ask = await buildApprovalAsk(perm, base, generation, planned.rules, as);
                if (ask === undefined)
                    return undefined;
                const found = await approval.findApprovalCaseByIdentity({
                    rootSessionId: perm.teamSessionId,
                    identity: ask.identity,
                    kind: CONTROL_REQUEST_KINDS.ENVELOPE_MUTATION,
                });
                if (found.kind !== 'found')
                    return undefined;
                const read = await approval.readApprovalCaseState({
                    rootSessionId: perm.teamSessionId,
                    approvalCaseId: found.approvalCaseId,
                });
                if (read.kind !== 'case' || read.state.status !== 'decided')
                    return undefined;
                if (read.state.terminalDecision?.decision !== 'allow')
                    return undefined;
                return terminalStale(found.approvalCaseId, base, { problem: 'target-lifecycle-drift' });
            }
            catch {
                // Doubt propagates the ORIGINAL lifecycle refusal (the caller rethrows
                // it). This swallow can never fabricate a verdict — it only declines
                // the reinterpretation — so a durable-read fault here surfaces as the
                // lifecycle refusal it raced, never as a stale authorization (review
                // item 6; the fault-vs-refusal line above is the guard).
                return undefined;
            }
        };
        /** The discovered-case interpreter: the durable decision, revalidated at
         *  the commit boundary, decides everything. See the module doc of
         *  `permission-approval` for the drift laws this renders. */
        const resolveDiscoveredApprovalCase = async (approvalCaseId, ask, perm, base, generation, plannedRules, as) => {
            const approval = deps.approval;
            const read = await approval.readApprovalCaseState({
                rootSessionId: perm.teamSessionId,
                approvalCaseId,
            });
            if (read.kind === 'problem') {
                // A case that cannot be read back is not an approval. Stale, zero
                // write — the fail-closed discipline of every durable read here.
                return terminalStale(approvalCaseId, base, {
                    problem: 'approval-case-unreadable',
                    readProblem: read.problem,
                });
            }
            const state = read.state;
            if (state.status === 'open') {
                return {
                    changed: false,
                    reason: PERMISSION_MUTATION_PENDING_REASON,
                    approvalCaseId,
                    ...(state.currentLeg === undefined ? {} : { requestId: state.currentLeg.requestId }),
                    requiredAuthority: ask.required,
                    proposalFingerprint: ask.fingerprint,
                    detail: { problem: 'proposal-open', beneficiaryAuthority: ask.beneficiary },
                };
            }
            if (state.status === 'abandoned') {
                return terminalStale(approvalCaseId, base, { problem: 'approval-leg-abandoned' });
            }
            const decision = state.terminalDecision;
            if (decision === undefined) {
                return terminalStale(approvalCaseId, base, { problem: 'decided-without-decision' });
            }
            if (decision.decision === 'deny') {
                if (decision.reason === CONTROL_DECISION_REASONS.ESCALATED) {
                    // The reviewer escalated and the successor rung had no resolver:
                    // "the rise failed", rendered truthfully — never "awaiting
                    // <successor>" (the leg that would await does not exist).
                    return {
                        changed: false,
                        reason: PERMISSION_MUTATION_TERMINAL_OUTCOMES.AUTHORITY_UNAVAILABLE,
                        approvalCaseId,
                        current: base,
                        detail: { problem: 'escalation-exhausted', requiredAuthority: ask.required },
                    };
                }
                return {
                    changed: false,
                    reason: PERMISSION_MUTATION_TERMINAL_OUTCOMES.DENIED,
                    approvalCaseId,
                    current: base,
                    detail: { problem: 'proposal-denied' },
                };
            }
            if (decision.decision !== 'allow') {
                return terminalStale(approvalCaseId, base, { problem: 'closure-without-reviewer-decision' });
            }
            // ALLOW — the commit boundary. Revalidate EVERYTHING from fresh reads:
            // the target lifecycle was re-asserted at the head of this serialized
            // section; the base pair is pinned by the identity that just matched
            // (correlation names it); what remains is the WORLD: documents, static
            // facts, the rise structure, the approved rung.
            const fresh = await buildApprovalAsk(perm, base, generation, plannedRules, as);
            if (fresh === undefined) {
                return terminalStale(approvalCaseId, base, { problem: 'approved-rise-no-longer-provable' });
            }
            // Review item 7a: identity equality used to rest on one derived token
            // pair (fresh vs ask fingerprints — both computed HERE, locally). What
            // the reviewer decided lives in the DURABLE case state, and the approval
            // port is an injected boundary whose answers are verified, never
            // trusted: compare the durable identity FIELD BY FIELD against the
            // pre-section ask and against the freshly recomputed ask. A lying or
            // stale reader, a blueprint re-anchor, a drifted label — any single
            // field out of line fails closed.
            if (!durableIdentityMatches(state.identity, ask.identity)) {
                return terminalStale(approvalCaseId, base, { problem: 'durable-identity-not-the-current-ask' });
            }
            if (!durableIdentityMatches(state.identity, fresh.identity)) {
                return terminalStale(approvalCaseId, base, { problem: 'identity-drift-within-section' });
            }
            const openedLeg = state.legs[0];
            const approvedDigest = openedLeg === undefined ? undefined : parseRiseSummary(openedLeg.summary);
            if (approvedDigest === undefined || approvedDigest !== riseDigestOf(fresh.rising)) {
                // A1-8's structural equality: the approved (region-set, risen
                // effects) recomputed here must equal the digest recorded durably
                // when the ask was opened. A retargeted root or a flipped risen
                // effect is a DIFFERENT rise; an unparseable summary is a corrupt
                // record. Both are stale, never a commit.
                return terminalStale(approvalCaseId, base, { problem: 'rise-structure-drift' });
            }
            const approvedRung = state.currentLeg?.reviewAuthority;
            // THE CEILING IS RE-ASKED HERE, AT COMMIT TIME (A4-PR7 §7.3 review,
            // BLOCKING-1). Everything above revalidates the APPROVAL: the durable
            // identity, the rise digest, the decision a reviewer made. THIS line is the
            // CEILING: `fresh.required` is the rung the CURRENT documents demand,
            // recomputed from fresh reads at EVERY CLAIMED POINT of the rise (cell and
            // width, the same `permissionRiseClaimedPoints` set the direct gate judges),
            // against `approvedRung` — what the reviewer actually signed. A durable
            // approval can sit for as long as it takes while the authority documents
            // change underneath it, so pricing the ceiling when the proposal was MINTED
            // would price a world that may no longer exist by the time this append runs,
            // in either direction.
            //
            // WHY THE RAW COMMIT GATE IS NOT RE-RUN HERE — MEASURED, NOT PREFERRED. The
            // tempting one-liner is `authorizeCeilingBoundedPermissionRise(fresh.rising,
            // …)`, the unapproved commit gate. It is wrong, and A4-PR5's own lane proves
            // it: this ask exists BECAUSE that gate refused (A1-8 routes a DECIDED
            // insufficient rise to a durable proposal precisely because `no-authority`
            // on the expansion plane means "not impossible — a PROPOSAL"), so re-asking
            // the unapproved gate after the approval refuses again and no approved commit
            // can ever land. Run against `a4p5-permission-mutation-inline-commit.test.ts`
            // it turned three pinned legs red, starting with "commits EXACTLY ONE
            // snapshot with the planned rules" (evidence
            // 37-b1-literal-reask-breaks-pr5-inline-commit.txt). The ceiling law the
            // approval lane may use is the RUNG law: which authority, at what rung,
            // reaches this rise at these points, today.
            //
            // TERMINAL SEMANTICS OF THIS REFUSAL — decided here, pinned by
            // `test/a4p7-approved-retry-ceiling-at-commit.test.ts`:
            //  - it does NOT append: control returns before `appendPlannedSnapshot`, so
            //    the overlay chain is untouched and nothing can append twice; the caller
            //    gets `mutation-stale` naming the problem — never `changed: true`, never
            //    a pending reason, never a silently-consumed approval.
            //  - it does NOT consume the approval: the case keeps its terminal
            //    `resolved(allow)` untouched. A reviewer's decision is durable state
            //    this lane may not rewrite, and burning it here would turn the refusal
            //    into a no-op — an approval spent on a commit that never happened, the
            //    laundering shape this lane exists to close. Widen the documents and the
            //    NEXT retry re-prices the ceiling and commits, with the ceiling's own
            //    consent this time, not the approval's memory of it.
            //  - it does NOT re-mint: this is a return, not a throw escaping the minting
            //    catch, and no leg-creation call is reachable from here. A retry of the
            //    same mutation against the same unchanged world refuses the same way.
            if (approvedRung === undefined || authorityRank(fresh.required) > authorityRank(approvedRung)) {
                // Tightenings never rise: the ceiling narrowed between the approval and
                // this retry — at the cell OR across the claimed width — so what the
                // reviewer approved, nobody now can.
                return terminalStale(approvalCaseId, base, {
                    problem: 'ceiling-narrowed-past-approved-rung',
                    ...(state.currentLeg === undefined ? {} : { approvedRung }),
                });
            }
            const snapshot = await appendPlannedSnapshot(deps.permissionLane.overlay, perm, base, plannedRules, generation, as);
            return { changed: true, snapshot };
        };
        /** Open (or discover) the durable ask and answer the mutation from the
         *  case: discovery FIRST (A1-9 — the same semantics at the same base is
         *  the same question), a fresh leg only for a question never asked. */
        const runApprovalAsk = async (ask, perm, base, generation, plannedRules, as, caller) => {
            const approval = deps.approval;
            const store = deps.proposals;
            const found = await approval.findApprovalCaseByIdentity({
                rootSessionId: perm.teamSessionId,
                identity: ask.identity,
                kind: CONTROL_REQUEST_KINDS.ENVELOPE_MUTATION,
            });
            if (found.kind === 'found') {
                return await resolveDiscoveredApprovalCase(found.approvalCaseId, ask, perm, base, generation, plannedRules, as);
            }
            const legOutcome = await approval.requestApprovalLeg({
                rootSessionId: perm.teamSessionId,
                caller,
                kind: CONTROL_REQUEST_KINDS.ENVELOPE_MUTATION,
                reviewAuthority: ask.required,
                requiredAuthorityAtCreation: ask.required,
                identity: ask.identity,
                actionName: `permission-mutation:${perm.kind}`,
                summary: encodeRiseSummary(riseDigestOf(ask.rising)),
                executionCoupling: 'inline',
            });
            if (legOutcome.kind !== 'leg') {
                // Born-terminal (A1-12 amended F2): no resolver exists at the rung
                // the ask needs. The case opens ALREADY DENIED — the mutation
                // answers `authority-unavailable`, with NO proposal row and never a
                // pending promise nobody can keep.
                return {
                    changed: false,
                    reason: PERMISSION_MUTATION_TERMINAL_OUTCOMES.AUTHORITY_UNAVAILABLE,
                    approvalCaseId: legOutcome.approvalCaseId,
                    current: base,
                    detail: { problem: 'no-resolver-for-required-rung', requiredAuthority: ask.required },
                };
            }
            if (typeof legOutcome.leg.approvalCaseId !== 'string') {
                // A returned leg that cannot be named is a defect on the approval
                // side; the mutation lane never makes a pending promise about a
                // case it cannot correlate — refuse terminal, zero proposal rows.
                return {
                    changed: false,
                    reason: PERMISSION_MUTATION_TERMINAL_OUTCOMES.AUTHORITY_UNAVAILABLE,
                    current: base,
                    detail: { problem: 'leg-without-case-identity' },
                };
            }
            const approvalCaseId = legOutcome.leg.approvalCaseId;
            // DURABILITY GAP, DISCLOSED (review item 5; design.md §9): the leg and
            // these per-rule proposal rows are appended through TWO stores — one
            // atomic write does not cover both. A fault mid-loop can leave a
            // REVIEWABLE case with FEWER rows than rules, and the retry will not
            // backfill: discovery-by-identity answers pending with zero writes
            // (A1-9's idempotence law, which must not become a silent re-append).
            // The honest consequence: the AUDIT record can be permanently
            // incomplete — a reviewer may see the case and its fingerprint but not
            // every per-rule row. AUTHORITY is unaffected: the commit boundary
            // never reads row counts — it revalidates the planned rules from fresh
            // reads plus the digest and the durable-identity comparison above.
            // Closing the gap (backfill-on-discovery, or a shared append funnel)
            // is a durable-shape change, PR7-cutover-owned along with the rest of
            // the durable-vocabulary closure.
            for (const rule of perm.rules) {
                await store.appendProposal({
                    teamSessionId: perm.teamSessionId,
                    proposal: {
                        targetMemberInstanceId: perm.memberInstanceId,
                        baseGeneration: generation,
                        baseSnapshotId: base === undefined ? null : base.snapshotId,
                        desiredEffect: rule.effect,
                        authorityEnvelopeAst: proposalAstOf(rule.matcher),
                        requiredAuthority: ask.required,
                        caseFingerprint: ask.fingerprint,
                    },
                    operationId: proposalOperationId(perm.mutationId),
                });
            }
            return {
                changed: false,
                reason: PERMISSION_MUTATION_PENDING_REASON,
                approvalCaseId,
                requestId: legOutcome.leg.requestId,
                requiredAuthority: ask.required,
                proposalFingerprint: ask.fingerprint,
                detail: {
                    problem: 'rise-above-actor-authority',
                    requestedEffect: ask.requestedEffect,
                    beneficiaryAuthority: ask.beneficiary,
                    baseGeneration: generation,
                },
            };
        };
        // 3. Serialize on the shared per-team chain (the SAME chain the legacy
        // overrides/policyState lanes use — one chain, one mutation order per
        // team; ADR §1's "bypass mutation serialization" MUST-NOT is honored by
        // construction).
        return deps.chain.run(args.teamSessionId, async () => {
            const overlay = lane.overlay;
            // ROUND 7 (parent BLOCK-1): the TARGET lifecycle assertion INSIDE the
            // serialized section — the post-await revalidation a caller-side
            // pre-check can never be (a dispose racing between the pre-check and
            // this line is caught here, before ANY classification or append). The
            // guard is the SAME shared assertion the mutation lane pre-checks
            // (permission-lifecycle/mutation-lane assertPermissionMutationTarget)
            // — ONE lifecycle law, wired from the same reader, never a second gate.
            if (lane.targetGuard !== undefined) {
                try {
                    await lane.targetGuard(mutation.teamSessionId, mutation.memberInstanceId);
                }
                catch (error) {
                    // A4-PR5 (additive, the ONLY reinterpretation this guard can get):
                    // when the retried mutation is the SAME ask at the SAME base and
                    // that exact ask carries a DECIDED case, the lifecycle refusal of
                    // the retry IS A1-8's lifecycle drift and the honest answer is
                    // `mutation-stale` — the durable allow is inert, nothing commits,
                    // and no new row opens. Every other lifecycle refusal (no decided
                    // case, unwired lane, an unreadable anything) propagates untouched:
                    // PR3's head-of-chain assertion stands for every path that was
                    // never approved.
                    // Review item 6 (A3-3's class): ONLY a certified lifecycle refusal
                    // may be reinterpreted. Without the decider's yes, the error is a
                    // FAULT wearing the guard's stack — a storage outage must never
                    // arrive as `mutation-stale`, an authorization-shaped verdict.
                    if (lane.isLifecycleRefusal?.(error) !== true)
                        throw error;
                    const drifted = await lifecycleDriftAgainstApprovedAsk(mutation, actor);
                    if (drifted === undefined)
                        throw error;
                    return drifted;
                }
            }
            const latest = await overlay.latest({
                teamSessionId: mutation.teamSessionId,
                memberInstanceId: mutation.memberInstanceId,
            });
            const currentGeneration = latest === undefined ? 0 : latest.metadata.generation;
            // 3b. The optimistic CAS (the legacy OVERRIDE_GENERATION_CONFLICT
            // discipline transposed to the overlay chain: typed conflict, the
            // durable rows untouched, no partial write possible — the append
            // below is the only write and it is never reached).
            if (mutation.expectedGeneration !== undefined && mutation.expectedGeneration !== currentGeneration) {
                throw new PermissionMutationError(PERMISSION_MUTATION_ERROR_CODES.GENERATION_CONFLICT, 'the permission overlay moved since the caller read it', {
                    problem: 'expected-generation-conflict',
                    expectedGeneration: mutation.expectedGeneration,
                    actualGeneration: currentGeneration,
                });
            }
            // 4. Plan the FULL next snapshot (pure kernel). NO direction lives here:
            // classification compares the COMPLETE latest-vs-planned rule sets by
            // EFFECTIVE effect over the closed region partition (design v2 — the
            // external P1 batch: verb/pair-key direction mislabels both ways).
            const plan = planPermissionMutation(latest, mutation);
            if (!plan.changed) {
                return { changed: false, reason: 'no-change', current: latest };
            }
            if (actor === 'leader') {
                // Authority facts bind ONCE, inside the serialized section (never
                // mid-check): the envelope document + the LOWER-LAYER FACTS.
                // `undefined` (no reader / reader abstains) = UNKNOWN;
                // `{ layers: [] }` = DECLARED-NONE (known deny fallback) — distinct.
                // PR4 round 4 (parent-binding): BOTH readers are addressed by the
                // mutation's own (team, member) — the envelope's file matchers are
                // canonical keys compared against the SAME member's rising cells, so
                // they canonicalize at that member's basis, never a row-wide
                // constant. Provider-backed readers are AWAITED (they re-validate
                // binding/cwd/provider across their own await and abstain on drift);
                // fixed-document sync readers keep working byte-identically (await
                // of a non-promise).
                const envelopeDoc = lane.permissionEnvelope === undefined
                    ? parsePermissionMutationEnvelope({ rules: [] })
                    : parsePermissionMutationEnvelope(await lane.permissionEnvelope(mutation.teamSessionId, mutation.memberInstanceId));
                const factsRaw = await lane.staticLayers?.(mutation.teamSessionId, mutation.memberInstanceId);
                const staticFacts = factsRaw === undefined ? undefined : parsePermissionStaticLayerFacts(factsRaw);
                // A4-PR7 §7.5 (SUPERSEDES ROUND 5's "the envelope document + lower-layer
                // facts are the WHOLE injected context"): the carrier parse above stays as
                // fail-closed INPUT validation — a malformed document refuses
                // `MALFORMED_ENVELOPE` before anything is evaluated — but it authorizes
                // nothing here anymore. This step is pure classification: a region whose
                // verdict depends on unknown lower facts refuses typed
                // (EFFECT_CONTEXT_UNAVAILABLE) — never a guessed deny — and every DECIDED
                // rise is priced by the v3 ceiling gate below, against BOTH bound
                // documents (hard envelope ∧ carrier) at every claim point. The
                // one-judging-rule-here reading ("a covering carrier rule IS the
                // authorization") died with `leaderEnvelopeCoverage`.
                authorizeLeaderPermissionMutation({
                    latestRules: latest === undefined ? [] : latest.state.rules,
                    plannedRules: plan.rules,
                    mutationRules: mutation.rules,
                    envelope: envelopeDoc,
                    staticFacts,
                    subtreeContains: lane.subtreeContains,
                });
            }
            // A4-PR2 lane C — THE v3 AUTHORITY-CEILING GATE (spec §7.4). Placed AFTER the
            // Leader authorization above, which carries Alpha.3's context gate and the
            // rise classification: a batch that cannot be EVALUATED must refuse as
            // `EFFECT_CONTEXT_UNAVAILABLE`, and only a batch whose rises are decided may
            // be refused for insufficient authority. Inverting the two re-creates the
            // defect A3-3 closed — an unavailable read wearing an authorization label.
            //
            // The classification is recomputed here (pure, deterministic) rather than
            // threaded out of the Leader step, so the Alpha.3 path stays byte-identical
            // for v1/v2 Teams and the ceiling gate cannot observe a partially-consumed
            // classification.
            const authorityCeilingJudge = createPermissionAuthorityCeilingJudge({
                ...(lane.subtreeContains === undefined ? {} : { subtreeContains: lane.subtreeContains }),
            });
            if (lane.authorityCeiling === undefined) {
                // A4-PR7 §7.5 prerequisite 3 — A CEILING THAT WAS NEVER READ IS NOT A CEILING.
                // This branch used to be the gate's OWN absence: a lane assembled without an
                // `authorityCeiling` port skipped the whole v3 law and went straight to the
                // append, so a mutation that RAISED the effective effect committed with no
                // ceiling standing on it at all (the A4-PR7 §7.6 census measured 16 such
                // call sites against 1 production producer — every one of them a test world,
                // and the fail-open survived the §7.3 flip precisely because nothing refused
                // it). Absence of the reader is not the fact "this Team is not governed by
                // the v3 ceiling" — that fact has exactly one honest witness, the reader's
                // own existential answer for a DECIDED pre-v3 binding, which is untouched
                // below and still the only answer allowed to skip this gate (A5-12). Absence
                // of the reader is a fact about the WIRING, and wiring cannot widen
                // authority. So the batch is classified here (the same pure classification
                // the port-present branch runs, byte-identical inputs) and a batch with a
                // rising region REFUSES with zero write.
                //
                // The code is `EFFECT_CONTEXT_UNAVAILABLE`, never
                // `AUTHORITY_CEILING_INSUFFICIENT`: A3-3's law is that an unread ceiling
                // wears a CONTEXT label, because the remedy is "wire/fix the ceiling", not
                // "ask a higher rung" — and because the A4-PR5 proposal catch below fires
                // only on the insufficient code, minting nothing from a ceiling nobody read
                // (ADR A1-7). It is RISE-scoped: a batch that removes authority still
                // commits (the inverted-incentive law `a4p7-ceiling-no-context-refusal` leg 4
                // pins for the sibling branch), and the classification's OWN refusal (an
                // undecidable subtree relation with no predicate injected) propagates as
                // itself — the lane cannot establish that it is not rising, which is the same
                // truth the gate below would have had to reach.
                const unassessedFactsRaw = await lane.staticLayers?.(mutation.teamSessionId, mutation.memberInstanceId);
                const unassessedFacts = unassessedFactsRaw === undefined ? undefined : parsePermissionStaticLayerFacts(unassessedFactsRaw);
                const unassessedRising = classifyPermissionRise({
                    latestRules: latest === undefined ? [] : latest.state.rules,
                    plannedRules: plan.rules,
                    mutationRules: mutation.rules,
                    // Same law as the port-present branch: the Leader's carrier is NOT a
                    // ceiling, so it is passed as the required-but-unread empty document.
                    envelope: parsePermissionMutationEnvelope({ rules: [] }),
                    staticFacts: unassessedFacts,
                    subtreeContains: lane.subtreeContains,
                }).rising;
                if (unassessedRising.length > 0) {
                    throw new PermissionMutationError(PERMISSION_MUTATION_ERROR_CODES.EFFECT_CONTEXT_UNAVAILABLE, `the mutation rises the EFFECTIVE effect at ${unassessedRising
                        .map((region) => region.regionText)
                        .join(', ')}, but this governance lane wired no authority-ceiling reader to consult: ` +
                        `an unread ceiling is never guessed and never treated as absent (zero write)`, {
                        problem: 'authority-ceiling-port-absent',
                        cause: 'no authorityCeiling port on the governance lane',
                        risingCount: unassessedRising.length,
                        risingRegions: unassessedRising.map((region) => region.regionText),
                    });
                }
            }
            if (lane.authorityCeiling !== undefined) {
                const ceilingContext = await lane.authorityCeiling(mutation.teamSessionId, mutation.memberInstanceId, actor);
                // `undefined` = no v3 ceiling context for this target (the reader is the
                // only place `schemaVersion === 3` is decided). NOT "the documents are
                // empty": an empty document is a decided zero-authority answer and reaches
                // the gate below as one. It is also the ONLY answer that may skip this gate,
                // and it is produced only by a DECIDED pre-v3 binding
                // (`src/plugin/permission-plane.ts`, the existential branch) — never by an
                // absent port, which is refused above.
                if (ceilingContext !== undefined) {
                    const ceilingFactsRaw = await lane.staticLayers?.(mutation.teamSessionId, mutation.memberInstanceId);
                    const ceilingFacts = ceilingFactsRaw === undefined ? undefined : parsePermissionStaticLayerFacts(ceilingFactsRaw);
                    const ceilingClassification = classifyPermissionRise({
                        latestRules: latest === undefined ? [] : latest.state.rules,
                        plannedRules: plan.rules,
                        mutationRules: mutation.rules,
                        // The Leader's carrier is NOT read here: it reaches this judgement as
                        // a BOUND DOCUMENT through `ceilingContext`, never through the
                        // classification input. The field is required by the (post-§7.5
                        // unread) input type, so the branch passes the honest declared zero.
                        envelope: parsePermissionMutationEnvelope({ rules: [] }),
                        staticFacts: ceilingFacts,
                        subtreeContains: lane.subtreeContains,
                    });
                    try {
                        authorizeCeilingBoundedPermissionRise(ceilingClassification.rising, (region) => authorityCeilingJudge(ceilingContext, region));
                    }
                    catch (error) {
                        // A4-PR5: on a fully-wired approval lane, a DECIDED-insufficient
                        // rise stops refusing into the void and becomes a durable
                        // proposal. Everything else — the unavailable-context and
                        // undecided refusals (PR2's mappings), every non-insufficient
                        // code, an unwired lane — propagates byte-identically.
                        if (!(error instanceof PermissionMutationError) ||
                            error.code !== PERMISSION_MUTATION_ERROR_CODES.AUTHORITY_CEILING_INSUFFICIENT ||
                            !approvalWired) {
                            throw error;
                        }
                        // The acting principal for the CASE is derived, never guessed:
                        // the Leader lane derives its own instance caller; an operator
                        // mutation must have arrived carrying its named principal, or
                        // this lane behaves exactly as if it were unwired (spec §24.5:
                        // authority is derived server-side; a nameless human cannot
                        // open a case).
                        const caller = actor === 'leader' ? { kind: 'instance', instanceId: LEADER_INSTANCE_ID } : args.approvalCaller;
                        if (caller === undefined)
                            throw error;
                        const ask = await buildApprovalAsk(mutation, latest, currentGeneration, plan.rules, actor);
                        if (ask === undefined)
                            throw error;
                        return await runApprovalAsk(ask, mutation, latest, currentGeneration, plan.rules, actor, caller);
                    }
                }
            }
            // 5. Commit ONE new FULL snapshot THROUGH the persistence-only port
            // (commit-before-ack; the derived snapshotId / chain terms are the
            // PR1 store's, never caller-supplied). A durable CAS conflict (the
            // cross-process case ADR §1 keeps out of the port) maps to the same
            // typed GENERATION_CONFLICT — the caller never sees a raw store error.
            // A4-PR5: the append moved into `appendPlannedSnapshot` — the SAME
            // function the approved-retry commit calls (one snapshot law, one
            // durable-conflict mapping, no second implementation to drift).
            const snapshot = await appendPlannedSnapshot(overlay, mutation, latest, plan.rules, currentGeneration, actor);
            return { changed: true, snapshot };
        });
    };
    /** The shared step-5 append, extracted so the approved-retry commit is
     *  the SAME code path (one snapshot, commit-before-ack, the durable CAS
     *  conflict mapped to the same typed GENERATION_CONFLICT). */
    const appendPlannedSnapshot = async (overlay, perm, base, plannedRules, generation, as) => {
        const nextGeneration = generation + 1;
        const input = {
            identity: {
                teamSessionId: perm.teamSessionId,
                memberInstanceId: perm.memberInstanceId,
            },
            state: { rules: plannedRules },
            metadata: {
                generation: nextGeneration,
                previousSnapshotId: base === undefined ? null : base.snapshotId,
            },
            provenance: {
                actor: as,
                mutationId: perm.mutationId,
                timestamp: deps.now(),
                reason: perm.reason,
            },
        };
        try {
            return await overlay.append(input);
        }
        catch (error) {
            const code = error instanceof Error ? error.code : undefined;
            if (code === STORAGE_RECORD_DUPLICATE) {
                throw new PermissionMutationError(PERMISSION_MUTATION_ERROR_CODES.GENERATION_CONFLICT, 'the durable overlay chain rejected the append (a concurrent writer occupied the generation)', { problem: 'durable-append-conflict', generation: nextGeneration });
            }
            throw error;
        }
    };
    return {
        setOverride,
        resetOverride,
        switchPolicyState,
        mutatePermission,
    };
}
/**
 * ONE POINT of a rising region, judged on both planes. `undefined` means BOTH
 * ceilings reach the risen effect AT THIS MATCHER; a verdict means "refuse, and
 * here is which plane failed".
 *
 * WHICH MATCHER IS PASSED IN is the whole subject (see the caller): the same
 * documents answer different questions at the cell and at the claimed width, and
 * neither answer substitutes for the other.
 */
function judgeCeilingPoint(context, region, matcher, subtreeContains) {
    const scope = { operationClass: region.operationClass, matcher };
    // BOTH planes, computed SEPARATELY and never fused, never min()'d
    // (ADR X7-R5, A1-4, A3-2): the expansion ceiling answers "may this
    // position COMMIT this effect here", the approval ceiling answers "may
    // it GRANT it". They have opposite no-match semantics on purpose, so one
    // lookup cannot stand in for the other.
    let approval;
    let expansion;
    try {
        approval = grantCeiling(context.initiatorAuthority, context.documents, scope, subtreeContains);
        expansion = expansionCeiling(context.initiatorAuthority, context.documents, scope, subtreeContains);
    }
    catch (error) {
        // An unreadable ceiling document is the ONE error this gate maps: it
        // refuses as CONTEXT and carries the inner code, because treating a
        // faulted read as "no ceiling" would WIDEN authority on a storage
        // fault. Anything else is a defect and propagates untouched.
        if (error instanceof AuthorityBindingError &&
            error.code === AUTHORITY_CEILING_ERROR_CODES.DOCUMENT_UNAVAILABLE) {
            return { status: 'unavailable', code: error.code };
        }
        throw error;
    }
    // WHICH RUNG COULD APPROVE THIS RISE — lane A's evaluator, used here as a
    // REFUSAL DETAIL ONLY. It is computed after the ceilings decided, at THE
    // REFUSING POINT (a width refusal that quoted the cell's rung would name an
    // authority that could not actually approve the claim being refused), and its
    // own refusal is caught on purpose: the evaluator answers the APPROVAL
    // question, and an unanswerable one (a `human-admin` beneficiary has no
    // rung above it, so no reviewer position exists) must never change a
    // ceiling decision nor turn a typed refusal into a crash.
    const requiredAuthorityDetail = () => {
        try {
            const evaluation = evaluateAuthorityCeiling({
                beneficiaryAuthority: context.beneficiaryAuthority,
                initiatorAuthority: context.initiatorAuthority,
                operationClass: region.operationClass,
                matcher,
                desiredEffect: region.risenEffect,
                documents: context.documents,
                ...(subtreeContains === undefined ? {} : { subtreeContains: subtreeContains }),
            });
            return { requiredAuthority: evaluation.requiredAuthority ?? null };
        }
        catch {
            return { requiredAuthority: null };
        }
    };
    for (const [plane, ceiling] of [
        ['expansion', expansion],
        ['approval', approval],
    ]) {
        if (ceiling.status === 'undetermined') {
            return { status: 'undetermined', plane, detail: { risenEffect: region.risenEffect } };
        }
        if (ceiling.status === 'no-authority') {
            return {
                status: 'insufficient',
                plane,
                ceiling: 'no-authority',
                detail: requiredAuthorityDetail(),
            };
        }
        if (PERMISSION_EFFECT_PRECEDENCE[ceiling.effect] <
            PERMISSION_EFFECT_PRECEDENCE[region.risenEffect]) {
            return {
                status: 'insufficient',
                plane,
                ceiling: ceiling.effect,
                detail: requiredAuthorityDetail(),
            };
        }
    }
    return undefined;
}
/**
 * THE DUAL-CEILING JUDGE (A4-PR2 lane C): for one rising region, are BOTH
 * authority ceilings at or above the risen effect? Exported because a ceiling law
 * that is only reachable through `mutatePermission` gets tested against a replica
 * of itself, and a replica passes while the real arithmetic is wrong (measured in
 * this PR's mutation proofs: reading `no-authority` as "unrestricted" in THIS
 * function went unnoticed by the first version of the suite).
 *
 * The two planes are computed SEPARATELY and never fused, never min()'d (ADR
 * X7-R5, A1-4, A3-2): the expansion ceiling answers "may this position COMMIT this
 * effect here", the approval ceiling answers "may it GRANT it", and they have
 * opposite no-match semantics on purpose — so one lookup cannot stand in for the
 * other.
 *
 * THE SET OF POINTS ASKED (A4-PR7 §7.5 prerequisite 1): the rise is judged at EVERY
 * matcher it claims — the closed CELL (`region.region`, where the effect actually
 * rose) AND the whole WIDTH of the mutation rule that produced it
 * (`region.mutationMatcher`) — and both ceilings must reach the risen effect at
 * every one of them. The list itself is `permissionRiseClaimedPoints`, shared with
 * the approval-rung pricing in `buildApprovalAsk` for exactly the reason below: the
 * hole is the algebra, and an algebra with two owners drifts.
 *
 * IT IS A SET, NOT A SWAP, AND THAT IS THE POINT. Substituting the wide matcher for
 * the cell would be one line and would LOOSEN the ceiling: a wider question is
 * answered by FEWER rules, so a document that caps the cell (`exact F → ask`) while
 * granting the subtree (`subtree S → allow`) would reach `allow` at the width and no
 * longer at the cell. Measured: asking the width alone commits exactly that rise,
 * which is the widening a deletion-cleanup may never perform. The meet over the
 * candidate set is therefore never wider than either individual evaluation — the same
 * conservative shape the shell-class candidate set uses (plan §7.2 Ruling 4). The
 * cell is asked FIRST, so every refusal this gate issued before this change keeps its
 * plane, its ceiling value and its rung byte-identically; the width can only ever add
 * a refusal.
 *
 * WHY THE WIDTH BELONGS HERE AT ALL: `leaderEnvelopeCoverage` — Alpha.3's
 * whole-matcher coverage law, judged inside `authorizeLeaderPermissionMutation` —
 * used to be the only owner of that width, and A4-PR7 §7.5 DELETED it. The
 * deletion shipped only after the prerequisite law above could say NO on the same
 * rise and after the §7.5 mutation re-measurement confirmed nothing newly commits
 * (`dev/agent-workflow/evidence/a4-pr7/7-5-delete/FINDINGS.md`; the gating
 * prerequisite record is `dev/agent-workflow/evidence/a4-pr7/7-3-prereq/FINDINGS.md`).
 * Pinned by `test/a4p7-carrier-width-under-ceiling.test.ts` (legs 1-2 = the width
 * refusal, now owned by THIS law; legs 3-5 = the meet's shape, leg 5 = the
 * direction a swap gets wrong).
 */
export function createPermissionAuthorityCeilingJudge(deps) {
    const subtreeContains = deps.subtreeContains;
    return (context, region) => {
        // The closed-region partition is a SET COVER, not a disjoint partition: a cell
        // is usually produced by the ONE mutation rule whose matcher contains it, so
        // `mutationMatcher` equals `region` in the common case and the dedupe inside
        // `permissionRiseClaimedPoints` makes that case ask exactly one question —
        // byte-identical arithmetic to before this change, at the cost of one
        // comparison. The point set is owned THERE, because the approval rung is
        // priced over the same points and the two must not be able to drift.
        for (const matcher of permissionRiseClaimedPoints(region)) {
            const verdict = judgeCeilingPoint(context, region, matcher, subtreeContains);
            if (verdict !== undefined)
                return verdict;
        }
        return { status: 'sufficient' };
    };
}
//# sourceMappingURL=service.js.map