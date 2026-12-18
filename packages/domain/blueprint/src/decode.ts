import { createHash } from 'node:crypto'
import yamlModule from 'yaml'
import { invalid, record, type Obj, type Stage } from './fields.ts'
import { decode3 } from './version3.ts'
import { decode4 } from './version4.ts'
import { decode5 } from './version5.ts'
import { decode6 } from './version6.ts'
import { decode7 } from './blueprint-v7.ts'

export type Blueprint = Readonly<{
  version: number
  source: string
  data: Obj
  contentHash: string
  backend: 'landlock' | 'bwrap'
}>

const CORE_TAGS: ReadonlySet<string> = new Set([
  'tag:yaml.org,2002:null',
  'tag:yaml.org,2002:bool',
  'tag:yaml.org,2002:int',
  'tag:yaml.org,2002:float',
  'tag:yaml.org,2002:str',
  'tag:yaml.org,2002:map',
  'tag:yaml.org,2002:seq',
])

const SAFE_SEGMENT = /^[A-Za-z_$][A-Za-z0-9_$-]*$/

function propertyPath(path: string, key: string): string {
  return SAFE_SEGMENT.test(key) ? `${path}.${key}` : `${path}[?]`
}

function isArrayIndexKey(key: string, length: number): boolean {
  if (key.length === 0) return false
  const index = Number(key)
  return (
    Number.isInteger(index) &&
    index >= 0 &&
    index < length &&
    String(index) === key
  )
}

function assertPlainData(
  value: unknown,
  path: string,
  ancestors: Set<object>,
): void {
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'string'
  ) {
    return
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      invalid(path, 'numbers must be finite', 'BLUEPRINT_DATA_INVALID')
    }
    return
  }

  if (typeof value !== 'object') {
    return invalid(
      path,
      'must contain only plain objects, arrays, and lossless data values',
      'BLUEPRINT_DATA_INVALID',
    )
  }

  if (ancestors.has(value)) {
    return invalid(path, 'must not contain cycles', 'BLUEPRINT_DATA_INVALID')
  }

  ancestors.add(value)
  try {
    if (Array.isArray(value)) {
      if (Object.getPrototypeOf(value) !== Array.prototype) {
        invalid(path, 'must contain only plain arrays', 'BLUEPRINT_DATA_INVALID')
      }

      for (const key of Reflect.ownKeys(value)) {
        if (key === 'length') continue
        if (typeof key !== 'string' || !isArrayIndexKey(key, value.length)) {
          invalid(
            path,
            'arrays must not have extra properties',
            'BLUEPRINT_DATA_INVALID',
          )
        }
      }

      for (let index = 0; index < value.length; index += 1) {
        const descriptor = Object.getOwnPropertyDescriptor(value, index)
        const itemPath = `${path}[${index}]`
        if (
          descriptor === undefined ||
          !('value' in descriptor) ||
          !descriptor.enumerable
        ) {
          invalid(
            itemPath,
            'array elements must be plain data properties',
            'BLUEPRINT_DATA_INVALID',
          )
        }
        assertPlainData(descriptor.value, itemPath, ancestors)
      }
      return
    }

    const prototype: unknown = Object.getPrototypeOf(value)
    if (prototype !== Object.prototype && prototype !== null) {
      invalid(
        path,
        'must contain only plain objects',
        'BLUEPRINT_DATA_INVALID',
      )
    }

    for (const key of Reflect.ownKeys(value)) {
      if (typeof key !== 'string') {
        invalid(
          path,
          'must not contain symbol-keyed properties',
          'BLUEPRINT_DATA_INVALID',
        )
      }

      const itemPath = propertyPath(path, key)
      const descriptor = Object.getOwnPropertyDescriptor(value, key)
      if (
        descriptor === undefined ||
        !('value' in descriptor) ||
        !descriptor.enumerable
      ) {
        invalid(
          itemPath,
          'properties must be plain enumerable data properties',
          'BLUEPRINT_DATA_INVALID',
        )
      }
      assertPlainData(descriptor.value, itemPath, ancestors)
    }
  } finally {
    ancestors.delete(value)
  }
}

