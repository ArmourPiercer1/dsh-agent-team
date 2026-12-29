import { decodeAdmission, decodeApproval, decodeLink, sameLink } from './approval.ts'
import type {
  Admission,
  AdmissionGate,
  ApprovalRow,
  ApprovalStatus,
  ApprovalView,
  Data,
  Link,
} from './approval.ts'
import { recordedExecution } from './execution-result.ts'
import type { ExecutionTransaction, RecordedExecution } from './execution-result.ts'

type Item = ApprovalView
type Execution = 'unconsumed' | RecordedExecution
export type Summary = Readonly<{
  id: string
  requester: string
  revision: number
  generation: number
  tool: string
  summary: string
  deadline: number
  status: ApprovalStatus
  execution: Execution
}>

type Tx = Pick<ExecutionTransaction, 'get' | 'binding' | 'approval' | 'invocation' | 'events'> &
  Readonly<{
    approvals(subject: string): readonly ApprovalRow[]
  }>
type Repository = Readonly<{ transaction<T>(operation: (tx: Tx) => T): T }>
export type ApprovalInterrupt = Readonly<{ pending(): boolean; subscribe(wake: () => void): () => void }>
export type ApprovalQueries = ApprovalInterrupt &
  Readonly<{
    list(): readonly Summary[]
    detail(id: string): Summary | null
    decisions(): Readonly<{ pending: readonly Summary[]; resolved: readonly Summary[] }>
  }>

export type ApprovalQueryOptions = Readonly<{
  repository: Repository
  team: string
  subject: string
  actor: Link
  current?: () => boolean
  authorize: (actor: Link, requester: string) => boolean
  admission: AdmissionGate
  clock: Readonly<{ now(): number }>
  changes: Readonly<{ subscribe(wake: () => void): () => void }>
}>

const MAX = Number.MAX_SAFE_INTEGER,
  MAX_TIMER = 2_147_483_647

const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
const SUBJECT_KEYS = ['subject', 'revision', 'appliedRevision', 'value', 'pending'] as const

class Corrupt extends Error {}
function corrupt(): never {
  throw new Corrupt('corrupt approval query data')
}
type Code = 'BINDING_MISMATCH' | 'FORBIDDEN'
function reject(code: Code, message: string): never {
  throw Object.assign(new Error(message), { code })
}
function own(value: unknown, key: string): unknown {
  const descriptor =
    typeof value === 'object' && value !== null ? Object.getOwnPropertyDescriptor(value, key) : undefined
  if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) corrupt()
  return descriptor.value
}
function record(value: unknown): Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) corrupt()
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) corrupt()
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') corrupt()
    own(value, key)
  }
  return value as Data
}
function fields(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> {
  const item = record(value)
  if (Reflect.ownKeys(item).length !== keys.length) corrupt()
  const out: Record<string, unknown> = Object.create(null)
  for (const key of keys) out[key] = own(item, key)
  return out
}
function token(value: unknown, max = 255): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    value.length > max ||
    value.trim() !== value ||
    value.includes('\0') ||
    BAD.test(value)
  )
    corrupt()
  return value
}
function uint(value: unknown, min = 0): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < min ||
    value > MAX ||
    Object.is(value, -0)
  )
    corrupt()
  return value
}
function approvalSubject(value: unknown): string {
  return token(own(record(value), 'subject'))
}
type SubjectInfo = Readonly<{
  subject: string
  revision: number
  appliedRevision: number
  pending: boolean
  open: boolean
}>
type Live = Readonly<{ info: SubjectInfo | null; admission: Admission | null }>
type ViewContext = Readonly<{ admitted: Admission | null }>
function subjectInfo(value: unknown): SubjectInfo {
  const f = fields(value, SUBJECT_KEYS),
    subject = token(f.subject),
    revision = uint(f.revision, 1),
    appliedRevision = uint(f.appliedRevision, 1)
  const row = record(f.value),
    openDesc = Object.getOwnPropertyDescriptor(row, 'open')
  if (f.pending !== null) record(f.pending)
  const open = openDesc !== undefined && 'value' in openDesc && openDesc.value === true
  return Object.freeze({ subject, revision, appliedRevision, pending: f.pending !== null, open })
}

function summaryOf(item: Item, execution: Execution): Summary {
  const p = item.payload
  return Object.freeze({
    id: item.id,
    requester: p.requester,
    revision: item.revision,
    generation: p.generation,
    tool: p.action.name,
    summary: p.summary,
    deadline: p.deadline,
    status: item.status,
    execution,
  })
}
const describe = (tx: Tx, item: Item): Summary => {
  if (item.status === 'consumed') return summaryOf(item, recordedExecution(tx, item))
  if (tx.invocation(item.payload.callId) !== null) corrupt()
  return summaryOf(item, 'unconsumed')
}

