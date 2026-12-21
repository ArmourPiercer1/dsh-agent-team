/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"H","variant":"wait","evidence":["test:pass"],"tests":[
  ["v040-h-wait","leader wait_agent and bound team_inbox preserve ordered team mail","The real Team inbox and wait tools isolate session messages and keep all 24 ordered, including stale and empty receipt paths"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMessageDelivery } from '../../../packages/runtime/src/composition/deliver.ts'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { mount, withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('leader wait_agent and bound team_inbox preserve ordered team mail', async () => {
  await withTeam(async ({ ctx, leader, member, space, stop, workspace, current }) => {
    const leaderId = leader.channel.binding.member
    const memberId = member.channel.binding.member
    const inbox = async (agent, after) => {
      const result = await callTool(ctx, agent, 'team_inbox', after === undefined ? {} : { after })
      assert.ok(!result.isError, JSON.stringify(result))
      return JSON.parse(result.value)
    }
    const wait = async args => {
      const result = await callTool(ctx, leader.agent, 'wait_agent', args)
      assert.ok(!result.isError, JSON.stringify(result))
      return JSON.parse(result.value)
    }
    const sender = collaboration(space, leader, leader.access.generation(), () => 'submitted')

    for (const args of [{ after: -1 }, { after: 0.5 }, { after: '0' }, { after: 9007199254740992 }, { timeout_ms: 0 }, { timeout_ms: 120001 }, { timeout_ms: 1.5 }, { timeout_ms: '5' }, { unknown: true }]) {
      assert.equal((await callTool(ctx, leader.agent, 'wait_agent', args)).isError, true)
    }
    for (const args of [{ after: -1 }, { after: 0.5 }, { after: '0' }, { after: 9007199254740992 }, { unknown: true }]) {
      assert.equal((await callTool(ctx, member.agent, 'team_inbox', args)).isError, true)
    }
    assert.equal((await callTool(ctx, member.agent, 'wait_agent', { timeout_ms: 5 })).isError, true)

    assert.deepEqual(await inbox(member.agent), { messages: [], counts: { queued: 0, claimed: 0, delivered: 0, failed: 0, unknown: 0 } })
    assert.deepEqual(await wait({ timeout_ms: 5 }), { reason: 'timeout', message: null, cursor: 0 })

    const emptyDelivery = createMessageDelivery(member.channel.messages, () => [])
    assert.equal((await emptyDelivery.deliver({ claimId: 'empty-ack' })).status, 'empty')
    emptyDelivery.release()
    emptyDelivery.release()
    assert.equal((await emptyDelivery.deliver()).status, 'released')

    const bodies = Array.from({ length: 24 }, (_, index) => `item-${String(index).padStart(2, '0')}`)
    const receiptIds = []
    for (const body of bodies) {
      const receipt = await sender.send(body, memberId, body)
      assert.equal(receipt.status, 'delivered')
      receiptIds.push(receipt.id)
    }
    assert.equal(new Set(receiptIds).size, 24)
    const memberInbox = await inbox(member.agent)
    assert.deepEqual(memberInbox.messages.map(message => message.id), receiptIds)
    assert.deepEqual(memberInbox.messages.map(message => message.body), bodies)
    assert.equal(new Set(memberInbox.messages.map(message => message.id)).size, 24)
    assert.ok(memberInbox.messages.every((message, index, all) =>
      message.sender === leaderId && message.recipient === memberId && message.status === 'delivered' &&
      (index === 0 || message.sequence > all[index - 1].sequence)))
    assert.deepEqual(memberInbox.counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 })
    assert.deepEqual((await inbox(leader.agent)).messages, [])
    const afterTwelve = await inbox(member.agent, memberInbox.messages[11].sequence)
    assert.deepEqual(afterTwelve.messages.map(message => message.id), receiptIds.slice(12))
    assert.deepEqual((await inbox(member.agent)).messages.map(message => message.id), receiptIds)

    const incoming = async (id, body, claimId) => {
      assert.equal(member.channel.messages.submit({ id, recipient: leaderId, body }).status, 'queued')
      const delivery = createMessageDelivery(leader.channel.messages, batch =>
        batch.map(message => ({ id: message.id, status: 'delivered' })))
      try {
        const report = await delivery.deliver({ claimId })
        assert.equal(report.status, 'recorded')
        assert.equal(report.outcomes[0].status, 'delivered')
      } finally { delivery.release() }
    }
    await incoming('report-a', 'first report', 'leader-claim-a')
    assert.deepEqual((await inbox(leader.agent)).messages.map(message => message.id), ['report-a'])
    const firstSeen = await wait({ after: 0, timeout_ms: 500 })
    assert.equal(firstSeen.reason, 'message')
    assert.equal(firstSeen.message.id, 'report-a')
    assert.equal(firstSeen.cursor, firstSeen.message.sequence)
    const repeated = await wait({ after: 0, timeout_ms: 500 })
    assert.deepEqual(repeated, firstSeen)
    assert.deepEqual((await inbox(leader.agent)).messages.map(message => message.id), ['report-a'])

    const pending = wait({ after: firstSeen.cursor, timeout_ms: 5000 })
    await incoming('report-b', 'second report', 'leader-claim-b')
    const woken = await pending
    assert.equal(woken.reason, 'message')
    assert.equal(woken.message.id, 'report-b')
    assert.equal(woken.cursor, woken.message.sequence)
    assert.ok(woken.cursor > firstSeen.cursor)
    assert.equal(leader.access.ready(), true)
    assert.equal(member.access.ready(), true)
    assert.deepEqual((await inbox(leader.agent)).messages.map(message => message.id), ['report-a', 'report-b'])
    assert.deepEqual((await inbox(leader.agent)).counts, { queued: 0, claimed: 0, delivered: 2, failed: 0, unknown: 0 })
    assert.equal((await wait({ after: firstSeen.cursor, timeout_ms: 500 })).message.id, 'report-b')
    assert.deepEqual((await inbox(member.agent)).messages.map(message => message.id), receiptIds)

    const failed = member.channel.messages.submit({ id: 'missing-ack', recipient: leaderId, body: 'no receipt' })
    const empty = createMessageDelivery(leader.channel.messages, () => [])
    try {
      const report = await empty.deliver({ claimId: 'missing-receipt' })
      assert.equal(report.status, 'recorded')
      assert.equal(report.outcomes.find(item => item.id === failed.id)?.status, 'unknown')
      const final = (await inbox(leader.agent)).messages.find(item => item.id === failed.id)
      assert.equal(final?.status, 'unknown')
      assert.equal(final.detail, 'missing-receipt')
    } finally { empty.release() }

    assert.equal(member.channel.messages.submit({ id: 'released-mail', recipient: leaderId, body: 'retained' }).status, 'queued')
    let resolveRelease
    const releaseReply = new Promise(resolve => { resolveRelease = resolve })
    const guarded = createMessageDelivery(leader.channel.messages, () => releaseReply)
    const guardedFlight = guarded.deliver({ claimId: 'double-release-claim' })
    guarded.release()
    guarded.release()
    resolveRelease([{ id: 'released-mail', status: 'delivered' }])
    const released = await guardedFlight
    assert.equal(released.status, 'released')
    assert.deepEqual(released.outcomes, [])
    assert.equal((await guarded.deliver()).status, 'released')
    const retained = leader.channel.messages.query({ afterSequence: 0, limit: 100 }).messages.find(message => message.id === 'released-mail')
    assert.equal(retained?.status, 'claimed')

    const entry = leader.record.entry
    await stop()
    const recovered = await mount(process.env.DSH_HOME, workspace)
    try {
      assert.equal(recovered.ctx.agents.get(entry.leaderSessionId), undefined)
      const participant = await recovered.space.open(entry, current, memberId)
      const replay = await callTool(recovered.ctx, participant.agent, 'team_inbox', {})
      assert.ok(!replay.isError)
      const items = JSON.parse(replay.value).messages
      assert.deepEqual(items.map(item => item.id), receiptIds)
      assert.deepEqual(items.map(item => item.body), bodies)
      let attempts = 0
      const delivery = createMessageDelivery(participant.channel.messages, () => { attempts++; return [] })
      try {
        assert.equal((await delivery.deliver({ claimId: 'after-restart' })).status, 'empty')
        assert.equal(attempts, 0)
      } finally { delivery.release() }
    } finally { await recovered.stop() }
  })
})
