import { createHash } from 'node:crypto'
import {
  decodeAdmission, decodeApproval, decodeInvocation, decodeLink, sameLink,
  type AdmissionGate, type Caller, type ConsumeCallback, type Consumed, type Data, type Link,
} from '@dsh-agent-team/runtime/application/approval'
import {
  createExecutionResults, recordedExecution,
  type ExecutionActor, type ExecutionRepository, type ExecutionTransaction, type RecordedExecution, type VerifiedReceipt,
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

type SettlementSetup = Readonly<{
  subject: string
  caller: Caller
  link: Link
  team: string
  clock: Readonly<{ now(): number }>
  limit: number
}>

type SettlementExecution = ReturnType<typeof createExecutionResults>
type SettlementRecoveryOutcome = ReturnType<SettlementExecution['recoverCold']>

type SettlementContext = Readonly<{
  deps: SettlementDependencies
  authority: symbol
  subject: string
  caller: Caller
  link: Link
  team: string
  limit: number
  receipts: WeakMap<object, VerifiedReceipt>
  execution: SettlementExecution
}>

type ClaimIdentity = Readonly<{ callId: string; approvalId: string; generation: number }>

function configureSettlement(deps: SettlementDependencies): SettlementSetup {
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

  return { subject, caller, link, team, clock, limit }
}

function currentActor(
  deps: SettlementDependencies,
  subject: string,
  caller: Caller,
  link: Link,
  team: string,
): ExecutionActor | null {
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

function recordSettlementResult(
  context: SettlementContext,
  callId: string,
  approvalId: string,
  generation: number,
  outcome: 'succeeded' | 'failed',
  result: Data,
): void {
  try {
    const receipt: VerifiedReceipt = Object.freeze({
      binding: context.link, subject: context.subject, generation, owner: context.caller.id,
      callId, approvalId, outcome, result,
    })
    context.receipts.set(receipt, receipt)
    context.execution.recordReceipt(receipt)
  } catch {
    return
  }
}

function finishSettlement(
  context: SettlementContext,
  callId: string,
  approvalId: string,
  generation: number,
  value: SettlementLaunchReturn,
): void {
  try {
    if (value === unconfirmed) return
    const parsed = launchResult(value)
    if (parsed.outcome === 'failed') {
      recordSettlementResult(context, callId, approvalId, generation, 'failed', failure(parsed.result))
    } else {
      recordSettlementResult(
        context, callId, approvalId, generation, 'succeeded', safeResult(parsed.result, context.limit),
      )
    }
  } catch (error) {
    recordSettlementResult(context, callId, approvalId, generation, 'failed', failure(error))
  }
}

function claimIdentity(context: SettlementContext, consumed: Consumed): ClaimIdentity | null {
  const { approval, invocation, admission } = consumed
  if (
    approval.subject !== context.subject || approval.payload.actor.team !== context.team ||
    !sameLink(approval.payload.actor, context.link) || approval.payload.requester !== context.caller.id ||
    invocation.callId !== approval.payload.callId || invocation.approvalId !== approval.id ||
    invocation.outcome !== 'pending' || invocation.result !== null ||
    admission.subject !== context.subject || admission.team !== context.team ||
    !sameLink(admission.actor, context.link) ||
    admission.generation !== approval.payload.generation
  ) return null
  const callId = invocation.callId, approvalId = approval.id, generation = admission.generation
  return { callId, approvalId, generation }
}

function recordLaunch(context: SettlementContext, callId: string): boolean {
  try {
    if (context.execution.launch(context.authority, { callId, state: 'preparing' }).status !== 'recorded') return false
    if (context.execution.launch(context.authority, { callId, state: 'started' }).status !== 'recorded') return false
  } catch {
    return false
  }
  return true
}

function claimSettlement(context: SettlementContext, consumed: Consumed): boolean {
  const identity = claimIdentity(context, consumed)
  if (identity === null) return false
  const { callId, approvalId, generation } = identity
  if (!recordLaunch(context, callId)) return false

  let returned: SettlementLaunchReturn | Promise<SettlementLaunchReturn>
  try {
    returned = context.deps.launch(consumed)
  } catch (error) {
    recordSettlementResult(context, callId, approvalId, generation, 'failed', failure(error))
    return true
  }
  if (returned instanceof Promise) {
    void returned.then(
      value => finishSettlement(context, callId, approvalId, generation, value),
      error => recordSettlementResult(context, callId, approvalId, generation, 'failed', failure(error)),
    )
  } else {
    finishSettlement(context, callId, approvalId, generation, returned)
  }
  return true
}

function readSettlementStatus(
  context: SettlementContext,
  tx: ExecutionTransaction,
  callId: string,
): SettlementStatus | null {
  const invocationRaw = tx.invocation(callId)
  if (invocationRaw === null) return null
  const invocation = decodeInvocation(invocationRaw)
  const approvalRaw = tx.approval(invocation.approvalId)
  if (approvalRaw === null) return null
  const approval = decodeApproval(approvalRaw)
  if (
    approval.subject !== context.subject || approval.status !== 'consumed' ||
    approval.payload.callId !== callId || approval.payload.requester !== context.caller.id ||
    !sameLink(approval.payload.actor, context.link)
  ) return null
  const recorded = recordedExecution(tx, approvalRaw)
  const result = recorded === 'succeeded' || recorded === 'failed'
    ? invocation.result === null ? null : safeResult(invocation.result, context.limit)
    : null
  return Object.freeze({ callId, approvalId: approval.id, status: recorded, result })
}

function settlementStatus(context: SettlementContext, callId: string): SettlementStatus | null {
  if (typeof callId !== 'string' || callId.length === 0) return null
  try {
    return context.deps.repository.transaction(tx => readSettlementStatus(context, tx, callId))
  } catch {
    return null
  }
}

function recoverSettlement(context: SettlementContext, callId: string): SettlementRecovery {
  let outcome: SettlementRecoveryOutcome
  try {
    outcome = context.execution.recoverCold(context.authority, callId)
  } catch {
    return Object.freeze({ status: 'unknown' })
  }
  if (outcome.status === 'refused' || outcome.status === 'unknown') {
    return Object.freeze({ status: outcome.status })
  }
  const view = settlementStatus(context, callId)
  if (view === null) return Object.freeze({ status: 'unknown' })
  return Object.freeze({ status: outcome.status, view })
}

export function createSettlement(deps: SettlementDependencies): Settlement {
  const { subject, caller, link, team, clock, limit } = configureSettlement(deps)
  const authority = Symbol('settlement')
  const receipts = new WeakMap<object, VerifiedReceipt>()
  const execution = createExecutionResults({
    repository: deps.repository,
    team,
    resolve: (_action, auth) => auth === authority ? currentActor(deps, subject, caller, link, team) : null,
    admission: deps.admission,
    verifyReceipt: raw => typeof raw === 'object' && raw !== null ? receipts.get(raw) ?? null : null,
    probeWriter: deps.probeWriter ?? (() => 'unknown'),
    mayRecover: deps.mayRecover ?? ((previous, current) =>
      current.generation > previous.generation && current.subject === previous.subject &&
      sameLink(previous.binding, current.binding)),
    clock,
  })
  const context: SettlementContext = { deps, authority, subject, caller, link, team, limit, receipts, execution }

  const claim: ConsumeCallback = consumed => claimSettlement(context, consumed)
  const status = (callId: string): SettlementStatus | null => settlementStatus(context, callId)
  const recover = (callId: string): SettlementRecovery => recoverSettlement(context, callId)

  return Object.freeze({ claim, status, recover })
}