function readFrontmatterYaml(source: string): string {
  if (typeof source !== 'string') {
    return invalid('$', 'blueprint source must be a string', 'BLUEPRINT_SOURCE_INVALID')
  }

  const body = source.startsWith('\uFEFF') ? source.slice(1) : source
  const lines = body.replace(/\r\n?/g, '\n').split('\n')

  if (lines[0] !== '---') {
    return invalid(
      '$',
      'blueprint must start with a --- frontmatter line',
      'BLUEPRINT_FRONTMATTER_INVALID',
    )
  }

  let closing = -1
  for (let index = 1; index < lines.length; index += 1) {
    if (lines[index] === '---') {
      closing = index
      break
    }
  }

  if (closing < 0) {
    return invalid(
      '$',
      'blueprint frontmatter is not closed by a --- line',
      'BLUEPRINT_FRONTMATTER_INVALID',
    )
  }

  for (let index = closing + 1; index < lines.length; index += 1) {
    if ((lines[index] ?? '').trim().length > 0) {
      return invalid(
        '$',
        'blueprint must not contain a body after the frontmatter',
        'BLUEPRINT_BODY_FORBIDDEN',
      )
    }
  }

  return lines.slice(1, closing).join('\n')
}

function readYamlDocument(text: string) {
  try {
    return yamlModule.parseDocument(text, {
      schema: 'core',
      strict: true,
      uniqueKeys: true,
      merge: false,
      prettyErrors: false,
    })
  } catch {
    return invalid(
      '$',
      'blueprint frontmatter is not valid YAML',
      'BLUEPRINT_YAML_INVALID',
    )
  }
}

function inspectNodeMetadata(node: {
  readonly anchor?: string | null
  readonly tag?: string
}): void {
  if (node.anchor !== undefined && node.anchor !== null) {
    invalid(
      '$',
      'YAML anchors and aliases are not allowed',
      'BLUEPRINT_YAML_ALIAS',
    )
  }
  if (node.tag !== undefined && !CORE_TAGS.has(node.tag)) {
    invalid(
      '$',
      'custom or unsupported YAML tags are not allowed',
      'BLUEPRINT_YAML_TAG',
    )
  }
}

function inspectNode(node: unknown): void {
  if (node === null || node === undefined) return

  if (yamlModule.isAlias(node)) {
    return invalid(
      '$',
      'YAML anchors and aliases are not allowed',
      'BLUEPRINT_YAML_ALIAS',
    )
  }

  if (yamlModule.isScalar(node)) {
    inspectNodeMetadata(node)
    return
  }

  if (yamlModule.isSeq(node)) {
    inspectNodeMetadata(node)
    for (const item of node.items) inspectNode(item)
    return
  }

  if (!yamlModule.isMap(node)) {
    return invalid(
      '$',
      'frontmatter contains an unsupported YAML node',
      'BLUEPRINT_YAML_INVALID',
    )
  }

  inspectNodeMetadata(node)
  const seen = new Set<string>()

  for (const pair of node.items) {
    const key = pair.key
    if (yamlModule.isAlias(key)) {
      invalid(
        '$',
        'YAML anchors and aliases are not allowed',
        'BLUEPRINT_YAML_ALIAS',
      )
    }
    if (!yamlModule.isScalar(key) || typeof key.value !== 'string') {
      invalid(
        '$',
        'mapping keys must be plain strings',
        'BLUEPRINT_YAML_KEY',
      )
    }

    inspectNodeMetadata(key)
    const name = key.value
    if (name === '<<') {
      invalid('$', 'YAML merge keys are not allowed', 'BLUEPRINT_YAML_MERGE_KEY')
    }
    if (seen.has(name)) {
      invalid(
        '$',
        'duplicate mapping keys are not allowed',
        'BLUEPRINT_YAML_DUPLICATE_KEY',
      )
    }
    seen.add(name)
    inspectNode(pair.value)
  }
}

function parseYaml(text: string): unknown {
  const document = readYamlDocument(text)
  if (document.errors.length > 0 || document.warnings.length > 0) {
    return invalid(
      '$',
      'blueprint frontmatter is not valid YAML',
      'BLUEPRINT_YAML_INVALID',
    )
  }

  inspectNode(document.contents)

  const value: unknown = (() => {
    try {
      return document.toJS({ maxAliasCount: 0 }) as unknown
    } catch {
      return invalid(
        '$',
        'blueprint frontmatter could not be decoded',
        'BLUEPRINT_YAML_INVALID',
      )
    }
  })()

  assertPlainData(value, '$', new Set<object>())
  return value
}

