import { createHash } from 'node:crypto'
import type { Blueprint } from '@dsh-agent-team/domain'
import type { Agent, Host } from '@dsh-agent-team/dsh-adapter'
import type { Capability, ToolKey } from '@dsh-agent-team/policy'

export type ExternalToolEffect = 'read' | 'write' | 'network' | 'no-persistent-effect'
export type ExternalToolMethod = 'fs' | 'subprocess' | 'pty' | 'none'
export type ExternalToolAuthorization = 'allow' | 'ask' | 'deny'

export type DeclaredExternalTool = Readonly<{
  name: string
  source: string
  effect: ExternalToolEffect
  constraintMethod: ExternalToolMethod
  authorization: ExternalToolAuthorization
  io?: unknown
}>

export type PlannedExternalTool = DeclaredExternalTool & Readonly<{ fingerprint: string | null }>
export type RuntimeExternalTool = DeclaredExternalTool & Readonly<{ fingerprint: string; definition: object }>

// The runtime-facing error shape is the host DTO's BlueprintError contract.
class BlueprintError extends Error {
  readonly code: string
  readonly path: string
  constructor(code: string, path: string, message: string) {
    super(message)
    this.name = 'BlueprintError'
    this.code = code.replaceAll('-', '_').toUpperCase()
    this.path = path
  }
}

const NATIVE_NAMES = new Set([
  'read', 'write', 'edit', 'grep', 'glob', 'bash', 'web_search', 'web_fetch',
  'ask_user_question', 'skill', 'run_code',
])
const TEAM_NAME = /^(?:team_[a-z][a-z0-9_]*|wait_agent)$/

function declarationError(path: string, code: string, message: string): never {
  throw new BlueprintError(code, path, message)
}

