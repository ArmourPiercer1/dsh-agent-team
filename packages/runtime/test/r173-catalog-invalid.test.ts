/**
 * r173-catalog-invalid.test.ts — R173 (issue #838): a saved Blueprint whose
 * IDENTITY reads but whose DOCUMENT does not strongly parse must be VISIBLE as
 * broken on `catalog.list`, with the host's own reason, and must never be
 * advertised as `migrationState: 'current'`.
 *
 * THE DEFECT THIS FILE CLOSES. The catalog listing is deliberately an
 * identity-level read (plan §7.4): a logically broken saved source is still
 * listed by identity and fails only when RESOLVED. That split is correct, but
 * the v8 migration projection then carried the inspector's `ok` straight onto
 * the wire as `migrationState: 'current'` — so the list page looked entirely
 * usable and the operator only learned otherwise after clicking in. The R169
 * tag-world evidence (`.artifacts/r169/fleet/evidence/r169-w-g1/`) measured it
 * for `r169-bad-capability`, `r169-bad-extra-field` and
 * `r169-bad-value-resource`: all three listed `current`, all three refused by
 * `catalog.get` with `MALFORMED_DTO` (issue #839 later re-coded that
 * found-but-unparseable refusal as `TEAM_BLUEPRINT_SOURCE_INVALID`).
 *
 * THE R168 PRECEDENT (agentPresets/list). A broken row is not filtered out; it
 * stays in the roster carrying a one-line `broken` diagnostic string, and the
 * client renders it disabled with the reason. This file pins the same shape for
 * catalog revisions: the row stays, an optional `broken` string carries the
 * host's reason (the strong parser's own annotated message), and the state is
 * `unreadable` rather than `current`.
 *
 * WHAT IS ASSERTED, AND WHY EACH LEG EXISTS:
 *   - the broken revision is STILL LISTED (never silently dropped — the user
 *     must be able to see it);
 *   - its `migrationState` is NOT `current`, and its `broken` string names the
 *     host reason (the source file and the parser's diagnosis);
 *   - a healthy sibling revision on the same host still reads `current` with no
 *     `broken` field, so the fix is isolation, not a blanket downgrade;
 *   - `catalog.get` on the broken document still fails closed exactly as before
 *     (the resolve/validation path is untouched);
 *   - the frozen `{ blueprintId, revisions }` half is intact and the marker
 *     rides the contract-v1 envelope too — this is a result-shape additive
 *     field, not a protocol version bump.
 *
 * Runner note: the plain-node vitest shim forbids async `it()` bodies, so the
 * world is built at module load (top-level await) and the `it` bodies assert
 * synchronously (the a4p7-v8 / bp1 pattern).
 *
 * @module @dsh-agent-team/runtime/test/r173-catalog-invalid
 */
import { afterAll, describe, expect, it } from 'vitest'
import { mkdirSync, rmSync, writeFileSync } from 'fs'
import { fileURLToPath } from 'url'

import { createTeamDomain } from '../../storage/repositories/index.js'
import { FileStorageSeam } from '../../testkit/fault-injection/file-seam.mjs'
import {
  NEG_MISSING_LEADER,
  revisionSource,
} from '../../domain/blueprint/testdata/fixtures.js'

import { createBlueprintAuthority } from '../src/plugin/blueprint-authority.js'
import type {
  BlueprintRegistryPort,
  BlueprintRegistryRecordView,
} from '../src/plugin/blueprint-authority.js'
import { createBlueprintSourceIndex } from '../src/plugin/blueprint-source-index.js'
import { createLiveBlueprintCatalog } from '../src/plugin/blueprint-live-catalog.js'
import { createTeamProductionRoot } from '../src/plugin/vnext/root.js'
import type { TeamAgentBindings, TeamPluginConfig } from '../src/plugin/types.js'
import { createAgentBindings as createStubBindings } from './p8s5a-stub-glue.mjs'

// --- scratch world -------------------------------------------------------------

const thisFile = fileURLToPath(import.meta.url)
const sep = thisFile.includes('\\') ? '\\' : '/'
const scratchRoot = thisFile.slice(0, thisFile.lastIndexOf(sep)) + sep + '.tmp-r173-catalog'

// Wipe FIRST: a stale file from an aborted run would silently join the scan.
rmSync(scratchRoot, { recursive: true, force: true })

function makeDir(name: string): string {
  const p = scratchRoot + sep + name
  mkdirSync(p, { recursive: true })
  return p
}
function writeSource(dir: string, name: string, source: string): void {
  writeFileSync(dir + sep + name, source)
}

afterAll(() => {
  rmSync(scratchRoot, { recursive: true, force: true })
})

