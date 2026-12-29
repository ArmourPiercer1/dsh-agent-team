import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { checkBoundaries } from '../../../scripts/v040/boundaries.mjs'
import { declared, validateLane } from '../../../scripts/v040/identity.mjs'
import { selectionFiles, verifyEntrypoints, units, enabledGroups, plan, registerCases, selectGroups } from '../../../scripts/v040/targets.mjs'
import { targets } from '../../../scripts/v040/targets.mjs'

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

test('the host and team handoff requires exact rc31 identities', () => {
  for (const group of ['host', 'team']) {
    const row = { id: group + '.test', group, file: 'tests/v040/' + group + '/self.test.mjs',
      product: 'team', host: 'rc31', backend: 'none' }
    assert(!enabledGroups().includes(group))
    assert.throws(() => registerCases([{ ...row, host: 'none' }]), /scope mismatch/)
    assert.throws(() => registerCases([{ ...row, product: 'guard' }]), /scope mismatch/)
    assert.throws(() => registerCases([{ ...row, file: 'tests/v040/guard/self.test.mjs' }]), /wrong location/)
    assert.doesNotThrow(() => registerCases([row]))
    assert(enabledGroups().includes(group))
  }
})

test('later groups require a valid case in the announced scope before selection', () => {
  for (const [group, product, host, file] of [
    ['coinstall', 'shared', 'rc31', 'packaging/coinstall.test.mjs'],
    ['journeys', 'team', 'rc31', 'journeys/profile.spec.ts'],
    ['maintainability', 'shared', 'none', 'maintainability/architecture.test.mjs'],
    ['isolation', 'team', 'rc31', 'isolation/versions.test.mjs'],
  ]) {
    const row = { id: 'scope.' + group, group, product, host, backend: 'none', file: 'tests/v040/' + file }
    assert(!enabledGroups().includes(group))
    assert.throws(() => registerCases([{ ...row, group: undefined }]), /unknown group/)
    assert.throws(() => registerCases([{ ...row, file: 'tests/v040/infra/test.mjs' }]), /wrong location/)
    for (const change of [{ host: host === 'none' ? 'rc31' : 'none' }, { product: 'guard' }, { backend: 'bwrap' }]) {
      assert.throws(() => registerCases([{ ...row, ...change }]), /scope mismatch/)
    }
    assert(!enabledGroups().includes(group))
    try {
      registerCases([row])
      assert(enabledGroups().includes(group))
      assert.throws(() => plan('candidate'), /not ready/)
    } finally {
      targets[group].enabled = false
    }
  }
})

test('an undeclared local import fails before graph traversal', () => {
  const files = { 'packages/policy/src/index.ts': "import './unchanged.ts'\n" }
  assert.throws(() => checkBoundaries({ files, units }), /unresolved local source/)
})

