import * as React from 'react'
import type { SessionCompatibility } from '@dsh-agent-team/contracts'
import { type sessionFeeds } from './feeds.ts'
import { type Navigate, type Target, rpc, reason } from './gateway.ts'
import { Intervention, reviewStyles } from './TeamInterventions.tsx'
import { people } from './MemberList.tsx'
import { Board } from './Board.tsx'
import { History } from './History.tsx'
import { css } from './portal.ts'
import { COMPATIBILITY_STYLES } from './compatibility-theme.ts'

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
  const openSession = React.useCallback(
    async (id: string) => {
      const current = ++ticket.current
      setOpening(true)
      try {
        await open(id)
      } finally {
        if (current === ticket.current) setOpening(false)
      }
    },
    [open],
  )
  return { opening, visit, openSession }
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

const fetchArchived = (workspace: string) => rpc('archived', { workspace })

type CompatibilityState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly value: SessionCompatibility }
  | { readonly status: 'error'; readonly error: string }

function useCompatibility(sessionId: string) {
  const [state, set] = React.useState<CompatibilityState>({ status: 'loading' })
  const [attempt, retry] = React.useState(0)
  React.useEffect(() => {
    let live = true
    set({ status: 'loading' })
    rpc('compatibility', { sessionId }).then(
      (value) => {
        if (live) set({ status: 'ready', value })
      },
      (error) => {
        if (live) set({ status: 'error', error: reason(error) })
      },
    )
    return () => {
      live = false
    }
  }, [sessionId, attempt])
  return { state, retry: React.useCallback(() => retry((n) => n + 1), []) }
}

type WorkspaceState =
  | { readonly status: 'loading' }
  | { readonly status: 'ready'; readonly path: string }
  | { readonly status: 'error'; readonly error: string }

function useWorkspace(sessionId: string, enabled: boolean) {
  const [state, set] = React.useState<WorkspaceState>({ status: 'loading' })
  const [attempt, retry] = React.useState(0)
  React.useEffect(() => {
    let live = true
    set({ status: 'loading' })
    if (!enabled) return
    rpc('workspaces', { sessionId }).then(
      (rows) => {
        if (!live) return
        const root = rows.find((x) => x.selected)
        if (root) set({ status: 'ready', path: root.path })
        else set({ status: 'error', error: '请先选择一个工作区。' })
      },
      (error) => {
        if (live) set({ status: 'error', error: reason(error) })
      },
    )
    return () => {
      live = false
    }
  }, [sessionId, enabled, attempt])
  return { state, retry: React.useCallback(() => retry((n) => n + 1), []) }
}

function CompatibilityStatus({ children }: { children: React.ReactNode }) {
  return (
    <div className="tm-compat-wrap">
      <style>{COMPATIBILITY_STYLES}</style>
      <p className="tm-compat-state" role="status">
        {children}
      </p>
    </div>
  )
}

function LegacyTeamNotice({ role, start }: { role: 'leader' | 'member'; start: () => void }) {
  const titleId = React.useId()
  return (
    <div className="tm-compat-wrap">
      <style>{COMPATIBILITY_STYLES}</style>
      <section className="tm-compat tm-compat--legacy" aria-labelledby={titleId}>
        <h2 id={titleId} className="tm-compat__title">
          此团队由旧版 Team 创建
        </h2>
        <p className="tm-compat__text" role="status">
          当前版本不支持继续运行此团队。原有会话和历史记录已保留，成员、任务及授权不会恢复。
        </p>
        <p className="tm-compat__text">你可以创建一个新团队继续工作。</p>
        <p className="tm-compat__meta">{role === 'leader' ? 'Leader 会话' : 'Member 会话'}</p>
        <div className="tm-compat__actions">
          <button
            type="button"
            className="tm-compat__button tm-compat__button--primary"
            onClick={start}
          >
            新建团队
          </button>
        </div>
      </section>
    </div>
  )
}

function ConflictNotice({
  reason: detail,
  start,
  retry,
}: {
  reason: string
  start: () => void
  retry: () => void
}) {
  const titleId = React.useId()
  return (
    <div className="tm-compat-wrap">
      <style>{COMPATIBILITY_STYLES}</style>
      <section className="tm-compat tm-compat--conflict" aria-labelledby={titleId}>
        <h2 id={titleId} className="tm-compat__title">
          团队身份冲突
        </h2>
        <p className="tm-compat__text" role="alert">
          {detail || '当前会话同时包含旧版与新版团队身份，无法安全区分。'}
        </p>
        <p className="tm-compat__text">此会话不会被接管，旧团队的成员、任务及授权不会恢复。</p>
        <div className="tm-compat__actions">
          <button
            type="button"
            className="tm-compat__button tm-compat__button--primary"
            onClick={start}
          >
            新建团队
          </button>
          <button type="button" className="tm-compat__button" onClick={retry}>
            重试
          </button>
        </div>
      </section>
    </div>
  )
}

function WorkspaceTeams({ sessionId, open, start }: Pick<ScopeProps, 'sessionId' | 'open' | 'start'>) {
  const compatibility = useCompatibility(sessionId)
  const compatible =
    compatibility.state.status === 'ready' &&
    (compatibility.state.value.kind === 'ordinary' || compatibility.state.value.kind === 'new')
  const workspace = useWorkspace(sessionId, compatible)
  const { visit: navigate, openSession: openArchived } = useVisit(sessionId, open)
  const path = workspace.state.status === 'ready' ? workspace.state.path : ''
  const page = React.useCallback((after?: number) => rpc('list', { workspace: path, after }), [path])
  const visit = React.useCallback(
    (team: string) => navigate({ team, workspace: path }),
    [path, navigate],
  )

  if (compatibility.state.status === 'loading')
    return <CompatibilityStatus>正在确认会话兼容性…</CompatibilityStatus>
  if (compatibility.state.status === 'error')
    return (
      <CompatibilityStatus>
        {compatibility.state.error}{' '}
        <button type="button" className="tm-compat-state__button" onClick={compatibility.retry}>
          重试
        </button>
      </CompatibilityStatus>
    )
  if (compatibility.state.value.kind === 'legacy')
    return <LegacyTeamNotice role={compatibility.state.value.role} start={start} />
  if (compatibility.state.value.kind === 'conflict')
    return (
      <ConflictNotice
        reason={compatibility.state.value.reason}
        start={start}
        retry={compatibility.retry}
      />
    )
  if (workspace.state.status === 'loading')
    return <CompatibilityStatus>正在读取工作区…</CompatibilityStatus>
  if (workspace.state.status === 'error')
    return (
      <CompatibilityStatus>
        {workspace.state.error}{' '}
        <button type="button" className="tm-compat-state__button" onClick={workspace.retry}>
          重试
        </button>
      </CompatibilityStatus>
    )
  if (!workspace.state.path) return <CompatibilityStatus>请先选择一个工作区。</CompatibilityStatus>
  return (
    <div style={{ maxWidth: 750, margin: 'auto', padding: 20 }}>
      <History
        workspace={workspace.state.path}
        page={page}
        open={visit}
        archived={fetchArchived}
        openArchived={openArchived}
        newTeam={start}
      />
    </div>
  )
}
