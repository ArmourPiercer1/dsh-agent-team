/**
 * a5sf-shipped-layer.mjs — read the SHIPPED `cordis.patch.yml` and compose the
 * few rows a World needs, without ever editing the file.
 *
 * WHY THIS IS A LIB. Two drivers now boot the same team row: the headless
 * one-shot shell-task driver and the real-browser one. Both must agree on
 * exactly one thing — which rows the shipped layer carries, and what its
 * platform `!!js` predicates resolve to in THIS environment. Copying that
 * knowledge into a second driver is how two drivers start measuring two
 * different products.
 *
 * WHAT IT DOES NOT DO. No boot, no World, no port, no DSH_HOME. It reads the
 * layer, resolves the `!!js` markers INSIDE one composed row (recording every
 * substitution) and returns rows; the caller owns the rest.
 *
 * The `!!js` shapes, and why a whole-file `new Function` is wrong: the layer's
 * own comment block QUOTES one expression as prose (a naive evaluation dies
 * with "Unexpected end of input"), and the row-context kind reads a loader this
 * process does not have. So each expression is parsed to a marker first, and
 * only the markers inside a row the caller actually composes are evaluated —
 * an unevaluable expression outside `disabled:` is a hard error, never a guess.
 *
 * @module tests/world-factory/lib/a5sf-shipped-layer
 */
import { lstatSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'

/**
 * The pristine host tree: the workspace-local test checkout when it exists,
 * otherwise the sibling layout the suite documents (TEST_METHODS §4.2).
 *
 * @param {string} repoRoot
 * @returns {string}
 */
export function hostTreePath(repoRoot) {
  const local = join(repoRoot, 'tests', 'deepseek-harness-test-use')
  try {
    const st = lstatSync(local)
    if (st.isDirectory() && st.isSymbolicLink() === false) return local
  } catch { /* absent */ }
  return resolve(repoRoot, '..', '..', 'tests', 'deepseek-harness-test-use')
}

/**
 * The shipped layer's rows, flattened (an `insert:` block is a list of rows).
 *
 * `!!js` expressions are replaced by `{ __dshJsExpr: <source> }` markers; pass
 * a row through {@link resolveRowJs} before handing it to the loader.
 *
 * @param {string} repoRoot
 * @returns {{ rows: object[] }}
 */
export function shippedLayer(repoRoot) {
  const require_ = createRequire(join(repoRoot, 'package.json'))
  const YAML = require_('yaml')
  const raw = readFileSync(join(repoRoot, 'cordis.patch.yml'), 'utf8')
  const marker = (expr) => JSON.stringify({ __dshJsExpr: expr })
  const withMarkers = raw.split('\n').map((line) => {
    if (line.trimStart().startsWith('#')) return line
    return line.replace(/!!js[ \t]+([^\n]+)/gu, (_m, expr) => marker(expr.trim()))
  }).join('\n')
  const doc = YAML.parse(withMarkers)
  const rows = []
  const visit = (list) => {
    for (const row of list ?? []) {
      if (Array.isArray(row?.insert)) { visit(row.insert); continue }
      rows.push(row)
    }
  }
  visit(doc)
  return { rows }
}

/**
 * Resolve the `!!js` markers inside ONE row this caller actually composes.
 *
 * The row-context expressions are `disabled:` predicates asked as "is the
 * package absent"; every shipped package IS installed in this environment, so
 * the stub below answers faithfully and every substitution is RECORDED. An
 * expression outside `disabled:` that cannot be evaluated is a hard error.
 *
 * @param {object} row
 * @param {string} label - used in errors and in the substitution record
 * @returns {{ row: object, jsSubstitutions: object[] }}
 */
export function resolveRowJs(row, label) {
  const jsSubstitutions = []
  const evalCtx = {
    get: () => ({ packageOf: () => Object.freeze({ stub: 'every shipped package is present' }) }),
  }
  const walk = (value, path) => {
    if (Array.isArray(value)) return value.map((item, i) => walk(item, `${path}[${String(i)}]`))
    if (value !== null && typeof value === 'object') {
      const keys = Object.keys(value)
      if (keys.length === 1 && keys[0] === '__dshJsExpr') {
        const source = String(value.__dshJsExpr)
        try {
          const resolved = new Function('ctx', `"use strict";return (${source})`)(evalCtx)
          jsSubstitutions.push({ row: label, path, expression: source, value: resolved })
          return resolved
        } catch (error) {
          if (!path.endsWith('.disabled')) {
            throw new Error(`${label}:${path} carries an unevaluable !!js expression (${String(error?.message ?? error)}): ${source}`)
          }
          jsSubstitutions.push({ row: label, path, expression: source, value: false, fallback: String(error?.message ?? error) })
          return false
        }
      }
      const out = {}
      for (const key of keys) out[key] = walk(value[key], `${path}.${key}`)
      return out
    }
    return value
  }
  const resolved = walk(row, label)
  return { row: resolved, jsSubstitutions }
}
