/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"a6-owner-change-offline","evidence":["test:pass"],"tests":[
  ["v040-a6-1006-owner","Owner permission changes do not wake or retire an offline member","The owner dispatcher refuses an offline member permission change without creating a host agent or advancing the durable permission record"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeam } from '../host/team-kit.mjs'
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'

test('Owner permission changes do not wake or retire an offline member', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const entry = leader.record.entry
    const memberId = member.channel.binding.member
    const sessionId = member.channel.binding.sessionId
    await space.memberLife(leader, {
      member: memberId, action: 'archive', commandId: 'a6-owner-archive', expectedRevision: 1,
    }, current)
    await space.memberLife(leader, {
      member: memberId, action: 'restore', commandId: 'a6-owner-restore', expectedRevision: 2,
    }, current)
    assert.equal(ctx.agents.get(sessionId), undefined)
    const subject = permissionSubject(entry.team, memberId)
    const snapshot = () => leader.signals.repository.transaction(tx => ({
      permission: tx.get(subject),
      activation: tx.get('activation:' + subject),
    }))
    const before = snapshot()
    const dispatch = teamCommands(space)
    const target = { team: entry.team, workspace }
    const facts = await space.permissionFacts(target, memberId, current)
    const read = facts.tools.find(tool => tool && tool.name === 'read' && tool.owner === 'dsh.fs')
    assert.ok(read, 'durable read binding remains addressable while offline')
    await assert.rejects(
      dispatch({ action: 'change', data: {
        workspace, team: entry.team, member: memberId,
        change: { expectedRevision: facts.revision, key: read, action: 'read', value: null },
      } }, current),
      /unavailable|refused/i,
    )
    assert.equal(ctx.agents.get(sessionId), undefined, 'owner change must not create a host agent')
    assert.deepEqual(snapshot(), before, 'owner change must not advance a permission generation')
  })
})
