/**
 * team-presets.test.mjs — the shipped Team presets (`preset-team-standard` / `preset-team-cordis`).
 *
 * The suite pins SEVEN independent faces. The host-free ones (RULE / DERIVATION / GUARD / DRIFT /
 * SURFACE) need no boot, port or DSH_HOME; the two MOUNT faces boot a real host composition.
 *
 *   RULE       every removed host row carries a CLOSED reason code (SIDE_CHANNEL / HOST_MUTATION /
 *              PTC_UNSUPPORTED / HOST_INSPECTION_SIDE_CHANNEL) and a row-specific sentence. A removal
 *              justified as "unused" is not expressible here: the vocabulary has no such code. A row
 *              that one supported host merely lacks is NOT a removal and gets no code — it ships with
 *              an availability guard instead (see GUARD).
 *   DERIVATION the row parsed out of the SHIPPED `cordis.patch.yml` equals the row the rule + guards
 *              derive from the pinned host base — byte for byte, `config.plugins` included. Two
 *              hand-written YAML lists cannot pass this; a re-pin without regeneration cannot either.
 *   GUARD      the shipped bases come from the body-source host (0.2.2-rc.5), and every row that host
 *              declares but 0.2.0-rc.2 lacks carries `disabled: !!js ctx.get('pluginPackages')
 *              ?.packageOf('<pkg>', baseUrl) === undefined` on the right package, evaluated BEFORE the
 *              row would mount. Nothing is silently dropped: each host-only row is either guarded or
 *              removed by the closed rule, and the reasons are recorded in the pin.
 *   DRIFT      the generated block must be exactly what `scripts/gen-team-presets.mjs` writes over the
 *              committed file; a one-row hand edit is detected.
 *   SURFACE    in the shipped declaration no removed row id/name survives anywhere in the preset's
 *              (nested) plugin tree, the guarded rows DO survive (with the guard), and the expected
 *              work surface is present. The BASE host presets still declare the removed rows — the
 *              negative control that this is a removal, not a rename.
 *   MOUNT      the shipped presets mount on BOTH supported host registries: rc.2 (`resolve(id).broken`
 *              is undefined — the exact predicate the client uses to filter the roster — with the
 *              rows rc.2 lacks skipped and `time-context` active) and rc.5 (both presets unbroken AND
 *              every guarded row `enabled === true` with its condition recorded: the guard must not
 *              cost the newer host a tool). Boots the real composition on `--port 0` under a scratch
 *              DSH_HOME.
 *
 * Plus THREE controls that are not about YAML:
 *
 *   MOUNT-CONTROL  one declaration with a row module no host ships reads as `broken`, naming the row, so
 *              the MOUNT assertion cannot pass by the registry ignoring rows.
 *   REFUSAL    a host-shaped tool registry that has no such tool answers `subagent`, `subagent_fork`,
 *              `workflow`, `plugin_add` and `cordis_inspect_query` with the typed host `unknown tool`
 *              refusal and executes nothing.
 *   PIN        (when both host checkouts are present) the pinned bases still hash to their recorded
 *              sha256 across BOTH supported hosts, so "the pin is stale" is loud rather than silent.
 *
 * What is fixture (disclosed): the registry construction, the scratch profile, and the pinned host
 * file reads. The preset parser, the row derivation, the host registry and the typed refusal are
 * product/host code.
 *
 * Run: node --test tests/world-factory/team-presets.test.mjs
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs'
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
  applyHostGuards,
  deriveTeamPresetRow,
  hostAvailabilityGuard,
} from '../../packages/runtime/src/plugin/vnext/team-preset-tools.mjs'
import { buildBlock, loadInputs, withBlock } from '../../scripts/gen-team-presets.mjs'
import { nextHostTree, testUseTree } from '../paths.mjs'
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
 * The two SUPPORTED host trees the pin was read from: rc.2 (`a`) and rc.5 (`b`, the body source).
 * Both are gitignored, so a CI checkout may have neither; the host-free faces (RULE / DERIVATION /
 * GUARD / DRIFT / SURFACE) still run off the pin's recorded rows, and the faces that need real files
 * FAIL (never skip) when a tree is missing. Overridable for a machine that keeps them elsewhere.
 */
const PIN_HOST_A = resolve(process.env.R167_PRESET_HOST_A ?? testUseTree(REPO))
const PIN_HOST_B = resolve(
  process.env.R167_PRESET_HOST_B ?? process.env.R133_PRESET_HOST_TREE ?? nextHostTree(REPO),
)
const BOTH_HOSTS_PRESENT = existsSync(PIN_HOST_A) && existsSync(PIN_HOST_B)
const LABEL_A = PIN.provenance.hosts.a.hostVersion
const LABEL_B = PIN.provenance.hosts.b.hostVersion
const ruleIds = new Set(UNSUPPORTED_TOOL_ROWS.map((entry) => entry.rowId))

