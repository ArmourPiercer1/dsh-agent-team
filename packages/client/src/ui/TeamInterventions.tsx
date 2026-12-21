import * as React from 'react'

type Folder = { path: string; selected: boolean }
type Target = { team: string; workspace: string }
type ToolInfo = {
  name: string
  executor: string
  access: 'allow' | 'ask' | 'deny' | null
  read: { root: string; except: string[] }[]
  write: { root: string; except: string[] }[]
}
type Role = { id: string; title: string; provider: string; model: string; tools: ToolInfo[] | null }
type Detail = {
  id: string
  member: string
  revision: number
  digest: string
  command: string
  cwd: string
  read: string[]
  write: string[]
}
type Review = {
  id: string
  requester: string
  revision: number
  generation: number
  tool: string
  summary: string
  deadline: number
  status: string
  execution: string
}
type EventItem = { id: string; at: number; kind: string; actor: string | null; member: string | null }
type Team = Target & {
  events: EventItem[]
  sampledAt: number
  samples: { at: number; active: number; waiting: number }[]
  reviews: {
    complete: boolean
    pendingCount: number | null
    resolvedCount: number | null
    pending: Review[]
    resolved: Review[]
  }
  roles: (Role & { remaining: number })[]
  members: { id: string; template: string; status: string; generation: number; waiting: boolean }[]
  name: string
  leaderSessionId: string
  description: string
  blueprintRevision: string
  generation: number
  revision: number
  blueprint: string
  backend: string
  remaining: number
}
type Opened = { sessionId: string; team: string }
type Page = {
  items: { team: string; name: string; leaderSessionId: string }[]
  total: number
  nextAfter: number | null
}
type Requests = {
  workspaces: [{ sessionId?: string }, Folder[]]
  list: [{ workspace: string; after?: number }, Page]
  identify: [{ sessionId: string }, Target | null]
  show: [Target, Team]
  review: [Target & { member: string; id: string }, Detail | null]
  decide: [
    Target & { member: string; id: string; revision: number; digest: string; decision: 'approve' | 'deny' },
    { id: string; status: string },
  ]
  open: [Target & { member?: string }, Opened]
}
const errors: Record<string, string> = {
  TEAM_MEMBERS_CHANGED: '团队成员或可用名额已变化，请刷新后重试。',
  TEAM_OWNER_REQUIRED: '请用有权管理团队的设备重新连接。',
  TEAM_POLICY_UNAVAILABLE: '蓝图需要当前环境无法提供的工具或权限，请核对配置。',
  TEAM_WORKSPACE_UNAVAILABLE: '找不到这个工作区，请重新选择。',
  TEAM_MODEL_REQUIRED: '请先在 DSH 里选择一个默认模型。',
  TEAM_MODEL_PROVIDER_UNAVAILABLE: '请先在 DSH 中配置蓝图要求的模型服务。',
}
const reason = (e: unknown) => (e instanceof Error && errors[e.message]) || '暂时无法完成操作，请刷新后重试。'
async function rpc<K extends keyof Requests>(
  action: K,
  data: Requests[K][0],
  signal?: AbortSignal,
): Promise<Requests[K][1]> {
  const res = await fetch('/dsh-agent-team/v040', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, data }),
  })
  if (res.status === 401 || res.status === 403) throw new Error('TEAM_OWNER_REQUIRED')
  const reply = await res.json()
  if (!res.ok || !Object.hasOwn(reply, 'value')) throw new Error(reply.error)
  return reply.value
}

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
function sessionFeeds(activate: (id: string) => void) {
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

const labels: Record<string, string> = {
  pending: '等待你裁决',
  approved: '已允许，尚未执行',
  denied: '已拒绝',
  expired: '已过期',
  revoked: '已撤回',
  consumed: '已领取',
  'not-started': '尚未启动',
  preparing: '准备执行',
  started: '执行中',
  succeeded: '执行成功',
  failed: '执行失败',
  unknown: '执行结果待确认',
}

type Props = { target: Target; row: Review; name: string; online: boolean; refresh(): void }

// Make directional overrides and invisible characters visible in the review.
function literal(value: string) {
  return value.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu,
    (char) => '[U+' + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + ']',
  )
}

function Command({ detail }: { detail: Detail }) {
  const paths = (title: string, entries: string[]) =>
    !entries.length ? null : (
      <>
        <dt>{title}</dt>
        <dd>
          {entries.map((entry) => (
            <code key={entry} dir="ltr">
              {literal(entry)}
            </code>
          ))}
        </dd>
      </>
    )
  return (
    <>
      <dl>
        <dt>命令</dt>
        <dd>
          <code dir="ltr">{literal(detail.command)}</code>
        </dd>
        <dt>工作目录</dt>
        <dd>
          <code dir="ltr">{literal(detail.cwd)}</code>
        </dd>
        {paths('额外读取', detail.read)}
        {paths('额外写入', detail.write)}
      </dl>
      <p>命令将在独立终端执行一次。请同时核对它调用的脚本和申请范围。</p>
    </>
  )
}

