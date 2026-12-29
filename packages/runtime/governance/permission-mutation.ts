import { compilePaths, compilePolicy, matchPath } from '@dsh-agent-team/policy'
import type {
  Action, Capability, CompiledPathRule, PathRule, PolicyInput, Rules, Snapshot, ToolKey, Verdict,
} from '@dsh-agent-team/policy'
import type {
  Admission, PermissionRepository, PermissionTransaction, ReplaceInput, RevocationResult, createPermissions,
} from '../src/application/permissions.ts'

const ACTIONS = ['read', 'write', 'execute', 'web'] as const
const PATH_LANES = ['allow', 'ask', 'deny'] as const
const PATH_FIELDS = ['allow', 'ask', 'deny', 'default'] as const
const KEY_FIELDS = ['source', 'owner', 'name'] as const
const RANK: Readonly<Record<Verdict, number>> = Object.freeze({ deny: 0, ask: 1, allow: 2 })

export type Mutation = Readonly<{
  current: Rules
  target: Rules
  capability: Capability
  actor: 'leader' | 'user'
  hard: Rules | null
  envelope: Rules | null
}>

export type MutationErrorCode =
  | 'INVALID_MUTATION'
  | 'INVALID_RULES'
  | 'CEILING_UNAVAILABLE'
  | 'CEILING_INVALID'
  | 'EXPANSION_DENIED'

export type MutationVerdict =
  | Readonly<{ ok: true }>
  | Readonly<{ ok: false; code: MutationErrorCode; reason: string }>

type NormalizedRules = Readonly<{
  read?: CompiledPathRule
  write?: CompiledPathRule
  execute?: Verdict
  web?: Verdict
}>

type CeilingLayer = Readonly<{ name: 'hard' | 'mutation envelope'; rules: NormalizedRules }>

type OwnField =
  | Readonly<{ state: 'absent' }>
  | Readonly<{ state: 'invalid' }>
  | Readonly<{ state: 'data'; value: unknown }>

type CeilingField = Readonly<{ present: boolean; value: unknown }>

type PathRuleDraft = {
  allow?: string[]
  ask?: string[]
  deny?: string[]
  default?: 'ask' | 'deny'
}

class MutationFailure extends Error {
  readonly code: MutationErrorCode

  constructor(code: MutationErrorCode, reason: string) {
    super(reason)
    this.name = 'MutationFailure'
    this.code = code
  }
}

function stop(code: MutationErrorCode, reason: string): never {
  throw new MutationFailure(code, reason)
}

function errorText(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : 'invalid mutation data'
}

function isAction(value: unknown): value is Action {
  return value === 'read' || value === 'write' || value === 'execute' || value === 'web'
}

function isPathField(value: string): boolean {
  return value === 'allow' || value === 'ask' || value === 'deny' || value === 'default'
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function readOwnField(target: object, key: string): OwnField {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  if (descriptor === undefined) return { state: 'absent' }
  if (!descriptor.enumerable || !('value' in descriptor)) return { state: 'invalid' }
  return { state: 'data', value: descriptor.value }
}

function requiredOwnData(target: object, key: string, label: string, code: MutationErrorCode): unknown {
  const field = readOwnField(target, key)
  if (field.state === 'invalid') stop(code, `${label}.${key} must be enumerable data`)
  if (field.state === 'absent') stop(code, `${label}.${key} is required`)
  return field.value
}

function readCeiling(change: object, key: 'hard' | 'envelope', label: string): CeilingField {
  const field = readOwnField(change, key)
  if (field.state === 'invalid') stop('CEILING_INVALID', `${label} must be enumerable data`)
  if (field.state === 'absent' || field.value === null || field.value === undefined) {
    return { present: false, value: null }
  }
  return { present: true, value: field.value }
}

function dataArray(value: unknown, label: string, code: MutationErrorCode): unknown[] {
  if (!Array.isArray(value)) stop(code, `${label} must be an array`)
  const lengthDescriptor = Object.getOwnPropertyDescriptor(value, 'length')
  if (lengthDescriptor === undefined || !('value' in lengthDescriptor)) {
    stop(code, `${label} must be an array`)
  }
  const length: unknown = lengthDescriptor.value
  if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) {
    stop(code, `${label} must be an array`)
  }
  if (Reflect.ownKeys(value).length !== length + 1) {
    stop(code, `${label} must be a dense data array`)
  }
  const entries: unknown[] = []
  for (let index = 0; index < length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
      stop(code, `${label}[${index}] must be enumerable data`)
    }
    entries.push(descriptor.value)
  }
  return entries
}