function requireVersion(raw: Obj): number {
  const version = raw.schemaVersion
  if (
    typeof version !== 'number' ||
    !Number.isInteger(version) ||
    version < 3 ||
    version > 7
  ) {
    return invalid(
      'schemaVersion',
      'supported blueprint schema versions are 3 through 7',
      'SCHEMA_VERSION_MISMATCH',
    )
  }
  return version
}

function decodeStage(version: number, raw: Obj): Stage {
  switch (version) {
    case 3:
      return decode3(raw)
    case 4:
      return decode4(raw)
    case 5:
      return decode5(raw)
    case 6:
      return decode6(raw)
    case 7:
      return decode7(raw)
    default:
      return invalid(
        'schemaVersion',
        'supported blueprint schema versions are 3 through 7',
        'SCHEMA_VERSION_MISMATCH',
      )
  }
}

function encodePrimitive(value: string | number): string {
  const encoded = JSON.stringify(value)
  if (encoded === undefined) {
    return invalid('$', 'value cannot be encoded canonically', 'BLUEPRINT_DATA_INVALID')
  }
  return encoded
}

function canonicalJson(value: unknown): string {
  if (value === null) return 'null'

  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false'
    case 'number':
    case 'string':
      return encodePrimitive(value)
    case 'object': {
      if (Array.isArray(value)) {
        return `[${value.map((item) => canonicalJson(item)).join(',')}]`
      }

      const object = value as Obj
      const keys = Object.keys(object).sort((left, right) =>
        left < right ? -1 : left > right ? 1 : 0,
      )
      const entries = keys.map(
        (key) => `${encodePrimitive(key)}:${canonicalJson(object[key])}`,
      )
      return `{${entries.join(',')}}`
    }
    default:
      return invalid('$', 'hash input is not plain data', 'BLUEPRINT_DATA_INVALID')
  }
}

function deriveHash(hashable: Obj): string {
  const canonical = canonicalJson(hashable)
  const digest = createHash('sha256').update(canonical, 'utf8').digest('hex')
  return `sha256:${digest}`
}

function freezeDeep<T>(value: T): T {
  if (value !== null && typeof value === 'object') {
    if (Array.isArray(value)) {
      for (const item of value) freezeDeep(item)
    } else {
      for (const item of Object.values(value as Obj)) freezeDeep(item)
    }
    Object.freeze(value)
  }
  return value
}

function backendFor(version: number, raw: Obj): Blueprint['backend'] {
  if (version < 6) return 'landlock'

  const backend = raw.sandboxBackend
  if (backend === undefined) return 'landlock'
  if (backend === 'landlock' || backend === 'bwrap') return backend

  return invalid(
    'sandboxBackend',
    'must be landlock or bwrap',
    'BLUEPRINT_BACKEND_INVALID',
  )
}

export function decodeBlueprint(source: string): Blueprint {
  const raw = record(parseYaml(readFrontmatterYaml(source)), '$')
  const version = requireVersion(raw)
  const stage = decodeStage(version, raw)

  assertPlainData(stage.hashable, '$', new Set<object>())
  assertPlainData(stage.data, '$', new Set<object>())

  const document: Blueprint = Object.freeze({
    version,
    source,
    data: freezeDeep(stage.data),
    contentHash: deriveHash(stage.hashable),
    backend: backendFor(version, raw),
  })

  return document
}

export function writeBlueprint(document: Obj): string {
  const input = record(document, '$')
  assertPlainData(input, '$', new Set<object>())

  const candidate: Obj = Object.hasOwn(input, 'schemaVersion')
    ? input
    : { schemaVersion: 7, ...input }

  let rendered: string
  try {
    rendered = yamlModule.stringify(candidate, {
      aliasDuplicateObjects: false,
      lineWidth: 0,
    })
  } catch {
    return invalid(
      '$',
      'blueprint could not be serialized as YAML',
      'BLUEPRINT_SERIALIZE_INVALID',
    )
  }

  if (typeof rendered !== 'string' || rendered.length === 0) {
    return invalid(
      '$',
      'blueprint could not be serialized as YAML',
      'BLUEPRINT_SERIALIZE_INVALID',
    )
  }

  const yamlText = rendered.endsWith('\n') ? rendered.slice(0, -1) : rendered
  const source = `---\n${yamlText}\n---\n`
  decodeBlueprint(source)
  return source
}
