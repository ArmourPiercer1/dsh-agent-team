/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"H","variant":"wait","evidence":["test:pass"],"tests":[
  ["v040-h-wait","leader wait_agent consumes ordered Team inbox items and team_inbox preserves delivered history","A real Leader wait returns every pending item in arrival order as delivered mail, and the bound inbox query retains that delivered history without replaying it to a later wait"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('leader wait_agent consumes ordered Team inbox items and team_inbox preserves delivered history', async () => {
  await withTeam(async ({ ctx, leader, member }) => {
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

    for (const args of [{ timeout_ms: 0 }, { timeout_ms: 120001 }, { timeout_ms: 1.5 }, { timeout_ms: '5' }, { unknown: true }, { after: 0 }]) {
      assert.equal((await callTool(ctx, leader.agent, 'wait_agent', args)).isError, true)
    }
    for (const args of [{ after: -1 }, { after: 0.5 }, { after: '0' }, { after: 9007199254740992 }, { unknown: true }]) {
      assert.equal((await callTool(ctx, member.agent, 'team_inbox', args)).isError, true)
    }
    assert.equal((await callTool(ctx, member.agent, 'wait_agent', { timeout_ms: 5 })).isError, true)

    assert.deepEqual(await inbox(member.agent), { messages: [], counts: { queued: 0, claimed: 0, delivered: 0, failed: 0, unknown: 0 } })
    assert.deepEqual(await wait({ timeout_ms: 5 }), { reason: 'timeout', messages: [], pending: { host: 0, team: 0 } })

    const bodies = Array.from({ length: 24 }, (_, index) => `item-${String(index).padStart(2, '0')}`)
    const pending = wait({ timeout_ms: 5000 })
    await new Promise(resolve => setTimeout(resolve, 30))
    for (const body of bodies) {
      const submitted = member.channel.messages.submit({ id: 'wait-' + body, recipient: leaderId, body })
      assert.equal(submitted.status, 'queued')
    }
    const first = await pending
    assert.equal(first.reason, 'message')
    assert.equal(first.messages.length, bodies.length)
    assert.deepEqual(first.messages.map(message => message.id), bodies.map(body => 'wait-' + body))
    assert.deepEqual(first.messages.map(message => message.body), bodies)
    assert.ok(first.messages.every(message => message.sender === memberId && message.recipient === leaderId && message.status === 'delivered'))
    assert.ok(first.messages.every((message, index) => index === 0 || message.sequence > first.messages[index - 1].sequence))

    const memberInbox = await inbox(member.agent)
    assert.deepEqual(memberInbox, { messages: [], counts: { queued: 0, claimed: 0, delivered: 0, failed: 0, unknown: 0 } })
    const leaderInbox = await inbox(leader.agent)
    assert.deepEqual(leaderInbox.messages.map(message => message.id), first.messages.map(message => message.id))
    assert.deepEqual(leaderInbox.messages.map(message => message.body), bodies)
    assert.deepEqual(leaderInbox.counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 })
    const afterTwelve = await inbox(leader.agent, first.messages[11].sequence)
    assert.deepEqual(afterTwelve.messages.map(message => message.id), first.messages.slice(12).map(message => message.id))

    assert.deepEqual(await wait({ timeout_ms: 20 }), { reason: 'timeout', messages: [], pending: { host: 0, team: 0 } })
    assert.deepEqual((await inbox(leader.agent)).counts, { queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0 })
  })
})
