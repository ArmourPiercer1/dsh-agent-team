/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.9","variant":"legacy-large","evidence":["test:pass"],"tests":[
  ["v040-r79-legacy-large-host","A structurally valid legacy single-file Team domain above 4 MiB coexists read-only with a new Team domain","A real rc31 host starts with a >4 MiB legacy single-file marker, lists the archived legacy Team, creates a new Team in the independent dsh-team-v040 domain, and keeps the original marker bytes, mode and mtime unchanged"]]}]
*/
import assert from 'node:assert/strict'
import { chmod, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { legacyLargeText } from '../fixtures/legacy-large.mjs'
import { mount, source } from './team-kit.mjs'
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import { newHome, requireHome } from '../support/home.mjs'

const ENV_KEYS = ['HOME', 'DSH_HOME', 'TMPDIR', 'DSH_AGENTS_HOME']
const ROOT = 'session-r79-large-host-root'
const MEMBER = 'session-r79-large-host-member'
const CREATED = '2026-12-11T10:55:05.677Z'

async function withEnv(home, run) {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  Object.assign(process.env, {
    HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents'),
  })
  try {
    return await run()
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

async function discard(dirs) {
  for (const dir of dirs) {
    try { await rm(await requireHome(dir), { recursive: true, force: true }) } catch {}
  }
}

test('A structurally valid legacy single-file Team domain above 4 MiB coexists read-only with a new Team domain', async () => {
  const home = await newHome('r79-legacy-large-host')
  const workspace = await newHome('r79-legacy-large-work')
  let host
  try {
    const storages = join(home, 'storages')
    await mkdir(storages, { recursive: true, mode: 0o700 })
    await chmod(storages, 0o700)
    const markerPath = join(storages, 'team_domain.json')
    await writeFile(markerPath, legacyLargeText({ root: ROOT, member: MEMBER, workspace }), { mode: 0o600 })
    await chmod(markerPath, 0o600)
    const beforeBytes = await readFile(markerPath)
    const beforeInfo = await lstat(markerPath, { bigint: true })
    assert.ok(beforeInfo.size > 4 * 1024 * 1024, 'fixture must exceed the old 4 MiB limit')
    assert.deepEqual(await readdir(storages), ['team_domain.json'])

    await withEnv(home, async () => {
      host = await mount(home, workspace, { selected: () => 'one', models: () => ['one'] })
      assert.equal(host.controller.state, 'ready')

      const rpc = teamCommands(host.space)
      const archived = await rpc({ action: 'archived', data: { workspace } }, () => true)
      assert.deepEqual(archived.map(team => ({ ...team })), [{
        rootSessionId: ROOT,
        name: 'Legacy large team',
        workspace,
        createdAt: CREATED,
        blueprintId: 'team.r79.large',
        memberCount: 1,
      }])

      const blueprint = await source()
      const plan = await host.space.preview(blueprint.source, workspace)
      const created = await host.space.create({
        workspace, name: 'R7.9 new Team', source: blueprint.source, digest: plan.digest,
      }, () => true)
      const newLeader = created.record.entry.leaderSessionId
      assert.deepEqual(
        await rpc({ action: 'compatibility', data: { sessionId: newLeader } }, () => true),
        { kind: 'new', team: created.record.entry.team, workspace },
      )
      await lstat(join(home, 'dsh-team-v040'))
      assert.deepEqual(await readdir(storages), ['team_domain.json'])
      assert.deepEqual(await readFile(markerPath), beforeBytes)
      const afterInfo = await lstat(markerPath, { bigint: true })
      assert.equal(afterInfo.mode, beforeInfo.mode)
      assert.equal(afterInfo.mtimeNs, beforeInfo.mtimeNs)
    })
  } finally {
    try { await host?.stop() } catch {}
    await discard([workspace, home])
  }
})
