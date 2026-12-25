import assert from 'node:assert/strict'
import test from 'node:test'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { readFileSync, existsSync } from 'node:fs'
import { checkBoundaries } from '../../../scripts/v040/boundaries.mjs'
import { units, verifyEntrypoints } from '../../../scripts/v040/targets.mjs'

const mutation = 'packages/runtime/governance/permission-mutation.ts'
const named = [
  ['@dsh-agent-team/runtime/application/permission-mutation', mutation, 'application'],
  ...['messages', 'work-queries', 'work-recovery'].map(name => [
    '@dsh-agent-team/runtime/application/' + name, 'packages/runtime/src/application/' + name + '.ts', 'application',
  ]),
  ['@dsh-agent-team/dsh-adapter/models', 'packages/dsh-adapter/src/models.ts', 'dsh-adapter'],
  ['@dsh-agent-team/runtime/application/work', 'packages/runtime/src/application/work.ts', 'application'],
  ['@dsh-agent-team/runtime/application/permissions', 'packages/runtime/src/application/permissions.ts', 'application'],
  ['@dsh-agent-team/runtime/application/approval', 'packages/runtime/src/application/approval.ts', 'application'],
  ['@dsh-agent-team/runtime/application/execution-result', 'packages/runtime/src/application/execution-result.ts', 'application'],
  ['@dsh-agent-team/runtime/application/approval-queries', 'packages/runtime/src/application/approval-queries.ts', 'application'],
]
const targets = Object.fromEntries(named.map(([, file]) => [file, 'export const value = 1\n']))
const files = extra => ({ ...targets, ...extra })
const importer = spec => `import { value } from '${spec}'\nexport const observed = value\n`
const consumer = unit => unit.root + 'exports-selfcheck.ts'
const read = file => readFileSync(file, 'utf8')

test('exact named subpaths resolve only for approved consuming layers', () => {
  for (const [spec, file, layer] of named) {
    const allowed = units.filter(unit => unit.allow.includes(layer))
    assert(allowed.length > 0, 'no approved consumer for ' + spec)
    for (const unit of allowed) {
      const from = consumer(unit)
      const result = checkBoundaries({ files: files({ [from]: importer(spec) }), units })
      assert.deepEqual(result.edges[from], [file], spec + ' from ' + unit.id)
    }
    const denied = units.filter(unit => unit.id !== layer && !unit.allow.includes(layer) && !unit.single)
    assert(denied.length > 0)
    for (const unit of denied) {
      const from = consumer(unit)
      assert.throws(() => checkBoundaries({ files: files({ [from]: importer(spec) }), units }),
        /disallowed dependency/, spec + ' from ' + unit.id)
    }
  }
})

test('private includes, wildcards, barrels and retired roots stay closed', () => {
  const from = 'packages/runtime/src/composition/exports-closed.ts'
  const closed = [
    '@dsh-agent-team/dsh-adapter/src/preset.ts',
    '@dsh-agent-team/dsh-adapter/models/extra',
    '@dsh-agent-team/dsh-adapter/models/*',
    '@dsh-agent-team/dsh-adapter/models.ts',
    '@dsh-agent-team/runtime/application',
    '@dsh-agent-team/runtime/application/',
    '@dsh-agent-team/runtime/application/*',
    '@dsh-agent-team/runtime/application/work/extra',
    '@dsh-agent-team/runtime/application/work.ts',
    '@dsh-agent-team/runtime/application/execution_result',
    '../../../dsh-adapter/src/models.ts',
    '../application/work.ts',
  ]
  for (const spec of closed) {
    const source = files({
      'packages/dsh-adapter/src/preset.ts': 'export const value = 1\n',
      'packages/dsh-adapter/src/private.ts': 'export const value = 1\n',
      'packages/runtime/src/application/index.ts': 'export const value = 1\n',
      [from]: importer(spec),
    })
    assert.throws(() => checkBoundaries({ files: source, units }), /disallowed dependency/, spec)
  }
})

