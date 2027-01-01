import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import type { Blueprint } from '@dsh-agent-team/domain'
import type { Agent, Binding, Host, Installation, Registration } from '@dsh-agent-team/dsh-adapter'
import type { ReadinessSnapshot, ReadinessStep } from './readiness.ts'
import type { startStorage } from './start-storage.ts'
import type { LegacyTeamArchive } from './legacy-team.ts'

export type TeamCompositionPhase =
  | 'config'
  | 'host'
  | 'home'
  | 'workspace'
  | 'preset'
  | 'storage'
  | 'lifecycle'

export type TeamCompositionErrorCode =
  | 'TEAM_CONFIG_INVALID'
  | 'TEAM_HOST_UNSUPPORTED'
  | 'TEAM_HOME_MODULE_UNAVAILABLE'
  | 'TEAM_HOME_UNRESOLVED'
  | 'TEAM_HOME_MISMATCH'
  | 'TEAM_SESSION_UNAVAILABLE'
  | 'TEAM_WORKSPACE_UNAVAILABLE'
  | 'TEAM_WORKSPACE_UNTRUSTED'
  | 'TEAM_PATH_OVERLAP'
  | 'TEAM_REQUEST_INVALID'
  | 'TEAM_PRESET_UNAVAILABLE'
  | 'TEAM_LIFECYCLE_UNAVAILABLE'
  | 'TEAM_STORAGE_FAILED'
  | 'TEAM_LEGACY_CONFLICT'
  | 'TEAM_DISPOSED'
  | 'TEAM_CLEANUP_FAILED'

export type TeamCompositionError = Error &
  Readonly<{ code: TeamCompositionErrorCode; phase: TeamCompositionPhase }>

export type TeamRootConfig = Readonly<{ home: string }>
export type TeamTaskMode = 'initialize' | 'new-team'
export type TeamOpened = ReturnType<typeof startStorage>
export type WebServiceStatus = 'unavailable' | 'partial' | 'ready'

export type TeamRuntimeDiagnostics = Readonly<{
  state: 'ready' | 'disposed'
  cleanup: 'none' | 'pending' | 'complete' | 'failed'
  home: 'verified'
  storesOpened: number
}>

export type TeamRuntime = Readonly<{
  managedMode: boolean
  installation?: Installation
  openExternal?(
    agent: Agent,
    blueprint: Blueprint,
    template: string,
    signal: AbortSignal,
  ): Promise<Binding['externalTools']>
  config: TeamRootConfig
  registration: Registration
  workspaceStore(workspace: string, create: boolean): Promise<TeamOpened['store'] | undefined>
  startTask(sessionId: string, mode: TeamTaskMode): TeamOpened
  restore(sessionId: string, instanceId: string): TeamOpened
  legacy: LegacyTeamArchive
  skillBinding?: Readonly<{ notify(agentId?: string): void }>
  diagnostics(): TeamRuntimeDiagnostics
  dispose(): Promise<void>
}>

export type TeamStartOptions = Readonly<{
  config?: unknown
  home?: string
  mcpServers?: unknown
  startSurface?: ReadinessStep
  managedMode?: boolean
}>

export type TeamController = Readonly<{
  readonly state: ReadinessSnapshot['state']
  readonly ready: Promise<ReadinessSnapshot>
  readonly runtime: TeamRuntime
  readonly registration: Registration
  status(): ReadinessSnapshot
  webStatus(): Promise<WebServiceStatus>
  stop(): Promise<ReadinessSnapshot>
}>

export type LifecycleContext = Readonly<{
  on(event: 'dispose', release: () => void): unknown
}>

export type TeamOperations = Readonly<{
  config: TeamRootConfig
  registration: Registration
  workspaceStore(workspace: string, create: boolean): Promise<TeamOpened['store'] | undefined>
  startTask(sessionId: string, mode: TeamTaskMode): TeamOpened
  restore(sessionId: string, instanceId: string): TeamOpened
  legacy: LegacyTeamArchive
  skillBinding?: Readonly<{ notify(agentId?: string): void }>
  diagnostics(): TeamRuntimeDiagnostics
  shutdown(): Promise<void>
}>

export type HomeResolver = () => unknown

export type TeamStartSelection = Readonly<{
  explicit: boolean
  mcpServers?: unknown
  value: unknown
  surface: ReadinessStep | undefined
  managedMode: boolean
}>

const PHASES: ReadonlySet<string> = new Set<string>([
  'config',
  'host',
  'home',
  'workspace',
  'preset',
  'storage',
  'lifecycle',
])

