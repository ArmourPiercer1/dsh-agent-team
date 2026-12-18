// Execute this entry from the trusted target checkout, before any candidate code.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

export const repository = 'ArmourPiercer1/dsh-agent-team'
export const branch = 'codex/v0.4.0-rebuild'
export const planDir = 'docs/plans/active/v0.4.0-health/'
export const activation = 'dev/engineering/v040/activation.json'
export const report = 'dev/engineering/v040/plan-review.md'
export const scopeFile = planDir + 'scope.json'
export const pinned = [scopeFile, activation, report, 'scripts/v040/scope.mjs']
export const digest = bytes => createHash('sha256').update(bytes).digest('hex')

const target = 'refs/heads/' + branch
const fullSha = /^[0-9a-f]{40}$/
const maintenance = 'scripts/current-authority.mjs'
const repoMatches = value => typeof value === 'string' && value.toLowerCase() === repository.toLowerCase()
const git = (cwd, ...args) => execFileSync('git', args, {
  cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
})
const readAt = (cwd, sha, file) => git(cwd, 'show', sha + ':' + file)

export function checkScope(scope) {
  assert.deepEqual(scope, {
    version: 1, default: 'maintenance', baseRef: target, plan: planDir + 'README.md',
    design: ['T15', '31-v040-rebuild.md', '32-v040-experience.md'],
    activation: 'target-ref-and-approved-plan', maintenanceAuthority: maintenance,
  })
}

export function trustedBase(eventName, event) {
  if (!repoMatches(event?.repository?.full_name)) return
  if (eventName === 'pull_request') {
    const base = event.pull_request?.base
    if (base?.ref === branch && repoMatches(base.repo?.full_name)) return base.sha
  }
  if (eventName === 'push' && event.ref === target && !event.deleted && !event.created && !event.forced) {
    return event.before
  }
}

export function verifyActivation(cwd, base) {
  assert(fullSha.test(base) && !/^0+$/.test(base), 'unknown target commit')
  const read = file => readAt(cwd, base, file)
  const source = read(scopeFile)
  const scope = JSON.parse(source)
  checkScope(scope)
  const record = JSON.parse(read(activation))
  assert.equal(record.version, 1)
  assert.equal(record.target, target)
  assert.equal(record.decision, 'approve')
  assert.equal(record.reviewer, 'opencode-go/deepseek-v4.1-flash')
  assert.equal(record.integrator, 'codex')
  assert.notEqual(record.reviewer, record.integrator)
  assert.equal(record.scopeSha256, digest(source))
  assert(fullSha.test(record.planCommit) && record.planCommit !== base, 'missing independent plan commit')
  const review = read(report)
  assert.equal(record.reviewSha256, digest(review))
  assert(review.includes(record.planCommit) && /^Verdict: APPROVE$/m.test(review), 'unbound review')
  const introductions = git(cwd, 'log', '--first-parent', '--format=%H', base, '--', activation, report).trim().split('\n')
  assert.equal(introductions.length, 1, 'activation must be immutable and recorded in a separate commit')
  const receipt = introductions[0]
  const parent = git(cwd, 'rev-parse', receipt + '^1').trim()
  git(cwd, 'merge-base', '--is-ancestor', record.planCommit, parent)
  const files = git(cwd, 'diff', '--name-only', parent, receipt).trim().split('\n')
  assert.deepEqual(files.sort(), [activation, report].sort(), 'approval cannot introduce the plan')
  git(cwd, 'diff', '--exit-code', '--quiet', record.planCommit, receipt, '--', planDir, 'docs/design', 'scripts/v040/scope.mjs')
  assert.equal(source, readAt(cwd, record.planCommit, scopeFile))
  assert.equal(read('scripts/v040/scope.mjs'), readAt(cwd, record.planCommit, 'scripts/v040/scope.mjs'))
  for (const file of [scope.plan, ...scope.design.slice(1).map(file => 'docs/design/' + file)]) {
    assert(readAt(cwd, record.planCommit, file).length > 0, 'incomplete plan ' + file)
  }
  return { line: 'rebuild', plan: scope.plan, design: scope.design, planCommit: record.planCommit, base }
}

export function resolveScope(cwd, eventName, event) {
  const sha = trustedBase(eventName, event)
  if (!sha) return { line: 'maintenance', plan: maintenance }
  return verifyActivation(cwd, sha)
}

function main() {
  const cwd = process.cwd()
  if (process.argv[2] === '--integration') {
    const origin = git(cwd, 'remote', 'get-url', 'origin').trim()
    assert(/^(https:\/\/github\.com\/|git@github\.com:)ArmourPiercer1\/dsh-agent-team(?:\.git)?$/i.test(origin), 'untrusted origin')
    const base = git(cwd, 'rev-parse', '--verify', 'refs/remotes/origin/' + branch).trim()
    const remote = git(cwd, 'ls-remote', '--exit-code', 'origin', target).trim()
    assert.equal(remote, base + '\t' + target, 'refresh the remote tracking branch first')
    return verifyActivation(cwd, base)
  }
  const env = process.env
  assert(env.GITHUB_ACTIONS === 'true' && repoMatches(env.GITHUB_REPOSITORY), 'trusted event required')
  const event = JSON.parse(readFileSync(env.GITHUB_EVENT_PATH, 'utf8'))
  const selected = resolveScope(cwd, env.GITHUB_EVENT_NAME, event)
  assert.equal(selected.line, 'rebuild', 'inactive rebuild target')
  assert.equal(git(cwd, 'rev-parse', 'HEAD').trim(), selected.base, 'run from the target checkout')
  return selected
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(main()))
}
