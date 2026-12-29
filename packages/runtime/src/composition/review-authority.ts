import { randomUUID } from 'node:crypto'
import { createApprovals, decodeLink, sameLink } from '@dsh-agent-team/runtime/application/approval'
import type {
  ApprovalRequest,
  ApprovalView,
  Caller,
  CallerAction,
  ConsumeCallback,
  ConsumeInput,
  ConsumeResult,
  Link,
  Preflight,
} from '@dsh-agent-team/runtime/application/approval'
import { createApprovalQueries } from '@dsh-agent-team/runtime/application/approval-queries'
import type {
  ApprovalInterrupt,
  ApprovalQueries,
  ApprovalQueryOptions,
  Summary,
} from '@dsh-agent-team/runtime/application/approval-queries'

type ApprovalDependencies = Parameters<typeof createApprovals>[0]
type QueryOptions = Parameters<typeof createApprovalQueries>[0]

export type ReviewAction = CallerAction | 'list' | 'detail' | 'wait'
export type ReviewDecision = 'approve' | 'deny' | 'withdraw' | 'expire' | 'revoke'
export type ReviewGate = Readonly<{ admitIn: ApprovalDependencies['admission']['admitIn'] }>
export type ReviewAuthorityOptions = Readonly<{
  subject: string
  requester: Link
  officer?: Link
  gate: ReviewGate
  repository: ApprovalDependencies['repository'] & QueryOptions['repository']
  ttlMs: number
  clock: Readonly<{ now(): number }>
  changes: QueryOptions['changes']
  preflight: Preflight
  consume: ConsumeCallback
  resolve(auth: unknown, action: ReviewAction): Caller | null
  authorize(caller: Caller, action: ReviewAction, requester: string): boolean
}>
export type ReviewAuthority = Readonly<{
  request(auth: unknown, request: ApprovalRequest): ApprovalView | null
  consume(auth: unknown, request: ConsumeInput): ConsumeResult
  decide(auth: unknown, decision: ReviewDecision, id: string, expectedRevision: number): ApprovalView | null
  list(auth: unknown): readonly Summary[] | null
  detail(auth: unknown, id: string): Summary | null
  wait(auth: unknown): ApprovalInterrupt | null
}>

