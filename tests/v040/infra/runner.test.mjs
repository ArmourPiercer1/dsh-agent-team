import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { collect, compare, auditResults, inventory, validateLane } from '../../../scripts/v040/identity.mjs'
import { parse } from 'yaml'
import { plan, route, registerCases, selectGroups, mayCancel, verifyWorkflow, verifyJobs } from '../../../scripts/v040/targets.mjs'
import { schedule, checkAssignments } from '../../../scripts/v040/schedule.mjs'
import { verifyReceipt, checkDispatch, checkOwnership, checkShared } from '../../../scripts/v040/delivery.mjs'
import { checkEnvironment } from '../../../scripts/v040/environment.mjs'

const one = {
  id: 'id.original', name: 'guards reads', group: 'infra', owner: 'infra', product: 'shared', host: 'none',
  backend: 'none', variant: 'default', assertions: ['read is denied'], evidence: ['test:pass'],
}
const other = { ...one, id: 'id.other', name: 'guards write' }
const binding = { commit: 'a'.repeat(40), digest: 'b'.repeat(64), environment: 'c'.repeat(64), attempt: 'run-1' }
const pass = { ...one, ...binding, status: 'PASS' }
const files = { 'tests/v040/infra/a.test.mjs': "import test from 'node:test'\ntest('guards reads', () => { assert.ok(true) })" }
const copy = (row, patch) => ({ ...row, ...patch })

test('selection rejects unknown, disabled and empty groups and defaults to the full available matrix', () => {
  assert.throws(() => plan('typo'), /unknown/)
  const declared = { ...one, file: 'tests/v040/infra/a.test.mjs' }
  assert.doesNotThrow(() => registerCases([declared]))
  assert.throws(() => registerCases([{ ...declared, group: 'infra_typo' }]), /unknown group/)
  assert.throws(() => registerCases([{ ...declared, file: 'tests/v040/policy/a.test.mjs' }]), /wrong location/)
  assert.throws(() => registerCases([{ ...declared, product: 'guard' }]), /scope mismatch/)
  assert.throws(() => plan('guard'), /not enabled/)
  assert.throws(() => plan('candidate'), /not ready/)
  assert.throws(() => validateLane([], 'infra'), /empty/)
  assert.throws(() => validateLane([one], 'baseline'), /empty/)
  const enabled = ['baseline', 'infra', 'policy', 'team', 'guard']
  for (const filename of ['other/unknown', 'pnpm-lock.yaml', 'scripts/v040/targets.mjs', 'tests/v040/fixtures/x', '.github/workflows/x']) {
    assert.deepEqual(selectGroups([filename], enabled).groups, enabled)
  }
  assert.deepEqual(selectGroups(['packages/policy/src/compile.ts'], enabled).groups, ['infra', 'policy', 'team', 'guard'])
})

test('selection follows reverse consumers in both trees including deleted imports and renames', () => {
  const before = { 'packages/session-guard/src/preset.ts': ['packages/shared-old/helper.ts'] }
  const after = { 'packages/runtime/src/application/team.ts': ['packages/shared-old/helper.ts'] }
  const enabled = ['baseline', 'infra', 'team', 'guard']
  const selected = selectGroups(['packages/shared-old/helper.ts'], enabled, before, after)
  assert.deepEqual(selected.groups, ['infra', 'team', 'guard'])
  const renamed = selectGroups(['packages/storage/src/handle.ts', 'packages/session-guard/src/handle.ts'], enabled)
  assert(renamed.groups.includes('team') && renamed.groups.includes('guard'))
})

