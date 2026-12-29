import type { Binding, WebName } from './services.ts'

export const DENIED = 'managed read refused', WEB_DENIED = 'managed web refused'
export const WEB_NAMES: readonly WebName[] = ['web_search', 'web_fetch']

export function refuse(): never { throw new Error(DENIED) }
export function refuseWeb(): never { throw new Error(WEB_DENIED) }
export function present(value: unknown): value is object { return (typeof value === 'object' && value !== null) || typeof value === 'function' }
export function record(value: unknown): value is Record<string, unknown> { return typeof value === 'object' && value !== null && !Array.isArray(value) }

export function isWebName(value: string): value is WebName { return value === 'web_search' || value === 'web_fetch' }
export function bindingCurrent(binding: Binding): boolean {
  const current = binding.current
  return current === undefined || (typeof current === 'function' && current() === true)
}
export function snapshotHasTool(snapshot: unknown, key: Binding['key']): boolean {
  try {
    if (!record(snapshot)) return false
    const tools = snapshot.tools
    if (!Array.isArray(tools)) return false
    for (const item of tools as readonly unknown[]) {
      if (!record(item) || !record(item.capability)) continue
      const actual = item.capability.key
      if (!record(actual)) continue
      if (actual.source === key.source && actual.owner === key.owner && actual.name === key.name) return true
    }
  } catch {}
  return false
}

export function webKey(map: unknown, name: WebName): Binding['key'] | undefined {
  if (!record(map)) return undefined
  const key = map[name]
  if (!record(key)) return undefined
  const { source, owner, name: actual } = key
  if (typeof source !== 'string' || !source.length || typeof owner !== 'string' ||
    !owner.length || actual !== name) return undefined
  return key as unknown as Binding['key']
}
export function freezeBinding(source: Binding): Binding {
  const key = source.key, current = source.current, sourceWeb: unknown = source.web, admit = source.admit, declaredTools = source.declaredTools
  if (admit !== undefined && (source.context.subject.product !== 'team' || typeof admit !== 'function')) refuse()
  if (current !== undefined && typeof current !== 'function') refuse()
  const copiedKey = Object.freeze({ source: key.source, owner: key.owner, name: key.name })
  const copy: Binding = {
    context: source.context, snapshot: source.snapshot, key: copiedKey, service: source.service,
    ...(current === undefined ? {} : { current }),
    ...(admit === undefined ? {} : { admit }),
    ...(declaredTools === undefined ? {} : { declaredTools }),
  }
  if (sourceWeb === undefined) return Object.freeze(copy)
  const web: Partial<Record<WebName, Binding['key']>> = {}
  for (const name of WEB_NAMES) {
    const entry = webKey(sourceWeb, name)
    if (entry) web[name] = Object.freeze({ source: entry.source, owner: entry.owner, name: entry.name })
  }
  return Object.freeze({ ...copy, web: Object.freeze(web) })
}
