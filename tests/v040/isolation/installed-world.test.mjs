/* v040-scenarios
[{"group":"isolation","product":"team","host":"rc31","backend":"none","owner":"R7.1","variant":"installed-world","evidence":["test:pass"],"tests":[["v040-installed-world-1","installed rc31 Team isolates fresh and legacy worlds","Builds the shipping Team package and drives its production entry in a real rc31 host. Proves clean enable and on-demand recovery after disable, then rejects legacy, mixed and interrupted homes with unchanged bytes and no revived work."]]}]
*/
import assert from 'node:assert/strict'
import { chmod, lstat, mkdir, readdir, rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import test from 'node:test'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { createDomainCase, treeDigest } from '../fixtures/domains.mjs'
import { installHost, addWorkspace } from '../ordinary/host.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { reviewBlueprint } from '../support/review-web.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const ORIGIN = 'https://team.example'
const ROUTE = '/dsh-agent-team/v040'
const ENV_KEYS = ['HOME', 'DSH_HOME', 'TMPDIR', 'DSH_AGENTS_HOME']
const modelCalls = []

function setEnv(home) {
  Object.assign(process.env, { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') })
}
function restoreEnv(saved) {
  for (const key of Object.keys(saved)) if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]
}

async function manifest(root, dir = '') {
  const rows = []
  const entries = await readdir(join(root, dir), { withFileTypes: true })
  entries.sort((left, right) => left.name < right.name ? -1 : left.name > right.name ? 1 : 0)
  for (const entry of entries) {
    const rel = dir ? dir + '/' + entry.name : entry.name
    rows.push(rel + (entry.isDirectory() ? '/' : ''))
    if (entry.isDirectory()) rows.push(...await manifest(root, rel))
  }
  return rows
}

async function fixtureWorld(kind, homes) {
  const home = await newHome('world-' + kind)
  homes.push(home)
  await createDomainCase(home, kind)
  if (kind.startsWith('legacy-') || kind === 'symlink') return home
  const dir = join(home, 'dsh-team-v040')
  assert.ok((await lstat(dir)).isDirectory())
  await chmod(dir, 0o700)
  for (const item of await readdir(dir, { withFileTypes: true })) {
    if (item.isFile()) await chmod(join(dir, item.name), 0o600)
  }
  return home
}

async function mountWorld(home, workspace, built) {
  setEnv(home)
  await mkdir(join(workspace, 'src'), { recursive: true })
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
  await ctx.plugin(load('@deepseek-ai/dsh-terminal').default)
  ctx.loader.builtins.terminal = load('@deepseek-ai/dsh-terminal').default
  ctx.loader.builtins.fsSearch = load('@deepseek-ai/dsh-tool-fs-search')
  ctx.loader.builtins.bashPersistent = load('@deepseek-ai/dsh-tool-bash-persistent')
  if (!ctx.workspaceRegistry.list().some(root => root.path === workspace)) await addWorkspace(ctx, workspace)
  const world = { ctx, home, workspace, route: undefined, controller: undefined, closed: false }
  const { LlmAdapter } = load('@deepseek-ai/dsh-llm')
  ctx.llm.registerAdapter(['local'], new class extends LlmAdapter {
    async listModels(provider) { return [{ id: 'one', name: 'Local fixture', provider, inputModalities: ['text'] }] }
    async *stream(request) { modelCalls.push(request); throw new Error('unexpected model request') }
  }())
  ctx.provide('webServer', {
    getOrigin: () => ORIGIN,
    register(route) {
      assert.equal(world.route, undefined, 'duplicate Team route')
      world.route = route
      return () => { if (world.route === route) world.route = undefined }
    },
  })
  ctx.provide('deviceHub', { lookup: peer => peer, hasPresence: () => true })
  ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'one' }) })
  world.team = await import(pathToFileURL(join(built.root, 'dist', 'index.mjs')).href)
  return world
}

async function request(world, action, data) {
  assert.ok(world.route, 'installed Team route is not registered')
  const headers = { 'content-type': 'application/json', origin: ORIGIN, 'sec-fetch-site': 'same-origin' }
  const peer = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
  const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield JSON.stringify({ action, data }) } }
  let status, body
  const res = { destroyed: false, writeHead(code) { status = code }, end(value) { body = value } }
  await world.route.handler(req, res, peer)
  assert.equal(typeof body, 'string', action + ' returned no body')
  return { status, result: JSON.parse(body) }
}

async function rpc(world, action, data) {
  const { status, result } = await request(world, action, data)
  assert.equal(status, 200, action + ': ' + result?.error)
  return result.value
}

