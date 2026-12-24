import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { parse } from 'yaml'
import { devVersion, releaseVersion } from './release-version.mjs'
import { branch } from './scope.mjs'

const singleProduct = 'tests/v040/support/single-product.spec.ts'
const shared = { product: 'shared', host: 'none', backend: 'none', assets: [] }
export const targets = {
  baseline: { ...shared, cases: 'tests/v040/baseline/', uses: [], enabled: true },
  infra: { ...shared, cases: 'tests/v040/infra/', addons: ['tests/v040/support/'], exclude: [singleProduct], uses: [], enabled: true },
  packaging: { ...shared, cases: 'tests/v040/packaging/', exclude: ['tests/v040/packaging/coinstall.test.mjs'],
    uses: [], enabled: false },
  domain: { ...shared, product: 'team', cases: 'tests/v040/domain/', uses: ['policy'], enabled: false },
  policy: { ...shared, cases: 'tests/v040/policy/', uses: [], enabled: false },
  execution: { ...shared, backends: ['landlock', 'bwrap', 'none'], cases: 'tests/v040/execution/', exclude: ['tests/v040/execution/web.test.ts'],
    uses: ['policy'], enabled: false },
  web: { ...shared, host: 'rc31', cases: 'tests/v040/execution/web.test.ts',
    uses: ['ordinary', 'execution'], assets: ['cli'], enabled: false },
  storage: { ...shared, product: 'team', cases: 'tests/v040/storage/',
    exclude: ['tests/v040/storage/bootstrap.test.mjs'], uses: ['domain'], enabled: false },
  guard: { ...shared, product: 'guard', cases: 'tests/v040/guard/', uses: ['policy', 'execution'], enabled: false },
  ordinary: { ...shared, product: 'guard', host: 'rc31', cases: 'tests/v040/ordinary/',
    uses: ['guard', 'packaging'], assets: ['cli'], enabled: false },
  team: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/team/',
    uses: ['policy', 'execution', 'storage', 'domain', 'packaging'], assets: ['cli'], enabled: false },
  // Future task groups stay disabled until their reviewed scenarios are registered.
  linux: { ...shared, backends: ['landlock', 'bwrap', 'none'], cases: 'tests/v040/linux/',
    uses: ['execution'], enabled: false },
  bootstrap: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/storage/bootstrap.test.mjs',
    uses: ['storage'], assets: ['cli'], enabled: false },
  governance: { ...shared, product: 'team', backends: ['landlock', 'bwrap', 'none'], cases: 'tests/v040/governance/',
    uses: ['policy', 'execution', 'domain', 'storage'], enabled: false },
  control: { ...shared, product: 'team', backends: ['landlock', 'bwrap', 'none'], cases: 'tests/v040/control/',
    uses: ['policy', 'execution', 'domain', 'storage'], enabled: false },
  collaboration: { ...shared, product: 'team', cases: 'tests/v040/collaboration/',
    uses: ['policy', 'domain', 'storage'], enabled: false },
  host: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/host/',
    uses: ['policy', 'execution', 'storage', 'domain', 'packaging'], assets: ['cli'], enabled: false },
  coinstall: { ...shared, host: 'rc31', cases: 'tests/v040/packaging/coinstall.test.mjs',
    uses: ['packaging', 'ordinary', 'team'], assets: ['cli'], enabled: false },
  browser: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/browser/',
    addons: ['tests/v040/release/guard.spec.ts', singleProduct],
    uses: ['team', 'guard'], assets: ['cli'], enabled: false },
  journeys: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/journeys/',
    uses: ['browser', 'coinstall'], assets: ['cli'], enabled: false },
  maintainability: { ...shared, cases: 'tests/v040/maintainability/',
    uses: ['policy', 'execution', 'domain', 'storage', 'guard', 'ordinary', 'host', 'team', 'browser'],
    enabled: false },
  isolation: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/isolation/',
    uses: ['bootstrap', 'coinstall'], assets: ['cli'], enabled: false },
}

