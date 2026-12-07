/**
 * issue826-restart-root-revive.test.ts — issue #826 (round 137).
 *
 * "A durable non-anchor Team root is silently demoted to a plain agent
 * after restart." The profile row owns ONE anchor root; every OTHER Team
 * lives in its own durable `team-root` binding + TeamSession row. The
 * pre-#826 boot only revived the anchor, so after a restart the non-anchor
 * durable root had no live agent, and opening it natively mounted a plain
 * Session Agent over the durable Team identity — the Leader tool surface
 * (the fifteen `team_*` tools) silently disappeared.
 *
 * The fix is the boot revive loop in the production root: after the anchor
 * boot succeeds, every durable `team-root` (anchor excluded) is revived
 * IN PROCESES through the SAME `live.ensureLiveAgent` port
 * `team.ensureRootLive` uses, and a root that cannot be revived is
 * recorded TYPED COLD (`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`)
 * instead of being silently left for a plain-agent mount.
 *
 * This file pins, over the REAL production root + the S5A stub glue (the
 * real durable repositories, the real ownership index, the real S6
 * dispatcher; only the DSH-facing live layer is a stub):
 *
 *   H1  the healthy revive: EVERY non-anchor durable root is ensured live,
 *       in the documented deterministic order (TeamSession createdAt
 *       DESCENDING — newest first — then session id), and
 *       `team.listRoots` reports them `live: true`;
 *   H2  the revive is READ-ONLY on the durable Team identity: no
 *       TeamSession / team-root binding row changed (zero durable writes);
 *   C1  an ensureLiveAgent rejection is a TYPED COLD record for THAT root
 *       only: the boot still resolves, the other roots still revive, and
 *       the cold root's `team.prepareOrdinaryOpen` is refused typed
 *       WITHOUT arming the ordinary permit (never a silent demotion);
 *   C2  a durable generation BELOW the row's generation floor is COLD
 *       without ever calling the glue (the stale-line write hazard is
 *       refused), while a generation ABOVE the floor is the normal ADVANCED
 *       line (the resumed anchor's own shape) and revives;
 *
 *   C3  past the documented revive cap the remainder is a deterministic
 *       typed COLD outcome (`revive-cap-exceeded`), never a silent skip —
 *       and the dropped roots are the OLDEST ones;
 *   C3b the cap drops the OLDEST roots, never the newest (issue #867): on the
 *       measured 12-root shape the newest root IS revived;
 *   E1  a failed durable enumeration makes EVERY non-live durable Team
 *       root refuse its ordinary permit (fail-closed, not optimistic).
 */
import { describe, expect, it } from 'vitest'

import {
  destroyDir,
  FileStorageSeam,
  scratchDir,
} from '../../testkit/fault-injection/file-seam.mjs'
import { createTeamProductionRoot } from '../src/plugin/vnext/root.js'
import type { TeamPluginConfig } from '../src/plugin/types.js'
import { createTeamDomain } from '../../storage/repositories/index.js'
import {
  createBlueprintSnapshotRef,
  createTeamSessionRecord,
  parseBlueprintContentHash,
  parseBlueprintId,
  parseBlueprintRevision,
  parseRootSessionId,
} from '../../contracts/src/index.js'
import { S6_REMOTE_ERROR_CODES } from '../src/plugin/s6-remote.js'
import { REMOTE_CONTRACT_VERSION_V3, REMOTE_CONTRACT_VERSION_V5 } from '../../remote/src/index.js'
import type { RemoteResponse } from '../../remote/src/index.js'
import { createAgentBindings as createStubBindings } from './p8s5a-stub-glue.mjs'

const NOW = '2026-12-03T00:00:00.000Z'
const ANCHOR = 'session-r137-anchor'

const DOC = [
  '---',
  'schemaVersion: 3',
  'permissionMutationEnvelope:',
  '  rules: []',
  'teamHardEnvelope:',
  '  rules: []',
  'blueprintId: issue826-root',
  'revision: "1"',
  'leader:',
  '  templateId: leader',
  '  persona: You lead the issue #826 team.',
  'members: []',
  'teamEnvelope:',
  '  allow:',
  '    - send-message',
  '  deny: []',
  'policyStates:',
  '  - id: default',
  '    description: The issue #826 default state.',
  'quotas:',
  '  team:',
  '    maxInstances: 4',
  '    maxConcurrent: 4',
  '  members:',
  '    maxInstances: 1',
  '    maxConcurrent: 1',
  'metadata: {}',
  'requirements: []',
  '---',
  '',
].join('\n')

