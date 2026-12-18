import {
  canonicalPath,
  decide,
  launchRequirements,
  type Binding,
  type CompiledPathRule,
  type LaunchRequirements,
  type Region,
  type Snapshot,
  type Verdict,
} from '@dsh-agent-team/policy'
import { planTemporary, type LaunchPlan, type LaunchSpec } from './sandbox/plan.ts'

export type Grant = Readonly<{ read: readonly string[]; write: readonly string[] }>

type Effect = 'read' | 'write'
type Tool = Snapshot['tools'][number]

const REFUSED = 'one-shot refused'

function refuse(): never {
  throw new Error(REFUSED)
}

function checked<T>(operation: () => T): T {
  try {
    return operation()
  } catch {
    return refuse()
  }
}

function contains(parent: string, child: string): boolean {
  if (parent === child) return true
  return parent === '/' ? child.startsWith('/') : child.startsWith(parent + '/')
}

function scopes(raw: unknown, workspace: string): readonly string[] {
  if (!Array.isArray(raw)) return refuse()
  const seen = new Set<string>()
  const paths: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string') return refuse()
    const path = canonicalPath(value, workspace)
    if (seen.has(path)) return refuse()
    seen.add(path)
    paths.push(path)
  }
  return Object.freeze(paths)
}

function normalizeGrant(raw: unknown, workspace: string): Grant {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return refuse()
  const record = raw as Readonly<Record<string, unknown>>
  const keys = Object.keys(record)
  if (keys.length !== 2 || !Object.hasOwn(record, 'read') || !Object.hasOwn(record, 'write')) return refuse()
  return Object.freeze({
    read: scopes(record.read, workspace),
    write: scopes(record.write, workspace),
  })
}

function boundTool(snapshot: Snapshot, key: Binding['key']): Tool {
  const found = snapshot.tools.find(tool => {
    const candidate = tool.capability.key
    return candidate.source === key.source && candidate.owner === key.owner && candidate.name === key.name
  })
  return found ?? refuse()
}

function activeRules(tool: Tool, effect: Effect): readonly (CompiledPathRule | undefined)[] {
  const replaced = Object.hasOwn(tool.instance, effect)
  const current = effect === 'read'
    ? (replaced ? tool.instance.read : tool.template.read)
    : (replaced ? tool.instance.write : tool.template.write)
  return [
    current,
    ...tool.hard.map(limit => effect === 'read' ? limit.rules.read : limit.rules.write),
  ]
}

function explicitRoots(tool: Tool, effect: Effect): readonly string[] {
  const roots = new Set<string>()
  for (const rule of activeRules(tool, effect)) {
    if (rule === undefined) continue
    for (const path of rule.allow) roots.add(path)
    for (const path of rule.ask) roots.add(path)
    for (const path of rule.deny) roots.add(path)
  }
  return [...roots]
}

function verdict(snapshot: Snapshot, binding: Binding, effect: Effect, target: string): Verdict {
  return decide(snapshot, {
    context: binding.context,
    key: binding.key,
    effects: [{ effect, target }],
  }).verdict
}

function checkGrant(
  snapshot: Snapshot,
  binding: Binding,
  tool: Tool,
  effect: Effect,
  granted: readonly string[],
): void {
  if (granted.length === 0) return
  const breakpoints = explicitRoots(tool, effect)
  for (const root of granted) {
    if (verdict(snapshot, binding, effect, root) !== 'ask') return refuse()
    for (const point of breakpoints) {
      if (!contains(root, point)) continue
      if (verdict(snapshot, binding, effect, point) === 'deny') return refuse()
    }
  }
}

function addRoot(regions: readonly Region[], root: string): readonly Region[] {
  const output: Region[] = []
  let covered = false
  for (const region of regions) {
    if (contains(root, region.root)) continue
    const except = region.except.filter(path => !contains(root, path))
    if (contains(region.root, root) && !except.some(path => contains(path, root))) {
      covered = true
    }
    output.push({ root: region.root, except })
  }
  if (!covered) output.push({ root, except: [] })
  return output
}

function unionRegions(base: readonly Region[], roots: readonly string[]): readonly Region[] {
  let regions: readonly Region[] = base
  for (const root of roots) regions = addRoot(regions, root)
  return regions
    .map(region => ({ root: region.root, except: region.except }))
    .sort((left, right) => left.root < right.root ? -1 : left.root > right.root ? 1 : 0)
}

function freezeRegions(regions: readonly Region[]): readonly Region[] {
  return Object.freeze(regions.map(region => Object.freeze({
    root: region.root,
    except: Object.freeze([...region.except]),
  })))
}

function freezeRequirements(
  base: LaunchRequirements,
  read: readonly Region[],
  write: readonly Region[],
): LaunchRequirements {
  return Object.freeze({
    context: base.context,
    key: base.key,
    digest: base.digest,
    backend: base.backend,
    service: base.service,
    executor: base.executor,
    runtime: base.runtime,
    read: freezeRegions(read),
    write: freezeRegions(write),
  })
}

function extend(snapshot: Snapshot, binding: Binding, grant: Grant): LaunchRequirements {
  const launched = launchRequirements(snapshot, binding)
  if (!launched.ok) return refuse()
  const base = launched.value
  if (base.executor !== 'terminal' || base.service !== 'pty') return refuse()
  const subject = snapshot.context.subject
  if (subject.product !== 'team' || subject.role !== 'member') return refuse()

  const canonicalGrant = normalizeGrant(grant, snapshot.context.workspace)
  const tool = boundTool(snapshot, base.key)
  checkGrant(snapshot, base, tool, 'read', canonicalGrant.read)
  checkGrant(snapshot, base, tool, 'write', canonicalGrant.write)

  return freezeRequirements(
    base,
    unionRegions(base.read, canonicalGrant.read),
    unionRegions(base.write, canonicalGrant.write),
  )
}

export function extendTerminal(
  snapshot: Snapshot,
  binding: Binding,
  grant: Grant,
): LaunchRequirements {
  return checked(() => extend(snapshot, binding, grant))
}

export function prepareOneShot(
  snapshot: Snapshot,
  binding: Binding,
  grant: Grant,
  runtime: Omit<LaunchSpec, 'args' | 'requirements'>,
  script: string,
): LaunchPlan {
  return checked(() => {
    if (typeof runtime !== 'object' || runtime === null || Array.isArray(runtime)) return refuse()
    if (typeof script !== 'string' || script.includes('\0')) return refuse()
    const requirements = extend(snapshot, binding, grant)
    const spec: LaunchSpec = {
      requirements,
      namespaceProvider: runtime.namespaceProvider,
      helper: runtime.helper,
      helperSha256: runtime.helperSha256,
      program: runtime.program,
      cwd: runtime.cwd,
      args: [],
      executables: runtime.executables,
      protectedRoots: runtime.protectedRoots,
    }
    return planTemporary(spec, script)
  })
}
