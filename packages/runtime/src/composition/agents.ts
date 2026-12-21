import { isAbsolute, resolve } from 'node:path'
import { createModelGuard, createModelRouteGrant, type ModelRouteGrant, type ModelRouteGuard } from '@dsh-agent-team/dsh-adapter/models'
import type { Agent, Binding, Host, HostScope, Registration } from '@dsh-agent-team/dsh-adapter'

export type ModelRouteAuthority = (sessionId: string, agent: Agent) => ModelRouteGrant | undefined
export type CreateAgentInput = Readonly<{ sessionId: string; cwd: string; agentOptions: object; binding: (agent: Agent) => Binding }>
export type ResumeAgentInput = Readonly<{ sessionId: string; agentOptions: object; binding: (agent: Agent) => Binding }>
export type ManagedAgent = Readonly<{ agent: Agent; guard: ModelRouteGuard; dispose(): Promise<void> }>

type Setup = (scope: HostScope, agent: Agent) => Promise<void>
type CreateRequest = Readonly<{ sessionId: string; agentOptions: object; meta: Readonly<{ cwd: string; agentPreset: string }>; setup: Setup }>
type ResumeRequest = Readonly<{ resumeSessionId: string; agentOptions: object; setup: Setup }>
export type ManagedHost = Host & Readonly<{ sessions: { flush(session: Agent['session']): Promise<boolean> }; agents: Host['agents'] & Readonly<{
  create(request: CreateRequest): Promise<unknown>
  resume(request: ResumeRequest): Promise<unknown>
}> }>
type Installed = Readonly<{ agent: Agent; guard: ModelRouteGuard; scope: HostScope }>
type StartInput = Readonly<{
  sessionId: string
  expectedCwd: string | undefined
  resumed: boolean
  binding: (agent: Agent) => Binding
  invoke: (setup: Setup, presetId: string) => Promise<unknown>
}>
type WorkspaceTarget = Readonly<{ root: Record<string, unknown>; path: string; attached: boolean }>

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) throw new TypeError(`invalid ${label}`)
  return value
}
function registrationId(registration: unknown): string {
  if (!record(registration)) throw new TypeError('invalid registration')
  const id = registration.id
  if (typeof id !== 'string' || id.trim().length === 0) throw new TypeError('invalid registration')
  return id
}
function canonicalWorkspace(value: unknown, message: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0') || !isAbsolute(value)) {
    throw new Error(message)
  }
  let normalized: string
  try {
    normalized = resolve(value)
  } catch {
    throw new Error(message)
  }
  if (normalized !== value) throw new Error(message)
  return value
}
function validateAgent(agent: Agent, sessionId: string, expectedCwd: string | undefined): string {
  if (!record(agent)) throw new Error('invalid agent identity')
  let agentId: unknown
  let session: unknown
  let header: unknown
  try {
    agentId = agent.id
    session = agent.session.id
    header = agent.session.header
  } catch {
    throw new Error('invalid agent identity')
  }
  if (agentId !== sessionId || session !== sessionId) throw new Error('session identity mismatch')
  if (!record(header)) throw new Error('invalid agent workspace')
  const cwd = canonicalWorkspace(header.cwd, 'invalid agent workspace')
  if (expectedCwd !== undefined && cwd !== expectedCwd) throw new Error('workspace identity mismatch')
  return cwd
}
function publicAgent(ctx: Host, sessionId: string, agent: Agent): boolean {
  try {
    const agents: unknown = ctx.agents
    if (!record(agents)) return false
    const get = agents.get
    if (typeof get !== 'function') return false
    return Reflect.apply(get, agents, [sessionId]) === agent
  } catch {
    return false
  }
}
function inspectWorkspace(
  ctx: Host,
  sessionId: string,
  cwd: string,
  expectedCwd: string | undefined,
): WorkspaceTarget {
  let registry: unknown
  try {
    registry = ctx.workspaceRegistry
  } catch {
    throw new Error('workspace registry unavailable')
  }
  if (!record(registry)) throw new Error('workspace registry unavailable')
  const list = registry.list
  if (typeof list !== 'function') throw new Error('workspace registry unavailable')
  let entries: unknown
  try {
    entries = Reflect.apply(list, registry, [])
  } catch {
    throw new Error('workspace registry unavailable')
  }
  if (!Array.isArray(entries)) throw new Error('workspace registry unavailable')

  const targetPath = expectedCwd ?? cwd
  let targetCount = 0
  let targetAttached = false
  let target: Record<string, unknown> | undefined

  for (const value of entries as readonly unknown[]) {
    if (!record(value)) throw new Error('invalid workspace registry')
    const rootPath = canonicalWorkspace(value.path, 'invalid workspace registry')
    const ids = value.sessionIds
    if (!Array.isArray(ids)) throw new Error('invalid workspace registry')
    let belongs = false
    for (const id of ids as readonly unknown[]) {
      if (id === sessionId) {
        belongs = true
        break
      }
    }
    if (rootPath === targetPath) {
      targetCount += 1
      target = value
      if (belongs) targetAttached = true
    } else if (belongs) {
      throw new Error('workspace membership conflict')
    }
  }

  if (targetCount === 0) {
    throw new Error(expectedCwd !== undefined
      ? 'expected workspace is not registered'
      : 'agent workspace is not registered')
  }
  if (targetCount !== 1 || target === undefined) throw new Error('workspace registry conflict')
  return { root: target, path: targetPath, attached: targetAttached }
}
async function ensureWorkspace(
  ctx: Host,
  sessionId: string,
  cwd: string,
  expectedCwd: string | undefined,
): Promise<void> {
  const found = inspectWorkspace(ctx, sessionId, cwd, expectedCwd)
  if (!found.attached) {
    let attach: unknown
    try {
      attach = Reflect.get(found.root, 'attachSession')
    } catch {
      throw new Error('workspace registry cannot attach session')
    }
    if (typeof attach !== 'function') throw new Error('workspace registry cannot attach session')
    await Reflect.apply(attach, found.root, [sessionId])
  }
  const verified = inspectWorkspace(ctx, sessionId, cwd, expectedCwd)
  if (!verified.attached) throw new Error('workspace membership was not established')
}
function selected(ctx: ManagedHost, id: string, agent: Agent): boolean {
  try {
    return ctx.agentPresets.composedPreset(agent.ctx) === id &&
      ctx.agentPresets.presetForSession(agent.session) === id
  } catch { return false }
}
function sessionSelected(ctx: ManagedHost, id: string, agent: Agent): boolean {
  try { return ctx.agentPresets.presetForSession(agent.session) === id } catch { return false }
}
async function quietStop(guard: ModelRouteGuard): Promise<void> {
  try {
    await guard.stop()
    return
  } catch {
    try { await guard.stop() } catch {}
  }
}
function releaseFunction(value: unknown): (() => unknown) | undefined {
  if (!record(value)) return undefined
  try {
    const dispose: unknown = Reflect.get(value, 'dispose')
    if (typeof dispose !== 'function') return undefined
    return () => Reflect.apply(dispose, value, [])
  } catch { return undefined }
}
function hostReleaser(raw: unknown, agent: Agent): () => unknown {
  if (!record(raw) || Reflect.get(raw, 'agent') !== agent) throw new Error('agent identity mismatch')
  const release = releaseFunction(raw)
  if (release === undefined) throw new Error('malformed agent handle')
  return release
}
async function discard(registration: Registration, installed: Installed | undefined, raw: unknown): Promise<void> {
  if (installed !== undefined) {
    await quietStop(installed.guard)
    try { await registration.retire(installed.agent) } catch {}
  }
  const release = releaseFunction(raw)
  if (release !== undefined) {
    try { await release() } catch {}
  }
}
function managed(
  agent: Agent,
  guard: ModelRouteGuard,
  registration: Registration,
  releaseHost: () => unknown,
): ManagedAgent {
  let guardDone = false
  let leaseDone = false
  let hostDone = false
  let running: Promise<void> | undefined = undefined

  const dispose = (): Promise<void> => {
    if (guardDone && leaseDone && hostDone) return Promise.resolve()
    if (running !== undefined) return running
    const task = (async () => {
      let failed = false
      let failure: unknown = undefined
      if (!guardDone) {
        try { await guard.stop(); guardDone = true } catch (error) { failed = true; failure = error }
      }
      if (!leaseDone) {
        try { await registration.retire(agent); leaseDone = true } catch (error) { if (!failed) { failed = true; failure = error } }
      }
      if (!hostDone) {
        try { await releaseHost(); hostDone = true } catch (error) { if (!failed) { failed = true; failure = error } }
      }
      if (failed) throw failure
    })()
    running = task
    const clear = (): void => { if (running === task) running = undefined }
    task.then(clear, clear)
    return task
  }
  return Object.freeze({ agent, guard, dispose })
}
async function start(
  ctx: ManagedHost,
  registration: Registration,
  authority: ModelRouteAuthority,
  input: StartInput,
): Promise<ManagedAgent> {
  if (typeof authority !== 'function') throw new TypeError('invalid model route authority')
  const presetId = registrationId(registration)
  const { sessionId, expectedCwd, resumed, binding, invoke } = input

  let attemptLive = true
  let setupStarted = false
  let setupDone = false
  let installed: Installed | undefined
  let grant: ModelRouteGrant | undefined
  let raw: unknown = undefined

  const setup: Setup = async (scope, agent) => {
    if (!attemptLive || setupStarted) throw new Error('stale agent setup')
    setupStarted = true
    try {
      const cwd = validateAgent(agent, sessionId, expectedCwd)
      if (resumed && !sessionSelected(ctx, presetId, agent)) throw new Error('managed preset not selected')

      const gate = createModelGuard(scope, agent, [])
      installed = { agent, guard: gate, scope }
      inspectWorkspace(ctx, sessionId, cwd, expectedCwd)
      if (!attemptLive) throw new Error('stale agent setup')

      grant = authority(sessionId, agent)
      if (!attemptLive) throw new Error('stale agent setup')

      await registration.setup(scope, agent, candidate => {
        if (!attemptLive) throw new Error('stale agent setup')
        if (candidate !== agent) throw new Error('agent identity changed during setup')
        return binding(agent)
      })
      if (!attemptLive) throw new Error('stale agent setup')

      const verifiedCwd = validateAgent(agent, sessionId, expectedCwd)
      if (verifiedCwd !== cwd) throw new Error('workspace identity mismatch')
      // The host publishes the agent only after setup has returned.
      // Verify the live registration immediately after publication.
      if (!selected(ctx, presetId, agent)) {
        throw new Error('managed preset not active')
      }
      inspectWorkspace(ctx, sessionId, verifiedCwd, expectedCwd)
      setupDone = true
    } catch (error) {
      attemptLive = false
      const failed = installed
      installed = undefined
      if (failed !== undefined) {
        await quietStop(failed.guard)
        try { await registration.retire(failed.agent) } catch {}
      }
      throw error
    }
  }

  try {
    raw = await invoke(setup, presetId)
    if (!attemptLive || !setupDone || installed === undefined) throw new Error('agent setup did not complete')

    const ready = installed
    const agent = ready.agent
    const cwd = validateAgent(agent, sessionId, expectedCwd)
    if (!publicAgent(ctx, sessionId, agent)) throw new Error('untrusted agent')
    await registration.ready?.(agent)
    if (!registration.owns(agent) || !selected(ctx, presetId, agent)) throw new Error('managed preset not active')
    const releaseHost = hostReleaser(raw, agent)

    await ensureWorkspace(ctx, sessionId, cwd, expectedCwd)
    if (!attemptLive) throw new Error('stale agent setup')

    const finalCwd = validateAgent(agent, sessionId, expectedCwd)
    if (finalCwd !== cwd) throw new Error('workspace identity mismatch')
    if (!publicAgent(ctx, sessionId, agent)) throw new Error('untrusted agent')
    if (!registration.owns(agent) || !selected(ctx, presetId, agent)) throw new Error('managed preset not active')
    if (!inspectWorkspace(ctx, sessionId, finalCwd, expectedCwd).attached) {
      throw new Error('workspace membership was not established')
    }

    // A blank rc.1 session is not durable until its first flush. Do not
    // synthesize a user message or start a turn just to make it resumable.
    if (!resumed && await ctx.sessions.flush(agent.session) !== true) {
      throw new Error('host did not persist newly created Team session')
    }
    if (!attemptLive || !publicAgent(ctx, sessionId, agent) || !registration.owns(agent)) {
      throw new Error('stale agent after session persistence')
    }
    attemptLive = false
    let guard = ready.guard
    if (grant !== undefined && !guard.replace(grant)) {
      const replacement = createModelGuard(ready.scope, agent, grant)
      try {
        await guard.stop()
      } catch (error) {
        await quietStop(replacement)
        throw error
      }
      guard = replacement
      installed = { agent, guard, scope: ready.scope }
      if (!registration.owns(agent) || !selected(ctx, presetId, agent) || !publicAgent(ctx, sessionId, agent)) {
        throw new Error('managed preset not active')
      }
      if (!inspectWorkspace(ctx, sessionId, finalCwd, expectedCwd).attached) {
        throw new Error('workspace membership was not established')
      }
    } else {
      installed = { agent, guard, scope: ready.scope }
    }
    return managed(agent, guard, registration, releaseHost)
  } catch (error) {
    attemptLive = false
    const failed = installed
    installed = undefined
    await discard(registration, failed, raw)
    throw error
  }
}
export async function createAgent(ctx: ManagedHost, registration: Registration, authority: ModelRouteAuthority, input: CreateAgentInput): Promise<ManagedAgent> {
  if (!record(input)) throw new TypeError('invalid create request')
  const sessionId = text(input.sessionId, 'sessionId')
  const cwd = canonicalWorkspace(text(input.cwd, 'cwd'), 'invalid cwd')
  if (inspectWorkspace(ctx, sessionId, cwd, cwd).attached) throw new Error('session already has a workspace')
  const agentOptions = input.agentOptions
  if (!record(agentOptions)) throw new TypeError('invalid agentOptions')
  const binding = input.binding
  if (typeof binding !== 'function') throw new TypeError('invalid binding resolver')
  return start(ctx, registration, authority, {
    sessionId,
    expectedCwd: cwd,
    resumed: false,
    binding,
    invoke: (setup, presetId) => ctx.agents.create({
      sessionId,
      agentOptions,
      meta: { cwd, agentPreset: presetId },
      setup,
    }),
  })
}
export async function resumeAgent(ctx: ManagedHost, registration: Registration, authority: ModelRouteAuthority, input: ResumeAgentInput): Promise<ManagedAgent> {
  if (!record(input)) throw new TypeError('invalid resume request')
  const sessionId = text(input.sessionId, 'sessionId')
  const agentOptions = input.agentOptions
  if (!record(agentOptions)) throw new TypeError('invalid agentOptions')
  const binding = input.binding
  if (typeof binding !== 'function') throw new TypeError('invalid binding resolver')
  return start(ctx, registration, authority, {
    sessionId,
    expectedCwd: undefined,
    resumed: true,
    binding,
    invoke: setup => ctx.agents.resume({ resumeSessionId: sessionId, agentOptions, setup }),
  })
}
