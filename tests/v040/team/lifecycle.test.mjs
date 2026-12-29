/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"lifecycle","evidence":["test:pass"],"tests":[["v040-r52-archive","member lifecycle archives and restores one member without waking it","Archive, reject outdated operations and recover the same member without automatically rerunning a task"],["v040-r52-life-owner","lifecycle routes separate owner confirmations from the agent tool catalog","Only the current owner may apply archive and restore commands when a Leader lacks the matching action grant"]]}]
*/
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

test('member lifecycle archives and restores one member without waking it', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const entry = leader.record.entry
    const target = { team: entry.team, workspace }
    const original = member.channel.binding
    await mkdir(join(workspace, 'src'), { recursive: true })
    await writeFile(join(workspace, 'src/note.txt'), 'available team content')

    assert.equal((await space.read(target, current)).record.state.revision, 1)
    const archive = {
      member: original.member,
      commandId: 'life-archive',
      expectedRevision: 1,
      action: 'archive',
    }
    await assert.rejects(space.memberLife(leader, archive, () => false))
    await assert.rejects(space.memberLife(leader, { ...archive, sessionId: original.sessionId }, current))
    assert.equal((await space.read(target, current)).record.state.revision, 1)

    const other = await space.hire(leader, 'operator', current)
    const otherLink = other.channel.binding
    assert.equal((await space.read(target, current)).record.state.revision, 2)

    const archived = await space.memberLife(leader, { ...archive, expectedRevision: 2 }, current)
    assert.deepEqual({
      team: archived.team,
      member: archived.member,
      action: archived.action,
      revision: archived.revision,
      status: archived.status,
    }, {
      team: entry.team,
      member: original.member,
      action: 'archive',
      revision: 3,
      status: 'ARCHIVED',
    })
    assert.equal(ctx.agents.get(original.sessionId), undefined)
    assert.equal(await space.open(target, current, otherLink.member), other)
    assert.equal(other.access.ready(), true)

    await assert.rejects(space.open(target, current, original.member), /member not available/)
    const staleRead = await callTool(ctx, member.agent, 'read', { file_path: 'src/note.txt' })
      .catch(() => ({ isError: true }))
    assert.equal(staleRead.isError, true)
    assert.equal(ctx.agents.get(original.sessionId), undefined)

    await assert.rejects(space.memberLife(leader, {
      member: original.member,
      commandId: 'life-restore-stale',
      expectedRevision: 2,
      action: 'restore',
    }, current), error => error?.code === 'STALE_REVISION')
    assert.equal((await space.read(target, current)).record.state.revision, 3)

    const restored = await space.memberLife(leader, {
      member: original.member,
      commandId: 'life-restore',
      expectedRevision: 3,
      action: 'restore',
    }, current)
    assert.equal(restored.revision, 4)
    assert.equal(restored.status, 'SETTLED')
    assert.equal(ctx.agents.get(original.sessionId), undefined)
    assert.equal(await space.open(target, current, otherLink.member), other)

    const offlineArchived = await space.memberLife(leader, {
      member: original.member,
      commandId: 'life-archive-offline',
      expectedRevision: 4,
      action: 'archive',
    }, current)
    assert.equal(offlineArchived.revision, 5)
    assert.equal(offlineArchived.status, 'ARCHIVED')
    assert.equal(ctx.agents.get(original.sessionId), undefined)

    const restoredAgain = await space.memberLife(leader, {
      member: original.member,
      commandId: 'life-restore-offline',
      expectedRevision: 5,
      action: 'restore',
    }, current)
    assert.equal(restoredAgain.revision, 6)
    assert.equal(ctx.agents.get(original.sessionId), undefined)

    const sleeping = await space.permissions(target, original.member, current)
    assert.equal(sleeping.status, 'offline')
    assert.deepEqual(sleeping.tools, [])
    assert.equal(ctx.agents.get(original.sessionId), undefined, 'inspection must not wake a member')
    const resumed = await space.open(target, current, original.member)
    assert.equal(resumed.channel.binding.sessionId, original.sessionId)
    assert.equal(resumed.access.ready(), true)
    assert.equal(ctx.agents.get(original.sessionId), resumed.agent)
    assert.match(JSON.stringify(await callTool(ctx, resumed.agent, 'read', {
      file_path: 'src/note.txt',
    })), /available team content/)

    await assert.rejects(space.memberLife(leader, {
      member: original.member,
      commandId: 'life-archive',
      expectedRevision: 6,
      action: 'restore',
    }, current), error => error?.code === 'INVALID_INPUT')

    const replay = await space.memberLife(leader, { ...archive, expectedRevision: 2 }, current)
    assert.equal(replay.revision, 6)
    assert.equal(replay.status, 'SETTLED')
    assert.equal(await space.open(target, current, original.member), resumed)
    assert.equal(ctx.agents.get(original.sessionId), resumed.agent)

    await assert.rejects(space.memberLife(leader, {
      member: 'not-a-member',
      commandId: 'life-unknown',
      expectedRevision: 6,
      action: 'archive',
    }, current), error => error?.code === 'MEMBER_NOT_FOUND')
    assert.equal(await space.open(target, current, otherLink.member), other)
    assert.equal(other.access.ready(), true)
  })
})

test('lifecycle routes separate owner confirmations from the agent tool catalog', async () => {
  await withTeam(async ({ ctx, leader, member, workspace, current, space }) => {
    const { team, member: id, sessionId } = member.channel.binding
    const api = teamCommands(space)
    const run = (revision, operation, requestId, extra = {}) =>
      api({ action: 'member-life', data: { team, workspace, member: id, operation, revision, requestId, ...extra } }, current)
    for (const agent of [leader.agent, member.agent]) {
      assert.equal(ctx.tools.get('team_archive_member', agent), undefined)
      assert.equal(ctx.tools.get('team_restore_member', agent), undefined)
    }
    await assert.rejects(run(1, 'archive', 'test1', { actor: 'owner' }))
    await assert.rejects(run(1, 'archive', 'test1', { member: leader.channel.binding.member }))
    assert.equal((await run(1, 'archive', 'test1')).status, 'ARCHIVED')
    assert.equal(ctx.agents.get(sessionId), undefined)
    await assert.rejects(run(1, 'restore', 'test2'))
    assert.equal((await run(2, 'restore', 'test2')).status, 'SETTLED')
    assert.equal(ctx.agents.get(sessionId), undefined)
  })
})