const patterns = value => Array.isArray(value) ? value : value === undefined ? [] : [value]
const matches = (values, file) => patterns(values).some(pattern =>
  pattern.endsWith('/') ? file.startsWith(pattern) : file === pattern)
const accepts = (target, file) => (matches(target.cases, file) || matches(target.addons, file)) &&
  !matches(target.exclude, file)

// Opening a new target is a change to the trusted runner. A case author
// cannot turn on host provisioning or expand a publication claim.
const approvedGroups = ['baseline', 'infra', 'packaging', 'domain', 'policy', 'execution', 'web', 'storage', 'guard', 'bootstrap', 'ordinary', 'linux',
  'governance', 'control', 'collaboration', 'host', 'team', 'browser', 'coinstall', 'journeys', 'maintainability', 'isolation']
export function registerCases(cases) {
  for (const row of cases) {
    const target = Object.hasOwn(targets, row.group) && targets[row.group]
    assert(target && accepts(target, row.file), 'unknown group or wrong location ' + row.id)
    const backends = target.backends ?? [target.backend]
    assert(row.host === target.host && row.product === target.product && backends.includes(row.backend),
      'scope mismatch ' + row.id)
    assert(approvedGroups.includes(row.group), 'target not approved ' + row.group)
    target.enabled = true
  }
}
export const enabledGroups = () => Object.keys(targets).filter(key => targets[key].enabled)
const roots = [
  ['tests/v040/baseline/', ['baseline']], ['tests/v040/infra/', ['infra']],
  // Both products compile these inputs outside the TypeScript module graph.
  ['packages/runtime/sandbox-provider/launcher/', ['execution', 'packaging']],
  ['packages/runtime/governance/permission-mutation.ts', ['governance', 'control', 'team']],
  ['packages/runtime/src/application/', ['governance', 'control', 'collaboration', 'host', 'team']],
  ['packages/runtime/src/composition/', ['bootstrap', 'storage', 'packaging', 'host', 'team']],
  ['packages/runtime/src/plugin/', ['host', 'team']],
  ['packages/domain/blueprint/src/', ['domain', 'team']],
  ['packages/policy/', ['policy']], ['packages/storage/', ['storage', 'team']],
  ['packages/domain/', ['domain', 'team']], ['packages/runtime/', ['team']],
  ['packages/tools/', ['team']], ['packages/remote/', ['team']],
  ['packages/contracts/', ['team', 'browser']], ['packages/client/', ['browser']],
  ['packages/dsh-adapter/', ['guard', 'host', 'team']], ['packages/execution/', ['execution', 'linux', 'governance', 'control']],
  ['packages/session-guard/', ['guard', 'packaging']],
]
// Shared fixtures and cases invalidate the whole matrix. Support add-ons belong to infra.
const always = /^(?:\.github\/|scripts\/v040\/|tests\/v040\/(?:fixtures|support|cases)\/|dev\/engineering\/v040\/|pnpm-|package\.json)/
const uses = new Map()
for (const [group, spec] of Object.entries(targets)) {
  for (const parent of spec.uses) {
    if (!uses.has(parent)) uses.set(parent, new Set())
    uses.get(parent).add(group)
  }
}

// A verified PR may omit a matched receipt and its bookkeeping from
// test selection. The digest, ownership, and test comparisons always use
// the entire change. A receipt by itself provides no product coverage.
export function selectionFiles(mode, paths, ledger) {
  if (!mode.incremental) return paths
  const changed = new Set(paths)
  const mechanical = new Set()
  for (const receipt of Object.values(ledger.receipts)) {
    const file = ledger.nodes.get(receipt.node)?.receipt
    if (changed.has(file) && receipt.paths.length && receipt.paths.every(path => changed.has(path))) {
      mechanical.add(file)
      mechanical.add('dev/engineering/v040/required-identity.json')
      // checkOwnership already checked the entire append against the base.
      mechanical.add('dev/agent-workflow/SESSION_ROUTER_LOG.md')
    }
  }
  return paths.filter(path => !mechanical.has(path))
}