/** Row identity maps from the PINNED host bases (offline; no host checkout needed). */
function pinnedHostIdentity(hostKey, baseId) {
  return new Map(PIN.hostRows[hostKey][baseId].map((row) => [row.id, row.name ?? null]))
}

/** Read one host base from a checkout, as flattened rows with ids/names. */
function hostBaseRows(hostTree, baseId) {
  const text = readFileSync(join(hostTree, 'packages', 'bundle', 'web-app', 'presets', `${baseId}.patch.yml`), 'utf8')
  const preset = parsePatch(text).find((row) => row?.config?.id === baseId)
  assert.notEqual(preset, undefined, `host base '${baseId}' exists in ${hostTree}`)
  return flattenPlugins(preset.config.plugins)
}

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
  // A row one supported host merely LACKS is not a removal: no reason code, an availability guard
  // instead. The pin records it and the generator must ship exactly that guard.
  for (const baseId of BASE_IDS) {
    for (const entry of PIN.hostGuards[baseId].filter((candidate) => !ruleIds.has(candidate.rowId))) {
      assert.equal(entry.presentOn, LABEL_B, `'${baseId}:${entry.rowId}' is declared by ${LABEL_B}`)
      assert.ok(entry.absentFrom.includes(LABEL_A), `'${baseId}:${entry.rowId}' is absent from ${LABEL_A}`)
      assert.ok(entry.why.length >= 40, `'${baseId}:${entry.rowId}' explains the host gap`)
      assert.equal(typeof entry.package, 'string', `'${baseId}:${entry.rowId}' names the plugin package to guard`)
      // The guard is not an unmediated path, so it must never claim a rule reason code.
      assert.equal(UNSUPPORTED_TOOL_ROWS.some((rule) => rule.rowId === entry.rowId), false,
        `'${baseId}:${entry.rowId}' is guarded, so it must not also be a rule removal`)
    }
  }
})

// ===========================================================================
// DERIVATION — the shipped YAML equals the rule applied to the pinned bases
// ===========================================================================