test('existing adapter root stays additive and retains its layer boundary', () => {
  const preset = 'packages/dsh-adapter/src/preset.ts'
  const allowed = 'packages/runtime/src/composition/exports-root.ts'
  const result = checkBoundaries({
    files: files({ [preset]: 'export const value = 1\n', [allowed]: importer('@dsh-agent-team/dsh-adapter') }),
    units,
  })
  assert.deepEqual(result.edges[allowed], [preset])
  const denied = 'packages/domain/src/exports-root.ts'
  assert.throws(() => checkBoundaries({
    files: files({ [preset]: 'export const value = 1\n', [denied]: importer('@dsh-agent-team/dsh-adapter') }),
    units,
  }), /disallowed dependency/)
})

test('aliases cannot bypass exact named entries or consuming layers', () => {
  const spec = '@dsh-agent-team/dsh-adapter/models'
  const hidden = 'packages/dsh-adapter/src/private.ts'
  const allowed = 'packages/runtime/src/composition/exports-alias.ts'
  const denied = 'packages/domain/src/exports-alias.ts'
  const samples = [
    { at: allowed, dep: spec, aliases: { [spec]: hidden } },
    { at: allowed, dep: '@internal/models', aliases: { '@internal/models': spec, [spec]: hidden } },
    { at: denied, dep: 'models-alias', aliases: { 'models-alias': spec } },
  ]
  for (const sample of samples) {
    const source = files({ [hidden]: 'export const value = 1\n', [sample.at]: importer(sample.dep) })
    assert.throws(() => checkBoundaries({ files: source, units, aliases: sample.aliases }),
      /disallowed dependency/, sample.dep)
  }
})

test('missing named target files fail closed', () => {
  for (const [spec, file, layer] of named) {
    const unit = units.find(candidate => candidate.allow.includes(layer))
    const from = consumer(unit)
    const source = files({ [from]: importer(spec) })
    delete source[file]
    assert.throws(() => checkBoundaries({ files: source, units }))
  }
})

test('cycles through each new named entry are rejected', () => {
  for (const [, file] of named) {
    if (file === mutation) {
      const source = files({
        [file]: "import '../src/application/permissions.ts'\n",
        'packages/runtime/src/application/permissions.ts': "import '../../governance/permission-mutation.ts'\n",
      })
      assert.throws(() => checkBoundaries({ files: source, units }), /cyclic import/)
      continue
    }
    const base = file.slice(file.lastIndexOf('/') + 1, -3)
    const helper = file.replace(/\.ts$/, '.cycle.ts')
    const source = files({
      [file]: `import { value } from './${base}.cycle.js'\nexport { value }\n`,
      [helper]: `import { value } from './${base}.js'\nexport { value }\n`,
    })
    assert.throws(() => checkBoundaries({ files: source, units }), /cyclic import/, file)
  }
})

test('new named entries cannot acquire future host imports', () => {
  const from = 'packages/runtime/src/composition/exports-host.ts'
  for (const [spec, file] of named) {
    const source = files({
      [from]: importer(spec),
      [file]: "import '@deepseek-ai/dsh-home-paths'\nexport const value = 1\n",
    })
    assert.throws(() => checkBoundaries({ files: source, units }), /disallowed dependency/, file)
  }
})

const changedManifest = (file, change) => name => {
  if (name !== file) return read(name)
  const value = JSON.parse(read(file))
  change(value)
  return JSON.stringify(value)
}

