function subjectText(subject) {
    switch (subject.kind) {
        case 'instance':
            return `instance ${subject.instanceId}`;
        case 'template':
            return `template ${subject.templateId}`;
        case 'team':
            return `team ${subject.rootSessionId}`;
    }
}
/**
 * Render the Officer-facing wake. Deterministic per request; leads with the
 * dedup token; carries no decision and no case payload.
 */
export function renderOfficerReviewWake(request) {
    const requester = request.requester.kind === 'instance'
        ? request.requester.instanceId
        : `human:${request.requester.humanId}`;
    return [
        `[team-review-wake requestId=${request.requestId}]`,
        'A Team member operation is waiting for review.',
        '',
        `requestId: ${request.requestId}`,
        `requester: ${requester}`,
        `subject: ${subjectText(request.subject)}`,
        ...(request.toolName !== undefined ? [`tool: ${request.toolName}`] : []),
        ...(request.summary !== undefined ? [`summary: ${request.summary}`] : []),
        '',
        'Decide with `team_resolve_control` using this EXACT requestId.',
        'Inspect your pending work with `team_list_pending_control`.',
    ].join('\n');
}
/**
 * Compose the legacy Leader notifier and the A6 Officer wake behind ONE port.
 *
 * - `legacy` decision → the legacy notifier is invoked unchanged.
 * - `alpha6` decision → exactly one wake to the resolved Officer session and
 *   NO Leader notification.
 * - A `refused` decision → throw; never the Leader fallback.
 */
export function createComposedControlNotifier(ports) {
    return {
        async notifyLeaderRequest(request) {
            if (ports.decision.mode === 'refused') {
                throw new Error(`Alpha.6 review routing is enabled but refused (${ports.decision.refused}); no Leader fallback`);
            }
            if (ports.decision.mode !== 'alpha6') {
                await ports.legacy.notifyLeaderRequest(request);
                return;
            }
            await ports.wake({
                targetSessionId: ports.recipientSessionId,
                wakeId: `review:${request.requestId}`,
                text: renderOfficerReviewWake(request),
            });
        },
    };
}
/**
 * The root-level Alpha.6 notification path: a control request is resolved
 * through the SAME trusted facts port the decision path uses, then delivered
 * to that reviewer's live child session. There is NO Leader fallback:
 * unresolvable reviewer, missing case identity or a delivery failure throws
 * (the service's notification is fire-and-forget/liveness, so throwing cannot
 * change the durable outcome, but it must be visible).
 */
/**
 * ISSUE #825 (round 136) — the Leader-visible HOLD notice. A held review is a
 * NOTICE, never an approval request: the router refused to pick a reviewer, so
 * the notice itself decides nothing and `team_resolve_control` is not the way to
 * answer it. The text names the typed reason, the durable request and the
 * contributed case so an operator can distinguish "the Team has no Officer" from
 * "the Officer refused".
 *
 * ISSUE #861 (round 194) — the copy used to over-claim. It said "nothing may be
 * approved or denied from this notice" and "clears only when routing can name a
 * reviewer", which reads as "this request is undecidable" — yet the hold the
 * router returns is an outcome of ROUTING, not a state of the durable request:
 * the request stays open, `治理介入` / `team_resolve_control` keep it decidable by
 * a human, and the release contract names that human resolve as the ONLY
 * decision for the hold lane (RELEASE-NOTES-0.1.6.md §15: "hold holds … the only
 * decision is an explicit human resolve"). The notice must therefore say what it
 * does not do without claiming nothing can be done.
 *
 * ISSUE #868 (2026-12-07) — the Host renders this text as a COLLAPSED
 * `turn-trigger` card whose title comes from the host's own
 * `message.trigger.request` locale key (our `plugin:dsh-agent-team` source kind
 * is not in the host's `node.source.kind` switch, so the title is the generic
 * request one) and whose short body scrolls. Only the first lines are visible
 * without expanding + scrolling, so the one-line `key=value` summary directly
 * under the provenance envelope keeps the decisive hold facts above the fold.
 * The envelope stays the exact first characters (dedupe + provenance depend on
 * it); title/height remain host rendering and are NOT changed here.
 */
