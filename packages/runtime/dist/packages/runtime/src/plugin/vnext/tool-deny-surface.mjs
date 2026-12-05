/**
 * tool-deny-surface.mjs — read and remember the REAL denyable tool surface of
 * this runtime, the surface `tools.restrict({ deny })` accepts.
 *
 * The pinned rc.2/rc.5 host restricts against `globals ∪ ancestorScope.restrictableNames`
 * (`ToolRuntime.restrict`); an agent's OWN-scope registrations are outside it.
 * `toolSurfaceNames` is the public model-visible reader, so the
 * denyable set is assembled from two reads on the SAME agent context:
 *
 *   global  = toolSurfaceNames(tools, undefined)
 *   preset  = toolSurfaceNames(tools, scopeParentOf(agentScope))  // the preset standing scope
 *   agent   = toolSurfaceNames(tools, agentScope)
 *
 *   denyable = global ∪ preset      (plus `agent` when no preset scope exists)
 *   scopeOnly = agent − denyable    (own-scope tools: NOT denyable here)
 *
 * `complete` is false until one agent observation exists: a process that has
 * only read the global surface cannot classify preset scope names, and the
 * authoring check must refuse such a surface rather than guess.
 *
 * The observation is cached per TOOLS SERVICE (a module-level WeakMap). The
 * service object is stable across patch reloads inside one host process, so a
 * re-applied row can still answer the authoring question before its own first
 * boot observes an agent — the exact `create-or-open` reconcile window of
 * issue #823. Across a process restart the cache is empty by construction; the
 * first boot then observes again (and degrades instead of dying, layer 2).
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/tool-deny-surface
 */

import { scopeParentOf, scopeOf } from '@deepseek-ai/dsh-scope'
import { toolSurfaceNames } from './tool-surface.mjs'

/** @type {WeakMap<object, {denyable: Set<string>, scopeOnly: Set<string>, global: Set<string>, complete: boolean}>} */
const observations = new WeakMap()
/**
 * The LAST observation of this process. The live root ctx and the per-agent
 * context can expose different service proxies for the same tool service, so
 * the WeakMap alone under-reports; the row is one Team per host process, and
 * the authoring probe may read this fallback before its own boot observes.
 * @type {{denyable: Set<string>, scopeOnly: Set<string>, global: Set<string>, complete: boolean}|undefined}
 */
let lastObservation

/**
 * Read the denyable surface around ONE agent scope.
 *
 * @param {object|undefined|null} tools the live tools service.
 * @param {unknown} agentScope the agent's scope key (what setup receives).
 * @returns {{denyable: Set<string>, scopeOnly: Set<string>, global: Set<string>, complete: boolean}}
 *   `complete: false` only when the tools service answers no public surface
 *   reader at all (all sets empty).
 */
export function observeAgentDenyableSurface(tools, agentScope) {
  const globalNames = toolSurfaceNames(tools, undefined)
  const agentNames = toolSurfaceNames(tools, agentScope)
  const key = agentScope === undefined || agentScope === null ? undefined : scopeOf(agentScope)
  const parent = key === undefined ? undefined : scopeParentOf(key)
  const presetNames = parent === undefined ? null : toolSurfaceNames(tools, parent)
  const global = new Set(globalNames ?? [])
  const denyable = new Set(global)
  if (presetNames !== null) {
    for (const name of presetNames) denyable.add(name)
  } else if (agentNames !== null) {
    // No preset standing scope (already-joined host root / fixture world):
    // the agent's inherited surface is all we can honestly call denyable.
    for (const name of agentNames) denyable.add(name)
  }
  const scopeOnly = new Set()
  for (const name of agentNames ?? []) {
    if (!denyable.has(name)) scopeOnly.add(name)
  }
  return {
    denyable,
    scopeOnly,
    global,
    complete: globalNames !== null && agentNames !== null,
  }
}

/**
 * Merge one observation into the per-service memory.
 *
 * @param {object|undefined|null} tools
 * @param {ReturnType<typeof observeAgentDenyableSurface>} observation
 */
export function recordDenyableSurface(tools, observation) {
  lastObservation = {
    denyable: new Set(observation.denyable),
    scopeOnly: new Set(observation.scopeOnly),
    global: new Set(observation.global),
    complete: observation.complete,
  }
  if (tools === null || typeof tools !== 'object') return
  const previous = observations.get(tools)
  if (previous === undefined) {
    observations.set(tools, {
      denyable: new Set(observation.denyable),
      scopeOnly: new Set(observation.scopeOnly),
      global: new Set(observation.global),
      complete: observation.complete,
    })
    return
  }
  for (const name of observation.denyable) previous.denyable.add(name)
  for (const name of observation.scopeOnly) {
    // A name that later became denyable is not scope-only any more.
    if (!previous.denyable.has(name)) previous.scopeOnly.add(name)
  }
  for (const name of observation.global) previous.global.add(name)
  previous.complete = previous.complete || observation.complete
}

/**
 * The remembered surface, or `null` when this service has never been observed.
 *
 * @param {object|undefined|null} tools
 * @returns {{denyable: ReadonlySet<string>, scopeOnly: ReadonlySet<string>, global: ReadonlySet<string>, complete: boolean}|null}
 */
export function observedDenyableSurface(tools) {
  if (tools === null || typeof tools !== 'object') return null
  const remembered = observations.get(tools) ?? lastObservation
  if (remembered === undefined) return null
  return {
    denyable: new Set(remembered.denyable),
    scopeOnly: new Set(remembered.scopeOnly),
    global: new Set(remembered.global),
    complete: remembered.complete,
  }
}
