import * as React from 'react'
import { rpc, type MemberRights, type Right, type Target, type PermissionEdit } from './gateway.ts'

type Props = { target: Target & { member: string }; online: boolean; refresh(): void }
type Rule = MemberRights['tools'][number]['rules'][number]
const actionNames = { read: '读取', write: '写入', execute: '执行', web: '联网' } as const
const accessNames = { allow: '允许', ask: '需审批', deny: '禁止' } as const

function scope(rule: Rule) {
  if (rule.access) return accessNames[rule.access]
  if (!rule.regions?.length) return '没有可直接访问的路径'
  return rule.regions.map(({ root, except }) =>
    except.length ? root + '（不含 ' + except.join('、') + '）' : root).join('、')
}
function deny(action: Right): PermissionEdit['value'] {
  return action === 'read' || action === 'write' ? { allow: [], default: 'deny' } : 'deny'
}

export function MemberPermissions({ target, online, refresh }: Props) {
  const [open, setOpen] = React.useState(false)
  const [report, setReport] = React.useState<MemberRights>()
  const [change, setChange] = React.useState<PermissionEdit>()
  const [message, notify] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const pending = React.useRef(false)
  async function update(edit?: PermissionEdit) {
    if (pending.current || !online) return
    pending.current = true
    setBusy(true)
    setChange(undefined)
    notify('')
    try {
      if (edit) {
        const result = await rpc('change', { ...target, change: edit })
        if (result.status === 'applied') {
          notify(edit.value === null ? '已恢复模板设置，请核对下方的实际范围。' : '该项权限已收回。')
        } else if (result.status === 'paused') {
          notify(result.unknown ? '成员已暂停，尚未确认旧作业停止。请先检查团队插件。'
            : result.accepted ? '变更已保存，尚未生效。请检查运行环境后重新打开成员。'
            : '成员已暂停。请检查环境后重新打开成员。')
        } else {
          notify('权限未更改。请核对最新版本和模板限制。')
        }
        refresh()
      }
      const latest = await rpc('permissions', target)
      if (latest.member !== target.member) throw new Error('Unexpected member')
      setReport(latest)
    } catch {
      setReport(undefined)
      notify(edit ? '未能确认变更结果。请刷新权限后核对，避免重复操作。' : '权限暂时不可用，请重新检查。')
    } finally {
      pending.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <button type="button" className="mini-btn" aria-expanded={open} disabled={!online || busy}
        onClick={() => { setOpen(!open); if (!open) void update() }}>
        {open ? '收起权限' : '查看权限'}
      </button>
      {open && <section aria-label="成员权限" style={{ flexBasis: '100%', minWidth: 0, overflowWrap: 'anywhere' }}>
        <div className="panel-head">
          <strong>工具权限{report && ' · 版本 ' + report.revision}</strong>
          <button className="mini-btn" type="button" disabled={!online || busy}
            onClick={() => void update()}>刷新权限</button>
        </div>
        <div role="status">{!online ? '离线，暂时无法核对权限。' : busy ? '正在核对权限…' : message}</div>
        {report?.status === 'paused' && <p>权限尚未生效。请先确认旧作业已停止，再重新进入成员会话。</p>}
        {report?.status === 'offline' && <p>成员尚未启动。进入成员会话后再检查实际权限。</p>}
        {report?.status === 'archived' && <p>成员已归档。</p>}
        {!busy && online && report?.status === 'active' && (
          <Rules report={report} change={change} choose={setChange} submit={update} />
        )}
      </section>}
    </>
  )
}

type RulesProps = {
  report: MemberRights
  change?: PermissionEdit
  choose(next?: PermissionEdit): void
  submit(edit: PermissionEdit): Promise<void>
}

function Rules({ report, change, choose, submit }: RulesProps) {
  if (!report.tools.length) return <p>成员没有受管的原生工具。</p>
  return <>
    <p>以下是无需临时审批的访问范围。恢复模板可能重新开放权限。要彻底收回该项权限，请选择禁止。</p>
    {report.tools.map(({ key, rules }) => (
      <fieldset key={JSON.stringify(key)} style={{ minWidth: 0, border: '1px solid var(--line)', borderRadius: 10, marginBlock: 8 }}>
        <legend>{key.name} · {key.owner}</legend>
        {rules.map(rule => {
          const { action } = rule
          const draft = { action, key, expectedRevision: report.revision }
          const display = actionNames[action]
          const local = rule.source === 'instance'
          return <div key={action} style={{ marginBlock: 6 }}>
            <div>{display} · {local ? '成员设置' : '继承模板'} · {scope(rule)}</div>
            {change?.key === key && change.action === action ? <>
              <p>确认{change.value === null ? '恢复模板' : '禁止' + display}？变更会重新载入成员权限并停止原终端。</p>
              <button className="mini-btn" type="button" onClick={() => choose()}>取消</button>
              <button className="mini-btn" type="button" onClick={() => void submit(change)}>确认变更</button>
            </> : <>
              <button className="mini-btn" type="button" onClick={() => choose({ ...draft, value: deny(action) })}>
                禁止{display}
              </button>
              {local && <button className="mini-btn" type="button" onClick={() => choose({ ...draft, value: null })}>
                恢复模板
              </button>}
            </>}
          </div>
        })}
      </fieldset>
    ))}
  </>
}
