/**
 * tool-deny-admission.d.mts — the declaration half of `tool-deny-admission.mjs`.
 *
 * The implementation is plain `.mjs` (shared by the runtime and the authoring
 * CLI); the TypeScript glue reaches it through this file so `tsc` sees the
 * entry points without a repo-wide `allowJs` change (the `tool-surface.d.mts`
 * convention).
 */

export declare const TOOL_DENY_REFUSAL_CODES: {
  readonly UNKNOWN_NAME: 'TOOL_DENY_UNKNOWN_NAME'
  readonly SURFACE_UNAVAILABLE: 'TOOL_DENY_SURFACE_UNAVAILABLE'
}

export declare const TOOL_DENY_REASONS: {
  readonly SCOPE_TOOL: 'preset/agent-scope tool: not denyable here'
  readonly NOT_LOADED: 'not loaded in this profile'
}

export interface ToolDenyNameRefusal {
  readonly name: string
  readonly templateId: string
  readonly code: string
  readonly reason: string
  readonly detail: string
}

export interface DenyableToolSurface {
  readonly denyable: ReadonlySet<string>
  readonly scopeOnly: ReadonlySet<string>
  readonly complete: boolean
  /** Round 169: the observation came from a preset standing scope, before any agent bound. */
  readonly source?: 'declared'
  /** Round 169: per-role declared surfaces (leader = root preset, member = member preset). */
  readonly roles?: Readonly<Record<string, DenyableToolSurface>>
}

export interface BuiltinToolDenyAssessment {
  readonly ok: boolean
  readonly code: string | null
  readonly refusals: readonly ToolDenyNameRefusal[]
  readonly detail: string | null
}

export declare function builtinToolDenyEntries(
  blueprint: object,
): readonly { templateId: string, role: 'leader' | 'member', name: string }[]

export declare function classifyToolDenyName(
  name: string,
  surface: DenyableToolSurface | null | undefined,
): { code: string, reason: string, detail: string } | null

export declare function assessBuiltinToolDeny(
  blueprint: object,
  surface: DenyableToolSurface | null | undefined,
): BuiltinToolDenyAssessment

export declare function partitionBuiltinToolDeny(
  denyNames: readonly string[] | undefined,
  surface: DenyableToolSurface | null | undefined,
): { accepted: readonly string[], dropped: readonly ToolDenyNameRefusal[] }
