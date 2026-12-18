/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"none","owner":"R4.2首","variant":"revision","evidence":["test:pass"],"tests":[["v040-revision-1","cold start, CAS replacement, stale admission and ordered close before prepare","close admission and drain before replacement, enforce expected revision and stale handles"],["v040-revision-2","pending restart, applied reattachment, refused binding and archive remain closed","persist and re-verify inactive, applied and archived permission records across real reopens"],["v040-revision-3","newer gate fences stale memory; interrupted reservation and unsafe cleanup refuse admission","monotonic durable generations, close null proof, stale gate invalidation and fail-closed cleanup"],["v040-revision-4","reserved activation collisions and foreign owners fail closed without retiring leases","reject user data collisions and forged activation ownership without changing durable state"],["v040-revision-5","recovery rejects a same-revision value change hidden behind the close barrier","the durable value must remain identical across an asynchronous close even if its revision did not advance"],["v040-revision-6","recovery closes the owned activation before rejecting a forged lease","a malformed lease cannot orphan the gate's previously owned running generation"],["v040-revision-7","an opened gate rejects changed policy content even at the same revision","same revision with different effective rules invalidates tickets and refuses CAS without overwriting the stored value"],["v040-revision-8","a cold archive without a lease requires proof that the runtime is empty","report unknown for unowned activity and for missing exit evidence without retiring foreign processes"]]}]
*/
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { compilePolicy, type Context } from '@dsh-agent-team/policy'
import { openSession, type Session } from '../../../packages/execution/src/session.ts'
import {
  createPermissions,
  type CloseTarget,
  type PermissionRuntime,
  type RevocationResult,
} from '../../../packages/runtime/src/application/permissions.ts'
import { openStore, type Link } from '../../../packages/storage/src/index.ts'
import { newHome } from '../support/home.mjs'

const KEY = { source: 'native', owner: 'revision-test', name: 'read' } as const
type Active = Readonly<{ revision: number; generation: number; session: Session; context: Context }>
type Store = ReturnType<typeof openStore>
type Processes = { live: Set<Session> }

function contextFor(actor: Link, workspace: string, revision: number, generation: number): Context {
  const base = { product: 'team' as const, host: 'revision-test', session: actor.sessionId, generation, teamRoot: actor.team }
  const subject = actor.role === 'leader' ? { ...base, role: 'leader' as const } : { ...base, role: 'member' as const, member: actor.member }
  return { workspace, revision, subject }
}

