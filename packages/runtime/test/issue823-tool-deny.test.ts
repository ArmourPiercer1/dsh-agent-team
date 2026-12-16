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
import {
  observeAgentDenyableSurface,
  observeDeclaredDenyableSurfaces,
} from '../src/plugin/vnext/tool-deny-surface.mjs'
import { Context as FreshContext } from '@deepseek-ai/cordis'
import { mountHostToolExecutor } from '../src/plugin/vnext/tool-executor-mount.mjs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { hostSystemPromptPlugin } from '../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import { createScope, scopeOf } from '@deepseek-ai/dsh-scope'
import { applyBuiltInToolDeny } from '../../tools/src/index.js'
import { computeMcpFaceDenyNames, sameMcpFaceDenySet } from '../src/plugin/vnext/mcp-face-lane.mjs'
import { MCP_RESOURCE_COMPANION_TOOL_NAMES, isMcpAsyncSurfaceName, toolSurfaceNames } from '../src/plugin/vnext/tool-surface.mjs'

const SystemPrompt = await hostSystemPromptPlugin(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'))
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


// --- ROUND 169 (issue #838): the FRESH-process declared surface ---------------
//
// A fresh host process has no agent observation, so the synchronous memory read
// is null. Round 169 fills it LAZILY from the configured preset STANDING scopes
// (the public `agentPresets.acquireScope` seam) before the SAME assessment
// runs. These arms drive that async probe option with a REAL pinned ToolRuntime
// world and a double of only the registry seam. The surface a declared read
// produces is the real one: global ∪ that preset's visible tools.

const freshTool = (name: string) => ({
  name,
  description: name,
  parameters: {},
  output: { schema: { type: 'string' }, render: (_args: unknown, value: unknown) => [{ type: 'text', text: value }] },
  async execute() { return name },
})

const freshWorld = await (async () => {
  const ctx = new FreshContext()
  await ctx.plugin(SystemPrompt as Parameters<typeof ctx.plugin>[0], {})
  await ctx.plugin(ToolRuntime as Parameters<typeof ctx.plugin>[0], {})
  await mountHostToolExecutor({ scope: ctx, tools: ctx.get('tools') as object })
  ctx.tools.register(freshTool('global_echo') as never)
  let rootKey: unknown
  let memberKey: unknown
  await ctx.plugin((Object.assign((inner: FreshContext) => {
    const root = createScope(inner, {})
    rootKey = scopeOf(root.ctx)
    root.ctx.tools.register(freshTool('preset_write') as never)
    const member = createScope(inner, {})
    memberKey = scopeOf(member.ctx)
    member.ctx.tools.register(freshTool('member_only') as never)
  }, { inject: ['tools'] })) as Parameters<typeof ctx.plugin>[0], {})
  return {
    ctx,
    acquireScope: async (id: string) => {
      if (id === 'preset/member') return { key: memberKey, async [Symbol.asyncDispose]() {} }
      if (id === 'preset/leader') return { key: rootKey, async [Symbol.asyncDispose]() {} }
      throw new Error(`unknown preset '${id}'`)
    },
  }
})()

/**
 * A fresh provider: the sync memory claims NOTHING (no agent observation), so
 * the probe MUST go through the async declared-scope step.
 */
function freshPorts(blueprint: TeamBlueprint, ensure: S6RemoteOptions['ensureDenyableToolSurface']) {
  return createS6RemotePorts({
    rootSessionId: ROOT,
    catalog: createBlueprintCatalog([blueprint]),
    blueprint,
    environmentFacts: () => [],
    denyableToolSurface: () => null,
    ensureDenyableToolSurface: ensure,
  } as unknown as S6RemoteOptions)
}

const declaredEnsure = () =>
  observeDeclaredDenyableSurfaces(freshWorld.ctx.tools, {
    acquireScope: freshWorld.acquireScope,
    defaultId: 'preset/leader',
    rootPresetId: 'preset/leader',
    memberPresetId: 'preset/member',
  })

const presetDenyBlueprint = blueprintWithDeny('issue823-fresh-preset', ['preset_write'])
const absentDenyBlueprint = blueprintWithDeny('issue823-fresh-absent', ['not_loaded_here'])
const rejectedEnsure = () =>
  observeDeclaredDenyableSurfaces(freshWorld.ctx.tools, {
    acquireScope: async () => { throw new Error('registry unavailable') },
    defaultId: 'preset/leader',
    rootPresetId: 'preset/leader',
    memberPresetId: 'preset/member',
  })
const rejectedDenyBlueprint = blueprintWithDeny('issue823-fresh-rejected', ['preset_write'])

const freshPresetProbe = await probe(freshPorts(presetDenyBlueprint, declaredEnsure), presetDenyBlueprint)
const freshAbsentProbe = await probe(freshPorts(absentDenyBlueprint, declaredEnsure), absentDenyBlueprint)
const freshRejectedProbe = await probe(freshPorts(rejectedDenyBlueprint, rejectedEnsure), rejectedDenyBlueprint)

describe('issue #838 / round 169 — the declared surface before any agent binds', () => {
  it('R169-1: a FRESH provider passes a deny name present in the configured preset', () => {
    expect(freshPresetProbe.status).not.toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    expect(freshPresetProbe.requirements.some((row) =>
      row.requirementId.startsWith('builtinToolDeny:'))).toBe(false)
  })

  it('R169-2: a FRESH provider is still FATAL for a name absent from the preset', () => {
    expect(freshAbsentProbe.status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    const text = freshAbsentProbe.requirements.map((row) => String(row.detail)).join(' | ')
    expect(text.includes(TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)).toBe(true)
    expect(text.includes(TOOL_DENY_REASONS.NOT_LOADED)).toBe(true)
  })

  it('R169-3: a rejecting acquireScope keeps the surface incomplete and refuses', () => {
    expect(freshRejectedProbe.status).toBe(COMPATIBILITY_STATUS.BLOCKED_FATAL)
    const text = freshRejectedProbe.requirements.map((row) => String(row.detail)).join(' | ')
    expect(text.includes(TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)).toBe(true)
  })
})

// --- ISSUE #846 (2): the static `capabilities.mcp` cell on the MCP FACE -------
//
// WHY THIS LIVES IN THE REAL-CORDIS FILE. The defect is not "the policy was
// not read" — it was read and applied to the servers the glue MOUNTS itself.
// The defect is that a template `mcp: deny` (or a narrow allow-list) had no
// effect on servers an AgentPreset bundles and mounts on its own: those tools
// were on the model-visible surface and fully callable (measured: an Officer
// with `mcp: deny` still called `paper_fetch` / `scansci_pdf`). The fix is a
// FACE mask through the public `tools.restrict({ deny })` seam, so the proof
// needs the REAL pinned ToolRuntime scope machinery (inherited preset names,
// restrictable set), not a flat double.
//
// The world below is the production layering in miniature: a global tool, a
// PRESET standing scope carrying two MCP servers' tools, and an AGENT scope
// parented to that preset (exactly `bindScopeParent`'s shape — the reason the
// names are inheritable/restrictable for the agent at all).

const faceTool = (name: string) => ({
  name,
  description: name,
  parameters: {},
  output: { schema: { type: 'string' }, render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }] },
  async execute() { return name },
})

