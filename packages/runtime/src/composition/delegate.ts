import { createHash } from 'node:crypto'
import { DomainError } from '@dsh-agent-team/domain'

export type AssignmentMode = 'sync' | 'async'
export type AssignmentStatus = 'active' | 'finished' | 'cancelled'
export type MemberStatus = 'CREATED' | 'RUNNING' | 'SETTLED' | 'ARCHIVED' | 'DISPOSED'
export type AssignmentView = Readonly<{ work: string; mode: AssignmentMode; status: AssignmentStatus }>
export type MemberView = Readonly<{ id: string; status: MemberStatus; generation: number; active?: string; history: readonly AssignmentView[] }>
export type TeamView = Readonly<{ revision: number; members: readonly MemberView[] }>
export type AssignCommand = Readonly<{ kind: 'assign'; id: string; work: string; mode: AssignmentMode; commandId: string; expectedRevision: number }>
export type DelegationWork = Readonly<{ get(): TeamView | null; evolve(command: AssignCommand): TeamView }>
export type DelegationRecord = Readonly<{ work: string; member: string; mode: AssignmentMode; status: AssignmentStatus; generation: number }>
export type DuplicateQuery = (work: string) => DelegationRecord | null | Promise<DelegationRecord | null>
export type LaunchRequest = Readonly<{ work: string; member: string; mode: AssignmentMode; commandId: string; generation: number }>
export type LaunchStatus = 'acknowledged' | 'started' | 'queued' | 'unknown' | 'cancelled'
export type MemberLauncher = (request: LaunchRequest, signal: AbortSignal) => void | LaunchStatus | Promise<void | LaunchStatus>
export type DelegationStatus = 'acknowledged' | 'existing' | 'unknown' | 'cancelled'
export type DelegationAck = Readonly<{ work: string; status: DelegationStatus }>
type Target = Readonly<{ member: string; id?: never }> | Readonly<{ id: string; member?: never }>
type Options = Readonly<{ work: string; commandId?: string; expectedRevision?: number; generation?: number }>
export type ModeDelegateRequest = Target & Options
export type DelegateRequest = ModeDelegateRequest & Readonly<{ mode: AssignmentMode }>
export type DelegatorDeps = Readonly<{ work: DelegationWork; lookup?: DuplicateQuery; launch: MemberLauncher; signal: AbortSignal }>
export type Delegator = Readonly<{
  delegate(request: DelegateRequest): Promise<DelegationAck>
  sync(request: ModeDelegateRequest): Promise<DelegationAck>
  async(request: ModeDelegateRequest): Promise<DelegationAck>
}>
type Parsed = Readonly<{ member: string; work: string; mode: AssignmentMode; commandId: string; expectedRevision?: number; generation?: number }>
type LaunchValue = void | LaunchStatus | Promise<void | LaunchStatus>

