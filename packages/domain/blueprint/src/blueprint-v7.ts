import { laneWithinLane, toPathRuleSet } from '@dsh-agent-team/policy'
import { identifier, invalid, list, record } from './fields.ts'
import type { Obj, Stage } from './fields.ts'
import { ioBlock } from './effect.ts'
import { decode6Fields, validateProcessPolicies } from './version6.ts'

const RESTRICTION_FIELDS = ['owner', 'name', 'io'] as const
const NETWORK_FILTERING_CODE = 'UNSUPPORTED_NETWORK_FILTERING'
const INVALID_IO_CODE = 'INVALID_IO_BLOCK'
const INVALID_PROJECTION_CODE = 'INVALID_BLUEPRINT_PROJECTION'

interface BindingRef {
  readonly value: Obj
  readonly index: number
}

interface NormalizedRestriction {
  readonly owner: string
  readonly name: string
  readonly io: Obj
}

interface ExtractedRestrictions {
  readonly stripped: unknown[] | null
  readonly byIndex: ReadonlyMap<number, unknown>
}

function isPlainRecord(value: unknown): value is Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function coordinateKey(owner: string, name: string): string {
  return `${owner.length}:${owner}${name}`
}

function requireIo(value: unknown, path: string): Obj {
  if (!isPlainRecord(value)) {
    invalid(path, 'io must be a plain record with read, write, and network lanes', INVALID_IO_CODE)
  }
  return value
}

/**
 * Returns the ordering rank of a v7 network lane:
 * deny default deny (0) < deny default ask (1) < allow (2).
 * Destination filtering is not representable in v7.
 */
function networkLevel(io: Obj, ioPath: string): number {
  const network = io['network']
  if (!isPlainRecord(network)) {
    invalid(`${ioPath}.network`, 'network must be a plain lane record', INVALID_IO_CODE)
  }
  const mode = network['mode']
  if (mode === 'restricted') {
    invalid(
      `${ioPath}.network.mode`,
      'v7 supports only on/off network lanes (allow or deny); destination, address, port, DNS, proxy, and redirect filtering is unsupported',
      NETWORK_FILTERING_CODE,
    )
  }
  if (mode === 'allow') return 2
  if (mode === 'deny') {
    const fallback = network['default']
    if (fallback === 'deny') return 0
    if (fallback === 'ask') return 1
    invalid(`${ioPath}.network.default`, "network deny lanes require default 'ask' or 'deny'", 'INVALID_NETWORK_LANE')
  }
  invalid(`${ioPath}.network.mode`, "network mode must be 'allow' or 'deny' in v7", 'INVALID_NETWORK_LANE')
}

function extractToolRestrictions(doc: Obj): ExtractedRestrictions {
  const rawCeilings = doc['memberIoCeilings']
  if (!Array.isArray(rawCeilings)) {
    return { stripped: null, byIndex: new Map() }
  }
  const ceilings: readonly unknown[] = rawCeilings
  const byIndex = new Map<number, unknown>()
  let changed = false
  const stripped = ceilings.map((entry, index) => {
    if (!isPlainRecord(entry) || !Object.hasOwn(entry, 'toolRestrictions')) return entry
    changed = true
    const value = entry['toolRestrictions']
    if (value !== undefined) byIndex.set(index, value)
    const clone: Obj = { ...entry }
    delete clone['toolRestrictions']
    return clone
  })
  return { stripped: changed ? stripped : null, byIndex }
}

function checkNetworkList(value: unknown, basePath: string): void {
  if (!Array.isArray(value)) return
  const entries: readonly unknown[] = value
  for (const [index, entry] of entries.entries()) {
    if (!isPlainRecord(entry)) continue
    const ioPath = `${basePath}[${index}].io`
    const io = requireIo(entry['io'], ioPath)
    networkLevel(io, ioPath)
  }
}

function assertV7Networks(core: Obj): void {
  checkNetworkList(core['toolBindings'], '$.toolBindings')
  checkNetworkList(core['memberIoCeilings'], '$.memberIoCeilings')
}

function collectBindings(core: Obj): ReadonlyMap<string, BindingRef[]> {
  const byCoordinate = new Map<string, BindingRef[]>()
  const rawBindings = core['toolBindings']
  if (!Array.isArray(rawBindings)) return byCoordinate
  const bindings: readonly unknown[] = rawBindings
  for (const [index, entry] of bindings.entries()) {
    if (!isPlainRecord(entry)) continue
    const owner = entry['owner']
    const name = entry['name']
    if (typeof owner !== 'string' || typeof name !== 'string') continue
    const key = coordinateKey(owner, name)
    const reference: BindingRef = { value: entry, index }
    const existing = byCoordinate.get(key)
    if (existing === undefined) {
      byCoordinate.set(key, [reference])
    } else {
      existing.push(reference)
    }
  }
  return byCoordinate
}

