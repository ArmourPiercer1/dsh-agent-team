import * as React from 'react'
import type { LegacyTeamSummary } from '@dsh-agent-team/contracts'
import { HISTORY_STYLES } from './history-theme.ts'
import { reason } from './gateway.ts'

type HistoryProps = {
  workspace: string
  page(after?: number): Promise<{
    items: readonly { team: string; name: string; leaderSessionId: string }[]
    total: number
    nextAfter: number | null
  }>
  open(team: string): Promise<void>
  archived?(workspace: string): Promise<readonly LegacyTeamSummary[]>
  openArchived?(sessionId: string): Promise<void>
  newTeam(): void
}

type HistoryPage = Awaited<ReturnType<HistoryProps['page']>>
type HistoryEntry = HistoryPage['items'][number]

type InitialStatus = 'loading' | 'ready' | 'error'

type HistoryState = {
  readonly items: readonly HistoryEntry[]
  readonly total: number
  readonly nextAfter: number | null
  readonly status: InitialStatus
  readonly loadingMore: boolean
  readonly moreFailed: boolean
}

type ArchiveState =
  | { readonly status: 'loading'; readonly items: readonly LegacyTeamSummary[] }
  | { readonly status: 'ready'; readonly items: readonly LegacyTeamSummary[] }
  | { readonly status: 'error'; readonly items: readonly LegacyTeamSummary[]; readonly error: string }

const EMPTY_ARCHIVED = async (): Promise<readonly LegacyTeamSummary[]> => []
const UNAVAILABLE_ARCHIVE_OPEN = async (): Promise<void> => {
  throw new Error('TEAM_ARCHIVE_UNAVAILABLE')
}

const INITIAL_STATE: HistoryState = {
  items: [],
  total: 0,
  nextAfter: null,
  status: 'loading',
  loadingMore: false,
  moreFailed: false,
}

function appendUnique(
  existing: readonly HistoryEntry[],
  incoming: readonly HistoryEntry[],
): readonly HistoryEntry[] {
  const seen = new Set(existing.map((item) => item.team))
  const additions: HistoryEntry[] = []

  for (const item of incoming) {
    if (seen.has(item.team)) {
      continue
    }
    seen.add(item.team)
    additions.push(item)
  }

  return additions.length === 0 ? existing : [...existing, ...additions]
}

function readNextAfter(value: number | null, previous?: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null
  }
  if (previous !== undefined && value === previous) {
    return null
  }
  return value
}

