#!/usr/bin/env node
/**
 * Pinned HOST bases for the two shipped Team presets (R133, host-agnostic since R167).
 *
 * WHY THIS EXISTS
 * ---------------
 * `preset-team-standard` / `preset-team-cordis` are DERIVED artifacts: the host's own
 * `standard` / `cordis` agent-preset plugin rows, minus the tool rows a governed Team member must
 * not receive (see `packages/runtime/src/plugin/vnext/team-preset-tools.mjs`). Deriving them at
 * build time from the host tree directly is not reproducible: `tests/deepseek-harness-*` are
 * gitignored (TEST_METHODS §4.2/§7), so a CI checkout has no host source to read. The base rows are
 * therefore PINNED here, with the provenance of the trees they were read from (version + per-file
 * sha256).
 *
 * TWO SUPPORTED HOSTS, ONE DERIVATION
 * -----------------------------------
 * package.json supports TWO host releases (`"0.2.0-rc.2 || 0.2.2-rc.5"`) and the two compose
 * DIFFERENT base rows (rc.5 adds `time-context` / `tool-schedule` / `tool-office` /
 * `tool-plugin-market`; rc.2 adds the list-agents / codex / claude-code / ralph delegation rows).
 * Pinning just one tree is what shipped rc.5-only rows to an rc.2 deployment, where they never got
 * a fiber and broke the WHOLE preset (agent-preset-registry: "never started").
 *
 * The fix must not silently strip tools from the newer host either, so the pin derives from the
 * BODY-SOURCE host (B = 0.2.2-rc.5) and records:
 *
 *   - `hostRows.a` / `hostRows.b`: every row identity + body sha256 each host carries;
 *   - `hostGuards.<base>`: rows the body source declares but the older host does not. Those ship
 *     with a Loader-level `disabled: !!js` availability guard (the expression lives in
 *     `team-preset-tools.mjs`): the row enables where its plugin package resolves and disables where
 *     it does not, so the preset mounts cleanly on BOTH hosts and keeps the tool on the newer one;
 *   - `hostOnlyRows.<base>`: every row that exists on only one host (either direction), plus
 *     same-id/different-plugin-name rows. Nothing about the host gap is silent;
 *   - `bodyDifferences.<base>`: shared rows whose bodies differ, with both hashes and the field list
 *     (`chosenFrom` = body source).
 *
 * `--verify` re-reads BOTH host trees (when present) and fails if the pin no longer matches. On a
 * machine without the checkouts the pin is the input and `docs/TEAM-PRESETS.md` states which host
 * releases it came from.
 *
 * USAGE
 *   node scripts/team-preset-bases.mjs --extract [--host-a <rc.2 tree>] [--host-b <rc.5 tree>]
 *   node scripts/team-preset-bases.mjs --verify  [--host-a <rc.2 tree>] [--host-b <rc.5 tree>]
 *
 * Flags added for the two-tree intersection (both optional):
 *   --host-a <path>  SUPPORTED host tree that supplies the BODIES (default
 *                    `tests/deepseek-harness-test-use`, 0.2.0-rc.2)
 *   --host-b <path>  the other SUPPORTED host tree, intersected against A (default
 *                    `tests/deepseek-harness-next`, 0.2.2-rc.5)
 *
 * Older single-tree invocations (`--extract [hostTree]`) are rejected on purpose: one tree is
 * exactly the defect this pin exists to prevent.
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

/** Default host trees: A supplies the pinned bodies, B is intersected against. */
export const DEFAULT_HOST_A = 'tests/deepseek-harness-test-use'
export const DEFAULT_HOST_B = 'tests/deepseek-harness-next'

const PRESET_FILE_REL = 'packages/bundle/web-app/presets'
const PIN_SCHEMA_VERSION = 3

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

/** Flatten a preset's plugin tree, remembering the enclosing group id (`null` at top level). */
function flattenRows(rows, group = null, out = []) {
  for (const row of rows ?? []) {
    if (!row || typeof row !== 'object') continue
    out.push({ row, group })
    if (Array.isArray(row.config)) flattenRows(row.config, row.id, out)
  }
  return out
}

/**
 * sha256 of a row's OWN body. A group row's `config` is its child list, and children are compared
 * individually (an excluded child is a host-only row, not a body change), so a
 * group is hashed without that list. Leaves hash their full body.
 */
function rowBodyHash(row) {
  const body = Array.isArray(row?.config)
    ? Object.fromEntries(Object.entries(row).filter(([key]) => key !== 'config'))
    : row
  return createHash('sha256').update(JSON.stringify(body)).digest('hex')
}

/** The scalar keys that differ between two rows (used by `bodyDifferences[].fields`). */
function differingFields(a, b) {
  const keys = new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])
  return [...keys].filter((key) => JSON.stringify(a?.[key]) !== JSON.stringify(b?.[key])).sort()
}

