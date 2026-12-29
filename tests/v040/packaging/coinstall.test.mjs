/* v040-scenarios
[{"group":"coinstall","product":"shared","host":"rc31","backend":"none","owner":"R5.4","variant":"coinstall","evidence":["test:pass"],"tests":[["v040-r54-coinstall","both formal packages coexist in either activation order and one-sided unload leaves the other usable","two buildProduct packages run in one real rc31 host; Team creation and independent Guard activation expose isolated tool ownership and actual read permissions, and unloading either product leaves the other operational"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import { chmod, mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { installHost, addWorkspace, createAgent, callTool } from '../ordinary/host.mjs'
import { source } from '../host/team-kit.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const POLICY = `version: 1
tools:
  read:
    read:
      allow: [src]
  write:
    write:
      allow: [out]
  web_fetch:
    web: allow
  web_search:
    web: deny
`

async function listen(server) {
  for (const port of portsOfBands(RC31_HOST.portBands)) {
    try {
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      return port
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error('No free rc31 fixture port')
}

async function project() {
  const data = structuredClone((await source()).data)
  const [files] = data.toolBindings
  const empty = () => ({ mode: 'restricted', allow: [], ask: [], deny: [] })
  data.toolBindings.push({
    ...files,
    name: 'write',
    io: {
      read: empty(),
      write: { ...empty(), allow: ['@WORKSPACE@/out'] },
      network: { mode: 'deny', default: 'deny' },
    },
  })
  for (const name of ['web_search', 'web_fetch']) {
    data.toolBindings.push({
      owner: 'dsh.web',
      name,
      authorization: 'allow',
      io: { read: empty(), write: empty(), network: { mode: 'allow' } },
      execution: { implementationOrigin: 'dsh-native', executionBoundary: 'delegated-remote' },
    })
  }
  const ceiling = data.memberIoCeilings.find(row => row.templateId === 'operator')
  ceiling.io.network = { mode: 'allow' }
  ceiling.toolRestrictions = [
    {
      owner: 'dsh.web',
      name: 'web_fetch',
      io: { read: empty(), write: empty(), network: { mode: 'deny', default: 'deny' } },
    },
  ]
  return writeBlueprint(data)
}

function token(prefix) {
  return prefix + '-' + randomUUID().replaceAll('-', '')
}

function toolNames(ctx, agent) {
  return ctx.tools
    .getAll(agent)
    .map(tool => tool.name)
    .sort()
}

async function reads(ctx, agent, file, expected, label) {
  const result = await callTool(ctx, agent, 'read', { file_path: file })
  assert.equal(result.isError, false, label + ': ' + (result.error?.message ?? 'failed'))
  assert.ok(JSON.stringify(result).includes(expected), label + ': actual file content')
}

async function refuses(ctx, agent, file, protectedText, label) {
  const result = await callTool(ctx, agent, 'read', { file_path: file })
  assert.equal(result.isError, true, label + ': managed read must fail')
  assert.equal(JSON.stringify(result).includes(protectedText), false, label + ': protected content leaked')
}

async function withProfile(run) {
  const calls = []
  const fixture = createServer((req, res) => {
    calls.push(req.url)
    res.setHeader('Content-Type', 'text/plain')
    res.end('coinstall fixture')
  })
  const home = await newHome('pair'),
    workspace = await newHome('pair-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let controller
  try {
    Object.assign(process.env, env)
    await chmod(home, 0o700)
    await mkdir(join(workspace, 'src'))
    await mkdir(join(workspace, 'out'))
    const local = 'http://127.0.0.1:' + (await listen(fixture))
    const observer = { delegates: [] }
    await installHost(ctx, home, local, observer)
    await ctx.plugin(load('@deepseek-ai/dsh-terminal').default)
    ctx.loader.builtins.terminal = load('@deepseek-ai/dsh-terminal').default
    ctx.loader.builtins.fsSearch = load('@deepseek-ai/dsh-tool-fs-search')
    ctx.loader.builtins.bashPersistent = load('@deepseek-ai/dsh-tool-bash-persistent')
    await addWorkspace(ctx, workspace)

    let route
    const origin = 'https://team.example'
    ctx.provide('webServer', {
      getOrigin: () => origin,
      register(value) {
        assert.ok(!route)
        route = value
        return () => {
          route = undefined
        }
      },
    })
    ctx.provide('deviceHub', { lookup: peer => peer, hasPresence: () => true })
    ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'one' }) })
    const { LlmAdapter } = await import('@deepseek-ai/dsh-llm')
    ctx.llm.registerAdapter(
      ['local'],
      new (class extends LlmAdapter {
        async listModels(provider) {
          return [{ id: 'one', name: 'Local fixture', provider, inputModalities: ['text'] }]
        }
        async *stream() {
          throw new Error('unexpected model request')
        }
      })(),
    )

    async function activateTeam(startTeam) {
      controller = startTeam(ctx, { home })
      const startup = await controller.ready
      assert.equal(startup.state, 'ready', startup.startupError?.message)
      assert.equal(route?.path, '/dsh-agent-team/v040')
      const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' }
      const peer = {
        principal: { kind: 'owner' },
        interactions: 'answer',
        signal: new AbortController().signal,
      }
      const { handler } = route
      async function request(action, data, caller = peer) {
        const req = {
          method: 'POST',
          headers,
          async *[Symbol.asyncIterator]() {
            yield JSON.stringify({ action, data })
          },
        }
        let status, result
        const res = {
          destroyed: false,
          writeHead(n) {
            status = n
          },
          end(body) {
            result = JSON.parse(body)
          },
        }
        await handler(req, res, caller)
        return { status, result }
      }
      async function rpc(action, data) {
        const { status, result } = await request(action, data)
        assert.equal(status, 200, action + ': ' + result?.error)
        return result.value
      }

      return Object.assign(rpc, { request })
    }
    await run({
      home,
      workspace,
      ctx,
      local,
      calls,
      observer,
      activateTeam,
      stopTeam: async () => controller?.stop(),
    })
  } finally {
    try {
      await controller?.stop()
    } finally {
      if (fixture.listening) {
        fixture.closeAllConnections()
        await fixture[Symbol.asyncDispose]()
      }
      await ctx.fiber.dispose()
      for (const [key, value] of Object.entries(old)) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
}

async function exercise(order, guardPackage, teamPackage) {
  await withProfile(async ({ home, ctx, workspace, local, calls, observer, activateTeam, stopTeam }) => {
    const guardWorkspace = await newHome('coinstall-guard')
    const allowed = token('allowed')
    const denied = token('denied')
    const teamNote = token('team-note')
    const agents = []
    let guardActivation, teamAgent, memberAgent, previousTeam, target, memberId
    let guardStop

    const closeGuard = () => (guardStop ??= Promise.resolve().then(() => guardActivation?.close()))

    try {
      await mkdir(join(guardWorkspace, 'src'))
      await mkdir(join(guardWorkspace, 'out'))
      await mkdir(join(guardWorkspace, '.dsh-guard'))
      await Promise.all([
        writeFile(join(guardWorkspace, 'src', 'allowed.txt'), allowed),
        writeFile(join(guardWorkspace, 'denied.txt'), denied),
        writeFile(join(guardWorkspace, '.dsh-guard', 'policy.yaml'), POLICY),
        writeFile(join(workspace, 'src', 'note.txt'), teamNote),
      ])
      await addWorkspace(ctx, guardWorkspace)

      const ordinary = await createAgent(ctx, guardWorkspace, 'standard')
      agents.push(ordinary)

      const createTeam = async () => {
        const rpc = await activateTeam(teamPackage.startTeam)
        const input = { source: await project(), workspace }
        const { digest } = await rpc('preview', input)
        const { team, sessionId } = await rpc('create', { ...input, name: 'Coinstall ' + order, digest })
        previousTeam = rpc
        target = { workspace, team }
        teamAgent = ctx.agents.get(sessionId)
        assert.ok(teamAgent)
        const { revision } = await rpc('show', { workspace, team })
        const { member } = await rpc('hire', { workspace, team, template: 'operator', revision })
        memberId = member
        const opening = await rpc('open', { workspace, team, member })
        memberAgent = ctx.agents.get(opening.sessionId)
        assert.ok(memberAgent)
      }

      const createGuard = async (restart = false) => {
        guardActivation = await guardPackage.activateGuard(ctx, {
          home,
          user: String(process.geteuid()),
          hostId: randomUUID(),
          workspaces: () => ctx.workspaceRegistry.list(),
        })
        const created = await createAgent(ctx, guardWorkspace, guardActivation.id)
        agents.push(created)
        const sessionId = created.agent.session.id
        const challenge = guardActivation.begin(sessionId)
        if (restart) assert.equal(challenge, undefined, 'same trusted policy after reload')
        else {
          assert.ok(challenge, 'first activation must require confirmation')
          guardActivation.accept(sessionId, challenge)
        }
        await guardActivation.ready(created.agent)
        return created.agent
      }

      let guardAgent
      if (order === 'team-first') {
        await createTeam()
        guardAgent = await createGuard()
      } else {
        guardAgent = await createGuard()
        await createTeam()
      }

      assert.equal(guardActivation.owns(guardAgent), true, order + ': Guard owns its accepted agent')
      assert.equal(
        guardActivation.owns(ordinary.agent),
        false,
        order + ': Guard does not own ordinary session',
      )
      assert.equal(guardActivation.owns(teamAgent), false, order + ': Guard does not own Team agent')

      assert.throws(() => guardActivation.begin(memberAgent.session.id), /guard preset/)
      assert.throws(() => guardActivation.begin(ordinary.agent.session.id), /guard preset/)
      await assert.rejects(
        guardPackage.activateGuard(ctx, {
          home,
          user: String(process.geteuid()),
          hostId: randomUUID(),
          workspaces: () => ctx.workspaceRegistry.list(),
        }),
      )
      const guardTools = toolNames(ctx, guardAgent)
      const ordinaryTools = toolNames(ctx, ordinary.agent)
      const teamTools = toolNames(ctx, teamAgent)
      assert.deepEqual(
        guardTools,
        ['read', 'web_fetch', 'write'],
        order + ': only declared Guard tools are visible',
      )
      assert.ok(ordinaryTools.includes('read'), order + ': ordinary session retains native read')
      assert.ok(ordinaryTools.includes('web_search'), order + ': ordinary session retains native web tools')
      assert.ok(teamTools.includes('team_status'), order + ': Leader exposes a Team-only operation')
      assert.ok(toolNames(ctx, memberAgent).includes('read'), order + ': Member exposes its bound read tool')
      assert.equal(guardActivation.owns(memberAgent), false)
      assert.equal(ctx.tools.get('team_status', memberAgent), undefined)
      assert.equal(
        ctx.tools.get('web_search', guardAgent),
        undefined,
        order + ': Guard hides undeclared web tool',
      )

      const teamOnly = teamTools.filter(
        name => name !== 'read' && !guardTools.includes(name) && !ordinaryTools.includes(name),
      )
      assert.ok(teamOnly.length > 0, order + ': created Team must expose its own collaboration tools')
      for (const name of teamOnly) {
        assert.equal(
          ctx.tools.get(name, guardAgent),
          undefined,
          order + ': Team tool leaked into Guard: ' + name,
        )
        assert.equal(
          ctx.tools.get(name, ordinary.agent),
          undefined,
          order + ': Team tool leaked into ordinary session: ' + name,
        )
      }

      await reads(ctx, guardAgent, 'src/allowed.txt', allowed, order + ': Guard reads declared subtree')
      await refuses(ctx, guardAgent, 'denied.txt', denied, order + ': Guard refuses undeclared file')
      await reads(ctx, ordinary.agent, 'src/allowed.txt', allowed, order + ': ordinary reads allowed file')
      await reads(
        ctx,
        ordinary.agent,
        'denied.txt',
        denied,
        order + ': ordinary is independent of Guard policy',
      )
      await reads(ctx, memberAgent, 'src/note.txt', teamNote, order + ': Team reads its own workspace')

      // A bad reload must stop the guard without unmounting the other product.
      const config = join(guardWorkspace, '.dsh-guard', 'policy.yaml')
      await writeFile(config, 'version: 1\ntools: { unsupported: {} }\n')
      assert.throws(() => guardActivation.reload(guardAgent.session.id))
      assert.equal(guardActivation.owns(guardAgent), false)
      await refuses(ctx, guardAgent, 'src/allowed.txt', allowed, order + ': invalid reload')
      await reads(ctx, memberAgent, 'src/note.txt', teamNote, order + ': Team survives invalid reload')
      await writeFile(config, POLICY)
      const challenge = guardActivation.reload(guardAgent.session.id)
      assert.ok(challenge, 'a refused edited configuration needs confirmation again')
      guardActivation.accept(guardAgent.session.id, challenge)
      await guardActivation.ready(guardAgent)
      await reads(ctx, guardAgent, 'src/allowed.txt', allowed, order + ': recovered activation')

      const write = (agent, file_path, content) => callTool(ctx, agent, 'write', { file_path, content })
      for (const [agent, root, other, marker] of [
        [memberAgent, workspace, guardWorkspace, teamNote],
        [guardAgent, guardWorkspace, workspace, allowed],
      ]) {
        assert.ok(!(await write(agent, 'out/created.txt', marker)).isError)
        assert.equal((await write(agent, 'src/blocked.txt', 'blocked')).isError, true)
        assert.equal((await write(agent, join(other, 'out', 'cross.txt'), 'blocked')).isError, true)
        assert.equal(await readFile(join(root, 'out', 'created.txt'), 'utf8'), marker)
        for (const rel of ['src/blocked.txt', 'out/cross.txt'])
          await assert.rejects(readFile(join(root, rel)), { code: 'ENOENT' })
      }
      const search = agent => callTool(ctx, agent, 'web_search', { queries: ['team'] })
      const fetchPage = agent => callTool(ctx, agent, 'web_fetch', { url: local + '/guard' })
      assert.equal((await fetchPage(memberAgent)).isError, true)
      assert.equal((await search(guardAgent)).isError, true)
      assert.deepEqual(calls, [])
      assert.deepEqual(observer.delegates, [])
      assert.ok(!(await search(memberAgent)).isError)
      assert.ok(!(await fetchPage(guardAgent)).isError)
      assert.deepEqual(calls, ['/search?q=team', '/guard'])
      assert.deepEqual(observer.delegates, ['web_search', 'web_fetch'])

      if (order === 'team-first') {
        await stopTeam()
        assert.equal((await previousTeam.request('show', target)).status, 403)
        assert.equal(guardActivation.owns(guardAgent), true, order + ': Guard survives Team unload')
        await reads(
          ctx,
          guardAgent,
          'src/allowed.txt',
          allowed,
          order + ': Guard remains usable after Team unload',
        )
        await refuses(
          ctx,
          guardAgent,
          'denied.txt',
          denied,
          order + ': Guard still enforces policy after Team unload',
        )
        await reads(
          ctx,
          ordinary.agent,
          'denied.txt',
          denied,
          order + ': ordinary remains usable after Team unload',
        )
        const restored = await activateTeam(teamPackage.startTeam)
        const original = memberAgent.session.id
        const reopened = await restored('open', { ...target, member: memberId })
        assert.equal(reopened.sessionId, original)
        assert.equal((await previousTeam.request('show', target)).status, 403)
        const active = ctx.agents.get(reopened.sessionId)
        await reads(ctx, active, 'src/note.txt', teamNote, order + ': member session reopens')
        await reads(ctx, guardAgent, 'src/allowed.txt', allowed, order + ': Guard still works')
        assert.equal((await fetchPage(active)).isError, true)
        assert.ok(!(await fetchPage(guardAgent)).isError)
      } else {
        const oldGuard = guardActivation
        const resume = () => oldGuard.reload(guardAgent.session.id)
        await closeGuard()
        assert.equal(guardActivation.owns(guardAgent), false, order + ': closed Guard releases ownership')
        await refuses(
          ctx,
          guardAgent,
          'src/allowed.txt',
          allowed,
          order + ': closed Guard revokes old access',
        )
        await reads(
          ctx,
          memberAgent,
          'src/note.txt',
          teamNote,
          order + ': Team remains usable after Guard unload',
        )
        assert.ok(
          toolNames(ctx, teamAgent).some(name => teamOnly.includes(name)),
          order + ': Team tools survive Guard unload',
        )
        await reads(
          ctx,
          ordinary.agent,
          'denied.txt',
          denied,
          order + ': ordinary remains usable after Guard unload',
        )
        assert.throws(resume, /closed/)
        guardStop = undefined
        const nextGuard = await createGuard(true)
        assert.equal(guardActivation.owns(guardAgent), false)
        assert.throws(resume, /closed/)
        assert.equal((await fetchPage(guardAgent)).isError, true)
        assert.ok(!(await fetchPage(nextGuard)).isError)
        await reads(ctx, nextGuard, 'src/allowed.txt', allowed, order + ': active after reinstall')
        assert.ok(!(await search(memberAgent)).isError)
      }
    } finally {
      try {
        for (const created of agents.reverse()) await created.dispose()
      } finally {
        try {
          await closeGuard()
        } finally {
          await rm(await requireHome(guardWorkspace), { recursive: true })
        }
      }
    }
  })
}

async function loadProduct(product, roots) {
  const home = await newHome('dual-' + product)
  const record = { home }
  roots.push(record)
  const { root, hash } = await buildProduct(product, home)
  Object.assign(record, { product, root, hash })
  return import(pathToFileURL(join(root, 'dist', 'index.mjs')).href)
}

test('both formal packages coexist in either activation order and one-sided unload leaves the other usable', async t => {
  const roots = []
  try {
    const guard = await loadProduct('guard', roots)
    const team = await loadProduct('team', roots)
    await exercise('team-first', guard, team)
    await exercise('guard-first', guard, team)
    for (const { product, hash } of roots) t.diagnostic(product + ' SHA-256 ' + hash)
  } finally {
    for (const { home, root } of roots) {
      const safe = await requireHome(home)
      if (root) {
        assert.ok(root.startsWith(safe + '/'))
        for (const dir of [dirname(root), root, join(root, 'dist')]) await chmod(dir, 0o700)
      }
      await rm(safe, { recursive: true })
    }
  }
})
