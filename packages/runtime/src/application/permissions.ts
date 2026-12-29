type Data = Readonly<Record<string, unknown>>
type Role = 'leader' | 'member'
type Binding = Readonly<{ sessionId: string; instanceId: string; role: Role; team: string; member: string }>
type SubjectRecord = Readonly<{ subject: string; revision: number; appliedRevision: number; value: Data; pending: Data | null }>
type ApprovalStatus = 'pending' | 'approved' | 'denied' | 'consumed' | 'expired' | 'revoked'
type ApprovalRecord = Readonly<{ id: string; subject: string; revision: number; intentDigest: string; status: ApprovalStatus; payload: Data }>

export interface PermissionTransaction {
  get(subject: string): SubjectRecord | null
  create(subject: string, value: Data): SubjectRecord
  change(expected: SubjectRecord, value: Data, intent: Data | null): SubjectRecord
  applied(expected: SubjectRecord): SubjectRecord
  binding(sessionId: string): Binding | null
}
type PermissionReader = Pick<PermissionTransaction, 'binding' | 'get'>
export interface PermissionRepository {
  transaction<T>(operation: (tx: PermissionTransaction) => T): T
}

export type PermissionActor = Binding
export type BoundaryResult =
  | Readonly<{ status: 'ok' }>
  | Readonly<{ status: 'failed'; reason: string }>
  | Readonly<{ status: 'unknown'; reason: string }>
export type BoundaryTarget = Readonly<{ subject: string; revision: number; generation: number }>
export type CloseTarget = Readonly<{ subject: string; revision: number; generation: number | null }>
export type PrepareInput = Readonly<{ subject: string; revision: number; generation: number; value: Data }>

export interface PermissionRuntime {
  active(): number | null
  nextGeneration?(): number
  // Null generation requires positive proof that every previous activation is stopped.
  close(input: CloseTarget): Promise<BoundaryResult>
  prepare(input: PrepareInput): Promise<BoundaryResult>
  activate(target: BoundaryTarget): BoundaryResult
}

export type ReplaceInput = Readonly<{ expectedRevision: number; value: Data; intent: Data }>
export type Admission = Readonly<{ subject: string; team: string; revision: number; generation: number; actor: PermissionActor }>
export type RevocationResult =
  | Readonly<{ status: 'refused'; reason: string }>
  | Readonly<{ status: 'busy'; subject: string }>
  | Readonly<{ status: 'paused'; accepted: boolean; revision: number | null; generation: number | null; unknown: boolean; reason: string }>
  | Readonly<{ status: 'applied'; subject: string; revision: number; generation: number }>

export type PermissionOptions = Readonly<{
  repository: PermissionRepository
  runtime: PermissionRuntime
  subject: string
  team: string
  actor: PermissionActor
}>

type Activation = Readonly<{
  kind: 'permission-activation'
  subject: string
  policyRevision: number
  sessionId: string
  instanceId: string
  role: Role
  team: string
  member: string
}>
type Lease = Readonly<{ row: SubjectRecord; value: Activation }>
type ExpectedLease = Readonly<{ generation: number; policyRevision: number }>
type Allocation =
  | Readonly<{ status: 'ok'; generation: number }>
  | Readonly<{ status: 'failed'; reason: string }>

type OpenState = Readonly<{ revision: number; generation: number; value: Data }>
type GateConfig = Readonly<{
  repository: PermissionRepository
  runtime: PermissionRuntime
  subject: string
  team: string
  actor: Binding
  activationSubject: string
}>
type GateState = { open: OpenState | null; issued: WeakSet<Admission>; busy: boolean }
type Gate = GateConfig & Readonly<{ state: GateState }>

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const ACTIVATION_PREFIX = 'activation:'
const TEAM_PERMISSION_PREFIX = 'dsh.permission.v1:'
const WORK_STATE_PREFIX = 'dsh.work.v1:state:'
// A pending permission revision records the value it would replace so an
// archive can void an in-flight change without guessing the prior policy.
const PREVIOUS_VALUE = 'dshPermissionPreviousValue'
const MAX_SUBJECT_LENGTH = 255 - ACTIVATION_PREFIX.length
const MAX_REASON = 256
const ACTIVATION_KEYS = ['kind', 'subject', 'sessionId', 'instanceId', 'role', 'team', 'member', 'policyRevision'] as const

function own(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  return descriptor !== undefined && descriptor.enumerable && 'value' in descriptor ? descriptor.value : undefined
}

