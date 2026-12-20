/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"none","owner":"R4.3首","variant":"crash","evidence":["test:pass"],"tests":[["v040-crash-1","verified dispatch persists across reopen and replay never executes twice","replayed receipts, cold recovery, and conflicting launches expose zero extra claims or effects"],["v040-crash-2","stale generation is denied and a consumed call interrupted before launch is never retried","stale approval and launch refuse, newer owner observes not-started without another effect"],["v040-crash-3","cold recovery fences an in-flight launch to unknown and never relaunches it","live probe stays unknown; missing probe settles once; replay and launch never relaunch"],["v040-crash-4","recovering generation disappearing mid-probe lets a newer successor continue","stale recoverer cannot settle; successor continues fencing without relaunch or extra effect"],["v040-crash-5","late verified receipt resolves an unknown invocation without replaying effects","duplicate and conflicting receipts cannot rewrite the result or repeat claims and effects"],["v040-crash-6","deadline reached after consume before launch prevents execution and exact-deadline consumption expires","expired and refused boundaries never launch, never claim twice, and never execute an effect"],["v040-crash-7","verified receipt for another team cannot settle a pending invocation","verified receipts cannot settle invocations from another team"],["v040-crash-8","exact consume retry stays unknown after subject change and generation increment","a consumed invocation stays spent after a new revision or generation"],["v040-crash-9","persisted recovery fence is re-authorized before probing","a persisted recovery fence must pass current recovery authorization before a new probe"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovals, type Admission, type AdmissionGate, type ApprovalView, type Consumed, type ConsumeInput, type OperationRequest } from '../../../packages/runtime/src/application/approval.ts'
import { createExecutionResults, type ExecutionActor, type VerifiedReceipt } from '../../../packages/runtime/src/application/execution-result.ts'
import { newHome } from '../support/home.mjs'

const NOW = 5_000, TTL = 60_000, DEADLINE = NOW + TTL
const SUBJECT = 'permission-crash', SESSION = 'session-crash', TEAM = 'crash-team', MEMBER = 'leader'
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
type World = {
  activation: { generation: number; owner: string; link: Link }
  fault: 'none' | 'before-launch' | 'before-receipt'
  probe: 'none' | 'live' | 'unknown'
  effects: string[]; claims: string[]; receipts: VerifiedReceipt[]
  probes: Readonly<{ callId: string; generation: number; owner: string }>[]
  recoveries: Readonly<{ previous: ExecutionActor; current: ExecutionActor }>[]
  allowRecover: boolean; serial: number; now: number; claimTime: number | null
  onProbe: (() => void) | null
}

const sameLink = (a: Link, b: Link): boolean =>
  a.sessionId === b.sessionId && a.instanceId === b.instanceId && a.role === b.role &&
  a.team === b.team && a.member === b.member

function makeWorld(link: Link): World {
  return {
    activation: { generation: 1, owner: 'worker-a', link }, fault: 'none', probe: 'none',
    effects: [], claims: [], receipts: [], probes: [], recoveries: [],
    allowRecover: true, serial: 0, now: NOW, claimTime: null, onProbe: null,
  }
}

function makeGate(world: World, entered: () => void): AdmissionGate {
  return {
    admitIn(tx) {
      entered()
      const { generation, link } = world.activation
      const row = tx.get(SUBJECT), stored = tx.binding(link.sessionId)
      if (
        row === null || stored === null || !sameLink(stored, link) || row.subject !== SUBJECT ||
        row.revision < 1 || row.revision !== row.appliedRevision || row.pending !== null || row.value.open !== true
      ) return null
      return Object.freeze({ subject: SUBJECT, team: TEAM, revision: row.revision, generation, actor: stored })
    },
  }
}

async function setup() {
  const home = await newHome('crash-home')
  const workspace = await newHome('crash-workspace')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const link: Link = Object.freeze({ sessionId: SESSION, instanceId: store.instanceId, role: 'leader', team: TEAM, member: MEMBER })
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

function consumeInput(approval: ApprovalView): ConsumeInput {
  return { approvalId: approval.id, callId: approval.payload.callId, expectedRevision: approval.revision, operation: OPERATION }
}

function compose(store: Store, world: World, receiptTeam: string = TEAM) {
  const repository = store.repository, stats = { approvals: 0, execution: 0 }
  const actorNow = (): ExecutionActor => Object.freeze({
    binding: world.activation.link, subject: SUBJECT,
    generation: world.activation.generation, owner: world.activation.owner,
  })
  const callerNow = () => Object.freeze({ id: world.activation.link.member, ...world.activation.link })
  const execution = createExecutionResults({
    repository, team: receiptTeam, clock: { now: () => world.now },
    resolve: (_action, raw) => raw === AUTH ? actorNow() : null,
    admission: makeGate(world, () => { stats.execution++ }),
    verifyReceipt: raw => world.receipts.includes(raw as VerifiedReceipt) ? raw as VerifiedReceipt : null,
    probeWriter: input => {
      world.probes.push({ callId: input.callId, generation: input.actor.generation, owner: input.actor.owner })
      world.onProbe?.()
      return world.probe
    },
    mayRecover: (previous, current) => {
      world.recoveries.push({ previous, current })
      return world.allowRecover && current.generation > previous.generation &&
        current.owner !== previous.owner && sameLink(previous.binding, current.binding)
    },
  })
  const dispatch = (consumed: Consumed): boolean => {
    const callId = consumed.invocation.callId
    world.claims.push(callId)
    if (
      consumed.admission.subject !== SUBJECT || consumed.admission.generation !== world.activation.generation ||
      !sameLink(consumed.admission.actor, world.activation.link) || consumed.proof.payload !== PAYLOAD ||
      consumed.proof.digest !== DIGEST || consumed.proof.summary !== SUMMARY ||
      consumed.proof.target !== OPERATION.target || consumed.proof.action.source !== KEY.source ||
      consumed.proof.action.owner !== KEY.owner || consumed.proof.action.name !== KEY.name
    ) return false
    if (world.claimTime !== null) {
      world.now = world.claimTime
      world.claimTime = null
    }
    if (world.fault === 'before-launch') return false
    if (execution.launch(AUTH, { callId, state: 'preparing' }).status !== 'recorded') return false
    if (execution.launch(AUTH, { callId, state: 'started' }).status !== 'recorded') return false
    world.effects.push(callId)
    if (world.fault === 'before-receipt') return false
    const receipt: VerifiedReceipt = Object.freeze({
      ...actorNow(), callId, approvalId: consumed.approval.id, outcome: 'succeeded',
      result: Object.freeze({ exitCode: 0, output: 'ok' }),
    })
    world.receipts.push(receipt)
    return execution.recordReceipt(receipt).status === 'recorded'
  }
  const approvals = createApprovals({
    repository, subject: SUBJECT, team: TEAM, ttlMs: TTL, clock: { now: () => world.now },
    resolve: (_action, raw) => raw === AUTH ? callerNow() : null,
    authorize: (who, _action, requester) => who.role === 'leader' && who.team === TEAM && who.member === requester,
    admission: makeGate(world, () => { stats.approvals++ }),
    preflight: (_who, request) => {
      if (request.action.source !== KEY.source || request.action.owner !== KEY.owner ||
        request.action.name !== KEY.name || request.target !== OPERATION.target) return null
      const payload = JSON.stringify(request.payload)
      if (payload === undefined) return null
      return { action: request.action, target: request.target, payload, digest: DIGEST, summary: SUMMARY }
    },
    consume: dispatch,
    ids: { next: kind => `${kind}-${++world.serial}` },
  })
  return { approvals, execution, stats }
}

function facts(store: Store, callId: string, approvalId: string) {
  return store.repository.transaction(tx => ({
    approval: tx.approval(approvalId)?.status ?? null,
    invocation: tx.invocation(callId),
    launches: tx.events(`exec:${callId}`)
      .filter(event => event.type === 'execution.launch' && event.body.callId === callId)
      .map(event => ({ state: event.body.state, generation: event.body.generation, owner: event.body.owner })),
    recoveries: tx.events(`exec:${callId}`)
      .filter(event => event.type === 'execution.recovery' && event.body.callId === callId)
      .map(event => ({ generation: event.body.generation, owner: event.body.owner })),
  }))
}

function assertTrace(world: World, claims: readonly string[], effects: readonly string[]): void {
  assert.deepEqual(world.claims, claims)
  assert.deepEqual(world.effects, effects)
}

test('verified dispatch persists across reopen and replay never executes twice', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.stats.approvals, 1)
    const storedRequest = store.repository.transaction(tx => tx.approval(requested.id))
    assert.deepEqual(storedRequest?.payload.actor, opened.link)
    assert.equal(storedRequest?.payload.generation, 1)
    const approved = app.approvals.approve(AUTH, requested.id, 1)
    assert.equal(approved?.status, 'approved')
    assert.equal(app.stats.approvals, 2)
    const input = consumeInput(requested)
    assert.equal(app.approvals.consume(AUTH, input).status, 'consumed')
    assert.deepEqual(app.stats, { approvals: 3, execution: 2 })
    assertTrace(world, [input.callId], [input.callId])
    const receipt = world.receipts[0]
    assert.ok(receipt)
    const done = facts(store, input.callId, requested.id)
    assert.deepEqual(done, {
      approval: 'consumed',
      invocation: { callId: input.callId, approvalId: requested.id, outcome: 'succeeded', result: { exitCode: 0, output: 'ok' } },
      launches: [
        { state: 'preparing', generation: 1, owner: 'worker-a' },
        { state: 'started', generation: 1, owner: 'worker-a' },
      ],
      recoveries: [],
    })
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.equal(app.stats.approvals, 4)
    assertTrace(world, [input.callId], [input.callId])
    assert.deepEqual(app.execution.recordReceipt({ ...receipt }), { status: 'refused' })
    assert.deepEqual(app.execution.recordReceipt(receipt), { status: 'replayed', invocation: done.invocation })
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    assert.deepEqual(facts(store, input.callId, requested.id), done)
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'settled', invocation: done.invocation })
    assert.deepEqual(fresh.execution.recordReceipt(receipt), { status: 'replayed', invocation: done.invocation })
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    assert.deepEqual(facts(store, input.callId, requested.id), done)
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})

