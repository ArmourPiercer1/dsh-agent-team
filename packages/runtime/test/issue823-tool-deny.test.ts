/**
 * issue823-tool-deny.test.ts — issue #823 (round 132), LAYERS 1 + 3.
 *
 * LAYER 1 (authoring-time refusal, reachable through the GUI's pre-create
 * path): `intent.probe` evaluates the requested blueprint's `builtinToolDeny`
 * against the REAL observed denyable surface. An un-denyable name is a
 * complete:true FATAL on the SAME compatibility result the GUI renders,
 * before any boot — never the pre-fix "probe passes, boot dies" sequence.
 *
 * LAYER 3 (truthful, self-healing readiness): a failed boot answers every
 * refused non-catalog method with `boot failed: <code> <detail>` under the
 * frozen `internal-error` envelope, and the next such call gets ONE bounded
 * re-boot. The call is served only if readiness truly became `ready`.
 *
 * The real `createS6RemotePorts` / `createS6RemoteRegistration` are driven
 * here (no wire fakes beyond the connection seam and the readiness state).
 */
import { describe, expect, it } from 'vitest'

import {
  createS6RemotePorts,
  createS6RemoteRegistration,
} from '../src/plugin/s6-remote.js'
import type { S6RemoteOptions, RemoteReadinessFailure } from '../src/plugin/s6-remote.js'
import { createBlueprintCatalog } from '../../domain/blueprint/src/index.js'
import type { TeamBlueprint } from '../../domain/blueprint/src/index.js'
import { COMPATIBILITY_STATUS } from '../../domain/compatibility/src/index.js'
import type { CompatibilityResult } from '../../domain/compatibility/src/index.js'
import { TOOL_DENY_REFUSAL_CODES, TOOL_DENY_REASONS } from '../src/plugin/vnext/tool-deny-admission.mjs'

const ROOT = 'session-issue823'

/** A minimal parsed blueprint carrying a selective leader deny list. */
function blueprintWithDeny(blueprintId: string, deny: readonly string[]): TeamBlueprint {
  return {
    schemaVersion: 5,
    blueprintId,
    revision: '1' as unknown as number,
    contentHash: `sha256:${'0'.repeat(64)}`,
    leader: {
      templateId: 'leader',
      persona: 'You lead.',
      capabilities: { mode: 'selective', builtinToolDeny: [...deny] },
    },
    members: [],
    requirements: [],
  } as unknown as TeamBlueprint
}

function portsFor(blueprint: TeamBlueprint, surface: object | null) {
  return createS6RemotePorts({
    rootSessionId: ROOT,
    catalog: createBlueprintCatalog([blueprint]),
    blueprint,
    environmentFacts: () => [],
    denyableToolSurface: () => surface,
  } as unknown as S6RemoteOptions)
}

const surface = {
  denyable: new Set(['shell', 'web']),
  scopeOnly: new Set(['subagent']),
  complete: true,
}

const probe = async (
  ports: ReturnType<typeof portsFor>,
  blueprint: TeamBlueprint,
): Promise<CompatibilityResult> =>
  (await ports.intent.probe(String(blueprint.blueprintId), 1, [])) as unknown as CompatibilityResult

// --- LAYER 1 -----------------------------------------------------------------

const badBlueprint = blueprintWithDeny('issue823-bad', ['subagent', 'pwsh'])
// The SAME name denied by TWO templates: the compatibility feed refuses
// duplicate (domain, subject) facts, so the unavailable-surface fact is
// de-duplicated while the per-template FATAL requirements stay.
const twoTemplateBad = {
  ...badBlueprint,
  blueprintId: 'issue823-bad-two',
  members: [{
    templateId: 'worker',
    displayName: 'Worker',
    persona: 'You work.',
    capabilities: { mode: 'selective', builtinToolDeny: ['subagent', 'pwsh'] },
  }],
} as unknown as TeamBlueprint
const goodBlueprint = blueprintWithDeny('issue823-good', ['shell'])
const badProbe = await probe(portsFor(badBlueprint, surface), badBlueprint)
const noSurfaceProbe = await probe(portsFor(badBlueprint, null), badBlueprint)
const twoTemplateNoSurface = await probe(portsFor(twoTemplateBad, null), twoTemplateBad)
const goodProbe = await probe(portsFor(goodBlueprint, surface), goodBlueprint)

