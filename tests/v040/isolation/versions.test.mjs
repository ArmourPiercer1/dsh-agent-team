/* v040-scenarios
[{"group":"isolation","product":"team","host":"rc31","backend":"none","owner":"R7.1","variant":"isolation-copy","evidence":["test:pass"],"tests":[
  ["v040-isolation-copy-1","packaged team and guard entries enable independently","The two packaged entrypoints can register independently and dispose the correct instance"],
  ["v040-isolation-copy-2","legacy and mixed worlds are refused without restoring authority or changing bytes","Reject known previous data and unknown mixed files without changing any file bytes"],
  ["v040-isolation-copy-3","interrupted worlds are refused and a clean generation is created and restarted","Reject partial initialization and journal damage and verify a clean reopen with the same identity"]
]}]
*/
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import test, { after } from 'node:test'
import { pathToFileURL } from 'node:url'
import { buildProduct, verifyClosure } from '../../../scripts/v040/build.mjs'
import { startStorage } from '../../../packages/runtime/src/composition/start-storage.ts'
import { openStore } from '../../../packages/storage/src/index.ts'
import { newHome, requireHome } from '../support/home.mjs'

const homes = new Set()
async function home(purpose) {
  const dir = await newHome(purpose)
  homes.add(dir)
  return dir
}
async function release(dir) {
  const info = await lstat(dir)
  if (!info.isDirectory() || info.isSymbolicLink()) return
  await chmod(dir, 0o700)
  for (const name of await readdir(dir)) await release(join(dir, name))
}
after(async () => {
  for (const dir of homes) {
    await requireHome(dir); await release(dir); await rm(dir, { recursive: true, force: true })
  }
})

async function snapshot(root) {
  const entries = {}
  async function visit(dir, prefix) {
    for (const name of (await readdir(dir)).sort()) {
      const full = join(dir, name), path = prefix ? `${prefix}/${name}` : name, info = await lstat(full)
      if (info.isDirectory()) { entries[path] = 'dir'; await visit(full, path) }
      else if (info.isFile()) entries[path] = createHash('sha256').update(await readFile(full)).digest('hex')
      else entries[path] = 'special'
    }
  }
  await visit(root, '')
  return entries
}

function refused(run) {
  let caught
  assert.throws(run, error => { caught = error; return error instanceof Error })
  return `${caught.name}: ${caught.message}`
}

async function refusalLeaves(homeDir, workspace, checks) {
  const beforeHome = await snapshot(homeDir), beforeWorkspace = await snapshot(workspace)
  for (const [run, message] of checks) {
    assert.equal(refused(run), `Error: ${message}`)
    assert.deepEqual(await snapshot(homeDir), beforeHome)
    assert.deepEqual(await snapshot(workspace), beforeWorkspace)
  }
}

async function packaged(product) {
  const built = await buildProduct(product, await home('pack')), parent = await home('unpack')
  execFileSync('tar', ['-xzf', built.archive, '--no-same-owner', '-C', parent])
  const root = join(parent, 'package')
  await verifyClosure(root, product)
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
  const plugin = await import(pathToFileURL(join(root, manifest.exports['.'])))
  return { manifest, plugin }
}

function lifecycle() {
  const calls = []
  return { ctx: { on(event, fn) { calls.push([event, fn]); return () => {} } }, calls }
}

test('packaged team and guard entries enable independently', async () => {
  for (const [product, name] of [['team', 'dsh-agent-team'], ['guard', 'dsh-session-guard']]) {
    const { manifest, plugin } = await packaged(product)
    assert.equal(manifest.name, name)
    const first = lifecycle(), second = lifecycle()
    plugin.apply(first.ctx); plugin.apply(second.ctx)
    assert.deepEqual(first.calls.map(([event]) => event), ['dispose'])
    assert.deepEqual(second.calls.map(([event]) => event), ['dispose'])
    assert.throws(() => plugin.apply(first.ctx), /already active/)
    first.calls[0][1]()
    plugin.apply(first.ctx)
    assert.equal(first.calls.length, 2)
    assert.deepEqual(second.calls.map(([event]) => event), ['dispose'])
    first.calls[1][1](); second.calls[0][1]()
  }
})

