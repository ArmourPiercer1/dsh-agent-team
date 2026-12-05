#!/usr/bin/env node
/**
 * Pinned HOST bases for the two shipped Team presets (R133).
 *
 * WHY THIS EXISTS
 * ---------------
 * `preset-team-standard` / `preset-team-cordis` are DERIVED artifacts: the
 * host's own `standard` / `cordis` agent-preset plugin rows, minus the tool
 * rows a governed Team member must not receive (see
 * `packages/runtime/src/plugin/vnext/team-preset-tools.mjs`). Deriving them at
 * build time from the host tree directly is not reproducible: `tests/
 * deepseek-harness-*` are gitignored (TEST_METHODS §4.2/§7), so a CI checkout
 * has no host source to read. The base rows are therefore PINNED here, with the
 * provenance of the tree they were read from (version + per-file sha256).
 *
 * `--verify` re-reads a host tree (when one is present) and fails if the pinned
 * bases no longer match it. That is the honest boundary: on a machine with the
 * host checkout, drift is loud; on a machine without it, the pin is the input
 * and `docs/TEAM-PRESETS.md` states which host release it came from.
 *
 * USAGE
 *   node scripts/team-preset-bases.mjs --extract [hostTree]   # rewrite the pin
 *   node scripts/team-preset-bases.mjs --verify [hostTree]    # report/compare
 *
 * `hostTree` defaults to `tests/deepseek-harness-next` (the rc.5 trial host).
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'

const HERE = path.dirname(fileURLToPath(import.meta.url))
export const ROOT = path.resolve(HERE, '..')
export const PIN_PATH = path.join(ROOT, 'packages/runtime/src/plugin/vnext/team-preset-bases.json')

/** The two host presets the shipped Team presets are derived from. */
export const BASE_IDS = ['standard', 'cordis']

const PRESET_FILE_REL = 'packages/bundle/web-app/presets'

/**
 * Parse a host preset patch file. `!!js` is a LOADER tag, not YAML: the pinned
 * form tags the same scalars with `!dsh-js` so the YAML parser turns them into
 * `{ $js: '<source>' }` instead of guessing. Every `!!js` in the two files sits
 * in scalar position (`disabled: !!js …`, a `- !!js …` list item), so a textual
 * tag swap is exact, not a heuristic.
 */
export function parsePresetPatch(text) {
  const swapped = text.replace(/!!js /g, '!dsh-js ')
  const jsTag = {
    tag: '!dsh-js',
    resolve: (value) => ({ $js: String(value) }),
    collection: false,
  }
  const doc = parse(swapped, { customTags: [jsTag] })
  const inserted = Array.isArray(doc) ? doc : []
  const rows = inserted.flatMap((entry) => (entry && Array.isArray(entry.insert) ? entry.insert : []))
  const row = rows.find((candidate) => candidate?.name === '@deepseek-ai/dsh-agent-preset')
  if (!row) throw new Error('preset patch has no @deepseek-ai/dsh-agent-preset row')
  if (!Array.isArray(row.config?.plugins)) throw new Error('preset row has no config.plugins list')
  return {
    rowId: row.id,
    order: row.config.order,
    plugins: row.config.plugins,
  }
}

/** Plain JSON view: Maps -> objects, `{ $js }` kept as the pin's expression tag. */
function toJson(value) {
  if (Array.isArray(value)) return value.map(toJson)
  if (value && typeof value === 'object' && !('$js' in value)) {
    const out = {}
    for (const [k, v] of Object.entries(value)) out[k] = toJson(v)
    return out
  }
  return value
}

function readHostVersion(hostTree) {
  const pkg = path.join(hostTree, 'package.json')
  if (!existsSync(pkg)) return null
  try {
    return JSON.parse(readFileSync(pkg, 'utf8')).version ?? null
  } catch {
    return null
  }
}

