import type {
  ApprovalQueries,
  Summary as ApprovalSummary,
} from '@dsh-agent-team/runtime/application/approval-queries'

export type ReviewSnapshot = Readonly<{
  complete: boolean
  pending: readonly ApprovalSummary[]
  resolved: readonly ApprovalSummary[]
  conflicts: readonly string[]
  pendingCount: number | null
  resolvedCount: number | null
  unavailable: number
}>
export type ReviewAggregate = Readonly<{
  read(): ReviewSnapshot
  detail(requester: string, id: string): ApprovalSummary | null
  subscribe(wake: () => void): () => void
}>
type Execution = ApprovalSummary['execution']
const STATUSES: readonly ApprovalSummary['status'][] = [
  'pending',
  'approved',
  'denied',
  'consumed',
  'expired',
  'revoked',
]
const EXECUTIONS: readonly Execution[] = [
  'unconsumed',
  'not-started',
  'preparing',
  'started',
  'unknown',
  'succeeded',
  'failed',
]
const MAX = Number.MAX_SAFE_INTEGER
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
type Group = 'pending' | 'resolved'
function text(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > max || value.trim() !== value)
    return null
  return value.includes('\0') || BAD.test(value) ? null : value
}
function nat(value: unknown, min: number): number | null {
  return typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value >= min &&
    value <= MAX &&
    !Object.is(value, -0)
    ? value
    : null
}
function oneOf<T extends string>(value: unknown, values: readonly T[]): T | null {
  for (const item of values) if (value === item) return item
  return null
}
function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  return descriptor !== undefined && descriptor.enumerable && 'value' in descriptor
    ? descriptor.value
    : undefined
}
function isQuery(value: unknown): value is ApprovalQueries {
  return (
    typeof value === 'object' &&
    value !== null &&
    'decisions' in value &&
    typeof value.decisions === 'function' &&
    'detail' in value &&
    typeof value.detail === 'function' &&
    'subscribe' in value &&
    typeof value.subscribe === 'function'
  )
}
function project(value: unknown): ApprovalSummary | null {
  const id = text(field(value, 'id'), 255),
    requester = text(field(value, 'requester'), 255)
  const revision = nat(field(value, 'revision'), 1),
    generation = nat(field(value, 'generation'), 1)
  const tool = text(field(value, 'tool'), 255),
    summary = text(field(value, 'summary'), 2000)
  const deadline = nat(field(value, 'deadline'), 0),
    status = oneOf(field(value, 'status'), STATUSES),
    execution = oneOf(field(value, 'execution'), EXECUTIONS)
  if (
    id === null ||
    requester === null ||
    revision === null ||
    generation === null ||
    tool === null ||
    summary === null ||
    deadline === null ||
    status === null ||
    execution === null
  )
    return null
  if (
    status === 'pending'
      ? execution !== 'unconsumed'
      : (execution !== 'unconsumed') !== (status === 'consumed')
  )
    return null
  return Object.freeze({ id, requester, revision, generation, tool, summary, deadline, status, execution })
}
function same(a: ApprovalSummary, b: ApprovalSummary): boolean {
  return (
    a.id === b.id &&
    a.requester === b.requester &&
    a.revision === b.revision &&
    a.generation === b.generation &&
    a.tool === b.tool &&
    a.summary === b.summary &&
    a.deadline === b.deadline &&
    a.status === b.status &&
    a.execution === b.execution
  )
}
function accept(
  items: Map<string, ApprovalSummary>,
  conflicts: Set<string>,
  raw: unknown,
  group: Group,
): boolean {
  const item = project(raw)
  if (item === null || (item.status === 'pending') !== (group === 'pending')) return false
  const prior = items.get(item.id)
  if (prior === undefined) {
    if (!conflicts.has(item.id)) items.set(item.id, item)
    return true
  }
  if (!same(prior, item)) {
    conflicts.add(item.id)
    items.delete(item.id)
  }
  return true
}
const byId = (a: Pick<ApprovalSummary, 'id'>, b: Pick<ApprovalSummary, 'id'>): number =>
  a.id < b.id ? -1 : a.id > b.id ? 1 : 0
export function createReviewSummary(
  queries: readonly ApprovalQueries[],
  history: readonly ApprovalSummary[] = [],
): ReviewAggregate {
  if (!Array.isArray(queries)) throw new TypeError('approval queries must be an array')
  const sources: readonly unknown[] = Array.from(queries)
  const read = (): ReviewSnapshot => {
    const items = new Map<string, ApprovalSummary>(),
      conflicts = new Set<string>()
    let unavailable = 0
    for (const item of history) if (!accept(items, conflicts, item, 'resolved')) unavailable++
    for (const source of sources) {
      if (!isQuery(source)) {
        unavailable++
        continue
      }
      let bad = false
      try {
        const raw: unknown = source.decisions()
        const pending = field(raw, 'pending'),
          resolved = field(raw, 'resolved')
        if (!Array.isArray(pending) || !Array.isArray(resolved)) {
          unavailable++
          continue
        }
        for (const value of pending) if (!accept(items, conflicts, value, 'pending')) bad = true
        for (const value of resolved) if (!accept(items, conflicts, value, 'resolved')) bad = true
      } catch {
        bad = true
      }
      if (bad) unavailable++
    }
    const all = [...items.values()],
      pending = all.filter(item => item.status === 'pending').sort(byId)
    const resolved = all.filter(item => item.status !== 'pending').sort(byId),
      sorted = [...conflicts].sort()
    const complete = unavailable === 0 && conflicts.size === 0
    return Object.freeze({
      complete,
      pending: Object.freeze(pending),
      resolved: Object.freeze(resolved),
      conflicts: Object.freeze(sorted),
      pendingCount: complete ? pending.length : null,
      resolvedCount: complete ? resolved.length : null,
      unavailable,
    })
  }
  const detail = (requester: string, rawId: string): ApprovalSummary | null => {
    const who = text(requester, 255),
      id = text(rawId, 255)
    if (who === null || id === null) return null
    let found: ApprovalSummary | null = null
    for (const source of sources) {
      if (!isQuery(source)) return null
      try {
        const raw: unknown = source.detail(id)
        if (raw === null) continue
        const item = project(raw)
        if (item === null || item.id !== id) return null
        if (item.requester === who) {
          if (found !== null && !same(found, item)) return null
          found = item
        }
      } catch {
        return null
      }
    }
    return found
  }
  const subscribe = (wake: () => void): (() => void) => {
    if (typeof wake !== 'function') throw new TypeError('approval wake must be a function')
    const cleanups: Array<() => void> = []
    let active = true
    const stop = (): void => {
      if (!active) return
      active = false
      for (const off of cleanups) {
        try {
          off()
        } catch {}
      }
      cleanups.length = 0
    }
    for (const source of sources) {
      if (!active) break
      if (!isQuery(source)) continue
      try {
        const off: unknown = source.subscribe(() => {
          if (active) wake()
        })
        if (typeof off === 'function') {
          if (active)
            cleanups.push(() => {
              off()
            })
          else off()
        }
      } catch {}
    }
    return stop
  }
  return Object.freeze({ read, detail, subscribe })
}
