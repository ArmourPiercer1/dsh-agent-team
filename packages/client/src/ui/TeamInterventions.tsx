import * as React from 'react'
import { type Target, type Review, type Detail, rpc, reason } from './gateway.ts'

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

export function decisionLabel(row: Review) {
  return labels[row.status === 'consumed' ? row.execution : row.status]
}

type Props = { target: Target; row: Review; name: string; online: boolean; refresh(): void }

const deadlineFormat = new Intl.DateTimeFormat('zh-CN', {
  year: 'numeric',
  month: 'long',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

function Deadline({ value }: { value: number }) {
  const date = new Date(value)
  return (
    <time className="review-deadline" dateTime={date.toISOString()}>
      {deadlineFormat.format(date)} 前有效
    </time>
  )
}

// Make directional overrides and invisible characters visible in the review.
function literal(value: string) {
  return value.replace(
    /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/gu,
    char => '[U+' + char.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0') + ']',
  )
}

function Command({ detail }: { detail: Detail }) {
  const paths = (title: string, entries: readonly string[]) =>
    !entries.length ? null : (
      <>
        <dt>{title}</dt>
        <dd>
          {entries.map(entry => (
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
      value => {
        if (!controller.signal.aborted) {
          show(
            value && value.id === id && value.member === member && value.revision === revision ? value : null,
          )
        }
      },
      error => {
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
  return (
    <article className="dsh-team-review" aria-label={name + ' 的终端申请'}>
      <header>
        <strong>
          {name} · {row.tool}
        </strong>
        {!closed && <span>{decisionLabel(row) ?? '等待确认'}</span>}
        {pending && !(open && detail) && <Deadline value={row.deadline} />}
        {pending && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={panel}
            disabled={busy}
            onClick={() => {
              show(undefined)
              setOpen(value => !value)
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
                <Deadline value={row.deadline} />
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
.dsh-team-review .review-deadline { max-width:100%; font-size:12px; line-height:1.5; font-variant-numeric:tabular-nums; overflow-wrap:anywhere; }
.dsh-team-review header .review-deadline { margin-right:0; }
.dsh-team-review dl { display:grid; grid-template-columns:max-content minmax(0,1fr); gap:6px 12px; margin:10px 0; }
.dsh-team-review dt { opacity:.75; }
.dsh-team-review dd { margin:0; }
.dsh-team-review code { display:block; white-space:pre-wrap; overflow-wrap:anywhere; font-size:12px; unicode-bidi:isolate; }
.dsh-team-review button { color:inherit; background:none; border:1px solid color-mix(in srgb,currentColor 22%,transparent); border-radius:8px; font:inherit; padding:4px 10px; cursor:pointer; }
.dsh-team-review .approve { background:var(--dsw-alias-label-primary,#15171a); color:var(--dsw-alias-bg-base,white); }
.dsh-team-review button:disabled { opacity:.5; cursor:default; }
.dsh-team-review button:focus-visible { outline:2px solid #4278ed; outline-offset:1px; }
`
