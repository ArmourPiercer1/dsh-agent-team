import { toLocatorKey } from '@dsh-agent-team/policy'
import { invalid, list, oneOf, record, text } from './fields.ts'
import type { Obj } from './fields.ts'

const CONTROL_CHARS = /[\u0000-\u001F\u007F]/
const IO_FIELDS: readonly string[] = ['read', 'write', 'network']
const RW_MODES = ['all', 'restricted'] as const
const NETWORK_MODES = ['allow', 'restricted', 'deny'] as const
const NETWORK_DEFAULTS = ['ask', 'deny'] as const
const RW_ALL_FIELDS: readonly string[] = ['mode', 'deny']
const RW_RESTRICTED_FIELDS: readonly string[] = ['mode', 'allow', 'ask', 'deny']
const NETWORK_ALL_FIELDS: readonly string[] = ['mode']
const NETWORK_RESTRICTED_FIELDS: readonly string[] = ['mode', 'allow', 'ask', 'deny', 'default']
const NETWORK_DENY_FIELDS: readonly string[] = ['mode', 'default']

type ModeGroup = readonly [string, readonly string[]]

const RW_GROUPS: readonly ModeGroup[] = [
  ['all', RW_ALL_FIELDS],
  ['restricted', RW_RESTRICTED_FIELDS],
]

const NETWORK_GROUPS: readonly ModeGroup[] = [
  ['allow', NETWORK_ALL_FIELDS],
  ['restricted', NETWORK_RESTRICTED_FIELDS],
  ['deny', NETWORK_DENY_FIELDS],
]

function required(source: Obj, key: string, path: string): unknown {
  if (!Object.hasOwn(source, key) || source[key] === undefined) {
    invalid(
      `${path}.${key}`,
      `'${key}' is required in a declared effect block; omissions are never defaulted`,
      'ambiguous-omission',
    )
  }
  return source[key]
}

function rejectForeignKeys(
  source: Obj,
  path: string,
  allowed: readonly string[],
  groups: readonly ModeGroup[],
  label: string,
): void {
  for (const key of Object.keys(source)) {
    if (key === 'mode' || allowed.includes(key)) continue

    const owner = groups.find(([, fields]) => fields.includes(key))
    if (owner !== undefined) {
      invalid(
        `${path}.${key}`,
        `field '${key}' is only meaningful under mode '${owner[0]}' and is refused under the declared mode`,
        'ambiguous-omission',
      )
    }

    invalid(
      `${path}[?]`,
      `field is outside the closed ${label} lane shape`,
      'unknown-field',
    )
  }
}

function locatorList(value: unknown, path: string): string[] {
  const items = list(value, path)
  const out: string[] = []

  items.forEach((item, index) => {
    const itemPath = `${path}[${String(index)}]`
    const locator = text(item, itemPath)

    const { segments } = toLocatorKey(locator)
    if (CONTROL_CHARS.test(locator) || segments.some(segment => segment.trim() !== segment)) {
      invalid(
        itemPath,
        'a locator must not contain control characters or padded path segments',
        'field-type',
      )
    }

    if (segments.includes('..')) {
      invalid(
        itemPath,
        "'..' segments are refused in any position, even when folding keeps the path inside",
        'path-unresolvable',
      )
    }

    out.push(locator)
  })

  return out
}

function rwLane(raw: unknown, path: string, label: string): Obj {
  const lane = record(raw, path)
  const mode = oneOf(required(lane, 'mode', path), `${path}.mode`, RW_MODES)
  const allowed = mode === 'all' ? RW_ALL_FIELDS : RW_RESTRICTED_FIELDS

  rejectForeignKeys(lane, path, allowed, RW_GROUPS, label)

  const out: Obj = { mode }
  if (mode === 'all') {
    out['deny'] = locatorList(required(lane, 'deny', path), `${path}.deny`)
  } else {
    out['allow'] = locatorList(required(lane, 'allow', path), `${path}.allow`)
    out['ask'] = locatorList(required(lane, 'ask', path), `${path}.ask`)
    out['deny'] = locatorList(required(lane, 'deny', path), `${path}.deny`)
  }
  return out
}

function networkLane(raw: unknown, path: string): Obj {
  const lane = record(raw, path)
  const mode = oneOf(required(lane, 'mode', path), `${path}.mode`, NETWORK_MODES)
  const allowed =
    mode === 'allow'
      ? NETWORK_ALL_FIELDS
      : mode === 'restricted'
        ? NETWORK_RESTRICTED_FIELDS
        : NETWORK_DENY_FIELDS

  rejectForeignKeys(lane, path, allowed, NETWORK_GROUPS, 'network')

  const out: Obj = { mode }
  const fallback = (value: unknown): 'ask' | 'deny' => {
    const declared = oneOf(value, `${path}.default`, NETWORK_DEFAULTS)
    if (declared === 'ask') {
      invalid(
        `${path}.default`,
        "network default 'ask' has no approval consumer in this version; declare network access as 'deny'",
        'UNSUPPORTED_NETWORK_ASK',
      )
    }
    return declared
  }
  if (mode === 'restricted') {
    out['allow'] = locatorList(required(lane, 'allow', path), `${path}.allow`)
    out['ask'] = locatorList(required(lane, 'ask', path), `${path}.ask`)
    out['deny'] = locatorList(required(lane, 'deny', path), `${path}.deny`)
    out['default'] = fallback(required(lane, 'default', path))
  } else if (mode === 'deny') {
    out['default'] = fallback(required(lane, 'default', path))
  }

  return out
}

export function ioBlock(raw: unknown, path: string): Obj {
  const source = record(raw, path)

  for (const key of Object.keys(source)) {
    if (!IO_FIELDS.includes(key)) {
      invalid(
        `${path}[?]`,
        `field is outside the closed io shape (read | write | network)`,
        'unknown-field',
      )
    }
  }

  const read = rwLane(required(source, 'read', path), `${path}.read`, 'read')
  const write = rwLane(required(source, 'write', path), `${path}.write`, 'write')
  const network = networkLane(required(source, 'network', path), `${path}.network`)

  return { read, write, network }
}
