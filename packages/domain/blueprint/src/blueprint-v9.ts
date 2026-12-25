import { invalid, identifier, list, oneOf, record } from './fields.ts'
import type { Obj, Stage } from './fields.ts'
import { ioBlock } from './effect.ts'
import { decode8 } from './blueprint-v8.ts'

const EXTERNAL_FIELDS = ['name', 'source', 'effect', 'constraintMethod', 'authorization', 'io'] as const
const EXTERNAL_EFFECTS = ['read', 'write', 'network', 'no-persistent-effect'] as const
const EXTERNAL_METHODS = ['fs', 'subprocess', 'pty', 'none'] as const
const EXTERNAL_AUTHORIZATIONS = ['allow', 'ask', 'deny'] as const

type ExternalEffect = (typeof EXTERNAL_EFFECTS)[number]
type ExternalMethod = (typeof EXTERNAL_METHODS)[number]

type ExternalTool = Readonly<{
  name: string
  source: string
  effect: ExternalEffect
  constraintMethod: ExternalMethod
  authorization: 'allow' | 'ask' | 'deny'
  io?: Obj
}>

function parseExternalTools(value: unknown): readonly ExternalTool[] {
  if (value === undefined) return []
  const entries = list(value, '$.externalTools')
  const names = new Set<string>()
  return entries.map((item, index): ExternalTool => {
    const path = `$.externalTools[${index}]`
    const entry = record(item, path, EXTERNAL_FIELDS)
    const name = identifier(entry['name'], `${path}.name`)
    const source = identifier(entry['source'], `${path}.source`)
    if (names.has(name)) {
      invalid(`${path}.name`, `external tool name '${name}' is already declared`, 'BLUEPRINT_DUPLICATE_VALUE')
    }
    names.add(name)
    const effect = oneOf(entry['effect'], `${path}.effect`, EXTERNAL_EFFECTS)
    const constraintMethod = oneOf(entry['constraintMethod'], `${path}.constraintMethod`, EXTERNAL_METHODS)
    const authorization = oneOf(entry['authorization'], `${path}.authorization`, EXTERNAL_AUTHORIZATIONS)
    if (constraintMethod === 'none') {
      if (entry['io'] !== undefined) {
        invalid(`${path}.io`, 'constraintMethod none declares no fine-grained control and must not declare io', 'BLUEPRINT_INVALID')
      }
      return { name, source, effect, constraintMethod, authorization }
    }
    if (effect === 'no-persistent-effect') {
      invalid(`${path}.effect`, 'no-persistent-effect tools must use constraintMethod none', 'BLUEPRINT_INVALID')
    }
    if (constraintMethod === 'pty' && effect !== 'write') {
      invalid(`${path}.effect`, 'constraintMethod pty accepts only effect write', 'BLUEPRINT_INVALID')
    }
    if (entry['io'] === undefined) {
      if (authorization !== 'deny') {
        invalid(`${path}.io`, `constraintMethod ${constraintMethod} requires io lanes unless authorization is deny`, 'BLUEPRINT_INVALID')
      }
      return { name, source, effect, constraintMethod, authorization }
    }
    const io = ioBlock(entry['io'], `${path}.io`)
    return { name, source, effect, constraintMethod, authorization, io }
  })
}

function sanitize(doc: Obj): Obj {
  const input: Obj = { ...doc, schemaVersion: 8 }
  delete input['externalTools']
  return input
}

export function decode9(raw: Obj): Stage {
  const doc = record(raw, '$')
  if (doc['schemaVersion'] !== 9) {
    invalid(
      '$.schemaVersion',
      typeof doc['schemaVersion'] === 'number'
        ? `the v9 authoring grammar requires schemaVersion 9, got ${String(doc['schemaVersion'])}`
        : 'the v9 authoring grammar requires integer schemaVersion 9',
      Number.isInteger(doc['schemaVersion']) ? 'SCHEMA_VERSION_MISMATCH' : 'SCHEMA_VERSION_UNSUPPORTED',
    )
  }
  if (Object.keys(doc).length === 1) {
    invalid('schemaVersion', 'supported blueprint schema versions are 3 through 7 and 8 or 9', 'SCHEMA_VERSION_MISMATCH')
  }
  const hasExternalTools = Object.hasOwn(doc, 'externalTools')
  const externalTools = parseExternalTools(doc['externalTools'])
  const stage = decode8(sanitize(doc))
  const data: Obj = {
    ...stage.data,
    schemaVersion: 9,
    ...(hasExternalTools ? { externalTools } : {}),
  }
  const hashable: Obj = {
    ...stage.hashable,
    schemaVersion: 9,
    ...(hasExternalTools ? { externalTools } : {}),
  }
  return { data, hashable }
}
