import * as React from 'react'
import { type sessionFeeds } from './feeds.ts'
import { type Navigate, type Target, rpc, reason } from './gateway.ts'
import { Intervention, reviewStyles } from './TeamInterventions.tsx'
import { people } from './MemberList.tsx'
import { Board } from './Board.tsx'
import { History } from './History.tsx'
import { css } from './portal.ts'

type ScopeProps = {
  sessionId: string
  open: Navigate
  dock?: boolean
  active?: boolean
  occupy?(id: string): () => void
  feeds: ReturnType<typeof sessionFeeds>
  start: () => void
}

// A later choice of tab or session takes precedence over an unfinished open.
function useVisit(sessionId: string, open: Navigate) {
  const ticket = React.useRef(0)
  const [opening, setOpening] = React.useState(false)
  React.useLayoutEffect(
    () => () => {
      ticket.current++
    },
    [sessionId],
  )
  const visit = React.useCallback(
    async (target: Target & { member?: string }) => {
      const current = ++ticket.current
      setOpening(true)
      try {
        const next = await rpc('open', target)
        if (current === ticket.current && next.sessionId !== sessionId) await open(next.sessionId)
      } catch (error) {
        if (current === ticket.current) throw error
      } finally {
        if (current === ticket.current) setOpening(false)
      }
    },
    [sessionId, open],
  )
  return { opening, visit }
}

export function Scope({ sessionId, open, active, dock, feeds, occupy, start }: ScopeProps) {
  const feed = React.useMemo(() => feeds(sessionId), [feeds, sessionId])
  const { team, online, syncing: busy, error } = React.useSyncExternalStore(feed.subscribe, feed.current)
  const reload = feed.refresh
  const { opening, visit: navigate } = useVisit(sessionId, open)
  const [issue, fail] = React.useState('')
  const visible = dock || active !== false
  React.useLayoutEffect(() => {
    if (visible && !dock) return occupy?.(sessionId)
  }, [visible, dock, sessionId, occupy])
  if (!visible) return null
  if (!team) {
    if (dock) return null
    if (!online)
      return (
        <p role="status">
          {error} <button onClick={reload}>重试</button>
        </p>
      )
    return team === null ? (
      <WorkspaceTeams sessionId={sessionId} open={open} start={start} />
    ) : (
      <p role="status">正在读取团队…</p>
    )
  }
  const visit = async (member?: string) => {
    try {
      fail('')
      await navigate({ team: team.team, workspace: team.workspace, member })
    } catch (e) {
      fail(reason(e))
    }
  }
  if (opening && !dock) return <p role="status">正在切换会话…</p>
  const content = (
    <Board team={team} sessionId={sessionId} refresh={reload} visit={visit} online={online} syncing={busy} />
  )
  if (!dock)
    return (
      <>
        {issue && <p role="alert">{issue}</p>}
        {content}
      </>
    )
  const leader = team.leaderSessionId === sessionId
  const rows = team.reviews.pending
  if (leader && !rows.length) return null
  const roster = people(team)
  return (
    <div className="team-dock-wrap">
      <style>{css + reviewStyles}</style>
      {!leader && (
        <button type="button" className="team-dock" disabled={opening} onClick={() => void visit()}>
          返回 Leader
        </button>
      )}
      {rows.length > 0 && (
        <section aria-label="待我审批" className="dsh-team-reviews">
          {rows.map(row => (
            <Intervention
              key={row.id + '/' + row.revision}
              row={row}
              target={team}
              refresh={reload}
              online={online}
              name={roster.find(m => m.id === row.requester)?.name ?? '团队成员'}
            />
          ))}
        </section>
      )}
      {(error || issue) && <p role="status">{issue || error}</p>}
    </div>
  )
}

function WorkspaceTeams({ sessionId, open, start }: Pick<ScopeProps, 'sessionId' | 'open' | 'start'>) {
  const [path, set] = React.useState('')
  const { visit: navigate } = useVisit(sessionId, open)
  const [error, fail] = React.useState('')
  React.useEffect(() => {
    let live = true
    rpc('workspaces', { sessionId }).then(
      rows => {
        if (!live) return
        const root = rows.find(x => x.selected)
        if (root) set(root.path)
        else fail('请先选择一个工作区。')
      },
      e => {
        if (live) fail(reason(e))
      },
    )
    return () => {
      live = false
    }
  }, [sessionId])
  const page = React.useCallback((after?: number) => rpc('list', { workspace: path, after }), [path])
  const visit = React.useCallback((team: string) => navigate({ team, workspace: path }), [path, navigate])
  if (!path) return <p role="status">{error || '正在读取工作区…'}</p>
  return (
    <div style={{ maxWidth: 750, margin: 'auto', padding: 20 }}>
      <History workspace={path} page={page} open={visit} newTeam={start} />
    </div>
  )
}
