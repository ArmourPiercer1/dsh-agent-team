import { describe, expect, it } from 'vitest'
import { createReviewWakeDelivery, renderReviewWake } from '../review-wake/delivery.js'
import type { ReviewWakeDeliverEffect } from '../review-wake/delivery.js'

const effect: ReviewWakeDeliverEffect = {
  kind: 'deliver-wake',
  key: { rootSessionId: 'root-a6-pr4', reviewerInstanceId: 'inst-officer-a6-pr4', sessionGeneration: 2 },
  wakeId: 'wake-a6-pr4-1',
  workFingerprint: 'fp-a6-pr4',
}

describe('A6-PR4 review wake delivery seam', () => {
  it('renders a deterministic token-leading, non-authority hint', () => {
    const text = renderReviewWake(effect)
    expect(text.startsWith('[team-review-wake wakeId=wake-a6-pr4-1]')).toBe(true)
    expect(text).toContain('team_list_pending_control')
    expect(text).toContain('team_resolve_control')
    expect(text).not.toContain('allow')
    expect(renderReviewWake(effect)).toBe(text)
  })

  it('carries the exact request ids a delegated reviewer must resolve', () => {
    const text = renderReviewWake({ ...effect, requestIds: ['ctrl-a6-1', 'ctrl-a6-2'] })
    expect(text).toContain('requestId:')
    expect(text).toContain('- ctrl-a6-1')
    expect(text).toContain('- ctrl-a6-2')
  })

  // ROUND 151: the wake carries ids only (ADR-A6-1), so the rows behind them
  // are the Officer's only source of subject/tool/kind. R149 run 2 measured an
  // Officer handoff in 3.9 s whose stated reason was "only the requestId was
  // provided", after reading round 141's "re-inspecting the case first is not
  // required" + "may be Leader-only for a delegated reviewer". These pins keep
  // the one disclosed read and the handoff cost in the text.
  it('points the assigned reviewer at its own pending rows (R151)', () => {
    const text = renderReviewWake({ ...effect, requestIds: ['ctrl-a6-1'] })
    expect(text).toContain('scoped to YOU as the assigned reviewer')
    expect(text).toContain('requester, subject, tool, kind')
    expect(text).not.toContain('re-inspecting the case first is not required')
    expect(text).not.toContain('may be Leader-only for a delegated reviewer')
    expect(text).toContain('a handoff moves the wait to the Leader')
    expect(text).not.toContain('allow')
  })

  it('keeps the full wakeId in the token so Inbox identity never truncates', () => {
    const longId = `wake-${'x'.repeat(220)}`
    const text = renderReviewWake({ ...effect, wakeId: longId })
    expect(text).toContain(`wakeId=${longId}]`)
    expect(text).not.toContain('…')
  })

  it('forwards exactly the key, wakeId and rendered text to the port', async () => {
    const seen: unknown[] = []
    const deliver = createReviewWakeDelivery(async (input) => { seen.push(input) })
    await deliver(effect)
    expect(seen).toEqual([{
      key: effect.key,
      wakeId: effect.wakeId,
      text: renderReviewWake(effect),
    }])
  })

  it('propagates a port failure so queued can be released', async () => {
    const deliver = createReviewWakeDelivery(async () => { throw new Error('inbox unavailable') })
    await expect(deliver(effect)).rejects.toThrow('inbox unavailable')
  })

  it('rejects malformed wake effects without calling the port', async () => {
    let called = false
    const deliver = createReviewWakeDelivery(async () => { called = true })
    await expect(deliver({ ...effect, wakeId: '' })).rejects.toThrow('wakeId')
    expect(called).toBe(false)
  })
})
