import { teamTools, type TeamToolSet } from './team-tools.ts'
import { nativeLifetime, type NativeSession, webLifetime } from './dispose.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Installation, TerminalService, ProgramName, Agent, Binding, Execution, Host, HostScope, Product, WebName, WebPolicy } from './services.ts'

const DENIED = 'managed read refused', WEB_DENIED = 'managed web refused'
const READ = 'read', FS = 'fs', BINDING = 'managedBinding', WEB = 'web'
const WEB_NAMES: readonly WebName[] = ['web_search', 'web_fetch']

export type Reader = {
  provider: object; install(native: unknown, programs: ReadonlyMap<string, object>): void; ready(agent: Agent): Promise<void>;
  bind(agent: Agent, source: Binding, creating: boolean): void
  owns(agent: Agent): boolean; revoke(agent: Agent): void
  stopped(agent: Agent): Promise<void>; suspend(): Promise<void>; close(): void
}
type Result = Readonly<{ status: 'file'; target: unknown; info: unknown; content: string }>
type Options = { cwd: string; signal?: AbortSignal }
type ManagedFs = Readonly<{
  readRegular(path: string, options: Options): Promise<Result>
  processPath(target: unknown): string
}>
type BindingService = Readonly<{ generation: number; fs: ManagedFs; owns(agent: Agent): boolean }>
type WebRoot = NonNullable<Host['web']>
type WebService = Readonly<WebRoot>
type Generation = Readonly<{ number: number; state: { active: boolean }; fs: ManagedFs; binding: BindingService; web?: WebService; subprocess?: object }>
type Lease = Readonly<{
  agent: Agent; generation: Generation; workspace: string; context: Binding['context']; key: Binding['key']; binding: Binding
  team: TeamToolSet
  authorizedWeb: readonly WebName[]; readVisible: boolean; service: string; native: NativeSession; call(): string; visibility?: () => void
}>
type State = Readonly<{ generation: Generation }>
type Owner = HostScope & Readonly<{ terminals?: TerminalService; provide(name: string, value: unknown): void }>
type Call = { exec: Execution; live: boolean; lease: Lease | undefined }