const REF = createBlueprintSnapshotRef({
  blueprintId: parseBlueprintId('issue826-root'),
  revision: parseBlueprintRevision('1'),
  contentHash: parseBlueprintContentHash(`sha256:${'a'.repeat(64)}`),
})

interface SeededRoot {
  readonly sessionId: string
  readonly createdAt: string
  /** `undefined` = no durable TeamSession row at all (an inconsistent binding). */
  readonly generation?: number | null
  /** `true` = the row's blueprint is unreadable (the index reports typed). */
  readonly omitRow?: boolean
}

interface WorldResult {
  root: ReturnType<typeof createTeamProductionRoot>
  dispatcher: (endpoint: string, payload: unknown) => Promise<RemoteResponse>
  reviveCalls: string[]
  armed: string[]
}

/** One production root over a fresh seam, with a controllable live glue. */
async function world(
  scratch: string,
  roots: readonly SeededRoot[],
  options: {
    failures?: ReadonlyMap<string, { code: string, message: string }>
    /** The row's generation FLOOR (`config.generation`); default 1. */
    generation?: number
  } = {},
): Promise<WorldResult> {
  const seam = new FileStorageSeam(scratch)
  const domain = await createTeamDomain(seam)
  const config: TeamPluginConfig = {
    bootPhase: 'create',
    rootSessionId: ANCHOR,
    blueprintSource: DOC,
    generation: options.generation ?? 1,
    defaultWorkspace: 'C:/agent-team/work/issue826',
    seedMembers: [],
    staticModel: { provider: 'issue826-static', model: 'issue826-model' },
    deniedSelection: null,
    mcpServer: null,
    environmentFacts: [],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
  } as unknown as TeamPluginConfig

  for (const seeded of roots) {
    if (seeded.omitRow !== true) {
      await domain.repositories.teamSessions.put(
        createTeamSessionRecord({
          rootSessionId: parseRootSessionId(seeded.sessionId),
          blueprint: REF,
          createdAt: seeded.createdAt,
          generation: seeded.generation == null ? 1 : seeded.generation,
        }),
      )
    }
    await domain.repositories.sessionBindings.put({
      kind: 'team-root',
      schemaVersion: 1,
      sessionId: seeded.sessionId,
    })
  }

  const teamToolsRef = { current: undefined }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped stub glue (S5A pattern)
  const live: any = createStubBindings({ config, teamToolsRef, domain })
  const reviveCalls: string[] = []
  const armed: string[] = []
  const liveSet = live.__t1.live as Set<string>
  live.ensureLiveAgent = async (sessionId: string) => {
    reviveCalls.push(sessionId)
    const failure = options.failures?.get(sessionId)
    if (failure !== undefined) {
      const error = new Error(failure.message)
      ;(error as unknown as { code: string }).code = failure.code
      throw error
    }
    liveSet.add(sessionId)
  }
  live.allowOrdinaryActivationOnce = (sessionId: string) => {
    armed.push(sessionId)
  }

  const unused = (): never => {
    throw new Error('issue826 guard: legacy inspect is unused in this world')
  }
  const root = createTeamProductionRoot({
    config,
    domain,
    storageSeam: seam,
    live,
    now: () => NOW,
    teamToolsRef,
    controlServiceRef: { current: undefined },
    legacyInspect: unused as never,
  })

  let dispatcher: ((endpoint: string, payload: unknown) => Promise<RemoteResponse>) | null = null
  root.seams.remoteHandlerRegistration.current()({
    rpc: {
      handle: (_channel: string, handler: unknown) => {
        dispatcher = handler as (endpoint: string, payload: unknown) => Promise<RemoteResponse>
        return () => {}
      },
    },
  })
  if (dispatcher === null) throw new Error('issue826 guard: registration never registered a dispatcher')
  return { root, dispatcher, reviveCalls, armed }
}

async function rootsOf(worldResult: WorldResult): Promise<Record<string, Record<string, unknown>>> {
  const response = await worldResult.dispatcher('team.listRoots', {
    version: REMOTE_CONTRACT_VERSION_V3,
    params: {},
  })
  expect(response.ok).toBe(true)
  if (!response.ok) throw new Error('issue826 guard: team.listRoots must succeed')
  const data = (response as unknown as { value: { data: { roots: Record<string, unknown>[] } } }).value.data
  const byId: Record<string, Record<string, unknown>> = {}
  for (const row of data.roots) byId[String(row['rootSessionId'])] = row
  return byId
}

