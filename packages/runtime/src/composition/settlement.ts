import { createHash } from 'node:crypto'
import {
  decodeAdmission, decodeApproval, decodeInvocation, decodeLink, sameLink,
  type AdmissionGate, type Caller, type ConsumeCallback, type Consumed, type Data, type Link,
} from '@dsh-agent-team/runtime/application/approval'
import {
  createExecutionResults, recordedExecution,
  type ExecutionActor, type ExecutionRepository, type RecordedExecution, type VerifiedReceipt,
} from '@dsh-agent-team/runtime/application/execution-result'

export type SettlementLaunchResult = Readonly<{ outcome: 'succeeded' | 'failed'; result: unknown }>
export const unconfirmed = Symbol('no final receipt')
export type SettlementLaunchReturn = typeof unconfirmed | SettlementLaunchResult | Data | string | number | boolean | null | undefined
export type SettlementLaunch = (consumed: Consumed) => SettlementLaunchReturn | Promise<SettlementLaunchReturn>
export type SettlementStatus = Readonly<{ callId: string; approvalId: string; status: RecordedExecution; result: Data | null }>
export type SettlementRecovery =
  | Readonly<{ status: 'refused' | 'unknown' }>
  | Readonly<{ status: 'settled' | 'not-started'; view: SettlementStatus }>
export type Settlement = Readonly<{
  claim: ConsumeCallback
  status(callId: string): SettlementStatus | null
  recover(callId: string): SettlementRecovery
}>
export type SettlementDependencies = Readonly<{
  repository: ExecutionRepository
  subject: string
  caller: Caller
  admission: AdmissionGate
  launch: SettlementLaunch
  clock?: Readonly<{ now(): number }>
  probeWriter?: (input: Readonly<{ callId: string; actor: ExecutionActor }>) => 'none' | 'live' | 'unknown'
  mayRecover?: (previous: ExecutionActor, current: ExecutionActor) => boolean
  maxResultBytes?: number
}>

const DEFAULT_LIMIT = 16_384

function digest(text: string): string {
  return createHash('sha256').update(text).digest('hex')
}

function isData(value: unknown): value is Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function encoded(value: unknown): string | null {
  try {
    const text = JSON.stringify(value)
    return typeof text === 'string' ? text : null
  } catch {
    return null
  }
}

function summary(text: string | null): Data {
  const source = text ?? ''
  return Object.freeze({ truncated: true, bytes: text === null ? 0 : Buffer.byteLength(source), sha256: digest(source) })
}

function failure(value: unknown): Data {
  let text = ''
  try {
    text = value instanceof Error ? `${value.name}\n${value.message}` : encoded(value) ?? ''
  } catch {
    text = ''
  }
  return Object.freeze({ failed: true, bytes: Buffer.byteLength(text), sha256: digest(text) })
}

function safeResult(value: unknown, limit: number): Data {
  if (value instanceof Error) return failure(value)
  if (isData(value) || Array.isArray(value)) {
    const text = encoded(value)
    if (text !== null && Buffer.byteLength(text) <= limit) return isData(value) ? value : Object.freeze({ value })
    return summary(text)
  }
  if (typeof value === 'string') {
    const bytes = Buffer.byteLength(value)
    if (bytes <= limit) return Object.freeze({ text: value })
    return Object.freeze({ truncated: true, bytes, sha256: digest(value) })
  }
  if (value === null || typeof value === 'number' || typeof value === 'boolean') return Object.freeze({ value })
  return summary(encoded(value))
}

function launchResult(value: SettlementLaunchReturn): SettlementLaunchResult {
  if (
    isData(value) && Reflect.ownKeys(value).length === 2 &&
    (value.outcome === 'succeeded' || value.outcome === 'failed') && 'result' in value
  ) {
    return Object.freeze({ outcome: value.outcome, result: value.result })
  }
  return Object.freeze({ outcome: 'succeeded', result: value })
}

