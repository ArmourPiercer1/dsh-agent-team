import { createHash } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { parseDocument } from 'yaml'
import { canonicalPath, compilePolicy, coversPath } from '@dsh-agent-team/policy'
import type { Backend, Capability, Context, PathRule, Rules, Snapshot, ToolPolicy } from '@dsh-agent-team/policy'

const MAX_POLICY_BYTES = 4096
const POLICY_DIR = '.dsh-guard'
const POLICY_FILE = 'policy.yaml'
const LAUNCH_TOOLS = new Set(['grep', 'glob', 'bash'])
const TOP_KEYS = new Set(['version', 'sandboxBackend', 'tools'])
const TOOL_KEYS = new Set(['read', 'write', 'web'])
const PATH_KEYS = new Set(['allow', 'deny', 'default'])
const PROTECTED: PathRule = { allow: ['.'], deny: [POLICY_DIR], default: 'deny' }
const DENY_PATHS: PathRule = { default: 'deny' }

export type GuardConfig = Readonly<{
  context: Context; rootId: string; sourceId: string; digest: string
  snapshot: Snapshot; source: string; tools: readonly string[]
}>

type RuleDraft = { read?: PathRule; write?: PathRule; execute?: 'allow' | 'deny'; web?: 'allow' | 'deny' }
type SelectedRule = Readonly<{ name: string; capability: Capability; rules: RuleDraft }>
type StatIdentity = Readonly<{ dev: bigint; ino: bigint; mode: bigint; nlink: bigint; size: bigint; ctimeNs: bigint; mtimeNs: bigint }>
type SourceRead = Readonly<{ rootId: string; sourceId: string; digest: string; source: string; text: string }>

function fail(field: string, remedy: string): never {
  throw new Error(`field ${field}: ${remedy}`)
}

function io<T>(field: string, remedy: string, action: () => T): T {
  try { return action() } catch { return fail(field, remedy) }
}

const compareText = (left: string, right: string): number => left < right ? -1 : left > right ? 1 : 0

function closeQuietly(fd: number): void {
  if (fd >= 0) try { closeSync(fd) } catch {}
}

function sameStat(left: StatIdentity, right: StatIdentity): boolean {
  return left.dev === right.dev && left.ino === right.ino && left.mode === right.mode && left.nlink === right.nlink &&
    left.size === right.size && left.ctimeNs === right.ctimeNs && left.mtimeNs === right.mtimeNs
}

function onlyKeys(map: ReadonlyMap<unknown, unknown>, allowed: ReadonlySet<string>, field: string, remedy: string): void {
  for (const key of map.keys()) if (typeof key !== 'string' || !allowed.has(key)) fail(field, remedy)
}

function freezeContext(context: Context): Context {
  if (!context || typeof context !== 'object') fail('context', 'provide a guard Context')
  if (!context.subject || context.subject.product !== 'guard') fail('context.subject.product', 'use readConfig only for an explicit guard session')
  const workspace = context.workspace
  if (typeof workspace !== 'string' || io('context.workspace', 'provide one canonical absolute workspace directory', () => canonicalPath('.', workspace)) !== workspace) {
    fail('context.workspace', 'provide one canonical absolute workspace directory')
  }
  const subject: Context['subject'] = Object.freeze({ ...context.subject })
  const copy: Context = Object.freeze({ ...context, subject })
  return copy
}

