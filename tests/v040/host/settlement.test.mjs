/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"settlement","evidence":["test:pass"],"tests":[
  ["v040-r51-settlement-1","same consumed call is reread identically and huge output is summarized","A consumed operation records a bounded result once and uncertain outcomes are not replayed"],
  ["v040-r51-settlement-2","launch error settles once and refusal before launch never invokes the action","A consumed operation records a bounded result once and uncertain outcomes are not replayed"],
  ["v040-r51-settlement-3","restart keeps the call owner-readable and unknown recovery never relaunches","A consumed operation records a bounded result once and uncertain outcomes are not replayed"]
]}]
*/
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import test from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovals } from '../../../packages/runtime/src/application/approval.ts'
import { createSettlement } from '../../../packages/runtime/src/composition/settlement.ts'
import { newHome, requireHome } from '../support/home.mjs'

const NOW = 5_000, TTL = 60_000, SUBJECT = 'settlement-subject'
const SESSION = 'settlement-session', TEAM = 'settlement-team', MEMBER = 'worker'
const AUTH = Symbol('authorized-caller')
const KEY = Object.freeze({ source: 'native', owner: 'fixture', name: 'bash' })
const OPERATION = Object.freeze({
  action: KEY, target: 'out/result.txt', payload: Object.freeze({ command: 'printf ok' }),
})

const sameLink = (left, right) => left.sessionId === right.sessionId && left.instanceId === right.instanceId &&
  left.role === right.role && left.team === right.team && left.member === right.member

async function createCase(purpose) {
  const home = await newHome(`${purpose}-home`), workspace = await newHome(`${purpose}-workspace`)
  await requireHome(home)
  await requireHome(workspace)
  const store = openStore({ home, workspace, mode: 'initialize' })
  const link = Object.freeze({ sessionId: SESSION, instanceId: store.instanceId, role: 'member', team: TEAM, member: MEMBER })
  const caller = Object.freeze({ ...link, id: MEMBER })
  store.repository.transaction(tx => { tx.bind(link); tx.create(SUBJECT, { open: true }) })
  return { home, workspace, store, link, caller }
}

async function closeAndRemove(store, ...directories) {
  try { store.close() } finally {
    for (const directory of directories) await rm(await requireHome(directory), { recursive: true })
  }
}

function makeGate(link) {
  const control = { generation: 1, calls: 0, failAt: 0 }
  const admission = {
    admitIn(tx) {
      control.calls += 1
      if (control.failAt > 0 && control.calls >= control.failAt) return null
      const row = tx.get(SUBJECT), stored = tx.binding(link.sessionId)
      if (row === null || stored === null || !sameLink(stored, link) || row.subject !== SUBJECT ||
        row.revision !== row.appliedRevision || row.pending !== null || row.value.open !== true) return null
      return Object.freeze({
        subject: SUBJECT, team: TEAM, revision: row.revision, generation: control.generation, actor: stored,
      })
    },
  }
  return { control, admission }
}

function makeApprovals(store, caller, admission, consume) {
  let serial = 0
  return createApprovals({
    repository: store.repository, subject: SUBJECT, team: TEAM, ttlMs: TTL,
    resolve: (_action, auth) => auth === AUTH ? caller : null, authorize: () => true, admission, consume,
    preflight: (_who, request) => {
      if (request.action.source !== KEY.source || request.action.owner !== KEY.owner ||
        request.action.name !== KEY.name || request.target !== OPERATION.target) return null
      const payload = JSON.stringify(request.payload)
      if (payload === undefined) return null
      return Object.freeze({ action: request.action, target: request.target, payload, digest: 'settlement-digest', summary: 'execute approved operation' })
    },
    clock: { now: () => NOW }, ids: { next: kind => `${kind}-${++serial}` },
  })
}

function approved(approvals) {
  const view = approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
  assert.ok(view)
  assert.equal(approvals.approve(AUTH, view.id, 1)?.status, 'approved')
  const input = { approvalId: view.id, callId: view.payload.callId, expectedRevision: view.revision, operation: OPERATION }
  return { view, input }
}