function snapshotFor(context: Context, allow: boolean) {
  const compiled = compilePolicy({
    context,
    backend: 'landlock',
    capabilities: [{ key: KEY, service: 'files', executor: 'fs', effects: ['read'] }],
    tools: [{ key: KEY, hard: [{ source: 'deployment', rules: { read: { allow: ['.'], default: 'deny' } } }],
      template: { read: { allow: allow ? ['public'] : [], default: 'deny' } } }],
  })
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function createBridge(subject: string, actor: Link, workspace: string, processes: Processes = { live: new Set<Session>() }) {
  let active: Active | null = null
  let prepared: Active | null = null
  const steps: string[] = []
  const closeCalls: CloseTarget[] = []
  const failure = (reason: string) => ({ status: 'failed' as const, reason })
  const runtime: PermissionRuntime = {
    active: () => active?.generation ?? null,
    prepare: async (input) => {
      const allow = input.value.allow
      if (input.subject !== subject || active !== null || prepared !== null || processes.live.size > 0) {
        return failure('activation already present')
      }
      if (input.value.open !== true || typeof allow !== 'boolean') return failure('invalid permission value')
      try {
        const context = contextFor(actor, workspace, input.revision, input.generation)
        const session = openSession(context, snapshotFor(context, allow))
        processes.live.add(session)
        prepared = { revision: input.revision, generation: input.generation, session, context }
        steps.push(`prepared:${input.revision}:${input.generation}`)
        return { status: 'ok' as const }
      } catch (error) {
        return failure(error instanceof Error ? error.message : 'prepare failed')
      }
    },
    activate: (target) => {
      const match = active === null ? prepared : null
      if (match === null || target.subject !== subject || target.revision !== match.revision || target.generation !== match.generation) {
        return failure('prepared activation does not match')
      }
      active = match
      prepared = null
      steps.push(`active:${target.revision}:${target.generation}`)
      return { status: 'ok' }
    },
    close: async (target) => {
      closeCalls.push(target)
      if (target.subject !== subject) return failure('wrong subject')
      if (target.generation === null) {
        if (active !== null || prepared !== null || processes.live.size > 0) {
          return { status: 'unknown', reason: 'all previous activations are not proven stopped' }
        }
        steps.push('closed:none')
        return { status: 'ok' }
      }
      const match = active?.generation === target.generation ? active : prepared?.generation === target.generation ? prepared : null
      if (match === null) {
        if (active === null && prepared === null && processes.live.size === 0) return { status: 'ok' }
        return { status: 'unknown', reason: 'activation was not found while processes remain' }
      }
      if (match.revision !== target.revision) return failure('activation revision does not match')
      if (await match.session.close() !== 'stopped') return { status: 'unknown', reason: 'session closure was not confirmed' }
      processes.live.delete(match.session)
      if (active === match) active = null
      else prepared = null
      steps.push(`closed:${target.revision}:${target.generation}`)
      return { status: 'ok' }
    },
  }
  async function dispose(): Promise<void> {
    const items: Active[] = []
    if (active !== null) items.push(active)
    if (prepared !== null) items.push(prepared)
    active = null
    prepared = null
    for (const item of items) {
      await item.session.close().catch(() => undefined)
      processes.live.delete(item.session)
    }
  }
  return { runtime, steps, closeCalls, current: (): Active | null => active, dispose }
}

type Bridge = ReturnType<typeof createBridge>
function wrapRuntime(base: PermissionRuntime, override: Partial<PermissionRuntime>): PermissionRuntime {
  const active: PermissionRuntime['active'] = override.active ?? (() => base.active())
  const close: PermissionRuntime['close'] = override.close ?? (target => base.close(target))
  const prepare: PermissionRuntime['prepare'] = override.prepare ?? (input => base.prepare(input))
  const activate: PermissionRuntime['activate'] = override.activate ?? (target => base.activate(target))
  return { active, close, prepare, activate }
}
function activeOf(bridge: Bridge): Active {
  const active = bridge.current()
  if (active === null) assert.fail('expected an active session')
  return active
}
function expectApplied(result: RevocationResult) {
  if (result.status !== 'applied') assert.fail(`expected applied: ${JSON.stringify(result)}`)
  return result
}
function read(active: Active, callId: string) {
  const call = { context: active.context, key: KEY, service: 'files', callId, target: 'public/allowed.txt', deadline: Date.now() + 60_000 }
  return active.session.read(call)
}
function row(store: Store, subject: string) {
  return store.repository.transaction(tx => tx.get(subject))
}
function activationKey(subject: string): string {
  return `activation:${subject}`
}
function expectActivation(store: Store, subject: string, actor: Link, generation: number, policyRevision: number) {
  const current = row(store, activationKey(subject))
  if (current === null) assert.fail('expected a durable activation record')
  assert.equal(current.subject, activationKey(subject))
  assert.equal(current.revision, generation)
  assert.equal(current.appliedRevision, generation)
  assert.equal(current.pending, null)
  assert.deepEqual(current.value, {
    kind: 'permission-activation', subject, sessionId: actor.sessionId, instanceId: actor.instanceId,
    role: actor.role, team: actor.team, member: actor.member, policyRevision,
  })
}
async function setup() {
  const home = await newHome('revision-home'), workspace = await newHome('revision-space')
  await mkdir(join(workspace, 'public'))
  await writeFile(join(workspace, 'public', 'allowed.txt'), 'allowed\n')
  const store = openStore({ home, workspace, mode: 'initialize' }), subject = `resource-${randomUUID()}`
  const actor: Link = { sessionId: `session-${randomUUID()}`, instanceId: store.instanceId, role: 'member',
    team: workspace, member: `member-${randomUUID()}` }
  store.repository.transaction(tx => {
    tx.create(subject, { open: true, allow: true })
    tx.bind(actor)
  })
  return { home, workspace, store, subject, actor }
}

test('cold start, CAS replacement, stale admission and ordered close before prepare', async (t) => {
  const { store, workspace, subject, actor } = await setup()
  const bridge = createBridge(subject, actor, workspace)
  const permissions = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  t.after(async () => {
    await bridge.dispose()
    store.close()
  })
  assert.equal(bridge.runtime.active(), null)
  const first = expectApplied(await permissions.recover())
  assert.equal(first.revision, 1)
  assert.equal(first.generation, 1)
  expectActivation(store, subject, actor, first.generation, 1)
  const activeFirst = activeOf(bridge)
  assert.deepEqual(read(activeFirst, 'cold-read'), { ok: true, value: 'allowed\n' })
  const token1 = permissions.admit()
  assert.ok(token1)
  assert.equal(permissions.isCurrent(token1), true)
  assert.deepEqual(row(store, subject), { subject, revision: 1, appliedRevision: 1, value: { open: true, allow: true }, pending: null })
  const stale = await permissions.replace({ expectedRevision: 2, value: { open: true, allow: false }, intent: { reason: 'tighten' } })
  assert.equal(stale.status, 'refused')
  assert.equal(permissions.isCurrent(token1), true)
  const nextValue = { open: true, allow: false }
  const second = expectApplied(await permissions.replace({ expectedRevision: 1, value: nextValue, intent: { reason: 'tighten' } }))
  assert.equal(second.revision, 2)
  assert.equal(second.generation, 2)
  expectActivation(store, subject, actor, second.generation, 2)
  assert.equal(permissions.isCurrent(token1), false)
  const token2 = permissions.admit()
  assert.ok(token2)
  assert.equal(token2.revision, 2)
  assert.equal(permissions.isCurrent(token2), true)
  const activeSecond = activeOf(bridge)
  assert.deepEqual(read(activeFirst, 'after-replace'), { ok: false, reason: 'session closed' })
  assert.deepEqual(read(activeSecond, 'denied-read'), { ok: false, reason: 'read denied' })
  assert.deepEqual(row(store, subject), { subject, revision: 2, appliedRevision: 2, value: nextValue, pending: null })
  assert.deepEqual(bridge.steps, ['closed:none', 'prepared:1:1', 'active:1:1', 'closed:1:1', 'prepared:2:2', 'active:2:2'])
})

test('pending restart, applied reattachment, refused binding and archive remain closed', async (t) => {
  const { home, workspace, store, subject, actor } = await setup()
  const processes: Processes = { live: new Set<Session>() }
  const bridge = createBridge(subject, actor, workspace, processes)
  let currentStore = store
  let freshBridge: Bridge | null = null
  t.after(async () => {
    await bridge.dispose()
    if (freshBridge !== null) await freshBridge.dispose()
    currentStore.close()
  })
  const first = createPermissions({ repository: currentStore.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const opened = expectApplied(await first.recover())
  assert.equal(opened.generation, 1)
  expectActivation(currentStore, subject, actor, opened.generation, 1)
  const old = activeOf(bridge)
  currentStore.repository.transaction(tx => {
    const existing = tx.get(subject)
    if (existing === null) assert.fail('subject disappeared')
    tx.change(existing, { open: true, allow: false }, { reason: 'accepted-before-restart' })
  })
  const pending = row(currentStore, subject)
  assert.ok(pending !== null && pending.revision === 2 && pending.appliedRevision === 1 && pending.pending !== null)
  const identity = currentStore.instanceId
  currentStore.close()
  currentStore = openStore({ home, workspace, mode: 'resume', expectedInstanceId: identity })
  const resumed = createPermissions({ repository: currentStore.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const appliedPending = expectApplied(await resumed.recover())
  assert.equal(appliedPending.revision, 2)
  assert.ok(appliedPending.generation > opened.generation)
  assert.deepEqual(read(old, 'old-during-restart'), { ok: false, reason: 'session closed' })
  assert.deepEqual(row(currentStore, subject), { subject, revision: 2, appliedRevision: 2, value: { open: true, allow: false }, pending: null })
  expectActivation(currentStore, subject, actor, appliedPending.generation, 2)
  assert.ok(bridge.steps.indexOf(`closed:1:${opened.generation}`) < bridge.steps.indexOf(`prepared:2:${appliedPending.generation}`))
  currentStore.close()
  currentStore = openStore({ home, workspace, mode: 'resume', expectedInstanceId: identity })
  const reattachGate = createPermissions({ repository: currentStore.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const reattached = expectApplied(await reattachGate.recover())
  assert.equal(reattached.revision, 2)
  assert.ok(reattached.generation >= appliedPending.generation)
  expectActivation(currentStore, subject, actor, reattached.generation, 2)
  const settledGeneration = reattached.generation
  freshBridge = createBridge(subject, actor, workspace, processes)
  const freshGate = createPermissions({ repository: currentStore.repository, runtime: freshBridge.runtime, subject, team: actor.team, actor })
  assert.equal(freshBridge.runtime.active(), null)
  const activationBefore = row(currentStore, activationKey(subject))
  const unproven = await freshGate.recover()
  if (unproven.status !== 'paused') assert.fail('unproven process death must pause recovery')
  assert.equal(unproven.unknown, true)
  assert.equal(freshGate.admit(), null)
  assert.ok(freshBridge.closeCalls.some(target => target.generation === null))
  assert.deepEqual(row(currentStore, activationKey(subject)), activationBefore)
  assert.equal(freshBridge.steps.some(step => step.startsWith('prepared:')), false)
  assert.equal(activeOf(bridge).generation, settledGeneration)
  await bridge.dispose()
  const taken = expectApplied(await freshGate.recover())
  assert.equal(taken.revision, 2)
  assert.ok(taken.generation > settledGeneration)
  assert.deepEqual(freshBridge.steps, ['closed:none', `prepared:2:${taken.generation}`, `active:2:${taken.generation}`])
  expectActivation(currentStore, subject, actor, taken.generation, 2)
  const closeCount = freshBridge.closeCalls.length
  const intruder = createPermissions({ repository: currentStore.repository, runtime: freshBridge.runtime, subject, team: actor.team,
    actor: { ...actor, sessionId: `session-${randomUUID()}` } })
  const refused = await intruder.recover()
  assert.equal(refused.status, 'paused')
  assert.equal(intruder.admit(), null)
  assert.equal(freshBridge.runtime.active(), taken.generation)
  assert.equal(freshBridge.closeCalls.length, closeCount)
  const stale = await reattachGate.revoke({ expectedRevision: 2, value: { open: false }, intent: { reason: 'stale' } })
  assert.notEqual(stale.status, 'applied')
  assert.equal(reattachGate.admit(), null)
  assert.equal(freshBridge.runtime.active(), taken.generation)
  assert.equal(row(currentStore, subject)?.revision, 2)
  const archived = await freshGate.revoke({ expectedRevision: 2, value: { open: false, allow: false }, intent: { reason: 'archive' } })
  if (archived.status !== 'paused') assert.fail('archive must remain closed')
  assert.ok(archived.accepted && archived.revision === 3 && archived.generation === null)
  assert.equal(freshBridge.current(), null)
  assert.equal(freshGate.admit(), null)
  const archivedRow = row(currentStore, subject)
  assert.ok(archivedRow !== null && archivedRow.revision === 3 && archivedRow.appliedRevision === 3 && archivedRow.pending === null && archivedRow.value.open === false)
  expectActivation(currentStore, subject, actor, taken.generation, 2)
  const beforeRecover = freshBridge.steps.length
  assert.equal((await freshGate.recover()).status, 'paused')
  assert.equal(freshBridge.current(), null)
  assert.equal(freshBridge.steps.slice(beforeRecover).some(step => step.startsWith('prepared:')), false)
})

test('newer gate fences stale memory; interrupted reservation and unsafe cleanup refuse admission', async (t) => {
  const { store, workspace, subject, actor } = await setup()
  const bridge = createBridge(subject, actor, workspace)
  t.after(async () => {
    await bridge.dispose()
    store.close()
  })
  const gateA = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const first = expectApplied(await gateA.recover())
  const tokenA = gateA.admit()
  assert.ok(tokenA)
  let failRevision = 0
  const controlled = wrapRuntime(bridge.runtime, {
    prepare: input => input.revision === failRevision
      ? Promise.resolve({ status: 'unknown' as const, reason: 'injected preparation interruption' })
      : bridge.runtime.prepare(input),
  })
  const gateB = createPermissions({ repository: store.repository, runtime: controlled, subject, team: actor.team, actor })
  expectApplied(await gateB.recover())
  const second = expectApplied(await gateB.replace({ expectedRevision: 1, value: { open: true, allow: false }, intent: { reason: 'newer gate' } }))
  assert.ok(second.generation > first.generation)
  assert.equal(gateA.admit(), null)
  assert.equal(store.repository.transaction(tx => gateA.admitIn(tx)), null)
  assert.equal(gateA.isCurrent(tokenA), false)
  const tokenB = gateB.admit()
  assert.ok(tokenB)
  assert.equal(gateB.isCurrent(tokenB), true)
  failRevision = 3
  const interrupted = await gateB.replace({ expectedRevision: 2, value: { open: true, allow: true }, intent: { reason: 'interrupt after reservation' } })
  assert.equal(interrupted.status, 'paused')
  assert.equal(gateB.admit(), null)
  const pending = row(store, subject)
  assert.ok(pending !== null && pending.revision === 3 && pending.appliedRevision === 2 && pending.pending !== null)
  const reserved = row(store, activationKey(subject))
  if (reserved === null) assert.fail('expected reserved activation generation')
  assert.equal(reserved.value.policyRevision, 3)
  assert.equal(reserved.revision, second.generation + 1)
  const reservedGeneration = reserved.revision
  const gateC = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const callsBefore = bridge.closeCalls.length
  const stepsBefore = bridge.steps.length
  const recovered = expectApplied(await gateC.recover())
  assert.equal(recovered.revision, 3)
  assert.ok(recovered.generation > reservedGeneration)
  assert.ok(bridge.closeCalls.slice(callsBefore).some(target => target.generation === null))
  const recoverySteps = bridge.steps.slice(stepsBefore)
  assert.ok(recoverySteps.indexOf('closed:none') < recoverySteps.indexOf(`prepared:3:${recovered.generation}`))
  expectActivation(store, subject, actor, recovered.generation, 3)
  const deathCloses: Array<number | null> = []
  const deathRuntime = wrapRuntime(bridge.runtime, {
    active: () => null,
    close: target => {
      deathCloses.push(target.generation)
      return target.generation === null
        ? Promise.resolve({ status: 'unknown' as const, reason: 'previous process death was not proven' })
        : bridge.runtime.close(target)
    },
  })
  const gateD = createPermissions({ repository: store.repository, runtime: deathRuntime, subject, team: actor.team, actor })
  const activationBeforeDeath = row(store, activationKey(subject))
  const unknownDeath = await gateD.recover()
  if (unknownDeath.status !== 'paused') assert.fail('unknown process death must pause recovery')
  assert.equal(unknownDeath.unknown, true)
  assert.ok(unknownDeath.reason.length > 0 && unknownDeath.reason.length <= 1024)
  assert.ok(deathCloses.length > 0 && deathCloses.every(generation => generation === null))
  assert.equal(gateD.admit(), null)
  assert.equal(bridge.runtime.active(), recovered.generation)
  assert.deepEqual(row(store, activationKey(subject)), activationBeforeDeath)
  store.repository.transaction(tx => {
    const current = tx.get(subject)
    if (current === null) assert.fail('subject disappeared')
    tx.change(current, { open: true, allow: false }, { reason: 'pending-close-failure' })
  })
  const activeBefore = bridge.runtime.active()
  const failedCloses: Array<number | null> = []
  const failedRuntime = wrapRuntime(bridge.runtime, {
    close: target => {
      failedCloses.push(target.generation)
      return target.generation !== null && target.generation === activeBefore
        ? Promise.resolve({ status: 'failed' as const, reason: 'activation is still present' })
        : bridge.runtime.close(target)
    },
  })
  const gateE = createPermissions({ repository: store.repository, runtime: failedRuntime, subject, team: actor.team, actor })
  const stableSteps = bridge.steps.length
  const definite = await gateE.recover()
  if (definite.status !== 'paused') assert.fail('definite close failure must pause recovery')
  assert.ok(definite.reason.length > 0 && definite.reason.length <= 1024)
  assert.equal(gateE.admit(), null)
  assert.ok(failedCloses.includes(activeBefore))
  assert.equal(bridge.runtime.active(), activeBefore)
  assert.equal(bridge.steps.length, stableSteps)
  assert.equal(row(store, subject)?.revision, 4)
})

test('reserved activation collisions and foreign owners fail closed without retiring leases', async (t) => {
  {
    const { store, workspace, subject, actor } = await setup()
    const bridge = createBridge(subject, actor, workspace)
    t.after(async () => {
      await bridge.dispose()
      store.close()
    })
    const key = activationKey(subject)
    store.repository.transaction(tx => {
      tx.create(key, { open: true, note: 'unrelated user data' })
    })
    const original = row(store, key)
    const gate = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
    const result = await gate.recover()
    assert.equal(result.status, 'paused')
    assert.equal(gate.admit(), null)
    assert.deepEqual(row(store, key), original)
    assert.equal(bridge.steps.some(step => step.startsWith('prepared:') || step.startsWith('active:')), false)
  }
  {
    const { store, workspace, subject, actor } = await setup()
    const bridge = createBridge(subject, actor, workspace)
    t.after(async () => {
      await bridge.dispose()
      store.close()
    })
    const gate = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
    const opened = expectApplied(await gate.recover())
    const key = activationKey(subject)
    const genuine = row(store, key)
    if (genuine === null) assert.fail('expected durable activation record')
    store.repository.transaction(tx => {
      tx.change(genuine, { ...genuine.value, member: `${actor.member}-foreign` }, null)
    })
    const forged = row(store, key)
    const steps = bridge.steps.length
    const calls = bridge.closeCalls.length
    const intruder = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
    const refused = await intruder.recover()
    assert.equal(refused.status, 'paused')
    assert.equal(intruder.admit(), null)
    assert.equal(bridge.runtime.active(), opened.generation)
    assert.equal(bridge.steps.length, steps)
    assert.equal(bridge.closeCalls.length, calls)
    assert.deepEqual(row(store, key), forged)
  }
})

test('recovery rejects a same-revision value change hidden behind the close barrier', async (t) => {
  const { store, workspace, subject, actor } = await setup()
  const processes: Processes = { live: new Set<Session>() }
  const bridge = createBridge(subject, actor, workspace, processes)
  t.after(async () => {
    await bridge.dispose()
    store.close()
  })
  let replaced = false
  const runtime = wrapRuntime(bridge.runtime, {
    close: async (target) => {
      if (!replaced && target.generation === null) {
        replaced = true
        const update = store.db.prepare(
          'UPDATE subjects SET value_json = ? WHERE subject = ? AND revision = 1 AND applied_revision = 1 AND pending_intent_json IS NULL',
        ).run(JSON.stringify({ allow: false, open: true }), subject)
        assert.equal(Number(update.changes), 1)
      }
      return bridge.runtime.close(target)
    },
  })
  const gate = createPermissions({ repository: store.repository, runtime, subject, team: actor.team, actor })
  const result = await gate.recover()
  assert.equal(replaced, true)
  assert.equal(result.status, 'paused')
  assert.equal(gate.admit(), null)
  assert.equal(bridge.runtime.active(), null)
  assert.equal(bridge.current(), null)
  assert.equal(processes.live.size, 0)
  assert.equal(bridge.steps.some(step => step.startsWith('active:')), false)
  assert.deepEqual(row(store, subject), { subject, revision: 1, appliedRevision: 1, value: { open: true, allow: false }, pending: null })
})

test('recovery closes the owned activation before rejecting a forged lease', async (t) => {
  const { store, workspace, subject, actor } = await setup()
  const processes: Processes = { live: new Set<Session>() }
  const bridge = createBridge(subject, actor, workspace, processes)
  t.after(async () => {
    await bridge.dispose()
    store.close()
  })
  const gate = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
  const opened = expectApplied(await gate.recover())
  const key = activationKey(subject)
  const genuine = row(store, key)
  if (genuine === null) assert.fail('expected durable activation record')
  store.repository.transaction(tx => {
    tx.change(genuine, { ...genuine.value, member: `${actor.member}-forged` }, null)
  })
  const forged = row(store, key)
  if (forged === null) assert.fail('expected forged activation record')
  assert.equal(forged.revision, genuine.revision + 1)
  assert.notDeepEqual(forged.value, genuine.value)
  const closeCount = bridge.closeCalls.length
  const result = await gate.recover()
  assert.equal(result.status, 'paused')
  assert.equal(gate.admit(), null)
  assert.equal(bridge.runtime.active(), null)
  assert.equal(bridge.current(), null)
  assert.equal(processes.live.size, 0)
  assert.ok(bridge.closeCalls.slice(closeCount).some(target =>
    target.subject === subject && target.revision === opened.revision && target.generation === opened.generation))
  assert.ok(bridge.steps.includes(`closed:${opened.revision}:${opened.generation}`))
  assert.deepEqual(row(store, key), forged)
})

test('an opened gate rejects changed policy content even at the same revision', async (t) => {
  for (const probe of ['ticket', 'admit', 'replace'] as const) {
    const { store, workspace, subject, actor } = await setup()
    const bridge = createBridge(subject, actor, workspace)
    t.after(async () => {
      await bridge.dispose()
      store.close()
    })
    const gate = createPermissions({ repository: store.repository, runtime: bridge.runtime, subject, team: actor.team, actor })
    expectApplied(await gate.recover())
    const token = gate.admit()
    assert.ok(token)
    assert.equal(gate.isCurrent(token), true)
    const changed = { allow: false, open: true }
    const update = store.db.prepare(
      'UPDATE subjects SET value_json = ? WHERE subject = ? AND revision = 1 AND applied_revision = 1 AND pending_intent_json IS NULL',
    ).run(JSON.stringify(changed), subject)
    assert.equal(update.changes, 1)
    if (probe === 'ticket') assert.equal(gate.isCurrent(token), false)
    if (probe === 'replace') {
      const attempt = await gate.replace({ expectedRevision: 1, value: { open: true, allow: true }, intent: { reason: 'restore' } })
      assert.equal(attempt.status, 'paused')
      assert.equal(bridge.runtime.active(), null)
    }
    assert.equal(gate.admit(), null)
    assert.equal(gate.isCurrent(token), false)
    assert.deepEqual(row(store, subject)?.value, changed)
  }
})

test('a cold archive without a lease requires proof that the runtime is empty', async (t) => {
  const { store, workspace, subject, actor } = await setup()
  const bridge = createBridge(subject, actor, workspace)
  t.after(async () => {
    await bridge.dispose()
    store.close()
  })
  store.repository.transaction(tx => {
    const initial = tx.get(subject)
    assert.ok(initial)
    tx.change(initial, { open: false, allow: false }, null)
  })
  for (const mode of ['foreign', 'uncertain', 'empty'] as const) {
    const cleanup: Array<number | null> = []
    const runtime = wrapRuntime(bridge.runtime, {
      active: () => mode === 'foreign' ? 42 : null,
      close: async ({ generation }) => {
        cleanup.push(generation)
        return mode === 'uncertain' ? { status: 'unknown', reason: 'no exit proof' } : { status: 'ok' }
      },
    })
    const gate = createPermissions({ repository: store.repository, runtime, subject, team: actor.team, actor })
    const result = await gate.recover()
    assert.equal(result.status, 'paused')
    if (result.status !== 'paused') assert.fail('archived authority must not start')
    assert.equal(result.unknown, mode !== 'empty', mode)
    assert.deepEqual(cleanup, mode === 'foreign' ? [] : [null])
    assert.equal(gate.admit(), null)
    assert.equal(row(store, activationKey(subject)), null)
  }
})
