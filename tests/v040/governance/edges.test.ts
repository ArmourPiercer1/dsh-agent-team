/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"none","owner":"R4.2","variant":"edges","evidence":["test:pass"],"tests":[["v040-edges-permission-scope","permissions reject cross-team, reserved, and spoofed actor scopes","Cross-team options, self-session subjects, reserved activation subjects, and spoofed stored bindings fail closed."],["v040-edges-mutation-scope","mutation service cannot borrow another subject admission","An admission issued by one subject permission gate cannot mutate another durable subject."],["v040-edges-closed-rows","cold closed rows and concurrent archive races remain closed","Closed residual-override rows pause recovery, and an archive started during a change wins without overwrite."],["v040-edges-policy-schema","invalid durable and callback policy schemas fail closed without consuming admission","Malformed stored overrides, base policy, and ceilings are refused without writes or consuming an admission."],["v040-edges-request-schema","invalid requested rule schemas fail closed without changing durable state","Invalid submitted rule shapes leave durable permission rows unchanged."],["v040-edges-revision-sequence","enforces exact sequential revisions and refuses future or malformed numbers","Only the immediate next integer revision advances once, preventing skips, regressions, and repeated transitions."],["v040-edges-admission-identity","only exact gate-issued admission objects are current","Cloned tickets and tickets checked by another gate are invisible without invalidating valid admission."],["v040-edges-total-bound","narrowing checks the complete target against an available hard ceiling","A narrowed target must still fit the entire available hard ceiling."],["v040-edges-stray-keys","rejects unknown rule keys on targets and ceilings while ignoring undeclared actions","Rule checks reject unknown target and ceiling fields and ignore undeclared actions."],["v040-edges-data-contract","rejects accessors without invoking getters on roles, capabilities, rules, or axes","Role, capability, rule and axis accessors are refused without invoking their getters."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { type Capability, type Context, type PolicyInput, type Rules, type ToolKey } from '@dsh-agent-team/policy'
import { createPermissions, type PermissionRuntime, type RevocationResult } from '../../../packages/runtime/src/application/permissions.ts'
import {
  applyOverrides, authorizeMutation, createMutationService,
  type Mutation, type MutationErrorCode, type MutationVerdict,
} from '../../../packages/runtime/governance/permission-mutation.ts'
import { openStore, type Link } from '../../../packages/storage/src/index.ts'
import { newHome } from '../support/home.mjs'

const WS = '/workspace'
const KEY: ToolKey = { source: 'dsh-native', owner: 'files', name: 'read' }
const ALLOW_WS: Rules = { read: { allow: [WS] } }
const READ_CAPABILITY: Capability = { key: KEY, service: 'files', executor: 'fs', effects: ['read'] }
const SHELL_CAPABILITY: Capability = {
  key: { source: 'dsh-native', owner: 'process', name: 'bash' },
  service: 'pty',
  executor: 'terminal',
  effects: ['read', 'write', 'execute'],
  runtime: { read: [], write: [] },
}
type Limits = Readonly<{ hard: Rules | null; envelope: Rules | null }>

function mutation(overrides: Partial<Mutation> = {}): Mutation {
  return {
    current: {},
    target: { read: { allow: [`${WS}/src`] } },
    capability: READ_CAPABILITY,
    actor: 'user',
    hard: ALLOW_WS,
    envelope: null,
    ...overrides,
  }
}

function accepts(result: MutationVerdict): void {
  assert.deepEqual(result, { ok: true })
}

function rejects(result: MutationVerdict, code: MutationErrorCode): void {
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.equal(result.code, code)
  assert.ok(result.reason.trim().length > 0)
}

function refusesWithoutReading(result: MutationVerdict, wasTouched: () => boolean): void {
  assert.equal(result.ok, false)
  if (!result.ok) assert.ok(result.reason.trim().length > 0)
  assert.equal(wasTouched(), false)
}

function accessor<T extends object>(target: T, key: string, value: unknown, onRead: () => void): T {
  Object.defineProperty(target, key, {
    enumerable: true,
    configurable: true,
    get() {
      onRead()
      return value
    },
  })
  return target
}

function marker(): { touch: () => void; wasTouched: () => boolean } {
  let touched = false
  return {
    touch: () => { touched = true },
    wasTouched: () => touched,
  }
}

function pendingArchive(value: Promise<RevocationResult> | null): Promise<RevocationResult> {
  if (value === null) assert.fail('archive was not started')
  return value
}

function basePolicy(actor: Link, opts: { template?: Rules } = {}): PolicyInput {
  const subject: Context['subject'] = { product: 'team', host: 'edges', session: actor.sessionId, generation: 1, teamRoot: actor.team, role: 'leader' }
  const capability: Capability = { key: KEY, service: 'files', executor: 'fs', effects: ['read'] }
  const template = opts.template ?? { read: { allow: [`${WS}/public`] } }
  return { context: { workspace: WS, revision: 1, subject }, backend: 'landlock', capabilities: [capability], tools: [{ key: KEY, hard: [{ source: 'deployment', rules: ALLOW_WS }], template }] }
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
      if (target.generation === null || current === target.generation) current = null
      if (target.generation === null || prepared === target.generation) prepared = null
      return { status: 'ok' }
    },
  }
}