function canonical(value: unknown): string {
  if (value === null) return 'null'
  if (typeof value === 'string') return JSON.stringify(value)
  if (typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    return `{${Object.keys(value as Record<string, unknown>)
      .filter(key => typeof (value as Record<string, unknown>)[key] !== 'function')
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  }
  return JSON.stringify(null)
}

export function toolFingerprint(definition: unknown): string {
  if (typeof definition !== 'object' || definition === null) {
    throw new Error('external tool definition unavailable')
  }
  const tool = definition as Record<string, unknown>
  const output = tool['output']
  const outputSchema = typeof output === 'object' && output !== null
    ? (output as Record<string, unknown>)['schema']
    : undefined
  const projection = {
    name: tool['name'],
    description: tool['description'],
    parameters: tool['parameters'],
    outputSchema,
    host: tool['host'],
    timeoutMs: tool['timeoutMs'],
  }
  return 'sha256:' + createHash('sha256').update(canonical(projection)).digest('hex')
}

export function externalDeclarations(blueprint: Blueprint): readonly DeclaredExternalTool[] {
  const raw = blueprint.data['externalTools']
  if (!Array.isArray(raw)) return []
  return raw as readonly DeclaredExternalTool[]
}

function validateDeclaration(declaration: DeclaredExternalTool, path: string): void {
  const { name, constraintMethod, authorization } = declaration
  if (NATIVE_NAMES.has(name) || TEAM_NAME.test(name) || name.startsWith('mcp__')) {
    declarationError(path + '.name', 'EXTERNAL_TOOL_NAME_CONFLICT',
      `external tool name '${name}' is reserved by Team, native tools or MCP; choose another tool name`)
  }
  if (constraintMethod === 'subprocess' || constraintMethod === 'pty') {
    declarationError(path + '.constraintMethod', 'EXTERNAL_TOOL_CONTROL_UNSUPPORTED',
      `external tool '${name}' uses constraintMethod '${constraintMethod}', which is not available for external tools yet; use 'fs', 'none' or a native tool`)
  }
  if (authorization === 'ask') {
    declarationError(path + '.authorization', 'EXTERNAL_TOOL_ASK_UNSUPPORTED',
      `external tool '${name}' has no approval consumer; use 'allow' or 'deny'`)
  }
}

function currentDefinition(host: Host, declaration: DeclaredExternalTool, path: string): object | undefined {
  let found: unknown
  try {
    found = host.tools.get(declaration.name)
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'tool registry refused the lookup'
    declarationError(path + '.name', 'EXTERNAL_TOOL_CONFLICT',
      `external tool '${declaration.name}' is not uniquely available: ${detail}`)
  }
  if (found === undefined || found === null) return undefined
  if (typeof found !== 'object') {
    declarationError(path + '.name', 'EXTERNAL_TOOL_UNAVAILABLE',
      `external tool '${declaration.name}' is unavailable from the host tool registry`)
  }
  return found as object
}

export function planExternalTools(host: Host, blueprint: Blueprint): readonly PlannedExternalTool[] {
  return externalDeclarations(blueprint).map((declaration, index) => {
    const path = `$.externalTools[${index}]`
    validateDeclaration(declaration, path)
    const definition = currentDefinition(host, declaration, path)
    return { ...declaration, fingerprint: definition === undefined ? null : toolFingerprint(definition) }
  })
}

export function verifyExternalToolPlan(
  host: Host,
  blueprint: Blueprint,
  saved: readonly PlannedExternalTool[],
): readonly PlannedExternalTool[] {
  const declarations = externalDeclarations(blueprint)
  if (declarations.length !== saved.length) {
    declarationError('$.externalTools', 'EXTERNAL_TOOL_CHANGED',
      'external tool declarations changed after the team was created; update the blueprint and start a new team')
  }
  return declarations.map((declaration, index) => {
    const path = `$.externalTools[${index}]`
    validateDeclaration(declaration, path)
    const previous = saved.find(item => item.name === declaration.name)
    if (previous === undefined ||
        previous.source !== declaration.source ||
        previous.effect !== declaration.effect ||
        previous.constraintMethod !== declaration.constraintMethod ||
        previous.authorization !== declaration.authorization) {
      declarationError(path, 'EXTERNAL_TOOL_CHANGED',
        `external tool '${declaration.name}' differs from the team registration; update the blueprint and start a new team`)
    }
    const definition = currentDefinition(host, declaration, path)
    if (previous.fingerprint !== null && definition !== undefined &&
        toolFingerprint(definition) !== previous.fingerprint) {
      declarationError(path, 'EXTERNAL_TOOL_CHANGED',
        `external tool '${declaration.name}' from '${declaration.source}' changed since this team was created; update the blueprint and start a new team`)
    }
    return previous
  })
}

export function resolveExternalTools(
  host: Host,
  blueprint: Blueprint,
  planned: readonly PlannedExternalTool[],
): readonly RuntimeExternalTool[] {
  return externalDeclarations(blueprint).flatMap((declaration, index) => {
    const path = `$.externalTools[${index}]`
    validateDeclaration(declaration, path)
    const expected = planned.find(item => item.name === declaration.name)
    if (expected === undefined || expected.fingerprint === null) return []
    const definition = currentDefinition(host, declaration, path)
    if (definition === undefined) return []
    if (toolFingerprint(definition) !== expected.fingerprint) {
      declarationError(path, 'EXTERNAL_TOOL_CHANGED',
        `external tool '${declaration.name}' from '${declaration.source}' changed since this team was created; update the blueprint and start a new team`)
    }
    return [{ ...declaration, fingerprint: expected.fingerprint, definition }]
  })
}

export function externalCapability(tool: DeclaredExternalTool): Capability | undefined {
  if (tool.constraintMethod === 'none') return undefined
  if (tool.constraintMethod !== 'fs') return undefined
  const key: ToolKey = Object.freeze({ source: 'external', owner: tool.source, name: tool.name })
  if (tool.effect === 'read') {
    return Object.freeze({ key, service: 'files', executor: 'fs', effects: ['read'] as const })
  }
  if (tool.effect === 'write') {
    return Object.freeze({ key, service: 'files', executor: 'fs', effects: ['write'] as const })
  }
  if (tool.effect === 'network') {
    return Object.freeze({ key, service: 'web', executor: 'web', effects: ['web'] as const })
  }
  return undefined
}


const mounted = new WeakMap<object, Map<string, MountedSource>>()
const mounting = new WeakMap<object, Promise<void>>()
const registrars = new WeakMap<object, Promise<unknown>>()

function moduleSpecifier(source: string): string {
  if (source.startsWith('file:')) return source
  if (source.startsWith('/')) return 'file://' + source.split('/').map(segment => encodeURIComponent(segment)).join('/')
  return source
}

function sourcePath(blueprint: Blueprint, source: string): string {
  const index = externalDeclarations(blueprint).findIndex(item => item.source === source)
  return index >= 0 ? `$.externalTools[${index}].source` : '$.externalTools'
}

type MountContext = {
  isolate?: (name: string) => unknown
  provide?: (name: string, value: unknown) => unknown
  plugin?: (module: unknown, config?: unknown) => unknown
  effect?: (start: () => () => void) => unknown
  tools?: unknown
}

async function toolRegistrar(agent: Agent): Promise<unknown> {
  let pending = registrars.get(agent)
  if (pending !== undefined) return pending
  pending = (async () => {
    let tools: unknown
    const helper = {
      name: 'team-external-tool-registrar',
      inject: ['tools'],
      apply(ctx: { tools?: unknown }) { tools = ctx.tools },
    }
    const context = agent.ctx as MountContext
    if (typeof context.plugin !== 'function') {
      throw new Error('host agent context cannot mount external tool registrar')
    }
    const fiber = await Reflect.apply(context.plugin, context, [helper])
    const dispose = (fiber as { dispose?: unknown } | undefined)?.dispose
    if (typeof dispose === 'function') {
      context.effect?.(() => () => { try { void Promise.resolve(Reflect.apply(dispose, fiber, [])).catch(() => undefined) } catch {} })
    }
    if (tools === undefined) throw new Error('host tool service is unavailable')
    return tools
  })()
  registrars.set(agent, pending)
  try { return await pending } catch (error) { registrars.delete(agent); throw error }
}

function filteredTools(real: unknown, allowed: ReadonlySet<string>): unknown {
  if (typeof real !== 'object' || real === null) return real
  const target = real as {
    register?: (tool: unknown) => unknown
    get?: (...args: unknown[]) => unknown
    getAll?: (...args: unknown[]) => unknown
  }
  const register = (tool: unknown): unknown => {
    const name = typeof tool === 'object' && tool !== null ? (tool as { name?: unknown }).name : undefined
    if (typeof name === 'string' && allowed.has(name)) {
      return target.register?.(tool) ?? (() => undefined)
    }
    return () => undefined
  }
  return {
    register,
    ...(typeof target.get === 'function'
      ? { get: (...args: unknown[]) => Reflect.apply(target.get!, target, args) }
      : {}),
    ...(typeof target.getAll === 'function'
      ? { getAll: (...args: unknown[]) => Reflect.apply(target.getAll!, target, args) }
      : {}),
  }
}

// Controlled external tools must be loaded into the member's own scoped
// context, where the host's isolated fs/web services are the Team-managed
// ones. A none tool stays on its original host path and is not mounted here.
export async function preflightExternalToolSources(
  host: Host,
  blueprint: Blueprint,
  tools: readonly RuntimeExternalTool[],
): Promise<void> {
  const active = tools.filter(tool => tool.authorization !== 'deny' && tool.constraintMethod !== 'none')
  for (const source of new Set(active.map(tool => tool.source))) {
    try {
      const loader = host.loader.import
      if (typeof loader !== 'function') throw new Error('host loader cannot import external plugins')
      await Reflect.apply(loader, host.loader, [moduleSpecifier(source)])
    } catch (error) {
      declarationError(sourcePath(blueprint, source), 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
        `external tool plugin '${source}' could not be loaded: ${error instanceof Error ? error.message : 'import failed'}`)
    }
  }
}

type MountedSource = { allowed: string; fiber: unknown }

const sameSet = (left: ReadonlySet<string>, right: ReadonlySet<string>): boolean =>
  left.size === right.size && [...left].every(value => right.has(value))

async function reconcile(host: Host, agent: Agent, blueprint: Blueprint, tools: readonly RuntimeExternalTool[],
  exposed: ReadonlySet<string> | undefined): Promise<void> {
  const active = tools.filter(tool => tool.authorization !== 'deny' && tool.constraintMethod !== 'none' &&
    (exposed === undefined || exposed.has(tool.name)))
  const desired = new Map<string, Set<string>>()
  for (const tool of active) {
    let allowed = desired.get(tool.source)
    if (allowed === undefined) {
      allowed = new Set<string>()
      desired.set(tool.source, allowed)
    }
    allowed.add(tool.name)
  }
  let cache = mounted.get(agent)
  if (cache === undefined) {
    cache = new Map<string, MountedSource>()
    mounted.set(agent, cache)
  }
  for (const [source, record] of [...cache]) {
    const allowed = desired.get(source)
    const previous = new Set(record.allowed.split('\\0').filter(name => name.length > 0))
    if (allowed !== undefined && sameSet(previous, allowed)) continue
    const dispose = (record.fiber as { dispose?: unknown } | undefined)?.dispose
    if (typeof dispose === 'function') {
      try { await Reflect.apply(dispose, record.fiber, []) } catch {}
    }
    cache.delete(source)
  }
  for (const [source, allowed] of desired) {
    const prior = cache.get(source)
    if (prior !== undefined && sameSet(new Set(prior.allowed.split('\0').filter(name => name.length > 0)), allowed)) continue
    const path = sourcePath(blueprint, source)
    let plugin: unknown
    try {
      const loader = host.loader.import
      if (typeof loader !== 'function') throw new Error('host loader cannot import external plugins')
      plugin = await Reflect.apply(loader, host.loader, [moduleSpecifier(source)])
    } catch (error) {
      declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
        `external tool plugin '${source}' could not be loaded: ${error instanceof Error ? error.message : 'import failed'}`)
    }
    let mountContext = agent.ctx as MountContext
    if (typeof mountContext.isolate === 'function' && typeof mountContext.provide === 'function') {
      const fsService = host.agentPresets.serviceFor(agent, 'fs')
      if (fsService === undefined) {
        declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
          `Team managed fs service is unavailable for external tool plugin '${source}'`)
      }
      mountContext = Reflect.apply(mountContext.isolate, mountContext, ['fs']) as MountContext
      if (typeof mountContext.provide !== 'function') {
        declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
          `host agent context cannot isolate Team managed services for external tool plugin '${source}'`)
      }
      Reflect.apply(mountContext.provide, mountContext, ['fs', fsService])
      if (typeof mountContext.isolate === 'function') {
        const webService = host.agentPresets.serviceFor(agent, 'web')
        if (webService !== undefined) {
          mountContext = Reflect.apply(mountContext.isolate, mountContext, ['web']) as MountContext
          if (typeof mountContext.provide !== 'function') {
            declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
              `host agent context cannot isolate Team web service for external tool plugin '${source}'`)
          }
          Reflect.apply(mountContext.provide, mountContext, ['web', webService])
        }
      }
      if (typeof mountContext.isolate === 'function') {
        const realTools = await toolRegistrar(agent)
        mountContext = Reflect.apply(mountContext.isolate, mountContext, ['tools']) as MountContext
        if (typeof mountContext.provide !== 'function') {
          declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
            `host agent context cannot isolate Team tool registration for external tool plugin '${source}'`)
        }
        Reflect.apply(mountContext.provide, mountContext, ['tools', filteredTools(realTools, allowed)])
      }
    }
    const register = mountContext.plugin
    if (typeof register !== 'function') {
      declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
        `host agent context cannot mount external tool plugin '${source}'`)
    }
    let mountedFiber: unknown
    try {
      mountedFiber = await Reflect.apply(register, mountContext, [plugin])
      const dispose = (mountedFiber as { dispose?: unknown } | undefined)?.dispose
      if (typeof dispose === 'function') {
        const release = (): void => { try { void Promise.resolve(Reflect.apply(dispose, mountedFiber, [])).catch(() => undefined) } catch {} }
        agent.ctx.effect?.(() => release)
      }
    } catch (error) {
      declarationError(path, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
        `external tool plugin '${source}' failed to mount: ${error instanceof Error ? error.message : 'mount failed'}`)
    }
    cache.set(source, { allowed: [...allowed].sort().join('\0'), fiber: mountedFiber })
  }
  for (const tool of active) {
    const definition = host.tools.get(tool.name, agent)
    if (definition === undefined || definition === null) {
      declarationError(sourcePath(blueprint, tool.source), 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE',
        `external tool plugin '${tool.source}' did not expose '${tool.name}'`)
    }
    if (toolFingerprint(definition) !== tool.fingerprint) {
      declarationError(sourcePath(blueprint, tool.source), 'EXTERNAL_TOOL_CHANGED',
        `external tool '${tool.name}' from '${tool.source}' changed since this team was created; update the blueprint and start a new team`)
    }
  }
}

export async function mountControlledExternalTools(
  host: Host,
  agent: Agent,
  blueprint: Blueprint,
  tools: readonly RuntimeExternalTool[],
  exposed?: ReadonlySet<string>,
): Promise<void> {
  const prior = mounting.get(agent) ?? Promise.resolve()
  const next = prior.catch(() => undefined).then(() => reconcile(host, agent, blueprint, tools, exposed))
  mounting.set(agent, next)
  try { await next } finally { if (mounting.get(agent) === next) mounting.delete(agent) }
}