function assertWithin(
  innerIo: Obj,
  outerIo: Obj,
  innerIoPath: string,
  outerIoPath: string,
  limitLabel: string,
  violationCode: string,
): void {
  for (const axis of ['read', 'write'] as const) {
    const innerLane = innerIo[axis]
    const outerLane = outerIo[axis]
    if (!isPlainRecord(innerLane)) {
      invalid(`${innerIoPath}.${axis}`, 'tool restriction io must declare its read and write lanes', INVALID_IO_CODE)
    }
    if (!isPlainRecord(outerLane)) {
      invalid(`${outerIoPath}.${axis}`, 'the limiting io declaration is missing a read or write lane', INVALID_IO_CODE)
    }
    if (!laneWithinLane(toPathRuleSet(innerLane), toPathRuleSet(outerLane))) {
      invalid(
        `${innerIoPath}.${axis}`,
        `tool restriction ${axis} lane exceeds the ${limitLabel}; restrictions may only narrow it, including deny exceptions and ask/allow precedence`,
        violationCode,
      )
    }
  }
  const innerNetwork = networkLevel(innerIo, innerIoPath)
  const outerNetwork = networkLevel(outerIo, outerIoPath)
  if (innerNetwork > outerNetwork) {
    invalid(
      `${innerIoPath}.network`,
      `tool restriction network lane exceeds the ${limitLabel}; restrictions may only narrow network access`,
      violationCode,
    )
  }
}

function parseCeilingRestrictions(
  rawRestrictions: unknown,
  ceiling: Obj,
  ceilingIndex: number,
  bindings: ReadonlyMap<string, BindingRef[]>,
): readonly NormalizedRestriction[] {
  const basePath = `$.memberIoCeilings[${ceilingIndex}]`
  const restrictionsPath = `${basePath}.toolRestrictions`
  const rawItems = list(rawRestrictions, restrictionsPath)
  const ceilingIo = requireIo(ceiling['io'], `${basePath}.io`)
  const templateId = typeof ceiling['templateId'] === 'string' ? ceiling['templateId'] : `#${String(ceilingIndex)}`
  const seen = new Set<string>()
  const result: NormalizedRestriction[] = []

  for (const [index, rawItem] of rawItems.entries()) {
    const itemPath = `${restrictionsPath}[${index}]`
    const item = record(rawItem, itemPath, RESTRICTION_FIELDS)
    const owner = identifier(item['owner'], `${itemPath}.owner`)
    const name = identifier(item['name'], `${itemPath}.name`)
    const key = coordinateKey(owner, name)

    if (seen.has(key)) {
      invalid(
        itemPath,
        `duplicate tool restriction for '${owner}/${name}' under template '${templateId}'; owner/name keys must be unique within one template`,
        'DUPLICATE_TOOL_RESTRICTION',
      )
    }
    seen.add(key)

    const matches = bindings.get(key)
    if (matches === undefined || matches.length === 0) {
      invalid(
        `${itemPath}.name`,
        `tool restriction '${owner}/${name}' does not match a declared toolBindings owner/name pair; v7 restrictions cannot introduce tools or change ownership`,
        'UNKNOWN_TOOL_BINDING',
      )
    }
    if (matches.length > 1) {
      invalid(
        `${itemPath}.name`,
        `tool restriction '${owner}/${name}' matches more than one declared toolBindings entry; the binding source/ownership is ambiguous`,
        'AMBIGUOUS_TOOL_BINDING',
      )
    }
    const binding = matches[0]
    if (binding === undefined) {
      invalid(`${itemPath}.name`, `tool restriction '${owner}/${name}' has no usable tool binding`, 'UNKNOWN_TOOL_BINDING')
    }

    const io = ioBlock(item['io'], `${itemPath}.io`)
    networkLevel(io, `${itemPath}.io`)
    assertWithin(
      io,
      ceilingIo,
      `${itemPath}.io`,
      `${basePath}.io`,
      `memberIoCeilings limit for template '${templateId}'`,
      'RESTRICTION_EXCEEDS_MEMBER_CEILING',
    )

    const bindingIoPath = `$.toolBindings[${binding.index}].io`
    const bindingIo = requireIo(binding.value['io'], bindingIoPath)
    assertWithin(
      io,
      bindingIo,
      `${itemPath}.io`,
      bindingIoPath,
      `declared tool binding '${owner}/${name}'`,
      'RESTRICTION_EXCEEDS_TOOL_BINDING',
    )

    result.push({ owner, name, io })
  }

  return result
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const entries: readonly unknown[] = value
    return entries.map(cloneValue)
  }
  if (isPlainRecord(value)) {
    const copy: Obj = {}
    for (const [key, item] of Object.entries(value)) {
      copy[key] = cloneValue(item)
    }
    return copy
  }
  return value
}

