/**
 * r136-issue825-officer.test.ts — ISSUE #825 (round 136): a governed Team
 * boots WITH its authored Officer, and a creation that cannot admit it is
 * refused LOUDLY instead of minting an Officer-less Team whose first ordinary
 * ask dies silently.
 *
 * The production root's `boot()` is driven with the test-owned glue bundle
 * (the S5A/stub pattern: the REAL root, the REAL durable repositories, the
 * REAL ActivationProvider, the REAL projection fold; only the DSH-facing live
 * layer is a stub and the child-session factory is the P6-T1 fake). No host,
 * no network, no model.
 *
 * Pinned here:
 *   1. a v5 Blueprint with `reviewRouting.enabled: true` boot-CREATES one
 *      durable Officer row through the ONE public member-creation entrance —
 *      the projection carries that real instance id, and
 *      `decideAlpha6Composition` reaches `alpha6` (it used to refuse
 *      `officer-instance-count` against the Leader-only member set);
 *   2. the same boot on a host WITHOUT the Alpha.6 opt-in still provisions
 *      the Officer AND records the durable `REVIEW_ROUTING_INACTIVE` config
 *      fact, so "no review plane here" is distinguishable from "the Officer
 *      refused";
 *   3. a structural refusal (a quota the Officer cannot fit in) fails BEFORE
 *      any durable write: typed `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE`, no
 *      TeamSession row, no member row;
 *   4. an ADMISSION-time refusal (the child-session factory fails) fails the
 *      boot with `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED` and the fresh
 *      create's rollback leaves NO orphan durable row.
 *
 * Plain-node shim: the worlds boot at module load (top-level await), the `it`
 * bodies assert synchronously over the captured snapshot.
 *
 * @module @dsh-agent-team/runtime/test/r136-issue825-officer
 */
import { describe, expect, it } from 'vitest'
import { destroyDir, FileStorageSeam, scratchDir } from '../../testkit/fault-injection/file-seam.mjs'
import { createTeamProductionRoot } from '../src/plugin/vnext/root.js'
import type { TeamPluginConfig } from '../src/plugin/types.js'
import { TEAM_PLUGIN_ERROR_CODES } from '../src/plugin/types.js'
import { createTeamDomain } from '../../storage/repositories/index.js'
import type { TeamDomain } from '../../storage/repositories/index.js'
import {
  parseBlueprintId,
  parseRootSessionId,
  parseTemplateId,
} from '../../contracts/src/index.js'
import { createAgentBindings as createStubBindings } from './p8s5a-stub-glue.mjs'
import { FakeChildSessionFactory } from './p6t1-helpers.js'
import { decideAlpha6Composition } from '../alpha6/composition.js'
import { compatibilityNoticesOf } from '../src/plugin/vnext/compatibility-notices.js'

const NOW = '2026-12-04T00:00:00.000Z'
const OFFICER_TEMPLATE = 'officer'

/** A complete v5 document that OPTS INTO review routing. `quotasBlock` lets a
 *  leg author a quota the Officer cannot fit in. */
function v5Doc(revision: string, quotasBlock: readonly string[]): string {
  return [
    '---',
    'schemaVersion: 5',
    'blueprintId: R136-ISSUE825',
    `revision: "${revision}"`,
    'leader: { templateId: leader, persona: You lead the issue 825 team. }',
    'members:',
    '  - templateId: officer',
    '    displayName: Officer',
    '    persona: You review ordinary asks.',
    '  - templateId: worker',
    '    displayName: Worker',
    '    persona: You do the work.',
    'requirements: []',
    'memberEnvelopes: []',
    'policyStates: []',
    'permissionMutationEnvelope: { rules: [] }',
    'teamHardEnvelope: { rules: [] }',
    'teamEnvelope:',
    '  allow:',
    '    - request-control',
    '    - create-member',
    '  deny: []',
    ...quotasBlock,
    'metadata: {}',
    'reviewRouting:',
    '  enabled: true',
    '  officerTemplateId: officer',
    '  ordinaryToolApprovals:',
    '    default: officer',
    '    leaderExceptions: []',
    '  whenOfficerUnavailable: hold',
    '---',
    '',
  ].join('\n')
}