function record(value: unknown): value is Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function sameJson(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (typeof left !== 'object' || left === null || typeof right !== 'object' || right === null) return false
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false
    for (let index = 0; index < left.length; index += 1) {
      if (!sameJson(own(left, String(index)), own(right, String(index)))) return false
    }
    return true
  }
  if (!record(left) || !record(right)) return false
  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  if (leftKeys.length !== rightKeys.length) return false
  for (const key of leftKeys) {
    const leftDescriptor = Object.getOwnPropertyDescriptor(left, key)
    const rightDescriptor = Object.getOwnPropertyDescriptor(right, key)
    if (leftDescriptor === undefined || rightDescriptor === undefined || !('value' in leftDescriptor) || !('value' in rightDescriptor)) return false
    if (!sameJson(leftDescriptor.value, rightDescriptor.value)) return false
  }
  return true
}

function token(value: unknown, max = 255): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim().length > 0 ? value : null
}

function uint(value: unknown, min = 0): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min ? value : null
}

function readBinding(value: unknown): Binding | null {
  if (!record(value)) return null
  const sessionId = token(own(value, 'sessionId'), 512)
  const instanceId = token(own(value, 'instanceId'), 36)
  const role = own(value, 'role')
  const team = token(own(value, 'team'))
  const member = token(own(value, 'member'))
  if (sessionId === null || instanceId === null || !UUID.test(instanceId) || team === null || member === null) return null
  if (role !== 'leader' && role !== 'member') return null
  return Object.freeze({ sessionId, instanceId, role, team, member })
}

function sameBinding(left: Binding, right: Binding): boolean {
  return left.sessionId === right.sessionId && left.instanceId === right.instanceId && left.role === right.role && left.team === right.team && left.member === right.member
}

function openOf(value: Data): boolean | null {
  const open = own(value, 'open')
  return typeof open === 'boolean' ? open : null
}

function bounded(value: string): string {
  const trimmed = value.trim()
  return trimmed.length > MAX_REASON ? trimmed.slice(0, MAX_REASON) : trimmed
}

function detail(error: unknown, fallback: string): string {
  return bounded(error instanceof Error && error.message.trim().length > 0 ? error.message : fallback)
}

function withCleanup(reason: string, cleanup: BoundaryResult): string {
  return cleanup.status === 'ok' ? bounded(reason) : bounded(`${reason}; ${cleanup.reason}`)
}

function outcome(value: unknown, step: string): BoundaryResult {
  if (!record(value)) return { status: 'unknown', reason: bounded(`${step} returned an invalid result`) }
  const status = own(value, 'status')
  if (status === 'ok') return { status: 'ok' }
  if (status !== 'failed' && status !== 'unknown') return { status: 'unknown', reason: bounded(`${step} returned an invalid result`) }
  const rawReason = own(value, 'reason')
  const reason = typeof rawReason === 'string' && rawReason.trim().length > 0 ? bounded(rawReason) : bounded(`${step} did not complete`)
  return { status, reason }
}

async function invoke(step: string, action: () => Promise<BoundaryResult>): Promise<BoundaryResult> {
  try {
    return outcome(await action(), step)
  } catch (error) {
    return { status: 'unknown', reason: detail(error, `${step} failed`) }
  }
}

function parseReplace(value: unknown): ReplaceInput | null {
  if (!record(value)) return null
  const expectedRevision = uint(own(value, 'expectedRevision'), 1)
  const next = own(value, 'value')
  const intent = own(value, 'intent')
  if (expectedRevision === null || !record(next) || !record(intent) || typeof own(next, 'open') !== 'boolean') return null
  return Object.freeze({ expectedRevision, value: next, intent })
}

function readActivation(row: SubjectRecord | null, key: string, subject: string): Lease | null {
  if (row === null || row.subject !== key || row.pending !== null || row.appliedRevision !== row.revision) return null
  if (uint(row.revision, 1) === null) return null
  const value = row.value
  if (!record(value)) return null
  const fields = Object.keys(value)
  if (fields.length !== ACTIVATION_KEYS.length || !ACTIVATION_KEYS.every((field) => fields.includes(field))) return null
  if (own(value, 'kind') !== 'permission-activation' || own(value, 'subject') !== subject) return null
  const owner = readBinding(value)
  const policyRevision = uint(own(value, 'policyRevision'), 1)
  if (owner === null || policyRevision === null) return null
  const activation: Activation = Object.freeze({
    kind: 'permission-activation',
    subject,
    policyRevision,
    sessionId: owner.sessionId,
    instanceId: owner.instanceId,
    role: owner.role,
    team: owner.team,
    member: owner.member,
  })
  return Object.freeze({ row, value: activation })
}

function readOptions(options: PermissionOptions): GateConfig {
  if (typeof options !== 'object' || options === null) throw new TypeError('invalid permission options')
  const repository = options.repository
  const runtime = options.runtime
  if (typeof repository?.transaction !== 'function') throw new TypeError('invalid permission repository')
  if (typeof runtime?.active !== 'function' || typeof runtime?.close !== 'function' || typeof runtime?.prepare !== 'function' || typeof runtime?.activate !== 'function') {
    throw new TypeError('invalid permission runtime')
  }
  const key = token(options.subject, 512)
  const teamId = token(options.team, 255)
  const link = readBinding(options.actor)
  if (key === null || teamId === null || link === null || link.team !== teamId || key === link.sessionId) {
    throw new TypeError('invalid permission identity')
  }
  if (key.startsWith(ACTIVATION_PREFIX) || key.length > MAX_SUBJECT_LENGTH) {
    throw new TypeError('invalid permission identity')
  }
  return { repository, runtime, subject: key, team: teamId, actor: link, activationSubject: `${ACTIVATION_PREFIX}${key}` }
}

