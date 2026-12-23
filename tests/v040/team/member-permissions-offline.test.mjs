/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"a6-member-permissions","evidence":["test:pass"],"tests":[
  ["v040-a6-1006-offline","Read-only permission queries and rejected changes do not wake an offline member","Read a retired member's durable revision and tool bindings, reject offline grant and revoke attempts without creating a host agent or permission generation, and confirm the explicit open path still restores the member"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'

function refused(result) {
  if (result?.isError === true) return true
  if (typeof result?.value !== 'string') return false
  try {
    const payload = JSON.parse(result.value)
    return payload && typeof payload === 'object' && payload.status === 'refused'
  } catch {
    return false
  }
}

test('Read-only permission queries and rejected changes do not wake an offline member', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const entry = leader.record.entry
    const target = { team: entry.team, workspace }
    const id = member.channel.binding.member
    const sessionId = member.channel.binding.sessionId

    await space.memberLife(leader, {
      member: id, action: 'archive', commandId: 'a6-offline-archive', expectedRevision: 1,
    }, current)
    await space.memberLife(leader, {
      member: id, action: 'restore', commandId: 'a6-offline-restore', expectedRevision: 2,
    }, current)
    assert.equal(ctx.agents.get(sessionId), undefined)

    const subject = permissionSubject(entry.team, id)
    const snapshot = () => leader.signals.repository.transaction(tx => ({
      permission: tx.get(subject),
      activation: tx.get('activation:' + subject),
    }))
    const before = snapshot()

    const query = await callTool(ctx, leader.agent, 'team_member_permissions', { member: id })
    assert.equal(query.isError, false, String(query.value ?? query.error ?? ''))
    const facts = JSON.parse(query.value)
    assert.ok(Number.isSafeInteger(facts.revision) && facts.revision > 0)
    assert.ok(Array.isArray(facts.tools))
    const read = facts.tools.find(tool => tool && tool.name === 'read' && tool.owner === 'dsh.fs')
    assert.ok(read, 'declared read binding must remain addressable while offline')
    assert.equal(ctx.agents.get(sessionId), undefined, 'permission query must not wake the member')
    assert.deepEqual(snapshot(), before, 'permission query must not reserve a new generation')

    for (const [name, args] of [
      ['team_grant_permission', {
        member: id, expectedRevision: facts.revision, key: read, action: 'read', value: null,
      }],
      ['team_revoke_permission', {
        member: id, expectedRevision: facts.revision, key: read, action: 'read',
      }],
    ]) {
      const rejected = await callTool(ctx, leader.agent, name, args)
      assert.equal(refused(rejected), true, `${name} must refuse an offline member`)
      assert.equal(ctx.agents.get(sessionId), undefined, `${name} must not wake the member`)
      assert.deepEqual(snapshot(), before, `${name} must not create a permission generation`)
    }

    const reopened = await space.open(target, current, id)
    assert.equal(reopened.channel.binding.sessionId, sessionId)
    assert.equal(ctx.agents.get(sessionId), reopened.agent)
    assert.equal(reopened.access.ready(), true)
    const afterOpen = snapshot()
    assert.notEqual(afterOpen.activation?.revision, before.activation?.revision)
  })
})
