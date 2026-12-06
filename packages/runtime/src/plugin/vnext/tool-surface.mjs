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
 * The public MCP tool namespace and its `serverName` contract. Mirrors the
 * upstream `@deepseek-ai/dsh-mcp-client` producer (`publicToolName`): the
 * model-facing name is `mcp__<serverName>__<rawName>`, where `serverName`
 * matches `/^[A-Za-z0-9_-]{1,32}$/`.
 *
 * `serverName` may itself contain `__`, so a public name cannot always be
 * decoded back to one server without the mount's config. The first-delimiter
 * read below is exact for every name whose serverName has no `__` and still a
 * correct positive/negative classification for every upstream-produced name.
 */
const MCP_PUBLIC_PREFIX = 'mcp__'
const MCP_SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

/**
 * The `serverName` of a public MCP tool name, or `null` when `name` is not in
 * the MCP public namespace.
 *
 * @param {unknown} name - the model-visible tool name.
 * @returns {string|null} the server name, or `null` for a non-MCP / malformed
 *   name (a bare `mcp__`, a missing `__` delimiter, an invalid server name, or
 *   a missing raw tool name).
 */
export function mcpServerNameOfToolName(name) {
  if (typeof name !== 'string' || !name.startsWith(MCP_PUBLIC_PREFIX)) return null
  const rest = name.slice(MCP_PUBLIC_PREFIX.length)
  const separator = rest.indexOf('__')
  if (separator <= 0) return null
  const serverName = rest.slice(0, separator)
  if (!MCP_SERVER_NAME_PATTERN.test(serverName)) return null
  // `mcp__<serverName>__` names no tool: the public namespace has a raw name.
  if (separator + 2 >= rest.length) return null
  return serverName
}

/**
 * Whether `name` is a public MCP tool name (`mcp__<serverName>__<rawName>`).
 *
 * Used to keep MCP names out of the NATIVE shadow's surface gate: MCP tools are
 * mounted by an asynchronous handshake and governed by the MCP lane, so their
 * arrival/withdrawal is not a change of the native module shadow's surface.
 *
 * @param {unknown} name - the model-visible tool name.
 * @returns {boolean} `true` for a well-formed public MCP tool name.
 */
export function isMcpPublicToolName(name) {
  return mcpServerNameOfToolName(name) !== null
}

/**
 * The MCP RESOURCE COMPANION TOOL NAMES (`@deepseek-ai/dsh-mcp-resources`).
 *
 * Measured, not assumed: `registerTools` in that package installs this exact
 * trio in a scope the moment the scope gets its FIRST MCP provider
 * (`packages/mcp/mcp-resources/src/index.ts` — `register()` -> `if (first)
 * registerTools(scope)`), which is the SAME async handshake that lands
 * `mcp__<serverName>__<rawName>`. A governed native mount that samples the
 * model-visible surface before and after its own (synchronous) registration
 * therefore sees these three names appear for a reason that has nothing to do
 * with its native modules. Live witness W1 of round 191 (`tests/kits/
 * r191-mcp-face-live/`, `evidence/r191-issues-845-846/live/`) is exactly this:
 * `uncovered=[]`, the add was `list_mcp_resources` & co., and the member realm
 * was invalidated anyway.
 */
export const MCP_RESOURCE_COMPANION_TOOL_NAMES = Object.freeze([
  'list_mcp_resources',
  'list_mcp_resource_templates',
  'read_mcp_resource',
])

/**
 * Whether `name` belongs to the MCP lane's ASYNCHRONOUSLY REGISTERED surface:
 * the public `mcp__<serverName>__<rawName>` names plus the resource companion
 * trio above. These are the only names measured to arrive with the MCP
 * handshake, i.e. the only ones a native-mount surface comparison must ignore
 * (issue #845). Deliberately NOT a general "ignore unknown tools" escape hatch.
 */
export function isMcpAsyncSurfaceName(name) {
  if (isMcpPublicToolName(name)) return true
  return typeof name === 'string' && MCP_RESOURCE_COMPANION_TOOL_NAMES.includes(name)
}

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
