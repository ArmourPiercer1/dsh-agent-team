/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"approval-wake","evidence":["test:pass"],"tests":[
  ["v040-r51-approval-wake","v0.4.0 approval wake makes timeout inert and consumption single-use","Approval delivery interrupts an active wait independently of mailbox delivery"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { rm } from 'node:fs/promises'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovals } from '../../../packages/runtime/src/application/approval.ts'
import { createApprovalQueries } from '../../../packages/runtime/src/application/approval-queries.ts'
import { createPermissions } from '../../../packages/runtime/src/application/permissions.ts'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import { createSignals } from '../../../packages/runtime/src/composition/signals.ts'
import { createWorkQueries } from '../../../packages/runtime/src/application/work-queries.ts'
import { newHome, requireHome } from '../support/home.mjs'

const TEAM = 'approval-wake-team'
const LEADER_ID = 'leader'
const MEMBER_ID = 'worker'
const PERMISSION_SUBJECT = 'team-approval-permission'
const TTL = 60_000
const AUTH_MEMBER = Symbol('member')
const AUTH_LEADER = Symbol('leader')
const TOOL = Object.freeze({ source: 'native', owner: 'v040-test', name: 'bash' })
const OPERATION = Object.freeze({
  action: TOOL,
  target: 'workspace/out.txt',
  payload: Object.freeze({ command: 'touch workspace/out.txt' }),
})

function createManualTimer() {
  let serial = 0
  const timers = new Map()
  return {
    after(_milliseconds, run) {
      const id = ++serial
      timers.set(id, run)
      return () => { timers.delete(id) }
    },
    fire() {
      const entry = timers.entries().next().value
      assert.ok(entry, 'expected a pending wait timer')
      const [id, run] = entry
      timers.delete(id)
      run()
    },
    get size() { return timers.size },
  }
}

function asCaller(link) {
  return Object.freeze({ id: link.member, ...link })
}

function preflight(_caller, request) {
  if (request.action.source !== TOOL.source || request.action.owner !== TOOL.owner ||
      request.action.name !== TOOL.name || !request.target.startsWith('workspace/')) return null
  const payload = JSON.stringify(request.payload)
  if (payload === undefined) return null
  return {
    action: request.action,
    target: request.target,
    payload,
    digest: `intent:${payload.length}`,
    summary: 'Run one approved tool call',
  }
}

function authorize(caller, action, requester) {
  if (caller.team !== TEAM) return false
  if (caller.role === 'leader') return ['approve', 'deny', 'revoke', 'expire'].includes(action)
  return caller.member === requester && ['request', 'withdraw', 'consume', 'expire'].includes(action)
}

test('v0.4.0 approval wake makes timeout inert and consumption single-use', async () => {
  const home = await newHome('approval-wake-home')
  let workspace
  let store, hub
  try {
    assert.equal(await requireHome(home), home)
    workspace = await newHome('approval-wake-work')
    assert.equal(await requireHome(workspace), workspace)
    store = openStore({ home, workspace, mode: 'initialize' })

    hub = createSignals(store.repository)
    const leader = Object.freeze({
      sessionId: 'session-leader', instanceId: store.instanceId, role: 'leader', team: TEAM, member: LEADER_ID,
    })
    const member = Object.freeze({
      sessionId: 'session-member', instanceId: store.instanceId, role: 'member', team: TEAM, member: MEMBER_ID,
    })

    store.repository.transaction(tx => {
      tx.bind(leader)
      tx.bind(member)
      tx.create(PERMISSION_SUBJECT, { open: true })
    })

    const current = true
    const leaderWork = createWorkService(hub.repository, leader, { current: () => current })
    assert.equal(leaderWork.create({ commandId: 'team-create', templates: ['worker'], limit: 2 }).revision, 0)
    assert.equal(leaderWork.evolve({
      commandId: 'member-create', expectedRevision: 0, kind: 'create', id: MEMBER_ID, template: 'worker',
    }).revision, 1)
    assert.equal(leaderWork.evolve({
      commandId: 'assign-work', expectedRevision: 1, kind: 'assign', id: MEMBER_ID, work: 'work-1', mode: 'async',
    }).revision, 2)
    assert.equal(leaderWork.evolve({
      commandId: 'finish-work', expectedRevision: 2, kind: 'finish', id: MEMBER_ID, work: 'work-1',
      result: { checks: 1 },
    }).revision, 3)

    let runtimeGeneration = null
    const runtime = Object.freeze({
      active: () => runtimeGeneration,
      async close(target) {
        const mismatch = target.generation === null
          ? runtimeGeneration !== null
          : runtimeGeneration !== target.generation
        if (mismatch) return Object.freeze({ status: 'failed', reason: 'generation mismatch' })
        runtimeGeneration = null
        return Object.freeze({ status: 'ok' })
      },
      async prepare() { return Object.freeze({ status: 'ok' }) },
      activate(target) {
        if (runtimeGeneration !== null) return Object.freeze({ status: 'failed', reason: 'runtime busy' })
        runtimeGeneration = target.generation
        return Object.freeze({ status: 'ok' })
      },
    })
    const permissions = createPermissions({
      repository: hub.repository, runtime, subject: PERMISSION_SUBJECT, team: TEAM, actor: member,
    })
    const opened = await permissions.recover()
    assert.equal(opened.status, 'applied')
    assert.equal(opened.generation, 1)

    let now = 10_000
    let serial = 0
    const claims = []
    const waitTimer = createManualTimer()
    const callers = new Map([[AUTH_MEMBER, asCaller(member)], [AUTH_LEADER, asCaller(leader)]])

    const approvals = createApprovals({
      repository: hub.repository,
      subject: PERMISSION_SUBJECT,
      team: TEAM,
      ttlMs: TTL,
      resolve: (_action, auth) => callers.get(auth) ?? null,
      authorize,
      admission: permissions,
      preflight,
      consume: consumed => {
        claims.push(consumed.invocation.callId)
        return true
      },
      clock: { now: () => now },
      ids: { next: kind => `${kind}-${++serial}` },
    })

    const approvalQueries = createApprovalQueries({
      repository: hub.repository,
      team: TEAM,
      subject: PERMISSION_SUBJECT,
      actor: leader,
      admission: permissions,
      current: () => current,
      authorize: (viewer, requester) =>
        viewer.role === 'leader' && viewer.member === LEADER_ID &&
        viewer.team === TEAM && requester === MEMBER_ID,
      clock: { now: () => now },
      changes: hub,
    })

    const mailbox = Object.freeze({ query: () => Object.freeze({ messages: Object.freeze([]) }) })
    const leaderQueries = createWorkQueries({
      work: leaderWork, messages: mailbox, approvals: approvalQueries, wakes: hub, timer: waitTimer,
    })
    assert.equal(leaderQueries.team()?.revision, 3)
    assert.deepEqual(leaderQueries.result('work-1')?.result, { checks: 1 })

    let waitSettled = false
    const waiting = leaderQueries.wait({ after: 0, timeoutMs: 1_000 }).then(outcome => {
      waitSettled = true
      return outcome
    })
    await Promise.resolve()
    assert.equal(waitSettled, false)
    assert.equal(waitTimer.size, 1)

    const created = approvals.request(AUTH_MEMBER, { ...OPERATION, expectedRevision: 1 })
    assert.ok(created)
    assert.equal(created.status, 'pending')
    assert.equal(created.revision, 1)
    assert.equal(waitSettled, false)
    const outcome = await waiting
    assert.equal(outcome.reason, 'approval')
    assert.equal(outcome.message, null)
    assert.equal(outcome.cursor, 0)
    assert.equal(waitTimer.size, 0)

    assert.equal(approvalQueries.pending(), true)
    assert.deepEqual(approvalQueries.list().map(item => item.id), [created.id])
    assert.equal(approvalQueries.detail(created.id)?.status, 'pending')
    assert.equal(approvalQueries.detail(created.id)?.execution, 'unconsumed')

    assert.equal(approvals.approve(AUTH_LEADER, created.id, 1)?.status, 'approved')
    assert.equal(approvalQueries.detail(created.id)?.status, 'approved')
    const consumeInput = {
      approvalId: created.id,
      callId: created.payload.callId,
      expectedRevision: 1,
      operation: OPERATION,
    }
    assert.equal(approvals.consume(AUTH_MEMBER, consumeInput).status, 'consumed')
    assert.deepEqual(claims, [created.payload.callId])
    assert.equal(approvals.consume(AUTH_MEMBER, consumeInput).status, 'unknown')
    assert.deepEqual(claims, [created.payload.callId])

    const terminal = approvalQueries.detail(created.id)
    assert.equal(terminal?.id, created.id)
    assert.equal(terminal?.status, 'consumed')
    assert.equal(terminal?.execution, 'not-started')
    const saved = store.repository.transaction(tx => ({
      approval: tx.approval(created.id),
      invocation: tx.invocation(created.payload.callId),
    }))
    assert.equal(saved.approval?.status, 'consumed')
    assert.equal(saved.invocation?.outcome, 'pending')
    assert.equal(saved.invocation?.result, null)

    const second = approvals.request(AUTH_MEMBER, { ...OPERATION, expectedRevision: 1 })
    assert.ok(second)
    const beforeTimeout = store.repository.transaction(tx => tx.approval(second.id))
    assert.equal(beforeTimeout?.status, 'pending')
    now += TTL
    assert.equal(approvalQueries.pending(), false)

    const timed = leaderQueries.wait({ after: 0, timeoutMs: 50 })
    assert.equal(waitTimer.size, 1)
    waitTimer.fire()
    const expiredWait = await timed
    assert.equal(expiredWait.reason, 'timeout')
    assert.equal(expiredWait.message, null)
    assert.equal(expiredWait.cursor, 0)
    assert.equal(waitTimer.size, 0)
    assert.equal(approvalQueries.detail(second.id), null)
    const afterTimeout = store.repository.transaction(tx => tx.approval(second.id))
    assert.deepEqual(afterTimeout, beforeTimeout)
  } finally {
    try {
      hub?.dispose()
      store?.close()
    } finally {
      const targets = workspace === undefined ? [home] : [home, workspace]
      for (const directory of targets) await rm(await requireHome(directory), { recursive: true })
    }
  }
})
