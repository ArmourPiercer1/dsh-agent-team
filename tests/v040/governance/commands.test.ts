/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"none","owner":"R4.2","variant":"commands","evidence":["test:pass"],"tests":[["v040-commands-persist","leader override persists through reopen and is decided on recovery","Stores the complete override record in SQLite, reopens the store, applies overrides and decides real read targets."],["v040-commands-unneeded-envelope","irrelevant leader envelopes are not evaluated on user changes or narrowing","Checks that only a leader expansion requires a readable envelope and a malformed descriptor never executes"],["v040-commands-stale-gate","stale leader gate is refused after a newer gate replaces the record","A superseded leader admission cannot mutate the newer durable revision."],["v040-commands-unauthorized","unauthorized actors are refused before any durable change","Unknown credentials are refused without writing storage."],["v040-commands-invalid-input","malformed inputs fail closed without invoking getters or changing storage","Rejects prototype spoofing, accessors, extras, bad revisions, bad keys, bad rules and unsupported actions."],["v040-commands-records","durable override records reject duplicates, fake entries and malformed shapes","applyOverrides validates exact record shape, unique tool keys, non-empty instances and valid values."],["v040-commands-envelope","leader changes stay inside the envelope while a user may exceed it within hard","Leader expansion is accepted inside the envelope and denied outside it; a user expansion outside the leader envelope is accepted inside hard."],["v040-commands-hard","a user cannot exceed a hard ceiling","A hard expansion ceiling still refuses a user actor even when compilation alone would allow the instance."],["v040-commands-inherit","explicit deny persists as an override and null removes it back to inheritance","Explicit deny is stored and effective; null deletes the action, collapses the empty tool entry and restores the template."],["v040-commands-archive","self archive remains closed and is never reopened by a change","An archived permission row stays closed and is rejected by applyOverrides."],["v040-commands-concurrent","two concurrent changes from the same revision admit only one","Competing calls produce one applied result and one durable override."],["v040-commands-cas","a stale expected revision is refused without overwriting durable state","A revision conflict leaves the newer stored override untouched."],["v040-commands-tool-key","the complete tool key isolates tools that share a name","An override for one owner does not change a same-named tool from another owner."],["v040-commands-shrink","a wider inherited baseline can be narrowed without ceilings","A reduction from an over-broad template succeeds with unavailable ceilings."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { compilePolicy, decide, type Capability, type Context, type PolicyInput, type Rules, type Snapshot, type ToolKey } from '@dsh-agent-team/policy'
import { createPermissions, type PermissionRuntime, type RevocationResult } from '../../../packages/runtime/src/application/permissions.ts'
import { applyOverrides, createMutationService } from '../../../packages/runtime/governance/permission-mutation.ts'
import { openStore, type Link } from '../../../packages/storage/src/index.ts'
import { newHome } from '../support/home.mjs'

const WS = '/workspace'
const KEY: ToolKey = { source: 'dsh-native', owner: 'files', name: 'read' }
const OTHER: ToolKey = { source: 'dsh-native', owner: 'other', name: 'read' }
const ALLOW_WS: Rules = { read: { allow: [WS] } }
type Limits = { hard: Rules | null; envelope: Rules | null }
type PreparedPolicy = Readonly<{ generation: number; revision: number; snapshot: Snapshot }>

function basePolicy(actor: Link, opts: { template?: Rules; keys?: readonly ToolKey[] } = {}): PolicyInput {
  const subject: Context['subject'] = {
    product: 'team', host: 'commands', session: actor.sessionId, generation: 1, teamRoot: actor.team, role: 'leader',
  }
  const keys = opts.keys ?? [KEY]
  const capabilities: Capability[] = keys.map((key): Capability => ({ key, service: 'files', executor: 'fs', effects: ['read'] as const }))
  const template: Rules = opts.template ?? { read: { allow: [`${WS}/public`] } }
  const tools: PolicyInput['tools'] = keys.map(key => ({ key, hard: [{ source: 'deployment', rules: ALLOW_WS }], template }))
  return { context: { workspace: WS, revision: 1, subject }, backend: 'landlock', capabilities, tools }
}

function runtime(): PermissionRuntime {
  let current: number | null = null
  let prepared: number | null = null
  return {
    active: () => current,
    prepare: async input => {
      if (input.value['open'] !== true) return { status: 'failed', reason: 'closed' }
      prepared = input.generation
      return { status: 'ok' }
    },
    activate: target => {
      if (prepared !== target.generation) return { status: 'failed', reason: 'not prepared' }
      current = target.generation
      prepared = null
      return { status: 'ok' }
    },
    close: async target => {
      if (target.generation === null) {
        current = null
        prepared = null
      } else if (current === target.generation) current = null
      else if (prepared === target.generation) prepared = null
      return { status: 'ok' }
    },
  }
}

async function world() {
  const home = await newHome('commands-home')
  const workspace = await newHome('commands-workspace')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const subject = `permissions-${randomUUID()}`
  const actor: Link = { sessionId: `session-${randomUUID()}`, instanceId: store.instanceId, role: 'leader', team: workspace, member: `member-${randomUUID()}` }
  store.repository.transaction(tx => {
    tx.create(subject, { open: true })
    tx.bind(actor)
  })
  const bridge = runtime()
  const permissions = createPermissions({ repository: store.repository, runtime: bridge, subject, team: actor.team, actor })
  assert.equal((await permissions.recover()).status, 'applied')
  return { home, workspace, subject, actor, store, bridge, permissions }
}
type World = Awaited<ReturnType<typeof world>>

function makeService(w: World, opts: { permissions?: World['permissions']; base?: PolicyInput; limits?: (actor: 'leader' | 'user', key: ToolKey) => Limits } = {}) {
  const base = opts.base ?? basePolicy(w.actor)
  const limits = opts.limits ?? (() => ({ hard: ALLOW_WS, envelope: ALLOW_WS }))
  return createMutationService({
    permissions: opts.permissions ?? w.permissions,
    repository: w.store.repository,
    subject: w.subject,
    resolve: auth => auth === 'leader' ? 'leader' : auth === 'user' ? 'user' : null,
    policy: () => base,
    envelope: limits,
  })
}

function applied(result: RevocationResult) {
  if (result.status !== 'applied') assert.fail(`expected applied: ${JSON.stringify(result)}`)
  return result
}
function stored(w: World): unknown {
  return w.store.repository.transaction(tx => tx.get(w.subject)?.value ?? null)
}
function revision(w: World): number | undefined {
  return w.store.repository.transaction(tx => tx.get(w.subject)?.revision)
}

test('leader override persists through reopen and is decided on recovery', async () => {
  const w = await world()
  const expected = { open: true, overrides: [{ key: KEY, instance: { read: { allow: [`${WS}/team/docs`] } } }] }
  const result = applied(await makeService(w).change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/docs`] } }))
  assert.equal(result.revision, 2)
  assert.deepEqual(stored(w), expected)
  const base = basePolicy(w.actor), identity = w.store.instanceId
  w.store.close()
  const reopened = openStore({ home: w.home, workspace: w.workspace, mode: 'resume', expectedInstanceId: identity })
  const value = reopened.repository.transaction(tx => tx.get(w.subject)?.value)
  assert.deepEqual(value, expected)
  const compiled = compilePolicy(applyOverrides(base, value))
  if (!compiled.ok) assert.fail(compiled.reason)
  const operation = (target: string) => ({ context: compiled.value.context, key: KEY, effects: [{ effect: 'read' as const, target }] })
  assert.equal(decide(compiled.value, operation(`${WS}/team/docs/a`)).verdict, 'allow')
  assert.equal(decide(compiled.value, operation(`${WS}/public/a`)).verdict, 'deny')

  let preparedPolicy: PreparedPolicy | null = null
  let activePolicy: PreparedPolicy | null = null
  const recoveredRuntime: PermissionRuntime = {
    active: () => activePolicy?.generation ?? null,
    prepare: async input => {
      preparedPolicy = null
      if (input.subject !== w.subject) {
        return { status: 'failed', reason: 'prepared subject does not match the recovered permission gate' }
      }
      try {
        const prepared = compilePolicy(applyOverrides(base, input.value))
        if (!prepared.ok) return { status: 'failed', reason: prepared.reason }
        preparedPolicy = { generation: input.generation, revision: input.revision, snapshot: prepared.value }
        return { status: 'ok' }
      } catch (error) {
        return {
          status: 'failed',
          reason: error instanceof Error && error.message.length > 0 ? error.message : 'invalid persisted permission policy',
        }
      }
    },
    activate: target => {
      if (target.subject !== w.subject) {
        return { status: 'failed', reason: 'activation subject does not match the recovered permission gate' }
      }
      if (preparedPolicy === null || preparedPolicy.generation !== target.generation || preparedPolicy.revision !== target.revision) {
        return { status: 'failed', reason: 'recovered policy was not prepared for this activation generation and revision' }
      }
      activePolicy = preparedPolicy
      preparedPolicy = null
      return { status: 'ok' }
    },
    close: async target => {
      if (target.subject !== w.subject) {
        return { status: 'failed', reason: 'close subject does not match the recovered permission gate' }
      }
      if (target.generation === null) {
        activePolicy = null
        preparedPolicy = null
      } else if (activePolicy?.generation === target.generation) {
        activePolicy = null
      } else if (preparedPolicy?.generation === target.generation) {
        preparedPolicy = null
      }
      return { status: 'ok' }
    },
  }
  const recoveredPermissions = createPermissions({
    repository: reopened.repository,
    runtime: recoveredRuntime,
    subject: w.subject,
    team: w.actor.team,
    actor: w.actor,
  })
  assert.equal(recoveredPermissions.admit(), null)
  const recovery = applied(await recoveredPermissions.recover())
  assert.equal(recovery.revision, 2)
  assert.deepEqual(reopened.repository.transaction(tx => tx.get(w.subject)?.value), expected)
  const currentPolicy = (): PreparedPolicy | null => activePolicy
  const recoveredPolicy = currentPolicy()
  assert.ok(recoveredPolicy)
  assert.equal(recoveredPolicy.generation, recovery.generation)
  assert.equal(recoveredPolicy.revision, recovery.revision)
  const admission = recoveredPermissions.admit()
  assert.ok(admission)
  assert.equal(admission.subject, w.subject)
  assert.equal(admission.revision, recovery.revision)
  assert.equal(admission.generation, recovery.generation)
  assert.equal(recoveredPermissions.isCurrent(admission), true)
  const recoveredOperation = (target: string) => ({
    context: recoveredPolicy.snapshot.context,
    key: KEY,
    effects: [{ effect: 'read' as const, target }],
  })
  assert.equal(decide(recoveredPolicy.snapshot, recoveredOperation(`${WS}/team/docs/a`)).verdict, 'allow')
  assert.equal(decide(recoveredPolicy.snapshot, recoveredOperation(`${WS}/public/a`)).verdict, 'deny')
  assert.equal(recoveredPermissions.isCurrent(admission), true)
  reopened.close()
})

test('irrelevant leader envelopes are not evaluated on user changes or narrowing', async () => {
  const w = await world()
  let reads = 0
  try {
    const svc = makeService(w, { limits: () => ({
      hard: ALLOW_WS,
      get envelope(): Rules { reads++; throw new Error('leader expansion only') },
    }) })
    applied(await svc.change('user', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [WS] } }))
    applied(await svc.change('leader', { expectedRevision: 2, key: KEY, action: 'read', value: { allow: [`${WS}/team`] } }))
    const refused = await svc.change('leader', { expectedRevision: 3, key: KEY, action: 'read', value: { allow: [WS] } })
    assert.equal(refused.status, 'refused')
    assert.equal(revision(w), 3)
    assert.equal(reads, 0)
  } finally { w.store.close() }
})

test('stale leader gate is refused after a newer gate replaces the record', async () => {
  const w = await world()
  const old = makeService(w)
  const newer = createPermissions({ repository: w.store.repository, runtime: w.bridge, subject: w.subject, team: w.actor.team, actor: w.actor })
  applied(await newer.recover())
  applied(await newer.replace({ expectedRevision: 1, value: { open: true, overrides: [] }, intent: { reason: 'newer-gate' } }))
  const before = stored(w)
  const result = await old.change('leader', { expectedRevision: 2, key: KEY, action: 'read', value: null })
  assert.equal(result.status, 'refused')
  assert.deepEqual(stored(w), before)
  assert.equal(revision(w), 2)
  w.store.close()
})

test('unauthorized actors are refused before any durable change', async () => {
  const w = await world()
  const svc = makeService(w), before = stored(w)
  for (const auth of ['intruder', null, { role: 'leader' }, 'admin']) {
    assert.equal((await svc.change(auth, { expectedRevision: 1, key: KEY, action: 'read', value: null })).status, 'refused')
  }
  assert.deepEqual(stored(w), before)
  assert.equal(revision(w), 1)
  w.store.close()
})

test('malformed inputs fail closed without invoking getters or changing storage', async () => {
  const w = await world()
  const svc = makeService(w)
  let touched = false
  const accessor: Record<string, unknown> = { expectedRevision: 1, key: KEY, action: 'read' }
  Object.defineProperty(accessor, 'value', { enumerable: true, get() { touched = true; return null } })
  const spoof = Object.create({ expectedRevision: 1, key: KEY, action: 'read', value: null })
  const bad: unknown[] = [
    spoof, accessor, { expectedRevision: 1, key: KEY, action: 'read', value: null, extra: true },
    { expectedRevision: 0, key: KEY, action: 'read', value: null },
    { expectedRevision: 1, key: { ...KEY, extra: 'x' }, action: 'read', value: null },
    { expectedRevision: 1, key: KEY, action: 'delete', value: null },
    { expectedRevision: 1, key: KEY, action: 'read', value: { allow: '/workspace' } },
    { expectedRevision: 1, key: KEY, action: 'write', value: { allow: [`${WS}/x`] } },
  ]
  for (const input of bad) assert.equal((await svc.change('leader', input)).status, 'refused')
  assert.equal(touched, false)
  assert.deepEqual(stored(w), { open: true })
  assert.equal(revision(w), 1)
  w.store.close()
})

test('durable override records reject duplicates, fake entries and malformed shapes', () => {
  const actor: Link = { sessionId: 'session-records', instanceId: randomUUID(), role: 'leader', team: WS, member: 'member' }
  const base = basePolicy(actor)
  const entry = { key: KEY, instance: { read: { allow: [`${WS}/public`] } } }
  assert.equal(compilePolicy(applyOverrides(base, { open: true, overrides: [entry] })).ok, true)
  let touched = false
  const accessor: Record<string, unknown> = { open: true }
  Object.defineProperty(accessor, 'overrides', { enumerable: true, get() { touched = true; return [] } })
  const bad: unknown[] = [
    { open: false }, { open: true, allow: true }, { open: true, overrides: [entry, entry] },
    { open: true, overrides: [{ ...entry, extra: true }] },
    { open: true, overrides: [{ key: { ...KEY, owner: 'missing' }, instance: entry.instance }] },
    { open: true, overrides: [{ key: KEY, instance: {} }] },
    { open: true, overrides: [{ key: KEY, instance: { read: null } }] }, accessor,
  ]
  for (const value of bad) assert.throws(() => applyOverrides(base, value))
  assert.equal(touched, false)
})

test('leader changes stay inside the envelope while a user may exceed it within hard', async () => {
  const w = await world()
  const limits = () => ({ hard: { read: { allow: [WS] } }, envelope: { read: { allow: [`${WS}/team`] } } })
  const svc = makeService(w, { limits })
  applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/docs`] } }))
  assert.equal((await svc.change('leader', { expectedRevision: 2, key: KEY, action: 'read', value: { allow: [`${WS}/other`] } })).status, 'refused')
  assert.equal(revision(w), 2)
  applied(await svc.change('user', { expectedRevision: 2, key: KEY, action: 'read', value: { allow: [`${WS}/other`] } }))
  assert.equal(revision(w), 3)
  assert.deepEqual(stored(w), { open: true, overrides: [{ key: KEY, instance: { read: { allow: [`${WS}/other`] } } }] })
  w.store.close()
})

