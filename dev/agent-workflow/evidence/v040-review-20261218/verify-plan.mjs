// Audit the proposal, not the product. Run from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { designRegisterRows } from '../../../../scripts/doc-checks.mjs'

import { schedule } from '../../../../scripts/v040/schedule.mjs'
import { checkScope } from '../../../../scripts/v040/scope.mjs'
import { exerciseScope } from './scope-fixture.mjs'

const read = file => readFileSync(file, 'utf8').replaceAll('\r', '')
const plan = 'docs/plans/active/v0.4.0-health/'
const scope = JSON.parse(read(plan + 'scope.json'))
checkScope(scope)
exerciseScope()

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
const { nodes, tasks, experiments } = schedule()
const table = read(plan + 'parallel.md')
const ownership = JSON.parse(read(plan + 'ownership.json'))
for (const [before, after] of [['R2.1', 'R2.1,B'], ['R0.2,R1.2,B', 'R0.2,R1.2,B,R5.1']]) {
  assert.throws(() => schedule(table.replace('| ' + before + ' | 乙 |', '| ' + after + ' | 乙 |')), /cycle/)
}
assert.throws(() => schedule(table.replace('R3.2,R5.1,R5.2,R5.3', 'R3.2,R5.2,R5.3')), /missing prerequisite/)
assert.throws(() => schedule(table, ownership.slice(1)), /missing paths/)
for (const [a, b] of [['R2.1', 'R4.1首'], ['R4.2首', 'R4.3首'], ['R3.2', 'R5.1']]) {
  const copy = structuredClone(ownership)
  copy.find(x => x.node === b).paths.push(nodes.get(a).paths[0])
  assert.throws(() => schedule(table, copy), /unordered writers/)
}
console.log({ decisions: rows.length, tasks: tasks.length, experiments: experiments.join(''), nodes: nodes.size })
