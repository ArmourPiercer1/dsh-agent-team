import { createHash } from 'node:crypto'
import { canonicalPath, type Context, type ToolKey } from '@dsh-agent-team/policy'
import type { Caller, OperationRequest, Preflight } from '@dsh-agent-team/runtime/application/approval'

export type ShellPayload = Readonly<{ command: string; cwd: string; read: readonly string[]; write: readonly string[] }>
type Permit = (caller: Caller, request: OperationRequest, payload: ShellPayload) => boolean
export type ShellPreflightOptions = Readonly<{ context: Context; action: ToolKey; preflight: Permit }>

const FIELDS = ['command', 'cwd', 'read', 'write'] as const
const KEY_FIELDS = ['source', 'owner', 'name'] as const
const MAX_PAYLOAD = 1_000_000, MAX_PATH = 4096
const BAD = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

function exact(value: unknown, keys: readonly string[]): Readonly<Record<string, unknown>> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const proto: unknown = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return null
  const names = Reflect.ownKeys(value)
  if (names.length !== keys.length || names.some(name => typeof name !== 'string' || !keys.includes(name))) return null
  const out: Record<string, unknown> = Object.create(null)
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key)
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) return null
    out[key] = descriptor.value
  }
  return out
}
function clean(value: unknown, max: number, trim: boolean): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= max && value.trim().length > 0
    && (!trim || value.trim() === value) && !value.includes('\0') && !BAD.test(value) ? value : null
}
function strings(value: unknown): readonly string[] | null {
  if (!Array.isArray(value)) return null
  const length: unknown = Object.getOwnPropertyDescriptor(value, 'length')?.value
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0 || Reflect.ownKeys(value).length !== length + 1) return null
  const out: string[] = []
  const seen = new Set<string>()
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) return null
    const item = clean(descriptor.value, MAX_PATH, true)
    if (item === null || seen.has(item)) return null
    seen.add(item)
    out.push(item)
  }
  return out
}
function shape(raw: unknown): ShellPayload | null {
  const fields = exact(raw, FIELDS)
  if (fields === null) return null
  const command = clean(fields.command, MAX_PAYLOAD, false), cwd = clean(fields.cwd, MAX_PATH, true)
  const read = strings(fields.read), write = strings(fields.write)
  if (command === null || cwd === null || read === null || write === null) return null
  return Object.freeze({ command, cwd, read: Object.freeze(read), write: Object.freeze(write) })
}
function canonical(payload: ShellPayload): string | null {
  const text = JSON.stringify({ command: payload.command, cwd: payload.cwd, read: payload.read, write: payload.write })
  return typeof text === 'string' ? text : null
}
export function parseShellPayload(value: unknown): ShellPayload | null {
  try {
    if (typeof value !== 'string' || value.length === 0 || value.length > MAX_PAYLOAD) return null
    const parsed: unknown = JSON.parse(value)
    const payload = shape(parsed)
    return payload !== null && canonical(payload) === value ? payload : null
  } catch { return null }
}
function keyOf(value: unknown): ToolKey | null {
  const fields = exact(value, KEY_FIELDS)
  if (fields === null) return null
  const source = clean(fields.source, 255, true), owner = clean(fields.owner, 255, true), name = clean(fields.name, 255, true)
  return source === null || owner === null || name === null ? null : Object.freeze({ source, owner, name })
}
function sameKey(left: ToolKey, right: ToolKey): boolean { return left.source === right.source && left.owner === right.owner && left.name === right.name }
function configuration(raw: unknown): Readonly<{ workspace: string; binding: string; action: ToolKey; preflight: Permit }> {
  const fields = exact(raw, ['context', 'action', 'preflight'])
  const action = fields === null ? null : keyOf(fields.action)
  const context = fields?.context
  const proto: unknown = typeof context === 'object' && context !== null && !Array.isArray(context) ? Object.getPrototypeOf(context) : undefined
  if (action === null || fields === null || typeof fields.preflight !== 'function' || typeof context !== 'object' || context === null || Array.isArray(context) || (proto !== Object.prototype && proto !== null)) throw new TypeError('invalid shell preflight configuration')
  const workspace = clean(Object.getOwnPropertyDescriptor(context, 'workspace')?.value, MAX_PATH, false)
  if (workspace === null) throw new TypeError('invalid shell preflight configuration')
  let root: string
  let serialized: string | undefined
  try { root = canonicalPath(workspace, workspace); serialized = JSON.stringify(context) } catch { throw new TypeError('invalid shell preflight configuration') }
  if (typeof serialized !== 'string') throw new TypeError('invalid shell preflight configuration')
  return Object.freeze({ workspace: root, binding: serialized, action, preflight: fields.preflight as Permit })
}
export function createShellPreflight(options: ShellPreflightOptions): Preflight {
  const { workspace, binding, action, preflight } = configuration(options)
  return (caller, request) => {
    try {
      const fields = exact(request, ['action', 'target', 'payload'])
      if (fields === null) return null
      const requested = keyOf(fields.action)
      if (requested === null || !sameKey(requested, action)) return null
      const target = clean(fields.target, MAX_PATH, true)
      const payload = shape(fields.payload)
      if (target === null || payload === null) return null
      let cwd: string
      try { cwd = canonicalPath(payload.cwd, workspace) } catch { return null }
      if (cwd !== workspace) return null
      for (const scopes of [payload.read, payload.write]) {
        const seen = new Set<string>()
        for (const scope of scopes) {
          let path: string
          try { path = canonicalPath(scope, workspace) } catch { return null }
          if (typeof path !== 'string' || path.length === 0 || seen.has(path)) return null
          seen.add(path)
        }
      }
      const text = canonical(payload)
      if (text === null || text.length > MAX_PAYLOAD || preflight(caller, request, payload) !== true) return null
      const material = JSON.stringify(['dsh-shell-request/v1', binding, action.source, action.owner, action.name, target, text])
      if (typeof material !== 'string') return null
      const digest = createHash('sha256').update(material).digest('hex')
      const summary = `Temporary bash command; read scope: ${payload.read.length} path(s), write scope: ${payload.write.length} path(s); risk: arbitrary code execution within approved bounds; command text does not prove script contents.`
      return Object.freeze({ action, target, payload: text, digest, summary })
    } catch { return null }
  }
}
