/**
 * r173-remote-plugin-activation-codes.test.ts — issue #839 regression:
 * the remote invariant-4b closed backing vocabulary omitted plugin- and
 * activation-namespace codes, so a typed refusal from those lanes reached
 * the caller as `internal-error` / "internal error in remote handler"
 * (the operator saw a crash where the product had a reason).
 *
 * What this file pins, driving the REAL dispatcher over throwing fake ports:
 *
 *  1. An `ACTIVATION_*` refusal crosses the boundary with its code, message
 *     and lossless source details (under `error.details.cause.details`) —
 *     not `internal-error`.
 *  2. A `TEAM_PLUGIN_ERROR_CODES` VALUE whose KEY carries the TEAM_PLUGIN_
 *     prefix (`TEAM_BLUEPRINT_FILE_UNREADABLE`, thrown by the saved-source
 *     authority behind `catalog.list`/`catalog.get`) does the same. This is
 *     the value/key split that let the round-172 partial join miss it.
 *  3. ROUND 182 (#839 follow-up): the Blueprint authority's VERSION refusals
 *     (`BLUEPRINT_MIGRATION_REQUIRED` / `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`,
 *     domain constants in `BLUEPRINT_VERSION_REFUSAL_CODES`, not plugin codes)
 *     reach the caller as themselves. Before this, `catalog.get` on a retired
 *     blueprint answered `internal-error` with no details — the operator was
 *     told a host bug had happened where the product had a precise sentence.
 *  4. The NEGATIVE control still holds: a real code the design deliberately
 *     keeps OFF the wire (`MESSAGING_INTERNAL`, the internal-invariant
 *     violation) still degrades to `internal-error` with a generic message
 *     and no leak of the source message (invariant 5).
 *
 * The DRIFT MACHINE CHECK over the source vocabularies lives beside the
 * existing remote-boundary machine check in
 * `packages/runtime/test/r173-remote-plugin-activation-codes-drift.test.ts`:
 * this package's `rootDir` is `packages/remote`, so importing runtime SOURCE
 * here would turn `pnpm typecheck` red with a pre-existing-class TS6059 (the
 * remote tsc surface is otherwise clean; the runtime package's rootDir is the
 * repo root precisely so those cross-package imports typecheck).
 *
 * Test pattern of this repo (the plain-node shim's `it` is synchronous):
 * every async scenario runs at MODULE level (top-level await) and captures
 * its result; the `it` bodies are pure synchronous assertions.
 */

import { describe, expect, it } from 'vitest'

import {
  expectError,
  makeDispatcher,
  p8t3Wire,
  P8T3_REQUEST_TOKEN,
  P8T3_TEAM_SESSION_ID,
} from './p8t3-helpers.js'

/**
 * Real closed codes, held as literals for the same reason p8t3-admission
 * holds `COMPATIBILITY_NEW_WORK_BLOCKED` as one: importing runtime SOURCE
 * from this package breaks its `rootDir`. The drift test beside the runtime
 * machine check enumerates the same values FROM the source constants.
 */
const ACTIVATION_TEMPLATE_NOT_FOUND = 'ACTIVATION_TEMPLATE_NOT_FOUND'
const PLUGIN_FILE_UNREADABLE = 'TEAM_BLUEPRINT_FILE_UNREADABLE'
const PLUGIN_NOT_FOUND = 'TEAM_BLUEPRINT_NOT_FOUND'
const PLUGIN_SOURCE_INVALID = 'TEAM_BLUEPRINT_SOURCE_INVALID'
const PLUGIN_MIGRATION_REQUIRED = 'BLUEPRINT_MIGRATION_REQUIRED'
const MESSAGING_INTERNAL = 'MESSAGING_INTERNAL'