export function createSettlement(deps: SettlementDependencies): Settlement {
  if (
    typeof deps !== 'object' || deps === null ||
    typeof deps.repository?.transaction !== 'function' || typeof deps.subject !== 'string' ||
    deps.subject.length === 0 || deps.subject.trim() !== deps.subject || deps.subject.includes('\0') ||
    typeof deps.caller?.id !== 'string' || deps.caller.id.length === 0 ||
    typeof deps.admission?.admitIn !== 'function' || typeof deps.launch !== 'function'
  ) throw new TypeError('invalid settlement configuration')

  const subject = deps.subject, caller = deps.caller
  let link: Link
  try {
    link = decodeLink({
      sessionId: caller.sessionId, instanceId: caller.instanceId, role: caller.role,
      team: caller.team, member: caller.member,
    })
  } catch {
    throw new TypeError('invalid settlement configuration')
  }
  if (link.member !== caller.id || link.sessionId === subject) throw new TypeError('invalid settlement configuration')

  const team = link.team
  const clock = deps.clock ?? { now: () => Date.now() }
  if (typeof clock.now !== 'function') throw new TypeError('invalid settlement configuration')
  const limit = deps.maxResultBytes ?? DEFAULT_LIMIT
  if (!Number.isSafeInteger(limit) || limit < 1) throw new TypeError('invalid settlement configuration')

  const authority = Symbol('settlement')
  const receipts = new WeakMap<object, VerifiedReceipt>()
  const actorNow = (): ExecutionActor | null => {
    try {
      return deps.repository.transaction(tx => {
        const raw = deps.admission.admitIn(tx)
        if (raw === null) return null
        const admission = decodeAdmission(raw)
        if (
          admission === null || admission.subject !== subject || admission.team !== team ||
          admission.subject === link.sessionId || !sameLink(admission.actor, link)
        ) return null
        return Object.freeze({ binding: link, subject, generation: admission.generation, owner: caller.id })
      })
    } catch {
      return null
    }
  }

  const execution = createExecutionResults({
    repository: deps.repository,
    team,
    resolve: (_action, auth) => auth === authority ? actorNow() : null,
    admission: deps.admission,
    verifyReceipt: raw => typeof raw === 'object' && raw !== null ? receipts.get(raw) ?? null : null,
    probeWriter: deps.probeWriter ?? (() => 'unknown'),
    mayRecover: deps.mayRecover ?? ((previous, current) =>
      current.generation > previous.generation && current.subject === previous.subject &&
      sameLink(previous.binding, current.binding)),
    clock,
  })

  const recordResult = (
    callId: string, approvalId: string, generation: number,
    outcome: 'succeeded' | 'failed', result: Data,
  ): void => {
    try {
      const receipt: VerifiedReceipt = Object.freeze({
        binding: link, subject, generation, owner: caller.id, callId, approvalId, outcome, result,
      })
      receipts.set(receipt, receipt)
      execution.recordReceipt(receipt)
    } catch {
      return
    }
  }

  const finish = (
    callId: string, approvalId: string, generation: number, value: SettlementLaunchReturn,
  ): void => {
    try {
      if (value === unconfirmed) return
      const parsed = launchResult(value)
      if (parsed.outcome === 'failed') recordResult(callId, approvalId, generation, 'failed', failure(parsed.result))
      else recordResult(callId, approvalId, generation, 'succeeded', safeResult(parsed.result, limit))
    } catch (error) {
      recordResult(callId, approvalId, generation, 'failed', failure(error))
    }
  }

  const claim: ConsumeCallback = (consumed) => {
    const { approval, invocation, admission } = consumed
    if (
      approval.subject !== subject || approval.payload.actor.team !== team ||
      !sameLink(approval.payload.actor, link) || approval.payload.requester !== caller.id ||
      invocation.callId !== approval.payload.callId || invocation.approvalId !== approval.id ||
      invocation.outcome !== 'pending' || invocation.result !== null ||
      admission.subject !== subject || admission.team !== team || !sameLink(admission.actor, link) ||
      admission.generation !== approval.payload.generation
    ) return false

    const callId = invocation.callId, approvalId = approval.id, generation = admission.generation
    try {
      if (execution.launch(authority, { callId, state: 'preparing' }).status !== 'recorded') return false
      if (execution.launch(authority, { callId, state: 'started' }).status !== 'recorded') return false
    } catch {
      return false
    }

    let returned: SettlementLaunchReturn | Promise<SettlementLaunchReturn>
    try {
      returned = deps.launch(consumed)
    } catch (error) {
      recordResult(callId, approvalId, generation, 'failed', failure(error))
      return true
    }
    if (returned instanceof Promise) {
      void returned.then(
        value => finish(callId, approvalId, generation, value),
        error => recordResult(callId, approvalId, generation, 'failed', failure(error)),
      )
    } else {
      finish(callId, approvalId, generation, returned)
    }
    return true
  }

  const status = (callId: string): SettlementStatus | null => {
    if (typeof callId !== 'string' || callId.length === 0) return null
    try {
      return deps.repository.transaction(tx => {
        const invocationRaw = tx.invocation(callId)
        if (invocationRaw === null) return null
        const invocation = decodeInvocation(invocationRaw)
        const approvalRaw = tx.approval(invocation.approvalId)
        if (approvalRaw === null) return null
        const approval = decodeApproval(approvalRaw)
        if (
          approval.subject !== subject || approval.status !== 'consumed' ||
          approval.payload.callId !== callId || approval.payload.requester !== caller.id ||
          !sameLink(approval.payload.actor, link)
        ) return null
        const recorded = recordedExecution(tx, approvalRaw)
        const result = recorded === 'succeeded' || recorded === 'failed'
          ? invocation.result === null ? null : safeResult(invocation.result, limit)
          : null
        return Object.freeze({ callId, approvalId: approval.id, status: recorded, result })
      })
    } catch {
      return null
    }
  }

  const recover = (callId: string): SettlementRecovery => {
    let outcome: ReturnType<typeof execution.recoverCold>
    try {
      outcome = execution.recoverCold(authority, callId)
    } catch {
      return Object.freeze({ status: 'unknown' })
    }
    if (outcome.status === 'refused' || outcome.status === 'unknown') return Object.freeze({ status: outcome.status })
    const view = status(callId)
    if (view === null) return Object.freeze({ status: 'unknown' })
    return Object.freeze({ status: outcome.status, view })
  }

  return Object.freeze({ claim, status, recover })
}
