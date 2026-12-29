import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  RELEASE_JUDGMENT_SCHEMA,
  verifyReleaseJudgment,
} from '../../../scripts/v040/release-judgment.mjs'

const roots = []
let sequence = 0
const sha256 = value => createHash('sha256').update(value).digest('hex')
const byPath = (left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0
const evidenceManifest = files => sha256(JSON.stringify(
  [...files].sort(byPath).map(({ path, digest }) => [path, digest]),
))

after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

function fixture() {
  sequence += 1
  const root = mkdtempSync(join(tmpdir(), 'v040-release-judgment-'))
  roots.push(root)

  const challenge = `attempt-${sequence}-${'9'.repeat(24)}`
  const commit = '0123456789abcdef0123456789abcdef01234567'
  const team = '1'.repeat(64)
  const guard = '2'.repeat(64)
  const raw = [
    ['logs/rebuild-team.log', `challenge=${challenge}\ncommit=${commit}\nteam=${team}\n`],
    ['logs/rebuild-guard.log', `challenge=${challenge}\ncommit=${commit}\nguard=${guard}\n`],
    ['logs/install.log', 'team and guard installed from clean unpacked archives\n'],
  ]

  for (const [path, content] of raw) {
    const file = join(root, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, content)
  }

  const files = raw.map(([path, content]) => ({ path, digest: sha256(content) })).sort(byPath)
  const statement = {
    schema: RELEASE_JUDGMENT_SCHEMA,
    challenge,
    commit,
    digests: { team, guard },
    authors: ['author:alpha', 'author:beta'],
    verifier: 'verifier:independent',
    commands: [
      'pnpm install --frozen-lockfile --ignore-scripts',
      'pnpm build',
      'node --test tests/v040/packaging/install.test.mjs',
    ],
    evidence: {
      digest: evidenceManifest(files),
      files,
    },
    verdict: 'pass',
  }

  return {
    root,
    statement,
    expected: { challenge, commit, digests: { team, guard } },
  }
}

test('accepts a complete judgment for the current challenge and clean-build digests', () => {
  const sample = fixture()
  assert.equal(verifyReleaseJudgment(sample.statement, sample.expected, sample.root), undefined)
})

test('rejects a previously issued judgment when the current challenge changes', () => {
  const sample = fixture()
  const expected = { ...sample.expected, challenge: `attempt-next-${'8'.repeat(24)}` }
  assert.throws(
    () => verifyReleaseJudgment(sample.statement, expected, sample.root),
    /challenge/,
  )
})

test('binds the full commit and both product digests without permitting swaps or omissions', () => {
  const sample = fixture()

  assert.throws(
    () => verifyReleaseJudgment(sample.statement, { ...sample.expected, commit: 'f'.repeat(40) }, sample.root),
    /commit/,
  )

  const wrongCommit = structuredClone(sample.statement)
  wrongCommit.commit = 'f'.repeat(40)
  assert.throws(
    () => verifyReleaseJudgment(wrongCommit, sample.expected, sample.root),
    /commit/,
  )

  const shortCommit = structuredClone(sample.statement)
  shortCommit.commit = sample.statement.commit.slice(0, 39)
  assert.throws(
    () => verifyReleaseJudgment(shortCommit, sample.expected, sample.root),
    /commit/,
  )

  const swapped = structuredClone(sample.statement)
  swapped.digests = { team: swapped.digests.guard, guard: swapped.digests.team }
  assert.throws(
    () => verifyReleaseJudgment(swapped, sample.expected, sample.root),
    /digests/,
  )

  const missing = structuredClone(sample.statement)
  delete missing.digests.guard
  assert.throws(
    () => verifyReleaseJudgment(missing, sample.expected, sample.root),
    /digests/,
  )
})

test('requires a named verifier independent of every author', () => {
  const sample = fixture()

  const selfVerified = structuredClone(sample.statement)
  selfVerified.verifier = selfVerified.authors[1]
  assert.throws(
    () => verifyReleaseJudgment(selfVerified, sample.expected, sample.root),
    /independent/,
  )

  const anonymous = structuredClone(sample.statement)
  anonymous.verifier = '  '
  assert.throws(
    () => verifyReleaseJudgment(anonymous, sample.expected, sample.root),
    /whitespace/,
  )

  const noAuthors = structuredClone(sample.statement)
  noAuthors.authors = []
  assert.throws(
    () => verifyReleaseJudgment(noAuthors, sample.expected, sample.root),
    /authors/,
  )
})

test('requires repro commands and non-duplicated raw evidence descriptors', () => {
  const sample = fixture()

  const noCommands = structuredClone(sample.statement)
  noCommands.commands = []
  assert.throws(
    () => verifyReleaseJudgment(noCommands, sample.expected, sample.root),
    /commands/,
  )

  const noFiles = structuredClone(sample.statement)
  noFiles.evidence.files = []
  assert.throws(
    () => verifyReleaseJudgment(noFiles, sample.expected, sample.root),
    /files/,
  )

  const duplicate = structuredClone(sample.statement)
  duplicate.evidence.files.push({ ...duplicate.evidence.files[0] })
  assert.throws(
    () => verifyReleaseJudgment(duplicate, sample.expected, sample.root),
    /duplicate/,
  )

  const failed = structuredClone(sample.statement)
  failed.verdict = 'fail'
  assert.throws(
    () => verifyReleaseJudgment(failed, sample.expected, sample.root),
    /verdict/,
  )
})

test('rejects altered, missing, unlisted, or escaping raw evidence', () => {
  const tampered = fixture()
  writeFileSync(join(tampered.root, 'logs/rebuild-team.log'), 'changed\n')
  assert.throws(
    () => verifyReleaseJudgment(tampered.statement, tampered.expected, tampered.root),
    /evidence digest mismatch/,
  )

  const wrongManifest = fixture()
  const badDigest = structuredClone(wrongManifest.statement)
  badDigest.evidence.digest = '0'.repeat(64)
  assert.throws(
    () => verifyReleaseJudgment(badDigest, wrongManifest.expected, wrongManifest.root),
    /manifest digest mismatch/,
  )

  const missing = fixture()
  const absent = structuredClone(missing.statement)
  absent.evidence.files.push({ path: 'logs/absent.log', digest: sha256('absent') })
  absent.evidence.digest = evidenceManifest(absent.evidence.files)
  assert.throws(
    () => verifyReleaseJudgment(absent, missing.expected, missing.root),
    /missing evidence file/,
  )

  const escape = fixture()
  const outside = structuredClone(escape.statement)
  outside.evidence.files[0].path = '../outside.log'
  outside.evidence.digest = evidenceManifest(outside.evidence.files)
  assert.throws(
    () => verifyReleaseJudgment(outside, escape.expected, escape.root),
    /evidence root/,
  )
})
