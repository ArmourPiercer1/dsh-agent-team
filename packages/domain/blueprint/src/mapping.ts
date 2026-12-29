import { validateProcessPolicies } from './version6.ts'
import { canonicalPath } from '@dsh-agent-team/policy'
import { memberPermissions, resolvePath } from './permissions.ts'
import type { Action, Capability, Context, PathRule, PolicyInput, Rules, ToolPolicy, Verdict } from '@dsh-agent-team/policy'
import type { Blueprint } from './decode.ts'
import { identifier, invalid, list, oneOf, record, text } from './fields.ts'
import type { Obj } from './fields.ts'

type MutableRules = { -readonly [Key in keyof Rules]?: Rules[Key] }
type Narrow = Readonly<{ owner: string; name: string; rules: Rules }>

function pathList(value: unknown, path: string, workspace: string): string[] {
  const paths = list(value, path).map((item, index) => resolvePath(item, `${path}[${index}]`, workspace))
  if (new Set(paths).size !== paths.length) invalid(path, 'duplicate path', 'BLUEPRINT_DUPLICATE_VALUE')
  return paths
}

function pathRule(value: unknown, path: string, workspace: string): PathRule {
  const lane = record(value, path), mode = oneOf(lane['mode'], `${path}.mode`, ['all', 'restricted'] as const)
  if (mode === 'all') return { allow: ['/'], deny: pathList(lane['deny'], `${path}.deny`, workspace) }
  return { allow: pathList(lane['allow'], `${path}.allow`, workspace), ask: pathList(lane['ask'], `${path}.ask`, workspace),
    deny: pathList(lane['deny'], `${path}.deny`, workspace) }
}
function networkRule(value: unknown, path: string): Verdict {
  const lane = record(value, path), mode = oneOf(lane['mode'], `${path}.mode`, ['allow', 'restricted', 'deny'] as const)
  if (mode === 'restricted') invalid(`${path}.mode`, 'target filtering is unsupported', 'UNSUPPORTED_NETWORK_FILTERING')
  if (mode === 'allow') return 'allow'
  const fallback = oneOf(lane['default'], `${path}.default`, ['deny', 'ask'] as const)
  if (fallback === 'ask') invalid(`${path}.default`,
    "network default 'ask' has no approval consumer in this version; declare network access as 'deny'", 'UNSUPPORTED_NETWORK_ASK')
  return fallback
}
function ioRules(value: unknown, path: string, workspace: string): Rules {
  const io = record(value, path)
  return { read: pathRule(io['read'], `${path}.read`, workspace), write: pathRule(io['write'], `${path}.write`, workspace),
    execute: 'allow', web: networkRule(io['network'], `${path}.network`) }
}

