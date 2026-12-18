// Audit the proposal, not the product. Run from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { designRegisterRows } from '../../../../scripts/doc-checks.mjs'

const read = file => readFileSync(file, 'utf8').replaceAll('\r', '')
const plan = 'docs/plans/active/v0.4.0-health/'
const scope = JSON.parse(read(plan + 'scope.json'))
assert.equal(scope.default, 'maintenance')
assert.equal(scope.baseRef, 'refs/heads/codex/v0.4.0-rebuild')
assert.equal(scope.activation, 'target-ref-and-approved-plan')
assert.equal(scope.plan, plan + 'README.md')
// The caller supplies the trusted target, never the PR author's branch.
function select(target, approved) {
  return approved === true && target === scope.baseRef ? scope.plan : scope.maintenanceAuthority
}
for (const ref of ['refs/heads/master', 'refs/heads/stable', 'refs/heads/codex/v040-system-review', undefined]) {
  assert.equal(select(ref, true), 'scripts/current-authority.mjs')
}
assert.equal(select(scope.baseRef, false), 'scripts/current-authority.mjs')
assert.equal(select(scope.baseRef, true), scope.plan)

const rows = designRegisterRows('.')
const register = read('docs/design/04-decision-register.md')
const summary = [...register.matchAll(/^\| (T\d+) \| (\d+) \|/gm)]
assert.equal(summary.length, 15)
for (const [, topic, expected] of summary) {
  assert.equal(rows.filter(row => row.startsWith(topic + ' #')).length, Number(expected), topic)
}
assert.equal(rows.length, Number(register.match(/^\| 合计 \| (\d+) \|/m)[1]))
for (const file of scope.design.slice(1)) {
  const source = read('docs/design/' + file)
  assert.match(source, /^## 范围$/m)
  assert.match(source, /非范围/)
  assert.equal(source.match(/^## .+$/gm).at(-1), '## 证据边界')
}
const tasks = [...read(plan + 'implementation.md').matchAll(/^### (R\d+\.\d+)　/gm)].map(x => x[1])
const schedule = read(plan + 'parallel.md')
const experiments = [...schedule.matchAll(/^\| ([A-Z])　/gm)].map(x => x[1])
const nodes = new Map()
for (const line of schedule.split('\n')) {
  if (!/^\| (R\d+\.\d+首?|[A-Z]) \|/.test(line)) continue
  const [id, needs, writer, scope] = line.split('|').slice(1, -1).map(x => x.trim())
  assert(!nodes.has(id), 'duplicate ' + id)
  assert(['甲', '乙', '丙'].includes(writer) && scope, 'missing owner or scope ' + id)
  if (id.endsWith('首')) assert(tasks.includes(id.slice(0, -1)), id)
  nodes.set(id, needs === '无' ? [] : needs.split(','))
}
assert.deepEqual([...nodes.keys()].filter(x => !x.endsWith('首')).sort(), [...tasks, ...experiments].sort())
function dependencies(graph) {
  const active = new Set(), done = new Set()
  function visit(id) {
    assert(graph.has(id), 'unknown ' + id)
    assert(!active.has(id), 'cycle ' + id)
    if (done.has(id)) return
    active.add(id)
    for (const p of graph.get(id)) visit(p)
    active.delete(id)
    done.add(id)
  }
  visit('R7.2')
  assert.equal(done.size, graph.size, 'unreachable task')
}
dependencies(nodes)
for (const [id, back] of [['B', 'B'], ['A', 'R5.1'], ['B', 'R4.1']]) {
  const broken = new Map(nodes).set(id, [...nodes.get(id), back])
  assert.throws(() => dependencies(broken), /cycle/)
}
console.log({ decisions: rows.length, tasks: tasks.length, experiments: experiments.join(''), nodes: nodes.size })
