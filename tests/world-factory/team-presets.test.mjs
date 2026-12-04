/**
 * team-presets.test.mjs — the shipped Team presets (`preset-team-standard` / `preset-team-cordis`).
 *
 * The suite pins FOUR independent faces, all host-free (no boot, no port, no DSH_HOME):
 *
 *   RULE       every removed host row carries a CLOSED reason code (SIDE_CHANNEL / HOST_MUTATION /
 *              PTC_UNSUPPORTED / HOST_INSPECTION_SIDE_CHANNEL) and a row-specific sentence. A removal
 *              justified as "unused" is not expressible here: the vocabulary has no such code.
 *   DERIVATION the row parsed out of the SHIPPED `cordis.patch.yml` equals the row the rule derives from
 *              the pinned host base — byte for byte, `config.plugins` included. Two hand-written YAML
 *              lists cannot pass this; a re-pin without regeneration cannot either.
 *   DRIFT      the generated block must be exactly what `scripts/gen-team-presets.mjs` writes over the
 *              committed file; a one-row hand edit is detected.
 *   SURFACE    in the shipped declaration no removed row id/name survives anywhere in the preset's
 *              (nested) plugin tree, and the expected work surface does. The BASE host presets still
 *              declare the removed rows — the negative control that this is a removal, not a rename.
 *
 * Plus TWO controls that are not about YAML:
 *
 *   REFUSAL    a host-shaped tool registry that has no such tool answers `subagent`, `subagent_fork`,
 *              `workflow`, `plugin_add` and `cordis_inspect_query` with the typed host `unknown tool`
 *              refusal and executes nothing.
 *   PIN        (when a host checkout is present) the pinned base rows still hash to their recorded
 *              sha256, so "the pin is stale" is loud rather than silent.
 *
 * What is fixture (disclosed): the registry construction and the pinned host file read. The preset
 * parser, the row derivation and the typed refusal are product/CLI code.
 *
 * Run: node --test tests/world-factory/team-presets.test.mjs
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { test } from 'node:test'

import {
  GENERATED_BLOCK_BEGIN,
  GENERATED_BLOCK_END,
  REASON_CODES,
  RETAINED_ROWS,
  TEAM_PRESET_SPECS,
  UNSUPPORTED_TOOL_ROWS,
  deriveTeamPresetRow,
} from '../../packages/runtime/src/plugin/vnext/team-preset-tools.mjs'
import { buildBlock, loadInputs, withBlock } from '../../scripts/gen-team-presets.mjs'
import { BASE_IDS, PIN_PATH, verifyBases } from '../../scripts/team-preset-bases.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')
const COMPOSITION = join(REPO, 'cordis.patch.yml')
const runtimeRequire = createRequire(join(REPO, 'packages', 'runtime', 'package.json'))
const YAML = runtimeRequire('yaml')

/** Parse a patch file from THIS repo: `!!js` is a loader tag, so it is tagged parseably here too. */
function parsePatch(text) {
  const jsTag = { tag: '!dsh-js', resolve: (value) => ({ $js: String(value) }), collection: false }
  const doc = YAML.parse(text.replace(/!!js /gu, '!dsh-js '), { customTags: [jsTag] })
  const rows = []
  const visit = (list) => {
    for (const row of list ?? []) {
      if (Array.isArray(row?.insert)) { visit(row.insert); continue }
      rows.push(row)
    }
  }
  visit(Array.isArray(doc) ? doc : [])
  return rows
}

function shippedRows() {
  return parsePatch(readFileSync(COMPOSITION, 'utf8'))
}

function shippedPreset(presetId) {
  const row = shippedRows().find((candidate) => candidate?.config?.id === presetId)
  assert.notEqual(row, undefined, `the shipped composition carries preset '${presetId}'`)
  return row
}

/** Flatten a preset's plugin tree — a GROUP is part of the surface, its children are the rows. */
function flattenPlugins(list) {
  const out = []
  for (const row of list ?? []) {
    if (Array.isArray(row?.config)) { out.push(row); out.push(...flattenPlugins(row.config)); continue }
    if (row?.id !== undefined) out.push(row)
  }
  return out
}