test('stale generation is denied and a consumed call interrupted before launch is never retried', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-launch'
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.stats.approvals, 1)
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    assert.equal(app.approvals.approve(AUTH, requested.id, 1), null)
    assert.equal(app.stats.approvals, 2)
    assert.equal(facts(store, requested.payload.callId, requested.id).approval, 'pending')
    world.activation = { generation: 1, owner: 'worker-a', link: opened.link }
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    assert.equal(app.stats.approvals, 3)
    const input = consumeInput(requested)
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'refused' })
    assert.equal(app.stats.approvals, 4)
    assert.equal(facts(store, input.callId, requested.id).invocation, null)
    assertTrace(world, [], [])
    world.activation = { generation: 1, owner: 'worker-a', link: opened.link }
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.equal(app.stats.approvals, 5)
    assertTrace(world, [input.callId], [])
    const interrupted = facts(store, input.callId, requested.id)
    assert.deepEqual(interrupted, {
      approval: 'consumed',
      invocation: { callId: input.callId, approvalId: requested.id, outcome: 'pending', result: null },
      launches: [],
      recoveries: [],
    })
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'preparing' }), { status: 'refused' })
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'not-started', invocation: interrupted.invocation })
    assert.deepEqual(facts(store, input.callId, requested.id), interrupted)
    assertTrace(world, [input.callId], [])
  } finally { store.close() }
})

