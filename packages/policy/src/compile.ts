import { createHash } from 'node:crypto'
import { compare, data, fields, freeze, requireValue, text } from './data.ts'
import { checkReplacements, grants } from './layers.ts'
import { canonicalPath, compilePaths } from './resources.ts'
import type { Action, Backend, BoundTool, Capability, Context, Normalized, PolicyInput, Region, Result,
  ToolKey, ToolPolicy } from './types.ts'

const actions = ['read', 'write', 'execute', 'web'] as const

export function toolId(key: ToolKey): string {
  fields(key, ['source', 'owner', 'name'], 'tool key')
  text(key.source, 'tool source')
  text(key.owner, 'tool owner')
  text(key.name, 'tool name')
  return JSON.stringify([key.source, key.owner, key.name])
}

export function contextId(ctx: Context) {
  fields(ctx, ['subject', 'workspace', 'revision'], 'context')
  canonicalPath('.', ctx.workspace)
  const s = ctx.subject
  const allowed = ['host', 'session', 'product', 'generation']
  if (s?.product === 'team') {
    allowed.push('teamRoot', 'role')
    text(s.teamRoot, 'team root')
    requireValue(s.role === 'leader' || s.role === 'member', 'missing Team role')
    if (s.role === 'member') {
      allowed.push('member')
      text(s.member, 'member identity')
    }
  } else requireValue(s?.product === 'guard', 'unknown product')
  fields(s, allowed, 'subject')
  text(s.host, 'host')
  text(s.session, 'session')
  for (const version of [s.generation, ctx.revision]) {
    requireValue(Number.isSafeInteger(version) && version >= 0, 'invalid generation or revision')
  }
  return JSON.stringify([ctx.workspace, ctx.revision, s.host, s.session, s.product, s.generation,
    ...(s.product === 'team' ? [s.teamRoot, s.role, s.role === 'member' ? s.member : null] : [])])
}

function capability(raw: Capability, workspace: string): Capability {
  fields(raw, ['key', 'service', 'executor', 'effects', 'runtime'], 'capability')
  toolId(raw.key)
  text(raw.service, 'service')
  const { executor, effects } = raw
  requireValue(Array.isArray(effects) && effects.length && new Set(effects).size === effects.length, 'invalid effects')
  const process = executor === 'process' || executor === 'terminal'
  const supported = process ? ['read', 'write', 'execute'] : executor === 'fs' ? ['read', 'write']
    : executor === 'web' ? ['web'] : []
  requireValue(effects.every(effect => supported.includes(effect)), 'unknown executor or unsupported effect')
  const sorted = effects.toSorted()
  if (!process) {
    requireValue(raw.runtime === undefined, 'unexpected runtime files')
    return { ...raw, effects: sorted }
  }
  requireValue(effects.includes('execute') && raw.runtime, 'process requires execution and runtime declarations')
  fields(raw.runtime, ['read', 'write'], 'runtime')
  const paths = (input: readonly string[]) => {
    requireValue(Array.isArray(input), 'expected explicit runtime files')
    const list = input.map(path => canonicalPath(path, workspace)).sort()
    requireValue(!list.includes('/') && list.length === new Set(list).size, 'invalid runtime roots')
    return list
  }
  return { ...raw, effects: sorted, runtime: { read: paths(raw.runtime.read), write: paths(raw.runtime.write) } }
}

function rules(raw: ToolPolicy['template'] | ToolPolicy['instance'], context: Context, replacing = false): Normalized {
  fields(raw, actions, 'rule')
  const normalized: { -readonly [K in Action]?: Normalized[K] } = {}
  for (const action of actions) {
    const value = raw?.[action]
    if (value === undefined || (replacing && value === null)) continue
    if (action === 'read' || action === 'write') {
      requireValue(value && typeof value === 'object', 'invalid ' + action + ' rule')
      const rule = compilePaths(value, context.workspace)
      requireValue(context.subject.product === 'team' || (!rule.ask.length && rule.default !== 'ask'),
        'ask not supported for ordinary ' + action)
      normalized[action] = rule
    } else {
      requireValue(value === 'allow' || value === 'ask' || value === 'deny', 'invalid ' + action + ' switch')
      requireValue(context.subject.product === 'team' || value !== 'ask', 'ask not supported for ordinary ' + action)
      normalized[action] = value
    }
  }
  return normalized
}