const CODES: ReadonlySet<string> = new Set<string>([
  'TEAM_CONFIG_INVALID',
  'TEAM_HOST_UNSUPPORTED',
  'TEAM_HOME_MODULE_UNAVAILABLE',
  'TEAM_HOME_UNRESOLVED',
  'TEAM_HOME_MISMATCH',
  'TEAM_SESSION_UNAVAILABLE',
  'TEAM_WORKSPACE_UNAVAILABLE',
  'TEAM_WORKSPACE_UNTRUSTED',
  'TEAM_PATH_OVERLAP',
  'TEAM_REQUEST_INVALID',
  'TEAM_PRESET_UNAVAILABLE',
  'TEAM_LIFECYCLE_UNAVAILABLE',
  'TEAM_STORAGE_FAILED',
  'TEAM_LEGACY_CONFLICT',
  'TEAM_DISPOSED',
  'TEAM_CLEANUP_FAILED',
])

export function isRecord(value: unknown): value is Record<PropertyKey, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function objectValue(value: unknown): value is object {
  return value !== null && (typeof value === 'object' || typeof value === 'function')
}

export function readValue(target: unknown, key: string): unknown {
  if (!objectValue(target)) return undefined
  try {
    return Reflect.get(target, key)
  } catch {
    return undefined
  }
}

function isPlainRecord(value: unknown): value is Record<PropertyKey, unknown> {
  if (!isRecord(value)) return false
  try {
    const prototype: unknown = Reflect.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
  } catch {
    return false
  }
}

export function teamError(
  code: TeamCompositionErrorCode,
  phase: TeamCompositionPhase,
  message: string,
  cause?: unknown,
): TeamCompositionError {
  const error: Error & {
    code: TeamCompositionErrorCode
    phase: TeamCompositionPhase
    cause?: unknown
  } = Object.assign(new Error(message), { name: 'TeamCompositionError', code, phase })
  if (cause !== undefined) error.cause = cause
  return error
}

export function failTeam(
  code: TeamCompositionErrorCode,
  phase: TeamCompositionPhase,
  message: string,
  cause?: unknown,
): never {
  throw teamError(code, phase, message, cause)
}

export function isTeamCompositionError(value: unknown): value is TeamCompositionError {
  if (!(value instanceof Error)) return false
  const code = readValue(value, 'code')
  const phase = readValue(value, 'phase')
  return typeof code === 'string' && CODES.has(code) && typeof phase === 'string' && PHASES.has(phase)
}

export function canonicalRoot(
  value: unknown,
  code: TeamCompositionErrorCode,
  phase: TeamCompositionPhase,
  message: string,
  cause?: unknown,
): string {
  if (typeof value !== 'string' || value.length === 0 || value.includes('\0') || !isAbsolute(value)) {
    return failTeam(code, phase, message, cause)
  }
  let normalized: string
  let parent: string
  try {
    normalized = resolve(value)
    parent = dirname(value)
  } catch (error) {
    return failTeam(code, phase, message, cause ?? error)
  }
  if (normalized !== value || parent === value) failTeam(code, phase, message, cause)
  return value
}

function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

export function ensureDisjoint(home: string, workspace: string): void {
  if (inside(home, workspace) || inside(workspace, home)) {
    failTeam('TEAM_PATH_OVERLAP', 'workspace', 'workspace overlaps home')
  }
}

export function defineTeamConfig(input: unknown): TeamRootConfig {
  if (!isPlainRecord(input)) {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'team configuration must be a plain object')
  }
  let keys: (string | symbol)[]
  try {
    keys = Reflect.ownKeys(input)
  } catch (error) {
    return failTeam('TEAM_CONFIG_INVALID', 'config', 'team configuration is not readable', error)
  }
  if (keys.length !== 1 || keys[0] !== 'home') {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'team configuration must contain only the home field')
  }
  let descriptor: PropertyDescriptor | undefined
  try {
    descriptor = Object.getOwnPropertyDescriptor(input, 'home')
  } catch (error) {
    return failTeam('TEAM_CONFIG_INVALID', 'config', 'team home is not readable', error)
  }
  if (descriptor === undefined || !('value' in descriptor)) {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'team home must be a data property')
  }
  const home = canonicalRoot(
    descriptor.value,
    'TEAM_CONFIG_INVALID',
    'config',
    'team home must be a canonical absolute non-root path',
  )
  return Object.freeze({ home })
}

export async function loadHomeResolver(): Promise<HomeResolver> {
  let loaded: unknown
  try {
    loaded = await import('@deepseek-ai/dsh-home-paths')
  } catch (cause) {
    return failTeam(
      'TEAM_HOME_MODULE_UNAVAILABLE',
      'home',
      'public DSH home path service is unavailable',
      cause,
    )
  }
  if (!isRecord(loaded)) {
    return failTeam('TEAM_HOME_MODULE_UNAVAILABLE', 'home', 'public DSH home path service is invalid')
  }
  const candidate = readValue(loaded, 'resolveDshHome')
  if (typeof candidate !== 'function') {
    return failTeam(
      'TEAM_HOME_MODULE_UNAVAILABLE',
      'home',
      'public DSH home path service does not export resolveDshHome',
    )
  }
  return () => Reflect.apply(candidate, undefined, [])
}