// Every operation runs INSIDE the injected plugin callback — the same
// execution position as the product glue (a runtime plugin that declares
// `tools`). cordis 4 refuses a service reach from a context that has no such
// declaration, so doing this from module scope would be a fixture artefact, not
// a fact about the product.
const face = await (async () => {
  const ctx = new FreshContext()
  await ctx.plugin(SystemPrompt as Parameters<typeof ctx.plugin>[0], {})
  await ctx.plugin(ToolRuntime as Parameters<typeof ctx.plugin>[0], {})
  await mountHostToolExecutor({ scope: ctx, tools: ctx.get('tools') as object })
  const out: Record<string, unknown> = {}
  await ctx.plugin((Object.assign((inner: FreshContext) => {
    inner.tools.register(faceTool('global_echo') as never)
    // The PRESET standing scope carries the two preset-bundled MCP servers and
    // one ordinary preset tool — the exact shape a template `mcp: deny` used to
    // leave callable.
    const presetKey = {}
    const preset = createScope(inner, presetKey)
    preset.ctx.tools.register(faceTool('mcp__paper_fetch__get') as never)
    preset.ctx.tools.register(faceTool('mcp__paper_fetch__search') as never)
    preset.ctx.tools.register(faceTool('mcp__scansci_pdf__read') as never)
    preset.ctx.tools.register(faceTool('preset_write') as never)
    const agentKey = {}
    const agent = createScope(inner, agentKey, { parent: presetKey })
    // The scope KEY is what the host's public readers take — passing the scoped
    // Context reads only the inherited-global half (measured: `['g']`), which
    // would under-report the surface this test is about.
    const surface = () => [...(toolSurfaceNames(inner.tools, agentKey) ?? [])].sort()
    const denyable = [...observeAgentDenyableSurface(inner.tools, agentKey).denyable]

    out['denyable'] = denyable
    out['surfaceBefore'] = surface()
    out['denyAll'] = computeMcpFaceDenyNames({ mode: 'selective', policy: { kind: 'deny' }, surfaceNames: denyable })
    out['allowOne'] = computeMcpFaceDenyNames({ mode: 'selective', policy: { kind: 'allow', items: ['paper_fetch'] }, surfaceNames: denyable })
    out['allowAll'] = computeMcpFaceDenyNames({ mode: 'selective', policy: { kind: 'allow', items: ['*'] }, surfaceNames: denyable })
    out['legacy'] = computeMcpFaceDenyNames({ mode: 'legacy', policy: { kind: 'deny' }, surfaceNames: denyable })

    // The REAL application the glue performs for `mcp: deny`, then a re-read.
    const denyAll = out['denyAll'] as readonly string[]
    const disposer = denyAll.length === 0 ? null : applyBuiltInToolDeny(agent.ctx, denyAll)
    out['disposerIsReal'] = typeof (disposer as { dispose?: unknown } | null)?.dispose === 'function'
    out['surfaceDenyAll'] = surface()

    // The narrow allow-list, on a FRESH agent scope over the SAME preset: only
    // the server the template names survives.
    const allowKey = {}
    const allowAgent = createScope(inner, allowKey, { parent: presetKey })
    applyBuiltInToolDeny(allowAgent.ctx, out['allowOne'] as readonly string[])
    out['surfaceAllowOne'] = [...(toolSurfaceNames(inner.tools, allowKey) ?? [])].sort()
  }, { inject: ['tools'] })) as Parameters<typeof ctx.plugin>[0], {})
  return out
})()

