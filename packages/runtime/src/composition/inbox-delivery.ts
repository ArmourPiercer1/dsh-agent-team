import { randomUUID } from 'node:crypto'
import type { Agent } from '@dsh-agent-team/dsh-adapter'
import type { ClaimReceipt, Message, MessageOutcomeStatus, MessageService } from '@dsh-agent-team/runtime/application/messages'
import { isRecord } from './config.ts'
import type { Signals } from './signals.ts'
import type { Post } from './turn.ts'

export type InboxWaitReason = 'message' | 'timeout' | 'aborted' | 'closed' | 'unauthorized'

export type InboxWaitRequest = Readonly<{
  timeoutMs: number
  abort?: AbortSignal
  close?: AbortSignal
}>

export type InboxWaitOutcome = Readonly<{
  reason: InboxWaitReason
  messages: readonly Message[]
}>

export type InboxDelivery = Readonly<{
  start(): void
  kick(): void
  stop(): void
  wait(request: InboxWaitRequest): Promise<InboxWaitOutcome>
}>

type DeliveryOptions = Readonly<{
  agent: Agent
  messages: Pick<MessageService, 'query' | 'claim' | 'recordOutcomes' | 'release'>
  signals: Pick<Signals, 'subscribe' | 'timer'>
  post: Post
  ready(): boolean
}>

type Waiter = {
  resolve(outcome: InboxWaitOutcome): void
  settled: boolean
  stops: (() => void)[]
}

const MAX_TIMEOUT = 2_147_483_647
const CLAIM_LIMIT = 100
const ZERO_MESSAGES: readonly Message[] = Object.freeze([])

function signalOf(value: unknown): AbortSignal | undefined {
  if (value === undefined) return undefined
  if (
    typeof value !== 'object' || value === null ||
    typeof Reflect.get(value, 'aborted') !== 'boolean' ||
    typeof Reflect.get(value, 'addEventListener') !== 'function' ||
    typeof Reflect.get(value, 'removeEventListener') !== 'function'
  ) throw new TypeError('invalid abort signal')
  return value as AbortSignal
}

function unauthorized(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false
  let code: unknown
  try { code = Reflect.get(error, 'code') } catch { return false }
  return code === 'BINDING_MISMATCH' || code === 'FORBIDDEN' || code === 'TEAM_MISMATCH'
}

function statusOf(agent: Agent): 'idle' | 'running' | undefined {
  return agent.status === 'idle' || agent.status === 'running' ? agent.status : undefined
}

function render(messages: readonly Message[]): string {
  return JSON.stringify(messages.map(({ id, sequence, sender, recipient, body }) => ({
    id, sequence, sender, recipient, body,
  })))
}

/**
 * Own one active Team session's inbound message delivery.
 *
 * Pending mailbox messages stay durable and untouched while the agent is in a
 * running turn. At the next available point they are claimed and consumed in
 * arrival order: a waiting `wait_agent` receives the batch as its result, or an
 * idle agent receives one ordered host user message. Delivered items remain in
 * the mailbox history but can no longer be claimed or delivered again.
 */