export function renderLeaderReviewHoldNotice(input) {
    const request = input.request;
    // ISSUE #868 — one greppable, language-neutral line: everything decisive, no
    // multi-line values, and the same values the detailed lines below render.
    const summary = [
        `hold=${input.holdReason}`,
        `request=${request.requestId}`,
        ...(request.toolName !== undefined ? [`tool=${request.toolName}`] : []),
    ].join(' · ');
    return [
        `[team-review-hold requestId=${request.requestId}]`,
        summary,
        'A Team review is ON HOLD — this is a NOTICE, not an approval request.',
        'No reviewer was chosen (no Officer wake, no Leader fallback); this notice',
        'grants and refuses nothing by itself.',
        '',
        `requestId: ${request.requestId}`,
        `hold: ${input.holdReason}`,
        `reason: ${input.reason}`,
        ...(input.currentLegId !== undefined ? [`leg: ${input.currentLegId}`] : []),
        ...(request.approvalCaseId !== undefined ? [`approvalCase: ${request.approvalCaseId}`] : []),
        ...(request.legOrdinal !== undefined ? [`legOrdinal: ${String(request.legOrdinal)}`] : []),
        ...(request.toolName !== undefined ? [`tool: ${request.toolName}`] : []),
        '',
        'Inspect the durable request with `team_list_pending_control`.',
        'The hold is durable; it clears when routing names a reviewer, or when a human',
        'decides the durable request itself (`team_resolve_control`, recorded with',
        'decider.kind=human).',
    ].join('\n');
}
/**
 * ISSUE #861 (round 200) — the TERMINAL counterpart of
 * `renderLeaderReviewHoldNotice`. A hold notice is a one-shot transcript
 * message (`recordReviewHold`); the human decision that later settles the
 * durable request wrote only the ledger row, so the Leader's transcript kept
 * the "ON HOLD" text forever with nothing saying it had been decided. This
 * rendering is the notice that closes that loop.
 *
 * It is a NOTICE like its predecessor: the authority is the durable
 * `control-decision-recorded` row named here (its sequence and decider), and
 * this text grants, refuses and consumes nothing.
 *
 * ISSUE #868 (2026-12-07) — same Host constraint as the hold notice: a collapsed
 * `turn-trigger` card titled by the host's `message.trigger.request` key (our
 * `plugin:dsh-agent-team` source kind is not in the host's switch), with the
 * decisive fields below the fold inside a short scrolling body. The one-line
 * `key=value` summary directly under the provenance envelope keeps
 * decision / decider / decisionSequence / decidedAt above the fold. Host title
 * and height are NOT changed here (that would need a forbidden upstream patch).
 */
