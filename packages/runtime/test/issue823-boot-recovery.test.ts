/**
 * issue823-boot-recovery.test.ts — issue #823 (round 132), LAYERS 2 + 4.
 *
 * The production root's boot is driven with the test-owned glue bundle
 * (the S5A/stub pattern — the real root, the real durable repositories and
 * the real compatibility prober; only the DSH-facing live layer is a stub):
 *
 *   F1  a RESUME boot that fails on an EXISTING durable identity records the
 *       typed `boot failed: <code> <detail>` marker on the compatibility row
 *       and preserves the TeamSession / binding / leader rows (no data loss,
 *       no silently healthy row);
 *   F2  the SAME root retries (the bounded re-boot entry) once the failure is
 *       removed: it becomes ready and the marker is CLEARED;
 *   F3  a CREATE boot that fails ROLLS BACK the rows it minted — no dirty
 *       durable identity, so the next open resolves to `create` again;
 *   F4  a degraded `builtinToolDeny` (the glue's drop sink) is recorded as a
 *       non-silent `bootWarnings` outcome WITHOUT flipping the row to
 *       BLOCKED_WARNING (the row stays usable).
 */
import { describe, expect, it } from 'vitest'
import { destroyDir, FileStorageSeam, scratchDir } from '../../testkit/fault-injection/file-seam.mjs'
import { createTeamProductionRoot } from '../src/plugin/vnext/root.js'
import type { TeamPluginConfig } from '../src/plugin/types.js'
import { createTeamDomain } from '../../storage/repositories/index.js'
import { LEADER_INSTANCE_ID, parseBlueprintId, parseInstanceId, parseRootSessionId, parseTemplateId } from '../../contracts/src/index.js'
import { createAgentBindings as createStubBindings } from './p8s5a-stub-glue.mjs'
import { COMPATIBILITY_STATUS } from '../../domain/compatibility/src/index.js'

const NOW = '2026-12-03T00:00:00.000Z'

const DOC = [
  '---',
  'schemaVersion: 3',
  'permissionMutationEnvelope:',
  '  rules: []',
  'teamHardEnvelope:',
  '  rules: []',
  'blueprintId: issue823-root',
  'revision: "1"',
  'leader:',
  '  templateId: leader',
  '  persona: You lead the issue #823 team.',
  'members: []',
  'teamEnvelope:',
  '  allow:',
  '    - send-message',
  '  deny: []',
  'policyStates:',
  '  - id: default',
  '    description: The issue #823 default state.',
  'quotas:',
  '  team:',
  '    maxInstances: 2',
  '    maxConcurrent: 2',
  '  members:',
  '    maxInstances: 1',
  '    maxConcurrent: 1',
  'metadata: {}',
  'requirements: []',
  '---',
  '',
].join('\n')

function configFor(rootSessionId: string, bootPhase: 'create' | 'resume'): TeamPluginConfig {
  return {
    bootPhase,
    rootSessionId,
    blueprintSource: DOC,
    generation: 1,
    defaultWorkspace: 'C:/agent-team/work/issue823',
    seedMembers: [],
    staticModel: { provider: 'issue823-static', model: 'issue823-model' },
    deniedSelection: null,
    mcpServer: null,
    environmentFacts: [],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
  } as unknown as TeamPluginConfig
}

/** One stub-glue root over a fresh or reused seam, with a controllable boot. */
async function world(
  rootSessionId: string,
  bootPhase: 'create' | 'resume',
  options: { failFirstBoot?: boolean, denyDegradations?: unknown[] } = {},
): Promise<{
  root: ReturnType<typeof createTeamProductionRoot>
  seam: FileStorageSeam
  setBoot: (mode: 'ok' | 'fail') => void
}> {
  const seam = new FileStorageSeam(scratchDir(`issue823-${rootSessionId}`))
  const domain = await createTeamDomain(seam)
  const config = configFor(rootSessionId, bootPhase)
  const teamToolsRef = { current: undefined }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped stub glue (S5A pattern)
  const live: any = createStubBindings({ config, teamToolsRef, domain })
  let mode: 'ok' | 'fail' = options.failFirstBoot === true ? 'fail' : 'ok'
  live.boot = async () => {
    if (mode === 'fail') {
      const error = new Error('the live boot was told to fail (issue #823 control)')
      ;(error as unknown as { code: string }).code = 'TEAM_PLUGIN_TEST_BOOT_FAILURE'
      throw error
    }
  }
  const root = createTeamProductionRoot({
    config,
    domain,
    storageSeam: seam,
    live,
    now: () => NOW,
    teamToolsRef,
    controlServiceRef: { current: undefined },
    legacyInspect: (() => { throw new Error('issue823: legacy inspect unused') }) as never,
    ...(options.denyDegradations === undefined ? {} : { denyDegradationRef: options.denyDegradations }),
  })
  return { root, seam, setBoot: (next) => { mode = next } }
}

async function seedExistingIdentity(root: ReturnType<typeof createTeamProductionRoot>): Promise<void> {
  const repos = root.domain.repositories
  await repos.teamSessions.put({
    blueprint: root.blueprint,
    createdAt: NOW,
    generation: 1,
    rootSessionId: parseRootSessionId(root.config.rootSessionId),
  })
  await repos.sessionBindings.put({ kind: 'team-root', schemaVersion: 1, sessionId: root.config.rootSessionId })
  await repos.memberInstances.put({
    activityVersion: 1,
    createdAt: NOW,
    instanceId: parseInstanceId(LEADER_INSTANCE_ID),
    label: 'issue823 leader',
    rootSessionId: parseRootSessionId(root.config.rootSessionId),
    templateId: parseTemplateId('leader'),
  })
}

