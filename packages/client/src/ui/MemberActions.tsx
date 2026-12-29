import { MemberPermissions } from './Status.tsx'
import * as React from 'react'
import { type Team, rpc } from './gateway.ts'

type Props = {
  team: Team
  member: { id: string; name: string; archived: boolean }
  online: boolean
  refresh(): void
}

export function MemberActions({ team, member, online, refresh }: Props) {
  const [confirm, setConfirm] = React.useState<number | null>(null)
  const [busy, setBusy] = React.useState(false)
  const [error, setError] = React.useState(false)
  const button = React.useRef<HTMLButtonElement>(null)
  const restore = member.archived
  const pending = confirm === team.revision && !restore
  const submit = async () => {
    if (busy || !online) return
    setError(false)
    if (!restore && !pending) {
      setConfirm(team.revision)
      return
    }
    setBusy(true)
    try {
      const answer = await rpc('member-life', {
        workspace: team.workspace,
        team: team.team,
        member: member.id,
        revision: team.revision,
        operation: restore ? 'restore' : 'archive',
        requestId: crypto.getRandomValues(new Uint32Array(4)).join('-'),
      })
      if (answer.member !== member.id || answer.status !== (restore ? 'SETTLED' : 'ARCHIVED')) setError(true)
    } catch {
      setError(true)
    } finally {
      setBusy(false)
      setConfirm(null)
      refresh()
    }
  }
  return (
    <>
      {pending && <span role="status">归档将停止{member.name}的当前任务，并保留会话记录。</span>}
      {restore && <span>恢复后不会自动重跑任务。</span>}
      <button
        ref={button}
        type="button"
        className="mini-btn"
        disabled={!online || busy}
        onClick={() => void submit()}
      >
        {busy ? '正在更新…' : restore ? '恢复成员' : pending ? '确认归档' : '归档成员'}
      </button>
      {pending && !busy && (
        <button
          className="mini-btn"
          type="button"
          onClick={() => {
            setConfirm(null)
            button.current?.focus()
          }}
        >
          取消归档
        </button>
      )}
      {!restore && !pending && (
        <MemberPermissions key={member.id} target={{ team: team.team, workspace: team.workspace, member: member.id }}
          online={online && !busy} refresh={refresh} />
      )}
      {error && <span role="alert">未能确认成员状态，请刷新后核对。</span>}
    </>
  )
}
