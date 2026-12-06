/**
 * ActivationProvider — the SOLE entry point for every new MemberInstance
 * creation (Architecture invariant 26) and the full admission/provisioning
 * order (DevPlan 19.2): resolve TeamSession → resolve immutable Blueprint →
 * resolve template → caller authority → admission → compatibility → quota →
 * policy → overlay bounds → workspace+context fields → allocate instanceId
 * (INSIDE the stable operation identity, per the journal protocol) → journal
 * prepare → create child Agent+Session → bind TeamDomain → commit
 * MemberInstance → publish projection.
 *
 * Human, leader-explicit, and leader-delegate requests all funnel through the
 * same provider; there is no separate per-source creation path.
 *
 * Crash model (Architecture §18, DevPlan §17.3): the provider's admission is
 * ONCE per logical activation. The stable operation identity
 * `(rootSessionId, source, requestToken) → (instanceId, operationId,
 * idempotencyKey)` makes retries converge:
 *   - no durable operation row  → the full admission+provisioning order runs
 *   - PREPARED operation        → roll-forward through the provisioning
 *     coordinator (idempotent effects, no re-admission)
 *   - COMMITTED operation       → durable result is replayed (idempotent no-op
 *     at the journal; binder + projection re-applied, `replayed: true`)
 *   - FAILED operation          → ABANDONED (the journal protocol never
 *     roll-forwards a FAILED row): the provider fails loudly with
 *     OPERATION_FAILED; a retry must use a new logical operation (new
 *     requestToken).
 *
 * Admit-once consequence: quota and policy re-checks run ONLY on the new
 * path. A retry of an already-admitted activation never re-runs admission —
 * the durable admitted content (the journal intent payload) is authoritative.
 *
 * `activate(request)` and `recoverActivation(request)` share one entry:
 * `recoverActivation` documents the intent (recover a crashed/abandoned
 * activation) but executes the same converge-or-create order, so a recovery
 * request whose token has no durable operation row simply performs the fresh
 * activation.
 *
 * The `now` port is reserved for future projection timestamping; the v1
 * provider does not consume it (durable timestamps come from the TeamDomain
 * records themselves).
 */
import { LEADER_INSTANCE_ID, parseInstanceId, parseRootSessionId, parseTemplateId, } from '../../contracts/src/index.js';
import { DEFAULT_CONTEXT_POLICY, isContextPolicy, resolveDelegationTarget, resolveEffectiveWorkspace, } from '../../domain/member/src/index.js';
import { evaluateCompatibility, } from '../../domain/compatibility/src/index.js';
import { classifyScope, } from '../requirements/evaluator.js';
import { projectVerdicts, scopeRequirementInputsOf, } from '../requirements/scope-requirements.js';
import { classifyScopeReadiness, } from '../requirement-facts/index.js';
import { createProvisioningCoordinator, } from '../../storage/provisioning/index.js';
import { OPERATION_PHASES, isTeamDomainError, } from '../../storage/schema/index.js';
import { TeamAgentBinder, createTeamDomainReadHandle, } from '../agent-setup/binder/index.js';
import { createCompatibilityAuthority } from '../compatibility/index.js';
import { PERMANENT_ACTIVATION_CAUSE_CODES, createActivationChildAdapter, } from './adapter.js';
import { allocateCheckedInstanceId, admitSource, checkCallerAuthority, checkQuota, computeOverlayBounds, countTeamQuota, resolveActivationPolicy, resolveBoundBlueprint, resolveCreationFields, resolveTeamSession, resolveTemplate, } from './checks.js';
import { initialMcpGrantOf, staticCapabilitiesOf } from '../../domain/policy/src/index.js';
import { initialTemplateModelGrantOf } from '../agent-setup/model/index.js';
import { ACTIVATION_ERROR_CODES, ActivationError, isActivationError } from './errors.js';
import { activationOperationIdentity } from './identity.js';
import { ACTIVATION_SOURCES, ACTIVATION_SOURCE_VALUES, } from './types.js';
/**
 * Create an ActivationProvider over the given ports.
 *
 * The provider is bound to the given `teamDomain` instance for its lifetime:
 * after a domain restart the caller rebuilds the provider with the reopened
 * domain (the per-team coordinator cache references the domain).
 *
 * All durable writes for one team are serialized behind a per-team promise
 * chain so that concurrent activations of the same team see each other's
 * in-flight reservations in the quota and instance-id collision checks.
 */
