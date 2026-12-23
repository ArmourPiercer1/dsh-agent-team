/* v040-scenarios
[{"group":"control","product":"team","host":"none","backend":"none","owner":"A6","variant":"approval-retention","evidence":["test:pass"],"tests":[
  ["v040-a6-approval-active-cap","A6 control team none: active approval cap rejects without writing and permits progress after withdrawal","bounded active requests per member, recognizable limit refusal and no half-created row"],
  ["v040-a6-approval-record-cleanup","A6 control team none: record caps prune only stale terminal approvals and preserve consumed facts","prune expired or revoked rows under subject and team caps while keeping consumed approvals and invocations"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { openStore } from '../../../packages/storage/src/index.ts'
import { APPROVAL_LIMITS, APPROVAL_LIMIT_CODE } from '../../../packages/storage/src/approvals.ts'
import {
  APPROVAL_ACTIVE_LIMIT,
  createApprovals,
  type AdmissionGate,
  type ApprovalView,
  type Link,
} from '../../../packages/runtime/src/application/approval.ts'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { newHome, requireHome } from '../support/home.mjs'

const TEAM = 'a6-retention-team'
const MEMBER = 'a6-worker'
const LEADER = 'a6-leader'
const NOW = 5000
const TTL = 60_000
const KEY = Object.freeze({ source: 'native', owner: 'a6', name: 'bash' })
const OP = Object.freeze({
  action: KEY,
  target: 'out/a6.txt',
  payload: Object.freeze({ command: 'true' }),
})
const AUTH_M = Object.freeze({ role: 'member' })
const AUTH_L = Object.freeze({ role: 'leader' })

type Store = ReturnType<typeof openStore>
type World = { now: number; generation: number }

function boundLinks(store: Store): { member: Link; leader: Link } {
  return {
    member: Object.freeze({
      sessionId: 'a6-member-session', instanceId: store.instanceId, role: 'member', team: TEAM, member: MEMBER,
    }),
    leader: Object.freeze({
      sessionId: 'a6-leader-session', instanceId: store.instanceId, role: 'leader', team: TEAM, member: LEADER,
    }),
  }
}

function compose(store: Store, subject: string, team = TEAM, links = boundLinks(store), world: World = { now: NOW, generation: 1 }) {
  store.repository.transaction((tx) => {
    if (tx.binding(links.member.sessionId) === null) tx.bind(links.member)
    if (tx.binding(links.leader.sessionId) === null) tx.bind(links.leader)
    if (tx.get(subject) === null) tx.create(subject, { open: true })
  })
  const gate: AdmissionGate = {
    admitIn(tx) {
      const link = links.member
      const row = tx.get(subject)
      const stored = tx.binding(link.sessionId)
      if (
        row === null || row.subject !== subject || row.revision !== row.appliedRevision || row.pending !== null
        || row.value.open !== true || stored === null || stored.member !== link.member || stored.team !== team
      ) return null
      return Object.freeze({ subject, team, revision: row.revision, generation: world.generation, actor: stored })
    },
  }
  let serial = 0
  const approvals = createApprovals({
    repository: store.repository,
    subject,
    team,
    ttlMs: TTL,
    resolve: (_action, auth) => {
      const link = auth === AUTH_M ? links.member : auth === AUTH_L ? links.leader : null
      return link === null ? null : Object.freeze({ id: link.member, ...link })
    },
    authorize: (caller, action, requester) =>
      caller.team === team && (
        caller.role === 'leader'
          ? action === 'approve' || action === 'deny' || action === 'expire' || action === 'revoke'
          : caller.member === requester && (action === 'request' || action === 'withdraw' || action === 'consume' || action === 'expire')
      ),
    admission: gate,
    preflight: () => Object.freeze({
      action: KEY,
      target: OP.target,
      payload: JSON.stringify(OP.payload),
      digest: 'a6-digest',
      summary: 'a6 operation',
    }),
    consume: () => true,
    clock: { now: () => world.now },
    ids: { next: kind => `a6-${subject.length}-${kind}-${++serial}` },
  })
  return { approvals, member: links.member, leader: links.leader, world }
}

function fillTerminal(
  store: Store,
  subject: string,
  status: 'revoked' | 'denied' | 'expired',
  count: number,
  tags: readonly string[],
): readonly string[] {
  const ids: string[] = []
  store.repository.transaction((tx) => {
    for (let index = 0; index < count; index += 1) {
      const id = `a6-${tags[0]}-${tags[1]}-${String(index).padStart(4, '0')}`
      const row = tx.request(Object.freeze({
        id,
        subject,
        revision: 1,
        intentDigest: 'a6-fill-digest',
        status: 'pending',
        payload: Object.freeze({ deadline: 0 }),
      }))
      tx.decide(row, status)
      ids.push(id)
    }
  })
  return ids
}

function fillPending(
  store: Store,
  subject: string,
  count: number,
  tag: string,
): void {
  store.repository.transaction((tx) => {
    for (let index = 0; index < count; index += 1) {
      tx.request(Object.freeze({
        id: `a6-${tag}-${String(index).padStart(4, '0')}`,
        subject,
        revision: 1,
        intentDigest: 'a6-fill-digest',
        status: 'pending',
        payload: Object.freeze({ deadline: 0 }),
      }))
    }
  })
}

const limitCode = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === APPROVAL_LIMIT_CODE

test('A6 control team none: active approval cap rejects without writing and permits progress after withdrawal', async () => {
  const home = await newHome('a6-approval-active')
  const workspace = await newHome('a6-approval-active-work')
  let store: Store | undefined
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const subject = 'a6-active-subject'
    const { approvals, member } = compose(store, subject)
    const created: ApprovalView[] = []
    for (let index = 0; index < APPROVAL_ACTIVE_LIMIT; index += 1) {
      const view = approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
      assert.ok(view, `expected approval ${index}`)
      created.push(view)
    }
    const before = store.repository.transaction(tx => tx.approvals(subject).map(row => row.id).sort())
    assert.throws(
      () => approvals.request(AUTH_M, { ...OP, expectedRevision: 1 }),
      limitCode,
      'active cap must be a recognizable limit refusal',
    )
    assert.deepEqual(
      store.repository.transaction(tx => tx.approvals(subject).map(row => row.id).sort()),
      before,
      'a refused request must not persist a partial approval',
    )
    const withdrawn = approvals.withdraw(AUTH_M, created[0]!.id, 1)
    assert.equal(withdrawn?.status, 'revoked')
    const next = approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(next, 'withdrawing an active request frees capacity')
    assert.equal(
      store.repository.transaction(tx => tx.approvals(subject).filter(row => row.status === 'pending').length),
      APPROVAL_ACTIVE_LIMIT,
    )
    const released = approvals.withdraw(AUTH_M, next.id, 1)
    assert.equal(released?.status, 'revoked')
    assert.equal(member.member, MEMBER)
  } finally {
    try { store?.close() } finally {
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})

test('A6 control team none: record caps prune only stale terminal approvals and preserve consumed facts', async () => {
  const home = await newHome('a6-approval-retention')
  const workspace = await newHome('a6-approval-retention-work')
  let store: Store | undefined
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const subject = 'a6-retention-subject'
    const { approvals, member } = compose(store, subject)
    const consumed = approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(consumed)
    assert.equal(approvals.approve(AUTH_L, consumed.id, 1)?.status, 'approved')
    const consumedResult = approvals.consume(AUTH_M, {
      approvalId: consumed.id,
      callId: consumed.payload.callId,
      expectedRevision: 1,
      operation: OP,
    })
    assert.equal(consumedResult.status, 'consumed')
    assert.equal(member.member, MEMBER)

    const existing = store.repository.transaction(tx => tx.approvals(subject).length)
    const revoked = fillTerminal(store, subject, 'revoked', APPROVAL_LIMITS.subject - existing, ['retention', 'revoked'])
    assert.equal(revoked.length, APPROVAL_LIMITS.subject - existing)
    assert.equal(store.repository.transaction(tx => tx.approvals(subject).length), APPROVAL_LIMITS.subject)

    const afterPrune = approvals.request(AUTH_M, { ...OP, expectedRevision: 1 })
    assert.ok(afterPrune, 'stale revoked rows must be pruned to admit a new request')
    assert.equal(store.repository.transaction(tx => tx.approvals(subject).length), APPROVAL_LIMITS.subject)
    const consumedRow = store.repository.transaction(tx => tx.approval(consumed.id))
    assert.equal(consumedRow?.status, 'consumed')
    assert.equal(
      store.repository.transaction(tx => tx.invocation(consumed.payload.callId)?.outcome),
      'pending',
      'consumed audit facts and invocations must survive pruning',
    )
    assert.equal(store.repository.transaction(tx => tx.approvals(subject).some(row => row.id === consumed.id)), true)

    // A subject full of non-prunable terminal decisions refuses new work and
    // is not silently truncated.
    const fullSubject = 'a6-full-subject'
    compose(store, fullSubject)
    fillTerminal(store, fullSubject, 'denied', APPROVAL_LIMITS.subject, ['full', 'denied'])
    const ids = store.repository.transaction(tx => tx.approvals(fullSubject).map(row => row.id).sort())
    assert.equal(ids.length, APPROVAL_LIMITS.subject)
    const full = createApprovals({
      repository: store.repository,
      subject: fullSubject,
      team: TEAM,
      ttlMs: TTL,
      resolve: (_action, auth) => {
        const link = auth === AUTH_M ? boundLinks(store!).member : null
        return link === null ? null : Object.freeze({ id: link.member, ...link })
      },
      authorize: (caller, action) => caller.role === 'member' && action === 'request',
      admission: {
        admitIn(tx) {
          const row = tx.get(fullSubject)
          return row === null
            ? null
            : Object.freeze({ subject: fullSubject, team: TEAM, revision: row.revision, generation: 1, actor: boundLinks(store!).member })
        },
      },
      preflight: () => Object.freeze({
        action: KEY, target: OP.target, payload: JSON.stringify(OP.payload), digest: 'a6-full-digest', summary: 'a6 full',
      }),
      consume: () => false,
      clock: { now: () => NOW },
      ids: { next: kind => `a6-full-${kind}-${Date.now()}` },
    })
    assert.throws(
      () => full.request(AUTH_M, { ...OP, expectedRevision: 1 }),
      limitCode,
      'a full subject of denied rows rejects with the limit code',
    )
    assert.deepEqual(
      store.repository.transaction(tx => tx.approvals(fullSubject).map(row => row.id).sort()),
      ids,
      'refused full request must not write a row',
    )

    // Team-level cap covers all member permission subjects of one team.
    const team = 'a6-retention-team-wide'
    const teamLinks = boundLinks(store)
    store.repository.transaction((tx) => {
      for (let index = 0; index < 4; index += 1) {
        const id = `a6-wide-member-${index}`
        const subjectForMember = permissionSubject(team, id)
        tx.bind(Object.freeze({
          sessionId: `a6-wide-session-${index}`, instanceId: store!.instanceId,
          role: 'member', team, member: id,
        }))
        tx.create(subjectForMember, { open: true })
      }
    })
    for (let index = 0; index < 4; index += 1) {
      fillPending(store, permissionSubject(team, `a6-wide-member-${index}`), APPROVAL_LIMITS.subject, `a6-wide-${index}`)
    }
    assert.equal(APPROVAL_LIMITS.team, APPROVAL_LIMITS.subject * 4)
    assert.equal(
      store.repository.transaction(tx => {
        let count = 0
        for (let index = 0; index < 4; index += 1) {
          count += tx.approvals(permissionSubject(team, `a6-wide-member-${index}`)).length
        }
        return count
      }),
      APPROVAL_LIMITS.team,
    )
    const extraSubject = permissionSubject(team, 'a6-wide-extra')
    store.repository.transaction(tx => tx.create(extraSubject, { open: true }))
    assert.throws(() => {
      store!.repository.transaction(tx => tx.request(Object.freeze({
        id: 'a6-wide-extra-0000',
        subject: extraSubject,
        revision: 1,
        intentDigest: 'a6-fill-digest',
        status: 'pending',
        payload: Object.freeze({ deadline: 0 }),
      })))
    }, limitCode, 'team cap applies across member permission subjects')
    assert.equal(
      store.repository.transaction(tx => tx.approval('a6-wide-extra-0000')),
      null,
      'team cap refusal must not create a row',
    )
    assert.equal(teamLinks.member.team, TEAM)
  } finally {
    try { store?.close() } finally {
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