/** One in-memory registry row store (the structural port; no frozen rows here). */
class MemRegistry implements BlueprintRegistryPort {
  get(_blueprintId: string, _revision: string): BlueprintRegistryRecordView | undefined {
    return undefined
  }

  list(): readonly BlueprintRegistryRecordView[] {
    return []
  }

  async freeze(input: {
    readonly blueprintId: string
    readonly revision: string
    readonly contentHash: string
    readonly source: string
    readonly frozenAt: string
  }): Promise<BlueprintRegistryRecordView> {
    throw new Error(`r173 catalog fixtures never freeze: ${input.blueprintId}@${input.revision}`)
  }
}

// --- fixtures ------------------------------------------------------------------

/** The world anchor: a runnable document the root strong-parses at construction. */
const ANCHOR = revisionSource('r173.anchor', '1', 'R173 anchor lead.')
/** A healthy saved source: identity ok AND strong parse ok. */
const HEALTHY = revisionSource('r173.healthy', '1', 'R173 healthy lead.')
/**
 * The defect fixture: identity-level `ok` (schemaVersion 3, valid id/revision)
 * but semantically broken (the exactly-one leader is missing), so
 * `inspectBlueprintSource` says `ok` while `parseBlueprint` refuses it. This is
 * exactly the shape the R169 tag worlds shipped.
 */
const BROKEN = NEG_MISSING_LEADER.source

const ROOT_SID = 'session-r173-catalog-root'
const NOW = '2026-11-30T00:00:00.000Z'

function catalogConfig(): TeamPluginConfig {
  return {
    bootPhase: 'create',
    rootSessionId: ROOT_SID,
    blueprintSource: ANCHOR,
    generation: 1,
    defaultWorkspace: 'C:/agent-team/work/r173-catalog',
    seedMembers: [],
    staticModel: { provider: 'r173c', model: 'r173c-model-v1' },
    deniedSelection: null,
    mcpServer: null,
    environmentFacts: [],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
  }
}

// --- the production world (real root, real authority, real dispatcher) ---------

const worldDir = makeDir('world')
writeSource(worldDir, 'healthy.yaml', HEALTHY)
writeSource(worldDir, 'broken.yaml', BROKEN)

const authority = createBlueprintAuthority({
  bootstrapSource: ANCHOR,
  sourceIndex: createBlueprintSourceIndex({ blueprintDir: worldDir }),
  registry: new MemRegistry(),
})
const catalog = createLiveBlueprintCatalog(authority)
const seam = new FileStorageSeam(makeDir('world-store'))
const domain = await createTeamDomain(seam)
const config = catalogConfig()
const teamToolsRef: { current: undefined } = { current: undefined }
const stub = createStubBindings({ config, teamToolsRef, domain }) as unknown as TeamAgentBindings
const root = createTeamProductionRoot({
  config,
  domain,
  storageSeam: seam,
  live: stub,
  now: () => NOW,
  teamToolsRef,
  controlServiceRef: { current: undefined },
  legacyInspect: () => {
    throw new Error('R173 catalog guard: the legacy inspect seam is unused here')
  },
  blueprintCatalog: catalog,
  blueprintAuthority: authority,
})
type RemoteResponse = {
  readonly ok?: boolean
  readonly value?: { data?: unknown }
  readonly error?: { code?: string; message?: string }
}
const dispatcher: {
  current: ((endpoint: string, payload: unknown) => Promise<RemoteResponse>) | null
} = { current: null }
root.seams.remoteHandlerRegistration.current()({
  rpc: {
    handle: (_channel: string, handler: unknown) => {
      dispatcher.current = handler as (endpoint: string, payload: unknown) => Promise<RemoteResponse>
      return () => {}
    },
  },
})
const installed = dispatcher.current
if (installed === null) {
  throw new Error('R173 catalog guard: the remote registration never installed a dispatcher')
}
const dispatch: (endpoint: string, payload: unknown) => Promise<RemoteResponse> = installed

async function listBlueprints(version: number): Promise<readonly Record<string, unknown>[]> {
  const response = await dispatch('catalog.list', { version, params: {} })
  const data = response.value?.data as
    | { blueprints?: readonly Record<string, unknown>[] }
    | undefined
  if (!Array.isArray(data?.blueprints)) {
    throw new Error(
      `R173 catalog guard: catalog.list v${String(version)} returned no blueprints payload: ${JSON.stringify(response)}`,
    )
  }
  return data.blueprints
}

const ROWS_V1 = await listBlueprints(1)
const ROWS_V8 = await listBlueprints(8)
const BROKEN_GET = await dispatch('catalog.get', {
  version: 1,
  params: { blueprintId: 'team.min', blueprintRevision: 1 },
})

// --- readers (throw instead of returning undefined: a wire test must say which
//     of row / field / value went missing) ---------------------------------------

