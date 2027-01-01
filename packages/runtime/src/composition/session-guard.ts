import type { Agent, Binding, Host, HostScope, Registration } from '@dsh-agent-team/dsh-adapter'
import type { ManagedStatus } from '@dsh-agent-team/contracts'
import {
  MANAGED_COLLABORATION_TOOL_NAMES,
  managedTeamDefinitions,
  type HostDefinition,
  type ManagedMember,
  type Operations,
} from '@dsh-agent-team/tools'
import { isRecord } from './config.ts'

export const MANAGED_PRESET_ID = 'dsh-guard-managed-v040'
const COLLABORATION_PROTOCOL = 'dsh-agent-team/guard-collaboration'
const COLLABORATION_VERSION = 1
const REQUIRED_FEATURES = [
  'managed-session',
  'managed-collaboration',
  'managed-resource-separation',
  'managed-collaboration-release',
] as const
const DEFAULT_TTL_MS = 10 * 60_000
const DEFAULT_RENEW_MS = 2 * 60_000

type GuardError = Readonly<{ code: string; message: string; currentRevision?: number }>
type GuardResult<T> = Readonly<{ ok: true; value: T }> | Readonly<{ ok: false; error: GuardError }>
type GuardCollaborationSet = Readonly<{ setId: string; tools: readonly string[] }>
type GuardBinding = Readonly<{
  bindingId: string
  sessionId: string
  setId: string
  presetId: string
  instanceId: string
  generation: number
  teamId: string
  memberId: string
  role: string
  allowedTools: readonly string[]
  revision: number
  state: 'active' | 'released' | 'expired'
  leaseId?: string
  ttlMs?: number
  expiresAt?: number
}>
type GuardService = Readonly<{
  protocol?: Readonly<{ name?: unknown; major?: unknown; minor?: unknown }>
  capabilities?: () => Readonly<{
    protocol?: Readonly<{ name?: unknown; major?: unknown; minor?: unknown }>
    features?: unknown
  }>
  registerCollaborationSet?: (request: Readonly<{
    version: 1
    protocol: string
    tools: readonly Readonly<{ name: string; definition: object; effect: 'collaboration' }>[]
  }>) => Promise<GuardResult<GuardCollaborationSet>>
  releaseCollaborationSet?: (request: Readonly<{ setId: string }>) => Promise<GuardResult<Readonly<{
    setId: string
    releasedBindings: readonly string[]
  }>>>
  bindManagedSession?: (request: Readonly<{
    version: 1
    setId: string
    agent: Agent
    presetId: string
    sessionId: string
    instanceId: string
    generation: number
    teamId: string
    memberId: string
    role: string
    allowedTools: readonly string[]
    ttlMs?: number
  }>) => Promise<GuardResult<GuardBinding>>
  updateManagedSession?: (request: Readonly<{
    bindingId: string
    expectedRevision: number
    role?: string
    allowedTools?: readonly string[]
    ttlMs?: number | null
  }>) => Promise<GuardResult<GuardBinding>>
  renewManagedSession?: (request: Readonly<{ bindingId: string }>) => Promise<GuardResult<GuardBinding>>
  releaseManagedSession?: (request: Readonly<{ bindingId: string }>) => Promise<GuardResult<GuardBinding>>
}>

export type ManagedBindingIdentity = Readonly<{
  sessionId: string
  instanceId: string
  team: string
  member: string
  role: 'leader' | 'member'
  generation: number
}>

type Bound = {
  view: GuardBinding
  closedState?: 'released' | 'expired'
  agent: Agent
  service: GuardService
  member: ManagedMember | undefined
  queue: Promise<void>
  timer: ReturnType<typeof setTimeout> | undefined
  closed: boolean
}

type Pending = ManagedBindingIdentity & { service: GuardService; setId: string }

type Tool = Readonly<{ name: string; definition: object; effect: 'collaboration' }>

export type ManagedSessionRegistration = Registration & Readonly<{
  presetId: string
}>

export type ManagedSessionHost = Readonly<{
  readonly registration: ManagedSessionRegistration
  readonly enabled: boolean
  ready(): Promise<void>
  available(): boolean
  prepare(identity: ManagedBindingIdentity): void
  cancel(sessionId: string): void
  owns(agent: Agent): boolean
  attach(agent: Agent, member: ManagedMember): void
  detach(agent: Agent): Promise<void>
  refresh(agent: Agent, enabled: boolean): Promise<void>
  release(agent: Agent): Promise<void>
  memberOf(agent: Agent): ManagedMember | undefined
  teamStatus(team: string): ManagedStatus
  dispose(): Promise<void>
  diagnostics(): string | undefined
}>

