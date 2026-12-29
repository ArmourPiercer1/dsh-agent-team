// From the repository root with the locked TypeScript version. Reads only Git objects.
import { execFileSync } from 'node:child_process'
import { posix as path } from 'node:path'
import { strict as assert } from 'node:assert'
import ts from 'typescript'

const base = '6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f'
const git = (args, input) => execFileSync('git', args, { input, maxBuffer: 32 * 1024 ** 2 })
const tree = git(['ls-tree', '-r', '-z', base, '--', 'packages']).toString().split('\0')
const blobs = new Map()
for (const entry of tree) {
  if (!entry) continue
  const [meta, name] = entry.split('\t')
  if (!/\.(?:tsx?|mjs)$/.test(name) || /\.(?:test|spec|config|d)\./.test(name)) continue
  if (/\/(?:dist|test|__tests__|tests|e2e|harness|testkit|legacy|fixtures|composition-shim)\//.test(name)) continue
  blobs.set(name, meta.split(' ')[2])
}
const data = git(['cat-file', '--batch'], [...blobs.values()].join('\n') + '\n')
const counts = [], functions = [], graph = new Map()
let offset = 0, values = 0, types = 0, runtimeToTools = 0, toolsToRuntime = 0
for (const [name, hash] of blobs) {
  const newline = data.indexOf(10, offset)
  const [id, kind, bytes] = data.toString('ascii', offset, newline).split(' ')
  assert.equal(id, hash)
  assert.equal(kind, 'blob')
  const end = newline + 1 + Number(bytes)
  const source = data.toString('utf8', newline + 1, end)
  offset = end + 1
  const lines = source.trimEnd().split('\n').length
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true)
  const line = pos => file.getLineAndCharacterOfPosition(pos).line
  const edges = []
  graph.set(name, edges)
  let longest = 0
  function visit(node) {
    if (ts.isFunctionLike(node) && node.body) {
      const size = line(node.end) - line(node.getStart(file)) + 1
      longest = Math.max(longest, size)
      functions.push(size)
    }
    const literal = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
      ? node.moduleSpecifier
      : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword
        ? node.arguments[0] : undefined
    if (literal && ts.isStringLiteral(literal) && literal.text.startsWith('.')) {
      const stem = path.join(path.dirname(name), literal.text)
      const target = [stem, stem.replace(/\.js$/, '.ts'), stem.replace(/\.js$/, '.tsx'),
        stem + '.ts', stem + '.tsx', stem + '/index.ts'].find(x => blobs.has(x))
      if (target) {
        const typeOnly = node.isTypeOnly || node.importClause?.isTypeOnly
        if (!typeOnly) edges.push(target)
        const from = name.split('/')[1], to = target.split('/')[1]
        if (from !== to) {
          if (typeOnly) types++
          else {
            values++
            if (from === 'runtime' && to === 'tools') runtimeToTools++
            if (from === 'tools' && to === 'runtime') toolsToRuntime++
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  counts.push({ name, lines, longest })
}
assert.equal(offset, data.length)
const stack = [], active = new Set(), index = new Map(), low = new Map(), cycles = []
function visitEdges(name) {
  index.set(name, index.size)
  low.set(name, index.get(name))
  stack.push(name)
  active.add(name)
  for (const target of graph.get(name)) {
    if (!index.has(target)) {
      visitEdges(target)
      low.set(name, Math.min(low.get(name), low.get(target)))
    } else if (active.has(target)) low.set(name, Math.min(low.get(name), index.get(target)))
  }
  if (index.get(name) !== low.get(name)) return
  const group = []
  do {
    const top = stack.pop()
    active.delete(top)
    group.push(top)
  } while (group.at(-1) !== name)
  if (group.length > 1) cycles.push(group.sort())
}
for (const name of blobs.keys()) if (!index.has(name)) visitEdges(name)
const total = rows => rows.reduce((n, r) => n + r.lines, 0)
console.log(JSON.stringify({
  base, typescript: ts.version, files: counts.length, lines: total(counts),
  runtimeLines: total(counts.filter(r => r.name.startsWith('packages/runtime/'))),
  filesOver1000: counts.filter(x => x.lines > 1000).length,
  filesOver2000: counts.filter(x => x.lines > 2000).length,
  functionsOver500: functions.filter(x => x > 500).length,
  functionsOver1000: functions.filter(x => x > 1000).length,
  values, types, runtimeToTools, toolsToRuntime, cycles,
  largest: counts.sort((x, y) => y.lines - x.lines).slice(0, 5)
}, null, 2))
