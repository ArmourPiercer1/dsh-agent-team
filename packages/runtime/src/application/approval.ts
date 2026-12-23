import type { ToolKey } from '@dsh-agent-team/policy'

export type Data = Readonly<Record<string, unknown>>
export type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'consumed' | 'expired' | 'revoked'
export type InvocationOutcome = 'pending' | 'succeeded' | 'failed' | 'unknown'
export type ApprovalDecision = 'approved' | 'denied' | 'expired' | 'revoked'

export type ApprovalRow = Readonly<{
  id: string
  subject: string
  revision: number
  intentDigest: string
  status: ApprovalStatus
  payload: Data
}>

export type InvocationRow = Readonly<{
  callId: string
  approvalId: string
  outcome: InvocationOutcome
  result: Data | null
}>

export type SubjectRow = Readonly<{
  subject: string
  revision: number
  appliedRevision: number
  value: Data
  pending: Data | null
}>

export type Link = Readonly<{
  sessionId: string
  instanceId: string
  role: 'leader' | 'member'
  team: string
  member: string
}>

export type ApprovalTx = Readonly<{
  get(subject: string): SubjectRow | null
  binding(sessionId: string): Link | null
  approval(id: string): ApprovalRow | null
  approvals?(subject: string): readonly ApprovalRow[]
  request(input: ApprovalRow): ApprovalRow
  decide(expected: ApprovalRow, next: ApprovalDecision): ApprovalRow
  consume(expected: ApprovalRow, callId: string): InvocationRow
  invocation(callId: string): InvocationRow | null
}>

export type Repository = Readonly<{
  transaction<T>(operation: (tx: ApprovalTx) => T): T
}>

export type Caller = Link & Readonly<{ id: string }>
export type CallerAction = 'request' | 'approve' | 'deny' | 'withdraw' | 'expire' | 'revoke' | 'consume'

export type OperationRequest = Readonly<{
  action: ToolKey
  target: string
  payload: Data
}>

export type ApprovalRequest = OperationRequest & Readonly<{ expectedRevision: number }>

export type Prepared = Readonly<{
  action: ToolKey
  target: string
  payload: string
  digest: string
  summary: string
}>

export type Preflight = (caller: Caller, request: OperationRequest) => Prepared | null

export type ApprovalPayload = Readonly<{
  version: 1
  callId: string
  requester: string
  actor: Link
  generation: number
  action: ToolKey
  target: string
  payload: string
  digest: string
  summary: string
  deadline: number
}>

export type ApprovalView = Readonly<{
  id: string
  subject: string
  revision: number
  intentDigest: string
  status: ApprovalStatus
  payload: ApprovalPayload
}>

export type ConsumeInput = Readonly<{
  approvalId: string
  callId: string
  expectedRevision: number
  operation: OperationRequest
}>

export type Admission = Readonly<{
  subject: string
  team: string
  revision: number
  generation: number
  actor: Link
}>

export type AdmissionGate = Readonly<{ admitIn(tx: Pick<ApprovalTx, 'binding' | 'get'>): Admission | null }>

export type Authorization = (caller: Caller, action: CallerAction, requester: string) => boolean

export type PendingInvocation = Readonly<{
  callId: string
  approvalId: string
  outcome: 'pending'
  result: null
}>

/**
 * Trusted post-commit claim handed to {@link ConsumeCallback}. The consume
 * transaction durably records consumption and the pending invocation without
 * performing any external effect. `proof` is re-derived synchronously from
 * the trusted preflight immediately before the callback.
 */
export type Consumed = Readonly<{
  approval: ApprovalView
  invocation: PendingInvocation
  proof: Prepared
  admission: Admission
}>

/**
 * Synchronous effect-bound claim hook invoked once after the consume
 * transaction commits. Returning `false` or throwing makes `consume` return
 * `unknown` without undoing the durable consumption or replaying the callback.
 */
export type ConsumeCallback = (consumed: Consumed) => boolean

