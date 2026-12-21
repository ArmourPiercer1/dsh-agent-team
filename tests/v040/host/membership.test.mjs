/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"membership","evidence":["test:pass"],"tests":[
  ["v040-r51-membership-1","new leader explicitly binds the verified session and persists its open permission row","The durable role, host session and permission subject stay linked across changes and recovery"],
  ["v040-r51-membership-2","members have independent bindings, permission rows, and scoped work views","The durable role, host session and permission subject stay linked across changes and recovery"],
  ["v040-r51-membership-3","failed leader and member creation rolls back bindings, permissions, and team state","The durable role, host session and permission subject stay linked across changes and recovery"],
  ["v040-r51-membership-4","unbound sessions are refused and existing sessions or teams are never claimed","The durable role, host session and permission subject stay linked across changes and recovery"],
  ["v040-r51-membership-5","reopen verifies binding and permission row, then enumerates the authoritative roster","The durable role, host session and permission subject stay linked across changes and recovery"],
  ["v040-r51-membership-6","membership requires a live host and newly created sessions, and refuses a paused leader","The durable role, host session and permission subject stay linked across changes and recovery"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { rm } from 'node:fs/promises'
import { openStore } from '@dsh-agent-team/storage'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import { createMembership, permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { newHome, requireHome } from '../support/home.mjs'

function trusted(repository, session) {
  return createMembership(repository, session, { current: () => true, wasJustCreated: () => true })
}

async function makeWorld(t, purpose) {
  const home = await newHome(purpose)
  const workspace = await newHome('membership-work')
  let store = null
  t.after(async () => {
    try {
      if (store !== null) store.close()
    } finally {
      for (const dir of [home, workspace]) await rm(await requireHome(dir), { recursive: true })
    }
  })
  return {
    open(options) {
      if (store !== null) {
        store.close()
        store = null
      }
      store = openStore({ home, workspace, ...options })
      return store
    },
    close() {
      if (store !== null) {
        store.close()
        store = null
      }
    },
  }
}

test('new leader explicitly binds the verified session and persists its open permission row', async (t) => {
  const world = await makeWorld(t, 'membership-leader')
  const store = world.open({ mode: 'initialize' })
  const leaderSession = randomUUID()
  const membership = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId })
  const team = membership.createLeader({
    commandId: 'create-alpha', team: 'alpha', member: 'leader', templates: ['worker'], limit: 2,
  })
  assert.equal(team.id, 'alpha')
  assert.equal(team.leader, 'leader')
  assert.equal(team.revision, 0)
  assert.deepEqual(team.members, [])

  const subject = permissionSubject('alpha', 'leader')
  const stored = store.repository.transaction(tx => ({ link: tx.binding(leaderSession), row: tx.get(subject) }))
  assert.deepEqual(stored.link, {
    sessionId: leaderSession, instanceId: store.instanceId, role: 'leader', team: 'alpha', member: 'leader',
  })
  assert.ok(stored.row)
  assert.equal(stored.row.subject, subject)
  assert.equal(stored.row.revision, 1)
  assert.equal(stored.row.appliedRevision, 1)
  assert.equal(stored.row.pending, null)
  assert.deepEqual(stored.row.value, { open: true })
})

test('members have independent bindings, permission rows, and scoped work views', async (t) => {
  const world = await makeWorld(t, 'membership-members')
  const store = world.open({ mode: 'initialize' })
  const leaderSession = randomUUID()
  const firstSession = randomUUID()
  const secondSession = randomUUID()
  const leader = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId })
  leader.createLeader({ commandId: 'create-alpha', team: 'alpha', member: 'leader', templates: ['worker'], limit: 2 })
  leader.createMember({ commandId: 'add-one', sessionId: firstSession, member: 'one', template: 'worker' })
  const team = leader.createMember({ commandId: 'add-two', sessionId: secondSession, member: 'two', template: 'worker' })
  assert.equal(team.revision, 2)
  assert.deepEqual(team.members.map(member => member.id), ['one', 'two'])
  for (const member of team.members) {
    assert.equal(member.status, 'CREATED')
    assert.equal(member.generation, 1)
    assert.equal(member.active, undefined)
    assert.deepEqual(member.history, [])
  }

  const subjects = {
    leader: permissionSubject('alpha', 'leader'),
    one: permissionSubject('alpha', 'one'),
    two: permissionSubject('alpha', 'two'),
  }
  assert.equal(new Set(Object.values(subjects)).size, 3)
  const stored = store.repository.transaction(tx => ({
    leader: tx.binding(leaderSession),
    one: tx.binding(firstSession),
    two: tx.binding(secondSession),
    leaderRow: tx.get(subjects.leader),
    oneRow: tx.get(subjects.one),
    twoRow: tx.get(subjects.two),
  }))
  assert.equal(stored.leader.role, 'leader')
  assert.equal(stored.leader.member, 'leader')
  assert.equal(stored.one.role, 'member')
  assert.equal(stored.one.member, 'one')
  assert.equal(stored.one.sessionId, firstSession)
  assert.equal(stored.two.role, 'member')
  assert.equal(stored.two.member, 'two')
  assert.equal(stored.two.sessionId, secondSession)
  for (const row of [stored.leaderRow, stored.oneRow, stored.twoRow]) {
    assert.ok(row)
    assert.equal(row.revision, 1)
    assert.deepEqual(row.value, { open: true })
  }

  const first = trusted(store.repository, {
    sessionId: firstSession, instanceId: store.instanceId, generation: 1,
  })
  assert.deepEqual(first.reopen().members.map(member => member.id), ['one'])
  assert.throws(
    () => first.createMember({ commandId: 'member-create', sessionId: randomUUID(), member: 'three', template: 'worker' }),
    error => error?.code === 'FORBIDDEN',
  )
})