function bind(raw: ToolPolicy, registry: Map<string, Capability>, context: Context) {
  fields(raw, ['key', 'template', 'instance', 'hard'], 'tool policy')
  const id = toolId(raw.key)
  const capability = registry.get(id)
  requireValue(capability && registry.delete(id), 'unknown or duplicate tool binding')
  requireValue(Array.isArray(raw.hard) && raw.hard.length, 'missing hard limits')
  const sources = new Set(['template', 'instance'])
  const hard = raw.hard.map(limit => {
    fields(limit, ['source', 'rules'], 'limit')
    text(limit.source, 'limit source')
    requireValue(!sources.has(limit.source), 'ambiguous rule source')
    sources.add(limit.source)
    return { source: limit.source, rules: rules(limit.rules, context) }
  }).sort((a, b) => compare(a.source, b.source))
  const template = rules(raw.template, context)
  const instance = raw.instance === undefined ? {} : rules(raw.instance, context, true)
  for (const key of [...Object.keys(template), ...Object.keys(instance)]) {
    requireValue(capability.effects.includes(key as Action), 'unsupported ' + key + ' for bound tool')
  }
  const tool: BoundTool = { capability, hard, template, instance }
  checkReplacements(tool)
  return { ...tool, read: grants(tool, 'read'), write: grants(tool, 'write') }
}

type CompiledTool = BoundTool & Readonly<{ read: readonly Region[], write: readonly Region[] }>

export class Snapshot {
  readonly context: Context
  readonly backend: Backend
  readonly tools: readonly CompiledTool[]
  readonly digest: string
  #compiled = true

  static valid(snapshot: Snapshot) {
    return !!snapshot && typeof snapshot === 'object' && #compiled in snapshot
  }

  constructor(input: PolicyInput) {
    fields(input, ['context', 'backend', 'tools', 'capabilities'], 'policy input')
    contextId(input.context)
    this.context = input.context
    requireValue(input.backend === 'landlock' || input.backend === 'bwrap', 'unknown backend')
    this.backend = input.backend
    requireValue(Array.isArray(input.capabilities) && Array.isArray(input.tools), 'missing registry or tools')
    const registry = new Map<string, Capability>()
    for (const item of input.capabilities) {
      const entry = capability(item, input.context.workspace)
      const key = toolId(entry.key)
      requireValue(!registry.has(key), 'duplicate capability')
      registry.set(key, entry)
    }
    const entries = [...registry.entries()].sort(([a], [b]) => compare(a, b))
    this.tools = input.tools.map(tool => bind(tool, registry, this.context))
      .sort((a, b) => compare(toolId(a.capability.key), toolId(b.capability.key)))
    if (this.context.subject.product === 'guard') {
      const names = new Set(this.tools.map(tool => tool.capability.key.name))
      requireValue(names.size === this.tools.length, 'ambiguous ordinary tool name')
    }
    const payload = [this.context, this.backend, entries, this.tools]
    const normalized = JSON.stringify(payload, (_, value) => value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)
    this.digest = createHash('sha256').update(normalized).digest('hex')
    freeze(this)
  }
}

export function compilePolicy(input: PolicyInput): Result<Snapshot> {
  try {
    return { ok: true, value: new Snapshot(data(input)) }
  } catch (error) {
    return { ok: false, code: 'INVALID_POLICY', reason: error instanceof TypeError ? error.message : 'invalid policy data' }
  }
}
