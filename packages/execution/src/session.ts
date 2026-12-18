import { canonicalPath, decide } from '@dsh-agent-team/policy'
import type { Context, Snapshot, ToolKey } from '@dsh-agent-team/policy'
import { readBoundFile } from './fs.ts'

export type FileRead = {
  readonly context: Context
  readonly key: ToolKey
  readonly service: string
  readonly callId: string
  readonly target: string
  readonly deadline: number
}
export type ReadResult = Readonly<{ ok: true; value: string } | { ok: false; reason: string }>
export type Session = Readonly<{
  read(call: FileRead): ReadResult
  close(): void
}>

const REASON = {
  closed: 'session closed',
  malformed: 'malformed call',
  malformedContext: 'malformed context',
  foreign: 'foreign context',
  malformedTool: 'malformed tool',
  duplicate: 'duplicate call',
  expired: 'expired call',
  tool: 'unsupported tool',
  service: 'wrong service',
  denied: 'read denied',
  ask: 'read requires approval',
  failed: 'read failed',
  binding: 'invalid session binding',
} as const
type Fields = Readonly<Record<string, unknown>>
function refuse(reason: string): ReadResult { return { ok: false, reason } }
function object(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function exact(value: unknown, keys: readonly string[]): value is Fields {
  if (!object(value) || Object.keys(value).length !== keys.length) return false
  return keys.every(key => Object.prototype.hasOwnProperty.call(value, key))
}
function text(value: unknown): value is string { return typeof value === 'string' && value.length > 0 }
function version(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}
function isContext(value: unknown): value is Context {
  if (!exact(value, ['subject', 'workspace', 'revision']) || !text(value.workspace) ||
    !version(value.revision) || !object(value.subject)) return false
  try { canonicalPath('.', value.workspace) } catch { return false }
  const subject = value.subject
  if (!text(subject.host) || !text(subject.session) || !version(subject.generation)) return false
  if (subject.product === 'guard') return exact(subject, ['host', 'session', 'generation', 'product'])
  if (subject.product !== 'team' || !text(subject.teamRoot)) return false
  if (subject.role === 'leader') {
    return exact(subject, ['host', 'session', 'generation', 'product', 'teamRoot', 'role'])
  }
  if (subject.role !== 'member') return false
  return exact(subject, ['host', 'session', 'generation', 'product', 'teamRoot', 'role', 'member']) &&
    text(subject.member)
}
function isToolKey(value: unknown): value is ToolKey {
  return exact(value, ['source', 'owner', 'name']) && text(value.source) && text(value.owner) && text(value.name)
}
function sameKey(a: ToolKey, b: ToolKey): boolean {
  return a.source === b.source && a.owner === b.owner && a.name === b.name
}
function sameContext(a: Context, b: Context): boolean {
  const x = a.subject
  const y = b.subject
  if (a.workspace !== b.workspace || a.revision !== b.revision || x.host !== y.host ||
    x.session !== y.session || x.generation !== y.generation || x.product !== y.product) return false
  if (x.product === 'guard' || y.product === 'guard') return x.product === y.product
  if (x.teamRoot !== y.teamRoot || x.role !== y.role) return false
  if (x.role === 'leader' || y.role === 'leader') return x.role === y.role
  return x.member === y.member
}

export function openSession(binding: Context, snapshot: Snapshot): Session {
  try {
    if (!isContext(binding) || !isContext(snapshot.context) || !sameContext(binding, snapshot.context) ||
      !Array.isArray(snapshot.tools)) throw new Error(REASON.binding)
  } catch {
    throw new Error(REASON.binding)
  }
  const context = snapshot.context
  const tools = snapshot.tools
  let closed = false
  const used = new Set<string>()
  return Object.freeze({
    read(call: FileRead): ReadResult {
      if (closed) return refuse(REASON.closed)
      try {
        if (!object(call)) return refuse(REASON.malformed)
        const { context: actual, key, service, callId, target, deadline } = call
        if (!isContext(actual)) return refuse(REASON.malformedContext)
        if (!isToolKey(key)) return refuse(REASON.malformedTool)
        if (!text(service) || !text(callId) || !text(target) || typeof deadline !== 'number' ||
          !Number.isSafeInteger(deadline)) return refuse(REASON.malformed)
        if (used.has(callId)) return refuse(REASON.duplicate)
        used.add(callId)
        if (deadline <= Date.now()) return refuse(REASON.expired)
        if (!sameContext(actual, context)) return refuse(REASON.foreign)
        const tool = tools.find(item => isToolKey(item.capability.key) && sameKey(item.capability.key, key))
        if (!tool) return refuse(REASON.tool)
        const capability = tool.capability
        if (capability.executor !== 'fs' || !Array.isArray(capability.effects) ||
          !capability.effects.includes('read')) return refuse(REASON.tool)
        if (capability.service !== service) return refuse(REASON.service)
        let path: string
        try { path = canonicalPath(target, context.workspace) } catch { return refuse(REASON.malformed) }
        const decision = decide(snapshot, { context: actual, key, effects: [{ effect: 'read', target: path }] })
        if (decision.verdict !== 'allow') {
          return refuse(decision.verdict === 'ask' ? REASON.ask : REASON.denied)
        }
        const validate = () => !closed && deadline > Date.now() && decide(snapshot, {
          context, key: capability.key, effects: [{ effect: 'read', target: path }],
        }).verdict === 'allow'
        return { ok: true, value: readBoundFile(path, validate) }
      } catch { return refuse(REASON.failed) }
    },
    close(): void {
      if (closed) return
      closed = true
      used.clear()
    },
  })
}
