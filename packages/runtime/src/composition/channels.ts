import type { TeamState } from '@dsh-agent-team/domain'
import type { Binding, Repository } from '@dsh-agent-team/storage'
import { createMessages } from '@dsh-agent-team/runtime/application/messages'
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

export function createChannels(options: ChannelOptions): Channel {
  if (!isObject(options)) invalid('expected an object')
  const { binding, repository, current, changes, approvals, clock } = options
  if (!isObject(binding)) invalid('binding')
  if (typeof current !== 'function') invalid('current')
  if (!isObject(clock) || typeof clock.now !== 'function') invalid('clock')
  if (approvals !== undefined && (!isObject(approvals) || typeof approvals.pending !== 'function' || typeof approvals.subscribe !== 'function')) invalid('approvals')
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
  const subject = `dsh.messages.v1:state:${binding.team}`
  const messages = createMessages(repository, generation === undefined ? {
    subject, binding, owner: binding.sessionId, current: isCurrent,
  } : {
    subject, binding, owner: binding.sessionId, current: isCurrent, generation,
  })
  const approvalGate: ApprovalInterrupt | undefined = approvals === undefined ? undefined : Object.freeze({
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
  const queries = approvalGate === undefined ? createWorkQueries({
    work, messages, wakes: changes, timer,
  }) : createWorkQueries({
    work, messages, approvals: approvalGate, wakes: changes, timer,
  })
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    disposal.abort()
  }
  const wait = (request: WaitRequest): Promise<WaitOutcome> => {
    if (!isObject(request)) return queries.wait(request)
    const extra = request.dispose
    const signal = extra === undefined || extra === disposal.signal ? disposal.signal : AbortSignal.any([disposal.signal, extra])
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
