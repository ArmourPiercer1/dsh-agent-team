/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"a6-send-release","evidence":["test:pass"],"tests":[
  ["v040-a6-1010-release","An unsubmitted claim release keeps messages queued without reusing its fence","Release a claimed multi-sender batch back to the queue, reject stale outcomes, and redeliver with a newer fence"],
  ["v040-a6-1010-senders","A cancelled sender cannot enqueue while another sender's durable item stays ordered","An aborted sender enqueues nothing while another sender's durable message stays ordered and a replayed submission returns the same item"],
  ["v040-a6-1008-offline-send","Sending to an offline member queues without waking or rebuilding it","Send to a retired member without a host agent, confirm it stays queued without waking, then confirm opening the idle member injects it once"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { newHome } from '../support/home.mjs'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import { createMessages, MessageError } from '../../../packages/runtime/src/application/messages.ts'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { withTeam } from '../host/team-kit.mjs'

test('An unsubmitted claim release keeps messages queued without reusing its fence', async () => {
  const homes = []
  let store
  try {
    const home = await newHome('a6-release-home')
    const workspace = await newHome('a6-release-workspace')
    homes.push(home, workspace)
    store = openStore({ home, workspace, mode: 'initialize' })
    const { instanceId, repository } = store
    const team = 'team-a6-release'
    const leader = 'leader-a6-release'
    const member = 'member-a6-release'
    const subject = 'mailbox:team-a6-release'
    const owner = 'activation-a6-release'
    const activation = new AbortController()
    const current = () => !activation.signal.aborted
    const leaderBinding = { sessionId: 'session-leader-a6-release', instanceId, role: 'leader', team, member: leader }
    const memberBinding = { sessionId: 'session-member-a6-release', instanceId, role: 'member', team, member }
    repository.transaction(tx => {
      tx.bind(leaderBinding)
      tx.bind(memberBinding)
    })
    const roster = createWorkService(repository, leaderBinding, { current })
    roster.create({ commandId: 'a6-create', templates: ['worker'], limit: 2 })
    roster.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'a6-member', expectedRevision: 0 })
    const leaderBox = createMessages(repository, { subject, binding: leaderBinding, owner, current })
    const memberBox = createMessages(repository, { subject, binding: memberBinding, generation: 1, owner, current })
    for (const id of ['a6-release-a', 'a6-release-b']) {
      assert.equal(leaderBox.submit({ id, recipient: member, body: id }).status, 'queued')
    }
    const first = memberBox.claim({ claimId: 'a6-claim-1', limit: 2 })
    assert.deepEqual(first.messages.map(({ id, status }) => [id, status]), [
      ['a6-release-a', 'claimed'], ['a6-release-b', 'claimed'],
    ])
    assert.deepEqual(
      memberBox.release({ claimId: first.claimId, fence: first.fence }).map(({ id, status }) => [id, status]),
      [['a6-release-a', 'queued'], ['a6-release-b', 'queued']],
    )
    assert.deepEqual(leaderBox.query({ recipient: member }).counts, {
      queued: 2, claimed: 0, delivered: 0, failed: 0, unknown: 0,
    })
    assert.deepEqual(memberBox.release({ claimId: first.claimId, fence: first.fence }), [])
    assert.throws(
      () => memberBox.recordOutcomes([
        { id: 'a6-release-a', status: 'delivered', claimId: first.claimId, fence: first.fence },
      ]),
      error => error instanceof MessageError && error.code === 'NOT_CLAIMED',
    )
    assert.deepEqual(memberBox.claim({ claimId: 'a6-claim-1', limit: 2 }).messages, [])
    const second = memberBox.claim({ claimId: 'a6-claim-2', limit: 2 })
    assert.ok(second.fence > first.fence)
    assert.deepEqual(memberBox.recordOutcomes(second.messages.map(({ id }) => ({
      id, status: 'delivered', claimId: second.claimId, fence: second.fence,
    }))).map(({ id, status }) => [id, status]), [
      ['a6-release-a', 'delivered'], ['a6-release-b', 'delivered'],
    ])

    for (const id of ['a6-release-c', 'a6-release-d']) {
      leaderBox.submit({ id, recipient: member, body: id })
    }
    const mixed = memberBox.claim({ claimId: 'a6-claim-3', limit: 2 })
    assert.ok(memberBox.recordOutcomes([{
      id: mixed.messages[0].id, status: 'delivered', claimId: mixed.claimId, fence: mixed.fence,
    }]).length === 1)
    assert.throws(
      () => memberBox.release({ claimId: mixed.claimId, fence: mixed.fence }),
      error => error instanceof MessageError && error.code === 'OUTCOME_CONFLICT',
    )
    const after = memberBox.query({ limit: 100 })
    assert.deepEqual(
      after.messages.filter(({ id }) => id === 'a6-release-c' || id === 'a6-release-d').map(({ id, status }) => [id, status]),
      [['a6-release-c', 'delivered'], ['a6-release-d', 'claimed']],
    )
  } finally {
    try { store?.close() } finally {
      await Promise.all(homes.map(path => rm(path, { recursive: true, force: true })))
    }
  }
})

