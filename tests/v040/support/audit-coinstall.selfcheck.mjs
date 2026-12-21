import test from 'node:test'
import assert from 'node:assert/strict'
import { parseTap, verifyTap, verifyInstall } from './audit-coinstall.mjs'

const guard = '1'.repeat(64)
const team = '2'.repeat(64)
const ZERO = ['fail 0', 'cancelled 0', 'skipped 0', 'todo 0']
const tap = ({
  results = ['ok 1 - coexistence'],
  counts = ['tests 1', 'suites 0', 'pass 1', ...ZERO],
  diagnostics = [`guard SHA-256 ${guard}`, `team SHA-256 ${team}`],
  plan = '1..1',
} = {}) => [
  'TAP version 13', ...results, plan, ...counts.map(line => '# ' + line),
  ...diagnostics.map(line => '# ' + line), '',
].join('\n')

test('a single top-level pass with both exact digests is accepted', () => {
  assert.deepEqual(parseTap(tap()), { guard, team })
  verifyTap(tap(), { guard, team })
})

test('wrong-package digests or labels are rejected', () => {
  const swapped = tap({ diagnostics: [`guard SHA-256 ${team}`, `team SHA-256 ${guard}`] })
  assert.throws(() => verifyTap(swapped, { guard, team }), /digest mismatch/)
  const misnamed = tap({ diagnostics: [`session-guard SHA-256 ${guard}`, `team SHA-256 ${team}`] })
  assert.throws(() => parseTap(misnamed), /package digest/)
})

test('fake-green counts, failed results and skips are rejected', () => {
  const failed = tap({ results: ['not ok 1 - coexistence'] })
  assert.throws(() => parseTap(failed), /plain pass/)
  const skipped = tap({ results: ['ok 1 - coexistence # SKIP'] })
  assert.throws(() => parseTap(skipped), /plain pass/)
  const forged = tap({ counts: ['tests 2', 'suites 0', 'pass 2', ...ZERO] })
  assert.throws(() => parseTap(forged), /incomplete TAP evidence/)
  const extra = tap({ results: ['ok 1 - first', 'ok 2 - second'], counts: ['tests 2', 'suites 0', 'pass 2', ...ZERO] })
  assert.throws(() => parseTap(extra), /top-level TAP result/)
})

test('missing or malformed digest diagnostics are rejected', () => {
  assert.throws(() => parseTap(tap({ diagnostics: [`guard SHA-256 ${guard}`] })), /incomplete TAP evidence/)
  const malformed = tap({ diagnostics: [`guard SHA-256 ${'g'.repeat(64)}`, `team SHA-256 ${team}`] })
  assert.throws(() => parseTap(malformed), /package digest/)
})

test('duplicate results, summaries and digest diagnostics are rejected', () => {
  const duplicateDigest = tap({ diagnostics: [`guard SHA-256 ${guard}`, `guard SHA-256 ${guard}`, `team SHA-256 ${team}`] })
  assert.throws(() => parseTap(duplicateDigest), /duplicate package digest/)
  const duplicateSummary = tap({ counts: ['tests 1', 'suites 0', 'pass 1', 'pass 1', ...ZERO] })
  assert.throws(() => parseTap(duplicateSummary), /duplicate TAP summary/)
  const duplicateResult = tap({ results: ['ok 1 - coexistence', 'ok 1 - coexistence'], counts: ['tests 2', 'suites 0', 'pass 2', ...ZERO] })
  assert.throws(() => parseTap(duplicateResult), /top-level TAP result/)
})

test('real CLI installation must agree with both trusted builds and Git content', () => {
  const commit = 'a'.repeat(40), content = 'b'.repeat(64)
  const fields = { installs: 6, profiles: 4, team, guard, git: commit, content }
  const check = row => verifyInstall('booted\n' + JSON.stringify(row) + '\n', commit, { team, guard }, content)
  check(fields)
  for (const change of [{ team: guard }, { guard: team }, { git: 'staged fixture only' }, { content: team },
    { profiles: 3 }, { installs: 5 }]) assert.throws(() => check({ ...fields, ...change }), /CLI installation/)
  assert.throws(() => verifyInstall('OK', commit, { team, guard }, content))
})
