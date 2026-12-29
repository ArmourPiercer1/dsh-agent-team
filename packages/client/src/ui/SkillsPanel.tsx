import * as React from 'react'
import type { SkillLibraryInput, SkillStatus } from '@dsh-agent-team/contracts'
import { rpc, reason, type Team } from './gateway.ts'

type Props = { team: Team; online: boolean; refresh(): void }

const styles = `.team-skills{margin:12px 0;padding:12px;border:1px solid var(--border);border-radius:8px}
.team-skills h2{font-size:14px;margin:0 0 8px}
.team-skills fieldset{border:0;padding:0;margin:8px 0}
.team-skills label{display:block;font-size:12px;margin:4px 0}
.team-skills input,.team-skills textarea,.team-skills select{font:inherit;font-size:12px;max-width:100%}
.team-skills textarea{width:100%;min-height:60px}
.team-skills .row{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin:4px 0}
.team-skills .stale{color:#b45309}.team-skills .disabled{color:#6b7280}.team-skills .error{color:#b91c1c}
.team-skills button{font:inherit;font-size:12px}`

function emptyForm(): SkillLibraryInput {
  return { id: '', path: '', skills: [] }
}

export function SkillsPanel({ team, online, refresh }: Props) {
  const [status, setStatus] = React.useState<SkillStatus | null>(null)
  const [error, setError] = React.useState('')
  const [busy, setBusy] = React.useState(false)
  const [reload, bump] = React.useState(0)
  const [form, edit] = React.useState<SkillLibraryInput>(emptyForm)
  const [skillsJson, setSkillsJson] = React.useState('[]')
  const [member, setMember] = React.useState('')
  const [library, setLibrary] = React.useState('')
  const [name, setName] = React.useState('')
  const { team: id, workspace } = team

  React.useEffect(() => {
    if (!online) return
    const controller = new AbortController()
    rpc('skills', { team: id, workspace }, controller.signal).then(
      value => { if (!controller.signal.aborted) { setStatus(value); setError('') } },
      cause => { if (!controller.signal.aborted) setError(reason(cause)) },
    )
    return () => controller.abort()
  }, [id, workspace, online, reload])

  async function act(operation: () => Promise<unknown>) {
    if (busy || !online) return
    setBusy(true)
    setError('')
    try { await operation(); bump(value => value + 1); refresh() }
    catch (cause) { setError(reason(cause)) }
    finally { setBusy(false) }
  }

  const revision = status?.revision ?? 0
  const libraries = status?.libraries ?? []
  const members = Object.entries(status?.members ?? {})
  function saveLibrary() {
    let skills: unknown
    try { skills = JSON.parse(skillsJson) } catch { setError('技能清单不是合法 JSON'); return }
    if (!Array.isArray(skills)) { setError('技能清单必须是数组'); return }
    return act(() => rpc('skill-library-set', {
      team: id, workspace, revision,
      library: { id: form.id, path: form.path, skills: skills as SkillLibraryInput['skills'] },
    }))
  }
  function removeLibrary(libraryId: string) {
    return act(() => rpc('skill-library-remove', { team: id, workspace, revision, library: libraryId }))
  }
  function changeMemberSkill(action: 'mount' | 'update' | 'unmount', target: string, libraryId: string, skill: string) {
    return act(() => rpc('member-skill-change', {
      team: id, workspace, revision, member: target, library: libraryId, name: skill, action,
    }))
  }
  return (
    <section className="team-skills" aria-label="技能管理">
      <style>{styles}</style>
      <h2>技能库与成员挂载</h2>
      {!online && <p>离线时不加载或更改技能。</p>}
      {error && <p className="error" role="alert">{error}</p>}
      <p>运行时修订：{status?.revision ?? '未加载'}</p>
      {libraries.map(item => (
        <div key={item.id} className="row" aria-label={'技能库 ' + item.id}>
          <strong>{item.id}</strong>
          <code>{item.path}</code>
          <span>{item.digest.slice(0, 19)}…</span>
          <button type="button" disabled={busy || !online} onClick={() => void removeLibrary(item.id)}>移除库</button>
          <ul>
            {item.skills.map(skill => (
              <li key={skill.name}>
                <code>{skill.name}</code> · {skill.hash.slice(0, 19)}… · 修订 {skill.revision}
              </li>
            ))}
          </ul>
        </div>
      ))}
      {status && libraries.length === 0 && <p>运行时还没有技能库。</p>}
      {status?.templates && Object.keys(status.templates).length > 0 && (
        <fieldset>
          <legend>模板技能策略</legend>
          {Object.entries(status.templates).map(([templateId, policy]) => (
            <div key={templateId} className="row" aria-label={'模板策略 ' + templateId}>
              <strong>{team.roles.find(role => role.id === templateId)?.title ?? templateId}</strong>
              <span>未登记条目：{policy.default === 'disabled' ? '禁用' : '运行时调整'}</span>
              {policy.entries.length === 0 && <span>没有登记条目</span>}
              {policy.entries.map(entry => (
                <span key={entry.library + '/' + entry.name} className={entry.availability === 'disabled' ? 'disabled' : undefined}>
                  {entry.availability === 'disabled' ? '禁用' : entry.mountOnStart ? '初始挂载' : '可用'} <code>{entry.library}/{entry.name}</code>
                </span>
              ))}
            </div>
          ))}
        </fieldset>
      )}
      <fieldset>
        <legend>新增或替换运行时库</legend>
        <label>库 ID <input value={form.id} onChange={event => edit({ ...form, id: event.target.value })} /></label>
        <label>库位置 <input value={form.path} onChange={event => edit({ ...form, path: event.target.value })} /></label>
        <label>技能清单 JSON <textarea value={skillsJson} onChange={event => setSkillsJson(event.target.value)} /></label>
        <button type="button" disabled={busy || !online} onClick={() => void saveLibrary()}>保存库</button>
      </fieldset>
      <fieldset>
        <legend>成员挂载</legend>
        {members.map(([who, mounts]) => (
          <div key={who} className="row">
            <strong>{who}</strong>
            {mounts.length === 0 && <span>没有挂载</span>}
            {mounts.map(mount => (
              <span key={mount.library + '/' + mount.name} className={mount.stale ? 'stale' : undefined}>
                <code>{mount.name}</code> @ {mount.library} {mount.stale ? '（过期，需更新挂载）' : '（有效）'}
                <button type="button" disabled={busy || !online || mount.effective === true} onClick={() => void changeMemberSkill('update', who, mount.library, mount.name)}>更新挂载</button>
                <button type="button" disabled={busy || !online} onClick={() => void changeMemberSkill('unmount', who, mount.library, mount.name)}>卸载</button>
              </span>
            ))}
          </div>
        ))}
        <div className="row">
          <input aria-label="成员 ID" placeholder="成员 ID" value={member} onChange={event => setMember(event.target.value)} />
          <select aria-label="运行时库" value={library} onChange={event => setLibrary(event.target.value)}>
            <option value="">选择库</option>
            {libraries.map(item => <option key={item.id} value={item.id}>{item.id}</option>)}
          </select>
          <input aria-label="技能名" placeholder="技能名" value={name} onChange={event => setName(event.target.value)} />
          <button type="button" disabled={busy || !online} onClick={() => void changeMemberSkill('mount', member, library, name)}>挂载</button>
        </div>
      </fieldset>
    </section>
  )
}
