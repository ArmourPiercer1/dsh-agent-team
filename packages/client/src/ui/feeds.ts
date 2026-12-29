import { type Team, type Target, rpc, reason } from './gateway.ts'

type Snapshot = {
  team?: Team | null
  online: boolean
  syncing: boolean
  error?: string
}

type Feed = {
  subscribe(update: () => void): () => void
  current(): Snapshot
  refresh(): void
}

// One stream per visible session, even if DSH has retained the conversation
// dock behind the active tab. Never share a snapshot across plugin instances.
export function sessionFeeds(activate: (id: string) => void) {
  const live = new Map<string, Feed>()
  const initial: Snapshot = { online: true, syncing: true }
  function create(sessionId: string): Feed {
    const readers = new Set<() => void>()
    let snapshot = initial
    let timer: ReturnType<typeof setTimeout> | undefined
    let request: AbortController | undefined
    let target: Target | null | undefined
    function publish(value: Snapshot) {
      snapshot = value
      for (const update of readers) update()
    }
    function pause() {
      clearTimeout(timer)
      request?.abort()
      request = undefined
    }
    async function update(manual = false) {
      if (!sessionId || !readers.size || document.hidden || (request && !manual)) return
      pause()
      const ctrl = new AbortController()
      request = ctrl
      if (manual) publish({ ...snapshot, syncing: true, error: undefined })
      try {
        if (!target || manual) {
          const value = await rpc('identify', { sessionId }, ctrl.signal)
          if (ctrl.signal.aborted) return
          if (value && !target) activate(sessionId)
          target = value
        }
        const team =
          target && (await rpc('show', { workspace: target.workspace, team: target.team }, ctrl.signal))
        if (ctrl.signal.aborted) return
        if (target && (team?.team !== target.team || team.workspace !== target.workspace))
          throw Error('TEAM_CHANGED')
        publish({ team, online: true, syncing: false })
        if (target) timer = setTimeout(() => void update(), 2600)
      } catch (error) {
        if (ctrl.signal.aborted) return
        target = undefined
        const lost =
          error instanceof Error &&
          ['TEAM_OWNER_REQUIRED', 'TEAM_CHANGED', 'TEAM_WORKSPACE_UNAVAILABLE'].includes(error.message)
        publish({
          team: lost ? undefined : snapshot.team,
          online: false,
          syncing: false,
          error: reason(error),
        })
        timer = setTimeout(() => void update(), 15000)
      } finally {
        if (request === ctrl) request = undefined
      }
    }
    function resume() {
      if (document.hidden) pause()
      else void update(true)
    }
    const feed: Feed = {
      current: () => snapshot,
      refresh: () => void update(true),
      subscribe(listener) {
        readers.add(listener)
        if (readers.size === 1) {
          live.set(sessionId, feed)
          document.addEventListener('visibilitychange', resume)
          void update()
        }
        return () => {
          readers.delete(listener)
          if (!readers.size) {
            pause()
            document.removeEventListener('visibilitychange', resume)
            if (live.get(sessionId) === feed) live.delete(sessionId)
          }
        }
      },
    }
    return feed
  }
  return (sessionId: string): Feed => ({
    current: () => live.get(sessionId)?.current() ?? initial,
    refresh: () => live.get(sessionId)?.refresh(),
    subscribe: (listener) => (live.get(sessionId) ?? create(sessionId)).subscribe(listener),
  })
}