function reset(gate: Gate): void {
  gate.state.open = null
  gate.state.issued = new WeakSet<Admission>()
}

function paused(gate: Gate, accepted: boolean, revision: number | null, generation: number | null, unknown: boolean, reason: string): RevocationResult {
  reset(gate)
  return { status: 'paused', accepted, revision, generation, unknown, reason: bounded(reason) }
}

function actorMatches(gate: Gate, tx: PermissionReader): boolean {
  const stored = readBinding(tx.binding(gate.actor.sessionId))
  return stored !== null && stored.team === gate.team && sameBinding(stored, gate.actor)
}

function settled(gate: Gate, row: SubjectRecord, revision: number): boolean {
  return row.subject === gate.subject && row.revision === revision && row.appliedRevision === revision && row.pending === null
}

function usable(gate: Gate, row: SubjectRecord, revision: number): boolean {
  return settled(gate, row, revision) && openOf(row.value) === true
}

function activationValue(gate: Gate, policyRevision: number): Data {
  return Object.freeze({
    kind: 'permission-activation',
    subject: gate.subject,
    sessionId: gate.actor.sessionId,
    instanceId: gate.actor.instanceId,
    role: gate.actor.role,
    team: gate.actor.team,
    member: gate.actor.member,
    policyRevision,
  })
}

function currentLease(gate: Gate, tx: PermissionReader, revision: number, generation: number): boolean {
  const row = tx.get(gate.activationSubject)
  const lease = readActivation(row, gate.activationSubject, gate.subject)
  return lease !== null && sameBinding(lease.value, gate.actor) && lease.value.policyRevision === revision && lease.row.revision === generation
}

function sameMain(gate: Gate, current: SubjectRecord, expected: SubjectRecord): boolean {
  return current.subject === gate.subject && expected.subject === gate.subject
    && current.revision === expected.revision
    && current.appliedRevision === expected.appliedRevision
    && sameJson(current.value, expected.value)
    && sameJson(current.pending, expected.pending)
}

function readyMatches(gate: Gate, current: SubjectRecord, expected: SubjectRecord, applied: boolean): boolean {
  if (current.subject !== gate.subject || expected.subject !== gate.subject || current.revision !== expected.revision) return false
  if (current.pending !== null || !sameJson(current.value, expected.value)) return false
  return applied
    ? expected.pending !== null && current.appliedRevision === expected.revision
    : expected.pending === null && current.appliedRevision === expected.appliedRevision
}

function closeKnown(gate: Gate, revision: number, generation: number | null): Promise<BoundaryResult> {
  return invoke('close', () => gate.runtime.close({ subject: gate.subject, revision, generation }))
}

async function closeChecked(gate: Gate, revision: number, generation: number | null): Promise<BoundaryResult> {
  const closed = await closeKnown(gate, revision, generation)
  if (closed.status !== 'ok') return closed
  try {
    if (gate.runtime.active() !== null) return { status: 'unknown', reason: 'runtime still reports an activation after close' }
  } catch (error) {
    return { status: 'unknown', reason: detail(error, 'runtime state is unavailable after close') }
  }
  return { status: 'ok' }
}

async function proveEmpty(gate: Gate, revision: number): Promise<BoundaryResult> {
  let active: number | null
  try {
    active = gate.runtime.active()
  } catch (error) {
    return { status: 'unknown', reason: detail(error, 'runtime state is unavailable') }
  }
  if (active !== null) {
    return { status: 'unknown', reason: 'runtime still reports an activation; empty-runtime proof is unavailable' }
  }
  return closeChecked(gate, revision, null)
}

async function stopOwned(gate: Gate, lease: Lease): Promise<BoundaryResult> {
  let active: number | null
  try {
    active = gate.runtime.active()
  } catch (error) {
    return { status: 'unknown', reason: detail(error, 'runtime state is unavailable') }
  }
  if (active === null) return proveEmpty(gate, lease.value.policyRevision)
  if (uint(active, 1) === null) return { status: 'unknown', reason: 'runtime reported an invalid activation generation' }
  if (active !== lease.row.revision) {
    return { status: 'unknown', reason: 'runtime activation does not belong to the owned activation lease' }
  }
  return closeChecked(gate, lease.value.policyRevision, active)
}

