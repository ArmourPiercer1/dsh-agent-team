/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"inbox","evidence":["test:pass"],"tests":[
  ["v040-r61-inbox","Batched inbox arrivals drain one per wait and stay single-delivery across re-dwells","A live Leader wait is woken by 24 ordered member reports delivered in one host receipt; each wait returns one delivered report without consuming it, and two member re-dwells with empty receipts retain the earlier delivered history exactly once without redelivery."]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMessageDelivery } from '../../../packages/runtime/src/composition/deliver.ts'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { mount, withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('Batched inbox arrivals drain one per wait and stay single-delivery across re-dwells', async () => {
  await withTeam(async ({ ctx, leader, member, space, stop, workspace, current }) => {
    const leaderId = leader.channel.binding.member
    const memberId = member.channel.binding.member
    const readInbox = async agent => {
      const result = await callTool(ctx, agent, 'team_inbox', {})
      assert.equal(result.isError, false, JSON.stringify(result))
      return JSON.parse(result.value)
    }
    const wait = async input => {
      const result = await callTool(ctx, leader.agent, 'wait_agent', input)
      assert.equal(result.isError, false, JSON.stringify(result))
      return JSON.parse(result.value)
    }

    const sender = collaboration(space, leader, leader.access.generation(), () => 'submitted')
    const historyBodies = ['initial-history-a', 'initial-history-b']
    const historyIds = []
    for (const body of historyBodies) {
      const receipt = await sender.send(body, memberId, body)
      assert.equal(receipt.status, 'delivered')
      historyIds.push(receipt.id)
    }

    const ids = Array.from({ length: 24 }, (_, index) => `journey-r61-${String(index).padStart(2, '0')}`)
    const bodies = ids.map(id => `report:${id}`)
    let hostCalls = 0
    const leaderDelivery = createMessageDelivery(leader.channel.messages, batch => {
      hostCalls += 1
      assert.deepEqual(batch.map(({ id }) => id), ids)
      return batch.map(({ id }) => ({ id, status: 'delivered' }))
    })

    try {
      const pending = wait({ after: 0, timeout_ms: 5_000 })
      for (const [index, id] of ids.entries()) {
        assert.equal(member.channel.messages.submit({
          id, recipient: leaderId, body: bodies[index],
        }).status, 'queued')
      }
      const delivered = await leaderDelivery.deliver({ claimId: 'journey-batch' })
      assert.equal(delivered.status, 'recorded')
      assert.deepEqual(
        delivered.outcomes.map(({ id, status }) => [id, status]),
        ids.map(id => [id, 'delivered']),
      )
      assert.equal(hostCalls, 1)

      let outcome = await pending
      let cursor = 0
      for (let index = 0; index < ids.length; index += 1) {
        if (index > 0) outcome = await wait({ after: cursor, timeout_ms: 500 })
        assert.equal(outcome.reason, 'message')
        assert.ok(outcome.message)
        assert.equal(outcome.message.id, ids[index])
        assert.equal(outcome.message.body, bodies[index])
        assert.equal(outcome.message.sender, memberId)
        assert.equal(outcome.message.recipient, leaderId)
        assert.equal(outcome.message.status, 'delivered')
        assert.equal(outcome.cursor, outcome.message.sequence)
        assert.ok(outcome.cursor > cursor)
        assert.deepEqual(await wait({ after: cursor, timeout_ms: 500 }), outcome)
        cursor = outcome.cursor
      }

      assert.deepEqual(await wait({ after: cursor, timeout_ms: 5 }), {
        reason: 'timeout', message: null, cursor,
      })
      const arrivals = await readInbox(leader.agent)
      assert.deepEqual(arrivals.messages.map(({ id }) => id), ids)
      assert.deepEqual(arrivals.messages.map(({ body }) => body), bodies)
      assert.deepEqual(arrivals.counts, {
        queued: 0, claimed: 0, delivered: 24, failed: 0, unknown: 0,
      })

      const beforeStop = await readInbox(member.agent)
      assert.deepEqual(beforeStop.messages.map(({ id }) => id), historyIds)
      assert.deepEqual(beforeStop.counts, {
        queued: 0, claimed: 0, delivered: historyIds.length, failed: 0, unknown: 0,
      })

      const entry = leader.record.entry
      await stop()
      const reDwell = async claimId => {
        const recovered = await mount(process.env.DSH_HOME, workspace)
        try {
          assert.equal(recovered.ctx.agents.get(entry.leaderSessionId), undefined)
          const participant = await recovered.space.open(entry, current, memberId)
          const replay = await callTool(recovered.ctx, participant.agent, 'team_inbox', {})
          assert.equal(replay.isError, false, JSON.stringify(replay))
          const restored = JSON.parse(replay.value)
          assert.deepEqual(restored.messages.map(({ id }) => id), historyIds)
          assert.deepEqual(restored.messages.map(({ body }) => body), historyBodies)
          assert.deepEqual(restored.counts, {
            queued: 0, claimed: 0, delivered: historyIds.length, failed: 0, unknown: 0,
          })

          let sends = 0
          const delivery = createMessageDelivery(participant.channel.messages, () => {
            sends += 1
            return []
          })
          try {
            const report = await delivery.deliver({ claimId })
            assert.equal(report.status, 'empty')
            assert.equal(report.claimId, claimId)
            assert.deepEqual(report.outcomes, [])
            assert.equal(sends, 0)
          } finally {
            delivery.release()
          }
        } finally {
          await recovered.stop()
        }
      }

      await reDwell('journey-redwell-1')
      await reDwell('journey-redwell-2')
    } finally {
      leaderDelivery.release()
    }
  })
})