const faceDenyAll = face['denyAll'] as readonly string[]
const faceAllowOne = face['allowOne'] as readonly string[]
const faceAllowAll = face['allowAll'] as readonly string[]
const faceLegacy = face['legacy'] as readonly string[]
const faceSurfaceBefore = face['surfaceBefore'] as readonly string[]
const faceSurfaceDenyAll = face['surfaceDenyAll'] as readonly string[]
const faceSurfaceAllowOne = face['surfaceAllowOne'] as readonly string[]

describe('issue #846 (2) — the mcp capability cell governs preset-bundled MCP tools (the FACE mask)', () => {
  it('#846-2a deny: every MCP public name is selected, and nothing else', () => {
    expect([...faceDenyAll].sort()).toEqual([
      'mcp__paper_fetch__get',
      'mcp__paper_fetch__search',
      'mcp__scansci_pdf__read',
    ])
    // The non-MCP names (global + preset base tools) are never in this set.
    expect(faceDenyAll.includes('global_echo')).toBe(false)
    expect(faceDenyAll.includes('preset_write')).toBe(false)
  })

  it('#846-2b the REAL tools.restrict masks the preset servers on the agent surface (they were visible before)', () => {
    expect(faceSurfaceBefore).toContain('mcp__paper_fetch__get')
    expect(faceSurfaceBefore).toContain('mcp__scansci_pdf__read')
    expect(faceSurfaceBefore).toContain('preset_write')
    expect(faceSurfaceDenyAll).not.toContain('mcp__paper_fetch__get')
    expect(faceSurfaceDenyAll).not.toContain('mcp__paper_fetch__search')
    expect(faceSurfaceDenyAll).not.toContain('mcp__scansci_pdf__read')
    // Least surprise: the deny names ONLY the MCP namespace; the rest of the
    // inherited surface is untouched.
    expect(faceSurfaceDenyAll).toContain('preset_write')
    expect(faceSurfaceDenyAll).toContain('global_echo')
    expect(face['disposerIsReal']).toBe(true)
  })

  it('#846-2c allow [name]: only the named server survives; the unnamed ones are masked', () => {
    expect([...faceAllowOne].sort()).toEqual(['mcp__scansci_pdf__read'])
    expect(faceSurfaceAllowOne).toContain('mcp__paper_fetch__get')
    expect(faceSurfaceAllowOne).toContain('mcp__paper_fetch__search')
    expect(faceSurfaceAllowOne).not.toContain('mcp__scansci_pdf__read')
  })

  it('#846-2d allow [*] and the legacy mode select NOTHING (no regression for allow-all / capabilities-less templates)', () => {
    expect(faceAllowAll).toEqual([])
    expect(faceLegacy).toEqual([])
  })

  it('#846-2e a server the glue\'s OWN mount lane decides is never masked here (the durable facet owns it)', () => {
    const denyable = face['denyable'] as readonly string[]
    expect(computeMcpFaceDenyNames({
      mode: 'selective',
      policy: { kind: 'deny' },
      surfaceNames: denyable,
      governedServers: ['paper_fetch'],
    })).toEqual(['mcp__scansci_pdf__read'])
    expect(computeMcpFaceDenyNames({
      mode: 'selective',
      policy: { kind: 'allow', items: ['paper_fetch'] },
      surfaceNames: denyable,
      governedServers: ['scansci_pdf'],
    })).toEqual([])
  })

  it('#846-2f the deny set identity used by the request-boundary re-apply is order-insensitive', () => {
    expect(sameMcpFaceDenySet(['a', 'b'], ['b', 'a'])).toBe(true)
    expect(sameMcpFaceDenySet(['a', 'b'], ['a'])).toBe(false)
    expect(sameMcpFaceDenySet([], [])).toBe(true)
  })
})

