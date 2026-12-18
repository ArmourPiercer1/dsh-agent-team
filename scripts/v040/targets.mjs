import assert from 'node:assert/strict'
import { parse } from 'yaml'
import { branch } from './scope.mjs'

const shared = { product: 'shared', host: 'none', backend: 'none', assets: [] }
export const targets = {
  baseline: { ...shared, cases: 'tests/v040/baseline/', uses: [], enabled: true },
  infra: { ...shared, cases: 'tests/v040/infra/', uses: [], enabled: true },
  packaging: { ...shared, cases: 'tests/v040/packaging/', uses: [], enabled: false },
  domain: { ...shared, product: 'team', cases: 'tests/v040/domain/', uses: ['policy'], enabled: false },
  policy: { ...shared, cases: 'tests/v040/policy/', uses: [], enabled: false },
  execution: { ...shared, cases: 'tests/v040/execution/', uses: ['policy'], enabled: false },
  storage: { ...shared, product: 'team', cases: 'tests/v040/storage/', uses: [], enabled: false },
  guard: { ...shared, product: 'guard', cases: 'tests/v040/guard/', uses: ['policy', 'execution'], enabled: false },
  ordinary: { ...shared, product: 'guard', host: 'rc31', cases: 'tests/v040/ordinary/',
    uses: ['guard', 'packaging'], assets: ['cli'], enabled: false },
  team: { ...shared, product: 'team', host: 'rc31', cases: 'tests/v040/team/',
    uses: ['policy', 'execution', 'storage', 'domain', 'packaging'], assets: ['cli'], enabled: false },
}
export function registerCases(cases) {
  for (const row of cases) {
    const target = Object.hasOwn(targets, row.group) && targets[row.group]
    assert(target && row.file.startsWith(target.cases), 'unknown group or wrong location ' + row.id)
    assert(row.host === target.host && row.product === target.product && row.backend === target.backend, 'scope mismatch ' + row.id)
    target.enabled = true
  }
}
export const enabledGroups = () => Object.keys(targets).filter(key => targets[key].enabled)
const roots = [
  ['tests/v040/baseline/', ['baseline']], ['tests/v040/infra/', ['infra']],
  ['packages/policy/', ['policy']], ['packages/storage/', ['storage', 'team']],
  ['packages/domain/', ['team']], ['packages/runtime/', ['team']], ['packages/tools/', ['team']],
  ['packages/remote/', ['team']], ['packages/client/', ['team']],
  ['packages/dsh-adapter/', ['guard', 'team']], ['packages/execution/', ['execution']],
  ['packages/session-guard/', ['guard']],
]
const always = /^(?:\.github\/|scripts\/v040\/|tests\/v040\/(?:fixtures|support|cases)\/|dev\/engineering\/v040\/|pnpm-|package\.json)/
const uses = new Map()
for (const [group, spec] of Object.entries(targets)) {
  for (const parent of spec.uses) {
    if (!uses.has(parent)) uses.set(parent, new Set())
    uses.get(parent).add(group)
  }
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
    const test = Object.keys(targets).find(name => file.startsWith(targets[name].cases))
    const owners = test ? [test] : roots.find(([root]) => file.startsWith(root))?.[1]
    if (owners) for (const group of owners) want.add(group)
    else if (!dependents) return full('unclassified input ' + file)
  }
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
export const units = [
  layer('policy', [], { builtin: ['node:crypto'] }),
  layer('legacy-blueprint-path', ['policy'], {
    root: 'packages/domain/blueprint/src/', entry: 'packages/domain/blueprint/src/path-rules.ts',
  }),
  layer('legacy-member-path', ['policy'], {
    root: 'packages/runtime/member-io-policy/src/', entry: 'packages/runtime/member-io-policy/src/path-rules.ts',
  }),
  layer('execution', ['policy'], { builtin: [
    'node:crypto', 'node:fs', 'node:fs/promises', 'node:os', 'node:child_process',
    'node:path', 'node:util', 'node:url', 'node:stream', 'node:events', 'node:timers/promises',
  ] }),
  layer('dsh-adapter', ['policy', 'execution'], { host: true }),
  layer('session-guard', ['policy', 'execution', 'dsh-adapter'], { host: true, external: ['yaml'] }),
  layer('composition', ['policy', 'execution', 'dsh-adapter'], {
    root: 'packages/runtime/src/composition/', entry: 'packages/runtime/src/composition/team.ts', host: true,
  }),
]