export function Intervention({ target, row, name, online, refresh }: Props) {
  const [open, setOpen] = React.useState(false)
  const [detail, show] = React.useState<Detail | null>()
  const [busy, setBusy] = React.useState(false)
  const [notice, report] = React.useState('')
  const [closed, finish] = React.useState(false)
  const { team, workspace } = target
  const { id, requester: member, revision, status } = row
  const panel = React.useId()
  const lock = React.useRef(false)
  const pending = status === 'pending' && !closed
  React.useEffect(() => {
    if (!open || !pending || !online) return
    const controller = new AbortController()
    show(undefined)
    report('')
    rpc('review', { team, workspace, member, id }, controller.signal).then(
      (value) => {
        if (!controller.signal.aborted) {
          show(
            value && value.id === id && value.member === member && value.revision === revision ? value : null,
          )
        }
      },
      (error) => {
        if (!controller.signal.aborted) report(reason(error))
      },
    )
    return () => controller.abort()
  }, [open, pending, team, workspace, id, member, revision, online])
  async function submit(decision: 'approve' | 'deny') {
    if (lock.current || !online || !pending || !detail || detail.revision !== revision || detail.id !== id)
      return
    lock.current = true
    setBusy(true)
    try {
      const result = await rpc('decide', {
        team,
        workspace,
        member,
        id,
        revision,
        digest: detail.digest,
        decision,
      })
      finish(true)
      report(
        result.status === 'stale' ? '该请求的状态已改变，正在刷新。' : (labels[result.status] ?? '已提交'),
      )
    } catch {
      show(undefined)
      setOpen(false)
      report('提交结果待确认，请核对更新后的状态。')
    } finally {
      lock.current = false
      setBusy(false)
      refresh()
    }
  }
  const outcome = status === 'consumed' ? row.execution : status
  return (
    <article className="dsh-team-review" aria-label={name + ' 的终端申请'}>
      <header>
        <strong>
          {name} · {row.tool}
        </strong>
        {!closed && <span>{labels[outcome] ?? '等待确认'}</span>}
        {pending && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            disabled={busy}
            onClick={() => {
              show(undefined)
              setOpen((value) => !value)
            }}
          >
            {open ? '收起申请' : '查看申请'}
          </button>
        )}
      </header>
      {pending && open && (
        <div id={panel}>
          {detail ? (
            <>
              <Command detail={detail} />
              <footer>
                <time dateTime={new Date(row.deadline).toISOString()}>
                  {new Date(row.deadline).toLocaleTimeString('zh-CN')} 前有效
                </time>
                <button type="button" disabled={busy || !online} onClick={() => void submit('deny')}>
                  拒绝
                </button>
                <button
                  type="button"
                  disabled={busy || !online}
                  className="approve"
                  onClick={() => void submit('approve')}
                >
                  允许一次
                </button>
              </footer>
            </>
          ) : (
            !notice && <p role="status">{detail === null ? '申请已失效或已处理。' : '正在核对申请…'}</p>
          )}
        </div>
      )}
      {notice && <p role="status">{notice}</p>}
    </article>
  )
}

export const reviewStyles = `
.team-dock-wrap { width:min(914px,calc(100% - 32px)); margin-inline:auto; }
.dsh-team-reviews { min-width:0; width:100%; font-size:13px; text-align:left; color:inherit; }
.team-dock-wrap .dsh-team-reviews { max-height:min(36vh,310px); overflow-y:auto; overscroll-behavior:contain; }
.dsh-team-review { min-width:0; padding:10px 12px; border:1px solid color-mix(in srgb,currentColor 14%,transparent); border-radius:12px; margin:4px 0; overflow-wrap:anywhere; }
.dsh-team-review:has(button) { border-color:color-mix(in srgb,#f5a400 48%,transparent); background:color-mix(in srgb,#f5a400 5%,transparent); }
.dsh-team-review header,.dsh-team-review footer { display:flex; align-items:center; gap:8px; flex-wrap:wrap; }
.dsh-team-review header strong,.dsh-team-review time { margin-right:auto; }
.dsh-team-review p,.dsh-team-review time,.dsh-team-review header span { font-size:12px; opacity:.82; }
.dsh-team-review dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 12px; margin:10px 0; }
.dsh-team-review dt { opacity:.75; }
.dsh-team-review dd { margin:0; }
.dsh-team-review code { display:block; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; unicode-bidi:isolate; }
.dsh-team-review button { color:inherit; background:none; border:1px solid color-mix(in srgb,currentColor 22%,transparent); border-radius:8px; font:inherit; padding:4px 10px; cursor:pointer; }
.dsh-team-review .approve { background:var(--dsw-alias-label-primary,#15171a); color:var(--dsw-alias-bg-base,white); }
.dsh-team-review button:disabled { opacity:.5; cursor:default; }
.dsh-team-review button:focus-visible { outline:2px solid #4278ed; outline-offset:1px; }
`