export function createActivationProvider(ports) {
    const repositories = ports.teamDomain.repositories;
    /** Lazily created, one coordinator per (domain, root). */
    const coordinators = new Map();
    /** Per-team promise chain (the activation lock). */
    const teamLocks = new Map();
    /**
     * Per-team promise chain for the step-6 compatibility consultation.
     *
     * WHY THIS CHAIN WAS ADDED, AND WHAT IT IS FOR NOW (added by A4-PR7
     * p6t1-flake; the defect it worked around was then FIXED AT THE SEAM by A4-PR7
     * `compat-atomic`; captures and measurements:
     * `dev/agent-workflow/evidence/a4-pr7/p6t1-flake/FINDINGS.md` and
     * `dev/agent-workflow/evidence/a4-pr7/compat-atomic/FINDINGS.md`).
     * The module block above promises: "All durable writes for one team are
     * serialized behind a per-team promise chain." Step 6 did not honour it, and
     * `authority.evaluate()` is not a read: when the durable compatibility
     * generation was MISSING or STALE it re-probed INLINE
     * (`compatibility/authority.ts` step 3) and that re-probe WROTE —
     * `compatibility/probe.ts:replaceState()` was `compatibility.delete()` then
     * `compatibility.put()` then `teamSessions.advanceGeneration()`, serialized
     * only by the PROBER's own chain, while this provider builds a fresh authority
     * (hence a fresh prober) on every `activate()`. N parallel activations of one
     * cold team therefore all deleted, then all put: the first put won and every
     * later put hit `putRecord`, whose rule is "identical stored bytes are a
     * no-op, different bytes are `RECORD_DUPLICATE`". The record's only
     * time-varying field is `computedAt`, a millisecond-resolution wall-clock
     * stamp, so whether the lost write was visible AT ALL came down to two probes
     * landing in the same millisecond — measured at 4 reds in 20 solo runs of
     * `p6t1-parallel.test.ts`, and 100% once the stamps are forced distinct. The
     * loser rejected `RECORD_DUPLICATE`, the chain reported `reprobe-failed`, and
     * step 6 fail-closed an admission that had nothing wrong with it.
     *
     * THAT IS NO LONGER THE SHAPE OF THE WRITE. One state transition is now ONE
     * generation-checked write (`CompatibilityRepository.replaceIfGeneration`,
     * whose comparison runs inside the domain write chain) and no probe deletes:
     * a loser is REPORTED instead of silently overwriting, and step 3 CONVERGES on
     * the winner's row when that row already carries the live fingerprint. The
     * false refusal is closed at the seam, so every caller gets it — this
     * provider, `admission/gate.ts`, `admission/requirement-gate.ts`, the memoized
     * root authority — instead of one caller per hotfix.
     *
     * THE CHAIN STAYS, for a scheduling reason rather than a durability one:
     * without it, N concurrent activations of one cold team still run N probes and
     * N-1 of them do durable work they then discard by converging. Serializing
     * step 6 per team means the first activation establishes the generation and
     * the others OBSERVE it fresh — the reading step 3 was written to perform — at
     * one probe per team instead of N. It is SEPARATE from `teamLocks` because the
     * consultation is awaited strictly BEFORE the activation lock is acquired (the
     * pre-reservation abort region is documented as split at that acquisition);
     * routing it through `teamLocks` would make every activation queue behind its
     * own unfinished tail and self-deadlock. No status, typed code, verdict or law
     * changes here.
     */
    const compatibilityLocks = new Map();
    function getCoordinator(rootSessionId) {
        let coordinator = coordinators.get(rootSessionId);
        if (coordinator === undefined) {
            coordinator = createProvisioningCoordinator({
                domain: ports.teamDomain,
                rootSessionId,
                adapter: createActivationChildAdapter(ports.childSessionFactory, ports.sessionDurability),
            });
            coordinators.set(rootSessionId, coordinator);
        }
        return coordinator;
    }
    function withTeamLock(rootSessionId, work) {
        const previous = teamLocks.get(rootSessionId) ?? Promise.resolve(undefined);
        const run = previous.then(work);
        const tail = run.then(() => undefined, () => undefined);
        teamLocks.set(rootSessionId, tail);
        return run;
    }
    /**
     * Serialize one team's step-6 compatibility consultation (see the
     * `compatibilityLocks` declaration for why this is its own chain).
     */
    function withCompatibilityLock(rootSessionId, work) {
        const previous = compatibilityLocks.get(rootSessionId) ?? Promise.resolve(undefined);
        const run = previous.then(work);
        const tail = run.then(() => undefined, () => undefined);
        compatibilityLocks.set(rootSessionId, tail);
        return run;
    }
    /**
     * Step 0: closed-grammar validation of the request.
     * Every malformed shape fails with REQUEST_MALFORMED before any
     * repository access.
     */
    function validateRequest(request) {
        const fail = (reason) => {
            throw new ActivationError(ACTIVATION_ERROR_CODES.REQUEST_MALFORMED, `activation: malformed request: ${reason}`, {});
        };
        if (typeof request.rootSessionId !== 'string' || request.rootSessionId.length === 0) {
            fail('rootSessionId must be a non-empty string');
        }
        try {
            parseRootSessionId(request.rootSessionId);
        }
        catch (error) {
            fail(`rootSessionId is not a valid session id: ${String(error)}`);
        }
        if (typeof request.source !== 'string' || !ACTIVATION_SOURCE_VALUES.includes(request.source)) {
            fail('source is outside the closed activation source vocabulary');
        }
        if (typeof request.label !== 'string' || request.label.length === 0) {
            fail('label must be a non-empty string');
        }
        if (typeof request.requestToken !== 'string' || request.requestToken.length === 0) {
            fail('requestToken must be a non-empty string');
        }
        if (request.groupId !== undefined && (typeof request.groupId !== 'string' || request.groupId.length === 0)) {
            fail('groupId must be a non-empty string when present');
        }
        if (request.workspace !== undefined && (typeof request.workspace !== 'string' || request.workspace.length === 0)) {
            fail('workspace must be a non-empty string when present');
        }
        if (request.callerId !== undefined && (typeof request.callerId !== 'string' || request.callerId.length === 0)) {
            fail('callerId must be a non-empty string when present');
        }
        const hasTemplate = request.templateId !== undefined;
        const hasDelegation = request.delegation !== undefined;
        if (request.source === ACTIVATION_SOURCES.LEADER_DELEGATE) {
            if (!hasDelegation)
                fail('leader-delegate requires delegation addressing');
            if (hasTemplate)
                fail('leader-delegate must not carry a top-level templateId (the template is the delegation address)');
            const delegation = request.delegation;
            const hasExplicit = delegation.explicitInstanceId !== undefined;
            const hasDelegatedTemplate = delegation.templateId !== undefined;
            if (hasExplicit === hasDelegatedTemplate) {
                fail('delegation addressing must be EITHER explicitInstanceId OR templateId (exactly one)');
            }
            if (hasExplicit) {
                try {
                    parseInstanceId(String(delegation.explicitInstanceId));
                }
                catch (error) {
                    fail(`delegation.explicitInstanceId is not a valid instance id: ${String(error)}`);
                }
            }
            if (hasDelegatedTemplate) {
                try {
                    parseTemplateId(String(delegation.templateId));
                }
                catch (error) {
                    fail(`delegation.templateId is not a valid template id: ${String(error)}`);
                }
            }
        }
        else {
            if (!hasTemplate)
                fail('explicit activations require a top-level templateId');
            if (hasDelegation)
                fail('explicit activations must not carry delegation addressing');
            try {
                parseTemplateId(String(request.templateId));
            }
            catch (error) {
                fail(`templateId is not a valid template id: ${String(error)}`);
            }
        }
    }
    /**
     * The template a request ADDRESSES (the loud conflict check on re-drive):
     * leader-explicit / human-ui carry it at the top level; a template-level
     * delegation carries it in the delegation; an explicit-instance delegation
     * carries no template address (the identity IS the instance).
     */
    function requestedTemplateAddress(request) {
        if (request.source === ACTIVATION_SOURCES.LEADER_DELEGATE && request.delegation !== undefined) {
            const templateId = request.delegation.templateId;
            return templateId === undefined ? undefined : String(templateId);
        }
        return request.templateId === undefined ? undefined : String(request.templateId);
    }
    /** Template context policy, guarded (invariant 29). */
    function templateContextPolicy(template) {
        const policy = template.contextPolicy ?? DEFAULT_CONTEXT_POLICY;
        if (!isContextPolicy(policy)) {
            throw new ActivationError(ACTIVATION_ERROR_CODES.TEMPLATE_CONTEXT_POLICY_UNKNOWN, `activation: template '${String(template.templateId)}' carries an unknown contextPolicy '${String(policy)}'`, { templateId: String(template.templateId), contextPolicy: String(policy) });
        }
        return policy;
    }
    /**
     * The template for an explicit-instance delegation address. The member must
     * already exist — an explicit address never creates (invariant 18: the
     * identity is addressed, not allocated here).
     */
    function templateForAddressedMember(blueprint, rootSessionId, instanceId) {
        const member = repositories.memberInstances.get(rootSessionId, instanceId);
        if (member === undefined) {
            throw new ActivationError(ACTIVATION_ERROR_CODES.DELEGATION_TARGET_UNRESOLVED, `activation: the addressed member '${instanceId}' does not exist in team '${rootSessionId}'`, { rootSessionId, instanceId, code: 'MEMBER_NOT_FOUND' });
        }
        return resolveTemplate(blueprint, String(member.templateId));
    }
    /** Map domain delegation-resolution failures to the provider vocabulary. */
    function mapDelegationTargetError(error, rootSessionId) {
        if (isActivationError(error))
            throw error;
        const record = (error ?? {});
        const code = typeof record.code === 'string' ? record.code : 'UNCLASSIFIED';
        throw new ActivationError(ACTIVATION_ERROR_CODES.DELEGATION_TARGET_UNRESOLVED, `activation: the delegation target cannot be resolved: ${error instanceof Error ? error.message : String(error)}`, { rootSessionId, code });
    }
    /**
     * Post-commit binder install (the work gate, in the surface layer).
     * Runs AFTER the terminal commit: the binder needs the team-member binding
     * and member record that the coordinator created. A post-commit bind that
     * resolves no team-member target is a provisioning defect (the durable
     * binding MUST exist after the terminal commit) and fails loudly.
     */
    function bindPostCommit(childSessionId) {
        const binder = new TeamAgentBinder({
            surface: ports.surface,
            teamDomain: createTeamDomainReadHandle(repositories),
            ...(ports.slots !== undefined ? { slots: ports.slots } : {}),
            ...(ports.admissionGuard !== undefined ? { admissionGuard: ports.admissionGuard } : {}),
        });
        let bind;
        try {
            bind = binder.bindFreshMember(childSessionId);
        }
        catch (error) {
            if (isActivationError(error))
                throw error;
            throw new ActivationError(ACTIVATION_ERROR_CODES.BINDER_FAILED, `activation: post-commit binder install failed for child session '${childSessionId}': ${error instanceof Error ? error.message : String(error)}`, { childSessionId });
        }
        if (!bind.bound) {
            throw new ActivationError(ACTIVATION_ERROR_CODES.BINDER_FAILED, `activation: post-commit bind resolved no team-member target for child session '${childSessionId}' (the durable binding must exist after the terminal commit — provisioning defect)`, { childSessionId, noopReason: bind.noopReason ?? null });
        }
        return bind;
    }
    /**
     * Step 16: projection publication. Non-fatal by design (the durable state
     * is already terminal); a missing publisher records `published: false` and
     * a throwing publisher records the error.
     */
    function publishProjection(event) {
        const publisher = ports.projectionPublisher;
        if (publisher === undefined)
            return { published: false };
        try {
            publisher(event);
        }
        catch (error) {
            return { published: false, error: error instanceof Error ? error.message : String(error) };
        }
        return { published: true };
    }
    /**
     * Shared post-commit tail: binder (work gate) + projection + the
     * `activated` result shape.
     */
    function activatedResult(request, member, identity, childSessionId, replayed, contextPolicy, workspace, compatibilityStatus, policyStateId, ledgerSequence) {
        const bind = bindPostCommit(childSessionId);
        const admission = {
            admitted: bind.admitted ?? false,
            ...(bind.admissionCode !== undefined ? { code: bind.admissionCode } : {}),
        };
        const projectionEvent = {
            source: request.source,
            rootSessionId: String(member.rootSessionId),
            templateId: String(member.templateId),
            instanceId: String(member.instanceId),
            childSessionId,
            operationId: identity.operationId,
            ...(ledgerSequence !== undefined ? { ledgerSequence } : {}),
            replayed,
            admitted: admission.admitted,
            ...(admission.code !== undefined ? { admissionCode: admission.code } : {}),
            contextPolicy,
            ...(workspace !== undefined ? { workspace } : {}),
            createdAt: member.createdAt,
        };
        const projection = publishProjection(projectionEvent);
        return {
            kind: 'activated',
            source: request.source,
            requestToken: request.requestToken,
            templateId: String(member.templateId),
            member,
            instanceId: String(member.instanceId),
            childSessionId,
            operationId: identity.operationId,
            ...(ledgerSequence !== undefined ? { ledgerSequence } : {}),
            replayed,
            contextPolicy,
            ...(workspace !== undefined ? { workspace } : {}),
            ...(compatibilityStatus !== undefined ? { compatibilityStatus } : {}),
            ...(policyStateId !== undefined ? { policyStateId } : {}),
            // pre-alpha3 PR-E (plan §E.9): the reviewed recovery marker (the
            // durable provenance that this member was started for recovery).
            ...(request.recovery !== undefined
                ? {
                    recovery: {
                        scopeKeys: [...request.recovery.scopeKeys],
                        unavailableSubjects: [...request.recovery.unavailableSubjects],
                    },
                }
                : {}),
            admission,
            projection,
            createdAt: member.createdAt,
        };
    }
    /**
     * The read-only `continued` result for a delegation that resolved to an
     * existing work-accepting member (invariant 24: follow-up keeps the same
     * child Session). No lock, no writes, no projection.
     */
    function continuedResult(request, rootSessionId, member, blueprint) {
        const template = resolveTemplate(blueprint, String(member.templateId));
        const contextPolicy = templateContextPolicy(template);
        const teamSession = repositories.teamSessions.get(rootSessionId);
        if (teamSession === undefined) {
            throw new ActivationError(ACTIVATION_ERROR_CODES.TEAM_SESSION_NOT_FOUND, `activation: team session '${rootSessionId}' vanished after the delegation resolved (durable state anomaly)`, { rootSessionId });
        }
        const workspace = resolveEffectiveWorkspace(member, teamSession);
        return {
            kind: 'continued',
            source: request.source,
            requestToken: request.requestToken,
            templateId: String(member.templateId),
            instanceId: String(member.instanceId),
            member,
            childSessionId: String(member.childSessionId),
            contextPolicy,
            ...(workspace !== undefined ? { workspace } : {}),
            createdAt: member.createdAt,
        };
    }
    /**
     * Re-drive an already-admitted durable operation (admit-once). Runs under
     * the team lock. The provision request is RECONSTRUCTED FROM THE DURABLE
     * INTENT PAYLOAD — the admitted content is authoritative. The only loud
     * conflict: the replay addresses a DIFFERENT template than the admitted one
     * (invariant 19: label/groupId/workspace drift on token replay is benign
     * convergence — the identity is `(rootSessionId, instanceId)`, not the
     * descriptive fields).
     */
    async function reDriveActivation(request, rootSessionId, blueprint, identity, existingOp) {
        if (existingOp.phase === OPERATION_PHASES.FAILED) {
            throw new ActivationError(ACTIVATION_ERROR_CODES.OPERATION_FAILED, `activation: the durable operation '${identity.operationId}' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken`, {
                operationId: identity.operationId,
                failureDiagnostic: existingOp.failureDiagnostic ?? null,
            });
        }
        const replayed = existingOp.phase === OPERATION_PHASES.COMMITTED;
        return withTeamLock(rootSessionId, async () => {
            const payload = existingOp.intent.payload;
            const templateId = String(payload['templateId']);
            const requestedTemplate = requestedTemplateAddress(request);
            if (requestedTemplate !== undefined && requestedTemplate !== templateId) {
                throw new ActivationError(ACTIVATION_ERROR_CODES.IDEMPOTENCY_CONFLICT, `activation: request token '${request.requestToken}' was already admitted for template '${templateId}' but this replay addresses '${requestedTemplate}' (the stable operation identity forbids re-admission under a different template)`, {
                    operationId: identity.operationId,
                    storedTemplateId: templateId,
                    requestedTemplateId: requestedTemplate,
                });
            }
            const coordinator = getCoordinator(rootSessionId);
            const provisionRequest = {
                instanceId: String(payload['instanceId']),
                templateId,
                label: String(payload['label']),
                ...(payload['groupId'] !== undefined ? { groupId: String(payload['groupId']) } : {}),
                ...(payload['workspace'] !== undefined ? { workspace: String(payload['workspace']) } : {}),
                allocationToken: request.requestToken,
            };
            // Roll-forward through the provisioning coordinator: idempotent effects,
            // self-ensuring stages, terminal convergence to COMMITTED.
            //
            // R844: a PREPARED row left by a crash after allocate (or by an
            // activation that hit a permanent step-13 refusal BEFORE this fix)
            // is only reachable on THIS path, so the same permanent-refusal
            // settlement applies here. Scope stays the SAME: only the re-drive
            // call; the convergence assertion below is not an external effect
            // and must never settle the row.
            let committed;
            try {
                committed = await coordinator.recover(provisionRequest);
            }
            catch (error) {
                throw await settlePermanentStep13Refusal(error, coordinator, identity.operationId, provisionRequest.instanceId);
            }
            if (committed.committed !== true || committed.childSessionId === undefined) {
                throw new ActivationError(ACTIVATION_ERROR_CODES.OPERATION_FAILED, `activation: the re-drive of operation '${identity.operationId}' did not converge to COMMITTED (durable state anomaly)`, { operationId: identity.operationId, stage: committed.stage });
            }
            const childSessionId = String(committed.childSessionId);
            const template = resolveTemplate(blueprint, templateId);
            const contextPolicy = templateContextPolicy(template);
            const workspace = payload['workspace'] !== undefined ? String(payload['workspace']) : undefined;
            return activatedResult(request, committed.member, identity, childSessionId, replayed, contextPolicy, workspace, undefined, undefined, committed.ledgerSequence);
        });
    }
    /**
     * The full admission + provisioning order (DevPlan 19.2) for a NEW
     * activation, plus the admit-once convergence for an already-durable
     * operation.
     */
    async function activate(request) {
        // step 0: closed grammar
        validateRequest(request);
        // step 1: resolve the durable TeamSession
        const teamSession = resolveTeamSession(repositories, request.rootSessionId);
        const rootSessionId = String(teamSession.rootSessionId);
        // step 2: resolve the bound immutable Blueprint (content-hash checked)
        const resolvedBlueprint = resolveBoundBlueprint(ports.blueprintCatalog, teamSession);
        const blueprint = resolvedBlueprint.blueprint;
        // Admit-once (the convergence rule): the stable operation identity
        // (Architecture §18.2) is derived from (rootSessionId, source,
        // requestToken) BEFORE any per-source resolution. An EXISTING durable
        // operation for this logical activation converges immediately —
        // PREPARED/COMMITTED re-drive (roll-forward: no re-admission, no
        // re-quota, no re-compatibility); FAILED fails loudly. A retry never
        // re-runs admission: the durable admitted content is authoritative.
        // This also covers the delegate crash window where the member record
        // exists but the terminal commit was not yet driven: the admitted
        // operation is re-driven to COMMITTED instead of being shadowed by the
        // delegation mapping's 'continue' resolution.
        const identity = activationOperationIdentity(rootSessionId, request.source, request.requestToken);
        const existingOp = repositories.operations.get(identity.operationId);
        if (existingOp !== undefined) {
            return await reDriveActivation(request, rootSessionId, blueprint, identity, existingOp);
        }
        // steps 3-5 (+ delegation target resolution): the create address
        let createTemplateId;
        if (request.source === ACTIVATION_SOURCES.LEADER_DELEGATE) {
            const delegation = request.delegation;
            if (delegation.explicitInstanceId !== undefined) {
                // Explicit address: template read from the addressed member; the
                // delegation target resolution below then ALWAYS continues.
                createTemplateId = String(templateForAddressedMember(blueprint, rootSessionId, String(delegation.explicitInstanceId)).templateId);
            }
            else {
                createTemplateId = String(delegation.templateId);
            }
        }
        else {
            createTemplateId = String(request.templateId);
        }
        const template = resolveTemplate(blueprint, createTemplateId);
        // step 4: caller authority
        checkCallerAuthority(request.source, request.callerId);
        // step 5: source admission (closed vocabulary)
        admitSource(request.source);
        // Delegation target resolution (read-only; 'continue' short-circuits).
        if (request.source === ACTIVATION_SOURCES.LEADER_DELEGATE) {
            const delegation = request.delegation;
            const members = repositories.memberInstances.list(rootSessionId);
            const contextPolicy = templateContextPolicy(template);
            let target;
            try {
                target = resolveDelegationTarget(parseRootSessionId(rootSessionId), contextPolicy, {
                    ...(delegation.explicitInstanceId !== undefined
                        ? { explicitInstanceId: parseInstanceId(String(delegation.explicitInstanceId)) }
                        : {}),
                    ...(delegation.templateId !== undefined
                        ? { templateId: parseTemplateId(String(delegation.templateId)) }
                        : {}),
                }, members);
            }
            catch (error) {
                throw mapDelegationTargetError(error, rootSessionId);
            }
            if (target.kind === 'continue') {
                const member = repositories.memberInstances.get(rootSessionId, String(target.instanceId));
                if (member === undefined) {
                    throw new ActivationError(ACTIVATION_ERROR_CODES.DELEGATION_TARGET_UNRESOLVED, `activation: the resolved member '${String(target.instanceId)}' vanished before the continue read (durable state anomaly)`, { rootSessionId, instanceId: String(target.instanceId) });
                }
                return continuedResult(request, rootSessionId, member, blueprint);
            }
            // 'create' (fresh_per_delegation / no_active_instance) falls through to
            // the full provisioning order below.
        }
        // step 6: requirements (the new-work admission gate, invariant 50).
        // pre-alpha3 PR-E (plan §E.4/§E.9): the SINGLE compatibility authority
        // chain is unchanged (fresh facts -> fingerprint -> freshness -> durable
        // state -> ACK validity -> exactly ONE evaluation), but the DECISION
        // semantics are the requirement/recovery model:
        //   - a REQUIRED (FATAL) requirement down = a BLOCKED scope — admission
        //     is BLOCKED, UNLESS `request.recovery` covers the blocked scope
        //     (the human-reviewed recovery dispatch, plan §E.9 — a member under
        //     a blocked scope may be STARTED for recovery on the reduced
        //     original authority; the downed capability is simply unavailable);
        //   - an OPTIONAL (WARNING) requirement down = a DEGRADED scope —
        //     admission PROCEEDS (auto-degraded; the old
        //     COMPATIBILITY_BLOCKED_WARNING throw is gone — the PR-E product
        //     semantics switch; the durable consent records the human's
        //     acknowledgement but is not a precondition).
        // A chain failure still fails closed (invariant 50). `request.
        // acknowledgements` travel as transient admission input for THIS
        // attempt only (never persisted; durable acks are written by the
        // authority's `acknowledge`).
        // D-1 + D-3 (2026-09-30) — the step-6 TEAM-scope feed source, in
        // precedence order:
        //   1. the D-3 FULL resolution (the atomic facts + 3-state-observations
        //      pair of ONE `resolveFacts` call) — the capturing thunk keeps the
        //      pair atomic across the authority's inline re-probe re-reads
        //      (the observations always accompany the facts the verdict was
        //      computed from);
        //   2. the D-1 per-TARGET-blueprint facts thunk (the PF-1 seam — no
        //      observations, hence no PENDING rule);
        //   3. the legacy no-argument boot-scoped thunk (byte-identical
        //      fallback — factory / single-blueprint worlds; deviations (b)/(c)).
        let teamRead;
        const teamFactsForAuthority = ports.environmentFactsReadForBlueprint !== undefined
            ? () => ports.environmentFactsReadForBlueprint(blueprint).then((resolution) => {
                teamRead = resolution;
                return resolution.environmentFacts;
            })
            : ports.environmentFactsForBlueprint !== undefined
                ? () => ports.environmentFactsForBlueprint(blueprint)
                : ports.environmentFacts;
        const authority = createCompatibilityAuthority({
            repositories,
            rootSessionId,
            blueprint,
            environmentFacts: teamFactsForAuthority,
            ...(ports.now !== undefined ? { now: ports.now } : {}),
        });
        // fix-control-authz C (the residual pre-reservation boundary) — the
        // settlement for an abort that landed at a preflight await BEFORE
        // the journal reservation (step 12, the first durable write):
        // persist the durable close (the lock-free callback — the caller
        // holds the control lock under the effect-admission unit; a
        // missing callback = no request to close) and reject typed with
        // ZERO provisioning. A close persist fault (the typed
        // DURABLE_WRITE_FAILED) propagates unchanged — fail-closed.
        async function settleAbortBeforeReservation() {
            await request.persistAbandonClose?.();
            throw new ActivationError(ACTIVATION_ERROR_CODES.REQUEST_ABORTED, `activation: the invocation aborted before the durable reservation (requestToken='${request.requestToken}') — zero provisioning (no journal reservation, no child session, no member row)`, {
                rootSessionId,
                requestToken: request.requestToken,
                stage: 'pre-reservation',
            });
        }
        // fix-control-authz C (residual-3, the pre-reservation REJECT region)
        // — the SINGLE convergence for the whole pre-reservation region.
        // Region boundaries (the frozen site list):
        //   START = the first preflight await (the compatibility-authority
        //   evaluate, just below);
        //   END   = strictly BEFORE the journal reservation (step 12 —
        //   `coordinator.allocate`, the first durable write): the allocation
        //   and every later provisioning step are EXCLUDED — an abort
        //   landing after the reservation is the legitimate late close
        //   (no retroactive undo).
        // The region is split by the provider-lock acquisition (steps 7-15
        // run under the provider's own team lock), so the ONE convergence
        // rule is applied at the two legs:
        //   leg 1 (pre-lock): the authority await (the `chainOk` fault
        //   included — check point 1 fires BEFORE the chainOk handling, so
        //   an aborted signal converges there and a non-aborted chainOk
        //   fault keeps its original rethrow), the v2 target-template scope
        //   feed awaits (the REJECT case check point 2 does not cover), and
        //   the synchronous verdict classification/throws in between;
        //   leg 2 (the lock body): the provider-lock acquisition (check
        //   point 3 — the FULFILLMENT case), the step-8 legacy
        //   external-policy-facts await + validation (the REJECT case check
        //   point 4 does not cover), and the step 7/9-11 synchronous steps
        //   and throws (quota / overlay bounds / fields / instance-id
        //   conflict).
        // ANY reject or validation throw inside a leg converges to the same
        // settle when the signal is ALREADY ABORTED (the durable close + the
        // typed zero-provisioning abort — the check points alone cover only
        // the FULFILLMENT case; a reject of the await itself was the
        // residual defect); a non-aborted reject keeps its normal failure
        // path (the leg rethrows unchanged — byte-identical).
        // `settleInFlight` (set synchronously before EVERY settle — the
        // four check points + both legs) keeps a settle's own rejection
        // (the typed abort after a successful close, or a close persist
        // fault) from being re-converged by the leg's catch. `preReservationDone`
        // (set at the reservation boundary, immediately before the
        // allocation) ends the region: a rejection from the allocation on
        // keeps its normal failure path (the durable operation stands). A
        // close persist fault (the typed DURABLE_WRITE_FAILED from the
        // lock-free callback) ESCAPES AS-IS through the settling leg (no
        // retry, no reclassification — the one-shot close-failure contract;
        // the router's D2 gate carries the matching `closeFaultObserved`
        // half of the contract).
        let settleInFlight = false;
        let preReservationDone = false;
        const settlePreReservationIfAborted = async (error) => {
            if (!settleInFlight &&
                !preReservationDone &&
                request.signal !== undefined &&
                request.signal.aborted === true) {
                settleInFlight = true;
                return await settleAbortBeforeReservation();
            }
            throw error;
        };
        let compatibilityStatus;
        try {
            // Step 6 runs on its own per-team chain: the consultation may durably
            // re-probe the compatibility generation, and two concurrent activations
            // of one team must not interleave that read-modify-write (see the
            // `compatibilityLocks` declaration). Scheduling only — the consultation,
            // its fail-closed mapping and every typed code below are unchanged.
            const admission = await withCompatibilityLock(rootSessionId, () => authority.evaluate({
                ...(request.acknowledgements !== undefined
                    ? { acknowledgements: request.acknowledgements }
                    : {}),
            }));
            // Boundary check point 1: after the compatibility-authority await
            // (step 6).
            if (request.signal !== undefined && request.signal.aborted === true) {
                settleInFlight = true;
                throw await settleAbortBeforeReservation();
            }
            if (!admission.chainOk) {
                // fail-closed: the chain itself failed (invariant 50). A
                // facts-unavailable fault re-throws the ORIGINAL error unwrapped (the
                // legacy step-6 fault contract: a broken facts port is a runtime
                // fault, not a compatibility verdict).
                if (admission.reprobeReason === 'facts-unavailable' &&
                    admission.cause !== undefined) {
                    throw admission.cause;
                }
                throw new ActivationError(ACTIVATION_ERROR_CODES.COMPATIBILITY_BLOCKED_FATAL, `activation: compatibility could not be established (${admission.reprobeReason}) — admission fails closed (invariant 50)`, {
                    rootSessionId,
                    source: 'compatibility-authority',
                    reason: admission.reprobeReason,
                });
            }
            const teamVerdict = classifyScope({ level: 'team' }, projectVerdicts(admission.result));
            // The v2 target-template scope (FRESH evaluation — template-scope
            // readiness has no durable generation and resets on restart; the
            // engine result reuses the authority chain's fresh facts read, the
            // same logical moment).
            const scopeInputs = scopeRequirementInputsOf(blueprint);
            // A4-PR7 §7.3 Option A (decision record: dev/agent-workflow/evidence/a4-pr7/7-3-decision/Dossier.md):
            // the §E.2 grammar is a property of the blueprint SHAPE, not of its version digit — the scope map
            // is the shape (`undefined` for a template that declares nothing), so no version test.
            const targetTemplateInputs = scopeInputs.templates[createTemplateId];
            const templateScopeKey = `template:${createTemplateId}`;
            // D-1 + D-3 (2026-09-30) — the v2 target-template scope feed, in the
            // SAME precedence order as the team scope: the D-3 full resolution
            // (atomic pair), then the D-1 per-blueprint template feed, then the
            // legacy reuse of the authority chain's team-scope facts read (the
            // pre-D-1 behavior — a multi-blueprint host mis-scoped this feed for
            // the same root cause as the team scope).
            let templateRead;
            let templateFacts;
            if (targetTemplateInputs !== undefined) {
                // Finding F residual-2 (external ruling): the FRESH-CREATE path's
                // template feed reads must carry the TARGET root's feed context —
                // the pre-fix calls dropped it, so the host port resolved the
                // template materialization under the BOOT root (the legacy
                // fallback) and a cross-root healthy boot instance stood in for
                // this root's own (ADR 334-347: affected scopes only). No target
                // instance exists yet (the create is in flight) — the context is
                // root-only; the conservative template-level read is the correct
                // scope for a not-yet-minted member.
                // (merge re-application of the round-1 change onto the
                // fix-control-authz provider structure — see the conflict
                // resolution disclosure in the fix-report sync section.)
                if (ports.templateEnvironmentFactsReadForBlueprint !== undefined) {
                    templateRead = await ports.templateEnvironmentFactsReadForBlueprint(blueprint, createTemplateId, { rootSessionId });
                    templateFacts = templateRead.environmentFacts;
                }
                else if (ports.templateEnvironmentFactsForBlueprint !== undefined) {
                    templateFacts = await ports.templateEnvironmentFactsForBlueprint(blueprint, createTemplateId, { rootSessionId });
                }
                else {
                    templateFacts = admission.facts;
                }
            }
            // Boundary check point 2: after the v2 target-template scope feed
            // await (structurally absent on schemaVersion-1 blueprints — the
            // feed reuses the authority chain's facts read; the check is
            // placed anyway so the v2 world is covered by the same code).
            if (request.signal !== undefined && request.signal.aborted === true) {
                settleInFlight = true;
                throw await settleAbortBeforeReservation();
            }
            const templateVerdict = targetTemplateInputs !== undefined
                ? classifyScope({ level: 'template', templateId: createTemplateId }, projectVerdicts(evaluateCompatibility({
                    requirements: targetTemplateInputs,
                    environmentFacts: templateFacts,
                })))
                : undefined;
            // The recovery carve-out (plan §E.9): the reviewed marker covers the
            // blocked scope. A marker without an actually-blocked scope is a no-op
            // (the normal semantics apply — a forged/stale marker cannot widen
            // anything).
            const recoveryCovers = (key) => request.recovery !== undefined && request.recovery.scopeKeys.includes(key);
            // D-3 (2026-09-30) — the live 3-state readiness classification of the
            // two evaluated scopes, via the SAME shared classifier as the
            // requirement gate (the COLD-member `not-applicable` mcpServer
            // exemption lives inside it — E.11 negative #1, guide §2.5.4: a cold
            // member's capability materialization is not applicable until the
            // member exists, so it never PENDING-blocks the very admission that
            // creates it). Computed BEFORE the FATAL throws so that a blocked
            // scope whose unmet required requirement is live-UNKNOWN (a no-seed
            // omission the engine reported as a missing FATAL) is reclassified to
            // the honest PENDING category; a confirmed DOWN (unreachable) keeps
            // the FATAL-down block (the actionable one — recovery dispatch).
            const teamClassification = classifyScopeReadiness({
                scopeKey: 'team',
                inputs: scopeInputs.team,
                observations: teamRead?.observations ?? [],
            });
            const templateClassification = targetTemplateInputs !== undefined
                ? classifyScopeReadiness({
                    scopeKey: templateScopeKey,
                    inputs: targetTemplateInputs,
                    observations: templateRead?.observations ?? [],
                })
                : undefined;
            const throwPending = (findings) => {
                throw new ActivationError(ACTIVATION_ERROR_CODES.COMPATIBILITY_BLOCKED_FATAL, 'activation: a required capability is not yet observed (materialization pending) — admission is blocked with the typed PENDING outcome (fail-closed; recheck at the next boundary or via the compatibility reprobe)', {
                    rootSessionId,
                    status: 'BLOCKED_PENDING',
                    gateReason: 'requiredScopePending',
                    blockedScopes: [...new Set(findings.map((entry) => entry.scopeKey))],
                    pendingRequirements: findings.map((entry) => ({
                        requirementId: entry.requirementId,
                        subject: entry.subject,
                    })),
                    recheck: 'next-boundary-or-compatibility.reprobe',
                    source: 'activation-provider',
                    // No recovery dispatch for a pending scope: the reduced
                    // authority computation needs a KNOWN-DOWN set (plan §E.9) — a
                    // pending observation offers nothing to reduce against
                    // (fail-closed).
                    recoveryDispatchAvailable: false,
                });
            };
            if (teamVerdict.state === 'blocked' && !recoveryCovers('team')) {
                if (teamClassification.down.length === 0 && teamClassification.pending.length > 0) {
                    // D-3 reclassification: the engine FATAL is a no-seed unknown
                    // (not a confirmed down) — the honest category is PENDING.
                    throwPending(teamClassification.pending);
                }
                throw new ActivationError(ACTIVATION_ERROR_CODES.COMPATIBILITY_BLOCKED_FATAL, 'activation: the team scope is blocked (a required requirement is down) — admission is blocked (invariant 50)', {
                    rootSessionId,
                    status: 'BLOCKED_FATAL',
                    gateReason: 'requiredScopeDown',
                    blockedScopes: ['team'],
                    fingerprint: admission.fingerprint,
                    generation: admission.generation,
                    reprobed: admission.reprobed,
                    requirements: teamVerdict.fatal.map((requirement) => ({
                        requirementId: requirement.requirementId,
                        outcome: 'FATAL',
                        reasonCode: 'SCOPE_BLOCKED',
                    })),
                    unavailableSubjects: [
                        ...new Set(teamVerdict.fatal.flatMap((requirement) => requirement.unavailableSubjects)),
                    ],
                });
            }
            if (templateVerdict !== undefined && templateVerdict.state === 'blocked' && !recoveryCovers(templateScopeKey)) {
                if (templateClassification !== undefined && templateClassification.down.length === 0 && templateClassification.pending.length > 0) {
                    // D-3 reclassification: the engine FATAL is a no-seed unknown
                    // (not a confirmed down) — the honest category is PENDING.
                    throwPending(templateClassification.pending);
                }
                throw new ActivationError(ACTIVATION_ERROR_CODES.COMPATIBILITY_BLOCKED_FATAL, `activation: the target template scope is blocked (a required requirement is down) — admission is blocked (invariant 50)`, {
                    rootSessionId,
                    status: 'BLOCKED_FATAL',
                    gateReason: 'requiredScopeDown',
                    blockedScopes: [templateScopeKey],
                    requirements: templateVerdict.fatal.map((requirement) => ({
                        requirementId: requirement.requirementId,
                        outcome: 'FATAL',
                        reasonCode: 'SCOPE_BLOCKED',
                    })),
                });
            }
            // D-3 (2026-09-30, adjudicated product semantics — fail-closed
            // PENDING; plan §C.3 "否则 unresolved fail closed；禁止 false OPEN" +
            // E.3 "no false OPEN" + E.11 negative #10 "readiness 重置 unknown" +
            // C.5 (pending is a real materialization state)): a REQUIRED
            // requirement of an evaluated scope whose live observation is UNKNOWN
            // and IN-FLIGHT (a pending materialization slot exists on a live
            // session — the B5 transient window; PF-2 tri-state, 2026-09-30
            // option A — a NEVER-OBSERVED unknown is seed-satisfied and the
            // seed's truth decides) blocks the admission with the TYPED PENDING
            // outcome — NEVER a seed-filled PASS for an in-flight required (the
            // static seed remains bootstrap/display only, guide §2.5: static
            // available:true + live unresolved is not the runtime truth). The
            // classification above (the shared {@link classifyScopeReadiness})
            // carries the applicability guard: a COLD member's mcpServer
            // capability (materialization `not-applicable`) is NEVER pending-
            // blocked — its materialization is not applicable until the member
            // exists, so the admission that CREATES the member is not deadlocked
            // by its own future materialization (E.11 negative #1 "cold member
            // required MCP + mounted false ≠ blocked"; guide §2.5.4).
            //
            // Precedence + scope of the rule (documented judgment on the closed
            // typed-code family — the wire code stays COMPATIBILITY_BLOCKED /
            // ACTIVATION_COMPATIBILITY_BLOCKED_FATAL; the NEW category rides the
            // typed details `status: 'BLOCKED_PENDING'` +
            // `gateReason: 'requiredScopePending'`):
            //   - a deterministic DOWN already threw above (FATAL wins over
            //     pending — the down block is the actionable one); a blocked
            //     scope with NO confirmed down (a no-seed unknown the engine
            //     reported as a missing FATAL) was reclassified to PENDING at the
            //     FATAL site;
            //   - this rule voids an otherwise-ALLOWED (or recovery-suppressed)
            //     admission — the unsettled world admits nothing (fail-closed);
            //   - it applies to the scopes this activation's work depends on:
            //     the Team scope (always) + the v2 target template scope;
            //   - PROBEABLE scoping only (D-3 narrowing, 2026-09-30 — parent
            //     adjudication option 1): the rule fires for REQUIRED subjects
            //     whose capability type has a live probe port registered (the
            //     STRUCTURAL fact on the observation — read from the host's
            //     probe-port registry; absent = probeable). A required `unknown`
            //     of a NON-probeable type (no live probe port — structurally
            //     unobservable live; the documented known gap — e.g.
            //     `skill`/`tool`/`modelRoute`/`teamStructure` in the current
            //     production host) is NOT the transient window and keeps the
            //     legacy seed-satisfied 2-state (pre-W2-A behavior preserved
            //     deliberately — the SAME seed-satisfied 2-state the PF-2
            //     tri-state applies to the NEVER-OBSERVED window; the shared
            //     classifier predicate is one decision, probe == gate, INV-9.4 —
            //     see the requirement-facts `pending` module);
            //   - the RECOVERY marker does NOT cover a pending scope (the marker
            //     covers the KNOWN-DOWN scopes of the incident; the reduced
            //     authority computation needs a known down set — a pending
            //     observation blocks recovery work too, fail-closed);
            //   - RECHECKABLE by construction: the block is a verdict, not a
            //     write (zero durable effect — steps 7-15 never run); PENDING now
            //     means IN-FLIGHT ONLY (the PF-2 product-message correction — the
            //     never-observed state that only the blocked action could settle
            //     no longer PENDINGs), so it clears on the next boundary (any
            //     later admission re-evaluates on a fresh read) or via the manual
            //     `compatibility.reprobe` seam (a stuck slot is honest, not a
            //     deadlock).
            //   - ABSENT read ports (factory / single-blueprint worlds, or
            //     pre-D-3 wiring) → empty classifications → the rule is OFF
            //     (the legacy facts-only semantics stand, byte-identical).
            const pendingFindings = [
                ...teamClassification.pending,
                ...(templateClassification?.pending ?? []),
            ];
            if (pendingFindings.length > 0) {
                throwPending(pendingFindings);
            }
            // DEGRADED scopes (warnings) proceed (the PR-E auto-degraded semantics;
            // the durable compatibility status is recorded on the result as the
            // factual engine state). `chainOk` implies the fields are present (the
            // cast mirrors the gate's narrowing; the fail-closed paths returned
            // `chainOk: false` above).
            compatibilityStatus = admission.status;
        }
        catch (error) {
            throw await settlePreReservationIfAborted(error);
        }
        // steps 7-15 under the team lock (all durable writes for this team are
        // serialized; the views below are fresh under the lock).
        return withTeamLock(rootSessionId, async () => {
            // residual-3 region scoping: the declarations below (policy /
            // fields / instanceId / coordinator / provisionRequest) are
            // produced INSIDE the pre-reservation region but consumed AFTER
            // the reservation (steps 13-15 + the activated result) — hoisted
            // to the callback scope (assigned inside the region; the
            // region's catch paths never reach the post-reservation steps —
            // they always throw).
            let policy;
            let fields;
            let instanceId;
            let coordinator;
            let provisionRequest;
            try {
                // Boundary check point 3: the provider-lock acquisition (an abort
                // that landed while this activation queued on the provider lock —
                // after the pre-lock checks 1-2, before any step 7-15 work).
                if (request.signal !== undefined && request.signal.aborted === true) {
                    settleInFlight = true;
                    throw await settleAbortBeforeReservation();
                }
                const members = repositories.memberInstances.list(rootSessionId);
                const operations = repositories.operations.list();
                const view = { members, operations };
                // step 7: quota
                const counts = countTeamQuota(view, rootSessionId, createTemplateId);
                checkQuota(blueprint.quotas, counts, createTemplateId);
                // step 8: policy (frozen at creation, invariant 29)
                //
                // pre-alpha3 PR-B (plan §B.2): the canonical step-8 input is the
                // static policy authority (the production PolicyReader — the bound
                // snapshot's envelope + per-member template policy + external hard
                // facts) + the durable PolicyState transitions (the committed state
                // participates — the step-8 frozen policy of a NEW member is the
                // team's committed policy, same source as the live boundary). When
                // the port is absent (the test worlds), the pre-PR-B LEGACY input is
                // used: the probed external facts + the template-derived static
                // grants (below) + the implicit `default` state.
                if (ports.policy !== undefined) {
                    policy = resolveActivationPolicy({
                        rootSessionId,
                        instanceId: identity.instanceId,
                        overrides: repositories.overrides.list(rootSessionId),
                        policy: ports.policy,
                        transitions: ports.policyStateTransitions?.(rootSessionId) ?? [],
                    });
                }
                else {
                    const external = await ports.externalPolicyFacts();
                    // PR #23 review fix (plan §4): the creation-frozen policy carries
                    // the bound template's INITIAL static mcp grant — the SAME shared
                    // derivation as the MCP live consumption and team_inspect_config
                    // (the step-3 `template` is the resolved member template of the
                    // bound snapshot). A deny / legacy / non-allow template contributes
                    // nothing (fail-closed or dynamic governance; never a synthetic
                    // durable record).
                    //
                    // model-preference routing fix: the SAME creation-frozen policy
                    // also carries the bound template's INITIAL static MODEL grant —
                    // the template's `modelPreference` as its `template`-layer value
                    // (the SAME `initialTemplateModelGrantOf` derivation the live
                    // consumption and the read-side use; a qualified route keeps its
                    // provider, a model-only shorthand inherits the injected
                    // `staticModel` provider). The generic `templateValues` (model +
                    // mcp) feeds the ONE resolver; an empty object never fakes
                    // template authority.
                    const initialModelGrant = initialTemplateModelGrantOf(template, ports.staticModel);
                    const initialMcpGrant = initialMcpGrantOf(staticCapabilitiesOf(blueprint, template));
                    const templateValues = {
                        ...(initialModelGrant !== undefined ? { model: initialModelGrant } : {}),
                        ...(initialMcpGrant !== undefined ? { mcp: initialMcpGrant } : {}),
                    };
                    policy = resolveActivationPolicy({
                        rootSessionId,
                        instanceId: identity.instanceId,
                        overrides: repositories.overrides.list(rootSessionId),
                        external,
                        ...(Object.keys(templateValues).length > 0 ? { templateValues } : {}),
                    });
                }
                // step 9: overlay bounds (the operation-level intersection)
                computeOverlayBounds(blueprint, createTemplateId);
                // step 10: workspace + context fields
                fields = resolveCreationFields(teamSession, request, template);
                // step 11: instanceId allocation (collision-checked under the lock)
                instanceId = allocateCheckedInstanceId(request, view);
                if (instanceId !== identity.instanceId) {
                    // Unreachable (both derive from the same input) — fail loudly.
                    throw new ActivationError(ACTIVATION_ERROR_CODES.INSTANCE_ID_CONFLICT, `activation: the allocated instance id '${instanceId}' diverges from the stable operation identity instance id '${identity.instanceId}' (internal derivation defect)`, { allocated: instanceId, identity: identity.instanceId });
                }
                // Boundary check point 4: immediately before the journal
                // reservation (step 12 — the FIRST durable write): an abort that
                // landed at the step-8 external-policy-facts await (or any step
                // 7-11 step) is settled HERE, before any durable write.
                if (request.signal !== undefined && request.signal.aborted === true) {
                    settleInFlight = true;
                    throw await settleAbortBeforeReservation();
                }
                // step 12: journal prepare (the durable reservation)
                coordinator = getCoordinator(rootSessionId);
                provisionRequest = {
                    instanceId,
                    templateId: createTemplateId,
                    label: fields.label,
                    ...(fields.groupId !== undefined ? { groupId: fields.groupId } : {}),
                    ...(fields.workspace !== undefined ? { workspace: fields.workspace } : {}),
                    allocationToken: request.requestToken,
                };
            }
            catch (error) {
                throw await settlePreReservationIfAborted(error);
            }
            // fix-control-authz C (residual-3, the reservation boundary — the
            // region END): the marker flips the router's D2 settle gate to the
            // post-commit world at the unit's own first durable write
            // (previously the flag flipped at the router's unit-closure
            // entry — BEFORE the provider preflight — so a pre-reservation
            // reject falsely disabled the outer settle; the provider
            // preflight stays pre-commit). The allocation below is the first
            // durable write — an abort landing from here on is the legitimate
            // late close (the durable operation stands, no retroactive undo)
            // and the pre-reservation convergence no longer applies.
            preReservationDone = true;
            request.markReservationStarted?.();
            await coordinator.allocate(provisionRequest);
            // step 13 only (issue #844, first half): a PERMANENT step-13 refusal
            // (a typed cause in PERMANENT_ACTIVATION_CAUSE_CODES) is settled to
            // the terminal FAILED row instead of leaving the reservation
            // PREPARED forever. The try STOPS here on purpose: steps 14/15 and
            // the post-commit binder must never be able to settle a committed
            // row. Every OTHER step-13 failure keeps the roll-forward contract —
            // the row stays PREPARED and the same logical operation re-drives
            // (R7/R8). See settlePermanentStep13Refusal.
            let childSessionId;
            try {
                // step 13: child Agent+Session (external effect + unconditional barrier)
                await coordinator.createChildSession(provisionRequest);
                const status = coordinator.status({ instanceId });
                if (status.childSessionId === undefined) {
                    throw new ActivationError(ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED, `activation: the child session was not recorded after creation for instance '${instanceId}' (durable state anomaly)`, { instanceId, stage: status.stage });
                }
                childSessionId = String(status.childSessionId);
            }
            catch (error) {
                throw await settlePermanentStep13Refusal(error, coordinator, identity.operationId, instanceId);
            }
            // step 14: TeamDomain binding
            await coordinator.bindChildSession(provisionRequest);
            // step 15: commit the MemberInstance (the terminal durable fact)
            const committed = await coordinator.commitInstance(provisionRequest);
            // steps 14/16 tail: binder (work gate) + projection
            return activatedResult(request, committed.member, identity, childSessionId, false, fields.contextPolicy, fields.workspace, compatibilityStatus, policy.policyStateId, committed.ledgerSequence);
        });
    }
    /**
     * Recovery entry: converge a crashed/abandoned activation. Same entry as
     * `activate` — a token with no durable operation row performs the fresh
     * activation (the full order); a durable row converges (re-drive) or fails
     * loudly (FAILED).
     */
    async function recoverActivation(request) {
        return activate(request);
    }
    return { activate, recoverActivation };
}
/**
 * TeamDomainError re-throw guard: durable protocol problems surface as
 * ActivationError with the matching provider code; anything else is
 * re-thrown UNWRAPPED (the caller sees the exact downstream fault).
 *
 * Exported for the test surface (and future provider siblings) that assemble
 * errors around the coordinator.
 */