/** The durable Team identity of the NON-anchor roots (what a revive must not write). */
function durableIdentityOf(worldResult: WorldResult): string {
  const repos = worldResult.root.domain.repositories
  const sessions = repos.teamSessions
    .list()
    .filter((row) => String(row.rootSessionId) !== ANCHOR)
    .map((row) => ({
      rootSessionId: String(row.rootSessionId),
      generation: row.generation,
      createdAt: row.createdAt,
      blueprint: row.blueprint,
    }))
  const bindings = repos.sessionBindings
    .listByKind('team-root')
    .filter((row) => row.sessionId !== ANCHOR)
    .map((row) => ({ sessionId: row.sessionId, kind: row.kind, schemaVersion: row.schemaVersion }))
  return JSON.stringify({ sessions, bindings })
}

function errorOf(response: RemoteResponse): Record<string, unknown> {
  if (response.ok) throw new Error('issue826 guard: expected an error envelope')
  return (response as unknown as { error: Record<string, unknown> }).error
}

/** Durable roots 1..count with explicit ascending `createdAt`s (index 1 = OLDEST). */
function capRoots(count: number): SeededRoot[] {
  const seeded: SeededRoot[] = []
  for (let index = 1; index <= count; index += 1) {
    seeded.push({
      sessionId: `session-r137-cap-${String(index)}`,
      createdAt: `2026-11-${String(index).padStart(2, '0')}T00:00:00.000Z`,
    })
  }
  return seeded
}

// ---------------------------------------------------------------------------
// Scenarios (module-level top-level await; the `it` bodies are synchronous
// assertions — the repo's test-shim pattern).
// ---------------------------------------------------------------------------

const H = await (async () => {
  const scratch = scratchDir('issue826-h')
  // Ordering: `a` is newer than `b`, so the expected revive order proves the
  // createdAt key wins (DESCENDING, newest first) over the binding's
  // session-id sort.
  const result = await world(scratch, [
    { sessionId: 'session-r137-a', createdAt: '2026-11-02T00:00:00.000Z' },
    { sessionId: 'session-r137-b', createdAt: '2026-11-01T00:00:00.000Z' },
  ])
  const before = durableIdentityOf(result)
  const bootFailure = await (async () => {
    await result.root.boot()
    return result.root.readBootFailure?.()
  })()
  const after = durableIdentityOf(result)
  const roots = await rootsOf(result)
  await result.root.close()
  destroyDir(scratch)
  return { ...result, before, after, bootFailure, roots }
})()

const C1 = await (async () => {
  const scratch = scratchDir('issue826-c1')
  const result = await world(
    scratch,
    [
      { sessionId: 'session-r137-c1-ok', createdAt: '2026-11-01T00:00:00.000Z' },
      { sessionId: 'session-r137-c1-cold', createdAt: '2026-11-02T00:00:00.000Z' },
    ],
    {
      failures: new Map([
        ['session-r137-c1-cold', { code: 'TEAM_TEST_REVIVE_DENIED', message: 'the glue refused to revive this root' }],
      ]),
    },
  )
  let bootRejection: unknown
  try {
    await result.root.boot()
  } catch (error) {
    bootRejection = error
  }
  const roots = await rootsOf(result)
  const coldOpen = await result.dispatcher('team.prepareOrdinaryOpen', {
    version: REMOTE_CONTRACT_VERSION_V5,
    params: { teamSessionId: 'session-r137-c1-cold' },
  })
  const armedAfterColdOpen = [...result.armed]
  const liveOpen = await result.dispatcher('team.prepareOrdinaryOpen', {
    version: REMOTE_CONTRACT_VERSION_V5,
    params: { teamSessionId: 'session-r137-c1-ok' },
  })
  const armedAfterLiveOpen = [...result.armed]
  await result.root.close()
  destroyDir(scratch)
  return { ...result, bootRejection, roots, coldOpen, liveOpen, armedAfterColdOpen, armedAfterLiveOpen }
})()

const C2 = await (async () => {
  const scratch = scratchDir('issue826-c2')
  // The row's generation FLOOR is 2; the durable root is still on the older
  // generation 1 line (a root minted before this row's line moved on).
  const result = await world(
    scratch,
    [
      { sessionId: 'session-r137-c2-stale', createdAt: '2026-11-01T00:00:00.000Z', generation: 1 },
      // ... and a root ABOVE the floor: the ADVANCED generation line the
      // anchor itself lives on (round-137 live leg, stock trial install:
      // anchor + handoff root both at generation 3 under a generation-1 row).
      { sessionId: 'session-r137-c2-advanced', createdAt: '2026-11-02T00:00:00.000Z', generation: 3 },
    ],
    { generation: 2 },
  )
  await result.root.boot()
  const roots = await rootsOf(result)
  const calls = [...result.reviveCalls]
  await result.root.close()
  destroyDir(scratch)
  return { ...result, roots, calls }
})()