const FITTING_QUOTAS = [
  'quotas:',
  '  team:',
  '    maxInstances: 12',
  '    maxConcurrent: 12',
  '  members:',
  '    maxInstances: 4',
  '    maxConcurrent: 4',
]
/** team.maxInstances 1 leaves room for the Leader only — the Officer cannot be
 *  admitted, and the preflight must say so BEFORE the durable write. */
const OFFICERLESS_QUOTAS = [
  'quotas:',
  '  team:',
  '    maxInstances: 1',
  '    maxConcurrent: 1',
  '  members:',
  '    maxInstances: 4',
  '    maxConcurrent: 4',
]

function configFor(rootSessionId: string, blueprintSource: string, extra: Record<string, unknown> = {}): TeamPluginConfig {
  return {
    bootPhase: 'create',
    rootSessionId,
    blueprintSource,
    generation: 1,
    defaultWorkspace: `/tmp/r136-825/${rootSessionId}/workspace`,
    seedMembers: [],
    staticModel: { provider: 'r136-static', model: 'r136-model' },
    deniedSelection: null,
    mcpServer: null,
    environmentFacts: [],
    externalPolicyFacts: { hard: {}, capabilityExists: {} },
    ...extra,
  } as unknown as TeamPluginConfig
}

interface World {
  readonly root: ReturnType<typeof createTeamProductionRoot>
  readonly domain: TeamDomain
  readonly factory: FakeChildSessionFactory
  readonly base: string
}

/** The production root over a fresh seam; the live layer is the stub glue with
 *  a REAL child-session factory (the one port member admission needs). */
async function world(
  rootSessionId: string,
  blueprintSource: string,
  extra: Record<string, unknown> = {},
): Promise<World> {
  const base = scratchDir(`r136-${rootSessionId}-${Math.random().toString(36).slice(2, 8)}`)
  const seam = new FileStorageSeam(base)
  const domain = await createTeamDomain(seam)
  const config = configFor(rootSessionId, blueprintSource, extra)
  const teamToolsRef = { current: undefined }
  const factory = new FakeChildSessionFactory()
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untyped stub glue (S5A pattern)
  const live: any = createStubBindings({ config, teamToolsRef, domain })
  live.childFactory = factory
  const root = createTeamProductionRoot({
    config,
    domain,
    storageSeam: seam,
    live,
    now: () => NOW,
    teamToolsRef,
    controlServiceRef: { current: undefined },
    legacyInspect: (() => { throw new Error('r136: legacy inspect unused') }) as never,
  })
  return { root, domain, factory, base }
}

function errorOf(error: unknown): { code?: string, message: string, details?: Record<string, unknown> } {
  if (error instanceof Error) {
    const code = (error as unknown as { code?: string }).code
    const details = (error as unknown as { detail?: Record<string, unknown> }).detail
      ?? (error as unknown as { details?: Record<string, unknown> }).details
    return {
      ...(code === undefined ? {} : { code }),
      message: error.message,
      ...(details === undefined ? {} : { details }),
    }
  }
  return { message: String(error) }
}

const durable: {
  positive?: {
    bootError?: string
    members: ReadonlyArray<{ instanceId: string, templateId: string, label: string, lifecycle: string, childSessionId?: string }>
    projectionMembers: ReadonlyArray<{ instanceId: string, templateId: string }>
    factoryCalls: ReadonlyArray<{ templateId: string, label: string }>
    distinctChildren: number
    composition: unknown
    reviewHeldFacts: number
    officerChildSessionId?: string
    bootWarnings: readonly unknown[]
  }
  structural?: {
    bootError?: { code?: string, message: string, details?: Record<string, unknown> }
    teamRow: boolean
    memberRows: number
    childCalls: number
  }
  admission?: {
    bootError?: { code?: string, message: string, details?: Record<string, unknown> }
    teamRow: boolean
    memberRows: number
  }
} = {}

