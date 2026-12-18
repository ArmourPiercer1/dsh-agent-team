import { contextId, Snapshot, toolId } from './compile.ts'
import { data, fields, freeze, requireValue } from './data.ts'
import { evaluate, strictest } from './layers.ts'
import { canonicalPath } from './resources.ts'
import type { Binding, Decision, LaunchRequirements, Match, Operation, Result } from './types.ts'

function resolve(snapshot: Snapshot, binding: Binding) {
  requireValue(Snapshot.valid(snapshot), 'unverified policy snapshot')
  requireValue(contextId(binding.context) === contextId(snapshot.context), 'stale or foreign policy context')
  const key = toolId(binding.key)
  const found = snapshot.tools.find(tool => toolId(tool.capability.key) === key)
  requireValue(found, 'tool is not bound to this subject')
  return found
}

function explain(hit: Match) {
  return hit.source + ' ' + hit.effect + ' ' + hit.verdict + (hit.root ? ' at ' + hit.root : '')
}

export function decide(snapshot: Snapshot, operation: Operation): Decision {
  try {
    const request = data(operation)
    fields(request, ['context', 'key', 'effects'], 'operation')
    const tool = resolve(snapshot, request)
    requireValue(Array.isArray(request.effects) && request.effects.length, 'missing effects')
    const seen = new Set<string>()
    const matches: Match[] = []
    for (const item of request.effects) {
      const action = item?.effect
      const path = action === 'read' || action === 'write'
      fields(item, path ? ['effect', 'target'] : ['effect'], 'effect')
      requireValue(tool.capability.effects.includes(action), 'unsupported effect')
      const target = path ? canonicalPath(item.target, snapshot.context.workspace) : ''
      const id = JSON.stringify([action, target])
      requireValue(!seen.has(id), 'duplicate effect')
      seen.add(id)
      matches.push(...evaluate(tool, action, target))
    }
    const hit = strictest(matches)
    return freeze({ verdict: hit.verdict, reason: explain(hit), matches })
  } catch (error) {
    return { verdict: 'deny', reason: error instanceof TypeError ? error.message : 'invalid operation', matches: [] }
  }
}

// A regular process gets only the stable allow regions. Approval consumption
// and OS capability probes happen later, outside this deterministic package.
export function launchRequirements(snapshot: Snapshot, input: Binding): Result<LaunchRequirements> {
  try {
    const binding = data(input)
    fields(binding, ['context', 'key'], 'launch binding')
    const tool = resolve(snapshot, binding)
    const { executor, service, runtime, key } = tool.capability
    requireValue((executor === 'terminal' || executor === 'process') && runtime, 'not a process tool')
    const hit = strictest(evaluate(tool, 'execute', ''))
    requireValue(hit.verdict === 'allow', explain(hit))
    return { ok: true, value: freeze({
      context: snapshot.context, key, digest: snapshot.digest, backend: snapshot.backend,
      executor, service, read: tool.read, write: tool.write, runtime,
    }) }
  } catch (error) {
    return { ok: false, code: 'LAUNCH_DENIED', reason: error instanceof TypeError ? error.message : 'invalid launch' }
  }
}