test('A cancelled sender cannot enqueue while another sender\'s durable item stays ordered', async () => {
  await withTeam(async ({ ctx, space, leader, member, current }) => {
    const memberId = member.channel.binding.member
    await space.memberLife(leader, {
      member: memberId, action: 'archive', commandId: 'a6-send-order-archive', expectedRevision: 1,
    }, current)
    await space.memberLife(leader, {
      member: memberId, action: 'restore', commandId: 'a6-send-order-restore', expectedRevision: 2,
    }, current)
    const operator = await space.hire(leader, 'operator', current)
    const targetId = memberId
    assert.equal(ctx.agents.get(member.channel.binding.sessionId), undefined)

    assert.equal(leader.channel.messages.submit({
      id: 'a6-from-b-1', recipient: targetId, body: 'from B one',
    }).status, 'queued')

    const abort = new AbortController()
    abort.abort()
    const cancelled = collaboration(space, operator, operator.access.generation(), () => 'offline')
    await assert.rejects(cancelled.send('a6-send-a-1', targetId, 'from A cancelled', abort.signal), /Team operation cancelled|unavailable recipient/)

    const sender = collaboration(space, operator, operator.access.generation(), () => 'offline')
    const queued = await sender.send('call-a2', targetId, 'from A blocked')
    assert.equal(queued.status, 'queued')
    const duplicate = await sender.send('call-a2', targetId, 'from A blocked')
    assert.equal(duplicate.id, queued.id)
    assert.deepEqual(leader.channel.messages.query({ recipient: targetId, afterSequence: 0, limit: 100 }).messages.map(({ body, status }) => [body, status]), [
      ['from B one', 'queued'],
      ['from A blocked', 'queued'],
    ])
    assert.equal(ctx.agents.get(member.channel.binding.sessionId), undefined)
  }, { members: 2 })
})

test('Sending to an offline member queues without waking or rebuilding it', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const target = { team: leader.record.entry.team, workspace }
    const memberId = member.channel.binding.member
    const sessionId = member.channel.binding.sessionId
    await space.memberLife(leader, {
      member: memberId, action: 'archive', commandId: 'a6-send-offline-archive', expectedRevision: 1,
    }, current)
    await space.memberLife(leader, {
      member: memberId, action: 'restore', commandId: 'a6-send-offline-restore', expectedRevision: 2,
    }, current)
    assert.equal(ctx.agents.get(sessionId), undefined)
    let posts = 0
    const sender = collaboration(space, leader, leader.access.generation(), () => {
      posts += 1
      return 'submitted'
    })
    const result = await sender.send('a6-send-offline', memberId, 'queued while offline')
    assert.equal(result.status, 'queued')
    assert.equal(posts, 0)
    assert.equal(ctx.agents.get(sessionId), undefined, 'sending must not wake the offline member')
    const opened = await space.open(target, current, memberId)
    assert.equal(opened.access.ready(), true)
    let delivered
    for (const deadline = Date.now() + 3000; Date.now() < deadline;) {
      delivered = opened.channel.inbox().messages.find(message => message.body === 'queued while offline')
      if (delivered?.status === 'delivered') break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(delivered?.status, 'delivered')
  })
})
