import { createTeam, evolve, DomainError } from '@dsh-agent-team/domain'
import { clearMemberMounts } from './skills.ts'
import type { Assignment, Member, MemberAction, TeamState } from '@dsh-agent-team/domain'

export type WorkBinding = Readonly<{
  sessionId: string
  instanceId: string
  role: 'leader' | 'member'
  team: string
  member: string
}>
type Plain = Readonly<Record<string, unknown>>
type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json }
type Mode = Assignment['mode']
type Row = Readonly<{ subject: string, revision: number, appliedRevision: number, value: Plain, pending: Plain | null }>
type Event = Readonly<{ subject: string, sequence: number, id: string, type: string, body: Plain }>
type Receipt = Readonly<{ type: string, body: Plain }>
type Tx = Readonly<{
  get(subject: string): Row | null, create(subject: string, value: Plain): Row
  change(expected: Row, value: Plain, intent: null): Row, binding(sessionId: string): unknown
  append(subject: string, id: string, type: string, body: Plain): Event
}>
type Repository = Readonly<{ transaction<T>(operation: (tx: Tx) => T): T }>
type Outcome = Readonly<{ work: string, revision: number, mode: Mode, result?: Json }>
type Projection = Readonly<{ owner: string, revision: number, mode: Mode, result?: Json }>
type Index = Readonly<{ version: 1, team: string, createId: string, results: Readonly<Record<string, Projection>> }>
type ParsedCommand = Readonly<{ action: MemberAction, result?: Json }>
type Keys = Readonly<{ state: string, index: string }>
type Command =
  | Readonly<{ kind: 'create', id: string, template: string }>
  | Readonly<{ kind: 'assign', id: string, work: string, mode: Mode }>
  | Readonly<{ kind: 'finish', id: string, work: string, result?: Json }>
  | Readonly<{ kind: 'archive' | 'restore' | 'terminate' | 'unload', id: string }>
type CreateInput = Readonly<{ commandId: string, templates: readonly string[], limit: number }>
type EvolveInput = Command & Readonly<{ commandId: string, expectedRevision: number }>
const EVENT = 'work'
const MAX = Number.MAX_SAFE_INTEGER
const MAX_ID = 2048
const INVALID_ACTION: MemberAction = Object.freeze({ kind: 'archive', actor: '', id: '' })
const FIELDS = {
  create: ['id', 'template'], assign: ['id', 'work', 'mode'], finish: ['id', 'work'],
  archive: ['id'], restore: ['id'], terminate: ['id'], unload: ['id'],
} as const

const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)
function fail(code: string, message: string): never { throw new DomainError(code, message) }
function isPlain(value: unknown): value is Plain {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
function exact(value: Plain, required: readonly string[], optional: readonly string[] = []): boolean {
  return required.every(key => hasOwn(value, key)) && Object.keys(value).every(key => required.includes(key) || optional.includes(key))
}
function text(value: unknown, name: string, max = MAX_ID, code = 'INVALID_INPUT'): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) fail(code, `invalid ${name}`)
  return value
}
const isInt = (value: unknown, min = 0, max = MAX): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
function integer(value: unknown, name: string, min = 0, max = MAX): number {
  return isInt(value, min, max) ? value : fail('INVALID_INPUT', `invalid ${name}`)
}
function json(value: unknown, code: string, depth = 0, seen = new Set<object>()): Json {
  if (depth > 32) fail(code, 'result too deep')
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  if (typeof value === 'number') return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : fail(code, 'invalid number')
  if (typeof value !== 'object' || seen.has(value)) fail(code, 'invalid or cyclic result')
  seen.add(value)
  try {
    if (Array.isArray(value)) return value.map(item => json(item, code, depth + 1, seen))
    const proto: unknown = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) fail(code, 'invalid result')
    return Object.fromEntries(Object.keys(value).sort().map(key => [key, json((value as Record<string, unknown>)[key], code, depth + 1, seen)] as const))
  } finally { seen.delete(value) }
}
function sameBody(left: unknown, right: unknown): boolean {
  return JSON.stringify(json(left, 'INVALID_STATE')) === JSON.stringify(json(right, 'INVALID_STATE'))
}
// Storage identifiers have a 255-character ceiling. Both components are
// server-issued IDs. Length framing keeps user-visible separators unambiguous.
function receiptKey(team: string, command: string): string {
  return `dsh.work.v1:receipt:${team.length}:${team}:${command}`
}

