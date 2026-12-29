import { constants, lstat, open, readdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { LegacyTeamDataError } from '@dsh-agent-team/storage'
import type { LegacyTeamSummary } from '@dsh-agent-team/contracts'

export type LegacyTeamIdentity = Readonly<{ role: 'leader' | 'member'; rootSessionId: string }>

// Read-only view of a known v0.3.6 Team domain. Nothing here opens the old
// records, takes a lock, or writes to the old home. A malformed or unknown
// marker throws LegacyTeamDataError so the Team stays paused and diagnostic.
export type LegacyTeamArchive = Readonly<{
  teams: readonly LegacyTeamSummary[]
  hasSessions: boolean
  has(sessionId: string): boolean
  identity(sessionId: string): LegacyTeamIdentity | undefined
  teamsFor(workspace: string): readonly LegacyTeamSummary[]
}>

type Row = Record<string, unknown>
type Source = Readonly<{
  teamSessions: Map<string, Row>
  memberInstances: Map<string, Row>
  sessionBindings: Map<string, Row>
}>
type TeamSeed = {
  rootSessionId: string
  name: string
  workspace: string
  createdAt: string
  blueprintId: string
  memberCount: number
}

// A single legacy unit aggregates every table and grows with the old installation;
// per-record files stay under the much smaller limit below. 64 MiB covers the
// observed real cumulative size in #1055 while keeping the read allocation bounded.
const MAX_FILE_BYTES = 4 * 1024 * 1024
const MAX_SINGLE_FILE_BYTES = 64 * 1024 * 1024
const MAX_FILES = 20_000
const KNOWN_TABLES = ['team_sessions', 'member_instances', 'session_bindings'] as const
const tableNames: ReadonlySet<string> = new Set(KNOWN_TABLES)
const decoder = new TextDecoder('utf-8', { fatal: true })

function legacyError(message: string): LegacyTeamDataError {
  return new LegacyTeamDataError(message)
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && (error as { code?: unknown }).code === code
}

async function optionalLstat(path: string, label: string) {
  try {
    return await lstat(path, { bigint: true })
  } catch (error) {
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) return undefined
    throw legacyError(`unable to inspect legacy Team path ${label}`)
  }
}

function isRecord(value: unknown): value is Row {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function own(record: Row, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(record, key)
  return descriptor !== undefined && 'value' in descriptor ? descriptor.value : undefined
}

function textField(record: Row, key: string, label: string): string | undefined {
  const value = own(record, key)
  if (value === undefined) return undefined
  if (typeof value !== 'string') throw legacyError(`legacy Team record ${label}.${key} is not text`)
  return value
}

function requiredText(record: Row, key: string, label: string): string {
  const value = textField(record, key, label)
  if (value === undefined || value.trim().length === 0) {
    throw legacyError(`legacy Team record ${label} is missing ${key}`)
  }
  return value
}

function tooLarge(label: string, size: bigint, limit: number): LegacyTeamDataError {
  return legacyError(
    `legacy Team data ${label} is too large (${String(size)} bytes; limit ${String(limit)} bytes); ` +
    'restore the original version or use a separate empty DSH_HOME',
  )
}

async function readRegular(path: string, label: string, limit = MAX_FILE_BYTES): Promise<string> {
  const named = await optionalLstat(path, label)
  if (named === undefined) throw legacyError(`legacy Team data is incomplete: missing ${label}`)
  if (named.isSymbolicLink() || !named.isFile()) {
    throw legacyError(`legacy Team data ${label} is not a regular file`)
  }
  if (named.size > BigInt(limit)) throw tooLarge(label, named.size, limit)
  let handle
  try {
    handle = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW)
    const info = await handle.stat({ bigint: true })
    if (!info.isFile()) throw legacyError(`legacy Team data ${label} is not a regular file`)
    if (info.size > BigInt(limit)) throw tooLarge(label, info.size, limit)
    const size = Number(info.size)
    const bytes = Buffer.alloc(size)
    let offset = 0
    while (offset < size) {
      const { bytesRead } = await handle.read(bytes, offset, size - offset, offset)
      if (bytesRead <= 0) throw legacyError(`legacy Team data ${label} changed while reading`)
      offset += bytesRead
    }
    try {
      return decoder.decode(bytes)
    } catch {
      throw legacyError(`legacy Team data ${label} is not valid UTF-8`)
    }
  } catch (error) {
    if (error instanceof LegacyTeamDataError) throw error
    throw legacyError(`legacy Team data ${label} is unreadable`)
  } finally {
    if (handle !== undefined) {
      try {
        await handle.close()
      } catch {
        // A read handle close failure cannot change what was already read.
      }
    }
  }
}