function declaredEffects(raw: unknown): readonly Action[] {
  if (!isPlainRecord(raw)) stop('INVALID_MUTATION', 'capability must be a plain object')
  const effectsValue = requiredOwnData(raw, 'effects', 'capability', 'INVALID_MUTATION')
  const effects = dataArray(effectsValue, 'capability.effects', 'INVALID_MUTATION')
  if (effects.length === 0) {
    stop('INVALID_MUTATION', 'capability.effects must be a non-empty array')
  }
  const seen = new Set<Action>()
  for (const effect of effects) {
    if (!isAction(effect)) {
      stop('INVALID_MUTATION', 'capability declares an unsupported effect')
    }
    if (seen.has(effect)) stop('INVALID_MUTATION', `capability repeats effect ${effect}`)
    seen.add(effect)
  }
  return ACTIONS.filter(action => seen.has(action))
}

function compiledPathRule(value: unknown, label: string, code: MutationErrorCode): CompiledPathRule {
  if (!isPlainRecord(value)) stop(code, `${label} must be a path rule object`)
  for (const key of Reflect.ownKeys(value)) {
    if (typeof key !== 'string') stop(code, `${label} contains a non-string key`)
    if (!isPathField(key)) stop(code, `${label}.${key} is not allowed`)
  }
  const draft: PathRuleDraft = {}
  for (const lane of PATH_LANES) {
    const field = readOwnField(value, lane)
    if (field.state === 'invalid') stop(code, `${label}.${lane} must be enumerable data`)
    if (field.state === 'absent' || field.value === undefined) continue
    const entries = dataArray(field.value, `${label}.${lane}`, code)
    const paths: string[] = []
    for (const entry of entries) {
      if (typeof entry !== 'string' || !entry.startsWith('/')) {
        stop(code, `${label}.${lane} paths must be canonical absolute paths`)
      }
      paths.push(entry)
    }
    draft[lane] = paths
  }
  const defaultField = readOwnField(value, 'default')
  if (defaultField.state === 'invalid') stop(code, `${label}.default must be enumerable data`)
  if (defaultField.state === 'data' && defaultField.value !== undefined) {
    const fallback = defaultField.value
    if (fallback !== 'ask' && fallback !== 'deny') {
      stop(code, `${label}.default must be ask or deny`)
    }
    draft.default = fallback
  }
  try {
    return compilePaths(draft, '/')
  } catch (error) {
    return stop(code, `${label} is not a valid path rule: ${errorText(error)}`)
  }
}

function scalarVerdict(value: unknown, label: string, code: MutationErrorCode): Verdict {
  if (value === 'allow' || value === 'ask' || value === 'deny') return value
  return stop(code, `${label} must be allow, ask, or deny`)
}

function normalizeRules(
  raw: unknown,
  declared: readonly Action[],
  code: MutationErrorCode,
  label: string,
): NormalizedRules {
  if (!isPlainRecord(raw)) stop(code, `${label} must be a Rules record`)
  for (const key of Reflect.ownKeys(raw)) {
    if (typeof key !== 'string') stop(code, `${label} contains a non-string key`)
    if (!isAction(key)) stop(code, `${label}.${key} is not a supported rule`)
  }
  let read: CompiledPathRule | undefined
  let write: CompiledPathRule | undefined
  let execute: Verdict | undefined
  let web: Verdict | undefined

  for (const action of declared) {
    const field = readOwnField(raw, action)
    if (field.state === 'invalid') stop(code, `${label}.${action} must be enumerable data`)
    if (field.state === 'absent' || field.value === undefined) continue
    if (action === 'read') read = compiledPathRule(field.value, `${label}.read`, code)
    else if (action === 'write') write = compiledPathRule(field.value, `${label}.write`, code)
    else if (action === 'execute') execute = scalarVerdict(field.value, `${label}.execute`, code)
    else web = scalarVerdict(field.value, `${label}.web`, code)
  }

  const normalized: {
    read?: CompiledPathRule
    write?: CompiledPathRule
    execute?: Verdict
    web?: Verdict
  } = {}
  if (read !== undefined) normalized.read = read
  if (write !== undefined) normalized.write = write
  if (execute !== undefined) normalized.execute = execute
  if (web !== undefined) normalized.web = web
  return normalized
}