// A read-only view of the authenticated owner's ledger. It never grants
// admission or makes a dormant request actionable.
export function recordedDecisions(tx: Tx, subject: string, leader: Link, requester: Link, now: number) {
  if (
    leader.role !== 'leader' ||
    requester.team !== leader.team ||
    requester.instanceId !== leader.instanceId ||
    !sameLink(leader, decodeLink(tx.binding(leader.sessionId))) ||
    !sameLink(requester, decodeLink(tx.binding(requester.sessionId)))
  )
    corrupt()
  const resolved: Summary[] = []
  const seen = new Set<string>()
  let unverified = false
  for (const row of tx.approvals(subject)) {
    if (approvalSubject(row) !== subject) corrupt()
    const item = decodeApproval(row)
    if (
      !sameLink(item.payload.actor, requester) ||
      item.payload.requester !== requester.member ||
      seen.has(item.id)
    )
      corrupt()
    seen.add(item.id)
    if (item.status === 'pending' && item.payload.deadline > now) unverified = true
    if (
      item.status === 'denied' ||
      item.status === 'approved' ||
      item.status === 'consumed' ||
      item.status === 'expired'
    ) {
      resolved.push(describe(tx, item))
    }
  }
  return { resolved, unverified }
}

export function createApprovalQueries(options: ApprovalQueryOptions): ApprovalQueries {
  let team: string, subject: string, actor: Link
  try {
    if (
      typeof options !== 'object' ||
      options === null ||
      typeof options.repository?.transaction !== 'function' ||
      (options.current !== undefined && typeof options.current !== 'function') ||
      typeof options.authorize !== 'function' ||
      typeof options.admission?.admitIn !== 'function' ||
      typeof options.clock?.now !== 'function' ||
      typeof options.changes?.subscribe !== 'function'
    )
      throw new Error()
    team = token(options.team)
    subject = token(options.subject)
    actor = decodeLink(options.actor)
    if (actor.team !== team || subject === actor.sessionId) throw new Error()
  } catch {
    throw new Error('invalid approval query configuration')
  }
  const config = options
  const isCurrent = config.current
  const currentTime = (): number => uint(config.clock.now())
  const parse = <T>(read: () => T): T | null => {
    try {
      return read()
    } catch {
      return null
    }
  }
  const admit = (tx: Tx): Admission | null => {
    const admission = parse(() => {
      const raw: unknown = config.admission.admitIn(tx)
      return raw === null ? null : decodeAdmission(raw)
    })
    if (
      admission === null ||
      admission.subject !== subject ||
      admission.team !== team ||
      admission.actor.team !== team ||
      subject === admission.actor.sessionId
    )
      return null
    const bound: unknown = tx.binding(admission.actor.sessionId)
    if (bound === null) return null
    return sameLink(decodeLink(bound), admission.actor) ? admission : null
  }
  const context = (tx: Tx, soft: boolean): ViewContext | null => {
    const admitted = admit(tx)
    const active = isCurrent === undefined || isCurrent() === true
    const raw: unknown = tx.binding(actor.sessionId),
      stored = raw === null ? null : decodeLink(raw)
    if (active && stored !== null && sameLink(stored, actor)) return Object.freeze({ admitted })
    if (soft) return null
    return reject(active ? 'BINDING_MISMATCH' : 'FORBIDDEN', 'approval query context is stale')
  }
  const required = (tx: Tx): ViewContext =>
    context(tx, false) ?? reject('FORBIDDEN', 'approval query context is stale')
  const access = (item: Item, admission: Admission | null): boolean =>
    admission !== null &&
    item.payload.actor.team === team &&
    sameLink(item.payload.actor, admission.actor) &&
    config.authorize(actor, item.payload.requester) === true
  const loadSubject = (tx: Tx): SubjectInfo | null => {
    const raw: unknown = tx.get(subject)
    if (raw === null) return null
    const info = subjectInfo(raw)
    if (info.subject !== subject) corrupt()
    return info
  }
  const readAdmission = (info: SubjectInfo, admitted: Admission | null): Admission | null => {
    if (admitted === null || !info.open || info.pending || info.appliedRevision !== info.revision) return null
    return admitted.revision === info.revision ? admitted : null
  }
  const loadLive = (tx: Tx, admitted: Admission | null): Live => {
    const info = loadSubject(tx)
    return { info, admission: info === null ? null : readAdmission(info, admitted) }
  }
  const live = (item: Item, state: Live | undefined, at: number): boolean => {
    if (state === undefined) return false
    const { info, admission } = state
    if (info === null || admission === null) return false
    return (
      item.status === 'pending' &&
      at < item.payload.deadline &&
      info.open &&
      !info.pending &&
      info.appliedRevision === info.revision &&
      info.revision === item.revision &&
      admission.revision === info.revision &&
      admission.generation === item.payload.generation &&
      sameLink(admission.actor, item.payload.actor)
    )
  }
  const visit = (
    tx: Tx,
    admitted: Admission | null,
    accept: (item: Item) => void,
    resolved?: (item: Item) => void,
  ): void => {
    const values = tx.approvals(subject) as unknown
    if (!Array.isArray(values)) corrupt()
    const seen = new Set<string>()
    let state: Live | undefined = undefined,
      at: number | null = null
    for (const raw of values as readonly unknown[]) {
      if (approvalSubject(raw) !== subject) continue
      const item = decodeApproval(raw)
      if (seen.has(item.id)) corrupt()
      seen.add(item.id)
      if (!access(item, admitted)) continue
      if (item.status !== 'pending') {
        if (
          item.status === 'approved' ||
          item.status === 'consumed' ||
          item.status === 'denied' ||
          item.status === 'expired'
        )
          resolved?.(item)
        continue
      }
      if (state === undefined) state = loadLive(tx, admitted)
      if (at === null) at = currentTime()
      if (!live(item, state, at)) continue
      if (tx.invocation(item.payload.callId) !== null) corrupt()
      accept(item)
    }
  }
  const pending = (): boolean =>
    config.repository.transaction(tx => {
      const view = required(tx)
      let found = false
      visit(tx, view.admitted, () => {
        found = true
      })
      return found
    })
  const list = (): readonly Summary[] =>
    config.repository.transaction(tx => {
      const view = required(tx)
      const result: Summary[] = []
      visit(tx, view.admitted, item => {
        result.push(summaryOf(item, 'unconsumed'))
      })
      return Object.freeze(result)
    })
  // Both groups come from one snapshot. Authorization and execution are
  // separate facts. Expiry and withdrawal are not decisions by a reviewer.
  const decisions = () =>
    config.repository.transaction(tx => {
      const view = required(tx)
      const pending: Summary[] = [],
        resolved: Summary[] = []
      visit(
        tx,
        view.admitted,
        item => pending.push(summaryOf(item, 'unconsumed')),
        item => resolved.push(describe(tx, item)),
      )
      return Object.freeze({ pending: Object.freeze(pending), resolved: Object.freeze(resolved) })
    })

  const detail = (rawId: string): Summary | null => {
    let id = ''
    try {
      id = token(rawId)
    } catch {
      return null
    }
    return config.repository.transaction(tx => {
      const view = context(tx, true)
      if (view === null) return null
      const raw: unknown = tx.approval(id)
      if (raw === null || approvalSubject(raw) !== subject) return null
      const item = decodeApproval(raw)
      if (item.id !== id) corrupt()
      if (!access(item, view.admitted)) return null
      if (item.status === 'pending' && !live(item, loadLive(tx, view.admitted), currentTime())) return null
      return describe(tx, item)
    })
  }
  const nextDeadline = (): number | null =>
    config.repository.transaction(tx => {
      const view = required(tx)
      let earliest: number | null = null
      visit(tx, view.admitted, item => {
        if (earliest === null || item.payload.deadline < earliest) earliest = item.payload.deadline
      })
      return earliest
    })
  const subscribe = (wake: () => void) => {
    config.repository.transaction(tx => {
      required(tx)
    })
    return watchApprovals(config.changes, nextDeadline, currentTime, wake)
  }
  return Object.freeze({ pending, subscribe, list, detail, decisions })
}

