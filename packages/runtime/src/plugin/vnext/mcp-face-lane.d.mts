/**
 * mcp-face-lane.d.mts — the declaration half of `mcp-face-lane.mjs`.
 *
 * The implementation is plain `.mjs`; the TypeScript product glue
 * (`agent-bindings.mjs`'s tests) and the test suite reach it through this file
 * so `tsc` sees the exported entry point without a repo-wide `allowJs` change
 * (same shape as `tool-surface.d.mts` beside it).
 */

/** The resolved static `capabilities.mcp` cell (the closed-v1 grammar). */
export interface McpCapabilityPolicy {
  readonly kind?: string
  readonly items?: readonly string[]
}

/** The inputs of the one pure face decision. */
export interface McpFaceDenyInput {
  /** The template capability mode (`legacy` has no static MCP policy). */
  readonly mode?: 'legacy' | 'selective' | string
  /** The resolved `capabilities.mcp` cell. */
  readonly policy?: McpCapabilityPolicy | null
  /** The names the model currently sees (the denyable surface). */
  readonly surfaceNames?: Iterable<string> | null
  /** serverNames the glue's OWN mount lane decides (never masked here). */
  readonly governedServers?: Iterable<string> | null
}

/**
 * The MCP tool names the static template policy forbids on `surfaceNames`, in
 * first-seen order.
 */
export declare function computeMcpFaceDenyNames(input: McpFaceDenyInput): string[]

/** Whether two face deny sets hold the same names (order-insensitive). */
export declare function sameMcpFaceDenySet(left: Iterable<string> | null | undefined, right: Iterable<string> | null | undefined): boolean
