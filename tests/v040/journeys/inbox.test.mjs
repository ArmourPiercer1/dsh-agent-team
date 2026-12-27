/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"inbox","evidence":["test:pass"],"tests":[
  ["v040-r61-inbox","A batched Team inbox delivery consumes every ordered item once and survives restart as history","A live Leader wait receives 24 ordered member messages in one delivered batch; a later wait does not replay them, and reopening the Team retains the delivered history without redelivery."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mount, withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('A batched Team inbox delivery consumes every ordered item once and survives restart as history', async () => {
  await withTeam(async ({ ctx, leader, member, workspace, stop, current }) => {
    const leaderId = leader.channel.binding.member
    const ids = Array.from({ length: 24 }, (_, index) => `journey-r61-${String(index).padStart(2, '0')}`)
    const bodies = ids.map(id => `report:${id}`)

    const waiting = callTool(ctx, leader.agent, 'wait_agent', { timeout_ms: 5000 })
    await new Promise(resolve => setTimeout(resolve, 30))
    for (const [index, id] of ids.entries()) {
      assert.equal(member.channel.messages.submit({
        id, recipient: leaderId, body: bodies[index],
      }).status, 'queued')
    }
    const outcomeResult = await waiting
    assert.equal(outcomeResult.isError, false, JSON.stringify(outcomeResult))
    const outcome = JSON.parse(outcomeResult.value)
    assert.equal(outcome.reason, 'message')
    assert.deepEqual(outcome.messages.map(message => message.id), ids)
    assert.deepEqual(outcome.messages.map(message => message.body), bodies)
    assert.ok(outcome.messages.every(message => message.status === 'delivered'))

    const leaderInbox = await callTool(ctx, leader.agent, 'team_inbox', {})
    assert.equal(leaderInbox.isError, false, JSON.stringify(leaderInbox))
    const delivered = JSON.parse(leaderInbox.value)
    assert.deepEqual(delivered.messages.map(message => message.id), ids)
    assert.deepEqual(delivered.messages.map(message => message.body), bodies)
    assert.deepEqual(delivered.counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 })
    const later = await callTool(ctx, leader.agent, 'wait_agent', { timeout_ms: 20 })
    assert.equal(later.isError, false, JSON.stringify(later))
    assert.deepEqual(JSON.parse(later.value), { reason: 'timeout', messages: [], pending: { host: 0, team: 0 } })

    const entry = leader.record.entry
    await stop()
    const recovered = await mount(process.env.DSH_HOME, workspace)
    try {
      assert.equal(recovered.ctx.agents.get(entry.leaderSessionId), undefined)
      const participant = await recovered.space.open(entry, current)
      const replay = await callTool(recovered.ctx, participant.agent, 'team_inbox', {})
      assert.equal(replay.isError, false, JSON.stringify(replay))
      const restored = JSON.parse(replay.value)
      assert.deepEqual(restored.messages.map(message => message.id), ids)
      assert.deepEqual(restored.messages.map(message => message.body), bodies)
      assert.deepEqual(restored.counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 })
      const noReplay = await callTool(recovered.ctx, participant.agent, 'wait_agent', { timeout_ms: 20 })
      assert.equal(noReplay.isError, false, JSON.stringify(noReplay))
      assert.deepEqual(JSON.parse(noReplay.value), { reason: 'timeout', messages: [], pending: { host: 0, team: 0 } })
    } finally {
      await recovered.stop()
    }
  })
})
