import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, posix, relative, resolve, sep } from 'node:path'

export const RELEASE_JUDGMENT_SCHEMA = 'v040-release-judgment.v1'

const COMMIT = /^[a-f0-9]{40}$/
const SHA256 = /^[a-f0-9]{64}$/
const CHALLENGE = /^[\x21-\x7e]{16,512}$/
const CONTROL = /[\u0000-\u001f\u007f]/

const sha256 = value => createHash('sha256').update(value).digest('hex')

function fields(value, expected, label) {
  assert(
    value !== null && typeof value === 'object' && !Array.isArray(value),
    `${label} must be an object`,
  )
  const prototype = Object.getPrototypeOf(value)
  assert(
    prototype === Object.prototype || prototype === null,
    `${label} must be a plain object`,
  )
  const keys = Reflect.ownKeys(value)
  assert(keys.every(key => typeof key === 'string'), `${label} must not contain symbol fields`)
  assert.deepEqual(
    keys.slice().sort(),
    [...expected].sort(),
    `${label} must contain exactly: ${expected.join(', ')}`,
  )
}

function text(value, label, maximum = 2000) {
  assert.equal(typeof value, 'string', `${label} must be a string`)
  assert(value.length > 0 && value.length <= maximum, `${label} length is out of range`)
  assert.equal(value, value.trim(), `${label} must not have outer whitespace`)
  assert(!CONTROL.test(value), `${label} contains a control character`)
  return value
}

function commit(value, label) {
  assert.equal(typeof value, 'string', `${label} must be a string`)
  assert.match(value, COMMIT, `${label} must be a full lowercase commit`)
  return value
}

function digest(value, label) {
  assert.equal(typeof value, 'string', `${label} must be a string`)
  assert.match(value, SHA256, `${label} must be a lowercase SHA-256 digest`)
  return value
}

function challenge(value, label) {
  assert.equal(typeof value, 'string', `${label} must be a string`)
  assert.match(value, CHALLENGE, `${label} must be a 16-512 character visible nonce`)
  return value
}

function buildDigests(value, label) {
  fields(value, ['team', 'guard'], label)
  const team = digest(value.team, `${label}.team`)
  const guard = digest(value.guard, `${label}.guard`)
  assert.notEqual(team, guard, `${label} must identify two distinct clean builds`)
  return { team, guard }
}

function authors(value, label) {
  assert(
    Array.isArray(value) && value.length >= 1 && value.length <= 64,
    `${label} must contain 1-64 identities`,
  )
  const identities = value.map((item, index) => text(item, `${label}[${index}]`, 256))
  assert.equal(new Set(identities).size, identities.length, `${label} contains duplicates`)
  return identities
}

function commands(value, label) {
  assert(
    Array.isArray(value) && value.length >= 1 && value.length <= 64,
    `${label} must contain 1-64 commands`,
  )
  const result = value.map((item, index) => text(item, `${label}[${index}]`))
  assert.equal(new Set(result).size, result.length, `${label} contains duplicates`)
  return result
}

function evidencePath(value, label) {
  text(value, label, 512)
  assert(!value.includes('\\'), `${label} must use forward slashes`)
  assert(!isAbsolute(value) && !/^[A-Za-z]:/.test(value), `${label} must be relative`)
  assert.equal(posix.normalize(value), value, `${label} must be normalized`)
  assert(
    value !== '.' && value !== '..' && !value.startsWith('../'),
    `${label} must stay inside the evidence root`,
  )
  return value
}

function evidenceShape(value) {
  fields(value, ['digest', 'files'], 'judgment evidence')
  const manifest = digest(value.digest, 'judgment evidence.digest')
  assert(
    Array.isArray(value.files) && value.files.length >= 1 && value.files.length <= 64,
    'judgment evidence.files must contain 1-64 files',
  )
  const files = value.files.map((entry, index) => {
    const label = `judgment evidence.files[${index}]`
    fields(entry, ['path', 'digest'], label)
    return {
      path: evidencePath(entry.path, `${label}.path`),
      digest: digest(entry.digest, `${label}.digest`),
    }
  })
  assert.equal(
    new Set(files.map(file => file.path)).size,
    files.length,
    'judgment evidence.files contains duplicate paths',
  )
  return { manifest, files }
}

