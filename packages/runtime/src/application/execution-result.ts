import { decodeInvocation } from './approval.ts'
import type { Admission, AdmissionGate, ApprovalRow, Data, InvocationRow, Link, SubjectRow } from './approval.ts'

export type { Admission, AdmissionGate, ApprovalRow, Data, InvocationRow, Link, SubjectRow } from './approval.ts'

export type EventRow = Readonly<{ subject: string; sequence: number; id: string; type: string; body: Data }>
export type AdmissionTransaction = Readonly<{ binding(sessionId: string): Link | null; get(subject: string): SubjectRow | null }>
export type ExecutionTransaction = Readonly<{
  binding(sessionId: string): Link | null
  get(subject: string): SubjectRow | null
  create(subject: string, value: Data): SubjectRow
  approval(id: string): ApprovalRow | null
  invocation(callId: string): InvocationRow | null
  settle(expected: InvocationRow, outcome: 'succeeded' | 'failed' | 'unknown', result: Data | null): InvocationRow
  append(subject: string, id: string, type: string, body: Data): EventRow
  events(subject: string, after?: number, limit?: number): readonly EventRow[]
}>
export type ExecutionRepository = Readonly<{ transaction<T>(operation: (tx: ExecutionTransaction) => T): T }>
export type ExecutionActor = Readonly<{ binding: Link; subject: string; generation: number; owner: string }>
export type VerifiedReceipt = ExecutionActor & Readonly<{
  callId: string
  approvalId: string
  outcome: 'succeeded' | 'failed'
  result: Data
}>
export type LaunchState = 'preparing' | 'started'
export type LaunchRequest = Readonly<{ callId: string; state: LaunchState }>
export type LaunchResult =
  | Readonly<{ status: 'recorded' | 'replayed'; event: EventRow }>
  | Readonly<{ status: 'refused' | 'conflict' | 'unknown' }>
export type ReceiptResult =
  | Readonly<{ status: 'recorded' | 'replayed'; invocation: InvocationRow }>
  | Readonly<{ status: 'refused' | 'conflict' | 'unknown' }>
export type RecoveryResult =
  | Readonly<{ status: 'settled'; invocation: InvocationRow }>
  | Readonly<{ status: 'not-started'; invocation: InvocationRow }>
  | Readonly<{ status: 'refused' | 'unknown' }>
export type ExecutionDependencies = Readonly<{
  repository: ExecutionRepository
  team: string
  resolve(action: 'launch' | 'recover', auth: unknown): ExecutionActor | null
  admission: AdmissionGate
  verifyReceipt(receipt: unknown): VerifiedReceipt | null
  probeWriter(input: Readonly<{ callId: string; actor: ExecutionActor }>): 'none' | 'live' | 'unknown'
  mayRecover(previous: ExecutionActor, current: ExecutionActor): boolean
  clock: Readonly<{ now(): number }>
}>
export type ExecutionResultService = Readonly<{
  launch(auth: unknown, request: LaunchRequest): LaunchResult
  recordReceipt(receipt: unknown): ReceiptResult
  recoverCold(auth: unknown, callId: string): RecoveryResult
}>

const MAX = Number.MAX_SAFE_INTEGER
const LAUNCH = 'execution.launch'
const RECOVERY = 'execution.recovery'
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

class Refused extends Error {}
function refuse(): never {
  throw new Refused('execution refused')
}
function object(value: unknown): Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse()
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) refuse()
  return value as Data
}
function own(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) refuse()
  return descriptor.value
}
function text(value: unknown, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) refuse()
  if (value.trim() !== value || value.includes('\0') || BAD.test(value)) refuse()
  return value
}
function positive(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > MAX) refuse()
  return value
}
function instant(value: unknown): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0 || value > MAX || Object.is(value, -0)) refuse()
  return value
}
function linkOf(value: unknown): Link {
  const item = object(value)
  const role = own(item, 'role')
  if (role !== 'leader' && role !== 'member') refuse()
  return Object.freeze({
    sessionId: text(own(item, 'sessionId'), 512),
    instanceId: text(own(item, 'instanceId'), 36),
    role,
    team: text(own(item, 'team'), 255),
    member: text(own(item, 'member'), 255),
  })
}
function sameLink(a: Link, b: Link): boolean {
  return a.sessionId === b.sessionId && a.instanceId === b.instanceId && a.role === b.role &&
    a.team === b.team && a.member === b.member
}
function sameActor(a: ExecutionActor, b: ExecutionActor): boolean {
  return a.subject === b.subject && a.generation === b.generation && a.owner === b.owner &&
    sameLink(a.binding, b.binding)
}
function sameData(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => sameData(item, b[index]))
  }
  const ak = Object.keys(a)
  const bk = Object.keys(b)
  if (ak.length !== bk.length) return false
  return ak.every(key => Object.prototype.hasOwnProperty.call(b, key) && sameData((a as Data)[key], (b as Data)[key]))
}