/** Every row identity + body hash a host base carries, flat (`group` names the parent row id). */
function hostRowsOf(base) {
  return flattenRows(base.plugins).map(({ row, group }) => ({
    id: row.id,
    name: row.name ?? null,
    group,
    sha256: rowBodyHash(row),
  }))
}

/** Package that owns a plugin specifier; `cordis:*` composition rows own no package. */
function packageOfName(name) {
  if (typeof name !== 'string' || name.startsWith('cordis:')) return undefined
  return name.split('/').slice(0, 2).join('/')
}

function guardWhy(row, labelA, labelB) {
  const pkg = packageOfName(row.name)
  return `row '${row.id}' (${row.name ?? '?'}) is declared by the ${labelB} base but absent from ${labelA}; the shipped row therefore carries a Loader availability guard on plugin package \`${pkg ?? '?'}\` (disabled when that package cannot be resolved at mount time). This is not a removal: on ${labelB} the row stays enabled.`
}

/**
 * Rows the BODY-SOURCE host declares that the other supported host does not. These are not dropped:
 * the shipped row carries a Loader-level availability guard so it enables on the host that has the
 * plugin and disables on the host that does not (a disabled row is skipped by the preset audit,
 * whereas a missing plugin would read as "never started" and break the whole preset).
 */
function hostGuardsOf(rowsA, rowsB, labelA, labelB) {
  const mapA = new Map(rowsA.map(({ row }) => [row.id, row]))
  const out = []
  for (const { row, group } of rowsB) {
    if (mapA.has(row.id)) continue
    out.push({
      rowId: row.id,
      name: row.name ?? null,
      group,
      package: packageOfName(row.name) ?? null,
      presentOn: labelB,
      absentFrom: [labelA],
      why: guardWhy(row, labelA, labelB),
    })
  }
  return out
}

/**
 * Every base row that exists on only one supported host (both directions), plus same-id rows whose
 * plugin `name` differs. Recorded so "the host bases differ here" is never silent; rows that are
 * neither guarded nor removed must not exist (the generator refuses).
 */
function hostOnlyRowsOf(rowsA, rowsB, labelA, labelB) {
  const mapA = new Map(rowsA.map(({ row }) => [row.id, row]))
  const mapB = new Map(rowsB.map(({ row }) => [row.id, row]))
  const out = []
  for (const { row, group } of rowsA) {
    const other = mapB.get(row.id)
    if (other === undefined) {
      out.push({ rowId: row.id, name: row.name ?? null, group, presentOn: labelA })
      continue
    }
    if ((other.name ?? null) !== (row.name ?? null)) {
      out.push({
        rowId: row.id,
        nameA: row.name ?? null,
        nameB: other.name ?? null,
        group,
        presentOn: `${labelA}+${labelB}`,
        nameMismatch: true,
      })
    }
  }
  for (const { row, group } of rowsB) {
    if (mapA.has(row.id)) continue
    out.push({ rowId: row.id, name: row.name ?? null, group, presentOn: labelB })
  }
  return out
}

/**
 * Shared rows whose own body differs between the two hosts. The pinned body is the BODY-SOURCE
 * (newer) host's, recorded here with both hashes and the differing fields.
 */
function bodyDifferencesOf(rowsA, rowsB, labelA, labelB) {
  const mapB = new Map(rowsB.map(({ row }) => [row.id, row]))
  const out = []
  for (const { row, group } of rowsA) {
    const other = mapB.get(row.id)
    if (!other || (other.name ?? null) !== (row.name ?? null)) continue
    const shaA = rowBodyHash(row)
    const shaB = rowBodyHash(other)
    if (shaA === shaB) continue
    out.push({
      rowId: row.id,
      group,
      fields: differingFields(
        Array.isArray(row.config) ? { ...row, config: undefined } : row,
        Array.isArray(other.config) ? { ...other, config: undefined } : other,
      ),
      sha256: { [labelA]: shaA, [labelB]: shaB },
      chosenFrom: labelB,
    })
  }
  return out
}

function readHostBase(hostTree, baseId) {
  const rel = `${PRESET_FILE_REL}/${baseId}.patch.yml`
  const abs = path.join(hostTree, rel)
  if (!existsSync(abs)) throw new Error(`host preset source missing: ${rel} (host tree ${hostTree})`)
  const text = readFileSync(abs, 'utf8')
  return {
    hostTree: path.relative(ROOT, hostTree) || '.',
    hostVersion: readHostVersion(hostTree),
    file: { path: rel, sha256: createHash('sha256').update(text).digest('hex') },
    base: toJson(parsePresetPatch(text)),
  }
}

