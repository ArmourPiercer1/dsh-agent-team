import { lstat, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { registerPreset } from '@dsh-agent-team/dsh-adapter'
import type { Host, Installation, Registration } from '@dsh-agent-team/dsh-adapter'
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

type CurrentAgent = NonNullable<ReturnType<Host['agents']['get']>>
type TeamStore = TeamOpened['store']
type WebService = NonNullable<Host['web']>
type WebAuthorization = Parameters<typeof registerPreset>[2]
type ReadResult = Readonly<{ ok: true; value: unknown }> | Readonly<{ ok: false }>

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

export function registerManaged(ctx: Host, programs?: Installation): Promise<Registration> {
  return registerPreset(ctx, 'team', authorizeWebOf(ctx), programs)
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

export function createTeamOperations(
  host: Host,
  config: TeamRootConfig,
  resolveHome: HomeResolver,
  registration: Registration,
): TeamOperations {
  let store: TeamStore | undefined
  let openedStores = 0
  let disposed = false
  let cleanup: TeamRuntimeDiagnostics['cleanup'] = 'none'
  let closing: Promise<void> | undefined

  function ensureReady(): void {
    if (disposed) failTeam('TEAM_DISPOSED', 'lifecycle', 'team runtime is disposed')
  }

  // One process owns one Home lock. Every later admission still verifies the
  // host session and workspace and uses a fresh read of its durable binding.
  function reuse(services: Services, sessionId: string, instanceId?: string): TeamOpened {
    const active = store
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

  function open(openStore: () => TeamOpened): TeamOpened {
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
    store = opened.store
    openedStores += 1
    return opened
  }

  function prepare(sessionId: string, instanceId?: string): {
    agent: CurrentAgent
    workspace: string
    services: Services
  } {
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

  function shutdown(): Promise<void> {
    if (closing !== undefined) return closing
    disposed = true
    cleanup = 'pending'
    let resolveTask: (value: void | PromiseLike<void>) => void = () => undefined
    let rejectTask: (reason?: unknown) => void = () => undefined
    const task = new Promise<void>((resolve, reject) => {
      resolveTask = resolve
      rejectTask = reject
    })
    closing = task
    try {
      store?.close()
      store = undefined
      cleanup = 'complete'
      resolveTask(undefined)
    } catch (cause) {
      cleanup = 'failed'
      rejectTask(teamError('TEAM_CLEANUP_FAILED', 'lifecycle', 'team cleanup failed', cause))
    }
    void task.catch(() => { if (closing === task) closing = undefined })
    return task
  }

  return Object.freeze({
    config,
    registration,

    async workspaceStore(workspace: string, create: boolean): Promise<TeamStore | undefined> {
      ensureReady()
      const root = canonicalRoot(workspace, 'TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'invalid Team workspace')
      ensureDisjoint(config.home, root)
      if (await realpath(root) !== root || !(await lstat(root)).isDirectory()) {
        return failTeam('TEAM_WORKSPACE_UNTRUSTED', 'workspace', 'workspace is no longer canonical')
      }

      // A view of an empty workspace may not initialize the data domain.
      // Only an explicit create operation can select initialize. All identity,
      // legacy-data and file checks remain in the single storage entry.
      const path = join(config.home, 'dsh-team-v040')
      let empty = false
      try {
        const info = await lstat(path)
        empty = info.isDirectory() && !info.isSymbolicLink() && (await readdir(path)).length === 0
      } catch (error) {
        if (!isRecord(error) || error.code !== 'ENOENT') throw error
        empty = true
      }
      ensureReady()
      if (host.workspaceRegistry?.list().filter(entry => entry.path === root).length !== 1) {
        return failTeam('TEAM_WORKSPACE_UNAVAILABLE', 'workspace', 'workspace is not uniquely registered')
      }
      const resolveDshHome = () => resolveHostHome(resolveHome, config.home)
      resolveDshHome()
      if (store) {
        if (empty) return failTeam('TEAM_STORAGE_FAILED', 'storage', 'Team data is no longer available')
        return store
      }
      if (empty && !create) return undefined
      return open(() => startStorage({
        configuredHome: config.home, workspace: root, resolveDshHome, hostSession: () => undefined,
      }, { mode: empty ? 'initialize' : 'new-team' })).store
    },

    startTask(sessionId: string, mode: TeamTaskMode): TeamOpened {
      ensureReady()
      if (mode !== 'initialize' && mode !== 'new-team') {
        failTeam('TEAM_REQUEST_INVALID', 'storage', 'unknown storage mode')
      }
      const prepared = prepare(sessionId)
      if (store) {
        if (mode === 'initialize') return failTeam('TEAM_REQUEST_INVALID', 'storage', 'Team Home already initialized')
        return reuse(prepared.services, sessionId)
      }
      return open(() => startStorage(prepared.services, { mode }))
    },

    restore(sessionId: string, instanceId: string): TeamOpened {
      ensureReady()
      const prepared = prepare(sessionId, instanceId)
      if (store) return reuse(prepared.services, sessionId, instanceId)
      return open(() => startStorage(prepared.services, {
        mode: 'resume',
        sessionId,
        instanceId,
      }))
    },

    diagnostics(): TeamRuntimeDiagnostics {
      const state: TeamRuntimeDiagnostics['state'] = disposed ? 'disposed' : 'ready'
      const result: TeamRuntimeDiagnostics = {
        state,
        cleanup,
        home: 'verified',
        storesOpened: openedStores,
      }
      return Object.freeze(result)
    },

    shutdown,
  })
}
