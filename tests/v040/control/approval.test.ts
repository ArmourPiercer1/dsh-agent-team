/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"none","owner":"R4.3","variant":"approval","evidence":["test:pass"],"tests":[["v040-approval-1","R4.3 control team none: live list, preflight scope, sanitization and expiry","live decisions, exact resource and clock"],["v040-approval-2","R4.3 control team none: distinct leader decision, duplicate click and revocation","leader decision against concurrently revoked control"],["v040-approval-3","R4.3 control team none: notification wakes without consuming and stops cleanly","notification without consuming"],["v040-approval-4","R4.3 control team none: authorization, stale actors, wrong binding and foreign rows","foreign binding and inaccessible requests"],["v040-approval-5","R4.3 control team none: execution projection is live, read-only and never replays","no replay while observing results"],["v040-approval-6","R4.3 control team none: expiry wakes in deadline order without a new operation","two distinct deadlines wake a subscriber without a write and stop removes its pending timer"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { openStore } from '../../../packages/storage/src/index.ts'
import {
  createApprovals,
  type AdmissionGate,
  type ApprovalRow,
  type ApprovalTx,
  type ApprovalView,
  type Authorization,
  type Caller,
  type CallerAction,
  type Consumed,
  type Link,
  type OperationRequest,
} from '../../../packages/runtime/src/application/approval.ts'
import {
  createExecutionResults,
  type EventRow,
  type ExecutionActor,
  type ExecutionTransaction,
  type InvocationRow,
  type VerifiedReceipt,
} from '../../../packages/runtime/src/application/execution-result.ts'
import { createApprovalQueries } from '../../../packages/runtime/src/application/approval-queries.ts'
import { newHome } from '../support/home.mjs'

const NOW = 5_000
const TTL = 60_000
const SUBJECT = 'permission-query'
const OTHER = 'permission-foreign'
const TEAM = 'query-team'
const SCOPE = 'team-root/out'
const SUMMARY = 'Run fixture command'
const PAYLOAD_SECRET = 'PAYLOAD-TOP-SECRET'
const RESULT_SECRET = 'RESULT-TOP-SECRET'
const KEY = Object.freeze({ source: 'native', owner: 'fixture', name: 'bash' })
const OP: OperationRequest = Object.freeze({
  action: KEY,
  target: `${SCOPE}/result.txt`,
  payload: Object.freeze({ command: `printf ${PAYLOAD_SECRET}` }),
})
const AUTH_M: object = Object.freeze({ who: 'member' })
const AUTH_L: object = Object.freeze({ who: 'leader' })
const AUTH_B: object = Object.freeze({ who: 'other' })
const SUMMARY_KEYS = ['deadline', 'execution', 'generation', 'id', 'requester', 'revision', 'status', 'summary', 'tool']

type Store = ReturnType<typeof openStore>
type Links = Readonly<{ member: Link; leader: Link; other: Link }>
type Hub = Readonly<{ subscribe(wake: () => void): () => void; emit(): void }>
type Fault = 'none' | 'before-launch' | 'before-started' | 'before-receipt'
type World = {
  active: Link
  activation: { generation: number; owner: string }
  now: number
  fault: Fault
  probe: 'none' | 'live' | 'unknown'
  receipt: 'succeeded' | 'failed'
  claims: string[]
  receipts: VerifiedReceipt[]
  serial: number
  hub: Hub
}
type QueryOverrides = Readonly<{
  current?: () => boolean
  authorize?: (actor: Link, requester: string) => boolean
}>
type Facts = Readonly<{
  rows: readonly ApprovalRow[]
  invocation: InvocationRow | null
  events: readonly EventRow[]
}>

function openControlStore(home: string, workspace: string): Store {
  return openStore({ home, workspace, mode: 'initialize' })
}

function sameLink(left: Link, right: Link): boolean {
  return (
    left.sessionId === right.sessionId &&
    left.instanceId === right.instanceId &&
    left.role === right.role &&
    left.team === right.team &&
    left.member === right.member
  )
}

function makeHub(): Hub {
  const listeners = new Set<() => void>()
  return {
    subscribe(wake) {
      listeners.add(wake)
      return () => {
        listeners.delete(wake)
      }
    },
    emit() {
      for (const wake of [...listeners]) wake()
    },
  }
}

function makeWorld(active: Link): World {
  return {
    active,
    activation: { generation: 1, owner: 'worker-a' },
    now: NOW,
    fault: 'none',
    probe: 'none',
    receipt: 'succeeded',
    claims: [],
    receipts: [],
    serial: 0,
    hub: makeHub(),
  }
}

function currentGate(subject: string, world: World): AdmissionGate {
  return {
    admitIn(tx) {
      const link = world.active
      const row = tx.get(subject)
      const stored = tx.binding(link.sessionId)
      if (
        row === null ||
        row.subject !== subject ||
        stored === null ||
        !sameLink(stored, link) ||
        row.revision < 1 ||
        row.revision !== row.appliedRevision ||
        row.pending !== null ||
        row.value.open !== true
      ) {
        return null
      }
      return Object.freeze({
        subject,
        team: TEAM,
        revision: row.revision,
        generation: world.activation.generation,
        actor: stored,
      })
    },
  }
}

function compose(store: Store, subject: string, links: Links, world: World) {
  const authLink = (auth: unknown): Link | null =>
    auth === AUTH_M ? links.member : auth === AUTH_L ? links.leader : auth === AUTH_B ? links.other : null

  const gate = currentGate(subject, world)

  const resolveApproval = (_action: CallerAction, auth: unknown): Caller | null => {
    const link = authLink(auth)
    if (link === null) return null
    return Object.freeze({ id: link.member, ...link })
  }

  const resolveExecution = (_action: 'launch' | 'recover', auth: unknown): ExecutionActor | null => {
    const link = authLink(auth)
    if (link === null || !sameLink(link, world.active)) return null
    return Object.freeze({
      binding: link,
      subject,
      generation: world.activation.generation,
      owner: world.activation.owner,
    })
  }

  const authorize: Authorization = (caller, action, requester) =>
    caller.team === TEAM &&
    (caller.role === 'leader'
      ? action === 'approve' || action === 'deny' || action === 'revoke' || action === 'expire'
      : caller.member === requester &&
        (action === 'request' || action === 'withdraw' || action === 'consume' || action === 'expire'))

  const preflight = (_caller: Caller, request: OperationRequest) => {
    const parts = request.target.split('/')
    if (
      request.action.source !== KEY.source ||
      request.action.owner !== KEY.owner ||
      request.action.name !== KEY.name ||
      !request.target.startsWith(`${SCOPE}/`) ||
      parts.some(part => part === '' || part === '.' || part === '..') ||
      typeof request.payload.command !== 'string'
    ) {
      return null
    }
    const payload = JSON.stringify(request.payload)
    if (payload === undefined) return null
    return {
      action: request.action,
      target: request.target,
      payload,
      digest: `digest-${payload.length}`,
      summary: SUMMARY,
    }
  }

  const execution = createExecutionResults({
    repository: store.repository,
    team: TEAM,
    resolve: resolveExecution,
    admission: gate,
    verifyReceipt: raw => {
      const receipt = raw as VerifiedReceipt
      return world.receipts.includes(receipt) ? receipt : null
    },
    probeWriter: () => world.probe,
    mayRecover: (previous, current) =>
      current.generation > previous.generation &&
      current.owner !== previous.owner &&
      sameLink(previous.binding, current.binding),
    clock: { now: () => world.now },
  })

  const dispatch = (consumed: Consumed): boolean => {
    const callId = consumed.invocation.callId
    world.claims.push(callId)
    if (world.fault === 'before-launch') return false
    if (execution.launch(AUTH_M, { callId, state: 'preparing' }).status !== 'recorded') return false
    if (world.fault === 'before-started') return false
    if (execution.launch(AUTH_M, { callId, state: 'started' }).status !== 'recorded') return false
    if (world.fault === 'before-receipt') return false

    const actor: ExecutionActor = Object.freeze({
      binding: links.member,
      subject,
      generation: world.activation.generation,
      owner: world.activation.owner,
    })
    const receipt: VerifiedReceipt = Object.freeze({
      binding: links.member,
      subject,
      generation: actor.generation,
      owner: actor.owner,
      callId,
      approvalId: consumed.approval.id,
      outcome: world.receipt,
      result: Object.freeze({
        exitCode: world.receipt === 'succeeded' ? 0 : 1,
        output: RESULT_SECRET,
      }),
    })
    world.receipts.push(receipt)
    return execution.recordReceipt(receipt).status === 'recorded'
  }

  const approvals = createApprovals({
    repository: store.repository,
    subject,
    team: TEAM,
    ttlMs: TTL,
    resolve: resolveApproval,
    authorize,
    admission: gate,
    preflight,
    consume: dispatch,
    clock: { now: () => world.now },
    ids: { next: kind => `${kind}-${++world.serial}` },
  })

  return { approvals, execution }
}

async function fixture() {
  const home = await newHome('query-home')
  const workspace = await newHome('query-workspace')
  const store = openControlStore(home, workspace)
  const link = (sessionId: string, role: Link['role'], member: string): Link =>
    Object.freeze({
      sessionId,
      instanceId: store.instanceId,
      role,
      team: TEAM,
      member,
    })
  const links: Links = Object.freeze({
    member: link('session-member-a', 'member', 'member-a'),
    leader: link('session-leader-a', 'leader', 'leader-a'),
    other: link('session-member-b', 'member', 'member-b'),
  })
  store.repository.transaction(tx => {
    tx.create(SUBJECT, { open: true })
    tx.create(OTHER, { open: true })
    tx.bind(links.member)
    tx.bind(links.leader)
    tx.bind(links.other)
  })
  const world = makeWorld(links.member)
  const app = compose(store, SUBJECT, links, world)
  return { store, links, world, app }
}

function queriesFor(store: Store, actor: Link, world: World, overrides: QueryOverrides = {}) {
  return createApprovalQueries({
    repository: store.repository,
    team: TEAM,
    subject: SUBJECT,
    actor,
    admission: currentGate(SUBJECT, world),
    current: overrides.current ?? (() => true),
    authorize:
      overrides.authorize ??
      ((viewer: Link, requester: string) =>
        viewer.role === 'leader' &&
        viewer.member === 'leader-a' &&
        viewer.team === TEAM &&
        requester === 'member-a'),
    clock: { now: () => world.now },
    changes: world.hub,
  })
}

function hidden(read: () => unknown): boolean {
  try {
    const value = read()
    return value === null || value === false || (Array.isArray(value) && value.length === 0)
  } catch {
    return true
  }
}

function facts(store: Store, approvalId: string): Facts {
  return store.repository.transaction((tx): Facts => {
    const approval = tx.approval(approvalId)
    const rows = tx.approvals(SUBJECT)
    if (approval === null || typeof approval.payload.callId !== 'string') {
      return { rows, invocation: null, events: [] }
    }
    const callId = approval.payload.callId
    return {
      rows,
      invocation: tx.invocation(callId),
      events: tx.events(`exec:${callId}`),
    }
  })
}

test('R4.3 control team none: live list, preflight scope, sanitization and expiry', async () => {
  const { store, links, world, app } = await fixture()
  try {
    const queries = queriesFor(store, links.leader, world)
    const before = store.repository.transaction(tx => tx.approvals(SUBJECT).length)
    world.active = links.member
    assert.equal(
      app.approvals.request(AUTH_M, {
        ...OP,
        action: { ...KEY, name: 'missing' },
        expectedRevision: 1,
      }),
      null,
    )
    assert.equal(
      app.approvals.request(AUTH_M, {
        ...OP,
        target: 'team-root/private/result.txt',
        expectedRevision: 1,
      }),
      null,
    )
    assert.equal(store.repository.transaction(tx => tx.approvals(SUBJECT).length), before)

    const created = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(created)
    assert.equal(queries.pending(), true)
    const listed = queries.list()
    const summary = listed[0]
    assert.equal(listed.length, 1)
    assert.ok(summary)
    assert.deepEqual(summary, queries.detail(created.id))
    assert.deepEqual(queries.decisions(), { pending: [summary], resolved: [] })
    assert.deepEqual(Object.keys(summary).sort(), SUMMARY_KEYS)
    assert.equal(summary.requester, 'member-a')
    assert.equal(summary.summary, SUMMARY)
    assert.equal(summary.deadline, NOW + TTL)
    assert.equal(summary.status, 'pending')
    assert.equal(summary.execution, 'unconsumed')
    assert.match(summary.tool, /bash/)

    const exposed = JSON.stringify(summary)
    for (const secret of [OP.target, PAYLOAD_SECRET, TEAM, links.leader.sessionId, links.leader.instanceId]) {
      assert.equal(exposed.includes(secret), false)
    }

    world.now = NOW + TTL
    const due = facts(store, created.id)
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(created.id), null)
    assert.deepEqual(facts(store, created.id), due)

    assert.equal(app.approvals.expire(AUTH_M, created.id, 1)?.status, 'expired')
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(created.id)?.status, 'expired')
    assert.equal(queries.detail(created.id)?.execution, 'unconsumed')
  } finally {
    store.close()
  }
})

