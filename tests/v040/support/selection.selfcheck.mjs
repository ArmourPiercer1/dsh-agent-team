import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { checkBoundaries } from '../../../scripts/v040/boundaries.mjs'
import { declared, validateLane } from '../../../scripts/v040/identity.mjs'
import { selectionFiles, verifyEntrypoints, units, enabledGroups, plan, registerCases, selectGroups } from '../../../scripts/v040/targets.mjs'

test('changed producer selects reverse consumers transitively', () => {
  const enabled = ['infra', 'policy', 'browser']
  const selected = selectGroups(['packages/policy/src/rules.ts'], enabled)
  assert.equal(selected.full, false)
  assert.deepEqual(selected.groups, enabled)
})

test('shared and support paths run every enabled consumer', () => {
  const enabled = ['baseline', 'infra', 'policy', 'team', 'guard']
  for (const file of ['tests/v040/support/shared.ts', 'tests/v040/fixtures/shared.json', 'scripts/v040/targets.mjs']) {
    const selected = selectGroups([file], enabled)
    assert.equal(selected.full, true, file)
    assert.deepEqual(selected.groups, enabled, file)
  }
})

test('storage cases and the bootstrap path choose different targets', () => {
  const normal = selectGroups(['tests/v040/storage/snapshot.test.mjs'], ['infra', 'storage'])
  assert.equal(normal.full, false)
  assert.deepEqual(normal.groups, ['infra', 'storage'])
  const enabled = ['infra', 'storage', 'bootstrap']
  assert.deepEqual(selectGroups(['tests/v040/storage/snapshot.test.mjs'], enabled).groups, enabled)
  const bootstrap = selectGroups(['tests/v040/storage/bootstrap.test.mjs'], enabled)
  assert.equal(bootstrap.full, false)
  assert.deepEqual(bootstrap.groups, ['infra', 'bootstrap'])
})

test('integration and pending release plans remain separate', () => {
  const integration = plan('integration')
  assert.equal(integration.full, true)
  assert.deepEqual(integration.groups, enabledGroups())
  assert.throws(() => plan('candidate'), /not ready/)
})

test('malformed inline scenario headers fail closed', () => {
  const file = 'tests/v040/infra/selfcheck.test.mjs'
  const row = { group: 'infra', product: 'shared', host: 'none', backend: 'none', owner: 'infra',
    variant: 'selfcheck', evidence: ['test:pass'], tests: [['id.selfcheck', 'selfcheck case', 'assertion']] }
  const block = value => '/* v040-scenarios\n' + JSON.stringify(value) + '\n*/\n'
  const read = source => name => name === 'scripts/v040/scenarios.json' ? '[]' : source
  const rows = declared([file], read(block([row])))
  assert.equal(rows.length, 1)
  assert.throws(() => validateLane(rows, 'unknown-group'), /empty group/)
  for (const source of [
    block([row]).replace('/* v040-scenarios', '/*v040-scenarios'),
    block([row]) + block([row]),
    '/* v040-scenarios\n' + JSON.stringify([row]),
    block([{ ...row, extra: true }]),
    block({ group: 'infra' }),
  ]) assert.throws(() => declared([file], read(source)))
})

