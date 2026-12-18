import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import type { ApprovalOperations, ApprovalRow, ApprovalStatus, Data, InvocationRow, StateOperations } from './records.ts'
import { cell, exact, decode, demand, encode, integer, text } from './values.ts'

type DbRow = Readonly<Record<string, SQLOutputValue>>
type InvocationOutcome = 'pending' | 'succeeded' | 'failed' | 'unknown'
type ApprovalIdentity = Readonly<{ id: string; subject: string; revision: number; intentDigest: string; status: ApprovalStatus; payloadJson: string }>
type InvocationIdentity = Readonly<{ callId: string; approvalId: string; outcome: InvocationOutcome; resultJson: string | null }>

const APPROVAL_KEYS = ['id', 'subject', 'revision', 'intentDigest', 'status', 'payload'] as const
const INVOCATION_KEYS = ['callId', 'approvalId', 'outcome', 'result'] as const
const APPROVAL_STATUSES = ['pending', 'approved', 'denied', 'consumed', 'expired', 'revoked'] as const
const DECISIONS = ['approved', 'denied', 'expired', 'revoked'] as const
const OUTCOMES = ['pending', 'succeeded', 'failed', 'unknown'] as const
const SETTLEMENTS = ['succeeded', 'failed', 'unknown'] as const

function choose<T extends string>(value: unknown, allowed: readonly T[], message: string): T {
  const selected = text(value)
  for (const option of allowed) if (selected === option) return option
  throw new Error(message)
}

const approvalStatus = (value: unknown): ApprovalStatus => choose(value, APPROVAL_STATUSES, 'invalid approval status')
const invocationOutcome = (value: unknown): InvocationOutcome => choose(value, OUTCOMES, 'invalid invocation outcome')
const decision = (value: unknown): (typeof DECISIONS)[number] => choose(value, DECISIONS, 'invalid decision')
const settlement = (value: unknown): (typeof SETTLEMENTS)[number] => choose(value, SETTLEMENTS, 'invalid settlement')

function approvalIdentity(value: unknown): ApprovalIdentity {
  const fields = exact(value, APPROVAL_KEYS, 'invalid approval')
  return {
    id: text(fields.id, 255), subject: text(fields.subject, 255), revision: integer(fields.revision, 1),
    intentDigest: text(fields.intentDigest, 256), status: approvalStatus(fields.status), payloadJson: encode(fields.payload),
  }
}

function invocationIdentity(value: unknown): InvocationIdentity {
  const fields = exact(value, INVOCATION_KEYS, 'invalid invocation')
  const outcome = invocationOutcome(fields.outcome)
  let resultJson: string | null
  if (outcome === 'pending' || outcome === 'unknown') { demand(fields.result === null, 'invalid invocation result'); resultJson = null }
  else { demand(fields.result !== null, 'invalid invocation result'); resultJson = encode(fields.result) }
  return { callId: text(fields.callId, 255), approvalId: text(fields.approvalId, 255), outcome, resultJson }
}

function storedApproval(row: DbRow): ApprovalRow {
  return Object.freeze({
    id: text(cell(row, 'id'), 255), subject: text(cell(row, 'subject'), 255),
    revision: integer(cell(row, 'revision'), 1), intentDigest: text(cell(row, 'intent_digest'), 256),
    status: approvalStatus(cell(row, 'status')), payload: decode(cell(row, 'payload_json')),
  })
}

function storedInvocation(row: DbRow): InvocationRow {
  const outcome = invocationOutcome(cell(row, 'outcome'))
  const rawResult = cell(row, 'result_json')
  let result: Data | null
  if (outcome === 'pending' || outcome === 'unknown') { demand(rawResult === null, 'invalid stored invocation'); result = null }
  else { demand(rawResult !== null, 'invalid stored invocation'); result = decode(rawResult) }
  return Object.freeze({ callId: text(cell(row, 'call_id'), 255), approvalId: text(cell(row, 'approval_id'), 255), outcome, result })
}

function requireSettled(state: StateOperations, subject: string, revision: number): void {
  const current = state.get(subject)
  demand(current !== null && current.pending === null && current.revision === revision && current.appliedRevision === revision, 'subject revision is not settled')
}

function saved(value: DbRow | undefined, message: string): DbRow {
  demand(value !== undefined, message)
  return value
}

function changed(run: () => { readonly changes: number | bigint }, message: string): void {
  let changes: number | bigint
  try { changes = run().changes } catch { throw new Error(message) }
  demand(Number(changes) === 1, message)
}