test('R133-DERIVATION: each shipped preset row equals the rule-derived row from the pinned base', () => {
  const pin = loadInputs()
  for (const spec of TEAM_PRESET_SPECS) {
    const shipped = shippedPreset(spec.presetId)
    // Same derivation the generator uses: the pinned base, the closed rule, then the host guards
    // (which pass over rows the rule already removed). A guard the generator forgot, or a hand-written
    // `disabled`, breaks this byte comparison.
    const derived = applyHostGuards(deriveTeamPresetRow(pin.bases[spec.base], spec).row, pin.hostGuards[spec.base])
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
// GUARD — bodies from the newer host; every older-host gap is a named guard
// ===========================================================================

/** Mirrors the pin's row-body hash: a group is hashed by its own fields (children are separate rows). */
function rowOwnHash(row) {
  const body = Array.isArray(row?.config)
    ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'config'))
    : row
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

/** The `$js` source a shipped row carries in `disabled`, or undefined. */
function disabledSource(row) {
  return typeof row?.disabled?.$js === 'string' ? row.disabled.$js : undefined
}

test('R133-GUARD: bases come from the newer host; every older-host gap is guarded, not dropped', () => {
  assert.equal(PIN.schemaVersion, 3, 'the pin records the body-source host + the availability guards')
  assert.equal(PIN.provenance.bodySource, 'b', `bodies come from ${LABEL_B}`)
  for (const baseId of BASE_IDS) {
    const spec = TEAM_PRESET_SPECS.find((candidate) => candidate.base === baseId)
    const shippedById = new Map(flattenPlugins(shippedPreset(spec.presetId).config.plugins).map((row) => [row.id, row]))
    const pinned = flattenPlugins(PIN.bases[baseId].plugins)
    const aRows = new Map(PIN.hostRows.a[baseId].map((row) => [row.id, row]))
    const bRows = new Map(PIN.hostRows.b[baseId].map((row) => [row.id, row]))
    const guards = new Map(PIN.hostGuards[baseId].map((entry) => [entry.rowId, entry]))
    const hostOnly = new Map(PIN.hostOnlyRows[baseId].map((entry) => [entry.rowId, entry]))
    const bodyDiff = new Map(PIN.bodyDifferences[baseId].map((entry) => [entry.rowId, entry]))
    const pinnedIds = new Set(pinned.map((row) => row.id))

    for (const row of pinned) {
      const name = row.name ?? null
      // The row itself — id AND plugin name — comes from the body-source host.
      assert.equal(bRows.has(row.id), true, `'${baseId}:${row.id}' exists on ${LABEL_B}`)
      assert.equal(bRows.get(row.id).name ?? null, name, `'${baseId}:${row.id}' carries the ${LABEL_B} plugin name`)
      const sha = rowOwnHash(row)
      const onA = aRows.get(row.id)
      const sameIdentityOnA = onA !== undefined && (onA.name ?? null) === name
      // A differing rc.2 body must be recorded, never silently picked from either side.
      if (sameIdentityOnA && onA.sha256 !== sha) {
        const recorded = bodyDiff.get(row.id)
        assert.notEqual(recorded, undefined, `'${baseId}:${row.id}' body differs from ${LABEL_A} and must be recorded`)
        assert.equal(recorded.chosenFrom, LABEL_B, `'${baseId}:${row.id}' records the ${LABEL_B} body as chosen`)
        assert.equal(recorded.sha256[LABEL_A], onA.sha256)
        assert.equal(recorded.sha256[LABEL_B], sha)
        assert.ok(recorded.fields.length > 0, `'${baseId}:${row.id}' names the differing field(s)`)
      } else {
        assert.equal(bodyDiff.has(row.id), false, `'${baseId}:${row.id}' has no recorded body difference`)
      }
      // A row missing from (or renamed on) the older host MUST be a guard or a closed-rule removal.
      const identityGap = !sameIdentityOnA
      if (identityGap) {
        assert.notEqual(hostOnly.get(row.id), undefined, `'${baseId}:${row.id}' is recorded as a host-only row`)
        if (!ruleIds.has(row.id)) {
          assert.notEqual(guards.get(row.id), undefined, `'${baseId}:${row.id}' ships without the availability guard it needs`)
        }
      }
      // A guard exists only where there IS a gap, and the shipped row really carries it. A rule-removed
      // row is not shipped at all, so its pin entry (if any) is informational and checked above.
      if (ruleIds.has(row.id)) continue
      const guard = guards.get(row.id)
      if (guard === undefined) {
        assert.equal(identityGap, false, `'${baseId}:${row.id}' has no gap, so no guard is expected`)
        // Host rows that carry their own `disabled` keep it verbatim (the guard must not rewrite it).
        const hostDisabled = row.disabled // the pinned base row IS the body-source row
        assert.deepEqual(JSON.parse(JSON.stringify(shippedById.get(row.id)?.disabled ?? null)),
          JSON.parse(JSON.stringify(hostDisabled ?? null)), `'${baseId}:${row.id}' keeps the host disabled value`)
      } else {
        assert.equal(guards.get(row.id).presentOn, LABEL_B)
        assert.equal(guards.get(row.id).absentFrom.includes(LABEL_A), true)
        const shippedRow = shippedById.get(row.id)
        assert.notEqual(shippedRow, undefined, `'${baseId}:${row.id}' is shipped`)
        const source = disabledSource(shippedRow)
        assert.notEqual(source, undefined, `'${baseId}:${row.id}' is shipped with a disabled guard`)
        assert.ok(source.includes(hostAvailabilityGuard(guard.package)), `'${baseId}:${row.id}' guards the recorded package`)
        // No existing host condition is lost: the guard is OR-ed onto it.
        const hostDisabled = row.disabled // the pinned base row IS the body-source row
        if (hostDisabled?.$js !== undefined) {
          assert.ok(source.includes(hostDisabled.$js), `'${baseId}:${row.id}' keeps its host condition inside the guard`)
        } else if (hostDisabled !== true) {
          assert.equal(source, hostAvailabilityGuard(guard.package), `'${baseId}:${row.id}' guard is exactly the availability expression`)
        }
      }
    }
    // Completeness: every row either host carries but the pinned base does not is accounted for.
    for (const rows of [PIN.hostRows.a[baseId], PIN.hostRows.b[baseId]]) {
      for (const row of rows) {
        if (pinnedIds.has(row.id)) continue
        assert.notEqual(hostOnly.get(row.id), undefined, `'${baseId}:${row.id}' is not shipped and must be recorded as host-only`)
      }
    }
    // A guarded row is never a dropped row: the row is in the shipped base. (The pin also records the
    // body-source rows the closed rule removes, which therefore carry no guard; the generator filters
    // those the same way, and the DERIVATION face compares the shipped bytes.)
    for (const rowId of guards.keys()) {
      if (ruleIds.has(rowId)) assert.equal(shippedById.has(rowId), false, `'${baseId}:${rowId}' is rule-removed, so it ships no guard`)
      else assert.equal(pinnedIds.has(rowId), true, `'${baseId}:${rowId}' is shipped, with its guard`)
    }
  }
})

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
  'persona', 'agent-instructions', 'tool-bash', 'tool-pwsh', 'tool-fs', 'tool-fs-search',
  'tool-jobs', 'skill-filesystem', 'tool-skill', 'command-goal', 'tool-goal', 'planning',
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
    // A row one host lacks is NOT stripped: it ships, carrying the guard that skips it there. A row
    // that lost its guard is the bug this suite exists for, so its absence is a failure too.
    for (const entry of PIN.hostGuards[spec.base].filter((candidate) => !ruleIds.has(candidate.rowId))) {
      const rowsWithId = rows.filter((row) => row.id === entry.rowId)
      assert.equal(rowsWithId.length, 1, `'${spec.presetId}' ships '${entry.rowId}' exactly once (guard, not silent drop)`)
      const source = disabledSource(rowsWithId[0])
      assert.notEqual(source, undefined, `'${spec.presetId}:${entry.rowId}' carries its availability guard`)
      assert.ok(source.includes(hostAvailabilityGuard(entry.package)), `'${spec.presetId}:${entry.rowId}' guards '${entry.package}'`)
    }
    for (const kept of EXPECTED_WORK_SURFACE) {
      assert.equal(ids.includes(kept), true, `'${spec.presetId}' keeps '${kept}' — a surgical removal, not a blanket strip`)
    }
  }
})