async function stopPrevious(gate: Gate, previous: OpenState | null): Promise<BoundaryResult> {
  if (previous === null) return { status: 'ok' }
  let active: number | null
  try {
    active = gate.runtime.active()
  } catch (error) {
    return { status: 'unknown', reason: detail(error, 'runtime state is unavailable while checking the previous activation') }
  }
  if (active !== previous.generation) return { status: 'ok' }
  return closeChecked(gate, previous.revision, previous.generation)
}

type StoredApproval = Readonly<{ status: string; id: string }>
type ApprovalCapable = {
  approvals?(subject: string): readonly StoredApproval[]
  decide?(expected: unknown, next: 'revoked'): unknown
}

// Only Team member permission subjects own shell approvals. A generation or
// permission revision change retires their still-pending requests: the old
// activation can never consume them again. Consumed and decided facts are
// never rewritten here.
export function retirePendingApprovalsIn(tx: PermissionTransaction, subject: string): void {
  if (!subject.startsWith(TEAM_PERMISSION_PREFIX)) return
  const view = tx as PermissionTransaction & ApprovalCapable
  if (typeof view.approvals !== 'function' || typeof view.decide !== 'function') return
  for (const row of view.approvals(subject)) {
    if (row !== null && typeof row === 'object' && row.status === 'pending') view.decide(row, 'revoked')
  }
}

function archivedMember(gate: Gate, tx: PermissionTransaction): boolean {
  if (!gate.subject.startsWith(TEAM_PERMISSION_PREFIX)) return false
  const state = tx.get(WORK_STATE_PREFIX + gate.team)
  if (state === null || !record(state.value)) return false
  const members = own(state.value, 'members')
  if (!Array.isArray(members)) return false
  for (const member of members) {
    if (!record(member) || own(member, 'id') !== gate.actor.member) continue
    const status = own(member, 'status')
    return status === 'ARCHIVED' || status === 'DISPOSED'
  }
  return false
}

function readPreviousPermissionValue(pending: Data): Data {
  const previous = own(pending, PREVIOUS_VALUE)
  if (!record(previous) || typeof own(previous, 'open') !== 'boolean') {
    throw new Error('pending permission change has no recoverable previous value')
  }
  return previous
}

function ensureActivationLease(tx: PermissionTransaction, subject: string, actor: Binding, policyRevision: number): void {
  const key = `${ACTIVATION_PREFIX}${subject}`
  const existing = tx.get(key)
  if (existing !== null) {
    const lease = readActivation(existing, key, subject)
    if (lease === null || !sameBinding(lease.value, actor)) {
      throw new Error('member permission activation lease is invalid')
    }
    return
  }
  tx.create(key, Object.freeze({
    kind: 'permission-activation',
    subject,
    sessionId: actor.sessionId,
    instanceId: actor.instanceId,
    role: actor.role,
    team: actor.team,
    member: actor.member,
    policyRevision,
  }))
}

function rewritePermissionState(tx: PermissionTransaction, subject: string, actor: Binding, open: boolean): void {
  const row = tx.get(subject)
  if (row === null || row.subject !== subject) throw new Error('member permissions are unavailable')
  let next: SubjectRecord
  if (row.pending !== null) {
    const previous = readPreviousPermissionValue(row.pending)
    const settled = tx.applied(row)
    if (
      settled.subject !== subject || settled.revision !== row.revision
      || settled.appliedRevision !== row.revision || settled.pending !== null
      || !sameJson(settled.value, row.value)
    ) {
      throw new Error('storage permission settle invariant failed')
    }
    const value: Data = Object.freeze({ ...previous, open })
    next = tx.change(settled, value, null)
    if (
      next.subject !== subject || next.revision !== settled.revision + 1
      || next.appliedRevision !== next.revision || next.pending !== null
      || !sameJson(next.value, value)
    ) {
      throw new Error('storage permission archive invariant failed')
    }
  } else {
    if (row.appliedRevision !== row.revision) throw new Error('member permission revision is inconsistent')
    const current = openOf(row.value)
    if (current === null) throw new Error('member permission value is invalid')
    if (current === open) {
      ensureActivationLease(tx, subject, actor, row.revision)
      return
    }
    const value: Data = Object.freeze({ ...row.value, open })
    next = tx.change(row, value, null)
    if (
      next.subject !== subject || next.revision !== row.revision + 1
      || next.appliedRevision !== next.revision || next.pending !== null
      || !sameJson(next.value, value)
    ) {
      throw new Error('storage permission archive invariant failed')
    }
  }
  ensureActivationLease(tx, subject, actor, next.revision)
}

// Archive and restore run inside the caller's Team transaction. An in-flight
// permission revision is settled and discarded in favour of the value that was
// active before it, so it can never be replayed after the member reopens.
export function closePermissionForArchive(
  tx: PermissionTransaction, subject: string, actor: PermissionActor,
): void {
  rewritePermissionState(tx, subject, actor, false)
  retirePendingApprovalsIn(tx, subject)
}

