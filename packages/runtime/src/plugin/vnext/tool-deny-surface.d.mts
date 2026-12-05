/**
 * tool-deny-surface.d.mts — the declaration half of `tool-deny-surface.mjs`
 * (the `tool-surface.d.mts` convention).
 */

export interface ObservedDenyableSurface {
  readonly denyable: Set<string>
  readonly scopeOnly: Set<string>
  readonly global: Set<string>
  readonly complete: boolean
}

export declare function observeAgentDenyableSurface(
  tools: object | undefined | null,
  agentScope: unknown,
): ObservedDenyableSurface

export declare function recordDenyableSurface(
  tools: object | undefined | null,
  observation: ObservedDenyableSurface,
): void

export declare function observedDenyableSurface(
  tools: object | undefined | null,
): ObservedDenyableSurface | null