test('real manifests keep exact roots, settlement and named exports under drift', () => {
  assert.doesNotThrow(() => verifyEntrypoints(read))
  const adapter = 'packages/dsh-adapter/package.json'
  // Simulate the models handoff independently of the installed product versions.
  const models = state => file => file.startsWith('dev/engineering/v040/deliveries/R7.') ? existsSync(file) : state(file)
  const before = changedManifest(adapter, value => { delete value.exports['./models'] })
  const staged = changedManifest(adapter, value => { value.exports['./models'] = './src/models.ts' })
  assert.doesNotThrow(() => verifyEntrypoints(before, models(() => false)))
  assert.doesNotThrow(() => verifyEntrypoints(staged, models(() => false)))
  const implemented = models(file => file === 'packages/dsh-adapter/src/models.ts')
  const delivered = models(file => file === 'dev/engineering/v040/deliveries/shared-models.json')
  const complete = file => {
    const value = JSON.parse(staged(file))
    if (file === 'packages/runtime/package.json') value.exports['./application/permission-mutation'] = './governance/permission-mutation.ts'
    return JSON.stringify(value)
  }
  assert.throws(() => verifyEntrypoints(before, implemented), /unexpected public entry/)
  assert.doesNotThrow(() => verifyEntrypoints(staged, implemented))
  assert.throws(() => verifyEntrypoints(before, delivered), /unexpected public entry/)
  assert.throws(() => verifyEntrypoints(changedManifest('packages/runtime/package.json',
    value => { delete value.exports['./application/permission-mutation'] }), delivered), /unexpected public entry/)
  assert.doesNotThrow(() => verifyEntrypoints(complete, delivered))
  const drift = [
    ['packages/runtime/package.json', value => { value.exports['./application/permission-mutation'] = './src/application/permissions.ts' }],
    ['package.json', value => { value.exports['./private'] = './private.mjs' }],
    ['packages/dsh-adapter/package.json', value => { value.exports['./models'] = './src/preset.ts' }],
    ['packages/dsh-adapter/package.json', value => { value.exports['./models/*'] = './src/models/*.ts' }],
    ['packages/dsh-adapter/package.json', value => { value.exports['.'] = './src/models.ts' }],
    ['packages/runtime/package.json', value => { delete value.exports['./application/work'] }],
    ['packages/runtime/package.json', value => { value.exports['./application/work'] = './src/application/approval.ts' }],
    ['packages/runtime/package.json', value => { value.exports['./application/*'] = './src/application/*.ts' }],
    ['packages/runtime/package.json', value => { value.exports['./src/application/work.ts'] = './src/application/work.ts' }],
    ['packages/runtime/package.json', value => { value.exports['./settlement'] = './src/application/work.ts' }],
    ['packages/runtime/package.json', value => { value.exports['.'] = './src/application/work.ts' }],
  ]
  for (const [file, change] of drift) {
    assert.throws(() => verifyEntrypoints(changedManifest(file, change)), /unexpected public entry/, file)
  }
})

test('Team accepts only the declared tools and remote entry points from composition', () => {
  const caller = 'packages/runtime/src/composition/registration.ts'
  for (const [name, path] of [['tools', 'src/tools.ts'], ['remote', 'src/handlers/dispatch.ts']]) {
    const spec = '@dsh-agent-team/' + name, file = 'packages/' + name + '/' + path
    const legal = files({ [caller]: importer(spec), [file]: 'export const value = 1\n' })
    assert.deepEqual(checkBoundaries({ files: legal, units }).edges[caller], [file])
    const privatePath = files({ [caller]: importer(spec + '/' + path), [file]: 'export const value = 1\n' })
    assert.throws(() => checkBoundaries({ files: privatePath, units }), /disallowed dependency/)
    assert.throws(() => verifyEntrypoints(changedManifest('packages/' + name + '/package.json',
      value => { value.exports['.'] = './src/index.ts' })), /unexpected public entry/)
  }
})

test('the installed composition resolves both input ports without a workspace cycle', () => {
  const consumer = 'packages/runtime/src/composition/team.ts'
  const installed = createRequire(resolve(consumer))
  const runtime = JSON.parse(read('packages/runtime/package.json'))
  for (const name of ['remote', 'tools']) {
    const spec = '@dsh-agent-team/' + name
    const manifest = JSON.parse(read('packages/' + name + '/package.json'))
    const path = resolve('packages', name, manifest.exports['.'])
    assert.equal(runtime.dependencies[spec], 'workspace:*')
    assert.equal(installed.resolve(spec), path)
    const unit = units.find(u => u.id === name)
    assert.deepEqual(unit.allow, [], 'callbacks must be supplied by composition')
    const deps = { ...manifest.dependencies, ...manifest.optionalDependencies, ...manifest.peerDependencies }
    assert.equal(Object.keys(deps).some(id => id.startsWith('@dsh-agent-team/')), false)
    for (const forbidden of ['@dsh-agent-team/runtime/application/work', '@dsh-agent-team/contracts']) {
      const input = files({
        [unit.entry]: importer(forbidden),
        'packages/contracts/src/index.ts': 'export const value = 1\n',
      })
      assert.throws(() => checkBoundaries({ files: input, units }), /disallowed dependency/)
    }
  }
})

