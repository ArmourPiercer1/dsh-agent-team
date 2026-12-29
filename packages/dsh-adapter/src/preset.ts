import type { Installation, Agent, Binding, Host, HostScope, Product, Registration, WebPolicy } from './services.ts'
import { createReader } from './tools.ts'
import { skillBinder, type ScopeFactory, type SkillBinding } from './skills.ts'
export type { ScopeFactory, SkillBinding, SkillDefinition, SkillSummary } from './skills.ts'

export { preparePrograms } from './launcher.ts'
export { installedPrograms, temporaryShell } from './services.ts'
export { sessionResults, type Origin } from './results.ts'
export type { DeclaredTool, Installation, Agent, HostScope, Host, Binding, Product, Registration, WebName, WebPolicy } from './services.ts'

type Release = () => unknown
type Failure = { failed: boolean; error: unknown }
type Claim = Readonly<{ builtins: Record<string, unknown>; key: string; provider: object }>
type Condition = () => boolean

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
  if (!record(builtins) || !builtins.group) throw new Error('missing loader group: ' + Object.keys(builtins ?? {}).join(','))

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
function presetName(product: Product): string {
  return product === 'guard' ? '受限会话' : '团队会话'
}
function conditionFrom(source: Binding): Condition | undefined {
  if (!record(source)) throw new Error('invalid managed binding')
  const value: unknown = source.current
  if (value === undefined) return undefined
  if (typeof value !== 'function') throw new Error('invalid binding condition')
  return value as Condition
}
function conditionHolds(condition: Condition): boolean {
  try {
    return Reflect.apply(condition, undefined, []) === true
  } catch {
    return false
  }
}
function trustedAgent(ctx: Host, agent: Agent): boolean {
  try {
    if (!record(agent)) return false
    const session: unknown = agent.session
    if (!record(session)) return false
    const sessionId = session.id
    if (typeof sessionId !== 'string' || !sessionId.length) return false
    if (!record(session.header)) return false
    if (!objectValue(agent.ctx)) return false
    return ctx.agents.get(sessionId) === agent
  } catch {
    return false
  }
}
function trustedWorkspace(ctx: Host, agent: Agent): string {
  let registry: unknown
  try {
    registry = ctx.workspaceRegistry
  } catch {
    throw new Error('workspace registry unavailable')
  }
  if (!objectValue(registry)) throw new Error('workspace registry unavailable')
  let list: unknown
  try {
    list = (registry as { list?: unknown }).list
  } catch {
    throw new Error('workspace registry unavailable')
  }
  if (typeof list !== 'function') throw new Error('workspace registry unavailable')
  let entries: unknown
  try {
    entries = Reflect.apply(list, registry, [])
  } catch {
    throw new Error('workspace registry unavailable')
  }
  if (!Array.isArray(entries)) throw new Error('workspace registry unavailable')
  const sessionId = agent.session.id
  const cwd = agent.session.header.cwd
  if (typeof sessionId !== 'string' || !sessionId.length || typeof cwd !== 'string' || !cwd.length) {
    throw new Error('untrusted agent workspace')
  }
  const matches: Record<string, unknown>[] = []
  for (const entry of entries as readonly unknown[]) {
    if (!record(entry)) continue
    const ids = entry.sessionIds
    if (!Array.isArray(ids)) continue
    if (!(ids as readonly unknown[]).includes(sessionId)) continue
    matches.push(entry)
  }
  if (matches.length !== 1) throw new Error('untrusted agent workspace')
  const root = matches[0]
  if (root === undefined || root.path !== cwd) throw new Error('untrusted agent workspace')
  return cwd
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
function presetDefinition(id: string, name: string, providerKey: string, skillKey: string | undefined, skillServiceKey: string | undefined, toolSkillKey: string | undefined, withWeb: boolean, builtins: Record<string, unknown>, programs: Installation | undefined, backendType: string, questions: boolean): unknown {
  const isolate = {
    fs: true,
    managedBinding: true,
    ...(withWeb ? { web: true } : {}),
    ...(skillKey === undefined ? {} : { skills: true }),
  }
  const config = [
    ...(programs?.bash ? [{ id: 'terminals', name: builtins.terminal ? 'cordis:terminal' : '@deepseek-ai/dsh-terminal' }] : []),
    { id: 'provider', name: `cordis:${providerKey}` },
    ...(skillKey === undefined ? [] : [
      { id: 'skill-service', name: skillServiceKey === undefined ? '@deepseek-ai/dsh-skill' : `cordis:${skillServiceKey}` },
      { id: 'tool-skill', name: toolSkillKey === undefined ? '@deepseek-ai/dsh-tool-skill' : `cordis:${toolSkillKey}` },
      { id: 'skills-binder', name: `cordis:${skillKey}` },
    ]),
    { id: 'native', name: builtins.read ? 'cordis:read' : '@deepseek-ai/dsh-tool-fs', config: { read: true, readImage: false, write: true, edit: true, applyPatch: false } },
    ...((programs?.grep || programs?.glob) ? [{ id: 'native-search', name: builtins.fsSearch ? 'cordis:fsSearch' : '@deepseek-ai/dsh-tool-fs-search', config: { sampleOverCapGlobResults: false } }] : []),
    ...(programs?.bash ? [{ id: 'native-pty', name: builtins.bashPersistent ? 'cordis:bashPersistent' : '@deepseek-ai/dsh-tool-bash-persistent', config: { backendType, timeoutMs: 30000, maxOutputChars: 32_768 } }] : []),
    ...(questions ? [{ id: 'native-questions', name: builtins.askUser ? 'cordis:askUser' : '@deepseek-ai/dsh-tool-ask-user', config: { mode: 'timed', timeout: 120 } }] : []),
    ...(withWeb ? [{ id: 'native-web', name: builtins.webTools ? 'cordis:webTools' : '@deepseek-ai/dsh-tool-web', config: {} }] : []),
  ]
  return {
    id,
    name,
    plugins: [{
      id: 'isolated',
      name: 'cordis:group',
      group: true,
      isolate: { ...isolate, ...((programs?.grep || programs?.glob) ? { subprocess: true } : {}), ...(programs?.bash ? { terminals: true } : {}) },
      config,
    }],
  }
}
async function acquireNative(ctx: Host, id: string, programs?: Installation, skills = false, globalSkill?: unknown) {
  const scope = await ctx.agentPresets.acquireScope(id)
  try {
    const read = ctx.tools.get('read', scope.key)
    if (read === undefined || read === null) throw new Error('native read unavailable')
    const definitions = new Map<string, object>()
    for (const name of ['write', 'edit', 'ask_user_question']) {
      const definition = ctx.tools.get(name, scope.key)
      if (objectValue(definition)) definitions.set(name, definition)
    }
    if (skills) {
      const definition = ctx.tools.get('skill', scope.key)
      if (!objectValue(definition)) throw new Error('native skill tool unavailable')
      // A host may expose a global skill tool (the headless profile does). The
      // preset owns its own scoped tool; only fail when the scoped lookup fell
      // back to that global definition instead of shadowing it.
      if (globalSkill !== undefined && globalSkill !== null && definition === globalSkill) {
        throw new Error('SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: a global skill tool conflicts with the isolated Team skill surface')
      }
      definitions.set('skill', definition)
    }
    for (const name of ['grep', 'glob', 'bash'] as const) {
      if (!programs?.[name]) continue
      const tool = ctx.tools.get(name, scope.key)
      if (!objectValue(tool)) throw new Error('native tool unavailable: ' + name)
      definitions.set(name, tool)
    }
    return { read, definitions }
  } finally {
    await scope[Symbol.asyncDispose]()
  }
}

// Cordis traces injected services with a fresh proxy per property read.
// Keep the original receiver and methods for this registration. For plain
// service objects we can additionally detect replacement by identity.
// The lifetime of traced services is bounded by the owning plugin effect.
function protectWeb(ctx: Host, web: Host['web']): () => Host['web'] {
  if (!web) return () => undefined
  const direct = ctx.web === web
  const { search, fetch, searchReady, fetchReady } = web
  const bound = Object.freeze({
    search: search.bind(web), fetch: fetch.bind(web),
    searchReady: searchReady.bind(web), fetchReady: fetchReady.bind(web),
  })
  return () => {
    if (!ctx.web) return undefined
    if (direct && (ctx.web !== web || web.search !== search || web.fetch !== fetch ||
        web.searchReady !== searchReady || web.fetchReady !== fetchReady)) return undefined
    return bound
  }
}

export async function registerPreset(ctx: Host, product: Product, authorizeWeb?: WebPolicy, programs?: Installation, skills?: SkillBinding): Promise<Registration> {
  const id = presetId(product)
  const name = presetName(product)
  if (authorizeWeb !== undefined && typeof authorizeWeb !== 'function') throw new Error('invalid web policy')
  const withWeb = authorizeWeb !== undefined
  assertHost(ctx, withWeb)
  const questions = product === 'team' && ctx.questionsReady === true
  const useSkills = product === 'team' && skills !== undefined
  let globalSkillTool: unknown
  if (useSkills) {
    try {
      const tools = ctx.tools as unknown as { get?: (name: string, scope?: unknown) => unknown }
      globalSkillTool = tools.get?.('skill')
    } catch { globalSkillTool = undefined }
  }

  const conditions = new WeakMap<Agent, Condition>()
  const acquired = new WeakSet<Agent>()
  const allows = (agent: Agent): boolean => {
    const condition = conditions.get(agent)
    return condition === undefined || conditionHolds(condition)
  }
  const stillSelected = (agent: Agent): boolean => {
    try {
      return ctx.agentPresets.composedPreset(agent.ctx) === id &&
        ctx.agentPresets.presetForSession(agent.session) === id
    } catch {
      return false
    }
  }
  const presets = ctx.agentPresets
  const agentPresets: Host['agentPresets'] = {
    register: definition => presets.register(definition),
    acquireScope: scopeId => presets.acquireScope(scopeId),
    mount: (scope, preset) => presets.mount(scope, preset),
    serviceFor: (agent, key) => {
      if (!allows(agent) && stillSelected(agent)) return undefined
      return presets.serviceFor(agent, key)
    },
    composedPreset: scope => presets.composedPreset(scope),
    presetForSession: session => presets.presetForSession(session),
  }
  const on = ((...args: unknown[]): unknown => Reflect.apply(ctx.on, ctx, args)) as unknown as Host['on']
  const web = withWeb ? ctx.web : undefined
  const currentWeb = protectWeb(ctx, web)
  const backendType = id + '-' + globalThis.crypto.randomUUID()
  const readerHost: Host = {
    loader: ctx.loader,
    agentPresets,
    agents: ctx.agents,
    fs: ctx.fs,
    get web() { return currentWeb() },
    get questionsReady() { return questions && ctx.questionsReady === true },
    tools: ctx.tools,
    on,
  }
  const reader = createReader(readerHost, id, product, authorizeWeb, programs, backendType)

  let claim: Claim | undefined
  let skillClaim: Claim | undefined
  let skillServiceClaim: Claim | undefined
  let toolSkillClaim: Claim | undefined
  let unregister: Release | undefined
  let selectedHook: Release | undefined
  let disposeHook: Release | undefined
  let open = true
  let cleanupTask: Promise<void> | undefined
  // Cordis may unload the plugin before register() returns its disposer.
  let finishSetup!: () => void
  const initialized = new Promise<void>(resolve => { finishSetup = resolve })

  function releaseAgent(agent: Agent): void {
    if (!objectValue(agent)) return
    conditions.delete(agent)
    try { reader.revoke(agent) } finally { acquired.delete(agent) }
  }

  function acquire(agent: Agent, source: Binding, creating: boolean): void {
    if (acquired.has(agent)) throw new Error('agent already attached')
    const condition = conditionFrom(source)
    if (condition !== undefined) conditions.set(agent, condition)
    try {
      reader.bind(agent, source, creating)
      acquired.add(agent)
    } catch (error) {
      if (condition !== undefined) conditions.delete(agent)
      throw error
    }
  }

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
      await attempt(failure, () => {
        const owned = skillClaim
        skillClaim = undefined
        removeBuiltin(owned)
      })
      for (const name of ['skillServiceClaim', 'toolSkillClaim'] as const) {
        await attempt(failure, () => {
          const owned = name === 'skillServiceClaim' ? skillServiceClaim : toolSkillClaim
          if (name === 'skillServiceClaim') skillServiceClaim = undefined
          else toolSkillClaim = undefined
          removeBuiltin(owned)
        })
      }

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
    if (useSkills && skills !== undefined) {
      let scopeModule: { createScope?: unknown }
      let skillModule: { default?: unknown }
      let toolModule: unknown
      try {
        scopeModule = await import('@deepseek-ai/dsh-scope') as { createScope?: unknown }
        skillModule = await import('@deepseek-ai/dsh-skill') as { default?: unknown }
        toolModule = await import('@deepseek-ai/dsh-tool-skill')
      } catch {
        throw new Error('SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: required host skill packages are unavailable')
      }
      if (typeof scopeModule.createScope !== 'function' || skillModule.default === undefined || toolModule === undefined) {
        throw new Error('SKILL_HOST_UNSUPPORTED: CORE_SEAM_BLOCKER: required host skill exports are unavailable')
      }
      skillServiceClaim = claimBuiltin(ctx, id + '-skill-service', skillModule.default as object)
      toolSkillClaim = claimBuiltin(ctx, id + '-tool-skill', toolModule as object)
      skillClaim = claimBuiltin(ctx, id + '-skills', skillBinder(skills, scopeModule.createScope as ScopeFactory))
    }
    unregister = requireRelease(
      await ctx.agentPresets.register(presetDefinition(id, name, claim.key, skillClaim?.key, skillServiceClaim?.key, toolSkillClaim?.key, withWeb, claim.builtins, programs, backendType, questions)),
      'preset registration',
    )
    if (!open) throw new Error('registration disposed')
    const native = await acquireNative(ctx, id, programs, useSkills, globalSkillTool)
    if (!open) throw new Error('registration disposed')
    reader.install(native.read, native.definitions)
    selectedHook = requireRelease(
      ctx.on('agent-preset/selected', (agentId: string, selection?: unknown) => {
        if (!open || selection === id) return
        try {
          const agent = ctx.agents.get(agentId)
          if (agent) releaseAgent(agent)
        } catch {}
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
      acquire(agent, binding, true)
    },
    attach(agent: Agent, resolve: (agent: Agent) => Binding): void {
      if (!open) throw new Error('registration disposed')
      if (!trustedAgent(ctx, agent)) throw new Error('untrusted agent')
      if (acquired.has(agent)) throw new Error('agent already attached')
      if (typeof resolve !== 'function') throw new Error('invalid binding resolver')
      trustedWorkspace(ctx, agent)
      let composed: unknown
      let selected: unknown
      try {
        composed = ctx.agentPresets.composedPreset(agent.ctx)
        selected = ctx.agentPresets.presetForSession(agent.session)
      } catch {
        throw new Error('managed preset unavailable')
      }
      if (composed !== id || selected !== id) throw new Error('managed preset not composed')
      const source = resolve(agent)
      if (!open) throw new Error('registration disposed')
      acquire(agent, source, false)
    },
    revoke(agent: Agent): void {
      releaseAgent(agent)
    },
    async retire(agent: Agent): Promise<void> {
      releaseAgent(agent)
      await reader.stopped(agent)
    },
    ready: reader.ready,
    owns(agent: Agent): boolean {
      return open && reader.owns(agent)
    },
    dispose,
  })
}
