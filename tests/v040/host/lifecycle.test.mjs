/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"lifecycle","evidence":["test:pass"],"tests":[
  ["v040-r51-lifecycle-1","bare apply installs one lifecycle hook and recovers after dispose or hook errors","A bare probe must release its registration, including after an interrupted installation"],
  ["v040-r51-lifecycle-2","invalid host and config stop, repair and re-enable in the same process","No invalid setup reaches preset registration and correction is effective in the same host"],
  ["v040-r51-lifecycle-3","startup needs no UI, rejects duplicates, and reloads after stop","The session preset is unique and available after an explicit restart"],
  ["v040-r51-lifecycle-4","late async cancellation and cleanup errors unwind and retry","Late completion cannot restore a closed registration and releases are retried"],
  ["v040-r51-lifecycle-5","host unload stops the active controller and releases the preset","Host unload removes the provider and releases the preset exactly once"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { RC31_HOST } from '../../paths.mjs'
import { createRequire } from 'node:module'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { apply, inject, registerManaged, startTeam } from '../../../packages/runtime/src/composition/team.ts'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const ENV_KEYS = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']

async function installHost(ctx, home) {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({
    id: 'standard',
    plugins: [{ id: 'native', name: 'cordis:read', config: readOnly }],
  })
  const workspaceRegistry = createRequire(load.resolve('@deepseek-ai/dsh-agent'))('@deepseek-ai/dsh-workspace')
  const storage = name => createRequire(new URL('../../../' + RC31_HOST.treeRel + '/packages/storage/' + name + '/package.json', import.meta.url))('@deepseek-ai/dsh-' + name)
  await ctx.plugin(storage('storage').default)
  await ctx.plugin(storage('storage-sqlite'), { path: join(home, 'workspace.sqlite') })
  await ctx.plugin(storage('storage-domain'), { backend: 'sqlite' })
  await ctx.plugin(workspaceRegistry.default ?? workspaceRegistry)
}

function observeRegistrations(ctx) {
  const presets = ctx.agentPresets
  const original = presets.register
  const entries = []
  const log = []
  let attempts = 0
  presets.register = async function registerPresetCall(definition) {
    attempts += 1
    const release = await Reflect.apply(original, presets, [definition])
    if (typeof release !== 'function') throw new TypeError('preset registration did not return a disposer')
    const entry = { id: definition?.id, definition, disposals: 0, disposed: false }
    entries.push(entry)
    return async () => {
      entry.disposals += 1
      log.push('preset')
      await Reflect.apply(release, undefined, [])
      entry.disposed = true
    }
  }
  return {
    entries,
    log,
    get attempts() { return attempts },
    restore() { presets.register = original },
  }
}

function providerOf(entry) {
  const group = entry.definition?.plugins?.[0]
  const name = group?.config?.[0]?.name
  assert.equal(typeof name, 'string')
  assert.match(name, /^cordis:/)
  return name.slice('cordis:'.length)
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function waitFor(check, label) {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (check()) return
    await new Promise(resolve => setImmediate(resolve))
  }
  assert.fail('timed out waiting for ' + label)
}

test('bare apply installs one lifecycle hook and recovers after dispose or hook errors', () => {
  const calls = []
  const bare = {
    on(event, callback) {
      calls.push({ event, callback })
    },
  }
  assert.equal(apply(bare), undefined)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].event, 'dispose')
  assert.equal(typeof calls[0].callback, 'function')
  assert.throws(() => apply(bare), /already active/)
  assert.equal(calls.length, 1)

  calls[0].callback()
  assert.equal(apply(bare), undefined)
  assert.equal(calls.length, 2)
  calls[0].callback()
  assert.throws(() => apply(bare), /already active/)
  assert.equal(calls.length, 2)
  calls[1].callback()
  assert.equal(apply(bare), undefined)
  assert.equal(calls.length, 3)

  let fail = true
  const repairedCalls = []
  const recovering = {
    on(event, callback) {
      if (fail) {
        fail = false
        throw new Error('dispose hook failed')
      }
      repairedCalls.push({ event, callback })
    },
  }
  assert.throws(() => apply(recovering), /dispose hook failed/)
  assert.equal(repairedCalls.length, 0)
  assert.equal(apply(recovering), undefined)
  assert.equal(repairedCalls.length, 1)
  assert.equal(repairedCalls[0].event, 'dispose')
  repairedCalls[0].callback()
  assert.equal(apply(recovering), undefined)
  assert.equal(repairedCalls.length, 2)
})

