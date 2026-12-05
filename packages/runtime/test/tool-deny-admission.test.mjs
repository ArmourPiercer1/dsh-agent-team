/**
 * tool-deny-admission.test.mjs — issue #823 (round 132), LAYERS 1 + 2.
 *
 * These arms pin the shared decision the authoring gate and the boot glue both
 * consume:
 *
 *   - a name in the denyable surface is admitted, verbatim;
 *   - a name visible only in the agent's OWN scope is refused as
 *     `preset/agent-scope tool: not denyable here` (tools.restrict() masks
 *     inherited tools, not own-scope registrations);
 *   - a name the profile never loaded is refused as `not loaded in this profile`;
 *   - an unobservable surface refuses with `TOOL_DENY_SURFACE_UNAVAILABLE`
 *     (never a pass), and an empty deny list needs no surface at all;
 *   - the BOOT partition drops exactly the un-denyable names, keeps the
 *     rest, dedupes, and never throws — the difference between "one stale
 *     name" and "the whole row cannot boot".
 *
 * Run: node --test packages/runtime/test/tool-deny-admission.test.mjs
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  TOOL_DENY_REFUSAL_CODES,
  TOOL_DENY_REASONS,
  assessBuiltinToolDeny,
  builtinToolDenyEntries,
  classifyToolDenyName,
  partitionBuiltinToolDeny,
} from '../src/plugin/vnext/tool-deny-admission.mjs'

/** The #823 shape: preset-scope names + one not-loaded name. */
const surface = {
  denyable: new Set(['read', 'shell', 'web', 'send_message']),
  scopeOnly: new Set(['subagent', 'lsp']),
  complete: true,
}

const blueprintWith = (leaderDeny, memberDeny = []) => ({
  leader: { templateId: 'leader', capabilities: { mode: 'selective', builtinToolDeny: leaderDeny } },
  members: memberDeny.length === 0
    ? []
    : [{ templateId: 'worker', capabilities: { mode: 'selective', builtinToolDeny: memberDeny } }],
})

test('TD-1 — a denyable name is admitted; the entries carry template + role', () => {
  const blueprint = blueprintWith(['shell'], ['web'])
  assert.deepEqual(builtinToolDenyEntries(blueprint), [
    { templateId: 'leader', role: 'leader', name: 'shell' },
    { templateId: 'worker', role: 'member', name: 'web' },
  ])
  assert.deepEqual(assessBuiltinToolDeny(blueprint, surface), {
    ok: true,
    code: null,
    refusals: [],
    detail: null,
  })
})

test('TD-2 — own-scope and not-loaded names are refused with the two honest reasons', () => {
  const assessment = assessBuiltinToolDeny(
    blueprintWith(['shell', 'subagent', 'pwsh']),
    surface,
  )
  assert.equal(assessment.ok, false)
  assert.equal(assessment.code, TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)
  assert.deepEqual(
    assessment.refusals.map((refusal) => [refusal.name, refusal.code, refusal.reason]),
    [
      ['subagent', TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME, TOOL_DENY_REASONS.SCOPE_TOOL],
      ['pwsh', TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME, TOOL_DENY_REASONS.NOT_LOADED],
    ],
  )
  for (const refusal of assessment.refusals) {
    assert.match(refusal.detail, /TOOL_DENY_UNKNOWN_NAME/)
    assert.equal(refusal.templateId, 'leader')
  }
})

test('TD-3 — an unobservable surface REFUSES a non-empty deny (never passes)', () => {
  const none = assessBuiltinToolDeny(blueprintWith(['shell']), null)
  assert.equal(none.ok, false)
  assert.equal(none.code, TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)
  assert.match(none.detail, /TOOL_DENY_SURFACE_UNAVAILABLE/)

  const partial = assessBuiltinToolDeny(blueprintWith(['shell']), {
    denyable: new Set(),
    scopeOnly: new Set(),
    complete: false,
  })
  assert.equal(partial.code, TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)

  // An EMPTY deny list is a no-op: it needs no surface.
  assert.equal(assessBuiltinToolDeny(blueprintWith([]), null).ok, true)
})

test('TD-4 — the BOOT partition keeps denyable names, drops the rest, dedupes, never throws', () => {
  const { accepted, dropped } = partitionBuiltinToolDeny(
    ['shell', 'subagent', 'shell', 'pwsh', 'web'],
    surface,
  )
  assert.deepEqual(accepted, ['shell', 'web'])
  assert.deepEqual(
    dropped.map((entry) => [entry.name, entry.reason]),
    [
      ['subagent', TOOL_DENY_REASONS.SCOPE_TOOL],
      ['pwsh', TOOL_DENY_REASONS.NOT_LOADED],
    ],
  )

  // No surface at all → every non-empty name is dropped with the typed code;
  // the caller still receives an empty `accepted` (the row boots degraded).
  const unavailable = partitionBuiltinToolDeny(['shell'], null)
  assert.deepEqual(unavailable.accepted, [])
  assert.equal(unavailable.dropped[0].code, TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE)

  // Empty / absent deny lists are no-ops.
  assert.deepEqual(partitionBuiltinToolDeny([], surface), { accepted: [], dropped: [] })
  assert.deepEqual(partitionBuiltinToolDeny(undefined, surface), { accepted: [], dropped: [] })
})

test('TD-5 — classify returns null exactly for the denyable set (no hardcoded allowlist)', () => {
  assert.equal(classifyToolDenyName('anything-loadable', {
    denyable: new Set(['anything-loadable']),
    scopeOnly: new Set(),
    complete: true,
  }), null)
  assert.equal(classifyToolDenyName('anything-loadable', {
    denyable: new Set(),
    scopeOnly: new Set(),
    complete: true,
  }).code, TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME)
})
