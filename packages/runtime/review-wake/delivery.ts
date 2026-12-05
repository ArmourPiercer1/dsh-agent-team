/**
 * Alpha.6 PR4 (delivery slice) — the generic Review Wake delivery seam.
 *
 * The coordinator emits a `deliver-wake` EFFECT; this module turns that
 * effect into one deterministic, non-authority model-visible hint and hands
 * it to a caller-supplied delivery port. It performs no I/O itself, writes no
 * TeamDomain state, and never names an approval decision. The durable case
 * ledger and the restricted review list remain the authority.
 *
 * The real Host adapter (DSH Inbox / followup-steer) is wired in PR6; this
 * seam is deliberately small so the adapter can be swapped without changing
 * the coordinator or the text.
 *
 * @module @dsh-agent-team/runtime/review-wake/delivery
 */
import type { ReviewWakeEffect, ReviewWakeKey } from './types.js'

export interface ReviewWakeDeliveryInput {
  readonly key: ReviewWakeKey
  readonly wakeId: string
  readonly text: string
}

export interface ReviewWakeDeliveryPort {
  (input: ReviewWakeDeliveryInput): Promise<void>
}

export type ReviewWakeDeliverEffect = Extract<ReviewWakeEffect, { kind: 'deliver-wake' }>

const WAKE_ID_MAX = 1024
const ROOT_ID_MAX = 256
const INSTANCE_ID_MAX = 256

function boundedId(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`review-wake: ${field} must be a non-empty string`)
  }
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

/**
 * The token is the ONLY Inbox identity: `has()` matches this exact string.
 * Truncating it would make every probe answer false and re-deliver forever, so
 * an over-long id is a typed refusal, never a shortened token.
 */
function exactId(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new TypeError(`review-wake: ${field} must be a non-empty string`)
  }
  if (value.length > max) {
    throw new TypeError(`review-wake: ${field} exceeds ${String(max)} characters`)
  }
  return value
}

/**
 * Render ONE wake hint. The token-leading line is stable for the same
 * `wakeId`, so a redelivery is recognizable; the text never contains a
 * decision, case payload, or tool authority.
 */
export function renderReviewWake(effect: ReviewWakeDeliverEffect): string {
  const wakeId = exactId(effect.wakeId, 'wakeId', WAKE_ID_MAX)
  const rootSessionId = boundedId(effect.key.rootSessionId, 'rootSessionId', ROOT_ID_MAX)
  const reviewerInstanceId = boundedId(effect.key.reviewerInstanceId, 'reviewerInstanceId', INSTANCE_ID_MAX)
  return [
    `[team-review-wake wakeId=${wakeId}]`,
    'New review work is ready.',
    '',
    `reviewer: ${reviewerInstanceId}`,
    `rootSession: ${rootSessionId}`,
    ...(effect.requestIds === undefined || effect.requestIds.length === 0
      ? ['Read your current review tasks with `team_list_pending_control`, then decide or escalate with `team_resolve_control`.']
      : [
          'requestId:',
          ...effect.requestIds.slice(0, 32).map((requestId) => `- ${boundedId(requestId, 'requestId', WAKE_ID_MAX)}`),
          // ROUND 141: being the assigned reviewer IS the authority to act on
          // these legs, and the first decision is authoritative. The earlier
          // text only said "decide or escalate", so a woken Officer that read
          // `reviewAuthority: leader` on the durable row concluded it had no
          // standing and went investigating the case instead (nine steps, four
          // refused shell calls). Say the standing, say the refusal, say the
          // escalation path.
          //
          // ROUND 151: this wake carries ids only BY DESIGN (ADR-A6-1: the
          // coordinator owns no case payload), so the rows behind the ids are
          // the only place the subject/tool/kind can come from. Round 141 also
          // said "re-inspecting the case first is not required" and warned that
          // `team_list_pending_control` "may be Leader-only for a delegated
          // reviewer" — which is stale since A6-PR5 (the assigned reviewer
          // lists exactly its own legs). A real Officer read the two sentences
          // together and handed the leg back in 3.9 s with
          // "only the requestId was provided — no summary, toolName, kind, or
          // authority scope" (R149 run 2, ledger seq 24). So: name the ONE read
          // that fills the gap, keep "no wider investigation", and say what a
          // handoff actually costs (the leg moves to a Leader who may be
          // mid-turn — R149-D1).
          'You are the assigned reviewer for these legs: `team_resolve_control` with the EXACT requestId above is yours to decide; the FIRST decision on a leg is authoritative (a later attempt is refused `CONTROL_REQUEST_DECIDED`).',
          'The wake carries the ids, not the case: what a leg is about — requester, subject, tool, kind and the `reviewAuthority` scope — is one read away, because `team_list_pending_control` is scoped to YOU as the assigned reviewer and returns exactly these pending rows. Call it once, then decide; no wider investigation of the case is needed.',
          '`handoff` (transfer the current leg to the Leader) and `escalate` are for a case genuinely outside your role: a handoff moves the wait to the Leader, who may be mid-turn, so that route can take much longer than deciding here.',
        ]),
  ].join('\n')
}

/**
 * Bind the coordinator's delivery effect to one port. A port rejection
 * PROPAGATES: the coordinator's `delivery-failed` transition is what releases
 * `queued`, and this seam must not swallow that signal.
 */
export function createReviewWakeDelivery(port: ReviewWakeDeliveryPort): (effect: ReviewWakeDeliverEffect) => Promise<void> {
  if (typeof port !== 'function') {
    throw new TypeError('review-wake: a delivery port function is required')
  }
  return async (effect) => {
    await port({
      key: effect.key,
      wakeId: effect.wakeId,
      text: renderReviewWake(effect),
    })
  }
}
