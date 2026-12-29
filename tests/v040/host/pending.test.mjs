/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"pending","evidence":["test:pass"],"tests":[
  ["v040-r51-pending-1","pending reads are passive and stale callbacks have no effect","A pending query stays passive and each active listener can be withdrawn safely"],
  ["v040-r51-pending-2","wait reacts to replacement and dynamically added ready sources","A pending query stays passive and each active listener can be withdrawn safely"],
  ["v040-r51-pending-3","shares listeners across waits and releases on abort, expiry, and last exit","A pending query stays passive and each active listener can be withdrawn safely"],
  ["v040-r51-pending-4","source errors are never pending and failed subscription rolls back","A pending query stays passive and each active listener can be withdrawn safely"],
  ["v040-r51-pending-5","isolates observer errors and tolerates reentrant membership changes","A pending query stays passive and each active listener can be withdrawn safely"],
  ["v040-r51-pending-6","close clears listeners and invalid callbacks are rejected","A pending query stays passive and each active listener can be withdrawn safely"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { createPending } from '../../../packages/runtime/src/composition/pending.ts'
import { createWorkQueries } from '../../../packages/runtime/src/application/work-queries.ts'

function makeSource(initial = false) {
  let pending = initial, lastWake = null
  const listeners = new Set()
  return {
    api: { pending: () => pending, subscribe(wake) { lastWake = wake; listeners.add(wake); return () => { listeners.delete(wake) } } },
    set: value => { pending = value },
    fire: stale => stale ? lastWake?.() : [...listeners].forEach(wake => wake()),
    get listeners() { return listeners.size },
  }
}

function makeTimer() {
  let sequence = 0
  const timers = new Map()
  return {
    after(milliseconds, run) { const id = ++sequence; timers.set(id, { milliseconds, run }); return () => { timers.delete(id) } },
    runNext() { const next = timers.entries().next().value; if (next === undefined) return false; const [id, timer] = next; timers.delete(id); timer.run(); return true },
    get size() { return timers.size },
  }
}

function harness(approvals) {
  const timer = makeTimer()
  return { timer, queries: createWorkQueries({
    work: { get: () => null, result: () => null }, messages: { query: () => ({ messages: [] }) }, approvals,
    wakes: { subscribe: () => () => {} }, timer,
  }) }
}

test('pending reads are passive and stale callbacks have no effect', () => {
  const agg = createPending(), first = makeSource(), second = makeSource()
  const stopFirst = agg.add('member', first.api)
  let wakes = 0
  const stop = agg.subscribe(() => { wakes += 1 })
  first.set(true)
  assert.equal(agg.pending(), true); assert.equal(wakes, 0)
  first.fire(); assert.equal(wakes, 1)
  const stopSecond = agg.add('member', second.api)
  assert.equal(first.listeners, 0)
  stopFirst()
  second.set(true); second.fire()
  assert.equal(agg.pending(), true); assert.equal(wakes, 2)
  first.fire(true); assert.equal(wakes, 2)
  stopSecond(); stop(); assert.equal(second.listeners, 0)
})

test('wait reacts to replacement and dynamically added ready sources', async () => {
  const agg = createPending(), oldSource = makeSource(), fresh = makeSource()
  const stopOld = agg.add('a', oldSource.api)
  const { queries, timer } = harness(agg)
  const first = queries.wait({ after: 0, timeoutMs: 1000 })
  const stopFresh = agg.add('a', fresh.api)
  stopOld()
  assert.equal(oldSource.listeners, 0); assert.equal(fresh.listeners, 1)
  fresh.set(true); fresh.fire()
  assert.deepEqual(await first, { reason: 'approval', message: null, cursor: 0 })
  assert.equal(fresh.listeners, 0); stopFresh()
  const ready = makeSource(true)
  const second = queries.wait({ after: 3, timeoutMs: 1000 })
  const stopReady = agg.add('b', ready.api)
  assert.deepEqual(await second, { reason: 'approval', message: null, cursor: 3 })
  assert.equal(ready.listeners, 0); assert.equal(timer.size, 0)
  stopReady()
})

test('shares listeners across waits and releases on abort, expiry, and last exit', async () => {
  const agg = createPending(), member = makeSource()
  agg.add('member', member.api)
  const { queries, timer } = harness(agg), abort = new AbortController()
  const cancelled = queries.wait({ after: 0, timeoutMs: 100, abort: abort.signal })
  const expiring = queries.wait({ after: 0, timeoutMs: 50 })
  const live = queries.wait({ after: 0, timeoutMs: 500 })
  assert.equal(member.listeners, 1); assert.equal(timer.size, 3)
  abort.abort()
  assert.deepEqual(await cancelled, { reason: 'aborted', message: null, cursor: 0 })
  assert.equal(member.listeners, 1); assert.equal(timer.size, 2)
  assert.equal(timer.runNext(), true)
  assert.deepEqual(await expiring, { reason: 'timeout', message: null, cursor: 0 })
  assert.equal(member.listeners, 1); assert.equal(timer.size, 1)
  member.set(true); member.fire()
  assert.deepEqual(await live, { reason: 'approval', message: null, cursor: 0 })
  assert.equal(member.listeners, 0); assert.equal(timer.size, 0)
})

test('source errors are never pending and failed subscription rolls back', () => {
  const agg = createPending(), healthy = makeSource(), broken = {
    pending() { throw new Error('boom') },
    subscribe() { throw new Error('listen failed') },
  }
  agg.add('healthy', healthy.api)
  const stopBroken = agg.add('broken', broken)
  assert.throws(() => agg.pending(), /boom/)
  assert.throws(() => agg.subscribe(() => {}), /listen failed/)
  assert.equal(healthy.listeners, 0); stopBroken()
  const malformed = { pending: () => 'yes', subscribe: () => () => {} }, stopMalformed = agg.add('malformed', malformed)
  assert.throws(() => agg.pending(), /boolean/)
  stopMalformed()
  const cleanupless = { pending: () => false, subscribe: () => null }
  const stopCleanupless = agg.add('cleanup', cleanupless)
  assert.throws(() => agg.subscribe(() => {}), /cleanup/)
  assert.equal(healthy.listeners, 0); stopCleanupless()
  const stop = agg.subscribe(() => {}); assert.equal(healthy.listeners, 1)
  stop(); assert.equal(healthy.listeners, 0)
})

test('isolates observer errors and tolerates reentrant membership changes', () => {
  const agg = createPending(), first = makeSource(), late = makeSource(true)
  let calls = 0, stopFirst, stopBad
  stopBad = agg.subscribe(() => { throw new Error('observer failed') })
  const stop = agg.subscribe(() => {
    calls += 1
    stopBad(); stopFirst()
    agg.add('late', late.api)
  })
  stopFirst = agg.add('first', first.api); first.fire()
  assert.equal(calls, 1); assert.equal(first.listeners, 0); assert.equal(late.listeners, 1)
  stop(); assert.equal(late.listeners, 0)
})

test('close clears listeners and invalid callbacks are rejected', () => {
  const agg = createPending(), member = makeSource(true)
  assert.throws(() => agg.add('bad', null), TypeError); assert.throws(() => agg.subscribe(null), TypeError)
  const stop = agg.add('member', member.api); agg.subscribe(() => {})
  assert.equal(member.listeners, 1)
  agg.close(); agg.close()
  assert.equal(member.listeners, 0); assert.equal(agg.pending(), false)
  const after = makeSource(true); agg.add('after', after.api)
  assert.equal(after.listeners, 0)
  stop()
})