function bindingOf(raw: unknown, code: string): WorkBinding {
  if (!isPlain(raw) || !exact(raw, ['sessionId', 'instanceId', 'role', 'team', 'member'])) fail(code, 'invalid binding')
  const role = raw.role
  if (role !== 'leader' && role !== 'member') fail(code, 'invalid binding role')
  return Object.freeze({
    sessionId: text(raw.sessionId, 'sessionId', MAX_ID, code), instanceId: text(raw.instanceId, 'instanceId', MAX_ID, code),
    role, team: text(raw.team, 'team', 112, code), member: text(raw.member, 'member', MAX_ID, code),
  })
}
function verified(tx: Tx, expected: WorkBinding, leader = false): WorkBinding {
  const raw = tx.binding(expected.sessionId)
  if (raw === null) fail('FORBIDDEN', 'unverified actor')
  const actual = bindingOf(raw, 'INVALID_STATE')
  const changed = actual.sessionId !== expected.sessionId || actual.instanceId !== expected.instanceId || actual.role !== expected.role ||
    actual.team !== expected.team || actual.member !== expected.member
  if (changed || (leader && actual.role !== 'leader')) fail('FORBIDDEN', 'unverified actor')
  return actual
}
function rowValue(row: Row, subject: string): Plain {
  if (row.subject !== subject || row.pending !== null || row.appliedRevision !== row.revision || !isInt(row.revision, 1) || !isPlain(row.value)) fail('INVALID_STATE', 'invalid stored row')
  return row.value
}

function loadTeam(tx: Pick<Tx, 'get'>, keys: Keys): Readonly<{ row: Row, team: TeamState }> | null {
  const row = tx.get(keys.state)
  if (row === null) return null
  const raw = rowValue(row, keys.state)
  let valid = false
  try { evolve(raw as unknown as TeamState, INVALID_ACTION) } catch (error) { valid = error instanceof DomainError && error.code === 'INVALID_INPUT' }
  if (!valid) fail('INVALID_STATE', 'invalid team state')
  const team = raw as unknown as TeamState
  if (row.revision !== team.revision + 1) fail('INVALID_STATE', 'invalid team revision')
  return { row, team }
}
function loadIndex(tx: Tx, keys: Keys, team: TeamState): Readonly<{ row: Row, value: Index }> {
  const row = tx.get(keys.index)
  if (row === null) fail('INVALID_STATE', 'work index missing')
  const raw = rowValue(row, keys.index)
  const results = raw.results
  if (!exact(raw, ['version', 'team', 'createId', 'results']) || raw.version !== 1 || raw.team !== team.id || !isPlain(results)) fail('INVALID_STATE', 'invalid work index')
  const finished = new Map<string, Readonly<{ owner: string, mode: Mode }>>()
  for (const member of team.members) for (const item of member.history) {
    if (item.status === 'finished') finished.set(item.work, { owner: member.id, mode: item.mode })
    else if (hasOwn(results, item.work)) fail('INVALID_STATE', 'unexpected work result')
  }
  for (const work of Object.keys(results)) {
    const expected = finished.get(work), entry = results[work]
    if (expected === undefined || !isPlain(entry) || !exact(entry, ['owner', 'revision', 'mode'], ['result']) ||
        entry.owner !== expected.owner || entry.mode !== expected.mode || !isInt(entry.revision, 1, team.revision)) fail('INVALID_STATE', 'invalid work result')
    finished.delete(work)
  }
  if (finished.size > 0) fail('INVALID_STATE', 'work result missing')
  return { row, value: { version: 1, team: team.id, createId: text(raw.createId, 'createId', MAX_ID, 'INVALID_STATE'), results: results as unknown as Readonly<Record<string, Projection>> } }
}
function loadReceipt(tx: Tx, key: string): Receipt | null {
  const row = tx.get(key)
  if (row === null) return null
  const raw = rowValue(row, key)
  if (!exact(raw, ['type', 'body']) || typeof raw.type !== 'string' || !isPlain(raw.body)) fail('INVALID_STATE', 'invalid work receipt')
  return { type: raw.type, body: raw.body }
}