/**
 * Result of approval consumption.
 *
 * - `refused`: no approval was consumed.
 * - `expired`: expiration was committed and no launch was attempted.
 * - `unknown`: consumption may have committed, or the claim boundary did not
 *   confirm acceptance; the caller must not replay it.
 * - `consumed`: consume and durable pending-invocation intent committed in one
 *   transaction and the synchronous claim hook accepted the boundary proof.
 *   Effect completion remains unknown until execution records a receipt.
 */
export type ConsumeResult =
  | Readonly<{ status: 'refused' | 'expired' | 'unknown' }>
  | Readonly<{ status: 'consumed'; approval: ApprovalView; invocation: PendingInvocation }>

export type ApprovalDependencies = Readonly<{
  repository: Repository
  subject: string
  team: string
  ttlMs: number
  resolve(action: CallerAction, auth: unknown): Caller | null
  authorize: Authorization
  admission: AdmissionGate
  preflight: Preflight
  consume: ConsumeCallback
  clock: Readonly<{ now(): number }>
  ids: Readonly<{ next(kind: 'approval' | 'call'): string }>
}>

export type ApprovalService = Readonly<{
  request(auth: unknown, request: ApprovalRequest): ApprovalView | null
  approve(auth: unknown, id: string, expectedRevision: number): ApprovalView | null
  deny(auth: unknown, id: string, expectedRevision: number): ApprovalView | null
  withdraw(auth: unknown, id: string, expectedRevision: number): ApprovalView | null
  expire(auth: unknown, id: string, expectedRevision: number): ApprovalView | null
  revoke(auth: unknown, id: string, expectedRevision: number): ApprovalView | null
  consume(auth: unknown, request: ConsumeInput): ConsumeResult
}>

type ApprovalRecord = Readonly<{ row: ApprovalRow; payload: ApprovalPayload }>
type Committed = Readonly<{ approval: ApprovalView; invocation: PendingInvocation; admission: Admission }>
type ConsumeOutcome =
  | Readonly<{ status: 'result'; result: ConsumeResult }>
  | Readonly<{ status: 'commit'; committed: Committed }>

const MAX = Number.MAX_SAFE_INTEGER
// Shell approvals are bounded per member before persistence. Active requests
// are those still actionable; total record caps and cleanup live in storage.
export const APPROVAL_ACTIVE_LIMIT = 16
export const APPROVAL_LIMIT_CODE = 'APPROVAL_LIMIT'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const STATUSES = ['pending', 'approved', 'denied', 'consumed', 'expired', 'revoked'] as const
const OUTCOMES = ['pending', 'succeeded', 'failed', 'unknown'] as const
const ROLES = ['leader', 'member'] as const
const CALLER_KEYS = ['id', 'sessionId', 'instanceId', 'role', 'team', 'member'] as const
const LINK_KEYS = ['sessionId', 'instanceId', 'role', 'team', 'member'] as const
const ADMISSION_KEYS = ['subject', 'team', 'revision', 'generation', 'actor'] as const
const APPROVAL_KEYS = ['id', 'subject', 'revision', 'intentDigest', 'status', 'payload'] as const
const PAYLOAD_KEYS = [
  'version', 'callId', 'requester', 'actor', 'generation', 'action',
  'target', 'payload', 'digest', 'summary', 'deadline',
] as const
const INVOCATION_KEYS = ['callId', 'approvalId', 'outcome', 'result'] as const
const PROOF_KEYS = ['action', 'target', 'payload', 'digest', 'summary'] as const

class Refused extends Error {}

function approvalLimit(reason: string): Error {
  return Object.assign(new Error(reason), { code: APPROVAL_LIMIT_CODE })
}

function isApprovalLimit(error: unknown): boolean {
  return typeof error === 'object' && error !== null
    && (error as { code?: unknown }).code === APPROVAL_LIMIT_CODE
}

function refuse(): never {
  throw new Refused('approval refused')
}

function demand(condition: boolean): asserts condition {
  if (!condition) refuse()
}