test('independent inventory detects synchronized deletion, ID replacement and narrowed evidence', () => {
  const base = [one, other]
  assert.doesNotThrow(() => compare(base, [...base]))
  for (const next of [[], [one], [one, one], [one, copy(other, { id: 'id.fake' })],
    [one, copy(other, { variant: 'reduced' })], [one, copy(other, { assertions: [] })],
    [one, copy(other, { evidence: [] })], [one, copy(other, { host: 'changed' })]]) {
    assert.throws(() => compare(base, next))
  }
  assert.throws(() => inventory([one, copy(other, { name: one.name })]))
  assert.throws(() => collect(files, base), /guards write|id.other/)
  assert.throws(() => collect(files, [other]))
  const path = Object.keys(files)[0]
  assert.equal(collect(files, [one])[0].id, one.id)
  assert.equal(collect({ 'tests/v040/infra/b.test.mjs': files[path] }, [one])[0].id, one.id)
  const changed = collect({ [path]: files[path].replace('assert.ok(true)', 'return true') }, [one])
  const original = collect(files, [one])
  assert.throws(() => compare(original, changed), /id.original/)
  const body = "test('guards reads', () => { assert.ok(true) })"
  for (const [source, reason] of [
    ["test('guards reads', () => {})", /missing test body/],
    [body.replace('test(', 'test.skip('), /unsupported test modifier/],
    [body.replace('test(', 'test.only('), /unsupported test modifier/],
    [body.replace('() =>', '{ skip: true }, () =>'), /unsupported test options/],
    [body + '\n' + body, /duplicate test/],
    [body.replace("'guards reads'", 'dynamic'), /literal test name/],
    ['// ' + body, /no cases found/],
  ]) {
    assert.throws(() => collect({ [path]: source }, [one]), reason)
  }
})

test('runner binds evidence to this case, artifact, environment and attempt', () => {
  const audit = items => auditResults([one], items, binding)
  assert.equal(audit([pass]).verdict, 'PASS')
  for (const evidence of [[pass, pass], [copy(pass, { attempt: 'old' })], [copy(pass, { commit: '0'.repeat(40) })],
    [copy(pass, { evidence: ['other'] })], [copy(pass, { digest: '0'.repeat(64) })],
    [copy(pass, { environment: 'wrong' })], [copy(pass, { id: 'other' })], [copy(pass, { status: 'FAIL' })]]) {
    assert.equal(audit(evidence).verdict, 'FAIL')
  }
  assert.equal(audit([]).verdict, 'BLOCKED')
  assert.deepEqual(audit([]).blocked, [{ id: one.id, reason: 'missing receipt' }])
  assert.deepEqual(audit([pass, pass]).failed, [{ id: one.id, reason: 'duplicate receipt' }])
  for (const status of ['SKIP', 'CANCELLED', 'TIMEOUT', 'BLOCKED', 'MISSING']) {
    const incomplete = audit([copy(pass, { status })])
    assert.equal(incomplete.verdict, 'BLOCKED')
    assert.deepEqual(incomplete.blocked, [{ id: one.id, reason: status }])
  }
  assert.equal(auditResults([one, other], [copy(pass, { status: 'FAIL' })], binding).verdict, 'FAIL')
})

test('missing host, asset, backend and blocked environment cannot count as pass', () => {
  const target = { product: 'guard', host: 'rc31', backend: 'bwrap', assets: ['tool'] }
  const facts = { linux: true, host: 'rc31', hostVerified: true, assets: ['tool'], backends: ['bwrap'] }
  assert.doesNotThrow(() => checkEnvironment(target, facts))
  for (const patch of [{ host: 'none' }, { hostVerified: false }, { assets: [] }, { backends: [] }, { linux: false }]) {
    assert.throws(() => checkEnvironment(target, { ...facts, ...patch }), /BLOCKED/)
  }
})

test('workflow steps, triggers and actual job execution are mandatory', () => {
  const name = '.github/workflows/v040-check.yml'
  const source = readFileSync(name, 'utf8')
  const required = verifyWorkflow(name, source)
  const steps = required.map(name => ({ name, conclusion: 'success' }))
  assert.doesNotThrow(() => verifyJobs(steps, required))
  assert.throws(() => verifyJobs([], required))
  for (const conclusion of ['skipped', 'cancelled', 'failure', null]) {
    assert.throws(() => verifyJobs([copy(steps[0], { conclusion }), ...steps.slice(1)], required))
  }
  for (const mutation of [source.replace('pull_request:', 'wrong:'),
    source.replace('pull_request:', 'pull_request:\n    paths: [docs/**]'),
    source.replace('    steps:', '    if: false\n    steps:'),
    source.replace('scripts/v040/check.mjs', 'scripts/untrusted.mjs')]) {
    assert.throws(() => verifyWorkflow(name, mutation))
  }
})

test('only a known replaceable check with recorded predecessor and matching group may be superseded', () => {
  const a = { kind: 'incremental', required: false, repo: 'owner/repo', pr: 1, group: 'policy', commit: 'a', saved: true }
  const b = copy(a, { commit: 'b' })
  assert.equal(mayCancel(a, b), true)
  for (const patch of [{ kind: 'unknown' }, { kind: 'candidate' }, { kind: 'tag' }, { kind: 'proof' }, { kind: 'integration' },
    { required: true }, { required: undefined }, { saved: false }, { pr: 2 }, { repo: 'external' }, { group: 'other' }]) {
    assert.equal(mayCancel(copy(a, patch), b), false)
  }
  assert.equal(mayCancel(a, a), false)
})