type WireState = {
  readonly revision: number
  readonly migrationState: string
  readonly schemaVersion?: number
  readonly broken?: string
}

function rowOf(rows: readonly Record<string, unknown>[], blueprintId: string): Record<string, unknown> {
  const row = rows.find((candidate) => candidate['blueprintId'] === blueprintId)
  if (row === undefined) {
    throw new Error(`R173 catalog guard: '${blueprintId}' is not on the catalog listing at all`)
  }
  return row
}

function onlyState(rows: readonly Record<string, unknown>[], blueprintId: string): WireState {
  const states = rowOf(rows, blueprintId)['revisionStates']
  if (!Array.isArray(states) || states.length !== 1) {
    throw new Error(
      `R173 catalog guard: '${blueprintId}' carries ${String((states as unknown[] | undefined)?.length)} state entries, this fixture expects exactly one`,
    )
  }
  return states[0] as WireState
}

// ---------------------------------------------------------------------------

describe('R173 catalog.list: a broken saved Blueprint is visible, not usable-looking', () => {
  it('the unparseable revision is STILL LISTED (never silently dropped)', () => {
    // Discovery must survive: the operator has to be able to see the file that
    // is wrong, otherwise the only remaining signal is a failing click.
    const row = rowOf(ROWS_V8, 'team.min')
    expect(row['revisions']).toEqual([1])
    expect(onlyState(ROWS_V8, 'team.min').revision).toBe(1)
  })

  it('the broken revision carries the host reason in `broken` (R168 marker shape)', () => {
    const state = onlyState(ROWS_V8, 'team.min')
    expect(typeof state.broken).toBe('string')
    expect(state.broken?.length ?? 0).toBeGreaterThan(0)
    // The reason must be the HOST's own diagnosis, not a generic banner: the
    // strong parser's annotated message names the source file it refused.
    expect(state.broken).toContain('broken.yaml')
    expect(state.broken?.toLowerCase()).toContain('leader')
  })

  it('the broken revision does NOT masquerade as migrationState: current', () => {
    const state = onlyState(ROWS_V8, 'team.min')
    expect(state.migrationState).not.toBe('current')
    expect(state.migrationState).toBe('unreadable')
  })

  it('a healthy sibling revision on the same host still reads current, with no broken field', () => {
    const state = onlyState(ROWS_V8, 'r173.healthy')
    expect(state).toEqual({
      revision: 1,
      schemaVersion: 3,
      migrationState: 'current',
    })
    expect(state).not.toHaveProperty('broken')
  })

  it('catalog.get still fails closed on the broken document — now as TEAM_BLUEPRINT_SOURCE_INVALID (issue #839: content, not request)', () => {
    // The fix is a LISTING projection; it must not turn the refusal into a
    // success, nor pre-empt it with a different error code. Issue #839 later
    // re-coded stored-document parse failures from the shared `MALFORMED_DTO`
    // to the closed plugin vocabulary — the operator is told to repair the
    // DOCUMENT, not that their request was malformed. The message still names
    // the offending source.
    expect(BROKEN_GET.ok).toBe(false)
    expect(BROKEN_GET.error?.code).toBe('TEAM_BLUEPRINT_SOURCE_INVALID')
    expect(BROKEN_GET.error?.message ?? '').toContain('broken.yaml')
    // ROUND 183 (#839 trial, six worlds, probes F/F2): the plugin carrier names
    // its diagnostics bag `detail` (singular — `TeamPluginError.detail`), and the
    // remote dispatcher used to read only `details`, so six worlds got the right
    // code and sentence with an EMPTY `cause.details`. This assertion is the
    // end-to-end one: a REAL plugin throw through the REAL dispatcher must carry
    // the domain code, the source name and no path leak policy change.
    const failure = BROKEN_GET.error as unknown as { details?: { cause?: { details?: unknown } } }
    const causeDetails = failure.details?.cause?.details as Record<string, unknown> | undefined
    expect(causeDetails?.['domainCode']).toBe('MALFORMED_DTO')
    expect(causeDetails?.['sourceName']).toBe('broken.yaml')
  })

  it('the marker is result-shape additive, not a contract-version bump', () => {
    // `catalog.list` is a contract-v1 method whose RESULT shape has never been
    // version-selected (A5-12 is about the wire version, not this read). The
    // v1 envelope must carry the same marker and state as v8.
    expect(onlyState(ROWS_V1, 'team.min')).toEqual(onlyState(ROWS_V8, 'team.min'))
    expect(rowOf(ROWS_V1, 'team.min')['revisions']).toEqual([1])
    expect(onlyState(ROWS_V1, 'r173.healthy').migrationState).toBe('current')
  })
})