function configuration(options: ReviewAuthorityOptions): ReviewAuthorityOptions {
  try {
    if (typeof options !== 'object' || options === null || Array.isArray(options)) throw new Error()
    const requester = decodeLink(options.requester)
    const officer = options.officer ? decodeLink(options.officer) : undefined
    if (
      officer &&
      (officer.role !== 'member' ||
        officer.member === requester.member ||
        officer.team !== requester.team ||
        officer.instanceId !== requester.instanceId)
    )
      throw new Error()
    if (
      typeof options.subject !== 'string' ||
      options.subject.length === 0 ||
      options.subject === requester.sessionId ||
      typeof options.resolve !== 'function' ||
      typeof options.authorize !== 'function' ||
      typeof options.changes?.subscribe !== 'function'
    )
      throw new Error()
    return Object.freeze({
      subject: options.subject,
      requester,
      ...(officer ? { officer } : {}),
      gate: options.gate,
      repository: options.repository,
      ttlMs: options.ttlMs,
      clock: options.clock,
      changes: options.changes,
      preflight: options.preflight,
      consume: options.consume,
      resolve: options.resolve,
      authorize: options.authorize,
    })
  } catch {
    throw new TypeError('invalid review authority configuration')
  }
}
const CALLER_KEYS = ['id', 'sessionId', 'instanceId', 'role', 'team', 'member'] as const
function readCaller(value: unknown): Caller | null {
  try {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    const proto: unknown = Object.getPrototypeOf(value)
    if (proto !== Object.prototype && proto !== null) return null
    const keys = Reflect.ownKeys(value)
    if (keys.length !== CALLER_KEYS.length || !CALLER_KEYS.every(key => keys.includes(key))) return null
    const picked: Record<string, unknown> = Object.create(null)
    for (const key of CALLER_KEYS) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) return null
      picked[key] = descriptor.value
    }
    const { id, ...linkValue } = picked
    const link = decodeLink(linkValue)
    if (typeof id !== 'string' || id !== link.member) return null
    return Object.freeze({ id, ...link })
  } catch {
    return null
  }
}
function verified(config: ReviewAuthorityOptions, auth: unknown, action: ReviewAction): Caller | null {
  try {
    return readCaller(config.resolve(auth, action))
  } catch {
    return null
  }
}
const DECISIONS = new Set<ReviewAction>(['approve', 'deny', 'expire', 'revoke'])
function allowed(
  config: ReviewAuthorityOptions,
  caller: Caller,
  action: ReviewAction,
  requester: string,
): boolean {
  if (caller.team !== config.requester.team) return false
  const own = sameLink(caller, config.requester) && caller.id === requester
  if (action === 'request' || action === 'consume' || action === 'withdraw') {
    if (!own) return false
  } else if (action === 'wait' || DECISIONS.has(action)) {
    if (
      caller.role !== 'leader' &&
      !((action === 'approve' || action === 'deny') && config.officer && sameLink(caller, config.officer)) &&
      !(action === 'expire' && own)
    )
      return false
  } else if (caller.role !== 'leader' && !own) return false
  try {
    return config.authorize(caller, action, requester) === true
  } catch {
    return false
  }
}
function queryFor(config: ReviewAuthorityOptions, caller: Caller, action: ReviewAction): ApprovalQueries {
  const options: ApprovalQueryOptions = {
    repository: config.repository,
    team: config.requester.team,
    subject: config.subject,
    actor: config.requester,
    admission: config.gate,
    clock: config.clock,
    changes: config.changes,
    authorize: (_, requester) => allowed(config, caller, action, requester),
  }
  return createApprovalQueries(options)
}
function refused(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  const code = (error as { code?: unknown }).code
  return code === 'BINDING_MISMATCH' || code === 'FORBIDDEN'
}
export function createReviewAuthority(options: ReviewAuthorityOptions): ReviewAuthority {
  const config = configuration(options)
  const requester = config.requester
  const approvals = createApprovals({
    repository: config.repository,
    subject: config.subject,
    team: requester.team,
    ttlMs: config.ttlMs,
    resolve: (action, auth) => verified(config, auth, action),
    authorize: (caller, action, target) => allowed(config, caller, action, target),
    admission: config.gate,
    preflight: config.preflight,
    consume: config.consume,
    clock: config.clock,
    ids: Object.freeze({ next: (kind: 'approval' | 'call') => `${kind}_${randomUUID()}` }),
  })
  const query = (
    auth: unknown,
    action: ReviewAction,
  ): { caller: Caller; queries: ApprovalQueries } | null => {
    const caller = verified(config, auth, action)
    return caller !== null && allowed(config, caller, action, requester.member)
      ? { caller, queries: queryFor(config, caller, action) }
      : null
  }
  const authority: ReviewAuthority = {
    request: (auth, request) => approvals.request(auth, request),
    consume: (auth, request) => approvals.consume(auth, request),
    decide(auth, decision, id, expectedRevision) {
      switch (decision) {
        case 'approve':
          return approvals.approve(auth, id, expectedRevision)
        case 'deny':
          return approvals.deny(auth, id, expectedRevision)
        case 'withdraw':
          return approvals.withdraw(auth, id, expectedRevision)
        case 'expire':
          return approvals.expire(auth, id, expectedRevision)
        case 'revoke':
          return approvals.revoke(auth, id, expectedRevision)
        default:
          return null
      }
    },
    list(auth) {
      const context = query(auth, 'list')
      if (context === null) return null
      try {
        return context.queries.list()
      } catch (error) {
        if (refused(error)) return null
        throw error
      }
    },
    detail(auth, id) {
      const context = query(auth, 'detail')
      return context === null ? null : context.queries.detail(id)
    },
    wait(auth) {
      const context = query(auth, 'wait')
      if (context === null) return null
      try {
        context.queries.pending()
      } catch (error) {
        if (refused(error)) return null
        throw error
      }
      const recheck = (): Caller | null => {
        const next = verified(config, auth, 'wait')
        return next !== null &&
          sameLink(next, context.caller) &&
          allowed(config, next, 'wait', requester.member)
          ? next
          : null
      }
      const unauthorized = (): never => {
        throw Object.assign(new Error('review wait is not authorized'), { code: 'FORBIDDEN' })
      }
      return Object.freeze({
        pending() {
          const next = recheck()
          if (next === null) return unauthorized()
          return queryFor(config, next, 'wait').pending()
        },
        subscribe(wake: () => void) {
          const next = recheck()
          if (next === null) return unauthorized()
          return queryFor(config, next, 'wait').subscribe(wake)
        },
      })
    },
  }
  return Object.freeze(authority)
}
