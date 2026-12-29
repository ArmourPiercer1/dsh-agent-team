import { identifier, invalid, list, oneOf, record } from './fields.ts'
import type { Obj, Stage } from './fields.ts'
import { ioBlock } from './effect.ts'
import { decode3 } from './version3.ts'

const TOOL_BINDING_FIELDS: readonly string[] = ['owner', 'name', 'authorization', 'io', 'execution']
const MEMBER_CEILING_FIELDS: readonly string[] = ['templateId', 'io']
const REMOVED_ENTRY_FIELDS: readonly string[] = ['shadowExecute']
const REMOVED_EXECUTION_FIELDS: readonly string[] = ['kind', 'adapterId', 'runnerId']
const AUTHORIZATIONS = ['allow', 'ask', 'deny'] as const
const SHELL_TOOLS: readonly string[] = ['bash', 'pwsh']
const IMPLEMENTATION_ORIGINS = [
  'dsh-native',
  'team-trusted-extension',
  'standalone-runner',
  'remote-provider',
] as const
const EXECUTION_BOUNDARIES = ['trusted-host', 'confined-subprocess', 'delegated-remote'] as const

function required(source: Obj, key: string, path: string): unknown {
  if (!Object.hasOwn(source, key) || source[key] === undefined) {
    invalid(
      `${path}.${key}`,
      `'${key}' is required inside a declared v4 entry; omissions are never defaulted`,
      'ambiguous-omission',
    )
  }
  return source[key]
}

function decodeExecution(value: unknown, path: string): Obj {
  const execution = record(value, path)

  for (const key of Object.keys(execution)) {
    if (REMOVED_EXECUTION_FIELDS.includes(key)) {
      invalid(
        `${path}.${key}`,
        `'${key}' is a removed v2-proposal field; v4 records implementationOrigin and executionBoundary`,
        'removed-field',
      )
    }
  }

  const implementationOrigin = oneOf(
    required(execution, 'implementationOrigin', path),
    `${path}.implementationOrigin`,
    IMPLEMENTATION_ORIGINS,
  )
  const executionBoundary = oneOf(
    required(execution, 'executionBoundary', path),
    `${path}.executionBoundary`,
    EXECUTION_BOUNDARIES,
  )

  for (const key of Object.keys(execution)) {
    if (key === 'implementationOrigin' || key === 'executionBoundary') continue
    invalid(
      `${path}[?]`,
      'field is outside the closed execution block (implementationOrigin | executionBoundary)',
      'unknown-field',
    )
  }

  return { implementationOrigin, executionBoundary }
}

function decodeToolBinding(value: unknown, path: string): Obj {
  const entry = record(value, path)

  for (const key of Object.keys(entry)) {
    if (TOOL_BINDING_FIELDS.includes(key)) continue
    if (REMOVED_ENTRY_FIELDS.includes(key)) {
      invalid(
        `${path}.${key}`,
        `'${key}' is a removed v2-proposal field with no v4 successor`,
        'removed-field',
      )
    }
    invalid(
      `${path}[?]`,
      'field is outside the closed toolBindings entry shape',
      'unknown-field',
    )
  }

  const owner = identifier(required(entry, 'owner', path), `${path}.owner`)
  const name = identifier(required(entry, 'name', path), `${path}.name`)
  const authorization = oneOf(
    required(entry, 'authorization', path),
    `${path}.authorization`,
    AUTHORIZATIONS,
  )
  if (authorization === 'ask' && !SHELL_TOOLS.includes(name)) {
    invalid(
      `${path}.authorization`,
      `authorization 'ask' is only consumable for shell tools (bash, pwsh); '${name}' has no approval consumer`,
      'UNSUPPORTED_ASK_AUTHORIZATION',
    )
  }
  const io = ioBlock(required(entry, 'io', path), `${path}.io`)
  const execution = decodeExecution(required(entry, 'execution', path), `${path}.execution`)

  return { owner, name, authorization, io, execution }
}