function text(value: unknown, max = 256): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value)
}

function compatible(value: unknown): value is GuardService {
  try {
    if (!isRecord(value)) return false
    const protocol = value.protocol
    const capabilities = value.capabilities
    if (!isRecord(protocol) || protocol.name !== 'dsh-session-guard') return false
    if (protocol.major !== 1 || typeof protocol.minor !== 'number' || protocol.minor < 2) return false
    if (typeof capabilities !== 'function') return false
    const result = capabilities.call(value)
    if (!isRecord(result) || !Array.isArray(result.features)) return false
    const features: unknown[] = result.features
    for (const feature of REQUIRED_FEATURES) if (!features.includes(feature)) return false
    return [
      'registerCollaborationSet', 'releaseCollaborationSet', 'bindManagedSession',
      'updateManagedSession', 'renewManagedSession', 'releaseManagedSession',
    ].every(name => typeof Reflect.get(value, name) === 'function')
  } catch {
    return false
  }
}

function serviceError(result: GuardResult<unknown>): Error {
  const error = new Error(result.ok ? 'managed Guard operation failed' : result.error.message)
  if (!result.ok) Object.assign(error, { code: result.error.code })
  return error
}

export function createManagedSessionHost(
  host: Host,
  define: (definition: HostDefinition) => object,
  options: Readonly<{ enabled?: boolean; ttlMs?: number; renewMs?: number }> = {},
): ManagedSessionHost {
  const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS
  const renewMs = options.renewMs ?? DEFAULT_RENEW_MS
  if (!Number.isSafeInteger(ttlMs) || ttlMs < 1_000 || ttlMs > 24 * 60 * 60_000) {
    throw new TypeError('invalid managed session ttl')
  }
  if (!Number.isSafeInteger(renewMs) || renewMs < 1 || renewMs >= ttlMs) {
    throw new TypeError('invalid managed session renewal interval')
  }
  const enabled = options.enabled !== false
  const members = new Map<Agent, ManagedMember>()
  const pending = new Map<string, Pending>()
  const bindings = new Map<Agent, Bound>()
  const closedTeams = new Map<string, 'released' | 'expired'>()
  const tools: Tool[] = []
  const definitions = managedTeamDefinitions(
    agent => members.get(agent as Agent),
    definition => {
      const tool = define(definition)
      tools.push({ name: definition.name, effect: 'collaboration', definition: tool })
      return tool
    },
  )
  if (definitions.length !== MANAGED_COLLABORATION_TOOL_NAMES.length || tools.length !== definitions.length) {
    throw new Error('managed collaboration catalog is incomplete')
  }
  let set: Readonly<{ service: GuardService; setId: string }> | undefined
  let ensuring: Promise<void> | undefined
  let disposed = false
  let failure: string | undefined

  function rawService(): unknown {
    try { return typeof host.get === 'function' ? host.get('sessionGuard') : undefined } catch { return undefined }
  }

  function currentService(): GuardService | undefined {
    const raw = rawService()
    return compatible(raw) ? raw : undefined
  }

  function reason(error: unknown): string {
    if (isRecord(error) && typeof error.code === 'string' && typeof error.message === 'string') {
      return error.code + ': ' + error.message
    }
    return error instanceof Error && error.message ? error.message : 'managed Guard is unavailable'
  }

  async function register(service: GuardService): Promise<void> {
    if (set?.service === service) return
    if (set !== undefined && set.service !== service) {
      // The old service is gone. Its bindings and set died with it.
      for (const binding of bindings.values()) {
        clearTimer(binding)
        binding.closed = true
        rememberClosed(binding, binding.view.state === 'expired' ? 'expired' : 'released')
      }
      bindings.clear()
      set = undefined
    }
    const result = await service.registerCollaborationSet!({
      version: COLLABORATION_VERSION, protocol: COLLABORATION_PROTOCOL, tools,
    })
    if (!result.ok) throw serviceError(result)
    set = Object.freeze({ service, setId: result.value.setId })
    if (result.value.tools.length !== tools.length) throw new Error('managed collaboration set was not accepted completely')
  }

  async function ensure(): Promise<void> {
    if (disposed) throw new Error('managed Guard consumer is disposed')
    if (ensuring !== undefined) return ensuring
    const attempt = (async () => {
      const service = currentService()
      if (service === undefined) throw new Error('managed Guard is unavailable')
      await register(service)
      failure = undefined
    })()
    ensuring = attempt
    try {
      await attempt
    } catch (error) {
      failure = reason(error)
      throw error
    } finally {
      if (ensuring === attempt) ensuring = undefined
    }
  }

  function clearTimer(binding: Bound): void {
    if (binding.timer !== undefined) clearTimeout(binding.timer)
    binding.timer = undefined
  }

  function timerFor(binding: Bound): void {
    clearTimer(binding)
    if (binding.closed || binding.view.state !== 'active') return
    binding.timer = setTimeout(() => {
      binding.timer = undefined
      queue(binding, async () => {
        if (binding.closed) return
        const result = await binding.service.renewManagedSession!({ bindingId: binding.view.bindingId })
        if (!result.ok) {
          binding.closed = true
          rememberClosed(binding, 'expired')
          return
        }
        binding.view = result.value
        if (binding.view.state === 'active') timerFor(binding)
        else rememberClosed(binding, binding.view.state === 'expired' ? 'expired' : 'released')
      }).catch(() => undefined)
    }, renewMs)
    binding.timer.unref?.()
  }

  function queue(binding: Bound, operation: () => Promise<void>): Promise<void> {
    const next = binding.queue.then(operation, operation)
    binding.queue = next.catch(() => undefined)
    return next
  }

  function bindingOf(agent: Agent): Bound | undefined {
    const binding = bindings.get(agent)
    if (binding === undefined) return undefined
    const service = currentService()
    if (service === undefined || service !== binding.service || binding.closed || binding.view.state !== 'active') {
      return undefined
    }
    return binding
  }

  function detachMember(agent: Agent): void {
    members.delete(agent)
  }

  const registration: ManagedSessionRegistration = Object.freeze({
    id: MANAGED_PRESET_ID,
    presetId: MANAGED_PRESET_ID,
    async setup(_scope: HostScope, agent: Agent, _resolve: (agent: Agent) => Binding) {
      if (disposed) throw new Error('managed Guard consumer is disposed')
      const identity = pending.get(agent.session.id)
      if (identity === undefined) throw new Error('managed Team identity was not prepared')
      pending.delete(agent.session.id)
      await ensure()
      if (identity.service !== set?.service || identity.setId !== set?.setId) {
        throw new Error('managed Guard collaboration set changed')
      }
      const result = await identity.service.bindManagedSession!({
        version: 1,
        setId: identity.setId,
        agent,
        presetId: MANAGED_PRESET_ID,
        sessionId: identity.sessionId,
        instanceId: identity.instanceId,
        generation: identity.generation,
        teamId: identity.team,
        memberId: identity.member,
        role: identity.role,
        allowedTools: [],
        ttlMs,
      })
      if (!result.ok) throw serviceError(result)
      const binding: Bound = {
        agent, service: identity.service, member: undefined, queue: Promise.resolve(), timer: undefined, closed: false,
        view: result.value,
      }
      bindings.set(agent, binding)
      closedTeams.delete(identity.team)
      timerFor(binding)
    },
    attach(_agent: Agent, _resolve: (agent: Agent) => Binding) {
      throw new Error('native Team registration is unavailable in managed mode')
    },
    revoke(agent: Agent) {
      void release(agent)
    },
    async retire(agent: Agent) {
      pending.delete(agent.session.id)
      await release(agent)
    },
    owns(agent: Agent) {
      return bindingOf(agent) !== undefined
    },
    async dispose() {
      await hostSurface.dispose()
    },
  })

  async function release(agent: Agent): Promise<void> {
    detachMember(agent)
    const binding = bindings.get(agent)
    if (binding === undefined) return
    rememberClosed(binding, binding.view.state === 'expired' ? 'expired' : 'released')
    bindings.delete(agent)
    clearTimer(binding)
    binding.closed = true
    if (binding.service !== currentService()) return
    await queue(binding, async () => {
      if (binding.view.state !== 'active') return
      try { await binding.service.releaseManagedSession!({ bindingId: binding.view.bindingId }) } catch { /* fail closed */ }
    })
  }

  async function refresh(agent: Agent, enabled: boolean): Promise<void> {
    const binding = bindings.get(agent)
    if (binding === undefined) return
    const member = members.get(agent)
    binding.member = member
    const allowed = enabled && member !== undefined
      ? MANAGED_COLLABORATION_TOOL_NAMES.filter(name => member.permits(name)).sort()
      : []
    if (binding.closed) return
    if (sameList(binding.view.allowedTools, allowed)) return
    await queue(binding, async () => {
      if (binding.closed || binding.view.state !== 'active') return
      const result = await binding.service.updateManagedSession!({
        bindingId: binding.view.bindingId,
        expectedRevision: binding.view.revision,
        allowedTools: allowed,
      })
      if (!result.ok) {
        binding.closed = true
        rememberClosed(binding, 'expired')
        throw serviceError(result)
      }
      binding.view = result.value
    })
  }

  function sameList(left: readonly string[], right: readonly string[]): boolean {
    return left.length === right.length && left.every((value, index) => value === right[index])
  }

  function rememberClosed(binding: Bound, state: 'released' | 'expired'): void {
    binding.closedState = state
    closedTeams.set(binding.view.teamId, state)
  }

  function teamStatus(team: string): ManagedStatus {
    const raw = rawService()
    const available = !disposed && compatible(raw)
    if (!enabled) return { enabled, available: false, state: 'unavailable', activeBindings: 0, reason: 'managed mode is disabled' }
    if (disposed) return { enabled, available: false, state: 'unavailable', activeBindings: 0 }
    if (raw !== undefined && !compatible(raw)) {
      return { enabled, available: false, state: 'incompatible', activeBindings: 0, reason: 'Session Guard protocol or features are incompatible' }
    }
    if (!available) {
      const reason = failure
      return { enabled, available: false, state: 'unavailable', activeBindings: 0, ...(reason === undefined ? {} : { reason }) }
    }
    const activeBindings = [...bindings.values()].filter(binding =>
      binding.view.teamId === team && !binding.closed && binding.view.state === 'active').length
    if (activeBindings > 0) return { enabled, available: true, state: 'active', activeBindings }
    const closed = [...bindings.values()].find(binding =>
      binding.view.teamId === team && (binding.closed || binding.view.state !== 'active'))
    if (closed !== undefined) {
      return { enabled, available: true, state: closed.closedState ?? (closed.view.state === 'expired' ? 'expired' : 'released'), activeBindings: 0 }
    }
    const remembered = closedTeams.get(team)
    if (remembered !== undefined) return { enabled, available: true, state: remembered, activeBindings: 0 }
    return { enabled, available: true, state: 'waiting', activeBindings: 0 }
  }

  const hostSurface: ManagedSessionHost = Object.freeze({
    registration,
    enabled,
    ready: ensure,
    available: () => !disposed && currentService() !== undefined,
    prepare(identity) {
      if (disposed) throw new Error('managed Guard consumer is disposed')
      if (!text(identity.sessionId) || !text(identity.instanceId) || !text(identity.team) || !text(identity.member) ||
          !text(identity.role) || !Number.isSafeInteger(identity.generation) || identity.generation < 0) {
        throw new TypeError('invalid managed Team identity')
      }
      const service = currentService()
      if (service === undefined) throw new Error('managed Guard is unavailable')
      if (set?.service !== service) throw new Error('managed Guard collaboration set is unavailable')
      pending.set(identity.sessionId, { ...identity, service, setId: set.setId })
    },
    cancel(sessionId) { pending.delete(sessionId) },
    owns(agent) { return bindingOf(agent) !== undefined },
    attach(agent, member) {
      if (!bindings.has(agent)) throw new Error('managed Team binding is unavailable')
      members.set(agent, member)
    },
    async detach(agent) {
      detachMember(agent)
      await refresh(agent, false)
    },
    refresh,
    release,
    memberOf(agent) { return members.get(agent) },
    teamStatus,
    async dispose() {
      if (disposed) return
      disposed = true
      const errors: unknown[] = []
      for (const binding of [...bindings.values()]) {
        clearTimer(binding)
        binding.closed = true
      }
      members.clear()
      pending.clear()
      const current = currentService()
      for (const binding of bindings.values()) {
        if (current !== undefined && binding.service === current) {
          try { await binding.service.releaseManagedSession!({ bindingId: binding.view.bindingId }) } catch {}
        }
      }
      bindings.clear()
      if (set !== undefined && current === set.service) {
        try {
          const result = await set.service.releaseCollaborationSet!({ setId: set.setId })
          if (!result.ok && result.error.code !== 'NOT_FOUND') errors.push(serviceError(result))
        } catch (error) { errors.push(error) }
      }
      set = undefined
      if (errors.length) throw errors[0]
    },
    diagnostics() { return failure },
  })

  const watch = host.on('internal/service', (name: unknown) => {
    if (name !== 'sessionGuard' || disposed) return
    void ensure().catch(() => undefined)
  })
  const originalDispose = hostSurface.dispose
  const disposeWithWatch = async (): Promise<void> => {
    try { if (typeof watch === 'function') watch() } catch {}
    await originalDispose()
  }
  // A new object keeps the frozen surface while adding the service watcher.
  const managed: ManagedSessionHost = Object.freeze({ ...hostSurface, dispose: disposeWithWatch })
  return managed
}