function hostLabel(read, fallback) {
  return read.hostVersion ?? fallback
}

/**
 * Build the pin from two SUPPORTED host trees.
 *
 * The BODY-SOURCE is host B (the newer release): the shipped presets derive from its `standard` /
 * `cordis` rows. Host A is read for three facts that keep the derivation honest: which rows exist
 * there, which B rows it lacks (those get a Loader availability guard), and which shared rows have a
 * different body (recorded, body from B).
 *
 * @param {{ hostA: string, hostB: string }} trees - the older supported host and the body source.
 * @returns {object} the pin document written to `team-preset-bases.json`.
 */
export function buildPinFromHosts({ hostA, hostB }) {
  const aByBase = {}
  const bByBase = {}
  for (const baseId of BASE_IDS) {
    aByBase[baseId] = readHostBase(hostA, baseId)
    bByBase[baseId] = readHostBase(hostB, baseId)
  }
  const labelA = hostLabel(aByBase[BASE_IDS[0]], 'host-a')
  const labelB = hostLabel(bByBase[BASE_IDS[0]], 'host-b')

  const pin = {
    schemaVersion: PIN_SCHEMA_VERSION,
    generatedBy: `scripts/team-preset-bases.mjs --extract --host-a ${path.relative(ROOT, hostA) || '.'} --host-b ${path.relative(ROOT, hostB) || '.'}`,
    provenance: {
      bodySource: 'b',
      hosts: {
        a: {
          hostTree: aByBase[BASE_IDS[0]].hostTree,
          hostVersion: labelA,
          files: Object.fromEntries(BASE_IDS.map((baseId) => [baseId, aByBase[baseId].file])),
        },
        b: {
          hostTree: bByBase[BASE_IDS[0]].hostTree,
          hostVersion: labelB,
          files: Object.fromEntries(BASE_IDS.map((baseId) => [baseId, bByBase[baseId].file])),
        },
      },
    },
    bases: {},
    hostRows: { a: {}, b: {} },
    hostGuards: {},
    hostOnlyRows: {},
    bodyDifferences: {},
  }

  for (const baseId of BASE_IDS) {
    const a = aByBase[baseId]
    const b = bByBase[baseId]
    if (a.base.rowId !== b.base.rowId) {
      throw new Error(`host preset row id differs for "${baseId}": ${a.base.rowId} vs ${b.base.rowId}`)
    }
    const rowsA = flattenRows(a.base.plugins)
    const rowsB = flattenRows(b.base.plugins)
    pin.bases[baseId] = {
      rowId: b.base.rowId,
      order: b.base.order,
      plugins: b.base.plugins,
    }
    pin.hostRows.a[baseId] = hostRowsOf(a.base)
    pin.hostRows.b[baseId] = hostRowsOf(b.base)
    pin.hostGuards[baseId] = hostGuardsOf(rowsA, rowsB, labelA, labelB)
    pin.hostOnlyRows[baseId] = hostOnlyRowsOf(rowsA, rowsB, labelA, labelB)
    pin.bodyDifferences[baseId] = bodyDifferencesOf(rowsA, rowsB, labelA, labelB)
  }
  return pin
}

/** Stable key order so the pin and a re-extraction compare byte-for-byte. */
export function serializePin(pin) {
  return `${JSON.stringify(pin, null, 2)}\n`
}

function diffSummary(pinned, fresh) {
  const lines = []
  const pairs = [
    ['bases', pinned.bases, fresh.bases],
    ['hostRows', pinned.hostRows, fresh.hostRows],
    ['hostGuards', pinned.hostGuards, fresh.hostGuards],
    ['hostOnlyRows', pinned.hostOnlyRows, fresh.hostOnlyRows],
    ['bodyDifferences', pinned.bodyDifferences, fresh.bodyDifferences],
  ]
  for (const [label, a, b] of pairs) {
    if (JSON.stringify(a) === JSON.stringify(b)) continue
    lines.push(`  ${label} differs from the pinned host rows`)
    if (label === 'bases') {
      for (const baseId of BASE_IDS) {
        const ids = (list) => (list ?? []).map((row) => row?.id ?? '?')
        const ia = ids(a?.[baseId]?.plugins)
        const ib = ids(b?.[baseId]?.plugins)
        if (ia.join(',') !== ib.join(',')) {
          lines.push(`    base "${baseId}" row ids pinned: ${ia.join(', ')}`)
          lines.push(`    base "${baseId}" row ids host  : ${ib.join(', ')}`)
        } else {
          lines.push(`    base "${baseId}" bodies differ`)
        }
      }
    }
  }
  return lines.join('\n')
}

function pinHost(pinned, key) {
  return pinned?.provenance?.hosts?.[key] ?? null
}