test('R4.3 control team none: distinct leader decision, duplicate click and revocation', async () => {
  const { store, links, world, app } = await fixture()
  try {
    const queries = queriesFor(store, links.leader, world)
    world.active = links.member
    const first = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(first)
    assert.equal(app.approvals.approve(AUTH_M, first.id, 1), null)
    assert.equal(app.approvals.approve(AUTH_L, first.id, 1)?.status, 'approved')
    const settled = facts(store, first.id)
    assert.equal(app.approvals.approve(AUTH_L, first.id, 1)?.status, 'approved')
    assert.deepEqual(facts(store, first.id), settled)
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(first.id)?.status, 'approved')

    const second = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(second)
    assert.equal(app.approvals.revoke(AUTH_L, second.id, 1)?.status, 'revoked')
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(second.id)?.status, 'revoked')
    assert.equal(queries.detail(second.id)?.execution, 'unconsumed')
    assert.deepEqual(queries.decisions(), { pending: [], resolved: [queries.detail(first.id)] })
    const third = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(third)
    assert.equal(app.approvals.deny(AUTH_L, third.id, 1)?.status, 'denied')
    assert.deepEqual(queries.decisions().resolved.map(row => row.status).sort(), ['approved', 'denied'])
    assert.deepEqual(queries.decisions().resolved.map(row => row.execution), ['unconsumed', 'unconsumed'])
  } finally {
    store.close()
  }
})

