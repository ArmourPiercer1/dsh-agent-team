import { canonicalPath, decide } from '@dsh-agent-team/policy'
import type { Context, Snapshot, ToolKey } from '@dsh-agent-team/policy'
import { publishBoundFile, publishBoundFileVersioned, PublishFailure, readBoundFile, readBoundFileVersioned } from './fs.ts'
import { createInvocations } from './invocation.ts'
import type { Receipt, RunCall, Services } from './invocation.ts'
export { authorizeWeb } from './web.ts'
export { sandboxAvailability, type SandboxAvailability } from './sandbox/plan.ts'
export { ensureDirectory } from './fs.ts'
export type { RuntimeConfig, ServiceEntry, TemporaryBridge, Services, RunCall, Receipt } from './invocation.ts'
export type FileRead = Readonly<{
  context: Context; key: ToolKey; service: string; callId: string; target: string; deadline: number
}>
export type PublishEffect = 'possible' | 'applied'
type FailureResult = Readonly<{ ok: false; reason: string; effect?: PublishEffect }>
export type ReadResult = Readonly<{ ok: true; value: string }> | FailureResult
export type VersionedReadResult = Readonly<{ ok: true; value: string; version: string }> | FailureResult
export type VersionedPublishResult = Readonly<{ ok: true; value: ''; version: string }> | FailureResult
export type Session = Readonly<{
  publish(call: FileRead & { content: string; mode: 'create' | 'replace' | 'overwrite' }): ReadResult
  publishVersioned(call: FileRead & { content: string; mode: 'create' | 'overwrite'; expectedVersion?: string }): VersionedPublishResult
  read(call: FileRead): ReadResult
  readVersioned(call: FileRead): VersionedReadResult
  start(): Promise<void>
  run(call: RunCall): Promise<Receipt>
  replace(binding: Context, snapshot: Snapshot, services?: Services): Promise<Session>
  close(): Promise<'stopped' | 'unknown'>
}>
const REASON = {
  closed: 'session closed', malformed: 'malformed call', malformedContext: 'malformed context', foreign: 'foreign context', malformedTool: 'malformed tool', duplicate: 'duplicate call',
  expired: 'expired call', tool: 'unsupported tool', service: 'wrong service', denied: 'read denied', ask: 'read requires approval', failed: 'read failed',
  binding: 'invalid session binding', publishDenied: 'publish denied', publishAsk: 'publish requires approval', publishFailed: 'publish failed',
  publishChanged: 'publish failed after target changed', publishUncertain: 'publish failed; target state is uncertain',
  runFailed: 'run failed', halted: 'session halted',
} as const
const MAX_CALL_ID_BYTES = 512
const MAX_CALLS = 65_536, MAX_REJECTIONS = 65_536, MAX_ARGS = 512, MAX_ARG = 8_192, MAX_ARG_BYTES = 65_536, MAX_DATA = 1_048_576
type Fields = Readonly<Record<string, unknown>>
type FileCall = Readonly<{ context: Context; key: ToolKey; service: string; callId: string; target: string; deadline: number }>
const refuse = (reason: string): FailureResult => ({ ok: false, reason })
const reject = (reason: string): Promise<never> => Promise.reject(new Error(reason))
function publishFailure(error: unknown): FailureResult {
  const effect = error instanceof PublishFailure ? error.effect : 'none'
  if (effect === 'none') return refuse(REASON.publishFailed)
  return { ok: false, reason: effect === 'applied' ? REASON.publishChanged : REASON.publishUncertain, effect }
}
function own(value: unknown): Fields | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const output: Record<string, unknown> = {}
  try {
    for (const key of Reflect.ownKeys(value)) {
      const descriptor = typeof key === 'string' ? Object.getOwnPropertyDescriptor(value, key) : undefined
      if (!descriptor || !('value' in descriptor)) return undefined
      Object.defineProperty(output, key, { value: descriptor.value, enumerable: true, configurable: true, writable: true })
    }
  } catch { return undefined }
  return output
}
function exact(value: unknown, keys: readonly string[]): Fields | undefined {
  const output = own(value)
  return output && Object.keys(output).length === keys.length && keys.every(key => Object.hasOwn(output, key)) ? output : undefined
}
const has = (fields: Fields, keys: readonly string[]): boolean => keys.every(key => Object.hasOwn(fields, key))
const text = (value: unknown): value is string => typeof value === 'string' && value.length > 0
const version = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
const integer = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value)
const guardKeys = ['host', 'session', 'generation', 'product'] as const
const leaderKeys = [...guardKeys, 'teamRoot', 'role'] as const
const memberKeys = [...leaderKeys, 'member'] as const
const fileKeys = ['context', 'key', 'service', 'callId', 'target', 'deadline'] as const
const runKeys = ['context', 'key', 'service', 'callId', 'deadline', 'kind'] as const
function readContext(value: unknown): Context | undefined {
  const fields = exact(value, ['subject', 'workspace', 'revision'])
  const workspace = fields?.workspace, revision = fields?.revision, subject = fields ? own(fields.subject) : undefined
  if (!fields || !subject || !text(workspace) || !version(revision)) return undefined
  try { canonicalPath('.', workspace) } catch { return undefined }
  const { host, session, generation, product, teamRoot, role, member } = subject
  if (!text(host) || !text(session) || !version(generation)) return undefined
  const keys = product === 'guard' ? guardKeys : product === 'team' && text(teamRoot) ? (role === 'leader' ? leaderKeys : role === 'member' && text(member) ? memberKeys : undefined) : undefined
  if (!keys || Object.keys(subject).length !== keys.length || !keys.every(key => Object.hasOwn(subject, key))) return undefined
  return Object.freeze({ subject: Object.freeze(subject) as unknown as Context['subject'], workspace, revision })
}
function readKey(value: unknown): ToolKey | undefined {
  const fields = exact(value, ['source', 'owner', 'name']), source = fields?.source, owner = fields?.owner, name = fields?.name
  return text(source) && text(owner) && text(name) ? Object.freeze({ source, owner, name }) : undefined
}
const sameKey = (left: ToolKey, right: ToolKey): boolean => left.source === right.source && left.owner === right.owner && left.name === right.name
function sameContext(left: Context, right: Context): boolean {
  const a = left.subject, b = right.subject
  if (left.workspace !== right.workspace || left.revision !== right.revision || a.host !== b.host || a.session !== b.session || a.generation !== b.generation || a.product !== b.product) return false
  if (a.product === 'guard' || b.product === 'guard') return a.product === b.product
  if (a.teamRoot !== b.teamRoot || a.role !== b.role) return false
  if (a.role === 'member' && b.role === 'member' && a.member !== b.member) return false
  return true
}
function callIdentifier(value: unknown): value is string {
  return text(value) && !value.includes('\0') && Buffer.byteLength(value, 'utf8') <= MAX_CALL_ID_BYTES
}

