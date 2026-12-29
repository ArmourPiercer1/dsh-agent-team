// Audit the proposal, not the product. Run from the repository root.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { designRegisterRows } from '../../../../scripts/doc-checks.mjs'

import { checkAssignments, checkIndependentVerdict, schedule } from '../../../../scripts/v040/schedule.mjs'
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
function changeInputs(id, transform) {
  const before = '| ' + id + ' | ' + nodes.get(id).needs.join(',') + ' |'
  const after = '| ' + id + ' | ' + transform([...nodes.get(id).needs]).join(',') + ' |'
  assert.equal(table.split(before).length, 2, 'unique dependency cell ' + id)
  const changed = table.replace(before, after)
  assert.notEqual(changed, table)
  return changed
}
for (const [id, back] of [['B', 'B'], ['A', 'R5.1'], ['R2.1', 'R4.1']]) {
  assert.throws(() => schedule(changeInputs(id, inputs => [...inputs, back])), /cycle/)
}
for (const [id, input] of [['R5.4', 'R5.1'], ['R3.1', 'R0.2']]) {
  assert.throws(() => schedule(changeInputs(id, inputs => inputs.filter(x => x !== input))), /missing prerequisite/)
}
const missingRelease = structuredClone(ownership)
const setup = missingRelease.find(x => x.node === 'R1.1')
setup.paths = setup.paths.filter(path => !path.endsWith('v040-release.yml'))
assert.throws(() => schedule(table, missingRelease), /early workflow ownership/)
assert.throws(() => schedule(table, ownership.slice(1)), /missing paths/)
for (const [a, b] of [['R2.1', 'R4.1首'], ['R4.2首', 'R4.3首'], ['R3.2', 'R5.1']]) {
  const copy = structuredClone(ownership)
  copy.find(x => x.node === b).paths.push(nodes.get(a).paths[0])
  assert.throws(() => schedule(table, copy), /unordered writers/)
}
const jobs = [{ node: 'R3.2', actor: 'guard' }, { node: 'R5.1', actor: 'team' }]
checkAssignments(nodes, jobs)
assert.throws(() => checkAssignments(nodes, [...jobs, { node: 'R5.3', actor: 'extra' }]), /writer busy/)
assert.throws(() => checkAssignments(nodes, jobs.map(j => ({ ...j, actor: 'same' }))), /writer busy/)
const receipt = { role: 'independent', reviewer: 'fresh', verdict: 'pass', commit: '1'.repeat(40),
  digests: { guard: '2'.repeat(64), team: '3'.repeat(64) }, evidence: 'result', rerun: 'command' }
const authors = ['guard', 'team', 'coinstall']
checkIndependentVerdict(receipt, authors)
for (const reviewer of authors) {
  assert.throws(() => checkIndependentVerdict({ ...receipt, reviewer }, authors), /independent reviewer/)
}
assert.throws(() => checkIndependentVerdict({ ...receipt, rerun: undefined }, authors), /independent run/)
console.log({ decisions: rows.length, tasks: tasks.length, experiments: experiments.join(''), nodes: nodes.size })