async function world(initial: Record<string, unknown> = { open: true }, activate = true) {
  const home = await newHome('edges-home'), workspace = await newHome('edges-workspace')
  const store = openStore({ home, workspace, mode: 'initialize' })
  const subject = `permissions-${randomUUID()}`
  const actor: Link = { sessionId: `session-${randomUUID()}`, instanceId: store.instanceId, role: 'leader', team: workspace, member: `member-${randomUUID()}` }
  store.repository.transaction(tx => {
    tx.create(subject, initial)
    tx.bind(actor)
  })
  const bridge = runtime()
  const permissions = createPermissions({ repository: store.repository, runtime: bridge, subject, team: actor.team, actor })
  if (activate) assert.equal((await permissions.recover()).status, 'applied')
  return { store, subject, actor, bridge, permissions }
}
type World = Awaited<ReturnType<typeof world>>

function makeService(w: World, opts: { permissions?: World['permissions']; subject?: string; base?: PolicyInput; policy?: () => PolicyInput; limits?: (actor: 'leader' | 'user', key: ToolKey) => Limits } = {}) {
  const base = opts.base ?? basePolicy(w.actor)
  const limits = opts.limits ?? (() => ({ hard: ALLOW_WS, envelope: ALLOW_WS }))
  return createMutationService({
    permissions: opts.permissions ?? w.permissions,
    repository: w.store.repository,
    subject: opts.subject ?? w.subject,
    resolve: auth => auth === 'leader' ? 'leader' : auth === 'user' ? 'user' : null,
    policy: opts.policy ?? (() => base),
    envelope: limits,
  })
}
function applied(result: RevocationResult) {
  if (result.status !== 'applied') assert.fail(`expected applied: ${JSON.stringify(result)}`)
  return result
}
function stored(w: World): unknown { return w.store.repository.transaction(tx => tx.get(w.subject)?.value ?? null) }
function revision(w: World): number | undefined { return w.store.repository.transaction(tx => tx.get(w.subject)?.revision) }

test('permissions reject cross-team, reserved, and spoofed actor scopes', async () => {
  const w = await world()
  const make = (over: { subject?: string; team?: string; actor?: Link } = {}) => createPermissions({
    repository: w.store.repository, runtime: w.bridge,
    subject: over.subject ?? w.subject, team: over.team ?? w.actor.team, actor: over.actor ?? w.actor,
  })
  assert.throws(() => make({ team: `${w.actor.team}-else` }), TypeError)
  assert.throws(() => make({ subject: w.actor.sessionId }), TypeError)
  assert.throws(() => make({ subject: `activation:${w.subject}` }), TypeError)
  const active = w.bridge.active(), token = w.permissions.admit()
  assert.ok(token)
  for (const actor of [
    { ...w.actor, member: `${w.actor.member}-spoof` },
    { ...w.actor, role: 'member' as const },
    { ...w.actor, team: `${w.actor.team}-else` },
  ]) {
    const spoof = make({ actor, team: actor.team })
    assert.equal((await spoof.recover()).status, 'paused')
    assert.equal(spoof.admit(), null)
  }
  assert.equal(w.bridge.active(), active)
  assert.equal(w.permissions.isCurrent(token), true)
  w.store.close()
})