export function reopenPermissionForRestore(
  tx: PermissionTransaction, subject: string, actor: PermissionActor,
): void {
  rewritePermissionState(tx, subject, actor, true)
}

function allocate(gate: Gate, row: SubjectRecord, expected: ExpectedLease | null): Allocation {
  try {
    return gate.repository.transaction<Allocation>((tx) => {
      if (!actorMatches(gate, tx) || gate.state.open !== null) throw new Error('permission gate changed during reservation')
      const current = tx.get(gate.subject)
      if (current === null || !sameMain(gate, current, row)) throw new Error('permission subject changed during reservation')
      const existing = tx.get(gate.activationSubject)
      const value = activationValue(gate, row.revision)
      let saved: SubjectRecord
      if (expected === null) {
        if (existing !== null) throw new Error('reserved activation namespace is occupied')
        saved = tx.create(gate.activationSubject, value)
      } else {
        const lease = readActivation(existing, gate.activationSubject, gate.subject)
        if (existing === null || lease === null || !sameBinding(lease.value, gate.actor)
          || lease.value.policyRevision !== expected.policyRevision || existing.revision !== expected.generation) {
          throw new Error('activation lease changed during reservation')
        }
        saved = tx.change(existing, value, null)
      }
      const wantedRevision = expected === null ? 1 : expected.generation + 1
      const lease = readActivation(saved, gate.activationSubject, gate.subject)
      if (saved.subject !== gate.activationSubject || saved.revision !== wantedRevision
        || saved.appliedRevision !== wantedRevision || saved.pending !== null || lease === null
        || !sameBinding(lease.value, gate.actor) || lease.value.policyRevision !== row.revision) {
        throw new Error('activation reservation invariant failed')
      }
      // A new generation makes every older pending shell approval
      // unconsumable. Retire them explicitly instead of hiding them forever.
      retirePendingApprovalsIn(tx, gate.subject)
      return { status: 'ok', generation: saved.revision }
    })
  } catch (error) {
    return { status: 'failed', reason: detail(error, 'activation generation reservation failed') }
  }
}

function applyPending(gate: Gate, row: SubjectRecord, generation: number): string | null {
  try {
    gate.repository.transaction((tx) => {
      if (!actorMatches(gate, tx) || gate.state.open !== null) throw new Error('permission gate changed during apply')
      if (!currentLease(gate, tx, row.revision, generation)) throw new Error('activation lease changed during apply')
      const current = tx.get(gate.subject)
      if (current === null || !sameMain(gate, current, row) || current.pending === null) {
        throw new Error('pending permission revision changed')
      }
      const saved = tx.applied(row)
      if (!settled(gate, saved, row.revision) || !sameJson(saved.value, row.value)) {
        throw new Error('storage apply invariant failed')
      }
    })
    return null
  } catch (error) {
    return detail(error, 'permission apply was not confirmed')
  }
}

function applyArchive(gate: Gate, row: SubjectRecord, expected: ExpectedLease): string | null {
  try {
    gate.repository.transaction((tx) => {
      if (!actorMatches(gate, tx) || gate.state.open !== null) throw new Error('permission gate changed during archive')
      const current = tx.get(gate.subject)
      if (current === null || !sameMain(gate, current, row) || openOf(current.value) !== false) {
        throw new Error('pending archive revision changed')
      }
      if (!currentLease(gate, tx, expected.policyRevision, expected.generation)) {
        throw new Error('activation lease changed during archive')
      }
      const saved = tx.applied(row)
      if (!settled(gate, saved, row.revision) || !sameJson(saved.value, row.value) || openOf(saved.value) !== false) {
        throw new Error('storage archive invariant failed')
      }
    })
    return null
  } catch (error) {
    return detail(error, 'permission archive was not confirmed')
  }
}

function readyForActivation(gate: Gate, row: SubjectRecord, generation: number, applied: boolean): string | null {
  try {
    const ready = gate.repository.transaction((tx) => {
      if (!actorMatches(gate, tx) || gate.state.open !== null) return false
      if (!currentLease(gate, tx, row.revision, generation)) return false
      const current = tx.get(gate.subject)
      return current !== null && usable(gate, current, row.revision) && readyMatches(gate, current, row, applied)
    })
    return ready ? null : 'activation lease or permission revision changed before activation'
  } catch (error) {
    return detail(error, 'activation verification failed')
  }
}