function own(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor) || 'get' in descriptor) {
    refuse()
  }
  return descriptor.value
}

function record(value: unknown): Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse()
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) refuse()
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') refuse()
    own(value, key)
  }
  return value as Data
}

function fields(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  const item = record(value)
  demand(Reflect.ownKeys(item).length === keys.length)
  const out: Record<string, unknown> = Object.create(null)
  for (const key of keys) {
    out[key] = own(item, key)
  }
  return Object.freeze(out)
}

function token(value: unknown, max = 255): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    value.includes('\0') ||
    BAD.test(value)
  ) {
    refuse()
  }
  return value
}

function uint(value: unknown, min = 0): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > MAX ||
    Object.is(value, -0)
  ) {
    refuse()
  }
  return value
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[]): T {
  for (const item of allowed) {
    if (value === item) return item
  }
  return refuse()
}

function toolKey(value: unknown): ToolKey {
  const f = fields(value, ['source', 'owner', 'name'])
  return Object.freeze({ source: token(f.source), owner: token(f.owner), name: token(f.name) })
}

function sameKey(a: ToolKey, b: ToolKey): boolean {
  return a.source === b.source && a.owner === b.owner && a.name === b.name
}

function readLink(f: Readonly<Record<string, unknown>>): Link {
  const role = oneOf(f.role, ROLES)
  const instanceId = token(f.instanceId, 36)
  demand(UUID.test(instanceId))
  return Object.freeze({
    sessionId: token(f.sessionId, 512), instanceId, role,
    team: token(f.team), member: token(f.member),
  })
}

function linkOf(value: unknown): Link {
  return readLink(fields(value, LINK_KEYS))
}

function sameLink(a: Link, b: Link): boolean {
  return a.sessionId === b.sessionId && a.instanceId === b.instanceId && a.role === b.role &&
    a.team === b.team && a.member === b.member
}

function callerOf(value: unknown): Caller | null {
  try {
    const f = fields(value, CALLER_KEYS)
    const link = readLink(f)
    const id = token(f.id)
    demand(id === link.member)
    return Object.freeze({ id, ...link })
  } catch {
    return null
  }
}

function admissionOf(value: unknown): Admission | null {
  try {
    const f = fields(value, ADMISSION_KEYS)
    token(f.subject)
    token(f.team)
    uint(f.revision, 1)
    uint(f.generation, 1)
    linkOf(f.actor)
    return value as Admission
  } catch {
    return null
  }
}

function operationFrom(f: Readonly<Record<string, unknown>>): OperationRequest {
  return Object.freeze({ action: toolKey(f.action), target: token(f.target, 4096), payload: record(f.payload) })
}

function operationOf(value: unknown): OperationRequest {
  return operationFrom(fields(value, ['action', 'target', 'payload']))
}

function requestOf(value: unknown): Readonly<{ expectedRevision: number; operation: OperationRequest }> {
  const f = fields(value, ['action', 'target', 'payload', 'expectedRevision'])
  const expectedRevision = uint(f.expectedRevision, 1)
  return Object.freeze({ expectedRevision, operation: operationFrom(f) })
}

function consumeOf(value: unknown): ConsumeInput {
  const f = fields(value, ['approvalId', 'callId', 'expectedRevision', 'operation'])
  return Object.freeze({
    approvalId: token(f.approvalId),
    callId: token(f.callId),
    expectedRevision: uint(f.expectedRevision, 1),
    operation: operationOf(f.operation),
  })
}

function payloadOf(value: unknown): ApprovalPayload {
  const f = fields(value, PAYLOAD_KEYS)
  demand(f.version === 1)
  const requester = token(f.requester)
  const actor = linkOf(f.actor)
  const generation = uint(f.generation, 1)
  demand(actor.member === requester)
  return Object.freeze({
    version: 1,
    callId: token(f.callId),
    requester,
    actor,
    generation,
    action: toolKey(f.action),
    target: token(f.target, 4096),
    payload: token(f.payload, 1_000_000),
    digest: token(f.digest, 256),
    summary: token(f.summary, 2000),
    deadline: uint(f.deadline),
  })
}