const statuses: Record<string, string> = {
  CREATED: '空闲',
  RUNNING: '工作中',
  SETTLED: '已完成',
  ARCHIVED: '已归档',
  DISPOSED: '已停止',
}

export function people(team: Team) {
  const roles = new Map(team.roles.map((role) => [role.id, role]))
  const counts = new Map<string, number>()
  return team.members.map(({ id, template, status, waiting }) => {
    const role = roles.get(template)
    const index = (counts.get(template) ?? 0) + 1
    counts.set(template, index)
    const title = role?.title ?? template
    return {
      id,
      name: title + ' ' + index,
      role: role?.model ?? template,
      state: waiting ? '等待授权' : (statuses[status] ?? status),
      waiting,
      archived: status === 'ARCHIVED' || status === 'DISPOSED',
      active: status === 'RUNNING' || waiting,
      action: !waiting && status === 'CREATED' ? '等待分配工作' : undefined,
    }
  })
}

type Open = (sessionId: string) => void

function ExistingTeams({ open }: { open: Open }) {
  const [workspace, select] = React.useState('')
  const [teams, set] = React.useState<Page['items']>()
  const [error, fail] = React.useState('')
  const dialog = React.useRef<HTMLDialogElement>(null)
  async function browse() {
    fail('')
    dialog.current?.showModal()
    try {
      const folders = await rpc('workspaces', {})
      const folder = folders.find((row) => row.selected) ?? folders[0]
      if (!folder) throw Error('TEAM_WORKSPACE_UNAVAILABLE')
      select(folder.path)
      set((await rpc('list', { workspace: folder.path })).items)
    } catch (e) {
      fail(reason(e))
    }
  }
  async function choose(team: string) {
    try {
      const { sessionId } = await rpc('open', { workspace, team })
      dialog.current?.close()
      open(sessionId)
    } catch (e) {
      fail(reason(e))
    }
  }
  return (
    <>
      <button type="button" onClick={() => void browse()}>
        历史团队
      </button>
      <dialog aria-label="历史团队" ref={dialog}>
        <h2>历史团队</h2>
        {error && <p role="alert">{error}</p>}
        {teams?.length === 0 && <p>本工作区还没有团队。</p>}
        {teams?.map((item) => (
          <p key={item.team}>
            <button type="button" onClick={() => void choose(item.team)}>
              {item.name}
            </button>
          </p>
        ))}
        <button type="button" onClick={() => dialog.current?.close()}>
          关闭
        </button>
      </dialog>
    </>
  )
}

type ScopeProps = {
  sessionId: string
  dock?: boolean
  feeds: ReturnType<typeof sessionFeeds>
  open: Open
  occupy?(sessionId: string): () => void
}

function TeamScope({ sessionId, dock, feeds, open, occupy }: ScopeProps) {
  const feed = React.useMemo(() => feeds(sessionId), [feeds, sessionId])
  const { team, online, syncing, error } = React.useSyncExternalStore(feed.subscribe, feed.current)
  const [problem, fail] = React.useState('')
  const [selected, select] = React.useState('')
  React.useLayoutEffect(() => occupy?.(sessionId), [occupy, sessionId])
  if (!team) {
    if (dock) return null
    if (!online)
      return (
        <p role="status">
          {error} <button onClick={feed.refresh}>重试</button>
        </p>
      )
    return <p role="status">{team === null ? '请从历史团队打开团队会话。' : '正在读取团队…'}</p>
  }
  const { leaderSessionId, name, reviews } = team
  const leader = leaderSessionId === sessionId
  if (dock && leader && reviews.pending.length === 0) return null
  const members = people(team)
  const visit = async (member?: string) => {
    try {
      const result = await rpc('open', { workspace: team.workspace, team: team.team, member })
      open(result.sessionId)
    } catch (e) {
      fail(reason(e))
    }
  }
  const rows = (items: Review[]) =>
    items.map((row) => (
      <Intervention
        key={row.id + '/' + row.revision}
        target={team}
        row={row}
        refresh={feed.refresh}
        online={online}
        name={members.find((m) => m.id === row.requester)?.name ?? '团队成员'}
      />
    ))
  return (
    <div className={dock ? 'team-dock-wrap' : 'dsh-team-board'}>
      <style>{reviewStyles + boardStyles}</style>
      {!leader && (
        <button type="button" onClick={() => void visit()}>
          返回 Leader
        </button>
      )}
      {!dock && (
        <header>
          <h2>{name}</h2>
          <button type="button" disabled={syncing} onClick={feed.refresh}>
            刷新
          </button>
        </header>
      )}
      {(problem || error) && <p role="status">{problem || error}</p>}
      {(!dock || reviews.pending.length > 0) && (
        <section className="dsh-team-reviews" aria-label="待我审批">
          {!dock && <h3>待裁决 {reviews.pendingCount ?? '暂不可用'}</h3>}
          {rows(reviews.pending)}
        </section>
      )}
      {!dock && (
        <>
          <section className="dsh-team-reviews" aria-label="已裁决">
            <h3>已裁决 {reviews.resolvedCount ?? '暂不可用'}</h3>
            {rows(reviews.resolved)}
          </section>
          <h3>成员列表</h3>
          {members.map((m) => (
            <button key={m.id} onClick={() => select(m.id)}>
              {m.name}
            </button>
          ))}
          {selected && <button onClick={() => void visit(selected)}>进入成员会话</button>}
        </>
      )}
    </div>
  )
}