test('layers accept public type-only storage use and reject private or direct application edges', () => {
  const domain = 'packages/domain/src/index.ts'
  const storage = 'packages/storage/src/index.ts'
  const composition = 'packages/runtime/src/composition/team.ts'
  const files = {
    [domain]: 'export type Blueprint = string\n',
    [storage]: "import type { Blueprint } from '@dsh-agent-team/domain'\nexport const store: Blueprint | null = null\n",
    [composition]: "import { store } from '@dsh-agent-team/storage'\nexport const team = store\n",
  }
  const result = checkBoundaries({ files, units })
  assert.deepEqual(result.edges[storage], [domain])
  assert.deepEqual(result.edges[composition], [storage])
  const privateEntry = dep => ({ [storage]: 'export const store = 1\n',
    [composition]: `import { store } from '${dep}'\nexport const team = store\n` })
  for (const dep of ['@dsh-agent-team/storage/src/internal.ts', '../../../storage/src/index.ts']) {
    assert.throws(() => checkBoundaries({ files: privateEntry(dep), units }), /disallowed dependency/)
  }
  const application = 'packages/runtime/src/application/team.ts'
  const fromApplication = source => ({ [storage]: 'export interface Store { value: number }\nexport const store = { value: 1 }\n',
    [application]: source })
  const appSources = ["import { store } from '@dsh-agent-team/storage'\nexport const value = store.value\n",
    "import type { Store } from '@dsh-agent-team/storage'\nexport type Saved = Store\n"]
  for (const source of appSources) {
    assert.throws(() => checkBoundaries({ files: fromApplication(source), units }), /disallowed dependency/)
  }
})

test('cycles between layered sources are rejected', () => {
  const files = { 'packages/policy/src/a.ts': "import { b } from './b.js'\nexport const a = b\n",
    'packages/policy/src/b.ts': "import { a } from './a.js'\nexport const b = a\n" }
  assert.throws(() => checkBoundaries({ files, units }), /cyclic import/)
})

test('registerCases rejects unknown group, wrong location and product before valid registration', () => {
  const row = { id: 'id.selfcheck', group: 'infra', file: 'tests/v040/infra/selfcheck.test.mjs',
    product: 'shared', host: 'none', backend: 'none' }
  assert.throws(() => registerCases([{ ...row, group: 'unknown-group' }]), /unknown group/)
  assert.throws(() => registerCases([{ ...row, file: 'tests/v040/policy/selfcheck.test.mjs' }]), /wrong location/)
  assert.throws(() => registerCases([{ ...row, product: 'guard' }]), /scope mismatch/)
  assert.doesNotThrow(() => registerCases([row]))
})

test('host declarations cannot opt in before the trusted host handoff', () => {
  const row = { id: 'host.test', group: 'host', file: 'tests/v040/host/self.test.mjs',
    product: 'team', host: 'rc31', backend: 'none' }
  assert.throws(() => registerCases([row]), /not approved/)
  assert(!enabledGroups().includes('host'))
})

test('an undeclared local import fails before graph traversal', () => {
  const files = { 'packages/policy/src/index.ts': "import './unchanged.ts'\n" }
  assert.throws(() => checkBoundaries({ files, units }), /unresolved local source/)
})

test('the shared entrypoint cannot disappear unnoticed', () => {
  const read = file => readFileSync(file, 'utf8')
  assert.doesNotThrow(() => verifyEntrypoints(read))
  assert.throws(() => verifyEntrypoints(file =>
    file === 'packages/policy/package.json' ? '{}' : read(file)), /unexpected public entry/)
})

test('verified PR metadata alone does not expand a known change, other modes keep all inputs', () => {
  const target = 'packages/policy/src/decide.ts'
  const path = 'dev/engineering/v040/deliveries/B.json'
  const inventory = 'dev/engineering/v040/required-identity.json'
  const ledger = {
    receipts: { B: { node: 'B', paths: [target] } },
    nodes: new Map([['B', { receipt: path }]]),
  }
  const paths = [target, path, inventory]
  assert.deepEqual(selectionFiles({}, paths, ledger), paths)
  const select = values => selectGroups(selectionFiles({ incremental: true }, values, ledger), ['infra', 'policy', 'execution', 'baseline'])
  assert.deepEqual(select(paths).groups, ['infra', 'policy', 'execution'])
  for (const input of [[path], [inventory], [path, inventory], [...paths, 'dev/engineering/v040/unrecognized.json'],
    [...paths, 'scripts/v040/targets.mjs'], [...paths, 'tests/v040/support/helper.mjs']]) {
    assert.equal(select(input).full, true)
  }
})
