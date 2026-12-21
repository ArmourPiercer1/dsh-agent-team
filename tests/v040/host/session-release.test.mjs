/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"session-release","evidence":["test:pass"],"tests":[
  ["v040-r51-session-release-1","A failed host release keeps the session inactive and retries only unfinished work","Failed disposals stay inactive and retry until every managed resource is released once"],
  ["v040-r51-session-release-2","Only the assigned second member can report and finish its own work","A second member alone can report and complete its own assignment"],
  ["v040-r51-session-release-3","Cancelled activation keeps a failed rollback until the next Team shutdown","A cancelled installation cannot abandon a partially released host agent"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../ordinary/host.mjs'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { withTeam } from './team-kit.mjs'

test('A failed host release keeps the session inactive and retries only unfinished work', async () => {
  const releases = []
  let fail = true
  const decorate = agents => ({
    get: id => agents.get(id),
    async create(options) {
      const handle = await agents.create(options)
      return {
        agent: handle.agent,
        async dispose() {
          releases.push(options.sessionId)
          if (fail) {
            fail = false
            throw new Error('isolated failure')
          }
          await handle.dispose()
        },
      }
    },
  })
  await withTeam(async ({ ctx, space, leader, member }) => {
    const ids = [leader, member].map(s => s.agent.session.id)
    await assert.rejects(space.stop(), /isolated failure/)
    assert.deepEqual([...releases].sort(), [...ids].sort())
    assert.equal(leader.access.ready(), false)
    assert.equal(member.access.ready(), false)
    assert.ok((await callTool(ctx, leader.agent, 'team_status', {})).isError)
    await Promise.all([space.stop(), space.stop()])
    assert.equal(releases.length, 3)
    assert.equal(releases[2], releases[0])
    assert.ok(ids.every(id => !ctx.agents.get(id)))
    await space.stop()
    assert.equal(releases.length, 3)
  }, { decorate })
})

test('Only the assigned second member can report and finish its own work', async () => {
  await withTeam(async ({ leader, member, space, current }) => {
    const second = await space.hire(leader, 'operator', current)
    const id = second.channel.binding.member
    const service = session => collaboration(space, session, session.access.generation(), () => 'submitted')
    const owner = service(leader)
    const other = service(member)
    const recipient = service(second)
    assert.equal(leader.channel.team().members[1].id, id)
    const { work } = await owner.assign('assign-second', { member: id, prompt: 'check notes', mode: 'async' })
    assert.deepEqual(second.channel.team().members.map(m => m.id), [id])
    assert.throws(() => other.report('progress-first', 'busy'), /no active work/)
    assert.equal(recipient.report('progress-second', 'checking').sender, id)
    const own = await owner.assign('assign-first', {
      member: member.channel.binding.member, prompt: 'another task', mode: 'async',
    })
    assert.notEqual(work, own.work)
    const before = leader.channel.inbox()
    const state = leader.channel.team()
    await assert.rejects(other.finish('finish-first', work, 'wrong member'))
    assert.deepEqual(leader.channel.team(), state)
    assert.deepEqual(leader.channel.inbox(), before)
    // Delivery can fail after the durable completion. Retrying that exact
    // invocation repairs the missing notification without a second change.
    const interrupted = { ...second, channel: {
      ...second.channel,
      messages: { ...second.channel.messages, submit() { throw new Error('missing notification') } },
    } }
    await assert.rejects(service(interrupted).finish('finish-second', work, 'ready'), /missing notification/)
    const completed = leader.channel.team()
    assert.equal(owner.result(work).result, 'ready')
    assert.deepEqual(leader.channel.inbox(), before)
    await assert.rejects(recipient.finish('finish-different', work, 'ready'))
    await assert.rejects(recipient.finish('finish-second', work, 'changed'))
    assert.deepEqual(leader.channel.inbox(), before)
    for (let i = 0; i < 2; i++) {
      assert.equal((await recipient.finish('finish-second', work, 'ready')).status, 'finished')
    }
    assert.deepEqual(leader.channel.team(), completed)
    const confirmations = leader.channel.inbox().messages.filter(m => m.body === 'Completed ' + work)
    assert.equal(confirmations.length, 1)
    assert.equal(confirmations[0].sender, id)
    assert.equal((await other.finish('complete-first', own.work, 'independent')).status, 'finished')
    assert.equal(owner.result(own.work).result, 'independent')
  }, { members: 2 })
})

test('Cancelled activation keeps a failed rollback until the next Team shutdown', async () => {
  let cancel = false
  let admitted = true
  let attempts = 0
  let failed
  const decorate = agents => ({
    get: id => agents.get(id),
    async create(input) {
      const handle = await agents.create(input)
      if (!cancel) return handle
      admitted = false
      failed = input.sessionId
      return {
        agent: handle.agent,
        async dispose() {
          if (++attempts === 1) throw new Error('activation cleanup pending')
          await handle.dispose()
        },
      }
    },
  })
  await withTeam(async ({ ctx, space, leader }) => {
    cancel = true
    await assert.rejects(space.hire(leader, 'operator', () => admitted), /activation cleanup pending/)
    assert.equal(attempts, 1)
    assert.equal(leader.channel.team().members.length, 1)
    await space.stop()
    assert.equal(attempts, 2)
    assert.equal(ctx.agents.get(failed), undefined)
  }, { decorate, members: 2 })
})
