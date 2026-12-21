import * as React from 'react'

export type Member = Readonly<{
  id: string
  name: string
  role: string
  state: string
  action?: string
  waiting: boolean
}>

type CrewPanelProps = Readonly<{
  rows: readonly Member[]
  total: number
  activeOnly: boolean
  archived: boolean
  query: string
  busy: boolean
  more: boolean
  change: (q: string, archived: boolean) => void
  load: () => void
  focus: (id: string) => void
}>

type CrewSnapshot = Readonly<{ rows: readonly Member[]; total: number; more: boolean }>

const memberName = (member: Member) => member.name.trim() || '未命名成员'

function avatarText(member: Member): string {
  const first = Array.from(member.name.trim())[0]
  return first ? first.toUpperCase() : '—'
}

function memberMeta(member: Member): string {
  const parts = [member.role.trim(), member.state.trim()].filter(Boolean)
  return parts.length > 0 ? parts.join(' · ') : '未报告'
}

const memberAction = (member: Member) => member.action?.trim() || '未报告当前动作'

function emptyMessage(query: string, activeOnly: boolean, archived: boolean): string {
  if (query.trim()) return '没有找到匹配的成员。'
  if (archived) return '当前没有已归档的成员。'
  return activeOnly ? '当前没有在办成员。' : '当前没有成员。'
}

const pillClass = (isOn: boolean) => `filter-pill${isOn ? ' is-on' : ''}`

export function CrewPanel({
  rows,
  total,
  activeOnly,
  archived,
  query,
  busy,
  more,
  change,
  load,
  focus,
}: CrewPanelProps) {
  const [draftQuery, setDraftQuery] = React.useState(query)
  const [snapshot, setSnapshot] = React.useState<CrewSnapshot>({ rows, total, more })
  const composingRef = React.useRef(false)
  const lastEmittedRef = React.useRef(query)

  React.useEffect(() => {
    if (busy) return
    setSnapshot((previous) =>
      previous.rows === rows && previous.total === total && previous.more === more
        ? previous
        : { rows, total, more },
    )
  }, [busy, rows, total, more])

  React.useEffect(() => {
    if (composingRef.current || query === lastEmittedRef.current) return
    lastEmittedRef.current = query
    setDraftQuery(query)
  }, [query])

  const shown = busy ? snapshot : { rows, total, more }
  const shownRows = shown.rows
  const emitQuery = (nextQuery: string) => {
    if (nextQuery === lastEmittedRef.current) return
    lastEmittedRef.current = nextQuery
    change(nextQuery, archived)
  }
  const handleQueryChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const nextQuery = event.currentTarget.value
    setDraftQuery(nextQuery)
    const nativeEvent = event.nativeEvent
    const composing =
      composingRef.current || ('isComposing' in nativeEvent && (nativeEvent as InputEvent).isComposing)
    if (!composing) emitQuery(nextQuery)
  }
  const handleCompositionEnd = (event: React.CompositionEvent<HTMLInputElement>) => {
    composingRef.current = false
    const nextQuery = event.currentTarget.value
    setDraftQuery(nextQuery)
    emitQuery(nextQuery)
  }
  const handleSearchKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter' || composingRef.current || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
  }
  const handleArchiveChange = (nextArchived: boolean) => {
    if (nextArchived === archived) return
    change(draftQuery, nextArchived)
  }

  let statusText = `${activeOnly ? '仅看在办 · ' : ''}已显示 ${shownRows.length} / 共 ${shown.total} 位`
  if (busy) {
    statusText =
      shownRows.length > 0
        ? `正在更新成员列表，暂时保留上次结果 · 已显示 ${shownRows.length} / 共 ${shown.total} 位`
        : '正在更新成员列表…'
  }

  return (
    <section
      aria-label={activeOnly ? '在办成员列表' : archived ? '归档成员列表' : '成员列表'}
      aria-busy={busy}
    >
      <div className="panel-tools" role="group" aria-label="成员筛选与搜索">
        {!activeOnly && (
          <div className="pill-filter" role="group" aria-label="成员范围">
            <button
              type="button"
              className={pillClass(!archived)}
              aria-pressed={!archived}
              onClick={() => handleArchiveChange(false)}
            >
              在场
            </button>
            <button
              type="button"
              className={pillClass(archived)}
              aria-pressed={archived}
              onClick={() => handleArchiveChange(true)}
            >
              归档
            </button>
          </div>
        )}
        <div className="search-box">
          <input
            type="search"
            value={draftQuery}
            onChange={handleQueryChange}
            onCompositionStart={() => {
              composingRef.current = true
            }}
            onCompositionEnd={handleCompositionEnd}
            onKeyDown={handleSearchKeyDown}
            placeholder="搜索姓名、角色或实例 ID"
            aria-label="搜索成员"
            autoComplete="off"
            spellCheck={false}
          />
        </div>
      </div>
      {shownRows.length > 0 ? (
        <div className="crew-list">
          {shownRows.map((member) => (
            <button key={member.id} type="button" className="crew-row" onClick={() => focus(member.id)}>
              <span className="avatar" aria-hidden="true">
                {avatarText(member)}
              </span>
              <span className="crew-copy">
                <span className="crew-line">
                  <span className="crew-name">{memberName(member)}</span>
                  <span className="crew-meta">{memberMeta(member)}</span>
                </span>
                <span className="crew-action">{memberAction(member)}</span>
              </span>
              <span className="crew-tail">{member.waiting ? '等待授权' : ''}</span>
            </button>
          ))}
        </div>
      ) : busy ? null : (
        <p className="crew-action">{emptyMessage(query, activeOnly, archived)}</p>
      )}
      <div className="crew-tail">
        <span className="count-chip" role="status" aria-live="polite">
          {statusText}
        </span>
        {shown.more && (
          <button type="button" className="mini-btn" onClick={load} disabled={busy}>
            加载更多
          </button>
        )}
      </div>
    </section>
  )
}
