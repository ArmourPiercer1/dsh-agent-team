/**
 * r173-anchor-missing-session-boot.test.ts — issue #838 (round 173).
 *
 * "A durable `team-root` row whose session file is gone bricks the whole
 * host boot." On the round-169 live leg the stale `team_domain.json` still
 * carried the anchor's `team-root` binding while `sessions/` had been
 * cleared. The anchor resume reached the upstream session-persistence
 * `SessionPersistenceNotFoundError` (thrown inside `live.boot()`), the boot
 * mapped it to `BOOT_FAILED`, and EVERY `team.create` answered
 * `internal-error: boot failed` until the durable state was deleted by hand.
 *
 * The rule pinned here: the anchor is ONE durable root among others, and a
 * missing session log for its live residency is a PER-ROOT condition — the
 * anchor is recorded TYPED COLD (`TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE`,
 * cause `session-persistence-not-found`), loudly logged, and the boot still
 * resolves so the runtime becomes usable (`team.create` included). It is
 * NEVER a silent drop and NEVER a fabricated replacement agent.
 *
 * The negative arm proves the fatality was not removed wholesale: any other
 * anchor boot failure still rejects the boot (and lands on the durable
 * `bootFailure` marker), and a `SessionPersistenceNotFoundError` during a
 * CREATE boot stays fatal too (a create has no durable identity to go cold).
 *
 * World: the REAL production root, the REAL durable repositories, the REAL
 * S6 dispatcher; only the DSH-facing live layer is the S5A stub glue.
 */
import { describe, expect, it } from 'vitest'

import { destroyDir, FileStorageSeam, scratchDir } from '../../testkit/fault-injection/file-seam.mjs'
import { createTeamProductionRoot } from '../src/plugin/vnext/root.js'
import type { TeamPluginConfig } from '../src/plugin/types.js'
import { createTeamDomain } from '../../storage/repositories/index.js'
import {
  LEADER_INSTANCE_ID,
  parseInstanceId,
  parseRootSessionId,
  parseTemplateId,
} from '../../contracts/src/index.js'
import { COMPATIBILITY_STATUS } from '../../domain/compatibility/src/index.js'
import { S6_REMOTE_ERROR_CODES } from '../src/plugin/s6-remote.js'
import {
  REMOTE_CONTRACT_VERSION,
  REMOTE_CONTRACT_VERSION_V3,
  REMOTE_CONTRACT_VERSION_V5,
} from '../../remote/src/index.js'
import type { RemoteResponse } from '../../remote/src/index.js'
import { createAgentBindings as createStubBindings } from './p8s5a-stub-glue.mjs'

const NOW = '2026-12-03T00:00:00.000Z'
const ANCHOR = 'session-r173-anchor'
const NEW_ROOT = 'session-r173-fresh'

