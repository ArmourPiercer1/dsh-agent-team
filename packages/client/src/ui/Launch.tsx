import * as React from 'react'
import { CreateTeam } from './CreateTeam.tsx'
import { starter } from './starter.ts'
import { rpc, reason, toolNames, type Folder, type Preview, type Navigate } from './gateway.ts'
import { css } from './portal.ts'
import { History } from './History.tsx'

export function Launch({
  open,
  wide,
  requests,
}: {
  requests: Set<() => void>
  open: Navigate
  wide?: boolean
}) {
  const [dialog, show] = React.useState<'new' | 'history' | null>(null)
  React.useEffect(() => {
    const launch = () => show('new')
    requests.add(launch)
    return () => {
      requests.delete(launch)
    }
  }, [requests])
  return (
    <>
      <style>{css}</style>
      <div className="team-shortcuts" data-wide={!!wide}>
        <button className="team-launch" type="button" aria-label="新建团队" onClick={() => show('new')}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.6"
            aria-hidden="true"
          >
            <circle cx="9" cy="8" r="3.5" />
            <path d="M2.5 20v-1a6.5 5 0 0 1 13 0v1M19 6v8m-4-4h8" strokeLinecap="round" />
          </svg>
          {wide && '新建团队'}
        </button>
        {!dialog && (
          <button
            className="team-launch team-recent"
            type="button"
            aria-label="历史团队"
            title="历史团队"
            onClick={() => show('history')}
          >
            <svg
              width="17"
              height="17"
              viewBox="0 0 24 24"
              stroke="currentColor"
              fill="none"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M3 4v6h6M3.2 10a9 9 0 1 1 .9 6.1M12 7v5l3.5 2" />
            </svg>
          </button>
        )}
      </div>
      {dialog && <LaunchDialog initialHistory={dialog === 'history'} open={open} close={() => show(null)} />}
    </>
  )
}

type Dialog = { open: Navigate; close(): void }
function LaunchDialog({ open, close, initialHistory }: Dialog & {initialHistory:boolean}) {
  const dialog = React.useRef<HTMLDialogElement>(null)
  const [rows, folders] = React.useState<Folder[]>()
  const [workspace, choose] = React.useState('')
  const [history, browse] = React.useState(initialHistory)
  const [busy, pending] = React.useState(false)
  const [error, fail] = React.useState('')
  React.useEffect(() => {
    const node = dialog.current!
    node.showModal()
    let live = true
    rpc('workspaces', {}).then(
      (rows) => {
        if (!live) return
        choose((rows.find((w) => w.selected) ?? rows[0])?.path ?? '')
        folders(rows)
      },
      (e) => {
        if (live) fail(reason(e))
      },
    )
    return () => {
      live = false
      node.close()
    }
  }, [])
  const page = React.useCallback((after?: number) => rpc('list', { workspace, after }), [workspace])
  const revisit = React.useCallback(
    async (team: string) => {
      const session = await rpc('open', { workspace, team })
      await open(session.sessionId)
      close()
    },
    [workspace, open, close],
  )
  return (
    <dialog
      aria-label={history ? '历史团队' : '新建团队'}
      ref={dialog}
      className="team-portal"
      onCancel={(e) => {
        e.preventDefault()
        if (!busy) close()
      }}
    >
      {rows && rows.length > 1 && (
        <label>
          选择工作区
          <select disabled={busy} value={workspace} onChange={(e) => choose(e.target.value)}>
            {rows.map((w) => (
              <option key={w.path} value={w.path}>
                {w.path}
              </option>
            ))}
          </select>
        </label>
      )}
      {workspace ? (
        history ? (
          <>
            <History
              key={workspace}
              workspace={workspace}
              page={page}
              open={revisit}
              newTeam={() => browse(false)}
            />
            <div className="tc-actions">
              <button className="tc-button" onClick={close}>
                关闭
              </button>
            </div>
          </>
        ) : (
          <Setup
            open={open}
            close={close}
            key={workspace}
            workspace={workspace}
            busy={busy}
            pending={pending}
            history={() => browse(true)}
          />
        )
      ) : (
        <>
          <h2>新建团队</h2>
          <p role="status">{error || (rows ? '请先添加工作区。' : '正在读取工作区…')}</p>
          <button onClick={close}>返回</button>
        </>
      )}
    </dialog>
  )
}

function Setup({
  open,
  close,
  workspace,
  busy,
  pending,
  history,
}: Dialog & {
  workspace: string
  busy: boolean
  pending(value: boolean): void
  history(): void
}) {
  const [plan, set] = React.useState<Preview>()
  const [source, select] = React.useState<string>(starter)
  const [error, fail] = React.useState('')
  const input = React.useRef<HTMLInputElement>(null)
  const current = React.useRef(0)
  React.useEffect(() => {
    const token = ++current.current
    fail('')
    set(undefined)
    rpc('preview', { source, workspace }).then(
      (value) => {
        if (token === current.current) set(value)
      },
      (e) => {
        if (token === current.current) fail(reason(e))
      },
    )
    return () => {
      current.current++
    }
  }, [workspace, source])
  async function create(digest: string, name: string) {
    pending(true)
    fail('')
    try {
      const team = await rpc('create', { source, workspace, digest, name })
      await open(team.sessionId, name + ' · Leader')
      close()
    } catch (e) {
      fail(reason(e))
    } finally {
      pending(false)
    }
  }
  async function load(file: File) {
    if (file.size > 900000) {
      fail('蓝图文件过大，请选择较小的文件。')
      return
    }
    pending(true)
    try {
      select(new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer()))
    } catch {
      fail('无法读取蓝图，请检查文件和编码。')
    } finally {
      pending(false)
    }
  }
  const choices = plan
    ? [
        {
          id: plan.digest,
          title: plan.title,
          roles: plan.roles.map((t) => ({
            title: t.role === 'leader' ? 'Leader' : t.title,
            model: t.provider + '/' + t.model,
            tools: t.role === 'leader' ? ['协调团队'] : toolNames(t.tools),
          })),
          warnings: [],
          errors: [],
        },
      ]
    : []
  return (
    <>
      <div className="team-launch-actions">
        <input
          ref={input}
          type="file"
          hidden
          accept=".md,.yaml,.yml"
          aria-label="导入蓝图文件"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void load(file)
            event.target.value = ''
          }}
        />
        <button disabled={busy} onClick={() => input.current?.click()}>
          导入蓝图
        </button>
        {source !== starter && (
          <button disabled={busy} onClick={() => select(starter)}>
            使用示例
          </button>
        )}
        <button disabled={busy} onClick={history}>
          历史团队
        </button>
      </div>
      {plan ? (
        <CreateTeam
          key={plan.digest}
          workspace={workspace}
          choices={choices}
          online
          busy={busy}
          error={error}
          cancel={close}
          create={create}
        />
      ) : (
        <>
          <h2>新建团队</h2>
          <p role="status">{error || '正在核对蓝图…'}</p>
          <button className="tc-button" onClick={close}>
            取消
          </button>
        </>
      )}
    </>
  )
}
