import type { Repository, Transaction } from '@dsh-agent-team/storage'

export type DirectoryEntry = Readonly<{ team: string; instanceId: string; leaderSessionId: string; name: string; workspace: string }>
export type DirectoryQuery = Readonly<{ canView: (entry: DirectoryEntry) => boolean; after?: number; limit?: number }>
export type DirectoryPage = Readonly<{ items: readonly DirectoryEntry[]; total: number; nextAfter: number | null }>

const SUBJECT = 'dsh.team-directory.v1:teams', EVENT = 'team.registered'
const DEFAULT_LIMIT = 20, MAX_LIMIT = 1000, BATCH = 1000
const ENTRY_KEYS: readonly string[] = ['team', 'instanceId', 'leaderSessionId', 'name', 'workspace']
const QUERY_KEYS: readonly string[] = ['canView', 'after', 'limit']
const LINK_KEYS: readonly string[] = ['sessionId', 'instanceId', 'role', 'team', 'member']
const ROW_KEYS: readonly string[] = ['subject', 'sequence', 'id', 'type', 'body']
const HEAD_ROW_KEYS: readonly string[] = ['subject', 'revision', 'appliedRevision', 'value', 'pending']
const HEAD_KEYS: readonly string[] = ['version']

function invalid(message: string): never { throw new TypeError(`invalid team directory: ${message}`) }
function invalidState(): never { throw new Error('invalid team directory state') }
function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
function isArray(value: unknown): value is readonly unknown[] { return Array.isArray(value) }
function hasKeys(record: Readonly<Record<string, unknown>>, allowed: readonly string[], exact: boolean): boolean {
  const names = Object.keys(record)
  return Object.getOwnPropertySymbols(record).length === 0 && (exact ? names.length === allowed.length : names.length <= allowed.length) && names.every((name) => allowed.includes(name) && 'value' in (Object.getOwnPropertyDescriptor(record, name) ?? {}))
}
function text(value: unknown, label: string, max: number): string { if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) invalid(label); return value }
function isCheck(value: unknown): value is (entry: DirectoryEntry) => boolean { return typeof value === 'function' }
function eventId(team: string): string { return `team:${team}` }

function parseEntry(value: unknown): DirectoryEntry {
  if (!isRecord(value) || !hasKeys(value, ENTRY_KEYS, true)) invalid('entry')
  return Object.freeze({
    team: text(value.team, 'team', 255), instanceId: text(value.instanceId, 'instanceId', 255), leaderSessionId: text(value.leaderSessionId, 'leaderSessionId', 512),
    name: text(value.name, 'name', 255), workspace: text(value.workspace, 'workspace', 255),
  })
}
function readEntry(value: unknown): DirectoryEntry | null { try { return parseEntry(value) } catch { return null } }

