/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"directory","evidence":["test:pass"],"tests":[
  ["v040-r51-directory-1","team directory persists, pages stably, and deduplicates","Only visible, recorded teams are returned in stable pages"],
  ["v040-r51-directory-2","team directory hides invisible, foreign, and unbound entries","Only visible, recorded teams are returned in stable pages"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { createTeamDirectory } from '../../../packages/runtime/src/composition/directory.ts'
import { newHome, requireHome } from '../support/home.mjs'

test('team directory persists, pages stably, and deduplicates', async () => {
  const home = await newHome('directory-pages-home')
  const workspace = await newHome('directory-pages-space')
  let opened
  try {
    const first = openStore({ home, workspace, mode: 'initialize' })
    opened = first
    const { instanceId, repository } = first
    const directory = createTeamDirectory(repository)
    const entryFor = (index) => ({
      team: `team-${index}`, instanceId, leaderSessionId: `session-${index}`,
      name: `Team ${index}`, workspace: `/workspace/${index}`,
    })
    const register = (tx, index) => {
      const entry = entryFor(index)
      tx.bind({ sessionId: entry.leaderSessionId, instanceId, role: 'leader', team: entry.team, member: `leader-${index}` })
      return directory.register(tx, entry)
    }
    for (let index = 1; index <= 10; index += 1) repository.transaction((tx) => { register(tx, index) })
    repository.transaction((tx) => { directory.register(tx, entryFor(1)) })
    assert.equal(directory.list({ canView: () => true }).total, 10)
    assert.throws(() => repository.transaction((tx) => directory.register(tx, { ...entryFor(1), name: 'Conflict' })), /conflict/i)
    assert.equal(directory.list({ canView: () => true }).items.find((item) => item.team === 'team-1').name, 'Team 1')

    first.close()
    const resumed = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId })
    opened = resumed
    const afterRestart = createTeamDirectory(resumed.repository)
    const all = afterRestart.list({ canView: () => true })
    assert.ok(all.items.length > 8)
    assert.equal(all.total, 10)
    assert.equal(all.nextAfter, null)
    assert.deepEqual(all.items.map((item) => item.team), Array.from({ length: 10 }, (_, index) => `team-${index + 1}`))

    const page1 = afterRestart.list({ canView: () => true, limit: 4 })
    assert.deepEqual(page1.items.map((item) => item.team), ['team-1', 'team-2', 'team-3', 'team-4'])
    assert.notEqual(page1.nextAfter, null)
    resumed.repository.transaction((tx) => {
      const entry = entryFor(11)
      tx.bind({ sessionId: entry.leaderSessionId, instanceId, role: 'leader', team: entry.team, member: 'leader-11' })
      afterRestart.register(tx, entry)
    })
    const collected = [...page1.items]
    let cursor = page1.nextAfter
    let page = page1
    while (cursor !== null) {
      page = afterRestart.list({ canView: () => true, limit: 4, after: cursor })
      collected.push(...page.items)
      cursor = page.nextAfter
    }
    assert.deepEqual(collected.map((item) => item.team), Array.from({ length: 11 }, (_, index) => `team-${index + 1}`))
    assert.equal(new Set(collected.map((item) => item.team)).size, 11)
    assert.equal(page.total, 11)
  } finally {
    try { opened?.close() } finally {
      await Promise.all([
        rm(await requireHome(home), { recursive: true }),
        rm(await requireHome(workspace), { recursive: true }),
      ])
    }
  }
})