const PIN = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
/**
 * The tree the pin was read from (0.2.2-rc.5). NOT `testUseTree` — that is the rc.2 baseline, whose
 * presets legitimately differ, and comparing against it would either fail forever or, worse, pass a
 * control that measures the wrong host. Overridable for a machine that keeps the rc.5 tree elsewhere.
 */
const PIN_HOST_TREE = resolve(process.env.R133_PRESET_HOST_TREE ?? join(REPO, 'tests', 'deepseek-harness-next'))
const ruleIds = new Set(UNSUPPORTED_TOOL_ROWS.map((entry) => entry.rowId))

// ===========================================================================
// RULE — the closed reason vocabulary
// ===========================================================================

test('R133-RULE: every removed row carries a closed reason code and a specific sentence', () => {
  assert.ok(Object.isFrozen(REASON_CODES), 'the reason vocabulary is frozen')
  assert.deepEqual(Object.keys(REASON_CODES).sort(), [
    'HOST_INSPECTION_SIDE_CHANNEL', 'HOST_MUTATION', 'PTC_UNSUPPORTED', 'SIDE_CHANNEL',
  ])
  for (const entry of UNSUPPORTED_TOOL_ROWS) {
    assert.ok(Object.hasOwn(REASON_CODES, entry.reason), `'${entry.rowId}' names a known reason code`)
    assert.equal(typeof entry.why, 'string')
    assert.ok(entry.why.length >= 40, `'${entry.rowId}' explains the unmediated path, not just a label`)
    assert.ok(Array.isArray(entry.tools) && entry.tools.length > 0, `'${entry.rowId}' names the tools it carries`)
    assert.equal(RETAINED_ROWS.includes(entry.rowId), false, `'${entry.rowId}' is not also listed as retained`)
  }
  // The side-channel family is the delegation group: the group must be dropped WITH its children.
  const groupMembers = UNSUPPORTED_TOOL_ROWS.filter((entry) => entry.group === 'delegation').map((entry) => entry.rowId)
  assert.deepEqual(groupMembers.sort(), ['tool-subagent', 'tool-subagent-control', 'tool-subagent-fork', 'tool-workflow', 'workflow-ptc'])
  // PTC is the product-ruling row, not a generic side channel.
  assert.equal(UNSUPPORTED_TOOL_ROWS.find((entry) => entry.rowId === 'workflow-ptc')?.reason, 'PTC_UNSUPPORTED')
  assert.equal(UNSUPPORTED_TOOL_ROWS.find((entry) => entry.rowId === 'tool-cordis')?.reason, 'HOST_INSPECTION_SIDE_CHANNEL')
})

// ===========================================================================
// DERIVATION — the shipped YAML equals the rule applied to the pinned bases
// ===========================================================================

test('R133-DERIVATION: each shipped preset row equals the rule-derived row from the pinned base', () => {
  const pin = loadInputs()
  for (const spec of TEAM_PRESET_SPECS) {
    const shipped = shippedPreset(spec.presetId)
    const derived = deriveTeamPresetRow(pin.bases[spec.base], spec).row
    // JSON round-trip normalises the parser's plain objects/tag objects against the derived form.
    assert.deepEqual(JSON.parse(JSON.stringify(shipped)), JSON.parse(JSON.stringify(derived)),
      `preset '${spec.presetId}' is the derived row — not a hand-written lookalike`)
  }
})

test('R133-DERIVATION: preset ids, row ids and orders are distinct from every other preset row', () => {
  const presetRows = shippedRows().filter((row) => row?.name === '@deepseek-ai/dsh-agent-preset')
  const ids = presetRows.map((row) => row.config?.id)
  assert.equal(new Set(ids).size, ids.length, `preset config ids are unique: ${ids.join(', ')}`)
  const orders = presetRows.map((row) => row.config?.order)
  assert.equal(new Set(orders).size, orders.length, `preset orders are unique: ${orders.join(', ')}`)
  for (const spec of TEAM_PRESET_SPECS) {
    const row = presetRows.find((candidate) => candidate.config?.id === spec.presetId)
    assert.notEqual(row, undefined)
    assert.equal(row.id, spec.rowId)
    assert.equal(row.config.order, spec.order)
    // The ids are prefixed and the summaries say "Team": a deployment cannot mistake these for the
    // host's own `standard`/`cordis` rows, and they never silently replace a host default.
    assert.match(row.config.id, /^team-/u)
  }
})

