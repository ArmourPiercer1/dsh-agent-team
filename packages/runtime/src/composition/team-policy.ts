import { applyOverrides } from '@dsh-agent-team/runtime/application/permission-mutation'
import type { Agent, Binding, DeclaredTool, Installation, WebName } from '@dsh-agent-team/dsh-adapter'
import { memberPolicy, type Blueprint } from '@dsh-agent-team/domain'
import {
  compilePolicy,
  decide,
  type Capability,
  type Context,
  type PolicyInput,
  type Snapshot,
  type ToolKey,
} from '@dsh-agent-team/policy'
import type { Link } from '@dsh-agent-team/storage'
import type { PrepareInput } from '@dsh-agent-team/runtime/application/permissions'
import { externalCapability, type RuntimeExternalTool } from './declared-tools.ts'

const native = (owner: string, name: string): ToolKey => Object.freeze({ source: 'dsh-native', owner, name })
const read = native('dsh.fs', 'read')
const webNames = ['web_search', 'web_fetch'] as const
const web = webNames.map(
  (name): Capability => ({ key: native('dsh.web', name), service: 'web', executor: 'web', effects: ['web'] }),
)
const files: Capability = { key: read, executor: 'fs', service: 'files', effects: ['read'] }
const write: Capability = { ...files, key: native('dsh.fs', 'write'), effects: ['write'] }
const edit: Capability = { ...files, key: native('dsh.fs', 'edit'), effects: ['read', 'write'] }
const deployment = {
  read: { allow: ['.'] },
  write: { allow: ['.'] },
  execute: 'allow',
  web: 'allow',
} as const

// The two products share binaries. Each maps its own documented tool identities
// before installing the preset. No owner or service is selected by a tool call.
export function teamInstallation(raw?: Installation): Installation | undefined {
  if (!raw) return undefined
  const program = (name: 'bash' | 'grep' | 'glob', owner: string) => {
    const item = raw[name]
    if (!item) return undefined
    return { ...item, capability: { ...item.capability, key: native(owner, name) } }
  }
  return {
    ...raw,
    glob: program('glob', 'dsh.search'),
    grep: program('grep', 'dsh.search'),
    bash: program('bash', 'dsh.subprocess'),
  }
}

function skillToolAllowed(blueprint: Blueprint, templateId: string): boolean {
  const data = blueprint.data
  const leader = data['leader']
  const members = data['members']
  const template = leader && (leader as Record<string, unknown>)['templateId'] === templateId
    ? leader as Record<string, unknown>
    : Array.isArray(members)
      ? (members as unknown[]).find(item => item && typeof item === 'object' && (item as Record<string, unknown>)['templateId'] === templateId) as Record<string, unknown> | undefined
      : undefined
  const capabilities = template?.['capabilities']
  if (!capabilities || typeof capabilities !== 'object' || Array.isArray(capabilities)) return true
  const deny = (capabilities as Record<string, unknown>)['builtinToolDeny']
  return !(Array.isArray(deny) && deny.includes('skill'))
}

function declaredTools(
  snapshot: Snapshot,
  externalTools: readonly RuntimeExternalTool[] | undefined,
  member: boolean,
): readonly DeclaredTool[] | undefined {
  if (!member || externalTools === undefined || externalTools.length === 0) return undefined
  const context = snapshot.context
  const declared: DeclaredTool[] = []
  for (const tool of externalTools) {
    if (tool.authorization === 'deny') continue
    if (tool.constraintMethod === 'none') {
      declared.push({ name: tool.name, method: 'none', effect: tool.effect })
      continue
    }
    const capability = snapshot.tools.find(item =>
      item.capability.key.source === 'external' && item.capability.key.owner === tool.source &&
      item.capability.key.name === tool.name)?.capability
    if (capability === undefined) continue
    if (tool.effect === 'network') {
      if (decide(snapshot, { context, key: capability.key, effects: [{ effect: 'web' }] }).verdict !== 'allow') continue
      declared.push({ name: tool.name, method: 'web', effect: tool.effect, key: capability.key, service: capability.service })
    } else {
      declared.push({ name: tool.name, method: 'fs', effect: tool.effect, key: capability.key, service: capability.service })
    }
  }
  return Object.freeze(declared)
}

function binding(input: PolicyInput, externalTools?: readonly RuntimeExternalTool[], member = false): Binding {
  const result = compilePolicy(input)
  if (!result.ok) throw new Error(result.reason)
  const snapshot = result.value,
    context = input.context
  const allowed: Partial<Record<WebName, ToolKey>> = {}
  for (const name of webNames) {
    const tool = web.find(item => item.key.name === name)
    if (
      tool &&
      decide(snapshot, { context, key: tool.key, effects: [{ effect: 'web' }] }).verdict === 'allow'
    ) {
      allowed[name] = tool.key
    }
  }
  const declared = declaredTools(snapshot, externalTools, member)
  return {
    context, snapshot, key: read, service: files.service, web: Object.freeze(allowed),
    ...(declared === undefined ? {} : { declaredTools: declared }),
  }
}

export function closedBinding(agent: Agent, team: string): Binding {
  const workspace = agent.session.header.cwd
  if (!workspace) throw new Error('Team session requires a workspace')
  const context: Context = {
    workspace,
    revision: 0,
    subject: {
      product: 'team',
      host: 'rc31',
      session: agent.session.id,
      generation: 0,
      role: 'leader',
      teamRoot: team,
    },
  }
  return { ...binding({ context, backend: 'landlock', capabilities: [], tools: [] }), admit: () => false }
}

export type TeamScope = Readonly<{
  link: Link
  workspace: string
  template: string
  blueprint: Blueprint
  installation?: Installation
  webAvailable: boolean
  externalTools?: readonly RuntimeExternalTool[]
}>

export function teamPolicy(
  scope: TeamScope,
  input: Pick<PrepareInput, 'revision' | 'generation'>,
): PolicyInput {
  const { link, blueprint, workspace, template, installation } = scope
  const { revision, generation } = input
  const subject = {
    host: 'rc31',
    session: link.sessionId,
    generation,
    product: 'team',
    teamRoot: link.team,
  } as const
  const context: Context = {
    revision,
    workspace,
    subject:
      link.role === 'leader'
        ? { ...subject, role: 'leader' }
        : { ...subject, role: 'member', member: link.member },
  }
  const caps = [files, write, edit, ...(scope.webAvailable ? web : [])]
  for (const program of [installation?.grep, installation?.glob, installation?.bash])
    if (program) caps.push(program.capability)
  for (const tool of scope.externalTools ?? []) {
    const capability = externalCapability(tool)
    if (capability !== undefined) caps.push(capability)
  }
  // Empty and leader templates get collaboration only. Do not inherit the
  // organization-wide union of members' native bindings. v9 external tools are
  // declared on the team itself, so a controlled external declaration keeps a
  // member policy even when the blueprint has no native toolBindings rows.
  const externalControlled = (scope.externalTools ?? []).some(tool =>
    tool.authorization !== 'deny' && externalCapability(tool) !== undefined)
  return link.role === 'leader' || (blueprint.data.toolBindings === undefined && !externalControlled)
    ? { backend: blueprint.backend, capabilities: [], tools: [], context }
    : memberPolicy(blueprint, template, context, caps, deployment)
}

export function teamBinding(scope: TeamScope, input: PrepareInput): Binding {
  return {
    ...binding(applyOverrides(teamPolicy(scope, input), input.value), scope.externalTools, scope.link.role === 'member'),
    skill: skillToolAllowed(scope.blueprint, scope.template),
  }
}
