import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planDir, activation, report } from './scope.mjs'
import { git } from './trees.mjs'
import { priorMaster, findAuthority, verifyMerge } from './mainline.mjs'

const permission = 'dev/engineering/mainline-handoff.json'
const exactSha = /^[a-f0-9]{40}$/
const verifier = /^((?:scripts\/v040|tests\/v040\/support|\.github\/workflows)\/|scripts\/(?:dispatch-tests|pr-settlement-gate)\.mjs$)/
const changes = (a, b) => git('diff', '--no-renames', '--name-only', '-z', a, b)
  .split('\0').filter(Boolean).sort()

// Only a prior, separate approval on the protected branch can authorize the
// checked-in proposal. No candidate-provided flags, live branches or URLs.
function readHandoff(revision, basis) {
  const receipt = JSON.parse(git('show', revision + ':' + permission))
  assert.equal(receipt.basis, basis, 'stale verifier approval')
  assert.match(receipt.proposal, exactSha, 'missing reviewed proposal')
  assert.equal(receipt.reviewer, 'opencode-go/deepseek-v4.1-flash')
  assert.deepEqual(receipt.review.split(/\r?\n/).slice(0, 2),
    ['Reviewed ' + receipt.proposal, 'Verdict: APPROVE'], 'unapproved verifier proposal')
  return receipt.proposal
}

function checkVerifierChange({ files, base, head, dirty }) {
  if (files.includes(permission)) {
    assert.deepEqual(files, [permission], 'verifier approval must be separate')
    assert.deepEqual(dirty, [], 'commit the approval first')
    readHandoff(head, base)
    return
  }
  if (!files.some(f => verifier.test(f))) return
  assert.deepEqual(dirty, [], 'verifier change must be committed')
  assert(files.every(f => verifier.test(f)), 'verifier change must be isolated')
  const basis = git('rev-parse', base + '^1').trim()
  assert.deepEqual(changes(basis, base), [permission], 'missing prior verifier approval')
  const review = readHandoff(base, basis)
  assert.equal(git('show', '-s', '--format=%P', review).trim(), basis, 'proposal base changed')
  assert.deepEqual(changes(basis, review), [...files].sort(), 'reviewed scope changed')
  assert.deepEqual(changes(review, head), [permission], 'unreviewed verifier content')
}

// Regular development retains the original handoff, but does not reopen
// the rebuild's assignments every time an application module changes.
export function checkMaintenance(refs) {
  checkVerifierChange(refs)
  const log = 'dev/agent-workflow/SESSION_ROUTER_LOG.md'
  const history = [
    planDir, 'dev/engineering/v040/integration/', 'dev/engineering/v040/deliveries/',
    activation, report,
    'dev/engineering/v040/targets/',
  ]
  for (const file of refs.files) {
    if (file === log) {
      const before = git('show', refs.base + ':' + file)
      assert(readFileSync(file, 'utf8').startsWith(before), 'log must be append-only')
    }
    assert(!history.some(p => p.endsWith('/') ? file.startsWith(p) : file === p), 'immutable release evidence ' + file)
  }
}

// The release candidate still uses the cutover verifier. On subsequent
// development branches compare with the actual common base on master.
export function localMainline(request) {
  const tip = git('for-each-ref', '--format=%(objectname)', 'refs/remotes/origin/master').trim()
  if (!tip || tip === priorMaster) return null
  const head = git('rev-parse', 'HEAD').trim()
  const baseline = git('merge-base', tip, head).trim()
  const authority = findAuthority('.', baseline)
  if (request === 'candidate') {
    assert.equal(head, tip, 'check the approved master tip to verify this release')
    verifyMerge({ cwd: '.', base: priorMaster, head: authority, merge: head, cutover: true })
    return { baseline: authority, cutover: true }
  }
  return { baseline, maintenance: true, authority }
}