function memberFor(actor: WorkBinding, team: TeamState, generation: number | null): Member | null {
  if (team.id !== actor.team) fail('FORBIDDEN', 'team binding mismatch')
  if (actor.role === 'leader') {
    if (team.leader !== actor.member) fail('FORBIDDEN', 'team binding mismatch')
    return null
  }
  const member = team.members.find(item => item.id === actor.member)
  if (member === undefined) fail('FORBIDDEN', 'invalid team member')
  if (generation === null || member.generation !== generation) fail('FORBIDDEN', 'stale member generation')
  if (member.status !== 'CREATED' && member.status !== 'RUNNING' && member.status !== 'SETTLED') fail('FORBIDDEN', 'member cannot execute')
  return member
}
function commandFor(actor: string, raw: Plain): ParsedCommand {
  const kind = raw.kind
  const fields = typeof kind === 'string' && hasOwn(FIELDS, kind) ? FIELDS[kind as keyof typeof FIELDS] : undefined
  if (fields === undefined || !exact(raw, ['commandId', 'expectedRevision', 'kind', ...fields], kind === 'finish' ? ['result'] : [])) fail('INVALID_INPUT', 'invalid command')
  const action: Record<string, unknown> = { kind, actor }
  for (const key of fields) action[key] = text(raw[key], key)
  if (kind === 'assign' && raw.mode !== 'sync' && raw.mode !== 'async') fail('INVALID_INPUT', 'invalid assign command')
  if (kind === 'finish' && hasOwn(raw, 'result') && raw.result !== undefined) return { action: action as unknown as MemberAction, result: json(raw.result, 'INVALID_INPUT') }
  return { action: action as unknown as MemberAction }
}

function teamKeys(team: string): Keys {
  return {
    state: `dsh.work.v1:state:${team}`,
    index: `dsh.work.v1:index:${team}`,
  }
}

// Read the authoritative roster in the mailbox transaction, including offline recipients.
export function mailDirectory(tx: Pick<Tx, 'get'>, actor: WorkBinding, generation?: number): ReadonlySet<string> {
  const current = loadTeam(tx, teamKeys(actor.team))
  if (!current) fail('FORBIDDEN', 'missing team')
  const { team } = current
  memberFor(actor, team, generation ?? null)
  return new Set([team.leader, ...team.members.filter(m => m.status !== 'DISPOSED').map(m => m.id)])
}