export function renderLeaderReviewHoldResolvedNotice(input) {
    const request = input.request;
    const decision = input.decision;
    const decider = decision.decider.kind === 'human'
        ? `human:${decision.decider.humanId}`
        : `instance:${decision.decider.instanceId}`;
    // ISSUE #868 — the decisive four fields on ONE line, values identical to the
    // detailed lines below (no truncation, no timestamp reformatting).
    const summary = [
        `decision=${decision.decision}`,
        `decider=${decider}`,
        `decisionSequence=${String(decision.decisionSequence)}`,
        `decidedAt=${decision.createdAt}`,
    ].join(' · ');
    return [
        `[team-review-hold-resolved requestId=${decision.requestId}]`,
        summary,
        'The review hold on this request is OVER — a durable decision now closes it.',
        'This notice decides nothing: the decision row it names is the authority.',
        '',
        `requestId: ${decision.requestId}`,
        `decision: ${decision.decision}`,
        `decider: ${decider}`,
        `decisionSequence: ${String(decision.decisionSequence)}`,
        `decidedAt: ${decision.createdAt}`,
        ...(decision.reason !== undefined ? [`reason: ${decision.reason}`] : []),
        ...(decision.terminalReason !== undefined ? [`terminalReason: ${decision.terminalReason}`] : []),
        ...(decision.note !== undefined ? [`note: ${decision.note}`] : []),
        ...(request.approvalCaseId !== undefined ? [`approvalCase: ${request.approvalCaseId}`] : []),
        ...(request.kind !== undefined ? [`kind: ${request.kind}`] : []),
        ...(request.toolName !== undefined ? [`tool: ${request.toolName}`] : []),
        '',
        'The hold was a routing outcome, not a state of the request: this decision',
        'was recorded on the durable request itself. Cross-check it against',
        '`team_list_pending_control` (the request is no longer pending) or the',
        '`control-decision-recorded` ledger row named above.',
    ].join('\n');
}
export function createAlpha6RootControlNotifier(ports) {
    const notifier = {
        async notifyLeaderRequest(request) {
            if (request.approvalCaseId === undefined || request.legOrdinal === undefined) {
                // A case-less leader-approval row is the plain C1 Leader ask (the
                // team_request_control tool and the non-case pre-execute branch still
                // mint them). It has no review route to compute, but its legal
                // recipient is the Leader — never a silent throw.
                if (request.kind === 'leader-approval' && ports.notifyLeader !== undefined) {
                    await ports.notifyLeader(request);
                    return;
                }
                throw new Error(`Alpha.6 review wake refused: request '${request.requestId}' carries no approval case identity and no Leader notification seam`);
            }
            if (ports.route !== undefined) {
                const route = await ports.route(request.requestId, request.rootSessionId);
                if (route === null) {
                    throw new Error(`Alpha.6 review wake refused: no trusted route for request '${request.requestId}' (no Leader fallback)`);
                }
                if (route.kind === 'no-work')
                    return;
                if (route.kind === 'unroutable' || route.kind === 'hold') {
                    // A LEGACY row whose OWN durable authority is the Leader is legally
                    // the Leader's to settle: it was authored before the identity carry
                    // existed and carries NO Alpha.6 facts at all (no bound-Blueprint
                    // identity, no operation tool coordinate). An authored policy `hold`
                    // is NEVER overridden.
                    //
                    // J06 (2026-11-11): the carve-out is keyed on the row being
                    // genuinely pre-Alpha.6. A row that DOES carry the bound-Blueprint
                    // identity is an Alpha.6 ask — its routing is the blueprint's to
                    // decide, so an unroutable answer (e.g. `operation-tool-identity-
                    // unavailable`) is a TYPED REFUSAL that surfaces, never a silent
                    // Leader fallback. Before this, the missing tool coordinate made an
                    // Alpha.6 ask look legacy and the Leader received it by default,
                    // contradicting `ordinaryToolApprovals.default: officer`.
                    const legacyLeaderRow = request.kind === 'leader-approval' &&
                        request.reviewAuthority === 'leader' &&
                        request.operationToolOwner === undefined &&
                        request.operationToolName === undefined &&
                        request.blueprintContentHash === undefined &&
                        request.blueprintRevision === undefined;
                    if (route.kind === 'unroutable' && legacyLeaderRow && ports.notifyLeader !== undefined) {
                        await ports.notifyLeader(request);
                        return;
                    }
                    if (route.kind === 'hold' && ports.onHold !== undefined) {
                        await ports.onHold({
                            request,
                            holdReason: route.holdReason,
                            reason: route.reason,
                            ...(route.currentLegId !== undefined ? { currentLegId: route.currentLegId } : {}),
                        });
                    }
                    throw new Error(`Alpha.6 review wake refused: request '${request.requestId}' is ${route.kind} (${route.kind === 'hold' ? `${route.holdReason}: ${route.reason}` : route.reason}); no Officer wake and no Leader fallback`);
                }
                if (route.target.kind === 'native-human')
                    return;
                if (route.target.routeRole === 'leader') {
                    if (ports.notifyLeader === undefined) {
                        throw new Error(`Alpha.6 review wake refused: request '${request.requestId}' routes to the Leader but no Leader notification seam is wired`);
                    }
                    await ports.notifyLeader(request);
                    return;
                }
                return await deliverOfficerWake(ports, request, route.target.instanceId);
            }
            const reviewer = await ports.resolveCurrentReviewer({
                rootSessionId: request.rootSessionId,
                approvalCaseId: request.approvalCaseId,
                currentLegRequestId: request.requestId,
                legOrdinal: request.legOrdinal,
            });
            if (reviewer === null) {
                throw new Error(`Alpha.6 review wake refused: no trusted current reviewer for request '${request.requestId}' (no Leader fallback)`);
            }
            return await deliverOfficerWake(ports, request, reviewer.instanceId);
        },
    };
    return notifier;
    async function deliverOfficerWake(ports, request, reviewerInstanceId) {
        const reviewer = { instanceId: reviewerInstanceId };
        const member = await ports.memberSession(request.rootSessionId, reviewer.instanceId);
        const targetSessionId = member?.childSessionId;
        if (typeof targetSessionId !== 'string' || targetSessionId.length === 0) {
            throw new Error(`Alpha.6 review wake refused: reviewer '${reviewer.instanceId}' has no live child session (no Leader fallback)`);
        }
        // MERGE: only legs this SAME facts port proves delegable to the SAME
        // reviewer join the wake. A leg with no case identity, a refused fact,
        // a fixed Leader/Human category or a different reviewer is left out.
        const merged = ports.readRequests !== undefined && ports.reviewFacts !== undefined
            ? await collectAlpha6DelegableLegs({
                rootSessionId: request.rootSessionId,
                reviewerInstanceId: reviewer.instanceId,
                seed: request,
                readRequests: ports.readRequests,
                reviewFacts: ports.reviewFacts,
                resolveCurrentReviewer: ports.resolveCurrentReviewer,
                ...(ports.route === undefined ? {} : { route: ports.route }),
            })
            : [request];
        const mergedIds = merged.map((entry) => entry.requestId).sort();
        if (ports.dispatchWake !== undefined) {
            await ports.dispatchWake({
                rootSessionId: request.rootSessionId,
                reviewerInstanceId: reviewer.instanceId,
                targetSessionId,
                currentLegIds: mergedIds,
            });
            return;
        }
        if (merged.length === 1) {
            await ports.deliver(request.rootSessionId, {
                targetSessionId,
                wakeId: `review:${request.requestId}`,
                text: renderOfficerReviewWake(request),
                // ROUND 84: the routed reviewer + the durable leg ride the delivery, so the governed
                // delivery fact names exactly who was woken for which request.
                recipientInstanceId: reviewer.instanceId,
                requestId: request.requestId,
            });
            return;
        }
        await ports.deliver(request.rootSessionId, {
            targetSessionId,
            wakeId: `review:${mergedIds.join(',')}`,
            text: renderMergedOfficerReviewWake(merged),
            recipientInstanceId: reviewer.instanceId,
            requestId: request.requestId,
        });
    }
}
/** One wake for a group of delegable pending legs; every id stays visible. */
export function renderMergedOfficerReviewWake(requests) {
    const ids = requests.map((request) => request.requestId).sort();
    return [
        `[team-review-wake requests=${ids.length}]`,
        'Team member operations are waiting for review.',
        '',
        ...ids.map((id) => `requestId: ${id}`),
        '',
        'Decide each with `team_resolve_control` using that EXACT requestId.',
        'Inspect your pending work with `team_list_pending_control`.',
    ].join('\n');
}
/**
 * The ONE trusted pending-leg collector used by the notifier and by the Host
 * turn-end rescan. Every candidate is filtered by the same facts port and the
 * same reviewer resolution; nothing here decides authority.
 */
