import * as React from 'react'
import { HISTORY_STYLES } from './history-theme.ts'

type HistoryProps = {
  workspace: string
  page(after?: number): Promise<{
    items: readonly { team: string; name: string; leaderSessionId: string }[]
    total: number
    nextAfter: number | null
  }>
  open(team: string): Promise<void>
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

export function History(props: HistoryProps) {
  return <HistoryView key={props.workspace} page={props.page} open={props.open} newTeam={props.newTeam} />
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
}) {
  return (
    <div className="tm-hist__results">
      {state.status === 'loading' ? (
        <div className="tm-hist__state" role="status">
          <span className="tm-hist__spinner" aria-hidden="true" />
          <span>正在加载历史团队…</span>
        </div>
      ) : state.status === 'error' ? (
        <div className="tm-hist__state tm-hist__state--error">
          <p className="tm-hist__state-text" role="alert">
            历史团队暂时无法加载。
          </p>
          <button type="button" className="tm-hist__button tm-hist__retry" onClick={loadInitial}>
            重试
          </button>
        </div>
      ) : state.items.length === 0 ? (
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
      ) : visibleItems.length === 0 ? (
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
      ) : (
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
      )}
    </div>
  )
}

function HistoryFooter({ state, loadMore }: { state: HistoryState; loadMore: () => void }) {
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
        <p className="tm-hist__end">已加载全部 {state.total} 个团队</p>
      )}
    </footer>
  )
}

function HistoryView({ page, open, newTeam }: Omit<HistoryProps, 'workspace'>) {
  const { state, loadInitial, loadMore } = usePages(page)
  const titleId = React.useId()
  const [query, setQuery] = React.useState('')
  const [openingTeam, setOpeningTeam] = React.useState<string | null>(null)
  const [openErrorTeam, setOpenErrorTeam] = React.useState<string | null>(null)
  const opening = React.useRef(false)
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

  const searchDisabled = state.status !== 'ready' || state.items.length === 0

  let countLabel = ''
  if (state.status === 'ready') {
    countLabel =
      normalizedQuery.length > 0
        ? `已显示 ${visibleItems.length} 个，已载入 ${state.items.length} 个，共 ${state.total} 个`
        : `已载入 ${state.items.length} 个，共 ${state.total} 个`
  }

  return (
    <section className="tm-hist" aria-labelledby={titleId}>
      <style>{HISTORY_STYLES}</style>

      <header className="tm-hist__header">
        <div className="tm-hist__heading">
          <h2 id={titleId} className="tm-hist__title">
            历史团队
          </h2>
          <p className="tm-hist__subtitle">仅显示当前工作区。点击团队后进入其 Leader，不会打开其他成员。</p>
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
      />

      {state.status === 'ready' && state.items.length > 0 ? (
        <HistoryFooter state={state} loadMore={loadMore} />
      ) : null}
    </section>
  )
}
