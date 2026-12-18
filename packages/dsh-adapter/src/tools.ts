import { webLifetime } from './dispose.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import { openSession } from '@dsh-agent-team/execution'
import type { Agent, Binding, Execution, Host, HostScope, Product, WebName, WebPolicy } from './services.ts'

const DENIED = 'managed read refused', WEB_DENIED = 'managed web refused'
const READ = 'read', FS = 'fs', BINDING = 'managedBinding', WEB = 'web'
const WEB_NAMES: readonly WebName[] = ['web_search', 'web_fetch']

export type Reader = {
  provider: object
  install(native: unknown): void
  bind(agent: Agent, source: Binding): void
  owns(agent: Agent): boolean
  revoke(agent: Agent): void
  suspend(): Promise<void>
  close(): void
}
type Session = ReturnType<typeof openSession>
type Result = Readonly<{ status: 'file'; target: unknown; info: unknown; content: string }>
type Options = { cwd: string; signal?: AbortSignal }
type ManagedFs = Readonly<{
  readRegular(path: string, options: Options): Promise<Result>
  processPath(target: unknown): string
}>
type BindingService = Readonly<{ generation: number; fs: ManagedFs; owns(agent: Agent): boolean }>
type WebRoot = NonNullable<Host['web']>
type WebService = Readonly<WebRoot>
type Generation = Readonly<{
  number: number; state: { active: boolean }; fs: ManagedFs; binding: BindingService
  web?: WebService
}>
type Lease = Readonly<{
  agent: Agent; generation: Generation; workspace: string; context: Binding['context']; key: Binding['key']
  binding: Binding; authorizedWeb: readonly WebName[]; service: string; session: Session; call(): string
  visibility?: () => void
}>
type State = Readonly<{ generation: Generation }>
type Owner = HostScope & Readonly<{ provide(name: string, value: unknown): void }>
type Call = { exec: Execution; live: boolean }

function refuse(): never { throw new Error(DENIED) }
function refuseWeb(): never { throw new Error(WEB_DENIED) }
function present(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function'
}
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function thenable(value: unknown): value is PromiseLike<unknown> {
  return present(value) && typeof (value as { then?: unknown }).then === 'function'
}
function quiet(value: unknown): void {
  try {
    if (typeof value !== 'function') return
    const result = (value as () => unknown)()
    if (thenable(result)) void Promise.resolve(result).then(() => undefined, () => undefined)
  } catch {}
}
function quietClose(session: Session): void { try { session.close() } catch {} }
function proceed(value: unknown): unknown {
  return typeof value === 'function' ? (value as () => unknown)() : undefined
}
function isWebName(value: string): value is WebName {
  return value === 'web_search' || value === 'web_fetch'
}
function hostWebOf(ctx: Host): WebRoot | undefined {
  try {
    const value: unknown = ctx.web
    if (!present(value)) return undefined
    const methods = value as Partial<WebRoot>
    if (typeof methods.search !== 'function' || typeof methods.fetch !== 'function' ||
      typeof methods.searchReady !== 'function' || typeof methods.fetchReady !== 'function') return undefined
    return value as unknown as WebRoot
  } catch { return undefined }
}
function webKey(binding: Binding, name: WebName): Binding['key'] | undefined {
  const map: unknown = binding.web
  if (!record(map)) return undefined
  const key = map[name]
  if (!record(key)) return undefined
  const { source, owner, name: actual } = key
  if (typeof source !== 'string' || !source.length || typeof owner !== 'string' || !owner.length || actual !== name) {
    return undefined
  }
  return key as unknown as Binding['key']
}
function freezeBinding(source: Binding): Binding {
  const key = source.key
  const copiedKey = Object.freeze({ source: key.source, owner: key.owner, name: key.name })
  if (source.web === undefined) {
    return Object.freeze({ context: source.context, snapshot: source.snapshot, key: copiedKey, service: source.service })
  }
  const web: Partial<Record<WebName, Binding['key']>> = {}
  if (record(source.web)) {
    for (const name of WEB_NAMES) {
      const entry = webKey(source, name)
      if (entry) web[name] = Object.freeze({ source: entry.source, owner: entry.owner, name: entry.name })
    }
  }
  return Object.freeze({
    context: source.context, snapshot: source.snapshot, key: copiedKey, service: source.service, web: Object.freeze(web),
  })
}