function verdictAt(rule: CompiledPathRule | undefined, root: string): Verdict {
  return rule === undefined ? 'deny' : matchPath(rule, root)
}

function scalarAt(rules: NormalizedRules, action: 'execute' | 'web'): Verdict {
  return rules[action] ?? 'deny'
}

function rises(before: Verdict, after: Verdict): boolean {
  return RANK[after] > RANK[before]
}

function pathBounds(action: 'read' | 'write', sources: readonly NormalizedRules[]): readonly string[] {
  const roots = new Set<string>(['/'])
  for (const source of sources) {
    const rule = source[action]
    if (rule === undefined) continue
    for (const lane of PATH_LANES) {
      for (const root of rule[lane]) roots.add(root)
    }
  }
  return [...roots].sort()
}

function expandsAction(current: NormalizedRules, target: NormalizedRules, action: Action): boolean {
  if (action === 'read' || action === 'write') {
    for (const root of pathBounds(action, [current, target])) {
      if (rises(verdictAt(current[action], root), verdictAt(target[action], root))) return true
    }
    return false
  }
  return rises(scalarAt(current, action), scalarAt(target, action))
}

function ceilingLayers(
  change: object,
  actor: 'leader' | 'user',
  declared: readonly Action[],
  hard: CeilingField,
): readonly CeilingLayer[] {
  if (!hard.present) {
    stop('CEILING_UNAVAILABLE', 'hard ceiling is absent, unproven, or unreadable; it cannot authorize expansion')
  }
  const layers: CeilingLayer[] = [
    { name: 'hard', rules: normalizeRules(hard.value, declared, 'CEILING_INVALID', 'hard ceiling') },
  ]
  if (actor === 'leader') {
    const envelope = readCeiling(change, 'envelope', 'mutation envelope')
    if (!envelope.present) {
      stop('CEILING_UNAVAILABLE', 'mutation envelope is absent, unproven, or unreadable; it cannot authorize a Leader expansion')
    }
    layers.push({
      name: 'mutation envelope',
      rules: normalizeRules(envelope.value, declared, 'CEILING_INVALID', 'mutation envelope'),
    })
  }
  return layers
}

function authorizeAgainstCeilings(
  current: NormalizedRules, target: NormalizedRules, declared: readonly Action[], layers: readonly CeilingLayer[],
): void {
  for (const action of declared) {
    if (action === 'read' || action === 'write') {
      for (const root of pathBounds(action, [current, target, ...layers.map(layer => layer.rules)])) {
        const proposed = verdictAt(target[action], root)
        for (const layer of layers) {
          const limit = verdictAt(layer.rules[action], root)
          if (RANK[proposed] > RANK[limit]) {
            stop('EXPANSION_DENIED', `${action} at ${root} is ${proposed}, exceeding ${layer.name} ${limit}`)
          }
        }
      }
    } else {
      const proposed = scalarAt(target, action)
      for (const layer of layers) {
        const limit = scalarAt(layer.rules, action)
        if (RANK[proposed] > RANK[limit]) {
          stop('EXPANSION_DENIED', `${action} is ${proposed}, exceeding ${layer.name} ${limit}`)
        }
      }
    }
  }
}

export function authorizeMutation(change: Mutation): MutationVerdict {
  return checkMutation(change, change)
}

function checkMutation(change: Omit<Mutation, 'hard' | 'envelope'>, limits: unknown): MutationVerdict {
  try {
    if (!isPlainRecord(change)) stop('INVALID_MUTATION', 'mutation must be a plain object')
    const actor = requiredOwnData(change, 'actor', 'mutation', 'INVALID_MUTATION')
    if (actor !== 'leader' && actor !== 'user') {
      stop('INVALID_MUTATION', 'actor must be leader or user')
    }
    const declared = declaredEffects(requiredOwnData(change, 'capability', 'mutation', 'INVALID_MUTATION'))
    const current = normalizeRules(
      requiredOwnData(change, 'current', 'mutation', 'INVALID_RULES'), declared, 'INVALID_RULES', 'current policy',
    )
    const target = normalizeRules(
      requiredOwnData(change, 'target', 'mutation', 'INVALID_RULES'), declared, 'INVALID_RULES', 'target policy',
    )
    const expanding = declared.some(action => expandsAction(current, target, action))
    if (!isPlainRecord(limits)) stop('CEILING_INVALID', 'mutation ceilings must be a plain object')
    const hard = readCeiling(limits, 'hard', 'hard ceiling')
    if (expanding) {
      authorizeAgainstCeilings(current, target, declared, ceilingLayers(limits, actor, declared, hard))
    } else if (hard.present) {
      const hardRules = normalizeRules(hard.value, declared, 'CEILING_INVALID', 'hard ceiling')
      authorizeAgainstCeilings(current, target, declared, [{ name: 'hard', rules: hardRules }])
    }
    return { ok: true }
  } catch (error) {
    if (error instanceof MutationFailure) return { ok: false, code: error.code, reason: error.message }
    return { ok: false, code: 'INVALID_MUTATION', reason: errorText(error) }
  }
}