function approvalOf(value: unknown): ApprovalRow {
  const f = fields(value, APPROVAL_KEYS)
  return Object.freeze({
    id: token(f.id), subject: token(f.subject), revision: uint(f.revision, 1),
    intentDigest: token(f.intentDigest, 256), status: oneOf(f.status, STATUSES), payload: record(f.payload),
  })
}

function invocationOf(value: unknown): InvocationRow {
  const f = fields(value, INVOCATION_KEYS)
  const outcome = oneOf(f.outcome, OUTCOMES)
  if (outcome === 'pending' || outcome === 'unknown') {
    demand(f.result === null)
    return Object.freeze({
      callId: token(f.callId), approvalId: token(f.approvalId), outcome, result: null,
    })
  }
  return Object.freeze({
    callId: token(f.callId), approvalId: token(f.approvalId), outcome, result: record(f.result),
  })
}

function proofOf(value: unknown, request: OperationRequest): Prepared {
  const f = fields(value, PROOF_KEYS)
  const action = toolKey(f.action)
  const target = token(f.target, 4096)
  demand(sameKey(action, request.action) && target === request.target)
  return Object.freeze({
    action, target,
    payload: token(f.payload, 1_000_000), digest: token(f.digest, 256), summary: token(f.summary, 2000),
  })
}

function samePayload(a: ApprovalPayload, b: ApprovalPayload): boolean {
  return a.version === b.version && a.callId === b.callId && a.requester === b.requester &&
    sameLink(a.actor, b.actor) && a.generation === b.generation && sameKey(a.action, b.action) &&
    a.target === b.target && a.payload === b.payload && a.digest === b.digest &&
    a.summary === b.summary && a.deadline === b.deadline
}

function matches(payload: ApprovalPayload, proof: Prepared): boolean {
  return sameKey(payload.action, proof.action) && payload.target === proof.target &&
    payload.payload === proof.payload && payload.digest === proof.digest && payload.summary === proof.summary
}

function parseRecorded(row: ApprovalRow): ApprovalRecord {
  const payload = payloadOf(row.payload)
  demand(row.intentDigest === payload.digest && row.subject !== payload.actor.sessionId)
  return Object.freeze({ row, payload })
}

function view(item: ApprovalRecord): ApprovalView {
  return Object.freeze({
    id: item.row.id, subject: item.row.subject, revision: item.row.revision,
    intentDigest: item.row.intentDigest, status: item.row.status, payload: item.payload,
  })
}

// The read side validates the exact same durable records as the command side.
// These decoders are local to the application, never a transport response.
export function decodeApproval(value: unknown): ApprovalView {
  return view(parseRecorded(approvalOf(value)))
}
export { invocationOf as decodeInvocation, linkOf as decodeLink, sameLink, admissionOf as decodeAdmission }

function decided(next: ApprovalRow, item: ApprovalRecord, target: ApprovalDecision): ApprovalRecord {
  const saved = parseRecorded(approvalOf(next))
  demand(
    saved.row.id === item.row.id &&
    saved.row.subject === item.row.subject &&
    saved.row.revision === item.row.revision &&
    saved.row.intentDigest === item.row.intentDigest &&
    saved.row.status === target &&
    samePayload(saved.payload, item.payload),
  )
  return saved
}

function isDue(item: ApprovalRecord, now: number): boolean {
  const status = item.row.status
  return (status === 'pending' || status === 'approved') && now >= item.payload.deadline
}

function eligible(item: ApprovalRecord, action: CallerAction, target: ApprovalDecision, now: number): void {
  const status = item.row.status
  const due = isDue(item, now)
  if (action === 'expire') {
    if (status === 'expired') return
    demand(due)
    return
  }
  if (status === target) {
    demand(!due)
    return
  }
  demand(!due)
  if (action === 'approve' || action === 'deny') demand(status === 'pending')
  if (action === 'withdraw' || action === 'revoke') demand(status === 'pending' || status === 'approved')
}