test('team directory hides invisible, foreign, and unbound entries', async () => {
  const home = await newHome('directory-guard-home')
  const workspace = await newHome('directory-guard-space')
  let opened
  try {
    const store = openStore({ home, workspace, mode: 'initialize' })
    opened = store
    const { instanceId, repository } = store
    const directory = createTeamDirectory(repository)
    const visible = { team: 'visible', instanceId, leaderSessionId: 'session-visible', name: 'Visible Title', workspace: '/ws/visible' }
    const hidden = { team: 'hidden', instanceId, leaderSessionId: 'session-hidden', name: 'Hidden Title', workspace: '/ws/hidden' }
    const mismatch = { team: 'mismatch', instanceId: 'foreign-instance', leaderSessionId: 'session-mismatch', name: 'Foreign Title', workspace: '/ws/mismatch' }
    const unbound = { team: 'unbound', instanceId, leaderSessionId: 'session-unbound', name: 'Unbound Title', workspace: '/ws/unbound' }
    const memberEntry = { team: 'member-team', instanceId, leaderSessionId: 'session-member', name: 'Member Title', workspace: '/ws/member' }
    const link = (sessionId, team, member, role = 'leader', instance = instanceId) => ({ sessionId, instanceId: instance, role, team, member })
    repository.transaction((tx) => {
      tx.bind(link(visible.leaderSessionId, visible.team, 'leader-visible'))
      tx.bind(link(hidden.leaderSessionId, hidden.team, 'leader-hidden'))
      tx.bind(link(mismatch.leaderSessionId, mismatch.team, 'leader-mismatch'))
      tx.bind(link(memberEntry.leaderSessionId, memberEntry.team, 'member-one', 'member'))
      directory.register(tx, visible)
      directory.register(tx, hidden)
      assert.throws(() => directory.register(tx, unbound), /leader binding/)
      assert.throws(() => directory.register(tx, mismatch), /leader binding/)
      assert.throws(() => directory.register(tx, memberEntry), /leader binding/)
      assert.throws(() => directory.register(tx, { ...visible, name: '   ' }), /invalid team directory/)
      assert.throws(() => directory.register(tx, { ...visible, extra: true }), /invalid team directory/)
      assert.throws(() => directory.register(tx, { ...visible, team: 'other' }), /leader binding/)
      assert.throws(() => directory.register(null, visible), /transaction/)
      assert.throws(() => directory.register(tx, null), /entry/)
    })
    repository.transaction((tx) => {
      const forged = (binding, entry) => directory.register({
        get: (subject) => tx.get(subject),
        create: (subject, value) => tx.create(subject, value),
        append: (subject, id, type, body) => tx.append(subject, id, type, body),
        binding: () => binding,
      }, entry)
      forged({ sessionId: mismatch.leaderSessionId, instanceId: mismatch.instanceId, role: 'leader', team: mismatch.team, member: 'leader-mismatch' }, mismatch)
      forged({ sessionId: unbound.leaderSessionId, instanceId, role: 'leader', team: unbound.team, member: 'leader-unbound' }, unbound)
      forged({ sessionId: memberEntry.leaderSessionId, instanceId, role: 'leader', team: memberEntry.team, member: 'leader-member' }, memberEntry)
    })

    const checked = []
    const allowVisible = (entry) => { checked.push(entry.team); return entry.team === 'visible' }
    const page = directory.list({ canView: allowVisible, limit: 10 })
    assert.deepEqual(page.items.map((item) => item.team), ['visible'])
    assert.equal(page.total, 1)
    assert.deepEqual(checked.sort(), ['hidden', 'visible'])
    const serialized = JSON.stringify(page)
    for (const title of ['Hidden Title', 'Foreign Title', 'Unbound Title', 'Member Title']) assert.equal(serialized.includes(title), false)
    assert.deepEqual(directory.get('visible', allowVisible), visible)
    for (const team of ['hidden', 'mismatch', 'unbound', 'member-team', 'missing']) assert.equal(directory.get(team, allowVisible), null)
    assert.equal(directory.get('mismatch', () => true), null)
    assert.equal(directory.get('unbound', () => true), null)
    assert.equal(directory.get('member-team', () => true), null)
    assert.equal(directory.get('visible', () => 'yes'), null)
    assert.deepEqual(directory.list({ canView: () => 'yes' }).items, [])
    assert.equal(directory.list({ canView: () => 'yes' }).total, 0)
    assert.throws(() => createTeamDirectory(null), /invalid team directory/)
    assert.throws(() => createTeamDirectory({}), /invalid team directory/)
    assert.throws(() => directory.list({}), /canView/)
    assert.throws(() => directory.list({ canView: () => true, cursor: 0 }), /query/)
    assert.throws(() => directory.list({ canView: () => true, after: -1 }), /after/)
    assert.throws(() => directory.list({ canView: () => true, after: 1.5 }), /after/)
    assert.throws(() => directory.list({ canView: () => true, limit: 0 }), /limit/)
    assert.throws(() => directory.list({ canView: () => true, limit: 1001 }), /limit/)
    assert.throws(() => directory.get('', () => true), /team/)
    assert.throws(() => directory.get('visible'), /canView/)
  } finally {
    try { opened?.close() } finally {
      await Promise.all([
        rm(await requireHome(home), { recursive: true }),
        rm(await requireHome(workspace), { recursive: true }),
      ])
    }
  }
})
