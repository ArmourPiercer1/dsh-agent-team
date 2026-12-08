/**
 * tool-deny-surface.test.mjs — round 169 / issue #838: the denyable surface is
 * observable from a preset STANDING scope before any agent binds.
 *
 * THE CLAIM UNDER TEST: on a FRESH process (no agent observation in the
 * module's memory) the public `agentPresets.acquireScope(id)` seam yields a
 * scope whose `toolSurfaceNames()` read is exactly what `tools.restrict({deny})`
 * accepts — `global ∪ that preset's visible tools`. The leader and member
 * presets are read PER ROLE, so a name denyable for one role but not the other
 * never collapses into a false PASS. The observation is tagged
 * `source: 'declared'` + the preset id, and a name the standing scope cannot
 * see (a Team own-scope tool, or a name simply not loaded) is refused with
 * `NOT_LOADED` — NOT synthesised.
 *
 * The world uses the REAL pinned `@deepseek-ai/dsh-tools` ToolRuntime and the
 * real `@deepseek-ai/dsh-scope` package; only the `agentPresets` service is a
 * double (the registry would also mount real preset documents — irrelevant here,
 * and its `acquireScope` contract is `{ key } & AsyncDisposable`, which is what
 * the double returns around real scopes).
 *
 * Run: node --test packages/runtime/test/tool-deny-surface.test.mjs
 */
import assert from 'node:assert/strict'
import { after, test } from 'node:test'

import { Context } from '@deepseek-ai/cordis'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { createScope, scopeOf } from '@deepseek-ai/dsh-scope'

import {
  observeAgentDenyableSurface,
  observeDeclaredDenyableSurfaces,
  observePresetDenyableSurface,
  observedDenyableSurface,
  recordDenyableSurface,
} from '../src/plugin/vnext/tool-deny-surface.mjs'
import {
  TOOL_DENY_REASONS,
  TOOL_DENY_REFUSAL_CODES,
  assessBuiltinToolDeny,
} from '../src/plugin/vnext/tool-deny-admission.mjs'

const tool = (name) => ({
  name,
  description: name,
  parameters: {},
  output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
  async execute() {
    return name
  },
})

// --- ONE real host world -----------------------------------------------------
const ctx = new Context()
await ctx.plugin(SystemPrompt)
await ctx.plugin(ToolRuntime)
ctx.tools.register(tool('global_echo'))

/** role -> { key, presetId } for the two real standing scopes. */
const standing = {}
await ctx.plugin(
  Object.assign(
    (inner) => {
      const leaderScope = createScope(inner, {})
      standing.leader = { key: scopeOf(leaderScope.ctx), presetId: 'preset/leader' }
      leaderScope.ctx.tools.register(tool('leader_write'))
      leaderScope.ctx.tools.register(tool('leader_read_image'))

      const memberScope = createScope(inner, {})
      standing.member = { key: scopeOf(memberScope.ctx), presetId: 'preset/member' }
      memberScope.ctx.tools.register(tool('member_bash'))

      // An AGENT scope joined to the leader standing scope: its OWN-scope tool
      // is visible to the agent but is NOT denyable (`tools.restrict` masks
      // inherited registrations only).
      const agentScope = createScope(inner, {})
      const agentKey = scopeOf(agentScope.ctx)
      agentScope.ctx.tools.register(tool('team_own_scope_tool'))
      standing.agent = { key: agentKey }
    },
    { inject: ['tools'] },
  ),
)

/** A double of the public service: `acquireScope` returns a real scope lease. */
function fakeAgentPresets({ defaultId = 'preset/leader', reject = undefined } = {}) {
  const calls = []
  return {
    service: {
      defaultId,
      async acquireScope(id) {
        calls.push(id)
        if (reject !== undefined) throw new Error(reject)
        const chosen = id === 'preset/member' ? standing.member : standing.leader
        if (chosen === undefined) throw new Error(`unknown preset '${id}'`)
        return {
          key: chosen.key,
          async [Symbol.asyncDispose]() {},
        }
      },
    },
    calls,
  }
}

const surfaceOf = (names) => ({
  denyable: new Set(names),
  scopeOnly: new Set(),
  complete: true,
})

after(async () => {
  await ctx.fiber.dispose()
})

test('(i) a preset standing-scope read is global ∪ that preset\'s tools', () => {
  const surface = observePresetDenyableSurface(ctx.tools, standing.leader.key)
  assert.equal(surface.complete, true)
  assert.deepEqual([...surface.denyable].sort(), ['global_echo', 'leader_read_image', 'leader_write'])
  assert.deepEqual([...surface.global].sort(), ['global_echo'])
  // The member preset carries a DIFFERENT set: no collapse is acceptable.
  const memberSurface = observePresetDenyableSurface(ctx.tools, standing.member.key)
  assert.deepEqual([...memberSurface.denyable].sort(), ['global_echo', 'member_bash'])
})

test('(ii) an own-scope-only name is absent from the standing-scope surface', () => {
  const surface = observePresetDenyableSurface(ctx.tools, standing.leader.key)
  assert.equal(surface.denyable.has('team_own_scope_tool'), false)
  assert.equal(surface.scopeOnly.has('team_own_scope_tool'), false)
})

