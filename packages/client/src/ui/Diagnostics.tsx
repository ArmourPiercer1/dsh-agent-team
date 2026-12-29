import * as React from 'react'
import type { DiagnosticReport } from '@dsh-agent-team/contracts'
type Status = DiagnosticReport['status']
type Check = DiagnosticReport['checks'][number]
type Props = { inspect: () => Promise<DiagnosticReport> }
type Failure = { status: 'unavailable', code: string, message: string, advice: string }
type FailureKind = 'route' | 'offline' | 'invalid' | 'other'
type View = { kind: 'idle' | 'loading' } | { kind: 'report', report: DiagnosticReport } | { kind: 'failure', failure: Failure }
type CopyState = 'idle' | 'copied' | 'manual'
const LABELS: Record<Status, string> = { ready: '可用', unavailable: '异常', 'missing-evidence': '待核实' }
const VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}(?:-[0-9A-Za-z.-]{1,24})?(?:\+[0-9A-Za-z.-]{1,16})?$/
const CODE = /^V040_[A-Z0-9_]{1,32}$/
const ID = /^[a-z][a-z0-9-]{0,31}$/
const HAN = /[\u4e00-\u9fff]/
const BAD_TEXT = new Set(['/', '\\', ':', ';', '：', '；', '`', '<', '>', '{', '}', '|'])
const FAILURES: Record<FailureKind, Failure> = {
  route: { status: 'unavailable', code: 'V040_ROUTE_UNAVAILABLE', message: '当前版本没有诊断入口。', advice: '请更新或重新安装团队插件。' },
  offline: { status: 'unavailable', code: 'V040_DISCONNECTED', message: '无法连接团队插件。', advice: '请检查连接后重试。' },
  invalid: { status: 'unavailable', code: 'V040_INVALID_RESPONSE', message: '诊断结果无法使用。', advice: '请重新检查，仍异常时请反馈。' },
  other: { status: 'unavailable', code: 'V040_CHECK_UNAVAILABLE', message: '暂时无法检查团队插件。', advice: '请稍后重试。' },
}
const STYLES = `.tc-diag{--diag-fg:var(--text-1,#1f2937);--diag-muted:var(--text-2,#526071);--diag-line:var(--border-1,#d4dbe6);--diag-bg:var(--surface-1,#fff);--diag-soft:var(--surface-2,#f5f7fa);--diag-ok:#147a4b;--diag-bad:#b42318;--diag-warn:#946200;margin-top:12px;min-width:0;font-size:12px;line-height:1.45;color:var(--diag-fg);color-scheme:light dark}.tc-diag summary,.tc-diag__button{display:inline-flex;align-items:center;justify-content:center;gap:6px;min-height:28px;max-width:100%;padding:5px 10px;border:1px solid var(--diag-line);border-radius:8px;background:var(--diag-soft);color:var(--diag-fg);font:inherit;font-weight:600;cursor:pointer;list-style:none}.tc-diag summary::-webkit-details-marker{display:none}.tc-diag summary::before{content:'▸';font-size:10px}.tc-diag[open] summary::before{content:'▾'}.tc-diag__body{display:grid;gap:8px;margin-top:8px;padding:10px;border:1px solid var(--diag-line);border-radius:10px;background:var(--diag-bg);min-width:0;overflow-wrap:anywhere}.tc-diag__head,.tc-diag__row,.tc-diag__meta,.tc-diag__actions{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px;min-width:0}.tc-diag__head,.tc-diag__row{justify-content:space-between}.tc-diag__row{align-items:baseline}.tc-diag__list{display:grid;gap:0;margin:0;padding:0;list-style:none}.tc-diag__item{display:grid;gap:3px;padding:6px 0;border-top:1px solid var(--diag-line);min-width:0}.tc-diag__label{font-weight:600}.tc-diag__state{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}.tc-diag__state::before{content:'';width:6px;height:6px;border-radius:50%;background:currentColor}.tc-diag__state[data-status='ready']{color:var(--diag-ok)}.tc-diag__state[data-status='unavailable']{color:var(--diag-bad)}.tc-diag__state[data-status='missing-evidence']{color:var(--diag-warn)}.tc-diag__muted,.tc-diag__detail,.tc-diag__note,.tc-diag__code{color:var(--diag-muted)}.tc-diag__detail,.tc-diag__note,.tc-diag__advice{margin:0}.tc-diag__advice{color:var(--diag-fg)}.tc-diag__code{font:11px ui-monospace,SFMono-Regular,Menlo,monospace}.tc-diag__copy{margin:0;padding:8px;border-radius:8px;background:var(--diag-soft);color:var(--diag-fg);font:11px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre-wrap;user-select:text;overflow-wrap:anywhere}@media (prefers-color-scheme:dark){.tc-diag{--diag-fg:var(--text-1,#e5e7eb);--diag-muted:var(--text-2,#a8b3c2);--diag-line:var(--border-1,#3a4554);--diag-bg:var(--surface-1,#18202b);--diag-soft:var(--surface-2,#222d3a);--diag-ok:#6ee7a8;--diag-bad:#ff9b91;--diag-warn:#f5c451}}@media (max-width:520px){.tc-diag summary{width:100%}.tc-diag__head{align-items:flex-start}.tc-diag__actions{width:100%}.tc-diag__button{flex:1 1 auto}}`
const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isArray = (value: unknown): value is readonly unknown[] => Array.isArray(value)
const isStatus = (value: unknown): value is Status => value === 'ready' || value === 'unavailable' || value === 'missing-evidence'
function shortText(value: unknown, empty: boolean, chinese = false) {
  if (typeof value !== 'string' || value.length > 80 || (!empty && value.length === 0)) return null
  if (chinese && value.length > 0 && !HAN.test(value)) return null
  for (const char of value) if (char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 || BAD_TEXT.has(char)) return null
  return value
}
function readCheck(value: unknown): Check | null {
  if (!isObject(value)) return null
  const status = value.status
  if (typeof value.id !== 'string' || !ID.test(value.id) || !isStatus(status)) return null
  const label = shortText(value.label, false), message = shortText(value.message, status === 'ready', true), advice = shortText(value.advice, status === 'ready', true)
  if (!label || message === null || advice === null || typeof value.code !== 'string' || !CODE.test(value.code)) return null
  return { id: value.id, label, code: value.code, status, message, advice }
}
function readReport(value: unknown): DiagnosticReport | null {
  if (!isObject(value) || !isStatus(value.status) || !isArray(value.checks) || value.checks.length !== 7) return null
  const checks: Check[] = [], ids = new Set<string>()
  for (const item of value.checks) {
    const check = readCheck(item)
    if (!check || ids.has(check.id)) return null
    ids.add(check.id)
    checks.push(check)
  }
  const version = typeof value.version === 'string' && VERSION.test(value.version) ? value.version : null
  return { version, status: value.status, checks }
}
function readFailure(error: unknown): Failure {
  if (!isObject(error)) return FAILURES.other
  const text = [error.code, error.name, error.message, isObject(error.cause) ? error.cause.message : ''].filter((item): item is string => typeof item === 'string').join(' ').toLowerCase()
  const response = isObject(error.response) ? error.response : error
  const status = typeof error.status === 'number' ? error.status : typeof response.status === 'number' ? response.status : typeof response.statusCode === 'number' ? response.statusCode : 0
  if (status === 404 || /route|not found|404|no endpoint|无路由|未找到/.test(text)) return FAILURES.route
  if (error.name === 'SyntaxError' || /invalid|unexpected|json|malformed|无效响应|格式/.test(text)) return FAILURES.invalid
  if (error.name === 'TypeError' || /network|fetch|offline|disconnect|abort|timeout|断线|连接/.test(text)) return FAILURES.offline
  return FAILURES.other
}
function summaryText(view: View) {
  if (view.kind === 'failure') return `状态 ${LABELS[view.failure.status]}\n${view.failure.code}`
  if (view.kind !== 'report') return ''
  const lines = [`状态 ${LABELS[view.report.status]}`]
  if (view.report.version) lines.push(`版本 ${view.report.version}`)
  for (const check of view.report.checks) lines.push(`${LABELS[check.status]} ${check.code}`)
  return lines.join('\n')
}
export function Diagnostics({ inspect }: Props) {
  const [view, setView] = React.useState<View>({ kind: 'idle' })
  const [copyState, setCopyState] = React.useState<CopyState>('idle')
  const run = React.useRef(0)
  React.useEffect(() => () => { run.current += 1 }, [])
  const check = React.useCallback(() => {
    const ticket = ++run.current
    setCopyState('idle')
    setView({ kind: 'loading' })
    void Promise.resolve().then(inspect).then(readReport).then(
      (report) => { if (ticket === run.current) setView(report ? { kind: 'report', report } : { kind: 'failure', failure: FAILURES.invalid }) },
      (error: unknown) => { if (ticket === run.current) setView({ kind: 'failure', failure: readFailure(error) }) },
    )
  }, [inspect])
  function copy() {
    const text = summaryText(view)
    if (!text) return
    const ticket = ++run.current
    setCopyState('idle')
    void Promise.resolve().then(() => navigator.clipboard.writeText(text)).then(
      () => { if (ticket === run.current) setCopyState('copied') },
      () => { if (ticket === run.current) setCopyState('manual') },
    )
  }
  function collapse() {
    run.current += 1
    setCopyState('idle')
    if (view.kind === 'loading') setView({ kind: 'idle' })
  }
  return (
    <details className="tc-diag" onToggle={(event) => { if (!event.currentTarget.open) { collapse() } else if (view.kind === 'idle') { check() } }}>
      <style>{STYLES}</style>
      <summary className="tc-button">检查团队插件</summary>
      <DiagnosticBody view={view} copyState={copyState} summary={summaryText(view)} check={check} copy={copy} />
    </details>
  )
}
function CheckRow({ item }: { item: Check }) {
  return <li className="tc-diag__item">
    <div className="tc-diag__row"><span className="tc-diag__label">{item.label}</span><span className="tc-diag__state" data-status={item.status}>{LABELS[item.status]}</span></div>
    <code className="tc-diag__code">{item.code}</code>
    {item.status !== 'ready' && (<><p className="tc-diag__detail">原因 {item.message}</p><p className="tc-diag__detail tc-diag__advice">下一步 {item.advice}</p></>)}
  </li>
}
function DiagnosticBody({ view, copyState, summary, check, copy }: { view: View, copyState: CopyState, summary: string, check: () => void, copy: () => void }) {
  if (view.kind === 'idle' || view.kind === 'loading') return <div className="tc-diag__body">
    <div className="tc-diag__head"><p className="tc-diag__note" role="status">{view.kind === 'loading' ? '正在检查团队插件…' : '尚未检查。'}</p>
      {view.kind === 'loading' && <button type="button" className="tc-button tc-diag__button" onClick={check}>重新检查</button>}
    </div></div>
  const failure = view.kind === 'failure' ? view.failure : null
  const report = view.kind === 'report' ? view.report : null
  const status = report ? report.status : failure ? failure.status : 'unavailable'
  return <div className="tc-diag__body">
    <div className="tc-diag__head">
      <div className="tc-diag__meta"><strong>团队插件诊断</strong><span className="tc-diag__state" data-status={status}>{LABELS[status]}</span>
        {report && <span className="tc-diag__muted">{report.version ? `插件版本 ${report.version}` : '版本未知'}</span>}
      </div>
      <div className="tc-diag__actions">
        <button type="button" className="tc-button tc-diag__button" onClick={check}>{failure ? '重试' : '重新检查'}</button>
        {summary && <button type="button" className="tc-button tc-diag__button" onClick={copy}>复制摘要</button>}
        {copyState === 'copied' && <span className="tc-diag__muted" role="status">已复制</span>}
      </div>
    </div>
    {report && <ol className="tc-diag__list" aria-label="七项团队插件检查">{report.checks.map((item) => <CheckRow key={item.id} item={item} />)}</ol>}
    {failure && <div className="tc-diag__item"><p className="tc-diag__detail">{failure.message}</p><p className="tc-diag__detail tc-diag__advice">下一步 {failure.advice}</p><code className="tc-diag__code">{failure.code}</code></div>}
    {copyState === 'manual' && summary !== '' && (<>
      <p className="tc-diag__note" role="status">剪贴板不可用，请选中摘要复制。</p>
      <pre className="tc-diag__copy" aria-label="可复制的诊断摘要" tabIndex={0}>{summary}</pre>
    </>)}
  </div>
}
