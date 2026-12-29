/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"review-summary","evidence":["test:pass"],"tests":[
  ["v040-r51-review-summary-1","aggregates pending and resolved with stable safe projection","Independent sources cannot invent authoritative counts or duplicate an approval"],
  ["v040-r51-review-summary-2","flags conflicts and never reports zero for incomplete snapshots","Independent sources cannot invent authoritative counts or duplicate an approval"],
  ["v040-r51-review-summary-3","routes detail by requester and forwards subscriptions cleanly","Independent sources cannot invent authoritative counts or duplicate an approval"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createReviewSummary } from '../../../packages/runtime/src/composition/review-summary.ts'

const card = (id, requester, status = 'pending', execution = 'unconsumed', tool = 'bash') => ({
  id, requester, revision: 1, generation: 1, tool, summary: `summary:${id}`, deadline: 100, status, execution,
})
const make = (pending = [], resolved = [], detail = () => null, register = () => () => {}) => ({
  decisions: () => ({ pending, resolved }), detail, subscribe: register,
})

test('aggregates pending and resolved with stable safe projection', () => {
  const firstPending = [card('b', 'ann'), card('a', 'bob')]
  firstPending[0] = { ...firstPending[0], payload: { secret: 'raw' } }
  const secondPending = [card('c', 'bob'), card('a', 'bob')]
  const secondResolved = [
    card('g', 'bob', 'revoked'), card('e', 'bob', 'consumed', 'unknown'),
    card('f', 'bob', 'expired'), card('d', 'ann', 'denied'),
  ]
  const aggregate = createReviewSummary([
    make(firstPending, [card('d', 'ann', 'denied')]), make(secondPending, secondResolved),
  ])
  let view = aggregate.read()
  assert.equal(view.complete, true)
  assert.deepEqual(view.pending.map(item => item.id), ['a', 'b', 'c'])
  assert.deepEqual(view.resolved.map(item => [item.id, item.status, item.execution]), [
    ['d', 'denied', 'unconsumed'], ['e', 'consumed', 'unknown'],
    ['f', 'expired', 'unconsumed'], ['g', 'revoked', 'unconsumed'],
  ])
  assert.equal('payload' in view.pending[1], false)
  assert.equal(view.pendingCount, 3)
  assert.equal(view.resolvedCount, 4)
  firstPending.reverse()
  view = aggregate.read()
  assert.deepEqual(view.pending.map(item => item.id), ['a', 'b', 'c'])
})

test('flags conflicts and never reports zero for incomplete snapshots', () => {
  const ann = make([card('same', 'ann', 'pending', 'unconsumed', 'bash')])
  const bob = make([card('same', 'ann', 'pending', 'unconsumed', 'read')])
  let stale = false
  const controlled = make([], [])
  const unavailable = {
    ...controlled,
    decisions: () => {
      if (stale) throw new Error('stale session')
      return { pending: [], resolved: [] }
    },
  }
  const aggregate = createReviewSummary([ann, bob, unavailable])
  let view = aggregate.read()
  assert.equal(view.complete, false)
  assert.deepEqual(view.conflicts, ['same'])
  assert.deepEqual(view.pending, [])
  assert.equal(view.pendingCount, null)
  assert.equal(view.resolvedCount, null)
  stale = true
  view = createReviewSummary([unavailable]).read()
  assert.equal(view.complete, false)
  assert.equal(view.unavailable, 1)
  assert.equal(view.pendingCount, null)
  assert.deepEqual(view.pending, [])
})

test('routes detail by requester and forwards subscriptions cleanly', () => {
  let push
  const ann = make([card('q', 'ann')], [], id => id === 'q' ? card('q', 'ann') : null)
  const bob = make([card('q', 'bob')], [], id => id === 'q' ? card('q', 'bob') : null, wake => {
    push = wake
    return () => { push = undefined }
  })
  const aggregate = createReviewSummary([ann, bob])
  assert.equal(aggregate.detail('bob', 'q')?.requester, 'bob')
  assert.equal(aggregate.detail('ann', 'q')?.requester, 'ann')
  assert.equal(aggregate.detail('eve', 'q'), null)
  let count = 0
  const stop = aggregate.subscribe(() => { count++ })
  const current = push
  assert.equal(typeof current, 'function')
  current()
  assert.equal(count, 1)
  stop()
  current()
  assert.equal(count, 1)
  assert.equal(push, undefined)
})