const ROOT_POSITIVE = 'session-r136-825-positive'
{
  const { root, domain, factory, base } = await world(
    ROOT_POSITIVE,
    v5Doc('1', FITTING_QUOTAS),
    // The stock trial installer deliberately does NOT opt the HOST into Alpha.6:
    // the Officer is still the Blueprint's authored reviewer, and the boot must
    // record the config fact that routing is inactive.
  )
  let bootError: string | undefined
  try {
    await root.boot()
  } catch (error) {
    bootError = errorOf(error).message
  }
  const repos = domain.repositories
  const members = repos.memberInstances.list(parseRootSessionId(ROOT_POSITIVE)).map((member) => ({
    instanceId: String(member.instanceId),
    templateId: String(member.templateId),
    label: String(member.label),
    lifecycle: String(member.lifecycle),
    ...(member.childSessionId === undefined ? {} : { childSessionId: String(member.childSessionId) }),
  }))
  const projection = root.projection.project(parseRootSessionId(ROOT_POSITIVE))
  const projectionMembers = (projection.members ?? []).map((member) => ({
    instanceId: String(member.instanceId),
    templateId: String(member.templateId),
  }))
  const officer = members.find((member) => member.templateId === OFFICER_TEMPLATE)
  const composition = decideAlpha6Composition({
    enabled: true,
    blueprintDocumentVersion: 5,
    reviewRouting: { enabled: true, officerTemplateId: OFFICER_TEMPLATE },
    activeMemberTemplateIds: members.map((member) => member.templateId),
    leaderTemplateId: 'leader',
  })
  const bootWarnings = (() => {
    const row = repos.compatibility.get(parseRootSessionId(ROOT_POSITIVE)) as unknown as {
      outcomes?: Record<string, unknown>
    } | undefined
    const warnings = row?.outcomes?.['bootWarnings']
    return Array.isArray(warnings) ? warnings : []
  })()
  durable.positive = {
    ...(bootError === undefined ? {} : { bootError }),
    members,
    projectionMembers,
    factoryCalls: factory.calls.map((call) => ({ templateId: call.templateId, label: call.label })),
    distinctChildren: factory.distinctChildren,
    composition,
    reviewHeldFacts: repos.ledger.list().filter((entry) => String(entry.factType) === 'review-held').length,
    ...(officer?.childSessionId === undefined ? {} : { officerChildSessionId: officer.childSessionId }),
    bootWarnings,
  }
  await root.close()
  destroyDir(base)
}

const ROOT_STRUCTURAL = 'session-r136-825-structural'
{
  const { root, domain, factory, base } = await world(ROOT_STRUCTURAL, v5Doc('2', OFFICERLESS_QUOTAS))
  let bootError: { code?: string, message: string, details?: Record<string, unknown> } | undefined
  try {
    await root.boot()
  } catch (error) {
    bootError = errorOf(error)
  }
  durable.structural = {
    ...(bootError === undefined ? {} : { bootError }),
    teamRow: domain.repositories.teamSessions.get(parseRootSessionId(ROOT_STRUCTURAL)) !== undefined,
    memberRows: domain.repositories.memberInstances.list(parseRootSessionId(ROOT_STRUCTURAL)).length,
    childCalls: factory.calls.length,
  }
  await root.close()
  destroyDir(base)
}

const ROOT_ADMISSION = 'session-r136-825-admission'
{
  const { root, domain, factory, base } = await world(ROOT_ADMISSION, v5Doc('3', FITTING_QUOTAS))
  factory.failNext(new Error('r136 injected child-session failure'))
  let bootError: { code?: string, message: string, details?: Record<string, unknown> } | undefined
  try {
    await root.boot()
  } catch (error) {
    bootError = errorOf(error)
  }
  durable.admission = {
    ...(bootError === undefined ? {} : { bootError }),
    teamRow: domain.repositories.teamSessions.get(parseRootSessionId(ROOT_ADMISSION)) !== undefined,
    memberRows: domain.repositories.memberInstances.list(parseRootSessionId(ROOT_ADMISSION)).length,
  }
  await root.close()
  destroyDir(base)
}