function strings(value: unknown): readonly string[] | undefined {
  if (!Array.isArray(value)) return undefined
  try {
    const descriptor = Object.getOwnPropertyDescriptor(value, 'length')
    if (!descriptor || !('value' in descriptor) || typeof descriptor.value !== 'number' || !Number.isSafeInteger(descriptor.value) || descriptor.value < 0 || descriptor.value > MAX_ARGS) return undefined
    const items: string[] = []; let bytes = 0
    for (let index = 0; index < descriptor.value; index += 1) {
      const entry = Object.getOwnPropertyDescriptor(value, String(index))
      if (!entry || !('value' in entry) || typeof entry.value !== 'string' || entry.value.includes('\0')) return undefined
      const size = Buffer.byteLength(entry.value, 'utf8')
      bytes += size
      if (size > MAX_ARG || bytes > MAX_ARG_BYTES) return undefined
      items.push(entry.value)
    }
    return Object.freeze(items)
  } catch { return undefined }
}
function readFileCall(fields: Fields): FileCall | string {
  if (!has(fields, fileKeys)) return REASON.malformed
  const context = readContext(fields.context), key = readKey(fields.key), { service, callId, target, deadline } = fields
  if (!context) return REASON.malformedContext
  if (!key) return REASON.malformedTool
  if (!text(service) || !callIdentifier(callId) || !text(target) || !integer(deadline)) return REASON.malformed
  return { context, key, service, callId, target, deadline }
}
function readRunCall(fields: Fields): RunCall | string {
  if (!has(fields, runKeys)) return REASON.malformed
  const context = readContext(fields.context), key = readKey(fields.key)
  if (!context) return REASON.malformedContext
  if (!key) return REASON.malformedTool
  const { service, callId, deadline, kind, args, data, signal } = fields
  if (!text(service) || !callIdentifier(callId) || !integer(deadline) || (kind !== 'process' && kind !== 'send' && kind !== 'temporary')) return REASON.malformed
  if (signal !== undefined) { try { if (!(signal instanceof AbortSignal)) return REASON.malformed } catch { return REASON.malformed } }
  const control = signal === undefined ? {} : { signal: signal as AbortSignal }
  if (kind === 'process') {
    const safeArgs = args === undefined ? Object.freeze([]) : strings(args)
    if (!safeArgs || data !== undefined) return REASON.malformed
    return Object.freeze({ context, key, service, callId, deadline, kind, args: safeArgs, ...control })
  }
  if (args !== undefined || typeof data !== 'string' || data.includes('\0') || Buffer.byteLength(data, 'utf8') > (kind === 'temporary' ? MAX_ARG : MAX_DATA)) return REASON.malformed
  return Object.freeze({ context, key, service, callId, deadline, kind, data, ...control })
}
function bound(tools: Snapshot['tools'], key: ToolKey): Snapshot['tools'][number] | undefined {
  try { return tools.find(item => sameKey(item.capability.key, key)) } catch { return undefined }
}
function replacementRefusal(current: Context, next: Context): string | undefined {
  const a = current.subject, b = next.subject
  if (a.host !== b.host || a.session !== b.session || a.product !== b.product) return 'replacement requires the same session subject'
  if (a.product === 'guard' || b.product === 'guard') return next.subject.generation > current.subject.generation ? undefined : 'replacement requires a newer generation'
  if (a.teamRoot !== b.teamRoot || a.role !== b.role || (a.role === 'member' && b.role === 'member' && a.member !== b.member)) return 'replacement requires the same session subject'
  return next.subject.generation > current.subject.generation ? undefined : 'replacement requires a newer generation'
}
function verifiedBinding(binding: unknown, snapshot: unknown): Readonly<{ context: Context; tools: Snapshot['tools'] }> | undefined {
  const raw = own(snapshot), context = readContext(raw?.context), bindingContext = readContext(binding)
  if (!raw || !Array.isArray(raw.tools) || !context || !bindingContext || !sameContext(context, bindingContext)) return undefined
  return { context, tools: raw.tools as Snapshot['tools'] }
}
export function openSession(binding: Context, snapshot: Snapshot, services?: Services): Session {
  const verified = verifiedBinding(binding, snapshot)
  if (!verified) throw new Error(REASON.binding)
  const { context, tools } = verified
  // The deadline limits the operation, never the lifetime of its replay key.
  // At capacity reject further requests until the session has been replaced.
  const used = new Set<string>(), rejected = new Set<string>()
  let closed = false, halted = false, closing: Promise<'stopped' | 'unknown'> | undefined
  let activation: 'idle' | 'starting' | 'ready' | 'failed' = 'idle', starting: Promise<void> | undefined, startFailed = false
  function failStop(): void { halted = true; if (!closed) activation = 'failed' }
  const invocation = createInvocations(context, snapshot, services, failStop)
  const known = (id: string): boolean => used.has(id) || rejected.has(id)
  function rememberRejected(id: string): void {
    if (known(id)) return
    if (rejected.size >= MAX_REJECTIONS) { failStop(); return }
    rejected.add(id)
  }
  function reserve(id: string): 'ok' | 'duplicate' | 'full' {
    if (known(id)) return 'duplicate'
    if (used.size >= MAX_CALLS) return 'full'
    used.add(id)
    return 'ok'
  }
  function close(): Promise<'stopped' | 'unknown'> {
    if (closing) return closing
    closed = true; used.clear(); rejected.clear()
    let result: Promise<'stopped' | 'unknown'> = Promise.resolve('unknown')
    try { result = Promise.resolve(invocation.close()) } catch {}
    const unknown = (): 'unknown' => { closing = undefined; return 'unknown' }
    closing = result.then(status => status === 'stopped' ? 'stopped' as const : unknown(), unknown)
    return closing
  }
  function start(): Promise<void> {
    if (closed) return reject(REASON.closed)
    if (startFailed && starting) return starting
    if (halted || activation === 'failed') return reject(REASON.halted)
    if (starting) return starting
    activation = 'starting'
    try {
      starting = Promise.resolve(invocation.start()).then(
        () => { if (closed) throw new Error(REASON.closed); if (halted) throw new Error(REASON.halted); activation = 'ready' },
        error => { startFailed = true; if (!closed) { halted = true; activation = 'failed' } throw error },
      )
    } catch (error) { startFailed = true; halted = true; activation = 'failed'; starting = Promise.reject(error) }
    return starting
  }
  function authorizeFile(fields: Fields, effect: 'read' | 'write', denied: string, ask: string, full: string): FailureResult | Readonly<{ path: string; key: ToolKey; deadline: number }> {
    const parsed = readFileCall(fields); if (typeof parsed === 'string') return refuse(parsed)
    if (known(parsed.callId)) return refuse(REASON.duplicate)
    const rejectedCall = (reason: string): FailureResult => { rememberRejected(parsed.callId); return refuse(reason) }
    if (parsed.deadline <= Date.now()) return rejectedCall(REASON.expired)
    if (!sameContext(parsed.context, context)) return rejectedCall(REASON.foreign)
    const tool = bound(tools, parsed.key); if (!tool) return rejectedCall(REASON.tool)
    const capability = tool.capability
    if (capability.executor !== 'fs' || !Array.isArray(capability.effects) || !capability.effects.includes(effect)) return rejectedCall(REASON.tool)
    if (capability.service !== parsed.service) return rejectedCall(REASON.service)
    let path: string; try { path = canonicalPath(parsed.target, context.workspace) } catch { return rejectedCall(REASON.malformed) }
    const decision = decide(snapshot, { context: parsed.context, key: parsed.key, effects: [{ effect, target: path }] })
    if (decision.verdict !== 'allow') return rejectedCall(decision.verdict === 'ask' ? ask : denied)
    const reserved = reserve(parsed.callId); if (reserved !== 'ok') return refuse(reserved === 'duplicate' ? REASON.duplicate : full)
    return { path, key: capability.key, deadline: parsed.deadline }
  }
  type PreparedRead = Readonly<{ path: string; validate: () => boolean }>
  function prepareRead(call: FileRead): PreparedRead | FailureResult {
    if (closed) return refuse(REASON.closed)
    if (halted) return refuse(REASON.failed)
    try {
      const fields = own(call); if (!fields) return refuse(REASON.malformed)
      const admission = authorizeFile(fields, 'read', REASON.denied, REASON.ask, REASON.failed); if (!('path' in admission)) return admission
      const validate = () => !closed && !halted && admission.deadline > Date.now() && decide(snapshot, { context, key: admission.key, effects: [{ effect: 'read', target: admission.path }] }).verdict === 'allow'
      return { path: admission.path, validate }
    } catch { return refuse(REASON.failed) }
  }
  function read(call: FileRead): ReadResult {
    const prepared = prepareRead(call); if ('ok' in prepared) return prepared
    try { return { ok: true, value: readBoundFile(prepared.path, prepared.validate) } } catch { return refuse(REASON.failed) }
  }
  function readVersioned(call: FileRead): VersionedReadResult {
    const prepared = prepareRead(call); if ('ok' in prepared) return prepared
    try {
      const result = readBoundFileVersioned(prepared.path, prepared.validate)
      return { ok: true, value: result.value, version: result.version }
    } catch { return refuse(REASON.failed) }
  }
  type PreparedPublish = Readonly<{
    path: string; validate: () => boolean; validateParent: (path: string) => boolean
    content: string; mode: 'create' | 'overwrite'
  }>
  function authorizePublish(fields: Fields, content: string, mode: 'create' | 'replace' | 'overwrite'): PreparedPublish | FailureResult {
    const admission = authorizeFile(fields, 'write', REASON.publishDenied, REASON.publishAsk, REASON.publishFailed); if (!('path' in admission)) return admission
    // A name-only replacement cannot prove the destination object was unchanged.
    if (mode === 'replace') return refuse(REASON.publishFailed)
    const validateParent = (candidate: string): boolean =>
      !closed && !halted && admission.deadline > Date.now() &&
      decide(snapshot, { context, key: admission.key, effects: [{ effect: 'write', target: candidate }] }).verdict === 'allow'
    const validate = () => validateParent(admission.path)
    return { path: admission.path, validate, validateParent, content, mode }
  }
  function publish(call: FileRead & { content: string; mode: 'create' | 'replace' | 'overwrite' }): ReadResult {
    if (closed) return refuse(REASON.closed); if (halted) return refuse(REASON.publishFailed)
    try {
      const fields = own(call); if (!fields) return refuse(REASON.malformed)
      const content = fields.content, mode = fields.mode
      if (typeof content !== 'string' || (mode !== 'create' && mode !== 'replace' && mode !== 'overwrite')) return refuse(REASON.malformed)
      const prepared = authorizePublish(fields, content, mode); if ('ok' in prepared) return prepared
      publishBoundFile(prepared.path, prepared.content, prepared.mode, prepared.validate, prepared.validateParent); return { ok: true, value: '' }
    } catch (error) { return publishFailure(error) }
  }
  function publishVersioned(call: FileRead & { content: string; mode: 'create' | 'overwrite'; expectedVersion?: string }): VersionedPublishResult {
    if (closed) return refuse(REASON.closed); if (halted) return refuse(REASON.publishFailed)
    try {
      const fields = own(call); if (!fields) return refuse(REASON.malformed)
      const content = fields.content, mode = fields.mode, expectedVersion = fields.expectedVersion
      if (typeof content !== 'string' || (mode !== 'create' && mode !== 'overwrite')) return refuse(REASON.malformed)
      if (mode === 'create' && expectedVersion !== undefined) return refuse(REASON.malformed)
      if (expectedVersion !== undefined && typeof expectedVersion !== 'string') return refuse(REASON.malformed)
      const prepared = authorizePublish(fields, content, mode); if ('ok' in prepared) return prepared
      const version = publishBoundFileVersioned(prepared.path, prepared.content, prepared.mode, prepared.validate, expectedVersion, prepared.validateParent)
      return { ok: true, value: '', version }
    } catch (error) { return publishFailure(error) }
  }
  function blocked(kind: RunCall['kind']): boolean {
    return closed || halted || activation === 'failed' || activation === 'starting' || (kind === 'send' && activation !== 'ready')
  }
  function run(call: RunCall): Promise<Receipt> {
    if (closed) return reject(REASON.closed); if (halted) return reject(REASON.runFailed)
    const fields = own(call); if (!fields) return reject(REASON.malformed)
    const parsed = readRunCall(fields); if (typeof parsed === 'string') return reject(parsed)
    if (known(parsed.callId)) return reject(REASON.duplicate)
    const rejectedCall = (reason: string): Promise<never> => { rememberRejected(parsed.callId); return reject(reason) }
    if (parsed.deadline <= Date.now()) return rejectedCall(REASON.expired)
    if (!sameContext(parsed.context, context)) return rejectedCall(REASON.foreign)
    const tool = bound(tools, parsed.key); if (!tool) return rejectedCall(REASON.tool)
    if (tool.capability.service !== parsed.service) return rejectedCall(REASON.service)
    if (tool.capability.executor !== (parsed.kind === 'process' ? 'process' : 'terminal')) return rejectedCall(REASON.tool)
    if (blocked(parsed.kind)) return rejectedCall(REASON.runFailed)
    const admitted = reserve(parsed.callId); if (admitted !== 'ok') return reject(admitted === 'duplicate' ? REASON.duplicate : REASON.runFailed)
    try { return Promise.resolve(invocation.run(parsed)) } catch { return reject(REASON.runFailed) }
  }
  function replace(binding: Context, snapshot: Snapshot, services?: Services): Promise<Session> {
    if (closed) return reject(REASON.closed); if (halted || activation === 'failed') return reject(REASON.halted)
    const verified = verifiedBinding(binding, snapshot); if (!verified) return reject(REASON.binding)
    const refusal = replacementRefusal(context, verified.context); if (refusal) return reject(refusal)
    return close().then(async status => {
      if (status !== 'stopped' || halted) throw new Error('session closure not confirmed')
      const fresh = openSession(binding, snapshot, services)
      try { await fresh.start(); return fresh } catch (error) { await fresh.close(); throw error }
    })
  }
  return Object.freeze({ publish, publishVersioned, read, readVersioned, start, run, replace, close })
}
