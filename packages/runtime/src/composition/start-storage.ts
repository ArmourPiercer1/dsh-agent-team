import { openStore } from '@dsh-agent-team/storage'
import type { Binding } from '@dsh-agent-team/storage'
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
export type Services = Readonly<{
  resolveDshHome: () => string
  configuredHome: string
  workspace: string
  hostSession: (sessionId: string) => { id: string } | undefined
}>
export type StartStorageRequest =
  | Readonly<{ mode: 'initialize' }>
  | Readonly<{ mode: 'new-team' }>
  | Readonly<{ mode: 'resume'; sessionId: string; instanceId: string }>
type StartStorageOptions = Readonly<{ allowLegacy?: boolean }>
type StartStorageInput = StartStorageRequest & StartStorageOptions
function record(value: unknown, label: string): object {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new TypeError(`invalid ${label}`)
  return value
}
function fields(value: unknown, allowed: readonly string[], label: string): object {
  const item = record(value, label)
  for (const key of Reflect.ownKeys(item)) if (typeof key !== 'string' || !allowed.includes(key)) throw new TypeError(`unexpected ${label} field: ${String(key)}`)
  return item
}
function prop(value: object, key: string): unknown { return Object.getOwnPropertyDescriptor(value, key)?.value }
function root(value: unknown, label: string): string {
  if (typeof value !== 'string' || !isAbsolute(value) || resolve(value) !== value || dirname(value) === value || value.includes('\0')) throw new TypeError(`${label} must be a canonical absolute non-root path`)
  return value
}
function inside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

export function startStorage(services: Services, request: StartStorageInput): { store: ReturnType<typeof openStore>; binding: Binding | null } {
  const injected = record(services, 'services'), resolveDshHome = prop(injected, 'resolveDshHome'), hostSession = prop(injected, 'hostSession')
  if (typeof resolveDshHome !== 'function' || typeof hostSession !== 'function') throw new TypeError('invalid services')
  const configured = root(prop(injected, 'configuredHome'), 'configuredHome'), workspace = root(prop(injected, 'workspace'), 'workspace')
  const home = root(Reflect.apply(resolveDshHome, injected, []), 'resolved DSH home')
  if (home !== configured) throw new Error('configuredHome does not match resolveDshHome()')
  if (inside(home, workspace) || inside(workspace, home)) throw new Error('workspace overlaps home')
  const input = record(request, 'start storage request'), mode = prop(input, 'mode')
  const allowLegacy = prop(input, 'allowLegacy')
  if (allowLegacy !== undefined && typeof allowLegacy !== 'boolean') throw new TypeError('invalid allowLegacy')
  if (mode === 'initialize' || mode === 'new-team') {
    fields(input, ['mode', 'allowLegacy'], 'storage request')
    return { store: openStore({ home, workspace, mode: mode === 'initialize' ? 'initialize' : 'resume', allowLegacy }), binding: null }
  }
  if (mode !== 'resume') throw new TypeError('unknown storage mode')
  fields(input, ['mode', 'sessionId', 'instanceId', 'allowLegacy'], 'resume request')
  const sessionId = prop(input, 'sessionId'), instanceId = prop(input, 'instanceId')
  if (typeof sessionId !== 'string' || sessionId.trim().length === 0 || sessionId.trim().length > 512) throw new TypeError('invalid sessionId')
  if (typeof instanceId !== 'string' || !UUID.test(instanceId)) throw new TypeError('invalid instanceId')
  const found: unknown = Reflect.apply(hostSession, injected, [sessionId])
  if (typeof found !== 'object' || found === null || Array.isArray(found) || prop(found, 'id') !== sessionId) throw new Error('host session is not current')
  const store = openStore({ home, workspace, mode: 'resume', expectedInstanceId: instanceId, sessionId, allowLegacy })
  const binding = store.binding
  if (binding === null || binding.sessionId !== sessionId || binding.instanceId !== instanceId) {
    store.close()
    throw new Error('resumed storage binding does not match request')
  }
  return { store, binding }
}
