import { DomainError, type TeamState } from '@dsh-agent-team/domain'
import { createWorkService } from '@dsh-agent-team/runtime/application/work'
import type { Link, Repository, Transaction } from '@dsh-agent-team/storage'

export type VerifiedSession = Readonly<{ sessionId: string; instanceId: string; generation?: number }>
export type CreateLeaderInput = Readonly<{ commandId: string; team: string; member: string; templates: readonly string[]; limit: number }>
export type CreateMemberInput = Readonly<{ commandId: string; sessionId: string; member: string; template: string }>
type FailureCode = 'INVALID_INPUT' | 'INVALID_STATE' | 'FORBIDDEN' | 'TEAM_NOT_FOUND' | 'TEAM_EXISTS'

const PERMISSION_PREFIX = 'dsh.permission.v1:'
const MAX_PERMISSION_SUBJECT = 241

function fail(code: FailureCode, message: string): never {
  throw new DomainError(code, message)
}
const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key)
function isPlain(value: unknown): value is Readonly<Record<string, unknown>> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
function token(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) fail('INVALID_INPUT', `invalid ${name}`)
  return value
}
function subjectFor(team: string, member: string): string {
  const subject = `${PERMISSION_PREFIX}${team.length}:${team}:${member.length}:${member}`
  if (subject.length > MAX_PERMISSION_SUBJECT) fail('INVALID_INPUT', 'permission subject is too long')
  return subject
}
export function permissionSubject(team: string, member: string): string {
  return subjectFor(token(team, 'team'), token(member, 'member'))
}
function readHost(value: unknown): VerifiedSession {
  if (!isPlain(value)) fail('INVALID_INPUT', 'invalid verified session')
  const sessionId = token(value.sessionId, 'sessionId')
  const instanceId = token(value.instanceId, 'instanceId')
  const generation = value.generation
  if (generation !== undefined && !(typeof generation === 'number' && Number.isSafeInteger(generation) && generation >= 1)) {
    fail('INVALID_INPUT', 'invalid session generation')
  }
  return Object.freeze(generation === undefined ? { sessionId, instanceId } : { sessionId, instanceId, generation })
}
function storedLink(tx: Transaction, host: VerifiedSession, role?: Link['role']): Link {
  const link = tx.binding(host.sessionId)
  if (link === null || link.sessionId !== host.sessionId || link.instanceId !== host.instanceId || (role !== undefined && link.role !== role)) {
    fail('FORBIDDEN', 'unverified session binding')
  }
  if (link.role !== 'leader' && link.role !== 'member') fail('INVALID_STATE', 'invalid session binding')
  return link
}
function verifyPermission(row: ReturnType<Transaction['get']>, subject: string): void {
  if (row === null || row.subject !== subject || !isPlain(row.value) || !hasOwn(row.value, 'open') || typeof row.value.open !== 'boolean' ||
      !Number.isSafeInteger(row.revision) || row.revision < 1 || !Number.isSafeInteger(row.appliedRevision) || row.appliedRevision < 0) {
    fail('INVALID_STATE', 'invalid permission row')
  }
  if (row.pending === null) {
    if (row.appliedRevision !== row.revision) fail('INVALID_STATE', 'invalid permission row revision')
    return
  }
  if (!isPlain(row.pending) || row.revision < 2 || row.appliedRevision !== row.revision - 1) {
    fail('INVALID_STATE', 'invalid pending permission row')
  }
}
type WorkService = ReturnType<typeof createWorkService>
function workInside<T>(tx: Transaction, link: Link, generation: number | undefined, current: () => boolean, use: (work: WorkService) => T): T {
  const scoped: Parameters<typeof createWorkService>[0] = {
    transaction<R>(operation: (current: Transaction) => R): R {
      return operation(tx)
    },
  }
  return use(createWorkService(scoped, link, generation === undefined ? { current } : { current, generation }))
}

type SessionChecks = Readonly<{
  current(): boolean
  wasJustCreated(sessionId: string): boolean
}>

// The host supplies these predicates. No session ID originating from the
// dashboard or a stored conversation can itself authorize a new binding.
export function createMembership(repository: Repository, verified: VerifiedSession, checks: SessionChecks) {
  const source: unknown = repository
  if (source === null || (typeof source !== 'object' && typeof source !== 'function') || typeof (source as { transaction?: unknown }).transaction !== 'function') {
    fail('INVALID_INPUT', 'invalid repository')
  }
  const host = readHost(verified)
  const { current, wasJustCreated } = checks
  function access<T>(operation: (tx: Transaction) => T) {
    return repository.transaction(tx => {
      if (current() !== true) fail('FORBIDDEN', 'session activation ended')
      return operation(tx)
    })
  }
  const createLeader = (raw: CreateLeaderInput): TeamState => {
    if (!isPlain(raw)) fail('INVALID_INPUT', 'invalid leader input')
    const team = token(raw.team, 'team')
    const member = token(raw.member, 'member')
    const subject = subjectFor(team, member)
    return access(tx => {
      if (wasJustCreated(host.sessionId) !== true) fail('FORBIDDEN', 'new leader session required')
      if (tx.binding(host.sessionId) !== null) fail('FORBIDDEN', 'session is already bound')
      const link: Link = Object.freeze({ sessionId: host.sessionId, instanceId: host.instanceId, role: 'leader', team, member })
      tx.bind(link)
      tx.create(subject, { open: true })
      return workInside(tx, link, host.generation, current, work => {
        if (work.get() !== null) fail('TEAM_EXISTS', 'team already exists')
        return work.create({ commandId: raw.commandId, templates: raw.templates, limit: raw.limit })
      })
    })
  }
  const createMember = (raw: CreateMemberInput): TeamState => {
    if (!isPlain(raw)) fail('INVALID_INPUT', 'invalid member input')
    const sessionId = token(raw.sessionId, 'sessionId')
    const member = token(raw.member, 'member')
    return access(tx => {
      if (wasJustCreated(sessionId) !== true) fail('FORBIDDEN', 'new member session required')
      const leader = storedLink(tx, host, 'leader')
      const leaderSubject = permissionSubject(leader.team, leader.member)
      const rights = tx.get(leaderSubject)
      verifyPermission(rights, leaderSubject)
      if (rights?.value.open !== true || rights.pending !== null) fail('FORBIDDEN', 'leader permission is paused')
      const subject = permissionSubject(leader.team, member)
      if (tx.binding(sessionId) !== null) fail('FORBIDDEN', 'session is already bound')
      const link: Link = Object.freeze({ sessionId, instanceId: host.instanceId, role: 'member', team: leader.team, member })
      tx.bind(link)
      tx.create(subject, { open: true })
      return workInside(tx, leader, host.generation, current, work => {
        const state = work.get()
        if (state === null) fail('TEAM_NOT_FOUND', 'team not found')
        return work.evolve({
          commandId: raw.commandId, expectedRevision: state.revision, kind: 'create', id: member, template: raw.template,
        })
      })
    })
  }
  const reopen = (): TeamState => access(tx => {
    const link = storedLink(tx, host)
    const subject = permissionSubject(link.team, link.member)
    verifyPermission(tx.get(subject), subject)
    return workInside(tx, link, host.generation, current, work => {
      const state = work.get()
      if (state === null) fail('TEAM_NOT_FOUND', 'team not found')
      return state
    })
  })
  return Object.freeze({ createLeader, createMember, reopen })
}