// --- LAYER 3 -----------------------------------------------------------------

/** Mount one registration and return the handler the host would receive. */
function mount(options: {
  readiness: () => 'starting' | 'ready' | 'failed'
  failure?: () => RemoteReadinessFailure | undefined
  retry?: () => Promise<void>
}): (endpoint: string, payload: unknown) => Promise<Record<string, unknown>> {
  const ports = portsFor(goodBlueprint, surface)
  const registration = createS6RemoteRegistration(
    ports,
    (() => ({ kind: 'human', fromHumanId: 'operator' })) as never,
    undefined,
    options.readiness,
    undefined,
    options.failure,
    options.retry,
  )
  let handler: ((endpoint: string, payload: unknown) => Promise<Record<string, unknown>>) | undefined
  registration({
    rpc: {
      handle: (_channel: string, next: (endpoint: string, payload: unknown) => Promise<Record<string, unknown>>) => {
        handler = next
        return () => {}
      },
    },
  } as never)
  if (handler === undefined) throw new Error('issue823 guard: the registration did not mount a handler')
  return handler
}

const FAILURE = { code: TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME, detail: 'subagent (TOOL_DENY_UNKNOWN_NAME)' }
let retryCalls = 0
const failedHandler = mount({
  readiness: () => 'failed',
  failure: () => FAILURE,
  retry: async () => {
    retryCalls += 1
    // The retry does NOT succeed here: the row stays failed and the call must
    // still be refused with the typed cause.
  },
})
const refused = await failedHandler('compatibility.get', { rootSessionId: ROOT })

let readyAfterRetry = false
const recoveredHandler = mount({
  readiness: () => (readyAfterRetry ? 'ready' : 'failed'),
  failure: () => FAILURE,
  retry: async () => {
    readyAfterRetry = true
  },
})
const recovered = await recoveredHandler('compatibility.get', { rootSessionId: ROOT })

describe('issue #823 — authoring refusal and truthful readiness', () => {
  it('A1: an un-denyable name is a TYPED FATAL before any boot, with name + reason', () => {
    expect(badProbe.status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    const rows = badProbe.requirements
    const denied = rows.filter((row) => row.requirementId.startsWith('builtinToolDeny:'))
    expect(denied.length).toBe(2)
    const text = denied.map((row) => String(row.detail)).join(' | ')
    expect(text.includes(TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)).toBe(true)
    expect(text.includes(TOOL_DENY_REASONS.SCOPE_TOOL)).toBe(true)
    expect(text.includes(TOOL_DENY_REASONS.NOT_LOADED)).toBe(true)
  })

  it('A2: an unobservable surface is refused, never passed', () => {
    expect(noSurfaceProbe.status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    const text = noSurfaceProbe.requirements.map((row) => String(row.detail)).join(' | ')
    expect(text.includes(TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)).toBe(true)
  })

  it('A2b: the same name in two templates does not produce duplicate facts', () => {
    expect(twoTemplateNoSurface.status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    const denied = twoTemplateNoSurface.requirements.filter((row) =>
      row.requirementId.startsWith('builtinToolDeny:'))
    expect(denied.length).toBe(4)
  })

  it('A3: a denyable name still passes the same probe (no blanket refusal)', () => {
    expect(goodProbe.status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    expect(goodProbe.requirements.some((row) => row.requirementId.startsWith('builtinToolDeny:'))).toBe(false)
  })

  it('R1: a failed row answers with boot failed: <code> <detail> on a refused method', () => {
    const error = refused['error'] as Record<string, unknown>
    expect(refused['ok']).toBe(false)
    expect(error['code']).toBe('internal-error')
    expect(String(error['message']).includes(`boot failed: ${FAILURE.code} ${FAILURE.detail}`)).toBe(true)
    expect((error['details'] as Record<string, unknown>)['reason']).toBe('runtime-not-ready')
    expect(retryCalls).toBe(1)
  })

  it('R2: the bounded retry serves the call only when readiness really reaches ready', () => {
    const error = recovered['error'] as Record<string, unknown> | undefined
    expect(recovered['ok']).toBe(false)
    // It was NOT the readiness refusal any more: the dispatcher ran after the
    // retry flipped readiness, and failed on its own missing port.
    expect(String(error?.['message'] ?? '').includes('is unavailable while the team runtime is not ready')).toBe(false)
  })
})