export function selectGroups(paths, enabled = enabledGroups(), before = {}, after = {}) {
  const full = reason => ({ reason, groups: enabled, full: true })
  if (!paths?.length) return full('empty or unavailable diff')
  const files = new Set(paths)
  const parents = new Map()
  for (const graph of [before, after]) {
    for (const [parent, dependencies] of Object.entries(graph)) for (const child of dependencies) {
      if (!parents.has(child)) parents.set(child, new Set())
      parents.get(child).add(parent)
    }
  }
  const want = new Set(['infra'])
  for (const file of files) {
    if (always.test(file) || file.endsWith('/package.json')) return full('shared input ' + file)
    const dependents = parents.get(file)
    if (dependents) for (const parent of dependents) files.add(parent)
    const test = Object.keys(targets).find(name => accepts(targets[name], file))
    const owners = test ? [test] : roots.find(([root]) => file.startsWith(root))?.[1]
    if (owners) for (const group of owners) want.add(group)
    else if (!dependents) return full('unclassified input ' + file)
  }
  // The growing set also visits consumers reached through earlier consumers.
  for (const group of want) for (const user of uses.get(group) ?? []) want.add(user)
  const groups = enabled.filter(group => want.has(group))
  if (groups.length <= 1 && [...want].some(group => group !== 'infra')) return full('consumer not enabled')
  return { groups, full: false, reason: 'affected paths and callers in both trees' }
}

export function plan(name, changes, before, after) {
  if (name === 'changed') return selectGroups(changes, enabledGroups(), before, after)
  if (name === 'integration') return { groups: enabledGroups(), full: true, reason: 'integration' }
  if (name === 'candidate') {
    const missing = Object.keys(targets).filter(key => !targets[key].enabled)
    assert(!missing.length, 'candidate not ready: ' + missing.join(', '))
    return { groups: enabledGroups(), full: true, reason: 'all release targets' }
  }
  assert(Object.hasOwn(targets, name), 'unknown group ' + name)
  assert(targets[name].enabled, 'group not enabled ' + name)
  return { groups: [name], reason: 'selected group' }
}

export function mayCancel(earlier, later) {
  return earlier?.kind === 'incremental' && later?.kind === 'incremental' &&
    earlier.required === false && later.required === false && earlier.saved === true &&
    ['repo', 'group', 'pr'].every(k => Boolean(earlier[k]) && earlier[k] === later[k]) &&
    Boolean(earlier.commit && later.commit && earlier.commit !== later.commit)
}

export function route(event, ref) {
  if (event === 'push' && ref === 'refs/heads/' + branch) return 'integration'
  if (event === 'push' && /^refs\/tags\/v0\.4\.0(?:-alpha\.[1-9]\d*)?$/.test(ref)) return 'tag'
  if (event === 'workflow_dispatch' && ref === 'refs/heads/' + branch) return 'candidate'
  return 'maintenance'
}

const rules = {
  'v040-check.yml': ['Checkout baseline', 'Setup Node', 'Load trusted verifier', 'Checkout subject',
    'Verify plan', 'Setup pnpm', 'Install', 'Check', 'Evidence'],
  'v040-release.yml': ['Checkout baseline', 'Setup Node', 'Load trusted verifier', 'Checkout subject',
    'Verify line', 'Setup pnpm', 'Install', 'Release audit', 'Evidence'],
}

