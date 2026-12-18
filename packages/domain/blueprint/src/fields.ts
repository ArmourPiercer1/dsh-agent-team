export class BlueprintError extends Error {
  readonly code: string
  readonly path: string
  constructor(code: string, path: string, message: string) {
    super(message)
    this.name = 'BlueprintError'
    this.code = code.replaceAll('-', '_').toUpperCase()
    this.path = path
  }
}

export type Obj = Record<string, unknown>

export interface Stage {
  data: Obj
  hashable: Obj
}

const DEFAULT_CODE = 'BLUEPRINT_INVALID'
const SAFE_SEGMENT = /^[A-Za-z_$][A-Za-z0-9_$-]*$/

function propertyPath(path: string, key: string): string {
  return SAFE_SEGMENT.test(key) ? `${path}.${key}` : path
}

export function invalid(path: string, detail: string, code = DEFAULT_CODE): never {
  const message = `${path}: ${detail}`
  throw new BlueprintError(code, path, message)
}

export function record(
  value: unknown,
  path: string,
  allowed?: readonly string[],
): Obj {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    return invalid(path, 'must be a plain object')
  }

  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) {
    return invalid(path, 'must be a plain object')
  }

  const permitted = allowed === undefined ? undefined : new Set(allowed)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') {
      return invalid(path, 'must not contain symbol-keyed properties')
    }
    if (permitted !== undefined && !permitted.has(key)) {
      const choices =
        allowed !== undefined && allowed.length > 0
          ? `; use one of: ${allowed.join(', ')}`
          : ''
      return invalid(
        propertyPath(path, key),
        `unknown field; remove it${choices}`,
        'BLUEPRINT_UNKNOWN_FIELD',
      )
    }
  }

  return value as Obj
}

export function list(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) {
    return invalid(path, 'must be an array')
  }
  return value as unknown[]
}

export function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    return invalid(path, 'must be a non-empty string')
  }
  return value
}

export function identifier(value: unknown, path: string): string {
  if (
    typeof value !== 'string' ||
    value.length === 0 ||
    /[\s\u0000-\u001f\u007f-\u009f]/u.test(value)
  ) {
    return invalid(
      path,
      'must be a non-empty identifier without whitespace or control characters',
    )
  }
  return value
}

export function unique(values: readonly string[], path: string): void {
  const seen = new Set<string>()
  for (const value of values) {
    if (seen.has(value)) {
      invalid(path, 'values must be unique', 'BLUEPRINT_DUPLICATE_VALUE')
    }
    seen.add(value)
  }
}

export function oneOf<T extends string>(
  value: unknown,
  path: string,
  values: readonly T[],
): T {
  if (!values.some((candidate) => candidate === value)) {
    return invalid(path, `must be one of: ${values.join(', ')}`)
  }
  return value as T
}