type Actor = 'leader' | 'user'
type Gate = Pick<ReturnType<typeof createPermissions>, 'admit' | 'isCurrent' | 'replace'>
type MutationOptions = Readonly<{
  permissions: Gate
  repository: PermissionRepository
  subject: string
  resolve: (auth: unknown, tx: PermissionTransaction) => Actor | null
  policy: (admission: Admission) => PolicyInput
  envelope: (actor: Actor, key: ToolKey) => Readonly<{ hard: Rules | null; envelope: Rules | null }>
}>
type Config = Readonly<{
  admit: Gate['admit']
  isCurrent: Gate['isCurrent']
  replace: Gate['replace']
  run: PermissionRepository['transaction']
  subject: string
  resolve: MutationOptions['resolve']
  policy: MutationOptions['policy']
  envelope: MutationOptions['envelope']
}>
type MutableRules = { read?: PathRule; write?: PathRule; execute?: Verdict; web?: Verdict }
type RuleValue = PathRule | Verdict
type Override = { key: ToolKey; instance: MutableRules }
type ChangeInput = Readonly<{ expectedRevision: number; key: ToolKey; action: Action; value: RuleValue | null }>
type BuiltPolicy = Readonly<{ input: PolicyInput; snapshot: Snapshot }>
type CompiledToolView = Readonly<{
  capability: Capability
  template: NormalizedRules
  instance: NormalizedRules
}>

function fail(message: string): never {
  throw new TypeError(message)
}

function plain(value: unknown, label: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(`${label} must be a plain object`)
  const prototype: unknown = Object.getPrototypeOf(value)
  if (prototype !== Object.prototype && prototype !== null) fail(`${label} must be a plain object`)
  return value as Record<string, unknown>
}

function dataField(target: object, key: string, label: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(target, key)
  if (descriptor === undefined) fail(`${label}.${key} is required`)
  if (!descriptor.enumerable || !('value' in descriptor)) fail(`${label}.${key} must be enumerable data`)
  return descriptor.value
}

function setField(target: Record<string, unknown>, key: string, value: unknown): void {
  Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true })
}

function exact(value: unknown, required: readonly string[], optional: readonly string[], label: string): Record<string, unknown> {
  const target = plain(value, label)
  const names = Reflect.ownKeys(target)
  if (names.some(name => typeof name !== 'string')) fail(`${label} contains a non-string key`)
  const fields = names as string[]
  const allowed = new Set<string>([...required, ...optional])
  for (const name of fields) if (!allowed.has(name)) fail(`${label}.${name} is not allowed`)
  const output: Record<string, unknown> = {}
  for (const key of [...required, ...optional]) {
    if (fields.includes(key)) setField(output, key, dataField(target, key, label))
    else if (required.includes(key)) fail(`${label}.${key} is required`)
  }
  return output
}

function strictArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value)) fail(`${label} must be an array`)
  if (Reflect.ownKeys(value).length !== value.length + 1) fail(`${label} must be a dense data array`)
  const entries: unknown[] = []
  for (let index = 0; index < value.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(value, String(index))
    if (descriptor === undefined || !descriptor.enumerable || !('value' in descriptor)) {
      fail(`${label}[${index}] must be enumerable data`)
    }
    entries.push(descriptor.value)
  }
  return entries
}

