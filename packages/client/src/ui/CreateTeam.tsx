import * as React from 'react'
import { useEffect, useId, useRef, useState } from 'react'

export interface BlueprintRole {
  readonly title: string
  readonly model: string
  readonly tools: readonly string[]
}

export interface BlueprintChoice {
  readonly id: string
  readonly title: string
  readonly roles: readonly BlueprintRole[]
  readonly warnings: readonly string[]
  readonly errors: readonly string[]
}

export interface CreateTeamProps {
  choices: readonly BlueprintChoice[]
  workspace: string
  online: boolean
  busy: boolean
  error?: string | undefined
  cancel: () => void
  create: (choiceId: string, name: string) => void
}

function RoleRows({ rows }: { rows: readonly BlueprintRole[] }) {
  return (
    <span className="tc-role-rows">
      {rows.map((row, index) => (
        <span className="tc-role" key={index}>
          <strong>{row.title}</strong>
          <span>{row.tools.join('、') || '未开放工具'}</span>
          <span className="tc-model">{row.model}</span>
        </span>
      ))}
    </span>
  )
}

function BlueprintStep({
  uid,
  workspace,
  choices,
  selectedId,
  fatal,
  locked,
  onSelect,
}: {
  uid: string
  workspace: string
  choices: readonly BlueprintChoice[]
  selectedId: string
  fatal: boolean
  locked: boolean
  onSelect: (choiceId: string) => void
}) {
  return (
    <>
      <p className="tc-workspace">
        工作区：<code>{workspace || '未提供'}</code>
      </p>
      {choices.length === 0 ? (
        <p id={`${uid}-choice-hint`} className="tc-empty" role="status">
          当前没有可用预设，暂时无法创建团队。
        </p>
      ) : (
        <fieldset
          className="tc-blueprints"
          disabled={locked}
          aria-describedby={!locked && (!selectedId || fatal) ? `${uid}-choice-hint` : undefined}
        >
          <legend>蓝图预设</legend>
          {choices.map(choice => (
            <label className="tc-blueprint" key={choice.id}>
              <input
                type="radio"
                name={`${uid}-blueprint`}
                value={choice.id}
                checked={selectedId === choice.id}
                onChange={() => onSelect(choice.id)}
                disabled={locked}
              />
              <span className="tc-blueprint-body">
                <span className="tc-blueprint-title">{choice.title}</span>
                <span className="tc-blueprint-roles">
                  <RoleRows rows={choice.roles} />
                </span>
                {choice.warnings.length > 0 && (
                  <span className="tc-warning">{choice.warnings.join('；')}</span>
                )}
                {choice.errors.length > 0 && <span className="tc-error">{choice.errors.join('；')}</span>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {!locked && !selectedId && choices.length > 0 && (
        <p id={`${uid}-choice-hint`} className="tc-hint">
          选择蓝图后，可以为团队命名。
        </p>
      )}
      {!locked && fatal && (
        <p id={`${uid}-choice-hint`} className="tc-hint" role="status">
          这个蓝图暂时无法使用。
        </p>
      )}
    </>
  )
}

function NameStep({
  nameId,
  hint,
  name,
  onNameChange,
  selected,
  workspace,
  locked,
}: {
  nameId: string
  hint: string | undefined
  name: string
  onNameChange: (name: string) => void
  selected: BlueprintChoice | null
  workspace: string
  locked: boolean
}) {
  return (
    <>
      {selected === null ? (
        <p className="tc-empty" role="alert">
          所选蓝图已不可用，请返回重新选择。
        </p>
      ) : (
        <>
          <div className="tc-field">
            <label htmlFor={nameId}>团队名称</label>
            <input
              id={nameId}
              aria-describedby={hint ? `${nameId}-hint` : undefined}
              type="text"
              value={name}
              onChange={event => onNameChange(event.target.value)}
              maxLength={80}
              autoComplete="off"
              required
              disabled={locked}
            />
          </div>
          <dl className="tc-summary">
            <div>
              <dt>蓝图</dt>
              <dd>{selected.title}</dd>
            </div>
            <div>
              <dt>角色</dt>
              <dd>
                <RoleRows rows={selected.roles} />
              </dd>
            </div>
            <div>
              <dt>工作区</dt>
              <dd>
                <code>{workspace || '未提供'}</code>
              </dd>
            </div>
          </dl>
          {selected.warnings.length > 0 && <p className="tc-warning">{selected.warnings.join('；')}</p>}
          {selected.errors.length > 0 && (
            <p className="tc-error" role="alert">
              {selected.errors.join('；')}
            </p>
          )}
        </>
      )}
      {hint && (
        <p id={`${nameId}-hint`} className="tc-hint" role="status">
          {hint}
        </p>
      )}
    </>
  )
}

export function CreateTeam({ choices, workspace, online, busy, error, cancel, create }: CreateTeamProps) {
  const uid = useId()
  const headingId = `${uid}-heading`
  const nameId = `${uid}-name`
  const [step, setStep] = useState<1 | 2>(1)
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const headingRef = useRef<HTMLHeadingElement>(null)
  const previousStepRef = useRef<1 | 2>(step)
  const submitLockRef = useRef(false)
  const wasBusyRef = useRef(busy)
  const errorAtSubmitRef = useRef<string | undefined>(undefined)

  const selected = choices.find(choice => choice.id === selectedId) ?? null
  const fatal = selected !== null && selected.errors.length > 0
  const locked = busy || submitting
  const nameHint = locked
    ? undefined
    : !online
      ? '恢复在线后才能创建团队。'
      : fatal
        ? '这个蓝图暂时无法使用。'
        : selected && !name.trim()
          ? '填写团队名称后即可创建。'
          : undefined
  const canCreate = online && selected !== null && !fatal && name.trim().length > 0

  useEffect(() => {
    if (previousStepRef.current !== step) {
      headingRef.current?.focus()
      previousStepRef.current = step
    }
  }, [step])

  useEffect(() => {
    if (
      submitLockRef.current &&
      !busy &&
      (wasBusyRef.current || (error && error !== errorAtSubmitRef.current))
    ) {
      submitLockRef.current = false
      setSubmitting(false)
    }
    wasBusyRef.current = busy
  }, [busy, error])

  const goNext = () => {
    if (selected !== null && !fatal && !locked) setStep(2)
  }

  return (
    <form
      className="tc-create"
      onSubmit={event => {
        event.preventDefault()
        if (step !== 2 || !canCreate || locked || submitLockRef.current || selected === null) return
        errorAtSubmitRef.current = error
        submitLockRef.current = true
        setSubmitting(true)
        create(selected.id, name.trim())
      }}
    >
      <header className="tc-create-header">
        <p className="tc-step">第 {step} 步，共 2 步</p>
        <h2 id={headingId} ref={headingRef} tabIndex={-1}>
          {step === 1 ? '选择蓝图预设' : '命名并创建团队'}
        </h2>
      </header>
      {!online && (
        <p className="tc-offline" role="status">
          当前离线，可以查看已有内容，但不能创建团队。
        </p>
      )}
      {error && (
        <p className="tc-error" role="alert">
          {error}
        </p>
      )}

      {step === 1 ? (
        <BlueprintStep
          uid={uid}
          workspace={workspace}
          choices={choices}
          selectedId={selected?.id ?? ''}
          fatal={fatal}
          locked={locked}
          onSelect={setSelectedId}
        />
      ) : (
        <NameStep
          nameId={nameId}
          hint={nameHint}
          name={name}
          onNameChange={setName}
          selected={selected}
          workspace={workspace}
          locked={locked}
        />
      )}

      <footer className="tc-actions">
        <button type="button" className="tc-button tc-button-quiet" onClick={cancel} disabled={locked}>
          取消
        </button>
        {step === 2 && (
          <button
            type="button"
            className="tc-button tc-button-secondary"
            onClick={() => setStep(1)}
            disabled={locked}
          >
            上一步
          </button>
        )}
        {step === 1 ? (
          <button
            type="button"
            className="tc-button tc-button-primary"
            onClick={goNext}
            aria-describedby={!locked && (!selected || fatal) ? `${uid}-choice-hint` : undefined}
            disabled={locked || !selected || fatal}
          >
            下一步
          </button>
        ) : (
          <button
            type="submit"
            className="tc-button tc-button-primary"
            disabled={locked || !canCreate}
            aria-describedby={nameHint ? `${nameId}-hint` : undefined}
          >
            {busy || submitting ? '正在创建…' : '创建团队'}
          </button>
        )}
      </footer>
    </form>
  )
}