test('mutation service cannot borrow another subject admission', async () => {
  const w = await world()
  const other = `permissions-${randomUUID()}`
  const token = w.permissions.admit()
  assert.ok(token)
  w.store.repository.transaction(tx => tx.create(other, { open: true }))
  const before = stored(w), beforeOther = w.store.repository.transaction(tx => tx.get(other))
  const result = await makeService(w, { subject: other }).change('leader', {
    expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/a`] },
  })
  assert.equal(result.status, 'refused')
  assert.equal(w.permissions.isCurrent(token), true)
  assert.deepEqual(stored(w), before)
  assert.deepEqual(w.store.repository.transaction(tx => tx.get(other)), beforeOther)
  assert.equal(w.store.repository.transaction(tx => tx.get(other)?.revision), 1)
  w.store.close()
})

test('cold closed rows and concurrent archive races remain closed', async () => {
  {
    const initial = { open: false, overrides: [{ key: KEY, instance: { read: { allow: [`${WS}/public`] } } }] }
    const w = await world(initial, false)
    const before = stored(w)
    assert.equal((await w.permissions.recover()).status, 'paused')
    assert.equal(w.permissions.admit(), null)
    assert.equal(w.bridge.active(), null)
    assert.throws(() => applyOverrides(basePolicy(w.actor), before))
    assert.deepEqual(stored(w), before)
    w.store.close()
  }
  {
    const w = await world()
    const base = basePolicy(w.actor)
    const archive: { pending: Promise<RevocationResult> | null } = { pending: null }
    const svc = makeService(w, { base, policy: () => {
      archive.pending ??= w.permissions.replace({ expectedRevision: 1, value: { open: false }, intent: { reason: 'archived-during-change' } })
      return base
    } })
    const result = await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/late`] } })
    assert.equal(result.status, 'refused')
    const pending = pendingArchive(archive.pending)
    assert.equal((await pending).status, 'paused')
    assert.equal(revision(w), 2)
    assert.deepEqual(stored(w), { open: false })
    const after = await makeService(w, { base }).change('leader', { expectedRevision: 2, key: KEY, action: 'read', value: null })
    assert.equal(after.status, 'refused')
    assert.equal(revision(w), 2)
    assert.deepEqual(stored(w), { open: false })
    w.store.close()
  }
})

test('invalid durable and callback policy schemas fail closed without consuming admission', async () => {
  {
    const w = await world({ open: true, overrides: 'invalid' })
    const token = w.permissions.admit(), before = stored(w)
    assert.ok(token)
    const result = await makeService(w).change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/a`] } })
    assert.equal(result.status, 'refused')
    assert.equal(w.permissions.isCurrent(token), true)
    assert.equal(revision(w), 1)
    assert.deepEqual(stored(w), before)
    w.store.close()
  }
  {
    const w = await world()
    const before = stored(w)
    const token = w.permissions.admit()
    assert.ok(token)
    const badBase = { ...basePolicy(w.actor), backend: 'none' } as unknown as PolicyInput
    const first = await makeService(w, { base: badBase }).change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/a`] } })
    assert.equal(w.permissions.isCurrent(token), true)
    const second = await makeService(w, { limits: () => [] as unknown as Limits }).change('leader', { expectedRevision: 1, key: KEY, action: 'read', value: { allow: [`${WS}/team/b`] } })
    assert.equal(w.permissions.isCurrent(token), true)
    assert.equal(first.status, 'refused')
    assert.equal(second.status, 'refused')
    assert.equal(revision(w), 1)
    assert.deepEqual(stored(w), before)
    w.store.close()
  }
})