function cloneUnknown(value: unknown, label: string, active = new Set<object>()): unknown {
  if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value
  if (typeof value !== 'object') fail(`${label} is not data`)
  if (active.has(value)) fail(`${label} contains a cycle`)
  active.add(value)
  try {
    if (Array.isArray(value)) {
      return strictArray(value, label).map((entry, index) => cloneUnknown(entry, `${label}[${index}]`, active))
    }
    const source = plain(value, label)
    const output: Record<string, unknown> = {}
    for (const key of Reflect.ownKeys(source)) {
      if (typeof key !== 'string') fail(`${label} contains a non-string key`)
      setField(output, key, cloneUnknown(dataField(source, key, label), `${label}.${key}`, active))
    }
    return output
  } finally {
    active.delete(value)
  }
}

function textValue(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0 || value.trim().length === 0) {
    fail(`${label} must be a non-empty string`)
  }
  return value
}

function parseToolKey(value: unknown, label = 'tool key'): ToolKey {
  const raw = exact(value, KEY_FIELDS, [], label)
  return {
    source: textValue(raw.source, `${label}.source`),
    owner: textValue(raw.owner, `${label}.owner`),
    name: textValue(raw.name, `${label}.name`),
  }
}

function copyKey(key: ToolKey): ToolKey {
  return { source: key.source, owner: key.owner, name: key.name }
}

function keyId(key: ToolKey): string {
  return JSON.stringify([key.source, key.owner, key.name])
}

function parseRuleValue(action: Action, value: unknown, label: string, nullable: boolean): RuleValue | null {
  if (value === null) {
    if (nullable) return null
    fail(`${label} must not be null`)
  }
  if (action === 'execute' || action === 'web') {
    if (value !== 'allow' && value !== 'ask' && value !== 'deny') {
      fail(`${label} must be allow, ask, or deny`)
    }
    return value
  }
  const raw = exact(value, [], PATH_FIELDS, label)
  const draft: { allow?: readonly string[]; ask?: readonly string[]; deny?: readonly string[]; default?: 'ask' | 'deny' } = {}
  for (const lane of PATH_LANES) {
    if (!Object.hasOwn(raw, lane)) continue
    const entries = strictArray(raw[lane], `${label}.${lane}`)
    const paths: string[] = []
    for (const entry of entries) {
      if (typeof entry !== 'string') fail(`${label}.${lane} entries must be strings`)
      paths.push(entry)
    }
    draft[lane] = paths
  }
  if (Object.hasOwn(raw, 'default')) {
    const fallback = raw.default
    if (fallback !== 'ask' && fallback !== 'deny') fail(`${label}.default must be ask or deny`)
    draft.default = fallback
  }
  return draft
}

function putRule(target: MutableRules, action: Action, value: RuleValue): void {
  if (action === 'read') target.read = value as PathRule
  else if (action === 'write') target.write = value as PathRule
  else if (action === 'execute') target.execute = value as Verdict
  else target.web = value as Verdict
}

function deleteRule(target: MutableRules, action: Action): void {
  if (action === 'read') delete target.read
  else if (action === 'write') delete target.write
  else if (action === 'execute') delete target.execute
  else delete target.web
}

function ruleAt(
  rules: Readonly<{ read?: PathRule; write?: PathRule; execute?: Verdict; web?: Verdict }>,
  action: Action,
): RuleValue | undefined {
  if (action === 'read') return rules.read
  if (action === 'write') return rules.write
  if (action === 'execute') return rules.execute
  return rules.web
}

function copyInstance(rules: Readonly<{ read?: PathRule; write?: PathRule; execute?: Verdict; web?: Verdict }>): MutableRules {
  const copy: MutableRules = {}
  for (const action of ACTIONS) {
    const value = ruleAt(rules, action)
    if (value !== undefined) putRule(copy, action, value)
  }
  return copy
}

function parseInstance(value: unknown, label: string): MutableRules {
  const raw = exact(value, [], ACTIONS, label)
  if (Object.keys(raw).length === 0) fail(`${label} must not be empty`)
  const instance: MutableRules = {}
  for (const action of ACTIONS) {
    if (!Object.hasOwn(raw, action)) continue
    const parsed = parseRuleValue(action, raw[action], `${label}.${action}`, false)
    if (parsed === null) fail(`${label}.${action} is invalid`)
    putRule(instance, action, parsed)
  }
  return instance
}

