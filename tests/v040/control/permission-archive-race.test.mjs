/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"none","owner":"A6","variant":"permission-archive-race","evidence":["test:pass"],"tests":[
  ["v040-a6-permission-archive-race","A6 control team none: archive discards an in-flight pending permission change and an archived member rejects later replacement","pending revision is reverted to the prior value on archive and archive-first replacement is refused without durable writes"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createPermissions } from '../../../packages/runtime/src/application/permissions.ts'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { memberLife } from '../../../packages/runtime/src/composition/member-lifecycle.ts'
import { newHome, requireHome } from '../support/home.mjs'

function controllableRuntime() {
  let generation = null
  let blockNext = false
  let release = null
  let enteredResolve = null
  let entered = null
  const runtime = {
    active: () => generation,
    async close(target) {
      if (blockNext) {
        blockNext = false
        enteredResolve?.()
        await new Promise(resolve => { release = resolve })
      }
      if (target.generation === null) {
        if (generation !== null) return { status: 'failed', reason: 'generation mismatch' }
        return { status: 'ok' }
      }
      if (generation !== target.generation) return { status: 'failed', reason: 'generation mismatch' }
      generation = null
      return { status: 'ok' }
    },
    async prepare() { return { status: 'ok' } },
    activate(target) {
      if (generation !== null) return { status: 'failed', reason: 'runtime busy' }
      generation = target.generation
      return { status: 'ok' }
    },
  }
  return {
    runtime,
    blockNextClose() {
      blockNext = true
      entered = new Promise((resolve) => { enteredResolve = resolve })
      return entered
    },
    entered() { return entered },
    release() {
      const resume = release
      release = null
      resume?.()
    },
  }
}

test('A6 control team none: archive discards an in-flight pending permission change and an archived member rejects later replacement', async () => {
  const home = await newHome('a6-permission-race')
  const workspace = await newHome('a6-permission-race-work')
  let store
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const team = 'a6-race-team'
    const leaderLink = Object.freeze({
      sessionId: 'a6-race-leader-session', instanceId: store.instanceId,
      role: 'leader', team, member: 'a6-race-leader',
    })
    const memberLink = Object.freeze({
      sessionId: 'a6-race-member-session', instanceId: store.instanceId,
      role: 'member', team, member: 'a6-race-member',
    })
    const subject = permissionSubject(team, memberLink.member)
    store.repository.transaction((tx) => {
      tx.bind(leaderLink)
      tx.bind(memberLink)
      tx.create(subject, { open: true, tag: 'base' })
      tx.create(`dsh.member-session.v1:${team}:${memberLink.member}`, { sessionId: memberLink.sessionId })
    })
    const work = createWorkService(store.repository, leaderLink, { current: () => true })
    work.create({ commandId: 'a6-team', templates: ['researcher'], limit: 4 })
    const created = work.evolve({
      commandId: 'a6-create-member', expectedRevision: 0, kind: 'create',
      id: memberLink.member, template: 'researcher',
    })
    assert.equal(created.revision, 1)
    const leader = {
      channel: { binding: leaderLink, work },
      record: {
        entry: { workspace, team, instanceId: store.instanceId, leaderSessionId: leaderLink.sessionId },
        leader: leaderLink,
        state: created,
        blueprint: { data: {} },
      },
      signals: { repository: store.repository, clock: { now: () => Date.now() } },
      access: { ready: () => true },
    }
    const pool = { sessions: new Map([[leaderLink.sessionId, leader]]), retire: async () => {} }
    const owner = { owner: () => true }
    const row = () => store.repository.transaction(tx => tx.get(subject))

    const firstRuntime = controllableRuntime()
    const permissions = createPermissions({
      repository: store.repository, runtime: firstRuntime.runtime,
      subject, team, actor: memberLink,
    })
    const opened = await permissions.recover()
    assert.equal(opened.status, 'applied')
    const before = row()
    assert.equal(before.revision, 1)
    assert.equal(before.value.tag, 'base')

    const entered = firstRuntime.blockNextClose()
    const replacing = permissions.replace({
      expectedRevision: before.revision,
      value: { open: true, tag: 'grant' },
      intent: { reason: 'a6-inflight-change' },
    })
    await entered
    const pending = row()
    assert.notEqual(pending.pending, null)
    assert.equal(pending.value.tag, 'grant')

    const archived = await memberLife(pool, leader, {
      member: memberLink.member, commandId: 'a6-race-archive',
      expectedRevision: created.revision, action: 'archive',
    }, owner)
    assert.equal(archived.status, 'ARCHIVED')
    const archivedRow = row()
    assert.equal(archivedRow.pending, null)
    assert.equal(archivedRow.value.open, false)
    assert.equal(archivedRow.value.tag, 'base')
    assert.equal(archivedRow.appliedRevision, archivedRow.revision)

    firstRuntime.release()
    const replaced = await replacing
    assert.notEqual(replaced.status, 'applied')
    const afterReplace = row()
    assert.deepEqual(afterReplace, archivedRow, 'the failed in-flight replacement must not rewrite durable permission state')

    const restored = await memberLife(pool, leader, {
      member: memberLink.member, commandId: 'a6-race-restore',
      expectedRevision: archived.revision, action: 'restore',
    }, owner)
    assert.equal(restored.status, 'SETTLED')
    const restoredRow = row()
    assert.equal(restoredRow.pending, null)
    assert.equal(restoredRow.value.open, true)
    assert.equal(restoredRow.value.tag, 'base', 'the discarded pending change must not become effective on restore')

    // Archive first, then a previously opened permission gate attempts a
    // replacement at the revision it still believes is open.
    const secondRuntime = controllableRuntime()
    const latePermissions = createPermissions({
      repository: store.repository, runtime: secondRuntime.runtime,
      subject, team, actor: memberLink,
    })
    const reopened = await latePermissions.recover()
    assert.equal(reopened.status, 'applied')
    const openRevision = restoredRow.revision
    const archivedAgain = await memberLife(pool, leader, {
      member: memberLink.member, commandId: 'a6-race-archive-2',
      expectedRevision: restored.revision, action: 'archive',
    }, owner)
    assert.equal(archivedAgain.status, 'ARCHIVED')
    const closedRow = row()
    assert.equal(closedRow.value.open, false)
    const late = await latePermissions.replace({
      expectedRevision: openRevision,
      value: { open: true, tag: 'late' },
      intent: { reason: 'a6-late-change' },
    })
    assert.equal(late.status, 'refused')
    assert.deepEqual(row(), closedRow, 'archive-first replacement must fail without durable writes')
    assert.equal(latePermissions.admit(), null)
    assert.equal(closedRow.pending, null)
  } finally {
    try { store?.close() } finally {
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