async function start(world, home = world.home) {
  world.controller = world.team.startTeam(world.ctx, { home })
  return world.controller.ready
}

async function startClean(world) {
  const snapshot = await start(world)
  assert.equal(snapshot.state, 'ready', snapshot.startupError?.message ?? snapshot.releaseError?.message)
  assert.equal(world.route?.path, ROUTE)
}

async function disable(world) {
  const snapshot = await world.controller.stop()
  world.controller = undefined
  assert.notEqual(snapshot.state, 'ready')
  assert.equal(world.route, undefined, 'disabled Team must release its route')
}

async function shutdown(world) {
  if (!world || world.closed) return
  world.closed = true
  try { if (world.controller) await world.controller.stop() } finally {
    world.controller = undefined
    await world.ctx.fiber.dispose()
  }
}

test('installed rc31 Team isolates fresh and legacy worlds', async () => {
  const homes = []
  const saved = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  const add = async purpose => { const dir = await newHome(purpose); homes.push(dir); return dir }
  let built, first, second, probe
  try {
    const artifacts = await add('installed-world-build')
    const home = await add('installed-world')
    const workspace = await add('installed-world-work')
    built = await buildProduct('team', artifacts)
    // Clean installed enable and new team.
    first = await mountWorld(home, workspace, built)
    await startClean(first)
    const blueprint = await reviewBlueprint(workspace)
    const { digest } = await rpc(first, 'preview', { workspace, source: blueprint })
    const created = await rpc(first, 'create', { workspace, name: 'Installed isolation', source: blueprint, digest })
    assert.ok(created.team && created.sessionId)
    const listed = await rpc(first, 'list', { workspace })
    assert.ok(listed.items.some(item => item.team === created.team), 'fresh team must be listed')
    assert.deepEqual(modelCalls, [])
    await disable(first)
    await shutdown(first)
    // Re-enable the same installed world: list is lazy, open restores on demand.
    second = await mountWorld(home, workspace, built)
    await startClean(second)
    const after = await rpc(second, 'list', { workspace })
    assert.ok(after.items.some(item => item.team === created.team), 'team must survive disable/enable')
    assert.equal(second.ctx.agents.get(created.sessionId), undefined, 'listing must not restore leaders')
    assert.deepEqual(modelCalls, [])
    const opened = await rpc(second, 'open', { workspace, team: created.team })
    assert.equal(opened.team, created.team)
    assert.equal(opened.sessionId, created.sessionId)
    assert.equal(second.ctx.agents.get(created.sessionId)?.session.id, created.sessionId, 'open must restore the leader')
    assert.deepEqual(modelCalls, [])
    await disable(second)
    await shutdown(second)
    // First prove this same installed host can load the plugin.
    const probeHome = await add('installed-world-probe')
    const probeWorkspace = await add('installed-world-probe-work')
    probe = await mountWorld(probeHome, probeWorkspace, built)
    await startClean(probe)
    await disable(probe)
    for (const kind of ['legacy-directory', 'legacy-file', 'legacy-state', 'mixed', 'unknown', 'symlink', 'partial-marker', 'partial-db', 'interrupted']) {
      const fixture = await fixtureWorld(kind, homes)
      const before = { paths: await manifest(fixture), bytes: await treeDigest(fixture) }
      const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
      setEnv(fixture)
      try {
        const snapshot = await start(probe, fixture)
        assert.equal(snapshot.state, 'failed', kind)
        assert.equal(snapshot.startupError?.code, 'TEAM_STORAGE_FAILED', kind)
        assert.match(snapshot.startupError.message, /空的 DSH 数据目录/)
        assert.equal(probe.route, undefined, 'refusal must precede route registration')
        assert.equal(probe.ctx.agents.get(created.sessionId), undefined, 'invalid world must not revive a team')
        assert.deepEqual(modelCalls, [])
      } finally {
        const controller = probe.controller
        probe.controller = undefined
        if (controller) assert.notEqual((await controller.stop()).state, 'release-blocked')
        restoreEnv(previous)
      }
      assert.deepEqual(await manifest(fixture), before.paths, kind + ' manifest changed')
      assert.equal(await treeDigest(fixture), before.bytes, kind + ' bytes changed')
    }
    await shutdown(probe)
  } finally {
    for (const world of [probe, second, first]) await shutdown(world).catch(() => {})
    if (built) for (const dir of [dirname(built.root), built.root, join(built.root, 'dist')]) await chmod(dir, 0o700).catch(() => {})
    restoreEnv(saved)
    for (const dir of homes.reverse()) await rm(await requireHome(dir), { recursive: true, force: true })
  }
})
