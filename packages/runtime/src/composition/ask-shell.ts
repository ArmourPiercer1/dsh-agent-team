import type { Installation } from '@dsh-agent-team/dsh-adapter'
import { canonicalPath } from '@dsh-agent-team/policy'
import type { ActiveSession } from './active-session.ts'
import { createSettlement, unconfirmed } from './settlement.ts'
import { shellAccess, type ShellAccess } from './shell-approval.ts'
import { temporaryCall } from './temporary-call.ts'

export type Ask = Readonly<{ command: string; read: readonly string[]; write: readonly string[] }>

async function waitForDecision(
  { signals }: ActiveSession,
  review: ShellAccess,
  id: string,
  deadline: number,
  signal: AbortSignal,
) {
  const settled = Promise.withResolvers<void>()
  function check() {
    try {
      if (
        signal.aborted ||
        !review.live() ||
        signals.clock.now() >= deadline ||
        review.lookup(id)?.item.status !== 'pending'
      )
        settled.resolve()
    } catch (error) {
      settled.reject(error)
    }
  }
  const unsubscribe = signals.subscribe(check)
  const cancelTimer = signals.timer.after(Math.max(0, deadline - signals.clock.now()), () =>
    settled.resolve(),
  )
  signal.addEventListener('abort', check, { once: true })
  try {
    check()
    await settled.promise
  } finally {
    unsubscribe()
    cancelTimer()
    signal.removeEventListener('abort', check)
  }
  const found = review.lookup(id)
  if (!signal.aborted && review.live() && signals.clock.now() < deadline && found?.item.status === 'approved')
    return found
  if (found?.item.status === 'pending') {
    if (review.live() && signals.clock.now() >= deadline) review.expire(id)
    else review.withdraw(id)
  }
  return null
}

export async function askShell(
  active: ActiveSession,
  installation: Installation | undefined,
  input: Ask,
  cancellation?: AbortSignal,
) {
  const generation = active.access.generation()
  if (!generation || !installation || cancellation?.aborted) throw new Error('terminal not available')
  const review = shellAccess(active, generation, installation)
  if (!review) throw new Error('not eligible for shell approval')
  const { workspace: cwd } = generation.binding.context
  const normalize = (paths: readonly string[]) => paths.map(path => canonicalPath(path, cwd))
  const signal = cancellation ? AbortSignal.any([cancellation, generation.signal]) : generation.signal
  const requested = review.request({
    command: input.command,
    cwd,
    read: normalize(input.read),
    write: normalize(input.write),
  })
  if (!requested) throw new Error('requested terminal scope is not approvable')
  const {
    id,
    payload: { deadline, callId },
  } = requested
  // Feedback belongs only to this waiting invocation. Never replay it from
  // the saved approval or share it with another generation of this session.
  const feedback: { note?: string } = {}
  generation.denialNotes.set(id, feedback)
  const decision = await waitForDecision(active, review, id, deadline, signal).finally(() => {
    generation.denialNotes.delete(id)
  })
  if (!decision) {
    const status = review.lookup(id)?.item.status ?? 'inactive'
    if (status === 'denied' && feedback.note && review.live() && !signal.aborted) {
      return { id, status, note: feedback.note }
    }
    return { id, status }
  }

  const { repository, clock } = active.signals
  let consumed = false
  try {
    const receipt = await temporaryCall(
      installation,
      generation.binding,
      decision.item,
      decision.operation.payload,
      signal,
      result => {
        const settlement = createSettlement({
          repository,
          clock,
          caller: review.requester,
          subject: review.permission,
          admission: active.access.permissions,
          async launch() {
            const done = await result
            if (done.kind !== 'exit') return unconfirmed
            return { outcome: done.code === 0 ? 'succeeded' : 'failed', result: done }
          },
        })
        consumed = review.consume(id, settlement.claim)
        return consumed
      },
    )
    if (consumed && receipt.kind === 'exit') return { id, callId, status: 'exited', ...receipt }
  } catch {
    // A failure after consume never authorizes a retry, even if launch itself was uncertain.
  }
  return {
    id,
    callId,
    status: consumed || review.lookup(id)?.item.status === 'consumed' ? 'unknown' : 'not-started',
  }
}