test('invalid requested rule schemas fail closed without changing durable state', async () => {
  const w = await world()
  const svc = makeService(w), before = stored(w)
  const values: unknown[] = [
    { allow: [`${WS}/../outside`] }, { allow: [`${WS}/team`, `${WS}/team`] },
    { allow: [`${WS}/team`], default: 'allow' }, { allow: [`${WS}/team`], open: true },
    { allow: '/workspace/team' }, { ask: '/workspace/team' }, { deny: [null] },
  ]
  for (const value of values) {
    const result = await svc.change('leader', { expectedRevision: 1, key: KEY, action: 'read', value })
    assert.equal(result.status, 'refused')
  }
  assert.equal(revision(w), 1)
  assert.deepEqual(stored(w), before)
  assert.equal(w.bridge.active(), 1)
  w.store.close()
})

test('enforces exact sequential revisions and refuses future or malformed numbers', async () => {
  const w = await world()
  const svc = makeService(w), before = stored(w)
  const change = (expectedRevision: unknown, name: string) => svc.change('leader', {
    expectedRevision, key: KEY, action: 'read', value: { allow: [`${WS}/team/${name}`] },
  })
  for (const expectedRevision of [2, 3, 0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN, '1']) {
    assert.equal((await change(expectedRevision, 'invalid')).status, 'refused')
  }
  assert.equal(revision(w), 1)
  assert.deepEqual(stored(w), before)
  assert.equal(applied(await change(1, 'a')).revision, 2)
  assert.equal((await change(3, 'skip')).status, 'refused')
  assert.equal(applied(await change(2, 'b')).revision, 3)
  assert.equal((await change(2, 'stale')).status, 'refused')
  assert.equal((await change(4, 'future')).status, 'refused')
  assert.equal(revision(w), 3)
  assert.deepEqual(stored(w), { open: true, overrides: [{ key: KEY, instance: { read: { allow: [`${WS}/team/b`] } } }] })
  w.store.close()
})

test('only exact gate-issued admission objects are current', async () => {
  const w = await world()
  const token = w.permissions.admit()
  assert.ok(token)
  const forged = { ...token }
  assert.equal(w.permissions.isCurrent(forged), false)
  assert.equal(w.permissions.isCurrent(token), true)
  const inTransaction = w.store.repository.transaction(tx => w.permissions.admitIn(tx))
  assert.ok(inTransaction)
  assert.equal(w.permissions.isCurrent(inTransaction), true)
  const otherGate = createPermissions({ repository: w.store.repository, runtime: w.bridge, subject: w.subject, team: w.actor.team, actor: w.actor })
  assert.equal(otherGate.isCurrent(token), false)
  assert.equal(otherGate.isCurrent(inTransaction), false)
  assert.equal(w.permissions.isCurrent(token), true)
  w.store.close()
})

test('narrowing checks the complete target against an available hard ceiling', () => {
  const current: Rules = {
    read: { allow: ['/'] },
    write: { allow: ['/'] },
    execute: 'allow',
  }
  const hard: Rules = {
    read: { allow: [WS] },
    write: { allow: [`${WS}/out`] },
    execute: 'allow',
  }

  rejects(
    authorizeMutation(mutation({
      capability: SHELL_CAPABILITY,
      actor: 'leader',
      current,
      target: {
        read: { allow: [`${WS}/src`] },
        write: { allow: ['/etc'] },
        execute: 'deny',
      },
      hard,
      envelope: null,
    })),
    'EXPANSION_DENIED',
  )
  accepts(
    authorizeMutation(mutation({
      capability: SHELL_CAPABILITY,
      actor: 'leader',
      current,
      target: {
        read: { allow: [`${WS}/src`] },
        write: { allow: [`${WS}/out`] },
        execute: 'deny',
      },
      hard,
      envelope: null,
    })),
  )
  accepts(
    authorizeMutation(mutation({
      actor: 'leader',
      current: { read: { allow: ['/'] } },
      target: { read: { allow: ['/etc'] } },
      hard: null,
      envelope: null,
    })),
  )
})

