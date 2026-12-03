/**
 * tool-surface.mjs — the ONE way the product reads "the tool names the model
 * currently sees in this scope", across the pinned host generations.
 *
 * WHY THIS EXISTS (round 129, measured on 0.2.3-alpha.3). `tools.schemas(scope)`
 * — the seam rounds 121/122 used for the permission-coverage surface, the
 * MCP-witness surface and the mount-time surface baseline — was REMOVED with the
 * executor split:
 *
 *   rc.2 / rc.5   `tools.schemas(scope[, toolSet])` projects the model-visible
 *                 schemas of the scope.
 *
 *   alpha.3       there is no `schemas()` member. The host's own prompt
 *                 projection reads `tools.getAll(scope)` (the definitions the
 *                 scope currently offers, restrictions and included registries
 *                 applied) and projects them itself; `get()` answers one name.
 *
 * The probe is PUBLIC CAPABILITY DETECTION, not a version check and not a
 * try/catch fallback: a service that answers `schemas()` is asked exactly as
 * before (rc.2/rc.5 semantics byte-identical); a service that does not is asked
 * the question the alpha.3 host itself asks. Every consumer here needs NAMES
 * only, so the projection difference (rc.5 returns projected schemas, alpha.3
 * returns definitions) is invisible by construction.
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/tool-surface
 */

/**
 * The names of the tools the model currently sees in `scope`.
 *
 * @param {object|undefined|null} tools - the live tools service.
 * @param {unknown} scope - the agent / scope key the surface is read for.
 * @returns {readonly string[]|null} the names, or `null` when the service
 *   exposes neither public surface reader (the caller decides whether that is a
 *   refusal or a soft "cannot observe").
 */
export function toolSurfaceNames(tools, scope) {
  if (tools === null || typeof tools !== 'object') return null
  const namesOf = (entries) => {
    if (!Array.isArray(entries)) return null
    const names = []
    for (const entry of entries) {
      const name = typeof entry === 'string' ? entry : entry?.name
      if (typeof name === 'string') names.push(name)
    }
    return names
  }
  if (typeof tools.schemas === 'function') return namesOf(tools.schemas(scope))
  // alpha.3: the same model-visible set, read the way the host's own prompt
  // projection reads it.
  if (typeof tools.getAll === 'function') return namesOf(tools.getAll(scope))
  return null
}