// ===========================================================================
// DRIFT — the committed artifact equals the generator output
// ===========================================================================

test('R133-DRIFT: the committed generated block equals the generator output over the committed file', () => {
  const current = readFileSync(COMPOSITION, 'utf8')
  const pin = loadInputs()
  const expected = withBlock(current, buildBlock(pin))
  assert.equal(expected, current, 'cordis.patch.yml must be exactly what scripts/gen-team-presets.mjs writes')
  assert.ok(current.includes(GENERATED_BLOCK_BEGIN) && current.includes(GENERATED_BLOCK_END), 'the generated markers exist')
  // A hand edit INSIDE the block is detected: the generator re-derives and the bytes stop matching.
  const handEdited = current.replace('order: 60', 'order: 600')
  assert.notEqual(handEdited, current)
  assert.equal(withBlock(handEdited, buildBlock(pin)) === handEdited, false, 'a hand-edited preset row is drift')
})

// ===========================================================================
// SURFACE — no removed row survives; the work surface does
// ===========================================================================

const EXPECTED_WORK_SURFACE = Object.freeze([
  'persona', 'agent-instructions', 'time-context', 'tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search',
  'tool-jobs', 'tool-schedule', 'skill-filesystem', 'tool-skill', 'command-goal', 'tool-goal', 'planning',
  'compaction', 'tool-ask-user', 'tool-todo', 'tool-web', 'present',
])

test('R133-SURFACE: the removed rows are absent from every shipped Team preset, the work surface is present', () => {
  for (const spec of TEAM_PRESET_SPECS) {
    const rows = flattenPlugins(shippedPreset(spec.presetId).config.plugins)
    const ids = rows.map((row) => row.id)
    const names = rows.map((row) => String(row.name ?? ''))
    for (const entry of UNSUPPORTED_TOOL_ROWS) {
      assert.equal(ids.includes(entry.rowId), false, `'${spec.presetId}' must not declare '${entry.rowId}' (${entry.reason})`)
      assert.equal(names.some((name) => name.includes(entry.rowId)), false, `no row may re-introduce '${entry.rowId}' under another id`)
    }
    // A `delegation` group left behind (even empty) would still be a capability advertisement.
    assert.equal(ids.includes('delegation'), false, `'${spec.presetId}' carries no delegation group`)
    for (const kept of EXPECTED_WORK_SURFACE) {
      assert.equal(ids.includes(kept), true, `'${spec.presetId}' keeps '${kept}' — a surgical removal, not a blanket strip`)
    }
  }
})

test('R133-SURFACE-CONTROL: the pinned host bases still declare every removed row', { skip: !existsSync(PIN_HOST_TREE) }, () => {
  const hostTree = PIN_HOST_TREE
  for (const baseId of BASE_IDS) {
    const text = readFileSync(join(hostTree, 'packages', 'bundle', 'web-app', 'presets', `${baseId}.patch.yml`), 'utf8')
    const baseRows = flattenPlugins(parsePatch(text).find((row) => row?.config?.id === baseId)?.config?.plugins)
    const ids = baseRows.map((row) => row.id)
    for (const entry of UNSUPPORTED_TOOL_ROWS) {
      if (entry.rowId === 'tool-cordis' && baseId === 'standard') continue // cordis-only row
      assert.equal(ids.includes(entry.rowId), true, `host base '${baseId}' still declares '${entry.rowId}' — the removal has a source`)
    }
  }
})

// ===========================================================================
// PIN — the pinned bases still match the host they were read from
// ===========================================================================