const boardStyles = `
.dsh-team-board { width:min(960px,calc(100% - 36px)); margin:auto; padding:24px 0 72px;
  overflow-y:auto; max-height:var(--dsh-conversation-viewport-height,80vh); }
.dsh-team-board > header { display:flex; align-items:center; justify-content:space-between; }
.dsh-team-board > section { border-top:1px solid color-mix(in srgb,currentColor 12%,transparent); padding:16px 0; }
.dsh-team-board :is(h2,h3) { margin:8px 0; font-size:1.1em; }
.dsh-team-board > button { border-radius:10px; padding:8px 14px; color:inherit; background:color-mix(in srgb,currentColor 6%,transparent); }
`

type Slot =
  | 'conversation.composer'
  | 'conversation.view'
  | 'conversation.input.dock'
  | 'sidebar.footer.action'
type Options = { name: Slot; id: string; label?(): string; order: number }
type Slots = {
  inject(name: Slot, install: () => unknown): () => void
  register(
    options: {
      name: 'conversation.composer'
      priority: number
      select(props: { sessionId?: string; pendingInteraction?: unknown }): object | null
    },
    component: () => null,
  ): () => void
  register<T>(options: Options, component: (props: T) => React.ReactElement): unknown
}
type Client = {
  slots: Slots
  uiConversation: {
    views: {
      register(def: {
        target: string
        create(): { empty: boolean; replace(): boolean; apply(): boolean }
        isActive(snapshot: boolean): boolean
      }): () => void
    }
    binding(id: string): { activate(name: string): void }
  }
  uiWorkspace: { openSession(id: string): void }
}
type View = { sessionId: string; active?: boolean }
export function teamClient() {
  return {
    inject: ['slots', 'uiWorkspace', 'uiConversation'],
    apply(ctx: Client) {
      // Membership is verified by the server. Only activate this private view
      // target for a confirmed session; ordinary blank chats keep their hero.
      const presence = 'dsh-agent-team.presence'
      ctx.uiConversation.views.register({
        target: presence,
        create: () => ({ empty: false, replace: () => true, apply: () => true }),
        isActive: (ready) => ready,
      })
      const activate = (id: string) => ctx.uiConversation.binding(id).activate(presence)
      // Only while the native Team view is mounted. The host keeps the draft
      // alive and retains priority for outstanding native interactions.
      const occupy = (id: string) =>
        ctx.slots.inject('conversation.composer', () =>
          ctx.slots.register(
            {
              name: 'conversation.composer',
              priority: -20,
              select: ({ sessionId, pendingInteraction }) =>
                sessionId === id && pendingInteraction == null ? {} : null,
            },
            () => null,
          ),
        )
      const feeds = sessionFeeds(activate)
      const open = (id: string) => ctx.uiWorkspace.openSession(id)
      const view = 'conversation.view',
        dock = 'conversation.input.dock',
        sidebar = 'sidebar.footer.action'
      ctx.slots.inject(view, () =>
        ctx.slots.register<View>(
          { name: view, id: 'team', label: () => '团队', order: 20 },
          ({ sessionId, active }) =>
            active === false ? (
              <></>
            ) : (
              <TeamScope key={sessionId} sessionId={sessionId} feeds={feeds} open={open} occupy={occupy} />
            ),
        ),
      )
      ctx.slots.inject(dock, () =>
        ctx.slots.register<View>({ name: dock, id: 'team-dock', order: 20 }, ({ sessionId }) => (
          <TeamScope key={sessionId} sessionId={sessionId} feeds={feeds} open={open} dock />
        )),
      )
      ctx.slots.inject(sidebar, () =>
        ctx.slots.register({ name: sidebar, id: 'team-open', order: 15 }, () => (
          <ExistingTeams open={open} />
        )),
      )
    },
  }
}
