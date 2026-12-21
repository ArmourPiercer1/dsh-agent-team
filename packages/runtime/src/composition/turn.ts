import type { Agent } from '@dsh-agent-team/dsh-adapter'
import { isRecord } from './config.ts'

export type Post = (agent: Agent, text: string, live: () => boolean) => 'submitted' | 'offline' | 'unknown'

// rc.1 followup queues one ordinary turn. A synchronous return confirms only
// host acceptance. It must not be interpreted as a completed assignment.
export async function memberPost(): Promise<Post> {
  const llm: unknown = await import('@deepseek-ai/dsh-llm')
  if (!isRecord(llm) || typeof llm.createUserMessage !== 'function') throw new Error('DSH message API unavailable')
  const create = llm.createUserMessage
  return (agent, text, live) => {
    if (!live()) return 'offline'
    const deliver: unknown = Reflect.get(agent, 'followup')
    if (typeof deliver !== 'function') return 'offline'
    const message: unknown = create({
      content: [{ type: 'text', text }],
      source: { kind: 'plugin:dsh-agent-team' },
    })
    if (!live()) return 'offline'
    try {
      Reflect.apply(deliver, agent, [message])
      return 'submitted'
    } catch {
      return 'unknown'
    }
  }
}