const DOC = [
  '---',
  'schemaVersion: 3',
  'permissionMutationEnvelope:',
  '  rules: []',
  'teamHardEnvelope:',
  '  rules: []',
  'blueprintId: issue838-root',
  'revision: "1"',
  'leader:',
  '  templateId: leader',
  '  persona: You lead the issue #838 team.',
  'members: []',
  'teamEnvelope:',
  '  allow:',
  '    - send-message',
  '  deny: []',
  'policyStates:',
  '  - id: default',
  '    description: The issue #838 default state.',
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

type Dispatcher = (endpoint: string, payload: unknown) => Promise<RemoteResponse>

interface WorldResult {
  root: ReturnType<typeof createTeamProductionRoot>
  dispatcher: Dispatcher
  logged: string[]
  scratch: string
  /** Every ordinary-open permit the root armed (must stay empty for a cold root). */
  armed: string[]
  /** Swap what the next `live.boot()` throws (`undefined` = succeed). */
  setBootFailure: (error: Error | undefined) => void
}

/** The upstream refusal this defect is about — thrown by the session backend. */
function missingSessionError(sessionId: string): Error {
  const error = new Error(`session "${sessionId}" not found`)
  error.name = 'SessionPersistenceNotFoundError'
  ;(error as unknown as { sessionId: string }).sessionId = sessionId
  return error
}

/**
 * One production root over a fresh seam, with a controllable live glue.
 *
 * `bootFailure` decides what the stub's `live.boot()` throws (absent = the
 * boot succeeds, the ordinary world).
 */
async function world(options: {
  bootPhase: 'create' | 'resume'
  bootFailure?: Error
  seedDurableIdentity?: boolean
}): Promise<WorldResult> {
  const scratch = scratchDir(`r173-${options.bootPhase}`)
  const seam = new FileStorageSeam(scratch)
  const domain = await createTeamDomain(seam)
  const config: TeamPluginConfig = {
    bootPhase: options.bootPhase,
    rootSessionId: ANCHOR,
    blueprintSource: DOC,
    generation: 1,
    defaultWorkspace: 'C:/agent-team/work/r173',
    seedMembers: [],
    staticModel: { provider: 'r173-static', model: 'r173-model' },
    deniedSelection: null,
    mcpServer: null,
    environmentFacts: [],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
  } as unknown as TeamPluginConfig

  const teamToolsRef = { current: undefined }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped stub glue (S5A pattern)
  const live: any = createStubBindings({ config, teamToolsRef, domain })
  let bootFailure = options.bootFailure
  live.boot = async () => {
    if (bootFailure !== undefined) throw bootFailure
  }
  // Wired BEFORE the root captures the port (the production host does the same).
  const armed: string[] = []
  live.allowOrdinaryActivationOnce = (sessionId: string) => {
    armed.push(sessionId)
  }

  const root = createTeamProductionRoot({
    config,
    domain,
    storageSeam: seam,
    live,
    now: () => NOW,
    teamToolsRef,
    controlServiceRef: { current: undefined },
    legacyInspect: (() => {
      throw new Error('r173 guard: legacy inspect is unused in this world')
    }) as never,
  })

  if (options.seedDurableIdentity === true) {
    const repos = root.domain.repositories
    await repos.teamSessions.put({
      blueprint: root.blueprint,
      createdAt: NOW,
      generation: 1,
      rootSessionId: parseRootSessionId(ANCHOR),
    })
    await repos.sessionBindings.put({ kind: 'team-root', schemaVersion: 1, sessionId: ANCHOR })
    await repos.memberInstances.put({
      activityVersion: 1,
      createdAt: NOW,
      instanceId: parseInstanceId(LEADER_INSTANCE_ID),
      label: 'r173 leader',
      rootSessionId: parseRootSessionId(ANCHOR),
      templateId: parseTemplateId('leader'),
    })
  }

  let dispatcher: Dispatcher | null = null
  root.seams.remoteHandlerRegistration.current()({
    rpc: {
      handle: (_channel: string, handler: unknown) => {
        dispatcher = handler as Dispatcher
        return () => {}
      },
    },
  })
  if (dispatcher === null) throw new Error('r173 guard: registration never registered a dispatcher')
  return {
    root,
    dispatcher,
    logged: [],
    scratch,
    armed,
    setBootFailure: (error) => {
      bootFailure = error
    },
  }
}

/** Boot while recording every console.error line (the loud record this fix owes). */
async function bootCapturingLog(worldResult: WorldResult): Promise<unknown> {
  const original = console.error
  console.error = (...args: unknown[]) => {
    worldResult.logged.push(args.map((value) => String(value)).join(' '))
  }
  try {
    await worldResult.root.boot()
    return undefined
  } catch (error) {
    return error
  } finally {
    console.error = original
  }
}

function errorEnvelope(response: RemoteResponse): Record<string, unknown> {
  if (response.ok) throw new Error('r173 guard: expected an error envelope')
  return (response as unknown as { error: Record<string, unknown> }).error
}

// ---------------------------------------------------------------------------
// Scenarios (module-level top-level await; `it` bodies are synchronous
// assertions — the repo's test-shim pattern).
// ---------------------------------------------------------------------------

const R1 = await (async () => {
  // The bricked-install shape of round 169: a first resume boot already
  // recorded `BOOT_FAILED` durably; the retry is the one the anchor-cold
  // handling must recover (no manual state deletion).
  const priorFailure = new Error('the earlier boot failed for an unrelated reason (r169 bricked state)')
  priorFailure.name = 'AggregateError'
  ;(priorFailure as unknown as { code: string }).code = 'TEAM_TEST_PRIOR_BOOT_FAILURE'
  const result = await world({
    bootPhase: 'resume',
    seedDurableIdentity: true,
    bootFailure: priorFailure,
  })
  const firstRejection = await bootCapturingLog(result)
  result.setBootFailure(missingSessionError(ANCHOR))
  const bootRejection = await bootCapturingLog(result)
  const bootFailure = await result.root.readBootFailure?.()
  const compatibility = await result.root.domain.repositories.compatibility.get(ANCHOR)

  const listRoots = await result.dispatcher('team.listRoots', {
    version: REMOTE_CONTRACT_VERSION_V3,
    params: {},
  })
  const anchorRow = listRoots.ok
    ? ((
        (listRoots as unknown as { value: { data: { roots: Record<string, unknown>[] } } }).value.data.roots.find(
          (row) => String(row['rootSessionId']) === ANCHOR,
        ) as Record<string, unknown> | undefined
      ))
    : undefined

  const coldOpen = await result.dispatcher('team.prepareOrdinaryOpen', {
    version: REMOTE_CONTRACT_VERSION_V5,
    params: { teamSessionId: ANCHOR },
  })
  const armedAfterColdOpen = [...result.armed]

  // The user-visible recovery: a NEW team can be created on the same runtime.
  const created = await result.dispatcher('team.create', {
    version: REMOTE_CONTRACT_VERSION,
    params: { rootSessionId: NEW_ROOT, blueprintId: 'issue838-root', blueprintRevision: 1 },
  })

  const durableAnchor = result.root.domain.repositories.teamSessions.get(ANCHOR) !== undefined
  const newRootDurable = result.root.domain.repositories.teamSessions.get(NEW_ROOT) !== undefined
  await result.root.close()
  destroyDir(result.scratch)
  return {
    firstRejection,
    bootRejection,
    bootFailure,
    status: compatibility?.status,
    listRootsOk: listRoots.ok,
    anchorRow,
    coldOpen,
    armedAfterColdOpen,
    created,
    durableAnchor,
    newRootDurable,
    logged: [...result.logged],
  }
})()

const R2 = await (async () => {
  const otherFailure = new Error('the anchor glue boot failed for an unrelated reason (r173 control)')
  otherFailure.name = 'AggregateError'
  ;(otherFailure as unknown as { code: string }).code = 'TEAM_TEST_ANCHOR_BOOT_FAILURE'
  const result = await world({
    bootPhase: 'resume',
    seedDurableIdentity: true,
    bootFailure: otherFailure,
  })
  const bootRejection = await bootCapturingLog(result)
  const bootFailure = await result.root.readBootFailure?.()
  await result.root.close()
  destroyDir(result.scratch)
  return { bootRejection, bootFailure, logged: [...result.logged] }
})()

const R3 = await (async () => {
  // A CREATE boot has no durable identity to go cold: the same refusal must
  // stay fatal and roll back the rows the attempt minted.
  const result = await world({
    bootPhase: 'create',
    bootFailure: missingSessionError(ANCHOR),
  })
  const bootRejection = await bootCapturingLog(result)
  const teamRow = result.root.domain.repositories.teamSessions.get(ANCHOR)
  await result.root.close()
  destroyDir(result.scratch)
  return { bootRejection, teamRow, logged: [...result.logged] }
})()

describe('issue #838 — the anchor Team root with a missing session log goes COLD, never bricks the host', () => {
  it('R1: the resume boot resolves when the anchor session log is missing', () => {
    expect(R1.firstRejection).toBeInstanceOf(Error)
    expect(R1.bootRejection).toBeUndefined()
    expect(R1.bootFailure).toBeUndefined()
    expect(R1.status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    // No fabricated replacement identity: the durable anchor rows survive.
    expect(R1.durableAnchor).toBe(true)
  })

  it('R1b: the anchor is reported TYPED COLD with the missing-session cause', () => {
    expect(R1.listRootsOk).toBe(true)
    expect(R1.anchorRow).toBeDefined()
    expect(R1.anchorRow?.['live']).toBe(false)
    const cold = R1.anchorRow?.['cold'] as Record<string, unknown> | undefined
    expect(cold?.['code']).toBe(S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE)
    expect(cold?.['cause']).toBe('session-persistence-not-found')
    expect(String(cold?.['message'])).toContain(ANCHOR)
    expect(String(cold?.['message'])).toContain('not found')
  })

  it('R1c: the cold anchor refuses its ordinary-open permit typed, before arming', () => {
    expect(R1.coldOpen.ok).toBe(false)
    const error = errorEnvelope(R1.coldOpen)
    expect(error['code']).toBe(S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE)
    expect(String(error['reason'] ?? error['message'])).toContain('session-persistence-not-found')
    // No permit was armed: the anchor can never silently open as a plain agent.
    expect(R1.armedAfterColdOpen).toEqual([])
  })

  it('R1d: the boot records the cold anchor LOUDLY (the operator signal)', () => {
    const line = R1.logged.find((entry) => entry.includes('ISSUE #838'))
    expect(line).toBeDefined()
    expect(line).toContain(ANCHOR)
    expect(line).toContain('session-persistence-not-found')
    expect(line).toContain('COLD')
  })

  it('R1e: the runtime is USABLE — team.create for a new root succeeds', () => {
    if (!R1.created.ok) throw new Error(`r173 guard: team.create failed: ${JSON.stringify(errorEnvelope(R1.created))}`)
    const data = (R1.created as unknown as { value: { data: Record<string, unknown> } }).value.data
    expect(data['path']).toBeDefined()
    expect(data['bind']).toBeDefined()
    // The new root is live (the stub createRootAgent port published it).
    expect(R1.newRootDurable).toBe(true)
  })

  it('R2 negative arm: any OTHER anchor boot failure still rejects the boot', () => {
    expect(R2.bootRejection).toBeInstanceOf(Error)
    expect((R2.bootRejection as Error).message).toContain('unrelated reason')
    expect(R2.bootFailure?.code).toBe('TEAM_TEST_ANCHOR_BOOT_FAILURE')
    // ... and it is NOT treated as a cold anchor (no #838 line).
    expect(R2.logged.some((entry) => entry.includes('ISSUE #838'))).toBe(false)
  })

  it('R3 negative arm: a missing session log during a CREATE boot stays fatal (rolled back)', () => {
    expect(R3.bootRejection).toBeInstanceOf(Error)
    expect((R3.bootRejection as Error).name).toBe('SessionPersistenceNotFoundError')
    expect(R3.teamRow).toBeUndefined()
  })
})
