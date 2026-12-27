import { randomUUID } from 'node:crypto'
import type { Agent, AgentInputMessage } from '@dsh-agent-team/dsh-adapter'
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

export type HostInboxMessage = Readonly<{
  origin: 'host'
  id: string
  sender: string
  recipient: string
  body: string
  status: 'delivered'
}>

export type InboxWaitMessage = Message | HostInboxMessage

export type InboxPendingCounts = Readonly<{ host: number; team: number }>

export type InboxWaitOutcome = Readonly<{
  reason: InboxWaitReason
  messages: readonly InboxWaitMessage[]
  /** Items still waiting after this outcome, across host inbox and Team mailbox. */
  pending: InboxPendingCounts
}>

export type InboxDelivery = Readonly<{
  start(): void
  kick(): void
  stop(): void
  wait(request: InboxWaitRequest): Promise<InboxWaitOutcome>
  counts(): InboxPendingCounts
}>

type DeliveryOptions = Readonly<{
  agent: Agent
  messages: Pick<MessageService, 'query' | 'claim' | 'recordOutcomes' | 'release'>
  signals: Pick<Signals, 'subscribe' | 'timer'>
  post: Post
  ready(): boolean
  /** Whether a claimed item is still worth delivering; false retires it as stale. */
  live?(message: Message): boolean
}>

type Waiter = {
  resolve(outcome: InboxWaitOutcome): void
  settled: boolean
  stops: (() => void)[]
}

const MAX_TIMEOUT = 2_147_483_647
const CLAIM_LIMIT = 100
const ZERO_MESSAGES: readonly InboxWaitMessage[] = Object.freeze([])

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

function sourceKind(message: AgentInputMessage): string | undefined {
  try {
    const source: unknown = Reflect.get(message, 'source')
    if (typeof source !== 'object' || source === null) return undefined
    const kind: unknown = Reflect.get(source, 'kind')
    return typeof kind === 'string' && kind.length > 0 ? kind : undefined
  } catch {
    return undefined
  }
}

function ownInput(message: AgentInputMessage): boolean {
  return sourceKind(message) === 'plugin:dsh-agent-team'
}

function inputText(message: AgentInputMessage): string {
  const blocks: unknown = message.content
  if (!Array.isArray(blocks)) return ''
  const texts: string[] = []
  for (const block of blocks) {
    if (typeof block !== 'object' || block === null || Array.isArray(block)) return JSON.stringify(message.content ?? [])
    const type: unknown = Reflect.get(block, 'type')
    const text: unknown = Reflect.get(block, 'text')
    if (type !== 'text' || typeof text !== 'string') return JSON.stringify(message.content ?? [])
    texts.push(text)
  }
  return texts.join('\n')
}