test('(iii) the declared observation is complete, source:declared, per role + preset id', async () => {
  const tools = ctx.tools
  const { service } = fakeAgentPresets()
  const view = await observeDeclaredDenyableSurfaces(tools, {
    acquireScope: (id) => service.acquireScope(id),
    defaultId: 'preset/leader',
    rootPresetId: 'preset/leader',
    memberPresetId: 'preset/member',
  })
  assert.equal(view.complete, true)
  assert.equal(view.source, 'declared')
  assert.equal(view.roles.leader.source, 'declared')
  assert.equal(view.roles.leader.presetId, 'preset/leader')
  assert.equal(view.roles.member.presetId, 'preset/member')
  assert.deepEqual([...view.roles.leader.denyable].sort(), ['global_echo', 'leader_read_image', 'leader_write'])
  assert.deepEqual([...view.roles.member.denyable].sort(), ['global_echo', 'member_bash'])
})

test('(iv) assessBuiltinToolDeny admits a preset-scope name and refuses a not-loaded one', () => {
  const leaderBlueprint = {
    blueprintId: 'r169-leader',
    leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: ['leader_write'] } },
    members: [],
  }
  const leaderSurface = surfaceOf(['global_echo', 'leader_write', 'leader_read_image'])
  leaderSurface.source = 'declared'
  const admitted = assessBuiltinToolDeny(leaderBlueprint, {
    ...leaderSurface,
    roles: { leader: leaderSurface },
  })
  assert.equal(admitted.ok, true, admitted.detail ?? '')

  const absentBlueprint = {
    blueprintId: 'r169-absent',
    leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: ['not_loaded_here'] } },
    members: [],
  }
  const refused = assessBuiltinToolDeny(absentBlueprint, {
    ...leaderSurface,
    roles: { leader: leaderSurface },
  })
  assert.equal(refused.ok, false)
  assert.equal(refused.code, TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)
  assert.equal(refused.refusals[0].reason, TOOL_DENY_REASONS.NOT_LOADED)
})

test('(v) an own-scope-only name stays NOT_LOADED (never a false SCOPE_TOOL/PASS)', async () => {
  // Standing scope cannot see the agent's own-scope tool, so the honest reason
  // is "not loaded" and the refusal class is unchanged (UNKNOWN_NAME).
  const view = observedDenyableSurface(ctx.tools)
  const blueprint = {
    blueprintId: 'r169-own',
    leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: ['team_own_scope_tool'] } },
    members: [],
  }
  const assessment = assessBuiltinToolDeny(blueprint, view)
  assert.equal(assessment.ok, false)
  assert.equal(assessment.code, TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)
  assert.equal(assessment.refusals[0].reason, TOOL_DENY_REASONS.NOT_LOADED)
})

test('(vi) per-role surfaces never produce a false PASS when the presets differ', async () => {
  const tools = ctx.tools
  const view = observedDenyableSurface(tools)
  // `leader_write` is denyable for the LEADER role only.
  const blueprint = {
    blueprintId: 'r169-per-role',
    leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: ['leader_write'] } },
    members: [{
      templateId: 'worker',
      capabilities: { mode: 'selective', builtinToolDeny: ['leader_write'] },
    }],
  }
  const assessment = assessBuiltinToolDeny(blueprint, view)
  assert.equal(assessment.ok, false)
  const memberRefusal = assessment.refusals.find((entry) => entry.templateId === 'worker')
  assert.notEqual(memberRefusal, undefined)
  assert.equal(memberRefusal.code, TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)
  assert.equal(memberRefusal.reason, TOOL_DENY_REASONS.NOT_LOADED)
  const leaderRefusal = assessment.refusals.find((entry) => entry.templateId === 'leader')
  assert.equal(leaderRefusal, undefined)
})

test('(vii) a rejecting acquireScope fails closed (incomplete role, refusal preserved)', async () => {
  const tools = ctx.tools
  const rejecting = fakeAgentPresets({ reject: 'registry unavailable' })
  const view = await observeDeclaredDenyableSurfaces(tools, {
    acquireScope: (id) => rejecting.service.acquireScope(id),
    defaultId: 'preset/leader',
    rootPresetId: 'preset/leader',
    memberPresetId: 'preset/member',
  })
  assert.notEqual(view, null)
  assert.equal(view.complete, false)
  assert.equal(view.roles.leader.complete, false)
  const blueprint = {
    blueprintId: 'r169-reject',
    leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: ['leader_write'] } },
    members: [],
  }
  const assessment = assessBuiltinToolDeny(blueprint, view)
  assert.equal(assessment.ok, false)
  assert.equal(assessment.code, TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)
})

test('(viii) an agent observation wins over a declared one (byte-identical flat shape)', () => {
  const tools = ctx.tools
  recordDenyableSurface(tools, observeAgentDenyableSurface(tools, standing.agent.key))
  // Pre-round-169 behavior: the module's flat answer for the same service.
  const flat = observedDenyableSurface(tools)
  assert.equal(flat.roles, undefined)
  assert.equal(flat.complete, true)
  assert.equal(flat.denyable.has('team_own_scope_tool'), true)
})
