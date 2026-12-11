#!/usr/bin/env node
// verify-doc-budgets — enforce per-file word ceilings from
// scripts/doc-budgets.manifest.json.
//
// Counting rule (有效词数): count one per Unicode CJK ideograph (Script=Han) plus
// one per maximal Latin/Cyrillic word run; fenced code blocks and inline code
// spans are removed first. This is stable for mixed Chinese/English documents.
// The same rule is documented in the manifest's `_note`.
//
// Gate behavior:
//   BUDGET_EXCEEDED     a budgeted file is above its ceiling
//   BUDGET_FILE_MISSING a budgeted file does not exist on disk
//   BUDGET_CEILING_INVALID / BUDGET_FROZEN_RAISED
//                       manifest defects (non-positive ceiling, or a ceiling
//                       raised above its frozen value)
// A file under the standard's include scope with no budget entry is NOT a
// failure: review governs unbudgeted tiers, so it is printed as an advisory
// count only.
//
// CLI:
//   node scripts/verify-doc-budgets.mjs [--root <dir>] [--json]
//
// Exit codes: 0 pass | 1 findings | 2 REFUSED

import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  REPO_ROOT,
  expandScope,
  loadScope,
  walkRepoFiles,
} from './verify-md-wrap.mjs'

const MANIFEST_FILE = 'scripts/doc-budgets.manifest.json'