export function resolveHostHome(resolveHome: HomeResolver, configuredHome?: string): string {
  let value: unknown
  try {
    value = resolveHome()
  } catch (cause) {
    if (isTeamCompositionError(cause)) throw cause
    return failTeam('TEAM_HOME_UNRESOLVED', 'home', 'unable to resolve DSH home', cause)
  }
  const resolved = canonicalRoot(
    value,
    'TEAM_HOME_UNRESOLVED',
    'home',
    'resolved DSH home must be a canonical absolute non-root path',
  )
  if (configuredHome !== undefined && resolved !== configuredHome) {
    failTeam('TEAM_HOME_MISMATCH', 'home', 'configuredHome does not match resolveDshHome()')
  }
  return resolved
}

function isHost(value: unknown): value is Host {
  if (!isRecord(value)) return false
  const agents = readValue(value, 'agents')
  const registry = readValue(value, 'workspaceRegistry')
  const on = readValue(value, 'on')
  return (
    typeof readValue(agents, 'get') === 'function' &&
    typeof readValue(registry, 'list') === 'function' &&
    typeof on === 'function'
  )
}

export function requireHost(host: unknown): Host {
  if (!isHost(host)) {
    return failTeam(
      'TEAM_HOST_UNSUPPORTED',
      'host',
      'team host does not expose the required lifecycle services',
    )
  }
  return host
}

function isReadinessStep(value: unknown): value is ReadinessStep {
  return typeof value === 'function'
}

type OptionRead = Readonly<{ present: boolean; value: unknown }>

function readOption(options: Record<PropertyKey, unknown>, key: string): OptionRead {
  let descriptor: PropertyDescriptor | undefined
  try {
    descriptor = Object.getOwnPropertyDescriptor(options, key)
  } catch (cause) {
    return failTeam('TEAM_CONFIG_INVALID', 'config', 'team options are not readable', cause)
  }
  if (descriptor === undefined) return { present: false, value: undefined }
  if (!('value' in descriptor)) {
    failTeam('TEAM_CONFIG_INVALID', 'config', `team option ${key} must be a data property`)
  }
  return { present: true, value: descriptor.value }
}

export function parseTeamStartOptions(options: TeamStartOptions | undefined): TeamStartSelection {
  if (options === undefined) return { explicit: false, value: undefined, surface: undefined, managedMode: false }
  if (!isPlainRecord(options)) {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'team options must be a plain object')
  }
  let keys: (string | symbol)[]
  try {
    keys = Reflect.ownKeys(options)
  } catch (cause) {
    return failTeam('TEAM_CONFIG_INVALID', 'config', 'team options are not readable', cause)
  }
  for (const key of keys) {
    if (key !== 'config' && key !== 'home' && key !== 'mcpServers' && key !== 'startSurface' && key !== 'managedMode') {
      failTeam('TEAM_CONFIG_INVALID', 'config', 'unsupported team option')
    }
  }
  const hasConfig = keys.includes('config')
  const hasHome = keys.includes('home')
  if (hasConfig && hasHome) {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'team options cannot contain both config and home')
  }
  const mcpServers = readOption(options, 'mcpServers').value
  const managedOption = readOption(options, 'managedMode')
  if (managedOption.present && managedOption.value !== undefined && typeof managedOption.value !== 'boolean') {
    failTeam('TEAM_CONFIG_INVALID', 'config', 'managedMode must be a boolean')
  }
  const managedMode = managedOption.value === true
  const surfaceOption = readOption(options, 'startSurface')
  let surface: ReadinessStep | undefined
  if (surfaceOption.present && surfaceOption.value !== undefined) {
    if (!isReadinessStep(surfaceOption.value)) {
      failTeam('TEAM_CONFIG_INVALID', 'config', 'startSurface must be a function')
    }
    surface = surfaceOption.value
  }
  if (hasConfig) {
    const value = readOption(options, 'config').value
    return value === undefined
      ? { explicit: false, value: undefined, surface, mcpServers, managedMode }
      : { explicit: true, value, surface, mcpServers, managedMode }
  }
  if (hasHome) {
    const value = readOption(options, 'home').value
    return value === undefined
      ? { explicit: false, value: undefined, surface, mcpServers, managedMode }
      : { explicit: true, value: { home: value }, surface, mcpServers, managedMode }
  }
  return { explicit: false, value: undefined, surface, mcpServers, managedMode }
}