const C3 = await (async () => {
  const scratch = scratchDir('issue826-c3')
  const result = await world(scratch, capRoots(9))
  await result.root.boot()
  const roots = await rootsOf(result)
  const calls = [...result.reviveCalls]
  await result.root.close()
  destroyDir(scratch)
  return { ...result, roots, calls }
})()

const C3b = await (async () => {
  const scratch = scratchDir('issue826-c3b')
  // The measured real-home shape of issue #867: 12 durable roots. With the
  // pre-fix oldest-first selection the newest root (cap-12) was never
  // attempted and came back COLD; this leg would have caught that.
  const result = await world(scratch, capRoots(12))
  await result.root.boot()
  const roots = await rootsOf(result)
  const calls = [...result.reviveCalls]
  await result.root.close()
  destroyDir(scratch)
  return { ...result, roots, calls }
})()

const E1 = await (async () => {
  const scratch = scratchDir('issue826-e1')
  const result = await world(scratch, [
    { sessionId: 'session-r137-e1-root', createdAt: '2026-11-01T00:00:00.000Z' },
  ])
  const bindings = result.root.domain.repositories.sessionBindings
  const original = bindings.listByKind.bind(bindings)
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the typed repository surface, deliberately broken for one boot
  ;(bindings as any).listByKind = () => {
    const error = new Error('the durable binding store is unreadable (issue #826 arm)')
    ;(error as unknown as { code: string }).code = 'TEAM_TEST_ENUM_FAILURE'
    throw error
  }
  let bootRejection: unknown
  try {
    await result.root.boot()
  } catch (error) {
    bootRejection = error
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- restore the real reader
  ;(bindings as any).listByKind = original
  const open = await result.dispatcher('team.prepareOrdinaryOpen', {
    version: REMOTE_CONTRACT_VERSION_V5,
    params: { teamSessionId: 'session-r137-e1-root' },
  })
  const armed = [...result.armed]
  await result.root.close()
  destroyDir(scratch)
  return { ...result, bootRejection, open, armed }
})()

describe('issue #826 — the boot revives durable non-anchor Team roots', () => {
  it('H1: every non-anchor durable root is ensured live, in deterministic createdAt order (newest first)', () => {
    expect(H.bootFailure).toBeUndefined()
    expect(H.reviveCalls).toEqual(['session-r137-a', 'session-r137-b'])
    for (const sessionId of ['session-r137-a', 'session-r137-b']) {
      expect(H.roots[sessionId]?.['live']).toBe(true)
      expect(H.roots[sessionId]?.['cold']).toBeUndefined()
    }
    // The anchor's own liveness is the live layer's boot fact (`live.boot()`
    // creates it); the stub glue's boot is a no-op, so the anchor's row is
    // present but not glue-live here. The subject is the NON-anchor roots.
    expect(H.roots[ANCHOR]).toBeDefined()
    expect(H.roots[ANCHOR]?.['cold']).toBeUndefined()
  })

  it('H1b: the revive used the SAME ensureLiveAgent port team.ensureRootLive uses (no second path)', () => {
    // The S6 owner of the port arms nothing here: `team.ensureRootLive` is
    // not on the frozen v5 catalog, so the port identity is pinned by the
    // fact that the boot drove the glue's `ensureLiveAgent` directly.
    expect(H.root.remoteDispatcher).toBeDefined()
    expect(H.reviveCalls.length).toBe(2)
  })

  it('H2: the revive performs ZERO durable writes on the Team identity', () => {
    expect(H.after).toBe(H.before)
  })

  it('C1: a revive rejection is typed COLD for that root only, and the boot still resolves', () => {
    expect(C1.bootRejection).toBeUndefined()
    expect(C1.reviveCalls).toEqual(['session-r137-c1-cold', 'session-r137-c1-ok'])
    expect(C1.roots['session-r137-c1-ok']?.['live']).toBe(true)
    expect(C1.roots['session-r137-c1-cold']?.['live']).toBe(false)
    const cold = C1.roots['session-r137-c1-cold']?.['cold'] as Record<string, unknown> | undefined
    expect(cold?.['code']).toBe(S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE)
    expect(cold?.['cause']).toBe('TEAM_TEST_REVIVE_DENIED')
    expect(String(cold?.['message'])).toContain('refused to revive')
  })

  it('C1b: the COLD root refuses the ordinary permit typed BEFORE arming (no silent demotion)', () => {
    expect(C1.coldOpen.ok).toBe(false)
    const error = errorOf(C1.coldOpen)
    expect(error['code']).toBe(S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE)
    expect(error['code']).toBe('TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE')
    expect(String(error['message'])).toContain('silently remove the Leader')
    // The arming port was never reached for the cold root.
    expect(C1.armedAfterColdOpen).toEqual([])
  })

  it('C1c: a LIVE revived root still arms its ordinary permit exactly once (unchanged contract)', () => {
    expect(C1.liveOpen.ok).toBe(true)
    expect(C1.armedAfterLiveOpen).toEqual(['session-r137-c1-ok'])
  })

  it('C2: a durable generation BELOW the row floor is COLD — and the glue is never called for it', () => {
    expect(C2.calls).toEqual(['session-r137-c2-advanced'])
    const cold = C2.roots['session-r137-c2-stale']?.['cold'] as Record<string, unknown> | undefined
    expect(cold?.['cause']).toBe('stale-generation')
    expect(C2.roots['session-r137-c2-stale']?.['live']).toBe(false)
  })

  it('C2b: a durable generation ABOVE the row floor is an ADVANCED line, not a mismatch — it revives', () => {
    // `config.generation` is a FLOOR, never an equality pin: the durable
    // generation advances with every fact append (the resumed anchor itself
    // lives this way). An equality check here demoted the stock trial
    // install's healthy handoff root — measured on the round-137 live leg.
    expect(C2.roots['session-r137-c2-advanced']?.['live']).toBe(true)
    expect(C2.roots['session-r137-c2-advanced']?.['cold']).toBeUndefined()
  })

  it('C3: past the documented cap the remainder is a deterministic typed COLD outcome, never a silent skip', () => {
    // BOOT_ROOT_REVIVE_CAP = 8, newest-first: cap-9..cap-2 are attempted and
    // the OLDEST root (cap-1) is the one dropped as typed COLD.
    expect(C3.calls).toEqual([
      'session-r137-cap-9',
      'session-r137-cap-8',
      'session-r137-cap-7',
      'session-r137-cap-6',
      'session-r137-cap-5',
      'session-r137-cap-4',
      'session-r137-cap-3',
      'session-r137-cap-2',
    ])
    for (const sessionId of C3.calls) {
      expect(C3.roots[sessionId]?.['live']).toBe(true)
      expect(C3.roots[sessionId]?.['cold']).toBeUndefined()
    }
    const cold = C3.roots['session-r137-cap-1']?.['cold'] as Record<string, unknown> | undefined
    expect(cold?.['cause']).toBe('revive-cap-exceeded')
    expect(String(cold?.['message'])).toContain('revive cap')
    expect(C3.roots['session-r137-cap-1']?.['live']).toBe(false)
  })

  it('C3b: the cap drops the OLDEST roots, never the newest (issue #867)', () => {
    // The measured real-home shape: 12 durable roots. The newest root the
    // user just created MUST be revived; only the oldest four may be COLD.
    expect(C3b.calls).toEqual([
      'session-r137-cap-12',
      'session-r137-cap-11',
      'session-r137-cap-10',
      'session-r137-cap-9',
      'session-r137-cap-8',
      'session-r137-cap-7',
      'session-r137-cap-6',
      'session-r137-cap-5',
    ])
    expect(C3b.reviveCalls).toContain('session-r137-cap-12')
    expect(C3b.roots['session-r137-cap-12']?.['live']).toBe(true)
    expect(C3b.roots['session-r137-cap-12']?.['cold']).toBeUndefined()
    for (const index of [1, 2, 3, 4]) {
      const sessionId = `session-r137-cap-${String(index)}`
      const cold = C3b.roots[sessionId]?.['cold'] as Record<string, unknown> | undefined
      expect(cold?.['cause']).toBe('revive-cap-exceeded')
      expect(C3b.roots[sessionId]?.['live']).toBe(false)
    }
  })

  it('E1: a failed durable enumeration fails closed — every non-live durable root refuses its permit', () => {
    expect(E1.bootRejection).toBeUndefined()
    expect(E1.open.ok).toBe(false)
    const error = errorOf(E1.open)
    expect(error['code']).toBe(S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE)
    expect(String(error['reason'] ?? error['message'])).toContain('TEAM_TEST_ENUM_FAILURE')
    expect(E1.armed).toEqual([])
  })
})
