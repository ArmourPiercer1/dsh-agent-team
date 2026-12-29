// Invoked from the trusted checkout, even before dependency installation.
// An ordinary candidate can never introduce a new grant for its own revision.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
const names = (from, to, ...paths) => git('diff', '--no-renames', '--name-only', '-z', from, to, '--', ...paths)
  .split('\0').filter(Boolean).sort()
const parents = rev => git('show', '-s', '--format=%P', rev).trim().split(' ')
const grant = 'dev/engineering/v040/targets/operational-handoff.json'
const read = (rev, path) => git('show', rev + ':' + path)
const object = (rev, path) => git('ls-tree', rev, '--', path).trim()

export function checkPlan(scope, base, head) {
  assert.match(head, /^[a-f0-9]{40}$/)
  const old = scope.verifyActivation('.', base)
  if (!names(base, head, ...scope.pinned).length) {
    scope.checkCandidate('.', base, head)
    return false
  }

  // The two-step transfer may contain only the reviewed design and execution files,
  // then the approval and its report. Both are checked against the old tree.
  const permit = JSON.parse(read(base, grant))
  const proposal = permit.proposal
  assert.match(permit.basis, /^[0-9a-f]{40}$/)
  assert.match(proposal, /^[a-f0-9]{40}$/)
  assert.equal(old.planCommit, permit.from, 'wrong previous plan')
  assert.equal(git('log', '--first-parent', '-1', '--format=%H', base, '--', scope.activation, scope.report).trim(),
    permit.priorReceipt, 'wrong previous receipt')
  const plan = [
    'docs/design/04-decision-register.md',
    'docs/design/32-v040-experience.md',
    scope.planDir + 'implementation.md',
    scope.planDir + 'ownership.json',
    scope.planDir + 'parallel.md',
    scope.planDir + 'shared.json',
  ]
  const records = [scope.activation, scope.report].sort()
  assert.equal(scope.digest(read(head, scope.report)), permit.reviewSha256, 'unreviewed report')
  assert.deepEqual(names(base, head), [...plan, ...records].sort(), 'mixed plan transition')
  const [merge, ...extra] = parents(head)
  assert.equal(extra.length, 0)
  assert.deepEqual(parents(merge), [base, proposal], 'unreviewed merge parents')
  assert.deepEqual(names(base, merge), plan)
  assert.deepEqual(names(merge, head), records)
  assert.deepEqual(parents(proposal), [permit.basis])
  git('merge-base', '--is-ancestor', permit.basis, base)
  assert.deepEqual(names(permit.basis, proposal), plan)
  assert.deepEqual(scope.sourceManifest('.', permit.basis), scope.sourceManifest('.', base))
  for (const file of plan) assert.equal(object(merge, file), object(proposal, file))
  for (const file of records) assert.match(object(head, file), /^100644 blob /)
  assert.equal(scope.verifyActivation('.', head).planCommit, proposal)
  return true
}

export function verifyLine(scope, head, mode) {
  const { GITHUB_EVENT_PATH, GITHUB_EVENT_NAME: eventName, V040_BASE: base } = process.env
  const event = JSON.parse(readFileSync(GITHUB_EVENT_PATH, 'utf8'))
  assert.equal(process.env.GITHUB_ACTIONS, 'true')
  assert.equal(process.env.GITHUB_REPOSITORY?.toLowerCase(), scope.repository.toLowerCase())
  assert.equal(git('rev-parse', 'HEAD').trim(), base, 'trusted checkout required')
  if (mode === 'release') {
    assert.equal(process.env.GITHUB_SHA, head)
    if (eventName === 'workflow_dispatch' || (eventName === 'push' && event.ref?.startsWith('refs/tags/'))) {
      scope.verifyActivation('.', base)
      scope.checkCandidate('.', base, head)
      return
    }
    assert.equal(eventName, 'push')
  } else assert.equal(mode, 'check')
  const selected = scope.resolveScope('.', eventName, event)
  assert.equal(selected.line, 'rebuild')
  assert.equal(selected.base, base)
  assert.equal(eventName === 'pull_request' ? event.pull_request.head.sha : event.after, head)
  checkPlan(scope, base, head)
}