const MAX = Number.MAX_SAFE_INTEGER
const DENIALS = new Set(['FORBIDDEN', 'UNAUTHORIZED', 'BINDING_MISMATCH', 'TEAM_MISMATCH'])
const ack = (work: string, status: DelegationStatus): DelegationAck => Object.freeze({ work, status })
function invalid(message: string): never { throw new TypeError(`invalid delegation: ${message}`) }
function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > max) invalid(name)
  return value
}
function integer(value: unknown, name: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) invalid(name)
  return value
}
function codeOf(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) return undefined
  return typeof error.code === 'string' ? error.code : undefined
}
function isSignal(value: unknown): value is AbortSignal {
  if (typeof value !== 'object' || value === null) return false
  const signal = value as { aborted?: unknown; addEventListener?: unknown; removeEventListener?: unknown }
  return typeof signal.aborted === 'boolean' && typeof signal.addEventListener === 'function' && typeof signal.removeEventListener === 'function'
}
function parse(input: ModeDelegateRequest, mode: AssignmentMode): Parsed {
  if (typeof input !== 'object' || input === null) invalid('request')
  if (mode !== 'sync' && mode !== 'async') invalid('mode')
  const named = input.member, byId = input.id
  if (named !== undefined && byId !== undefined && named !== byId) invalid('member')
  const member = text(named ?? byId, 'member', 2048), work = text(input.work, 'work', 2048)
  const commandId = input.commandId === undefined ? `delegate:${createHash('sha256').update(work).digest('hex')}` : text(input.commandId, 'commandId', 112)
  const expectedRevision = input.expectedRevision === undefined ? undefined : integer(input.expectedRevision, 'expectedRevision', 0, MAX - 1)
  const generation = input.generation === undefined ? undefined : integer(input.generation, 'generation', 1, MAX)
  return Object.freeze({ member, work, mode, commandId, expectedRevision, generation })
}
function scan(team: TeamView | null, work: string): DelegationRecord | null {
  if (team === null) return null
  for (const member of team.members) {
    const item = member.history.find((entry) => entry.work === work)
    if (item !== undefined) return Object.freeze({ work, member: member.id, mode: item.mode, status: item.status, generation: member.generation })
  }
  return null
}
function checkedRecord(record: DelegationRecord | null, work: string): DelegationRecord | null {
  if (record === null) return null
  if (typeof record !== 'object' || record.work !== work || typeof record.member !== 'string' || (record.mode !== 'sync' && record.mode !== 'async') ||
      (record.status !== 'active' && record.status !== 'finished' && record.status !== 'cancelled') || !Number.isSafeInteger(record.generation)) throw new TypeError('invalid duplicate query result')
  return record
}
async function query(deps: DelegatorDeps, work: string): Promise<DelegationRecord | null> {
  const lookup = deps.lookup
  return lookup === undefined ? scan(deps.work.get(), work) : checkedRecord(await lookup(work), work)
}
function currentTeam(work: DelegationWork): TeamView {
  const team = work.get()
  if (team === null) throw new DomainError('INVALID_STATE', 'team disappeared during delegation')
  return team
}
function existing(team: TeamView, record: DelegationRecord, request: Parsed): DelegationAck {
  if (record.member !== request.member || record.mode !== request.mode) throw new DomainError('WORK_EXISTS', 'work id belongs to another delegation')
  const member = team.members.find((item) => item.id === record.member)
  if (member === undefined || member.generation !== record.generation || (request.generation !== undefined && request.generation !== member.generation)) throw new DomainError('FORBIDDEN', 'delegated member identity changed')
  if (member.status === 'ARCHIVED' || member.status === 'DISPOSED') throw new DomainError('INVALID_TRANSITION', 'member cannot accept delegation')
  const item = member.history.find((entry) => entry.work === request.work)
  if (item === undefined || item.mode !== request.mode || item.status !== record.status) throw new DomainError('INVALID_STATE', 'work record changed')
  if (item.status === 'cancelled') throw new DomainError('INVALID_TRANSITION', 'delegation was cancelled')
  if (item.status === 'active' && (member.status !== 'RUNNING' || member.active !== request.work)) throw new DomainError('INVALID_TRANSITION', 'member no longer runs this work')
  return ack(request.work, 'existing')
}
function checkTarget(team: TeamView, request: Parsed): number | undefined {
  const member = team.members.find((item) => item.id === request.member)
  if (member === undefined) return undefined
  if (request.generation !== undefined && member.generation !== request.generation) throw new DomainError('FORBIDDEN', 'delegated member identity changed')
  if (member.status !== 'CREATED' && member.status !== 'SETTLED') throw new DomainError('INVALID_TRANSITION', 'member cannot receive work')
  return member.generation
}
function verifyAssigned(team: TeamView, request: Parsed, expectedGeneration: number | undefined): MemberView {
  const member = team.members.find((item) => item.id === request.member)
  if (member === undefined || (expectedGeneration !== undefined && member.generation !== expectedGeneration)) throw new DomainError('INVALID_STATE', 'delegation not visible')
  const item = member.history.find((entry) => entry.work === request.work)
  if (member.status !== 'RUNNING' || member.active !== request.work || item === undefined || item.mode !== request.mode || item.status !== 'active') throw new DomainError('INVALID_STATE', 'delegation was not committed')
  return member
}
function normalize(value: unknown, work: string): DelegationAck {
  if (value === undefined || value === 'acknowledged' || value === 'started' || value === 'queued') return ack(work, 'acknowledged')
  return ack(work, value === 'cancelled' ? 'cancelled' : 'unknown')
}
async function launchWithSignal(launch: MemberLauncher, request: LaunchRequest, signal: AbortSignal): Promise<DelegationAck> {
  let value: LaunchValue
  try { value = launch(request, signal) } catch (error) {
    if (signal.aborted || (error instanceof Error && error.name === 'AbortError')) return ack(request.work, 'cancelled')
    const code = codeOf(error)
    if (code !== undefined && DENIALS.has(code)) throw error
    return ack(request.work, 'unknown')
  }
  if (signal.aborted) {
    if (typeof value === 'object' && value !== null) void value.catch(() => undefined)
    return ack(request.work, 'cancelled')
  }
  if (value === undefined || typeof value === 'string') return normalize(value, request.work)
  const attempted = Promise.resolve(value).then(
    (item) => normalize(item, request.work),
    (error: unknown) => {
      if (error instanceof Error && error.name === 'AbortError') return ack(request.work, 'cancelled')
      const code = codeOf(error)
      if (code !== undefined && DENIALS.has(code)) throw error
      return ack(request.work, 'unknown')
    },
  )
  let listener: (() => void) | undefined
  const aborted = new Promise<DelegationAck>((resolve) => {
    const fire = (): void => { resolve(ack(request.work, 'cancelled')) }
    listener = fire
    if (signal.aborted) fire()
    else signal.addEventListener('abort', fire, { once: true })
  })
  try { return await Promise.race([attempted, aborted]) } finally {
    if (listener !== undefined) signal.removeEventListener('abort', listener)
  }
}
async function execute(deps: DelegatorDeps, input: ModeDelegateRequest, mode: AssignmentMode): Promise<DelegationAck> {
  const request = parse(input, mode), { work, signal } = deps
  if (signal.aborted) return ack(request.work, 'cancelled')
  const initial = work.get()
  if (signal.aborted) return ack(request.work, 'cancelled')
  const found = await query(deps, request.work)
  if (signal.aborted) return ack(request.work, 'cancelled')
  if (found !== null) return existing(currentTeam(work), found, request)
  if (initial === null) throw new DomainError('TEAM_NOT_FOUND', 'team not found')
  const expectedGeneration = checkTarget(initial, request)
  const expectedRevision = request.expectedRevision ?? initial.revision
  let next: TeamView
  try {
    next = work.evolve(Object.freeze({ kind: 'assign', id: request.member, work: request.work, mode: request.mode, commandId: request.commandId, expectedRevision }))
  } catch (error) {
    const code = codeOf(error)
    if (code === 'WORK_EXISTS' || code === 'STALE_REVISION') {
      const raced = await query(deps, request.work)
      if (raced !== null) return signal.aborted ? ack(request.work, 'cancelled') : existing(currentTeam(work), raced, request)
    }
    throw error
  }
  if (signal.aborted) return ack(request.work, 'cancelled')
  const member = verifyAssigned(next, request, expectedGeneration)
  const launchRequest = Object.freeze({ work: request.work, member: request.member, mode: request.mode, commandId: request.commandId, generation: member.generation })
  return launchWithSignal(deps.launch, launchRequest, signal)
}
export function createDelegator(deps: DelegatorDeps): Delegator {
  if (typeof deps !== 'object' || deps === null) invalid('dependencies')
  const { work, lookup, launch, signal } = deps
  if (typeof work !== 'object' || work === null || typeof work.get !== 'function' || typeof work.evolve !== 'function') invalid('work service')
  if (lookup !== undefined && typeof lookup !== 'function') invalid('duplicate query')
  if (typeof launch !== 'function') invalid('member launcher')
  if (!isSignal(signal)) invalid('abort signal')
  const bound: DelegatorDeps = Object.freeze({ work, launch, signal, ...(lookup === undefined ? {} : { lookup }) })
  const delegate = (request: DelegateRequest): Promise<DelegationAck> => execute(bound, request, request.mode)
  const sync = (request: ModeDelegateRequest): Promise<DelegationAck> => execute(bound, request, 'sync')
  const asyncRun = (request: ModeDelegateRequest): Promise<DelegationAck> => execute(bound, request, 'async')
  return Object.freeze({ delegate, sync, async: asyncRun })
}