test('legacy and mixed worlds are refused without restoring authority or changing bytes', async () => {
  const workspace = await home('workspace'), oldLeader = 'v040-leader'
  const markerId = '00000000-0000-4000-8000-000000000000'
  for (const [rel, content] of [
    ['storages/team_domain', null],
    ['storages/team_domain.json', `{"leader":"${oldLeader}"}\n`],
    ['team-state', `{"approvals":[{"sessionId":"${oldLeader}","granted":true}]}\n`],
  ]) {
    const homeDir = await home('legacy'), target = join(homeDir, ...rel.split('/'))
    if (content === null) await mkdir(target, { recursive: true, mode: 0o700 })
    else {
      await mkdir(dirname(target), { recursive: true, mode: 0o700 })
      await writeFile(target, content, { mode: 0o600 })
    }
    const message = `legacy Team data is present: ${rel}`
    await refusalLeaves(homeDir, workspace, [
      [() => openStore({ home: homeDir, workspace, mode: 'resume', expectedInstanceId: markerId }), message],
      [() => openStore({ home: homeDir, workspace, mode: 'initialize' }), message],
    ])
  }
  const mixed = await home('mixed')
  const created = openStore({ home: mixed, workspace, mode: 'initialize' }), instanceId = created.instanceId
  created.close()
  await writeFile(join(mixed, 'dsh-team-v040', 'unknown.bin'), Buffer.from([0, 1, 2, 255]), { mode: 0o600 })
  await refusalLeaves(mixed, workspace, [
    [() => openStore({ home: mixed, workspace, mode: 'resume', expectedInstanceId: instanceId }), 'unexpected storage entry: unknown.bin'],
    [() => openStore({ home: mixed, workspace, mode: 'initialize' }), 'unexpected storage entry: unknown.bin'],
  ])
})

test('interrupted worlds are refused and a clean generation is created and restarted', async () => {
  const workspace = await home('workspace'), markerId = '00000000-0000-4000-8000-000000000000'
  const marker = JSON.stringify({ domain: 'dsh-team-v040', schema: 3, instanceId: markerId }) + '\n'
  const partial = [
    ['marker-only', { 'format.json': marker }, 'resume requires format.json and team.sqlite', 'initialize requires an empty storage directory'],
    ['database-only', { 'team.sqlite': 'partial' }, 'resume requires format.json and team.sqlite', 'initialize requires an empty storage directory'],
    ['staged-marker', { '.format-interrupted.tmp': marker }, 'unexpected storage entry: .format-interrupted.tmp', 'unexpected storage entry: .format-interrupted.tmp'],
  ]
  for (const [, files, resumeError, initializeError] of partial) {
    const homeDir = await home('partial'), domain = join(homeDir, 'dsh-team-v040')
    await mkdir(domain, { mode: 0o700 }); await chmod(domain, 0o700)
    for (const [name, content] of Object.entries(files)) {
      await writeFile(join(domain, name), content, { mode: 0o600 })
      await chmod(join(domain, name), 0o600)
    }
    await refusalLeaves(homeDir, workspace, [
      [() => openStore({ home: homeDir, workspace, mode: 'resume', expectedInstanceId: markerId }), resumeError],
      [() => openStore({ home: homeDir, workspace, mode: 'initialize' }), initializeError],
    ])
  }
  const interrupted = await home('partial'), opened = openStore({ home: interrupted, workspace, mode: 'initialize' })
  const interruptedId = opened.instanceId
  opened.close()
  const journal = join(interrupted, 'dsh-team-v040', 'team.sqlite-journal')
  await writeFile(journal, Buffer.alloc(32), { mode: 0o600 }); await chmod(journal, 0o600)
  await refusalLeaves(interrupted, workspace, [
    [() => openStore({ home: interrupted, workspace, mode: 'resume', expectedInstanceId: interruptedId }), 'invalid team journal'],
  ])
  const clean = await home('same-generation'), leader = 'v040-leader'
  const services = {
    resolveDshHome: () => clean, configuredHome: clean, workspace,
    hostSession: id => id === leader ? { id } : undefined,
  }
  const initial = startStorage(services, { mode: 'initialize' })
  const instanceId = initial.store.instanceId
  assert.equal(initial.binding, null); initial.store.close()
  await refusalLeaves(clean, workspace, [
    [() => startStorage(services, { mode: 'resume', sessionId: leader, instanceId }), 'verified session binding not found'],
  ])
  const setup = startStorage(services, { mode: 'new-team' })
  assert.equal(setup.store.instanceId, instanceId); assert.equal(setup.binding, null)
  setup.store.db.prepare('INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, ?, ?, ?)')
    .run(leader, instanceId, 'leader', 'team', 'lead')
  setup.store.close()
  const restarted = startStorage(services, { mode: 'resume', sessionId: leader, instanceId })
  assert.equal(restarted.store.instanceId, instanceId)
  assert.deepEqual(restarted.binding, { sessionId: leader, instanceId, role: 'leader', team: 'team', member: 'lead' })
  restarted.store.close()
  assert.deepEqual(Object.keys(await snapshot(clean)).sort(), ['dsh-team-v040', 'dsh-team-v040/format.json', 'dsh-team-v040/team.sqlite'])
})
