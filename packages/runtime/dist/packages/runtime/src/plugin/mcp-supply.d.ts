import type { TeamPluginConfig, TeamPluginMcpServer } from './types.js';
/** Load only for an admitted server. Do not expose file names or contents in mount failures. */
export declare function mcpRequestHeaders(server: TeamPluginMcpServer): Promise<Record<string, string>>;
/**
 * 唯一 canonical 读取路径（C1/C7）。语义：
 *  - `mcpServers` present（!== undefined）→ 原样返回（调用方已验证）；
 *  - 否则 `mcpServer` 非 null/undefined → `[mcpServer]`；
 *  - 否则 → `[]`。
 * 返回新数组（防御性拷贝），元素引用保持 config 原对象。
 */
export declare function configuredMcpServers(config: Pick<TeamPluginConfig, 'mcpServer' | 'mcpServers'>): readonly TeamPluginMcpServer[];
/**
 * fail-closed 校验（纯函数：返回 detail 或 null，不抛错）。
 * 调用方（host.ts）用 detail 走自己的 fail()，保持
 * `TeamPluginError(TEAM_PLUGIN_CONFIG_INVALID, 'dsh-agent-team row config: <detail>')`
 * 单一错误封套。检查顺序（首个命中即返回）：
 *  1. mcpServers present 且非 array
 *     → 'mcpServers must be an array of { name, port: number|null }'
 *  2. 任一 entry 非 object / name 非非空 string / port 非 number|null
 *     → 'mcpServers must be an array of { name: non-empty string, port: number|null }'
 *  3. 重名
 *     → "duplicate mcpServers name '<name>'"
 *  4. mcpServers present 且 mcpServer 非 null
 *     → 'ambiguous MCP configuration: both mcpServers and a non-null mcpServer are present'
 *  5. mcpServers absent：保持现有 legacy 单值检查原文（字节级保留现有 message）
 *     → 'mcpServer must be { name, port: number|null } or null'
 *     （legacy 路径语义与现状完全一致，包括现状未拒空 name 的行为 — C7）
 */
export declare function mcpSupplyValidationIssue(config: Pick<TeamPluginConfig, 'mcpServer' | 'mcpServers'>): string | null;
//# sourceMappingURL=mcp-supply.d.ts.map