function parseJson(textValue: string, label: string): unknown {
  try {
    return JSON.parse(textValue)
  } catch {
    throw legacyError(`legacy Team data ${label} is not valid JSON`)
  }
}

function decodeRow(value: unknown, label: string): Row {
  let parsed: unknown = value
  if (typeof value === 'string') parsed = parseJson(value, label)
  if (!isRecord(parsed)) throw legacyError(`legacy Team data ${label} is not an object`)
  return parsed
}

function emptySource(): Source {
  return {
    teamSessions: new Map(),
    memberInstances: new Map(),
    sessionBindings: new Map(),
  }
}

function sourceTable(source: Source, table: (typeof KNOWN_TABLES)[number]): Map<string, Row> {
  if (table === 'team_sessions') return source.teamSessions
  if (table === 'member_instances') return source.memberInstances
  return source.sessionBindings
}

async function readSingleFile(path: string, label: string, source: Source): Promise<void> {
  const document = parseJson(await readRegular(path, label, MAX_SINGLE_FILE_BYTES), label)
  if (!isRecord(document)) throw legacyError(`legacy Team data ${label} is not a unit`)
  const unit = own(document, 'unit')
  if (
    !isRecord(unit) ||
    own(unit, 'name') !== 'team_domain' ||
    own(unit, 'version') !== 2
  ) {
    throw legacyError(`legacy Team data ${label} is not a supported team_domain unit`)
  }
  const tables = own(document, 'tables')
  if (!isRecord(tables)) throw legacyError(`legacy Team data ${label} has no tables`)
  for (const table of KNOWN_TABLES) {
    const raw = own(tables, table)
    if (raw === undefined) continue
    if (!isRecord(raw)) throw legacyError(`legacy Team data ${label} table ${table} is not an object`)
    const target = sourceTable(source, table)
    for (const key of Object.keys(raw)) {
      target.set(key, decodeRow(own(raw, key), `${label}/${table}/${key}`))
    }
  }
}

async function readRecordValue(path: string, label: string): Promise<unknown> {
  const document = parseJson(await readRegular(path, label), label)
  if (!isRecord(document)) throw legacyError(`legacy Team record ${label} is not a document`)
  if (own(document, 'version') !== 2) {
    throw legacyError(`legacy Team record ${label} has an unsupported version`)
  }
  if (!Object.hasOwn(document, 'record')) {
    throw legacyError(`legacy Team record ${label} has no record value`)
  }
  return own(document, 'record')
}

async function readTableDirectory(
  directory: string,
  table: (typeof KNOWN_TABLES)[number],
  label: string,
  source: Source,
): Promise<void> {
  let names: string[]
  try {
    names = (await readdir(directory)).sort()
  } catch {
    throw legacyError(`legacy Team table ${label} is unreadable`)
  }
  const target = sourceTable(source, table)
  for (const name of names) {
    const path = join(directory, name)
    const info = await optionalLstat(path, `${label}/${name}`)
    if (info === undefined) throw legacyError(`legacy Team data is incomplete: missing ${label}/${name}`)
    if (info.isSymbolicLink()) throw legacyError(`legacy Team data ${label}/${name} is a symbolic link`)
    if (!info.isFile() || !name.endsWith('.json')) {
      throw legacyError(`legacy Team table ${label} has an unsupported entry ${name}`)
    }
    const key = name.slice(0, -'.json'.length)
    if (key.length === 0) throw legacyError(`legacy Team table ${label} has an empty record key`)
    target.set(key, decodeRow(await readRecordValue(path, `${label}/${name}`), `${label}/${name}`))
  }
}