describe('ISSUE #825 — the authored Officer is provisioned AT CREATE', () => {
  it('boots the Team with a REAL Officer row, in the projection, without a hold fact', () => {
    const captured = durable.positive
    expect(captured).toBeDefined()
    expect(captured?.bootError).toBeUndefined()
    const officerRows = (captured?.members ?? []).filter((member) => member.templateId === OFFICER_TEMPLATE)
    expect(officerRows).toHaveLength(1)
    const officer = officerRows[0]
    expect(officer?.instanceId).toMatch(/^inst-/)
    expect(captured?.officerChildSessionId).toMatch(/^session-child-/)
    // The projection carries THAT instance id — not a synthetic id and not a
    // count-only facade.
    expect((captured?.projectionMembers ?? []).filter((member) => member.templateId === OFFICER_TEMPLATE)).toEqual([
      { instanceId: officer?.instanceId, templateId: OFFICER_TEMPLATE },
    ])
    // The officer went through the ONE public creation entrance: exactly one
    // child session was minted.
    expect((captured?.factoryCalls ?? []).filter((call) => call.templateId === OFFICER_TEMPLATE)).toHaveLength(1)
    expect(captured?.distinctChildren).toBe(1)
    // No fabricated hold: a successful create writes no `review-held` fact.
    expect(captured?.reviewHeldFacts).toBe(0)
  })

  it('no longer refuses composition for the officer-count reason', () => {
    expect(durable.positive?.composition).toMatchObject({
      mode: 'alpha6',
      officerTemplateId: OFFICER_TEMPLATE,
      officerInstanceCount: 1,
    })
  })

  it('records the config fact that the host review plane is inactive (stock install)', () => {
    const warnings = durable.positive?.bootWarnings ?? []
    expect(warnings).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'REVIEW_ROUTING_INACTIVE', reason: 'host-opt-in-absent', templateId: OFFICER_TEMPLATE }),
    ]))
  })
})

describe('ISSUE #825 — a Team that cannot admit its Officer is refused LOUDLY', () => {
  it('refuses the structural quota case BEFORE any durable write', () => {
    expect(durable.structural?.bootError?.code).toBe(TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE)
    expect(durable.structural?.bootError?.details?.['reason']).toBe('officer-quota-team-max-instances')
    expect(durable.structural?.teamRow).toBe(false)
    expect(durable.structural?.memberRows).toBe(0)
    expect(durable.structural?.childCalls).toBe(0)
  })

  it('surfaces an admission-time refusal as NOT_ADMITTED and rolls the fresh create back', () => {
    expect(durable.admission?.bootError?.code).toBe(TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)
    expect(durable.admission?.bootError?.details?.['officerTemplateId']).toBe(OFFICER_TEMPLATE)
    expect(durable.admission?.teamRow).toBe(false)
    expect(durable.admission?.memberRows).toBe(0)
  })
})

describe('ISSUE #825 — the config fact is visible on the public compatibility surface', () => {
  it('projects REVIEW_ROUTING_INACTIVE (and the other boot warnings) as remote notices', () => {
    expect(compatibilityNoticesOf({
      bootWarnings: [
        {
          code: 'REVIEW_ROUTING_INACTIVE',
          name: 'review-routing',
          reason: 'host-opt-in-absent',
          templateId: OFFICER_TEMPLATE,
          blueprintRevision: '1',
          sessionId: '',
          detail: 'the Officer is provisioned; no review plane exists',
        },
        { code: 'SOME_OTHER_FACT', name: 'other' },
      ],
    })).toEqual([
      {
        code: 'REVIEW_ROUTING_INACTIVE',
        name: 'review-routing',
        reason: 'host-opt-in-absent',
        templateId: OFFICER_TEMPLATE,
        blueprintRevision: '1',
        sessionId: '',
        detail: 'the Officer is provisioned; no review plane exists',
      },
      { code: 'SOME_OTHER_FACT', name: 'other' },
    ])
  })

  it('never lets a malformed notice through (defensive: no code = dropped, no crash)', () => {
    expect(compatibilityNoticesOf({ bootWarnings: [null, 7, ['x'], { name: 'no-code' }, { code: 42 }] })).toEqual([])
    expect(compatibilityNoticesOf({})).toEqual([])
    expect(compatibilityNoticesOf({ bootWarnings: 'not-an-array' })).toEqual([])
  })

  it('is a statement only: the verdict status/counts are not part of the projection', () => {
    const notices = compatibilityNoticesOf({
      counts: { pass: 0, warning: 0, fatal: 0, unackedWarning: 0, staleAcknowledgement: 0 },
      bootWarnings: [{ code: 'REVIEW_ROUTING_INACTIVE', reason: 'host-opt-in-absent' }],
    })
    expect(notices).toEqual([{ code: 'REVIEW_ROUTING_INACTIVE', reason: 'host-opt-in-absent' }])
    expect(JSON.stringify(notices)).not.toContain('status')
  })
})

// Keep the parsed blueprint identity reachable for the type checker (the v5
// document is parsed by the real root, not here).
void parseBlueprintId
void parseTemplateId