async function activateReserved(gate: Gate, row: SubjectRecord, apply: boolean, accepted: boolean, generation: number): Promise<RevocationResult> {
  // Keep the authoritative value private. Preparation gets a distinct copy.
  const prepared = await invoke('prepare', () => gate.runtime.prepare({
    subject: gate.subject, revision: row.revision, generation, value: structuredClone(row.value),
  }))
  if (prepared.status !== 'ok') {
    const cleanup = await closeChecked(gate, row.revision, generation)
    const unknown = prepared.status === 'unknown' || cleanup.status !== 'ok'
    return paused(gate, accepted, row.revision, generation, unknown, withCleanup(prepared.reason, cleanup))
  }
  if (apply) {
    const failure = applyPending(gate, row, generation)
    if (failure !== null) {
      const cleanup = await closeChecked(gate, row.revision, generation)
      return paused(gate, accepted, row.revision, generation, true, withCleanup(failure, cleanup))
    }
  }
  const unready = readyForActivation(gate, row, generation, apply)
  if (unready !== null) {
    const cleanup = await closeChecked(gate, row.revision, generation)
    return paused(gate, accepted, row.revision, generation, true, withCleanup(unready, cleanup))
  }
  let running: number | null
  try {
    running = gate.runtime.active()
  } catch (error) {
    const cleanup = await closeChecked(gate, row.revision, generation)
    return paused(gate, accepted, row.revision, generation, true, withCleanup(detail(error, 'runtime state is unavailable before activation'), cleanup))
  }
  if (running !== null) {
    const cleanup = await closeChecked(gate, row.revision, generation)
    return paused(gate, accepted, row.revision, generation, true, withCleanup('another activation is present before activation', cleanup))
  }
  let activated: BoundaryResult
  try {
    activated = outcome(gate.runtime.activate({ subject: gate.subject, revision: row.revision, generation }), 'activate')
  } catch (error) {
    activated = { status: 'unknown', reason: detail(error, 'activate failed') }
  }
  if (activated.status !== 'ok') {
    const cleanup = await closeChecked(gate, row.revision, generation)
    const unknown = activated.status === 'unknown' || cleanup.status !== 'ok'
    return paused(gate, accepted, row.revision, generation, unknown, withCleanup(activated.reason, cleanup))
  }
  const lost = readyForActivation(gate, row, generation, apply)
  let current: number | null = null
  let activeError: string | null = null
  try {
    current = gate.runtime.active()
  } catch (error) {
    activeError = detail(error, 'runtime state is unavailable after activation')
  }
  if (lost !== null || activeError !== null || current !== generation) {
    const cleanup = await closeChecked(gate, row.revision, generation)
    const reason = lost ?? activeError ?? 'runtime did not confirm the activated generation'
    return paused(gate, accepted, row.revision, generation, true, withCleanup(reason, cleanup))
  }
  gate.state.open = Object.freeze({ revision: row.revision, generation, value: row.value })
  return { status: 'applied', subject: gate.subject, revision: row.revision, generation }
}

async function continueFrom(gate: Gate, row: SubjectRecord, apply: boolean, accepted: boolean, expected: ExpectedLease | null): Promise<RevocationResult> {
  const value = openOf(row.value)
  if (value === null) return paused(gate, accepted, row.revision, expected?.generation ?? null, true, 'stored permission value is invalid')
  if (apply && value === false) {
    if (expected === null) return paused(gate, accepted, row.revision, null, true, 'archived permission has no activation lease')
    const failure = applyArchive(gate, row, expected)
    if (failure !== null) return paused(gate, accepted, row.revision, expected.generation, true, failure)
    return paused(gate, accepted, row.revision, null, false, 'permission subject is archived')
  }
  if (!value) return paused(gate, accepted, row.revision, null, false, 'permission subject is archived')
  const allocation = allocate(gate, row, expected)
  if (allocation.status !== 'ok') {
    return paused(gate, accepted, row.revision, expected?.generation ?? null, true, allocation.reason)
  }
  return await activateReserved(gate, row, apply, accepted, allocation.generation)
}

// A composed command supplies its active transaction. Never nest a database transaction.
function valid(gate: Gate, tx: PermissionReader, state: OpenState): boolean {
  try {
    if (gate.state.busy || gate.state.open !== state || !actorMatches(gate, tx)) return false
    const row = tx.get(gate.subject)
    if (row === null || !usable(gate, row, state.revision) || !sameJson(row.value, state.value)) return false
    if (!currentLease(gate, tx, state.revision, state.generation)) return false
    return gate.runtime.active() === state.generation
  } catch {
    return false
  }
}

function admitPermissionIn(gate: Gate, tx: PermissionReader): Admission | null {
  const state = gate.state.open
  if (gate.state.busy || state === null) return null
  if (!valid(gate, tx, state)) {
    if (gate.state.open === state) reset(gate)
    return null
  }
  const ticket = Object.freeze({ subject: gate.subject, team: gate.team, revision: state.revision, generation: state.generation, actor: gate.actor })
  gate.state.issued.add(ticket)
  return ticket
}

function admitPermission(gate: Gate, admitIn: (tx: PermissionReader) => Admission | null): Admission | null {
  if (gate.state.busy || gate.state.open === null) return null
  const state = gate.state.open
  try {
    const ticket = gate.repository.transaction(admitIn)
    return gate.state.busy || gate.state.open !== state ? null : ticket
  } catch {
    if (gate.state.open === state) reset(gate)
    return null
  }
}