test('both Git clients match the release inputs before and after the independent receipt', () => {
  const products = ['package.json', 'packages/session-guard/package.json']
  function check(released, clients, version = released ? '0.4.0' : '0.4.0-alpha.0', trial = released, repair = released, retrial = released, second = released, upgrade = released, slim = released, skills = released, large = released, headless = released, external = released) {
    verifyEntrypoints(file => {
      const index = products.indexOf(file)
      if (index < 0) return read(file)
      const manifest = JSON.parse(read(file))
      manifest.version = Array.isArray(version) ? version[index] : version
      delete manifest.exports['./client']
      if (clients[index]) manifest.exports['./client'] = clients[index]
      return JSON.stringify(manifest)
    }, file => {
      if (file === 'dev/engineering/v040/deliveries/R7.2.json') return released
      if (file === 'dev/engineering/v040/deliveries/R7.2首.json') return trial
      if (file === 'dev/engineering/v040/deliveries/R7.3.json') return repair
      if (file === 'dev/engineering/v040/deliveries/R7.4.json') return retrial
      if (file === 'dev/engineering/v040/deliveries/R7.5.json') return second
      if (file === 'dev/engineering/v040/deliveries/R7.6.json') return upgrade
      if (file === 'dev/engineering/v040/deliveries/R7.7.json') return slim
      if (file === 'dev/engineering/v040/deliveries/R7.8.json') return skills
      if (file === 'dev/engineering/v040/deliveries/R7.9.json') return large
      if (file === 'dev/engineering/v040/deliveries/R7.10.json') return headless
      if (file === 'dev/engineering/v040/deliveries/R7.11.json') return external
      return existsSync(file)
    })
  }
  const client = './dist/client.js'
  check(false, [])
  check(true, [client, client])
  check(false, [client, client], '0.4.0-alpha.3')
  check(false, [client, client], '0.4.0-alpha.3', true)
  check(false, [client, client], '0.4.0-alpha.4', true)
  check(false, [client, client], '0.4.0-alpha.4', true, true)
  check(false, [client, client], '0.4.0-alpha.5', true, true)
  check(false, [client, client], '0.4.0-alpha.5', true, true, true)
  check(false, [client, client], '0.4.0-alpha.5', true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.6', true, true, true)
  check(false, [client, client], '0.4.0-alpha.6', true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.7', true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.7', true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.8', true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.8', true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.8', true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.9', true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.9', true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.10', true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.10', true, true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.11', true, true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.11', true, true, true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.12', true, true, true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0-alpha.12', true, true, true, true, true, true, true, true, true, true)
  check(false, [client, client], '0.4.0', true, true, true, true, true, true, true, true, true, true)
  check(true, [client, client], '0.4.1', true, true, true, true, true, true, true, true, true, true)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.7', true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.8', true, true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0', true, true, true, true, true, true), /missing trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.12', true, true, true, true, true, true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(true, [client, client], '0.4.0', true, true, true, true, true, true, true, true, true, false), /missing latest trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.9', true, true, true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.10', true, true, true, true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(false, [client, client], '0.4.0-alpha.11', true, true, true, true, true, true, true), /missing earlier trial evidence/)
  assert.throws(() => check(true, [client, client], '0.4.0', true, true, true, true, true, true, true, true, false), /missing headless trial evidence/)
  assert.throws(() => check(false, [], '0.4.0', true, true, true, true, true, true, true, true, true, true), /unexpected public entry/)
  assert.throws(() => check(true, [], '0.4.0-alpha.0'), /cannot restore/)
  assert.throws(() => check(false, [client, client], ['0.4.0', '0.4.0-alpha.0']), /versions must match/)
  assert.throws(() => check(false, [client, client], '0.4.1'), /unexpected first Git release/)
  assert.throws(() => check(false, [client, client]), /unexpected public entry/)
  assert.throws(() => check(true, []), /unexpected public entry/)
  for (const released of [false, true]) {
    for (const clients of [[client], [null, client], ['./dist/internal.js', client], [client, './src/index.ts']]) {
      assert.throws(() => check(released, clients), /unexpected public entry/)
    }
  }
})