export async function collectAlpha6DelegableLegs(input) {
    const merged = input.seed === undefined ? [] : [input.seed];
    let pending;
    try {
        pending = await input.readRequests(input.rootSessionId);
    }
    catch {
        pending = [];
    }
    for (const candidate of pending) {
        if (candidate.requestId === input.seed?.requestId)
            continue;
        if (candidate.status !== 'pending')
            continue;
        if (candidate.kind !== 'leader-approval')
            continue;
        if (candidate.approvalCaseId === undefined || candidate.legOrdinal === undefined)
            continue;
        if (candidate.legOrdinal < 1 || candidate.reviewAuthority === undefined)
            continue;
        if (input.route !== undefined) {
            const route = await input.route(candidate.requestId, input.rootSessionId);
            if (route === null ||
                route.kind !== 'recipient' ||
                route.target.kind !== 'instance' ||
                route.target.routeRole !== 'officer' ||
                route.target.instanceId !== input.reviewerInstanceId)
                continue;
            merged.push(candidate);
            continue;
        }
        let facts;
        try {
            facts = await input.reviewFacts({
                rootSessionId: input.rootSessionId,
                approvalCaseId: candidate.approvalCaseId,
                currentLegRequestId: candidate.requestId,
                legOrdinal: candidate.legOrdinal,
                kind: candidate.kind,
                reviewAuthority: candidate.reviewAuthority,
            });
        }
        catch {
            continue;
        }
        if (facts === null || facts.requiresHuman || facts.fixedLeaderOrHumanCategory)
            continue;
        const candidateReviewer = await input.resolveCurrentReviewer({
            rootSessionId: input.rootSessionId,
            approvalCaseId: candidate.approvalCaseId,
            currentLegRequestId: candidate.requestId,
            legOrdinal: candidate.legOrdinal,
        });
        if (candidateReviewer?.instanceId !== input.reviewerInstanceId)
            continue;
        merged.push(candidate);
    }
    return merged;
}
//# sourceMappingURL=notifier.js.map