async function readPerRecordDirectory(directory: string, label: string, source: Source): Promise<void> {
  let names: string[]
  try {
    names = (await readdir(directory)).sort()
  } catch {
    throw legacyError(`legacy Team data ${label} is unreadable`)
  }
  let files = 0
  for (const name of names) {
    const path = join(directory, name)
    const info = await optionalLstat(path, `${label}/${name}`)
    if (info === undefined) throw legacyError(`legacy Team data is incomplete: missing ${label}/${name}`)
    if (info.isSymbolicLink()) throw legacyError(`legacy Team data ${label}/${name} is a symbolic link`)
    if (tableNames.has(name)) {
      if (!info.isDirectory()) throw legacyError(`legacy Team data ${label}/${name} is not a table directory`)
      await readTableDirectory(path, name as (typeof KNOWN_TABLES)[number], `${label}/${name}`, source)
      continue
    }
    if (name === 'global.json') {
      if (!info.isFile()) throw legacyError(`legacy Team data ${label}/global.json is not a regular file`)
      await readRecordValue(path, `${label}/global.json`)
      files += 1
      continue
    }
    if (name.endsWith('.json') && tableNames.has(name.slice(0, -'.json'.length))) {
      throw legacyError(`legacy Team data ${label} uses an unsupported flat layout`)
    }
    if (info.isFile()) {
      throw legacyError(`legacy Team data ${label} has an unsupported entry ${name}`)
    }
    if (!info.isDirectory()) throw legacyError(`legacy Team data ${label} has an unsupported entry ${name}`)
    // Unknown table directories are unrelated to session identity and are kept untouched.
  }
  files += source.teamSessions.size + source.memberInstances.size + source.sessionBindings.size
  if (files > MAX_FILES) throw legacyError(`legacy Team data ${label} has too many records`)
}

function addIdentity(
  identities: Map<string, LegacyTeamIdentity>,
  sessionId: string,
  role: 'leader' | 'member',
  rootSessionId: string,
  label: string,
): void {
  if (sessionId.trim().length === 0) throw legacyError(`legacy Team session identity is empty at ${label}`)
  if (rootSessionId.trim().length === 0) {
    throw legacyError(`legacy Team session identity root is empty at ${label}`)
  }
  const existing = identities.get(sessionId)
  if (existing !== undefined && (existing.role !== role || existing.rootSessionId !== rootSessionId)) {
    throw legacyError(`legacy Team session identity conflicts at ${label}`)
  }
  identities.set(sessionId, Object.freeze({ role, rootSessionId }))
}

function nonEmpty(...values: readonly (string | undefined)[]): string | undefined {
  for (const value of values) {
    if (value !== undefined && value.trim().length > 0) return value
  }
  return undefined
}

function emptyArchive(): LegacyTeamArchive {
  return Object.freeze({
    teams: Object.freeze([]),
    hasSessions: false,
    has: (_sessionId: string) => false,
    identity: (_sessionId: string) => undefined,
    teamsFor: (_workspace: string) => Object.freeze([]),
  })
}

function buildArchive(source: Source): LegacyTeamArchive {
  const identities = new Map<string, LegacyTeamIdentity>()
  const teams = new Map<string, TeamSeed>()
  const memberCounts = new Map<string, number>()

  for (const [key, row] of source.teamSessions) {
    const label = `team_sessions/${key}`
    const rootSessionId = requiredText(row, 'rootSessionId', label)
    if (teams.has(rootSessionId)) throw legacyError(`legacy Team has duplicate team session ${rootSessionId}`)
    const blueprint = own(row, 'blueprint')
    let blueprintId = ''
    if (blueprint !== undefined) {
      if (!isRecord(blueprint)) throw legacyError(`legacy Team record ${label}.blueprint is not an object`)
      blueprintId = textField(blueprint, 'blueprintId', `${label}.blueprint`) ?? ''
    }
    const name = nonEmpty(
      textField(row, 'name', label),
      textField(row, 'title', label),
      blueprintId,
    ) ?? '旧团队'
    const workspace = textField(row, 'defaultWorkspace', label) ?? ''
    const createdAt = textField(row, 'createdAt', label) ?? ''
    teams.set(rootSessionId, {
      rootSessionId,
      name,
      workspace,
      createdAt,
      blueprintId,
      memberCount: 0,
    })
    addIdentity(identities, rootSessionId, 'leader', rootSessionId, label)
  }

  for (const [key, row] of source.memberInstances) {
    const label = `member_instances/${key}`
    const root = textField(row, 'rootSessionId', label)
    if (root !== undefined && root.trim().length === 0) {
      throw legacyError(`legacy Team record ${label} has an empty rootSessionId`)
    }
    const child = textField(row, 'childSessionId', label)
    if (child === undefined) continue
    if (child.trim().length === 0) throw legacyError(`legacy Team record ${label} has an empty childSessionId`)
    if (root === undefined) {
      throw legacyError(`legacy Team record ${label} has a child session without a root session`)
    }
    memberCounts.set(root, (memberCounts.get(root) ?? 0) + 1)
    addIdentity(identities, child, 'member', root, label)
  }

  for (const [key, row] of source.sessionBindings) {
    const label = `session_bindings/${key}`
    const kind = textField(row, 'kind', label)
    if (kind === undefined) throw legacyError(`legacy Team record ${label} is missing kind`)
    if (kind === 'ordinary') continue
    const recorded = textField(row, 'sessionId', label)
    if (recorded !== undefined && recorded !== key) {
      throw legacyError(`legacy Team record ${label} has a mismatched sessionId`)
    }
    const sessionId = recorded ?? key
    if (kind === 'team-root') {
      addIdentity(identities, sessionId, 'leader', sessionId, label)
      continue
    }
    if (kind === 'team-member') {
      const rootSessionId = requiredText(row, 'rootSessionId', label)
      addIdentity(identities, sessionId, 'member', rootSessionId, label)
      continue
    }
    throw legacyError(`legacy Team record ${label} has an unknown binding kind`)
  }

  for (const [rootSessionId, team] of teams) {
    team.memberCount = memberCounts.get(rootSessionId) ?? 0
  }
  const summaries = [...teams.values()]
    .map(team => Object.freeze({ ...team }))
    .sort((left, right) =>
      left.createdAt < right.createdAt ? -1 : left.createdAt > right.createdAt ? 1
        : left.rootSessionId < right.rootSessionId ? -1 : left.rootSessionId > right.rootSessionId ? 1 : 0)
  const frozenTeams = Object.freeze(summaries)
  const frozenIdentities = new Map(identities)
  return Object.freeze({
    teams: frozenTeams,
    hasSessions: frozenIdentities.size > 0,
    has: (sessionId: string) => typeof sessionId === 'string' && frozenIdentities.has(sessionId),
    identity: (sessionId: string) => {
      if (typeof sessionId !== 'string') return undefined
      const found = frozenIdentities.get(sessionId)
      return found === undefined ? undefined : Object.freeze({ ...found })
    },
    teamsFor: (workspace: string) =>
      Object.freeze(frozenTeams.filter(team => team.workspace === workspace).map(team => Object.freeze({ ...team }))),
  })
}