test('R4.3 control team none: notification wakes without consuming and stops cleanly', async () => {
  const { store, links, world, app } = await fixture()
  try {
    const queries = queriesFor(store, links.leader, world)
    const seen: boolean[] = []
    let wakes = 0
    const stop = queries.subscribe(() => {
      wakes++
      seen.push(queries.pending())
    })

    let mark = wakes
    world.hub.emit()
    assert.ok(wakes > mark)
    assert.equal(seen[seen.length - 1], false)

    world.active = links.member
    const created = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(created)
    mark = wakes
    world.hub.emit()
    assert.ok(wakes > mark)
    assert.equal(seen[seen.length - 1], true)
    assert.equal(store.repository.transaction(tx => tx.approval(created.id)?.status), 'pending')
    assert.equal(store.repository.transaction(tx => tx.invocation(created.payload.callId)), null)

    assert.equal(app.approvals.revoke(AUTH_L, created.id, 1)?.status, 'revoked')
    mark = wakes
    world.hub.emit()
    assert.ok(wakes > mark)
    assert.equal(seen[seen.length - 1], false)

    const stopped = wakes
    stop()
    stop()
    world.hub.emit()
    assert.equal(wakes, stopped)

    let live = true, staleWakes = 0
    const gated = queriesFor(store, links.leader, world, { current: () => live })
    const release = gated.subscribe(() => { staleWakes++; gated.pending() })
    live = false
    world.hub.emit()
    world.hub.emit()
    assert.equal(staleWakes, 1, 'stale subscriptions stop after losing their authority')
    release()
  } finally {
    store.close()
  }
})