function configuration(deps: ApprovalDependencies): Readonly<{ subject: string; team: string; ttl: number }> {
  try {
    if (
      typeof deps !== 'object' ||
      deps === null ||
      typeof deps.repository?.transaction !== 'function' ||
      typeof deps.resolve !== 'function' ||
      typeof deps.authorize !== 'function' ||
      typeof deps.admission?.admitIn !== 'function' ||
      typeof deps.preflight !== 'function' ||
      typeof deps.consume !== 'function' ||
      typeof deps.clock?.now !== 'function' ||
      typeof deps.ids?.next !== 'function'
    ) {
      refuse()
    }
    const subject = token(deps.subject)
    const team = token(deps.team)
    const ttl = uint(deps.ttlMs, 1)
    return Object.freeze({ subject, team, ttl })
  } catch {
    throw new Error('invalid approval configuration')
  }
}

export function createApprovals(deps: ApprovalDependencies): ApprovalService {
  const { subject, team, ttl } = configuration(deps)

  const parse = <R>(read: () => R): R | null => {
    try {
      return read()
    } catch {
      return null
    }
  }

  const resolve = (action: CallerAction, auth: unknown): Caller | null =>
    parse(() => callerOf(deps.resolve(action, auth)))
  const time = (): number | null => parse(() => uint(deps.clock.now()))
  const next = (kind: 'approval' | 'call'): string | null =>
    parse(() => token(deps.ids.next(kind)))
  const prove = (caller: Caller, operation: OperationRequest): Prepared | null =>
    parse(() => proofOf(deps.preflight(caller, operation), operation))
  const allowed = (caller: Caller, action: CallerAction, requester: string): boolean =>
    parse(() => deps.authorize(caller, action, requester) === true) ?? false
  const claim = (consumed: Consumed): boolean => parse(() => deps.consume(consumed) === true) ?? false

  const verifyBinding = (tx: ApprovalTx, link: Link): void => {
    demand(link.sessionId !== subject)
    const raw = tx.binding(link.sessionId)
    demand(raw !== null)
    const stored = linkOf(raw)
    demand(stored.team === team && sameLink(stored, link))
  }

  const currentAdmission = (tx: ApprovalTx): Admission | null =>
    parse(() => admissionOf(deps.admission.admitIn(tx)))

  const requireOpen = (tx: ApprovalTx, admission: Admission, expected: number): void => {
    demand(
      admission.subject === subject &&
      admission.team === team &&
      admission.actor.team === team &&
      admission.subject !== admission.actor.sessionId,
    )
    verifyBinding(tx, admission.actor)
    const row = tx.get(subject)
    demand(
      row !== null &&
      row.subject === subject &&
      row.revision === admission.revision &&
      row.revision === expected &&
      row.pending === null &&
      row.appliedRevision === row.revision &&
      own(record(row.value), 'open') === true,
    )
  }

  const openAt = (tx: ApprovalTx, expected: number): Admission => {
    const admission = currentAdmission(tx)
    demand(admission !== null)
    requireOpen(tx, admission, expected)
    return admission
  }

  const requireActor = (caller: Caller, admission: Admission): void => {
    demand(sameLink(caller, admission.actor))
  }

  const load = (tx: ApprovalTx, id: string, expected: number): ApprovalRecord => {
    const raw = approvalOf(tx.approval(id) ?? refuse())
    demand(raw.id === id && raw.subject === subject && raw.revision === expected)
    return parseRecorded(raw)
  }

  const requestIn = (
    tx: ApprovalTx,
    caller: Caller,
    input: Readonly<{ expectedRevision: number; operation: OperationRequest }>,
  ): ApprovalView => {
    const admission = openAt(tx, input.expectedRevision)
    requireActor(caller, admission)
    demand(allowed(caller, 'request', caller.id))
    const proof = prove(caller, input.operation)
    demand(proof !== null)
    const now = time()
    demand(now !== null)
    const deadline = now + ttl
    demand(Number.isSafeInteger(deadline))
    if (typeof tx.approvals === 'function') {
      let active = 0
      for (const row of tx.approvals(subject)) {
        if (row.status === 'approved') {
          active += 1
          continue
        }
        if (row.status !== 'pending') continue
        let rowDeadline: unknown
        try {
          rowDeadline = own(row.payload, 'deadline')
        } catch {
          rowDeadline = undefined
        }
        // A pending row past its deadline can no longer run, but it still
        // occupies storage until a reviewer or cleanup finalizes it.
        if (typeof rowDeadline !== 'number' || !Number.isFinite(rowDeadline) || now < rowDeadline) active += 1
      }
      if (active >= APPROVAL_ACTIVE_LIMIT) throw approvalLimit('approval active request limit reached')
    }
    const approvalId = next('approval')
    const callId = next('call')
    demand(approvalId !== null && callId !== null)
    const payload: ApprovalPayload = Object.freeze({
      version: 1,
      callId,
      requester: caller.id,
      actor: admission.actor,
      generation: admission.generation,
      action: proof.action,
      target: proof.target,
      payload: proof.payload,
      digest: proof.digest,
      summary: proof.summary,
      deadline,
    })
    const item = parseRecorded(
      approvalOf(
        tx.request(
          Object.freeze({
            id: approvalId,
            subject,
            revision: input.expectedRevision,
            intentDigest: proof.digest,
            status: 'pending',
            payload,
          }),
        ),
      ),
    )
    demand(
      item.row.id === approvalId &&
      item.row.subject === subject &&
      item.row.revision === input.expectedRevision &&
      item.row.intentDigest === proof.digest &&
      item.row.status === 'pending' &&
      samePayload(item.payload, payload),
    )
    return view(item)
  }

  const updateIn = (
    tx: ApprovalTx,
    caller: Caller,
    action: CallerAction,
    id: string,
    expected: number,
    target: ApprovalDecision,
  ): ApprovalView => {
    const admission = openAt(tx, expected)
    verifyBinding(tx, caller)
    const item = load(tx, id, expected)
    demand(sameLink(admission.actor, item.payload.actor))
    if (action === 'approve') demand(admission.generation === item.payload.generation)
    if (action === 'withdraw') demand(caller.id === item.payload.requester)
    demand(allowed(caller, action, item.payload.requester))
    const now = time()
    demand(now !== null)
    eligible(item, action, target, now)
    if (item.row.status === target) return view(item)
    return view(decided(tx.decide(item.row, target), item, target))
  }

  const update = (
    auth: unknown,
    action: CallerAction,
    rawId: unknown,
    rawRevision: unknown,
    target: ApprovalDecision,
  ): ApprovalView | null => {
    const caller = resolve(action, auth)
    if (caller === null) return null
    const id = parse(() => token(rawId))
    const expected = parse(() => uint(rawRevision, 1))
    if (id === null || expected === null) return null
    return parse(() => deps.repository.transaction((tx) => updateIn(tx, caller, action, id, expected, target)))
  }

  const commitApproved = (
    tx: ApprovalTx,
    caller: Caller,
    input: ConsumeInput,
    admission: Admission,
    item: ApprovalRecord,
  ): Committed => {
    const proof = prove(caller, input.operation)
    demand(proof !== null && matches(item.payload, proof))
    const invocation = invocationOf(tx.consume(item.row, input.callId))
    demand(
      invocation.callId === input.callId &&
      invocation.approvalId === input.approvalId &&
      invocation.outcome === 'pending' &&
      invocation.result === null,
    )
    const fresh = parseRecorded(approvalOf(tx.approval(input.approvalId) ?? refuse()))
    demand(
      fresh.row.id === input.approvalId &&
      fresh.row.subject === subject &&
      fresh.row.revision === input.expectedRevision &&
      fresh.row.intentDigest === item.row.intentDigest &&
      fresh.row.status === 'consumed' &&
      samePayload(fresh.payload, item.payload),
    )
    const pending: PendingInvocation = Object.freeze({
      callId: invocation.callId,
      approvalId: invocation.approvalId,
      outcome: 'pending',
      result: null,
    })
    return Object.freeze({ approval: view(fresh), invocation: pending, admission })
  }

  const commitConsumption = (
    tx: ApprovalTx,
    caller: Caller,
    input: ConsumeInput,
  ): ConsumeOutcome => {
    const admission = currentAdmission(tx)
    verifyBinding(tx, caller)
    const item = load(tx, input.approvalId, input.expectedRevision)
    demand(
      item.payload.callId === input.callId &&
      item.payload.requester === caller.id &&
      sameLink(caller, item.payload.actor),
    )
    const existing = tx.invocation(input.callId)
    if (existing !== null) {
      demand(allowed(caller, 'consume', item.payload.requester))
      const prior = invocationOf(existing)
      demand(prior.callId === input.callId && prior.approvalId === input.approvalId)
      return { status: 'result', result: { status: 'unknown' } }
    }
    demand(admission !== null)
    requireOpen(tx, admission, input.expectedRevision)
    requireActor(caller, admission)
    demand(admission.generation === item.payload.generation)
    demand(allowed(caller, 'consume', item.payload.requester))
    const now = time()
    demand(now !== null)
    const status = item.row.status
    if (status === 'expired' || isDue(item, now)) {
      if (status !== 'expired') decided(tx.decide(item.row, 'expired'), item, 'expired')
      return { status: 'result', result: { status: 'expired' } }
    }
    if (status === 'consumed') return { status: 'result', result: { status: 'unknown' } }
    demand(status === 'approved')
    return { status: 'commit', committed: commitApproved(tx, caller, input, admission, item) }
  }

  const deliverCommitted = (caller: Caller, input: ConsumeInput, committed: Committed): ConsumeResult => {
    // Re-derive the proof synchronously after commit; failure cannot roll back.
    const boundaryProof = prove(caller, input.operation)
    if (boundaryProof === null || !matches(committed.approval.payload, boundaryProof)) {
      return { status: 'unknown' }
    }
    const consumed: Consumed = Object.freeze({
      approval: committed.approval,
      invocation: committed.invocation,
      proof: boundaryProof,
      admission: committed.admission,
    })
    if (!claim(consumed)) return { status: 'unknown' }
    return { status: 'consumed', approval: committed.approval, invocation: committed.invocation }
  }

  const service: ApprovalService = {
    request(auth, raw) {
      const caller = resolve('request', auth)
      if (caller === null) return null
      const input = parse(() => requestOf(raw))
      if (input === null) return null
      try {
        return deps.repository.transaction((tx) => requestIn(tx, caller, input))
      } catch (error) {
        if (isApprovalLimit(error)) throw error
        return null
      }
    },

    approve: (auth, id, revision) => update(auth, 'approve', id, revision, 'approved'),
    deny: (auth, id, revision) => update(auth, 'deny', id, revision, 'denied'),
    withdraw: (auth, id, revision) => update(auth, 'withdraw', id, revision, 'revoked'),
    expire: (auth, id, revision) => update(auth, 'expire', id, revision, 'expired'),
    revoke: (auth, id, revision) => update(auth, 'revoke', id, revision, 'revoked'),

    consume(auth, raw) {
      const caller = resolve('consume', auth)
      if (caller === null) return { status: 'refused' }
      const input = parse(() => consumeOf(raw))
      if (input === null) return { status: 'refused' }
      let outcome: ConsumeOutcome
      try {
        outcome = deps.repository.transaction((tx) => commitConsumption(tx, caller, input))
      } catch (error) {
        return error instanceof Refused ? { status: 'refused' } : { status: 'unknown' }
      }
      if (outcome.status === 'result') return outcome.result
      return deliverCommitted(caller, input, outcome.committed)
    },
  }

  return Object.freeze(service)
}