async function inspectHome(home: string) {
  try {
    return await lstat(home, { bigint: true })
  } catch {
    throw legacyError('team home is unavailable')
  }
}

export async function inspectLegacyTeam(home: string): Promise<LegacyTeamArchive> {
  const homeInfo = await inspectHome(home)
  if (!homeInfo.isDirectory() || homeInfo.isSymbolicLink() || await realpath(home) !== home) {
    throw legacyError('team home is not a canonical real directory')
  }
  const state = await optionalLstat(join(home, 'team-state'), 'team-state')
  if (state !== undefined) throw legacyError('unsupported legacy Team marker: team-state')

  const storagesPath = join(home, 'storages')
  const storages = await optionalLstat(storagesPath, 'storages')
  if (storages === undefined) return emptyArchive()
  if (storages.isSymbolicLink() || !storages.isDirectory()) {
    throw legacyError('legacy Team storage parent is not a real directory')
  }
  let names: string[]
  try {
    names = (await readdir(storagesPath)).sort()
  } catch {
    throw legacyError('legacy Team storage parent is unreadable')
  }
  for (const name of names) {
    if (name === 'team_domain' || name === 'team_domain.json') continue
    if (name.startsWith('team_domain.') || name.startsWith('team_domain-') || name.startsWith('team_domain_')) {
      throw legacyError(`unsupported legacy Team marker: storages/${name}`)
    }
  }
  const singlePath = join(storagesPath, 'team_domain.json')
  const directoryPath = join(storagesPath, 'team_domain')
  const singleInfo = await optionalLstat(singlePath, 'storages/team_domain.json')
  const directoryInfo = await optionalLstat(directoryPath, 'storages/team_domain')
  if (singleInfo === undefined && directoryInfo === undefined) return emptyArchive()
  const source = emptySource()
  if (singleInfo !== undefined) {
    if (singleInfo.isSymbolicLink() || !singleInfo.isFile()) {
      throw legacyError('legacy Team marker storages/team_domain.json is not a regular file')
    }
    await readSingleFile(singlePath, 'storages/team_domain.json', source)
  }
  if (directoryInfo !== undefined) {
    if (directoryInfo.isSymbolicLink() || !directoryInfo.isDirectory()) {
      throw legacyError('legacy Team marker storages/team_domain is not a directory')
    }
    await readPerRecordDirectory(directoryPath, 'storages/team_domain', source)
  }
  return buildArchive(source)
}