function readSource(workspace: string): SourceRead {
  const control = workspace === '/' ? '/' + POLICY_DIR : workspace + '/' + POLICY_DIR
  const source = control + '/' + POLICY_FILE
  const dirFlags = constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  const fileFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK
  let rootFd = -1, dirFd = -1, fileFd = -1
  try {
    rootFd = io('context.workspace', 'provide an existing real workspace directory', () => openSync(workspace, dirFlags))
    const rootStat = io('context.workspace', 'provide an existing real workspace directory', () => fstatSync(rootFd, { bigint: true }))
    const realRoot = io('context.workspace', 'provide a real workspace directory without symlinks', () => realpathSync('/proc/self/fd/' + rootFd))
    if (realRoot !== workspace) fail('context.workspace', 'provide a real workspace directory without symlinks or aliases')
    const rootId = `${rootStat.dev}:${rootStat.ino}`
    dirFd = io('policy.source', 'create a real .dsh-guard directory in the workspace', () => openSync(`/proc/self/fd/${rootFd}/${POLICY_DIR}`, dirFlags))
    const parent = io('policy.source', 'create a real .dsh-guard directory in the workspace', () => fstatSync(dirFd, { bigint: true }))
    const realParent = io('policy.source', 'remove symlinks or aliases from .dsh-guard', () => realpathSync('/proc/self/fd/' + dirFd))
    if (realParent !== control) fail('policy.source', 'remove symlinks or aliases from .dsh-guard')
    fileFd = io('policy.source', 'create a real regular .dsh-guard/policy.yaml', () => openSync(`/proc/self/fd/${dirFd}/${POLICY_FILE}`, fileFlags))
    const file = io('policy.source', 'make .dsh-guard/policy.yaml readable', () => fstatSync(fileFd, { bigint: true }))
    if (!file.isFile() || file.nlink !== 1n) fail('policy.source', 'use a regular policy.yaml with exactly one name')
    const size = Number(file.size)
    if (!Number.isSafeInteger(size) || size < 1 || size > MAX_POLICY_BYTES) fail('policy.source', `use policy.yaml between 1 and ${MAX_POLICY_BYTES} bytes`)
    const realFile = io('policy.source', 'remove symlinks or aliases from policy.yaml', () => realpathSync('/proc/self/fd/' + fileFd))
    if (realFile !== source) fail('policy.source', 'remove symlinks or aliases from policy.yaml')
    const buffer = Buffer.alloc(MAX_POLICY_BYTES + 1)
    let length = 0
    while (length < buffer.length) {
      const count = io('policy.source', 'make policy.yaml readable', () => readSync(fileFd, buffer, length, buffer.length - length, null))
      if (count === 0) break
      length += count
    }
    if (length !== size) fail('policy.source', 'keep policy.yaml unchanged while it is read')
    const fileAfter = io('policy.source', 'keep policy.yaml stable while it is read', () => fstatSync(fileFd, { bigint: true }))
    const parentAfter = io('policy.source', 'keep .dsh-guard stable while policy.yaml is read', () => fstatSync(dirFd, { bigint: true }))
    if (!sameStat(file, fileAfter) || !sameStat(parent, parentAfter)) fail('policy.source', 'keep policy.yaml and .dsh-guard unchanged while they are read')
    const finalRoot = io('policy.source', 'keep the workspace in place while policy.yaml is read', () => realpathSync('/proc/self/fd/' + rootFd))
    const finalParent = io('policy.source', 'keep .dsh-guard in place while policy.yaml is read', () => realpathSync('/proc/self/fd/' + dirFd))
    const finalFile = io('policy.source', 'keep policy.yaml in place while it is read', () => realpathSync('/proc/self/fd/' + fileFd))
    if (finalRoot !== workspace || finalParent !== control || finalFile !== source) fail('policy.source', 'keep the workspace, .dsh-guard, and policy.yaml in place while reading')
    const bytes = buffer.subarray(0, length)
    let text: string
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { return fail('policy.source', 'encode policy.yaml as valid UTF-8') }
    const digest = createHash('sha256').update(bytes).digest('hex')
    const sourceId = `p:${parent.dev}:${parent.ino}:${parent.ctimeNs}|f:${file.dev}:${file.ino}:${file.ctimeNs}:${file.size}`
    return { rootId, sourceId, digest, source, text }
  } finally {
    closeQuietly(fileFd)
    closeQuietly(dirFd)
    closeQuietly(rootFd)
  }
}

function parsePolicy(text: string): ReadonlyMap<unknown, unknown> {
  let raw: unknown
  try {
    const doc = parseDocument(text, { strict: true, uniqueKeys: true, version: '1.2', prettyErrors: false })
    if (doc.errors.length > 0 || doc.warnings.length > 0) fail('policy', 'provide one valid YAML mapping without duplicate keys or aliases')
    raw = doc.toJS({ mapAsMap: true, maxAliasCount: 0 })
  } catch {
    fail('policy', 'provide one valid YAML mapping without duplicate keys or aliases')
  }
  if (!(raw instanceof Map)) fail('policy', 'provide one valid YAML mapping without duplicate keys or aliases')
  return raw
}