function applicable(rules: Rules, effects: readonly Action[]): Rules {
  return {
    ...(effects.includes('read') && rules.read !== undefined ? { read: rules.read } : {}),
    ...(effects.includes('write') && rules.write !== undefined ? { write: rules.write } : {}),
    ...(effects.includes('execute') && rules.execute !== undefined ? { execute: rules.execute } : {}),
    ...(effects.includes('web') && rules.web !== undefined ? { web: rules.web } : {})
  }
}
function expectedBoundary(executor: Capability['executor']): string | undefined {
  if (executor === 'process' || executor === 'terminal') return 'confined-subprocess'
  return executor === 'web' ? 'delegated-remote' : executor === 'fs' ? 'trusted-host' : undefined
}
function isRecord(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function memberDenies(member: Obj, capability: Capability): boolean {
  const caps = member['capabilities']
  if (!isRecord(caps)) return false
  const blocked = caps['builtinToolDeny']
  if (capability.key.source === 'dsh-native' && Array.isArray(blocked)) {
    const names: readonly unknown[] = blocked
    if (names.includes(capability.key.name)) return true
  }
  return false
}
function shellCapability(capability: Capability): boolean {
  return capability.executor === 'terminal' && (capability.key.name === 'bash' || capability.key.name === 'pwsh')
}
function asked(rule: PathRule | undefined, path: string): PathRule {
  if (rule === undefined) invalid(path, 'authorization ask cannot be represented for this effect')
  const ask = [...new Set([...(rule.ask ?? []), ...(rule.allow ?? [])])]
  return { ...rule, allow: [], ask }
}

export function memberPolicy(
  doc: Blueprint, templateId: string, context: Context,
  registry: readonly Capability[], deployment: Rules,
): PolicyInput {
  const input = record(context, '$.context', ['subject', 'workspace', 'revision'])
  const subject = record(input['subject'], '$.context.subject', ['host', 'session', 'product', 'generation', 'teamRoot', 'role', 'member'])
  if (subject['product'] !== 'team' || subject['role'] !== 'member') invalid('$.context.subject', 'team member context is required')
  text(subject['member'], '$.context.subject.member')
  let workspace: string
  try { workspace = canonicalPath('.', context.workspace) } catch (error) {
    invalid('$.context.workspace', error instanceof Error ? error.message : 'invalid workspace')
  }
  const memberId = identifier(templateId, '$.templateId')
  record(deployment, '$.deployment', ['read', 'write', 'execute', 'web'])
  const envelope = doc.data['teamHardEnvelope']
  if (envelope !== undefined) {
    const rules = record(envelope, '$.teamHardEnvelope')['rules']
    if (rules !== undefined && list(rules, '$.teamHardEnvelope.rules').length > 0)
      invalid('$.teamHardEnvelope.rules', 'non-empty team hard envelope is not safely representable', 'UNSUPPORTED_TEAM_HARD_RULES')
  }
  const members = list(doc.data['members'], '$.members').map((item, index) => record(item, `$.members[${index}]`))
  const memberMatches = members.filter(item => item['templateId'] === memberId)
  const member = memberMatches[0]
  if (memberMatches.length !== 1 || member === undefined) invalid('$.members', `template requires exactly one member; found ${memberMatches.length}`)
  const rawCeilings = doc.data['memberIoCeilings']
  if (rawCeilings === undefined) invalid('$.memberIoCeilings', 'explicit member io ceilings are required', 'MISSING_MEMBER_CEILING')
  const ceilings = list(rawCeilings, '$.memberIoCeilings').map((item, index) => record(item, `$.memberIoCeilings[${index}]`))
  const indices = ceilings.flatMap((item, index) => item['templateId'] === memberId ? [index] : [])
  const chosen = indices[0], pinned = chosen === undefined ? undefined : ceilings[chosen]
  if (indices.length !== 1 || chosen === undefined || pinned === undefined) invalid('$.memberIoCeilings', `template requires one explicit ceiling; found ${indices.length}`, 'MISSING_MEMBER_CEILING')
  const ceilingPath = `$.memberIoCeilings[${chosen}]`
  const ceiling = ioRules(pinned['io'], `${ceilingPath}.io`, workspace)
  const restrictions: Narrow[] = []
  const rawRestrictions = pinned['toolRestrictions']
  if (rawRestrictions !== undefined) for (const [index, item] of list(rawRestrictions, `${ceilingPath}.toolRestrictions`).entries()) {
    const path = `${ceilingPath}.toolRestrictions[${index}]`, entry = record(item, path)
    restrictions.push({ owner: identifier(entry['owner'], `${path}.owner`), name: identifier(entry['name'], `${path}.name`),
      rules: ioRules(entry['io'], `${path}.io`, workspace) })
  }
  const rawBindings = doc.data['toolBindings']
  const bindings = rawBindings === undefined ? [] : list(rawBindings, '$.toolBindings')
  // Pre-v6 files keep their original text and hash. New teams still need a representable sandbox.
  // Resolve authored locators against the actual workspace so coverage and
  // sandbox feasibility match the mapping shipped to the execution layer.
  if (doc.version >= 4) validateProcessPolicies(doc.data, workspace)
  type BindingInput = {
    path: string
    owner: string
    name: string
    source: string
    authorization: 'allow' | 'ask' | 'deny'
    io: unknown
    boundary: string | undefined
    external: boolean
  }
  const inputs: BindingInput[] = []
  for (const [index, item] of bindings.entries()) {
    const path = `$.toolBindings[${index}]`, binding = record(item, path)
    const owner = identifier(binding['owner'], `${path}.owner`), name = identifier(binding['name'], `${path}.name`)
    const authorization = oneOf(binding['authorization'], `${path}.authorization`, ['allow', 'ask', 'deny'] as const)
    const execution = record(binding['execution'], `${path}.execution`)
    const source = identifier(execution['implementationOrigin'], `${path}.execution.implementationOrigin`)
    const boundary = text(execution['executionBoundary'], `${path}.execution.executionBoundary`)
    inputs.push({ path, owner, name, source, authorization, io: binding['io'], boundary, external: false })
  }
  const rawExternal = doc.data['externalTools']
  if (rawExternal !== undefined) {
    for (const [index, item] of list(rawExternal, '$.externalTools').entries()) {
      const path = `$.externalTools[${index}]`, entry = record(item, path)
      const source = identifier(entry['source'], `${path}.source`)
      const name = identifier(entry['name'], `${path}.name`)
      const authorization = oneOf(entry['authorization'], `${path}.authorization`, ['allow', 'ask', 'deny'] as const)
      const method = oneOf(entry['constraintMethod'], `${path}.constraintMethod`, ['fs', 'subprocess', 'pty', 'none'] as const)
      if (method === 'none') continue
      inputs.push({ path, owner: source, name, source: 'external', authorization, io: entry['io'], boundary: undefined, external: true })
    }
  }
  const tools: ToolPolicy[] = [], capabilities: Capability[] = [], seen = new Set<string>()
  for (const binding of inputs) {
    const { path, owner, name, source, authorization, io, boundary, external } = binding
    const id = `${source}\0${owner}\0${name}`
    if (seen.has(id)) invalid(`${path}.name`, 'duplicate tool binding', 'BLUEPRINT_DUPLICATE_VALUE')
    seen.add(id)
    const registered = registry.filter(cap => cap.key.owner === owner && cap.key.name === name && cap.key.source === source)
    const capability = registered[0]
    if (external) {
      // An unavailable external tool is simply not exposed. It does not make
      // the team unusable when the providing plugin is uninstalled or absent.
      if (registered.length === 0) continue
      if (registered.length > 1) invalid(`${path}.name`, `external tool has ${registered.length} capabilities`, 'AMBIGUOUS_TOOL_BINDING')
    } else if (registered.length !== 1 || capability === undefined) invalid(`${path}.name`,
      `binding requires exactly one capability (found ${registered.length})`, registered.length > 1 ? 'AMBIGUOUS_TOOL_BINDING' : 'UNKNOWN_TOOL_BINDING')
    if (!capability) continue
    if (!external && expectedBoundary(capability.executor) !== boundary) invalid(`${path}.execution.executionBoundary`, `executor '${capability.executor}' does not match declared boundary '${boundary}'`, 'EXECUTION_BOUNDARY_MISMATCH')
    if (authorization === 'ask' && !shellCapability(capability)) invalid(`${path}.authorization`,
      `authorization 'ask' is only consumable for shell tools (bash, pwsh); '${capability.key.name}' has no approval consumer`, 'UNSUPPORTED_ASK_AUTHORIZATION')
    if (authorization === 'deny' || memberDenies(member, capability)) continue
    const permissions = memberPermissions(member, capability, workspace)
    const bound = ioRules(io, `${path}.io`, workspace)
    const base = applicable(bound, capability.effects), capCeiling = applicable(ceiling, capability.effects)
    const narrowed = restrictions.filter(rule => rule.owner === owner && rule.name === name)
    if (narrowed.length > 1) invalid(`${ceilingPath}.toolRestrictions`, 'duplicate tool restriction', 'DUPLICATE_TOOL_RESTRICTION')
    const narrow = narrowed[0]
    const template: MutableRules = { ...(narrow === undefined ? base : applicable(narrow.rules, capability.effects)) }
    for (const action of capability.effects) if (!Object.hasOwn(deployment, action) || deployment[action] === undefined)
      invalid(`$.deployment.${action}`, `missing explicit deployment limit for '${action}'`, 'MISSING_DEPLOYMENT_LIMIT')
    if (authorization === 'ask') {
      if (capability.effects.includes('read')) template.read = asked(template.read, `${path}.authorization`)
      if (capability.effects.includes('write')) template.write = asked(template.write, `${path}.authorization`)
      if (capability.effects.includes('execute')) template.execute = 'ask'
      if (capability.effects.includes('web')) template.web = template.web === undefined
        ? invalid(`${path}.authorization`, 'authorization ask cannot be represented for web') : template.web === 'deny' ? 'deny' : 'ask'
    } else if (capability.effects.includes('execute')) template.execute = 'allow'
    capabilities.push(capability)
    tools.push({
      key: { source, owner, name },
      hard: [{ source: 'deployment', rules: applicable(deployment, capability.effects) }, { source: 'tool-binding', rules: base },
        { source: 'member-ceiling', rules: capCeiling },
        ...(narrow ? [{source: 'tool-restriction', rules: applicable(narrow.rules, capability.effects)}] : []),
        // This row carries the authored initial rules. The mutation compiler
        // relaxes one action at a time when an instance override replaces it;
        // it never becomes an unreplaceable hard ceiling.
        ...(permissions ? [{source: 'member-permissions', rules: permissions}] : [])],
      template,
    })
  }
  return { context, backend: doc.backend, capabilities, tools }
}
