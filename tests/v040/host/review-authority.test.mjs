/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"review-authority","evidence":["test:pass"],"tests":[
  ["v040-r51-review-authority","review authority shares durable records and refuses impersonation, stale identity and expiry","Request, read, wake and decision share trusted identities and reject unauthorized actions"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { newHome, requireHome } from '../support/home.mjs'
import { openStore } from '../../../packages/storage/src/index.ts'
import { createPermissions } from '../../../packages/runtime/src/application/permissions.ts'
import { createReviewAuthority } from '../../../packages/runtime/src/composition/review-authority.ts'

test('review authority shares durable records and refuses impersonation, stale identity and expiry', async (t) => {
  const home = await newHome('authority-store')
  const workspace = await newHome('authority-work')
  const store = openStore({ home, workspace, mode: 'initialize' })
  t.after(async () => {
    store.close()
    for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
  })

  const instanceId = store.instanceId
  const subject = 'review:alice'
  const member = Object.freeze({ sessionId: 'session-alice', instanceId, role: 'member', team: 'team-a', member: 'alice' })
  const leader = Object.freeze({ sessionId: 'session-lead', instanceId, role: 'leader', team: 'team-a', member: 'lead' })
  const outsider = Object.freeze({ sessionId: 'session-bob', instanceId, role: 'leader', team: 'team-b', member: 'bob' })
  store.repository.transaction((tx) => {
    tx.bind(member)
    tx.bind(leader)
    tx.bind(outsider)
    tx.create(subject, { open: true })
  })

  let running = null
  const runtime = {
    active: () => running,
    close: async () => { running = null; return { status: 'ok' } },
    prepare: async () => ({ status: 'ok' }),
    activate: ({ generation }) => { running = generation; return { status: 'ok' } },
  }
  const gate = createPermissions({ repository: store.repository, runtime, subject, team: 'team-a', actor: member })
  assert.equal((await gate.recover()).status, 'applied')

  let now = 1000
  const listeners = new Set()
  const changes = { subscribe(wake) { listeners.add(wake); return () => { listeners.delete(wake) } } }
  const clock = { now: () => now }
  const preflight = (caller, request) => {
    const payload = JSON.stringify(request.payload)
    return { action: request.action, target: request.target, payload, digest: `d:${payload}`, summary: `${caller.id} ${request.action.name} ${request.target}` }
  }
  const consume = () => true

  const active = new Map([
    ['alice', member],
    ['lead', leader],
    ['host', leader],
    ['bob', outsider],
  ])
  const resolve = (auth) => {
    const token = typeof auth === 'string' ? auth : auth?.token
    const link = active.get(token)
    return link ? Object.freeze({ id: link.member, ...link }) : null
  }
  const authorize = (caller, action, requester) => {
    if (caller.id === 'lead' || caller.id === 'bob') return true
    return caller.id === 'alice' && requester === 'alice' && ['request', 'list', 'detail', 'withdraw'].includes(action)
  }
  const authority = createReviewAuthority({
    subject,
    requester: member,
    gate,
    repository: store.repository,
    ttlMs: 100,
    clock,
    changes,
    preflight,
    consume,
    resolve,
    authorize,
  })

  const operation = {
    expectedRevision: 1,
    action: { source: 'builtin', owner: 'fs', name: 'write' },
    target: 'src/a.ts',
    payload: { path: 'src/a.ts' },
  }
  const first = authority.request('alice', operation)
  assert.ok(first)
  assert.equal(first.status, 'pending')
  assert.deepEqual(authority.list('alice')?.map((item) => item.id), [first.id])
  assert.equal(authority.detail('lead', first.id)?.id, first.id)

  assert.equal(authority.wait('alice'), null)
  const interrupt = authority.wait('lead')
  assert.ok(interrupt)
  assert.equal(interrupt.pending(), true)
  const stop = interrupt.subscribe(() => {})
  stop()

  const forged = {
    token: 'alice', id: 'lead', member: 'lead', role: 'leader',
    sessionId: leader.sessionId, instanceId, team: 'team-a',
  }
  assert.equal(authority.decide(forged, 'approve', first.id, 1), null)
  assert.equal(authority.decide('alice', 'approve', first.id, 1), null)
  assert.equal(authority.decide('bob', 'deny', first.id, 1), null)
  assert.equal(authority.decide('lead', 'approve', first.id, 2), null)
  assert.equal(authority.detail(forged, first.id)?.status, 'pending')

  const approved = authority.decide('host', 'approve', first.id, 1)
  assert.equal(approved?.status, 'approved')
  const persisted = store.repository.transaction((tx) => ({
    row: tx.approval(first.id),
    ids: tx.approvals(subject).map((item) => item.id),
  }))
  assert.equal(persisted.row?.status, 'approved')
  assert.deepEqual(persisted.ids, [first.id])
  assert.deepEqual(authority.list('lead'), [])
  assert.equal(authority.detail('lead', first.id)?.status, 'approved')

  const cancelled = authority.request('alice', { ...operation, target: 'src/obsolete.ts', payload: { path: 'src/obsolete.ts' } })
  assert.ok(cancelled)
  assert.equal(authority.decide('lead', 'withdraw', cancelled.id, 1), null)
  assert.equal(authority.decide('alice', 'withdraw', cancelled.id, 1)?.status, 'revoked')
  assert.equal(authority.decide('host', 'approve', cancelled.id, 1), null)
  assert.equal(interrupt.pending(), false)
  const second = authority.request('alice', { ...operation, target: 'src/b.ts', payload: { path: 'src/b.ts' } })
  assert.ok(second)
  active.delete('alice')
  assert.equal(authority.request('alice', { ...operation, target: 'src/c.ts', payload: { path: 'src/c.ts' } }), null)
  assert.equal(authority.list('alice'), null)
  assert.equal(authority.detail('alice', second.id), null)
  assert.deepEqual(authority.list('lead')?.map((item) => item.id), [second.id])

  now = 1200
  assert.equal(authority.decide('host', 'approve', second.id, 1), null)
  assert.deepEqual(authority.list('lead'), [])
  assert.equal(authority.detail('lead', second.id), null)
  assert.equal(authority.decide('lead', 'expire', second.id, 1)?.status, 'expired')
  assert.equal(authority.detail('lead', second.id)?.status, 'expired')

  active.delete('lead')
  active.delete('host')
  assert.equal(authority.list('lead'), null)
  assert.equal(authority.wait('lead'), null)
  assert.throws(() => interrupt.pending(), (error) => error?.code === 'FORBIDDEN')
  assert.equal(authority.detail('lead', first.id), null)
  assert.equal(listeners.size, 0)
})