function parseRule(value: unknown, tool: string, effect: 'read' | 'write', workspace: string): PathRule {
  const field = `policy.tools.${tool}.${effect}`
  if (!(value instanceof Map)) fail(field, 'use a mapping with allow and deny path lists')
  onlyKeys(value, PATH_KEYS, field, 'use only allow, deny, and default: deny')
  if (value.has('default') && value.get('default') !== 'deny') fail(`${field}.default`, 'use deny; approval is not supported')
  const parsed: { allow?: readonly string[]; deny?: readonly string[]; default: 'deny' } = { default: 'deny' }
  const seen = { allow: new Set<string>(), deny: new Set<string>() }
  for (const key of ['allow', 'deny'] as const) {
    if (!value.has(key)) continue
    const input = value.get(key)
    if (!Array.isArray(input)) fail(`${field}.${key}`, 'provide a list of workspace paths')
    const list: readonly unknown[] = input
    const paths: string[] = []
    for (let index = 0; index < list.length; index += 1) {
      const itemField = `${field}.${key}[${index}]`
      const raw = list[index]
      if (typeof raw !== 'string') fail(itemField, 'provide a workspace path string')
      const canonical = io(itemField, 'use a canonical workspace path', () => canonicalPath(raw, workspace))
      if (!coversPath(workspace, canonical)) fail(itemField, 'use a path inside the bound workspace')
      if (seen[key].has(canonical)) fail(itemField, 'remove duplicate paths from this list')
      seen[key].add(canonical)
      paths.push(canonical)
    }
    parsed[key] = paths
  }
  for (const path of seen.allow) if (seen.deny.has(path)) fail(`${field}.deny`, 'do not list one path as both allow and deny')
  return parsed
}

function rulesFor(value: unknown, tool: string, capability: Capability, workspace: string): RuleDraft {
  const field = `policy.tools.${tool}`
  if (!(value instanceof Map)) fail(field, 'use a mapping of read, write, and web rules')
  onlyKeys(value, TOOL_KEYS, field, 'use only read, write, and web; execution is derived from launch tools')
  const rules: RuleDraft = {}
  for (const effect of ['read', 'write'] as const) {
    if (!capability.effects.includes(effect)) {
      if (value.has(effect)) fail(`${field}.${effect}`, 'use only effects declared by the registered capability')
      continue
    }
    rules[effect] = value.has(effect) ? parseRule(value.get(effect), tool, effect, workspace) : DENY_PATHS
  }
  if (value.has('web') && !capability.effects.includes('web')) fail(`${field}.web`, 'use web only on a registered web capability')
  if (capability.effects.includes('web')) {
    const web = value.get('web')
    if (value.has('web') && web !== 'allow' && web !== 'deny') fail(`${field}.web`, 'use allow or deny; approval is not supported')
    rules.web = web === 'allow' ? 'allow' : 'deny'
  }
  if (capability.effects.includes('execute')) rules.execute = LAUNCH_TOOLS.has(tool) ? 'allow' : 'deny'
  return rules
}

function hardFor(capability: Capability): Rules {
  const hard: RuleDraft = {}
  if (capability.effects.includes('read')) hard.read = PROTECTED
  if (capability.effects.includes('write')) hard.write = PROTECTED
  if (capability.effects.includes('execute')) hard.execute = 'allow'
  if (capability.effects.includes('web')) hard.web = 'allow'
  return hard
}

function registryByName(registry: readonly Capability[]): ReadonlyMap<string, readonly Capability[]> {
  if (!Array.isArray(registry)) fail('registry', 'provide the verified capability registry')
  const byName = new Map<string, Capability[]>()
  for (const capability of registry) {
    const name = capability?.key?.name
    if (typeof name !== 'string' || name.length === 0) fail('registry', 'provide verified capabilities with nonempty names')
    const current = byName.get(name)
    if (current) current.push(capability)
    else byName.set(name, [capability])
  }
  return byName
}

function within(parent: string, child: string): boolean {
  return child === parent || child.startsWith(parent === '/' ? '/' : parent + '/')
}

function strictlyWithin(parent: string, child: string): boolean {
  return child !== parent && within(parent, child)
}

