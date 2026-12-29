// One source for dispatch and review. Edges and operations live in parallel.md.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { posix } from 'node:path'
import { planDir } from './scope.mjs'

export const overlaps = (a, b) => a === b || (a.endsWith('/') && b.startsWith(a)) || (b.endsWith('/') && a.startsWith(b))

export function checkAssignments(nodes, active) {
  const writers = new Set()
  for (const { node, actor } of active) {
    assert(nodes.has(node) && typeof actor === 'string' && actor.trim(), 'missing assignment')
    for (const key of ['actor:' + actor, 'lane:' + nodes.get(node).writer]) {
      assert(!writers.has(key), 'writer busy ' + key)
      writers.add(key)
    }
  }
}

export function checkIndependentVerdict(receipt, authors) {
  assert(authors.length && authors.every(Boolean), 'missing author identities')
  assert(receipt?.role === 'independent' && receipt.reviewer && !authors.includes(receipt.reviewer), 'independent reviewer required')
  assert(receipt.verdict === 'pass' && /^[0-9a-f]{40}$/.test(receipt.commit), 'no passing independent verdict')
  assert.deepEqual(Object.keys(receipt.digests).sort(), ['guard', 'team'])
  for (const sha of Object.values(receipt.digests)) assert(/^[0-9a-f]{64}$/.test(sha), 'missing package digest')
  assert(receipt.evidence && receipt.rerun, 'independent run required')
}

export function schedule(scheduleText = readFileSync(planDir + 'parallel.md', 'utf8'),
  owners = JSON.parse(readFileSync(planDir + 'ownership.json', 'utf8'))) {
  const nodes = new Map()
  const legacyPaths = execFileSync('git', ['ls-tree', '-r', '--name-only', 'v0.3.6', '--', 'packages/runtime/src/plugin'],
    { encoding: 'utf8' }).trim().split(/\r?\n/)
  const resolvePath = path => {
    if (!path.startsWith('@old-plugin/')) return path
    const matches = legacyPaths.filter(p => p.endsWith(path.slice('@old-plugin'.length)))
    assert.equal(matches.length, 1, 'ambiguous or missing legacy path ' + path)
    return matches[0]
  }
  const tasks = [...readFileSync(planDir + 'implementation.md', 'utf8').matchAll(/^### (R\d+\.\d+)\u3000/gm)].map(x => x[1])
  const experiments = [...scheduleText.matchAll(/^\| ([A-Z])\u3000/gm)].map(x => x[1])
  assert.equal(experiments.join(''), 'ABCDEFGHI')
  for (const line of scheduleText.split(/\r?\n/)) {
    if (!/^\| (R\d+\.\d+首?|[A-Z]) \|/.test(line)) continue
    const [id, needs, writer, operation] = line.split('|').slice(1, -1).map(x => x.trim())
    assert(!nodes.has(id), 'duplicate ' + id)
    assert(['甲', '乙', '丙'].includes(writer) && operation, 'missing owner or scope ' + id)
    if (id.endsWith('首')) assert(tasks.includes(id.slice(0, -1)), id)
    const entry = owners.find(x => x.node === id)
    assert(entry?.paths?.length && Array.isArray(entry.paths), 'missing paths ' + id)
    assert.equal(entry.receipt, 'dev/engineering/v040/deliveries/' + id + '.json')
    for (const p of entry.paths) {
      assert(typeof p === 'string' && p && p !== '.' && !p.startsWith('/') && !p.includes('..') &&
        !/[\\:*?]/.test(p) && posix.normalize(p) === p, 'invalid path ' + p)
    }
    nodes.set(id, { ...entry, paths: entry.paths.map(resolvePath), writer, operation, needs: needs === '无' ? [] : needs.split(',') })
  }
  assert.deepEqual([...nodes.keys()].sort(), owners.map(x => x.node).sort(), 'task to path map')
  assert.deepEqual([...nodes.keys()].filter(x => !x.endsWith('首')).sort(), [...tasks, ...experiments].sort())
  const active = new Set()
  const upstream = new Map()
  function visit(id) {
    assert(nodes.has(id), 'unknown ' + id)
    assert(!active.has(id), 'cycle ' + id)
    if (upstream.has(id)) return upstream.get(id)
    active.add(id)
    const parents = new Set()
    for (const parent of nodes.get(id).needs) {
      parents.add(parent)
      for (const p of visit(parent)) parents.add(p)
    }
    active.delete(id)
    upstream.set(id, parents)
    return parents
  }
  visit('R7.2')
  assert.equal(upstream.size, nodes.size, 'unreachable task')
  for (const [id, required] of Object.entries({
    A: ['R0.2', 'R1.2', 'B'], B: ['R2.1'], C: ['R0.3', 'B'], D: ['R4.2首'],
    E: ['D', 'R4.3首'], F: ['R5.3首'], G: ['A', 'R0.3'], H: ['R5.1'], I: ['R4.0首'],
    'R3.1': ['R0.2', 'B'], 'R5.4': ['R3.2', 'R5.1', 'R5.2', 'R5.3'], 'R6.1': ['R5.4'], 'R6.2': ['R5.4']
  })) {
    for (const input of required) assert(nodes.get(id).needs.includes(input), 'missing prerequisite ' + input + ' -> ' + id)
  }
  for (const file of ['v040-check.yml', 'v040-release.yml', 'candidate-acceptance.yml']) {
    assert(nodes.get('R1.1').paths.includes('.github/workflows/' + file), 'early workflow ownership ' + file)
  }
  const shared = JSON.parse(readFileSync(planDir + 'shared.json', 'utf8'))
  assert.equal(shared.writer, '丙')
  assert.equal(shared.start, 'R1.1')
  for (const p of ['package.json', 'pnpm-lock.yaml', 'scripts/v040/targets.mjs', 'dev/engineering/v040/required-identity.json', 'packages/execution/package.json', 'packages/dsh-adapter/package.json']) {
    assert(shared.paths.includes(p), 'unowned integration input ' + p)
  }
  assert.equal(nodes.get('R5.4').judge, 'independent')
  for (const a of nodes.values()) for (const b of nodes.values()) {
    if (a.node >= b.node || upstream.get(a.node).has(b.node) || upstream.get(b.node).has(a.node)) continue
    for (const p of a.paths) assert(!b.paths.some(other => overlaps(p, other)), 'unordered writers ' + a.node + ' / ' + b.node + ' at ' + p)
  }
  return { nodes, tasks, experiments, upstream, shared }
}
