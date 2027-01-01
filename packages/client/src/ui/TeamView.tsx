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
  mode?: 'native' | 'managed'
  managed?: Readonly<{
    enabled: boolean
    available: boolean
    state: 'waiting' | 'active' | 'released' | 'expired' | 'incompatible' | 'unavailable'
    activeBindings: number
    reason?: string
  }>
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

const managedLabels = {
  waiting: '等待 Guard 验证',
  active: 'Guard 已连接',
  released: 'Guard 已释放',
  expired: 'Guard 已过期',
  incompatible: 'Guard 不兼容',
  unavailable: 'Guard 不可用',
} as const

function ManagedBadge({ managed }: { managed: NonNullable<Team['managed']> }) {
  const disabled = managed.enabled === false
  const label = disabled ? '受管模式未启用' : managedLabels[managed.state]
  const resourceNote = '资源工具需在 Session Guard 面板人工确认'
  const detail = disabled
    ? resourceNote
    : managed.state === 'active'
      ? [managed.activeBindings > 0 ? `${managed.activeBindings} 个受管会话` : undefined, resourceNote].filter(Boolean).join('；')
      : [managed.reason, resourceNote].filter(Boolean).join('；')
  return (
    <span className={'team-managed ' + managed.state} title={detail} role="status" aria-label={'受管状态：' + label}>
      {label}
      {detail && <span className="team-managed-detail">：{detail}</span>}
    </span>
  )
}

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
          {team.mode && <span className="team-mode">{team.mode === 'managed' ? '受管 Team' : '原生 Team'}</span>}
          {team.managed && <ManagedBadge managed={team.managed} />}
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

function OfflineBar({ refresh, syncing }: Pick<Props, 'refresh' | 'syncing'>) {
  return (
    <div className="offline-bar" role="status">
      <span className="offline-title">已离线</span>
      <span className="offline-note">保留上次内容，暂停所有更改。</span>
      <button type="button" className="mini-btn" onClick={refresh} disabled={syncing}>
        重试连接
      </button>
    </div>
  )
}

function TeamToolbar({
  history,
  waiting,
  counts,
  online,
  syncText,
  syncing,
  refresh,
  switchTo,
}: Pick<Props, 'counts' | 'online' | 'syncText' | 'syncing' | 'refresh'> & {
  history: boolean
  waiting: boolean
  switchTo(next: boolean): void
}) {
  return (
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
  )
}

function SummaryCards({
  counts,
  waiting,
  open,
  notes,
  buttons,
  panelId,
  close,
  select,
}: Pick<Props, 'counts'> & {
  waiting: boolean
  open: View | null
  notes: Readonly<Record<View, string>>
  buttons: { current: Partial<Record<View, HTMLButtonElement>> }
  panelId: string
  close(): void
  select(kind: View): void
}) {
  return (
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
            onClick={() => (open === key ? close() : select(key))}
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
  )
}

function SummaryPanel({
  open,
  panelRef,
  panelId,
  close,
  render,
}: {
  open: View | null
  panelRef: { current: HTMLDivElement | null }
  panelId: string
  close(): void
  render(kind: View): React.ReactNode
}) {
  return (
    <div ref={panelRef} id={panelId} hidden={!open}>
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
          {render(open)}
        </section>
      )}
    </div>
  )
}

function Console(props: Props) {
  const [remembered] = React.useState(() => {
    try {
      return {
        panel: sessionStorage.getItem(props.storageKey + '.panel'),
        history: sessionStorage.getItem(props.storageKey) === 'history',
      }
    } catch {
      return null
    }
  })
  const [open, setOpen] = React.useState<View | null>(
    summaries.find(([key]) => key === remembered?.panel)?.[0] ?? null,
  )
  const [history, setHistory] = React.useState(remembered?.history ?? false)
  const scroll = React.useRef<HTMLDivElement>(null)
  const section = history ? 'history' : 'dashboard'
  React.useLayoutEffect(() => {
    try {
      sessionStorage.setItem(props.storageKey, section)
      sessionStorage.setItem(props.storageKey + '.panel', open ?? '')
    } catch {
      /* Storage may be disabled. */
    }
  }, [props.storageKey, section, open])
  React.useLayoutEffect(() => {
    const node = scroll.current
    if (!node) return
    // A visit to a member must not overwrite the Leader's reading position.
    const key = props.storageKey + '.scroll.' + section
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
  }, [props.storageKey, section])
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
    setHistory(next)
  }
  return (
    <div
      className="team-view"
      role="region"
      aria-label="团队总览"
      ref={scroll}
      hidden={!active}
      onKeyDown={(event) => {
        if (!history && open && event.key === 'Escape' && !event.defaultPrevented && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          close()
        }
      }}
    >
      <div className="team-view-inner">
        {!online && <OfflineBar syncing={syncing} refresh={refresh} />}
        <TeamHeader {...props} />
        <TeamToolbar
          history={history}
          waiting={waiting}
          counts={counts}
          online={online}
          syncText={syncText}
          syncing={syncing}
          refresh={refresh}
          switchTo={switchTo}
        />
        {props.detail}
        {history ? (
          props.events
        ) : (
          <div className="team-body">
            <SummaryCards
              counts={counts}
              waiting={waiting}
              open={open}
              notes={notes}
              buttons={buttons}
              panelId={panelId}
              close={close}
              select={setOpen}
            />
            <SummaryPanel
              open={open}
              panelRef={panel}
              panelId={panelId}
              close={close}
              render={props.panel}
            />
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
      <Console key={props.storageKey + '/' + props.team.generation} {...props} />
    </div>
  )
}
