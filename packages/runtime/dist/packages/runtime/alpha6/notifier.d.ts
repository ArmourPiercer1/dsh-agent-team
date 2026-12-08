/**
 * Alpha.6 PR6 — the notifier replacement seam (pure composition).
 *
 * The legacy `ControlRequestNotificationPort` always wakes the LEADER. A6
 * routes an ordinary tool ask to the assigned Officer through the review-wake
 * delivery seam instead. This module composes the two WITHOUT changing the
 * durable ledger: it renders one model-visible hint and hands it to the wake
 * port; the pending list still reads durable state.
 *
 * @module @dsh-agent-team/runtime/alpha6/notifier
 */
import type { AssignedOfficerReviewFacts, AssignedOfficerReviewFactsQuery, ControlDecisionRecord, ControlRequestNotificationPort, ControlRequestRecord } from '../control/types.js';
import type { Alpha6CompositionDecision } from './composition.js';
import type { ReviewHoldReason, ReviewRoute } from './root-router.js';
export interface WakeDeliveryPort {
    (input: {
        readonly targetSessionId: string;
        readonly wakeId: string;
        readonly text: string;
        /**
         * ROUND 84 — the ROUTED reviewer instance and the durable request this wake is about. Both are
         * outputs of the ONE shared routing decision (`routeReview`), never re-derived by the delivery
         * seam: the governed delivery records who was routed and for which leg, so the durable fact and
         * the delivered message can never name different subjects. OPTIONAL because a caller that only
         * has a session (the pre-round-84 seam shape) stays valid; the production notifier always passes
         * them.
         */
        readonly recipientInstanceId?: string;
        readonly requestId?: string;
    }): Promise<void>;
}
/**
 * Render the Officer-facing wake. Deterministic per request; leads with the
 * dedup token; carries no decision and no case payload.
 */
export declare function renderOfficerReviewWake(request: ControlRequestRecord): string;
/**
 * Compose the legacy Leader notifier and the A6 Officer wake behind ONE port.
 *
 * - `legacy` decision → the legacy notifier is invoked unchanged.
 * - `alpha6` decision → exactly one wake to the resolved Officer session and
 *   NO Leader notification.
 * - A `refused` decision → throw; never the Leader fallback.
 */
export declare function createComposedControlNotifier(ports: {
    readonly decision: Alpha6CompositionDecision;
    readonly legacy: ControlRequestNotificationPort;
    readonly wake: WakeDeliveryPort;
    readonly recipientSessionId: string;
}): ControlRequestNotificationPort;
/** Resolve the CURRENT reviewer for one durable request (the trusted facts port). */
export interface Alpha6NotifierReviewerPort {
    (query: {
        readonly rootSessionId: string;
        readonly approvalCaseId: string;
        readonly currentLegRequestId: string;
        readonly legOrdinal: number;
    }): Promise<{
        readonly instanceId: string;
    } | null>;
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
export declare function renderLeaderReviewHoldNotice(input: {
    readonly request: ControlRequestRecord;
    readonly holdReason: ReviewHoldReason;
    readonly reason: string;
    readonly currentLegId?: string;
}): string;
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
export declare function renderLeaderReviewHoldResolvedNotice(input: {
    readonly request: ControlRequestRecord;
    readonly decision: ControlDecisionRecord;
}): string;
export declare function createAlpha6RootControlNotifier(ports: {
    readonly rootSessionId: string;
    readonly resolveCurrentReviewer: Alpha6NotifierReviewerPort;
    readonly memberSession: (rootSessionId: string, instanceId: string) => {
        readonly childSessionId?: string;
    } | undefined | Promise<{
        readonly childSessionId?: string;
    } | undefined>;
    readonly deliver: (rootSessionId: string, wake: Parameters<WakeDeliveryPort>[0]) => Promise<void>;
    /**
     * Optional trusted merge inputs. When BOTH are present, the notifier reads
     * the durable pending legs, keeps only those the SAME facts port proves are
     * delegable to the SAME reviewer, and delivers ONE wake for the group.
     */
    readonly readRequests?: (rootSessionId: string) => Promise<readonly ControlRequestRecord[]>;
    readonly reviewFacts?: (query: AssignedOfficerReviewFactsQuery) => Promise<AssignedOfficerReviewFacts | null>;
    /**
     * The ONE shared routing decision for a durable leg. When present it is the
     * ONLY recipient authority: a Leader/Human/held route is never delivered to
     * the current Officer merely because that Officer exists.
     */
    readonly route?: (requestId: string, rootSessionId?: string) => Promise<ReviewRoute | null>;
    /** The legacy Leader liveness notification, used for a LEGAL Leader route. */
    readonly notifyLeader?: (request: ControlRequestRecord) => Promise<void>;
    /**
     * ISSUE #825 (round 136) — the durable HOLD fact + Leader-visible notice.
     * Invoked BEFORE the typed refusal throws, so a held ask is never silent:
     * the fact lands in the durable ledger (ledger `control` category) and the
     * Leader receives a NOTICE (never an approval prompt). The port is
     * deliberately non-authority: it writes no decision and grants nothing.
     */
    readonly onHold?: (input: {
        readonly request: ControlRequestRecord;
        readonly holdReason: ReviewHoldReason;
        readonly reason: string;
        readonly currentLegId?: string;
    }) => Promise<void>;
    /** Coordinator seam: when present, delivery goes through the latch. */
    readonly dispatchWake?: (input: {
        readonly rootSessionId: string;
        readonly reviewerInstanceId: string;
        readonly targetSessionId: string;
        readonly currentLegIds: readonly string[];
    }) => Promise<void>;
}): ControlRequestNotificationPort;
/** One wake for a group of delegable pending legs; every id stays visible. */
export declare function renderMergedOfficerReviewWake(requests: readonly ControlRequestRecord[]): string;
export interface Alpha6DelegableLegsInput {
    readonly rootSessionId: string;
    readonly reviewerInstanceId: string;
    /** The already-trusted leg that triggered this read (included verbatim). */
    readonly seed?: ControlRequestRecord;
    readonly readRequests: (rootSessionId: string) => Promise<readonly ControlRequestRecord[]>;
    readonly reviewFacts: (query: AssignedOfficerReviewFactsQuery) => Promise<AssignedOfficerReviewFacts | null>;
    readonly resolveCurrentReviewer: (query: {
        readonly rootSessionId: string;
        readonly approvalCaseId: string;
        readonly currentLegRequestId: string;
        readonly legOrdinal: number;
    }) => Promise<{
        readonly instanceId: string;
    } | null>;
    /** The ONE shared router decision, when the caller has it. */
    readonly route?: (requestId: string, rootSessionId?: string) => Promise<ReviewRoute | null>;
}
/**
 * The ONE trusted pending-leg collector used by the notifier and by the Host
 * turn-end rescan. Every candidate is filtered by the same facts port and the
 * same reviewer resolution; nothing here decides authority.
 */
export declare function collectAlpha6DelegableLegs(input: Alpha6DelegableLegsInput): Promise<ControlRequestRecord[]>;
//# sourceMappingURL=notifier.d.ts.map