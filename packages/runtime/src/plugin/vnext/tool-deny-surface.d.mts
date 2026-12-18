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

/** One role's DECLARED (preset standing scope) surface, tagged with provenance. */
export interface DeclaredDenyableSurface extends ObservedDenyableSurface {
  readonly source: 'declared'
  readonly presetId: string
}

export interface ObservedDenyableSurfaceView extends ObservedDenyableSurface {
  readonly source?: 'declared'
  readonly roles?: Readonly<Record<string, DeclaredDenyableSurface>>
}

export declare function observeAgentDenyableSurface(
  tools: object | undefined | null,
  agentScope: unknown,
): ObservedDenyableSurface

export declare function observeAgentOffers(
  ctx: object,
  agent: unknown,
  names: readonly string[],
): Promise<ObservedDenyableSurface>

export declare function observePresetDenyableSurface(
  tools: object | undefined | null,
  presetScope: unknown,
): ObservedDenyableSurface

export declare function recordDenyableSurface(
  tools: object | undefined | null,
  observation: ObservedDenyableSurface,
): void

export declare function recordDeclaredDenyableSurface(
  tools: object | undefined | null,
  entry: { role: string, presetId: string, observation: ObservedDenyableSurface },
): void

export declare function observeDeclaredDenyableSurfaces(
  tools: object | undefined | null,
  options: {
    ctx?: object
    blueprint?: object
    acquireScope?: (id: string) => Promise<{ readonly key?: unknown } | null | undefined>
    defaultId?: string
    rootPresetId?: string
    memberPresetId?: string
  },
): Promise<ObservedDenyableSurfaceView | null>

export declare function observedDenyableSurface(
  tools: object | undefined | null,
): ObservedDenyableSurfaceView | null