type Meta = Readonly<{ requester: string; actor: Link; generation: number; callId: string; deadline: number }>
type Claim = Readonly<{ invocation: InvocationRow; approval: ApprovalRow; meta: Meta }>
type Stream = Readonly<{
  key: string
  preparing: EventRow | null
  started: EventRow | null
  fence: EventRow | null
  previous: ExecutionActor | null
  current: ExecutionActor | null
}>
type RecoveryPlan =
  | Readonly<{ kind: 'settled'; invocation: InvocationRow }>
  | Readonly<{ kind: 'not-started'; invocation: InvocationRow }>
  | Readonly<{ kind: 'probe'; previous: ExecutionActor }>

function streamOf(callId: string): string { return `exec:${callId}` }
function launchId(callId: string, state: LaunchState): string { return `exec:${callId}:${state}` }
function recoveryId(callId: string): string { return `exec:${callId}:recovery` }
function launchRequest(value: unknown): LaunchRequest {
  const item = object(value)
  if (Reflect.ownKeys(item).length !== 2) refuse()
  const callId = text(own(item, 'callId'), 250)
  const state = own(item, 'state')
  if (state !== 'preparing' && state !== 'started') refuse()
  return Object.freeze({ callId, state })
}
function metaOf(approval: ApprovalRow): Meta {
  const body = object(approval.payload)
  const requester = text(own(body, 'requester'), 255)
  const actor = linkOf(own(body, 'actor'))
  const generation = positive(own(body, 'generation'))
  const callId = text(own(body, 'callId'), 250)
  const deadline = positive(own(body, 'deadline'))
  if (requester !== actor.member) refuse()
  return Object.freeze({ requester, actor, generation, callId, deadline })
}
function claimOf(tx: ExecutionTransaction, callId: string): Claim {
  const invocation = tx.invocation(callId)
  if (invocation === null || invocation.callId !== callId) refuse()
  const approval = tx.approval(invocation.approvalId)
  if (approval === null || approval.id !== invocation.approvalId || approval.status !== 'consumed') refuse()
  const meta = metaOf(approval)
  if (meta.callId !== callId || approval.subject === meta.actor.sessionId) refuse()
  positive(approval.revision)
  return Object.freeze({ invocation, approval, meta })
}
function eventActor(body: Data, generation: string, owner: string, binding: string, subject: string): ExecutionActor {
  return Object.freeze({
    binding: linkOf(own(body, binding)),
    subject,
    generation: positive(own(body, generation)),
    owner: text(own(body, owner), 255),
  })
}
function launchBody(callId: string, approvalId: string, state: LaunchState, actor: ExecutionActor): Data {
  return Object.freeze({
    callId,
    approvalId,
    state,
    owner: actor.owner,
    generation: actor.generation,
    binding: actor.binding,
  })
}
function recoveryBody(callId: string, approvalId: string, previous: ExecutionActor, current: ExecutionActor): Data {
  return Object.freeze({
    callId,
    approvalId,
    owner: previous.owner,
    generation: previous.generation,
    binding: previous.binding,
    currentOwner: current.owner,
    currentGeneration: current.generation,
    currentBinding: current.binding,
  })
}
function launchEvent(
  row: EventRow,
  callId: string,
  approvalId: string,
  subject: string,
): Readonly<{ state: LaunchState; actor: ExecutionActor }> {
  const body = object(row.body)
  const state = own(body, 'state')
  if (state !== 'preparing' && state !== 'started') refuse()
  if (
    row.type !== LAUNCH ||
    row.id !== launchId(callId, state) ||
    text(own(body, 'callId'), 250) !== callId ||
    text(own(body, 'approvalId'), 255) !== approvalId
  ) {
    refuse()
  }
  return Object.freeze({ state, actor: eventActor(body, 'generation', 'owner', 'binding', subject) })
}
function recoveryEvent(
  row: EventRow,
  callId: string,
  approvalId: string,
  subject: string,
): Readonly<{ previous: ExecutionActor; current: ExecutionActor }> {
  if (row.type !== RECOVERY || row.id !== recoveryId(callId)) refuse()
  const body = object(row.body)
  if (text(own(body, 'callId'), 250) !== callId || text(own(body, 'approvalId'), 255) !== approvalId) refuse()
  const previous = eventActor(body, 'generation', 'owner', 'binding', subject)
  const current = eventActor(body, 'currentGeneration', 'currentOwner', 'currentBinding', subject)
  if (current.generation <= previous.generation || !sameLink(current.binding, previous.binding)) refuse()
  return Object.freeze({ previous, current })
}
function readStream(tx: Pick<ExecutionTransaction, 'events'>, callId: string, approvalId: string, subject: string): Stream {
  const key = streamOf(callId)
  let preparing: EventRow | null = null
  let started: EventRow | null = null
  let fence: EventRow | null = null
  let previous: ExecutionActor | null = null
  let current: ExecutionActor | null = null
  let sequence = 0
  for (const row of tx.events(key)) {
    const n = positive(own(row, 'sequence'))
    if (row.subject !== key || fence !== null || n <= sequence) refuse()
    sequence = n
    if (row.type === LAUNCH) {
      if (started !== null) refuse()
      const parsed = launchEvent(row, callId, approvalId, subject)
      if (parsed.state === 'preparing') {
        if (preparing !== null) refuse()
        preparing = row
      } else {
        if (preparing === null) refuse()
        started = row
      }
      if (previous !== null && !sameActor(previous, parsed.actor)) refuse()
      previous = parsed.actor
    } else if (row.type === RECOVERY) {
      if (preparing === null) refuse()
      const parsed = recoveryEvent(row, callId, approvalId, subject)
      if (previous === null || !sameActor(previous, parsed.previous)) refuse()
      fence = row
      current = parsed.current
    } else {
      refuse()
    }
  }
  return Object.freeze({ key, preparing, started, fence, previous, current })
}
function stored(event: EventRow, key: string, id: string, type: string, body: Data): EventRow {
  if (event.subject !== key || event.id !== id || event.type !== type || !sameData(event.body, body)) refuse()
  return event
}
function admitted(actor: ExecutionActor, admission: Admission | null, team: string): Admission {
  if (
    admission === null ||
    admission.team !== team ||
    admission.actor.team !== team ||
    admission.subject === admission.actor.sessionId
  ) {
    refuse()
  }
  if (
    admission.subject !== actor.subject ||
    admission.generation !== actor.generation ||
    !sameLink(admission.actor, actor.binding)
  ) {
    refuse()
  }
  positive(admission.generation)
  positive(admission.revision)
  return admission
}
function sameApprovalActor(claim: Claim, admission: Admission): void {
  const { approval, meta } = claim
  if (
    approval.subject !== admission.subject ||
    meta.actor.team !== admission.team ||
    !sameLink(meta.actor, admission.actor) ||
    meta.requester !== admission.actor.member
  ) {
    refuse()
  }
}
function authorizedForLaunch(claim: Claim, admission: Admission): void {
  sameApprovalActor(claim, admission)
  if (positive(claim.approval.revision) !== admission.revision) refuse()
}
function authorizedForRecovery(claim: Claim, admission: Admission): void {
  sameApprovalActor(claim, admission)
  if (positive(claim.approval.revision) > admission.revision) refuse()
}
function launchActor(claim: Claim, stream: Stream): ExecutionActor {
  if (stream.preparing === null || stream.previous === null) refuse()
  const previous = stream.previous
  if (
    previous.subject !== claim.approval.subject ||
    previous.generation !== claim.meta.generation ||
    !sameLink(previous.binding, claim.meta.actor)
  ) {
    refuse()
  }
  return previous
}