function isCurrentPermission(gate: Gate, candidate: Admission): boolean {
  if (gate.state.busy || gate.state.open === null || !gate.state.issued.has(candidate)) return false
  const state = gate.state.open
  try {
    const current = gate.repository.transaction((tx) => valid(gate, tx, state))
    if (!current && gate.state.open === state) reset(gate)
    return current
  } catch {
    if (gate.state.open === state) reset(gate)
    return false
  }
}

async function replacePermission(gate: Gate, raw: ReplaceInput): Promise<RevocationResult> {
  if (gate.state.busy) return { status: 'busy', subject: gate.subject }
  const input = parseReplace(raw)
  if (input === null) return { status: 'refused', reason: 'invalid permission replacement' }
  const state = gate.state.open
  if (state === null) return { status: 'refused', reason: 'permission gate is not open' }
  gate.state.busy = true
  try {
    let result:
      | Readonly<{ kind: 'pending'; row: SubjectRecord }>
      | Readonly<{ kind: 'refused' }>
      | Readonly<{ kind: 'stale' }>
      | Readonly<{ kind: 'archived' }>
    try {
      result = gate.repository.transaction((tx) => {
        if (!actorMatches(gate, tx) || gate.state.open !== state) return { kind: 'stale' as const }
        if (archivedMember(gate, tx)) return { kind: 'archived' as const }
        const current = tx.get(gate.subject)
        if (current === null || current.subject !== gate.subject || !usable(gate, current, state.revision)
          || !sameJson(current.value, state.value) || !currentLease(gate, tx, state.revision, state.generation)) {
          return { kind: 'stale' as const }
        }
        if (current.revision !== input.expectedRevision) return { kind: 'refused' as const }
        const storedIntent: Data = Object.freeze({ ...input.intent, [PREVIOUS_VALUE]: current.value })
        const next = tx.change(current, input.value, storedIntent)
        if (next.subject !== gate.subject || next.revision !== state.revision + 1
          || next.appliedRevision !== state.revision || next.pending === null
          || !sameJson(next.value, input.value) || !sameJson(next.pending, storedIntent)
          || openOf(next.value) !== openOf(input.value)) {
          throw new Error('storage change invariant failed')
        }
        return { kind: 'pending' as const, row: next }
      })
    } catch (error) {
      reset(gate)
      const cleanup = await closeChecked(gate, state.revision, state.generation)
      return paused(gate, false, null, state.generation, true, withCleanup(detail(error, 'revocation intent was not recorded'), cleanup))
    }
    if (result.kind === 'refused') return { status: 'refused', reason: 'permission revision conflict' }
    if (result.kind === 'archived') {
      reset(gate)
      return { status: 'refused', reason: 'member is archived' }
    }
    if (result.kind === 'stale') {
      reset(gate)
      const cleanup = await closeChecked(gate, state.revision, state.generation)
      const unknown = cleanup.status !== 'ok'
      return paused(gate, false, null, state.generation, unknown, withCleanup('permission subject is no longer open at the stored revision', cleanup))
    }
    reset(gate)
    const closed = await closeChecked(gate, state.revision, state.generation)
    if (closed.status !== 'ok') {
      return paused(gate, true, result.row.revision, state.generation, true, withCleanup('old activation could not be stopped', closed))
    }
    return await continueFrom(gate, result.row, true, true, { generation: state.generation, policyRevision: state.revision })
  } finally {
    gate.state.busy = false
  }
}

