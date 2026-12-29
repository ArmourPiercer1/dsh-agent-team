import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { branch, repository } from '../../../scripts/v040/scope.mjs'
import { confirmMainline, findAuthority, priorMaster, pinVerifier } from '../../../scripts/v040/entrypoints.mjs'

import { checkMaintenance, localMainline } from '../../../scripts/v040/maintenance.mjs'

const git = (cwd, ...args) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Mainline verification', '-c', 'user.email=test@example.invalid', ...args],
    { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  ).trim()
const setHead = (cwd, sha) => git(cwd, 'update-ref', '--no-deref', 'HEAD', sha)
const setMaster = (cwd, sha) => git(cwd, 'update-ref', 'refs/remotes/origin/master', sha)
function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'v040-mainline-event-'))
  t.after(() => rmSync(home, { force: true, recursive: true }))
  const trusted = join(home, 'verifier'),
    cwd = join(home, 'subject')
  const head = git(
    '.',
    'log',
    '-1',
    '--no-merges',
    '--format=%H',
    '--',
    'dev/engineering/v040/activation.json',
  )
  assert.match(head, /^[0-9a-f]{40}$/, 'activation history required')
  for (const repo of [trusted, cwd]) git('.', 'clone', '--quiet', '--no-checkout', '--shared', '.', repo)
  const merge = git(
    cwd,
    'commit-tree',
    head + '^{tree}',
    '-p',
    priorMaster,
    '-p',
    head,
    '-m',
    'initial cutover fixture',
  )
  setHead(cwd, merge)
  setHead(trusted, head)
  setMaster(cwd, priorMaster)
  const repo = { full_name: repository }
  const pr = {
    merge_commit_sha: merge,
    base: { repo, ref: 'master', sha: priorMaster },
    head: { repo, ref: branch, sha: head },
  }
  const input = { cwd, trusted, merge, type: 'pull_request', event: { repository: repo, pull_request: pr } }
  const push = {
    ...input,
    type: 'push',
    event: {
      repository: repo,
      before: priorMaster,
      after: merge,
      ref: 'refs/heads/master',
      created: false,
      forced: false,
      deleted: false,
    },
  }
  return { cwd, trusted, head, merge, pr, input, push }
}

test('master cutover checks a separate verifier, live PR identity, remote base and merged result', t => {
  const { input, head, pr, cwd, trusted, merge } = fixture(t)
  const confirm = update =>
    confirmMainline({ ...input, event: { ...input.event, pull_request: { ...pr, ...update } } })
  const accepted = confirm({})
  assert.equal(accepted.baseline, head)
  assert.equal(accepted.merge, merge)
  assert.equal(accepted.authority, head)
  assert.equal(accepted.cutover, true)
  // PR #1091 received the previous merge OID in the synchronize payload.
  const sync = { ...input.event, number: 1091, action: 'synchronize', after: head,
    pull_request: { ...pr, merge_commit_sha: 'a'.repeat(40) } }
  const replay = (changes = {}, ref = 'refs/pull/1091/merge') =>
    confirmMainline({ ...input, ref, event: { ...sync, ...changes } })
  assert.deepEqual(replay(), accepted)
  assert.throws(() => replay({ after: priorMaster }), /wrong synchronized head/)
  assert.throws(() => replay({}, 'refs/pull/1092/merge'), /wrong PR ref/)
  assert.throws(() => replay({ action: 'opened' }), /stale PR merge/)
  assert.throws(() => replay({ pull_request: { ...pr, merge_commit_sha: 'invalid' } }), /full commit required/)
  const env = {}
  pinVerifier(accepted, env)
  assert.equal(env.V040_BASE, head)
  assert.throws(() => pinVerifier(accepted, { V040_BASE: merge }), /conflicting verifier/)
  assert.throws(() => confirm({ head: { ...pr.head, ref: 'master' } }), /wrong cutover/)
  assert.throws(
    () => confirm({ head: { ...pr.head, repo: { full_name: 'fork/project' } } }),
    /unexpected repository/,
  )
  assert.deepEqual(confirm({ merge_commit_sha: null }), accepted)
  assert.throws(() => confirm({ merge_commit_sha: null, head: { ...pr.head, sha: priorMaster } }), /wrong verifier/)
  assert.throws(() => confirm({ merge_commit_sha: undefined }), /stale PR merge/)
  assert.throws(() => confirm({ merge_commit_sha: head }), /stale PR merge/)
  assert.throws(() => confirm({ base: { ...pr.base, ref: 'stable' } }))
  setMaster(cwd, merge)
  assert.throws(() => confirm({}), /master has moved/)
  setMaster(cwd, priorMaster)
  setHead(trusted, priorMaster)
  assert.throws(() => confirm({}), /wrong verifier/)
})