test('R4.3 control team none: authorization, stale actors, wrong binding and foreign rows', async () => {
  const { store, links, world, app } = await fixture()
  try {
    world.active = links.member
    const mine = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(mine)

    const queries = queriesFor(store, links.leader, world)
    assert.equal(queries.pending(), true)
    assert.deepEqual(queries.list().map(row => row.id), [mine.id])

    const denied = queriesFor(store, links.leader, world, { authorize: () => false })
    assert.deepEqual(denied.decisions(), { pending: [], resolved: [] })
    for (const read of [() => denied.pending(), () => denied.list(), () => denied.detail(mine.id)]) {
      assert.ok(hidden(read))
    }

    let live = true
    const gated = queriesFor(store, links.leader, world, { current: () => live })
    assert.equal(gated.pending(), true)
    live = false
    for (const read of [() => gated.pending(), () => gated.list(), () => gated.detail(mine.id)]) {
      assert.ok(hidden(read))
    }

    const forged: Link = Object.freeze({
      ...links.leader,
      instanceId: '00000000-0000-4000-8000-000000000001',
    })
    const wrong = queriesFor(store, forged, world)
    for (const read of [() => wrong.pending(), () => wrong.list(), () => wrong.detail(mine.id)]) {
      assert.ok(hidden(read))
    }

    world.active = links.other
    const otherMember = app.approvals.request(AUTH_B, { ...OP, expectedRevision: 1 })
    assert.ok(otherMember)

    const foreignApp = compose(store, OTHER, links, world)
    world.active = links.member
    const foreign = foreignApp.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(foreign)

    assert.ok(hidden(() => queries.detail(otherMember.id)))
    assert.ok(hidden(() => queries.detail(foreign.id)))
    assert.equal(queries.detail(mine.id)?.id, mine.id)
    assert.equal(queries.pending(), true)
    assert.deepEqual(queries.list().map(row => row.id), [mine.id])

    const broad = queriesFor(store, links.leader, world, {
      authorize: viewer => viewer.role === 'leader' && viewer.member === 'leader-a' && viewer.team === TEAM,
    })
    assert.equal(broad.pending(), true)
    assert.deepEqual(
      broad.list().map(row => row.id),
      [mine.id],
    )

    world.activation = { generation: 2, owner: 'new-owner' }
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(mine.id), null)

    store.repository.transaction(tx => {
      const row = tx.get(SUBJECT)
      assert.ok(row)
      tx.change(row, row.value, Object.freeze({ waiting: true }))
    })
    assert.equal(broad.pending(), false)
    assert.deepEqual(broad.list(), [])
    assert.ok(hidden(() => broad.detail(mine.id)))
  } finally {
    store.close()
  }
})

