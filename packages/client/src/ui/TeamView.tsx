import * as React from 'react'
import css from './theme.ts'
import { Icon } from './Icon.tsx'

const summaries = [
  ['members', '成员', '在场'],
  ['active', '在办', '已激活'],
  ['pending', '待裁决', '可裁决'],
  ['resolved', '已裁决', '已记录'],
] as const
export type View = (typeof summaries)[number][0]
type Counts = Readonly<Record<View | 'archived', number | null>>
type Team = Readonly<{
  title: string
  goal?: string
  blueprint: string
  revision: string
  id: string
  workspace: string
  generation: number
  preset: string
  compatibility?: string
}>
type Props = Readonly<{
  storageKey: string
  scrollKey: string
  team: Team
  counts: Counts
  online: boolean
  syncing: boolean
  syncText: string
  refresh(): void
  boundaries(): void
  addMember?: () => void
  backToLeader?: () => void
  detail?: React.ReactNode
  active: boolean
  panel(kind: View): React.ReactNode
  events: React.ReactNode
  singleDecision?: string
  overview(showActive: () => void, expanded: View | null): React.ReactNode
}>

function TeamHeader({ team, boundaries, online, addMember, backToLeader }: Props) {
  return (
    <header className="team-context" aria-label="团队概况">
      <div className="team-context-main">
        <h1 className="team-goal-title">{team.title}</h1>
        {team.goal && <p className="team-goal-copy">{team.goal}</p>}
        <div className="team-meta-line">
          <span title={team.workspace}>{team.workspace.split('/').filter(Boolean).at(-1) ?? '/'}</span>
          <span>
            {team.blueprint} · v{team.revision}
          </span>
          <span>{team.preset}</span>
          {team.compatibility && <span className="team-compat">{team.compatibility}</span>}
        </div>
      </div>
      <div className="team-context-actions">
        <button type="button" className="btn btn-outline btn-sm" onClick={boundaries}>
          <Icon name="shield" />
          边界
        </button>
        {backToLeader && (
          <button type="button" className="btn btn-primary btn-sm" onClick={backToLeader} disabled={!online}>
            返回 Leader
          </button>
        )}
        {addMember && (
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={addMember}
            disabled={!online}
            title={online ? undefined : '连接中断，暂时不能创建成员'}
          >
            <Icon name="plus" />
            新成员
          </button>
        )}
      </div>
    </header>
  )
}