export function createInboxDelivery(options: DeliveryOptions): InboxDelivery {
  const { agent, messages, signals, post, ready } = options
  const waiters: Waiter[] = []
  const subscriptions: (() => void)[] = []
  let started = false, stopped = false, pumping = false, scheduled = false, idleArmed = false, idleSent = false

  function settle(waiter: Waiter, reason: InboxWaitReason, batch: readonly Message[] = ZERO_MESSAGES): void {
    if (waiter.settled) return
    waiter.settled = true
    while (waiter.stops.length > 0) {
      const stop = waiter.stops.pop()
      if (stop !== undefined) try { stop() } catch {}
    }
    const index = waiters.indexOf(waiter)
    if (index >= 0) waiters.splice(index, 1)
    waiter.resolve(Object.freeze({ reason, messages: Object.freeze([...batch]) }))
  }

  function hasQueued(): boolean {
    const view = messages.query({ afterSequence: Number.MAX_SAFE_INTEGER, limit: 1 })
    return view.counts.queued > 0
  }

  function claimBatch(): ClaimReceipt | undefined {
    if (!hasQueued()) return undefined
    const claim = messages.claim({ claimId: `team-inbox:${randomUUID()}`, limit: CLAIM_LIMIT })
    return claim.messages.length === 0 ? undefined : claim
  }

  function record(claim: ClaimReceipt, status: MessageOutcomeStatus, detail?: string): readonly Message[] {
    return messages.recordOutcomes(claim.messages.map(message => ({
      id: message.id,
      status,
      claimId: claim.claimId,
      fence: claim.fence,
      ...(detail === undefined ? {} : { detail }),
    })))
  }

  function armIdle(): void {
    if (idleArmed || stopped) return
    const whenIdle = agent.whenIdle
    if (typeof whenIdle !== 'function') return
    idleArmed = true
    let idle: Promise<void>
    try { idle = whenIdle.call(agent) } catch { idleArmed = false; return }
    Promise.resolve(idle).then(
      () => { idleArmed = false; schedule() },
      () => { idleArmed = false },
    )
  }

  function inject(claim: ClaimReceipt): void {
    let sent: 'submitted' | 'offline' | 'unknown'
    try {
      sent = post(agent, render(claim.messages), () => ready())
    } catch {
      sent = 'unknown'
    }
    try {
      if (sent === 'submitted') {
        record(claim, 'delivered')
        idleSent = true
      } else if (sent === 'offline') {
        messages.release({ claimId: claim.claimId, fence: claim.fence })
      } else {
        record(claim, 'unknown', 'host-unconfirmed')
      }
    } catch {}
  }

  function pump(): void {
    if (stopped || !started || pumping) return
    pumping = true
    let served = false
    try {
      while (waiters.length > 0 && ready()) {
        const claim = claimBatch()
        if (claim === undefined) break
        const waiter = waiters[0]
        if (waiter === undefined) break
        const delivered = record(claim, 'delivered')
        settle(waiter, 'message', delivered)
        served = true
      }
      if (waiters.length > 0) {
        if (ready() && hasQueued()) armIdle()
        return
      }
      if (served) {
        if (ready() && statusOf(agent) === 'running' && hasQueued()) armIdle()
        return
      }
      if (!ready()) return
      const status = statusOf(agent)
      if (idleSent) {
        if (status === 'running') idleSent = false
        else return
      }
      if (status === 'idle') {
        const claim = claimBatch()
        if (claim !== undefined) inject(claim)
        return
      }
      if (status === 'running' && hasQueued()) armIdle()
    } catch (error) {
      if (unauthorized(error)) {
        for (const waiter of [...waiters]) settle(waiter, 'unauthorized')
      }
    } finally {
      pumping = false
    }
  }

  function schedule(): void {
    if (stopped || !started || scheduled) return
    scheduled = true
    queueMicrotask(() => {
      scheduled = false
      pump()
    })
  }

  function start(): void {
    if (started || stopped) return
    started = true
    try {
      const stop = signals.subscribe(schedule)
      if (typeof stop === 'function') subscriptions.push(stop)
    } catch {}
    try {
      const stop = agent.ctx.on('agent/status', () => {
        // A turn starting or ending means the previous idle injection has
        // been handed to the host; the next state check may inject again.
        idleSent = false
        schedule()
      })
      if (typeof stop === 'function') subscriptions.push(stop)
    } catch {}
    schedule()
  }

  function stop(): void {
    if (stopped) return
    stopped = true
    for (const waiter of [...waiters]) settle(waiter, 'closed')
    while (subscriptions.length > 0) {
      const stopSubscription = subscriptions.pop()
      if (stopSubscription !== undefined) try { stopSubscription() } catch {}
    }
  }

  function wait(request: InboxWaitRequest): Promise<InboxWaitOutcome> {
    if (!isRecord(request)) throw new TypeError('invalid inbox wait request')
    const timeoutMs = request.timeoutMs
    if (typeof timeoutMs !== 'number' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > MAX_TIMEOUT) {
      throw new TypeError('invalid inbox wait interval')
    }
    const abort = signalOf(request.abort)
    const close = signalOf(request.close)
    if (stopped) return Promise.resolve(Object.freeze({ reason: 'closed', messages: ZERO_MESSAGES }))
    return new Promise<InboxWaitOutcome>(resolve => {
      const waiter: Waiter = { resolve, settled: false, stops: [] }
      waiters.push(waiter)
      const bind = (signal: AbortSignal | undefined, reason: InboxWaitReason): boolean => {
        if (signal === undefined) return false
        if (signal.aborted) {
          settle(waiter, reason)
          return true
        }
        const listener = (): void => settle(waiter, reason)
        signal.addEventListener('abort', listener, { once: true })
        waiter.stops.push(() => signal.removeEventListener('abort', listener))
        return false
      }
      if (bind(abort, 'aborted') || bind(close, 'closed')) return
      const cancel = signals.timer.after(timeoutMs, () => settle(waiter, 'timeout'))
      if (waiter.settled) {
        try { cancel() } catch {}
        return
      }
      waiter.stops.push(cancel)
      schedule()
    })
  }

  return Object.freeze({ start, kick: schedule, stop, wait })
}