function parseStored(value: unknown): Override[] {
  const raw = exact(value, ['open'], ['overrides'], 'permission record')
  if (raw.open !== true) fail('permission record must be open')
  if (!Object.hasOwn(raw, 'overrides')) return []
  const entries = strictArray(raw.overrides, 'permission record.overrides')
  const seen = new Set<string>()
  const overrides: Override[] = []
  for (let index = 0; index < entries.length; index += 1) {
    const label = `permission record.overrides[${index}]`
    const entry = exact(entries[index], ['key', 'instance'], [], label)
    const key = parseToolKey(entry.key, `${label}.key`)
    const id = keyId(key)
    if (seen.has(id)) fail(`${label}.key is duplicated`)
    seen.add(id)
    overrides.push({ key, instance: parseInstance(entry.instance, `${label}.instance`) })
  }
  return overrides
}

// capabilities.permissions is the template's initial rule layer. Once an
// instance override replaces one action, that action must stop being limited
// by the initial row; the remaining hard rows still bound the replacement.
function permissiveRule(action: Action): RuleValue {
  if (action === 'read' || action === 'write') return { allow: ['/'], default: 'deny' }
  return 'allow'
}

function parseChange(value: unknown): ChangeInput {
  const raw = exact(value, ['expectedRevision', 'key', 'action', 'value'], [], 'permission change')
  const expectedRevision = raw.expectedRevision
  if (typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
    fail('permission change.expectedRevision must be a positive safe integer')
  }
  if (!isAction(raw.action)) fail('permission change.action is invalid')
  const action = raw.action
  return {
    expectedRevision,
    key: parseToolKey(raw.key, 'permission change.key'),
    action,
    value: parseRuleValue(action, raw.value, 'permission change.value', true),
  }
}

function prepareBase(base: PolicyInput): Readonly<{
  root: Record<string, unknown>
  tools: Record<string, unknown>[]
  byKey: Map<string, number>
}> {
  const root = plain(cloneUnknown(base, 'permission policy base'), 'permission policy base')
  const entries = strictArray(root.tools, 'permission policy base.tools')
  const tools: Record<string, unknown>[] = []
  const byKey = new Map<string, number>()
  for (let index = 0; index < entries.length; index += 1) {
    const label = `permission policy base.tools[${index}]`
    const tool = plain(entries[index], label)
    const key = parseToolKey(dataField(tool, 'key', label), `${label}.key`)
    const id = keyId(key)
    if (byKey.has(id)) fail(`${label}.key is duplicated`)
    Reflect.deleteProperty(tool, 'instance')
    byKey.set(id, tools.length)
    tools.push(tool)
  }
  return { root, tools, byKey }
}

function compileOverrides(base: PolicyInput, overrides: readonly Override[]): BuiltPolicy {
  const prepared = prepareBase(base)
  const instances = new Map<number, MutableRules>()
  for (const override of overrides) {
    const index = prepared.byKey.get(keyId(override.key))
    if (index === undefined) fail('override references an unbound tool')
    if (instances.has(index)) fail('override repeats a tool key')
    const instance = copyInstance(override.instance)
    if (Object.keys(instance).length === 0) fail('override instance must not be empty')
    instances.set(index, instance)
  }
  for (const [index, instance] of instances) {
    const tool = prepared.tools[index]
    if (tool === undefined) fail('override references an unbound tool')
    const hard = tool.hard
    if (!Array.isArray(hard)) continue
    for (const limit of hard) {
      if (!isPlainRecord(limit) || limit.source !== 'member-permissions' || !isPlainRecord(limit.rules)) continue
      for (const action of Object.keys(instance) as Action[]) limit.rules[action] = permissiveRule(action)
    }
  }
  const tools = prepared.tools.map((tool, index): Record<string, unknown> => {
    const instance = instances.get(index)
    return instance === undefined ? { ...tool } : { ...tool, instance: copyInstance(instance) }
  })
  const input = { ...prepared.root, tools } as unknown as PolicyInput
  const compiled = compilePolicy(input)
  if (!compiled.ok) fail(`invalid permission policy: ${compiled.reason}`)
  return { input, snapshot: compiled.value }
}

export function applyOverrides(base: PolicyInput, stored: unknown): PolicyInput {
  return compileOverrides(base, parseStored(stored)).input
}