export function verifyBases({ hostA, hostB }, { quiet = false } = {}) {
  const missing = [hostA, hostB].filter((tree) => !existsSync(tree))
  if (missing.length > 0) {
    if (!quiet) {
      console.log(`[team-preset-bases] host tree absent (${missing.map((tree) => path.relative(ROOT, tree) || tree).join(', ')}); pin is the input — nothing to compare`)
    }
    return { compared: false }
  }
  const pinned = JSON.parse(readFileSync(PIN_PATH, 'utf8'))
  const fresh = buildPinFromHosts({ hostA, hostB })
  const same =
    JSON.stringify(pinned.bases) === JSON.stringify(fresh.bases) &&
    JSON.stringify(pinned.hostRows) === JSON.stringify(fresh.hostRows) &&
    JSON.stringify(pinned.hostGuards) === JSON.stringify(fresh.hostGuards) &&
    JSON.stringify(pinned.hostOnlyRows) === JSON.stringify(fresh.hostOnlyRows) &&
    JSON.stringify(pinned.bodyDifferences) === JSON.stringify(fresh.bodyDifferences) &&
    JSON.stringify(pinHost(pinned, 'a')?.files) === JSON.stringify(pinHost(fresh, 'a')?.files) &&
    JSON.stringify(pinHost(pinned, 'b')?.files) === JSON.stringify(pinHost(fresh, 'b')?.files) &&
    pinHost(pinned, 'a')?.hostVersion === pinHost(fresh, 'a')?.hostVersion &&
    pinHost(pinned, 'b')?.hostVersion === pinHost(fresh, 'b')?.hostVersion
  if (!same) {
    console.error('[team-preset-bases] PINNED BASES ARE STALE against the host trees')
    console.error(diffSummary(pinned, fresh))
    console.error('re-pin with: node scripts/team-preset-bases.mjs --extract')
    return { compared: true, same: false }
  }
  if (!quiet) {
    console.log(`[team-preset-bases] pin matches the ${pinHost(fresh, 'a')?.hostVersion ?? '?'} × ${pinHost(fresh, 'b')?.hostVersion ?? '?'} bases (${BASE_IDS.join(', ')}); bodies from ${pinHost(fresh, 'b')?.hostVersion ?? '?'}`)
    for (const baseId of BASE_IDS) {
      console.log(`  ${baseId}: ${pinned.bases[baseId].plugins.length} top-level rows, ${pinned.hostGuards[baseId].length} availability guards, ${pinned.hostOnlyRows[baseId].length} host-only/base-mismatch rows`)
    }
  }
  return { compared: true, same: true }
}

/** Read optional `--flag <value>` pairs; unknown flags are a hard error. */
function parseFlags(args) {
  const flags = {}
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i]
    if (!arg.startsWith('--')) throw new Error(`unexpected argument "${arg}" (pass --host-a/--host-b)`)
    if (arg !== '--host-a' && arg !== '--host-b') throw new Error(`unknown flag "${arg}"`)
    const value = args[i + 1]
    if (typeof value !== 'string' || value.startsWith('--')) throw new Error(`${arg} needs a tree path`)
    flags[arg.slice(2)] = value
    i += 1
  }
  return {
    hostA: path.resolve(ROOT, flags['host-a'] ?? DEFAULT_HOST_A),
    hostB: path.resolve(ROOT, flags['host-b'] ?? DEFAULT_HOST_B),
  }
}

function main(argv) {
  const flag = argv[2]
  const trees = parseFlags(argv.slice(3))
  if (flag === '--extract') {
    const pin = buildPinFromHosts(trees)
    writeFileSync(PIN_PATH, serializePin(pin))
    console.log(`[team-preset-bases] wrote ${path.relative(ROOT, PIN_PATH)}; bodies from ${pin.provenance.hosts.b.hostVersion} (${path.relative(ROOT, trees.hostB) || '.'}), checked against ${pin.provenance.hosts.a.hostVersion} (${path.relative(ROOT, trees.hostA) || '.'})`)
    for (const baseId of BASE_IDS) {
      console.log(`  ${baseId}: ${pin.bases[baseId].plugins.length} top-level rows pinned, ${pin.hostGuards[baseId].length} availability guards, ${pin.hostOnlyRows[baseId].length} host-only/base-mismatch rows, ${pin.bodyDifferences[baseId].length} body differences`)
    }
    return 0
  }
  if (flag === '--verify') {
    const result = verifyBases(trees)
    return result.same === false ? 1 : 0
  }
  console.error('usage: node scripts/team-preset-bases.mjs --extract|--verify [--host-a <tree>] [--host-b <tree>]')
  return 2
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv)
  } catch (error) {
    console.error(`[team-preset-bases] ${error.message}`)
    process.exitCode = 2
  }
}