export function createReader(ctx: Host, id: string, product: Product, authorizeWeb?: WebPolicy): Reader {
  if (!id || (product !== 'guard' && product !== 'team')) throw new Error('invalid managed reader')
  if (authorizeWeb !== undefined && typeof authorizeWeb !== 'function') throw new Error('invalid web policy')
  const calls = webLifetime()
  let suspended = false
  const leases = new Map<Agent, Lease>()
  const states = new WeakMap<Agent, State>()
  const owners = new WeakMap<object, Generation>()
  const dispatch = new AsyncLocalStorage<Call>()
  let closed = false, applied = false, enabled = false, sequence = 0
  let generation: Generation | undefined
  let native: { value: unknown } | undefined
  let stopGuard: unknown, stopExecute: unknown

  function runtime(agent: Agent, gen: Generation): boolean {
    try {
      return ctx.agentPresets.composedPreset(agent.ctx) === id &&
        ctx.agentPresets.presetForSession(agent.session) === id &&
        ctx.agentPresets.serviceFor(agent, FS) === gen.fs &&
        ctx.agentPresets.serviceFor(agent, BINDING) === gen.binding
    } catch { return false }
  }
  function visibleMatches(agent: Agent, webNames: readonly WebName[]): boolean {
    if (native === undefined || ctx.tools.get(READ, agent) !== native.value) return false
    const actual = ctx.tools.getAll(agent).map(tool => tool.name)
    // rc31 exposes Web per agent only after route readiness. The allowed
    // set is an upper bound; an unavailable provider must not disable reads.
    const expected = new Set<string>([READ, ...webNames])
    return actual.includes(READ) && actual.length === new Set(actual).size && actual.every(name => expected.has(name))
  }
  function environment(agent: Agent, gen: Generation, webNames: readonly WebName[]): boolean {
    try { return runtime(agent, gen) && visibleMatches(agent, webNames) } catch { return false }
  }
  function validLease(agent: Agent, lease: Lease): boolean {
    try {
      // rc31 registers the agent only after setup. No tool or model step
      // is admitted until the registry points to this exact instance.
      return ctx.agents.get(agent.session.id) === agent && !closed && generation === lease.generation && lease.generation.state.active &&
        leases.get(agent) === lease && agent.session.header.cwd === lease.workspace &&
        lease.context.subject.product === product && lease.context.subject.session === agent.session.id &&
        environment(agent, lease.generation, lease.authorizedWeb)
    } catch { return false }
  }
  function live(exec: Execution, state: Generation['state']): Lease | undefined {
    if (exec.name !== READ || exec.host || !state.active || closed) return undefined
    const lease = leases.get(exec.agent)
    if (!lease || lease.generation.state !== state || !validLease(exec.agent, lease)) return undefined
    return lease
  }
  function webAllowed(binding: Binding, name: WebName): boolean {
    if (authorizeWeb === undefined) return false
    if (webKey(binding, name) === undefined) return false
    try { return authorizeWeb(binding, name) === true } catch { return false }
  }
  const definitions = new WeakMap<Lease, ReadonlyMap<WebName, unknown>>()
  function pinWeb(lease: Lease): void {
    if (!lease.authorizedWeb.length) return
    const { agent } = lease
    // rc31 makes native Web tools available only when the agent is created.
    // A later registration with the same name cannot inherit this lease.
    const stop = agent.ctx.on('agent/created', () => {
      if (definitions.has(lease) || leases.get(agent) !== lease || !validLease(agent, lease)) return
      const native = new Map<WebName, unknown>()
      for (const name of lease.authorizedWeb) {
        const tool = ctx.tools.get(name, agent)
        if (present(tool)) native.set(name, tool)
      }
      definitions.set(lease, native)
    })
    if (typeof stop !== 'function') refuseWeb()
  }
  function webCall(lease: Lease, state: Generation['state'], exec: Execution, name: WebName): boolean {
    try {
      const gen = lease.generation
      if (authorizeWeb === undefined || gen.web === undefined) return false
      if (!state.active || gen.state !== state || closed) return false
      if (exec.name !== name || exec.host) return false
      if (!present(exec.definition) || definitions.get(lease)?.get(name) !== exec.definition) return false
      if (!validLease(lease.agent, lease)) return false
      if (!lease.authorizedWeb.includes(name) || !webAllowed(lease.binding, name)) return false
      if (ctx.agentPresets.serviceFor(lease.agent, WEB) !== gen.web) return false
      if (ctx.tools.get(name, lease.agent) !== exec.definition) return false
      return hostWebOf(ctx) !== undefined
    } catch { return false }
  }
  function handoff(agent: Agent, old: Generation | undefined): boolean {
    const composed = ctx.agentPresets.composedPreset(agent.ctx)
    const selected = ctx.agentPresets.presetForSession(agent.session)
    const other = product === 'guard' ? 'dsh-team-v040' : 'dsh-guard-v040'
    const foreign = composed === other && selected === other
    const same = composed === id && selected === id
    if (!foreign && !same) return false
    if (same && old?.state.active && generation === old) return false
    const fs = ctx.agentPresets.serviceFor(agent, FS)
    const binding = ctx.agentPresets.serviceFor(agent, BINDING)
    if (!present(fs) || !present(binding)) return false
    if (old && (fs === old.fs || binding === old.binding)) return false
    const next = binding as Partial<BindingService>
    if (next.fs !== fs || !Number.isSafeInteger(next.generation) || !Object.isFrozen(binding) || !Object.isFrozen(fs)) return false
    const owns = next.owns
    return typeof owns === 'function' && (owns as (this: object, agent: Agent) => unknown).call(binding, agent) === true
  }
  async function readRegular(state: Generation['state'], path: string, options: Options): Promise<Result> {
    try {
      const frame = dispatch.getStore()
      const exec = frame?.exec
      if (!frame || !frame.live || !exec || !state.active || closed || exec.name !== READ || exec.host ||
        typeof path !== 'string' || !path.length) refuse()
      const lease = live(exec, state)
      if (!lease || options.cwd !== lease.workspace || options.signal?.aborted) refuse()
      const signal = options.signal, callId = lease.call(), deadline = Date.now() + 30_000
      const target = signal === undefined
        ? await ctx.fs.resolve(path, { cwd: options.cwd })
        : await ctx.fs.resolve(path, { cwd: options.cwd, signal })
      if (live(exec, state) !== lease || !frame.live || signal?.aborted) refuse()
      const canonical = ctx.fs.processPath(target)
      if (typeof canonical !== 'string' || !canonical.length) refuse()
      const info = await ctx.fs.stat(target, signal)
      if (live(exec, state) !== lease || !frame.live || signal?.aborted) refuse()
      const result = lease.session.read({
        context: lease.context, key: lease.key, service: lease.service, callId, target: canonical, deadline,
      })
      if (!result.ok || typeof result.value !== 'string' || live(exec, state) !== lease || !frame.live) refuse()
      return { status: 'file', target, info, content: result.value }
    } catch { throw new Error(DENIED) }
  }
  function release(agent: Agent, lease: Lease): void {
    if (leases.get(agent) !== lease) return
    leases.delete(agent)
    void calls.revoke(lease)
    if (lease.visibility) quiet(lease.visibility)
    quietClose(lease.session)
  }
  function revokeGeneration(gen: Generation): void {
    for (const lease of [...leases.values()]) if (lease.generation === gen) release(lease.agent, lease)
  }
  function revoke(agent: Agent): void {
    const lease = leases.get(agent)
    if (lease) release(agent, lease)
  }
  function guard(exec: Execution): string | undefined {
    if (!enabled || closed) return undefined
    try {
      const agent = exec.agent
      if (!present(agent)) return DENIED
      const webName = isWebName(exec.name) ? exec.name : undefined
      const lease = leases.get(agent)
      if (lease) {
        if (!validLease(agent, lease)) {
          if (handoff(agent, lease.generation)) return undefined
          return webName === undefined ? DENIED : WEB_DENIED
        }
        if (webName !== undefined) return webCall(lease, lease.generation.state, exec, webName) ? undefined : WEB_DENIED
        if (exec.name === READ) return exec.host ? DENIED : undefined
        return 'managed session allows only native read'
      }
      const state = states.get(agent)
      if (state) {
        if (handoff(agent, state.generation)) return undefined
        return webName === undefined ? DENIED : WEB_DENIED
      }
      if (handoff(agent, undefined)) return undefined
      const gen = generation
      const active = gen !== undefined && gen.state.active
      try {
        const fs = ctx.agentPresets.serviceFor(agent, FS)
        const binding = ctx.agentPresets.serviceFor(agent, BINDING)
        const web = authorizeWeb === undefined ? undefined : ctx.agentPresets.serviceFor(agent, WEB)
        const fsOwner = present(fs) ? owners.get(fs) : undefined
        const bindOwner = present(binding) ? owners.get(binding) : undefined
        const webOwner = present(web) ? owners.get(web) : undefined
        if (fsOwner !== undefined || bindOwner !== undefined || webOwner !== undefined) {
          return webName === undefined ? 'managed read requires a live binding' : WEB_DENIED
        }
        return undefined
      } catch { return active ? DENIED : undefined }
    } catch { return enabled && !closed ? DENIED : undefined }
  }
  function restrictVisibility(agent: Agent, allow: readonly string[]): (() => void) | undefined {
    const tools = (agent.ctx as unknown as { tools?: unknown }).tools
    if (!present(tools)) return undefined
    const restrict = (tools as unknown as { restrict?: unknown }).restrict
    if (typeof restrict !== 'function') return undefined
    const released = Reflect.apply(restrict, tools, [{ allow }])
    if (typeof released !== 'function') throw new Error('managed visibility has no disposer')
    return () => quiet(released)
  }
  function activate(gen: Generation, agent: Agent, source: Binding): void {
    let session: Session | undefined
    let visibility: (() => void) | undefined
    try {
      if (closed || generation !== gen || !gen.state.active || !native || leases.has(agent) || states.has(agent)) refuse()
      const cwd = agent.session.header.cwd, { context, key, service } = source
      if (typeof cwd !== 'string' || !cwd.length || typeof service !== 'string' || !service.length ||
        typeof agent.session.id !== 'string' || !agent.session.id.length || context.subject.product !== product ||
        context.subject.session !== agent.session.id || context.workspace !== cwd || key.name !== READ ||
        typeof key.source !== 'string' || !key.source.length || typeof key.owner !== 'string' || !key.owner.length) refuse()
      if (!runtime(agent, gen)) refuse()
      const binding = freezeBinding(source)
      const allowedWeb: WebName[] = []
      if (authorizeWeb !== undefined) {
        if (gen.web === undefined) refuse()
        for (const name of WEB_NAMES) if (webAllowed(binding, name)) allowedWeb.push(name)
        visibility = restrictVisibility(agent, [READ, ...allowedWeb])
        if (!visibility) refuseWeb()
      }
      if (!environment(agent, gen, allowedWeb)) refuse()
      session = openSession(context, binding.snapshot)
      let calls = 0
      const nextCallId = (): string => {
        if (calls >= Number.MAX_SAFE_INTEGER) refuse()
        return `managed-read-${++calls}`
      }
      const created: Lease = Object.freeze({
        agent, generation: gen, workspace: cwd, context, key: binding.key, binding,
        authorizedWeb: Object.freeze(allowedWeb.slice()), service, session, call: nextCallId,
        ...(visibility === undefined ? {} : { visibility }),
      })
      pinWeb(created)
      let armed = false
      agent.ctx.effect(() => () => { release(agent, created) })
      const unpin = agent.ctx.on('agent/pre-step', (...args: unknown[]): unknown => {
        if (!armed) return proceed(args[args.length - 1])
        try {
          const current = leases.get(agent)
          if (current !== undefined && validLease(agent, current)) return proceed(args[args.length - 1])
          if (handoff(agent, created.generation)) return proceed(args[args.length - 1])
        } catch { return { kind: 'reject' } }
        return { kind: 'reject' }
      })
      if (typeof unpin !== 'function') throw new Error('managed pin has no disposer')
      states.set(agent, Object.freeze({ generation: gen }))
      leases.set(agent, created)
      armed = true
      visibility = undefined
    } catch {
      const registered = states.get(agent)
      if (registered?.generation === gen) states.delete(agent)
      const current = leases.get(agent)
      if (current && current.generation === gen) leases.delete(agent)
      if (session) quietClose(session)
      if (visibility) visibility()
      refuse()
    }
  }
  function owns(agent: Agent): boolean {
    const lease = leases.get(agent)
    return lease !== undefined && validLease(agent, lease)
  }
  function apply(owner: Owner): void {
    if (closed || suspended || applied) throw new Error('managed reader already applied')
    applied = true
    const state = { active: true }, number = ++sequence
    const fs: ManagedFs = Object.freeze({
      readRegular: (path: string, options: Options): Promise<Result> => readRegular(state, path, options),
      processPath: (target: unknown): string => ctx.fs.processPath(target),
    })
    const binding: BindingService = Object.freeze({
      generation: number, fs, owns: (agent: Agent): boolean => owns(agent),
    })
    let owned: Generation | undefined
    let web: WebService | undefined
    if (authorizeWeb !== undefined) {
      const host = hostWebOf(ctx)
      if (host === undefined) throw new Error('native web unavailable')
      const callWeb = (name: WebName, args: unknown[]): unknown => {
        const current = owned
        if (current === undefined || current.state !== state || !state.active || closed) refuseWeb()
        const frame = dispatch.getStore()
        if (frame === undefined || !frame.live) refuseWeb()
        const exec = frame.exec
        if (!present(exec.agent)) refuseWeb()
        const lease = leases.get(exec.agent)
        if (lease === undefined || lease.generation !== current || !webCall(lease, state, exec, name)) refuseWeb()
        const target = hostWebOf(ctx)
        if (target === undefined) refuseWeb()
        const method = name === 'web_search' ? target.search : target.fetch
        if (typeof method !== 'function') refuseWeb()
        if (args.length > 2) refuseWeb()
        return calls.run(lease, args[1], signal => Reflect.apply(method, target, [args[0], signal]))
      }
      web = Object.freeze({
        searchReady: (...args: unknown[]) => state.active && !closed ? hostWebOf(ctx)?.searchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
        fetchReady: (...args: unknown[]) => state.active && !closed ? hostWebOf(ctx)?.fetchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
        search: (...args: unknown[]): unknown => callWeb('web_search', args),
        fetch: (...args: unknown[]): unknown => callWeb('web_fetch', args),
      })
    }
    const gen: Generation = Object.freeze({
      number, state, fs, binding,
      ...(web === undefined ? {} : { web }),
    })
    owned = gen
    generation = gen
    owners.set(fs, gen)
    owners.set(binding, gen)
    if (web !== undefined) owners.set(web, gen)
    const releaseGen = (): void => {
      state.active = false
      if (generation === gen) generation = undefined
      if (owned === gen) owned = undefined
      revokeGeneration(gen)
    }
    try {
      owner.provide(FS, fs)
      owner.provide(BINDING, binding)
      if (web !== undefined) owner.provide(WEB, web)
      owner.effect(() => releaseGen)
    } catch (error) {
      releaseGen()
      throw error
    }
  }
  function install(value: unknown): void {
    if (closed || native !== undefined) throw new Error('managed reader already installed')
    if (!present(value)) refuse()
    if (authorizeWeb && !hostWebOf(ctx)) refuseWeb()
    let guardArmed = false, executeArmed = false, first: unknown
    try {
      first = ctx.tools.guard((exec: Execution): string | undefined => guardArmed ? guard(exec) : undefined)
      if (typeof first !== 'function') throw new Error('managed guard has no disposer')
      const second = ctx.on('tools/execute', (exec, next) => {
        if (!enabled || closed || !executeArmed) return next()
        const call: Call = { exec, live: true }
        return dispatch.run(call, async () => {
          try { return await next() } finally { call.live = false }
        })
      })
      if (typeof second !== 'function') throw new Error('managed event has no disposer')
      guardArmed = executeArmed = true
      native = { value }

      stopGuard = first
      stopExecute = second
      enabled = true
    } catch (error) {
      guardArmed = executeArmed = false

      quiet(first)
      throw error
    }
  }
  function bind(agent: Agent, source: Binding): void {
    const gen = generation
    if (!gen) refuse()
    activate(gen, agent, source)
  }
  function suspend(): Promise<void> {
    suspended = true
    if (generation) generation.state.active = false
    return calls.suspend()
  }
  function close(): void {
    if (closed) return
    closed = true
    enabled = false
    if (generation) {
      const gen = generation
      generation = undefined
      gen.state.active = false
      revokeGeneration(gen)
    }
    for (const lease of [...leases.values()]) release(lease.agent, lease)
    const previousGuard = stopGuard, previousExecute = stopExecute
    stopGuard = stopExecute = undefined
    native = undefined

    quiet(previousExecute)
    quiet(previousGuard)
  }
  const provider = Object.freeze({ apply })
  return Object.freeze({ provider, install, bind, owns, revoke, suspend, close })
}