type Runtime = Readonly<{
  repository: ExecutionRepository
  team: string
  resolve(action: 'launch' | 'recover', auth: unknown): ExecutionActor | null
  admit(tx: ExecutionTransaction, actor: ExecutionActor): Admission
  allowed(previous: ExecutionActor, current: ExecutionActor): boolean
  probe(callId: string, actor: ExecutionActor): 'none' | 'live' | 'unknown'
  verify(receipt: unknown): VerifiedReceipt | null
  now(): number
}>
function canRecover(runtime: Runtime, previous: ExecutionActor, current: ExecutionActor): boolean {
  return (
    current.generation > previous.generation &&
    current.subject === previous.subject &&
    sameLink(current.binding, previous.binding) &&
    runtime.allowed(previous, current)
  )
}
function canContinue(
  runtime: Runtime,
  previous: ExecutionActor,
  fenced: ExecutionActor,
  current: ExecutionActor,
): boolean {
  return sameActor(fenced, current)
    ? canRecover(runtime, previous, fenced)
    : canRecover(runtime, fenced, current)
}
function requireLive(runtime: Runtime, meta: Meta): void {
  if (runtime.now() >= meta.deadline) refuse()
}
function settledInvocation(invocation: InvocationRow): InvocationRow | null {
  if (invocation.outcome === 'pending') {
    if (invocation.result !== null) refuse()
    return null
  }
  if (invocation.outcome === 'unknown') {
    if (invocation.result !== null) refuse()
    return invocation
  }
  if (invocation.outcome !== 'succeeded' && invocation.outcome !== 'failed') refuse()
  if (invocation.result === null) refuse()
  return invocation
}
export type RecordedExecution = 'not-started' | 'preparing' | 'started' | 'unknown' | 'succeeded' | 'failed'

