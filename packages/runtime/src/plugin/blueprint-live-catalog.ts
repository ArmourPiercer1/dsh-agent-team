/**
 * Live BlueprintCatalog facade (issue #2 blueprint-loading parallel
 * repair, plan BP5 preparation / BP4 §8 "live facade").
 *
 * The domain's `BlueprintCatalog` interface (packages/domain/blueprint
 * catalog.ts) describes a STATIC, build-once index. Production needs the
 * SAME surface over the LIVE authority state: the union of frozen
 * registry rows, the rescan-per-request saved sources, and the bootstrap
 * anchor. This facade implements the interface by delegating EVERY method
 * call to the authority (no install-lifetime directory snapshot — the
 * static catalog's construction-time freeze is precisely the defect the
 * repair removes):
 *
 *   - `blueprintIds` / `hasBlueprint` / `listRevisions` → the CURRENT
 *     identity union (identity-level only — plan §7.4: one logically
 *     broken saved Blueprint is still listed and only fails when
 *     RESOLVED);
 *   - `resolve` / `resolveLatest` / `snapshotOf` → the authority's
 *     resolve (registry precedence, then the current mutable source,
 *     strong-parsed on demand).
 *
 * Semantics stay pinned to the static catalog: the same not-found wording
 * (issue #839: translated one layer up into `TEAM_BLUEPRINT_NOT_FOUND`, the
 * plugin vocabulary, because the DOMAIN's `MALFORMED_DTO` `blueprint-not-found`
 * is the frozen wording shared by domain catalog surfaces and the domain has no
 * access to plugin codes), the same revision order
 * (`compareBlueprintRevisions` — exported from the domain for exactly this
 * sharing), the same `snapshotOf` derivation (`toBlueprintSnapshotRef`).
 *
 * Read-only: the facade exposes NO write surface (freezing goes through
 * the authority's `freezeSnapshot`, owned by the BP6 barrier).
 *
 * @module @dsh-agent-team/runtime/src/plugin/blueprint-live-catalog
 */

import {
  blueprintNotFound,
  compareBlueprintRevisions,
  toBlueprintSnapshotRef,
} from '../../../domain/blueprint/src/index.js'
import type { BlueprintCatalog } from '../../../domain/blueprint/src/index.js'
import { parseBlueprintId, TeamContractError } from '../../../contracts/src/index.js'

import type { BlueprintAuthority } from './blueprint-authority.js'
import { TeamPluginError } from './types.js'

/**
 * Translate the DOMAIN catalog's frozen not-found failure into the plugin
 * vocabulary (issue #839).
 *
 * `blueprintNotFound()` throws `MALFORMED_DTO` with
 * `reason: 'blueprint-not-found'` — the documented, frozen wording EVERY
 * domain catalog surface shares (plan BP4). That is correct one layer down:
 * the domain has no access to plugin-level `TEAM_*` codes. This facade is the
 * runtime layer that does, so a well-formed request naming an absent identity
 * must leave it as `TEAM_BLUEPRINT_NOT_FOUND` instead of telling the operator
 * their request was malformed. The domain's message text is carried through
 * unchanged, and any other failure (an `INVALID_BLUEPRINT_ID` grammar
 * refusal, a programming error) passes through untouched.
 */
function translateCatalogFailure(error: unknown): unknown {
  if (
    error instanceof TeamContractError &&
    error.code === 'MALFORMED_DTO' &&
    (error.details as { readonly reason?: unknown } | undefined)?.reason === 'blueprint-not-found'
  ) {
    return new TeamPluginError('TEAM_BLUEPRINT_NOT_FOUND', error.message, {
      ...(error.details ?? {}),
    })
  }
  return error
}

/**
 * Build the live `BlueprintCatalog` over one authority. Every access
 * observes the current state (fresh scan).
 */
export function createLiveBlueprintCatalog(authority: BlueprintAuthority): BlueprintCatalog {
  const identities = (): readonly import('./blueprint-authority.js').BlueprintIdentity[] =>
    authority.listIdentities()

  const revisionsOf = (blueprintId: string): string[] => {
    const revisions: string[] = []
    for (const identity of identities()) {
      if (identity.blueprintId === blueprintId) revisions.push(identity.revision)
    }
    return revisions
  }

  return {
    get blueprintIds() {
      const ids = new Set<string>()
      for (const identity of identities()) ids.add(identity.blueprintId)
      return Object.freeze([...ids].sort())
    },

    hasBlueprint: (rawId) => {
      const blueprintId = parseBlueprintId(rawId)
      for (const identity of identities()) {
        if (identity.blueprintId === blueprintId) return true
      }
      return false
    },

    listRevisions: (rawId) => {
      try {
        const blueprintId = parseBlueprintId(rawId)
        const revisions = revisionsOf(blueprintId)
        if (revisions.length === 0) blueprintNotFound(blueprintId)
        return Object.freeze(revisions.sort(compareBlueprintRevisions))
      } catch (error) {
        throw translateCatalogFailure(error)
      }
    },

    resolve: (rawId, rawRevision) => authority.resolve(rawId, rawRevision),

    resolveLatest: (rawId) => authority.resolve(rawId),

    snapshotOf: (rawId, rawRevision) => toBlueprintSnapshotRef(authority.resolve(rawId, rawRevision)),
  }
}
