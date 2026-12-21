import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { verifyMainlineReview } from './mainline-review.mjs'

const WORKFLOWS = [
  '.github/workflows/pr-gate.yml',
  '.github/workflows/ci-required.yml',
  '.github/workflows/candidate-verify.yml',
]
const RECEIPT = 'dev/engineering/v040/deliveries/shared-mainline-workflows.json'
const LOG = 'dev/agent-workflow/SESSION_ROUTER_LOG.md'
const APPROVAL = 'dev/engineering/v040/targets/mainline-review.json'
const PRODUCT = 'src/mainline.mjs'
const REVIEWER = 'opencode-go/deepseek-v4.1-flash'
const PROPOSAL = '0123456789abcdef0123456789abcdef01234567'
const INITIAL_LOG = '# Session router log\n\n- baseline entry\n'
const APPENDED_LOG = '- mainline workflow delivery\n'
const RECEIPT_BODY = '{"node":"shared-mainline-workflows","verdict":"pass"}\n'

const OLD_FILES = {
  [WORKFLOWS[0]]: 'name: PR gate\non: pull_request\njobs: {}\n',
  [WORKFLOWS[1]]: 'name: Required CI\non: pull_request\njobs: {}\n',
  [WORKFLOWS[2]]: 'name: Candidate archive\non: pull_request\njobs: {}\n',
}
const NEW_FILES = {
  [WORKFLOWS[0]]: 'name: PR gate\non: pull_request\npermissions:\n  contents: read\njobs: {}\n',
  [WORKFLOWS[1]]: 'name: Required CI\non: pull_request\npermissions:\n  contents: read\njobs: {}\n',
  [WORKFLOWS[2]]: 'name: Candidate archive\non: pull_request\npermissions:\n  contents: read\njobs: {}\n',
}

function git(root, args, input) {
  const options = {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 16 << 20,
    stdio: input === undefined ? ['ignore', 'pipe', 'pipe'] : ['pipe', 'pipe', 'pipe'],
  }
  if (input !== undefined) options.input = input
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], options)
}

function write(root, path, contents) {
  const file = join(root, path)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, contents, 'utf8')
}

function commit(root, message, beforeCommit) {
  git(root, ['add', '-A'])
  if (beforeCommit) beforeCommit(root)
  git(root, ['commit', '--quiet', '--no-verify', '-m', message])
  return git(root, ['rev-parse', 'HEAD']).trim()
}

function setup(t, customize) {
  const root = mkdtempSync(join(tmpdir(), 'dsh-mainline-review-'))
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }))
  git(root, ['init', '--quiet'])
  git(root, ['config', 'user.name', 'Mainline Review Selfcheck'])
  git(root, ['config', 'user.email', 'selfcheck@example.invalid'])
  git(root, ['config', 'core.autocrlf', 'false'])
  git(root, ['config', 'commit.gpgsign', 'false'])

  for (const path of WORKFLOWS) write(root, path, OLD_FILES[path])
  write(root, PRODUCT, "export const marker = 'baseline'\n")
  write(root, LOG, INITIAL_LOG)
  commit(root, 'initial baseline')

  const oldOids = Object.fromEntries(WORKFLOWS.map(path => [
    path,
    git(root, ['rev-parse', `HEAD:${path}`]).trim(),
  ]))
  const newOids = Object.fromEntries(WORKFLOWS.map(path => [
    path,
    git(root, ['hash-object', '--stdin'], NEW_FILES[path]).trim(),
  ]))
  const permit = {
    reviewer: REVIEWER,
    proposal: PROPOSAL,
    review: `Reviewed ${PROPOSAL}\nVerdict: APPROVE\n`,
    files: Object.fromEntries(WORKFLOWS.map(path => [path, [oldOids[path], newOids[path]]])),
  }
  if (customize) customize(permit)
  write(root, APPROVAL, JSON.stringify(permit, null, 2) + '\n')
  const base = commit(root, 'independent mainline workflow approval')
  return { root, base, permit }
}

function applyApprovedDelivery(repo) {
  for (const path of WORKFLOWS) write(repo.root, path, NEW_FILES[path])
  write(repo.root, RECEIPT, RECEIPT_BODY)
  appendFileSync(join(repo.root, LOG), APPENDED_LOG, 'utf8')
}