test('R133-SURFACE-CONTROL: the supported host bases still declare every removed row', { skip: !BOTH_HOSTS_PRESENT }, () => {
  const declared = new Set()
  for (const hostTree of [PIN_HOST_A, PIN_HOST_B]) {
    for (const baseId of BASE_IDS) {
      for (const row of hostBaseRows(hostTree, baseId)) declared.add(row.id)
    }
  }
  for (const entry of UNSUPPORTED_TOOL_ROWS) {
    assert.equal(declared.has(entry.rowId), true, `a supported host base still declares '${entry.rowId}' — the removal has a source`)
  }
})

// ===========================================================================
// PIN — the pinned bases still match the host they were read from
// ===========================================================================

test('R133-SURFACE-POSITIVE: every retained row resolves on the host that lacks nothing, guarded where it truly is absent', () => {
  // The mirror of the negative control: a preset that removes the side channels but names a plugin
  // the host cannot LOAD is just a different way to hand a member a broken preset. Resolving through
  // each host's own `apps/cli` dependency graph is the same question the loader asks at mount time
  // (`Module._resolveFilename` from the CLI entry); a name that only appears in a `package.json`
  // dependency list can still be unbuilt, uninstalled or shadowed.
  //
  // Guard-aware and still strict: on the body-source host (rc.5) EVERY row must resolve — a guarded
  // row whose package is missing there would silently disable a working tool, which is a failure. On
  // the older host a guarded row may legitimately be absent; that absence is exactly what the guard
  // exists for, but it must be a real module-resolution failure for THE guarded package, and every
  // unguarded row must still resolve. A missing host tree is a FAILURE on every host, never a skip.
  const failures = []
  for (const [hostKey, hostTree] of [['a', PIN_HOST_A], ['b', PIN_HOST_B]]) {
    if (!existsSync(hostTree)) {
      failures.push(`${hostKey}: host tree '${hostTree}' is missing, so 'every retained row resolves' is unprovable`)
      continue
    }
    // Two REAL resolution graphs, both rooted in the host install: the CLI entry the trial runs, and
    // the bundle that actually ships the presets (`packages/bundle/web-app`). A row counts as
    // loadable when either graph resolves it — that is the profile's module set at mount time; a row
    // neither graph resolves is the failure this face exists for.
    const requireRoots = ['apps/cli/package.json', 'packages/bundle/web-app/package.json']
      .map((entry) => createRequire(join(hostTree, entry)))
    const resolveFrom = (name) => {
      let firstError
      for (const root of requireRoots) {
        try { return root.resolve(name) } catch (error) { firstError ??= error }
      }
      throw firstError
    }
    for (const spec of TEAM_PRESET_SPECS) {
      const guards = new Map(PIN.hostGuards[spec.base].map((entry) => [entry.rowId, entry]))
      const rows = flattenPlugins(shippedPreset(spec.presetId).config.plugins)
      for (const row of rows) {
        if (row.group === true || row.name === 'cordis:group') {
          // A group is a composition node, not a module; it carries no package to resolve.
          assert.equal(row.name, 'cordis:group', `'${spec.presetId}:${row.id}' group row uses the host group marker`)
          continue
        }
        assert.equal(typeof row.name, 'string', `'${spec.presetId}:${row.id}' names a plugin`)
        const guard = guards.get(row.id)
        let resolved
        try {
          resolved = resolveFrom(row.name)
        } catch (error) {
          if (hostKey === 'a' && guard !== undefined) {
            // Allowed absence on the older host: it must be the GUARDED package that is missing, not
            // an unrelated module, and it must be a resolution failure rather than a build error.
            let guardResolves = true
            try { resolveFrom(guard.package) } catch { guardResolves = false }
            assert.equal(guardResolves, false,
              `'${spec.presetId}:${row.id}' failed to resolve on ${LABEL_A} although its guarded package '${guard.package}' resolves — the guard cannot explain this`)
            continue
          }
          failures.push(`${hostKey}:${spec.presetId}:${row.id}=${row.name} (${error?.code ?? error?.message ?? 'resolve failed'})`)
          continue
        }
        assert.equal(existsSync(resolved), true, `'${spec.presetId}:${row.id}' resolved to a missing file ${resolved}`)
        // Conversely, a row the host CAN load must not be permanently disabled by a guard.
        if (guard !== undefined && hostKey === 'b') {
          const source = disabledSource(row)
          assert.equal(typeof source, 'string', `'${spec.presetId}:${row.id}' keeps its availability guard on ${LABEL_B}`)
          assert.ok(source.includes(`packageOf`), `'${spec.presetId}:${row.id}' guard is the availability expression`)
        }
      }
    }
  }
  assert.deepStrictEqual(failures, [], 'retained rows name packages a supported install cannot resolve')
})