test('R4.3 control team none: execution projection is live, read-only and never replays', async () => {
  const { store, links, world, app } = await fixture()
  try {
    const queries = queriesFor(store, links.leader, world)
    const ask = (): ApprovalView => {
      world.active = links.member
      const approval = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
      assert.ok(approval)
      assert.equal(app.approvals.approve(AUTH_L, approval.id, 1)?.status, 'approved')
      return approval
    }
    const consume = (approval: ApprovalView) =>
      app.approvals.consume(AUTH_M, {
        approvalId: approval.id,
        callId: approval.payload.callId,
        expectedRevision: 1,
        operation: OP,
      })

    world.fault = 'before-launch'
    const notStarted = ask()
    assert.equal(consume(notStarted).status, 'unknown')
    assert.equal(queries.detail(notStarted.id)?.execution, 'not-started')

    world.fault = 'before-started'
    const preparing = ask()
    assert.equal(consume(preparing).status, 'unknown')
    assert.equal(queries.detail(preparing.id)?.execution, 'preparing')

    world.fault = 'before-receipt'
    const doubt = ask()
    assert.equal(consume(doubt).status, 'unknown')
    assert.equal(queries.detail(doubt.id)?.execution, 'started')

    world.activation = { generation: 2, owner: 'worker-b' }
    world.probe = 'live'
    assert.equal(app.execution.recoverCold(AUTH_M, doubt.payload.callId).status, 'unknown')

    const waitingFacts = facts(store, doubt.id)
    assert.equal(waitingFacts.invocation?.outcome, 'pending')
    assert.equal(waitingFacts.invocation?.result, null)
    assert.deepEqual(waitingFacts.events.map(event => event.sequence), [1, 2, 3])
    assert.deepEqual(waitingFacts.events.map(event => event.type), [
      'execution.launch',
      'execution.launch',
      'execution.recovery',
    ])
    assert.deepEqual(waitingFacts.events.map(event => event.id), [
      `exec:${doubt.payload.callId}:preparing`,
      `exec:${doubt.payload.callId}:started`,
      `exec:${doubt.payload.callId}:recovery`,
    ])

    const waitingProjection = queries.detail(doubt.id)?.execution
    assert.equal(waitingProjection, 'unknown')
    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    assert.equal(queries.detail(doubt.id)?.execution, waitingProjection)
    assert.deepEqual(facts(store, doubt.id), waitingFacts)
    assert.equal(app.execution.recoverCold(AUTH_M, doubt.payload.callId).status, 'unknown')
    assert.deepEqual(facts(store, doubt.id), waitingFacts)
    assert.equal(queries.detail(doubt.id)?.execution, waitingProjection)

    world.probe = 'none'
    assert.equal(app.execution.recoverCold(AUTH_M, doubt.payload.callId).status, 'settled')
    assert.equal(queries.detail(doubt.id)?.execution, 'unknown')
    const settledFacts = facts(store, doubt.id)
    assert.equal(settledFacts.invocation?.outcome, 'unknown')
    assert.equal(settledFacts.invocation?.result, null)
    assert.deepEqual(settledFacts.events, waitingFacts.events)

    world.fault = 'none'
    world.receipt = 'succeeded'
    const passed = ask()
    assert.equal(consume(passed).status, 'consumed')
    assert.equal(queries.detail(passed.id)?.execution, 'succeeded')
    assert.equal(JSON.stringify(queries.detail(passed.id)).includes(RESULT_SECRET), false)

    world.receipt = 'failed'
    const failed = ask()
    assert.equal(consume(failed).status, 'consumed')
    assert.equal(queries.detail(failed.id)?.execution, 'failed')

    assert.equal(queries.pending(), false)
    assert.deepEqual(queries.list(), [])
    const before = facts(store, doubt.id)
    const claims = world.claims.length
    queries.pending()
    queries.list()
    queries.detail(doubt.id)
    queries.detail(passed.id)
    assert.deepEqual(facts(store, doubt.id), before)
    assert.equal(world.claims.length, claims)
    assert.equal(
      world.claims.filter(call => call === doubt.payload.callId).length,
      1,
    )
  } finally {
    store.close()
  }
})

