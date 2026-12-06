/**
 * mcp-face-lane.mjs — make the blueprint's static `capabilities.mcp` cell
 * govern the MCP tools that are already on the agent's MODEL-VISIBLE surface.
 *
 * WHY THIS EXISTS (issue #846, measured on the real host, 2026-12-06).
 * `capabilities.mcp` was only ever applied to the servers the glue mounts
 * ITSELF: `filterMcpServers(configuredMcpServers(config), policy)` decides
 * which of the ROW's configured servers go into `reconcileMcpSet`. Servers
 * that an AgentPreset bundles and mounts on its own (the live trial had
 * `paper_fetch` with 10 tools and `scansci_pdf` with 43 tools) are never in
 * `configuredMcpServers(config)`, so the filter can never see them and a
 * template's `mcp: deny` left them fully callable. Measured consequence: the
 * Officer declared `mcp: deny` and still listed/called both preset servers.
 *
 * THE GOVERNANCE SEAM. The MCP lane has no public "unmount this preset
 * server" seam (the preset owns the mount), but the MODEL-VISIBLE surface is
 * restrictable: `tools.restrict({ deny })` masks inherited tool names per
 * agent scope. So the static policy is enforced on the FACE (the names the
 * model sees and may call), not on the mount. This module owns the ONE pure
 * decision — "which MCP names must be hidden" — so the glue never re-derives
 * the policy semantics:
 *
 *   selective + `mcp deny` (or an undefined / non-allow cell)  -> every
 *     `mcp__*` name on the surface is denied (fail closed);
 *   selective + `mcp allow ['*']`                              -> nothing is
 *     denied (allow-all, the same wildcard `filterMcpServers` honors);
 *   selective + `mcp allow [server, ...]`                       -> every
 *     `mcp__<server>__*` name whose server is NOT named is denied (the
 *     allow-list is exhaustive: a server the template does not name is not
 *     allowed, however it was mounted);
 *   legacy (no `capabilities` in the template)                  -> nothing is
 *     denied (the 0.1.0-rc.1 semantics: no static MCP policy exists).
 *
 * SERVERS THE GLUE ITSELF MOUNTS ARE OUT OF SCOPE (`governedServers`). The
 * per-server durable facet (`mcpViews[name].allowed`) is re-resolved at every
 * request boundary and can legitimately OVERRIDE the static template cell
 * (a human durable allow beats a template deny — the same precedence the mount
 * lane implements). Masking those names here would let the static layer fight
 * the durable truth it is supposed to be a default for. The mount lane already
 * decides whether each of them is on the surface, so this lane skips them and
 * only governs names no lane of ours mounted — exactly the preset-bundled
 * servers of issue #846.
 *
 * HONESTY LIMITS.
 *   - This is a FACE mask, not an unmount: the preset still mounts the
 *     server (its process/handshake may still run). The guarantee is that
 *     the model cannot SEE or CALL the tools.
 *   - Only names the surface reader reports can be denied. A server whose
 *     handshake completes after the last read is denied at the next request
 *     boundary (the glue re-syncs there), never retroactively.
 *   - The durable per-server facet (`PolicyState`) is NOT consulted here; it
 *     governs the glue's own mounts (`mcpViews`). A durable deny for a
 *     preset-bundled server remains out of reach of this lane and is
 *     reported as such rather than silently assumed.
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/mcp-face-lane
 */

import { isMcpPublicToolName, mcpServerNameOfToolName } from './tool-surface.mjs'

/** The allow-all item of the mcp policy cell (mirrors MCP_FACET_WILDCARD). */
const MCP_WILDCARD = '*'

/**
 * The MCP tool names the static template policy forbids on `surfaceNames`.
 *
 * Pure: no I/O, no ambient state. The result is stable and order-preserving
 * (first-seen surface order), so a repeated call over the same inputs is
 * byte-identical and the glue's "has the deny set changed?" check is exact.
 *
 * @param {object} input
 * @param {'legacy'|'selective'} input.mode - the template capability mode
 *   (`staticCapabilitiesOf`).
 * @param {{kind?: string, items?: readonly string[]}|undefined} input.policy -
 *   the resolved `capabilities.mcp` cell.
 * @param {Iterable<string>} input.surfaceNames - the names the model currently
 *   sees (the denyable surface; MCP names are inherited preset/global names).
 * @param {Iterable<string>} [input.governedServers] - serverNames the glue's
 *   OWN mount lane decides (the row's configured servers). Their names are
 *   never returned: the per-server durable facet owns them.
 * @returns {string[]} the MCP public names to deny, in first-seen order.
 */
export function computeMcpFaceDenyNames({ mode, policy, surfaceNames, governedServers }) {
  if (mode !== 'selective') return []
  const governed = governedServers === undefined || governedServers === null
    ? new Set()
    : new Set(governedServers)
  const mcpNames = []
  const seen = new Set()
  for (const name of surfaceNames ?? []) {
    if (typeof name !== 'string' || seen.has(name)) continue
    if (!isMcpPublicToolName(name)) continue
    if (governed.has(mcpServerNameOfToolName(name))) continue
    seen.add(name)
    mcpNames.push(name)
  }
  if (mcpNames.length === 0) return []
  // Fail closed: a selective template with no (or a non-allow) mcp cell has
  // no allow-list, so no server is allowed.
  if (policy === null || typeof policy !== 'object' || policy.kind !== 'allow') {
    return mcpNames
  }
  const items = Array.isArray(policy.items) ? policy.items : []
  if (items.includes(MCP_WILDCARD)) return []
  const allowedServers = new Set(items)
  return mcpNames.filter((name) => {
    const server = mcpServerNameOfToolName(name)
    return server === null || !allowedServers.has(server)
  })
}

/**
 * Whether two MCP face deny sets are the same names (order-insensitive) — the
 * glue's re-apply condition at a request boundary.
 *
 * @param {Iterable<string>} left
 * @param {Iterable<string>} right
 * @returns {boolean}
 */
export function sameMcpFaceDenySet(left, right) {
  const a = new Set(left ?? [])
  const b = new Set(right ?? [])
  if (a.size !== b.size) return false
  for (const name of a) if (!b.has(name)) return false
  return true
}