test('a user cannot exceed a hard ceiling', async () => {
  const w = await world()
  const svc = makeService(w, { limits: () => ({ hard: { read: { allow: [`${WS}/docs`] } }, envelope: null }) })
  const before = stored(w)
  const result = await svc.change('user', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/other`] } })
  assert.equal(result.status, 'refused')
  assert.deepEqual(stored(w), before)
  assert.equal(revision(w), 1)

  const absentHard = makeService(w, { limits: () => ({ hard: null, envelope: ALLOW_WS }) })
  for (const actor of ['leader', 'user'] as const) {
    const widening = await absentHard.change(actor, {
      expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/other`] },
    })
    assert.equal(widening.status, 'refused')
    assert.equal(widening.status === 'refused' && /hard ceiling/i.test(widening.reason), true)
    assert.deepEqual(stored(w), before)
    assert.equal(revision(w), 1)
  }
  w.store.close()
})

test('explicit deny persists as an override and null removes it back to inheritance', async () => {
  const w = await world()
  const base = basePolicy(w.actor), svc = makeService(w, { base })
  applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { deny: [`${WS}/public`] } }))
  assert.deepEqual(stored(w), { open: true, overrides: [{ key: KEY, instance: { read: { deny: [`${WS}/public`] } } }] })
  const denied = compilePolicy(applyOverrides(base, stored(w)))
  if (!denied.ok) assert.fail(denied.reason)
  assert.equal(decide(denied.value, { context: denied.value.context, key: KEY, effects: [{ effect: 'read', target: `${WS}/public/a` }] }).verdict, 'deny')
  applied(await svc.change('leader', { expectedRevision: 2, key: KEY, action: 'read', value: null }))
  assert.deepEqual(stored(w), { open: true, overrides: [] })
  const inherited = compilePolicy(applyOverrides(base, stored(w)))
  if (!inherited.ok) assert.fail(inherited.reason)
  assert.equal(decide(inherited.value, { context: inherited.value.context, key: KEY, effects: [{ effect: 'read', target: `${WS}/public/a` }] }).verdict, 'allow')
  w.store.close()
})

