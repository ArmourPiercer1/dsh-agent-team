// Policy values cross a trust boundary as data. Inspect descriptors before reading
// and copy the tree so freezing a snapshot never freezes a caller's own objects.
export function requireValue(condition: unknown, reason: string): asserts condition {
  if (!condition) throw new TypeError(reason)
}

export function fields(value: unknown, allowed: readonly string[], name: string) {
  requireValue(value !== null && typeof value === 'object' && !Array.isArray(value), 'invalid ' + name)
  for (const key of Object.keys(value)) requireValue(allowed.includes(key), 'unknown field in ' + name + ': ' + key)
}

export function text(value: unknown, name: string): asserts value is string {
  requireValue(typeof value === 'string' && value.length && value === value.trim() &&
    !/[\u0000-\u001f\u007f-\u009f\ud800-\udfff]/u.test(value), 'invalid ' + name)
}

function copy(value: unknown, depth: number): unknown {
  requireValue(depth < 16, 'unexpected nesting')
  if (value === null || ['number', 'string', 'boolean'].includes(typeof value)) return value
  requireValue(typeof value === 'object', 'expected plain data')
  const array = Array.isArray(value)
  const proto = Object.getPrototypeOf(value)
  requireValue(array ? proto === Array.prototype : proto === Object.prototype || proto === null, 'non-plain input')
  const keys = Reflect.ownKeys(value)
  const entries = []
  for (const key of keys) {
    if (array && key === 'length') continue
    const desc = Object.getOwnPropertyDescriptor(value, key)
    requireValue(typeof key === 'string' && desc?.enumerable && 'value' in desc, 'unexpected property')
    requireValue(!array || key === String(entries.length), 'sparse array or extra field')
    entries.push([key, copy(desc.value, depth + 1)] as const)
  }
  if (!array) return Object.fromEntries(entries)
  requireValue(entries.length === value.length, 'sparse array')
  return entries.map(([, item]) => item)
}

export function data<T>(value: T): T {
  return copy(value, 0) as T
}

export function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child)
    Object.freeze(value)
  }
  return value
}

export function compare(a: string, b: string) {
  return a < b ? -1 : a > b ? 1 : 0
}
