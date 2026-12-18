// Expected identities are reviewed as data. Source discovery never writes the expectations.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'
import { digest } from './scope.mjs'

export const requiredFile = 'dev/engineering/v040/required-identity.json'
export const scenarioFile = 'scripts/v040/scenarios.json'
const attributes = ['id', 'name', 'group', 'variant', 'owner', 'product', 'host', 'backend']
const nonempty = value => typeof value === 'string' && value.length && value.trim() === value
const pairs = ['assertions', 'evidence']

export function inventory(rows) {
  assert(Array.isArray(rows) && rows.length, 'empty identity set')
  const ids = new Set()
  const titles = new Set()
  for (const item of rows) {
    for (const key of attributes) assert(nonempty(item[key]), 'bad ' + key + ' on ' + item.id)
    for (const key of pairs) {
      const values = item[key]
      assert(Array.isArray(values) && values.length && values.every(nonempty), 'missing ' + key + ' on ' + item.id)
      assert.equal(new Set(values).size, values.length, 'duplicate ' + key + ' on ' + item.id)
    }
    assert(!ids.has(item.id), 'duplicate identity ' + item.id)
    assert(!titles.has(item.name), 'ambiguous case ' + item.name)
    ids.add(item.id)
    titles.add(item.name)
  }
  return rows.toSorted((a, b) => a.id < b.id ? -1 : 1)
}

export function expand(scenarios) {
  return inventory(scenarios.flatMap(({ tests, ...group }) => {
    assert(Array.isArray(tests) && tests.length, 'empty scenario ' + group.group)
    return tests.map(([id, name, ...assertions]) => ({ ...group, id, name, assertions }))
  }))
}

// A lane authors assertions before implementing a test. Only the integrator
// regenerates the aggregate from these inputs when accepting the lane.
export function declared(paths, read) {
  const extra = paths.filter(p => p.endsWith('.scenarios.json')).sort()
  return expand([scenarioFile, ...extra].flatMap(file => JSON.parse(read(file))))
}

export function compare(required, proposed) {
  const current = new Map(inventory(proposed).map(row => [row.id, row]))
  const missing = inventory(required).filter(item => !isDeepStrictEqual(item, current.get(item.id)))
  assert(!missing.length, 'missing or changed required identities: ' + missing.map(x => x.id).join(', '))
}

export function validateLane(rows, group) {
  const requested = rows.filter(row => row.group === group)
  assert(requested.length, 'empty group ' + group)
  return requested
}

// This suite uses named top-level tests. A dynamically generated test can only be
// added by first teaching this independent collector to enumerate its cases.
export function collect(files, expected) {
  const pending = new Map(inventory(expected).map(item => [item.name, item]))
  const found = []
  for (const [file, source] of Object.entries(files)) {
    const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
    assert(!parsed.parseDiagnostics.length, 'syntax error ' + file)
    const before = found.length
    for (const statement of parsed.statements) {
      if (!ts.isExpressionStatement(statement) || !ts.isCallExpression(statement.expression)) continue
      const { expression, arguments: args } = statement.expression
      if (ts.isPropertyAccessExpression(expression) && expression.expression.getText() === 'test') {
        throw Error('unsupported test modifier ' + expression.getText() + ' in ' + file)
      }
      if (!ts.isIdentifier(expression) || expression.text !== 'test') continue
      assert(args.length >= 2 && ts.isStringLiteral(args[0]), 'literal test name required in ' + file)
      const name = args[0].text
      const fn = args.at(-1)
      assert((ts.isArrowFunction(fn) || ts.isFunctionExpression(fn)) &&
        (!ts.isBlock(fn.body) || fn.body.statements.some(statement => !ts.isEmptyStatement(statement))),
      'missing test body ' + name)
      const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed })
      const body = digest(printer.printNode(ts.EmitHint.Expression, fn, parsed))
      if (args.length > 2) {
        assert(args.length === 3 && ts.isObjectLiteralExpression(args[1]) && args[1].properties.every(prop =>
          ts.isPropertyAssignment(prop) && prop.name.getText() === 'timeout' && ts.isNumericLiteral(prop.initializer)),
        'unsupported test options ' + name)
      }
      const item = pending.get(name)
      assert(item, 'unexpected or duplicate test ' + name + ' in ' + file)
      pending.delete(name)
      found.push({ ...item, file, body })
    }
    assert(found.length > before, 'no cases found in ' + file)
  }
  assert(!pending.size, 'uncollected: ' + [...pending.values()].map(x => x.id).join(', '))
  return found
}

export function auditResults(expected, receipts, binding) {
  const byId = new Map(inventory(expected).map(item => [item.id, item]))
  const failed = []
  const blocked = []
  const seen = new Set()
  for (const row of receipts) {
    const item = byId.get(row.id)
    const fail = reason => failed.push({ id: row.id, reason })
    if (!item) { fail('unknown receipt'); continue }
    if (seen.has(row.id)) { fail('duplicate receipt'); continue }
    seen.add(row.id)
    const expectedFields = { ...item, ...binding }
    const difference = Object.keys(expectedFields).find(key => !isDeepStrictEqual(expectedFields[key], row[key]))
    if (difference) fail('mismatched ' + difference)
    else if (['SKIP', 'CANCELLED', 'TIMEOUT', 'MISSING', 'BLOCKED'].includes(row.status)) {
      blocked.push({ id: row.id, reason: row.reason || row.status })
    } else if (row.status !== 'PASS') fail(row.reason || 'failed or invalid verdict')
  }
  for (const id of byId.keys()) if (!seen.has(id)) blocked.push({ id, reason: 'missing receipt' })
  return { verdict: failed.length ? 'FAIL' : blocked.length ? 'BLOCKED' : 'PASS', failed, blocked }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert.deepEqual(process.argv.slice(2), ['--emit'])
  const inputs = readdirSync('tests/v040', { recursive: true }).filter(p => p.endsWith('.scenarios.json'))
  const required = declared(inputs.map(p => 'tests/v040/' + p), file => readFileSync(file, 'utf8'))
  writeFileSync(requiredFile, JSON.stringify(required, null, 2) + '\n')
  console.log('Identities written for independent review:', required.length)
}
