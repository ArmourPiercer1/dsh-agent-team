/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"claim","evidence":["test:pass"],"tests":[
  ["v040-journeys-claim-1","missing or changed tool snapshots never inherit bash authority","Missing or altered tool snapshots cannot authorize consumption; only the exact approved shell request consumes once"],
  ["v040-journeys-claim-2","invalid parameters are rejected before an approved command is consumed once","Malformed shell operations are rejected before claims; an exact approved request records one claim under retry"],
  ["v040-journeys-claim-3","A missing row, duplicate creation, foreign actor or changed digest cannot consume a durable grant","Check the original approval and pending invocation after each refusal, then consume with the bound actor once"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createApprovals } from '../../../packages/runtime/src/application/approval.ts'
import { createPermissions } from '../../../packages/runtime/src/application/permissions.ts'
import { createShellPreflight } from '../../../packages/runtime/src/composition/shell-request.ts'
import { newHome, requireHome } from '../support/home.mjs'

const TEAM = 'journey-claim-team'
const SUBJECT = 'team-journey-permission'
const NOW = 10_000
const TTL = 60_000
const TOOL = Object.freeze({ source: 'native', owner: 'dsh.subprocess', name: 'bash' })
const PEER_AUTH = Symbol('peer')
const MEMBER_AUTH = Symbol('member')
const LEADER_AUTH = Symbol('leader')

async function withClaim(run) {
  const home = await newHome('journey-claim-home')
  const workspace = await newHome('journey-claim-workspace')
  let store
  try {
    store = openStore({ home, workspace, mode: 'initialize' })
    const member = Object.freeze({
      sessionId: 'journey-member-session',
      instanceId: store.instanceId,
      role: 'member',
      team: TEAM,
      member: 'worker',
    })
    const leader = Object.freeze({
      sessionId: 'journey-leader-session',
      instanceId: store.instanceId,
      role: 'leader',
      team: TEAM,
      member: 'leader',
    })
    const peer = { ...member, sessionId: 'journey-peer-session', member: 'peer' }
    store.repository.transaction(tx => {
      tx.bind(member)
      tx.bind(peer)
      tx.bind(leader)
      tx.create(SUBJECT, { open: true })
    })

    let active = null
    const permissions = createPermissions({
      repository: store.repository,
      subject: SUBJECT,
      team: TEAM,
      actor: member,
      runtime: {
        active: () => active,
        async close(target) {
          if (target.generation !== null && target.generation !== active) {
            return { status: 'failed', reason: 'generation mismatch' }
          }
          active = null
          return { status: 'ok' }
        },
        async prepare() {
          return { status: 'ok' }
        },
        activate(target) {
          if (active !== null) return { status: 'failed', reason: 'runtime busy' }
          active = target.generation
          return { status: 'ok' }
        },
      },
    })
    const opened = await permissions.recover()
    assert.equal(opened.status, 'applied')
    assert.equal(opened.generation, 1)

    const context = Object.freeze({
      subject: Object.freeze({ host: 'rc31', session: 'journey-session', generation: 1, product: 'team' }),
      workspace,
      revision: 1,
    })
    let permits = 0
    const preflight = createShellPreflight({
      context,
      action: TOOL,
      preflight(caller, _request, payload) {
        permits += 1
        return (
          caller.sessionId === member.sessionId &&
          payload.cwd === workspace &&
          payload.read.every(scope => scope === workspace) &&
          payload.write.length === 0
        )
      },
    })

    const callers = new Map([
      [MEMBER_AUTH, Object.freeze({ id: member.member, ...member })],
      [PEER_AUTH, Object.freeze({ id: peer.member, ...peer })],
      [LEADER_AUTH, Object.freeze({ id: leader.member, ...leader })],
    ])
    const claims = []
    let serial = 0
    const create = (prepare = preflight, ids = { next: kind => `${kind}-${++serial}` }) =>
      createApprovals({
        repository: store.repository,
        subject: SUBJECT,
        team: TEAM,
        ttlMs: TTL,
        resolve: (_action, auth) => callers.get(auth) ?? null,
        authorize: (caller, action, requester) =>
          caller.team === TEAM &&
          (caller.role === 'leader'
            ? ['approve', 'deny', 'revoke', 'expire'].includes(action)
            : caller.member === requester && ['request', 'withdraw', 'consume', 'expire'].includes(action)),
        admission: permissions,
        preflight: prepare,
        consume(consumed) {
          claims.push(consumed.invocation.callId)
          return true
        },
        clock: { now: () => NOW },
        ids,
      })

    const approvals = create()
    const payload = Object.freeze({
      command: "printf 'approved\\n'",
      cwd: workspace,
      read: Object.freeze([workspace]),
      write: Object.freeze([]),
    })
    const operation = (action = TOOL, body = payload, target = workspace) =>
      Object.freeze({ action, target, payload: body })
    const consume = (approval, input) =>
      approvals.consume(MEMBER_AUTH, {
        approvalId: approval.id,
        callId: approval.payload.callId,
        expectedRevision: 1,
        operation: input,
      })
    const stored = approval =>
      store.repository.transaction(tx => ({
        status: tx.approval(approval.id)?.status ?? null,
        invocation: tx.invocation(approval.payload.callId),
      }))
    const count = () => store.repository.transaction(tx => tx.approvals(SUBJECT).length)
    const record = id => store.repository.transaction(tx => tx.approval(id))
    await run({
      record,
      create,
      preflight,
      workspace,
      approvals,
      operation,
      consume,
      stored,
      claims,
      count,
      permits: () => permits,
    })
  } finally {
    try {
      store?.close()
    } finally {
      for (const directory of [workspace, home]) await rm(await requireHome(directory), { recursive: true })
    }
  }
}

test('missing or changed tool snapshots never inherit bash authority', async () => {
  await withClaim(async ({ workspace, approvals, operation, consume, stored, claims, count, permits }) => {
    assert.equal(
      approvals.request(MEMBER_AUTH, {
        target: workspace,
        payload: operation().payload,
        expectedRevision: 1,
      }),
      null,
    )
    const missingTool = Object.freeze({ source: TOOL.source, owner: TOOL.owner })
    assert.equal(
      approvals.request(MEMBER_AUTH, {
        ...operation(missingTool),
        expectedRevision: 1,
      }),
      null,
    )
    assert.equal(count(), 0)
    assert.equal(permits(), 0)

    const approval = approvals.request(MEMBER_AUTH, { ...operation(), expectedRevision: 1 })
    assert.ok(approval)
    assert.equal(approvals.approve(LEADER_AUTH, approval.id, 1)?.status, 'approved')
    const altered = [
      operation(missingTool),
      operation({ ...TOOL, name: 'sh' }),
      operation(TOOL, { ...operation().payload, command: "printf 'altered\\n'" }),
      operation(TOOL, operation().payload, join(workspace, 'other')),
    ]
    for (const candidate of altered) {
      assert.equal(consume(approval, candidate).status, 'refused')
      assert.deepEqual(claims, [])
      assert.deepEqual(stored(approval), { status: 'approved', invocation: null })
    }

    assert.equal(consume(approval, operation()).status, 'consumed')
    assert.deepEqual(claims, [approval.payload.callId])
    assert.equal(stored(approval).status, 'consumed')
    assert.equal(consume(approval, operation()).status, 'unknown')
    assert.deepEqual(claims, [approval.payload.callId])
  })
})

test('invalid parameters are rejected before an approved command is consumed once', async () => {
  await withClaim(async ({ workspace, approvals, operation, consume, stored, claims, count, permits }) => {
    const base = operation().payload
    const malformed = [
      operation(TOOL, { ...base, extra: true }),
      operation(TOOL, { ...base, cwd: 'relative/widget' }),
      operation(TOOL, { ...base, read: ['src', './src'] }),
      operation(TOOL, { ...base, write: [''] }),
    ]
    for (const candidate of malformed) {
      assert.equal(approvals.request(MEMBER_AUTH, { ...candidate, expectedRevision: 1 }), null)
      assert.equal(count(), 0)
      assert.equal(permits(), 0)
    }

    const approval = approvals.request(MEMBER_AUTH, { ...operation(), expectedRevision: 1 })
    assert.ok(approval)
    assert.equal(approvals.approve(LEADER_AUTH, approval.id, 1)?.status, 'approved')
    for (const candidate of malformed) {
      assert.equal(consume(approval, candidate).status, 'refused')
      assert.deepEqual(claims, [])
      assert.deepEqual(stored(approval), { status: 'approved', invocation: null })
    }
    assert.equal(consume(approval, operation(TOOL, { ...base, command: 'printf changed' })).status, 'refused')
    assert.deepEqual(claims, [])

    assert.equal(consume(approval, operation()).status, 'consumed')
    assert.deepEqual(claims, [approval.payload.callId])
    assert.equal(stored(approval).status, 'consumed')
    assert.equal(consume(approval, operation()).status, 'unknown')
    assert.deepEqual(claims, [approval.payload.callId])
  })
})

test('A missing row, duplicate creation, foreign actor or changed digest cannot consume a durable grant', async () => {
  await withClaim(async ({ record, create, preflight, operation, stored, count, claims }) => {
    const fixed = { next: kind => `${kind}-fixed` }
    const first = create(preflight, fixed),
      second = create(preflight, fixed)
    const request = { ...operation(), expectedRevision: 1 }
    const item = first.request(MEMBER_AUTH, request)
    assert.ok(item)
    const original = record(item.id)
    assert.ok(original)
    assert.equal(second.request(MEMBER_AUTH, request), null)
    assert.deepEqual(record(item.id), original)
    assert.equal(count(), 1)
    assert.equal(first.approve(LEADER_AUTH, item.id, 1)?.status, 'approved')
    const approved = record(item.id)
    const call = {
      approvalId: item.id,
      callId: item.payload.callId,
      expectedRevision: 1,
      operation: operation(),
    }
    const changed = create((...args) => {
      const result = preflight(...args)
      return result && { ...result, digest: 'changed-proof' }
    })
    const absent = { ...call, approvalId: 'absent', callId: 'no-call' }
    assert.equal(first.consume(MEMBER_AUTH, absent).status, 'refused')
    assert.deepEqual(stored({ id: absent.approvalId, payload: absent }), { status: null, invocation: null })
    assert.equal(second.consume(PEER_AUTH, call).status, 'refused')
    assert.equal(changed.consume(MEMBER_AUTH, call).status, 'refused')
    assert.deepEqual(record(item.id), approved)
    assert.deepEqual(stored(item), { status: 'approved', invocation: null })
    assert.deepEqual(claims, [])
    assert.equal(second.consume(MEMBER_AUTH, call).status, 'consumed')
    assert.deepEqual(claims, [call.callId])
    assert.equal(stored(item).invocation?.outcome, 'pending')
  })
})