test('same consumed call is reread identically and huge output is summarized', async () => {
  const c = await createCase('settle-read')
  const { admission } = makeGate(c.link)
  let launches = 0
  try {
    const settlement = createSettlement({
      repository: c.store.repository, subject: SUBJECT, caller: c.caller, admission,
      clock: { now: () => NOW }, maxResultBytes: 1024,
      launch: () => { launches += 1; return { outcome: 'succeeded', result: { exitCode: 0, output: 'RAW-SECRET-' + 'x'.repeat(20_000) } } },
    })
    const approvals = makeApprovals(c.store, c.caller, admission, settlement.claim)
    const { view, input } = approved(approvals)
    assert.equal(approvals.consume(AUTH, input).status, 'consumed')
    assert.equal(launches, 1)
    const first = settlement.status(view.payload.callId)
    assert.ok(first)
    assert.equal(first.status, 'succeeded')
    assert.equal(first.result?.truncated, true)
    assert.ok(typeof first.result?.bytes === 'number' && first.result.bytes > 1024)
    assert.match(String(first.result?.sha256), /^[0-9a-f]{64}$/)
    assert.equal(JSON.stringify(first).includes('RAW-SECRET'), false)
    assert.deepEqual(settlement.status(view.payload.callId), first)
    assert.deepEqual(approvals.consume(AUTH, input), { status: 'unknown' })
    assert.equal(launches, 1)
    assert.deepEqual(settlement.status(view.payload.callId), first)
  } finally { await closeAndRemove(c.store, c.home, c.workspace) }
})

test('launch error settles once and refusal before launch never invokes the action', async () => {
  const c = await createCase('settle-fail')
  const { control, admission } = makeGate(c.link)
  let launches = 0
  try {
    const settlement = createSettlement({
      repository: c.store.repository, subject: SUBJECT, caller: c.caller, admission,
      clock: { now: () => NOW },
      launch: () => { launches += 1; throw new Error('SECRET-FAILURE-DETAIL') },
    })
    const approvals = makeApprovals(c.store, c.caller, admission, settlement.claim)
    const first = approved(approvals)
    assert.equal(approvals.consume(AUTH, first.input).status, 'consumed')
    assert.equal(launches, 1)
    const failed = settlement.status(first.view.payload.callId)
    assert.ok(failed)
    assert.equal(failed.status, 'failed')
    assert.equal(failed.result?.failed, true)
    assert.equal(JSON.stringify(failed).includes('SECRET-FAILURE-DETAIL'), false)
    assert.deepEqual(approvals.consume(AUTH, first.input), { status: 'unknown' })
    assert.equal(launches, 1)
    const second = approved(approvals)
    control.calls = 0; control.failAt = 2
    assert.deepEqual(approvals.consume(AUTH, second.input), { status: 'unknown' })
    const blocked = settlement.status(second.view.payload.callId)
    assert.ok(blocked)
    assert.equal(blocked.status, 'not-started')
    assert.equal(blocked.result, null)
    assert.equal(launches, 1)
    control.failAt = 0
    assert.deepEqual(approvals.consume(AUTH, second.input), { status: 'unknown' })
    assert.equal(launches, 1)
    assert.deepEqual(settlement.status(second.view.payload.callId), blocked)
  } finally { await closeAndRemove(c.store, c.home, c.workspace) }
})

test('restart keeps the call owner-readable and unknown recovery never relaunches', async () => {
  const c = await createCase('settle-restart')
  const { control, admission } = makeGate(c.link)
  let launches = 0
  let probe = 'unknown'
  try {
    const first = createSettlement({
      repository: c.store.repository, subject: SUBJECT, caller: c.caller, admission,
      clock: { now: () => NOW },
      launch: () => { launches += 1; return new Promise(() => {}) },
    })
    const approvals = makeApprovals(c.store, c.caller, admission, first.claim)
    const { view, input } = approved(approvals)
    assert.equal(approvals.consume(AUTH, input).status, 'consumed')
    assert.equal(launches, 1)
    const callId = view.payload.callId, instanceId = c.store.instanceId
    c.store.close()
    c.store = openStore({ home: c.home, workspace: c.workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId: SESSION })
    control.generation = 2
    const fresh = createSettlement({
      repository: c.store.repository, subject: SUBJECT, caller: c.caller, admission,
      clock: { now: () => NOW }, probeWriter: () => probe,
      launch: () => { launches += 1; return { outcome: 'succeeded', result: { exitCode: 0 } } },
    })
    assert.equal(fresh.status(callId)?.status, 'started')
    assert.deepEqual(fresh.recover(callId), { status: 'unknown' })
    assert.equal(fresh.status(callId)?.status, 'unknown')
    probe = 'none'
    const settled = fresh.recover(callId)
    assert.equal(settled.status, 'settled')
    assert.equal(settled.view?.status, 'unknown')
    assert.equal(settled.view?.result, null)
    assert.deepEqual(fresh.status(callId), settled.view)
    assert.deepEqual(fresh.recover(callId), settled)
    assert.equal(launches, 1)
  } finally { await closeAndRemove(c.store, c.home, c.workspace) }
})