test('failed leader and member creation rolls back bindings, permissions, and team state', async (t) => {
  const world = await makeWorld(t, 'membership-rollback')
  const store = world.open({ mode: 'initialize' })
  const leaderSession = randomUUID()
  const leader = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId })
  assert.throws(
    () => leader.createLeader({ commandId: 'bad-team', team: 'alpha', member: 'leader', templates: [], limit: 1 }),
    error => error?.code === 'INVALID_INPUT',
  )
  const leaderSubject = permissionSubject('alpha', 'leader')
  const empty = store.repository.transaction(tx => ({ binding: tx.binding(leaderSession), row: tx.get(leaderSubject) }))
  assert.equal(empty.binding, null)
  assert.equal(empty.row, null)

  const initial = leader.createLeader({ commandId: 'create-alpha', team: 'alpha', member: 'leader', templates: ['worker'], limit: 1 })
  assert.equal(initial.revision, 0)
  const acceptedSession = randomUUID()
  const rejectedSession = randomUUID()
  const afterFirst = leader.createMember({ commandId: 'add-one', sessionId: acceptedSession, member: 'one', template: 'worker' })
  assert.equal(afterFirst.revision, 1)

  const rejectedSubject = permissionSubject('alpha', 'two')
  assert.throws(
    () => leader.createMember({ commandId: 'add-two', sessionId: rejectedSession, member: 'two', template: 'worker' }),
    error => error?.code === 'LIMIT_REACHED',
  )
  const afterFailure = store.repository.transaction(tx => ({
    rejectedBinding: tx.binding(rejectedSession),
    rejectedRow: tx.get(rejectedSubject),
    acceptedBinding: tx.binding(acceptedSession),
  }))
  assert.equal(afterFailure.rejectedBinding, null)
  assert.equal(afterFailure.rejectedRow, null)
  assert.ok(afterFailure.acceptedBinding)

  const roster = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId }).reopen()
  assert.equal(roster.revision, 1)
  assert.deepEqual(roster.members.map(member => member.id), ['one'])
})

test('unbound sessions are refused and existing sessions or teams are never claimed', async (t) => {
  const world = await makeWorld(t, 'membership-unbound')
  const store = world.open({ mode: 'initialize' })
  const leaderSession = randomUUID()
  const memberSession = randomUUID()
  const unknownSession = randomUUID()
  const leader = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId })
  leader.createLeader({ commandId: 'create-alpha', team: 'alpha', member: 'leader', templates: ['worker'], limit: 2 })
  leader.createMember({ commandId: 'add-one', sessionId: memberSession, member: 'one', template: 'worker' })

  const reopened = world.open({ mode: 'resume', expectedInstanceId: store.instanceId })
  assert.equal(reopened.binding, null)
  const outsider = trusted(reopened.repository, { sessionId: unknownSession, instanceId: reopened.instanceId })
  assert.throws(() => outsider.reopen(), error => error?.code === 'FORBIDDEN')
  assert.throws(
    () => outsider.createMember({ commandId: 'claim-member', sessionId: randomUUID(), member: 'two', template: 'worker' }),
    error => error?.code === 'FORBIDDEN',
  )
  assert.throws(() => outsider.createLeader({
    commandId: 'claim-team', team: 'alpha', member: 'other', templates: ['worker'], limit: 2,
  }))

  const trustedLeader = trusted(reopened.repository, { sessionId: leaderSession, instanceId: reopened.instanceId })
  assert.throws(
    () => trustedLeader.createMember({ commandId: 'reuse-session', sessionId: memberSession, member: 'two', template: 'worker' }),
    error => error?.code === 'FORBIDDEN',
  )
  const checked = reopened.repository.transaction(tx => ({
    unknown: tx.binding(unknownSession),
    existing: tx.binding(memberSession),
    otherRow: tx.get(permissionSubject('alpha', 'other')),
    twoRow: tx.get(permissionSubject('alpha', 'two')),
  }))
  assert.equal(checked.unknown, null)
  assert.ok(checked.existing)
  assert.equal(checked.existing.member, 'one')
  assert.equal(checked.existing.sessionId, memberSession)
  assert.equal(checked.otherRow, null)
  assert.equal(checked.twoRow, null)
  assert.deepEqual(trustedLeader.reopen().members.map(member => member.id), ['one'])
})