test('returns false when neither workflow changes', t => {
  const repo = setup(t)
  assert.equal(verifyMainlineReview(repo.base, repo.base, repo.root), false)

  write(repo.root, PRODUCT, "export const marker = 'ordinary'\n")
  const head = commit(repo.root, 'ordinary product change')
  assert.equal(verifyMainlineReview(repo.base, head, repo.root), false)
})

test('accepts all approved workflows with a delivery receipt and appended log', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  const head = commit(repo.root, 'approved mainline workflow delivery')
  assert.equal(verifyMainlineReview(repo.base, head, repo.root), true)
})

for (const omitted of WORKFLOWS) {
  test('rejects incomplete workflow delivery missing ' + omitted, t => {
    const repo = setup(t)
    for (const path of WORKFLOWS) {
      if (path !== omitted) write(repo.root, path, NEW_FILES[path])
    }
    write(repo.root, RECEIPT, RECEIPT_BODY)
    appendFileSync(join(repo.root, LOG), APPENDED_LOG, 'utf8')
    const head = commit(repo.root, 'incomplete workflow set')
    assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /all approved workflows/)
  })
}

test('rejects workflow blobs outside the approved set', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  write(repo.root, WORKFLOWS[0], NEW_FILES[WORKFLOWS[0]] + 'env:\n  UNREVIEWED: "1"\n')
  const head = commit(repo.root, 'unreviewed workflow content')
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /approved digest mismatch/)
})

test('rejects a candidate that rewrites the baseline approval', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  const unreviewed = NEW_FILES[WORKFLOWS[0]] + 'env:\n  SELF_APPROVED: "1"\n'
  write(repo.root, WORKFLOWS[0], unreviewed)
  const forged = JSON.parse(JSON.stringify(repo.permit))
  forged.files[WORKFLOWS[0]][1] = git(repo.root, ['hash-object', '--stdin'], unreviewed).trim()
  write(repo.root, APPROVAL, JSON.stringify(forged, null, 2) + '\n')
  const head = commit(repo.root, 'candidate rewrites approval')
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /unexpected change/)
})

test('requires the named reviewer and matching review digest', t => {
  const wrongReviewer = setup(t, permit => { permit.reviewer = 'candidate' })
  applyApprovedDelivery(wrongReviewer)
  const reviewerHead = commit(wrongReviewer.root, 'forged reviewer')
  assert.throws(() => verifyMainlineReview(wrongReviewer.base, reviewerHead, wrongReviewer.root),
    /unapproved mainline reviewer/)

  const wrongDigest = setup(t, permit => {
    permit.review = `Reviewed ${'f'.repeat(40)}\nVerdict: APPROVE\n`
  })
  applyApprovedDelivery(wrongDigest)
  const digestHead = commit(wrongDigest.root, 'forged review digest')
  assert.throws(() => verifyMainlineReview(wrongDigest.base, digestHead, wrongDigest.root),
    /reviewed digest does not match proposal/)
})

test('rejects product code changes alongside approved workflows', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  write(repo.root, PRODUCT, "export const marker = 'changed'\n")
  const head = commit(repo.root, 'mixed product and workflow change')
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /unexpected change/)
})

test('rejects rewriting existing session router log content', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  write(repo.root, LOG, INITIAL_LOG.replace('baseline entry', 'rewritten entry') + APPENDED_LOG)
  const head = commit(repo.root, 'rewritten router log')
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /append-only/)
})

test('rejects executable mode changes on approved workflows', t => {
  const repo = setup(t)
  applyApprovedDelivery(repo)
  const head = commit(repo.root, 'executable workflow', root => {
    git(root, ['update-index', '--chmod=+x', '--', WORKFLOWS[0]])
  })
  assert.match(git(repo.root, ['ls-tree', head, '--', WORKFLOWS[0]]), /^100755 blob [0-9a-f]{40}\t/)
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root), /regular file mode/)
})

test('mainline handoff refuses unstaged workflow edits and mixed local changes', t => {
  const repo = setup(t)
  assert.throws(() => verifyMainlineReview(repo.base, repo.base, repo.root, [WORKFLOWS[0]]), /clean checkout/)
  applyApprovedDelivery(repo)
  const head = commit(repo.root, 'approved workflow set')
  assert.throws(() => verifyMainlineReview(repo.base, head, repo.root, [PRODUCT]), /clean checkout/)
})