test('master push cannot reuse PR evidence, and the approved second parent remains traceable', t => {
  const { head, cwd, trusted, merge, push } = fixture(t)
  assert.throws(() => confirmMainline(push), /mainline tip/)
  setMaster(cwd, merge)
  const verified = confirmMainline(push)
  assert.equal(verified.pr, false)
  assert.equal(verified.merge, merge)
  assert.equal(findAuthority(cwd, merge), head)
  for (const change of [
    { ref: 'refs/heads/stable' },
    { forced: true },
    { deleted: true },
    { created: true },
    { after: head },
  ]) {
    assert.throws(() => confirmMainline({ ...push, event: { ...push.event, ...change } }))
  }
  const next = git(cwd, 'commit-tree', merge + '^{tree}', '-p', merge, '-m', 'following task')
  const updated = git(cwd, 'commit-tree', next + '^{tree}', '-p', merge, '-p', next, '-m', 'next merge')
  setHead(cwd, updated)
  setMaster(cwd, updated)
  const later = { ...push, merge: updated, event: { ...push.event, before: merge, after: updated } }
  assert.throws(() => confirmMainline(later), /wrong verifier/)
  git(trusted, 'fetch', '--no-tags', cwd, merge)
  setHead(trusted, merge)
  const result = confirmMainline(later)
  assert.equal(result.cutover, false)
  assert.equal(result.authority, head)
  assert.equal(result.baseline, merge)
})

// The clones are bare working directories with no user files checked out.
function commitFile(cwd, parent, path, text) {
  git(cwd, 'read-tree', parent)
  mkdirSync(dirname(join(cwd, path)), { recursive: true })
  writeFileSync(join(cwd, path), text)
  const blob = git(cwd, 'hash-object', '-w', path)
  git(cwd, 'update-index', '--add', '--cacheinfo', '100644,' + blob + ',' + path)
  const tree = git(cwd, 'write-tree')
  return git(cwd, 'commit-tree', tree, '-p', parent, '-m', 'isolated change')
}

test('normal local development uses the merged baseline without reopening the rebuild', t => {
  const { cwd, head: authority, merge } = fixture(t)
  const original = process.cwd()
  try {
    process.chdir(cwd)
    assert.equal(localMainline('changed'), null)
    setMaster(cwd, merge)
    assert.deepEqual(localMainline('candidate'), { baseline: authority, cutover: true })
    const file = 'packages/client/src/ui/Board.tsx'
    const head = commitFile(cwd, merge, file, 'export {}\n')
    setHead(cwd, head)
    assert.deepEqual(localMainline('changed'), { baseline: merge, maintenance: true, authority })
    assert.throws(() => localMainline('candidate'), /master tip/)
    const check = files => checkMaintenance({ files, base: merge, head, dirty: [] })
    check([file, 'tests/v040/team/more.test.mjs', 'dev/engineering/v040/required-identity.json'])
    for (const path of [
      'dev/engineering/v040/deliveries/R5.4.json',
      'dev/engineering/v040/integration/R5.4.json',
      'dev/engineering/v040/activation.json',
      'dev/engineering/v040/plan-review.md',
      'dev/engineering/v040/targets/mainline-review.json',
    ]) assert.throws(() => check([file, path]), /immutable release evidence/)
    for (const path of ['scripts/v040/check.mjs', 'tests/v040/support/home.mjs',
      '.github/workflows/pr-gate.yml', 'scripts/pr-settlement-gate.mjs']) {
      assert.throws(() => check([path]), /missing prior verifier approval/)
      assert.throws(() => check([file, path]), /must be isolated/)
    }
  } finally {
    process.chdir(original)
  }
})

test('a verifier change needs an independent approval on the preceding master revision', t => {
  const { cwd, merge: basis } = fixture(t)
  const grant = 'dev/engineering/mainline-handoff.json'
  const file = 'scripts/v040/check.mjs'
  const code = 'export const example = true\n'
  const proposal = commitFile(cwd, basis, file, code)
  const reviewed = {
    basis, proposal, reviewer: 'opencode-go/deepseek-v4.1-flash',
    review: 'Reviewed ' + proposal + '\nVerdict: APPROVE',
  }
  const base = commitFile(cwd, basis, grant, JSON.stringify(reviewed))
  const head = commitFile(cwd, base, file, code)
  const original = process.cwd()
  try {
    process.chdir(cwd)
    const check = (base, head, files) => checkMaintenance({ base, head, files, dirty: [] })
    check(basis, base, [grant])
    check(base, head, [file])
    assert.throws(() => check(basis, head, [grant, file]), /must be separate/)
    const stale = commitFile(cwd, head, file, 'unreviewed')
    assert.throws(() => check(base, stale, [file]), /unreviewed verifier content/)
    assert.throws(() => check(head, stale, [file]), /missing prior verifier approval/)
    const bad = commitFile(cwd, basis, grant, JSON.stringify({ ...reviewed, review: 'unrelated approval' }))
    assert.throws(() => check(basis, bad, [grant]), /unapproved verifier proposal/)
  } finally {
    process.chdir(original)
  }
})
