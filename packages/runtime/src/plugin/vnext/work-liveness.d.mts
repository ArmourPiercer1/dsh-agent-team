/**
 * work-liveness.d.mts — the tsc type surface of `work-liveness.mjs` (the
 * same `.mjs` + adjacent `.d.mts` pattern as `tool-surface.mjs`).
 *
 * issue #871: the read-only live peek at a work unit's child session log (the
 * `team_collect` liveness fields). @module work-liveness
 */

import type { WorkLivenessSnapshot } from '../../admission/types.js'

/** Derive one snapshot from an event list (pure; exported for tests). */
export declare function deriveWorkLiveness(
  events: readonly { readonly type?: unknown; readonly seq?: unknown; readonly time?: unknown; readonly data?: unknown }[] | undefined,
): WorkLivenessSnapshot | undefined

/** Build the live-handle peek over one row's resident agent map. */
export declare function createWorkLivenessReader(deps: {
  readonly liveAgents: Map<string, unknown>
}): {
  inspect(args: {
    readonly rootSessionId: string
    readonly instanceId?: string
    readonly childSessionId?: string
    readonly admittedAt?: string
  }): WorkLivenessSnapshot | undefined
}