export function createWorkService(
  repository: Repository,
  binding: WorkBinding,
  options: Readonly<{ current: () => boolean, generation?: number }>,
) {
  const source: unknown = repository
  if (source === null || (typeof source !== 'object' && typeof source !== 'function') || typeof (source as { transaction?: unknown }).transaction !== 'function') fail('INVALID_INPUT', 'invalid repository')
  const expected = bindingOf(binding, 'INVALID_INPUT')
  if (!isPlain(options) || !exact(options, ['current'], ['generation']) || typeof options.current !== 'function') fail('INVALID_INPUT', 'invalid work options')
  const active = options.current
  const rawGeneration = options.generation
  let generation: number | null = null
  if (expected.role === 'leader') {
    if (rawGeneration !== undefined) fail('INVALID_INPUT', 'leader generation must be omitted')
  } else {
    if (!isInt(rawGeneration, 1)) fail('INVALID_INPUT', 'member generation is required')
    generation = rawGeneration
  }
  const repo = repository
  const keys = teamKeys(expected.team)
  const run = <T>(operation: (tx: Tx) => T): T => {
    return repo.transaction(tx => {
      if (active() !== true) fail('FORBIDDEN', 'activation ended')
      return operation(tx)
    })
  }

  const create = (input: CreateInput): TeamState => run(tx => {
    const actor = verified(tx, expected, true)
    if (!isPlain(input) || !exact(input, ['commandId', 'templates', 'limit'])) fail('INVALID_INPUT', 'invalid team command')
    const commandId = text(input.commandId, 'commandId', 112)
    const seed = createTeam({ id: actor.team, leader: actor.member, templates: input.templates as readonly string[], limit: input.limit as number })
    const key = receiptKey(expected.team, commandId)
    const current = loadTeam(tx, keys)
    const body: Plain = { revision: 0, actor: actor.member, kind: 'team.create', id: actor.team }
    if (current !== null) {
      if (current.team.leader !== actor.member) fail('FORBIDDEN', 'team binding mismatch')
      const index = loadIndex(tx, keys, current.team).value
      if (index.createId === commandId && current.team.id === seed.id && current.team.leader === seed.leader && current.team.limit === seed.limit &&
          current.team.templates.length === seed.templates.length && current.team.templates.every((item, i) => item === seed.templates[i])) {
        const prior = loadReceipt(tx, key)
        if (prior === null) fail('INVALID_STATE', 'work receipt missing')
        if (prior.type !== EVENT) fail('INVALID_STATE', 'invalid work receipt')
        if (!sameBody(prior.body, body)) fail('INVALID_STATE', 'invalid work receipt')
        return current.team
      }
      return fail('TEAM_EXISTS', 'team already exists')
    }
    if (tx.get(key) !== null) fail('INVALID_STATE', 'orphan work receipt')
    if (tx.get(keys.index) !== null) fail('INVALID_STATE', 'orphan work index')
    tx.create(keys.state, seed as unknown as Plain)
    tx.create(keys.index, { version: 1, team: actor.team, createId: commandId, results: {} })
    const event = tx.append(keys.state, commandId, EVENT, body)
    tx.create(key, { type: event.type, body: event.body })
    return seed
  })

  const evolveTeam = (input: EvolveInput): TeamState => run(tx => {
    const actor = verified(tx, expected, true)
    if (!isPlain(input)) fail('INVALID_INPUT', 'invalid work command')
    const commandId = text(input.commandId, 'commandId', 112)
    const expectedRevision = integer(input.expectedRevision, 'expectedRevision', 0, MAX - 1)
    const { action, result } = commandFor(actor.member, input)
    const current = loadTeam(tx, keys)
    if (current === null) fail('TEAM_NOT_FOUND', 'team not found')
    const team = current.team
    if (team.id !== actor.team || team.leader !== actor.member) fail('FORBIDDEN', 'team binding mismatch')
    const index = loadIndex(tx, keys, team)
    const body: Plain = result === undefined ? { revision: expectedRevision + 1, action } : { revision: expectedRevision + 1, action, result }
    const key = receiptKey(expected.team, commandId)
    const prior = loadReceipt(tx, key)
    if (prior !== null) {
      if (prior.type !== EVENT) fail('INVALID_STATE', 'invalid work receipt')
      if (sameBody(prior.body, body)) return team
      if (team.revision !== expectedRevision) fail('STALE_REVISION', 'stale team revision')
      fail('INVALID_INPUT', 'command id already used')
    }
    if (team.revision !== expectedRevision) fail('STALE_REVISION', 'stale team revision')
    const next = evolve(team, action)
    if (action.kind === 'terminate') {
      const member = next.members.find(candidate => candidate.id === action.id)
      if (member?.status === 'DISPOSED') clearMemberMounts(tx, team.id, action.id)
    }
    let nextIndex: Index | null = null
    if (action.kind === 'finish') {
      const assignment = next.members.flatMap(member => member.history).find(item => item.work === action.work)
      if (assignment === undefined) fail('INVALID_STATE', 'work mode missing')
      const base = { owner: action.id, revision: next.revision, mode: assignment.mode }
      const entry: Projection = result === undefined ? base : { ...base, result }
      nextIndex = { version: 1, team: next.id, createId: index.value.createId, results: { ...index.value.results, [action.work]: entry } }
    }
    tx.change(current.row, next as unknown as Plain, null)
    if (nextIndex !== null) tx.change(index.row, nextIndex as unknown as Plain, null)
    const event = tx.append(keys.state, commandId, EVENT, body)
    tx.create(key, { type: event.type, body: event.body })
    return next
  })

  const get = (): TeamState | null => run(tx => {
    const actor = verified(tx, expected)
    const current = loadTeam(tx, keys)
    if (current === null) return null
    const team = current.team
    const member = memberFor(actor, team, generation)
    loadIndex(tx, keys, team)
    if (member === null) return team
    return Object.freeze({
      id: team.id, leader: team.leader, templates: team.templates, limit: team.limit, revision: team.revision,
      members: Object.freeze([member]),
    })
  })

  const getResult = (workInput: string): Outcome | null => run(tx => {
    const actor = verified(tx, expected)
    const current = loadTeam(tx, keys)
    const team = current === null ? null : current.team
    const member = team === null ? null : memberFor(actor, team, generation)
    const work = text(workInput, 'work')
    if (team === null) return null
    const index = loadIndex(tx, keys, team).value
    if (!hasOwn(index.results, work)) return null
    const entry = index.results[work]
    if (entry === undefined) fail('INVALID_STATE', 'invalid work result')
    if (member !== null && entry.owner !== actor.member) fail('FORBIDDEN', 'work belongs to another member')
    const base = Object.freeze({ work, revision: entry.revision, mode: entry.mode })
    return hasOwn(entry, 'result') ? Object.freeze({ ...base, result: entry.result as Json }) : base
  })

  return Object.freeze({ create, evolve: evolveTeam, get, result: getResult })
}