// Module level (top-level await): drive the real dispatcher over throwing
// fake ports and capture every scenario result.
const RT = await (async () => {
  const activationDispatcher = makeDispatcher({
    admission: {
      performAction() {
        throw Object.assign(
          new Error('template not found: tpl-r173'),
          {
            code: ACTIVATION_TEMPLATE_NOT_FOUND,
            details: { templateId: 'tpl-r173', reason: 'template-not-found' },
          },
        )
      },
    },
  })
  const activationResponse = await activationDispatcher.dispatch(
    'member.create',
    p8t3Wire({
      teamSessionId: P8T3_TEAM_SESSION_ID,
      caller: { kind: 'human', humanId: 'h-1' },
      requestToken: P8T3_REQUEST_TOKEN,
    }),
  )

  const pluginDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw Object.assign(
          new Error("saved source 'bp-r173@1' vanished between scan and read"),
          { code: PLUGIN_FILE_UNREADABLE },
        )
      },
    },
  })
  const pluginResponse = await pluginDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-r173', blueprintRevision: 1 }),
  )

  const internalDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw Object.assign(
          new Error('messaging ledger write failed: /home/operator/.dsh/secret-ledger'),
          { code: MESSAGING_INTERNAL },
        )
      },
    },
  })
  const internalResponse = await internalDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-r173' }),
  )

  // Issue #839 follow-up: the two codes that split the old shared
  // `MALFORMED_DTO` must cross the boundary as themselves too.
  const notFoundDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw Object.assign(new Error('blueprint not found in catalog: bp-absent'), {
          code: PLUGIN_NOT_FOUND,
          details: { blueprintId: 'bp-absent', reason: 'blueprint-not-found' },
        })
      },
    },
  })
  const notFoundResponse = await notFoundDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-absent' }),
  )

  const sourceInvalidDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw Object.assign(
          new Error("blueprint is missing required field 'leader' at $.leader (source: broken.yaml)"),
          {
            code: PLUGIN_SOURCE_INVALID,
            details: { domainCode: 'MALFORMED_DTO', path: '$.leader', sourceName: 'broken.yaml' },
          },
        )
      },
    },
  })
  const sourceInvalidResponse = await sourceInvalidDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-broken', blueprintRevision: 1 }),
  )

  // Round 182 (#839 follow-up): a retired-version refusal — a DOMAIN code the
  // backing set never carried.
  const migrationDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw Object.assign(
          new Error(
            'Blueprint bp-retired@1 is a schema v1 document; this build runs [3]. ' +
              'It is listed in the catalog with migrationState=migration-required',
          ),
          {
            code: PLUGIN_MIGRATION_REQUIRED,
            details: {
              blueprintId: 'bp-retired',
              revision: '1',
              schemaVersion: 1,
              migrationState: 'migration-required',
              origin: 'saved',
              supportedVersions: [3],
            },
          },
        )
      },
    },
  })
  const migrationResponse = await migrationDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-retired', blueprintRevision: 1 }),
  )

  // ROUND 183 (found by the .41 trial, six worlds, probes F/F2): the plugin's
  // OWN carrier spells the bag `detail` (singular). A throw shaped exactly like
  // `TeamPluginError` (hand-rolled here because importing runtime SOURCE breaks
  // this package's `rootDir`, see the header) must still reach `cause.details`;
  // before this, the whole machine-readable half of every plugin refusal was
  // dropped while the code and message crossed fine.
  class PluginCarrierShape extends Error {
    readonly code: string
    readonly detail: Readonly<Record<string, unknown>>

    constructor(code: string, message: string, detail: Readonly<Record<string, unknown>>) {
      super(message)
      this.name = 'TeamPluginError'
      this.code = code
      this.detail = detail
    }
  }
  const pluginDetailDispatcher = makeDispatcher({
    catalog: {
      list() {
        return []
      },
      get() {
        throw new PluginCarrierShape(
          PLUGIN_SOURCE_INVALID,
          "blueprint is missing required field 'leader' at $.leader (source: broken.yaml)",
          { domainCode: 'MALFORMED_DTO', path: '$.leader', sourceName: 'broken.yaml' },
        )
      },
    },
  })
  const pluginDetailResponse = await pluginDetailDispatcher.dispatch(
    'catalog.get',
    p8t3Wire({ blueprintId: 'bp-broken', blueprintRevision: 1 }),
  )

  return {
    activationResponse,
    pluginResponse,
    internalResponse,
    notFoundResponse,
    sourceInvalidResponse,
    migrationResponse,
    pluginDetailResponse,
  }
})()

