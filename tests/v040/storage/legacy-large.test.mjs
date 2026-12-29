/* v040-scenarios
[{"group":"storage","product":"team","host":"none","backend":"none","owner":"R7.9","variant":"legacy-large","evidence":["test:pass"],"tests":[
  ["v040-r79-legacy-large","A structurally valid legacy single-file Team domain above 4 MiB is read without writes","A valid >4 MiB v0.3.6 single-file team_domain unit yields its archived Team and identities while its bytes, mode, mtime and directory entries stay unchanged"],
  ["v040-r79-legacy-over-limit","A legacy single-file Team domain above the supported size bound fails with a clear size diagnostic","A structurally invalid oversized single-file marker above 64 MiB is rejected as LegacyTeamDataError with actual size, limit and recovery advice before reading its contents"]]}]
*/
import assert from 'node:assert/strict'
import { chmod, lstat, mkdir, open, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { inspectLegacyTeam } from '../../../packages/runtime/src/composition/legacy-team.ts'
import { LegacyTeamDataError } from '../../../packages/storage/src/index.ts'
import { legacyLargeText } from '../fixtures/legacy-large.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const ROOT = 'session-r79-large-root'
const MEMBER = 'session-r79-large-member'
const WORKSPACE = '/home/example/legacy-large-workspace'
const CREATED = '2026-12-11T10:55:05.677Z'

async function legacyHome(name) {
  const home = await newHome(name)
  const storages = join(home, 'storages')
  await mkdir(storages, { recursive: true, mode: 0o700 })
  await chmod(storages, 0o700)
  return home
}

test('A structurally valid legacy single-file Team domain above 4 MiB is read without writes', async () => {
  const home = await legacyHome('r79-legacy-large')
  try {
    const markerPath = join(home, 'storages/team_domain.json')
    await writeFile(markerPath, legacyLargeText({ root: ROOT, member: MEMBER, workspace: WORKSPACE }), { mode: 0o600 })
    await chmod(markerPath, 0o600)
    assert.ok((await lstat(markerPath)).size > 4 * 1024 * 1024, 'fixture must exceed the old 4 MiB limit')

    const before = await readFile(markerPath)
    const beforeInfo = await lstat(markerPath, { bigint: true })
    const beforeEntries = (await readdir(join(home, 'storages'))).sort()
    const archive = await inspectLegacyTeam(home)

    assert.deepEqual(archive.teams, [{
      rootSessionId: ROOT,
      name: 'Legacy large team',
      workspace: WORKSPACE,
      createdAt: CREATED,
      blueprintId: 'team.r79.large',
      memberCount: 1,
    }])
    assert.equal(archive.hasSessions, true)
    assert.equal(archive.has(ROOT), true)
    assert.equal(archive.has(MEMBER), true)
    assert.deepEqual(archive.identity(ROOT), { role: 'leader', rootSessionId: ROOT })
    assert.deepEqual(archive.identity(MEMBER), { role: 'member', rootSessionId: ROOT })
    assert.equal(archive.teamsFor(WORKSPACE).length, 1)
    assert.equal(archive.teamsFor('/other').length, 0)

    const afterInfo = await lstat(markerPath, { bigint: true })
    assert.deepEqual(await readFile(markerPath), before)
    assert.equal(afterInfo.mode, beforeInfo.mode)
    assert.equal(afterInfo.mtimeNs, beforeInfo.mtimeNs)
    assert.deepEqual((await readdir(join(home, 'storages'))).sort(), beforeEntries)
  } finally {
    await rm(await requireHome(home), { recursive: true, force: true })
  }
})

test('A legacy single-file Team domain above the supported size bound fails with a clear size diagnostic', async () => {
  const home = await legacyHome('r79-legacy-over-limit')
  try {
    const markerPath = join(home, 'storages/team_domain.json')
    const size = 64 * 1024 * 1024 + 1
    const handle = await open(markerPath, 'w', 0o600)
    try {
      await handle.truncate(size)
    } finally {
      await handle.close()
    }
    await chmod(markerPath, 0o600)

    await assert.rejects(
      inspectLegacyTeam(home),
      error => {
        assert.ok(error instanceof LegacyTeamDataError)
        assert.match(error.message, /too large/)
        assert.match(error.message, new RegExp(String(size) + ' bytes'))
        assert.match(error.message, /limit 67108864 bytes/)
        assert.match(error.message, /restore the original version or use a separate empty DSH_HOME/)
        return true
      },
    )
    assert.equal((await lstat(markerPath)).size, size)
  } finally {
    await rm(await requireHome(home), { recursive: true, force: true })
  }
})
