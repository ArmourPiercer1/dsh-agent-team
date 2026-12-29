import type { DatabaseSync } from 'node:sqlite'
import type { Repository, Transaction } from './records.ts'
import { demand } from './values.ts'
import { stateOperations } from './state.ts'
import { approvalOperations } from './approvals.ts'
type Life = { failed: boolean; cause: unknown }
function thenable(value: unknown): boolean {
  if ((typeof value !== 'object' || value === null) && typeof value !== 'function') return false
  try { return typeof (value as { then?: unknown }).then === 'function' } catch { return true }
}
function suppress(value: unknown): void {
  try { void Promise.resolve(value).catch(() => undefined) } catch { return }
}
export function createRepository(db: DatabaseSync, instanceId: string, check: () => void): Repository {
  demand(typeof check === 'function', 'invalid storage check')
  const state = stateOperations(db, instanceId)
  const approvals = approvalOperations(db, state)
  let poisoned = false
  let active: Life | null = null
  const fail = (message: string): never => { throw new Error(message) }
  const guard = (life: Life): void => {
    if (poisoned) fail('storage repository is unavailable')
    if (active !== life) {
      if (active !== null) {
        active.failed = true
        const error = new Error('reentrant storage operation is not allowed')
        if (active.cause === undefined) active.cause = error
        throw error
      }
      fail('storage transaction is not active')
    }
    if (life.failed) {
      if (life.cause instanceof Error) throw life.cause
      fail('storage transaction has failed')
    }
  }
  const call = <T>(life: Life, action: () => T): T => {
    guard(life)
    try { return action() } catch (error) {
      if (!life.failed) { life.failed = true; life.cause = error }
      throw error
    }
  }
  const txFor = (life: Life): Transaction => Object.freeze<Transaction>({
    get: (subject) => call(life, () => state.get(subject)),
    create: (subject, value) => call(life, () => state.create(subject, value)),
    change: (expected, value, intent) => call(life, () => state.change(expected, value, intent)),
    applied: (expected) => call(life, () => state.applied(expected)),
    bind: (link) => call(life, () => state.bind(link)),
    binding: (sessionId) => call(life, () => state.binding(sessionId)),
    append: (subject, id, type, body) => call(life, () => state.append(subject, id, type, body)),
    events: (subject, after, limit) => call(life, () => state.events(subject, after, limit)),
    approval: (id) => call(life, () => approvals.approval(id)),
    approvals: (subject) => call(life, () => approvals.approvals(subject)),
    request: (input) => call(life, () => approvals.request(input)),
    decide: (expected, next) => call(life, () => approvals.decide(expected, next)),
    consume: (expected, callId) => call(life, () => approvals.consume(expected, callId)),
    invocation: (callId) => call(life, () => approvals.invocation(callId)),
    settle: (expected, outcome, result) => call(life, () => approvals.settle(expected, outcome, result)),
  })
  const verify = (): boolean => { try { check(); return true } catch { return false } }
  const rollback = (): boolean => { try { db.exec('ROLLBACK'); return true } catch { poisoned = true; return false } }
  const transaction = <T>(operation: (tx: Transaction) => T): T => {
    if (poisoned) fail('storage repository is unavailable')
    if (active !== null) {
      active.failed = true
      const error = new Error('nested storage transaction is not allowed')
      if (active.cause === undefined) active.cause = error
      throw error
    }
    demand(typeof operation === 'function', 'invalid transaction callback')
    if (!verify()) fail('storage location check failed')
    try { db.exec('BEGIN IMMEDIATE') } catch { fail('storage transaction could not begin') }
    const life: Life = { failed: false, cause: undefined }
    active = life
    let result: T | undefined
    let failure: unknown
    let failed = false
    try {
      const value = operation(txFor(life))
      if (thenable(value)) { suppress(value); throw new Error('async storage transaction is not allowed') }
      result = value
    } catch (error) {
      failed = true
      failure = error
      if (!life.failed) { life.failed = true; life.cause = error }
    }
    if (!failed && (life.failed || poisoned)) { failed = true; failure = life.cause }
    if (failed || life.failed || poisoned) {
      const rolledBack = rollback()
      active = null
      if (!rolledBack) fail('storage rollback failed')
      if (failure instanceof Error) throw failure
      fail(poisoned ? 'storage repository is unavailable' : 'storage transaction failed')
    }
    if (!verify() || poisoned || life.failed) {
      const rolledBack = rollback()
      active = null
      if (!rolledBack) fail('storage rollback failed')
      fail(poisoned ? 'storage repository is unavailable' : 'storage transaction aborted')
    }
    try { db.exec('COMMIT') } catch {
      poisoned = true
      active = null
      rollback()
      fail('storage commit outcome is unknown')
    }
    active = null
    return result as T
  }
  return Object.freeze({ transaction })
}