function changedOverrides(current: readonly Override[], key: ToolKey, action: Action, value: RuleValue | null): Override[] {
  const id = keyId(key)
  const next = current.map((entry): Override => ({ key: copyKey(entry.key), instance: copyInstance(entry.instance) }))
  const found = next.find(entry => keyId(entry.key) === id)
  if (found === undefined) {
    if (value === null) return next
    const instance: MutableRules = {}
    putRule(instance, action, value)
    next.push({ key: copyKey(key), instance })
    return next
  }
  if (value === null) {
    deleteRule(found.instance, action)
    if (Object.keys(found.instance).length === 0) next.splice(next.indexOf(found), 1)
  } else {
    putRule(found.instance, action, value)
  }
  return next
}

function storedRecord(overrides: readonly Override[]): Record<string, unknown> {
  return {
    open: true,
    overrides: overrides.map(entry => ({ key: copyKey(entry.key), instance: copyInstance(entry.instance) })),
  }
}

function intentOf(change: ChangeInput): Record<string, unknown> {
  return {
    kind: 'permission-mutation',
    expectedRevision: change.expectedRevision,
    key: copyKey(change.key),
    action: change.action,
    value: change.value,
  }
}

function refusal(error: unknown, fallback = 'permission change refused'): RevocationResult {
  const message = error instanceof Error && error.message.trim().length > 0 ? error.message.trim() : fallback
  return { status: 'refused', reason: message.length > 256 ? message.slice(0, 256) : message }
}

function compiledTool(snapshot: Snapshot, key: ToolKey): CompiledToolView {
  const id = keyId(key)
  const matches = snapshot.tools.filter(tool => keyId(tool.capability.key) === id)
  if (matches.length !== 1) fail('permission tool is not uniquely bound')
  const tool = matches[0]
  if (tool === undefined) fail('permission tool is not uniquely bound')
  return tool
}

function effectiveRules(snapshot: Snapshot, key: ToolKey, effects: readonly Action[]): Rules {
  const tool = compiledTool(snapshot, key)
  const rules: MutableRules = {}
  for (const action of effects) {
    const source = Object.hasOwn(tool.instance, action) ? tool.instance : tool.template
    const value = ruleAt(source, action)
    if (value !== undefined) putRule(rules, action, value)
  }
  return rules
}

function memberPermissionRules(base: PolicyInput, key: ToolKey): Rules | undefined {
  const id = keyId(key)
  const tool = base.tools.find(item => keyId(item.key) === id)
  return tool?.hard.find(limit => limit.source === 'member-permissions')?.rules
}

function callable<T>(owner: object, value: unknown, label: string): T {
  if (typeof value !== 'function') fail(`${label} must be a function`)
  return value.bind(owner) as T
}

function readOptions(options: MutationOptions): Config {
  if (typeof options !== 'object' || options === null) fail('invalid mutation options')
  const permissions = dataField(options, 'permissions', 'mutation options')
  if (typeof permissions !== 'object' || permissions === null) fail('mutation options.permissions must be an object')
  const repository = dataField(options, 'repository', 'mutation options')
  if (typeof repository !== 'object' || repository === null) fail('mutation options.repository must be an object')
  const subject = textValue(dataField(options, 'subject', 'mutation options'), 'mutation options.subject')
  return {
    admit: callable<Config['admit']>(permissions, dataField(permissions, 'admit', 'mutation permissions'), 'permissions.admit'),
    isCurrent: callable<Config['isCurrent']>(
      permissions, dataField(permissions, 'isCurrent', 'mutation permissions'), 'permissions.isCurrent',
    ),
    replace: callable<Config['replace']>(
      permissions, dataField(permissions, 'replace', 'mutation permissions'), 'permissions.replace',
    ),
    run: callable<Config['run']>(
      repository, dataField(repository, 'transaction', 'mutation repository'), 'repository.transaction',
    ),
    subject,
    resolve: callable<Config['resolve']>(options, dataField(options, 'resolve', 'mutation options'), 'mutation options.resolve'),
    policy: callable<Config['policy']>(options, dataField(options, 'policy', 'mutation options'), 'mutation options.policy'),
    envelope: callable<Config['envelope']>(
      options, dataField(options, 'envelope', 'mutation options'), 'mutation options.envelope',
    ),
  }
}

function readAdmission(value: unknown, subject: string, expectedRevision: number): Admission {
  if (value === null) fail('permission gate is not open')
  if (typeof value !== 'object') fail('permission admission is invalid')
  const admissionSubject = dataField(value, 'subject', 'permission admission')
  const revision = dataField(value, 'revision', 'permission admission')
  if (admissionSubject !== subject) fail('permission admission belongs to another subject')
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision !== expectedRevision) {
    fail('permission admission revision does not match the expected revision')
  }
  return value as Admission
}