function normalizeSearch(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

function archivedName(item: LegacyTeamSummary): string {
  return (typeof item.name === 'string' ? item.name.trim() : '') || '未命名团队'
}

function archivedDate(value: string): string {
  if (typeof value !== 'string' || !value.trim()) return '未知时间'
  const time = Date.parse(value)
  if (!Number.isFinite(time)) return value
  try {
    return new Intl.DateTimeFormat('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(time)
  } catch {
    return value
  }
}

function matchesArchived(item: LegacyTeamSummary, query: string): boolean {
  if (!query) return true
  return [item.name, item.rootSessionId, item.workspace, item.createdAt, item.blueprintId].some(
    (value) => normalizeSearch(String(value ?? '')).includes(query),
  )
}

export function History(props: HistoryProps) {
  return <HistoryView key={props.workspace} {...props} />
}

function usePages(page: HistoryProps['page']) {
  const [state, set] = React.useState(INITIAL_STATE)
  const current = React.useRef(0)
  const busy = React.useRef(false)
  const load = React.useCallback(
    async (after?: number) => {
      if (busy.current) return
      busy.current = true
      const ticket = ++current.current
      set((s) => (after === undefined ? INITIAL_STATE : { ...s, loadingMore: true, moreFailed: false }))
      try {
        const result = await page(after)
        if (current.current !== ticket) return
        set((s) => ({
          items: appendUnique(after === undefined ? [] : s.items, result.items),
          total: result.total,
          nextAfter: readNextAfter(result.nextAfter, after),
          status: 'ready',
          loadingMore: false,
          moreFailed: false,
        }))
      } catch {
        if (current.current !== ticket) return
        set((s) =>
          after === undefined
            ? { ...INITIAL_STATE, status: 'error' }
            : { ...s, loadingMore: false, moreFailed: true },
        )
      } finally {
        if (current.current === ticket) busy.current = false
      }
    },
    [page],
  )
  React.useEffect(() => {
    void load()
    return () => {
      current.current++
      busy.current = false
    }
  }, [load])
  return {
    state,
    loadInitial: () => void load(),
    loadMore: () => {
      if (state.nextAfter !== null) void load(state.nextAfter)
    },
  }
}

function useArchived(
  archived: (workspace: string) => Promise<readonly LegacyTeamSummary[]>,
  workspace: string,
) {
  const [state, set] = React.useState<ArchiveState>({ status: 'loading', items: [] })
  const current = React.useRef(0)
  const load = React.useCallback(() => {
    const ticket = ++current.current
    set({ status: 'loading', items: [] })
    void archived(workspace).then(
      (items) => {
        if (current.current === ticket) set({ status: 'ready', items })
      },
      (error) => {
        if (current.current === ticket)
          set({ status: 'error', items: [], error: reason(error) })
      },
    )
  }, [archived, workspace])
  React.useEffect(() => {
    load()
    return () => {
      current.current++
    }
  }, [load])
  return { state, retry: load }
}

function HistoryToolbar({
  query,
  searchDisabled,
  countLabel,
  onQueryChange,
}: {
  query: string
  searchDisabled: boolean
  countLabel: string
  onQueryChange: (query: string) => void
}) {
  return (
    <div className="tm-hist__toolbar">
      <label className="tm-hist__search">
        <span className="tm-hist__visually-hidden">搜索已加载的团队</span>
        <input
          className="tm-hist__input"
          type="search"
          value={query}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          placeholder="搜索已加载的团队"
          autoComplete="off"
          spellCheck={false}
          disabled={searchDisabled}
        />
      </label>
      <span className="tm-hist__count" aria-live="polite">
        {countLabel}
      </span>
    </div>
  )
}

function HistoryRow({
  item,
  titleId,
  disabled,
  isOpening,
  hasOpenError,
  open,
}: {
  item: HistoryEntry
  titleId: string
  disabled: boolean
  isOpening: boolean
  hasOpenError: boolean
  open: (team: string) => Promise<void>
}) {
  return (
    <li className="tm-hist__item">
      <button
        type="button"
        className="tm-hist__team"
        aria-label={item.name}
        aria-describedby={titleId + '-detail-' + item.team}
        onClick={() => {
          void open(item.team)
        }}
        disabled={disabled}
        aria-busy={isOpening ? true : undefined}
      >
        <span className="tm-hist__identity">
          <span className="tm-hist__name">{item.name}</span>
          <span className="tm-hist__meta" id={titleId + '-detail-' + item.team}>
            Leader 会话：
            <code className="tm-hist__session">{item.leaderSessionId}</code>
          </span>
        </span>
        <span className="tm-hist__action">
          {isOpening ? '正在打开…' : hasOpenError ? '重试打开' : '打开 Leader'}
        </span>
      </button>
      {hasOpenError ? (
        <p className="tm-hist__open-error" role="alert">
          无法打开这个团队，请重试。
        </p>
      ) : null}
    </li>
  )
}

function ArchivedRow({
  item,
  titleId,
  disabled,
  isOpening,
  hasOpenError,
  open,
}: {
  item: LegacyTeamSummary
  titleId: string
  disabled: boolean
  isOpening: boolean
  hasOpenError: boolean
  open: (sessionId: string) => Promise<void>
}) {
  const name = archivedName(item)
  const detailId = titleId + '-archived-detail-' + item.rootSessionId
  const badgeId = titleId + '-archived-badge-' + item.rootSessionId
  return (
    <li className="tm-hist__item tm-hist__item--archived">
      <button
        type="button"
        className="tm-hist__team"
        aria-label={name}
        aria-describedby={badgeId + ' ' + detailId}
        onClick={() => {
          void open(item.rootSessionId)
        }}
        disabled={disabled}
        aria-busy={isOpening ? true : undefined}
      >
        <span className="tm-hist__identity">
          <span className="tm-hist__name-row">
            <span className="tm-hist__name">{name}</span>
            <span className="tm-hist__badge" id={badgeId}>
              已归档
            </span>
          </span>
          <span className="tm-hist__meta" id={detailId}>
            旧版根会话：
            <code className="tm-hist__session">{item.rootSessionId}</code>
          </span>
          <span className="tm-hist__meta tm-hist__meta--archived">
            工作区：{item.workspace || '未知工作区'}
          </span>
          <span className="tm-hist__meta tm-hist__meta--archived">
            <time dateTime={item.createdAt || undefined}>{archivedDate(item.createdAt)}</time>
            {' · '}蓝图 <code className="tm-hist__session">{item.blueprintId || '未知蓝图'}</code>
            {' · '}成员数 {typeof item.memberCount === 'number' ? item.memberCount : '未知'}
          </span>
        </span>
        <span className="tm-hist__action">
          {isOpening ? '正在打开…' : hasOpenError ? '重试打开' : '打开归档会话'}
        </span>
      </button>
      {hasOpenError ? (
        <p className="tm-hist__open-error" role="alert">
          无法打开这个归档团队，请重试。
        </p>
      ) : null}
    </li>
  )
}

function HistoryResults({
  state,
  visibleItems,
  titleId,
  openingTeam,
  openErrorTeam,
  loadInitial,
  handleNewTeam,
  clearSearch,
  handleOpen,
  archive,
  visibleArchived,
  loadArchive,
  openingArchived,
  openErrorArchived,
  handleOpenArchived,
}: {
  state: HistoryState
  visibleItems: readonly HistoryEntry[]
  titleId: string
  openingTeam: string | null
  openErrorTeam: string | null
  loadInitial: () => void
  handleNewTeam: () => void
  clearSearch: () => void
  handleOpen: (team: string) => Promise<void>
  archive: ArchiveState
  visibleArchived: readonly LegacyTeamSummary[]
  loadArchive: () => void
  openingArchived: string | null
  openErrorArchived: string | null
  handleOpenArchived: (sessionId: string) => Promise<void>
}) {
  const archiveItems = archive.status === 'ready' ? archive.items : []
  const showArchive = archive.status === 'error' || archiveItems.length > 0

  const searchEmpty = (
    <div className="tm-hist__empty">
      <p className="tm-hist__empty-title">没有找到已加载的团队</p>
      <p className="tm-hist__empty-text">
        {state.nextAfter !== null
          ? '可以换个关键词，或加载更早的团队后继续搜索。'
          : '可以换个关键词再试试。'}
      </p>
      <button type="button" className="tm-hist__button tm-hist__clear" onClick={clearSearch}>
        清除搜索
      </button>
    </div>
  )

  const newList = (
    <ul className="tm-hist__list" aria-label="已加载的历史团队">
      {visibleItems.map((item) => {
        const isOpening = openingTeam === item.team
        const hasOpenError = !isOpening && openErrorTeam === item.team

        return (
          <HistoryRow
            key={item.team}
            item={item}
            titleId={titleId}
            disabled={openingTeam !== null}
            isOpening={isOpening}
            hasOpenError={hasOpenError}
            open={handleOpen}
          />
        )
      })}
    </ul>
  )

  const renderNew = (grouped: boolean) => {
    if (state.status === 'loading') {
      return (
        <div className="tm-hist__state" role="status">
          <span className="tm-hist__spinner" aria-hidden="true" />
          <span>正在加载历史团队…</span>
        </div>
      )
    }
    if (state.status === 'error') {
      return (
        <div className="tm-hist__state tm-hist__state--error">
          <p className="tm-hist__state-text" role="alert">
            历史团队暂时无法加载。
          </p>
          <button type="button" className="tm-hist__button tm-hist__retry" onClick={loadInitial}>
            重试
          </button>
        </div>
      )
    }
    if (state.items.length === 0) {
      if (grouped) {
        return (
          <div className="tm-hist__empty tm-hist__empty--group">
            <p className="tm-hist__empty-title">还没有新版团队</p>
            <p className="tm-hist__empty-text">当前工作区创建新版团队后，会显示在这里。</p>
            <button
              type="button"
              className="tm-hist__button tm-hist__button--primary"
              onClick={handleNewTeam}
              disabled={openingTeam !== null}
            >
              新建团队
            </button>
          </div>
        )
      }
      return (
        <div className="tm-hist__empty">
          <p className="tm-hist__empty-title">还没有历史团队</p>
          <p className="tm-hist__empty-text">当前工作区创建团队后，会显示在这里。</p>
          <button
            type="button"
            className="tm-hist__button tm-hist__button--primary"
            onClick={handleNewTeam}
            disabled={openingTeam !== null}
          >
            新建团队
          </button>
        </div>
      )
    }
    if (visibleItems.length === 0) {
      if (grouped) {
        return (
          <div className="tm-hist__empty tm-hist__empty--group">
            <p className="tm-hist__empty-title">没有找到匹配的新版团队</p>
            <p className="tm-hist__empty-text">可以换个关键词再试试。</p>
          </div>
        )
      }
      return searchEmpty
    }
    return newList
  }

  if (!showArchive) {
    return <div className="tm-hist__results">{renderNew(false)}</div>
  }

  if (
    archive.status === 'ready' &&
    state.status === 'ready' &&
    state.items.length + archiveItems.length > 0 &&
    visibleItems.length + visibleArchived.length === 0
  ) {
    return <div className="tm-hist__results">{searchEmpty}</div>
  }

  const archiveContent =
    archive.status === 'error' ? (
      <div className="tm-hist__state tm-hist__state--error">
        <p className="tm-hist__state-text" role="alert">
          旧版团队暂时无法加载。{archive.error}
        </p>
        <button type="button" className="tm-hist__button tm-hist__retry" onClick={loadArchive}>
          重试
        </button>
      </div>
    ) : visibleArchived.length === 0 ? (
      <div className="tm-hist__empty tm-hist__empty--group">
        <p className="tm-hist__empty-title">没有找到匹配的旧版团队</p>
        <p className="tm-hist__empty-text">可以换个关键词再试试。</p>
      </div>
    ) : (
      <ul className="tm-hist__list" aria-label="旧版团队（已归档）">
        {visibleArchived.map((item) => {
          const isOpening = openingArchived === item.rootSessionId
          const hasOpenError = !isOpening && openErrorArchived === item.rootSessionId

          return (
            <ArchivedRow
              key={item.rootSessionId}
              item={item}
              titleId={titleId}
              disabled={openingArchived !== null}
              isOpening={isOpening}
              hasOpenError={hasOpenError}
              open={handleOpenArchived}
            />
          )
        })}
      </ul>
    )

  return (
    <div className="tm-hist__results tm-hist__results--grouped">
      <section className="tm-hist__group" aria-labelledby={titleId + '-new-group'}>
        <header className="tm-hist__group-header">
          <h3 className="tm-hist__group-title" id={titleId + '-new-group'}>
            新版团队
          </h3>
          <span className="tm-hist__group-count">已载入 {state.items.length} 个</span>
        </header>
        {renderNew(true)}
      </section>
      <section className="tm-hist__group" aria-labelledby={titleId + '-archived-group'}>
        <header className="tm-hist__group-header">
          <h3 className="tm-hist__group-title" id={titleId + '-archived-group'}>
            旧版团队（已归档）
          </h3>
          <span className="tm-hist__group-count">
            {archive.status === 'error' ? '暂时无法加载' : `已载入 ${archiveItems.length} 个`}
          </span>
        </header>
        {archiveContent}
      </section>
    </div>
  )
}

function HistoryFooter({
  state,
  loadMore,
  grouped = false,
}: {
  state: HistoryState
  loadMore: () => void
  grouped?: boolean
}) {
  return (
    <footer className="tm-hist__footer">
      {state.moreFailed ? (
        <p className="tm-hist__more-error" role="alert">
          更早的团队暂时无法加载。
        </p>
      ) : null}
      {state.nextAfter !== null ? (
        <button
          type="button"
          className="tm-hist__button tm-hist__more"
          onClick={loadMore}
          disabled={state.loadingMore}
        >
          {state.loadingMore ? '正在加载…' : state.moreFailed ? '重试加载更早的团队' : '加载更早的团队'}
        </button>
      ) : (
        <p className="tm-hist__end">
          {grouped ? `新版团队已加载全部 ${state.total} 个` : `已加载全部 ${state.total} 个团队`}
        </p>
      )}
    </footer>
  )
}

function HistoryView({ workspace, page, open, archived, openArchived, newTeam }: HistoryProps) {
  const { state, loadInitial, loadMore } = usePages(page)
  const loadArchived = archived ?? EMPTY_ARCHIVED
  const openArchive = openArchived ?? UNAVAILABLE_ARCHIVE_OPEN
  const { state: archive, retry: loadArchive } = useArchived(loadArchived, workspace)
  const titleId = React.useId()
  const [query, setQuery] = React.useState('')
  const [openingTeam, setOpeningTeam] = React.useState<string | null>(null)
  const [openErrorTeam, setOpenErrorTeam] = React.useState<string | null>(null)
  const opening = React.useRef(false)
  const [openingArchived, setOpeningArchived] = React.useState<string | null>(null)
  const [openErrorArchived, setOpenErrorArchived] = React.useState<string | null>(null)
  const openingArchivedRef = React.useRef(false)
  async function handleOpen(team: string) {
    if (opening.current) return
    opening.current = true
    setOpeningTeam(team)
    setOpenErrorTeam(null)
    try {
      await open(team)
    } catch {
      setOpenErrorTeam(team)
    } finally {
      opening.current = false
      setOpeningTeam(null)
    }
  }

  async function handleOpenArchived(sessionId: string) {
    if (openingArchivedRef.current) return
    openingArchivedRef.current = true
    setOpeningArchived(sessionId)
    setOpenErrorArchived(null)
    try {
      await openArchive(sessionId)
    } catch {
      setOpenErrorArchived(sessionId)
    } finally {
      openingArchivedRef.current = false
      setOpeningArchived(null)
    }
  }

  function handleNewTeam() {
    if (!opening.current) newTeam()
  }

  const normalizedQuery = normalizeSearch(query.trim())
  const visibleItems =
    normalizedQuery.length === 0
      ? state.items
      : state.items.filter(
          (item) =>
            normalizeSearch(item.name).includes(normalizedQuery) ||
            normalizeSearch(item.team).includes(normalizedQuery) ||
            normalizeSearch(item.leaderSessionId).includes(normalizedQuery),
        )

  const archiveItems = archive.status === 'ready' ? archive.items : []
  const visibleArchived =
    normalizedQuery.length === 0
      ? archiveItems
      : archiveItems.filter((item) => matchesArchived(item, normalizedQuery))
  const hasArchived = archive.status === 'ready' && archive.items.length > 0

  const searchDisabled =
    (state.status !== 'ready' && archiveItems.length === 0) ||
    (state.items.length === 0 && archiveItems.length === 0)

  let countLabel = ''
  if (state.status === 'ready') {
    if (archive.status === 'ready' && archive.items.length > 0) {
      countLabel =
        normalizedQuery.length > 0
          ? `已显示 ${visibleItems.length} 个新版、${visibleArchived.length} 个旧版（已归档）`
          : `已载入 ${state.items.length} 个新版、${archive.items.length} 个旧版（已归档），新版共 ${state.total} 个`
    } else {
      countLabel =
        normalizedQuery.length > 0
          ? `已显示 ${visibleItems.length} 个，已载入 ${state.items.length} 个，共 ${state.total} 个`
          : `已载入 ${state.items.length} 个，共 ${state.total} 个`
    }
  } else if (archive.status === 'ready' && archive.items.length > 0) {
    countLabel =
      state.status === 'loading'
        ? `正在加载新版团队，已载入 ${archive.items.length} 个旧版（已归档）`
        : `已载入 ${archive.items.length} 个旧版（已归档），新版团队暂时无法加载`
  }

  return (
    <section className="tm-hist" aria-labelledby={titleId}>
      <style>{HISTORY_STYLES}</style>

      <header className="tm-hist__header">
        <div className="tm-hist__heading">
          <h2 id={titleId} className="tm-hist__title">
            历史团队
          </h2>
          <p className="tm-hist__subtitle">
            {hasArchived
              ? '仅显示当前工作区。旧版团队已归档，点击后仅打开其只读历史。'
              : '仅显示当前工作区。点击团队后进入其 Leader，不会打开其他成员。'}
          </p>
        </div>
        <button
          type="button"
          className="tm-hist__button tm-hist__button--primary"
          onClick={handleNewTeam}
          disabled={openingTeam !== null}
        >
          新建团队
        </button>
      </header>

      <HistoryToolbar
        query={query}
        searchDisabled={searchDisabled}
        countLabel={countLabel}
        onQueryChange={setQuery}
      />

      <HistoryResults
        state={state}
        visibleItems={visibleItems}
        titleId={titleId}
        openingTeam={openingTeam}
        openErrorTeam={openErrorTeam}
        loadInitial={loadInitial}
        handleNewTeam={handleNewTeam}
        clearSearch={() => setQuery('')}
        handleOpen={handleOpen}
        archive={archive}
        visibleArchived={visibleArchived}
        loadArchive={loadArchive}
        openingArchived={openingArchived}
        openErrorArchived={openErrorArchived}
        handleOpenArchived={handleOpenArchived}
      />

      {state.status === 'ready' && state.items.length > 0 ? (
        <HistoryFooter state={state} loadMore={loadMore} grouped={hasArchived} />
      ) : null}
    </section>
  )
}