function Console(props: Props) {
  const [remembered] = React.useState(() => {
    try {
      return sessionStorage.getItem(props.storageKey)
    } catch {
      return null
    }
  })
  const [open, setOpen] = React.useState<View | null>(
    summaries.find(([key]) => key === remembered)?.[0] ?? null,
  )
  const [history, setHistory] = React.useState(remembered === 'history')
  const scroll = React.useRef<HTMLDivElement>(null)
  const section = history ? 'history' : (open ?? '')
  React.useLayoutEffect(() => {
    try {
      sessionStorage.setItem(props.storageKey, section)
    } catch {
      /* Storage may be disabled. */
    }
  }, [props.storageKey, section])
  React.useLayoutEffect(() => {
    const node = scroll.current
    if (!node) return
    // A visit to a member must not overwrite the Leader's reading position.
    const key = props.storageKey + '.scroll.' + props.scrollKey
    try {
      node.scrollTop = Number(sessionStorage.getItem(key)) || 0
    } catch {
      /* Optional. */
    }
    function save() {
      if (!node || !node.clientHeight) return
      try {
        sessionStorage.setItem(key, String(node.scrollTop))
      } catch {
        /* Optional. */
      }
    }
    window.addEventListener('pagehide', save)
    return () => {
      save()
      window.removeEventListener('pagehide', save)
    }
  }, [props.storageKey, props.scrollKey])
  const buttons = React.useRef<Partial<Record<View, HTMLButtonElement>>>({})
  const panelId = React.useId()
  const panel = React.useRef<HTMLDivElement>(null)
  const previous = React.useRef(open)
  React.useLayoutEffect(() => {
    if (open && previous.current !== open) panel.current?.scrollIntoView({ block: 'nearest' })
    previous.current = open
  }, [open])
  const { active, counts, online, syncText, syncing, refresh } = props
  const waiting = (counts.pending ?? 0) > 0
  const notes: Record<View, string> = {
    members:
      counts.archived === null
        ? '归档数量暂不可用'
        : counts.archived
          ? counts.archived + ' 已归档或已处置'
          : '没有已归档成员',
    active: 'Leader 不计入在办',
    pending: counts.pending === null ? '数量暂不可用' : waiting ? '等待你裁决的请求' : '没有等待中的请求',
    resolved:
      counts.resolved === null
        ? '数量暂不可用'
        : (open !== 'resolved' && props.singleDecision) || '批准后可查看执行结果',
  }
  function close() {
    if (!open) return
    setOpen(null)
    buttons.current[open]?.focus({ preventScroll: true })
  }
  function switchTo(next: boolean) {
    if (history !== next) {
      setOpen(null)
      setHistory(next)
    }
  }
  return (
    <div
      className="team-view"
      role="region"
      aria-label="团队总览"
      ref={scroll}
      hidden={!active}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="team-view-inner">
        {!online && (
          <div className="offline-bar" role="status">
            <span className="offline-title">已离线</span>
            <span className="offline-note">保留上次内容，暂停所有更改。</span>
            <button type="button" className="mini-btn" onClick={refresh} disabled={syncing}>
              重试连接
            </button>
          </div>
        )}
        <TeamHeader {...props} />
        <div className="team-nav">
          <div className="team-seg" role="group" aria-label="团队视图">
            <button
              type="button"
              aria-pressed={!history}
              className={'seg-tab' + (history ? '' : ' active')}
              onClick={() => switchTo(false)}
            >
              <Icon name="compass" />
              指挥台{waiting && <span className="seg-count">{counts.pending}</span>}
            </button>
            <button
              type="button"
              aria-pressed={history}
              className={'seg-tab' + (history ? ' active' : '')}
              onClick={() => switchTo(true)}
            >
              <Icon name="list" />
              团队事件
            </button>
          </div>
          <div className="team-nav-side">
            <span className={'sync-inline' + (online ? '' : ' offline')}>
              <span className="sync-dot" />
              {syncText}
            </span>
            <button
              type="button"
              className="icon-btn"
              aria-label="刷新团队"
              disabled={syncing}
              onClick={refresh}
            >
              <Icon name="refresh" />
            </button>
          </div>
        </div>
        {props.detail}
        {history ? (
          props.events
        ) : (
          <div className="team-body">
            <div className="stats" role="group" aria-label="团队状态摘要">
              {summaries.map(([key, label, unit]) => {
                const decision = key === 'pending' || key === 'resolved'
                const className = [
                  'stat-btn',
                  decision && 'decision-tile',
                  key + '-tile',
                  decision && waiting && 'attention',
                  open === key && 'is-open',
                ]
                  .filter(Boolean)
                  .join(' ')
                return (
                  <button
                    type="button"
                    key={key}
                    className={className}
                    ref={(node) => {
                      buttons.current[key] = node ?? undefined
                    }}
                    aria-expanded={open === key}
                    aria-controls={panelId}
                    onClick={() => (open === key ? close() : setOpen(key))}
                  >
                    <span className="stat-head">
                      <span className="stat-label">
                        {label}
                        {waiting && key === 'pending' && <span className="stat-warn-dot" />}
                      </span>
                      <span className="stat-caret">
                        <Icon name="chevronDown" size={16} />
                      </span>
                    </span>
                    <span className="stat-value">
                      {counts[key] ?? '—'}
                      <span className="stat-sub">{unit}</span>
                    </span>
                    <span className="stat-note">{notes[key]}</span>
                  </button>
                )
              })}
            </div>
            <div ref={panel} id={panelId} hidden={!open}>
              {open && (
                <section className="inline-panel" aria-labelledby={panelId + '-title'} key={open}>
                  <div className="panel-head">
                    <h2 className="panel-title" id={panelId + '-title'}>
                      {summaries.find(([key]) => key === open)?.[1]}
                    </h2>
                    <button
                      type="button"
                      className="icon-btn panel-close"
                      aria-label="收起面板"
                      onClick={close}
                    >
                      <Icon name="x" />
                    </button>
                  </div>
                  {props.panel(open)}
                </section>
              )}
            </div>
            {props.overview(() => setOpen('active'), open)}
          </div>
        )}
      </div>
    </div>
  )
}

export function TeamView(props: Props) {
  return (
    <div className="dsh-team-console">
      <style>{css}</style>
      <Console key={props.team.id + '/' + props.team.generation} {...props} />
    </div>
  )
}