test('cold recovery fences an in-flight launch to unknown and never relaunches it', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-receipt'
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assertTrace(world, [input.callId], [input.callId])
    const crashed = facts(store, input.callId, requested.id)
    assert.equal(crashed.approval, 'consumed')
    assert.deepEqual(crashed.invocation, { callId: input.callId, approvalId: requested.id, outcome: 'pending', result: null })
    assert.deepEqual(crashed.launches, [
      { state: 'preparing', generation: 1, owner: 'worker-a' },
      { state: 'started', generation: 1, owner: 'worker-a' },
    ])
    assert.deepEqual(crashed.recoveries, [])
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    world.probe = 'live'
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'unknown' })
    assert.equal(fresh.stats.execution, 1)
    assert.deepEqual(world.probes, [{ callId: input.callId, generation: 1, owner: 'worker-a' }])
    assert.equal(world.recoveries.length, 1)
    assert.deepEqual(world.recoveries[0], {
      previous: { binding: opened.link, subject: SUBJECT, generation: 1, owner: 'worker-a' },
      current: { binding: opened.link, subject: SUBJECT, generation: 2, owner: 'worker-b' },
    })
    const fenced = facts(store, input.callId, requested.id)
    assert.deepEqual(fenced.recoveries, [{ generation: 1, owner: 'worker-a' }])
    assert.deepEqual(fenced.launches, crashed.launches)
    assert.deepEqual(fenced.invocation, crashed.invocation)
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    world.probe = 'none'
    const settled = {
      status: 'settled',
      invocation: { callId: input.callId, approvalId: requested.id, outcome: 'unknown', result: null },
    }
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), settled)
    assert.equal(world.probes.length, 2)
    const unknown = facts(store, input.callId, requested.id)
    assert.deepEqual(unknown.invocation, settled.invocation)
    assert.deepEqual(unknown.launches, crashed.launches)
    assert.deepEqual(unknown.recoveries, [{ generation: 1, owner: 'worker-a' }])
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), settled)
    assert.equal(world.probes.length, 2)
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    assert.deepEqual(facts(store, input.callId, requested.id), unknown)
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})