// Interpret the same validated launch stream for recovery and views. The
// presence of a start event says nothing about the writer still being alive.
export function recordedExecution(
  tx: Pick<ExecutionTransaction, 'invocation' | 'events'>,
  approval: ApprovalRow,
): RecordedExecution {
  const meta = metaOf(approval)
  const invocation = decodeInvocation(tx.invocation(meta.callId))
  if (approval.status !== 'consumed' || invocation.callId !== meta.callId || invocation.approvalId !== approval.id) refuse()
  const stream = readStream(tx, meta.callId, approval.id, approval.subject)
  if (stream.preparing === null) {
    if (invocation.outcome !== 'pending') refuse()
    return 'not-started'
  }
  launchActor({ approval, meta, invocation }, stream)
  if (invocation.outcome !== 'pending') return invocation.outcome
  if (stream.fence) return 'unknown'
  return stream.started ? 'started' : 'preparing'
}

function recoveryPlan(
  runtime: Runtime,
  tx: ExecutionTransaction,
  current: ExecutionActor,
  callId: string,
): RecoveryPlan {
  const admission = runtime.admit(tx, current)
  const claim = claimOf(tx, callId)
  const { invocation, approval, meta } = claim
  authorizedForRecovery(claim, admission)
  const settled = settledInvocation(invocation)
  if (settled !== null) return { kind: 'settled', invocation: settled }
  if (invocation.outcome !== 'pending') refuse()
  const stream = readStream(tx, callId, approval.id, approval.subject)
  if (stream.preparing === null) {
    if (admission.generation <= meta.generation) refuse()
    return { kind: 'not-started', invocation }
  }
  const previous = launchActor(claim, stream)
  if (stream.fence !== null) {
    if (stream.current === null || !canContinue(runtime, previous, stream.current, current)) refuse()
    return { kind: 'probe', previous }
  }
  if (!canRecover(runtime, previous, current)) refuse()
  const body = recoveryBody(callId, approval.id, previous, current)
  const id = recoveryId(callId)
  stored(tx.append(stream.key, id, RECOVERY, body), stream.key, id, RECOVERY, body)
  return { kind: 'probe', previous }
}
function settleRecovered(runtime: Runtime, current: ExecutionActor, callId: string): InvocationRow {
  return runtime.repository.transaction((tx): InvocationRow => {
    const admission = runtime.admit(tx, current)
    const claim = claimOf(tx, callId)
    const { invocation, approval } = claim
    authorizedForRecovery(claim, admission)
    const settled = settledInvocation(invocation)
    if (settled !== null) return settled
    const stream = readStream(tx, callId, approval.id, approval.subject)
    const previous = launchActor(claim, stream)
    if (
      stream.fence === null ||
      stream.current === null ||
      !canContinue(runtime, previous, stream.current, current)
    ) {
      refuse()
    }
    const next = tx.settle(invocation, 'unknown', null)
    if (
      next.callId !== callId ||
      next.approvalId !== approval.id ||
      next.outcome !== 'unknown' ||
      next.result !== null
    ) {
      refuse()
    }
    return next
  })
}
function recoverExecution(runtime: Runtime, auth: unknown, rawCallId: string): RecoveryResult {
  const current = runtime.resolve('recover', auth)
  if (current === null) return { status: 'refused' }
  let callId: string
  try {
    callId = text(rawCallId, 250)
  } catch {
    return { status: 'refused' }
  }
  let plan: RecoveryPlan
  try {
    plan = runtime.repository.transaction(tx => recoveryPlan(runtime, tx, current, callId))
  } catch (error) {
    return error instanceof Refused ? { status: 'refused' } : { status: 'unknown' }
  }
  if (plan.kind === 'settled') return { status: 'settled', invocation: plan.invocation }
  if (plan.kind === 'not-started') return { status: 'not-started', invocation: plan.invocation }
  if (runtime.probe(callId, plan.previous) !== 'none') return { status: 'unknown' }
  try {
    return { status: 'settled', invocation: settleRecovered(runtime, current, callId) }
  } catch (error) {
    return error instanceof Refused ? { status: 'refused' } : { status: 'unknown' }
  }
}
function launchExecution(runtime: Runtime, auth: unknown, raw: LaunchRequest): LaunchResult {
  const actor = runtime.resolve('launch', auth)
  if (actor === null) return { status: 'refused' }
  let request: LaunchRequest
  try {
    request = launchRequest(raw)
  } catch {
    return { status: 'refused' }
  }
  try {
    return runtime.repository.transaction((tx): LaunchResult => {
      const admission = runtime.admit(tx, actor)
      const claim = claimOf(tx, request.callId)
      const { invocation, approval, meta } = claim
      authorizedForLaunch(claim, admission)
      if (invocation.outcome !== 'pending' || invocation.result !== null) return { status: 'conflict' }
      const stream = readStream(tx, request.callId, approval.id, approval.subject)
      if (stream.fence !== null) return { status: 'conflict' }
      if (meta.generation !== admission.generation) return { status: 'refused' }
      if (stream.previous !== null && !sameActor(stream.previous, actor)) return { status: 'conflict' }
      if (request.state === 'preparing') {
        if (stream.preparing !== null) return { status: 'replayed', event: stream.preparing }
        requireLive(runtime, meta)
        tx.create(stream.key, { version: 1, subject: approval.subject, callId: request.callId, approvalId: approval.id })
        const body = launchBody(request.callId, approval.id, 'preparing', actor)
        const id = launchId(request.callId, 'preparing')
        const appended = tx.append(stream.key, id, LAUNCH, body)
        return { status: 'recorded', event: stored(appended, stream.key, id, LAUNCH, body) }
      }
      if (stream.preparing === null) return { status: 'conflict' }
      if (stream.started !== null) return { status: 'replayed', event: stream.started }
      requireLive(runtime, meta)
      const body = launchBody(request.callId, approval.id, 'started', actor)
      const id = launchId(request.callId, 'started')
      const appended = tx.append(stream.key, id, LAUNCH, body)
      return { status: 'recorded', event: stored(appended, stream.key, id, LAUNCH, body) }
    })
  } catch (error) {
    return error instanceof Refused ? { status: 'refused' } : { status: 'unknown' }
  }
}
function recordExecutionReceipt(runtime: Runtime, raw: unknown): ReceiptResult {
  const receipt = runtime.verify(raw)
  if (receipt === null) return { status: 'refused' }
  let callId: string
  try {
    callId = text(receipt.callId, 250)
  } catch {
    return { status: 'refused' }
  }
  if (receipt.outcome !== 'succeeded' && receipt.outcome !== 'failed') return { status: 'refused' }
  try {
    return runtime.repository.transaction((tx): ReceiptResult => {
      const claim = claimOf(tx, callId)
      const { invocation, approval, meta } = claim
      if (
        meta.actor.team !== runtime.team ||
        receipt.binding.team !== runtime.team ||
        receipt.approvalId !== approval.id || receipt.subject !== approval.subject ||
        !sameLink(receipt.binding, meta.actor) || receipt.generation !== meta.generation ||
        meta.requester !== receipt.binding.member
      ) {
        refuse()
      }
      object(receipt.result)
      const actor = Object.freeze({
        binding: receipt.binding,
        subject: receipt.subject,
        generation: positive(receipt.generation),
        owner: text(receipt.owner, 255),
      })
      const stream = readStream(tx, callId, approval.id, approval.subject)
      if (
        stream.preparing === null || stream.started === null ||
        stream.previous === null || !sameActor(stream.previous, actor)
      ) {
        refuse()
      }
      if (invocation.outcome === 'pending' || invocation.outcome === 'unknown') {
        if (invocation.result !== null) refuse()
        const settled = tx.settle(invocation, receipt.outcome, receipt.result)
        if (
          settled.callId !== callId || settled.approvalId !== approval.id ||
          settled.outcome !== receipt.outcome || settled.result === null ||
          !sameData(settled.result, receipt.result)
        ) {
          refuse()
        }
        return { status: 'recorded', invocation: settled }
      }
      if (
        invocation.outcome === receipt.outcome &&
        invocation.result !== null &&
        sameData(invocation.result, receipt.result)
      ) {
        return { status: 'replayed', invocation }
      }
      return { status: 'conflict' }
    })
  } catch (error) {
    return error instanceof Refused ? { status: 'refused' } : { status: 'unknown' }
  }
}

