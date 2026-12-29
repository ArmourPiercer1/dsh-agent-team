import { fileChanges, mutationsFor, type Mutation } from './file-changes.ts'
import { teamTools, type TeamToolSet } from './team-tools.ts'
import { nativeLifetime, type NativeSession, webLifetime } from './dispose.ts'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { DeclaredTool, Installation, TerminalService, ProgramName, Agent, Binding, Execution, Host, HostScope, Product, WebName, WebPolicy } from './services.ts'

import { DENIED, WEB_DENIED, WEB_NAMES, bindingCurrent, freezeBinding, isWebName, present, record,
  refuse, refuseWeb, snapshotHasTool, webKey } from './identity.ts'
import { hostWebOf, visibleMatches } from './visibility.ts'
import { readRegular, type Options, type Result } from './calls.ts'
import { BINDING, FS, presetBinding } from './preset-binding.ts'
import { releaseQueue } from './session-lease.ts'

const ASK = 'ask_user_question'
type NativeName = ProgramName | Mutation | typeof ASK | 'skill'
const READ = 'read', WEB = 'web'

export type Reader = {
  provider: object; install(native: unknown, programs: ReadonlyMap<string, object>): void; ready(agent: Agent): Promise<void>;
  bind(agent: Agent, source: Binding, creating: boolean): void
  owns(agent: Agent): boolean; revoke(agent: Agent): void
  stopped(agent: Agent): Promise<void>; suspend(): Promise<void>; close(): void
}
type ManagedFs = ReturnType<typeof fileChanges> & Readonly<{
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
  pinned: readonly NativeName[]; authorizedWeb: readonly WebName[]; readVisible: boolean; service: string; native: NativeSession; call(): string; visibility?: () => void
  declared: ReadonlyMap<string, object>
}>
type State = Readonly<{ generation: Generation }>
type Owner = HostScope & Readonly<{ terminals?: TerminalService; provide(name: string, value: unknown): void }>
type Call = { exec: Execution; live: boolean; lease: Lease | undefined }

