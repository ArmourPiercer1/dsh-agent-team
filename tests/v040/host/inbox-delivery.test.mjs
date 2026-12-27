/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"inbox-delivery","evidence":["test:pass"],"tests":[
  ["v040-inbox-delivery-idle","idle recipients receive one ordered durable batch and history remains queryable","Pending messages inject via the host only while the agent is idle, deliver once in arrival order, and remain in history"],
  ["v040-inbox-delivery-cancel","wait cancellation and session close do not consume queued items","Aborted and closed waits return without claiming messages, leaving them for the next wait"],
  ["v040-inbox-delivery-wait","wait_agent consumes pending or newly arriving messages immediately in order","A waiting recipient gets queued or new messages as one ordered result; later waits do not replay consumed items"],
  ["v040-inbox-delivery-busy","messages arriving in a running turn queue until wait_agent or idle","While running no host injection occurs; wait_agent or the next idle transition consumes the ordered queue once"]]}]
*/
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import test from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createChannels } from '../../../packages/runtime/src/composition/channels.ts'
import { createInboxDelivery } from '../../../packages/runtime/src/composition/inbox-delivery.ts'
import { newHome, requireHome } from '../support/home.mjs'

const flush = async (turns = 4) => {
  for (let i = 0; i < turns; i += 1) await new Promise(resolve => setImmediate(resolve))
}

function fakeAgent(initial = 'idle') {
  let status = initial
  const listeners = new Set()
  const idleWaiters = new Set()
  const agent = {
    id: 'session-inbox-member',
    ctx: {
      effect() {},
      on(event, callback) {
        if (event !== 'agent/status') return () => {}
        listeners.add(callback)
        return () => listeners.delete(callback)
      },
    },
    session: { id: 'session-inbox-member', header: { cwd: '/workspace' } },
    get status() { return status },
    whenIdle() {
      if (status === 'idle') return Promise.resolve()
      return new Promise(resolve => idleWaiters.add(resolve))
    },
    set(next) {
      status = next
      if (next === 'idle') {
        for (const resolve of idleWaiters) resolve()
        idleWaiters.clear()
      }
      for (const listener of [...listeners]) listener({ agent, status: next })
    },
  }
  return agent
}

async function world() {
  const home = await newHome('inbox-delivery-store')
  const workspace = await newHome('inbox-delivery-work')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const listeners = new Set()
  const changes = {
    subscribe(wake) { listeners.add(wake); return () => { listeners.delete(wake) } },
    emit() { for (const wake of [...listeners]) wake() },
  }
  const channels = []
  const make = binding => {
    const channel = createChannels({
      binding, repository: store.repository, current: () => true, changes,
      clock: { now: () => Date.now() },
    })
    channels.push(channel)
    return channel
  }
  const instanceId = store.instanceId
  const leaderLink = { sessionId: 'session-inbox-leader', instanceId, role: 'leader', team: 'team-inbox', member: 'leader' }
  store.repository.transaction(tx => { tx.bind(leaderLink) })
  const leader = make(leaderLink)
  leader.work.create({ commandId: 'create-inbox-team', templates: ['worker'], limit: 3 })
  const memberLink = { sessionId: 'session-inbox-member', instanceId, role: 'member', team: 'team-inbox', member: 'member' }
  leader.work.evolve({ commandId: 'add-inbox-member', expectedRevision: 0, kind: 'create', id: 'member', template: 'worker' })
  store.repository.transaction(tx => { tx.bind(memberLink) })
  const member = make(memberLink)
  const agent = fakeAgent()
  const batches = []
  const delivery = createInboxDelivery({
    agent,
    messages: member.messages,
    signals: { subscribe: changes.subscribe, timer: { after: (ms, run) => {
      const handle = setTimeout(run, ms)
      return () => clearTimeout(handle)
    } } },
    post(_agent, text) { batches.push(text); return 'submitted' },
    ready: () => true,
  })
  const close = async () => {
    delivery.stop()
    for (const channel of channels) channel.dispose()
    store.close()
    for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true, force: true })
  }
  const send = (id, body) => {
    leader.messages.submit({ id, recipient: 'member', body })
    changes.emit()
  }
  return { agent, delivery, batches, member, leader, changes, send, close }
}

