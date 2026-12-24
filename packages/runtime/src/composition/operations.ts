import { lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { registerPreset } from '@dsh-agent-team/dsh-adapter'
import type { Host, Installation, Registration, SkillBinding } from '@dsh-agent-team/dsh-adapter'
import { startStorage, type Services } from './start-storage.ts'
import {
  resolveHostHome,
  canonicalRoot,
  ensureDisjoint,
  failTeam,
  isRecord,
  isTeamCompositionError,
  objectValue,
  readValue,
  teamError,
} from './config.ts'
import type {
  HomeResolver,
  TeamOpened,
  TeamOperations,
  TeamRootConfig,
  TeamRuntimeDiagnostics,
  TeamTaskMode,
  WebServiceStatus,
} from './config.ts'
import type { LegacyTeamArchive } from './legacy-team.ts'

type CurrentAgent = NonNullable<ReturnType<Host['agents']['get']>>
type TeamStore = TeamOpened['store']
type WebService = NonNullable<Host['web']>
type WebAuthorization = Parameters<typeof registerPreset>[2]
type ReadResult = Readonly<{ ok: true; value: unknown }> | Readonly<{ ok: false }>
type RuntimeState = {
  store: TeamStore | undefined
  openedStores: number
  disposed: boolean
  cleanup: TeamRuntimeDiagnostics['cleanup']
  closing: Promise<void> | undefined
}
type PreparedOperation = {
  agent: CurrentAgent
  workspace: string
  services: Services
}

function readSafely(target: unknown, key: string): ReadResult {
  if (!objectValue(target)) return { ok: false }
  try {
    return { ok: true, value: Reflect.get(target, key) }
  } catch {
    return { ok: false }
  }
}

function isWebService(value: unknown): value is WebService {
  if (!isRecord(value)) return false
  for (const method of ['search', 'fetch', 'searchReady', 'fetchReady']) {
    if (typeof readValue(value, method) !== 'function') return false
  }
  return true
}

function actualWeb(host: Host): WebService | undefined {
  let web: unknown
  try {
    web = Reflect.get(host, 'web')
  } catch {
    return undefined
  }
  return isWebService(web) ? web : undefined
}

function authorizeWebOf(host: Host): WebAuthorization {
  if (actualWeb(host) === undefined) return undefined
  return (binding, name) => {
    if (name !== 'web_search' && name !== 'web_fetch') return false
    try {
      const web = readSafely(binding, 'web')
      if (!web.ok || !isRecord(web.value)) return false
      const key = readSafely(web.value, name)
      if (!key.ok || key.value === undefined || key.value === null) return false
      const current = readSafely(binding, 'current')
      if (!current.ok) return false
      if (current.value === undefined) return true
      if (typeof current.value !== 'function') return false
      return Reflect.apply(current.value, undefined, []) === true
    } catch {
      return false
    }
  }
}

export function registerManaged(ctx: Host, programs?: Installation, skills?: SkillBinding): Promise<Registration> {
  return registerPreset(ctx, 'team', authorizeWebOf(ctx), programs, skills)
}

export async function webServiceStatus(web: Host['web']): Promise<WebServiceStatus> {
  if (
    !isRecord(web) ||
    typeof readValue(web, 'searchReady') !== 'function' ||
    typeof readValue(web, 'fetchReady') !== 'function'
  ) {
    return 'unavailable'
  }
  const service = web
  const probe = async (method: 'searchReady' | 'fetchReady'): Promise<boolean> => {
    try {
      const check = readValue(service, method)
      return typeof check === 'function' && (await Reflect.apply(check, service, [])) === true
    } catch {
      return false
    }
  }
  const [search, fetch] = await Promise.all([probe('searchReady'), probe('fetchReady')])
  return search && fetch ? 'ready' : 'partial'
}

export function webStatusOf(host: Host): Promise<WebServiceStatus> {
  return webServiceStatus(actualWeb(host))
}

function isCurrentAgent(value: unknown, sessionId: string): value is CurrentAgent {
  if (!isRecord(value)) return false
  const session = readValue(value, 'session')
  return readValue(value, 'id') === sessionId &&
    readValue(session, 'id') === sessionId &&
    isRecord(readValue(session, 'header')) &&
    objectValue(readValue(value, 'ctx'))
}

function currentAgent(host: Host, sessionId: string): CurrentAgent {
  const agents = readValue(host, 'agents')
  const get = readValue(agents, 'get')
  if (typeof get !== 'function') {
    return failTeam('TEAM_HOST_UNSUPPORTED', 'host', 'team host agents service is unavailable')
  }
  let candidate: unknown
  try {
    candidate = Reflect.apply(get, agents, [sessionId])
  } catch (cause) {
    return failTeam('TEAM_SESSION_UNAVAILABLE', 'workspace', 'host session is not current', cause)
  }
  if (!isCurrentAgent(candidate, sessionId)) {
    failTeam('TEAM_SESSION_UNAVAILABLE', 'workspace', 'host session is not current')
  }
  let verified: unknown
  try {
    verified = Reflect.apply(get, agents, [sessionId])
  } catch (cause) {
    return failTeam('TEAM_SESSION_UNAVAILABLE', 'workspace', 'host session is not current', cause)
  }
  if (verified !== candidate) {
    failTeam('TEAM_SESSION_UNAVAILABLE', 'workspace', 'host session is not current')
  }
  return candidate
}

function trustedWorkspace(host: Host, agent: CurrentAgent): string {
  const session = readValue(agent, 'session')
  const sessionId = readValue(session, 'id')
  if (typeof sessionId !== 'string' || sessionId.length === 0) {
    failTeam('TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'untrusted agent workspace')
  }
  const cwd = canonicalRoot(
    readValue(readValue(session, 'header'), 'cwd'),
    'TEAM_WORKSPACE_UNTRUSTED',
    'workspace',
    'untrusted agent workspace',
  )
  const registry = readValue(host, 'workspaceRegistry')
  const list = readValue(registry, 'list')
  if (!objectValue(registry) || typeof list !== 'function') {
    failTeam('TEAM_WORKSPACE_UNAVAILABLE', 'workspace', 'workspace registry unavailable')
  }
  let entries: unknown
  try {
    entries = Reflect.apply(list, registry, [])
  } catch (cause) {
    return failTeam('TEAM_WORKSPACE_UNAVAILABLE', 'workspace', 'workspace registry unavailable', cause)
  }
  if (!Array.isArray(entries)) {
    failTeam('TEAM_WORKSPACE_UNAVAILABLE', 'workspace', 'workspace registry unavailable')
  }
  const roots: readonly unknown[] = entries
  const matches: Record<PropertyKey, unknown>[] = []
  for (const entry of roots) {
    if (!isRecord(entry)) continue
    const ids = readValue(entry, 'sessionIds')
    if (!Array.isArray(ids)) continue
    const sessionIds: readonly unknown[] = ids
    if (sessionIds.includes(sessionId)) matches.push(entry)
  }
  const match = matches[0]
  if (matches.length !== 1 || match === undefined || readValue(match, 'path') !== cwd) {
    failTeam('TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'untrusted agent workspace')
  }
  return cwd
}

function operationServices(
  host: Host,
  config: TeamRootConfig,
  workspace: string,
  resolveHome: HomeResolver,
  target: CurrentAgent,
  targetSessionId: string,
): Services {
  return {
    resolveDshHome: () => resolveHostHome(resolveHome, config.home),
    configuredHome: config.home,
    workspace,
    hostSession: sessionId => {
      if (sessionId !== targetSessionId) return undefined
      const agents = readValue(host, 'agents')
      const get = readValue(agents, 'get')
      if (typeof get !== 'function') return undefined
      let found: unknown
      try {
        found = Reflect.apply(get, agents, [sessionId])
      } catch {
        return undefined
      }
      if (found !== target) return undefined
      const session = readValue(target, 'session')
      if (readValue(target, 'id') !== sessionId || readValue(session, 'id') !== sessionId) {
        return undefined
      }
      return target
    },
  }
}

function requireSessionId(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > 512) {
    failTeam('TEAM_REQUEST_INVALID', 'storage', 'invalid sessionId')
  }
  return value
}

function requireInstanceId(value: unknown): string {
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
  if (typeof value !== 'string' || !uuid.test(value)) {
    failTeam('TEAM_REQUEST_INVALID', 'storage', 'invalid instanceId')
  }
  return value
}

function ensureReady(runtime: RuntimeState): void {
  if (runtime.disposed) failTeam('TEAM_DISPOSED', 'lifecycle', 'team runtime is disposed')
}

function reuseStore(
  runtime: RuntimeState,
  config: TeamRootConfig,
  services: Services,
  sessionId: string,
  instanceId?: string,
): TeamOpened {
  const active = runtime.store
  if (!active || services.resolveDshHome() !== config.home || !services.hostSession(sessionId)) {
    return failTeam('TEAM_SESSION_UNAVAILABLE', 'workspace', 'session no longer current')
  }
  const binding = active.repository.transaction(tx => tx.binding(sessionId))
  if (instanceId === undefined) {
    if (binding !== null) return failTeam('TEAM_REQUEST_INVALID', 'storage', 'new session already belongs to a Team')
  } else if (active.instanceId !== instanceId || binding?.sessionId !== sessionId || binding.instanceId !== instanceId) {
    return failTeam('TEAM_STORAGE_FAILED', 'storage', 'unable to verify Team session')
  }
  return { store: active, binding }
}

function openRuntimeStore(runtime: RuntimeState, openStore: () => TeamOpened): TeamOpened {
  let opened: TeamOpened
  try {
    opened = openStore()
  } catch (cause) {
    if (isTeamCompositionError(cause)) throw cause
    const message = cause instanceof Error && cause.message.length > 0
      ? cause.message
      : 'unable to open team storage'
    return failTeam('TEAM_STORAGE_FAILED', 'storage', message, cause)
  }
  runtime.store = opened.store
  runtime.openedStores += 1
  return opened
}

function prepareOperation(
  host: Host,
  config: TeamRootConfig,
  resolveHome: HomeResolver,
  sessionId: string,
  instanceId?: string,
): PreparedOperation {
  const validSessionId = requireSessionId(sessionId)
  if (instanceId !== undefined) requireInstanceId(instanceId)
  const agent = currentAgent(host, validSessionId)
  const workspace = trustedWorkspace(host, agent)
  ensureDisjoint(config.home, workspace)
  return {
    agent,
    workspace,
    services: operationServices(host, config, workspace, resolveHome, agent, validSessionId),
  }
}

function runtimeDiagnostics(runtime: RuntimeState): TeamRuntimeDiagnostics {
  const state: TeamRuntimeDiagnostics['state'] = runtime.disposed ? 'disposed' : 'ready'
  const result: TeamRuntimeDiagnostics = {
    state,
    cleanup: runtime.cleanup,
    home: 'verified',
    storesOpened: runtime.openedStores,
  }
  return Object.freeze(result)
}

function shutdownRuntime(runtime: RuntimeState): Promise<void> {
  if (runtime.closing !== undefined) return runtime.closing
  runtime.disposed = true
  runtime.cleanup = 'pending'
  let resolveTask: (value: void | PromiseLike<void>) => void = () => undefined
  let rejectTask: (reason?: unknown) => void = () => undefined
  const task = new Promise<void>((resolve, reject) => {
    resolveTask = resolve
    rejectTask = reject
  })
  runtime.closing = task
  try {
    runtime.store?.close()
    runtime.store = undefined
    runtime.cleanup = 'complete'
    resolveTask(undefined)
  } catch (cause) {
    runtime.cleanup = 'failed'
    rejectTask(teamError('TEAM_CLEANUP_FAILED', 'lifecycle', 'team cleanup failed', cause))
  }
  void task.catch(() => { if (runtime.closing === task) runtime.closing = undefined })
  return task
}

export function createTeamOperations(
  host: Host,
  config: TeamRootConfig,
  resolveHome: HomeResolver,
  registration: Registration,
  legacy: LegacyTeamArchive,
): TeamOperations {
  const runtime: RuntimeState = {
    store: undefined,
    openedStores: 0,
    disposed: false,
    cleanup: 'none',
    closing: undefined,
  }

  return Object.freeze({
    config,
    registration,
    legacy,

    async workspaceStore(workspace: string, create: boolean): Promise<TeamStore | undefined> {
      ensureReady(runtime)
      const root = canonicalRoot(workspace, 'TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'invalid Team workspace')
      ensureDisjoint(config.home, root)
      if (await realpath(root) !== root || !(await lstat(root)).isDirectory()) {
        return failTeam('TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'workspace is no longer canonical')
      }

      // A view of an empty workspace may not initialize the data domain.
      // Only an explicit create operation can select initialize. Known v0.3.6
      // Team data was verified read-only before startup, so the new domain
      // opens with the explicit allowLegacy flag; all new-domain identity,
      // format and file checks remain in the single storage entry.
      const path = join(config.home, 'dsh-team-v040')
      let empty = false
      try {
        const info = await lstat(path)
        empty = info.isDirectory() && !info.isSymbolicLink() && (await readdir(path)).length === 0
      } catch (error) {
        if (!isRecord(error) || error.code !== 'ENOENT') throw error
        empty = true
      }
      ensureReady(runtime)
      if (host.workspaceRegistry?.list().filter(entry => entry.path === root).length !== 1) {
        return failTeam('TEAM_WORKSPACE_UNAVAILABLE', 'workspace', 'workspace is not uniquely registered')
      }
      const resolveDshHome = () => resolveHostHome(resolveHome, config.home)
      resolveDshHome()
      if (runtime.store) {
        if (empty) return failTeam('TEAM_STORAGE_FAILED', 'storage', 'Team data is no longer available')
        return runtime.store
      }
      if (empty && !create) return undefined
      return openRuntimeStore(runtime, () => startStorage({
        configuredHome: config.home, workspace: root, resolveDshHome, hostSession: () => undefined,
      }, { mode: empty ? 'initialize' : 'new-team', allowLegacy: true })).store
    },

    startTask(sessionId: string, mode: TeamTaskMode): TeamOpened {
      ensureReady(runtime)
      if (legacy.has(sessionId)) {
        failTeam('TEAM_LEGACY_CONFLICT', 'storage', 'session belongs to an archived legacy Team')
      }
      if (mode !== 'initialize' && mode !== 'new-team') {
        failTeam('TEAM_REQUEST_INVALID', 'storage', 'unknown storage mode')
      }
      const prepared = prepareOperation(host, config, resolveHome, sessionId)
      if (runtime.store) {
        if (mode === 'initialize') return failTeam('TEAM_REQUEST_INVALID', 'storage', 'Team Home already initialized')
        return reuseStore(runtime, config, prepared.services, sessionId)
      }
      return openRuntimeStore(runtime, () => startStorage(prepared.services, { mode, allowLegacy: true }))
    },

    restore(sessionId: string, instanceId: string): TeamOpened {
      ensureReady(runtime)
      if (legacy.has(sessionId)) {
        failTeam('TEAM_LEGACY_CONFLICT', 'storage', 'session belongs to an archived legacy Team')
      }
      const prepared = prepareOperation(host, config, resolveHome, sessionId, instanceId)
      if (runtime.store) return reuseStore(runtime, config, prepared.services, sessionId, instanceId)
      return openRuntimeStore(runtime, () => startStorage(prepared.services, {
        mode: 'resume',
        sessionId,
        instanceId,
        allowLegacy: true,
      }))
    },

    diagnostics(): TeamRuntimeDiagnostics {
      return runtimeDiagnostics(runtime)
    },

    shutdown(): Promise<void> {
      return shutdownRuntime(runtime)
    },
  })
}
