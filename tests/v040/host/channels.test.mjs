/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"channels","evidence":["test:pass"],"tests":[
  ["v040-r51-channels-1","delivers, confirms outcomes, and waits again without consuming","Each operation sees only its own durable binding, generation and receipts, with no cursor mutation on wait"],
  ["v040-r51-channels-2","wakes for approvals only when pending and never consumes messages","Each operation sees only its own durable binding, generation and receipts, with no cursor mutation on wait"],
  ["v040-r51-channels-3","cancels, honors current, disposes idempotently, and clears real timers","Each operation sees only its own durable binding, generation and receipts, with no cursor mutation on wait"],
  ["v040-r51-channels-4","denies stale or archived members and scopes results to the current binding","Each operation sees only its own durable binding, generation and receipts, with no cursor mutation on wait"]
]}]
*/
import { rm } from 'node:fs/promises'
import { newHome, requireHome } from '../support/home.mjs'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createChannels } from '../../../packages/runtime/src/composition/channels.ts'

async function world() {
  const home = await newHome('channel-store')
  const workspace = await newHome('channel-work')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const listeners = new Set()
  const changes = {
    subscribe(wake) { listeners.add(wake); return () => { listeners.delete(wake); }; },
    emit() { for (const wake of [...listeners]) wake(); },
  }
  const made = []
  const make = (binding, extra = {}) => {
    const channel = createChannels({
      binding, repository: store.repository, current: () => true, changes,
      clock: { now: () => Date.now() }, ...extra,
    })
    made.push(channel)
    return channel
  }
  const instanceId = store.instanceId
  const leaderLink = { sessionId: 'session-leader', instanceId, role: 'leader', team: 'team-1', member: 'leader' }
  store.repository.transaction((tx) => { tx.bind(leaderLink); })
  const leader = make(leaderLink)
  leader.work.create({ commandId: 'create-team', templates: ['worker'], limit: 3 })
  const memberLink = { sessionId: 'session-member-1', instanceId, role: 'member', team: 'team-1', member: 'member-1' }
  leader.work.evolve({ commandId: 'add-1', expectedRevision: 0, kind: 'create', id: 'member-1', template: 'worker' })
  store.repository.transaction((tx) => { tx.bind(memberLink); })
  const close = async () => {
    for (const channel of made) channel.dispose()
    store.close()
    for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
  }
  return { store, changes, leader, memberLink, make, close, instanceId }
}

test('delivers, confirms outcomes, and waits again without consuming', async () => {
  const w = await world()
  try {
    const member = w.make(w.memberLink, { generation: 1 })
    const waiter = member.wait({ after: 0, timeoutMs: 500 })
    w.leader.messages.submit({ id: 'msg-1', recipient: 'member-1', body: 'hello' })
    w.changes.emit()
    const first = await waiter
    assert.partialDeepStrictEqual(first, {
      reason: 'message', cursor: 1,
      message: { id: 'msg-1', sequence: 1, sender: 'leader', recipient: 'member-1', status: 'queued', body: 'hello' },
    })
    assert.partialDeepStrictEqual(member.inbox().counts, { queued: 1, delivered: 0 })
    const claim = member.messages.claim({ claimId: 'claim-1' })
    assert.deepEqual(claim.messages.map((message) => message.id), ['msg-1'])
    const [done] = member.messages.recordOutcomes([
      { id: 'msg-1', status: 'delivered', claimId: claim.claimId, fence: claim.fence },
    ])
    assert.equal(done.status, 'delivered')
    assert.partialDeepStrictEqual(member.inbox().counts, { queued: 0, delivered: 1 })
    const timedOut = await member.wait({ after: first.cursor, timeoutMs: 20 })
    assert.partialDeepStrictEqual(timedOut, { reason: 'timeout', message: null, cursor: 1 })
    const secondWait = member.wait({ after: 1, timeoutMs: 500 })
    w.leader.messages.submit({ id: 'msg-2', recipient: 'member-1', body: 'again' })
    w.changes.emit()
    const second = await secondWait
    assert.partialDeepStrictEqual(second, { reason: 'message', cursor: 2, message: { id: 'msg-2', sequence: 2 } })
  } finally {
    await w.close()
  }
})