test('idle recipients receive one ordered durable batch and history remains queryable', async () => {
  const w = await world()
  try {
    w.delivery.start()
    w.send('deliver-1', 'first')
    w.send('deliver-2', 'second')
    await flush()
    assert.equal(w.batches.length, 1)
    const injected = JSON.parse(w.batches[0])
    assert.deepEqual(injected.map(item => [item.sender, item.body]), [['leader', 'first'], ['leader', 'second']])
    assert.deepEqual(w.member.inbox().messages.map(message => [message.id, message.status]), [
      ['deliver-1', 'delivered'], ['deliver-2', 'delivered'],
    ])
    assert.deepEqual(w.member.inbox().counts, { queued: 0, claimed: 0, delivered: 2, failed: 0, unknown: 0 })

    // The first delivery starts a host turn. Further items wait for that turn
    // to end instead of creating an unbounded sequence of immediate posts.
    w.send('deliver-3', 'third')
    await flush()
    assert.equal(w.batches.length, 1)
    w.agent.set('running')
    w.agent.set('idle')
    await flush()
    assert.equal(w.batches.length, 2)
    assert.deepEqual(JSON.parse(w.batches[1]).map(item => item.body), ['third'])
    assert.deepEqual(w.member.inbox().messages.map(message => [message.id, message.status]), [
      ['deliver-1', 'delivered'], ['deliver-2', 'delivered'], ['deliver-3', 'delivered'],
    ])
  } finally { await w.close() }
})
test('wait cancellation and session close do not consume queued items', async () => {
  const w = await world()
  try {
    w.agent.set('running')
    w.delivery.start()
    const abort = new AbortController()
    const aborted = w.delivery.wait({ timeoutMs: 1000, abort: abort.signal })
    abort.abort()
    assert.deepEqual(await aborted, { reason: 'aborted', messages: [] })
    const closed = new AbortController()
    const closing = w.delivery.wait({ timeoutMs: 1000, close: closed.signal })
    closed.abort()
    assert.deepEqual(await closing, { reason: 'closed', messages: [] })
    w.send('kept-1', 'kept across cancelled waits')
    await flush()
    assert.equal(w.member.inbox().counts.queued, 1)
    const delivered = await w.delivery.wait({ timeoutMs: 1000 })
    assert.deepEqual(delivered.messages.map(message => [message.id, message.status]), [['kept-1', 'delivered']])
  } finally { await w.close() }
})

test('wait_agent consumes pending or newly arriving messages immediately in order', async () => {
  const w = await world()
  try {
    w.agent.set('running')
    w.delivery.start()
    w.send('wait-1', 'one')
    w.send('wait-2', 'two')
    await flush()
    assert.equal(w.batches.length, 0)
    const first = await w.delivery.wait({ timeoutMs: 1000 })
    assert.equal(first.reason, 'message')
    assert.deepEqual(first.messages.map(message => [message.id, message.status, message.body]), [
      ['wait-1', 'delivered', 'one'], ['wait-2', 'delivered', 'two'],
    ])
    assert.equal(w.member.inbox().counts.queued, 0)

    const pending = w.delivery.wait({ timeoutMs: 1000 })
    await flush()
    w.send('wait-3', 'three')
    const second = await pending
    assert.equal(second.reason, 'message')
    assert.deepEqual(second.messages.map(message => message.id), ['wait-3'])
    const repeated = await w.delivery.wait({ timeoutMs: 10 })
    assert.deepEqual(repeated, { reason: 'timeout', messages: [] })
    assert.equal(w.member.inbox().messages.length, 3)
    assert.equal(w.member.inbox().counts.delivered, 3)
    assert.equal(w.batches.length, 0)
  } finally { await w.close() }
})

test('messages arriving in a running turn queue until wait_agent or idle', async () => {
  const w = await world()
  try {
    w.delivery.start()
    w.agent.set('running')
    w.send('busy-1', 'queued one')
    w.send('busy-2', 'queued two')
    await flush()
    assert.equal(w.batches.length, 0)
    assert.equal(w.member.inbox().counts.queued, 2)

    const out = await w.delivery.wait({ timeoutMs: 1000 })
    assert.deepEqual(out.messages.map(message => message.body), ['queued one', 'queued two'])
    assert.equal(w.member.inbox().counts.queued, 0)
    assert.equal(w.batches.length, 0)

    w.agent.set('idle')
    w.send('busy-3', 'after idle')
    await flush()
    assert.equal(w.batches.length, 1)
    assert.deepEqual(JSON.parse(w.batches[0]).map(item => item.body), ['after idle'])
    assert.deepEqual(w.member.inbox().messages.map(message => [message.id, message.status]), [
      ['busy-1', 'delivered'], ['busy-2', 'delivered'], ['busy-3', 'delivered'],
    ])  } finally { await w.close() }
})