const durable: {
  f1?: { code: string, detail: string } | undefined
  f1Team?: unknown
  f1Status?: string
  f1Rejection?: string
  f2?: { code: string, detail: string } | undefined
  f2Status?: string
  f3Team?: unknown
  f3Compat?: unknown
  f4Warnings?: readonly unknown[]
  f4Status?: string
  f5CrossIdentity?: string
  f5Revision?: string
  f5Generation?: unknown
} = {}

// F1 + F2 — resume failure marker, then the bounded retry clears it.
{
  const resumeRootId = 'session-issue823-resume'
  const { root, setBoot } = await world(resumeRootId, 'resume', { failFirstBoot: true })
  await seedExistingIdentity(root)
  let rejection: unknown
  try {
    await root.boot()
  } catch (error) {
    rejection = error
  }
  const failure = await root.readBootFailure?.()
  durable.f1 = failure
  durable.f1Rejection = rejection instanceof Error ? rejection.message : String(rejection)
  durable.f1Team = root.domain.repositories.teamSessions.get(resumeRootId) !== undefined
  durable.f1Status = (await root.domain.repositories.compatibility.get(resumeRootId))?.status
  // F2 — remove the failure and re-boot the SAME root (the readiness retry path).
  setBoot('ok')
  await root.boot()
  durable.f2 = await root.readBootFailure?.()
  durable.f2Status = (await root.domain.repositories.compatibility.get(resumeRootId))?.status
  await root.close()
  destroyDir(scratchDir(`issue823-${resumeRootId}`))
}

// F3 — a failed CREATE rolls back the rows this attempt minted.
{
  const createRootId = 'session-issue823-create'
  const { root } = await world(createRootId, 'create', { failFirstBoot: true })
  try {
    await root.boot()
  } catch {
    // expected
  }
  durable.f3Team = root.domain.repositories.teamSessions.get(createRootId)
  durable.f3Compat = await root.domain.repositories.compatibility.get(createRootId)
  await root.close()
  destroyDir(scratchDir(`issue823-${createRootId}`))
}

// F4 — a degraded deny is a durable warning, not a blocking status.
{
  const warnRootId = 'session-issue823-warn'
  const { root } = await world(warnRootId, 'create', {
    denyDegradations: [{
      sessionId: warnRootId,
      templateId: 'leader',
      accepted: ['shell'],
      dropped: [{
        name: 'subagent',
        templateId: 'leader',
        code: 'TOOL_DENY_UNKNOWN_NAME',
        reason: 'preset/agent-scope tool: not denyable here',
        detail: 'dropped at the boot surface',
      }],
      detail: 'one dropped',
    }],
  })
  await root.boot()
  const row = await root.domain.repositories.compatibility.get(warnRootId)
  const outcomes = row?.outcomes as Record<string, unknown> | undefined
  durable.f4Warnings = outcomes?.['bootWarnings'] as readonly unknown[] | undefined
  durable.f4Status = row?.status
  await root.close()
  destroyDir(scratchDir(`issue823-${warnRootId}`))
}

// F5 — the durable re-bind primitive: same-blueprint revision moves ARE allowed,
// a blueprintId change is REFUSED (never silently replace the team's contract).
{
  const rebindRootId = 'session-issue823-rebind'
  const { root } = await world(rebindRootId, 'create')
  await root.boot()
  const repos = root.domain.repositories
  try {
    await repos.teamSessions.rebindBlueprint(rebindRootId, {
      blueprintId: parseBlueprintId('some-other-team'),
      revision: '2',
      contentHash: `sha256:${'1'.repeat(64)}`,
    })
  } catch (error) {
    durable.f5CrossIdentity = String((error as { code?: string }).code ?? error)
  }
  await repos.teamSessions.rebindBlueprint(rebindRootId, {
    blueprintId: parseBlueprintId('issue823-root'),
    revision: '2',
    contentHash: `sha256:${'2'.repeat(64)}`,
  })
  const rebound = repos.teamSessions.get(rebindRootId)
  durable.f5Revision = String(rebound?.blueprint.revision)
  durable.f5Generation = Number(rebound?.generation)
  await root.close()
  destroyDir(scratchDir(`issue823-${rebindRootId}`))
}

describe('issue #823 — boot failure is durable, recoverable and clean', () => {
  it('F1: a failed resume boot writes the typed marker and preserves the durable identity', () => {
    expect(durable.f1?.code).toBe('TEAM_PLUGIN_TEST_BOOT_FAILURE')
    expect(String(durable.f1?.detail).includes('told to fail')).toBe(true)
    expect(durable.f1Team).toBe(true)
    expect(durable.f1Status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
  })

  it('F2: the bounded re-boot succeeds on the same root and clears the marker', () => {
    expect(durable.f2).toBeUndefined()
    expect(durable.f2Status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
  })

  it('F3: a failed create leaves NO dirty durable identity (deterministic retry)', () => {
    expect(durable.f3Team).toBeUndefined()
    expect(durable.f3Compat).toBeUndefined()
  })

  it('F5: a same-blueprint revision re-bind lands; a blueprintId change is refused', () => {
    expect(durable.f5CrossIdentity).toBe('RECORD_INVALID')
    expect(durable.f5Revision).toBe('2')
    expect(durable.f5Generation).toBe(2)
  })

  it('F4: a degraded deny is recorded non-silently without blocking the row', () => {
    expect(durable.f4Warnings?.length).toBe(1)
    expect((durable.f4Warnings?.[0] as Record<string, unknown>)['name']).toBe('subagent')
    expect((durable.f4Warnings?.[0] as Record<string, unknown>)['blueprintRevision']).toBe('1')
    expect(durable.f4Status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_WARNING)
    expect(durable.f4Status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
  })
})