describe('r173 — plugin/activation codes cross the remote boundary as themselves (#839)', () => {
  it('passes an ACTIVATION_* refusal through with code, message and source details', () => {
    const error = expectError(RT.activationResponse).error
    expect(error.code).toBe(ACTIVATION_TEMPLATE_NOT_FOUND)
    expect(error.message).toBe('template not found: tpl-r173')
    expect(error.details.reason).toBe('domain-error')
    const cause = error.details.cause
    expect(cause?.code).toBe(ACTIVATION_TEMPLATE_NOT_FOUND)
    expect(cause?.message).toBe('template not found: tpl-r173')
    const causeDetails = cause?.details
    expect(typeof causeDetails === 'object' && causeDetails !== null).toBe(true)
    expect((causeDetails as Record<string, unknown>)['templateId']).toBe('tpl-r173')
  })

  it('passes a plugin-namespace refusal through with code and message', () => {
    const error = expectError(RT.pluginResponse).error
    expect(error.code).toBe(PLUGIN_FILE_UNREADABLE)
    expect(error.message).toBe("saved source 'bp-r173@1' vanished between scan and read")
    expect(error.details.reason).toBe('domain-error')
    expect(error.details.cause?.code).toBe(PLUGIN_FILE_UNREADABLE)
  })

  it('passes a BLUEPRINT_VERSION_REFUSAL code through as itself (round 182)', () => {
    const error = expectError(RT.migrationResponse).error
    expect(error.code).toBe(PLUGIN_MIGRATION_REQUIRED)
    expect(error.message).toContain('migrationState=migration-required')
    expect(error.details.reason).toBe('domain-error')
    expect(error.details.cause?.code).toBe(PLUGIN_MIGRATION_REQUIRED)
    const causeDetails = error.details.cause?.details as Record<string, unknown> | undefined
    // The machine details the operator needs to act: which identity, which
    // version, which versions this build runs.
    expect(causeDetails?.['blueprintId']).toBe('bp-retired')
    expect(causeDetails?.['schemaVersion']).toBe(1)
    expect(causeDetails?.['migrationState']).toBe('migration-required')
  })

  it('still degrades an intentionally off-wire code to internal-error without leaking it', () => {
    const error = expectError(RT.internalResponse).error
    expect(error.code).toBe('internal-error')
    expect(error.message).toBe('internal error in remote handler')
    expect(JSON.stringify(error).includes(MESSAGING_INTERNAL)).toBe(false)
    expect(JSON.stringify(error).includes('secret-ledger')).toBe(false)
  })

  it('passes TEAM_BLUEPRINT_NOT_FOUND through as itself (issue #839: absent identity)', () => {
    const error = expectError(RT.notFoundResponse).error
    expect(error.code).toBe(PLUGIN_NOT_FOUND)
    expect(error.message).toBe('blueprint not found in catalog: bp-absent')
    expect(error.details.reason).toBe('domain-error')
    expect(error.details.cause?.code).toBe(PLUGIN_NOT_FOUND)
    const causeDetails = error.details.cause?.details
    expect((causeDetails as Record<string, unknown> | undefined)?.['reason']).toBe(
      'blueprint-not-found',
    )
  })

  it('passes TEAM_BLUEPRINT_SOURCE_INVALID through with the preserved domain diagnostics', () => {
    const error = expectError(RT.sourceInvalidResponse).error
    expect(error.code).toBe(PLUGIN_SOURCE_INVALID)
    expect(error.details.reason).toBe('domain-error')
    expect(error.details.cause?.code).toBe(PLUGIN_SOURCE_INVALID)
    const causeDetails = error.details.cause?.details as Record<string, unknown> | undefined
    // No diagnostic loss across the translation: the domain code and the
    // parser's own detail key survive on the wire.
    expect(causeDetails?.['domainCode']).toBe('MALFORMED_DTO')
    expect(causeDetails?.['sourceName']).toBe('broken.yaml')
    expect(causeDetails?.['path']).toBe('$.leader')
  })

  it('reads the plugin carrier spelling `detail` as the wire `cause.details` (round 183)', () => {
    // The trial found the bug, not this unit test: six worlds each got the
    // right code and sentence with an EMPTY details bag, because the plugin
    // names it `detail` and the dispatcher read only `details`.
    const error = expectError(RT.pluginDetailResponse).error
    expect(error.code).toBe(PLUGIN_SOURCE_INVALID)
    expect(error.details.reason).toBe('domain-error')
    const causeDetails = error.details.cause?.details as Record<string, unknown> | undefined
    expect(causeDetails?.['domainCode']).toBe('MALFORMED_DTO')
    expect(causeDetails?.['sourceName']).toBe('broken.yaml')
    expect(causeDetails?.['path']).toBe('$.leader')
  })
})
