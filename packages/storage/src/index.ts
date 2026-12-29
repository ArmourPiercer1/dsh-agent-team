import type { DatabaseSync } from 'node:sqlite'
import { checkStoredFormat, openDatabase } from './database.ts'
import { claimLocation, inspectLocation } from './location.ts'
import { createRepository } from './transaction.ts'
import type { Repository } from './records.ts'

export { LegacyTeamDataError } from './location.ts'
export { RECORD_MAX_BYTES } from './values.ts'
export type * from './records.ts'

export type InspectStoreOptions = Readonly<{ allowLegacy?: boolean }>

function inspectOptions(value: unknown): boolean {
  if (value === undefined) return false
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError('invalid storage inspection options')
  }
  for (const key of Reflect.ownKeys(value)) {
    if (key !== 'allowLegacy') throw new TypeError(`unexpected storage inspection option: ${String(key)}`)
  }
  const allowLegacy = Object.getOwnPropertyDescriptor(value, 'allowLegacy')
  if (allowLegacy === undefined) return false
  if (!('value' in allowLegacy) || typeof allowLegacy.value !== 'boolean') {
    throw new TypeError('invalid allowLegacy option')
  }
  return allowLegacy.value
}

export function inspectStore(home: string, options?: InspectStoreOptions): 'empty' | 'present' {
  const directory = inspectLocation(home, inspectOptions(options))
  if (!directory) return 'empty'
  checkStoredFormat(directory)
  return 'present'
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

export type Binding = Readonly<{
  sessionId: string
  instanceId: string
  role: 'leader' | 'member'
  team: string
  member: string
}>

type OpenStoreRequest = {
  home: string
  workspace: string
  mode: 'initialize' | 'resume'
  expectedInstanceId?: string
  sessionId?: string
  allowLegacy?: boolean
}
function invalid(message: string): never {
  throw new TypeError(`invalid storage request: ${message}`)
}
function fail(failures: readonly unknown[], message: string): never {
  if (failures.length === 1) throw failures[0]
  throw new AggregateError(failures, message)
}
function text(row: Record<string, unknown>, key: string): string {
  const value = Object.getOwnPropertyDescriptor(row, key)?.value
  if (typeof value !== 'string') throw new Error(`invalid persisted binding: ${key}`)
  return value
}
function readBinding(db: DatabaseSync, sessionId: string, instanceId: string): Binding {
  const rows: readonly unknown[] = db
    .prepare(
      'SELECT session_id, instance_id, role, team, member FROM bindings WHERE session_id = ? AND instance_id = ?',
    )
    .all(sessionId, instanceId)
  const raw = rows.length === 1 ? rows[0] : undefined
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new Error('verified session binding not found')
  const row = raw as Record<string, unknown>
  const storedSession = text(row, 'session_id'),
    storedInstance = text(row, 'instance_id'),
    role = text(row, 'role')
  const team = text(row, 'team'),
    member = text(row, 'member')
  if (storedSession !== sessionId || storedInstance !== instanceId)
    throw new Error('session binding does not match request')
  if (role !== 'leader' && role !== 'member') throw new Error('invalid persisted binding role')
  if (
    team.trim().length < 1 ||
    team.trim().length > 255 ||
    member.trim().length < 1 ||
    member.trim().length > 255
  )
    throw new Error('invalid persisted binding identity')
  const seats: readonly unknown[] = db
    .prepare('SELECT session_id FROM bindings WHERE team = ? AND member = ?')
    .all(team, member)
  if (seats.length !== 1) throw new Error('persisted team member binding is not unique')
  return { sessionId: storedSession, instanceId: storedInstance, role, team, member }
}

export function openStore(request: OpenStoreRequest): {
  db: DatabaseSync
  instanceId: string
  binding: Binding | null
  repository: Repository
  close(): void
} {
  if (typeof request !== 'object' || request === null || Array.isArray(request)) invalid('request')
  const { home, workspace, mode, expectedInstanceId, sessionId, allowLegacy } = request
  if (typeof home !== 'string' || home.length === 0) invalid('home')
  if (typeof workspace !== 'string' || workspace.length === 0) invalid('workspace')
  if (mode !== 'initialize' && mode !== 'resume') invalid('mode')
  if (mode === 'initialize' && (expectedInstanceId !== undefined || sessionId !== undefined))
    invalid('resume options')
  if (
    expectedInstanceId !== undefined &&
    (typeof expectedInstanceId !== 'string' || !UUID.test(expectedInstanceId))
  )
    invalid('expectedInstanceId')
  if (
    sessionId !== undefined &&
    (typeof sessionId !== 'string' || sessionId.trim().length === 0 || sessionId.trim().length > 512)
  )
    invalid('sessionId')
  if (allowLegacy !== undefined && typeof allowLegacy !== 'boolean') invalid('allowLegacy')
  const requestedSession = sessionId
  const proof: { value: Binding | null } = { value: null }
  const verify =
    requestedSession === undefined
      ? undefined
      : (db: DatabaseSync, instanceId: string): void => {
          const next = readBinding(db, requestedSession, instanceId),
            previous = proof.value
          if (
            previous !== null &&
            (previous.sessionId !== next.sessionId ||
              previous.instanceId !== next.instanceId ||
              previous.role !== next.role ||
              previous.team !== next.team ||
              previous.member !== next.member)
          )
            throw new Error('session binding changed during storage open')
          proof.value = next
        }
  const location = claimLocation(home, workspace, mode, allowLegacy === true)
  let opened: { db: DatabaseSync; instanceId: string } | undefined
  try {
    opened = openDatabase(location, mode, expectedInstanceId, verify)
    const current = opened,
      binding = proof.value
    const valid =
      requestedSession === undefined
        ? binding === null
        : binding !== null &&
          binding.sessionId === requestedSession &&
          binding.instanceId === current.instanceId &&
          (expectedInstanceId === undefined || binding.instanceId === expectedInstanceId)
    if (!valid) throw new Error('session binding verification failed')
    const db = current.db
    let closed = false
    const close = (): void => {
      if (closed) return
      closed = true
      const failures: unknown[] = []
      try {
        db.close()
      } catch (error) {
        failures.push(error)
      }
      try {
        location.close()
      } catch (error) {
        failures.push(error)
      }
      if (failures.length > 0) fail(failures, 'storage close failed')
    }
    const repository = createRepository(db, current.instanceId, () => {
      if (closed) throw new Error('storage is closed')
      location.check()
    })
    return { db, instanceId: current.instanceId, binding, repository, close }
  } catch (error) {
    const failures: unknown[] = [error]
    if (opened !== undefined) {
      try {
        opened.db.close()
      } catch (closeError) {
        failures.push(closeError)
      }
    }
    try {
      location.close()
    } catch (closeError) {
      failures.push(closeError)
    }
    fail(failures, 'storage open rollback failed')
  }
}