test('R4.3 control team none: expiry wakes in deadline order without a new operation', async t => {
  const { store, links, world, app } = await fixture()
  try {
    world.active = links.member
    const request = () => {
      const item = app.approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
      assert.ok(item)
      return item.id
    }
    const first = request()
    world.now += 375
    const second = request()
    const queries = queriesFor(store, links.leader, world)
    const observed: string[][] = []
    t.mock.timers.enable({ apis: ['setTimeout'] })
    const advance = (ms: number) => { world.now += ms; t.mock.timers.tick(ms) }
    const stop = queries.subscribe(() => observed.push(queries.list().map(item => item.id)))
    assert.equal(queries.decisions().pending.length, 2)
    advance(TTL - 376)
    assert.deepEqual(observed.slice(), [])
    advance(1)
    assert.deepEqual(observed.slice(), [[second]])
    advance(374)
    assert.deepEqual(observed.slice(), [[second]])
    advance(1)
    assert.deepEqual(observed.slice(), [[second], []])
    advance(TTL)
    assert.equal(observed.length, 2)
    stop()
    assert.equal(store.repository.transaction(tx => tx.approval(first)?.status), 'pending')
    assert.equal(store.repository.transaction(tx => tx.approval(second)?.status), 'pending')

    request()
    const clear = t.mock.method(globalThis, 'clearTimeout')
    const release = queries.subscribe(() => observed.push([]))
    const before = clear.mock.callCount()
    release()
    release()
    assert.equal(clear.mock.callCount(), before + 1)
    assert.notEqual(clear.mock.calls.at(-1)?.arguments[0], undefined)
    advance(TTL)
    assert.equal(observed.length, 2)
  } finally {
    store.close()
  }
})
