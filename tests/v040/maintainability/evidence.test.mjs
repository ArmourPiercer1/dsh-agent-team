/* v040-scenarios
[
  {
    "group": "maintainability",
    "product": "shared",
    "host": "none",
    "backend": "none",
    "owner": "R6.2",
    "variant": "archive",
    "evidence": ["test:pass"],
    "tests": [
      ["maintainability.evidence.history", "tracked evidence preserves v0.3.6 history and isolates new runtime artifacts", "historical blobs remain available", "append-only changes are prefix-verified", "new evidence and root entries exclude runtime payloads", "small archive samples read back by digest"],
      ["maintainability.evidence.controls", "evidence review rejects rewritten or dropped history and unsafe additions in isolated repositories", "append-only growth passes", "rewritten history fails", "dropped history fails", "new runtime evidence fails", "new root logs and archives fail"]
    ]
  }
]
*/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const TAG = 'v0.3.6'
const EVIDENCE = 'dev/agent-workflow/evidence'
const RUNTIME =
  /(?:^|\/)(?:node_modules|\.cache|homes?|sessions?|tmp)(?:\/|$)|\.(?:log(?:\.\d+)?|pid|sock(?:et)?|sqlite(?:3)?|db(?:-wal|-shm)?|lock|tmp|temp|zip|tgz|tar|gz|bz2|xz|zst|7z|rar)$/i
const ROOT_ARCHIVE = /\.(?:log(?:\.\d+)?|zip|tgz|tar|gz|bz2|xz|zst|7z|rar)$/i
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))

function fail(code) {
  const error = new Error(code)
  error.code = code
  throw error
}

function git(repo, args, binary = false) {
  try {
    const options = {
      maxBuffer: 64 << 20,
      stdio: ['ignore', 'pipe', 'pipe'],
      ...(binary ? {} : { encoding: 'utf8' }),
    }
    const config = [
      '-C',
      repo,
      '-c',
      'core.quotepath=false',
      '-c',
      'user.name=v040',
      '-c',
      'user.email=v040@example.invalid',
      '-c',
      'commit.gpgsign=false',
      '-c',
      'core.hooksPath=',
    ]
    return execFileSync('git', [...config, ...args], options)
  } catch {
    fail('GIT_READ_FAILED')
  }
}
function text(repo, ...args) {
  return git(repo, args).trim()
}

function parseTree(output) {
  const rows = new Map()
  for (const record of output.split('\0').filter(Boolean)) {
    const tab = record.indexOf('\t')
    if (tab < 1) fail('INVALID_TREE_ENTRY')
    const [mode, type, oid, size] = record.slice(0, tab).trim().split(/\s+/)
    const path = record.slice(tab + 1)
    rows.set(path, { mode, type, oid, size: size === '-' ? null : Number(size), path })
  }
  return rows
}
function tree(repo, ref, recursive, ...paths) {
  const args = recursive
    ? ['ls-tree', '-r', '--long', '-z', ref, '--', ...paths]
    : ['ls-tree', '--long', '-z', ref]
  return parseTree(git(repo, args))
}
function blob(repo, oid) {
  const bytes = git(repo, ['cat-file', 'blob', oid], true)
  if (!Buffer.isBuffer(bytes)) fail('INVALID_BLOB')
  return bytes
}
function sha256(bytes) {
  return createHash('sha256').update(bytes).digest()
}
function objectId(bytes, format) {
  if (format !== 'sha1' && format !== 'sha256') fail('UNSUPPORTED_OBJECT_FORMAT')
  return createHash(format)
    .update('blob ' + bytes.length + '\0')
    .update(bytes)
    .digest('hex')
}

