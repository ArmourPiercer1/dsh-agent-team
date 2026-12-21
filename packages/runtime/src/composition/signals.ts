import type { Repository, Transaction } from '@dsh-agent-team/storage'

export type SignalClock = Readonly<{ now(): number }>
export type SignalTimer = Readonly<{ after(milliseconds: number, run: () => void): () => void }>
export type Signals = Readonly<{
  repository: Repository
  clock: SignalClock
  timer: SignalTimer
  subscribe(wake: () => void): () => void
  dispose(): void
}>

export type ObserveEvent = (tx: Transaction, event: ReturnType<Transaction['append']>, now: () => number) => void

type Listener = { active: boolean; wake: () => void }
type TimerHandle = ReturnType<typeof setTimeout>

function watched(tx: Transaction, markWrite: () => void, now: () => number, observe?: ObserveEvent): Transaction {
  const write = <T>(run: () => T): T => {
    const value = run()
    markWrite()
    return value
  }
  const view: Transaction = {
    get: (subject) => tx.get(subject),
    create: (subject, value) => write(() => tx.create(subject, value)),
    change: (expected, value, intent) => write(() => tx.change(expected, value, intent)),
    applied: (expected) => write(() => tx.applied(expected)),
    bind: (link) => { tx.bind(link); markWrite() },
    binding: (sessionId) => tx.binding(sessionId),
    append: (subject, id, type, body) => write(() => {
      const event = tx.append(subject, id, type, body)
      observe?.(tx, event, now)
      return event
    }),
    events: (subject, after, limit) => tx.events(subject, after, limit),
    approval: (id) => tx.approval(id),
    approvals: (subject) => tx.approvals(subject),
    request: (input) => write(() => tx.request(input)),
    decide: (expected, next) => write(() => tx.decide(expected, next)),
    consume: (expected, callId) => write(() => tx.consume(expected, callId)),
    invocation: (callId) => tx.invocation(callId),
    settle: (expected, outcome, result) => write(() => tx.settle(expected, outcome, result)),
  }
  return Object.freeze(view)
}

function observed(repository: Repository, notify: () => void, active: () => boolean, now: () => number, observe?: ObserveEvent): Repository {
  const view: Repository = {
    transaction<T>(operation: (tx: Transaction) => T): T {
      if (!active()) throw new Error('team signals disposed')
      let wrote = false
      const result = repository.transaction((tx) => operation(watched(tx, () => { wrote = true }, now, observe)))
      if (wrote) notify()
      return result
    },
  }
  return Object.freeze(view)
}

export function createSignals(source: Repository, now: () => number = Date.now, observe?: ObserveEvent): Signals {
  let disposed = false
  let scheduled = false
  const listeners = new Set<Listener>()
  const timers = new Set<TimerHandle>()

  const flush = (): void => {
    scheduled = false
    if (disposed) return
    for (const listener of [...listeners]) {
      if (disposed) return
      if (!listener.active) continue
      try { listener.wake() } catch {}
    }
  }
  const changed = (): void => {
    if (disposed || scheduled) return
    scheduled = true
    queueMicrotask(flush)
  }
  const repository = observed(source, changed, () => !disposed, now, observe)
  const clock: SignalClock = Object.freeze({ now: () => now() })
  const timer: SignalTimer = Object.freeze({
    after(milliseconds: number, run: () => void): () => void {
      if (disposed) return () => {}
      const handle: TimerHandle = setTimeout(() => {
        timers.delete(handle)
        if (disposed) return
        try { run() } catch {}
      }, milliseconds)
      timers.add(handle)
      return () => { timers.delete(handle); clearTimeout(handle) }
    },
  })
  const subscribe = (wake: () => void): (() => void) => {
    if (typeof wake !== 'function') throw new TypeError('signal wake must be a function')
    if (disposed) return () => {}
    const listener: Listener = { active: true, wake }
    listeners.add(listener)
    return () => {
      if (!listener.active) return
      listener.active = false
      listeners.delete(listener)
    }
  }
  const dispose = (): void => {
    if (disposed) return
    disposed = true
    scheduled = false
    for (const listener of listeners) listener.active = false
    listeners.clear()
    for (const handle of timers) clearTimeout(handle)
    timers.clear()
  }
  return Object.freeze({ repository, clock, timer, subscribe, dispose })
}
