import type { Blueprint } from '@dsh-agent-team/domain'
import { canonicalPath, compilePaths, coversPath } from '@dsh-agent-team/policy'
import type { Capability, PathRule, Rules, Verdict } from '@dsh-agent-team/policy'

const ROOT = '@WORKSPACE@'
const LANES: readonly Verdict[] = ['deny', 'ask', 'allow']
const FILE_CLASSES = new Set(['read', 'read_image', 'write', 'edit', 'lsp'])
const RANK: Readonly<Record<Verdict, number>> = { deny: 0, ask: 1, allow: 2 }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value)
}

function asVerdict(value: unknown): Verdict | null {
  return value === 'allow' || value === 'ask' || value === 'deny' ? value : null
}

function expand(value: string, workspace: string): string | null {
  try {
    if (value === ROOT) return workspace
    if (value.startsWith(`${ROOT}/`)) {
      const base = workspace === '/' ? '' : workspace
      return canonicalPath(base + value.slice(ROOT.length), workspace)
    }
    return canonicalPath(value, workspace)
  } catch {
    return null
  }
}

export function leaderCeiling(blueprint: Blueprint, capability: Capability, workspace: string): Rules | null {
  let root: string
  try {
    root = canonicalPath('.', workspace)
  } catch {
    return null
  }

  const data: unknown = blueprint.data
  if (!isRecord(data)) return null
  const rawEnvelope = data['permissionMutationEnvelope']
  if (!isRecord(rawEnvelope)) return null
  const rawRules = rawEnvelope['rules']
  if (!isArray(rawRules)) return null
  if (rawRules.length === 0) return {}

  const tool = capability.key.name
  const fileClass = FILE_CLASSES.has(tool)
  const lanes: Record<Verdict, string[]> = { allow: [], ask: [], deny: [] }
  const exact = new Map<string, Verdict>()

  for (const raw of rawRules) {
    if (!isRecord(raw)) return null
    const operationClass = raw['operationClass']
    const matcher = raw['matcher']
    const maximumEffect = asVerdict(raw['maximumEffect'])
    if (typeof operationClass !== 'string' || !isRecord(matcher) || maximumEffect === null) return null
    if (operationClass !== tool) continue
    if (!fileClass) return null

    const kind = matcher['kind']
    const rawPath = matcher['path']
    if ((kind !== 'exact' && kind !== 'subtree') || typeof rawPath !== 'string') return null
    const path = expand(rawPath, root)
    if (path === null) return null

    if (kind === 'subtree') {
      lanes[maximumEffect].push(path)
    } else {
      const previous = exact.get(path)
      if (previous === undefined || RANK[maximumEffect] < RANK[previous]) exact.set(path, maximumEffect)
    }
  }

  const hasSubtree = LANES.some(lane => lanes[lane].length > 0)
  if (!hasSubtree && exact.size === 0) return {}
  for (const lane of LANES) lanes[lane] = [...new Set(lanes[lane])]

  let compiled: PathRule
  try {
    compiled = compilePaths(
      { allow: lanes.allow, ask: lanes.ask, deny: lanes.deny, default: 'deny' },
      root,
    )
  } catch {
    return null
  }

  for (const [path, effect] of exact) {
    let baseline: Verdict | null = null
    for (const lane of LANES) {
      if (lanes[lane].some(base => coversPath(base, path))) {
        baseline = lane
        break
      }
    }
    if (baseline === null) {
      if (effect !== 'deny') return null
    } else if (RANK[effect] < RANK[baseline]) {
      return null
    }
  }

  if (!hasSubtree) return {}
  const rules: { read?: PathRule; write?: PathRule } = {}
  if (capability.effects.includes('read')) rules.read = compiled
  if (capability.effects.includes('write')) rules.write = compiled
  return rules
}
