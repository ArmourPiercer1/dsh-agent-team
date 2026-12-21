/* v040-scenarios
[{"group":"maintainability","product":"shared","host":"none","backend":"none","owner":"R6.2","variant":"authority","evidence":["test:pass"],"tests":[
  ["v040-authority-1","Publish and switch the current development plan in a private copy, then restore the exact pointer","The repository publisher refuses an overwrite, invalid digests never move the pointer, and both directions preserve previous bytes."]
]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { snapshotDigest } from '../../../scripts/authority-snapshot.mjs'
import { POINTER_REL, loadPointerAuthority } from '../../../scripts/current-authority.mjs'
import { runCheck, runPublish } from '../../../scripts/publish-authority.mjs'
import { switchAuthority } from '../../../scripts/switch-authority.mjs'
import { git } from '../../../scripts/v040/trees.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const byteDigest = bytes => 'sha256:' + createHash('sha256').update(bytes).digest('hex')

test('Publish and switch the current development plan in a private copy, then restore the exact pointer', async t => {
  const root = await newHome('authority')
  t.after(async () => rm(await requireHome(root), { recursive: true }))
  const original = loadPointerAuthority(process.cwd())
  assert.equal(original.ok, true)
  const pointer = join(root, POINTER_REL)
  const prior = join(root, original.snapshot_file)
  await mkdir(dirname(prior), { recursive: true })
  await copyFile(POINTER_REL, pointer)
  await copyFile(original.snapshot_file, prior)
  const old = await readFile(pointer)
  const originalBytes = await readFile(prior)
  const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
  const baseline = git('rev-parse', 'v0.3.6^{commit}').trim()
  const base = 'docs/plans/active/v0.4.0-health/'
  const snapshot = {
    schema_version: 1, snapshot_version: 'as20991231r1', supersedes: original.snapshot_version,
    authored_from: 'previous-snapshot:' + original.snapshot_version + '@' + git('rev-parse', 'HEAD').trim(),
    published_by: 'isolated test', published_utc: now,
    current_contract: {
      phase_id: 'alpha7-v040-rebuild', active_plan: base + 'README.md', backlog: base + 'implementation.md',
      matrix: base + 'acceptance.md', baseline, baseline_collected: now,
    },
  }
  for (const key of ['active_plan', 'backlog', 'matrix']) {
    assert.ok((await readFile(snapshot.current_contract[key])).length)
  }
  snapshot.content_digest = snapshotDigest(snapshot)
  const draft = join(root, 'draft.json')
  await writeFile(draft, JSON.stringify(snapshot))
  assert.equal(runCheck([draft]).code, 0)
  const publish = () => runPublish([draft, '--root', root])
  const result = publish()
  assert.equal(result.code, 0, result.why)
  assert.notEqual(publish().code, 0)
  assert.deepEqual(await readFile(pointer), old)
  const target = { snapshotVersion: snapshot.snapshot_version, expectedDigest: snapshot.content_digest }
  const to = (entry, bytes) => switchAuthority(root, { ...entry, expectPointerDigest: byteDigest(bytes) })
  assert.equal(to(target, 'changed').ok, false)
  assert.equal(to({ ...target, expectedDigest: byteDigest('wrong') }, old).ok, false)
  assert.deepEqual(await readFile(pointer), old)
  const moved = to(target, old)
  assert.equal(moved.ok, true, moved.why)
  assert.deepEqual(loadPointerAuthority(root).six, snapshot.current_contract)
  const next = await readFile(pointer)
  const back = to({ snapshotVersion: original.snapshot_version, expectedDigest: original.content_digest }, next)
  assert.equal(back.ok, true, back.why)
  assert.deepEqual(await readFile(pointer), old)
  assert.deepEqual(await readFile(prior), originalBytes)
  assert.deepEqual(await readFile(POINTER_REL), old)
})
