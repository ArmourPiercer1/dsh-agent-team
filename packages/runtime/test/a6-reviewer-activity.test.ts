/**
 * Alpha.6 — the reviewer's durable activity edges (`alpha6/reviewer-activity.ts`).
 *
 * The r141 trial measured the defect this lane exists for: an Officer that had
 * really reviewed and decided asks still had `lifecycle: "CREATED"` on its
 * durable row, because a review-only member never receives a work unit and the
 * work chain is the only place that committed §29 edges. `team_archive_member`
 * then refused with `LIFECYCLE_ILLEGAL_STATE` ("CREATED -> ARCHIVED illegal;
 * legal targets [RUNNING, DISPOSED]"), so "Officer death -> relaunch" was
 * unreachable.
 *
 * These legs pin the lane's contract on its own (the root wiring calls it from
 * the two Host turn boundaries):
 *
 *   1. ADMIT_WORK commits CREATED -> RUNNING through the CAS port;
 *   2. SETTLE commits RUNNING -> SETTLED;
 *   3. SETTLED -> RUNNING is legal again (the post-turn rescan may deliver a
 *      follow-up wake in the SAME session, §30.3);
 *   4. an already-correct state is a no-op (no commit);
 *   5. an illegal edge (e.g. CREATED -> SETTLED) is refused WITHOUT a commit —
 *      the lane must never ask the domain for an edge it would reject;
 *   6. a lost CAS / durable fault is `not-committed` and NEVER throws — a
 *      review turn must not fail because its bookkeeping did;
 *   7. the Leader row (no lifecycle) and a missing row are `no-member-row`.
 *
 * The CAS assertion is the one that matters for the trial: the commit carries
 * the activityVersion that was JUST read, so a concurrent writer that moved the
 * row first makes the commit fail instead of overwriting it.
 */
import { describe, expect, it } from 'vitest'
import { commitReviewerActivity } from '../alpha6/reviewer-activity.js'
import type { ReviewerActivityPorts } from '../alpha6/reviewer-activity.js'

const ROOT = 'session-658dc622-99bb-4d18-a6ef-7f607bff39ee'
const OFFICER = 'inst-1pjrsz90tou5'

interface CommitCall {
  readonly rootSessionId: string
  readonly instanceId: string
  readonly expectedActivityVersion: number
  readonly from: string
  readonly operation: string
  readonly to: string
}

/**
 * A world with one durable-looking row and a recording CAS port. `fail` makes
 * the commit reject (a lost CAS / durable fault); `rows` is mutated ONLY by the
 * commit, exactly like the real repository (the caller re-reads the row).
 */
function world(
  lifecycle: string | null,
  options: { readonly fail?: boolean; readonly activityVersion?: number } = {},
) {
  const calls: CommitCall[] = []
  const state = { lifecycle, activityVersion: options.activityVersion ?? 1 }
  const ports: ReviewerActivityPorts = {
    readMember: (rootSessionId, instanceId) =>
      rootSessionId === ROOT && instanceId === OFFICER && state.lifecycle !== null
        ? { lifecycle: state.lifecycle, activityVersion: state.activityVersion }
        : undefined,
    commitTransition: async (args) => {
      calls.push({ ...args })
      if (options.fail === true) throw new Error('RECORD_DUPLICATE: cas-mismatch')
      state.lifecycle = args.to
      state.activityVersion += 1
    },
  }
  return { ports, calls, state }
}

describe('Alpha.6 reviewer activity — the two §29 edges a review turn commits', () => {
  it('1/2. ADMIT_WORK commits CREATED -> RUNNING, SETTLE commits RUNNING -> SETTLED', async () => {
    const w = world('CREATED')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('committed')
    expect(w.state.lifecycle).toBe('RUNNING')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'SETTLE' })).toBe('committed')
    expect(w.state.lifecycle).toBe('SETTLED')
    expect(w.calls).toEqual([
      { rootSessionId: ROOT, instanceId: OFFICER, expectedActivityVersion: 1, from: 'CREATED', operation: 'ADMIT_WORK', to: 'RUNNING' },
      { rootSessionId: ROOT, instanceId: OFFICER, expectedActivityVersion: 2, from: 'RUNNING', operation: 'SETTLE', to: 'SETTLED' },
    ])
  })

  it('3. a follow-up wake re-admits work: SETTLED -> RUNNING is legal (§30.3)', async () => {
    const w = world('SETTLED')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('committed')
    expect(w.state.lifecycle).toBe('RUNNING')
  })

  it('4. an already-correct state commits nothing (no generation churn)', async () => {
    const w = world('RUNNING')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('already-in-target')
    expect(w.calls).toEqual([])
  })

  it('5. an illegal edge is refused WITHOUT a commit (never asks the domain for a rejected edge)', async () => {
    // CREATED -> SETTLED is not an edge; a turn that ended before it started is
    // bookkeeping noise, not a reason to throw or to write.
    const w = world('CREATED')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'SETTLE' })).toBe('illegal-edge')
    expect(w.calls).toEqual([])
    expect(w.state.lifecycle).toBe('CREATED')
    // ARCHIVED is not a source for either operation; the lane leaves it alone.
    const archived = world('ARCHIVED')
    expect(await commitReviewerActivity(archived.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('illegal-edge')
    expect(archived.calls).toEqual([])
    // DISPOSED is terminal.
    const disposed = world('DISPOSED')
    expect(await commitReviewerActivity(disposed.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'SETTLE' })).toBe('illegal-edge')
    expect(disposed.calls).toEqual([])
  })

  it('6. a lost CAS / durable fault is not-committed and never throws', async () => {
    const w = world('CREATED', { fail: true })
    await expect(commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).resolves.toBe('not-committed')
    // The attempt carried the freshly read version (that is what makes the loss honest).
    expect(w.calls).toEqual([
      { rootSessionId: ROOT, instanceId: OFFICER, expectedActivityVersion: 1, from: 'CREATED', operation: 'ADMIT_WORK', to: 'RUNNING' },
    ])
    expect(w.state.lifecycle).toBe('CREATED')
  })

  it('7. the Leader row (no lifecycle) and an unknown row are no-member-row', async () => {
    const leader = world(null)
    expect(await commitReviewerActivity(leader.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('no-member-row')
    expect(leader.calls).toEqual([])
    const w = world('CREATED')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: 'inst-unknown', operation: 'ADMIT_WORK' })).toBe('no-member-row')
    expect(w.calls).toEqual([])
  })

  it('8. a corrupt lifecycle value is illegal-edge, not a crash (the matrix lookup is guarded)', async () => {
    const w = world('BOGUS')
    expect(await commitReviewerActivity(w.ports, { rootSessionId: ROOT, instanceId: OFFICER, operation: 'ADMIT_WORK' })).toBe('illegal-edge')
    expect(w.calls).toEqual([])
  })
})
