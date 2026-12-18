import type { Agent, Binding, Host, HostScope, Product, Registration, WebName, WebPolicy } from './services.ts'
import { createReader } from './tools.ts'

export type { Agent, HostScope, Host, Binding, Product, Registration, WebName, WebPolicy } from './services.ts'

type Release = () => unknown
type Failure = { failed: boolean; error: unknown }
type Claim = Readonly<{ builtins: Record<string, unknown>; key: string; provider: object }>

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function objectValue(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}
function isRelease(value: unknown): value is Release {
  return typeof value === 'function'
}
function requireRelease(value: unknown, label: string): Release {
  if (!isRelease(value)) throw new Error(`missing ${label} disposer`)
  return value
}
async function callRelease(value: Release | undefined): Promise<void> {
  if (value) await value()
}
function recordFailure(failure: Failure, error: unknown): void {
  if (failure.failed) return
  failure.failed = true
  failure.error = error
}
async function attempt(failure: Failure, action: () => unknown): Promise<void> {
  try {
    await action()
  } catch (error) {
    recordFailure(failure, error)
  }
}
function allFunctions(value: Record<string, unknown>, names: readonly string[]): boolean {
  return names.every(name => isRelease(value[name]))
}
function assertHost(value: unknown, withWeb: boolean): asserts value is Host {
  if (!record(value)) throw new Error('invalid host')
  const loader = value.loader
  if (!record(loader)) throw new Error('invalid loader')
  const builtins = loader.builtins
  if (!record(builtins) || !builtins.read || !builtins.group) throw new Error('missing loader builtins')
  if (withWeb && !builtins.webTools) throw new Error('missing web tools builtin')
  const presets = value.agentPresets
  if (!record(presets) || !allFunctions(presets, [
    'register', 'acquireScope', 'mount', 'serviceFor', 'composedPreset', 'presetForSession',
  ])) throw new Error('invalid agent presets')
  const agents = value.agents
  if (!record(agents) || !isRelease(agents.get)) throw new Error('invalid agents')
  const fs = value.fs
  if (!record(fs) || !allFunctions(fs, ['resolve', 'processPath', 'stat'])) throw new Error('invalid fs')
  if (withWeb) {
    const web = value.web
    if (!record(web) || !allFunctions(web, ['search', 'fetch', 'searchReady', 'fetchReady'])) throw new Error('invalid web service')
  }
  const tools = value.tools
  if (!record(tools) || !allFunctions(tools, ['get', 'getAll', 'guard'])) throw new Error('invalid tools')
  if (!isRelease(value.on)) throw new Error('invalid events')
}
function presetId(product: Product): string {
  if (product !== 'guard' && product !== 'team') throw new Error('unsupported product')
  return `dsh-${product}-v040`
}
function claimBuiltin(ctx: Host, id: string, provider: object): Claim {
  const { builtins } = ctx.loader
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const key = `${id.replaceAll('-', '_')}_provider_${globalThis.crypto.randomUUID().replaceAll('-', '')}`
    if (Reflect.has(builtins, key)) continue
    builtins[key] = provider
    if (builtins[key] === provider) return { key, provider, builtins }
    throw new Error('provider installation was shadowed')
  }
  throw new Error('provider name collision')
}
function removeBuiltin(claim: Claim | undefined): void {
  if (!claim) return
  if (claim.builtins[claim.key] === claim.provider) delete claim.builtins[claim.key]
}
function presetDefinition(id: string, providerKey: string, withWeb: boolean): unknown {
  const isolate = withWeb
    ? { fs: true, managedBinding: true, web: true }
    : { fs: true, managedBinding: true }
  const config = [
    { id: 'provider', name: `cordis:${providerKey}` },
    { id: 'native', name: 'cordis:read', config: { read: true, readImage: false, write: false, edit: false } },
    ...(withWeb ? [{ id: 'native-web', name: 'cordis:webTools', config: {} }] : []),
  ]
  return {
    id,
    plugins: [{
      id: 'isolated',
      name: 'cordis:group',
      group: true,
      isolate,
      config,
    }],
  }
}
async function acquireNative(ctx: Host, id: string): Promise<unknown> {
  const scope = await ctx.agentPresets.acquireScope(id)
  try {
    const read = ctx.tools.get('read', scope.key)
    if (read === undefined || read === null) throw new Error('native read unavailable')
    return read
  } finally {
    await scope[Symbol.asyncDispose]()
  }
}

