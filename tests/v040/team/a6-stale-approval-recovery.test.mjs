/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"A6","variant":"stale-approval-recovery","evidence":["test:pass"],"tests":[
  ["v040-a6-stale-approval","A6 team rc31 none: reopening a member retires old-generation pending shell approvals durably and restores a complete dashboard","generation increment revokes stale pending approval rows without hiding them and dashboard show is complete"],
  ["v040-a6-stale-approval-absent","A6 team rc31 none: dashboard reconciliation retires pending approvals for absent member sessions","an absent session cannot consume its old approval generation and the read path commits a durable retirement"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createApprovals } from '../../../packages/runtime/src/application/approval.ts'
import { permissionSubject } from '../../../packages/runtime/src/composition/membership.ts'
import { readRequests } from '../../../packages/runtime/src/composition/team-reviews.ts'
import { withTeam } from '../host/team-kit.mjs'

const KEY = Object.freeze({ source: 'native', owner: 'a6', name: 'bash' })
const OP = Object.freeze({
  action: KEY,
  target: 'out/a6.txt',
  payload: Object.freeze({ command: 'true' }),
})
const AUTH_MEMBER = Object.freeze({ kind: 'a6-member' })

test('A6 team rc31 none: reopening a member retires old-generation pending shell approvals durably and restores a complete dashboard', async () => {
  await withTeam(async ({ ctx, space, leader, member, workspace, current }) => {
    const link = member.channel.binding
    const team = link.team
    const subject = permissionSubject(team, link.member)
    const repository = leader.signals.repository
    const permission = repository.transaction(tx => tx.get(subject))
    assert.ok(permission, 'member permission row expected')
    let serial = 0
    const approvals = createApprovals({
      repository,
      subject,
      team,
      ttlMs: 60_000,
      resolve: (_action, auth) => auth === AUTH_MEMBER
        ? Object.freeze({ id: link.member, ...link })
        : null,
      authorize: (caller, action, requester) =>
        caller.team === team && caller.role === 'member' &&
        action === 'request' && caller.member === requester,
      admission: member.access.permissions,
      preflight: () => Object.freeze({
        action: KEY,
        target: OP.target,
        payload: JSON.stringify(OP.payload),
        digest: 'a6-stale-digest',
        summary: 'a6 stale shell request',
      }),
      consume: () => false,
      clock: member.signals.clock,
      ids: { next: kind => `a6-stale-${kind}-${++serial}` },
    })
    const requested = approvals.request(AUTH_MEMBER, {
      ...OP,
      expectedRevision: permission.revision,
    })
    assert.ok(requested, 'pending approval expected')
    assert.equal(repository.transaction(tx => tx.approval(requested.id)?.status), 'pending')

    const target = { team, workspace }
    const before = await space.dashboard(target, current)
    assert.equal(before.reviews.pendingCount, 1)

    const recovered = await member.access.recover()
    assert.equal(recovered.status, 'applied')
    assert.ok(recovered.generation > requested.payload.generation)
    assert.equal(
      repository.transaction(tx => tx.approval(requested.id)?.status),
      'revoked',
      'the old generation pending approval must be durably retired',
    )
    const rows = repository.transaction(tx => tx.approvals(subject))
    assert.equal(rows.some(row => row.status === 'pending'), false)

    const after = await space.dashboard(target, current)
    assert.equal(after.reviews.complete, true)
    assert.equal(after.reviews.pendingCount, 0)
    assert.equal(after.reviews.resolvedCount, 0)
    assert.deepEqual(after.reviews.pending, [])
    assert.equal(ctx.agents.get(link.sessionId), member.agent)
  })
})

test('A6 team rc31 none: dashboard reconciliation retires pending approvals for absent member sessions', async () => {
  await withTeam(async ({ space, leader, member, workspace, current }) => {
    const link = member.channel.binding
    const team = link.team
    const subject = permissionSubject(team, link.member)
    const repository = leader.signals.repository
    const permission = repository.transaction(tx => tx.get(subject))
    assert.ok(permission, 'member permission row expected')
    let serial = 0
    const approvals = createApprovals({
      repository,
      subject,
      team,
      ttlMs: 60_000,
      resolve: (_action, auth) => auth === AUTH_MEMBER
        ? Object.freeze({ id: link.member, ...link })
        : null,
      authorize: (caller, action, requester) =>
        caller.team === team && caller.role === 'member' &&
        action === 'request' && caller.member === requester,
      admission: member.access.permissions,
      preflight: () => Object.freeze({
        action: KEY,
        target: OP.target,
        payload: JSON.stringify(OP.payload),
        digest: 'a6-absent-digest',
        summary: 'a6 absent shell request',
      }),
      consume: () => false,
      clock: member.signals.clock,
      ids: { next: kind => `a6-absent-${kind}-${++serial}` },
    })
    const requested = approvals.request(AUTH_MEMBER, {
      ...OP,
      expectedRevision: permission.revision,
    })
    assert.ok(requested, 'pending approval expected')
    assert.equal(repository.transaction(tx => tx.approval(requested.id)?.status), 'pending')

    const { record, signals } = await space.read({ team, workspace }, current)
    // No live member session in this process: the old approval can never be
    // consumed and must be retired by the dashboard read path.
    const snapshot = readRequests(record, signals, new Map())
    assert.equal(snapshot.complete, true)
    assert.equal(snapshot.pendingCount, 0)
    assert.equal(snapshot.resolvedCount, 0)
    assert.deepEqual(snapshot.pending, [])
    assert.equal(repository.transaction(tx => tx.approval(requested.id)?.status), 'revoked')
    assert.equal(
      repository.transaction(tx => tx.approvals(subject).some(row => row.status === 'pending')),
      false,
    )
  })
})
