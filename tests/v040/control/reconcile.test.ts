/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"none","owner":"R4.3","variant":"reconcile","evidence":["test:pass"],"tests":[["v040-reconcile-1","preparing-only intent stays fenced across live and lost probes until recovery settles","persisted launch intent is probed only against its old writer, survives restart, and settles without starting or repeating an effect"],["v040-reconcile-2","throwing probe keeps its fence through restart and late receipts settle once","probe failure leaves recovery fenced across restart while matching late receipts record once, duplicates replay, conflicts refuse, and effects stay single"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovals, type Admission, type AdmissionGate, type ApprovalView, type Consumed, type ConsumeInput, type OperationRequest } from '../../../packages/runtime/src/application/approval.ts'
import { createExecutionResults, type ExecutionActor, type VerifiedReceipt } from '../../../packages/runtime/src/application/execution-result.ts'
import { createApprovalQueries } from '../../../packages/runtime/src/application/approval-queries.ts'
import { newHome } from '../support/home.mjs'

const NOW = 5_000, TTL = 60_000
const SUBJECT = 'permission-reconcile', SESSION = 'session-reconcile', TEAM = 'reconcile-team', MEMBER = 'leader'
const AUTH: object = Object.freeze({})
const KEY = Object.freeze({ source: 'native', owner: 'fixture', name: 'bash' })
const PAYLOAD = '{"command":"printf ok"}', DIGEST = 'fixture-digest', SUMMARY = 'fixture operation'
const OPERATION: OperationRequest = Object.freeze({
  action: KEY,
  target: 'out/result.txt',
  payload: Object.freeze({ command: 'printf ok' }),
})

type Link = Admission['actor']
type Store = ReturnType<typeof openStore>
type Probe = 'none' | 'live' | 'unknown'
type Harness = {
  link: Link
  generation: number
  owner: string
  probe: Probe
  probeFailure: Error | null
  prepareOnly: boolean
  claims: string[]
  effects: string[]
  probes: { callId: string; generation: number; owner: string }[]
  receipts: VerifiedReceipt[]
  serial: number
}

const sameLink = (a: Link, b: Link): boolean =>
  a.sessionId === b.sessionId && a.instanceId === b.instanceId && a.role === b.role &&
  a.team === b.team && a.member === b.member

function makeHarness(link: Link, prepareOnly: boolean): Harness {
  return {
    link, generation: 1, owner: 'worker-a', probe: 'none', probeFailure: null, prepareOnly,
    claims: [], effects: [], probes: [], receipts: [], serial: 0,
  }
}

async function setup() {
  const home = await newHome('reconcile-home')
  const workspace = await newHome('reconcile-workspace')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const link: Link = Object.freeze({
    sessionId: SESSION, instanceId: store.instanceId, role: 'leader', team: TEAM, member: MEMBER,
  })
  store.repository.transaction(tx => {
    tx.create(SUBJECT, { open: true })
    tx.bind(link)
  })
  return { home, workspace, store, link }
}

function reopen(previous: Store, home: string, workspace: string): Store {
  const expectedInstanceId = previous.instanceId
  previous.close()
  return openStore({ home, workspace, mode: 'resume', expectedInstanceId, sessionId: SESSION })
}

function gateOf(world: Harness): AdmissionGate {
  return {
    admitIn(tx) {
      const row = tx.get(SUBJECT), stored = tx.binding(world.link.sessionId)
      if (
        row === null || stored === null || !sameLink(stored, world.link) || row.subject !== SUBJECT ||
        row.revision < 1 || row.revision !== row.appliedRevision || row.pending !== null || row.value.open !== true
      ) return null
      return Object.freeze({ subject: SUBJECT, team: TEAM, revision: row.revision, generation: world.generation, actor: stored })
    },
  }
}

function consumeInput(approval: ApprovalView): ConsumeInput {
  return { approvalId: approval.id, callId: approval.payload.callId, expectedRevision: approval.revision, operation: OPERATION }
}

function compose(store: Store, world: Harness) {
  const actor = (): ExecutionActor => Object.freeze({
    binding: world.link, subject: SUBJECT, generation: world.generation, owner: world.owner,
  })
  const execution = createExecutionResults({
    repository: store.repository, team: TEAM, clock: { now: () => NOW },
    resolve: (_action, raw) => raw === AUTH ? actor() : null,
    admission: gateOf(world),
    verifyReceipt: raw => world.receipts.includes(raw as VerifiedReceipt) ? raw as VerifiedReceipt : null,
    probeWriter: input => {
      world.probes.push({ callId: input.callId, generation: input.actor.generation, owner: input.actor.owner })
      if (world.probeFailure !== null) throw world.probeFailure
      return world.probe
    },
    mayRecover: (previous, current) => current.generation > previous.generation &&
      current.subject === previous.subject && current.owner !== previous.owner &&
      sameLink(previous.binding, current.binding),
  })
  const dispatch = (consumed: Consumed): boolean => {
    const callId = consumed.invocation.callId
    world.claims.push(callId)
    if (execution.launch(AUTH, { callId, state: 'preparing' }).status !== 'recorded') return false
    if (world.prepareOnly) return false
    if (execution.launch(AUTH, { callId, state: 'started' }).status !== 'recorded') return false
    world.effects.push(callId)
    return false
  }
  const approvals = createApprovals({
    repository: store.repository, subject: SUBJECT, team: TEAM, ttlMs: TTL,
    resolve: (_action, raw) => raw === AUTH ? Object.freeze({ id: world.link.member, ...world.link }) : null,
    authorize: (who, _action, requester) => who.role === 'leader' && who.team === TEAM && who.member === requester,
    admission: gateOf(world),
    preflight: (_who, request) => {
      if (request.action.source !== KEY.source || request.action.owner !== KEY.owner ||
        request.action.name !== KEY.name || request.target !== OPERATION.target) return null
      return { action: request.action, target: request.target, payload: PAYLOAD, digest: DIGEST, summary: SUMMARY }
    },
    consume: dispatch,
    ids: { next: kind => `${kind}-${++world.serial}` },
    clock: { now: () => NOW },
  })
  const queries = createApprovalQueries({
    repository: store.repository, team: TEAM, subject: SUBJECT, actor: world.link, admission: gateOf(world),
    authorize: (actor, requester) => sameLink(actor, world.link) && actor.member === requester,
    clock: { now: () => NOW }, changes: { subscribe: () => () => {} },
  })
  return { approvals, execution, queries }
}

test('preparing-only intent stays fenced across live and lost probes until recovery settles', async () => {
  const opened = await setup()
  let store = opened.store
  try {
    const world = makeHarness(opened.link, true)
    const initial = compose(store, world)
    const approval = initial.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(approval)
    assert.equal(initial.approvals.approve(AUTH, approval.id, 1)?.status, 'approved')
    const input = consumeInput(approval)
    assert.deepEqual(initial.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.deepEqual(world.claims, [input.callId])
    assert.deepEqual(world.effects, [])
    world.generation = 2; world.owner = 'worker-b'; world.probe = 'live'
    store = reopen(store, opened.home, opened.workspace)
    const recovering = compose(store, world)
    const probe = { callId: input.callId, generation: 1, owner: 'worker-a' }
    assert.deepEqual(recovering.execution.recoverCold(AUTH, input.callId), { status: 'unknown' })
    assert.deepEqual(world.probes, [probe])
    assert.equal(recovering.queries.detail(approval.id)?.execution, 'unknown')
    assert.equal(recovering.queries.pending(), false)
    assert.deepEqual(world.effects, [])
    assert.deepEqual(recovering.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    world.generation = 3; world.owner = 'worker-c'; world.probe = 'none'
    store = reopen(store, opened.home, opened.workspace)
    const recovered = compose(store, world)
    const settled = {
      status: 'settled',
      invocation: { callId: input.callId, approvalId: approval.id, outcome: 'unknown', result: null },
    }
    assert.deepEqual(recovered.execution.recoverCold(AUTH, input.callId), settled)
    assert.deepEqual(world.probes, [probe, probe])
    assert.deepEqual(recovered.execution.recoverCold(AUTH, input.callId), settled)
    assert.equal(world.probes.length, 2)
    assert.deepEqual(world.claims, [input.callId])
    assert.deepEqual(world.effects, [])
    assert.deepEqual(recovered.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
  } finally { store.close() }
})

test('throwing probe keeps its fence through restart and late receipts settle once', async () => {
  const opened = await setup()
  let store = opened.store
  try {
    const world = makeHarness(opened.link, false)
    const initial = compose(store, world)
    const approval = initial.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(approval)
    assert.equal(initial.approvals.approve(AUTH, approval.id, 1)?.status, 'approved')
    const input = consumeInput(approval)
    assert.deepEqual(initial.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.deepEqual(world.claims, [input.callId])
    assert.deepEqual(world.effects, [input.callId])
    assert.equal(initial.queries.detail(approval.id)?.execution, 'started')
    world.generation = 2; world.owner = 'worker-b'; world.probeFailure = new Error('probe unavailable')
    store = reopen(store, opened.home, opened.workspace)
    const failing = compose(store, world)
    const probe = { callId: input.callId, generation: 1, owner: 'worker-a' }
    assert.deepEqual(failing.execution.recoverCold(AUTH, input.callId), { status: 'unknown' })
    assert.deepEqual(world.probes, [probe])
    assert.deepEqual(world.claims, [input.callId])
    assert.deepEqual(world.effects, [input.callId])
    assert.equal(failing.queries.detail(approval.id)?.execution, 'unknown')
    assert.deepEqual(failing.queries.list(), [])
    world.generation = 3; world.owner = 'worker-c'; world.probeFailure = null; world.probe = 'none'
    store = reopen(store, opened.home, opened.workspace)
    const recovered = compose(store, world)
    const unknown = { callId: input.callId, approvalId: approval.id, outcome: 'unknown', result: null }
    assert.deepEqual(recovered.execution.recoverCold(AUTH, input.callId), { status: 'settled', invocation: unknown })
    assert.deepEqual(world.probes, [probe, probe])
    assert.equal(recovered.queries.detail(approval.id)?.execution, 'unknown')
    const late: VerifiedReceipt = Object.freeze({
      binding: opened.link, subject: SUBJECT, generation: 1, owner: 'worker-a',
      callId: input.callId, approvalId: approval.id, outcome: 'succeeded',
      result: Object.freeze({ exitCode: 0, output: 'late' }),
    })
    world.receipts.push(late)
    const completed = { ...unknown, outcome: 'succeeded', result: late.result }
    assert.deepEqual(recovered.execution.recordReceipt(late), { status: 'recorded', invocation: completed })
    assert.deepEqual(recovered.execution.recordReceipt(late), { status: 'replayed', invocation: completed })
    const conflicting: VerifiedReceipt = Object.freeze({
      ...late, outcome: 'failed', result: Object.freeze({ exitCode: 2, output: 'different' }),
    })
    world.receipts.push(conflicting)
    assert.deepEqual(recovered.execution.recordReceipt(conflicting), { status: 'conflict' })
    assert.deepEqual(recovered.execution.recoverCold(AUTH, input.callId), { status: 'settled', invocation: completed })
    store = reopen(store, opened.home, opened.workspace)
    const final = compose(store, world)
    const visible = final.queries.detail(approval.id)
    assert.equal(visible?.execution, 'succeeded')
    assert.equal(visible.status, 'consumed')
    assert.equal(JSON.stringify(visible).includes('late'), false)
    assert.equal(final.queries.pending(), false)
    assert.deepEqual(final.queries.decisions(), { pending: [], resolved: [visible] })
    assert.equal(world.probes.length, 2)
    assert.deepEqual(world.claims, [input.callId])
    assert.deepEqual(world.effects, [input.callId])
    assert.deepEqual(final.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
  } finally { store.close() }
})
