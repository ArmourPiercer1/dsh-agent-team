#!/usr/bin/env node
/**
 * Generate the two SHIPPED Team presets into `cordis.patch.yml` (R133).
 *
 * The three inputs are separate on purpose:
 *
 *   packages/runtime/src/plugin/vnext/team-preset-bases.json   the pinned base rows + host availability facts
 *   packages/runtime/src/plugin/vnext/team-preset-tools.mjs    the removal RULE + the availability GUARD
 *   this script                                                the YAML rendering + insertion
 *
 * The plugin supports TWO host releases (`0.2.0-rc.2 || 0.2.2-rc.5`) whose `standard` / `cordis`
 * bases compose different rows. Pinning one host's rows shipped rc.5-only rows to an rc.2 deployment,
 * where they never got a fiber and the preset registry reported the WHOLE preset broken. Deleting
 * those rows would be the other half of the bug: the newer host would silently lose tools that work.
 *
 * So the pin takes the BODY-SOURCE host's rows (0.2.2-rc.5) and records, per base, exactly which rows
 * that host declares and the OLDER host lacks (`hostGuards`). The generator attaches the generic
 * Loader availability guard (`disabled: !!js ctx.get('pluginPackages')?.packageOf(…) === undefined`)
 * to each such retained row: the row mounts where its plugin package resolves and is skipped where
 * it does not, so one shipped preset serves both hosts and neither loses a working tool. Rows that
 * exist on only one host in the other direction (rc.2-only delegation rows) are all removed by the
 * closed RULE, never guarded — `--check` fails if any row is left unaccounted for.
 *
 * `cordis.patch.yml` is the shipped artifact. The block between GENERATED markers is owned by this
 * generator; `--check` fails when the file no longer equals what the three inputs produce. That is
 * the "generated-artifact check must fail on drift" requirement: a hand edit of the block, a newer
 * pinned base without regeneration, or a rule change without regeneration are all red.
 *
 * WHY TEXT RENDERING AND NOT `yaml.stringify`: the block must carry the host loader's `!!js` tag and
 * a literal `|` block for the plan-mode section. `yaml.stringify` would quote or re-wrap both. The
 * emitter below is deliberately small and only handles the shapes a preset row contains; anything
 * else throws instead of silently producing a different document.
 *
 * USAGE
 *   node scripts/gen-team-presets.mjs           # rewrite the generated block
 *   node scripts/gen-team-presets.mjs --check   # exit 1 on drift (no write)
 */
import { readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import {
  GENERATED_BLOCK_BEGIN,
  GENERATED_BLOCK_END,
  REASON_CODES,
  TEAM_PRESET_SPECS,
  UNSUPPORTED_TOOL_ROWS,
  applyHostGuards,
  deriveTeamPresetRow,
} from '../packages/runtime/src/plugin/vnext/team-preset-tools.mjs'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '..')
const PATCH_PATH = path.join(ROOT, 'cordis.patch.yml')
const PIN_PATH = path.join(ROOT, 'packages/runtime/src/plugin/vnext/team-preset-bases.json')
/** Every shipped row lives inside the single top-level `- insert:` list (4-space row indent). */
const ROW_INDENT = 4

// ── YAML emitter (preset-row subset only) ────────────────────────────────────────────────────────
const pad = (n) => ' '.repeat(n)

function isMap(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && !('$js' in value)
}

function isPlain(value) {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value)
}

function yamlScalar(value) {
  if (value === null) return 'null'
  if (typeof value === 'boolean' || typeof value === 'number') return String(value)
  const text = String(value)
  if (text.includes('\n')) throw new Error('multiline string reached yamlScalar; emit a block scalar')
  if (/^[A-Za-z_][A-Za-z0-9_@./+-]*$/.test(text)) return text
  return `'${text.replace(/'/g, "''")}'`
}

/**
 * A `!!js` source is re-emitted after the tag. An expression that begins with a YAML indicator (the
 * host files have one: `!ctx.get('profileContext')`) must stay quoted or the tag would swallow it.
 */
