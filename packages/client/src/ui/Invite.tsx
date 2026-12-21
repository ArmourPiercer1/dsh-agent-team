import * as React from 'react'

const styles = `
.dsh-invite-dialog { position:fixed; inset:0; box-sizing:border-box; width:min(calc(100vw - 24px), 520px); max-width:calc(100vw - 24px); max-height:calc(100vh - 24px); max-height:calc(100dvh - 24px); margin:auto; padding:0; overflow:hidden; border:1px solid var(--dsh-invite-border); border-radius:10px; background:var(--dsh-invite-bg); color:var(--dsh-invite-text); box-shadow:0 12px 32px rgba(0,0,0,.18); font-family:inherit; font-size:14px; line-height:1.5; color-scheme:light dark; --dsh-invite-bg:#fff; --dsh-invite-surface:#f6f7f8; --dsh-invite-text:#1f2328; --dsh-invite-muted:#59636e; --dsh-invite-border:#d0d7de; --dsh-invite-hover:#eef1f3; --dsh-invite-primary:#24292f; --dsh-invite-on-primary:#fff; --dsh-invite-focus:#57606a; --dsh-invite-error:#a4262c; }
.dsh-invite-dialog[open] { display:flex; flex-direction:column; } .dsh-invite-dialog::backdrop { background:rgba(0,0,0,.44); }
.dsh-invite-dialog *, .dsh-invite-dialog *::before, .dsh-invite-dialog *::after { box-sizing:border-box; }
.dsh-invite-body { flex:1 1 auto; min-height:0; padding:20px; overflow-y:auto; overscroll-behavior:contain; }
.dsh-invite-head, .dsh-invite-actions { display:flex; align-items:center; justify-content:space-between; gap:12px; }
.dsh-invite-title { margin:0; font-size:18px; line-height:1.35; font-weight:600; } .dsh-invite-capacity { flex:none; color:var(--dsh-invite-muted); font-size:13px; }
.dsh-invite-lead, .dsh-invite-note, .dsh-invite-empty, .dsh-invite-description { margin:8px 0 0; color:var(--dsh-invite-muted); font-size:13px; overflow-wrap:anywhere; }
.dsh-invite-section { min-width:0; margin:16px 0 0; padding:0; border:0; } .dsh-invite-legend { margin:0 0 8px; padding:0; font-size:13px; font-weight:600; }
.dsh-invite-options { display:grid; gap:6px; max-height:196px; overflow-y:auto; }
.dsh-invite-option { display:flex; align-items:flex-start; gap:10px; min-height:44px; padding:9px 11px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-bg); cursor:pointer; }
.dsh-invite-option:hover { background:var(--dsh-invite-hover); } .dsh-invite-option.is-selected { border-color:var(--dsh-invite-text); background:var(--dsh-invite-surface); }
.dsh-invite-option input { flex:none; width:18px; height:18px; margin:1px 0 0; accent-color:var(--dsh-invite-primary); }
.dsh-invite-option-title, .dsh-invite-detail-title { font-weight:600; overflow-wrap:anywhere; } .dsh-invite-option-title, .dsh-invite-option-meta { display:block; } .dsh-invite-option-copy { min-width:0; } .dsh-invite-option-meta { color:var(--dsh-invite-muted); font-size:12px; overflow-wrap:anywhere; }
.dsh-invite-detail { margin-top:12px; padding:12px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-surface); } .dsh-invite-detail-title { margin:0; font-size:14px; }
.dsh-invite-facts { display:grid; grid-template-columns:max-content minmax(0, 1fr); gap:6px 12px; margin:10px 0 0; } .dsh-invite-facts dt { color:var(--dsh-invite-muted); } .dsh-invite-facts dd { min-width:0; margin:0; overflow-wrap:anywhere; }
.dsh-invite-error { margin:12px 0 0; color:var(--dsh-invite-error); font-weight:600; overflow-wrap:anywhere; } .dsh-invite-status { min-height:21px; margin:10px 0 0; color:var(--dsh-invite-muted); font-size:13px; }
.dsh-invite-actions { flex:none; justify-content:flex-end; padding:12px 20px; border-top:1px solid var(--dsh-invite-border); }
.dsh-invite-button { min-height:40px; padding:8px 14px; border:1px solid var(--dsh-invite-border); border-radius:6px; background:var(--dsh-invite-bg); color:var(--dsh-invite-text); font:inherit; cursor:pointer; } .dsh-invite-button:hover:not(:disabled) { background:var(--dsh-invite-hover); }
.dsh-invite-button-primary { border-color:var(--dsh-invite-primary); background:var(--dsh-invite-primary); color:var(--dsh-invite-on-primary); } .dsh-invite-button-primary:hover:not(:disabled) { background:#111418; }
.dsh-invite-button:disabled, .dsh-invite-option:has(input:disabled) { cursor:not-allowed; opacity:.55; } .dsh-invite-option:has(input:disabled):hover { background:var(--dsh-invite-bg); }
.dsh-invite-dialog :focus-visible { outline:2px solid var(--dsh-invite-focus); outline-offset:2px; }
@media (prefers-color-scheme: dark) { .dsh-invite-dialog { --dsh-invite-bg:#1c1d1f; --dsh-invite-surface:#25272a; --dsh-invite-text:#f0f1f3; --dsh-invite-muted:#a9afb7; --dsh-invite-border:#44484d; --dsh-invite-hover:#2d3034; --dsh-invite-primary:#f0f1f3; --dsh-invite-on-primary:#17181a; --dsh-invite-focus:#b8c0ca; --dsh-invite-error:#ffb4ab; } .dsh-invite-button-primary:hover:not(:disabled) { background:#fff; } .dsh-invite-dialog::backdrop { background:rgba(0,0,0,.64); } }
@media (max-width: 480px) { .dsh-invite-dialog { width:calc(100vw - 16px); max-width:calc(100vw - 16px); max-height:calc(100vh - 16px); max-height:calc(100dvh - 16px); } .dsh-invite-body { padding:16px; } .dsh-invite-head { align-items:flex-start; flex-wrap:wrap; gap:2px 12px; } .dsh-invite-options { max-height:168px; } .dsh-invite-actions { padding:12px 16px; flex-direction:column; } .dsh-invite-button { width:100%; min-height:44px; } }
`

