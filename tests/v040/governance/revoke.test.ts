/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"bwrap","owner":"D","variant":"revoke","evidence":["test:pass"],"tests":[["v040-revoke-1","revocation closes the old shell before activating the next revision","test the old shell is gone before activating its replacement, old admission refuses and durable revision agrees"],["v040-revoke-2","failed revocation rebuild stays paused and recovery activates a fresh generation","test a real failed rebuild keeps pending revocation durable, refuses stale admission, and recovers only through a new generation"],["v040-revoke-3","same-revision simultaneous replacements from one gate apply once and reject stale retries","same-revision simultaneous replacements from one gate apply once and reject stale retries"],["v040-revoke-4","revision-only storage fault fails closed across durable recovery","revision-only storage fault fails closed across durable recovery"],["v040-revoke-5","persisted revocation survives a full restart and keeps the old background shell fenced","persisted revocation survives a full restart and keeps the old background shell fenced"],["v040-revoke-6","revocation storage failures pause without widening and recovery proves cleanup","revocation storage failures pause without widening and recovery proves cleanup"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { constants, copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parse } from 'yaml'
import { compilePolicy, type Capability, type Context, type PathRule, type PolicyInput, type Rules, type Snapshot, type ToolKey, type ToolPolicy, type Verdict } from '@dsh-agent-team/policy'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { authorizeWeb } from '../../../packages/execution/src/web.ts'
import { openSession, type FileRead, type RunCall, type RuntimeConfig, type Services, type Session } from '../../../packages/execution/src/session.ts'
import {
  createPermissions,
  type BoundaryResult,
  type BoundaryTarget,
  type CloseTarget,
  type PermissionActor,
  type PermissionRepository,
  type PermissionRuntime,
  type PermissionTransaction,
  type PrepareInput,
} from '../../../packages/runtime/src/application/permissions.ts'
import { openStore } from '../../../packages/storage/src/index.ts'
import { fixture, runtime as binaryRuntime, type Fixture } from '../linux/fixture.ts'
import { newHome } from '../support/home.mjs'

const START_LIMIT_MS = 15_000
const CLOSE_LIMIT_MS = 15_000
const CALL_TTL_MS = 60_000
const SENT = { kind: 'sent', code: null, output: '', truncated: false } as const
const SAFE_ENV: NodeJS.ProcessEnv = { PATH: '/usr/bin:/bin', LANG: 'C', LC_ALL: 'C' }
const BASH_KEY: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const READ_KEY: ToolKey = { source: 'dsh-native', owner: 'dsh.files', name: 'read' }
const WEB_SEARCH: ToolKey = { source: 'dsh-native', owner: 'dsh.web', name: 'web_search' }
const WEB_FETCH: ToolKey = { source: 'dsh-native', owner: 'dsh.web', name: 'web_fetch' }
const WEB_KEYS = { web_search: WEB_SEARCH, web_fetch: WEB_FETCH } as const
const DEPLOYMENT: Rules = {
  read: { allow: ['.'], deny: [], default: 'deny' },
  write: { allow: ['.'], deny: [], default: 'deny' },
  execute: 'allow',
  web: 'allow',
}

type Store = ReturnType<typeof openStore>
type BashPrograms = Readonly<{ sleep: string; read: readonly string[]; executables: readonly string[] }>
type BrokenLauncher = Readonly<{ program: string; programs: BashPrograms }>
type ManagedSession = Readonly<{ session: Session; snapshot: Snapshot; context: Context }>
type ActiveSession = ManagedSession & Readonly<{ revision: number; generation: number }>
type BoundRuntime = ReturnType<typeof createBoundRuntime>
type DurableState = Readonly<{
  revision: number
  appliedRevision: number
  pending: boolean
  open: unknown
  allowSource: unknown
  webSearch: unknown
  webFetch: unknown
  leaseRevision: number | null
  leasePolicyRevision: unknown
}>
type RevokeCase = Readonly<{
  blueprint: string
  fx: Fixture
  home: string
  store: Store
  subject: string
  team: string
  sessionId: string
  actor: PermissionActor
  programs: BashPrograms
}>

function reasonOf(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : 'unknown failure'
}

async function bounded<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out`)), ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, ms)
  })
}

async function sizeOf(path: string): Promise<number> {
  try {
    return (await stat(path)).size
  } catch {
    return 0
  }
}

async function waitFor(check: () => Promise<boolean>, timeoutMs: number, label: string): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    if (await check()) return
    if (Date.now() >= deadline) throw new Error(`timed out waiting for ${label}`)
    await delay(25)
  }
}

function sameKey(left: ToolKey, right: ToolKey): boolean {
  return left.source === right.source && left.owner === right.owner && left.name === right.name
}

function contextFor(fx: Fixture, team: string, sessionId: string, generation: number, revision: number): Context {
  return {
    subject: {
      product: 'team',
      host: 'v040-linux',
      session: sessionId,
      generation,
      teamRoot: team,
      role: 'member',
      member: 'operator',
    },
    workspace: fx.workspace,
    revision,
  }
}

async function bashPrograms(fx: Fixture): Promise<BashPrograms> {
  const sleepPath = join(dirname(fx.workspace), 'sleep')
  await copyFile('/usr/bin/sleep', sleepPath, constants.COPYFILE_EXCL)
  const sleep = await binaryRuntime(sleepPath, SAFE_ENV)
  return {
    sleep: sleepPath,
    read: Object.freeze([...new Set([...fx.bash.read, ...sleep.read])]),
    executables: Object.freeze([...new Set([fx.bash.program, fx.bash.loader, sleep.program, sleep.loader])]),
  }
}

function missingLauncher(fx: Fixture, programs: BashPrograms): BrokenLauncher {
  const program = join(dirname(fx.workspace), 'missing-shell')
  return {
    program,
    programs: {
      sleep: programs.sleep,
      read: Object.freeze([...programs.read, program]),
      executables: Object.freeze([...programs.executables, program]),
    },
  }
}

async function operatorBlueprint(): Promise<string> {
  const source = await readFile(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const body = source.split('---')[1]
  assert.ok(body)
  const doc = parse(body)
  // Both tools see src, but a specific child is excluded. Use the declared
  // mount backend for that shape instead of widening on Landlock.
  doc.sandboxBackend = 'bwrap'
  const ceiling = doc.memberIoCeilings.find((item: { templateId: string }) => item.templateId === 'operator')
  if (ceiling === undefined) throw new Error('operator ceiling missing')
  ceiling.io.network = { mode: 'allow' }
  delete ceiling.toolRestrictions
  doc.toolBindings = doc.toolBindings.filter((item: { owner: string; name: string }) => {
    return !(item.owner === 'dsh.search' && item.name === 'grep')
  })
  doc.toolBindings.push({
    owner: 'dsh.files',
    name: 'read',
    authorization: 'allow',
    io: {
      read: { mode: 'restricted', allow: ['@WORKSPACE@/src'], ask: [], deny: [] },
      write: { mode: 'restricted', allow: [], ask: [], deny: [] },
      network: { mode: 'deny', default: 'deny' },
    },
    execution: { implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' },
  })
  for (const name of ['web_search', 'web_fetch']) {
    doc.toolBindings.push({
      owner: 'dsh.web',
      name,
      authorization: 'allow',
      io: {
        read: { mode: 'restricted', allow: [], ask: [], deny: [] },
        write: { mode: 'restricted', allow: [], ask: [], deny: [] },
        network: { mode: 'allow' },
      },
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'delegated-remote' },
    })
  }
  return writeBlueprint(doc)
}

function capabilityRegistry(programs: BashPrograms): readonly Capability[] {
  const runtime = { read: programs.read, write: [] }
  return [
    { key: READ_KEY, service: 'files', executor: 'fs', effects: ['read'] },
    { key: BASH_KEY, service: 'pty', executor: 'terminal', effects: ['read', 'write', 'execute'], runtime },
    { key: WEB_SEARCH, service: 'web', executor: 'web', effects: ['web'] },
    { key: WEB_FETCH, service: 'web', executor: 'web', effects: ['web'] },
  ]
}

function managedSnapshot(source: string, fx: Fixture, programs: BashPrograms, context: Context, input: PrepareInput): Snapshot {
  const allowSource = input.value['allowSource']
  const webSearch = input.value['webSearch']
  const webFetch = input.value['webFetch']
  if (typeof allowSource !== 'boolean' || typeof webSearch !== 'boolean' || typeof webFetch !== 'boolean') {
    throw new Error('invalid stored permission value')
  }
  const mapped = memberPolicy(decodeBlueprint(source), 'operator', context, capabilityRegistry(programs), DEPLOYMENT)
  const readRule: PathRule = {
    allow: allowSource ? [fx.data] : [],
    deny: [join(fx.data, '.secret')],
    default: 'deny',
  }
  const policy: PolicyInput = {
    ...mapped,
    tools: mapped.tools.map((tool): ToolPolicy => {
      if (sameKey(tool.key, READ_KEY) || sameKey(tool.key, BASH_KEY)) {
        return { ...tool, instance: { ...tool.instance, read: readRule } }
      }
      if (sameKey(tool.key, WEB_SEARCH)) {
        const web: Verdict = webSearch ? 'allow' : 'deny'
        return { ...tool, instance: { ...tool.instance, web } }
      }
      if (sameKey(tool.key, WEB_FETCH)) {
        const web: Verdict = webFetch ? 'allow' : 'deny'
        return { ...tool, instance: { ...tool.instance, web } }
      }
      return tool
    }),
  }
  const compiled = compilePolicy(policy)
  if (!compiled.ok) throw new Error(compiled.reason)
  return compiled.value
}

function servicesFor(fx: Fixture, programs: BashPrograms, program = fx.bash.program): Services {
  const executables = programs.executables.includes(program)
    ? programs.executables
    : Object.freeze([...programs.executables, program])
  const runtime: RuntimeConfig = {
    namespaceProvider: fx.namespaceProvider,
    helper: fx.helper,
    helperSha256: fx.helperSha256,
    program,
    cwd: fx.workspace,
    executables,
    protectedRoots: [fx.protectedRoot],
    maxOutputBytes: 1_048_576,
    output: () => undefined,
  }
  return { entries: [{ key: BASH_KEY, resident: true, runtime }] }
}

async function openManagedSession(
  fx: Fixture,
  source: string,
  programs: BashPrograms,
  team: string,
  sessionId: string,
  input: PrepareInput,
  program: string,
): Promise<ManagedSession> {
  const context = contextFor(fx, team, sessionId, input.generation, input.revision)
  const snapshot = managedSnapshot(source, fx, programs, context, input)
  let session: Session | null = null
  try {
    const opened = openSession(context, snapshot, servicesFor(fx, programs, program))
    session = opened
    await bounded(opened.start(), START_LIMIT_MS, 'session start')
    return { session: opened, snapshot, context }
  } catch (error) {
    if (session !== null) await session.close().catch(() => undefined)
    throw error
  }
}

function durableState(store: Store, subject: string): DurableState {
  const snapshot = store.repository.transaction(tx => ({
    main: tx.get(subject),
    lease: tx.get(`activation:${subject}`),
  }))
  if (snapshot.main === null) throw new Error('durable permission row is missing')
  return {
    revision: snapshot.main.revision,
    appliedRevision: snapshot.main.appliedRevision,
    pending: snapshot.main.pending !== null,
    open: snapshot.main.value['open'],
    allowSource: snapshot.main.value['allowSource'],
    webSearch: snapshot.main.value['webSearch'],
    webFetch: snapshot.main.value['webFetch'],
    leaseRevision: snapshot.lease?.revision ?? null,
    leasePolicyRevision: snapshot.lease?.value['policyRevision'] ?? null,
  }
}

function assertDurable(store: Store, subject: string, expected: DurableState, message?: string): void {
  assert.deepEqual(durableState(store, subject), expected, message)
}

function readCall(context: Context, callId: string, target: string): FileRead {
  return { context, key: READ_KEY, service: 'files', callId, target, deadline: Date.now() + CALL_TTL_MS }
}

function sendCall(context: Context, callId: string, data: string): RunCall {
  return { context, key: BASH_KEY, service: 'pty', callId, deadline: Date.now() + CALL_TTL_MS, kind: 'send', data }
}

function createBoundRuntime(subject: string, open: (input: PrepareInput) => Promise<ManagedSession>) {
  let lastGeneration = 0
  let active: ActiveSession | null = null
  const prepared = new Map<string, ActiveSession>()
  const events: string[] = []
  const key = (revision: number, generation: number): string => `${subject}\u0000${revision}\u0000${generation}`
  const runtime: PermissionRuntime = {
    active: () => active?.generation ?? null,
    nextGeneration: () => ++lastGeneration,
    close: async (target: CloseTarget): Promise<BoundaryResult> => {
      const targetItem = active !== null
        ? (active.revision === target.revision && active.generation === target.generation ? active : null)
        : (target.generation === null ? null : prepared.get(key(target.revision, target.generation)) ?? null)
      if (targetItem === null) {
        return active === null && target.generation === null
          ? { status: 'ok' }
          : { status: 'unknown', reason: 'session not found' }
      }
      try {
        const status = await bounded(targetItem.session.close(), CLOSE_LIMIT_MS, 'session close')
        if (status !== 'stopped') return { status: 'unknown', reason: `session close returned ${status}` }
        if (active === targetItem) active = null
        prepared.delete(key(targetItem.revision, targetItem.generation))
        events.push(`close:${targetItem.revision}:${targetItem.generation}`)
        return { status: 'ok' }
      } catch (error) {
        return { status: 'unknown', reason: reasonOf(error) }
      }
    },
    prepare: async (input: PrepareInput): Promise<BoundaryResult> => {
      if (input.subject !== subject) return { status: 'failed', reason: 'wrong permission subject' }
      if (active !== null) return { status: 'failed', reason: 'old session is still active' }
      const id = key(input.revision, input.generation)
      if (prepared.has(id)) return { status: 'failed', reason: 'session already prepared' }
      try {
        const opened = await open(input)
        prepared.set(id, { ...opened, revision: input.revision, generation: input.generation })
        events.push(`prepare:${input.revision}:${input.generation}`)
        return { status: 'ok' }
      } catch (error) {
        return { status: 'failed', reason: reasonOf(error) }
      }
    },
    activate: (target: BoundaryTarget): BoundaryResult => {
      if (target.subject !== subject) return { status: 'failed', reason: 'wrong permission subject' }
      if (active !== null) return { status: 'failed', reason: 'old session is still active' }
      const id = key(target.revision, target.generation)
      const item = prepared.get(id)
      if (item === undefined) return { status: 'failed', reason: 'no prepared session' }
      prepared.delete(id)
      active = item
      events.push(`activate:${item.revision}:${item.generation}`)
      return { status: 'ok' }
    },
  }
  async function dispose(): Promise<void> {
    const sessions: Session[] = active === null ? [] : [active.session]
    active = null
    for (const item of prepared.values()) sessions.push(item.session)
    prepared.clear()
    for (const session of sessions) {
      await bounded(session.close(), CLOSE_LIMIT_MS, 'session dispose').catch(() => undefined)
    }
  }
  return { runtime, current: () => active, events, dispose }
}

async function openRevokeCase(suffix: string, homeName = `${suffix}-home`): Promise<RevokeCase> {
  const blueprint = await operatorBlueprint()
  const fx = await fixture('bwrap')
  const home = await newHome(homeName)
  const store = openStore({ home, workspace: fx.workspace, mode: 'initialize' })
  const subject = `permission:${suffix}`
  const team = `team-${suffix}`
  const sessionId = `dsh-session-${suffix}`
  const actor: PermissionActor = {
    sessionId,
    instanceId: store.instanceId,
    role: 'leader',
    team,
    member: 'leader-1',
  }
  store.repository.transaction(tx => {
    tx.bind(actor)
    tx.create(subject, { open: true, allowSource: true, webSearch: true, webFetch: true })
  })
  await mkdir(join(fx.data, '.secret'))
  await writeFile(join(fx.data, '.secret', 'private.txt'), 'private\n')
  const programs = await bashPrograms(fx)
  return { blueprint, fx, home, store, subject, team, sessionId, actor, programs }
}

async function closeRevokeCase(store: Store | null, ...bounds: Array<BoundRuntime | null>): Promise<void> {
  for (const bound of bounds) {
    if (bound !== null) await bound.dispose()
  }
  store?.close()
}

function sessionFor(env: RevokeCase) {
  return createBoundRuntime(env.subject, input => {
    return openManagedSession(env.fx, env.blueprint, env.programs, env.team, env.sessionId, input, env.fx.bash.program)
  })
}

test('revocation closes the old shell before activating the next revision', async () => {
  const env = await openRevokeCase('revoke')
  let bound: BoundRuntime | null = null
  try {
    bound = sessionFor(env)
    const permissions = createPermissions({
      repository: env.store.repository,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    assert.deepEqual(await bounded(permissions.recover(), START_LIMIT_MS, 'recover'), {
      status: 'applied', subject: env.subject, revision: 1, generation: 1,
    })
    assertDurable(env.store, env.subject, revokeExpectedDurable({}))
    const firstAdmission = permissions.admit()
    assert.ok(firstAdmission)
    const old = bound.current()
    assert.ok(old)
    assert.equal(old.generation, firstAdmission.generation)
    assert.ok(permissions.isCurrent(firstAdmission))
    assert.equal(authorizeWeb({ context: old.context, snapshot: old.snapshot, web: WEB_KEYS }, 'web_search'), true)
    assert.equal(authorizeWeb({ context: old.context, snapshot: old.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
    const oldContext = old.context
    assert.deepEqual(old.session.read(readCall(oldContext, 'before-source', 'src/info.txt')), {
      ok: true, value: 'managed-readable\n',
    })
    assert.deepEqual(old.session.read(readCall(oldContext, 'before-private', 'src/.secret/private.txt')), {
      ok: false, reason: 'read denied',
    })
    const readyMarker = join(env.fx.out, 'revoked-ready')
    const marker = join(env.fx.out, 'revoked-beat')
    const command = `printf ready > '${readyMarker}'; i=0; while [ "$i" -lt 400 ]; do printf x >> '${marker}'; '${env.programs.sleep}' 0.02; i=$((i+1)); done &\n`
    assert.deepEqual(
      await bounded(old.session.run(sendCall(oldContext, 'start-background', command)), START_LIMIT_MS, 'background shell'),
      SENT,
    )
    await waitFor(async () => (await sizeOf(readyMarker)) === 5, 5_000, 'background shell ready')
    await waitFor(async () => (await sizeOf(marker)) > 0, 5_000, 'background heartbeat')
    const beforeGrowth = await sizeOf(marker)
    await waitFor(async () => (await sizeOf(marker)) > beforeGrowth, 5_000, 'background heartbeat progress')
    const runningAt = await sizeOf(marker)
    await delay(150)
    assert.ok((await sizeOf(marker)) > runningAt, 'background shell must be running before revocation')
    const replaced = await bounded(permissions.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: false, webSearch: false, webFetch: true },
      intent: { reason: 'revoke source read and web_search' },
    }), 30_000, 'permission replacement')
    assert.deepEqual(replaced, { status: 'applied', subject: env.subject, revision: 2, generation: 2 })
    assert.deepEqual(bound.events, ['prepare:1:1', 'activate:1:1', 'close:1:1', 'prepare:2:2', 'activate:2:2'])
    assertDurable(env.store, env.subject, revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false, leaseRevision: 2, leasePolicyRevision: 2,
    }))
    assert.equal(permissions.isCurrent(firstAdmission), false)
    const stoppedAt = await sizeOf(marker)
    await delay(350)
    assert.equal(await sizeOf(marker), stoppedAt, 'background process must stop before activation completes')
    await assert.rejects(
      old.session.run(sendCall(oldContext, 'stale-send', "printf 'stale=blocked\\n'\n")),
      /session closed/,
    )
    assert.deepEqual(old.session.read(readCall(oldContext, 'after-close-read', 'src/info.txt')), {
      ok: false, reason: 'session closed',
    })
    const next = bound.current()
    assert.ok(next)
    const nextContext = next.context
    assert.deepEqual(next.session.read(readCall(nextContext, 'after-source', 'src/info.txt')), {
      ok: false, reason: 'read denied',
    })
    assert.deepEqual(next.session.read(readCall(nextContext, 'after-private', 'src/.secret/private.txt')), {
      ok: false, reason: 'read denied',
    })
    const freshMarker = join(env.fx.out, 'fresh-marker')
    assert.deepEqual(
      await bounded(next.session.run(sendCall(nextContext, 'fresh-send', `printf fresh > '${freshMarker}'\n`)), START_LIMIT_MS, 'fresh shell'),
      SENT,
    )
    await waitFor(async () => (await sizeOf(freshMarker)) === 5, 5_000, 'fresh shell effect')
    const nextAdmission = permissions.admit()
    assert.ok(nextAdmission)
    assert.equal(nextAdmission.revision, 2)
    assert.equal(nextAdmission.generation, 2)
    assert.ok(permissions.isCurrent(nextAdmission))
    assert.equal(authorizeWeb({ context: next.context, snapshot: next.snapshot, web: WEB_KEYS }, 'web_search'), false)
    assert.equal(authorizeWeb({ context: next.context, snapshot: next.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
  } finally {
    await closeRevokeCase(env.store, bound)
  }
})

test('failed revocation rebuild stays paused and recovery activates a fresh generation', async () => {
  const env = await openRevokeCase('revoke-recovery')
  let bound: BoundRuntime | null = null
  try {
    const broken = missingLauncher(env.fx, env.programs)
    bound = createBoundRuntime(env.subject, input => {
      const failOnce = input.revision === 2 && input.generation === 2
      return openManagedSession(env.fx, env.blueprint, failOnce ? broken.programs : env.programs,
        env.team, env.sessionId, input, failOnce ? broken.program : env.fx.bash.program)
    })
    const permissions = createPermissions({
      repository: env.store.repository,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    assert.deepEqual(await bounded(permissions.recover(), START_LIMIT_MS, 'recover'), {
      status: 'applied', subject: env.subject, revision: 1, generation: 1,
    })
    const oldAdmission = permissions.admit()
    assert.ok(oldAdmission)
    const old = bound.current()
    assert.ok(old)
    assert.equal(old.generation, oldAdmission.generation)
    assert.ok(permissions.isCurrent(oldAdmission))
    const oldContext = old.context
    assert.deepEqual(old.session.read(readCall(oldContext, 'before-source', 'src/info.txt')), {
      ok: true, value: 'managed-readable\n',
    })
    assert.deepEqual(old.session.read(readCall(oldContext, 'before-private', 'src/.secret/private.txt')), {
      ok: false, reason: 'read denied',
    })
    assert.equal(authorizeWeb({ context: old.context, snapshot: old.snapshot, web: WEB_KEYS }, 'web_search'), true)
    assert.equal(authorizeWeb({ context: old.context, snapshot: old.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
    const failed = await bounded(permissions.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: false, webSearch: false, webFetch: true },
      intent: { reason: 'revoke source read and web_search' },
    }), 30_000, 'failing permission replacement')
    if (failed.status !== 'paused') throw new Error(`expected paused result, got ${failed.status}`)
    assert.equal(failed.accepted, true)
    assert.equal(failed.revision, 2)
    assert.equal(failed.generation, 2)
    assert.equal(failed.unknown, true)
    assert.ok(failed.reason.length > 0)
    assert.equal(permissions.isCurrent(oldAdmission), false)
    assert.equal(permissions.admit(), null)
    assert.equal(bound.current(), null)
    assert.deepEqual(bound.events, ['prepare:1:1', 'activate:1:1', 'close:1:1'])
    assertDurable(env.store, env.subject, revokeExpectedDurable({
      revision: 2, appliedRevision: 1, pending: true, allowSource: false, webSearch: false,
      leaseRevision: 2, leasePolicyRevision: 2,
    }))
    await assert.rejects(
      old.session.run(sendCall(oldContext, 'paused-stale-send', "printf 'stale=blocked\\n'\n")),
      /session closed/,
    )
    const restarted = createPermissions({
      repository: env.store.repository,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    const recovered = await bounded(restarted.recover(), START_LIMIT_MS, 'permission recovery')
    assert.deepEqual(recovered, { status: 'applied', subject: env.subject, revision: 2, generation: 3 })
    assert.deepEqual(bound.events, ['prepare:1:1', 'activate:1:1', 'close:1:1', 'prepare:2:3', 'activate:2:3'])
    assertDurable(env.store, env.subject, revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false, leaseRevision: 3, leasePolicyRevision: 2,
    }))
    const fresh = bound.current()
    assert.ok(fresh)
    assert.equal(fresh.revision, 2)
    assert.equal(fresh.generation, 3)
    const freshContext = fresh.context
    assert.deepEqual(fresh.session.read(readCall(freshContext, 'recovered-source', 'src/info.txt')), {
      ok: false, reason: 'read denied',
    })
    assert.deepEqual(fresh.session.read(readCall(freshContext, 'recovered-private', 'src/.secret/private.txt')), {
      ok: false, reason: 'read denied',
    })
    const freshMarker = join(env.fx.out, 'recovered-marker')
    assert.deepEqual(
      await bounded(fresh.session.run(sendCall(freshContext, 'recovered-send', `printf fresh > '${freshMarker}'\n`)), START_LIMIT_MS, 'recovered shell'),
      SENT,
    )
    await waitFor(async () => (await sizeOf(freshMarker)) === 5, 5_000, 'recovered shell effect')
    const freshAdmission = restarted.admit()
    assert.ok(freshAdmission)
    assert.equal(freshAdmission.revision, 2)
    assert.equal(freshAdmission.generation, 3)
    assert.ok(restarted.isCurrent(freshAdmission))
    assert.equal(permissions.isCurrent(oldAdmission), false)
    assert.equal(authorizeWeb({ context: fresh.context, snapshot: fresh.snapshot, web: WEB_KEYS }, 'web_search'), false)
    assert.equal(authorizeWeb({ context: fresh.context, snapshot: fresh.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
  } finally {
    await closeRevokeCase(env.store, bound)
  }
})

test('same-revision simultaneous replacements from one gate apply once and reject stale retries', async () => {
  const env = await openRevokeCase('revoke-race')
  let bound: BoundRuntime | null = null
  try {
    bound = sessionFor(env)
    const permissions = createPermissions({
      repository: env.store.repository,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    assert.deepEqual(await bounded(permissions.recover(), START_LIMIT_MS, 'race recover'), {
      status: 'applied', subject: env.subject, revision: 1, generation: 1,
    })
    const oldAdmission = permissions.admit()
    assert.ok(oldAdmission)
    const old = bound.current()
    assert.ok(old)
    const winner = permissions.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: false, webSearch: false, webFetch: true },
      intent: { reason: 'first simultaneous replacement' },
    })
    const loser = permissions.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: true, webSearch: true, webFetch: false },
      intent: { reason: 'second simultaneous replacement' },
    })
    assert.deepEqual(await bounded(Promise.all([winner, loser]), 30_000, 'simultaneous replacement'), [
      { status: 'applied', subject: env.subject, revision: 2, generation: 2 },
      { status: 'busy', subject: env.subject },
    ])
    const durable = revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false, leaseRevision: 2, leasePolicyRevision: 2,
    })
    const events = ['prepare:1:1', 'activate:1:1', 'close:1:1', 'prepare:2:2', 'activate:2:2']
    assertDurable(env.store, env.subject, durable)
    assert.deepEqual(bound.events, events)
    assert.equal(permissions.isCurrent(oldAdmission), false)
    const stale = await bounded(permissions.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: true, webSearch: true, webFetch: true },
      intent: { reason: 'stale loser retry' },
    }), 30_000, 'stale retry')
    assert.equal(stale.status, 'refused')
    assertDurable(env.store, env.subject, durable)
    assert.deepEqual(bound.events, events)
    const next = bound.current()
    assert.ok(next)
    assert.equal(next.revision, 2)
    assert.equal(next.generation, 2)
    const admission = permissions.admit()
    assert.ok(admission)
    assert.equal(admission.revision, 2)
    assert.equal(admission.generation, 2)
    assert.ok(permissions.isCurrent(admission))
    assert.equal(authorizeWeb({ context: next.context, snapshot: next.snapshot, web: WEB_KEYS }, 'web_search'), false)
    assert.equal(authorizeWeb({ context: next.context, snapshot: next.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
    await assert.rejects(
      old.session.run(sendCall(old.context, 'race-old-send', "printf 'stale=blocked\\n'\n")),
      /session closed/,
    )
  } finally {
    await closeRevokeCase(env.store, bound)
  }
})

test('revision-only storage fault fails closed across durable recovery', async () => {
  const env = await openRevokeCase('revoke-fault')
  const instanceId = env.store.instanceId
  let store = env.store
  let bound: BoundRuntime | null = null
  try {
    bound = sessionFor(env)
    const revoked = { open: true, allowSource: false, webSearch: false, webFetch: true }
    const intent = { reason: 'revoke source read and web_search' }
    const faulted: PermissionRepository = {
      transaction: <T>(operation: (tx: PermissionTransaction) => T): T => store.repository.transaction(tx => operation({
        get: key => tx.get(key),
        create: (key, value) => tx.create(key, value),
        applied: expected => tx.applied(expected),
        binding: key => tx.binding(key),
        change: (expected, value, nextIntent) => tx.change(
          expected,
          expected.subject === env.subject && expected.revision === 1 && nextIntent?.['reason'] === intent.reason
            ? expected.value
            : value,
          nextIntent,
        ),
      })),
    }
    const permissions = createPermissions({
      repository: faulted,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    assert.deepEqual(await bounded(permissions.recover(), START_LIMIT_MS, 'fault recover'), {
      status: 'applied', subject: env.subject, revision: 1, generation: 1,
    })
    const oldAdmission = permissions.admit()
    assert.ok(oldAdmission)
    const old = bound.current()
    assert.ok(old)
    const failed = await bounded(permissions.replace({ expectedRevision: 1, value: revoked, intent }), 30_000, 'faulted replacement')
    if (failed.status !== 'paused') throw new Error(`expected paused replacement, got ${failed.status}`)
    assert.equal(failed.accepted, false)
    assert.equal(failed.unknown, true)
    assert.ok(failed.reason.length > 0)
    const faultedDurable = revokeExpectedDurable({})
    const closeEvents = ['prepare:1:1', 'activate:1:1', 'close:1:1']
    assert.equal(permissions.isCurrent(oldAdmission), false)
    assert.equal(permissions.admit(), null)
    assert.equal(bound.current(), null)
    assert.deepEqual(bound.events, closeEvents)
    assertDurable(store, env.subject, faultedDurable)
    await assert.rejects(
      old.session.run(sendCall(old.context, 'fault-old-send', "printf 'stale=blocked\\n'\n")),
      /session closed/,
    )
    store.close()
    store = openStore({ home: env.home, workspace: env.fx.workspace, mode: 'resume', expectedInstanceId: instanceId })
    assertDurable(store, env.subject, faultedDurable)
    const restarted = createPermissions({
      repository: store.repository,
      runtime: bound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    const recovery = await bounded(restarted.recover(), START_LIMIT_MS, 'fault durable recovery')
    // The malformed CAS was rejected inside SQLite, before the request was accepted.
    // A new owner must see the original authority, never a revision-only update.
    assert.deepEqual(recovery, { status: 'applied', subject: env.subject, revision: 1, generation: 2 })
    assert.ok(restarted.admit())
    assertDurable(store, env.subject, { ...faultedDurable, leaseRevision: 2 })
    assert.equal(permissions.isCurrent(oldAdmission), false)
  } finally {
    await closeRevokeCase(store, bound)
  }
})

test('persisted revocation survives a full restart and keeps the old background shell fenced', async () => {
  await verifyWebRestart(true, false)
  await verifyWebRestart(false, true)
})

async function verifyWebRestart(webSearch: boolean, webFetch: boolean) {
  const env = await openRevokeCase('revoke-restart')
  const restartInstanceId = env.store.instanceId
  let restartStore = env.store
  let restartStoreOpen = true
  let oldBound: BoundRuntime | null = null
  let freshBound: BoundRuntime | null = null
  try {
    oldBound = sessionFor(env)
    const oldGate = createPermissions({
      repository: restartStore.repository,
      runtime: oldBound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    assert.deepEqual(await bounded(oldGate.recover(), START_LIMIT_MS, 'restart initial recovery'), {
      status: 'applied', subject: env.subject, revision: 1, generation: 1,
    })
    const oldAdmission = oldGate.admit()
    assert.ok(oldAdmission)
    const oldSession = oldBound.current()
    assert.ok(oldSession)
    assert.equal(oldSession.generation, oldAdmission.generation)
    const oldContext = oldSession.context
    assert.equal(authorizeWeb({ context: oldContext, snapshot: oldSession.snapshot, web: WEB_KEYS }, 'web_search'), true)
    assert.equal(authorizeWeb({ context: oldContext, snapshot: oldSession.snapshot, web: WEB_KEYS }, 'web_fetch'), true)
    const readyMarker = join(env.fx.out, 'restart-ready')
    const beatMarker = join(env.fx.out, 'restart-beat')
    const background = `printf ready > '${readyMarker}'; i=0; while [ "$i" -lt 10000 ]; do printf x >> '${beatMarker}'; '${env.programs.sleep}' 0.02; i=$((i+1)); done &\n`
    assert.deepEqual(
      await bounded(oldSession.session.run(sendCall(oldContext, 'restart-background-start', background)), START_LIMIT_MS, 'restart background shell'),
      SENT,
    )
    await waitFor(async () => (await sizeOf(readyMarker)) === 5, 5_000, 'restart background shell ready')
    await waitFor(async () => (await sizeOf(beatMarker)) > 0, 5_000, 'restart background heartbeat')
    const firstBeat = await sizeOf(beatMarker)
    await waitFor(async () => (await sizeOf(beatMarker)) > firstBeat, 5_000, 'restart background heartbeat progress')
    const runningAt = await sizeOf(beatMarker)
    await delay(150)
    assert.ok((await sizeOf(beatMarker)) > runningAt, 'restart background shell must be running before revocation')
    const replaced = await bounded(oldGate.replace({
      expectedRevision: 1,
      value: { open: true, allowSource: true, webSearch, webFetch },
      intent: { reason: webSearch ? 'revoke web_fetch before restart' : 'revoke web_search before restart' },
    }), 30_000, 'restart persisted replacement')
    assert.deepEqual(replaced, { status: 'applied', subject: env.subject, revision: 2, generation: 2 })
    assert.equal(oldGate.isCurrent(oldAdmission), false)
    const switchedSession = oldBound.current()
    assert.ok(switchedSession)
    assert.equal(switchedSession.revision, 2)
    assert.equal(switchedSession.generation, 2)
    assert.equal(authorizeWeb({ context: switchedSession.context, snapshot: switchedSession.snapshot, web: WEB_KEYS }, 'web_search'), webSearch)
    assert.equal(authorizeWeb({ context: switchedSession.context, snapshot: switchedSession.snapshot, web: WEB_KEYS }, 'web_fetch'), webFetch)
    const stoppedAt = await sizeOf(beatMarker)
    await delay(350)
    assert.equal(await sizeOf(beatMarker), stoppedAt, 'old background shell must stop before persistence')
    await assert.rejects(
      oldSession.session.run(sendCall(oldContext, 'restart-stale-send', "printf 'stale=blocked\\n'\n")),
      /session closed/,
    )
    const appliedState = revokeExpectedDurable({
      revision: 2, appliedRevision: 2, webSearch, webFetch, leaseRevision: 2, leasePolicyRevision: 2,
    })
    assertDurable(restartStore, env.subject, appliedState)
    await oldBound.dispose()
    restartStoreOpen = false
    restartStore.close()
    restartStore = openStore({
      home: env.home,
      workspace: env.fx.workspace,
      mode: 'resume',
      expectedInstanceId: restartInstanceId,
    })
    restartStoreOpen = true
    assert.equal(restartStore.instanceId, restartInstanceId)
    assertDurable(restartStore, env.subject, appliedState)
    freshBound = sessionFor(env)
    const freshGate = createPermissions({
      repository: restartStore.repository,
      runtime: freshBound.runtime,
      subject: env.subject,
      team: env.team,
      actor: env.actor,
    })
    const recovered = await bounded(freshGate.recover(), START_LIMIT_MS, 'restart fresh recovery')
    assert.deepEqual(recovered, { status: 'applied', subject: env.subject, revision: 2, generation: 3 })
    assert.deepEqual(freshBound.events, ['prepare:2:3', 'activate:2:3'])
    assertDurable(restartStore, env.subject, { ...appliedState, leaseRevision: 3 })
    const freshAdmission = freshGate.admit()
    assert.ok(freshAdmission)
    assert.equal(freshAdmission.revision, 2)
    assert.equal(freshAdmission.generation, 3)
    assert.ok(freshGate.isCurrent(freshAdmission))
    const freshSession = freshBound.current()
    assert.ok(freshSession)
    assert.equal(freshSession.revision, 2)
    assert.equal(freshSession.generation, freshAdmission.generation)
    const freshContext = freshSession.context
    assert.deepEqual(freshSession.session.read(readCall(freshContext, 'restart-fresh-public', 'src/info.txt')), {
      ok: true, value: 'managed-readable\n',
    })
    assert.deepEqual(freshSession.session.read(readCall(freshContext, 'restart-fresh-private', 'src/.secret/private.txt')), {
      ok: false, reason: 'read denied',
    })
    assert.equal(authorizeWeb({ context: freshSession.context, snapshot: freshSession.snapshot, web: WEB_KEYS }, 'web_search'), webSearch)
    assert.equal(authorizeWeb({ context: freshSession.context, snapshot: freshSession.snapshot, web: WEB_KEYS }, 'web_fetch'), webFetch)
    const afterRestart = await sizeOf(beatMarker)
    await delay(350)
    assert.equal(await sizeOf(beatMarker), afterRestart, 'old background job must remain dead after restart')
  } finally {
    await closeRevokeCase(restartStoreOpen ? restartStore : null, freshBound, oldBound)
  }
}

type RevokeRepository = Parameters<typeof createPermissions>[0]['repository']
type RevokeTransaction = Parameters<Parameters<RevokeRepository['transaction']>[0]>[0]
type RevokeRepositoryFault = 'none' | 'refuse-initial' | 'unknown-initial' | 'fail-apply' | 'unknown-apply'
type RevokeRepositoryState = { armed: boolean; fired: boolean }
type RevokeBoundaryProbe = { denyClose: boolean; closeRefused: boolean; calls: string[] }
type RevokeFailureScenario = Readonly<{
  id: string
  repositoryFault: RevokeRepositoryFault
  withholdClose: boolean
  accepted: boolean
  revision: number | null
  generation: number
  beforeRecovery: DurableState
  eventsAfterReplace: readonly string[]
  recoveryRevision: number
  recoveryGeneration: number
  recoveryCalls: readonly string[]
  afterRecovery: DurableState
  allowSourceAfter: boolean
  webSearchAfter: boolean
}>

function revokeFaultedRepository(
  repository: RevokeRepository,
  fault: RevokeRepositoryFault,
  state: RevokeRepositoryState,
): RevokeRepository {
  if (fault === 'none') return repository
  return {
    transaction<Result>(operation: (tx: RevokeTransaction) => Result): Result {
      let applied = false
      let unknown = false
      const result = repository.transaction((tx) => {
        const guarded: RevokeTransaction = {
          ...tx,
          change: (expected, value, intent) => {
            if (state.armed && fault === 'refuse-initial' && intent !== null) {
              state.fired = true
              throw new Error('injected definite pending write refusal')
            }
            const saved = tx.change(expected, value, intent)
            if (state.armed && fault === 'unknown-initial' && intent !== null) {
              state.fired = true
              unknown = true
            }
            return saved
          },
          applied: (expected) => {
            const saved = tx.applied(expected)
            if (state.armed && fault === 'fail-apply') {
              state.fired = true
              throw new Error('injected apply write failure')
            }
            applied = true
            return saved
          },
        }
        const outcome = operation(guarded)
        if (state.armed && fault === 'unknown-apply' && applied) {
          state.fired = true
          unknown = true
        }
        return outcome
      })
      if (unknown) throw new Error('injected lost commit acknowledgement')
      return result
    },
  }
}

function revokeObservedRuntime(runtime: PermissionRuntime, probe: RevokeBoundaryProbe): PermissionRuntime {
  return {
    active: () => runtime.active(),
    close: async (target): Promise<BoundaryResult> => {
      probe.calls.push(`close:${target.revision}:${String(target.generation)}`)
      if (probe.denyClose) {
        probe.closeRefused = true
        return { status: 'unknown', reason: 'injected close proof unavailable' }
      }
      return await runtime.close(target)
    },
    prepare: (input) => {
      probe.calls.push(`prepare:${input.revision}:${input.generation}`)
      return runtime.prepare(input)
    },
    activate: (target) => {
      probe.calls.push(`activate:${target.revision}:${target.generation}`)
      return runtime.activate(target)
    },
  }
}

function revokeExpectedDurable(overrides: Partial<DurableState>): DurableState {
  return {
    revision: 1,
    appliedRevision: 1,
    pending: false,
    open: true,
    allowSource: true,
    webSearch: true,
    webFetch: true,
    leaseRevision: 1,
    leasePolicyRevision: 1,
    ...overrides,
  }
}

const REVOKE_FAILURE_SCENARIOS: readonly RevokeFailureScenario[] = [
  {
    id: 'definite-initial-refusal',
    repositoryFault: 'refuse-initial',
    withholdClose: false,
    accepted: false,
    revision: null,
    generation: 1,
    beforeRecovery: revokeExpectedDurable({}),
    eventsAfterReplace: ['prepare:1:1', 'activate:1:1', 'close:1:1'],
    recoveryRevision: 1,
    recoveryGeneration: 2,
    recoveryCalls: ['close:1:null', 'prepare:1:2', 'activate:1:2'],
    afterRecovery: revokeExpectedDurable({ leaseRevision: 2 }),
    allowSourceAfter: true,
    webSearchAfter: true,
  },
  {
    id: 'unknown-initial-commit',
    repositoryFault: 'unknown-initial',
    withholdClose: false,
    accepted: false,
    revision: null,
    generation: 1,
    beforeRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 1, pending: true, allowSource: false, webSearch: false,
    }),
    eventsAfterReplace: ['prepare:1:1', 'activate:1:1', 'close:1:1'],
    recoveryRevision: 2,
    recoveryGeneration: 2,
    recoveryCalls: ['close:1:null', 'prepare:2:2', 'activate:2:2'],
    afterRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false,
      leaseRevision: 2, leasePolicyRevision: 2,
    }),
    allowSourceAfter: false,
    webSearchAfter: false,
  },
  {
    id: 'accepted-apply-failure',
    repositoryFault: 'fail-apply',
    withholdClose: false,
    accepted: true,
    revision: 2,
    generation: 2,
    beforeRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 1, pending: true, allowSource: false, webSearch: false,
      leaseRevision: 2, leasePolicyRevision: 2,
    }),
    eventsAfterReplace: ['prepare:1:1', 'activate:1:1', 'close:1:1', 'prepare:2:2', 'close:2:2'],
    recoveryRevision: 2,
    recoveryGeneration: 3,
    recoveryCalls: ['close:2:null', 'prepare:2:3', 'activate:2:3'],
    afterRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false,
      leaseRevision: 3, leasePolicyRevision: 2,
    }),
    allowSourceAfter: false,
    webSearchAfter: false,
  },
  {
    id: 'unknown-apply-write',
    repositoryFault: 'unknown-apply',
    withholdClose: false,
    accepted: true,
    revision: 2,
    generation: 2,
    beforeRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false,
      leaseRevision: 2, leasePolicyRevision: 2,
    }),
    eventsAfterReplace: ['prepare:1:1', 'activate:1:1', 'close:1:1', 'prepare:2:2', 'close:2:2'],
    recoveryRevision: 2,
    recoveryGeneration: 3,
    recoveryCalls: ['close:2:null', 'prepare:2:3', 'activate:2:3'],
    afterRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false,
      leaseRevision: 3, leasePolicyRevision: 2,
    }),
    allowSourceAfter: false,
    webSearchAfter: false,
  },
  {
    id: 'unproven-close',
    repositoryFault: 'none',
    withholdClose: true,
    accepted: true,
    revision: 2,
    generation: 1,
    beforeRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 1, pending: true, allowSource: false, webSearch: false,
    }),
    eventsAfterReplace: ['prepare:1:1', 'activate:1:1'],
    recoveryRevision: 2,
    recoveryGeneration: 2,
    recoveryCalls: ['close:1:1', 'prepare:2:2', 'activate:2:2'],
    afterRecovery: revokeExpectedDurable({
      revision: 2, appliedRevision: 2, allowSource: false, webSearch: false,
      leaseRevision: 2, leasePolicyRevision: 2,
    }),
    allowSourceAfter: false,
    webSearchAfter: false,
  },
]

test('revocation storage failures pause without widening and recovery proves cleanup', async () => {
  const tightened: Readonly<Record<string, unknown>> = { open: true, allowSource: false, webSearch: false, webFetch: true }
  const intent: Readonly<Record<string, unknown>> = { reason: 'revoke source read and web_search' }
  for (const scenario of REVOKE_FAILURE_SCENARIOS) {
    const suffix = `revoke-failure-${scenario.id}`
    const env = await openRevokeCase(suffix, suffix)
    let store = env.store
    let storeClosed = false
    let bound: BoundRuntime | null = null
    let recoveredBound: BoundRuntime | null = null
    try {
      bound = sessionFor(env)
      const probe: RevokeBoundaryProbe = { denyClose: false, closeRefused: false, calls: [] }
      const guardedRuntime = revokeObservedRuntime(bound.runtime, probe)
      const runtime = scenario.withholdClose ? guardedRuntime : bound.runtime
      const repositoryState: RevokeRepositoryState = { armed: false, fired: false }
      const permissions = createPermissions({
        repository: revokeFaultedRepository(store.repository, scenario.repositoryFault, repositoryState),
        runtime,
        subject: env.subject,
        team: env.team,
        actor: env.actor,
      })
      const initial = await bounded(permissions.recover(), START_LIMIT_MS, `${scenario.id} initial recover`)
      assert.deepEqual(initial, { status: 'applied', subject: env.subject, revision: 1, generation: 1 }, scenario.id)
      assertDurable(store, env.subject, revokeExpectedDurable({}), scenario.id)
      const oldAdmission = permissions.admit()
      assert.ok(oldAdmission, scenario.id)
      const old = bound.current()
      assert.ok(old, scenario.id)
      assert.equal(old.generation, oldAdmission.generation, scenario.id)
      const oldContext = old.context
      assert.deepEqual(
        old.session.read(readCall(oldContext, `${scenario.id}-before-source`, 'src/info.txt')),
        { ok: true, value: 'managed-readable\n' },
        scenario.id,
      )
      assert.deepEqual(
        old.session.read(readCall(oldContext, `${scenario.id}-before-private`, 'src/.secret/private.txt')),
        { ok: false, reason: 'read denied' },
        scenario.id,
      )
      assert.equal(authorizeWeb({ context: old.context, snapshot: old.snapshot, web: WEB_KEYS }, 'web_search'), true, scenario.id)
      probe.calls.length = 0
      probe.closeRefused = false
      if (scenario.withholdClose) probe.denyClose = true
      repositoryState.armed = true
      const failed = await bounded(
        permissions.replace({ expectedRevision: 1, value: tightened, intent }),
        30_000,
        `${scenario.id} replacement`,
      )
      repositoryState.armed = false
      if (failed.status !== 'paused') throw new Error(`${scenario.id}: expected paused replacement, got ${failed.status}`)
      assert.equal(failed.accepted, scenario.accepted, scenario.id)
      assert.equal(failed.revision, scenario.revision, scenario.id)
      assert.equal(failed.generation, scenario.generation, scenario.id)
      assert.equal(failed.unknown, true, scenario.id)
      assert.ok(failed.reason.length > 0, scenario.id)
      if (scenario.repositoryFault !== 'none') assert.equal(repositoryState.fired, true, scenario.id)
      if (scenario.withholdClose) {
        assert.equal(probe.closeRefused, true, scenario.id)
        assert.deepEqual(probe.calls, ['close:1:1'], scenario.id)
      }
      assert.equal(permissions.isCurrent(oldAdmission), false, scenario.id)
      assert.equal(permissions.admit(), null, scenario.id)
      assertDurable(store, env.subject, scenario.beforeRecovery, scenario.id)
      assert.deepEqual(bound.events, scenario.eventsAfterReplace, scenario.id)
      if (scenario.withholdClose) {
        assert.equal(bound.current()?.generation, 1, scenario.id)
      } else {
        assert.equal(bound.current(), null, scenario.id)
        assert.deepEqual(
          old.session.read(readCall(oldContext, `${scenario.id}-old-stopped`, 'src/info.txt')),
          { ok: false, reason: 'session closed' },
          scenario.id,
        )
      }
      let recoveryGate: ReturnType<typeof createPermissions>
      if (scenario.withholdClose) {
        recoveryGate = createPermissions({
          repository: store.repository,
          runtime: guardedRuntime,
          subject: env.subject,
          team: env.team,
          actor: env.actor,
        })
        probe.calls.length = 0
        probe.closeRefused = false
        const blocked = await bounded(recoveryGate.recover(), START_LIMIT_MS, `${scenario.id} unproven recovery`)
        if (blocked.status !== 'paused') {
          throw new Error(`${scenario.id}: expected unproven recovery pause, got ${blocked.status}`)
        }
        assert.equal(blocked.accepted, false, scenario.id)
        assert.equal(blocked.revision, 2, scenario.id)
        assert.equal(blocked.generation, 1, scenario.id)
        assert.equal(blocked.unknown, true, scenario.id)
        assert.equal(probe.closeRefused, true, scenario.id)
        assert.deepEqual(probe.calls, ['close:1:1'], scenario.id)
        assert.equal(recoveryGate.admit(), null, scenario.id)
        assertDurable(store, env.subject, scenario.beforeRecovery, scenario.id)
        assert.deepEqual(bound.events, scenario.eventsAfterReplace, scenario.id)
        probe.denyClose = false
        probe.calls.length = 0
        const recovered = await bounded(recoveryGate.recover(), START_LIMIT_MS, `${scenario.id} proven recovery`)
        assert.deepEqual(
          recovered,
          { status: 'applied', subject: env.subject, revision: scenario.recoveryRevision, generation: scenario.recoveryGeneration },
          scenario.id,
        )
        assert.deepEqual(probe.calls, scenario.recoveryCalls, scenario.id)
        assert.deepEqual(bound.events, [
          ...scenario.eventsAfterReplace,
          'close:1:1',
          `prepare:${scenario.recoveryRevision}:${scenario.recoveryGeneration}`,
          `activate:${scenario.recoveryRevision}:${scenario.recoveryGeneration}`,
        ], scenario.id)
      } else {
        const identity = store.instanceId
        store.close()
        storeClosed = true
        store = openStore({
          home: env.home,
          workspace: env.fx.workspace,
          mode: 'resume',
          expectedInstanceId: identity,
        })
        storeClosed = false
        assertDurable(store, env.subject, scenario.beforeRecovery, scenario.id)
        recoveredBound = sessionFor(env)
        const recoveryProbe: RevokeBoundaryProbe = { denyClose: false, closeRefused: false, calls: [] }
        recoveryGate = createPermissions({
          repository: store.repository,
          runtime: revokeObservedRuntime(recoveredBound.runtime, recoveryProbe),
          subject: env.subject,
          team: env.team,
          actor: env.actor,
        })
        const recovered = await bounded(recoveryGate.recover(), START_LIMIT_MS, `${scenario.id} cold recovery`)
        assert.deepEqual(
          recovered,
          { status: 'applied', subject: env.subject, revision: scenario.recoveryRevision, generation: scenario.recoveryGeneration },
          scenario.id,
        )
        assert.deepEqual(recoveryProbe.calls, scenario.recoveryCalls, scenario.id)
        assert.deepEqual(recoveredBound.events, [
          `prepare:${scenario.recoveryRevision}:${scenario.recoveryGeneration}`,
          `activate:${scenario.recoveryRevision}:${scenario.recoveryGeneration}`,
        ], scenario.id)
      }
      const activeBound = recoveredBound ?? bound
      const active = activeBound.current()
      assert.ok(active, scenario.id)
      assert.equal(active.revision, scenario.recoveryRevision, scenario.id)
      assert.equal(active.generation, scenario.recoveryGeneration, scenario.id)
      assertDurable(store, env.subject, scenario.afterRecovery, scenario.id)
      assert.deepEqual(
        old.session.read(readCall(oldContext, `${scenario.id}-old-finally-closed`, 'src/info.txt')),
        { ok: false, reason: 'session closed' },
        scenario.id,
      )
      const activeContext = active.context
      assert.deepEqual(
        active.session.read(readCall(activeContext, `${scenario.id}-new-source`, 'src/info.txt')),
        scenario.allowSourceAfter ? { ok: true, value: 'managed-readable\n' } : { ok: false, reason: 'read denied' },
        scenario.id,
      )
      assert.deepEqual(
        active.session.read(readCall(activeContext, `${scenario.id}-new-private`, 'src/.secret/private.txt')),
        { ok: false, reason: 'read denied' },
        scenario.id,
      )
      assert.equal(
        authorizeWeb({ context: active.context, snapshot: active.snapshot, web: WEB_KEYS }, 'web_search'),
        scenario.webSearchAfter,
        scenario.id,
      )
      assert.equal(authorizeWeb({ context: active.context, snapshot: active.snapshot, web: WEB_KEYS }, 'web_fetch'), true, scenario.id)
      const admission = recoveryGate.admit()
      assert.ok(admission, scenario.id)
      assert.equal(admission.revision, scenario.recoveryRevision, scenario.id)
      assert.equal(admission.generation, scenario.recoveryGeneration, scenario.id)
      assert.equal(recoveryGate.isCurrent(admission), true, scenario.id)
      assert.equal(recoveryGate.isCurrent(oldAdmission), false, scenario.id)
      assert.equal(permissions.admit(), null, scenario.id)
      assert.equal(permissions.isCurrent(oldAdmission), false, scenario.id)
    } finally {
      await closeRevokeCase(storeClosed ? null : store, recoveredBound, bound)
    }
  }
})