function jsScalar(source) {
  const text = String(source)
  if (/^[!&*\-?:|>%@`"'{[#]/.test(text) || /: | #/.test(text)) {
    return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
  }
  return text
}

function emitBlockBody(lines, text, indent) {
  for (const raw of text.split('\n')) lines.push(raw === '' ? '' : pad(indent) + raw)
}

function emitMap(lines, map, indent, firstPrefix = null) {
  const entries = Object.entries(map)
  entries.forEach(([key, value], index) => {
    const prefix = index === 0 && firstPrefix !== null ? firstPrefix : pad(indent)
    if (isMap(value)) {
      lines.push(`${prefix}${key}:`)
      emitMap(lines, value, indent + 2)
      return
    }
    if (Array.isArray(value)) {
      if (value.length === 0) {
        lines.push(`${prefix}${key}: []`)
        return
      }
      lines.push(`${prefix}${key}:`)
      emitSeq(lines, value, indent + 2)
      return
    }
    if (typeof value === 'string' && value.includes('\n')) {
      // Literal block: the host `section` / persona prose must keep its paragraph breaks, and the
      // style matches the host preset files (`key: |` then the text). The chomping indicator is
      // chosen from the value's own trailing newlines so the block round-trips byte-exactly: a `|`
      // would silently append a newline to prose the pin does not carry (and the derivation check
      // would then fail against the raw base).
      const trailing = value.length - value.replace(/\n+$/, '').length
      const indicator = trailing === 0 ? '|-' : trailing === 1 ? '|' : '|+'
      const body = trailing === 0 ? value : value.slice(0, -1)
      lines.push(`${prefix}${key}: ${indicator}`)
      emitBlockBody(lines, body, indent + 2)
      return
    }
    if (value !== null && typeof value === 'object' && '$js' in value) {
      lines.push(`${prefix}${key}: !!js ${jsScalar(value.$js)}`)
      return
    }
    if (!isPlain(value)) throw new Error(`unsupported YAML value at ${key}: ${JSON.stringify(value)}`)
    lines.push(`${prefix}${key}: ${yamlScalar(value)}`)
  })
}

function emitSeq(lines, seq, indent) {
  for (const item of seq) {
    if (isMap(item)) {
      emitMap(lines, item, indent + 2, `${pad(indent)}- `)
      continue
    }
    if (Array.isArray(item)) throw new Error('nested arrays are not part of a preset row')
    if (item !== null && typeof item === 'object' && '$js' in item) {
      lines.push(`${pad(indent)}- !!js ${jsScalar(item.$js)}`)
      continue
    }
    if (!isPlain(item)) throw new Error(`unsupported YAML list item: ${JSON.stringify(item)}`)
    lines.push(`${pad(indent)}- ${yamlScalar(item)}`)
  }
}

/** Render one preset row (list item) as YAML text at {@link ROW_INDENT}. */
function renderRow(row) {
  const lines = []
  emitMap(lines, row, ROW_INDENT + 2, `${pad(ROW_INDENT)}- `)
  return lines.join('\n')
}

// ── rule/base consistency (loud, before any write) ───────────────────────────────────────────────
function flattenRows(rows, out = []) {
  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue
    out.push(row)
    if (Array.isArray(row.config)) flattenRows(row.config, out)
  }
  return out
}

/**
 * Validate the pin BEFORE deriving anything. The pin is the evidence that the shipped rows come from a
 * real supported host AND that every host difference is either guarded (newer-host row the older host
 * lacks) or removed by the closed RULE — never silently dropped.
 */
function loadInputs() {
  const pin = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
  if (pin.schemaVersion !== 3) throw new Error(`unsupported pin schemaVersion ${pin.schemaVersion}`)
  const hosts = pin.provenance?.hosts
  for (const hostKey of ['a', 'b']) {
    const host = hosts?.[hostKey]
    if (!host) throw new Error(`pin provenance has no host "${hostKey}"`)
    if (typeof host.hostVersion !== 'string' || host.hostVersion === '') {
      throw new Error(`pin provenance host "${hostKey}" has no hostVersion`)
    }
    for (const baseId of ['standard', 'cordis']) {
      const file = host.files?.[baseId]
      if (!file?.path || !file?.sha256) throw new Error(`pin provenance host "${hostKey}" has no ${baseId} file (path + sha256)`)
      if (!Array.isArray(pin.hostRows?.[hostKey]?.[baseId])) {
        throw new Error(`pin hostRows.${hostKey}.${baseId} is not a list`)
      }
    }
  }
  const labelA = hosts.a.hostVersion
  const labelB = hosts.b.hostVersion
  if (pin.provenance.bodySource !== 'b') {
    throw new Error(`pin provenance.bodySource must be "b" (bodies come from ${labelB}), got ${JSON.stringify(pin.provenance.bodySource)}`)
  }
  const identity = (hostKey, baseId) =>
    new Map(pin.hostRows[hostKey][baseId].map((row) => [row.id, row.name ?? null]))
  const ruleUnion = new Set()
  for (const hostKey of ['a', 'b']) {
    for (const baseId of ['standard', 'cordis']) {
      for (const row of pin.hostRows[hostKey][baseId]) ruleUnion.add(row.id)
    }
  }
  const missing = UNSUPPORTED_TOOL_ROWS.filter((entry) => !ruleUnion.has(entry.rowId))
  if (missing.length > 0) {
    throw new Error(
      `removal rule names rows no supported host base carries: ${missing.map((entry) => entry.rowId).join(', ')} — the rule and the pin disagree`,
    )
  }
  const ruleRemoved = new Set(UNSUPPORTED_TOOL_ROWS.map((entry) => entry.rowId))
  for (const spec of TEAM_PRESET_SPECS) {
    const base = pin.bases?.[spec.base]
    if (!base) throw new Error(`pin has no base "${spec.base}" for ${spec.presetId}`)
    const a = identity('a', spec.base)
    const b = identity('b', spec.base)
    const pinnedIds = new Set()
    // Every pinned row must be a row the BODY-SOURCE host carries, with the same plugin name.
    for (const row of flattenRows(base.plugins)) {
      pinnedIds.add(row.id)
      const name = row.name ?? null
      if (!b.has(row.id) || b.get(row.id) !== name) {
        throw new Error(
          `pinned base "${spec.base}" carries row '${row.id}' (${name ?? '?'}) that host ${labelB} does not carry — bodies must come from the body-source host`,
        )
      }
    }
    // Availability guards: every row the body-source host declares but the older host lacks, that the
    // RULE does not remove, must carry exactly one guard on its plugin package.
    const guards = new Map()
    for (const entry of pin.hostGuards?.[spec.base] ?? []) {
      if (!entry?.rowId || !entry?.package) throw new Error(`hostGuards.${spec.base} entry without rowId + package`)
      if (guards.has(entry.rowId)) throw new Error(`hostGuards.${spec.base} has two entries for '${entry.rowId}'`)
      if (!pinnedIds.has(entry.rowId)) {
        throw new Error(`hostGuards.${spec.base} names row '${entry.rowId}' the pinned base does not carry`)
      }
      if (entry.presentOn !== labelB) throw new Error(`hostGuards.${spec.base} '${entry.rowId}' must be present on ${labelB}`)
      if (!Array.isArray(entry.absentFrom) || !entry.absentFrom.includes(labelA)) {
        throw new Error(`hostGuards.${spec.base} '${entry.rowId}' must name ${labelA} as the host that lacks it`)
      }
      if (typeof entry.why !== 'string' || entry.why.length < 40) {
        throw new Error(`hostGuards.${spec.base} '${entry.rowId}' needs a row-specific sentence`)
      }
      if (ruleRemoved.has(entry.rowId)) continue // removed rows never ship, so they need no guard
      guards.set(entry.rowId, entry)
    }
    // Rows the OLDER host carries and the body-source host does not simply cannot ship (there is no
    // body to mount), so they are recorded as host-only facts rather than removed by the rule.
    const hostOnlyAll = new Map((pin.hostOnlyRows?.[spec.base] ?? []).map((entry) => [entry.rowId, entry]))
    for (const row of a.keys()) {
      if (pinnedIds.has(row)) continue
      if (!hostOnlyAll.has(row)) {
        throw new Error(`row '${row}' exists on ${labelA} only and is not recorded in hostOnlyRows.${spec.base}`)
      }
    }
    // Every host-only or same-id/different-name row must be accounted for: either rule-removed or guarded.
    const guardIds = new Set(guards.keys())
    const hostOnly = new Map((pin.hostOnlyRows?.[spec.base] ?? []).map((entry) => [entry.rowId, entry]))
    for (const [rowId, entry] of hostOnly) {
      if (!pinnedIds.has(rowId)) {
        // Present on one host only and absent from the pinned (body-source) rows: it cannot ship, and
        // the pin records the fact. Nothing silent here.
        continue
      }
      if (entry.nameMismatch) throw new Error(`pinned row '${rowId}' has different plugin names per host: ${JSON.stringify(entry)}`)
      if (!ruleRemoved.has(rowId) && !guardIds.has(rowId)) {
        throw new Error(`host-only row '${rowId}' (${spec.base}) ships without an availability guard`)
      }
    }
    for (const rowId of guardIds) {
      if (!hostOnly.has(rowId)) throw new Error(`guarded row '${rowId}' (${spec.base}) is not recorded in hostOnlyRows — the guard would be invisible`)
    }
    // Bodies come from the body-source host; the rc.2 body of any differing row must NOT be pinned.
    for (const entry of pin.bodyDifferences?.[spec.base] ?? []) {
      if (entry.chosenFrom !== labelB) {
        throw new Error(`bodyDifferences.${spec.base} row '${entry.rowId}' must pin the ${labelB} body`)
      }
    }
  }
  return pin
}

function buildBlock(pin) {
  const labelA = pin.provenance.hosts.a.hostVersion
  const labelB = pin.provenance.hosts.b.hostVersion
  const chunks = [
    GENERATED_BLOCK_BEGIN,
    '#',
    '# Two presets a Team row can name (`memberPresetId`, or `rootPresetId` for the root): the host',
    `# \`standard\` / \`cordis\` capability set as composed by ${labelB} (the newer supported host),`,
    `# minus the rows that hand a governed Member a path the TeamSession centre does not mediate.`,
    '# The ONE removal rule (row ids + reason codes) lives in',
    '# packages/runtime/src/plugin/vnext/team-preset-tools.mjs; the supported-host bases, the host',
    '# availability facts and the guarded rows are pinned in',
    '# packages/runtime/src/plugin/vnext/team-preset-bases.json. The table a human reads is',
    '# docs/TEAM-PRESETS.md. Regenerate with `node scripts/gen-team-presets.mjs`; `--check` fails on',
    '# any drift between this block and those inputs.',
    '#',
    `# The plugin also supports the older host ${labelA}, whose bases do not compose every row below.`,
    '# Those rows are NOT deleted: each carries a Loader availability guard',
    "# (`disabled: !!js ctx.get('pluginPackages')?.packageOf(\'<pkg>\', baseUrl) === undefined`), so the row",
    '# mounts where its plugin package resolves and is skipped where it does not. The preset therefore',
    `# mounts cleanly on ${labelA} and keeps every tool on ${labelB}.`,
  ]
  for (const spec of TEAM_PRESET_SPECS) {
    const derived = deriveTeamPresetRow(pin.bases[spec.base], spec)
    const guards = (pin.hostGuards[spec.base] ?? []).filter(
      (entry) => !derived.removed.some((removed) => removed.rowId === entry.rowId),
    )
    const { row } = { row: applyHostGuards(derived.row, guards) }
    const removedIds = derived.removed.map((entry) => entry.rowId)
    const bodyDiff = new Set((pin.bodyDifferences[spec.base] ?? []).map((entry) => entry.rowId))
    const retainedIds = new Set(flattenRows(row.config.plugins).map((pluginRow) => pluginRow.id))
    chunks.push('#')
    chunks.push(
      `# ${spec.presetId}: ${spec.summary}.`,
      `#   base: host \`${spec.base}\` — rows + bodies from ${labelB}`,
      `#   removed: ${removedIds.length === 0 ? '(none)' : removedIds.join(', ')}`,
      `#   intended member roles: ${spec.intendedRoles.join(', ')}`,
    )
    for (const entry of derived.removed) {
      chunks.push(`#   - ${entry.rowId} [${entry.reason}] ${entry.why}`)
    }
    chunks.push(
      `#   availability guards (absent on ${labelA}, enabled where the package resolves): ${
        guards.length === 0
          ? '(none)'
          : guards.map((entry) => `${entry.rowId} (${entry.package})`).join(', ')
      }`,
    )
    const differing = [...retainedIds].filter((id) => bodyDiff.has(id))
    if (differing.length > 0) {
      chunks.push(`#   bodies differ between hosts (${labelB} body pinned): ${differing.join(', ')}`)
    }
    chunks.push(renderRow(row))
  }
  chunks.push(GENERATED_BLOCK_END)
  return chunks.join('\n')
}

/**
 * Replace (or insert) the generated block. Insertion point when absent: immediately before the
 * `team-spill-local` row, i.e. after the a5sf governed preset and inside the same `- insert:` list.
 */
function withBlock(source, block) {
  const begin = source.indexOf(GENERATED_BLOCK_BEGIN)
  const end = source.indexOf(GENERATED_BLOCK_END)
  if (begin !== -1 || end !== -1) {
    if (begin === -1 || end === -1) throw new Error('cordis.patch.yml has only ONE of the generated markers')
    const after = source.indexOf('\n', end)
    const tail = after === -1 ? '' : source.slice(after + 1)
    return `${source.slice(0, begin)}${block}\n${tail}`
  }
  const anchor = '    - id: "team-spill-local"'
  const at = source.indexOf(anchor)
  if (at === -1) throw new Error(`no insertion anchor "${anchor.trim()}" in cordis.patch.yml`)
  return `${source.slice(0, at)}${block}\n${source.slice(at)}`
}

// ── order / id collision guard (parsed from the SHIPPED file, not from the pin) ──────────────────
function parseShippedPatch(text) {
  // Structural read only: `!!js` is a loader tag, so swap it for a parseable one; the values are not
  // used here beyond row ids/orders.
  const doc = parseYaml(text.replace(/!!js /g, '!dsh-js '), { customTags: [{ tag: '!dsh-js', resolve: (v) => ({ $js: String(v) }), collection: false }] })
  const rows = (Array.isArray(doc) ? doc : []).flatMap((entry) => (entry && Array.isArray(entry.insert) ? entry.insert : []))
  return rows
}

function assertNoCollision(text) {
  const rows = parseShippedPatch(text)
  const presetRows = rows.filter((row) => row?.name === '@deepseek-ai/dsh-agent-preset')
  const seen = new Map()
  for (const row of presetRows) {
    const order = row.config?.order
    const id = row.config?.id
    if (seen.has(order)) throw new Error(`preset order ${order} is used by both "${seen.get(order)}" and "${id}"`)
    seen.set(order, id)
  }
}

function main(argv) {
  const check = argv.includes('--check')
  const pin = loadInputs()
  const block = buildBlock(pin)
  const current = readFileSync(PATCH_PATH, 'utf8')
  const next = withBlock(current, block)
  // Collisions are checked against the WOULD-BE file so a bad order fails even on --check.
  assertNoCollision(next)
  if (check) {
    if (next !== current) {
      console.error('[gen-team-presets] DRIFT: cordis.patch.yml does not match the rule + pinned bases')
      const currentLines = current.split('\n')
      const nextLines = next.split('\n')
      const limit = Math.max(currentLines.length, nextLines.length)
      for (let i = 0; i < limit; i += 1) {
        if (currentLines[i] !== nextLines[i]) {
          console.error(`  first difference at line ${i + 1}:`)
          console.error(`    committed: ${currentLines[i] ?? '<missing>'}`)
          console.error(`    generated: ${nextLines[i] ?? '<missing>'}`)
          break
        }
      }
      console.error('run: node scripts/gen-team-presets.mjs')
      return 1
    }
    console.log('[gen-team-presets] ok: shipped Team presets match the rule + pinned bases')
    return 0
  }
  if (next !== current) writeFileSync(PATCH_PATH, next)
  console.log(`[gen-team-presets] ${next === current ? 'unchanged' : 'wrote'} cordis.patch.yml (${TEAM_PRESET_SPECS.map((s) => s.presetId).join(', ')})`)
  return 0
}

/**
 * Exports for the collected test (`tests/world-factory/team-presets.test.mjs`): the test asserts the
 * SHIPPED artifact against the same inputs the gate uses, without shelling out to the CLI.
 */
export { buildBlock, withBlock, loadInputs, renderRow }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv.slice(2))
}
