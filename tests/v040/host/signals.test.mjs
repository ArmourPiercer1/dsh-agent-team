/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"signals","evidence":["test:pass"],"tests":[
  ["v040-r51-signals-1","a successful commit wakes subscribers in a microtask and can be reread","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-2","a rolled-back transaction does not wake subscribers","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-3","read-only transactions do not wake subscribers","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-4","unsubscribe prevents later wakes","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-5","dispose cancels queued wakes and timers and blocks later signals","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-6","clock and timer run and cancel on the signal instance","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-7","separate team signal instances do not cross-wake","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-8","multiple commits in one turn coalesce into one wake","Observers see committed changes, clean up subscriptions and stop on release"],
  ["v040-r51-signals-9","a throwing subscriber does not block other subscribers","Observers see committed changes, clean up subscriptions and stop on release"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createSignals } from '../../../packages/runtime/src/composition/signals.ts'
import { newHome, requireHome } from '../support/home.mjs'

async function team(t, purpose) {
  const home = await newHome(purpose)
  const workspace = await newHome('signals-work')
  let store, signals
  t.after(async () => {
    signals?.dispose()
    try { store?.close() } finally {
      for (const dir of [home, workspace]) await rm(await requireHome(dir), { recursive: true })
    }
  })
  store = openStore({ home, workspace, mode: 'initialize' })
  signals = createSignals(store.repository)
  return { store, signals }
}

test('a successful commit wakes subscribers in a microtask and can be reread', async (t) => {
  const { signals } = await team(t, 'signals-commit')
  let wakes = 0
  const stop = signals.subscribe(() => { wakes += 1 })
  const created = signals.repository.transaction((tx) => tx.create('signal-commit', { count: 0 }))
  assert.equal(created.subject, 'signal-commit')
  assert.equal(wakes, 0)
  await Promise.resolve()
  assert.equal(wakes, 1)
  const read = signals.repository.transaction((tx) => tx.get('signal-commit'))
  assert.equal(read?.revision, created.revision)
  assert.deepEqual(read?.value, { count: 0 })
  stop()
})

test('a rolled-back transaction does not wake subscribers', async (t) => {
  const { signals } = await team(t, 'signals-rollback')
  let wakes = 0
  signals.subscribe(() => { wakes += 1 })
  assert.throws(() => signals.repository.transaction((tx) => {
    tx.create('rolled-back', { count: 1 })
    throw new Error('abort transaction')
  }), /abort transaction/)
  await Promise.resolve()
  assert.equal(wakes, 0)
  assert.equal(signals.repository.transaction((tx) => tx.get('rolled-back')), null)
})

test('read-only transactions do not wake subscribers', async (t) => {
  const { signals } = await team(t, 'signals-read')
  let wakes = 0
  signals.subscribe(() => { wakes += 1 })
  assert.equal(signals.repository.transaction((tx) => tx.get('missing-subject')), null)
  await Promise.resolve()
  assert.equal(wakes, 0)
})

test('unsubscribe prevents later wakes', async (t) => {
  const { signals } = await team(t, 'signals-cancel')
  let wakes = 0
  const stop = signals.subscribe(() => { wakes += 1 })
  stop()
  stop()
  signals.repository.transaction((tx) => tx.create('cancelled', { count: 0 }))
  await Promise.resolve()
  assert.equal(wakes, 0)
})

test('dispose cancels queued wakes and timers and blocks later signals', async (t) => {
  const { signals } = await team(t, 'signals-dispose')
  const events = []
  signals.subscribe(() => events.push('wake'))
  const cancel = signals.timer.after(0, () => events.push('individual-timer'))
  cancel()
  signals.timer.after(0, () => events.push('pending-timer'))
  signals.repository.transaction((tx) => tx.create('before-dispose', { count: 0 }))
  signals.dispose()
  signals.dispose()
  signals.subscribe(() => events.push('late'))
  assert.throws(() => signals.repository.transaction((tx) => tx.create('after-dispose', { count: 0 })), /disposed/)
  await Promise.resolve()
  await new Promise((resolve) => setTimeout(resolve, 15))
  assert.deepEqual(events, [])
})

test('clock and timer run and cancel on the signal instance', async (t) => {
  const { signals } = await team(t, 'signals-clock')
  assert.equal(Number.isFinite(signals.clock.now()), true)
  let runs = 0
  await new Promise((resolve) => {
    signals.timer.after(0, () => {
      runs += 1
      resolve()
    })
  })
  assert.equal(runs, 1)
  let cancelled = 0
  const cancel = signals.timer.after(0, () => { cancelled += 1 })
  cancel()
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(cancelled, 0)
})

test('separate team signal instances do not cross-wake', async (t) => {
  const { store } = await team(t, 'signals-isolation')
  const first = createSignals(store.repository)
  const second = createSignals(store.repository)
  let firstWakes = 0
  let secondWakes = 0
  first.subscribe(() => { firstWakes += 1 })
  second.subscribe(() => { secondWakes += 1 })
  first.repository.transaction((tx) => tx.create('isolated-first', { count: 1 }))
  await Promise.resolve()
  assert.equal(firstWakes, 1)
  assert.equal(secondWakes, 0)
  second.repository.transaction((tx) => tx.create('isolated-second', { count: 2 }))
  await Promise.resolve()
  assert.equal(firstWakes, 1)
  assert.equal(secondWakes, 1)
})

test('multiple commits in one turn coalesce into one wake', async (t) => {
  const { signals } = await team(t, 'signals-coalesce')
  let wakes = 0
  signals.subscribe(() => { wakes += 1 })
  signals.repository.transaction((tx) => tx.create('coalesce-one', { count: 1 }))
  signals.repository.transaction((tx) => tx.create('coalesce-two', { count: 2 }))
  assert.equal(wakes, 0)
  await Promise.resolve()
  assert.equal(wakes, 1)
})

test('a throwing subscriber does not block other subscribers', async (t) => {
  const { signals } = await team(t, 'signals-throw')
  const calls = []
  signals.subscribe(() => {
    calls.push('throws')
    throw new Error('subscriber failure')
  })
  signals.subscribe(() => { calls.push('survives') })
  signals.repository.transaction((tx) => tx.create('throwing-subscriber', { count: 0 }))
  await Promise.resolve()
  assert.deepEqual(calls, ['throws', 'survives'])
})