function requireTx(value: unknown): Transaction {
  if (!isRecord(value) || typeof value.get !== 'function' || typeof value.create !== 'function' || typeof value.append !== 'function' || typeof value.binding !== 'function') invalid('transaction')
  return value as unknown as Transaction
}
function requireRepository(value: unknown): Repository { if (!isRecord(value) || typeof value.transaction !== 'function') invalid('repository'); return value as unknown as Repository }
function parseQuery(value: unknown): Readonly<{ canView: (entry: DirectoryEntry) => boolean; after: number; limit: number }> {
  if (!isRecord(value) || !hasKeys(value, QUERY_KEYS, false)) invalid('query')
  const canView = value.canView
  if (!isCheck(canView)) invalid('canView')
  const after = value.after === undefined ? 0 : value.after, limit = value.limit === undefined ? DEFAULT_LIMIT : value.limit
  if (typeof after !== 'number' || !Number.isSafeInteger(after) || after < 0) invalid('after')
  if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1 || limit > MAX_LIMIT) invalid('limit')
  return { canView, after, limit }
}
function leaderBound(tx: Pick<Transaction, 'binding'>, entry: DirectoryEntry): boolean {
  const raw: unknown = tx.binding(entry.leaderSessionId)
  return isRecord(raw) && hasKeys(raw, LINK_KEYS, true) && typeof raw.member === 'string' && raw.member.trim().length > 0 &&
    raw.sessionId === entry.leaderSessionId && raw.instanceId === entry.instanceId && raw.role === 'leader' && raw.team === entry.team
}
function hasHead(tx: Pick<Transaction, 'get' | 'create'>, create: boolean): boolean {
  const raw: unknown = tx.get(SUBJECT)
  if (raw === null) { if (!create) return false; tx.create(SUBJECT, { version: 1 }); return true }
  if (!isRecord(raw) || !hasKeys(raw, HEAD_ROW_KEYS, true) || raw.subject !== SUBJECT || raw.pending !== null || raw.appliedRevision !== raw.revision) invalidState()
  const head = raw.value
  if (!isRecord(head) || !hasKeys(head, HEAD_KEYS, true) || head.version !== 1) invalidState()
  return true
}
function scan(tx: Pick<Transaction, 'events'>, visit: (sequence: number, event: Readonly<Record<string, unknown>>) => DirectoryEntry | null | undefined): DirectoryEntry | null | undefined {
  let cursor = 0
  for (;;) {
    const events: unknown = tx.events(SUBJECT, cursor, BATCH)
    if (!isArray(events)) invalidState()
    if (events.length === 0) return undefined
    for (const raw of events) {
      if (!isRecord(raw) || !hasKeys(raw, ROW_KEYS, true)) invalidState()
      const sequence = raw.sequence
      if (raw.subject !== SUBJECT || typeof sequence !== 'number' || !Number.isSafeInteger(sequence) || sequence <= cursor) invalidState()
      cursor = sequence
      const result = visit(sequence, raw)
      if (result !== undefined) return result
    }
    if (events.length < BATCH) return undefined
  }
}
function listEntries(tx: Transaction, query: ReturnType<typeof parseQuery>): DirectoryPage {
  if (!hasHead(tx, false)) return Object.freeze({ items: Object.freeze([]), total: 0, nextAfter: null })
  const items: DirectoryEntry[] = []
  let total = 0, last = 0, more = false
  scan(tx, (sequence, event) => {
    const id = event.id
    if (event.type !== EVENT || typeof id !== 'string') return undefined
    const entry = readEntry(event.body)
    if (entry === null || id !== eventId(entry.team) || !leaderBound(tx, entry) || query.canView(entry) !== true) return undefined
    total += 1
    if (sequence > query.after) { if (items.length < query.limit) { items.push(entry); last = sequence } else more = true }
    return undefined
  })
  return Object.freeze({ items: Object.freeze(items), total, nextAfter: more ? last : null })
}
function getEntry(tx: Transaction, team: string, canView: (entry: DirectoryEntry) => boolean): DirectoryEntry | null {
  if (!hasHead(tx, false)) return null
  const target = eventId(team)
  return scan(tx, (_sequence, event) => {
    if (event.type !== EVENT || event.id !== target) return undefined
    const entry = readEntry(event.body)
    return entry !== null && entry.team === team && leaderBound(tx, entry) && canView(entry) === true ? entry : null
  }) ?? null
}

export function createTeamDirectory(repositoryValue: Repository) {
  const repository = requireRepository(repositoryValue)
  return Object.freeze({
    register: (tx: Transaction, input: DirectoryEntry): DirectoryEntry => {
      const verified = requireTx(tx), entry = parseEntry(input)
      if (!leaderBound(verified, entry)) throw new Error('team directory leader binding not verified')
      hasHead(verified, true)
      verified.append(SUBJECT, eventId(entry.team), EVENT, { ...entry })
      return entry
    },
    list: (query: DirectoryQuery): DirectoryPage => {
      const parsed = parseQuery(query)
      return repository.transaction((tx) => listEntries(tx, parsed))
    },
    get: (team: string, canView: (entry: DirectoryEntry) => boolean): DirectoryEntry | null => {
      const key = text(team, 'team', 255)
      if (!isCheck(canView)) invalid('canView')
      return repository.transaction((tx) => getEntry(tx, key, canView))
    },
  })
}