export function verifyWorkflow(path, source) {
  const file = path.split('/').at(-1)
  const required = rules[file]
  assert(required, 'unknown workflow')
  const workflow = parse(source)
  const primary = file === 'v040-check.yml'
  const triggers = workflow.on
  assert.deepEqual(triggers.push.branches, [branch])
  if (primary) assert.deepEqual(triggers.pull_request, { branches: [branch] })
  else {
    assert.deepEqual(triggers.push.tags, ['v0.4.0', 'v0.4.0-alpha.*'])
    assert(Object.hasOwn(triggers, 'workflow_dispatch'))
  }
  assert(!triggers.push.paths && !triggers.push['paths-ignore'])
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  assert(!workflow.concurrency?.['cancel-in-progress'])
  const job = workflow.jobs.verify
  assert(job.if === undefined && !job['continue-on-error'] && !job.needs)
  const names = job.steps.map(step => step.name)
  assert.deepEqual(names, required)
  for (const step of job.steps) {
    const allowedIf = step.name === 'Evidence' ? 'always()' : undefined
    assert.equal(step.if, allowedIf, 'hidden step ' + step.name)
    assert(!step['continue-on-error'], step.name)
  }
  const [base, , loader, checkout, line, , install, check, upload] = job.steps
  assert(base.with.path === 'trusted' && checkout.with.path === 'subject')
  for (const step of [base, checkout]) {
    assert.equal(step.with['fetch-depth'], 0)
    assert.equal(step.with['persist-credentials'], false)
  }
  assert(loader.run.includes('test -f trusted/scripts/v040/check.mjs') &&
    loader.run.includes('git -C trusted rev-parse HEAD') && loader.run.includes('VERIFIER=trusted'))
  assert(line.run.includes('cd trusted') && line.run.includes('scripts/v040/scope.mjs'))
  assert(install.run.includes('pnpm --dir subject install --frozen-lockfile --ignore-scripts'))
  assert.equal(check['working-directory'], 'subject')
  assert.equal(check.run, 'node "../$VERIFIER/scripts/v040/check.mjs" ' + (primary ? 'ci' : 'release-audit'))
  assert.equal(upload.with['if-no-files-found'], 'error')
  return required
}

export function verifyJobs(steps, required) {
  assert(required.length)
  for (const name of required) {
    const matching = steps.filter(step => step.name === name)
    assert.equal(matching.length, 1, 'missing or duplicate step ' + name)
    assert.equal(matching[0].conclusion, 'success', 'unsuccessful step ' + name)
  }
}

