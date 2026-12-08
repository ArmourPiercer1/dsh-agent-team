/**
 * tool-surface.d.mts — the declaration half of `tool-surface.mjs`.
 *
 * The implementation is plain `.mjs`; the TypeScript product glue (mount.ts)
 * reaches it through this file so `tsc` sees the exported entry point without a
 * repo-wide `allowJs` change (same shape as `admission-port.d.mts` beside it).
 */

/**
 * The `serverName` of a public MCP tool name (`mcp__<serverName>__<rawName>`,
 * upstream `@deepseek-ai/dsh-mcp-client`), or `null` for a non-MCP / malformed
 * name.
 */
export declare function mcpServerNameOfToolName(name: unknown): string | null

/**
 * Whether `name` is a public MCP tool name
 * (`mcp__<serverName>__<rawName>`).
 */
export declare function isMcpPublicToolName(name: unknown): boolean

/**
 * The MCP resource companion tool names registered by
 * `@deepseek-ai/dsh-mcp-resources` when a scope gets its first MCP provider.
 */
export declare const MCP_RESOURCE_COMPANION_TOOL_NAMES: readonly string[]

/**
 * Whether `name` belongs to the MCP lane's asynchronously registered surface
 * (public `mcp__*` names plus the resource companion trio).
 */
export declare function isMcpAsyncSurfaceName(name: unknown): boolean

/**
 * The names of the tools the model currently sees in `scope`, or `null` when the
 * service exposes neither public surface reader.
 */
export declare function toolSurfaceNames(tools: object | undefined | null, scope: unknown): readonly string[] | null