test('dispatch rejects active conflicts, missing handoff, reverse dependencies and malformed schedules', () => {
  const { nodes } = schedule()
  const input = readFileSync('docs/plans/active/v0.4.0-health/parallel.md', 'utf8')
  for (const dep of ['A', 'R0.2', 'R5.4', 'unknown']) {
    const bad = input.replace('| R0.2 | R0.1 |', '| R0.2 | ' + dep + ' |')
    assert.notEqual(input, bad)
    assert.throws(() => schedule(bad))
  }
  const a = { node: 'R0.2', actor: 'author' }
  assert.throws(() => checkAssignments(nodes, [a, { ...a, actor: 'other' }]))
  assert.throws(() => checkAssignments(nodes, [a, { node: 'R0.3', actor: 'author' }]))
  assert.throws(() => checkDispatch(nodes, [], [{ node: 'missing', actor: 'author' }], {}))
  const load = name => JSON.parse(readFileSync(name))
  const receipt = load(nodes.get('R0.1').receipt)
  const issued = load('dev/engineering/v040/integration/R0.2.json')
  const records = { 'R0.1': receipt }
  const shared = load('docs/plans/active/v0.4.0-health/shared.json').paths
  assert.doesNotThrow(() => checkShared(shared, ['packages/policy/package.json', 'tests/v040/support/shared.ts']))
  for (const path of ['packages/', 'packages/policy/', 'packages/unknown.ts', 'tests/v040/support/../other.ts']) {
    assert.throws(() => checkShared(shared, [path]), /unknown shared input/)
  }
  const authorized = { nodes, receipts: records, active: [issued] }
  const changed = files => checkOwnership({ files, dirty: [], base: issued.base, head: issued.base }, authorized)
  assert.doesNotThrow(() => changed([issued.paths[0]]))
  assert.throws(() => changed([issued.paths[0], 'outside.ts']), /unowned/)
  assert.throws(() => changed([receipt.paths[0]]), /unowned/)
  assert.throws(() => changed([nodes.get('R0.1').receipt]), /immutable/)
  assert.doesNotThrow(() => verifyReceipt(nodes, receipt, records))
  assert.doesNotThrow(() => checkDispatch(nodes, [], [issued], records))
  assert.throws(() => checkDispatch(nodes, [], [issued], {}))
  assert.throws(() => checkDispatch(nodes, [], [{ ...issued, paths: ['wrong/'] }], records))
  assert.throws(() => checkDispatch(nodes, [], [{ ...issued, upstream: {} }], records))
  for (const mutation of [{ paths: [] }, { paths: ['wrong/path'] }, { operations: [] }, { verifier: '' },
    { commit: receipt.base }, { evidence: { verdict: 'blocked' } }]) {
    assert.throws(() => verifyReceipt(nodes, { ...receipt, ...mutation }, records))
  }
})

test('maintenance tags and branches stay isolated from development, trials and final tags', () => {
  const workflow = file => parse(readFileSync('.github/workflows/' + file, 'utf8'))
  const old = workflow('candidate-acceptance.yml')
  const next = workflow('v040-release.yml')
  assert.deepEqual(old.on.push.tags, ['v*', '!v0.4.0', '!v0.4.0-alpha.*'])
  assert.deepEqual(next.on.push.tags.map(x => '!' + x), old.on.push.tags.slice(1))
  assert.deepEqual(old.on.pull_request.branches, ['master'])
  verifyWorkflow('v040-release.yml', readFileSync('.github/workflows/v040-release.yml', 'utf8'))
  for (const ref of ['refs/tags/v0.3.6', 'refs/heads/master', 'refs/heads/stable', 'refs/heads/feature']) {
    assert.equal(route('push', ref), 'maintenance')
  }
  assert.equal(route('push', 'refs/heads/codex/v0.4.0-rebuild'), 'integration')
  assert.equal(route('workflow_dispatch', 'refs/heads/codex/v0.4.0-rebuild'), 'candidate')
  for (const tag of ['v0.4.0-alpha.1', 'v0.4.0-alpha.12', 'v0.4.0']) assert.equal(route('push', 'refs/tags/' + tag), 'tag')
})