/** Remove fenced code blocks (line-oriented: opening fence through matching close). */
function stripFencedCode(source) {
  const kept = []
  let fence = null
  for (const line of source.split(/\r?\n/)) {
    const match = line.match(/^\s*(`{3,}|~{3,})/)
    if (fence) {
      if (match && match[1][0] === fence[0] && match[1].length >= fence.length) fence = null
      continue
    }
    if (match) {
      fence = match[1]
      continue
    }
    kept.push(line)
  }
  return kept.join('\n')
}

/** 有效词数: one per CJK ideograph, one per Latin/Cyrillic word run. */
export function countEffectiveWords(source) {
  const prose = stripFencedCode(source).replace(/`[^`\n]*`/g, ' ')
  const cjk = (prose.match(/\p{Script=Han}/gu) || []).length
  const words = (prose.match(/[\p{Script=Latin}\p{Script=Cyrillic}]+/gu) || []).length
  return cjk + words
}

function parseArgs(argv) {
  const opts = { root: REPO_ROOT, json: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) return { refused: 'ROOT_VALUE_MISSING: --root needs a directory' }
      opts.root = resolve(value)
      index += 1
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg.startsWith('-')) {
      return { refused: `UNKNOWN_FLAG: ${arg} is not a flag of verify-doc-budgets (known: --root, --json)` }
    } else {
      return { refused: `UNEXPECTED_ARGUMENT: ${arg} is not positional input of verify-doc-budgets` }
    }
  }
  return opts
}

/** Standard-scope Markdown files that have no budget entry; advisory only. */
function unbudgetedScopeFiles(root, budgets) {
  let scope
  try {
    scope = loadScope(root)
  } catch {
    return []
  }
  if (!scope) return []
  return expandScope(walkRepoFiles(root), scope.include, scope.exclude)
    .filter((file) => file.endsWith('.md') && !Object.hasOwn(budgets, file))
    .sort()
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.refused) {
    console.error(`verify-doc-budgets: REFUSED ${opts.refused}`)
    process.exit(2)
  }
  const { root, json } = opts

  const manifestPath = join(root, MANIFEST_FILE)
  if (!existsSync(manifestPath)) {
    console.error(`verify-doc-budgets: REFUSED MANIFEST_MISSING: ${MANIFEST_FILE} not found under ${root}`)
    process.exit(2)
  }
  let manifest
  try {
    manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  } catch (error) {
    console.error(`verify-doc-budgets: REFUSED MANIFEST_INVALID: ${error.message}`)
    process.exit(2)
  }
  const budgets = manifest.budgets
  if (budgets === null || typeof budgets !== 'object' || Array.isArray(budgets)) {
    console.error(`verify-doc-budgets: REFUSED MANIFEST_INVALID: "budgets" must be an object of path -> ceiling`)
    process.exit(2)
  }
  const frozen = manifest.frozen === undefined ? {} : manifest.frozen
  if (frozen === null || typeof frozen !== 'object' || Array.isArray(frozen)) {
    console.error(`verify-doc-budgets: REFUSED MANIFEST_INVALID: "frozen" must be an object of path -> ceiling`)
    process.exit(2)
  }

  const rows = []
  const findings = []

  for (const [path, ceiling] of Object.entries(budgets)) {
    if (!Number.isInteger(ceiling) || ceiling <= 0) {
      rows.push({ path, words: null, ceiling, status: 'bad' })
      findings.push({
        code: 'BUDGET_CEILING_INVALID',
        path,
        ceiling,
        detail: `${path}: ceiling must be a positive integer, got ${JSON.stringify(ceiling)}`,
      })
      continue
    }
    if (Object.hasOwn(frozen, path)) {
      const frozenCeiling = frozen[path]
      if (!Number.isInteger(frozenCeiling) || frozenCeiling <= 0) {
        findings.push({
          code: 'BUDGET_CEILING_INVALID',
          path,
          frozen: frozenCeiling,
          detail: `${path}: frozen ceiling must be a positive integer, got ${JSON.stringify(frozenCeiling)}`,
        })
      } else if (ceiling > frozenCeiling) {
        findings.push({
          code: 'BUDGET_FROZEN_RAISED',
          path,
          ceiling,
          frozen: frozenCeiling,
          detail: `${path}: ceiling ${ceiling} rises above its frozen value ${frozenCeiling} — relocate or condense first`,
        })
      }
    }
    const abs = join(root, path)
    if (!existsSync(abs)) {
      rows.push({ path, words: null, ceiling, status: 'miss' })
      findings.push({
        code: 'BUDGET_FILE_MISSING',
        path,
        ceiling,
        detail: `${path}: budgeted file does not exist (renamed or deleted? update ${MANIFEST_FILE} in the same change)`,
      })
      continue
    }
    let words
    try {
      words = countEffectiveWords(readFileSync(abs, 'utf8'))
    } catch (error) {
      console.error(`verify-doc-budgets: REFUSED FILE_UNREADABLE: ${path}: ${error.message}`)
      process.exit(2)
    }
    const over = words > ceiling
    rows.push({ path, words, ceiling, status: over ? 'over' : 'ok' })
    if (over) {
      findings.push({
        code: 'BUDGET_EXCEEDED',
        path,
        words,
        ceiling,
        detail: `${path}: ${words} effective words exceeds the ${ceiling}-word ceiling — relocate or condense (raising a frozen ceiling requires the same justification)`,
      })
    }
  }

  const unbudgeted = unbudgetedScopeFiles(root, budgets)

  if (json) {
    console.log(
      JSON.stringify(
        {
          tool: 'verify-doc-budgets',
          manifest: MANIFEST_FILE,
          checked: rows.length,
          rows,
          advisory: { unbudgeted: unbudgeted.length, files: unbudgeted },
          findings,
        },
        null,
        2,
      ),
    )
    process.exit(findings.length > 0 ? 1 : 0)
  }

  if (rows.length === 0) {
    console.log('verify-doc-budgets: 0 files in scope (manifest "budgets" is empty); nothing to check.')
    process.exit(0)
  }

  const label = { ok: 'ok  ', over: 'OVER', miss: 'MISS', bad: 'BAD ' }
  for (const row of rows) {
    const words = row.words === null ? '—' : String(row.words)
    console.log(`${label[row.status]}  ${words.padStart(6)} / ${String(row.ceiling).padEnd(6)} ${row.path}`)
  }
  if (unbudgeted.length > 0) {
    console.log(
      `advisory: ${unbudgeted.length} file(s) under the standard scope have no budget entry (review governs unbudgeted tiers): ${unbudgeted.join(', ')}`,
    )
  }
  if (findings.length > 0) {
    console.error('verify-doc-budgets failed:')
    for (const finding of findings) console.error(`  ${finding.code}: ${finding.detail}`)
    console.log(`verify-doc-budgets: ${rows.length} budgeted doc(s) checked, ${findings.length} violation(s).`)
    process.exit(1)
  }
  console.log(`verify-doc-budgets: ${rows.length} budgeted docs within ceiling.`)
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) main()