function refuse(): never { throw new Error(DENIED) }
function refuseWeb(): never { throw new Error(WEB_DENIED) }
function present(value: unknown): value is object { return (typeof value === 'object' && value !== null) || typeof value === 'function' }
function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }
function thenable(value: unknown): value is PromiseLike<unknown> { return present(value) && typeof (value as { then?: unknown }).then === 'function' }
function quiet(value: unknown): void {
  try {
    if (typeof value !== 'function') return
    const result = (value as () => unknown)()
    if (thenable(result)) void Promise.resolve(result).then(() => undefined, () => undefined)
  } catch {}
}
function proceed(value: unknown): unknown { return typeof value === 'function' ? (value as () => unknown)() : undefined }
function isWebName(value: string): value is WebName { return value === 'web_search' || value === 'web_fetch' }
function bindingCurrent(binding: Binding): boolean {
  const current = binding.current
  return current === undefined || (typeof current === 'function' && current() === true)
}
function snapshotHasTool(snapshot: unknown, key: Binding['key']): boolean {
  try {
    if (!record(snapshot)) return false
    const tools = snapshot.tools
    if (!Array.isArray(tools)) return false
    for (const item of tools as readonly unknown[]) {
      if (!record(item) || !record(item.capability)) continue
      const actual = item.capability.key
      if (!record(actual)) continue
      if (actual.source === key.source && actual.owner === key.owner && actual.name === key.name) return true
    }
  } catch {}
  return false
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
function webKey(map: unknown, name: WebName): Binding['key'] | undefined {
  if (!record(map)) return undefined
  const key = map[name]
  if (!record(key)) return undefined
  const { source, owner, name: actual } = key
  if (typeof source !== 'string' || !source.length || typeof owner !== 'string' ||
    !owner.length || actual !== name) return undefined
  return key as unknown as Binding['key']
}
function freezeBinding(source: Binding): Binding {
  const key = source.key, current = source.current, sourceWeb: unknown = source.web, admit = source.admit
  if (admit !== undefined && (source.context.subject.product !== 'team' || typeof admit !== 'function')) refuse()
  if (current !== undefined && typeof current !== 'function') refuse()
  const copiedKey = Object.freeze({ source: key.source, owner: key.owner, name: key.name })
  const copy: Binding = {
    context: source.context, snapshot: source.snapshot, key: copiedKey, service: source.service,
    ...(current === undefined ? {} : { current }),
    ...(admit === undefined ? {} : { admit }),
  }
  if (sourceWeb === undefined) return Object.freeze(copy)
  const web: Partial<Record<WebName, Binding['key']>> = {}
  for (const name of WEB_NAMES) {
    const entry = webKey(sourceWeb, name)
    if (entry) web[name] = Object.freeze({ source: entry.source, owner: entry.owner, name: entry.name })
  }
  return Object.freeze({ ...copy, web: Object.freeze(web) })
}

export function createReader(ctx: Host, id: string, product: Product, authorizeWeb?: WebPolicy, programs?: Installation, backendType = id): Reader {
  if (!id || (product !== 'guard' && product !== 'team')) throw new Error('invalid managed reader')
  if (authorizeWeb !== undefined && typeof authorizeWeb !== 'function') throw new Error('invalid web policy')
  const calls = webLifetime(), machines = nativeLifetime(programs)
  let installed: ReadonlyMap<string, object> = new Map()
  let terminals: TerminalService | undefined
  const leases = new Map<Agent, Lease>(), states = new WeakMap<Agent, State>()
  const owners = new WeakMap<object, Generation>(), dispatch = new AsyncLocalStorage<Call>()
  const definitions = new WeakMap<Lease, Map<WebName, unknown>>()
  const pins = new WeakMap<Lease, () => void>()
  let suspended = false, closed = false, applied = false, enabled = false, sequence = 0
  let generation: Generation | undefined, native: { value: unknown } | undefined
  let stopGuard: unknown, stopExecute: unknown, stopPreStep: unknown

  function runtime(agent: Agent, gen: Generation): boolean {
    try {
      return ctx.agentPresets.composedPreset(agent.ctx) === id && ctx.agentPresets.presetForSession(agent.session) === id &&
        ctx.agentPresets.serviceFor(agent, FS) === gen.fs && ctx.agentPresets.serviceFor(agent, BINDING) === gen.binding &&
        (!gen.subprocess || ctx.agentPresets.serviceFor(agent, 'subprocess') === gen.subprocess)
    } catch { return false }
  }
  function visibleMatches(agent: Agent, readVisible: boolean, webNames: readonly WebName[], commands: readonly ProgramName[], team: TeamToolSet, creating = false): boolean {
    if (native === undefined) return false
    const actual = ctx.tools.getAll(agent).map(tool => tool.name)
    const expected = new Set<string>([...webNames, ...commands])
    for (const name of commands) {
      if (!installed.has(name) || ctx.tools.get(name, agent) !== installed.get(name)) return false
    }
    for (const [name, definition] of team.definitions) {
      if (ctx.tools.get(name, agent) !== definition) return false
      expected.add(name)
    }
    if (readVisible) expected.add(READ)
    if (!creating && actual.length !== expected.size) return false
    if (new Set(actual).size !== actual.length || actual.includes(READ) !== readVisible) return false
    if (!actual.every(name => expected.has(name))) return false
    if (readVisible) return ctx.tools.get(READ, agent) === native.value
    return ctx.tools.get(READ, agent) !== native.value
  }
  function environment(agent: Agent, gen: Generation, readVisible: boolean, webNames: readonly WebName[], commands: readonly ProgramName[], team: TeamToolSet): boolean {
    try { return runtime(agent, gen) && visibleMatches(agent, readVisible, webNames, commands, team) } catch { return false }
  }
  function ordinary(agent: Agent): boolean {
    try {
      const composed = ctx.agentPresets.composedPreset(agent.ctx), selected = ctx.agentPresets.presetForSession(agent.session)
      const other = product === 'guard' ? 'dsh-team-v040' : 'dsh-guard-v040'
      return typeof composed === 'string' && composed.length > 0 && composed === selected && composed !== id && composed !== other
    } catch { return false }
  }
  function currentBinding(agent: Agent, lease: Lease): boolean {
    try {
      return ctx.agents.get(agent.session.id) === agent && !closed && generation === lease.generation &&
        lease.generation.state.active && leases.get(agent) === lease && agent.session.header.cwd === lease.workspace &&
        bindingCurrent(lease.binding) && lease.context.subject.product === product &&
        lease.context.subject.session === agent.session.id && environment(agent, lease.generation, lease.readVisible, lease.authorizedWeb, lease.native.programs, lease.team)
    } catch { return false }
  }
  function validLease(agent: Agent, lease: Lease): boolean {
    if (!lease.native.running() || !currentBinding(agent, lease)) return false
    if (lease.authorizedWeb.length === 0) return true
    const pinned = definitions.get(lease)
    if (!pinned || !hostWebOf(ctx)) return false
    try {
      return lease.authorizedWeb.every(name => pinned.has(name) && ctx.tools.get(name, agent) === pinned.get(name))
    } catch { return false }
  }
  function live(exec: Execution, state: Generation['state']): Lease | undefined {
    if (exec.name !== READ || exec.host || !state.active || closed) return undefined
    const lease = leases.get(exec.agent)
    return lease && lease === dispatch.getStore()?.lease && lease.generation.state === state && validLease(exec.agent, lease) ? lease : undefined
  }
  function webAllowed(binding: Binding, name: WebName): boolean {
    const key = webKey(binding.web, name)
    if (authorizeWeb === undefined || key === undefined || !snapshotHasTool(binding.snapshot, key)) return false
    try { return authorizeWeb(binding, name) === true } catch { return false }
  }
  function pinWeb(lease: Lease): void {
    if (!lease.authorizedWeb.length) return
    const { agent } = lease
    const stop = agent.ctx.on('agent/created', () => {
      if (definitions.has(lease) || !currentBinding(agent, lease)) return
      const native = new Map<WebName, unknown>()
      for (const name of lease.authorizedWeb) {
        const tool = ctx.tools.get(name, agent)
        if (!present(tool)) return
        native.set(name, tool)
      }
      definitions.set(lease, native)
    })
    if (typeof stop !== 'function') refuseWeb()
    pins.set(lease, () => Reflect.apply(stop, undefined, []))
  }
  function webCall(lease: Lease, state: Generation['state'], exec: Execution, name: WebName): boolean {
    try {
      const gen = lease.generation
      if (authorizeWeb === undefined || gen.web === undefined || !state.active || gen.state !== state || closed) return false
      if (exec.name !== name || exec.host || !present(exec.definition) || definitions.get(lease)?.get(name) !== exec.definition) return false
      if (!validLease(lease.agent, lease) || !lease.authorizedWeb.includes(name) || !webAllowed(lease.binding, name)) return false
      if (ctx.agentPresets.serviceFor(lease.agent, WEB) !== gen.web || ctx.tools.get(name, lease.agent) !== exec.definition) return false
      return hostWebOf(ctx) !== undefined
    } catch { return false }
  }
  function handoff(agent: Agent, old: Generation | undefined): boolean {
    const composed = ctx.agentPresets.composedPreset(agent.ctx), selected = ctx.agentPresets.presetForSession(agent.session)
    const other = product === 'guard' ? 'dsh-team-v040' : 'dsh-guard-v040'
    const foreign = composed === other && selected === other, same = composed === id && selected === id
    if (!foreign && !same) return false
    if (same && old?.state.active && generation === old) return false
    const fs = ctx.agentPresets.serviceFor(agent, FS), binding = ctx.agentPresets.serviceFor(agent, BINDING)
    if (!present(fs) || !present(binding) || (old && (fs === old.fs || binding === old.binding))) return false
    const next = binding as Partial<BindingService>
    if (next.fs !== fs || !Number.isSafeInteger(next.generation) || !Object.isFrozen(binding) || !Object.isFrozen(fs)) return false
    const owns = next.owns
    return typeof owns === 'function' && (owns as (this: object, agent: Agent) => unknown).call(binding, agent) === true
  }
  function handedOff(agent: Agent, old: Generation | undefined): boolean {
    try { return handoff(agent, old) } catch { return false }
  }
  function ours(agent: Agent): boolean {
    if (agent.session.header.agentPreset === id) return true
    return ctx.agentPresets.composedPreset(agent.ctx) === id || ctx.agentPresets.presetForSession(agent.session) === id
  }
  function admitted(lease: Lease): boolean {
    try { return lease.binding.admit === undefined || lease.binding.admit() === true }
    catch { return false }
  }
  function preStepAllowed(agent: Agent): boolean {
    const lease = leases.get(agent)
    if (lease) return validLease(agent, lease) ? admitted(lease) : handedOff(agent, lease.generation) || ordinary(agent)
    const state = states.get(agent)
    if (state) return handedOff(agent, state.generation) || ordinary(agent)
    return handedOff(agent, undefined) || ordinary(agent) || !ours(agent)
  }
  function onPreStep(args: unknown[]): unknown {
    const next = args[args.length - 1]
    if (!enabled || closed) return proceed(next)
    let allowed: boolean
    try {
      const event = args[0]
      const agent = record(event) ? event.agent : undefined
      if (!record(agent)) return { kind: 'reject' }
      const lease = leases.get(agent as Agent)
      if (lease?.native.terminal) {
        return ready(lease.agent).then(
          () => leases.get(lease.agent) === lease && preStepAllowed(lease.agent) ? proceed(next) : { kind: 'reject' },
          () => ({ kind: 'reject' }),
        )
      }
      allowed = preStepAllowed(agent as Agent)
    } catch { return { kind: 'reject' } }
    return allowed ? proceed(next) : { kind: 'reject' }
  }
  async function readRegular(state: Generation['state'], path: string, options: Options): Promise<Result> {
    try {
      const frame = dispatch.getStore(), exec = frame?.exec
      if (!frame || !frame.live || !exec || !state.active || closed || exec.name !== READ || exec.host ||
        typeof path !== 'string' || !path.length) refuse()
      const lease = live(exec, state), { signal } = options
      if (!lease || !lease.readVisible || options.cwd !== lease.workspace || signal?.aborted) refuse()
      const callId = lease.call(), deadline = Date.now() + 30_000
      const target = signal === undefined
        ? await ctx.fs.resolve(path, { cwd: options.cwd })
        : await ctx.fs.resolve(path, { cwd: options.cwd, signal })
      if (live(exec, state) !== lease || !frame.live || signal?.aborted) refuse()
      const canonical = ctx.fs.processPath(target)
      if (typeof canonical !== 'string' || !canonical.length) refuse()
      const info = await ctx.fs.stat(target, signal)
      if (live(exec, state) !== lease || !frame.live || signal?.aborted) refuse()
      const result = lease.native.session.read({
        context: lease.context, key: lease.key, service: lease.service, callId, target: canonical, deadline,
      })
      if (!result.ok || typeof result.value !== 'string' || live(exec, state) !== lease || !frame.live) refuse()
      return { status: 'file', target, info, content: result.value }
    } catch { throw new Error(DENIED) }
  }
  // Revoke synchronously, then let the activation owner await cleanup for this
  // agent only. Repeated revocation must observe the same outcome.
  const retired = new WeakMap<Agent, Promise<void>>()
  const draining = new Set<Promise<void>>()
  function stopped(agent: Agent): Promise<void> {
    return retired.get(agent) ?? Promise.resolve()
  }
  async function detach(stop?: () => unknown): Promise<void> {
    await stop?.()
  }
  function finish(agent: Agent, parts: Promise<void>[]): void {
    const done = Promise.allSettled([stopped(agent), ...parts]).then(results => {
      const errors = results.flatMap(r => r.status === 'rejected' ? [r.reason] : [])
      if (errors.length) throw new AggregateError(errors, 'managed release incomplete')
    })
    retired.set(agent, done)
    draining.add(done)
    void done.then(() => {
      draining.delete(done)
      if (retired.get(agent) === done) retired.delete(agent)
    }, () => undefined)
  }
  function release(agent: Agent, lease: Lease): void {
    if (leases.get(agent) !== lease) return
    leases.delete(agent)
    const stop = pins.get(lease)
    pins.delete(lease)
    definitions.delete(lease)
    finish(agent, [
      detach(stop), calls.revoke(lease), lease.native.close(), lease.team.release(), detach(lease.visibility),
    ])
  }
  function revokeGeneration(gen: Generation): void {
    for (const lease of [...leases.values()]) if (lease.generation === gen) release(lease.agent, lease)
  }
  function revoke(agent: Agent): void { const lease = leases.get(agent); if (lease) release(agent, lease) }
  function guard(exec: Execution): string | undefined {
    if (!enabled || closed) return undefined
    try {
      const agent = exec.agent
      if (!present(agent)) return DENIED
      const webName = isWebName(exec.name) ? exec.name : undefined, lease = leases.get(agent)
      if (lease) {
        if (!validLease(agent, lease)) {
          if (handoff(agent, lease.generation) || ordinary(agent)) return undefined
          return webName === undefined ? DENIED : WEB_DENIED
        }
        if (!admitted(lease)) return DENIED
        if (webName !== undefined) return webCall(lease, lease.generation.state, exec, webName) ? undefined : WEB_DENIED
        if (exec.name === 'grep' || exec.name === 'bash') {
          return !exec.host && lease.native.programs.includes(exec.name) && exec.definition === installed.get(exec.name)
            ? undefined : 'managed program refused'
        }
        if (exec.name === READ) return lease.readVisible && !exec.host ? undefined : DENIED
        if (product === 'team' && !exec.host && present(exec.definition) &&
          lease.team.definitions.get(exec.name) === exec.definition) return undefined
        return 'managed tool not enabled'
      }
      const state = states.get(agent)
      if (state) {
        if (handoff(agent, state.generation) || ordinary(agent)) return undefined
        return webName === undefined ? DENIED : WEB_DENIED
      }
      if (handoff(agent, undefined)) return undefined
      const gen = generation, active = gen !== undefined && gen.state.active
      try {
        const fs = ctx.agentPresets.serviceFor(agent, FS), binding = ctx.agentPresets.serviceFor(agent, BINDING)
        const web = authorizeWeb === undefined ? undefined : ctx.agentPresets.serviceFor(agent, WEB)
        const fsOwner = present(fs) ? owners.get(fs) : undefined, bindOwner = present(binding) ? owners.get(binding) : undefined
        const webOwner = present(web) ? owners.get(web) : undefined
        if (fsOwner !== undefined || bindOwner !== undefined || webOwner !== undefined) {
          return webName === undefined ? 'managed read requires a live binding' : WEB_DENIED
        }
        return undefined
      } catch { return active ? DENIED : undefined }
    } catch { return enabled && !closed ? DENIED : undefined }
  }
  function restrictVisibility(agent: Agent, allow: readonly string[]): (() => void) | undefined {
    const tools = (agent.ctx as unknown as { tools?: unknown }).tools; if (!present(tools)) return undefined
    const restrict = (tools as unknown as { restrict?: unknown }).restrict
    if (typeof restrict !== 'function') return undefined
    const released = Reflect.apply(restrict, tools, [{ allow }])
    if (typeof released !== 'function') throw new Error('managed visibility has no disposer')
    return () => Reflect.apply(released, undefined, [])
  }
  function activate(gen: Generation, agent: Agent, source: Binding, creating: boolean): void {
    const team = teamTools(ctx, agent, product)
    let machine: NativeSession | undefined, visibility: (() => void) | undefined, created: Lease | undefined, fresh: State | undefined
    try {
      if (closed || generation !== gen || !gen.state.active || !native) refuse()
      const existing = leases.get(agent)
      if (existing) { if (validLease(agent, existing)) refuse(); release(agent, existing) }
      const prior = states.get(agent); if (prior && prior.generation !== gen) refuse()
      const cwd = agent.session.header.cwd, { context, key, service } = source
      if (typeof cwd !== 'string' || !cwd.length || typeof service !== 'string' || !service.length ||
        typeof agent.session.id !== 'string' || !agent.session.id.length || context.subject.product !== product ||
        context.subject.session !== agent.session.id || context.workspace !== cwd || key.name !== READ ||
        typeof key.source !== 'string' || !key.source.length || typeof key.owner !== 'string' || !key.owner.length) refuse()
      if (!runtime(agent, gen)) refuse()
      const binding = freezeBinding(source)
      if (!bindingCurrent(binding)) refuse()
      const readVisible = snapshotHasTool(binding.snapshot, binding.key)
      const allowedWeb: WebName[] = []
      if (authorizeWeb !== undefined) {
        if (gen.web === undefined) refuse()
        for (const name of WEB_NAMES) if (webAllowed(binding, name)) allowedWeb.push(name)
      }
      machine = machines.open(binding, () => created !== undefined && currentBinding(agent, created))
      team.install(source.teamTools)
      // rc31 restrict() applies only to inherited tools. Agent-owned tools are pinned separately.
      const expected = [...(readVisible ? [READ] : []), ...allowedWeb, ...machine.programs]
      if (programs || authorizeWeb !== undefined || !readVisible) {
        visibility = restrictVisibility(agent, expected)
        if (!visibility) {
          if (programs || authorizeWeb !== undefined) refuseWeb()
          refuse()
        }
      }
      // rc31 registers Web definitions on agent/created. Calls and pre-step
      // always require the complete set, even during initial setup.
      if (!runtime(agent, gen) || !visibleMatches(agent, readVisible, allowedWeb, machine.programs, team, creating)) refuse()
      let webTools: Map<WebName, unknown> | undefined
      if (!creating && authorizeWeb !== undefined) {
        webTools = new Map<WebName, unknown>()
        for (const name of allowedWeb) {
          const tool = ctx.tools.get(name, agent)
          if (!present(tool)) refuseWeb()
          webTools.set(name, tool)
        }
      }
      let calls = 0
      const nextCallId = (): string => {
        if (calls >= Number.MAX_SAFE_INTEGER) refuse()
        return `managed-read-${++calls}`
      }
      const next: Lease = Object.freeze({
        agent, team, generation: gen, workspace: cwd, context, key: binding.key, binding,
        authorizedWeb: Object.freeze(allowedWeb.slice()), readVisible, service, native: machine, call: nextCallId,
        ...(visibility === undefined ? {} : { visibility }),
      })
      created = next
      if (!prior) {
        const state: State = { generation: gen }
        states.set(agent, state)
        fresh = state
        agent.ctx.effect(() => () => {
          const current = leases.get(agent); if (current && current.generation === state.generation) release(agent, current)
        })
      }
      leases.set(agent, next)
      if (webTools !== undefined) definitions.set(next, webTools)
      if (creating) pinWeb(next)
      machine = undefined
      visibility = undefined
    } catch {
      const parts: Promise<void>[] = []
      if (created && leases.get(agent) === created) {
        leases.delete(agent)
        definitions.delete(created)
        const stop = pins.get(created)
        pins.delete(created)
        parts.push(detach(stop))
      }
      if (fresh) states.delete(agent)
      if (machine) parts.push(machine.close())
      parts.push(team.release(), detach(visibility))
      finish(agent, parts)
      refuse()
    }
  }
  function owns(agent: Agent): boolean {
    const lease = leases.get(agent)
    return lease !== undefined && validLease(agent, lease)
  }
  function executing(name: ProgramName): Lease {
    const frame = dispatch.getStore()
    if (!frame?.live || frame.exec.name !== name || frame.exec.host || frame.exec.definition !== installed.get(name)) {
      throw new Error('managed program requires a live native dispatch')
    }
    const { agent } = frame.exec
    const lease = leases.get(agent)
    if (!lease || frame.lease !== lease || !validLease(agent, lease) || !lease.native.programs.includes(name)) {
      throw new Error('managed program unavailable')
    }
    return lease
  }

  async function spawnTerminal(spec: unknown): Promise<object> {
    const lease = executing('bash')
    if (!record(spec) || spec.type !== backendType || !lease.native.terminal ||
        spec.owner !== lease.agent || typeof spec.sessionId !== 'string' ||
        (spec.signal instanceof AbortSignal && spec.signal.aborted)) throw new Error('managed terminal refused')
    const owner = lease.agent
    return machines.publish(owner, spec.sessionId, () => {
      const active = executing('bash')
      if (active.agent !== owner) throw new Error('managed terminal belongs to another agent')
      return active.native
    }, () => leases.get(owner)?.native)
  }

  function apply(owner: Owner): void {
    if (closed || suspended || applied) throw new Error('managed reader already applied')
    applied = true
    const state = { active: true }, number = ++sequence
    const fs: ManagedFs = Object.freeze({
      readRegular: (path: string, options: Options): Promise<Result> => readRegular(state, path, options),
      processPath: (target: unknown): string => ctx.fs.processPath(target),
    })
    const binding: BindingService = Object.freeze({ generation: number, fs, owns: (agent: Agent): boolean => owns(agent) })
    let owned: Generation | undefined, web: WebService | undefined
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
        if (lease === undefined || lease !== frame.lease || lease.generation !== current || !webCall(lease, state, exec, name)) refuseWeb()
        const target = hostWebOf(ctx)
        if (target === undefined) refuseWeb()
        const method = name === 'web_search' ? target.search : target.fetch
        if (typeof method !== 'function' || args.length > 2) refuseWeb()
        return calls.run(lease, args[1], signal => Reflect.apply(method, target, [args[0], signal]))
      }
      web = Object.freeze({
        searchReady: (...args: unknown[]) => state.active && !closed ? hostWebOf(ctx)?.searchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
        fetchReady: (...args: unknown[]) => state.active && !closed ? hostWebOf(ctx)?.fetchReady(...args) ?? Promise.resolve(false) : Promise.resolve(false),
        search: (...args: unknown[]): unknown => callWeb('web_search', args),
        fetch: (...args: unknown[]): unknown => callWeb('web_fetch', args),
      })
    }
    const subprocess = programs?.grep ? Object.freeze({
      spawn(spec: unknown) {
        const lease = executing('grep')
        const search = lease.native.search
        if (!state.active || owned !== lease.generation || !search) throw new Error('managed search unavailable')
        return search.spawn(spec)
      },
    }) : undefined
    const gen: Generation = Object.freeze({
      number, state, fs, binding, ...(web ? { web } : {}), ...(subprocess ? { subprocess } : {}),
    })
    owned = gen
    generation = gen
    owners.set(fs, gen); owners.set(binding, gen)
    if (web !== undefined) owners.set(web, gen)
    const releaseGen = (): void => {
      state.active = false
      if (generation === gen) generation = undefined; if (owned === gen) owned = undefined
      revokeGeneration(gen)
    }
    try {
      if (programs?.bash) {
        terminals = owner.terminals
        if (!terminals) throw new Error('preset terminal service unavailable')
        const release = terminals.registerBackend({ type: backendType, spawn: spawnTerminal })
        if (typeof release !== 'function') throw new Error('preset terminal has no disposer')
        owner.effect(() => release)
      }
      if (subprocess) owner.provide('subprocess', subprocess)
      owner.provide(FS, fs)
      owner.provide(BINDING, binding)
      if (web !== undefined) owner.provide(WEB, web)
      owner.effect(() => releaseGen)
    } catch (error) {
      releaseGen()
      throw error
    }
  }
  function install(value: unknown, defs: ReadonlyMap<string, object>): void {
    if (closed || native !== undefined) throw new Error('managed reader already installed')
    if (!present(value)) refuse()
    if (authorizeWeb && !hostWebOf(ctx)) refuseWeb()
    let first: unknown, second: unknown, stepped: unknown
    try {
      first = ctx.tools.guard((exec: Execution): string | undefined => guard(exec))
      if (typeof first !== 'function') throw new Error('managed guard has no disposer')
      second = ctx.on('tools/execute', (exec, next) => {
        if (!enabled || closed) return next()
        const call: Call = { exec, live: true, lease: leases.get(exec.agent) }
        return dispatch.run(call, async () => {
          try { return await next() } finally { call.live = false }
        })
      })
      if (typeof second !== 'function') throw new Error('managed event has no disposer')
      // Root pre-step rejects mounted private agents before attach; an agent-scoped pin is installed too late.
      stepped = (ctx as unknown as HostScope).on('agent/pre-step', (...args: unknown[]): unknown => onPreStep(args))
      if (typeof stepped !== 'function') throw new Error('managed pre-step has no disposer')
      native = { value }
      installed = defs
      enabled = true
      stopGuard = first; stopExecute = second; stopPreStep = stepped
    } catch (error) {
      quiet(stepped); quiet(second); quiet(first)
      throw error
    }
  }
  function bind(agent: Agent, source: Binding, creating: boolean): void {
    const gen = generation
    if (!gen) refuse()
    activate(gen, agent, source, creating)
  }
  function suspend(): Promise<void> {
    suspended = true
    if (generation) { generation.state.active = false; revokeGeneration(generation) }
    return Promise.all([calls.suspend(), machines.drain(terminals), ...draining]).then(() => undefined)
  }
  function close(): void {
    if (closed) return
    closed = true; enabled = false
    const gen = generation
    if (gen) {
      generation = undefined; gen.state.active = false
      revokeGeneration(gen)
    }
    const priorGuard = stopGuard, priorExecute = stopExecute, priorPreStep = stopPreStep
    stopGuard = stopExecute = stopPreStep = undefined
    native = undefined
    terminals = undefined
    quiet(priorPreStep); quiet(priorExecute); quiet(priorGuard)
  }
  async function ready(agent: Agent): Promise<void> {
    const lease = leases.get(agent)
    if (!lease) throw new Error('managed binding unavailable')
    await lease.native.ready()
    if (!validLease(agent, lease)) throw new Error('managed binding changed')
  }
  const provider = Object.freeze(programs?.bash ? { inject: ['terminals'], apply } : { apply })
  return Object.freeze({ provider, install, bind, owns, ready, revoke, stopped, suspend, close })
}