function cloneRestriction(entry: NormalizedRestriction): Obj {
  return {
    owner: entry.owner,
    name: entry.name,
    io: cloneValue(entry.io),
  }
}

function attachRestrictions(
  base: Obj,
  restrictionsByIndex: ReadonlyMap<number, readonly NormalizedRestriction[]>,
): Obj {
  if (restrictionsByIndex.size === 0) return base
  const rawCeilings = base['memberIoCeilings']
  if (!Array.isArray(rawCeilings)) {
    invalid(
      '$.memberIoCeilings',
      'memberIoCeilings is missing from the normalized projection while toolRestrictions are present',
      INVALID_PROJECTION_CODE,
    )
  }
  const ceilings: readonly unknown[] = rawCeilings

  for (const index of restrictionsByIndex.keys()) {
    const entry = ceilings[index]
    if (index < 0 || index >= ceilings.length || !isPlainRecord(entry)) {
      invalid(`$.memberIoCeilings[${index}]`, 'normalized member ceiling is unavailable for toolRestrictions attachment', INVALID_PROJECTION_CODE)
    }
  }

  const merged = ceilings.map((entry, index) => {
    const restrictions = restrictionsByIndex.get(index)
    if (restrictions === undefined) return entry
    if (!isPlainRecord(entry)) {
      invalid(`$.memberIoCeilings[${index}]`, 'normalized member ceiling must be a plain record', INVALID_PROJECTION_CODE)
    }
    return { ...entry, toolRestrictions: restrictions.map(cloneRestriction) }
  })

  return { ...base, memberIoCeilings: merged }
}

/**
 * Decode a v7 authoring document. The v6 core is validated by decode6Fields after
 * removing v7-only toolRestrictions; the normalized restrictions are then
 * checked against both template ceilings and declared tool bindings.
 */
export function decode7(raw: Obj): Stage {
  const doc = record(raw, '$')
  const version = doc['schemaVersion']
  if (version !== 7) {
    const detail = typeof version === 'number'
      ? `the v7 authoring grammar requires schemaVersion 7, got ${String(version)}`
      : 'the v7 authoring grammar requires integer schemaVersion 7'
    invalid(
      '$.schemaVersion',
      detail,
      Number.isInteger(version) ? 'SCHEMA_VERSION_MISMATCH' : 'SCHEMA_VERSION_UNSUPPORTED',
    )
  }

  const extracted = extractToolRestrictions(doc)
  const input6: Obj = { ...doc, schemaVersion: 6 }
  if (extracted.stripped !== null) {
    input6['memberIoCeilings'] = extracted.stripped
  }

  const stage6 = decode6Fields(input6)
  const core6 = stage6.data
  assertV7Networks(core6)

  const restrictionsByIndex = new Map<number, readonly NormalizedRestriction[]>()
  if (extracted.byIndex.size > 0) {
    const normalizedCeilingsRaw = core6['memberIoCeilings']
    if (!Array.isArray(normalizedCeilingsRaw)) {
      invalid(
        '$.memberIoCeilings',
        'memberIoCeilings must be present when toolRestrictions are declared',
        INVALID_PROJECTION_CODE,
      )
    }
    const normalizedCeilings: readonly unknown[] = normalizedCeilingsRaw
    const bindings = collectBindings(core6)

    for (const [index, rawRestrictions] of extracted.byIndex.entries()) {
      const ceilingRaw = normalizedCeilings[index]
      if (index < 0 || index >= normalizedCeilings.length || !isPlainRecord(ceilingRaw)) {
        invalid(
          `$.memberIoCeilings[${index}]`,
          'normalized member ceiling is missing for declared toolRestrictions',
          INVALID_PROJECTION_CODE,
        )
      }
      restrictionsByIndex.set(index, parseCeilingRestrictions(rawRestrictions, ceilingRaw, index, bindings))
    }
  }

  const data = attachRestrictions({ ...core6, schemaVersion: 7 }, restrictionsByIndex)
  const hashable = attachRestrictions({ ...stage6.hashable, schemaVersion: 7 }, restrictionsByIndex)
  validateProcessPolicies(data)
  return { data, hashable }
}