export function approvalOperations(db: DatabaseSync, state: StateOperations): ApprovalOperations {
  const getApproval = db.prepare('SELECT id, subject, revision, intent_digest, status, payload_json FROM approvals WHERE id = ?')
  const listApprovals = db.prepare('SELECT id, subject, revision, intent_digest, status, payload_json FROM approvals WHERE subject = ? ORDER BY id')
  const addApproval = db.prepare('INSERT INTO approvals (id, subject, revision, intent_digest, status, payload_json) VALUES (?, ?, ?, ?, ?, ?)')
  const updateDecision = db.prepare('UPDATE approvals SET status = ? WHERE id = ? AND subject = ? AND revision = ? AND intent_digest = ? AND status = ? AND payload_json = ?')
  const consumeApproval = db.prepare("UPDATE approvals SET status = 'consumed' WHERE id = ? AND subject = ? AND revision = ? AND intent_digest = ? AND status = ? AND payload_json = ?")
  const getInvocation = db.prepare('SELECT call_id, approval_id, outcome, result_json FROM invocations WHERE call_id = ?')
  const addInvocation = db.prepare("INSERT INTO invocations (call_id, approval_id, outcome, result_json) VALUES (?, ?, 'pending', NULL)")
  const updateInvocation = db.prepare('UPDATE invocations SET outcome = ?, result_json = ? WHERE call_id = ? AND approval_id = ? AND outcome = ? AND result_json IS ?')

  return Object.freeze({
    approval(id: string): ApprovalRow | null {
      const raw = getApproval.get(text(id, 255))
      return raw === undefined ? null : storedApproval(raw)
    },
    approvals(subject: string): readonly ApprovalRow[] {
      const rows = listApprovals.all(text(subject, 255))
      return Object.freeze(rows.map(storedApproval))
    },
    request(input: ApprovalRow): ApprovalRow {
      const item = approvalIdentity(input)
      demand(item.status === 'pending', 'new approval must be pending')
      requireSettled(state, item.subject, item.revision)
      demand(getApproval.get(item.id) === undefined, 'approval already exists')
      changed(() => addApproval.run(item.id, item.subject, item.revision, item.intentDigest, item.status, item.payloadJson), 'approval request conflict')
      return storedApproval(saved(getApproval.get(item.id), 'approval request failed'))
    },
    decide(expected: ApprovalRow, next: 'approved' | 'denied' | 'expired' | 'revoked'): ApprovalRow {
      const item = approvalIdentity(expected)
      const target = decision(next)
      demand(item.status === 'pending' || (item.status === 'approved' && (target === 'expired' || target === 'revoked')), 'invalid approval transition')
      if (target === 'approved') requireSettled(state, item.subject, item.revision)
      changed(() => updateDecision.run(target, item.id, item.subject, item.revision, item.intentDigest, item.status, item.payloadJson), 'approval conflict')
      return storedApproval(saved(getApproval.get(item.id), 'approval conflict'))
    },
    consume(expected: ApprovalRow, callId: string): InvocationRow {
      const item = approvalIdentity(expected)
      const call = text(callId, 255)
      demand(item.status === 'approved', 'approval must be approved')
      requireSettled(state, item.subject, item.revision)
      demand(getInvocation.get(call) === undefined, 'invocation already exists')
      changed(() => consumeApproval.run(item.id, item.subject, item.revision, item.intentDigest, item.status, item.payloadJson), 'approval conflict')
      changed(() => addInvocation.run(call, item.id), 'invocation conflict')
      return storedInvocation(saved(getInvocation.get(call), 'invocation conflict'))
    },
    invocation(callId: string): InvocationRow | null {
      const raw = getInvocation.get(text(callId, 255))
      return raw === undefined ? null : storedInvocation(raw)
    },
    settle(expected: InvocationRow, outcome: 'succeeded' | 'failed' | 'unknown', result: Data | null): InvocationRow {
      const item = invocationIdentity(expected)
      const target = settlement(outcome)
      demand(item.outcome === 'pending' || (item.outcome === 'unknown' && target !== 'unknown'), 'invalid invocation transition')
      let resultJson: string | null
      if (target === 'unknown') { demand(result === null, 'invocation result must be null'); resultJson = null }
      else { demand(result !== null, 'invocation result must be an object'); resultJson = encode(result) }
      changed(() => updateInvocation.run(target, resultJson, item.callId, item.approvalId, item.outcome, item.resultJson), 'invocation conflict')
      return storedInvocation(saved(getInvocation.get(item.callId), 'invocation conflict'))
    },
  })
}
