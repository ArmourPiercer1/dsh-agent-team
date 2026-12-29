import type { ModelActivity } from '@dsh-agent-team/contracts'
import type { Agent } from '@dsh-agent-team/dsh-adapter'
import { isRecord } from './config.ts'

// The public rc.1 stream reports individual attempts. Never store a chunk,
// prompt or session history. A retried request starts a fresh waiting period.
export function observeReply(agent: Agent, signal: AbortSignal, now = () => performance.now()) {
  if (signal.aborted) return undefined
  let current: { attempt: string; stage: ModelActivity['stage']; at: number } | undefined
  let revision = 0
  const remove = agent.ctx.on('agent/assistant-stream', event => {
    if (signal.aborted || !isRecord(event) || event.agent !== agent || !isRecord(event.frame)) return
    const { type, attemptId, revision: next } = event.frame
    if (
      typeof attemptId !== 'string' ||
      !attemptId ||
      typeof next !== 'number' ||
      !Number.isSafeInteger(next) ||
      next <= revision
    )
      return
    if (type === 'start') current = { attempt: attemptId, stage: 'waiting', at: now() }
    else if (current && current.attempt === attemptId) {
      if (type === 'end') current = undefined
      else if (type === 'chunk') {
        current.stage = 'streaming'
        current.at = now()
      } else return
    } else return
    revision = next
  })
  // Never infer a live request when a host cannot provide a subscription.
  if (typeof remove !== 'function') return undefined
  signal.addEventListener(
    'abort',
    () => {
      current = undefined
      remove()
    },
    { once: true },
  )
  return (): ModelActivity | undefined => {
    if (!current || signal.aborted) return undefined
    return { stage: current.stage, quietSeconds: Math.max(0, Math.floor((now() - current.at) / 1000)) }
  }
}
