#!/usr/bin/env node
/**
 * Generate the two SHIPPED Team presets into `cordis.patch.yml` (R133).
 *
 * The three inputs are separate on purpose:
 *
 *   packages/runtime/src/plugin/vnext/team-preset-bases.json   the pinned HOST base rows
 *   packages/runtime/src/plugin/vnext/team-preset-tools.mjs    the removal RULE (+ reason codes)
 *   this script                                                the YAML rendering + insertion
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
  TEAM_PRESET_SPECS,
  UNSUPPORTED_TOOL_ROWS,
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
function loadInputs() {
  const pin = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
  if (pin.schemaVersion !== 1) throw new Error(`unsupported pin schemaVersion ${pin.schemaVersion}`)
  const ruleUnion = new Set()
  for (const spec of TEAM_PRESET_SPECS) {
    const base = pin.bases?.[spec.base]
    if (!base) throw new Error(`pin has no base "${spec.base}" for ${spec.presetId}`)
    const collect = (rows) => {
      for (const row of rows) {
        ruleUnion.add(row.id)
        if (Array.isArray(row.config)) collect(row.config)
      }
    }
    collect(base.plugins)
  }
  const missing = UNSUPPORTED_TOOL_ROWS.filter((entry) => !ruleUnion.has(entry.rowId))
  if (missing.length > 0) {
    throw new Error(
      `removal rule names rows no pinned base carries: ${missing.map((entry) => entry.rowId).join(', ')} — the rule and the pin disagree`,
    )
  }
  return pin
}

function buildBlock(pin) {
  const chunks = [
    GENERATED_BLOCK_BEGIN,
    '#',
    '# Two presets a Team row can name (`memberPresetId`, or `rootPresetId` for the root): the host',
    '# `standard` / `cordis` capability set minus the rows that hand a governed Member a path the',
    '# TeamSession centre does not mediate. The ONE rule (row ids + reason codes) lives in',
    '# packages/runtime/src/plugin/vnext/team-preset-tools.mjs; the host base rows are pinned in',
    '# packages/runtime/src/plugin/vnext/team-preset-bases.json. The table a human reads is',
    '# docs/TEAM-PRESETS.md. Regenerate with `node scripts/gen-team-presets.mjs`; `--check` fails on',
    '# any drift between this block and those inputs.',
  ]
  for (const spec of TEAM_PRESET_SPECS) {
    const { row, removed } = deriveTeamPresetRow(pin.bases[spec.base], spec)
    const removedIds = removed.map((entry) => entry.rowId)
    chunks.push('#')
    chunks.push(
      `# ${spec.presetId}: ${spec.summary}.`,
      `#   base: host \`${spec.base}\` (${pin.provenance.hostVersion ?? 'pinned'}) · removed: ${removedIds.length === 0 ? '(none)' : removedIds.join(', ')}`,
      `#   intended member roles: ${spec.intendedRoles.join(', ')}`,
    )
    for (const entry of removed) {
      chunks.push(`#   - ${entry.rowId} [${entry.reason}] ${entry.why}`)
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