test('recovering generation disappearing mid-probe lets a newer successor continue', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-receipt'
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assertTrace(world, [input.callId], [input.callId])
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    world.onProbe = () => {
      world.onProbe = null
      world.activation = { generation: 3, owner: 'worker-c', link: opened.link }
    }
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    const probe = { callId: input.callId, generation: 1, owner: 'worker-a' }
    const unknown = { callId: input.callId, approvalId: requested.id, outcome: 'unknown', result: null }
    const settled = { status: 'settled', invocation: unknown }
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'refused' })
    const interrupted = facts(store, input.callId, requested.id)
    assert.equal(interrupted.approval, 'consumed')
    assert.deepEqual(interrupted.invocation, { callId: input.callId, approvalId: requested.id, outcome: 'pending', result: null })
    assert.equal(interrupted.launches.length, 2)
    assert.deepEqual(interrupted.recoveries, [{ generation: 1, owner: 'worker-a' }])
    assert.deepEqual(world.probes, [probe])
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), settled)
    assert.deepEqual(world.probes, [probe, probe])
    const done = facts(store, input.callId, requested.id)
    assert.deepEqual(done.invocation, unknown)
    assert.deepEqual(done.launches, interrupted.launches)
    assert.deepEqual(done.recoveries, interrupted.recoveries)
    assert.deepEqual(
      world.recoveries.map(({ previous, current }) => [previous.generation, previous.owner, current.generation, current.owner]),
      [[1, 'worker-a', 2, 'worker-b'], [2, 'worker-b', 3, 'worker-c'], [2, 'worker-b', 3, 'worker-c']],
    )
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), settled)
    assert.equal(world.probes.length, 2)
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    assert.deepEqual(facts(store, input.callId, requested.id), done)
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})

test('late verified receipt resolves an unknown invocation without replaying effects', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-receipt'
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assertTrace(world, [input.callId], [input.callId])
    const launched = facts(store, input.callId, requested.id)
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    world.probe = 'none'
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    const unknown = { callId: input.callId, approvalId: requested.id, outcome: 'unknown', result: null }
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'settled', invocation: unknown })
    assert.equal(world.activation.generation, 2)
    const lateInvocation = { callId: input.callId, approvalId: requested.id, outcome: 'succeeded', result: { exitCode: 7, output: 'late' } }
    const late: VerifiedReceipt = Object.freeze({
      binding: opened.link, subject: SUBJECT, generation: 1, owner: 'worker-a',
      callId: input.callId, approvalId: requested.id, outcome: 'succeeded',
      result: Object.freeze({ exitCode: 7, output: 'late' }),
    })
    world.receipts.push(late)
    assert.deepEqual(fresh.execution.recordReceipt(late), { status: 'recorded', invocation: lateInvocation })
    const done = facts(store, input.callId, requested.id)
    assert.equal(done.approval, 'consumed')
    assert.deepEqual(done.invocation, lateInvocation)
    assert.deepEqual(done.launches, launched.launches)
    assert.deepEqual(done.recoveries, [{ generation: 1, owner: 'worker-a' }])
    assert.deepEqual(fresh.execution.recordReceipt(late), { status: 'replayed', invocation: lateInvocation })
    const conflicting: VerifiedReceipt = Object.freeze({
      ...late, outcome: 'failed', result: Object.freeze({ exitCode: 8, output: 'changed' }),
    })
    world.receipts.push(conflicting)
    assert.deepEqual(fresh.execution.recordReceipt(conflicting), { status: 'conflict' })
    assert.deepEqual(facts(store, input.callId, requested.id).invocation, lateInvocation)
    assert.deepEqual(fresh.execution.launch(AUTH, { callId: input.callId, state: 'started' }), { status: 'conflict' })
    assert.equal(world.probes.length, 1)
    assert.ok(world.recoveries.length > 0)
    for (const check of world.recoveries) {
      assert.equal(check.previous.generation, 1)
      assert.equal(check.current.generation, 2)
    }
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})