function readRow(value: unknown, subject: string, expectedRevision: number): unknown {
  if (value === null) fail('permission subject was not found')
  if (typeof value !== 'object') fail('permission row is invalid')
  const actualSubject = dataField(value, 'subject', 'permission row')
  const revision = dataField(value, 'revision', 'permission row')
  const applied = dataField(value, 'appliedRevision', 'permission row')
  const pending = dataField(value, 'pending', 'permission row')
  const stored = dataField(value, 'value', 'permission row')
  if (actualSubject !== subject) fail('permission row belongs to another subject')
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < 1) {
    fail('permission row has an invalid revision')
  }
  if (revision !== expectedRevision) fail('permission revision conflict')
  if (applied !== revision) fail('permission row is not settled')
  if (pending !== null) fail('permission row has a pending change')
  return stored
}

async function executeChange(config: Config, auth: unknown, input: unknown): Promise<RevocationResult> {
  let request: ChangeInput
  let admission: Admission
  try {
    request = parseChange(input)
    admission = readAdmission(config.admit(), config.subject, request.expectedRevision)
  } catch (error) {
    return refusal(error)
  }

  let decision: Readonly<{ actor: Actor; stored: unknown }> | null = null
  try {
    decision = config.run((tx) => {
      const resolved: unknown = config.resolve(auth, tx)
      if (resolved === null) return null
      if (resolved !== 'leader' && resolved !== 'user') fail('permission actor is invalid')
      return { actor: resolved, stored: readRow(tx.get(config.subject), config.subject, request.expectedRevision) }
    })
  } catch (error) {
    return refusal(error)
  }
  if (decision === null) return refusal(new Error('actor is not authorized to change permissions'))

  const { actor, stored } = decision
  let replacement: ReplaceInput
  try {
    const base = config.policy(admission)
    const currentOverrides = parseStored(stored)
    const current = compileOverrides(base, currentOverrides)
    const capability = compiledTool(current.snapshot, request.key).capability
    if (!capability.effects.includes(request.action)) {
      fail(`action ${request.action} is not supported by this tool`)
    }
    const next = changedOverrides(currentOverrides, request.key, request.action, request.value)
    const target = compileOverrides(base, next)
    const limits = config.envelope(actor, copyKey(request.key))
    const targetRules = effectiveRules(target.snapshot, request.key, capability.effects)
    const verdict = checkMutation({
      current: effectiveRules(current.snapshot, request.key, capability.effects),
      target: targetRules,
      capability,
      actor,
    }, limits)
    if (!verdict.ok) fail(verdict.reason)
    // capabilities.permissions is an initial layer. While the action has no
    // instance override, its effective current rule is the intersection of the
    // template and that layer. Checking the template alone would miss an
    // expansion that stays inside the template but exceeds the initial rules.
    const currentOverride = currentOverrides.find(entry => keyId(entry.key) === keyId(request.key))
    const inherited = currentOverride === undefined || !Object.hasOwn(currentOverride.instance, request.action)
    const permissions = inherited ? memberPermissionRules(base, request.key) : undefined
    if (permissions !== undefined) {
      const againstPermissions: MutableRules = {}
      for (const action of ACTIONS) {
        const value = ruleAt(targetRules, action)
        if (value !== undefined) putRule(againstPermissions, action, value)
      }
      const permissionRule = ruleAt(permissions, request.action)
      if (permissionRule === undefined) deleteRule(againstPermissions, request.action)
      else putRule(againstPermissions, request.action, permissionRule)
      const checked = checkMutation({
        current: againstPermissions,
        target: targetRules,
        capability,
        actor,
      }, limits)
      if (!checked.ok) fail(checked.reason)
    }
    replacement = {
      expectedRevision: request.expectedRevision,
      value: storedRecord(next),
      intent: intentOf(request),
    }
  } catch (error) {
    return refusal(error)
  }

  try {
    if (!config.isCurrent(admission)) return { status: 'refused', reason: 'permission admission is stale' }
  } catch (error) {
    return refusal(error)
  }
  return config.replace(replacement)
}

export function createMutationService(options: MutationOptions) {
  const config = readOptions(options)
  return Object.freeze({
    change(auth: unknown, input: unknown): Promise<RevocationResult> {
      return executeChange(config, auth, input)
    },
  })
}