const layer = (id, allow, extras = {}) => ({
  id, root: 'packages/' + id + '/src/', allow, entry: 'packages/' + id + '/src/index.ts',
  name: '@dsh-agent-team/' + id, ...extras,
})
// Host exports are explicit per unit. Trusted handoffs extend publicHost only for reviewed exports.
export const units = [
  layer('policy', [], { builtin: ['node:crypto'] }),
  layer('legacy-blueprint-path', ['policy'], {
    single: true, root: 'packages/domain/blueprint/src/', entry: 'packages/domain/blueprint/src/path-rules.ts',
  }),
  layer('legacy-member-path', ['policy'], {
    root: 'packages/runtime/member-io-policy/src/', entry: 'packages/runtime/member-io-policy/src/path-rules.ts',
  }),
  layer('execution', ['policy'], {
    entry: 'packages/execution/src/session.ts',
    builtin: [
      'node:crypto', 'node:fs', 'node:fs/promises', 'node:os', 'node:child_process',
      'node:path', 'node:util', 'node:url', 'node:stream', 'node:events', 'node:timers/promises',
    ],
  }),
  layer('dsh-adapter', ['policy', 'execution'], {
    host: true, publicHost: ['@deepseek-ai/dsh-scope', '@deepseek-ai/dsh-skill', '@deepseek-ai/dsh-tool-skill'], entry: 'packages/dsh-adapter/src/preset.ts', builtin: ['node:async_hooks', 'node:fs', 'node:crypto', 'node:path'],
    subpaths: {
      '@dsh-agent-team/dsh-adapter/models': 'packages/dsh-adapter/src/models.ts',
    },
  }),
  layer('domain', ['policy'], { root: 'packages/domain/', builtin: ['node:crypto'], external: ['yaml'] }),
  layer('application', ['policy', 'domain', 'contracts'], {
    root: 'packages/runtime/src/application/',
    builtin: ['node:crypto'],
    // One migrated file stays with its use cases under the approved R4.2 ownership map.
    additionalFiles: ['packages/runtime/governance/permission-mutation.ts'],
    entry: 'packages/runtime/src/application/index.ts',
    name: '@dsh-agent-team/runtime/application',
    rootExport: false,
    subpaths: {
      '@dsh-agent-team/runtime/application/messages': 'packages/runtime/src/application/messages.ts',
      '@dsh-agent-team/runtime/application/work-queries': 'packages/runtime/src/application/work-queries.ts',
      '@dsh-agent-team/runtime/application/work-recovery': 'packages/runtime/src/application/work-recovery.ts',
      '@dsh-agent-team/runtime/application/work': 'packages/runtime/src/application/work.ts',
      '@dsh-agent-team/runtime/application/permission-mutation': 'packages/runtime/governance/permission-mutation.ts',
      '@dsh-agent-team/runtime/application/permissions': 'packages/runtime/src/application/permissions.ts',
      '@dsh-agent-team/runtime/application/approval': 'packages/runtime/src/application/approval.ts',
      '@dsh-agent-team/runtime/application/execution-result': 'packages/runtime/src/application/execution-result.ts',
      '@dsh-agent-team/runtime/application/approval-queries': 'packages/runtime/src/application/approval-queries.ts',
      '@dsh-agent-team/runtime/application/skills': 'packages/runtime/src/application/skills.ts',
    },
  }),
  layer('storage', ['domain'], { builtin: [
    'node:sqlite', 'node:buffer', 'node:os', 'node:crypto', 'node:fs', 'node:fs/promises', 'node:path', 'node:child_process',
  ] }),
  layer('contracts', []),
  // Composition owns the runtime dependency. Pass use cases into the two
  // inbound ports so neither port links back to its caller's workspace.
  layer('tools', [], { entry: 'packages/tools/src/tools.ts' }),
  layer('remote', [], { entry: 'packages/remote/src/handlers/dispatch.ts' }),
  layer('client', ['contracts'], { entry: 'packages/client/src/plugin/team-mount-core.ts', host: true, publicHost: [], external: ['react'] }),
  layer('session-guard', ['policy', 'execution', 'dsh-adapter'], {
    host: true, publicHost: ['@deepseek-ai/dsh-home-paths'], external: ['yaml'],
    builtin: ['node:crypto', 'node:fs', 'node:fs/promises', 'node:path', 'node:sqlite'],
  }),
  // Runtime composition exports a Team entry; it is never imported by use cases.
  layer('composition', [
    'policy', 'execution', 'dsh-adapter', 'domain', 'storage', 'application', 'tools', 'remote', 'contracts',
  ], {
    root: 'packages/runtime/src/composition/', entry: 'packages/runtime/src/composition/team.ts',
    name: '@dsh-agent-team/runtime/composition', host: true,
    publicHost: ['@deepseek-ai/dsh-home-paths', '@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-llm', '@deepseek-ai/dsh-mcp-client'],
    builtin: ['node:path', 'node:crypto', 'node:fs/promises', 'node:os'],
    external: ['yaml'],
  }),
]

const packageEntry = (root, file) => {
  assert(file.startsWith(root), 'unexpected entry ' + file)
  return './' + file.slice(root.length)
}

