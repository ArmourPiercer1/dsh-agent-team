import { randomUUID } from 'node:crypto'
import type { TeamState } from '@dsh-agent-team/domain'
import type { Binding, Repository } from '@dsh-agent-team/storage'
import { createMessages, MessageError } from '@dsh-agent-team/runtime/application/messages'
import type { MailboxProjection, MessageService } from '@dsh-agent-team/runtime/application/messages'
import { createWorkQueries } from '@dsh-agent-team/runtime/application/work-queries'
import type {
  ApprovalInterrupt,
  MailboxQuery,
  WaitOutcome,
  WaitRequest,
  WaitTimer,
  WakeSource,
  WorkOutcome,
  WorkQueries,
  WorkService,
} from '@dsh-agent-team/runtime/application/work-queries'
import { createWorkService } from '@dsh-agent-team/runtime/application/work'

export type ChannelClock = Readonly<{ now(): number }>
export type ChannelOptions = Readonly<{
  binding: Binding
  repository: Repository
  current: () => boolean
  changes: WakeSource
  approvals?: ApprovalInterrupt
  clock: ChannelClock
  generation?: number
}>
export type Channel = Readonly<{
  binding: Binding
  work: WorkService
  messages: MessageService
  queries: WorkQueries
  team(): TeamState | null
  result(work: string): WorkOutcome | null
  inbox(query?: MailboxQuery): MailboxProjection
  wait(request: WaitRequest): Promise<WaitOutcome>
  now(): number
  dispose(): void
}>

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function invalid(message: string): never {
  throw new TypeError(`invalid channel options: ${message}`)
}
function createTimer(): WaitTimer {
  return Object.freeze({
    after(milliseconds: number, run: () => void): () => void {
      if (typeof run !== 'function') throw new TypeError('invalid timer callback')
      const handle = setTimeout(run, milliseconds)
      let active = true
      return () => {
        if (!active) return
        active = false
        clearTimeout(handle)
      }
    },
  })
}

// The Home lock and the single opening per session establish exclusive
// ownership. Retire the previous claims and publish the new owner atomically.
// A stale sender cannot confirm a receipt after its recipient was reopened.
function openMailbox(repository: Repository, binding: Binding, current: () => boolean, generation?: number) {
  const marker = 'dsh.messages.v1:owner:' + binding.sessionId
  const subject = 'dsh.messages.v1:state:' + binding.team
  const owner = randomUUID()
  const options = { subject, binding, current, owner, generation }
  repository.transaction(tx => {
    const actual = tx.binding(binding.sessionId)
    if (
      !current() ||
      actual?.instanceId !== binding.instanceId ||
      actual.member !== binding.member ||
      actual.team !== binding.team ||
      actual.role !== binding.role
    )
      throw new Error('mailbox binding changed')
    const row = tx.get(marker)
    if (row) {
      const interruptedOwner = row.value.owner
      if (typeof interruptedOwner !== 'string' || row.pending || row.revision !== row.appliedRevision) {
        throw new Error('invalid mailbox activation')
      }
      createMessages({ transaction: run => run(tx) }, { ...options, interruptedOwner }).recoverUnknown()
      tx.change(row, { owner }, null)
    } else {
      tx.create(marker, { owner })
    }
  })
  return createMessages(
    {
      transaction: run =>
        repository.transaction(tx => {
          if (tx.get(marker)?.value.owner !== owner)
            throw new MessageError('BINDING_MISMATCH', 'mailbox activation ended')
          return run(tx)
        }),
    },
    options,
  )
}

export function createChannels(options: ChannelOptions): Channel {
  if (!isObject(options)) invalid('expected an object')
  const { binding, repository, current, changes, approvals, clock } = options
  if (!isObject(binding)) invalid('binding')
  if (typeof current !== 'function') invalid('current')
  if (!isObject(clock) || typeof clock.now !== 'function') invalid('clock')
  if (
    approvals !== undefined &&
    (!isObject(approvals) ||
      typeof approvals.pending !== 'function' ||
      typeof approvals.subscribe !== 'function')
  )
    invalid('approvals')
  if (binding.role === 'leader' && options.generation !== undefined) invalid('leader generation')
  const generation = binding.role === 'leader' ? undefined : (options.generation ?? 1)
  let disposed = false
  const disposal = new AbortController()
  const isCurrent = (): boolean => !disposed && current() === true
  const work = createWorkService(
    repository,
    binding,
    generation === undefined ? { current: isCurrent } : { current: isCurrent, generation },
  )
  const messages = openMailbox(repository, binding, isCurrent, generation)
  const approvalGate: ApprovalInterrupt | undefined =
    approvals === undefined
      ? undefined
      : Object.freeze({
          pending: (): boolean => {
            if (!isCurrent()) return false
            const pending = approvals.pending()
            if (pending !== true) return pending
            work.get()
            return true
          },
          subscribe: (wake: () => void): (() => void) => approvals.subscribe(wake),
        })
  const timer = createTimer()
  const queries =
    approvalGate === undefined
      ? createWorkQueries({
          work,
          messages,
          wakes: changes,
          timer,
        })
      : createWorkQueries({
          work,
          messages,
          approvals: approvalGate,
          wakes: changes,
          timer,
        })
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    disposal.abort()
  }
  const wait = (request: WaitRequest): Promise<WaitOutcome> => {
    if (!isObject(request)) return queries.wait(request)
    const extra = request.dispose
    const signal =
      extra === undefined || extra === disposal.signal
        ? disposal.signal
        : AbortSignal.any([disposal.signal, extra])
    return queries.wait({ ...request, dispose: signal })
  }
  return Object.freeze({
    binding,
    work,
    messages,
    queries,
    team: queries.team,
    result: queries.result,
    inbox: queries.inbox,
    wait,
    now: () => clock.now(),
    dispose,
  })
}
