import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'

/** The mutation service and live rows share the same repository instance.
 * Stop accepting work synchronously on commit, before the advisory notice. */
interface Identity { readonly teamSessionId: string; readonly memberInstanceId: string }
type Rotate = () => Promise<void>
const rows = new WeakMap<object, Map<string, Set<Rotate>>>()
const key = (id: Identity) => JSON.stringify([id.teamSessionId, id.memberInstanceId])

export function observeTerminalPermissions(store: object, id: Identity, rotate: Rotate): () => void {
  const members = rows.get(store) ?? new Map<string, Set<Rotate>>()
  rows.set(store, members)
  const name = key(id)
  const callbacks = members.get(name) ?? new Set<Rotate>()
  members.set(name, callbacks)
  callbacks.add(rotate)
  return () => {
    callbacks.delete(rotate)
    if (!callbacks.size && members.get(name) === callbacks) members.delete(name)
  }
}

export async function rotateMemberTerminals(store: object, id: Identity): Promise<void> {
  await Promise.all(Array.from(rows.get(store)?.get(key(id)) ?? [], rotate => rotate()))
}

/** Setup runs before publication. The host awaits this event with the exact
 * Agent already in its registry, and rejects activation if startup fails. */
export function startTerminalOnCreation(ctx: Context, owner: Agent, start: () => Promise<void>): () => void {
  const detach = ctx.on('agent/created', async ({ agent }) => {
    if (agent !== owner) return
    detach()
    await start()
  })
  return detach
}
