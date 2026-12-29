import { canonicalPath } from '@dsh-agent-team/policy'
import type { Capability, PathRule, Rules, Verdict } from '@dsh-agent-team/policy'
import { invalid, record, text } from './fields.ts'
import type { Obj } from './fields.ts'
import { PERMISSION_TOOLS } from './v3-fields.ts'
import type { PermissionPolicyData, PermissionResourceData } from './v3-fields.ts'

const ROOT = '@WORKSPACE@'
const POLICY = '$.member.capabilities.permissions'
const LANES = ['allow', 'ask', 'deny'] as const
const GOVERNED_TOOLS: ReadonlySet<string> = new Set(PERMISSION_TOOLS)
type Lane = (typeof LANES)[number]
type Scoped = Readonly<{ field: string; resource: PermissionResourceData }>
type LaneRules = Readonly<Record<Lane, readonly Scoped[]>>
type FileRules = Readonly<{ paths: PathRule; hasAllow: boolean; hasAsk: boolean }>

export function resolvePath(value: unknown, path: string, workspace: string): string {
  const raw = text(value, path)
  let input = raw
  if (raw === ROOT) input = workspace
  else if (raw.startsWith(ROOT + '/')) input = (workspace === '/' ? '' : workspace) + raw.slice(ROOT.length)
  try { return canonicalPath(input, workspace) } catch { invalid(path, 'must resolve to a canonical path') }
}

const ABSOLUTE_LOCATOR = /^(?:[A-Za-z]:)?[\\/]/
const IO_AXES = ['read', 'write'] as const
const PATH_RULES = ['allow', 'ask', 'deny'] as const

export type LocatorNamespace = 'absolute' | 'workspace'

export function locatorNamespace(locator: string): LocatorNamespace {
  return ABSOLUTE_LOCATOR.test(locator) ? 'absolute' : 'workspace'
}

// Decode has no workspace, so workspace-relative locators are compared in a
// canonical @WORKSPACE@ namespace. Real mapping always supplies the workspace.
export function canonicalLocator(value: unknown, path: string, workspace?: string): string {
  if (workspace !== undefined) return resolvePath(value, path, workspace)
  const raw = text(value, path)
  if (locatorNamespace(raw) === 'absolute') return resolvePath(raw, path, '/')
  const virtual = resolvePath(raw, path, '/')
  return virtual === '/' ? ROOT : ROOT + virtual
}

export function normalizeIoPaths(io: Obj, path: string, workspace?: string): Obj {
  const normalized: Obj = { ...io }
  for (const axis of IO_AXES) {
    const lane = io[axis]
    if (lane === null || typeof lane !== 'object' || Array.isArray(lane)) continue
    const copy: Obj = { ...(lane as Obj) }
    for (const rule of PATH_RULES) {
      const values = copy[rule]
      if (!Array.isArray(values)) continue
      copy[rule] = values.map((value, index) => typeof value === 'string'
        ? canonicalLocator(value, `${path}.${axis}.${rule}[${index}]`, workspace) : value)
    }
    normalized[axis] = copy
  }
  return normalized
}

function matching(policy: PermissionPolicyData, tool: string): LaneRules {
  const result: Record<Lane, Scoped[]> = { allow: [], ask: [], deny: [] }
  for (const lane of LANES) policy[lane].forEach((rule, index) => {
    if (rule.tool === tool) result[lane].push({ field: `${POLICY}.${lane}[${index}].resource`, resource: rule.resource })
  })
  return result
}

function resourcePath(rule: Scoped, workspace: string): string {
  const resource = rule.resource
  if (resource.kind === 'any') return '/'
  if (resource.kind === 'exact')
    invalid(`${rule.field}.kind`, 'exact resource cannot be represented without widening to a subtree')
  return resolvePath(resource.path, `${rule.field}.path`, workspace)
}

function anyVerdict(rules: LaneRules): Verdict | undefined {
  for (const lane of ['deny', 'ask', 'allow'] as const) if (rules[lane].some(rule => rule.resource.kind === 'any')) return lane
  return undefined
}

function wholeVerdict(rules: LaneRules, fallback: 'ask' | 'deny'): Verdict {
  for (const lane of LANES) for (const rule of rules[lane]) if (rule.resource.kind !== 'any')
    invalid(`${rule.field}.kind`, 'resource-targeted permission cannot be represented for this tool shape')
  return anyVerdict(rules) ?? fallback
}

function wholePath(verdict: Verdict): PathRule {
  return verdict === 'allow' ? { allow: ['/'], default: 'deny' } : { default: verdict }
}
function wholeRules(effects: Capability['effects'], verdict: Verdict): Rules {
  return {
    ...(effects.includes('read') ? { read: wholePath(verdict) } : {}),
    ...(effects.includes('write') ? { write: wholePath(verdict) } : {}),
    ...(effects.includes('execute') ? { execute: verdict } : {}),
    ...(effects.includes('web') ? { web: verdict } : {}),
  }
}

function fileRules(rules: LaneRules, fallback: 'ask' | 'deny', workspace: string): FileRules {
  const lists: Record<Lane, string[]> = { allow: [], ask: [], deny: [] }
  for (const lane of LANES) for (const rule of rules[lane]) {
    const entry = resourcePath(rule, workspace)
    if (!lists[lane].includes(entry)) lists[lane].push(entry)
  }
  const paths: PathRule = { allow: lists.allow, ask: lists.ask, deny: lists.deny, default: fallback }
  return { paths, hasAllow: lists.allow.length > 0, hasAsk: lists.ask.length > 0 }
}

export function memberPermissions(member: Obj, capability: Capability, workspace: string): Rules | undefined {
  const capabilities = record(member, '$.member')['capabilities']
  if (capabilities === undefined) return undefined
  const policyValue = record(capabilities, '$.member.capabilities')['permissions']
  if (policyValue === undefined) return undefined
  const policy = record(policyValue, POLICY) as PermissionPolicyData
  // capabilities.permissions addresses only the closed permission tool vocabulary.
  // Other tools (grep, glob, web, MCP, host extensions) are governed by their
  // own bindings, I/O ceilings, restrictions and network lanes instead of being
  // rejected by permissions.default.
  if (!GOVERNED_TOOLS.has(capability.key.name)) return undefined
  const rules = matching(policy, capability.key.name)
  const file = capability.effects.includes('read') || capability.effects.includes('write')
  if (capability.executor === 'terminal' || capability.executor === 'web' || !file)
    return wholeRules(capability.effects, wholeVerdict(rules, policy.default))
  if (capability.effects.includes('web'))
    for (const lane of LANES) for (const rule of rules[lane]) if (rule.resource.kind !== 'any')
      invalid(`${rule.field}.kind`, 'resource-targeted permission cannot constrain web access for this tool shape')
  const { paths, hasAllow, hasAsk } = fileRules(rules, policy.default, workspace)
  const whole = anyVerdict(rules)
  const launch: Verdict = whole === 'deny' || whole === 'ask' ? whole
    : hasAllow ? 'allow' : hasAsk ? 'ask' : policy.default
  return {
    ...(capability.effects.includes('read') ? { read: paths } : {}),
    ...(capability.effects.includes('write') ? { write: paths } : {}),
    ...(capability.effects.includes('execute') ? { execute: launch } : {}),
    ...(capability.effects.includes('web') ? { web: whole ?? policy.default } : {}),
  }
}
