/**
 * r141-officer-admission-guard.test.ts — TRIAL ROUND 141: the single-live-
 * Officer law at member creation (the `officer-ambiguous` deadlock fix).
 *
 * Why this exists (live evidence, round 141): an explicit `team_create_member`
 * for the Officer template minted a SECOND Officer row (`inst-1dt5ld006rt6`).
 * From that row on, every approval route refused with
 * `review-held / holdCode: officer-ambiguous` ("2 active instances match the
 * Officer template"), and the duplicate could not be removed through the
 * product at all: it was CREATED, and the frozen §29 FSM has no
 * CREATED -> ARCHIVED edge. The Team could neither route an ask nor clean up.
 *
 * The fix pinned here: the creation guard refuses BEFORE any activation when
 * a live Officer already exists. These are the pure predicate's legs:
 *   1. one live CREATED / RUNNING / SETTLED Officer is found (creation refused);
 *   2. ARCHIVED and DISPOSED rows are NOT live (a replacement is allowed);
 *   3. an absent / corrupt lifecycle value is NOT live (no throw, fail-safe);
 *   4. a different template id is never the Officer;
 *   5. the Leader's row (childSessionId === root) is never the Officer;
 *   6. two live rows are BOTH reported (the caller refuses on `length >= 1`,
 *      never picking a winner);
 *   7. a row without an instance id cannot be refused on (skipped).
 */
import { describe, expect, it } from 'vitest'
import {
  liveOfficersOf,
  REVIEW_OFFICER_ALREADY_LIVE_REASON,
  REVIEW_OFFICER_LIVE_LIFECYCLES,
} from '../alpha6/officer-admission-guard.js'

const ROOT = 'session-r141-guard-root'
const QUERY = { rootSessionId: ROOT, officerTemplateId: 'officer' } as const

function row(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    instanceId: 'inst-1officer',
    templateId: 'officer',
    childSessionId: 'session-team-child-officer',
    lifecycle: 'CREATED',
    ...overrides,
  }
}

describe('r141 officer admission guard', () => {
  it('1. the live set is exactly CREATED | RUNNING | SETTLED', () => {
    expect([...REVIEW_OFFICER_LIVE_LIFECYCLES]).toEqual(['CREATED', 'RUNNING', 'SETTLED'])
    for (const lifecycle of REVIEW_OFFICER_LIVE_LIFECYCLES) {
      const live = liveOfficersOf([row({ lifecycle })], QUERY)
      expect(live).toHaveLength(1)
      expect(live[0]).toEqual({ instanceId: 'inst-1officer', lifecycle })
    }
  })

  it('2. ARCHIVED and DISPOSED rows are not live (a replacement is allowed)', () => {
    expect(liveOfficersOf([row({ lifecycle: 'ARCHIVED' })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ lifecycle: 'DISPOSED' })], QUERY)).toEqual([])
  })

  it('3. an absent or corrupt lifecycle is not live and never throws', () => {
    expect(liveOfficersOf([row({ lifecycle: undefined })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ lifecycle: 'BOGUS' })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ lifecycle: 42 })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ lifecycle: null })], QUERY)).toEqual([])
  })

  it('4. a different template id is never the Officer', () => {
    expect(liveOfficersOf([row({ templateId: 'worker' })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ templateId: 'leader' })], QUERY)).toEqual([])
  })

  it('5. the Leader row (childSessionId === root) is never the Officer', () => {
    expect(liveOfficersOf([row({ childSessionId: ROOT })], QUERY)).toEqual([])
  })

  it('6. two live rows are both reported — the caller refuses, never picks', () => {
    const live = liveOfficersOf(
      [
        row({ instanceId: 'inst-a', lifecycle: 'CREATED' }),
        row({ instanceId: 'inst-b', lifecycle: 'SETTLED' }),
      ],
      QUERY,
    )
    expect(live.map((entry) => entry.instanceId)).toEqual(['inst-a', 'inst-b'])
    expect(live.length >= 1).toBe(true)
  })

  it('7. a row without an instance id is skipped (unaddressable)', () => {
    expect(liveOfficersOf([row({ instanceId: '' })], QUERY)).toEqual([])
    expect(liveOfficersOf([row({ instanceId: undefined })], QUERY)).toEqual([])
  })

  it('8. the refusal reason is the stable typed token', () => {
    expect(REVIEW_OFFICER_ALREADY_LIVE_REASON).toBe('review-officer-already-live')
  })
})