async function recoverPermission(gate: Gate): Promise<RevocationResult> {
  if (gate.state.busy) return { status: 'busy', subject: gate.subject }
  const previous = gate.state.open
  gate.state.busy = true
  reset(gate)
  try {
    type Snapshot = Readonly<{ kind: 'binding' }> | Readonly<{ kind: 'rows'; row: SubjectRecord | null; leaseRow: SubjectRecord | null }>
    let snapshot: Snapshot
    try {
      snapshot = gate.repository.transaction<Snapshot>((tx) => {
        if (!actorMatches(gate, tx)) return { kind: 'binding' }
        return { kind: 'rows', row: tx.get(gate.subject), leaseRow: tx.get(gate.activationSubject) }
      })
    } catch (error) {
      const cleanup = await stopPrevious(gate, previous)
      const reason = withCleanup(detail(error, 'permission state could not be read'), cleanup)
      return paused(gate, false, previous?.revision ?? null, previous?.generation ?? null, true, reason)
    }
    if (snapshot.kind === 'binding') {
      const cleanup = await stopPrevious(gate, previous)
      return paused(gate, false, null, null, true, withCleanup('stored actor binding does not match', cleanup))
    }
    if (snapshot.row !== null && snapshot.row.subject !== gate.subject) {
      const cleanup = await stopPrevious(gate, previous)
      return paused(gate, false, snapshot.row.revision, null, true, withCleanup('stored permission subject is invalid', cleanup))
    }
    const row = snapshot.row
    let lease: Lease | null = null
    if (snapshot.leaseRow !== null) {
      lease = readActivation(snapshot.leaseRow, gate.activationSubject, gate.subject)
      if (lease === null) {
        const cleanup = await stopPrevious(gate, previous)
        return paused(gate, false, row?.revision ?? null, null, true, withCleanup('reserved activation subject contains invalid or unrelated data', cleanup))
      }
      if (!sameBinding(lease.value, gate.actor)) {
        const cleanup = await stopPrevious(gate, previous)
        return paused(gate, false, row?.revision ?? null, null, true, withCleanup('activation lease belongs to a different actor', cleanup))
      }
    }
    if (row === null) {
      if (lease === null) {
        const cleanup = await stopPrevious(gate, previous)
        return paused(gate, false, null, null, true, withCleanup('permission subject and activation lease were not found', cleanup))
      }
      const cleanup = await stopOwned(gate, lease)
      if (cleanup.status !== 'ok') {
        let reason = withCleanup('permission subject was not found; owned activation could not be stopped', cleanup)
        if (previous !== null && previous.generation !== lease.row.revision) {
          reason = withCleanup(reason, await stopPrevious(gate, previous))
        }
        return paused(gate, false, null, lease.row.revision, true, reason)
      }
      return paused(gate, false, null, null, false, 'permission subject was not found')
    }
    if (lease !== null) {
      const stopped = await stopOwned(gate, lease)
      if (stopped.status !== 'ok') {
        let reason = withCleanup('previous activation could not be stopped', stopped)
        if (previous !== null && previous.generation !== lease.row.revision) {
          reason = withCleanup(reason, await stopPrevious(gate, previous))
        }
        return paused(gate, false, row.revision, lease.row.revision, true, reason)
      }
      const expected = { generation: lease.row.revision, policyRevision: lease.value.policyRevision }
      if (row.pending !== null) {
        if (row.revision < 2 || row.appliedRevision !== row.revision - 1) {
          return paused(gate, false, row.revision, lease.row.revision, false, 'pending permission revision is inconsistent')
        }
        if (openOf(row.value) === null) {
          return paused(gate, false, row.revision, lease.row.revision, false, 'stored permission value is invalid')
        }
        return await continueFrom(gate, row, true, true, expected)
      }
      if (row.appliedRevision !== row.revision) {
        return paused(gate, false, row.revision, lease.row.revision, false, 'applied permission revision is inconsistent')
      }
      const value = openOf(row.value)
      if (value === null) return paused(gate, false, row.revision, lease.row.revision, false, 'stored permission value is invalid')
      if (!value) return paused(gate, false, row.revision, null, false, 'permission subject is archived')
      return await continueFrom(gate, row, false, false, expected)
    }
    // No durable owner. We may retire our own previous generation only.
    // An archive is known to be inactive only after the same empty-runtime
    // proof required before a first activation.
    const cleanup = await stopPrevious(gate, previous)
    if (cleanup.status !== 'ok') {
      return paused(gate, false, row.revision, null, true, withCleanup('previous activation could not be stopped', cleanup))
    }
    const proof = await proveEmpty(gate, row.revision)
    if (proof.status !== 'ok') {
      return paused(gate, false, row.revision, null, true, withCleanup('runtime emptiness could not be proven without a lease', proof))
    }
    if (row.pending !== null || row.appliedRevision !== row.revision) {
      return paused(gate, false, row.revision, null, true, 'activation lease is missing for a changing permission record')
    }
    const value = openOf(row.value)
    if (value === null) return paused(gate, false, row.revision, null, true, 'stored permission value is invalid')
    if (!value) return paused(gate, false, row.revision, null, false, 'permission subject is archived')
    if (row.revision !== 1) {
      return paused(gate, false, row.revision, null, true, 'activation lease is missing for an existing permission history')
    }
    return await continueFrom(gate, row, false, false, null)
  } finally {
    gate.state.busy = false
  }
}

export function createPermissions(options: PermissionOptions) {
  const config = readOptions(options)
  const gate: Gate = { ...config, state: { open: null, issued: new WeakSet<Admission>(), busy: false } }
  const replace = (raw: ReplaceInput): Promise<RevocationResult> => replacePermission(gate, raw)
  const recover = (): Promise<RevocationResult> => recoverPermission(gate)
  const admitIn = (tx: PermissionReader): Admission | null => admitPermissionIn(gate, tx)
  const admit = (): Admission | null => admitPermission(gate, admitIn)
  const isCurrent = (candidate: Admission): boolean => isCurrentPermission(gate, candidate)
  return Object.freeze({ replace, revoke: replace, recover, admit, admitIn, isCurrent })
}
