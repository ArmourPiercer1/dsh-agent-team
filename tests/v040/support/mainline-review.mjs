import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'

const OID = /^[0-9a-f]{40}$/
const WORKFLOWS = [
  '.github/workflows/pr-gate.yml',
  '.github/workflows/ci-required.yml',
  '.github/workflows/candidate-verify.yml',
]
const RECEIPT = 'dev/engineering/v040/deliveries/shared-mainline-workflows.json'
const LOG = 'dev/agent-workflow/SESSION_ROUTER_LOG.md'
const APPROVAL = 'dev/engineering/v040/targets/mainline-review.json'
const REVIEWER = 'opencode-go/deepseek-v4.1-flash'
const ALLOWED = new Set([...WORKFLOWS, RECEIPT, LOG])
const MAX_BUFFER = 64 << 20

function git(cwd, args, raw = false) {
  const options = { cwd, stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: MAX_BUFFER }
  if (!raw) options.encoding = 'utf8'
  return execFileSync('git', ['-c', 'core.quotepath=false', ...args], options)
}

function entryAt(cwd, revision, path) {
  const rows = git(cwd, ['ls-tree', '-z', revision, '--', path]).split('\0').filter(Boolean)
  if (!rows.length) return null
  assert.equal(rows.length, 1, `ambiguous tree entry for ${path} at ${revision}`)
  const match = /^([0-7]{6}) (blob|tree|commit) ([0-9a-f]{40})\t(.*)$/.exec(rows[0])
  assert(match, `invalid tree entry for ${path} at ${revision}`)
  assert.equal(match[4], path, `unexpected tree entry for ${path} at ${revision}`)
  return { mode: match[1], type: match[2], oid: match[3] }
}

function regularEntry(cwd, revision, path) {
  const entry = entryAt(cwd, revision, path)
  assert(entry, `${path} is missing at ${revision}`)
  assert.equal(entry.type, 'blob', `${path} must be a blob at ${revision}`)
  assert.equal(entry.mode, '100644', `${path} must have regular file mode at ${revision}`)
  return entry
}

function readRegular(cwd, revision, path) {
  const entry = regularEntry(cwd, revision, path)
  return git(cwd, ['cat-file', 'blob', entry.oid], true)
}

function changedPaths(cwd, base, head) {
  return git(cwd, ['diff', '--no-ext-diff', '--no-renames', '--name-only', '-z', base, head, '--'])
    .split('\0').filter(Boolean)
}

function readApproval(cwd, base) {
  const raw = readRegular(cwd, base, APPROVAL).toString('utf8')
  let permit
  try {
    permit = JSON.parse(raw)
  } catch (error) {
    throw new Error(`invalid mainline review approval at ${base}`, { cause: error })
  }
  assert(permit !== null && typeof permit === 'object' && !Array.isArray(permit),
    'mainline review approval must be a JSON object')
  assert.equal(permit.reviewer, REVIEWER, 'unapproved mainline reviewer')
  assert.equal(typeof permit.proposal, 'string', 'approval proposal must be a string')
  assert.match(permit.proposal, OID, 'approval proposal must be a full lowercase SHA-1')
  assert.equal(typeof permit.review, 'string', 'approval review must be a string')

  const lines = permit.review.split(/\r?\n/)
  const reviewed = /^Reviewed ([0-9a-f]{40})$/.exec(lines[0] ?? '')
  assert(reviewed, 'review must begin with Reviewed <sha>')
  assert.equal(lines[1], 'Verdict: APPROVE', 'review must begin with an approval verdict')
  assert.equal(reviewed[1], permit.proposal, 'reviewed digest does not match proposal')

  assert(permit.files !== null && typeof permit.files === 'object' && !Array.isArray(permit.files),
    'approval must contain exact workflow digests')
  assert.deepEqual(Object.keys(permit.files).sort(), [...WORKFLOWS].sort(),
    'approval must name exactly the three mainline workflows')
  for (const path of WORKFLOWS) {
    const pair = permit.files[path]
    assert(Array.isArray(pair) && pair.length === 2, `approval must contain old and new digests for ${path}`)
    for (const oid of pair) {
      assert.equal(typeof oid, 'string', `approved digest for ${path} must be a string`)
      assert.match(oid, OID, `approved digest for ${path} must be a full lowercase SHA-1`)
    }
    assert.notStrictEqual(pair[0], pair[1], `approved blobs for ${path} must differ`)
  }
  return permit
}

export function verifyMainlineReview(base, head, cwd = process.cwd(), dirty = []) {
  assert(!WORKFLOWS.some(path => dirty.includes(path)), 'workflow verification requires a clean checkout')
  for (const [name, value] of [['base', base], ['head', head]]) {
    assert.equal(typeof value, 'string', `${name} commit must be a string`)
    assert.match(value, OID, `${name} commit must be a full lowercase SHA-1`)
  }

  const changed = new Set(changedPaths(cwd, base, head))
  if (!WORKFLOWS.some(path => changed.has(path))) return false
  assert.deepEqual(dirty, [], 'workflow verification requires a clean checkout')

  for (const path of changed) {
    assert(ALLOWED.has(path), `unexpected change alongside workflows: ${path}`)
  }
  for (const path of WORKFLOWS) {
    assert(changed.has(path), 'all approved workflows must change together')
  }

  const permit = readApproval(cwd, base)
  for (const path of WORKFLOWS) {
    const before = regularEntry(cwd, base, path)
    const after = regularEntry(cwd, head, path)
    assert.deepEqual([before.oid, after.oid], permit.files[path],
      `approved digest mismatch for ${path}`)
  }

  if (changed.has(RECEIPT)) {
    const previous = entryAt(cwd, base, RECEIPT)
    if (previous) {
      assert.equal(previous.type, 'blob', 'delivery receipt must remain a blob')
      assert.equal(previous.mode, '100644', 'delivery receipt must remain a regular file')
    }
    regularEntry(cwd, head, RECEIPT)
  }

  if (changed.has(LOG)) {
    const before = readRegular(cwd, base, LOG)
    const after = readRegular(cwd, head, LOG)
    assert(after.length > before.length && after.subarray(0, before.length).equals(before),
      'session router log must be append-only')
  }

  return true
}