test('R133-PIN: pinned base rows still hash to their recorded host files on BOTH supported hosts', { skip: !BOTH_HOSTS_PRESENT }, () => {
  const result = verifyBases({ hostA: PIN_HOST_A, hostB: PIN_HOST_B }, { quiet: true })
  assert.equal(result.compared, true)
  assert.equal(result.same, true, 'the pinned host bases are stale — re-run `node scripts/team-preset-bases.mjs --extract`')
  // Independent of the verifier: each recorded sha256 names the bytes of the host file.
  for (const [hostKey, hostTree] of [['a', PIN_HOST_A], ['b', PIN_HOST_B]]) {
    for (const baseId of BASE_IDS) {
      const file = join(hostTree, 'packages', 'bundle', 'web-app', 'presets', `${baseId}.patch.yml`)
      const sha = createHash('sha256').update(readFileSync(file)).digest('hex')
      assert.equal(PIN.provenance.hosts[hostKey].files[baseId].sha256, sha, `pinned sha256 for host ${hostKey} '${baseId}'`)
    }
  }
})

// ===========================================================================
// MOUNT — the shipped presets mount on the rc.2 registry, not merely resolve
// ===========================================================================

/**
 * Give a scratch profile the host's own module graph: the two bundle dependency sets plus every
 * workspace package (the bundles import themselves and each other by name). Symlinks only, nothing is
 * written inside the host checkout.
 */
function linkHostModules(hostTree, nodeModules) {
  const link = (name, target) => {
    const parts = name.startsWith('@') ? name.split('/') : [name]
    const at = join(nodeModules, ...parts)
    mkdirSync(dirname(at), { recursive: true })
    try {
      symlinkSync(target, at)
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
    }
  }
  for (const bundle of ['base', 'web-app']) {
    const dir = join(hostTree, 'packages', 'bundle', bundle, 'node_modules')
    for (const entry of readdirSync(dir)) {
      if (entry.startsWith('.')) continue
      if (!entry.startsWith('@')) { link(entry, join(dir, entry)); continue }
      for (const scoped of readdirSync(join(dir, entry))) link(`${entry}/${scoped}`, join(dir, entry, scoped))
    }
  }
  const walk = (dir, depth) => {
    if (depth > 3) return
    let manifest
    try { manifest = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) } catch { manifest = undefined }
    if (typeof manifest?.name === 'string' && manifest.name.startsWith('@deepseek-ai/')) link(manifest.name, dir)
    let entries
    try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name === 'node_modules' || entry.name.startsWith('.')) continue
      walk(join(dir, entry.name), depth + 1)
    }
  }
  for (const root of ['packages', 'apps']) walk(join(hostTree, root), 0)
}

const MOUNT_BIN = 'team-preset-mount'

