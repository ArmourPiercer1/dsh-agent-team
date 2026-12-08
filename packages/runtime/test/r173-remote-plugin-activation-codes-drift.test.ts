/**
 * r173-remote-plugin-activation-codes-drift.test.ts — issue #839, the
 * DRIFT MACHINE CHECK (same precedent as `remote-control-abandoned-code.test.ts`:
 * import the ONE production closed set, never a copy).
 *
 * The remote boundary's invariant-4b gate admits a thrown error only when its
 * string `code` is a member of `REMOTE_BACKING_ERROR_CODE_SET`. A source
 * vocabulary that grows without the set growing with it silently turns every
 * new typed refusal into `internal-error` — which is exactly how #839 shipped:
 * the round-172 join enumerated the `TEAM_PLUGIN_`-prefixed VALUES by hand and
 * missed the values whose KEY carries the prefix but whose VALUE does not
 * (`TEAM_BLUEPRINT_*`, `TOOL_DENY_*`, `TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE`).
 *
 * So this file enumerates the SOURCE constants, not a transcript of them:
 * every `ACTIVATION_ERROR_CODES` value and every `TEAM_PLUGIN_ERROR_CODES`
 * value must be a member, with ONE documented exception —
 * `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH`, which dispatch.ts's own `mutations`
 * note marks "deliberately NOT a wire code": the governance service boundary
 * maps it to `POLICY_STATE_SNAPSHOT_MISMATCH`, so admitting the raw authority
 * code would put two wire codes on one condition. That exception is asserted
 * ABSENT so a future edit cannot silently admit it either.
 *
 * ROUND 182 (issue #839 follow-up) added a THIRD source vocabulary to the
 * enumeration. The Blueprint authority's version refusals are
 * `BLUEPRINT_VERSION_REFUSAL_CODES` — DOMAIN constants living in
 * `packages/domain/blueprint/src/schema.ts`, deliberately not members of
 * `TEAM_PLUGIN_ERROR_CODES`. Two rounds of hand joins therefore never looked at
 * them, and `catalog.get` on a retired blueprint answered `internal-error` with
 * no details. Enumerating the domain constant is the fix at the level of the
 * machine check, not at the level of one more hand-written line.
 *
 * This file lives in the runtime package because its `rootDir` is the repo
 * root (the remote package's is `packages/remote`, so the same cross-package
 * SOURCE import there would redden `pnpm typecheck` with a TS6059). The
 * boundary-behavior half of #839 lives in
 * `packages/remote/test/r173-remote-plugin-activation-codes.test.ts`.
 */

import { describe, expect, it } from 'vitest'

import { ACTIVATION_ERROR_CODES } from '../activation/errors.js'
import { BLUEPRINT_VERSION_REFUSAL_CODE_VALUES } from '../../domain/blueprint/src/schema.js'
import { TEAM_PLUGIN_ERROR_CODES } from '../src/plugin/types.js'
// The single shared closed-set definition, imported from its source exactly as
// the production dispatcher does.
import { REMOTE_BACKING_ERROR_CODE_SET } from '../../remote/src/handlers/dispatch.js'

/**
 * The ONE plugin-vocabulary code the design keeps OFF the wire, on the
 * authority of dispatch.ts's `mutations` note (the raw authority code is
 * mapped to `POLICY_STATE_SNAPSHOT_MISMATCH` at the governance boundary).
 */
const NON_WIRE_PLUGIN_CODES: readonly string[] = [
  TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_SNAPSHOT_MISMATCH,
]

describe('r173 — remote invariant-4b vocabulary admits the activation/plugin source sets (#839)', () => {
  it('admits every source ACTIVATION_ERROR_CODES value', () => {
    const missing = Object.values(ACTIVATION_ERROR_CODES).filter(
      (code) => !REMOTE_BACKING_ERROR_CODE_SET.has(code),
    )
    expect(missing).toEqual([])
  })

  it('admits every source TEAM_PLUGIN_ERROR_CODES value except the documented non-wire code', () => {
    const missing = Object.values(TEAM_PLUGIN_ERROR_CODES).filter(
      (code) => !REMOTE_BACKING_ERROR_CODE_SET.has(code) && !NON_WIRE_PLUGIN_CODES.includes(code),
    )
    expect(missing).toEqual([])
  })

  it('admits every source BLUEPRINT_VERSION_REFUSAL_CODES value (round 182)', () => {
    // The authority throws these from `resolveExact`/`resolve` for a document it
    // can name but will not run. They are not plugin codes, so neither the
    // TEAM_PLUGIN enumeration above nor the round-173 hand join could have
    // noticed them missing: a retired blueprint used to reach the wire as
    // `internal-error` — the one answer that tells the operator nothing.
    const missing = [...BLUEPRINT_VERSION_REFUSAL_CODE_VALUES].filter(
      (code) => !REMOTE_BACKING_ERROR_CODE_SET.has(code),
    )
    expect(missing).toEqual([])
  })

  it('names both version refusals individually, so a re-keying cannot reopen the hole', () => {
    expect(REMOTE_BACKING_ERROR_CODE_SET.has('BLUEPRINT_MIGRATION_REQUIRED')).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has('BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED')).toBe(true)
  })

  it('keeps the documented non-wire plugin code OFF the wire vocabulary', () => {
    for (const code of NON_WIRE_PLUGIN_CODES) {
      expect(REMOTE_BACKING_ERROR_CODE_SET.has(code)).toBe(false)
    }
  })

  it('admits the value/key split members that the round-172 hand join missed', () => {
    // Named individually so a future re-keying of the plugin constant cannot
    // quietly re-open the exact hole: the KEY prefix is TEAM_PLUGIN_, the VALUE
    // is not, and the boundary matches by VALUE.
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_DIR_UNREADABLE)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_FILE_UNREADABLE)).toBe(true)
    // Issue #839 follow-up: the two codes that split the old shared
    // `MALFORMED_DTO` — an absent identity vs a found-but-unparseable source.
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_NOT_FOUND)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_SOURCE_INVALID)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_REVISION_DUPLICATE)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_REVISION_FROZEN)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_TOOL_DENY_UNKNOWN_NAME)).toBe(true)
    expect(REMOTE_BACKING_ERROR_CODE_SET.has(TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_TOOL_DENY_SURFACE_UNAVAILABLE)).toBe(true)
  })
})