test('self archive remains closed and is never reopened by a change', async () => {
  const w = await world()
  const svc = makeService(w)
  applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/docs`] } }))
  assert.equal((await w.permissions.replace({ expectedRevision: 2, value: { open: false }, intent: { reason: 'self-archive' } })).status, 'paused')
  const archived = stored(w)
  assert.deepEqual(archived, { open: false })
  assert.equal(revision(w), 3)
  assert.equal((await svc.change('leader', { expectedRevision: 3, key: KEY, action: 'read', value: null })).status, 'refused')
  assert.deepEqual(stored(w), archived)
  assert.throws(() => applyOverrides(basePolicy(w.actor), archived))
  w.store.close()
})

test('two concurrent changes from the same revision admit only one', async () => {
  const w = await world()
  const svc = makeService(w)
  const results = await Promise.all([
    svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/a`] } }),
    svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/b`] } }),
  ])
  assert.equal(results.filter(result => result.status === 'applied').length, 1)
  const value = stored(w) as { overrides: Array<{ instance: { read?: { allow?: string[] } } }> }
  const allow = value.overrides[0]?.instance.read?.allow?.[0]
  assert.ok(allow === `${WS}/team/a` || allow === `${WS}/team/b`)
  assert.equal(revision(w), 2)
  w.store.close()
})

test('a stale expected revision is refused without overwriting durable state', async () => {
  const w = await world()
  const svc = makeService(w)
  applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/a`] } }))
  const before = stored(w)
  const stale = await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/other`] } })
  assert.equal(stale.status, 'refused')
  assert.deepEqual(stored(w), before)
  assert.equal(revision(w), 2)
  w.store.close()
})

test('the complete tool key isolates tools that share a name', async () => {
  const w = await world()
  const base = basePolicy(w.actor, { keys: [KEY, OTHER] }), svc = makeService(w, { base })
  applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { deny: [`${WS}/public`] } }))
  assert.deepEqual(stored(w), { open: true, overrides: [{ key: KEY, instance: { read: { deny: [`${WS}/public`] } } }] })
  const compiled = compilePolicy(applyOverrides(base, stored(w)))
  if (!compiled.ok) assert.fail(compiled.reason)
  const snapshot = compiled.value
  const verdict = (key: ToolKey) => decide(snapshot, { context: snapshot.context, key, effects: [{ effect: 'read', target: `${WS}/public/a` }] }).verdict
  assert.equal(verdict(KEY), 'deny')
  assert.equal(verdict(OTHER), 'allow')
  w.store.close()
})

test('a wider inherited baseline can be narrowed without ceilings', async () => {
  const w = await world()
  const base = basePolicy(w.actor, { template: { read: { allow: ['/'] } } })
  const svc = makeService(w, { base, limits: () => ({ hard: null, envelope: null }) })
  const result = applied(await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/public`] } }))
  assert.equal(result.revision, 2)
  assert.deepEqual(stored(w), { open: true, overrides: [{ key: KEY, instance: { read: { allow: [`${WS}/public`] } } }] })
  w.store.close()
})
