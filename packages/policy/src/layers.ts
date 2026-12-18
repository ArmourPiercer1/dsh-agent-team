import { coversPath, tracePath } from './resources.ts'
import type { Verdict } from './resources.ts'
import type { Action, BoundTool, Match, Normalized, Region } from './types.ts'

const rank = { deny: 0, ask: 1, allow: 2 }

export function strictest(matches: readonly Match[]): Match {
  return matches.reduce((a, b) => rank[a.verdict] <= rank[b.verdict] ? a : b)
}

function layers(tool: BoundTool, action: Action) {
  const replaced = Object.hasOwn(tool.instance, action)
  const current = replaced ? { source: 'instance', rules: tool.instance } : { source: 'template', rules: tool.template }
  return [current, ...tool.hard]
}

function match(rules: Normalized, effect: Action, target: string, source: string): Match {
  if (effect === 'read' || effect === 'write') {
    const rule = rules[effect]
    if (rule) return { source, effect, ...tracePath(rule, target) }
  } else if (rules[effect]) {
    return { source, effect, verdict: rules[effect] }
  }
  return { source, effect, verdict: 'deny', root: 'omitted' }
}

export function evaluate(tool: BoundTool, action: Action, target: string): Match[] {
  return layers(tool, action).map(({ source, rules }) => match(rules, action, target, source))
}

// Each subtree predicate is constant between successive authored roots. Include
// both sides' boundaries and the global fallback, even for a very broad grant.
function boundaries(tool: BoundTool, action: Action) {
  if (action !== 'read' && action !== 'write') return ['']
  const roots = new Set(['/'])
  for (const { rules } of layers(tool, action)) {
    const rule = rules[action]
    if (rule) for (const path of [...rule.allow, ...rule.ask, ...rule.deny]) roots.add(path)
  }
  return [...roots].sort()
}

export function checkReplacements(tool: BoundTool) {
  for (const action of Object.keys(tool.instance) as Action[]) {
    for (const root of boundaries(tool, action)) {
      const proposed = match(tool.instance, action, root, 'instance')
      for (const limit of tool.hard) {
        const ceiling = match(limit.rules, action, root, limit.source)
        if (rank[proposed.verdict] > rank[ceiling.verdict]) {
          throw new TypeError('instance ' + action + ' exceeds ' + limit.source + (root ? ' at ' + root : ''))
        }
      }
    }
  }
}

// Regions are grants only. At the first transition away from allow, cut out
// that entire subtree. A later transition back to allow starts its own grant.
export function grants(tool: BoundTool, action: 'read' | 'write'): readonly Region[] {
  if (!tool.capability.effects.includes(action)) return []
  const changes: { root: string, verdict: Verdict, except: string[] }[] = []
  for (const root of boundaries(tool, action)) {
    const verdict = strictest(evaluate(tool, action, root)).verdict
    const parent = changes.findLast(change => coversPath(change.root, root))
    if (parent?.verdict === verdict) continue
    if (parent?.verdict === 'allow') parent.except.push(root)
    changes.push({ root, verdict, except: [] })
  }
  return changes.filter(change => change.verdict === 'allow').map(({ root, except }) => ({ root, except }))
}