function decodeMemberCeiling(
  value: unknown,
  path: string,
  templateIds: ReadonlySet<string>,
  seen: Set<string>,
): Obj {
  const entry = record(value, path)

  for (const key of Object.keys(entry)) {
    if (!MEMBER_CEILING_FIELDS.includes(key)) {
      invalid(
        `${path}[?]`,
        'field is outside the closed memberIoCeilings entry shape (templateId | io)',
        'unknown-field',
      )
    }
  }

  const templateId = identifier(
    required(entry, 'templateId', path),
    `${path}.templateId`,
  )

  if (!templateIds.has(templateId)) {
    invalid(
      `${path}.templateId`,
      'templateId does not resolve to any template of this blueprint (leader template included)',
      'path-unresolvable',
    )
  }

  if (seen.has(templateId)) {
    invalid(
      `${path}.templateId`,
      'templateId already has a Member ceiling; duplicate ceilings are never merged',
      'duplicate-member-ceiling',
    )
  }

  seen.add(templateId)
  const io = ioBlock(required(entry, 'io', path), `${path}.io`)
  return { templateId, io }
}

function templateIdsOf(data: Obj): Set<string> {
  const leader = record(data['leader'], '$.leader')
  const ids = new Set<string>([identifier(leader['templateId'], '$.leader.templateId')])
  const members = list(data['members'], '$.members')

  members.forEach((value, index) => {
    const path = `$.members[${String(index)}]`
    const member = record(value, path)
    ids.add(identifier(member['templateId'], `${path}.templateId`))
  })

  return ids
}

function present(root: Obj, key: string): boolean {
  return Object.hasOwn(root, key) && root[key] !== undefined
}

function cloneValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item: unknown) => cloneValue(item))
  }
  if (typeof value === 'object' && value !== null) {
    const source = value as Obj
    const out: Obj = {}
    for (const key of Object.keys(source)) {
      out[key] = cloneValue(source[key])
    }
    return out
  }
  return value
}

export function decode4(raw: Obj): Stage {
  const root = record(raw, '$')
  const version = root['schemaVersion']

  if (typeof version !== 'number' || !Number.isInteger(version)) {
    invalid(
      '$.schemaVersion',
      'a v4 blueprint document requires an integer schemaVersion',
      'SCHEMA_VERSION_UNSUPPORTED',
    )
  }
  if (version !== 4) {
    invalid(
      '$.schemaVersion',
      'the v4 grammar accepts only schemaVersion 4',
      'SCHEMA_VERSION_MISMATCH',
    )
  }

  const hasBindings = present(root, 'toolBindings')
  const hasCeilings = present(root, 'memberIoCeilings')

  const rest: Obj = { ...root }
  delete rest['toolBindings']
  delete rest['memberIoCeilings']
  rest['schemaVersion'] = 3

  const core = decode3(rest)
  const data: Obj = { ...core.data, schemaVersion: 4 }
  const hashable: Obj = { ...core.hashable, schemaVersion: 4 }

  if (hasBindings) {
    const bindings = list(root['toolBindings'], '$.toolBindings').map((value, index) =>
      decodeToolBinding(value, `$.toolBindings[${String(index)}]`),
    )
    data['toolBindings'] = bindings
    hashable['toolBindings'] = cloneValue(bindings)
  }

  if (hasCeilings) {
    const templateIds = templateIdsOf(core.data)
    const seen = new Set<string>()
    const ceilings = list(root['memberIoCeilings'], '$.memberIoCeilings').map((value, index) =>
      decodeMemberCeiling(
        value,
        `$.memberIoCeilings[${String(index)}]`,
        templateIds,
        seen,
      ),
    )
    data['memberIoCeilings'] = ceilings
    hashable['memberIoCeilings'] = cloneValue(ceilings)
  }

  return { data, hashable }
}