test('reopen verifies binding and permission row, then enumerates the authoritative roster', async (t) => {
  const world = await makeWorld(t, 'membership-reopen')
  const store = world.open({ mode: 'initialize' })
  const leaderSession = randomUUID()
  const firstSession = randomUUID()
  const secondSession = randomUUID()
  const leader = trusted(store.repository, { sessionId: leaderSession, instanceId: store.instanceId })
  leader.createLeader({ commandId: 'create-alpha', team: 'alpha', member: 'leader', templates: ['worker'], limit: 2 })
  leader.createMember({ commandId: 'add-one', sessionId: firstSession, member: 'one', template: 'worker' })
  leader.createMember({ commandId: 'add-two', sessionId: secondSession, member: 'two', template: 'worker' })

  world.close()
  const reopened = world.open({ mode: 'resume', expectedInstanceId: store.instanceId, sessionId: leaderSession })
  assert.ok(reopened.binding)
  assert.equal(reopened.binding.sessionId, leaderSession)
  assert.equal(reopened.binding.instanceId, store.instanceId)
  assert.equal(reopened.binding.role, 'leader')
  const reopenedLeader = trusted(reopened.repository, { sessionId: leaderSession, instanceId: reopened.instanceId })
  const roster = reopenedLeader.reopen()
  assert.equal(roster.id, 'alpha')
  assert.equal(roster.leader, 'leader')
  assert.equal(roster.revision, 2)
  assert.deepEqual(roster.members.map(member => member.id), ['one', 'two'])

  const work = createWorkService(reopened.repository, reopened.binding, { current: () => true })
  assert.deepEqual(work.get(), roster)
  for (const member of ['leader', 'one', 'two']) {
    const subject = permissionSubject('alpha', member)
    const row = reopened.repository.transaction(tx => tx.get(subject))
    assert.ok(row)
    assert.equal(row.subject, subject)
    assert.equal(row.revision, 1)
    assert.equal(row.appliedRevision, 1)
    assert.equal(row.pending, null)
    assert.deepEqual(row.value, { open: true })
  }

  world.close()
  const memberStore = world.open({ mode: 'resume', expectedInstanceId: store.instanceId, sessionId: firstSession })
  const member = trusted(memberStore.repository, {
    sessionId: firstSession, instanceId: memberStore.instanceId, generation: 1,
  })
  assert.deepEqual(member.reopen().members.map(item => item.id), ['one'])
})

test('membership requires a live host and newly created sessions, and refuses a paused leader', async t => {
  const store = (await makeWorld(t, 'membership-live')).open({ mode: 'initialize' })
  const sessionId = randomUUID(), newId = randomUUID()
  let current = true
  const fresh = new Set()
  const leader = createMembership(store.repository, { sessionId, instanceId: store.instanceId }, {
    current: () => current, wasJustCreated: id => fresh.has(id),
  })
  const input = { commandId: 'new', team: 'alpha', member: 'leader', templates: ['worker'], limit: 2 }
  assert.throws(() => leader.createLeader(input), /new leader/)
  assert.equal(store.repository.transaction(tx => tx.binding(sessionId)), null)
  fresh.add(sessionId)
  leader.createLeader(input)
  const add = () => leader.createMember({ commandId: 'new-member', member: 'mia', template: 'worker', sessionId: newId })
  assert.throws(add, /new member/)
  fresh.add(newId)
  current = false
  assert.throws(add, /activation ended/)
  assert.throws(leader.reopen, /activation ended/)
  current = true
  const key = permissionSubject('alpha', 'leader')
  store.repository.transaction(tx => tx.change(tx.get(key), { open: false }, null))
  assert.throws(add, /permission is paused/)
  assert.equal(store.repository.transaction(tx => tx.binding(newId)), null)
  assert.equal(leader.reopen().members.length, 0)
})