test('deadline reached after consume before launch prevents execution and exact-deadline consumption expires', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  const store = opened.store
  try {
    const app = compose(store, world)
    const first = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    const second = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(first)
    assert.ok(second)
    assert.equal(app.approvals.approve(AUTH, first.id, 1)?.status, 'approved')
    assert.equal(app.approvals.approve(AUTH, second.id, 1)?.status, 'approved')
    const firstInput = consumeInput(first)
    const secondInput = consumeInput(second)
    world.now = DEADLINE - 1
    world.claimTime = DEADLINE
    assert.deepEqual(app.approvals.consume(AUTH, firstInput), { status: 'unknown' })
    assertTrace(world, [firstInput.callId], [])
    const firstFacts = facts(store, firstInput.callId, first.id)
    assert.equal(firstFacts.approval, 'consumed')
    assert.deepEqual(firstFacts.invocation, { callId: firstInput.callId, approvalId: first.id, outcome: 'pending', result: null })
    assert.deepEqual(firstFacts.launches, [])
    assert.deepEqual(app.approvals.consume(AUTH, secondInput), { status: 'expired' })
    assert.equal(facts(store, secondInput.callId, second.id).approval, 'expired')
    assert.equal(facts(store, secondInput.callId, second.id).invocation, null)
    assert.deepEqual(app.approvals.consume(AUTH, firstInput), { status: 'unknown' })
    assert.deepEqual(app.execution.launch(AUTH, { callId: firstInput.callId, state: 'preparing' }), { status: 'refused' })
    assert.deepEqual(facts(store, firstInput.callId, first.id), firstFacts)
    assertTrace(world, [firstInput.callId], [])
  } finally { store.close() }
})

test('verified receipt for another team cannot settle a pending invocation', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-receipt'
  const store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    const pending = facts(store, input.callId, requested.id)
    assert.equal(pending.approval, 'consumed')
    assert.deepEqual(pending.invocation, { callId: input.callId, approvalId: requested.id, outcome: 'pending', result: null })
    const authorized: VerifiedReceipt = Object.freeze({
      binding: requested.payload.actor, subject: requested.subject,
      generation: requested.payload.generation, owner: 'worker-a',
      callId: input.callId, approvalId: requested.id, outcome: 'succeeded',
      result: Object.freeze({ exitCode: 0, output: 'ok' }),
    })
    world.receipts.push(authorized)
    const foreign = compose(store, world, `${TEAM}-foreign`)
    assert.deepEqual(foreign.execution.recordReceipt(authorized), { status: 'refused' })
    assert.deepEqual(facts(store, input.callId, requested.id), pending)
    assertTrace(world, [input.callId], [input.callId])
    assert.deepEqual(app.execution.recordReceipt(authorized), {
      status: 'recorded',
      invocation: { callId: input.callId, approvalId: requested.id, outcome: 'succeeded', result: authorized.result },
    })
  } finally { store.close() }
})

test('exact consume retry stays unknown after subject change and generation increment', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  const store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.equal(app.approvals.consume(AUTH, input).status, 'consumed')
    const done = facts(store, input.callId, requested.id)
    store.repository.transaction(tx => {
      const row = tx.get(SUBJECT)
      assert.ok(row)
      tx.change(row, { open: false }, null)
    })
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.deepEqual(facts(store, input.callId, requested.id), done)
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    assert.deepEqual(facts(store, input.callId, requested.id), done)
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})

test('persisted recovery fence is re-authorized before probing', async () => {
  const opened = await setup()
  const world = makeWorld(opened.link)
  world.fault = 'before-receipt'
  let store = opened.store
  try {
    const app = compose(store, world)
    const requested = app.approvals.request(AUTH, { ...OPERATION, expectedRevision: 1 })
    assert.ok(requested)
    assert.equal(app.approvals.approve(AUTH, requested.id, 1)?.status, 'approved')
    const input = consumeInput(requested)
    assert.deepEqual(app.approvals.consume(AUTH, input), { status: 'unknown' })
    world.activation = { generation: 2, owner: 'worker-b', link: opened.link }
    world.probe = 'live'
    store = reopen(store, opened.home, opened.workspace)
    const fresh = compose(store, world)
    assert.deepEqual(fresh.execution.recoverCold(AUTH, input.callId), { status: 'unknown' })
    assert.equal(world.probes.length, 1)
    const fenced = facts(store, input.callId, requested.id)
    assert.deepEqual(fenced.recoveries, [{ generation: 1, owner: 'worker-a' }])
    store = reopen(store, opened.home, opened.workspace)
    const next = compose(store, world)
    world.allowRecover = false
    assert.deepEqual(next.execution.recoverCold(AUTH, input.callId), { status: 'refused' })
    assert.equal(world.probes.length, 1)
    assert.deepEqual(facts(store, input.callId, requested.id), fenced)
    assertTrace(world, [input.callId], [input.callId])
  } finally { store.close() }
})