test('wakes for approvals only when pending and never consumes messages', async () => {
  const w = await world()
  try {
    let pending = false
    const approvalWakes = new Set()
    const approvals = {
      pending: () => pending,
      subscribe(wake) { approvalWakes.add(wake); return () => { approvalWakes.delete(wake); }; },
    }
    const member = w.make(w.memberLink, { generation: 1, approvals })
    const open = member.wait({ after: 0, timeoutMs: 1000 })
    for (const wake of approvalWakes) wake()
    const early = await Promise.race([
      open.then((value) => value.reason),
      new Promise((resolve) => setTimeout(() => resolve('waiting'), 15)),
    ])
    assert.equal(early, 'waiting')
    pending = true
    for (const wake of approvalWakes) wake()
    assert.partialDeepStrictEqual(await open, { reason: 'approval', message: null, cursor: 0 })
    assert.equal(approvalWakes.size, 0)
    w.leader.messages.submit({ id: 'msg-approval', recipient: 'member-1', body: 'held' })
    assert.equal((await member.wait({ after: 0, timeoutMs: 1000 })).reason, 'approval')
    assert.equal(member.inbox().counts.queued, 1)
    pending = false
    assert.partialDeepStrictEqual(await member.wait({ after: 0, timeoutMs: 1000 }), {
      reason: 'message', cursor: 1, message: { id: 'msg-approval', status: 'queued' },
    })
  } finally {
    await w.close()
  }
})

test('cancels, honors current, disposes idempotently, and clears real timers', async () => {
  const w = await world()
  try {
    let live = true
    const member = w.make(w.memberLink, { generation: 1, current: () => live })
    const pre = new AbortController()
    pre.abort()
    assert.equal((await member.wait({ after: 0, timeoutMs: 1000, abort: pre.signal })).reason, 'aborted')
    const middle = new AbortController()
    const canceled = member.wait({ after: 0, timeoutMs: 1000, abort: middle.signal })
    middle.abort()
    assert.equal((await canceled).reason, 'aborted')
    live = false
    assert.equal((await member.wait({ after: 0, timeoutMs: 1000 })).reason, 'unauthorized')
    assert.throws(() => member.inbox())
    live = true
    const scheduled = new Map()
    const realSet = globalThis.setTimeout
    const realClear = globalThis.clearTimeout
    globalThis.setTimeout = (run, ms, ...args) => {
      const handle = realSet(run, ms, ...args)
      if (ms === 424242) scheduled.set(handle, true)
      return handle
    }
    globalThis.clearTimeout = (handle) => {
      if (scheduled.has(handle)) scheduled.set(handle, false)
      return realClear(handle)
    }
    try {
      const disposing = member.wait({ after: 0, timeoutMs: 424242 })
      assert.deepEqual([...scheduled.values()], [true])
      member.dispose()
      assert.deepEqual([...scheduled.values()], [false])
      assert.equal((await disposing).reason, 'disposed')
      assert.equal((await member.wait({ after: 0, timeoutMs: 1000 })).reason, 'disposed')
      member.dispose()
      assert.throws(() => member.team())
    } finally {
      globalThis.setTimeout = realSet
      globalThis.clearTimeout = realClear
    }
  } finally {
    await w.close()
  }
})

test('denies stale or archived members and scopes results to the current binding', async () => {
  const w = await world()
  try {
    const member = w.make(w.memberLink, { generation: 1 })
    const otherLink = { sessionId: 'session-member-2', instanceId: w.instanceId, role: 'member', team: 'team-1', member: 'member-2' }
    w.leader.work.evolve({ commandId: 'add-2', expectedRevision: w.leader.team().revision, kind: 'create', id: 'member-2', template: 'worker' })
    w.store.repository.transaction((tx) => { tx.bind(otherLink); })
    const other = w.make(otherLink, { generation: 1 })
    w.leader.work.evolve({ commandId: 'assign-1', expectedRevision: w.leader.team().revision, kind: 'assign', id: 'member-1', work: 'work-1', mode: 'async' })
    w.leader.work.evolve({ commandId: 'finish-1', expectedRevision: w.leader.team().revision, kind: 'finish', id: 'member-1', work: 'work-1' })
    assert.partialDeepStrictEqual(member.result('work-1'), { work: 'work-1', mode: 'async' })
    assert.throws(() => other.result('work-1'))
    w.leader.work.evolve({ commandId: 'unload-1', expectedRevision: w.leader.team().revision, kind: 'unload', id: 'member-1' })
    assert.throws(() => member.team())
    assert.throws(() => member.inbox())
    assert.equal((await member.wait({ after: 0, timeoutMs: 1000 })).reason, 'unauthorized')
    const renewed = w.make(w.memberLink, { generation: 2 })
    assert.partialDeepStrictEqual(renewed.team().members[0], { id: 'member-1', generation: 2 })
    assert.deepEqual(renewed.inbox().messages, [])
    assert.throws(() => member.team())
    assert.throws(() => member.inbox())
    assert.throws(() => member.result('work-1'))
    assert.equal((await member.wait({ after: 0, timeoutMs: 1000 })).reason, 'unauthorized')
    w.leader.work.evolve({ commandId: 'archive-1', expectedRevision: w.leader.team().revision, kind: 'archive', id: 'member-1' })
    assert.throws(() => renewed.team())
    assert.throws(() => renewed.inbox())
    assert.equal((await renewed.wait({ after: 0, timeoutMs: 1000 })).reason, 'unauthorized')
  } finally {
    await w.close()
  }
})