function layerExports(id, packageName, packageRoot) {
  const unit = units.find(unit => unit.id === id)
  assert(unit, 'missing layer ' + id)
  const expected = {}
  if (unit.rootExport !== false) {
    assert.equal(unit.name, packageName, 'unexpected package name ' + id)
    expected['.'] = packageEntry(packageRoot, unit.entry)
  }
  for (const [name, file] of Object.entries(unit.subpaths ?? {})) {
    assert(name.startsWith(packageName + '/'), 'unexpected subpath ' + name)
    expected['.' + name.slice(packageName.length)] = packageEntry(packageRoot, file)
  }
  return expected
}

export function verifyEntrypoints(read, exists = existsSync, publication = {}) {
  const productExports = { '.': './dist/index.mjs', './package.json': './package.json' }
  // The two Git manifests are an input to the independent packaging check.
  // That check runs before its delivery receipt can exist.
  const evidence = JSON.parse(read('dev/engineering/v040/targets/release-evidence.json'))
  const version = releaseVersion({
    team: JSON.parse(read('package.json')).version,
    guard: JSON.parse(read('packages/session-guard/package.json')).version,
    formal: exists(evidence.formal),
    repair: exists(evidence.repair),
    retrial: exists(evidence.retrial),
    second: exists(evidence.second),
    upgrade: exists(evidence.upgrade),
    slim: exists(evidence.slim),
    trial: exists(evidence.trial),
    tag: publication.tag, mainline: publication.cutover,
  })
  if (version !== devVersion) productExports['./client'] = './dist/client.js'
  const entries = {
    'packages/remote/package.json': layerExports('remote', '@dsh-agent-team/remote', 'packages/remote/'),
    'packages/tools/package.json': layerExports('tools', '@dsh-agent-team/tools', 'packages/tools/'),
    'package.json': productExports,
    'packages/session-guard/package.json': productExports,
    'packages/storage/package.json': layerExports('storage', '@dsh-agent-team/storage', 'packages/storage/'),
    'packages/domain/package.json': layerExports('domain', '@dsh-agent-team/domain', 'packages/domain/'),
    'packages/policy/package.json': layerExports('policy', '@dsh-agent-team/policy', 'packages/policy/'),
    'packages/execution/package.json': layerExports('execution', '@dsh-agent-team/execution', 'packages/execution/'),
    'packages/dsh-adapter/package.json': layerExports('dsh-adapter', '@dsh-agent-team/dsh-adapter', 'packages/dsh-adapter/'),
    'packages/client/package.json': layerExports('client', '@dsh-agent-team/client', 'packages/client/'),
    'packages/contracts/package.json': layerExports('contracts', '@dsh-agent-team/contracts', 'packages/contracts/'),
    'packages/runtime/package.json': layerExports('application', '@dsh-agent-team/runtime', 'packages/runtime/'),
  }
  for (const [file, expected] of Object.entries(entries)) {
    const actual = JSON.parse(read(file)).exports
    // The shared registry must accept the precise model entry before its
    // implementation is handed to R5.1. Once delivered it cannot disappear.
    if (file === 'packages/dsh-adapter/package.json' &&
        !exists('packages/dsh-adapter/src/models.ts') &&
        !exists('dev/engineering/v040/deliveries/shared-models.json') &&
        !Object.hasOwn(actual ?? {}, './models')) delete expected['./models']
    // The application entry is published in the same handoff as models,
    // after the R4.2 implementation replaces the legacy file at that path.
    if (file === 'packages/runtime/package.json' &&
        !exists('dev/engineering/v040/deliveries/shared-models.json') &&
        !Object.hasOwn(actual ?? {}, './application/permission-mutation')) delete expected['./application/permission-mutation']
    // The skills entry is published in the same shared handoff that records its
    // receipt; until that handoff the targets may not require it yet.
    if (file === 'packages/runtime/package.json' &&
        !exists('dev/engineering/v040/deliveries/shared-skills-release.json') &&
        !Object.hasOwn(actual ?? {}, './application/skills')) delete expected['./application/skills']
    assert.deepEqual(actual, expected, 'unexpected public entry ' + file)
  }
  return version
}