// A pending request may expire without another write. This timer only wakes
// observers. Neither an observer nor its timeout may finalize the approval.
function watchApprovals(
  changes: ApprovalQueryOptions['changes'],
  nextDeadline: () => number | null,
  now: () => number,
  wake: () => void,
): () => void {
  if (typeof wake !== 'function') throw new TypeError('approval wake must be a function')
  let active = true
  let timer: ReturnType<typeof setTimeout> | undefined
  let detach: (() => void) | undefined

  function stop(): void {
    if (!active) return
    active = false
    clearTimeout(timer)
    detach?.()
  }

  function schedule(): void {
    clearTimeout(timer)
    if (!active) return
    const deadline = nextDeadline()
    if (deadline === null) return
    timer = setTimeout(notify, Math.min(Math.max(deadline - now(), 0), MAX_TIMER))
  }

  function notify(): void {
    if (!active) return
    try {
      wake()
      schedule()
    } catch {
      // A closed repository or stale observer cannot keep a live timer.
      stop()
    }
  }

  try {
    const off = changes.subscribe(notify)
    if (typeof off !== 'function') throw new TypeError('approval subscription must return cleanup')
    if (!active) {
      off()
      return stop
    }
    detach = off
    schedule()
  } catch (error) {
    stop()
    throw error
  }
  return stop
}