async function withHost(run) {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  const home = await newHome('host-lifecycle')
  Object.assign(process.env, {
    HOME: home,
    TMPDIR: home,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, '.agents'),
  })
  let observer
  let ctx

  try {
    const { Context } = load('@deepseek-ai/cordis')
    ctx = new Context()
    const install = async () => {
      await installHost(ctx, home)
      observer = observeRegistrations(ctx)
      return observer
    }
    await run(ctx, home, install)
  } finally {
    try { observer?.restore() } catch {}
    if (ctx !== undefined) {
      try { await ctx.fiber.dispose() } catch {}
    }
    try {
      await rm(await requireHome(home), { recursive: true, force: true })
    } finally {
      for (const key of ENV_KEYS) {
        const value = previous[key]
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
    }
  }
}

test('invalid host and config stop, repair and re-enable in the same process', () => withHost(async (ctx, home, install) => {
  const invalidHost = startTeam(ctx)
  const hostFailure = await invalidHost.ready
  assert.equal(hostFailure.state, 'failed')
  assert.equal(hostFailure.stage, 'start-storage')
  assert.equal(hostFailure.startupError?.code, 'TEAM_HOST_UNSUPPORTED')
  assert.equal(hostFailure.startupError?.phase, 'host')
  assert.equal(invalidHost.state, 'failed')
  assert.equal((await invalidHost.stop()).state, 'failed')
  assert.throws(
    () => invalidHost.runtime,
    error => error?.code === 'TEAM_LIFECYCLE_UNAVAILABLE' && error?.phase === 'lifecycle',
  )

  const observer = await install()

  const invalidConfig = startTeam(ctx, { config: { home, unexpected: true } })
  const configFailure = await invalidConfig.ready
  assert.equal(configFailure.state, 'failed')
  assert.equal(configFailure.stage, 'start-storage')
  assert.equal(configFailure.startupError?.code, 'TEAM_CONFIG_INVALID')
  assert.equal(configFailure.startupError?.phase, 'config')
  assert.equal((await invalidConfig.stop()).state, 'failed')

  const mismatch = startTeam(ctx, { config: { home: join(home, 'wrong-home') } })
  const mismatchFailure = await mismatch.ready
  assert.equal(mismatchFailure.state, 'failed')
  assert.equal(mismatchFailure.stage, 'start-storage')
  assert.equal(mismatchFailure.startupError?.code, 'TEAM_HOME_MISMATCH')
  assert.equal(mismatchFailure.startupError?.phase, 'home')
  assert.equal((await mismatch.stop()).state, 'failed')
  assert.equal(observer.entries.length, 0)
  assert.equal(observer.attempts, 0)

  assert.throws(
    () => startTeam(ctx, { config: { home }, home }),
    error => error?.code === 'TEAM_CONFIG_INVALID' && error?.phase === 'config',
  )
  assert.throws(
    () => startTeam(ctx, { home, startSurface: 'not-a-function' }),
    error => error?.code === 'TEAM_CONFIG_INVALID' && error?.phase === 'config',
  )

  const repaired = startTeam(ctx, { config: { home } })
  assert.deepEqual(await repaired.ready, { state: 'ready', stage: 'complete' })
  assert.equal(observer.entries.length, 1)
  assert.equal(observer.attempts, 1)
  assert.deepEqual(await repaired.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(observer.entries[0].disposals, 1)
}))

test('startup needs no UI, rejects duplicates, and reloads after stop', () => withHost(async (ctx, home, install) => {
  const observer = await install()
  const baseline = observer.entries.length
  const controller = startTeam(ctx)
  assert.deepEqual(await controller.ready, { state: 'ready', stage: 'complete' })
  assert.equal(controller.state, 'ready')
  assert.equal(controller.registration.id, 'dsh-team-v040')
  assert.equal(controller.runtime.registration, controller.registration)
  assert.deepEqual(controller.runtime.diagnostics(), {
    state: 'ready',
    cleanup: 'none',
    home: 'verified',
    storesOpened: 0,
  })

  assert.equal(observer.entries.length, baseline + 1)
  const entry = observer.entries.at(-1)
  assert.equal(entry.id, 'dsh-team-v040')
  assert.equal(entry.definition.name, '团队会话')
  const group = entry.definition.plugins[0]
  assert.equal(group.id, 'isolated')
  assert.equal(group.name, 'cordis:group')
  assert.equal(group.group, true)
  assert.equal(group.isolate.fs, true)
  assert.equal(group.isolate.managedBinding, true)
  const provider = providerOf(entry)
  assert.equal(Object.hasOwn(ctx.loader.builtins, provider), true)
  assert.equal(entry.disposals, 0)

  const activeBuiltins = Object.keys(ctx.loader.builtins).sort()
  const attempts = observer.attempts
  assert.throws(() => startTeam(ctx), /already active/)
  assert.throws(() => apply(ctx), /already active/)
  await assert.rejects(registerManaged(ctx), Error)
  assert.equal(observer.attempts, attempts + 1)
  assert.equal(observer.entries.length, baseline + 1)
  assert.deepEqual(Object.keys(ctx.loader.builtins).sort(), activeBuiltins)
  assert.equal(controller.state, 'ready')

  assert.deepEqual(await controller.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(controller.state, 'cancelled')
  assert.equal(entry.disposals, 1)
  assert.equal(Object.hasOwn(ctx.loader.builtins, provider), false)
  assert.deepEqual(observer.log, ['preset'])
  assert.deepEqual(await controller.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(entry.disposals, 1)
  assert.throws(
    () => controller.runtime,
    error => error?.code === 'TEAM_DISPOSED' && error?.phase === 'lifecycle',
  )

  const reloaded = startTeam(ctx, { home })
  assert.ok(reloaded)
  assert.deepEqual(await reloaded.ready, { state: 'ready', stage: 'complete' })
  assert.equal(observer.entries.length, baseline + 2)
  const reloadEntry = observer.entries.at(-1)
  const reloadProvider = providerOf(reloadEntry)
  assert.notEqual(reloadProvider, provider)
  assert.equal(Object.hasOwn(ctx.loader.builtins, reloadProvider), true)
  assert.equal(reloadEntry.disposals, 0)
  assert.deepEqual(await reloaded.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(reloadEntry.disposals, 1)
  assert.equal(Object.hasOwn(ctx.loader.builtins, reloadProvider), false)
  assert.deepEqual(observer.log, ['preset', 'preset'])
}))

test('late async cancellation and cleanup errors unwind and retry', () => withHost(async (ctx, home, install) => {
  const observer = await install()
  const baseline = observer.entries.length
  const gate = deferred()
  const started = deferred()
  const controller = startTeam(ctx, {
    home,
    startSurface: async () => {
      started.resolve()
      await gate.promise
      return () => { observer.log.push('surface') }
    },
  })
  await started.promise
  assert.equal(controller.state, 'starting')
  assert.equal(controller.status().stage, 'start-surface')
  assert.equal(observer.entries.length, baseline + 1)
  const entry = observer.entries.at(-1)
  const provider = providerOf(entry)
  assert.equal(Object.hasOwn(ctx.loader.builtins, provider), true)
  assert.equal(entry.disposals, 0)

  let settled = false
  const stopping = controller.stop()
  stopping.then(() => { settled = true }, () => { settled = true })
  await Promise.resolve()
  assert.equal(settled, false)
  assert.equal(controller.state, 'cancelling')
  assert.equal(entry.disposals, 0)
  gate.resolve()
  assert.deepEqual(await stopping, { state: 'cancelled', stage: 'complete' })
  assert.equal(entry.disposals, 1)
  assert.equal(Object.hasOwn(ctx.loader.builtins, provider), false)
  assert.deepEqual(observer.log, ['surface', 'preset'])

  const rejectGate = deferred()
  const rejectStarted = deferred()
  const lateError = new Error('late surface failure')
  const rejected = startTeam(ctx, {
    home,
    startSurface: async () => {
      rejectStarted.resolve()
      await rejectGate.promise
      throw lateError
    },
  })
  await rejectStarted.promise
  const rejectedEntry = observer.entries.at(-1)
  const cancelRejected = rejected.stop()
  await Promise.resolve()
  assert.equal(rejected.state, 'cancelling')
  rejectGate.reject(lateError)
  assert.deepEqual(await cancelRejected, { state: 'cancelled', stage: 'complete' })
  assert.equal(rejectedEntry.disposals, 1)

  const startError = new Error('surface startup failed')
  const broken = startTeam(ctx, {
    home,
    startSurface: async () => { throw startError },
  })
  const failure = await broken.ready
  assert.equal(failure.state, 'failed')
  assert.equal(failure.stage, 'start-surface')
  assert.equal(failure.startupError, startError)
  assert.equal(broken.state, 'failed')
  const brokenEntry = observer.entries.at(-1)
  assert.equal(brokenEntry.disposals, 1)
  assert.equal((await broken.stop()).state, 'failed')
  assert.equal(brokenEntry.disposals, 1)

  observer.log.length = 0
  let cleanupAttempts = 0
  const cleanupError = new Error('surface cleanup failed')
  const retryBaseline = observer.entries.length
  const retrying = startTeam(ctx, {
    home,
    startSurface: async () => () => {
      cleanupAttempts += 1
      observer.log.push('surface-' + cleanupAttempts)
      if (cleanupAttempts === 1) throw cleanupError
    },
  })
  assert.deepEqual(await retrying.ready, { state: 'ready', stage: 'complete' })
  assert.equal(observer.entries.length, retryBaseline + 1)
  const retryEntry = observer.entries.at(-1)
  const retryProvider = providerOf(retryEntry)
  await assert.rejects(retrying.stop(), error => error === cleanupError)
  assert.equal(retrying.state, 'release-blocked')
  assert.deepEqual(retrying.status(), {
    state: 'release-blocked',
    stage: 'start-surface',
    releaseError: cleanupError,
  })
  assert.equal(cleanupAttempts, 1)
  assert.equal(retryEntry.disposals, 0)
  assert.equal(Object.hasOwn(ctx.loader.builtins, retryProvider), true)
  assert.deepEqual(await retrying.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(cleanupAttempts, 2)
  assert.equal(retryEntry.disposals, 1)
  assert.equal(Object.hasOwn(ctx.loader.builtins, retryProvider), false)
  assert.deepEqual(observer.log, ['surface-1', 'surface-2', 'preset'])
  assert.deepEqual(await retrying.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(cleanupAttempts, 2)
  assert.equal(retryEntry.disposals, 1)
}))

test('host unload stops the active controller and releases the preset', () => withHost(async (ctx, home, install) => {
  const observer = await install()
  const baseline = observer.entries.length
  let controller
  const registration = await ctx.plugin({
    name: 'team-lifecycle-real',
    inject,
    apply(scope) {
      controller = startTeam(scope, { home })
    },
  })
  assert.deepEqual(await controller.ready, { state: 'ready', stage: 'complete' })
  assert.equal(observer.entries.length, baseline + 1)
  const entry = observer.entries.at(-1)
  const provider = providerOf(entry)
  assert.equal(Object.hasOwn(ctx.loader.builtins, provider), true)

  await registration.dispose()
  await waitFor(() => controller.state === 'cancelled' && entry.disposals === 1, 'host unload cleanup')
  assert.equal(entry.disposals, 1)
  assert.deepEqual(await controller.stop(), { state: 'cancelled', stage: 'complete' })
  assert.equal(entry.disposals, 1)
  assert.deepEqual(observer.log, ['preset'])
}))