export async function registerPreset(ctx: Host, product: Product, authorizeWeb?: WebPolicy): Promise<Registration> {
  const id = presetId(product)
  if (authorizeWeb !== undefined && typeof authorizeWeb !== 'function') throw new Error('invalid web policy')
  const withWeb = authorizeWeb !== undefined
  assertHost(ctx, withWeb)
  const reader = authorizeWeb === undefined
    ? createReader(ctx, id, product)
    : createReader(ctx, id, product, authorizeWeb)
  let claim: Claim | undefined
  let unregister: Release | undefined
  let selectedHook: Release | undefined
  let disposeHook: Release | undefined
  let open = true
  let cleanupTask: Promise<void> | undefined
  // Cordis may unload the plugin before register() returns its disposer.
  let finishSetup!: () => void
  const initialized = new Promise<void>(resolve => { finishSetup = resolve })

  const dispose = (): Promise<void> => {
    if (cleanupTask) return cleanupTask
    open = false
    const failure: Failure = { failed: false, error: undefined }
    let draining: Promise<boolean>
    try {
      const pending = reader.suspend()
      draining = Promise.resolve(pending).then(
        () => true,
        (error: unknown) => {
          recordFailure(failure, error)
          return false
        },
      )
    } catch (error) {
      recordFailure(failure, error)
      draining = Promise.resolve(false)
    }

    cleanupTask = Promise.resolve().then(async () => {
      await initialized
      const release = unregister
      unregister = undefined
      let unregistered = false
      if (release) {
        try {
          await release()
          unregistered = true
        } catch (error) {
          recordFailure(failure, error)
        }
      }

      const drained = await draining
      if (unregistered && drained) {
        await attempt(failure, () => reader.close())
      }

      const selected = selectedHook
      selectedHook = undefined
      await attempt(failure, () => callRelease(selected))

      const disposed = disposeHook
      disposeHook = undefined
      await attempt(failure, () => callRelease(disposed))

      await attempt(failure, () => {
        const owned = claim
        claim = undefined
        removeBuiltin(owned)
      })

      if (failure.failed) throw failure.error
    })
    void cleanupTask.catch(() => undefined)
    return cleanupTask
  }

  try {
    disposeHook = requireRelease(
      ctx.on('dispose', () => dispose().catch(() => undefined)),
      'dispose hook',
    )
    claim = claimBuiltin(ctx, id, reader.provider)
    unregister = requireRelease(
      await ctx.agentPresets.register(presetDefinition(id, claim.key, withWeb)),
      'preset registration',
    )
    if (!open) throw new Error('registration disposed')
    const native = await acquireNative(ctx, id)
    if (!open) throw new Error('registration disposed')
    reader.install(native)
    selectedHook = requireRelease(
      ctx.on('agent-preset/selected', (agentId: string, selection?: unknown) => {
        if (!open || selection === id) return
        const agent = ctx.agents.get(agentId)
        if (agent) reader.revoke(agent)
      }),
      'selection hook',
    )
    finishSetup()
  } catch (error) {
    finishSetup()
    await dispose().catch(() => undefined)
    throw error
  }

  return Object.freeze({
    id,
    async setup(scope: HostScope, agent: Agent, resolve: (agent: Agent) => Binding): Promise<void> {
      if (!open) throw new Error('registration disposed')
      await ctx.agentPresets.mount(scope, id)
      if (!open) throw new Error('registration disposed')
      const binding = resolve(agent)
      if (!open) throw new Error('registration disposed')
      reader.bind(agent, binding)
    },
    owns(agent: Agent): boolean {
      return open && reader.owns(agent)
    },
    dispose,
  })
}