export function mapActivationDurableError(error, context) {
    if (isActivationError(error))
        throw error;
    if (isTeamDomainError(error)) {
        const details = (error.details ?? {});
        const problem = typeof details.problem === 'string' ? details.problem : undefined;
        if (problem === 'idempotency-conflict') {
            throw new ActivationError(ACTIVATION_ERROR_CODES.IDEMPOTENCY_CONFLICT, `activation: durable idempotency conflict: ${error.message}`, { ...context, code: error.code });
        }
        if (problem === 'child-session-conflict') {
            throw new ActivationError(ACTIVATION_ERROR_CODES.CHILD_SESSION_CONFLICT, `activation: durable child session conflict: ${error.message}`, { ...context, code: error.code });
        }
    }
    throw error;
}
/**
 * Issue #844 (first half): settle a PERMANENT step-13 refusal to the
 * journal's terminal FAILED row, then re-throw the SAME refusal.
 *
 * Step 13 is also where the governed realm is compiled, so a policy/install
 * REFUSAL (a typed cause such as `MEMBER_ASK_UNENFORCEABLE`) reaches the
 * adapter's `CHILD_SESSION_CREATION_FAILED` catch — but no retry of the SAME
 * logical operation can change a refusal that is a property of the requested
 * authority. Leaving such a refusal PREPARED (the pre-#844 behaviour) made
 * the operation permanently in-flight: the step-7 quota counted it forever
 * and every re-drive repeated the same refusal.
 *
 * Settlement is EXACTLY scoped: only an ActivationError with
 * `CHILD_SESSION_CREATION_FAILED` whose typed `details.causeCode` is in
 * {@link PERMANENT_ACTIVATION_CAUSE_CODES}. Anything else — an untyped
 * factory fault, a barrier rejection, a binding/commit fault — is re-thrown
 * UNTOUCHED and the row stays PREPARED (the deliberate roll-forward contract,
 * p6t1 R7/R8).
 *
 * The refusal is never masked: after a successful settlement the ORIGINAL
 * ActivationError is re-thrown unchanged (same code/details/message, same
 * wire identity). A settlement fault (the durable write itself failing) does
 * not replace it either — the refusal still wins, and the details gain
 * `settlementWriteFailed: true` plus a bounded `settlementError` text.
 *
 * Called from BOTH paths that can meet a step-13 refusal: the fresh
 * activation (step 13) and the re-drive (`coordinator.recover`, the only
 * path to a PREPARED row left by a crash or by a refusal predating this
 * fix).
 */