test('R133-SURFACE-POSITIVE: every retained row names a plugin the pinned install provides', { skip: !existsSync(PIN_HOST_TREE) }, () => {
  // The mirror of the negative control: a preset that removes the side channels but names a plugin
  // the host does not compose is just a different way to hand a member a broken preset. Every retained
  // row's package must be a dependency of the host's own web-app bundle — the bundle the trial installs.
  const bundle = JSON.parse(readFileSync(join(PIN_HOST_TREE, 'packages', 'bundle', 'web-app', 'package.json'), 'utf8'))
  const provided = new Set([...Object.keys(bundle.dependencies ?? {}), ...Object.keys(bundle.optionalDependencies ?? {})])
  const pin = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
  const missing = []
  for (const spec of TEAM_PRESET_SPECS) {
    const { row } = deriveTeamPresetRow(pin.bases[spec.base], spec)
    const walk = (rows) => {
      for (const row2 of rows) {
        if (Array.isArray(row2?.config)) { walk(row2.config); continue }
        if (typeof row2?.name === 'string' && row2.name.startsWith('@') && !provided.has(row2.name)) missing.push(`${spec.presetId}:${row2.id}=${row2.name}`)
      }
    }
    walk(row.config.plugins)
  }
  assert.deepStrictEqual(missing, [], 'retained rows name packages the pinned install does not carry')
})

test('R133-PIN: pinned base rows still hash to their recorded host files', { skip: !existsSync(PIN_HOST_TREE) }, () => {
  const result = verifyBases(PIN_HOST_TREE, { quiet: true })
  assert.equal(result.compared, true)
  assert.equal(result.same, true, 'the pinned host bases are stale — re-run `pnpm preset:bases` / re-pin')
  // Independent of the verifier: the recorded sha256 names the bytes.
  for (const baseId of BASE_IDS) {
    const file = join(PIN_HOST_TREE, 'packages', 'bundle', 'web-app', 'presets', `${baseId}.patch.yml`)
    const sha = createHash('sha256').update(readFileSync(file)).digest('hex')
    assert.equal(PIN.provenance.files[baseId].sha256, sha, `pinned sha256 for '${baseId}'`)
  }
})

// ===========================================================================
// REFUSAL — removed names are typed unknown tools on a host-shaped registry
// ===========================================================================

async function hostShapedRegistry() {
  const { Context } = await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/cordis')).href)
  const ToolRuntime = (await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-tools')).href)).default
  const SystemPrompt = (await import(pathToFileURL(runtimeRequire.resolve('@deepseek-ai/dsh-system-prompt')).href)).default
  const root = new Context()
  await root.plugin(SystemPrompt)
  await root.plugin(ToolRuntime)
  return root.get('tools')
}

test('R133-TYPED-REFUSAL: a member that somehow has a removed name gets the typed unknown-tool error', async () => {
  const tools = await hostShapedRegistry()
  for (const name of ['subagent', 'subagent_fork', 'workflow', 'plugin_add', 'cordis_inspect_query']) {
    const settled = await tools.execute({
      signal: new AbortController().signal,
      callId: `r133-${name}`,
      name,
      arguments: { description: 'r133 refusal probe', prompt: 'r133 must not dispatch' },
      agent: {},
    })
    const text = Array.isArray(settled.content)
      ? settled.content.map((part) => (part?.type === 'text' ? part.text : '')).join('')
      : String(settled.content ?? '')
    assert.equal(settled.isError, true, `${name} must be a typed tool error`)
    assert.match(text, new RegExp(`unknown tool "${name}"`, 'u'), `${name} must be refused by the host router, never executed`)
  }
})

// The removal rule names every row the derivation drops; this keeps the two lists from drifting apart
// (a rule entry that no base carries would be a phantom, and the generator refuses it too).
test('R133-RULE-COVERAGE: every rule row exists in at least one pinned base', () => {
  const baseIds = new Set()
  for (const spec of TEAM_PRESET_SPECS) {
    const collect = (rows) => {
      for (const row of rows) {
        baseIds.add(row.id)
        if (Array.isArray(row.config)) collect(row.config)
      }
    }
    collect(PIN.bases[spec.base].plugins)
  }
  for (const id of ruleIds) assert.equal(baseIds.has(id), true, `rule row '${id}' exists in a pinned base`)
})