function thenable(value: unknown): value is PromiseLike<unknown> { return present(value) && typeof (value as { then?: unknown }).then === 'function' }
function quiet(value: unknown): void {
  try {
    if (typeof value !== 'function') return
    const result = (value as () => unknown)()
    if (thenable(result)) void Promise.resolve(result).then(() => undefined, () => undefined)
  } catch {}
}
function proceed(value: unknown): unknown { return typeof value === 'function' ? (value as () => unknown)() : undefined }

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

  const { runtime, ordinary, handoff, handedOff, ours } = presetBinding(ctx, id, product, () => generation)
  function environment(agent: Agent, gen: Generation, readVisible: boolean, webNames: readonly WebName[], commands: readonly NativeName[], team: TeamToolSet, declared: ReadonlyMap<string, object>): boolean {
    try { return runtime(agent, gen) && visibleMatches(ctx, installed, native, agent, readVisible, webNames, commands, team, declared) } catch { return false }
  }
  function currentBinding(agent: Agent, lease: Lease): boolean {
    try {
      return ctx.agents.get(agent.session.id) === agent && !closed && generation === lease.generation &&
        lease.generation.state.active && leases.get(agent) === lease && agent.session.header.cwd === lease.workspace &&
        bindingCurrent(lease.binding) && lease.context.subject.product === product &&
        lease.context.subject.session === agent.session.id && environment(agent, lease.generation, lease.readVisible, lease.authorizedWeb, lease.pinned, lease.team, lease.declared)
    } catch { return false }
  }
  function validLease(agent: Agent, lease: Lease, finalRead = false): boolean {
    if (!currentBinding(agent, lease)) return false
    if (!lease.native.running()) {
      // rc31 reads the last viewport after an exited send. Only the original
      // dispatch may drain it. Every new call still requires a running lease.
      const status = finalRead ? lease.native.terminal?.status() : undefined
      if (status?.kind !== 'exited' || status.exitCode === null) return false
    }
    if (lease.authorizedWeb.length === 0) return true
    const pinned = definitions.get(lease)
    if (!pinned || !hostWebOf(ctx)) return false
    try {
      return lease.authorizedWeb.every(name => pinned.has(name) && ctx.tools.get(name, agent) === pinned.get(name))
    } catch { return false }
  }
  function declaredTool(lease: Lease, exec: Execution): DeclaredTool | undefined {
    if (exec.host || !present(exec.definition)) return undefined
    if (lease.declared.get(exec.name) !== exec.definition) return undefined
    return lease.binding.declaredTools?.find(tool => tool.name === exec.name)
  }
  function live(exec: Execution, state: Generation['state']): Lease | undefined {
    if (exec.host || !state.active || closed) return undefined
    const lease = leases.get(exec.agent)
    if (!lease || lease !== dispatch.getStore()?.lease || lease.generation.state !== state || !validLease(exec.agent, lease)) return undefined
    if (exec.name === READ) return lease
    const declared = declaredTool(lease, exec)
    return declared?.method === 'fs' && declared.effect === 'read' && declared.key !== undefined ? lease : undefined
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
      if (!validLease(lease.agent, lease)) return false
      if (ctx.agentPresets.serviceFor(lease.agent, WEB) !== gen.web) return false
      const declared = declaredTool(lease, exec)
      if (declared?.method === 'web' && declared.effect === 'network' && declared.key !== undefined) {
        if (exec.host || exec.definition === undefined || ctx.tools.get(exec.name, lease.agent) !== exec.definition ||
            !snapshotHasTool(lease.binding.snapshot, declared.key)) return false
        return hostWebOf(ctx) !== undefined
      }
      if (exec.name !== name || exec.host || !present(exec.definition) || definitions.get(lease)?.get(name) !== exec.definition) return false
      if (!lease.authorizedWeb.includes(name) || !webAllowed(lease.binding, name)) return false
      if (ctx.tools.get(name, lease.agent) !== exec.definition) return false
      return hostWebOf(ctx) !== undefined
    } catch { return false }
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
  async function read(state: Generation['state'], path: string, options: Options): Promise<Result> {
    const frame = dispatch.getStore()
    if (!frame?.live) refuse()
    const lease = live(frame.exec, state)
    if (!lease) refuse()
    let fileLease: Parameters<typeof readRegular>[3]
    if (frame.exec.name === READ) {
      if (!lease.readVisible) refuse()
      fileLease = lease
    } else {
      const declared = declaredTool(lease, frame.exec)
      if (declared?.method !== 'fs' || declared.effect !== 'read' || declared.key === undefined) refuse()
      fileLease = { ...lease, key: declared.key, service: declared.service ?? 'files' }
    }
    return readRegular(ctx.fs, path, options, fileLease, () =>
      frame.live && frame.exec.signal?.aborted !== true && live(frame.exec, state) === lease && admitted(lease))
  }
  const { finish, stopped, pending } = releaseQueue()
  async function detach(stop?: () => unknown): Promise<void> {
    await stop?.()
  }
  function release(agent: Agent, lease: Lease): void {
    if (leases.get(agent) !== lease) return
    leases.delete(agent)
    machines.detach(agent, lease.native)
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
        if (exec.name === ASK && ctx.questionsReady !== true) return DENIED
        if (exec.name === ASK || exec.name === 'write' || exec.name === 'edit' || exec.name === 'grep' || exec.name === 'glob' || exec.name === 'bash' || exec.name === 'skill') {
          return !exec.host && lease.pinned.includes(exec.name) && exec.definition === installed.get(exec.name)
            ? undefined : 'managed program refused'
        }
        if (exec.name === READ) return lease.readVisible && !exec.host ? undefined : DENIED
        if (product === 'team' && !exec.host && present(exec.definition) &&
          (lease.declared.get(exec.name) === exec.definition ||
            lease.team.definitions.get(exec.name) === exec.definition ||
            lease.team.accepts(exec.name, exec.definition))) return undefined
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
      team.install(source.teamTools, source.externalTools)
      // rc31 restrict() applies only to inherited tools. Agent-owned tools are pinned separately.
      const pinned:NativeName[] = [...machine.programs, ...mutationsFor(binding)]
      if (installed.has('skill') && source.skill !== false) pinned.push('skill')
      if (product === 'team' && source.allowQuestions === true && ctx.questionsReady === true &&
          binding.context.subject.product === 'team' && binding.context.subject.role === 'leader' && installed.has(ASK)) {
        pinned.push(ASK)
      }
      const declared = new Map<string, object>()
      for (const tool of binding.declaredTools ?? []) {
        const definition = ctx.tools.get(tool.name, agent)
        if (present(definition)) declared.set(tool.name, definition)
      }
      const expected = [...(readVisible ? [READ] : []), ...allowedWeb, ...pinned, ...declared.keys()]
      if (programs || authorizeWeb !== undefined || !readVisible || installed.has('write') || installed.has('edit')) {
        visibility = restrictVisibility(agent, expected)
        if (!visibility) {
          if (programs || authorizeWeb !== undefined) refuseWeb()
          refuse()
        }
      }
      // rc31 registers Web definitions on agent/created. Calls and pre-step
      // always require the complete set, even during initial setup.
      if (!runtime(agent, gen) || !visibleMatches(ctx, installed, native, agent, readVisible, allowedWeb, pinned, team, declared, creating)) refuse()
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
        pinned, authorizedWeb: Object.freeze(allowedWeb.slice()), readVisible, service, native: machine, call: nextCallId, declared,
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
  function executing(name: string, finalRead = false): Lease {
    const frame = dispatch.getStore()
    if (!frame?.live || frame.exec.name !== name || frame.exec.host) {
      throw new Error('managed program requires a live native dispatch')
    }
    const { agent } = frame.exec
    const lease = leases.get(agent)
    if (!lease || frame.lease !== lease || !validLease(agent, lease, finalRead) || !admitted(lease)) {
      throw new Error('managed program unavailable')
    }
    const native = (lease.pinned as readonly string[]).includes(name) && frame.exec.definition === installed.get(name)
    const declared = declaredTool(lease, frame.exec)
    const external = declared?.method === 'fs' && declared.effect === 'write' && declared.key !== undefined
    if (!native && !external) throw new Error('managed program unavailable')
    return lease
  }

  async function spawnTerminal(spec: unknown): Promise<object> {
    const lease = executing('bash')
    if (!record(spec) || spec.type !== backendType || !lease.native.terminal ||
        spec.owner !== lease.agent || typeof spec.sessionId !== 'string' ||
        (spec.signal instanceof AbortSignal && spec.signal.aborted)) throw new Error('managed terminal refused')
    const owner = lease.agent
    return machines.publish(owner, spec.sessionId, finalRead => {
      const active = executing('bash', finalRead)
      if (active.agent !== owner) throw new Error('managed terminal belongs to another agent')
      return active.native
    }, () => leases.get(owner)?.native)
  }

  function apply(owner: Owner): void {
    if (closed || suspended || applied) throw new Error('managed reader already applied')
    applied = true
    const state = { active: true }, number = ++sequence
    const fs: ManagedFs = Object.freeze({
      ...fileChanges(ctx.fs, () => {
        const token = dispatch.getStore()
        const name = token?.exec.name
        if (!token || token.exec.host || token.exec.signal?.aborted) refuse()
        if (name === 'write' || name === 'edit') {
          const lease = executing(name)
          if (!state.active || lease.generation.state !== state || !admitted(lease)) refuse()
          return {
            name, token, binding: lease.binding, call: lease.call, session: lease.native.session,
            key: { ...lease.binding.key, name }, service: lease.binding.service, external: false,
          }
        }
        const frame = dispatch.getStore()
        const lease = frame ? leases.get(frame.exec.agent) : undefined
        if (!frame || !lease || frame.exec.definition === undefined) refuse()
        const declared = declaredTool(lease, frame.exec)
        if (declared?.method !== 'fs' || declared.effect !== 'write' || declared.key === undefined ||
            frame.lease !== lease || !validLease(frame.exec.agent, lease) || !admitted(lease) ||
            lease.generation.state !== state) refuse()
        return {
          name: 'write', token, binding: lease.binding, call: lease.call, session: lease.native.session,
          key: declared.key, service: declared.service ?? 'files', external: true,
        }
      }),
      readRegular: (path: string, options: Options): Promise<Result> => read(state, path, options),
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
    const subprocess = programs?.grep || programs?.glob ? Object.freeze({
      spawn(spec: unknown) {
        const name = dispatch.getStore()?.exec.name
        if (name !== 'grep' && name !== 'glob') refuse()
        const lease = executing(name)
        const search = name === 'grep' ? lease.native.search : lease.native.glob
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
          try {
            if (exec.name === 'bash' && call.lease?.native.terminal && guard(exec) === undefined) {
              machines.select(exec.agent, executing('bash').native)
            }
            return await next()
          } finally { call.live = false }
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
    return Promise.all([calls.suspend(), machines.drain(terminals), ...pending()]).then(() => undefined)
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