async function settlePermanentStep13Refusal(error, coordinator, operationId, instanceId) {
    if (!isActivationError(error) ||
        error.code !== ACTIVATION_ERROR_CODES.CHILD_SESSION_CREATION_FAILED) {
        throw error;
    }
    const causeCode = error.details?.['causeCode'];
    if (typeof causeCode !== 'string' || !PERMANENT_ACTIVATION_CAUSE_CODES.has(causeCode)) {
        throw error;
    }
    // No tokens, no secrets: the cause code and the instance are already on
    // the wire in the refusal's details. This text rides
    // `details.failureDiagnostic` verbatim on every later replay.
    const diagnostic = `activation: step 13 (child-session creation) was permanently refused for member '${instanceId}' with cause '${causeCode}' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)`;
    try {
        await coordinator.journal.fail(operationId, diagnostic);
    }
    catch (settlementError) {
        // The durable settlement failed; the refusal must still be what the
        // caller sees (never a storage error standing in for a policy decision).
        // The marker is objective: the row is still PREPARED. The settlement
        // fault's readable text is carried along (bounded; it is a journal
        // error over an operation id, never a token or credential).
        throw new ActivationError(error.code, error.message, {
            ...(error.details ?? {}),
            settlementWriteFailed: true,
            settlementError: String(settlementError).slice(0, 400),
        });
    }
    throw error;
}
/** The leader instance id (re-exported for request construction). */
export { LEADER_INSTANCE_ID };
/** The closed activation source vocabulary (re-exported for callers). */
export { ACTIVATION_SOURCES, ACTIVATION_SOURCE_VALUES };
//# sourceMappingURL=provider.js.map