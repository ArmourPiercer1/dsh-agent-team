import type { ApprovalInterrupt } from '@dsh-agent-team/runtime/application/work-queries'

type Key = PropertyKey
type Wake = () => void
type Entry = { key: Key; source: ApprovalInterrupt; active: boolean; epoch: number; off: (() => void) | null }
export type PendingAggregator = ApprovalInterrupt & Readonly<{
  add(key: Key, trustedInterrupt: ApprovalInterrupt): () => void
  close(): void
}>

function isInterrupt(value: unknown): value is ApprovalInterrupt {
  return value !== null && (typeof value === 'object' || typeof value === 'function') &&
    typeof (value as ApprovalInterrupt).pending === 'function' &&
    typeof (value as ApprovalInterrupt).subscribe === 'function'
}
function state(source: ApprovalInterrupt): boolean {
  const value: unknown = source.pending(); if (typeof value !== 'boolean') throw new TypeError('approval pending must return a boolean'); return value
}
function ignore(stop: (() => void) | null): void { try { stop?.() } catch {} }

export function createPending(): PendingAggregator {
  const entries = new Map<Key, Entry>(), subscribers = new Map<symbol, Wake>()
  let closed = false, notifying = false
  const live = (entry: Entry): boolean => !closed && entry.active && entries.get(entry.key) === entry

  const notify = (): void => {
    if (closed || notifying || subscribers.size === 0) return
    notifying = true; try {
      for (const [id, wake] of [...subscribers]) {
        if (closed) break; if (subscribers.get(id) === wake) try { wake() } catch {}
      }
    } finally { notifying = false }
  }
  const detach = (entry: Entry): void => { entry.epoch += 1; const stop = entry.off; entry.off = null; ignore(stop) }
  const attach = (entry: Entry): boolean => {
    if (!live(entry) || entry.off !== null || subscribers.size === 0) return false
    const epoch = ++entry.epoch; let signaled = false
    const wake: Wake = () => { if (!live(entry) || entry.epoch !== epoch) return; signaled = true; notify() }
    const stop: unknown = entry.source.subscribe(wake)
    if (typeof stop !== 'function') throw new TypeError('approval subscribe must return cleanup')
    if (live(entry) && entry.epoch === epoch) entry.off = stop as () => void
    else ignore(stop as () => void)
    return signaled
  }
  const remove = (entry: Entry, erase = true): void => {
    if (!entry.active) return
    entry.active = false; if (erase && entries.get(entry.key) === entry) entries.delete(entry.key)
    detach(entry)
  }
  const pending = (): boolean => {
    if (closed) return false
    for (const entry of entries.values()) if (entry.active) {
      const ready = state(entry.source); if (live(entry) && ready) return true
    }
    return false
  }
  const add = (key: Key, source: ApprovalInterrupt): (() => void) => {
    if (!isInterrupt(source)) throw new TypeError('invalid approval interrupt')
    if (closed) return () => {}
    const entry: Entry = { key, source, active: true, epoch: 0, off: null }
    const previous = entries.get(key); entries.set(key, entry)
    if (previous !== undefined) remove(previous, false)
    const dispose = (): void => { if (entries.get(key) === entry) remove(entry) }
    if (!live(entry) || subscribers.size === 0) return dispose
    try {
      const signaled = attach(entry)
      if (!live(entry)) return dispose
      const ready = state(source)
      if (live(entry) && ready && !signaled) notify()
    } catch (error) { if (entries.get(key) === entry) remove(entry); throw error }
    return dispose
  }
  const unsubscribe = (id: symbol): void => {
    if (subscribers.delete(id) && subscribers.size === 0) for (const entry of entries.values()) detach(entry)
  }
  const subscribe = (wake: Wake): (() => void) => {
    if (typeof wake !== 'function') throw new TypeError('approval wake must be a function')
    if (closed) return () => {}
    const id = Symbol(); subscribers.set(id, wake)
    if (subscribers.size === 1) {
      notifying = true
      try { for (const entry of entries.values()) attach(entry) }
      catch (error) { notifying = false; unsubscribe(id); throw error }
      notifying = false
    }
    return () => unsubscribe(id)
  }
  const close = (): void => {
    if (closed) return
    closed = true; subscribers.clear()
    for (const entry of entries.values()) { entry.active = false; detach(entry) }
    entries.clear()
  }
  return Object.freeze({ pending, subscribe, add, close })
}