export function createExecutionResults(deps: ExecutionDependencies): ExecutionResultService {
  let team: string
  try {
    if (
      typeof deps !== 'object' || deps === null ||
      typeof deps.repository?.transaction !== 'function' || typeof deps.resolve !== 'function' ||
      typeof deps.admission?.admitIn !== 'function' || typeof deps.verifyReceipt !== 'function' ||
      typeof deps.probeWriter !== 'function' || typeof deps.mayRecover !== 'function' ||
      typeof deps.clock?.now !== 'function'
    ) {
      refuse()
    }
    team = text(deps.team, 255)
  } catch {
    throw new Error('invalid execution configuration')
  }
  function safely<T>(operation: () => T, fallback: T): T {
    try {
      return operation()
    } catch {
      return fallback
    }
  }
  const resolve = (action: 'launch' | 'recover', auth: unknown): ExecutionActor | null =>
    safely<ExecutionActor | null>(() => deps.resolve(action, auth), null)
  const verify = (raw: unknown): VerifiedReceipt | null =>
    safely<VerifiedReceipt | null>(() => deps.verifyReceipt(raw), null)
  const probe = (callId: string, actor: ExecutionActor): 'none' | 'live' | 'unknown' =>
    safely<'none' | 'live' | 'unknown'>(() => {
      const value = deps.probeWriter(Object.freeze({ callId, actor }))
      return value === 'none' || value === 'live' || value === 'unknown' ? value : 'unknown'
    }, 'unknown')
  const allowed = (previous: ExecutionActor, current: ExecutionActor): boolean =>
    safely<boolean>(() => deps.mayRecover(previous, current) === true, false)
  const now = (): number => {
    try {
      return instant(deps.clock.now())
    } catch {
      return refuse()
    }
  }
  const runtime: Runtime = Object.freeze({
    repository: deps.repository,
    team,
    resolve,
    verify,
    probe,
    allowed,
    now,
    admit: (tx: ExecutionTransaction, actor: ExecutionActor): Admission =>
      admitted(actor, deps.admission.admitIn(tx), team),
  })
  return Object.freeze({
    launch: (auth: unknown, request: LaunchRequest): LaunchResult => launchExecution(runtime, auth, request),
    recordReceipt: (receipt: unknown): ReceiptResult => recordExecutionReceipt(runtime, receipt),
    recoverCold: (auth: unknown, callId: string): RecoveryResult => recoverExecution(runtime, auth, callId),
  })
}
