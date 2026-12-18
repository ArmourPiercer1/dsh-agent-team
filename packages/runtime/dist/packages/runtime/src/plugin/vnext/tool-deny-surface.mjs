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
 *   denyable = global ∪ preset ∪ validated inherited offers (plus `agent` when no preset scope exists)
 *   scopeOnly = agent − denyable    (own-scope tools: NOT denyable here)
 *
 * TWO OBSERVATION SOURCES, ONE MEMORY (round 169, issue #838). Before an agent
 * ever binds, the authoring probe has to answer "may this blueprint's deny list
 * be applied here?" — and a fresh host process has no agent observation at all,
 * so the pre-round-169 surface was `null` and every deny-carrying blueprint was
 * refused with `TOOL_DENY_SURFACE_UNAVAILABLE`. That was a chicken-and-egg: the
 * Team could not be created, so the observation the refusal waited for could
 * never exist. The public `agentPresets.acquireScope(id)` seam breaks it
 * honestly: a preset STANDING scope is a real scope `tools.restrict` can
 * restrict, and it needs no Agent.
 *
 *   declared = global ∪ toolSurfaceNames(tools, presetStandingScope) ∪ validated inherited offers
 *
 * An observation is tagged with its provenance (`source: 'declared'` and the
 * preset id) and remembered PER ROLE, never as one collapsed union: the leader
 * mounts `rootPresetId` and members mount `memberPresetId`, so a name denyable
 * for one role may be absent for the other. A single union would manufacture a
 * false PASS exactly when the two presets differ.
 *
 * HONESTY LIMITS (fail closed, never synthesise):
 *   - `complete` is true ONLY for the denyable set — the registered offers inherited by that role. Nothing else is claimed.
 *   - A name that lives only in a Team agent's OWN scope is NOT observable
 *     without an Agent; it is therefore reported as `NOT_LOADED` (absent from
 *     the denyable set) rather than `SCOPE_TOOL`. Same typed refusal, different
 *     honest reason: the standing scope could not see it.
 *   - `acquireScope` throwing / returning nothing, or a `null` surface read,
 *     records an INCOMPLETE role observation (complete:false). The probe keeps
 *     refusing; no name is ever parsed out of `readDocument` rows (the
 *     module→tool mapping is not a public contract, so deriving names from it
 *     would be fabrication).
 *   - Registry hosts validate each request against its two roles in isolation.
 *     On older hosts, once any agent has been observed, the
 *     memory answers exactly as before round 169 — declared data is never
 *     merged into it. Declared observations only fill an EMPTY memory.
 *
 * The observation is cached per TOOLS SERVICE (a module-level WeakMap). The
 * service object is stable across patch reloads inside one host process, so a
 * re-applied row can still answer the authoring question before its own first
 * boot observes an agent — the exact `create-or-open` reconcile window of
 * issue #823. Across a process restart the cache is empty by construction; the
 * lazy declared-scope step re-observes it before the probe reads (round 169).
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/tool-deny-surface
 */

import { builtinToolDenyEntries } from './tool-deny-admission.mjs'
import { bindScopeParent, createScope, scopeParentOf, scopeOf } from '@deepseek-ai/dsh-scope'
import { toolSurfaceNames } from './tool-surface.mjs'

/**
 * @typedef {object} SurfaceObservation
 * @property {Set<string>} denyable
 * @property {Set<string>} scopeOnly
 * @property {Set<string>} global
 * @property {boolean} complete
 *
 * @typedef {object} DeclaredRoleObservation
 * @property {string} presetId the preset whose standing scope was read.
 * @property {SurfaceObservation} surface
 *
 * @typedef {object} DenySurfaceMemory
 * @property {SurfaceObservation|null} agent the aggregate agent observation
 *   (the pre-round-169 state; `null` until an agent binds).
 * @property {Map<string, DeclaredRoleObservation>} declared per-role standing
 *   scope observations (`leader` / `member`).
 */

/** @type {WeakMap<object, DenySurfaceMemory>} */
const observations = new WeakMap()
/**
 * The LAST memory of this process. The live root ctx and the per-agent
 * context can expose different service proxies for the same tool service, so
 * the WeakMap alone under-reports; the row is one Team per host process, and
 * the authoring probe may read this fallback before its own boot observes.
 * @type {DenySurfaceMemory|undefined}
 */
let lastObservation

/** A fresh, empty memory. @returns {DenySurfaceMemory} */
function emptyMemory() {
  return { agent: null, declared: new Map() }
}

/**
 * The mutable memory a WRITE lands in.
 *
 * @param {object|undefined|null} tools
 * @returns {DenySurfaceMemory}
 */
function writableMemory(tools) {
  if (tools !== null && typeof tools === 'object') {
    const existing = observations.get(tools)
    if (existing !== undefined) return existing
    const created = emptyMemory()
    observations.set(tools, created)
    lastObservation = created
    return created
  }
  if (lastObservation === undefined) lastObservation = emptyMemory()
  return lastObservation
}

/**
 * The memory a READ resolves (the per-service entry, else the process-last).
 *
 * @param {object|undefined|null} tools
 * @returns {DenySurfaceMemory|undefined}
 */
function readableMemory(tools) {
  if (tools !== null && typeof tools === 'object') {
    const remembered = observations.get(tools)
    if (remembered !== undefined) return remembered
  }
  return lastObservation
}

/** A defensive copy of one flat surface observation. */
function copySurface(surface) {
  return {
    denyable: new Set(surface.denyable),
    scopeOnly: new Set(surface.scopeOnly),
    global: new Set(surface.global),
    complete: surface.complete,
  }
}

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
  const key = agentScope === undefined || agentScope === null ? undefined : scopeOf(agentScope) ?? agentScope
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
 * Read the denyable surface around ONE preset STANDING scope (no Agent).
 *
 * This is the same reader the agent observation uses, asked one level up:
 * `tools.restrict({deny})` accepts `global ∪ presetStanding`, and
 * `toolSurfaceNames(tools, presetScope)` answers exactly that union. The
 * agent's OWN-scope names (the Team tools) are out of reach by construction,
 * so they are simply absent — see the `NOT_LOADED` contract in the module
 * docstring.
 *
 * @param {object|undefined|null} tools the live tools service.
 * @param {unknown} presetScope the `key` of `agentPresets.acquireScope(id)`.
 * @returns {{denyable: Set<string>, scopeOnly: Set<string>, global: Set<string>, complete: boolean}}
 *   `complete: false` when either read is unreadable (fail closed).
 */
export function observePresetDenyableSurface(tools, presetScope) {
  const globalNames = toolSurfaceNames(tools, undefined)
  const presetNames = presetScope === undefined || presetScope === null
    ? null
    : toolSurfaceNames(tools, presetScope)
  const global = new Set(globalNames ?? [])
  const denyable = new Set(global)
  if (presetNames !== null) {
    for (const name of presetNames) denyable.add(name)
  }
  return {
    denyable,
    scopeOnly: new Set(),
    global,
    // Both reads must have answered: a global-only read cannot classify preset
    // names, and a preset-only read cannot prove the global half.
    complete: globalNames !== null && presetNames !== null,
  }
}

// An included registry advertises its definitions even when no agent is ready.
// A scoped allow list validates *inherited* offers. A deny list accepts typos
// on newer hosts, so it cannot be used to discover them. Never probe the live
// preset or agent: even a transient allow filter there can affect dispatch.
async function addInheritedOffers(ctx, parent, surface, names) {
  if (ctx == null || parent == null || !surface.complete ||
      typeof ctx.get?.('tools')?.include !== 'function') return surface
  const missing = [...new Set(names)].filter(name => !surface.denyable.has(name))
  if (!missing.length) return surface
  const key = {}
  bindScopeParent(key, parent)
  const probe = createScope(ctx, key)
  try {
    const tools = probe.ctx.get('tools')
    for (const name of missing) {
      let lift
      try {
        lift = tools.restrict({ allow: [name] })
      } catch {
        continue // No positive evidence. Keep the original refusal.
      }
      lift()
      surface.denyable.add(name)
      surface.scopeOnly.delete(name)
    }
    return surface
  } finally {
    await probe.dispose()
  }
}

export async function observeAgentOffers(ctx, agent, names) {
  const surface = observeAgentDenyableSurface(ctx.get?.('tools') ?? ctx.tools, agent)
  const key = agent == null ? undefined : scopeOf(agent) ?? agent
  return addInheritedOffers(ctx, key == null ? undefined : scopeParentOf(key), surface, names)
}

/**
 * Merge one agent observation into the per-service memory. Once this has run
 * the memory answers from the agent observation alone — a later declared
 * observation never overrides it (observed wins, round 169 requirement).
 *
 * @param {object|undefined|null} tools
 * @param {ReturnType<typeof observeAgentDenyableSurface>} observation
 */
export function recordDenyableSurface(tools, observation) {
  const memory = writableMemory(tools)
  if (memory.agent === null) {
    memory.agent = copySurface(observation)
    return
  }
  const previous = memory.agent
  for (const name of observation.denyable) previous.denyable.add(name)
  for (const name of observation.scopeOnly) {
    // A name that later became denyable is not scope-only any more.
    if (!previous.denyable.has(name)) previous.scopeOnly.add(name)
  }
  for (const name of observation.global) previous.global.add(name)
  previous.complete = previous.complete || observation.complete
}

/**
 * Merge one DECLARED (preset standing scope) role observation. Never mutates
 * the agent observation; an incomplete observation is recorded as-is so the
 * role stays explicitly unobservable instead of silently missing.
 *
 * @param {object|undefined|null} tools
 * @param {{role: string, presetId: string, observation: ReturnType<typeof observePresetDenyableSurface>}} entry
 */
export function recordDeclaredDenyableSurface(tools, entry) {
  recordRole(writableMemory(tools), entry)
}

function recordRole(memory, entry) {
  const role = entry?.role
  const presetId = entry?.presetId
  if (typeof role !== 'string' || role.length === 0) return
  if (typeof presetId !== 'string' || presetId.length === 0) return
  memory.declared.set(role, {
    presetId,
    surface: copySurface(entry.observation),
  })
}

/**
 * Resolve the ROW's configured preset standing scopes through the public
 * `agentPresets.acquireScope(id)` seam and record one DECLARED observation per
 * role. This is the whole fresh-process completion step; the host passes its
 * lazy service accessor in, so no registry work happens at row activation.
 *
 * Roles are attempted SEPARATELY — leader mounts `rootPresetId`, members mount
 * `memberPresetId` (each absent → `defaultId`). A failed arm is recorded as an
 * INCOMPLETE role observation, never as a global-only "complete" surface and
 * never as a union of the other roles: the authoring check then keeps refusing
 * that role's names (`TOOL_DENY_SURFACE_UNAVAILABLE`).
 *
 * @param {object|undefined|null} tools the live tools service.
 * @param {object} options
 * @param {(id: string) => Promise<{readonly key?: unknown}|null|undefined>} [options.acquireScope]
 *   the public preset-registry seam. Absent → nothing is recorded.
 * @param {string} [options.defaultId] the service's deployment default preset.
 * @param {string} [options.rootPresetId] the row's explicit leader preset.
 * @param {string} [options.memberPresetId] the row's explicit member preset.
 * @returns {ReturnType<typeof observedDenyableSurface>}
 */
export async function observeDeclaredDenyableSurfaces(tools, options) {
  const acquireScope = options?.acquireScope
  const registries = options?.ctx != null && typeof tools?.include === 'function'
  if (typeof acquireScope !== 'function') return registries ? null : observedDenyableSurface(tools)
  const defaultPresetId =
    typeof options.defaultId === 'string' && options.defaultId.length > 0 ? options.defaultId : undefined
  const presetIdOf = (explicit) =>
    typeof explicit === 'string' && explicit.length > 0 ? explicit : defaultPresetId
  const roles = [
    { role: 'leader', presetId: presetIdOf(options.rootPresetId) },
    { role: 'member', presetId: presetIdOf(options.memberPresetId) },
  ]
  const entries = builtinToolDenyEntries(options.blueprint)
  // Per-request memory prevents concurrent creations and a previously bound
  // agent's union from supplying a positive answer for the wrong role.
  const memory = registries ? emptyMemory() : writableMemory(tools)
  const asyncDispose = Symbol.asyncDispose
  for (const { role, presetId } of roles) {
    if (presetId === undefined) continue
    let lease
    try {
      lease = await acquireScope(presetId)
    } catch {
      lease = undefined
    }
    if (lease === null || lease === undefined || typeof lease !== 'object') {
      // FAIL CLOSED: the role stays explicitly unobservable.
      recordRole(memory, {
        role,
        presetId,
        observation: { denyable: new Set(), scopeOnly: new Set(), global: new Set(), complete: false },
      })
      continue
    }
    try {
      recordRole(memory, {
        role,
        presetId,
        observation: await addInheritedOffers(
          options.ctx, lease.key, observePresetDenyableSurface(tools, lease.key),
          entries.filter(entry => entry.role === role).map(entry => entry.name),
        ),
      })
    } finally {
      // Best-effort release of the registry revision lease. A disposal failure
      // never rescues (or poisons) the observation above.
      if (asyncDispose !== undefined) {
        try {
          const dispose = lease[asyncDispose]
          if (typeof dispose === 'function') await dispose.call(lease)
        } catch {
          // lease release only
        }
      }
    }
  }
  return surfaceOf(memory)
}

/**
 * The remembered surface, or `null` when this service has never been observed.
 *
 * Precedence: an AGENT observation wins byte-for-byte (it is the pre-round-169
 * answer). Only an empty agent memory falls back to the per-role DECLARED
 * observations, which are returned both as a role map and as a union view (the
 * union is only a display aggregate — the authoring check classifies each
 * template against its OWN role's surface).
 *
 * @param {object|undefined|null} tools
 * @returns {{denyable: ReadonlySet<string>, scopeOnly: ReadonlySet<string>, global: ReadonlySet<string>, complete: boolean, source?: 'declared', roles?: Readonly<Record<string, {denyable: ReadonlySet<string>, scopeOnly: ReadonlySet<string>, global: ReadonlySet<string>, complete: boolean, source: 'declared', presetId: string}>}|null}
 */
export function observedDenyableSurface(tools) {
  return surfaceOf(readableMemory(tools))
}

function surfaceOf(memory) {
  if (memory === undefined) return null
  if (memory.agent !== null) return copySurface(memory.agent)
  if (memory.declared.size === 0) return null
  /** @type {Record<string, object>} */
  const roles = {}
  const denyable = new Set()
  const scopeOnly = new Set()
  const global = new Set()
  let complete = true
  for (const [role, record] of memory.declared) {
    const surface = copySurface(record.surface)
    roles[role] = { ...surface, source: 'declared', presetId: record.presetId }
    for (const name of surface.denyable) denyable.add(name)
    for (const name of surface.scopeOnly) scopeOnly.add(name)
    for (const name of surface.global) global.add(name)
    complete = complete && surface.complete
  }
  return { denyable, scopeOnly, global, complete, source: 'declared', roles }
}