test('rejects unknown rule keys on targets and ceilings while ignoring undeclared actions', () => {
  const target: Rules = { read: { allow: [`${WS}/src`] } }

  rejects(
    authorizeMutation(mutation({
      target: { ...target, audit: ['/'] } as unknown as Rules,
    })),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation(mutation({
      target: { read: { allow: [`${WS}/src`] }, [Symbol('extra')]: [] } as unknown as Rules,
    })),
    'INVALID_RULES',
  )
  rejects(
    authorizeMutation(mutation({
      target,
      hard: { ...ALLOW_WS, audit: ['/'] } as unknown as Rules,
    })),
    'CEILING_INVALID',
  )
  rejects(
    authorizeMutation(mutation({
      current: { read: { allow: ['/'] } },
      target,
      hard: { ...ALLOW_WS, audit: ['/'] } as unknown as Rules,
      envelope: null,
    })),
    'CEILING_INVALID',
  )
  rejects(
    authorizeMutation(mutation({
      actor: 'leader',
      target,
      envelope: { ...ALLOW_WS, audit: ['/'] } as unknown as Rules,
    })),
    'CEILING_INVALID',
  )
  accepts(
    authorizeMutation(mutation({
      actor: 'leader',
      target: {
        read: { allow: [`${WS}/src`] },
        write: { allow: ['/'] },
      },
      hard: {
        read: { allow: [WS] },
        write: { allow: [] },
      },
      envelope: { read: { allow: [WS] } },
    })),
  )
})

test('rejects accessors without invoking getters on roles, capabilities, rules, or axes', () => {
  {
    const mark = marker()
    rejects(
      authorizeMutation(accessor({ ...mutation() }, 'actor', 'user', mark.touch)),
      'INVALID_MUTATION',
    )
    assert.equal(mark.wasTouched(), false)
  }
  {
    const mark = marker()
    const change = accessor({ ...mutation() }, 'capability', READ_CAPABILITY, mark.touch)
    refusesWithoutReading(authorizeMutation(change), mark.wasTouched)
  }
  {
    const mark = marker()
    const capability = accessor({ ...READ_CAPABILITY }, 'effects', ['read'], mark.touch)
    rejects(authorizeMutation(mutation({ capability })), 'INVALID_MUTATION')
    assert.equal(mark.wasTouched(), false)
  }
  {
    const mark = marker()
    const change = accessor(
      { ...mutation() },
      'target',
      { read: { allow: [`${WS}/src`] } },
      mark.touch,
    )
    refusesWithoutReading(authorizeMutation(change), mark.wasTouched)
  }
  {
    const mark = marker()
    const target = accessor<Record<string, unknown>>({}, 'read', { allow: [`${WS}/src`] }, mark.touch)
    rejects(authorizeMutation(mutation({ target: target as unknown as Rules })), 'INVALID_RULES')
    assert.equal(mark.wasTouched(), false)
  }
  {
    const mark = marker()
    const rule = accessor<Record<string, unknown>>({}, 'allow', [`${WS}/src`], mark.touch)
    rejects(authorizeMutation(mutation({ target: { read: rule } as unknown as Rules })), 'INVALID_RULES')
    assert.equal(mark.wasTouched(), false)
  }
  {
    const mark = marker()
    const hard = accessor<Record<string, unknown>>({}, 'read', { allow: [WS] }, mark.touch)
    rejects(authorizeMutation(mutation({ hard: hard as unknown as Rules })), 'CEILING_INVALID')
    assert.equal(mark.wasTouched(), false)
  }
  {
    const mark = marker()
    const envelope = accessor<Record<string, unknown>>({}, 'read', { allow: [WS] }, mark.touch)
    rejects(authorizeMutation(mutation({ actor: 'leader', envelope: envelope as unknown as Rules })), 'CEILING_INVALID')
    assert.equal(mark.wasTouched(), false)
  }
})