/**
 * Boot one SUPPORTED host's composition (base + web-app + the four host preset declarations + our
 * patch files) in a scratch profile. `--port 0` keeps the listener ephemeral and `DSH_HOME` points
 * into the scratch dir, so no developer instance is touched.
 *
 * The prepare callback installs `PluginPackages` exactly as the real CLI does
 * (`apps/cli/src/profile-boot.ts`): it is the public profile-resolution service the availability
 * guards call, and it is installed BEFORE any preset entry mounts. Without it the guards would see
 * no service and disable the rows — the safe direction, but it would hide the real rc.5 behaviour.
 *
 * @param hostTree - the host checkout to boot (rc.2 or rc.5).
 * @param scratch - scratch directory (the caller removes it).
 * @param patchFiles - extra host-dialect patch files applied last.
 * @returns the booted root context, the host module graph loader and the disposer restoring `DSH_HOME`.
 */
async function bootHost(hostTree, scratch, patchFiles) {
  const hostRequire = createRequire(join(hostTree, 'apps', 'cli', 'package.json'))
  const load = async (specifier) => import(pathToFileURL(hostRequire.resolve(specifier)).href)
  const boot = await load('@deepseek-ai/dsh-app-boot')
  const cmdline = await load('@deepseek-ai/dsh-cmdline')
  const home = join(scratch, 'home')
  const profile = join(scratch, 'profile')
  mkdirSync(home, { recursive: true })
  mkdirSync(profile)
  linkHostModules(hostTree, join(profile, 'node_modules'))
  writeFileSync(join(profile, 'package.json'), JSON.stringify({ name: MOUNT_BIN, private: true, type: 'module' }))
  writeFileSync(join(profile, 'cordis.yml'), '[]\n')
  writeFileSync(join(profile, 'cordis.patch.yml'), '[]\n')

  const layers = [
    boot.loadOverlayPatches(MOUNT_BIN, join(hostTree, 'packages', 'bundle', 'base', 'cordis.patch.yml')),
    boot.loadOverlayPatches(MOUNT_BIN, join(hostTree, 'packages', 'bundle', 'web-app', 'cordis.patch.yml')),
    ...['standard', 'ptc', 'minimal', 'cordis'].map((name) =>
      boot.loadOverlayPatches(MOUNT_BIN, join(hostTree, 'packages', 'bundle', 'web-app', 'presets', `${name}.patch.yml`))),
    ...patchFiles.map((file) => boot.loadOverlayPatches(MOUNT_BIN, file)),
    // HMR watches the profile patch file and refuses the in-process composition's second registration;
    // it has no bearing on whether a preset row mounts.
    [{ id: 'hmr', disabled: true }],
  ]

  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  const restore = () => {
    if (previousHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previousHome
  }
  try {
    const ctx = await boot.boot(MOUNT_BIN, join(profile, 'cordis.yml'), layers.flat(), async (hostCtx) => {
      await hostCtx.plugin(boot.PluginPackages, {})
      cmdline.provideCmdline(hostCtx, {
        args: ['--port', '0', '--no-open'],
        exit() {},
        ready: { onReady(listener) { listener(); return () => {} } },
      })
      hostCtx.provide('profileContext', {
        name: 'web', dir: profile, patchPath: join(profile, 'cordis.patch.yml'),
        installAnchor: join(hostTree, 'apps', 'cli', 'package.json'),
        startedBundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'],
        cwd: REPO, home, overlays: [],
      })
    })
    return { ctx, restore, hostRequire }
  } catch (error) {
    restore()
    throw error
  }
}

/** The generated block bytes, wrapped in the `insert:` the root patch applies. Same bytes the bundle ships. */
function shippedTeamPatch(scratch) {
  const whole = readFileSync(COMPOSITION, 'utf8')
  const block = whole.slice(whole.indexOf('\n', whole.indexOf(GENERATED_BLOCK_BEGIN)) + 1, whole.indexOf(GENERATED_BLOCK_END))
  const teamPatch = join(scratch, 'team-presets.patch.yml')
  writeFileSync(teamPatch, `- insert:\n${block}`)
  return teamPatch
}

/** The rc.2 registry's live mounts (rc.5 no longer exports this helper; see the rc.5 face). */
async function rc2Mounts(hostTree, ctx) {
  const registryRequire = createRequire(join(hostTree, 'packages', 'preset', 'agent-preset-registry', 'package.json'))
  const module = await import(pathToFileURL(registryRequire.resolve('@deepseek-ai/dsh-agent-preset-registry')).href)
  return typeof module.livePresetMounts === 'function'
    ? module.livePresetMounts(ctx.fiber)
    : [...ctx.get('agentPresets').definitions.values()].flatMap((record) => (record?.generation?.mount ? [record.generation.mount] : []))
}

/** One row's effective state in a live mount tree. */
function mountRowState(mount, rowId) {
  const found = []
  const visit = (tree) => {
    for (const entry of tree.entries()) {
      if (entry.options?.id === rowId) found.push({ disabled: entry.disabled === true, fiber: entry.fiber !== undefined })
      if (entry.subtree) visit(entry.subtree)
    }
  }
  visit(mount.tree)
  return found
}

/** Scratch directory for one boot, under the repo so the sandbox permits it. */
function mountScratch(tag) {
  const parent = join(REPO, '.artifacts', 'tmp')
  mkdirSync(parent, { recursive: true })
  return mkdtempSync(join(parent, `${tag}-`))
}

test('R133-MOUNT: both shipped presets mount on the rc.2 registry, with guarded rows skipped and time-context active', { timeout: 180_000 }, async () => {
  // The claim the client filter makes: `agentPresets.resolve(id).broken === undefined`. This boots the
  // rc.2 HOST composition the trial actually installs (base + web-app + host preset declarations) on
  // an ephemeral port under a scratch DSH_HOME, then registers the shipped Team presets through the
  // real declaration plugin and asks the real registry. A row that imports but cannot activate, or
  // waits for a service this host never provides, fails HERE — not in a member's first turn.
  //
  // A clean `broken` alone would also be produced by deleting the rows, so the live mounts are read
  // too: every guarded row whose package rc.2 really lacks must be SKIPPED (no fiber), and a guarded
  // row whose package rc.2 DOES ship (`time-context`) must be mounted and active.
  if (!existsSync(PIN_HOST_A)) assert.fail(`rc.2 host tree '${PIN_HOST_A}' is missing; the mount proof cannot be skipped`)
  const scratch = mountScratch('mount')
  let booted
  try {
    booted = await bootHost(PIN_HOST_A, scratch, [shippedTeamPatch(scratch)])
    const registry = booted.ctx.get('agentPresets')
    assert.notEqual(registry, undefined, 'the host registry activated')
    for (const spec of TEAM_PRESET_SPECS) {
      const resolved = await registry.resolve(spec.presetId)
      assert.equal(resolved.broken, undefined,
        `'${spec.presetId}' must mount on ${LABEL_A} (${PIN_HOST_A}); the client filter would hide it otherwise:\n${resolved.broken}`)
    }
    const mounts = await rc2Mounts(PIN_HOST_A, booted.ctx)
    for (const spec of TEAM_PRESET_SPECS) {
      const mount = mounts.find((candidate) => candidate.presetId === spec.presetId)
      assert.notEqual(mount, undefined, `'${spec.presetId}' has a live mount on ${LABEL_A}`)
      for (const entry of PIN.hostGuards[spec.base].filter((candidate) => !ruleIds.has(candidate.rowId))) {
        let packageOnA = true
        try { booted.hostRequire.resolve(entry.package) } catch { packageOnA = false }
        const states = mountRowState(mount, entry.rowId)
        assert.equal(states.length, 1, `'${spec.presetId}:${entry.rowId}' is one live row on ${LABEL_A}`)
        if (packageOnA) {
          assert.equal(states[0].disabled, false, `'${spec.presetId}:${entry.rowId}' is enabled on ${LABEL_A} (its package resolves)`)
          assert.equal(states[0].fiber, true, `'${spec.presetId}:${entry.rowId}' actually mounted on ${LABEL_A}`)
        } else {
          assert.equal(states[0].disabled, true, `'${spec.presetId}:${entry.rowId}' is skipped on ${LABEL_A} (no '${entry.package}')`)
          assert.equal(states[0].fiber, false, `'${spec.presetId}:${entry.rowId}' has no fiber on ${LABEL_A}`)
        }
      }
    }
  } finally {
    await booted?.ctx.fiber.dispose()
    booted?.restore()
    rmSync(scratch, { recursive: true, force: true })
  }
})

test('R133-MOUNT-RC5: on the newer host every guarded row is ENABLED — the guard costs no tool', { timeout: 180_000 }, async () => {
  // The other half of the defect: a "fix" that drops the rc.5-only rows would mount everywhere and
  // silently strip schedule/office/time-context from the host that ships them. rc.5 exposes
  // `compositionInventory()`, which reports each live row's evaluated enablement plus its condition.
  if (!existsSync(PIN_HOST_B)) assert.fail(`rc.5 host tree '${PIN_HOST_B}' is missing; the newer-host mount proof cannot be skipped`)
  const scratch = mountScratch('mount-rc5')
  let booted
  try {
    booted = await bootHost(PIN_HOST_B, scratch, [shippedTeamPatch(scratch)])
    const registry = booted.ctx.get('agentPresets')
    assert.notEqual(registry, undefined, 'the host registry activated')
    assert.equal(typeof registry.compositionInventory, 'function', `${LABEL_B} exposes compositionInventory()`)

    const inventory = await registry.compositionInventory()
    for (const spec of TEAM_PRESET_SPECS) {
      const listed = inventory.find((candidate) => candidate.id === spec.presetId)
      assert.notEqual(listed, undefined, `'${spec.presetId}' is declared on ${LABEL_B}`)
      assert.equal(listed.broken, undefined, `'${spec.presetId}' must mount on ${LABEL_B}:\n${listed.broken}`)
      // A row that must be active on every host calibrates the fiber state value for this host build.
      const persona = listed.rows.find((candidate) => candidate.entryId === 'persona')
      assert.notEqual(persona?.fiberState, undefined, `'${spec.presetId}:persona' is live on ${LABEL_B}`)
      const fiberActive = persona.fiberState
      const guarded = new Map(PIN.hostGuards[spec.base]
        .filter((entry) => !ruleIds.has(entry.rowId))
        .map((entry) => [entry.rowId, entry]))
      for (const [rowId, entry] of guarded) {
        const row = listed.rows.find((candidate) => candidate.entryId === rowId)
        assert.notEqual(row, undefined, `'${spec.presetId}:${rowId}' is part of the live composition on ${LABEL_B}`)
        assert.equal(row.enabled, true, `'${spec.presetId}:${rowId}' must stay ENABLED on ${LABEL_B} (guard evaluated false)`)
        assert.equal(typeof row.condition, 'string', `'${spec.presetId}:${rowId}' keeps its guard condition`)
        assert.ok(row.condition.includes(`packageOf`), `'${spec.presetId}:${rowId}' condition is the availability expression`)
        assert.equal(row.fiberState, fiberActive, `'${spec.presetId}:${rowId}' reached the ACTIVE fiber state on ${LABEL_B}`)
      }
    }
  } finally {
    await booted?.ctx.fiber.dispose()
    booted?.restore()
    rmSync(scratch, { recursive: true, force: true })
  }
})

test('R133-MOUNT-CONTROL: the mount assertion is live — a preset with one unresolvable row reads as broken', { timeout: 180_000 }, async () => {
  // Without this, `broken === undefined` above would also pass if the registry ignored rows. One
  // declaration names a module no supported host ships; `resolve` must report it, naming the row.
  if (!existsSync(PIN_HOST_A)) assert.fail(`rc.2 host tree '${PIN_HOST_A}' is missing; the mount control cannot be skipped`)
  const scratch = mountScratch('mount-control')
  let booted
  try {
    const probePatch = join(scratch, 'probe.patch.yml')
    writeFileSync(probePatch, [
      '- insert:',
      '    - id: preset-team-mount-probe',
      "      name: '@deepseek-ai/dsh-agent-preset'",
      '      config:',
      '        id: team-mount-probe',
      '        order: 90',
      '        plugins:',
      '          - id: agent-instructions',
      "            name: '@deepseek-ai/dsh-agent-instructions'",
      '          - id: row-this-host-lacks',
      "            name: '@deepseek-ai/dsh-team-preset-mount-probe-missing'",
      '',
    ].join('\n'))

    booted = await bootHost(PIN_HOST_A, scratch, [probePatch])
    const registry = booted.ctx.get('agentPresets')
    assert.notEqual(registry, undefined, 'the host registry activated')
    const resolved = await registry.resolve('team-mount-probe')
    assert.notEqual(resolved.broken, undefined, 'an unresolvable row must make the preset broken, not silently dropped')
    assert.match(resolved.broken, /row-this-host-lacks/u, resolved.broken)
  } finally {
    await booted?.ctx.fiber.dispose()
    booted?.restore()
    rmSync(scratch, { recursive: true, force: true })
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
// (a rule entry that no supported host carries would be a phantom, and the generator refuses it too).
test('R133-RULE-COVERAGE: every rule row exists in at least one supported host base', () => {
  const baseIds = new Set()
  for (const hostKey of ['a', 'b']) {
    for (const baseId of BASE_IDS) {
      for (const row of PIN.hostRows[hostKey][baseId]) baseIds.add(row.id)
    }
  }
  for (const id of ruleIds) assert.equal(baseIds.has(id), true, `rule row '${id}' exists in a supported host base`)
})