test('the shared entrypoint cannot disappear unnoticed', () => {
  const read = file => readFileSync(file, 'utf8')
  assert.doesNotThrow(() => verifyEntrypoints(read))
  for (const target of ['packages/execution/package.json', 'packages/dsh-adapter/package.json', 'packages/policy/package.json', 'packages/storage/package.json',
    'packages/domain/package.json', 'packages/session-guard/package.json', 'packages/runtime/package.json',
    'packages/client/package.json', 'packages/contracts/package.json', 'package.json']) {
    const manifest = JSON.parse(read(target))
    manifest.exports['./web'] = './src/web.ts'
    assert.throws(() => verifyEntrypoints(file => file === target ? JSON.stringify(manifest) : read(file)),
      /unexpected public entry/, target + ' must reject extra subpaths')
  }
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

test('session and preset are the only accepted execution and adapter entry points', () => {
  const execution = 'packages/execution/package.json'
  const adapter = 'packages/dsh-adapter/package.json'
  const read = file => readFileSync(file, 'utf8')
  const withExports = entries => file => {
    if (!Object.hasOwn(entries, file)) return read(file)
    const manifest = JSON.parse(read(file))
    manifest.exports = { ...manifest.exports, '.': entries[file] }
    return JSON.stringify(manifest)
  }
  assert.doesNotThrow(() => verifyEntrypoints(read))
  for (const [file, entry] of [
    [execution, './src/index.ts'],
    [adapter, './src/index.ts'],
    [execution, './src/preset.ts'],
    [execution, './src/web.ts'],
    [execution, './src/session.js'],
    [execution, './src/session'],
    [execution, undefined],
    [adapter, './src/session.ts'],
    [adapter, './src/index.js'],
    [adapter, './src/preset.js'],
    [adapter, undefined],
    ['packages/policy/package.json', './src/session.ts'],
    ['packages/storage/package.json', './src/session.ts'],
    ['packages/domain/package.json', './src/preset.ts'],
    ['packages/session-guard/package.json', './src/index.ts'],
    ['package.json', './src/index.ts'],
  ]) {
    const manifest = JSON.parse(read(file))
    manifest.exports = { ...manifest.exports }
    if (entry === undefined) delete manifest.exports['.']
    else manifest.exports['.'] = entry
    assert.throws(() => verifyEntrypoints(target => target === file
      ? JSON.stringify(manifest) : read(target)), /unexpected public entry/, file + ' ' + entry)
  }
  assert.throws(() => verifyEntrypoints(withExports({
    [execution]: './src/preset.ts',
    [adapter]: './src/session.ts',
  })), /unexpected public entry/)
})

test('approved layer entries resolve through public package imports and only adapter may load async hooks', () => {
  const executionEntry = 'packages/execution/src/session.ts'
  const adapterEntry = 'packages/dsh-adapter/src/preset.ts'
  const guardEntry = 'packages/session-guard/src/index.ts'
  const graph = checkBoundaries({
    files: {
      [guardEntry]: "import { adapter } from '@dsh-agent-team/dsh-adapter'\nexport { adapter }\n",
      [adapterEntry]: "import { openSession } from '@dsh-agent-team/execution'\nexport const adapter = openSession\n",
      [executionEntry]: 'export const openSession = 1\n',
    },
    units,
  })
  assert.deepEqual(graph.edges[guardEntry], [adapterEntry])
  assert.deepEqual(graph.edges[adapterEntry], [executionEntry])

  const asyncHooks = "import { AsyncLocalStorage } from 'node:async_hooks'\nexport const store = new AsyncLocalStorage()\n"
  assert.deepEqual(checkBoundaries({ files: { [adapterEntry]: asyncHooks }, units }).edges[adapterEntry], [])
  for (const unit of units.filter(item => item.id !== 'dsh-adapter')) {
    assert.throws(() => checkBoundaries({ files: { [unit.entry]: asyncHooks }, units }),
      /disallowed dependency node:async_hooks/, unit.id)
  }

  const hostImport = "import { Context } from '@deepseek-ai/dsh-agent'\nexport const context = Context\n"
  for (const file of ['packages/execution/src/session.ts', 'packages/execution/src/web.ts']) {
    assert.throws(() => checkBoundaries({
      files: { [file]: hostImport },
      units,
      publicHost: ['@deepseek-ai/dsh-agent'],
    }), /disallowed dependency @deepseek-ai\/dsh-agent/, file)
  }
})

test('web target owns only its reviewed case and selects execution and ordinary impacts', () => {
  const web = targets.web
  assert(web, 'missing web target')
  assert.equal(web.product, 'shared')
  assert.equal(web.host, 'rc31')
  assert.equal(web.backend, 'none')
  assert.equal(web.cases, 'tests/v040/execution/web.test.ts')
  assert.deepEqual(web.assets, ['cli'])
  assert.deepEqual(web.uses, ['ordinary', 'execution'])
  assert.equal(web.enabled, false)

  const enabled = ['infra', 'policy', 'execution', 'guard', 'packaging', 'ordinary', 'web']
  const own = selectGroups([web.cases], enabled)
  assert.equal(own.full, false)
  assert.deepEqual(own.groups, ['infra', 'web'])

  const executionImpact = selectGroups(['packages/execution/src/web.ts'], enabled)
  assert.equal(executionImpact.full, false)
  assert.deepEqual(executionImpact.groups, ['infra', 'execution', 'guard', 'ordinary', 'web'])

  const ordinaryImpact = selectGroups(['tests/v040/ordinary/preset.test.mjs'], enabled)
  assert.equal(ordinaryImpact.full, false)
  assert.deepEqual(ordinaryImpact.groups, ['infra', 'ordinary', 'web'])

  const adapterImpact = selectGroups(['packages/dsh-adapter/src/preset.ts'], enabled)
  assert.equal(adapterImpact.full, false)
  assert.ok(adapterImpact.groups.includes('web'))

  const row = { id: 'web.selfcheck', group: 'web', file: 'tests/v040/execution/not-web.test.mjs',
    product: 'shared', host: 'rc31', backend: 'none' }
  assert.throws(() => registerCases([row]), /wrong location/)
})

test('governance, control and collaboration scopes are limited to reviewed team scenarios', () => {
  for (const group of ['governance', 'control', 'collaboration']) {
    const row = { id: 'scope.' + group, group, file: 'tests/v040/' + group + '/scope.test.ts',
      product: 'team', host: 'none', backend: 'none' }
    for (const change of [{ host: 'rc31' }, { product: 'guard' }, { backend: 'unknown' }]) {
      assert.throws(() => registerCases([{ ...row, ...change }]), /scope mismatch/)
    }
    const target = targets[group]
    const enabled = target.enabled
    try {
      assert.doesNotThrow(() => registerCases([row]))
      if (group === 'collaboration') {
        assert.throws(() => registerCases([{ ...row, backend: 'landlock' }]), /scope mismatch/)
      } else {
        assert(target.uses.includes('execution'))
        for (const backend of ['landlock', 'bwrap']) {
          assert.doesNotThrow(() => registerCases([{ ...row, backend }]))
        }
      }
    } finally {
      target.enabled = enabled
    }
  }
})

test('per-tool execution records the actual kernel backend independently of rc31 Web', () => {
  const row = { id: 'scope.execution', group: 'execution', file: 'tests/v040/execution/process.test.ts',
    product: 'shared', host: 'none', backend: 'none' }
  const previous = targets.execution.enabled
  try {
    for (const backend of ['landlock', 'bwrap', 'none']) {
      assert.doesNotThrow(() => registerCases([{ ...row, backend }]))
    }
    for (const changed of [{ backend: 'unknown' }, { host: 'rc31' }, { product: 'guard' }]) {
      assert.throws(() => registerCases([{ ...row, ...changed }]), /scope mismatch/)
    }
    assert.throws(() => registerCases([{ ...row, file: 'tests/v040/execution/web.test.ts' }]), /wrong location/)
  } finally {
    targets.execution.enabled = previous
  }
})

test('both Linux launchers invalidate execution and both installed products', () => {
  const enabled = Object.keys(targets)
  for (const source of ['guard.c', 'supervisor.c']) {
    const path = 'packages/runtime/sandbox-provider/launcher/' + source
    const selected = selectGroups([path], enabled)
    assert.equal(selected.full, false)
    for (const group of ['packaging', 'execution', 'linux', 'guard', 'ordinary', 'team', 'coinstall']) {
      assert.ok(selected.groups.includes(group), path + ' missing ' + group)
    }
  }
})

test('only verified PRs with a matching receipt can set the append-only router log aside', () => {
  const target = 'packages/client/src/ui/TeamInterventions.tsx'
  const log = 'dev/agent-workflow/SESSION_ROUTER_LOG.md'
  const receipt = 'dev/engineering/v040/deliveries/R5.3.json'
  const inventory = 'dev/engineering/v040/required-identity.json'
  const entry = { node: 'R5.3', paths: [target] }
  const ledger = { receipts: { 'R5.3': entry }, nodes: new Map([['R5.3', { receipt }]]) }
  const paths = [target, log, inventory, receipt]
  const enabled = ['infra', 'browser', 'baseline']
  const filtered = input => selectionFiles({ incremental: true }, input, ledger)
  const select = input => selectGroups(filtered(input), enabled)
  assert.deepEqual(filtered(paths), [target])
  assert.deepEqual(select(paths).groups, ['infra', 'browser'])
  assert.deepEqual(selectionFiles({ incremental: false }, paths, ledger), paths)
  for (const extra of [
    'dev/agent-workflow/other.md', log + '.bak', 'tests/v040/support/review-web.mjs',
    'dev/engineering/v040/integration/R5.3.json', 'pnpm-lock.yaml', 'packages/client/package.json',
  ]) {
    assert.equal(select([...paths, extra]).full, true)
  }
  for (const other of [[log], [log, receipt, inventory], [target, log], [target, log, inventory]]) {
    assert.equal(select(other).full, true)
  }
  entry.paths.push('packages/client/src/ui/AnotherFile.tsx')
  assert.equal(select(paths).full, true)
})

test('verified tool and client changes still include transitive consumers', () => {
  const enabled = ['infra', 'team', 'coinstall', 'browser', 'journeys', 'maintainability', 'isolation']
  const tools = selectGroups(['packages/tools/src/operations.ts'], enabled)
  assert.deepEqual(tools.groups, enabled)
  const ui = selectGroups(['packages/client/src/ui/TeamInterventions.tsx'], enabled)
  assert.deepEqual(ui.groups, ['infra', 'browser', 'journeys', 'maintainability'])
  const guard = selectGroups(['tests/v040/guard/trust.test.ts'], ['infra', 'guard', 'browser', 'journeys'])
  assert.equal(guard.full, false)
  assert.deepEqual(guard.groups, ['infra', 'guard', 'browser', 'journeys'])
  const release = { group: 'browser', product: 'team', host: 'rc31', backend: 'none',
    file: 'tests/v040/release/guard.spec.ts' }
  assert.doesNotThrow(() => registerCases([release]))
  assert.throws(() => registerCases([{ ...release, file: 'tests/v040/release/other.spec.ts' }]), /wrong location/)
  assert.deepEqual(selectGroups([release.file], enabled).groups, ui.groups)
})

test('standalone plugin checks need the real browser even when next to the fixture', () => {
  const file = 'tests/v040/support/single-product.spec.ts'
  const entry = { group: 'browser', product: 'team', host: 'rc31', backend: 'none', file }
  assert.doesNotThrow(() => registerCases([entry]))
  assert.throws(() => registerCases([{ ...entry, group: 'infra', product: 'shared', host: 'none' }]), /wrong location/)
  assert.throws(() => registerCases([{ ...entry, host: 'none' }]), /scope mismatch/)
  assert.equal(selectGroups([file]).full, true)
})