export function reviewEvidence(repo, head = 'HEAD') {
  const oldRef = text(repo, 'rev-parse', '--verify', TAG + '^{commit}')
  const newRef = text(repo, 'rev-parse', '--verify', head + '^{commit}')
  const format = text(repo, 'rev-parse', '--show-object-format')
  const oldEvidence = tree(repo, oldRef, true, EVIDENCE)
  const newEvidence = tree(repo, newRef, true, EVIDENCE)
  if (!oldEvidence.size) fail('HISTORICAL_EVIDENCE_MISSING')
  let unchanged = 0
  let appended = 0
  for (const [path, before] of oldEvidence) {
    const after = newEvidence.get(path)
    if (!after) fail('HISTORY_DROPPED')
    if (after.type !== 'blob' || after.mode !== before.mode) fail('HISTORY_REWRITTEN')
    if (after.oid === before.oid) {
      unchanged++
      continue
    }
    const prior = blob(repo, before.oid)
    const next = blob(repo, after.oid)
    if (next.length <= prior.length || !next.subarray(0, prior.length).equals(prior))
      fail('HISTORY_REWRITTEN')
    appended++
  }
  const added = [...newEvidence.values()].filter(entry => !oldEvidence.has(entry.path))
  if (added.some(entry => RUNTIME.test(entry.path))) fail('NEW_EVIDENCE_RUNTIME')
  const oldRoot = tree(repo, oldRef, false)
  const newRoot = tree(repo, newRef, false)
  const addedRoot = [...newRoot.values()].filter(entry => !oldRoot.has(entry.path))
  if (addedRoot.some(entry => entry.type === 'blob' && ROOT_ARCHIVE.test(entry.path)))
    fail('ROOT_ARTIFACT_ADDED')
  const readable = [...oldEvidence.values()]
    .filter(entry => /^100[0-7]{3}$/.test(entry.mode) && entry.size > 0 && entry.size <= 8192)
    .sort((left, right) => left.size - right.size || (left.path < right.path ? -1 : 1))
  const samples = [
    ...new Set([0.25, 0.5, 0.75].map(q => readable[Math.floor(q * readable.length)]).filter(Boolean)),
  ]
  if (!samples.length) fail('NO_ARCHIVE_SAMPLE')
  const fingerprint = createHash('sha256').update('v040-evidence-readback-v1\n')
  for (const [index, sample] of samples.entries()) {
    const bytes = blob(repo, sample.oid)
    if (bytes.length !== sample.size || objectId(bytes, format) !== sample.oid)
      fail('ARCHIVE_READBACK_MISMATCH')
    fingerprint.update(`${index}\0${sample.size}\0`).update(sha256(bytes))
  }
  return Object.freeze({
    historical: oldEvidence.size,
    unchanged,
    appendOnly: appended,
    addedEvidence: added.length,
    addedRoot: addedRoot.length,
    readback: {
      samples: samples.length,
      verified: samples.length,
      fingerprint: 'sha256:' + fingerprint.digest('hex'),
    },
  })
}

test('tracked evidence preserves v0.3.6 history and isolates new runtime artifacts', t => {
  const report = reviewEvidence(ROOT)
  assert.equal(report.readback.samples, report.readback.verified)
  t.diagnostic('evidence-review ' + JSON.stringify(report))
})

test('evidence review rejects rewritten or dropped history and unsafe additions in isolated repositories', async () => {
  const work = await mkdtemp(join(tmpdir(), 'v040-evidence-'))
  const repo = join(work, 'repo')
  try {
    await mkdir(join(repo, EVIDENCE, 'old'), { recursive: true })
    const history = join(repo, EVIDENCE, 'old', 'history.txt')
    await writeFile(history, 'line one\n')
    await writeFile(join(repo, 'kept.log'), 'legacy\n')
    git(repo, ['init', '-q'])
    git(repo, ['add', '-A'])
    git(repo, ['commit', '-qm', 'base'])
    git(repo, ['tag', TAG])
    assert.deepEqual([reviewEvidence(repo).historical, reviewEvidence(repo).unchanged], [1, 1])
    async function branch(name, mutate) {
      git(repo, ['checkout', '-q', '-b', name, TAG])
      await mutate()
      git(repo, ['add', '-A'])
      git(repo, ['commit', '-qm', name])
    }
    await branch('append', async () => {
      await appendFile(history, 'line two\n')
      await mkdir(join(repo, EVIDENCE, 'new'), { recursive: true })
      await writeFile(join(repo, EVIDENCE, 'new', 'report.json'), '{}\n')
      await writeFile(join(repo, 'notice.md'), 'note\n')
    })
    const accepted = reviewEvidence(repo, 'append')
    assert.deepEqual([accepted.appendOnly, accepted.addedEvidence, accepted.addedRoot], [1, 1, 1])
    await branch('rewrite', () => writeFile(history, 'rewritten\n'))
    assert.throws(
      () => reviewEvidence(repo, 'rewrite'),
      error => error?.code === 'HISTORY_REWRITTEN',
    )
    await branch('drop', () => rm(history))
    assert.throws(
      () => reviewEvidence(repo, 'drop'),
      error => error?.code === 'HISTORY_DROPPED',
    )
    await branch('runtime', async () => {
      await mkdir(join(repo, EVIDENCE, 'new'), { recursive: true })
      await writeFile(join(repo, EVIDENCE, 'new', 'state.sqlite'), 'fixture')
    })
    assert.throws(
      () => reviewEvidence(repo, 'runtime'),
      error => error?.code === 'NEW_EVIDENCE_RUNTIME',
    )
    await branch('log', () => writeFile(join(repo, 'debug.log'), 'fixture\n'))
    assert.throws(
      () => reviewEvidence(repo, 'log'),
      error => error?.code === 'ROOT_ARTIFACT_ADDED',
    )
    await branch('archive', () => writeFile(join(repo, 'release.tgz'), 'fixture'))
    assert.throws(
      () => reviewEvidence(repo, 'archive'),
      error => error?.code === 'ROOT_ARTIFACT_ADDED',
    )
  } finally {
    await rm(work, { recursive: true, force: true })
  }
})