function expectedFacts(value) {
  fields(value, ['challenge', 'commit', 'digests'], 'expected')
  return {
    challenge: challenge(value.challenge, 'expected.challenge'),
    commit: commit(value.commit, 'expected.commit'),
    digests: buildDigests(value.digests, 'expected.digests'),
  }
}

function verifyEvidence(evidence, evidenceRoot) {
  assert.equal(typeof evidenceRoot, 'string', 'evidence root must be a path')
  assert(evidenceRoot.length > 0 && !CONTROL.test(evidenceRoot), 'evidence root must be a valid path')
  const root = resolve(evidenceRoot)
  assert(existsSync(root) && statSync(root).isDirectory(), 'evidence root must be an existing directory')
  const realRoot = realpathSync(root)
  const verified = []

  for (const file of evidence.files) {
    const full = resolve(root, file.path)
    const local = relative(root, full)
    assert(
      local && local !== '..' && !local.startsWith('..' + sep) && !isAbsolute(local),
      `evidence path escapes root: ${file.path}`,
    )
    assert(existsSync(full), `missing evidence file: ${file.path}`)
    const info = lstatSync(full)
    assert(info.isFile() && !info.isSymbolicLink(), `evidence path must be a regular file: ${file.path}`)
    const real = realpathSync(full)
    const resolved = relative(realRoot, real)
    assert(
      resolved && resolved !== '..' && !resolved.startsWith('..' + sep) && !isAbsolute(resolved),
      `evidence file resolves outside root: ${file.path}`,
    )
    const bytes = readFileSync(real)
    assert(bytes.length > 0, `empty evidence file: ${file.path}`)
    const actual = sha256(bytes)
    assert.equal(actual, file.digest, `evidence digest mismatch: ${file.path}`)
    verified.push({ path: file.path, digest: actual })
  }

  const manifest = verified
    .sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0)
    .map(({ path, digest: fileDigest }) => [path, fileDigest])
  assert.equal(
    evidence.manifest,
    sha256(JSON.stringify(manifest)),
    'evidence manifest digest mismatch',
  )
}

/**
 * Validate a caller-built independent re-verification judgment against the
 * current attempt. Throws on any missing or mismatched fact and returns no
 * credential. The evidence digest is SHA-256 of JSON.stringify(sorted
 * [path, fileSHA256] pairs).
 */
export function verifyReleaseJudgment(statement, expected, evidenceRoot) {
  const actual = expectedFacts(expected)
  fields(statement, [
    'schema', 'challenge', 'commit', 'digests', 'authors', 'verifier',
    'commands', 'evidence', 'verdict',
  ], 'judgment')
  assert.equal(statement.schema, RELEASE_JUDGMENT_SCHEMA, 'judgment schema mismatch')
  assert.equal(statement.verdict, 'pass', 'judgment verdict must be pass')

  const statedChallenge = challenge(statement.challenge, 'judgment.challenge')
  const statedCommit = commit(statement.commit, 'judgment.commit')
  const statedDigests = buildDigests(statement.digests, 'judgment.digests')
  const statedAuthors = authors(statement.authors, 'judgment authors')
  const verifier = text(statement.verifier, 'judgment verifier', 256)
  assert(!statedAuthors.includes(verifier), 'verifier must be independent of every author')
  commands(statement.commands, 'judgment commands')
  const evidence = evidenceShape(statement.evidence)

  assert.equal(statedChallenge, actual.challenge, 'judgment challenge does not match this verification attempt')
  assert.equal(statedCommit, actual.commit, 'judgment commit mismatch')
  assert.deepEqual(statedDigests, actual.digests, 'judgment build digests mismatch')

  verifyEvidence(evidence, evidenceRoot)
}
