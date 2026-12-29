import { officerTemplate } from './officer.ts'
import type { ActiveSession } from './active-session.ts'
import { watchRequests } from './team-reviews.ts'

type Release = () => Promise<void>

// The release follows the session from a partially created host agent to its
// final access policy. Visibility ends immediately, ownership only on success.
export function sessionPool() {
  const sessions = new Map<string, ActiveSession>()
  const subscriptions = new Map<string, () => void>()
  const cleanup = new Map<string, Release>()
  const stopping = new Map<string, Promise<void>>()

  let closing = false
  const retain = (id: string, stop: Release) => {
    cleanup.set(id, stop)
  }
  function publish(session: ActiveSession) {
    const id = session.channel.binding.sessionId
    sessions.set(id, session)
    watchRequests(session, sessions, subscriptions)
  }
  async function retire(id: string): Promise<void> {
    const running = stopping.get(id)
    if (running) return running
    const stop = cleanup.get(id)
    if (!stop) return
    const old = sessions.get(id)
    sessions.delete(id)
    subscriptions.get(id)?.()
    subscriptions.delete(id)
    const release = Promise.resolve()
      .then(stop)
      .then(() => {
        cleanup.delete(id)
      })
    stopping.set(id, release)
    try {
      await release
      if (!closing && old && old.scope.template === officerTemplate(old.record.blueprint)) {
        watchRequests(old, sessions, subscriptions)
      }
    } finally {
      stopping.delete(id)
    }
  }
  async function stop() {
    closing = true
    const results = await Promise.allSettled([...cleanup.keys()].map(retire))
    for (const result of results) if (result.status === 'rejected') throw result.reason
  }
  return { sessions, publish, retain, retire, stop }
}