export function readBases(hostTree) {
  const out = {}
  const provenance = { hostTree: path.relative(ROOT, hostTree) || '.', hostVersion: readHostVersion(hostTree), files: {} }
  for (const baseId of BASE_IDS) {
    const rel = `${PRESET_FILE_REL}/${baseId}.patch.yml`
    const abs = path.join(hostTree, rel)
    if (!existsSync(abs)) throw new Error(`host preset source missing: ${rel} (host tree ${hostTree})`)
    const text = readFileSync(abs, 'utf8')
    const sha256 = createHash('sha256').update(text).digest('hex')
    provenance.files[baseId] = { path: rel, sha256 }
    out[baseId] = toJson(parsePresetPatch(text))
  }
  return { schemaVersion: 1, generatedBy: 'scripts/team-preset-bases.mjs --extract', provenance, bases: out }
}

/** Stable key order so the pin and a re-extraction compare byte-for-byte. */
export function serializePin(pin) {
  return `${JSON.stringify(pin, null, 2)}\n`
}

function diffSummary(pinned, fresh) {
  const lines = []
  for (const baseId of BASE_IDS) {
    const a = JSON.stringify(pinned.bases?.[baseId])
    const b = JSON.stringify(fresh.bases?.[baseId])
    if (a === b) continue
    lines.push(`  base "${baseId}" differs from the pinned host rows`)
    const pa = pinned.bases?.[baseId]?.plugins ?? []
    const pb = fresh.bases?.[baseId]?.plugins ?? []
    const ids = (list) => list.map((row) => row?.id ?? '?')
    const ia = ids(pa)
    const ib = ids(pb)
    if (ia.join(',') !== ib.join(',')) {
      lines.push(`    row ids pinned: ${ia.join(', ')}`)
      lines.push(`    row ids host  : ${ib.join(', ')}`)
      continue
    }
    for (let i = 0; i < pa.length; i += 1) {
      if (JSON.stringify(pa[i]) !== JSON.stringify(pb[i])) {
        lines.push(`    first differing row: "${ia[i]}"`)
        lines.push(`    pinned: ${JSON.stringify(pa[i])}`)
        lines.push(`    host  : ${JSON.stringify(pb[i])}`)
        break
      }
    }
  }
  return lines.join('\n')
}

export function verifyBases(hostTree, { quiet = false } = {}) {
  if (!existsSync(hostTree)) {
    if (!quiet) console.log(`[team-preset-bases] host tree absent (${path.relative(ROOT, hostTree)}); pin is the input — nothing to compare`)
    return { compared: false }
  }
  const pinned = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
  const fresh = readBases(hostTree)
  const same = JSON.stringify(pinned.bases) === JSON.stringify(fresh.bases)
  if (!same) {
    console.error('[team-preset-bases] PINNED BASES ARE STALE against the host tree')
    console.error(diffSummary(pinned, fresh))
    console.error('re-pin with: node scripts/team-preset-bases.mjs --extract')
    return { compared: true, same: false }
  }
  if (!quiet) {
    console.log(`[team-preset-bases] pin matches host ${fresh.provenance.hostVersion ?? '?'} (${BASE_IDS.join(', ')})`)
    for (const baseId of BASE_IDS) {
      console.log(`  ${baseId}: ${pinned.bases[baseId].plugins.length} rows, sha256 ${fresh.provenance.files[baseId].sha256.slice(0, 16)}…`)
    }
  }
  return { compared: true, same: true }
}

function main(argv) {
  const flag = argv[2]
  const treeArg = argv[3]
  const hostTree = path.resolve(ROOT, treeArg ?? 'tests/deepseek-harness-next')
  if (flag === '--extract') {
    const pin = readBases(hostTree)
    writeFileSync(PIN_PATH, serializePin(pin))
    console.log(`[team-preset-bases] wrote ${path.relative(ROOT, PIN_PATH)} from ${pin.provenance.hostTree} (host ${pin.provenance.hostVersion ?? '?'})`)
    for (const baseId of BASE_IDS) console.log(`  ${baseId}: ${pin.bases[baseId].plugins.length} rows pinned`)
    return 0
  }
  if (flag === '--verify') {
    const result = verifyBases(hostTree)
    return result.same === false ? 1 : 0
  }
  console.error('usage: node scripts/team-preset-bases.mjs --extract|--verify [hostTree]')
  return 2
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv)
}
