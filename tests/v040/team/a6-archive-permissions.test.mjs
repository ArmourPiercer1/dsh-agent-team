/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"A6","variant":"archive-permissions","evidence":["test:pass"],"tests":[
  ["v040-a6-archive-permissions","A6 team rc31 none: archiving persists a closed permission record, offline archive and restore reopen it, and the retired permission gate cannot readmit","durable open false and true transitions with activation lease continuity and closed old gate path"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { withTeam } from '../host/team-kit.mjs'

test('A6 team rc31 none: archiving persists a closed permission record, offline archive and restore reopen it, and the retired permission gate cannot readmit', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const link = member.channel.binding
    const team = link.team
    const subject = permissionSubject(team, link.member)
    const target = { team, workspace }
    const row = () => leader.signals.repository.transaction(tx => tx.get(subject))
    const initial = leader.channel.team()
    assert.ok(initial)
    const initialRow = row()
    assert.ok(initialRow)
    const retiredGate = member.access.permissions

    const archived = await space.memberLife(leader, {
      member: link.member, commandId: 'a6-archive-1', expectedRevision: initial.revision, action: 'archive',
    }, current)
    assert.equal(archived.status, 'ARCHIVED')
    const archivedRow = row()
    assert.ok(archivedRow)
    assert.equal(archivedRow.value.open, false)
    assert.equal(archivedRow.pending, null)
    assert.equal(archivedRow.revision, initialRow.revision + 1)
    assert.equal(archivedRow.appliedRevision, archivedRow.revision)
    assert.equal((await space.permissions(target, link.member, current)).status, 'archived')
    await assert.rejects(space.open(target, current, link.member), /member not available/)
    assert.equal(ctx.agents.get(link.sessionId), undefined)

    // A gate that was opened before archive cannot write a replacement after
    // the archive closed the member.
    const late = await retiredGate.replace({
      expectedRevision: archivedRow.revision,
      value: { ...archivedRow.value, open: true, late: true },
      intent: { reason: 'a6-late-reopen' },
    })
    assert.notEqual(late.status, 'applied')
    assert.deepEqual(row(), archivedRow)

    const restored = await space.memberLife(leader, {
      member: link.member, commandId: 'a6-restore-1', expectedRevision: archived.revision, action: 'restore',
    }, current)
    assert.equal(restored.status, 'SETTLED')
    const restoredRow = row()
    assert.ok(restoredRow)
    assert.equal(restoredRow.value.open, true)
    assert.equal(restoredRow.pending, null)
    assert.equal(restoredRow.revision, archivedRow.revision + 1)
    assert.equal(restoredRow.appliedRevision, restoredRow.revision)
    assert.equal((await space.permissions(target, link.member, current)).status, 'offline')
    assert.equal(ctx.agents.get(link.sessionId), undefined)

    const offlineArchived = await space.memberLife(leader, {
      member: link.member, commandId: 'a6-archive-offline', expectedRevision: restored.revision, action: 'archive',
    }, current)
    assert.equal(offlineArchived.status, 'ARCHIVED')
    const offlineRow = row()
    assert.ok(offlineRow)
    assert.equal(offlineRow.value.open, false)
    assert.equal(offlineRow.revision, restoredRow.revision + 1)
    assert.equal(ctx.agents.get(link.sessionId), undefined)

    const offlineRestored = await space.memberLife(leader, {
      member: link.member, commandId: 'a6-restore-offline', expectedRevision: offlineArchived.revision, action: 'restore',
    }, current)
    assert.equal(offlineRestored.status, 'SETTLED')
    const reopenedRow = row()
    assert.ok(reopenedRow)
    assert.equal(reopenedRow.value.open, true)
    assert.equal(reopenedRow.revision, offlineRow.revision + 1)

    const resumed = await space.open(target, current, link.member)
    assert.equal(resumed.channel.binding.sessionId, link.sessionId)
    assert.equal(resumed.access.ready(), true)
    assert.equal(ctx.agents.get(link.sessionId), resumed.agent)
    assert.equal((await space.permissions(target, link.member, current)).status, 'active')
  })
})