describe('#845 — the native-mount surface filter ignores the MCP lane\'s async names', () => {
  // Round-191 live witness W1 (tests/kits/r191-mcp-face-live/, RESULT.md): with
  // ONE row-configured MCP server and nothing else MCP-shaped, the member's
  // native shadow was invalidated with `uncovered=[]` because the async
  // handshake also brought the mcp-resources trio onto the surface. The three
  // names are registered by the host package the moment a scope gets its FIRST
  // MCP provider -- i.e. after the baseline read -- so they belong to the MCP
  // lane, exactly like `mcp__<server>__<raw>`.
  it('#845-1 the predicate names the trio and the public MCP names, nothing else', () => {
    for (const name of MCP_RESOURCE_COMPANION_TOOL_NAMES) expect(isMcpAsyncSurfaceName(name)).toBe(true)
    expect(MCP_RESOURCE_COMPANION_TOOL_NAMES).toEqual([
      'list_mcp_resources',
      'list_mcp_resource_templates',
      'read_mcp_resource',
    ])
    expect(isMcpAsyncSurfaceName('mcp__paper_fetch__search')).toBe(true)
    expect(isMcpAsyncSurfaceName('bash')).toBe(false)
    expect(isMcpAsyncSurfaceName('read')).toBe(false)
    expect(isMcpAsyncSurfaceName('mcp_list_servers')).toBe(false)
    expect(isMcpAsyncSurfaceName(undefined)).toBe(false)
    expect(isMcpAsyncSurfaceName(42)).toBe(false)
  })

  it('#845-2 the diff the mount performs is empty for an async MCP arrival, non-empty for a native one', () => {
    // Same shape as realm-lane.mjs `surfaceNow()` / mount.ts `surfaceLater()`.
    const filtered = (names: readonly string[]) => new Set(names.filter((name) => !isMcpAsyncSurfaceName(name)))
    const before = filtered(['bash', 'read', 'team_report'])
    const afterAsync = filtered([...before, 'mcp__paper_fetch__search', ...MCP_RESOURCE_COMPANION_TOOL_NAMES])
    const added = [...afterAsync].filter((name) => !before.has(name))
    const removed = [...before].filter((name) => !afterAsync.has(name))
    expect(added).toEqual([])
    expect(removed).toEqual([])
    // CONTROL: a real native tool arriving is still a changed surface.
    const afterNative = filtered([...before, 'bash', 'write'])
    expect([...afterNative].filter((name) => !before.has(name))).toEqual(['write'])
    // CONTROL: an MCP name leaving the scope is filtered too, not a removal.
    const afterGone = filtered(['bash', 'read', 'team_report', 'mcp__paper_fetch__search'])
    expect([...afterGone]).toEqual(['bash', 'read', 'team_report'])
  })
})