function hostInput(message: AgentInputMessage, recipient: string): HostInboxMessage {
  return Object.freeze({
    origin: 'host',
    id: message.id,
    sender: sourceKind(message) ?? 'host',
    recipient,
    body: inputText(message),
    status: 'delivered',
  })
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

  function counts(): InboxPendingCounts {
    if (stopped) return Object.freeze({ host: 0, team: 0 })
    let team = 0
    try {
      const view = messages.query({ afterSequence: Number.MAX_SAFE_INTEGER, limit: 1 })
      team = view.counts.queued
    } catch {}
    return Object.freeze({ host: pendingNative().length, team })
  }

  function outcome(reason: InboxWaitReason, batch: readonly InboxWaitMessage[] = ZERO_MESSAGES): InboxWaitOutcome {
    return Object.freeze({ reason, messages: Object.freeze([...batch]), pending: counts() })
  }

  function settle(waiter: Waiter, reason: InboxWaitReason, batch: readonly InboxWaitMessage[] = ZERO_MESSAGES): void {
    if (waiter.settled) return
    waiter.settled = true
    while (waiter.stops.length > 0) {
      const stop = waiter.stops.pop()
      if (stop !== undefined) try { stop() } catch {}
    }
    const index = waiters.indexOf(waiter)
    if (index >= 0) waiters.splice(index, 1)
    waiter.resolve(outcome(reason, batch))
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

  function pendingNative(): readonly AgentInputMessage[] {
    const inbox = agent.inbox
    if (inbox === undefined) return []
    try {
      return [...inbox.nextTurn, ...inbox.nextStep].filter(message => !ownInput(message))
    } catch {
      return []
    }
  }

  function takeNative(): AgentInputMessage[] {
    const inbox = agent.inbox
    if (inbox === undefined) return []
    let pending: readonly AgentInputMessage[]
    try { pending = [...inbox.nextTurn, ...inbox.nextStep] } catch { return [] }
    const seen = new Set<string>()
    const taken: AgentInputMessage[] = []
    for (const message of pending) {
      if (seen.has(message.id) || ownInput(message)) continue
      seen.add(message.id)
      try {
        if (inbox.remove(message.id)) taken.push(message)
      } catch {}
    }
    return taken
  }

  type OutcomeEntry = Readonly<{ message: Message; status: MessageOutcomeStatus; detail?: string }>

  function recordEntries(claim: ClaimReceipt, entries: readonly OutcomeEntry[]): readonly Message[] {
    if (entries.length === 0) return []
    return messages.recordOutcomes(entries.map(({ message, status, detail }) => ({
      id: message.id,
      status,
      claimId: claim.claimId,
      fence: claim.fence,
      ...(detail === undefined ? {} : { detail }),
    })))
  }

  function partition(claim: ClaimReceipt): { live: Message[]; stale: Message[] } {
    const live: Message[] = [], stale: Message[] = []
    for (const message of claim.messages) {
      let keep = true
      if (options.live !== undefined) {
        try { keep = options.live(message) !== false } catch { keep = true }
      }
      if (keep) live.push(message)
      else stale.push(message)
    }
    return { live, stale }
  }

  const staleEntries = (stale: readonly Message[]): OutcomeEntry[] =>
    stale.map(message => ({ message, status: 'failed', detail: 'stale-approval' }))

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

  function injectIdle(): void {
    for (;;) {
      const claim = claimBatch()
      if (claim === undefined) return
      const { live, stale } = partition(claim)
      if (live.length === 0) {
        try { recordEntries(claim, staleEntries(stale)) } catch { return }
        continue
      }
      let sent: 'submitted' | 'offline' | 'unknown'
      try {
        sent = post(agent, render(live), () => ready())
      } catch {
        sent = 'unknown'
      }
      try {
        if (sent === 'submitted') {
          recordEntries(claim, [
            ...live.map(message => ({ message, status: 'delivered' as const })),
            ...staleEntries(stale),
          ])
          idleSent = true
        } else if (sent === 'offline') {
          // Nothing was handed to the host; release the whole claim, including
          // stale items, so the mailbox head can retry as a new batch.
          messages.release({ claimId: claim.claimId, fence: claim.fence })
        } else {
          recordEntries(claim, [
            ...live.map(message => ({ message, status: 'unknown' as const, detail: 'host-unconfirmed' })),
            ...staleEntries(stale),
          ])
        }
      } catch {}
      return
    }
  }

  function pump(): void {
    if (stopped || !started || pumping) return
    pumping = true
    let served = false
    try {
      while (waiters.length > 0 && ready()) {
        const claim = claimBatch()
        const native = takeNative()
        if (claim === undefined && native.length === 0) break
        let team: readonly Message[] = []
        if (claim !== undefined) {
          const { live, stale } = partition(claim)
          if (live.length > 0) {
            const recorded = recordEntries(claim, [
              ...live.map(message => ({ message, status: 'delivered' as const })),
              ...staleEntries(stale),
            ])
            team = recorded.slice(0, live.length)
          } else if (stale.length > 0) {
            recordEntries(claim, staleEntries(stale))
            continue
          }
        }
        if (team.length === 0 && native.length === 0) continue
        const waiter = waiters[0]
        if (waiter === undefined) break
        const delivered: InboxWaitMessage[] = [
          ...native.map(message => hostInput(message, agent.session.id)),
          ...team,
        ]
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
        // Native host/user turns still queued in DSH own that next turn; do
        // not inject a Team batch ahead of or on top of them.
        if (pendingNative().length > 0) return
        injectIdle()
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
    try {
      const stop = agent.ctx.on('agent/inbox/inserted', (payload: unknown) => {
        const message = typeof payload === 'object' && payload !== null ? Reflect.get(payload, 'message') : undefined
        if (typeof message !== 'object' || message === null) return
        const native = message as AgentInputMessage
        if (ownInput(native)) return
        // Remove/consume before the host's wake path starts a queued turn.
        if (waiters.length > 0) pump()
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
    if (stopped) return Promise.resolve(outcome('closed'))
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

  return Object.freeze({ start, kick: schedule, stop, wait, counts })
}