type InviteRole = {
  id: string
  title: string
  model: string
  description: string
  permissions: readonly string[]
  disabledReason?: string
}

function InviteRolePicker({
  id,
  roles,
  selectedRoleId,
  busy,
  select,
}: {
  id: string
  roles: readonly InviteRole[]
  selectedRoleId: string | null
  busy: boolean
  select: (roleId: string) => void
}) {
  return (
    <fieldset className="dsh-invite-section" disabled={busy}>
      <legend className="dsh-invite-legend">选择角色</legend>
      {roles.length === 0 ? (
        <p className="dsh-invite-empty">当前没有可添加的角色。</p>
      ) : (
        <div className="dsh-invite-options">
          {roles.map((role) => {
            const checked = selectedRoleId === role.id
            const model = role.model.trim() || '未指定'
            const blocked = Boolean(role.disabledReason?.trim())
            return (
              <label key={role.id} className={`dsh-invite-option${checked ? ' is-selected' : ''}`}>
                <input
                  type="radio"
                  name={`${id}-role`}
                  value={role.id}
                  checked={checked}
                  disabled={busy}
                  aria-label={`${role.title}，模型 ${model}${blocked ? '，当前不可用' : ''}`}
                  onChange={() => select(role.id)}
                />
                <span className="dsh-invite-option-copy">
                  <span className="dsh-invite-option-title">{role.title}</span>
                  <span className="dsh-invite-option-meta">
                    模型：{model}
                    {blocked ? ' · 当前不可用' : ''}
                  </span>
                </span>
              </label>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}

function InviteRoleDetail({
  id,
  selectedRole,
  disabledReason,
}: {
  id: string
  selectedRole: InviteRole | undefined
  disabledReason: string | undefined
}) {
  const permissions =
    selectedRole?.permissions
      .map((item) => item.trim())
      .filter(Boolean)
      .join('、') || '无额外权限'

  return (
    <section
      className="dsh-invite-detail"
      aria-live="polite"
      aria-atomic="true"
      aria-labelledby={`${id}-detail`}
    >
      <h3 id={`${id}-detail`} className="dsh-invite-detail-title">
        {selectedRole ? selectedRole.title : '未选择角色'}
      </h3>
      {selectedRole ? (
        <>
          {selectedRole.description.trim() ? (
            <p className="dsh-invite-description">{selectedRole.description}</p>
          ) : null}
          <dl className="dsh-invite-facts">
            <dt>模型</dt>
            <dd>{selectedRole.model.trim() || '未指定'}</dd>
            <dt>权限摘要</dt>
            <dd>{permissions}</dd>
            {disabledReason ? (
              <>
                <dt>不可用原因</dt>
                <dd>{disabledReason}</dd>
              </>
            ) : null}
          </dl>
        </>
      ) : (
        <p className="dsh-invite-description">请选择一个角色查看说明。</p>
      )}
    </section>
  )
}

export function Invite(props: {
  roles: readonly InviteRole[]
  remaining: number
  busy: boolean
  error?: string
  cancel(): void
  add(template: string): void
}) {
  const id = React.useId()
  const dialogRef = React.useRef<HTMLDialogElement>(null)
  const previousFocusRef = React.useRef<HTMLElement | null>(null)
  const submittedRef = React.useRef(false)
  const closingRef = React.useRef(false)
  const [selectedId, setSelectedId] = React.useState<string | null>(
    () => props.roles.find((role) => !role.disabledReason?.trim())?.id ?? props.roles[0]?.id ?? null,
  )
  const selectedRole =
    props.roles.find((role) => role.id === selectedId) ??
    props.roles.find((role) => !role.disabledReason?.trim()) ??
    props.roles[0]
  const slots = Number.isFinite(props.remaining) ? Math.max(0, Math.floor(props.remaining)) : 0
  const error = props.error?.trim()
  const disabledReason = selectedRole?.disabledReason?.trim()
  const canAdd = Boolean(selectedRole && !disabledReason && slots > 0 && !props.busy)
  const status = props.busy
    ? '正在添加成员，请稍候…'
    : props.roles.length === 0
      ? '当前没有可添加的角色。'
      : slots === 0
        ? '可用名额已用完，无法添加新成员。'
        : disabledReason
          ? `不可添加：${disabledReason}`
          : ''
  React.useEffect(() => {
    const dialog = dialogRef.current
    if (!dialog) return
    const previous = document.activeElement
    previousFocusRef.current = previous instanceof HTMLElement && previous !== document.body ? previous : null
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal()
    } else {
      dialog.setAttribute('open', '')
    }
    const initial = dialog.querySelector<HTMLInputElement>('input[type="radio"]:checked:not(:disabled)')
    ;(initial ?? dialog).focus()
    return () => {
      if (dialog.open && typeof dialog.close === 'function') dialog.close()
      const target = previousFocusRef.current
      if (target?.isConnected) target.focus()
    }
  }, [])
  React.useEffect(() => {
    if (!props.busy) submittedRef.current = false
  }, [props.busy, props.error])
  const cancel = () => {
    if (props.busy || closingRef.current) return
    closingRef.current = true
    props.cancel()
  }
  const handleCancel = (event: React.SyntheticEvent<HTMLDialogElement>) => {
    event.preventDefault()
    cancel()
  }
  const select = (roleId: string) => {
    if (props.busy) return
    submittedRef.current = false
    setSelectedId(roleId)
  }
  const submit = () => {
    if (!canAdd || submittedRef.current || !selectedRole) return
    submittedRef.current = true
    props.add(selectedRole.id)
  }
  return (
    <>
      <style>{styles}</style>
      <dialog
        ref={dialogRef}
        className="dsh-invite-dialog"
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-lead ${id}-note`}
        aria-busy={props.busy}
        tabIndex={-1}
        onCancel={handleCancel}
      >
        <div className="dsh-invite-body">
          <div className="dsh-invite-head">
            <h2 id={`${id}-title`} className="dsh-invite-title">
              添加新成员
            </h2>
            <span className="dsh-invite-capacity">
              {slots === Number.MAX_SAFE_INTEGER ? '名额不限' : '还可添加 ' + slots + ' 人'}
            </span>
          </div>
          <p id={`${id}-lead`} className="dsh-invite-lead">
            成员创建后会保持空闲，直到你或 Leader 分派工作。
          </p>
          <InviteRolePicker
            id={id}
            roles={props.roles}
            selectedRoleId={selectedRole?.id ?? null}
            busy={props.busy}
            select={select}
          />
          <InviteRoleDetail id={id} selectedRole={selectedRole} disabledReason={disabledReason} />
          <p id={`${id}-note`} className="dsh-invite-note">
            新成员有自己的会话。如果想让已有成员继续工作，请从成员列表打开。
          </p>
          {error ? (
            <p className="dsh-invite-error" role="alert">
              <strong>添加失败：</strong>
              {error}
            </p>
          ) : null}
          <p className="dsh-invite-status" role="status" aria-live="polite">
            {status}
          </p>
        </div>
        <div className="dsh-invite-actions">
          <button type="button" className="dsh-invite-button" disabled={props.busy} onClick={cancel}>
            取消
          </button>
          <button
            type="button"
            className="dsh-invite-button dsh-invite-button-primary"
            disabled={!canAdd}
            aria-busy={props.busy}
            onClick={submit}
          >
            {props.busy ? '正在添加…' : '确认添加'}
          </button>
        </div>
      </dialog>
    </>
  )
}