// Keep policy acceptance tied to what the selected backend can actually
// enforce before a preview, challenge, or trust record can be created.
function assertRepresentable(backend: Backend, snapshot: Snapshot, selected: readonly SelectedRule[]): void {
  for (const tool of snapshot.tools) {
    if (tool.capability.executor !== 'process' && tool.capability.executor !== 'terminal') continue
    const entry = selected.find(item =>
      item.capability.key.source === tool.capability.key.source &&
      item.capability.key.owner === tool.capability.key.owner &&
      item.capability.key.name === tool.capability.key.name)
    const name = entry?.name ?? tool.capability.key.name
    if (backend === 'landlock') {
      for (const effect of ['read', 'write'] as const) {
        for (const region of tool[effect]) {
          if (region.except.length === 0) continue
          const denied = entry?.rules[effect]?.deny ?? []
          const field = `policy.tools.${name}.${effect}` +
            (region.except.some(path => denied.includes(path)) ? '.deny' : '.allow')
          fail(field, `landlock cannot exclude ${[...new Set(region.except)].join(', ')} from ${region.root}; narrow the allow list to a data subdirectory or set sandboxBackend to bwrap`)
        }
      }
      continue
    }
    const hidden = [...new Set(tool.read.flatMap(region => region.except))]
    const readonly = [...new Set(tool.write.flatMap(region => region.except))].filter(path => !hidden.includes(path))
    const hiddenMaskFor = (root: string): string | undefined => hidden.find(mask => strictlyWithin(mask, root))
    const readonlyMaskFor = (root: string): string | undefined => readonly.find(mask => strictlyWithin(mask, root))
    for (const region of tool.read) {
      const mask = hiddenMaskFor(region.root)
      if (mask !== undefined) {
        fail(`policy.tools.${name}.read`, `bwrap cannot grant read inside excluded ${mask}; move the read grant outside it or remove the exclusion`)
      }
    }
    for (const region of tool.write) {
      const mask = hiddenMaskFor(region.root) ?? readonlyMaskFor(region.root)
      if (mask !== undefined) {
        fail(`policy.tools.${name}.write`, `bwrap cannot grant write inside excluded ${mask}; move the write grant outside it or remove the exclusion`)
      }
    }
    const exposes = (region: Readonly<{ root: string; except: readonly string[] }>, target: string): boolean =>
      within(region.root, target) && !region.except.some(path => within(path, target))
    for (const mask of hidden) {
      for (const region of tool.read) {
        if (exposes(region, mask)) {
          fail(`policy.tools.${name}.read`, `bwrap read exclusion ${mask} is undone by a wider read grant ${region.root}; remove the overlapping read allow or narrow it`)
        }
      }
      for (const region of tool.write) {
        if (exposes(region, mask)) {
          fail(`policy.tools.${name}.write`, `bwrap cannot grant write under read-excluded ${mask} at ${region.root}; move the write grant outside the exclusion`)
        }
      }
    }
    for (const mask of readonly) {
      for (const region of tool.write) {
        if (exposes(region, mask)) {
          fail(`policy.tools.${name}.write`, `bwrap write exclusion ${mask} is undone by a wider write grant ${region.root}; remove the overlapping write allow or narrow it`)
        }
      }
    }
  }
}

export function readConfig(context: Context, registry: readonly Capability[]): GuardConfig {
  const frozenContext = freezeContext(context)
  const workspace = frozenContext.workspace
  const source = readSource(workspace)
  const doc = parsePolicy(source.text)
  onlyKeys(doc, TOP_KEYS, 'policy', 'use only version, sandboxBackend, and tools')
  if (doc.get('version') !== 1) fail('policy.version', 'set version to the integer 1')
  let backend: Backend = 'landlock'
  if (doc.has('sandboxBackend')) {
    const value = doc.get('sandboxBackend')
    if (value !== 'landlock' && value !== 'bwrap') fail('policy.sandboxBackend', 'use landlock or bwrap')
    backend = value
  }
  const rawTools = doc.get('tools')
  if (!(rawTools instanceof Map)) fail('policy.tools', 'provide a tools mapping of registered tool names')
  const byName = registryByName(registry)
  const selected: SelectedRule[] = []
  for (const [rawName, rawRules] of rawTools) {
    if (typeof rawName !== 'string' || rawName.length === 0) fail('policy.tools', 'use nonempty registered tool names as keys')
    const matches = byName.get(rawName)
    const capability = matches?.length === 1 ? matches[0] : undefined
    if (!capability) fail('policy.tools', 'select each tool by its exact unambiguous registered name')
    selected.push({ name: rawName, capability, rules: rulesFor(rawRules, rawName, capability, workspace) })
  }
  selected.sort((left, right) => compareText(left.name, right.name))
  const names = selected.map(item => item.name)
  const tools: ToolPolicy[] = selected.map(item => ({
    key: item.capability.key, hard: [{ source: 'guard-protection', rules: hardFor(item.capability) }], template: item.rules,
  }))
  const compiled = compilePolicy({ context: frozenContext, backend, capabilities: selected.map(item => item.capability), tools })
  if (!compiled.ok) fail('policy', 'use only supported effects and valid static rules for registered tools')
  assertRepresentable(backend, compiled.value, selected)
  return Object.freeze({
    context: frozenContext, rootId: source.rootId, sourceId: source.sourceId, digest: source.digest,
    snapshot: compiled.value, source: source.source, tools: Object.freeze([...names]),
  })
}
