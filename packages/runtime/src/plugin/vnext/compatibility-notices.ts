/**
 * ISSUE #825 (round 136) — the compatibility-visible NOTICE projection.
 *
 * The durable compatibility row carries a `bootWarnings` outcomes list: boot-time
 * statements that do NOT change the verdict (e.g. `REVIEW_ROUTING_INACTIVE` — the
 * Officer exists, but this HOST did not opt into Alpha.6 review routing, so no
 * review plane exists and an ordinary ask is held on the ordinary path). A
 * statement of that kind must be VISIBLE on the public compatibility surface
 * (`compatibility.get`), not only in the storage row: otherwise "no review plane"
 * is indistinguishable from "nothing to say", and the operator cannot tell
 * "no Officer" from "the Officer refused".
 *
 * Pure, defensive: unknown shapes are dropped, never trusted; a notice NEVER
 * changes the verdict's status/counts (it is a statement, not a weakening).
 *
 * @module @dsh-agent-team/runtime/plugin/vnext/compatibility-notices
 */

/** One projected notice: the known string fields of a `bootWarnings` entry. */
export type CompatibilityNotice = Readonly<Record<string, string>>

/** The known (all-string) fields of a durable `bootWarnings` entry. */
const NOTICE_FIELDS = ['name', 'reason', 'templateId', 'blueprintRevision', 'sessionId', 'detail'] as const

/**
 * Project the durable `bootWarnings` outcome into remote-safe notices.
 *
 * @param outcomes - the durable compatibility record's `outcomes` block.
 * @returns the notices that carry a `code`; anything else is dropped.
 */
export function compatibilityNoticesOf(
  outcomes: Readonly<Record<string, unknown>>,
): readonly CompatibilityNotice[] {
  const raw = outcomes['bootWarnings']
  if (!Array.isArray(raw)) return []
  const out: CompatibilityNotice[] = []
  for (const entry of raw) {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
    const record = entry as Record<string, unknown>
    const code = record['code']
    if (typeof code !== 'string') continue
    const notice: Record<string, string> = { code }
    for (const field of NOTICE_FIELDS) {
      const value = record[field]
      if (typeof value === 'string') notice[field] = value
    }
    out.push(notice)
  }
  return out
}
