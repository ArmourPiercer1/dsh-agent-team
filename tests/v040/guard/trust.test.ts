/* v040-scenarios
[{"group":"guard","product":"guard","host":"none","backend":"none","owner":"R3.1","variant":"trust","evidence":["test:pass"],"tests":[["V040-R31-TRUST","v040 guard trust confirms current host-bound versions and rejects stale or tampered proof","SQLite trust is scoped by user and root, accepts one conditional confirmation, survives warm restart, and refuses cancellation, changed sources, stale revisions, permission downgrades, corruption, inaccessible records, replay, and stop failures without creating files during read-only inspection"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createGuardTrust } from '../../../packages/session-guard/src/trust.ts'
import { previewConfig } from '../../../packages/session-guard/src/preview.ts'
import { readConfig } from '../../../packages/session-guard/src/config.ts'
import type { Capability, Context } from '@dsh-agent-team/policy'
import { newHome } from '../support/home.mjs'

const policyText = (allow: string): string => `version: 1\nsandboxBackend: landlock\ntools:\n  read:\n    read:\n      allow: [${allow}]\n`
const capability: Capability = { key: { source: 'trust-fixture', owner: 'guard', name: 'read' }, service: 'fs', executor: 'fs', effects: ['read'] }
const revisionSql = 'SELECT revision FROM db_guard_trust WHERE user_id = ? AND root_id = ? AND preset = ?'

test('v040 guard trust confirms current host-bound versions and rejects stale or tampered proof', async t => {
  const home = await newHome('guard-trust'), workspace = await newHome('guard-trust-workspace')
  const controlDir = join(home, 'dsh-session-guard'), dbPath = join(controlDir, 'trust.sqlite')
  const policyDir = join(workspace, '.dsh-guard'), policyPath = join(policyDir, 'policy.yaml')
  await mkdir(join(workspace, 'src'), { mode: 0o700 })
  await mkdir(join(workspace, 'docs'), { mode: 0o700 }); await mkdir(policyDir, { mode: 0o700 })
  await writeFile(policyPath, policyText('src'), { mode: 0o600 })
  const context = (): Context => ({ subject: { product: 'guard', host: 'trust-test', session: 'session', generation: 1 }, workspace, revision: 1 })
  const read = () => readConfig(context(), [capability])
  const guards: Array<ReturnType<typeof createGuardTrust>> = []
  const open = (user: string, stop: () => void = () => {}) => {
    const guard = createGuardTrust(home, read, stop, user); guards.push(guard); return guard
  }
  t.after(() => { for (const guard of guards) { try { guard.close() } catch {} } })
  const challenge = (guard: ReturnType<typeof createGuardTrust>) => {
    const value = guard.begin(); assert.ok(value, 'expected a confirmation challenge'); return value
  }
  const revision = (user: string): number => {
    const db = new DatabaseSync(dbPath, { readOnly: true })
    try {
      const row = db.prepare(revisionSql).get(user, read().rootId, 'dsh-session-guard') as { revision?: number } | undefined
      return row?.revision ?? 0
    } finally { db.close() }
  }
  const userA = 'fixture-user-a', userB = 'fixture-user-b'

  // Read-only until explicit approval, and cancellation invalidates proof.
  const fresh = open(userA)
  await assert.rejects(stat(controlDir), { code: 'ENOENT' })
  assert.throws(() => fresh.current())
  const withdrawn = challenge(fresh)
  assert.ok(Object.isFrozen(withdrawn))
  await assert.rejects(stat(controlDir), { code: 'ENOENT' })
  fresh.cancel(); assert.throws(() => fresh.confirm(withdrawn))
  await assert.rejects(stat(controlDir), { code: 'ENOENT' })

  // Competing challenges accept one revision; stale and replayed offers change nothing.
  const one = open(userA), two = open(userA)
  const oneOffer = challenge(one), twoOffer = challenge(two)
  one.confirm(oneOffer); assert.equal(revision(userA), 1)
  assert.throws(() => two.confirm(twoOffer)); assert.throws(() => one.confirm(oneOffer))
  assert.equal(revision(userA), 1); assert.equal(one.current().digest, read().digest)
  one.close()

  // Confirmed trust persists across restart; close stops jobs and is idempotent.
  let stopped = 0
  const closing = open(userA, () => { stopped += 1 })
  assert.throws(() => closing.current()); assert.equal(closing.begin(), undefined); assert.equal(closing.current().digest, read().digest); assert.equal(stopped, 0)
  closing.close(); assert.equal(stopped, 1)
  assert.throws(() => closing.current()); assert.throws(() => closing.begin())
  closing.close(); assert.equal(stopped, 1)
  const resumed = open(userA)
  assert.throws(() => resumed.current()); assert.equal(resumed.begin(), undefined); assert.equal(resumed.current().digest, read().digest)

  // Another user requires and records an independent confirmation.
  const second = open(userB)
  assert.throws(() => second.current()); assert.equal(revision(userB), 0)
  second.confirm(challenge(second)); assert.equal(second.current().digest, read().digest)
  assert.equal(revision(userA), 1); assert.equal(revision(userB), 1)
  assert.equal(resumed.current().digest, read().digest)

  // Replacing the file with identical bytes creates a new source identity requiring reload.
  const original = read(), originalPreview = previewConfig(original).digest
  const staged = join(policyDir, 'policy.next')
  await writeFile(staged, policyText('src'), { mode: 0o600 }); await rename(staged, policyPath)
  const replaced = read()
  assert.equal(replaced.digest, original.digest); assert.notEqual(replaced.sourceId, original.sourceId)
  assert.notEqual(previewConfig(replaced).digest, originalPreview)
  const reloader = open(userA); reloader.confirm(challenge(reloader))
  assert.equal(reloader.current().digest, replaced.digest); assert.equal(revision(userA), 2)
  assert.throws(() => resumed.current()); assert.throws(() => resumed.current())
  assert.equal(revision(userA), 2); assert.equal(resumed.begin(), undefined)
  assert.equal(resumed.current().digest, replaced.digest)

  // Content changes also remain inactive through current until explicit approval.
  await writeFile(policyPath, policyText('docs'), { mode: 0o600 })
  const changed = read()
  assert.notEqual(changed.digest, replaced.digest)
  assert.throws(() => resumed.current()); assert.throws(() => resumed.current())
  const trustedRevision = revision(userA); assert.equal(trustedRevision, 2)
  resumed.confirm(challenge(resumed)); assert.equal(revision(userA), trustedRevision + 1)
  assert.equal(resumed.current().digest, changed.digest)

  // A stop failure poisons this guard even after later calls.
  let failedStops = 0
  const failing = open(userA, () => { failedStops += 1; throw new Error('stop failed') })
  assert.equal(failing.begin(), undefined)
  assert.equal(failing.current().digest, changed.digest); assert.equal(failedStops, 0)
  await writeFile(policyPath, policyText('src'), { mode: 0o600 })
  assert.throws(() => failing.current(), /stop failed/)
  assert.throws(() => failing.current(), /stop failed/); assert.throws(() => failing.begin(), /stop failed/)
  assert.equal(failedStops, 1)

  // Recovery needs a fresh instance; permission downgrades fail shut without repairing them.
  const healthy = open(userA); healthy.confirm(challenge(healthy))
  assert.equal(healthy.current().digest, read().digest)
  await chmod(dbPath, 0o644)
  const denied = open(userA); assert.throws(() => denied.current()); assert.throws(() => denied.begin())
  await chmod(dbPath, 0o600); assert.throws(() => denied.current())
  const reopened = open(userA); assert.equal(reopened.begin(), undefined); assert.equal(reopened.current().digest, read().digest)
  await chmod(controlDir, 0o755); assert.throws(() => open(userA).begin()); await chmod(controlDir, 0o700)
  await chmod(dbPath, 0o000); assert.throws(() => open(userA).begin()); await chmod(dbPath, 0o600)

  // Invalid SQLite is rejected and left untouched.
  const damaged = Buffer.from('corrupt trust database')
  await writeFile(dbPath, damaged, { mode: 0o600 })
  const corrupt = open(userA); assert.throws(() => corrupt.current()); assert.throws(() => corrupt.begin())
  assert.deepEqual(await readFile(dbPath), damaged)
})
