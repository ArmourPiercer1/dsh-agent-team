/**
 * officer-admission-guard.ts — TRIAL ROUND 141: the single-live-Officer law at
 * MEMBER CREATION.
 *
 * Alpha.6 routing resolves an approval leg only when EXACTLY ONE live member
 * matches the Blueprint's Officer template (`alpha6/assigned-officer-facts.ts`
 * — zero or several is a refusal, `holdCode: officer-ambiguous`). That
 * refusal is correct: a reviewer picked by row order would be a fabricated
 * authority. On its own, though, it leaves the Team unrecoverable, because a
 * SECOND Officer minted through `team_create_member` is born CREATED and the
 * frozen §29 FSM has no CREATED -> ARCHIVED edge — the duplicate cannot be
 * archived away through any product path, while its mere existence holds every
 * approval route forever (round-141 live evidence: `inst-1dt5ld006rt6`).
 *
 * The law enforced here is therefore an ADMISSION law, not a lifecycle change:
 * a create-member request that would mint a second live Officer is refused
 * BEFORE the ActivationProvider runs, with zero durable effect. Replacing an
 * Officer stays the documented two-step procedure (archive the incumbent
 * SETTLED -> ARCHIVED, then create the replacement — the C4/C5 sequence the
 * live trial executed).
 *
 * The predicate is deliberately the SAME "live" set the control plane uses at
 * execution and admission time (`CREATED | RUNNING | SETTLED` — "not revoked
 * and not terminal", not "currently executing"), so creation and routing can
 * never disagree about how many Officers exist. The Leader's durable child
 * session IS the team root and is never an Officer row, even if a forged row
 * carried the Officer template.
 *
 * @module @dsh-agent-team/runtime/alpha6/officer-admission-guard
 */
/** The typed refusal reason carried in the error details. */
export const REVIEW_OFFICER_ALREADY_LIVE_REASON = 'review-officer-already-live';
/**
 * The work-accepting (live) lifecycle set — the SAME set the control plane
 * uses (`GUARD_LIVE_LIFECYCLES` / `LEG_OWNER_LIVE_LIFECYCLES`): "live" means
 * not revoked and not terminal. ARCHIVED/DISPOSED and an absent/corrupt value
 * are NOT live.
 */
export const REVIEW_OFFICER_LIVE_LIFECYCLES = ['CREATED', 'RUNNING', 'SETTLED'];
/**
 * Scan the team's member rows for live instances of the Officer template.
 * Returns them in repository order; an EMPTY array means "no incumbent" (the
 * creation is allowed). Pure: no I/O, no throw on a corrupt row — a row whose
 * lifecycle is absent or unknown is simply not live.
 */
export function liveOfficersOf(rows, query) {
    const live = [];
    for (const row of rows) {
        if (String(row.templateId) !== query.officerTemplateId)
            continue;
        if (typeof row.lifecycle !== 'string')
            continue;
        if (!REVIEW_OFFICER_LIVE_LIFECYCLES.includes(row.lifecycle))
            continue;
        // The Leader's durable child session is the team root; it is never the
        // Officer even if a row were forged with the Officer template.
        if (String(row.childSessionId) === query.rootSessionId)
            continue;
        const instanceId = String(row.instanceId ?? '');
        if (instanceId.length === 0)
            continue;
        live.push({ instanceId, lifecycle: row.lifecycle });
    }
    return live;
}
//# sourceMappingURL=officer-admission-guard.js.map