/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R3.2","variant":"activation","evidence":["test:pass"],"tests":[["v040-r32-activation","production guard activation isolates native Web tools and reloads trust","a trusted empty policy hides every native tool; unchanged reload keeps grants, a changed policy challenges and revokes peer activations, and acceptance grants only declared read, web_search, and web_fetch keys with real fixture-server dispatch and zero dispatch when denied or absent"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { activateGuard } from '../../../packages/session-guard/src/index.ts'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const details = (cwd, preset) => ({
  sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: preset },
})
const payload = result => typeof result.value === 'object' && result.value !== null ? result.value : {}

const EMPTY_POLICY = `version: 1
tools: {}
`
const SEARCH_POLICY = `version: 1
tools:
  web_search:
    web: allow
`
const READ_FETCH_POLICY = `version: 1
tools:
  read:
    read:
      allow: [data]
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

function visible(ctx, agent) {
  return ctx.tools.getAll(agent).map(tool => tool.name).sort()
}

function assertTools(ctx, agent, expected, label) {
  assert.deepEqual(visible(ctx, agent), [...expected].sort(), label + ': visible native tools')
  for (const name of ['read', 'web_search', 'web_fetch']) {
    if (expected.includes(name)) assert.ok(ctx.tools.get(name, agent), label + ': missing ' + name)
    else assert.equal(ctx.tools.get(name, agent), undefined, label + ': exposed absent or denied ' + name)
  }
}

let serial = 0
async function callTool(ctx, agent, name, args) {
  const batch = await ctx.tools.execute({
    agent, signal: AbortSignal.timeout(3000),
    calls: [{ type: 'tool-call', id: 'activation-' + (++serial), name, arguments: JSON.stringify(args) }],
  })
  assert.equal(batch.results.length, 1, 'one tool result expected')
  return batch.results[0].result
}

async function dispatched(ctx, agent, name, args, observer, requests, path, label) {
  const delegates = observer.delegates.length, received = requests.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, false, label + ': ' + (result.error?.message ?? 'failed'))
  assert.deepEqual(observer.delegates.slice(delegates), [name], label + ': native dispatch count')
  assert.deepEqual(requests.slice(received), [path], label + ': fixture request')
  return result
}

async function denied(ctx, agent, name, args, observer, requests, label) {
  const delegates = observer.delegates.length, received = requests.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, true, label + ': must fail')
  assert.equal(observer.delegates.length, delegates, label + ': native service entered')
  assert.equal(requests.length, received, label + ': fixture server reached')
}

async function reads(ctx, agent, file, expected, label) {
  const result = await callTool(ctx, agent, 'read', { file_path: file })
  assert.equal(result.isError, false, label + ': ' + (result.error?.message ?? 'failed'))
  assert.equal(result.value.lines.map(line => line.text).join('\n'), expected, label)
}

async function installHost(ctx, home, origin, observer) {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })

  const webRequire = createRequire(load.resolve('@deepseek-ai/dsh-tool-web'))
  const { WebRuntime } = webRequire('@deepseek-ai/dsh-web')
  class ObservedWeb extends WebRuntime {
    search(...args) { observer.delegates.push('web_search'); return super.search(...args) }
    fetch(...args) { observer.delegates.push('web_fetch'); return super.fetch(...args) }
  }
  await ctx.plugin(ObservedWeb, { searchProvider: 'local-search', fetchProvider: 'http' })
  const web = ctx.web
  if (!web) throw new Error('missing host web service')
  web.registerSearchProvider({
    id: 'local-search', available: () => true,
    async search({ query }, signal) {
      const response = await fetch(origin + '/search?q=' + encodeURIComponent(query), signal ? { signal } : {})
      return { content: await response.text(), sources: [], truncated: false }
    },
  })
  await ctx.plugin(load('@deepseek-ai/dsh-web-fetch-http'), { timeoutMs: 1500 })
  const toolWeb = load('@deepseek-ai/dsh-tool-web')
  ctx.loader.builtins.webTools = toolWeb
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({
    id: 'standard', plugins: [
      { id: 'native', name: 'cordis:read', config: readOnly },
      { id: 'native-web', name: 'cordis:webTools', config: {} },
    ],
  })

  const workspaceRegistry = createRequire(load.resolve('@deepseek-ai/dsh-agent'))('@deepseek-ai/dsh-workspace')
  const storage = name => createRequire(new URL(
    '../../../' + RC31_HOST.treeRel + '/packages/storage/' + name + '/package.json', import.meta.url,
  ))('@deepseek-ai/dsh-' + name)
  await ctx.plugin(storage('storage').default)
  await ctx.plugin(storage('storage-sqlite'), { path: join(home, 'workspace.sqlite') })
  await ctx.plugin(storage('storage-domain'), { backend: 'sqlite' })
  await ctx.plugin(workspaceRegistry.default ?? workspaceRegistry)
}

async function addWorkspace(ctx, path) {
  const registry = ctx.workspaceRegistry
  assert.ok(registry && typeof registry.create === 'function', 'real workspace registry must be mounted')
  await registry.create(path)
  assert.equal(registry.list().filter(root => root.path === path).length, 1, 'workspace root must be registered')
}

async function createAgent(ctx, cwd, preset) {
  const created = await ctx.agents.create({
    ...details(cwd, preset),
    async setup(scope) { await ctx.agentPresets.mount(scope, preset) },
  })
  const root = ctx.workspaceRegistry.list().find(item => item.path === cwd)
  assert.ok(root && typeof root.attachSession === 'function', 'real workspace root must be available')
  await root.attachSession(created.agent.session.id)
  return created
}

test('production guard activation isolates native Web tools and reloads trust', { timeout: 20_000 }, async () => {
  const verify = () => assert.match(
    execFileSync(process.execPath, ['scripts/provision-next-host.mjs', '--host', 'rc31', '--verify'], { encoding: 'utf8' }),
    /NEXT-HOST-VERIFIED/,
  )
  verify()
  const envKeys = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']
  const previous = envKeys.map(key => [key, process.env[key]])
  const home = await newHome('ordinary-activation')
  const workspaceBase = await newHome('ordinary-activation-workspace')
  await chmod(home, 0o700)
  const managed = join(workspaceBase, 'managed')
  const note = 'trusted-note-' + randomUUID()
  const observer = { delegates: [] }
  const requests = []
  const server = createServer((req, res) => {
    const path = req.url ?? ''
    requests.push(path)
    res.setHeader('content-type', 'text/plain')
    res.end('received ' + path)
  })
  const agents = []
  let activation
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  try {
    Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
    await Promise.all([
      mkdir(join(managed, 'data'), { recursive: true }),
      mkdir(join(managed, '.dsh-guard'), { recursive: true }),
    ])
    await writeFile(join(managed, 'data', 'note.txt'), note)
    const policyPath = join(managed, '.dsh-guard', 'policy.yaml')
    await writeFile(policyPath, EMPTY_POLICY)
    await listen(server)
    const address = server.address()
    assert.ok(address && typeof address === 'object')
    const origin = 'http://127.0.0.1:' + address.port

    await installHost(ctx, home, origin, observer)
    await addWorkspace(ctx, managed)
    activation = await activateGuard(ctx, {
      home, user: String(process.geteuid()), hostId: randomUUID(), workspaces: () => ctx.workspaceRegistry.list(),
    })
    const a = await createAgent(ctx, managed, activation.id)
    agents.push(a)
    const b = await createAgent(ctx, managed, activation.id)
    agents.push(b)
    const aid = a.agent.session.id, bid = b.agent.session.id

    const first = activation.begin(aid)
    assert.ok(first, 'first empty-policy activation requires user confirmation')
    activation.accept(aid, first)
    assert.equal(activation.owns(a.agent), true, 'accepted empty policy owns session A')
    assertTools(ctx, a.agent, [], 'empty policy A')
    assert.equal(activation.begin(bid), undefined, 'trusted empty policy reuses confirmation for session B')
    assert.equal(activation.owns(b.agent), true, 'trusted empty policy owns session B')
    assertTools(ctx, b.agent, [], 'empty policy B')
    await denied(ctx, a.agent, 'web_search', { queries: ['empty'] }, observer, requests, 'empty policy search')
    await denied(ctx, a.agent, 'web_fetch', { url: origin + '/empty' }, observer, requests, 'empty policy fetch')
    await denied(ctx, a.agent, 'read', { file_path: 'data/note.txt' }, observer, requests, 'empty policy read')
    assert.equal(activation.reload(aid), undefined, 'unchanged empty policy reload keeps grants')
    assert.equal(activation.owns(a.agent), true, 'unchanged reload keeps session A')
    assertTools(ctx, a.agent, [], 'empty policy after unchanged reload')

    await writeFile(policyPath, SEARCH_POLICY)
    const searchChallenge = activation.reload(aid)
    assert.ok(searchChallenge, 'changed policy reload requires confirmation')
    assert.equal(activation.owns(a.agent), false, 'reload revokes session A while confirmation is pending')
    assert.equal(activation.owns(b.agent), false, 'policy change revokes peer activation B')
    await denied(ctx, a.agent, 'web_search', { queries: ['pending'] }, observer, requests, 'pending challenge must not inherit search')
    await denied(ctx, b.agent, 'web_search', { queries: ['peer'] }, observer, requests, 'revoked peer must not inherit search')

    activation.accept(aid, searchChallenge)
    assert.equal(activation.owns(a.agent), true, 'accepted search policy owns session A')
    assertTools(ctx, a.agent, ['web_search'], 'search policy A')
    const searched = await dispatched(
      ctx, a.agent, 'web_search', { queries: ['alpha'] }, observer, requests, '/search?q=alpha', 'allowed native search',
    )
    assert.equal(payload(searched).content, 'received /search?q=alpha', 'search result must come from fixture')
    await denied(ctx, a.agent, 'web_fetch', { url: origin + '/hidden' }, observer, requests, 'absent web_fetch must not dispatch')
    await denied(ctx, a.agent, 'read', { file_path: 'data/note.txt' }, observer, requests, 'absent read must not execute')
    assert.equal(activation.owns(b.agent), false, 'peer activation stays revoked until its own reload')
    assert.equal(activation.reload(bid), undefined, 'trusted search revision reuses confirmation on peer reload')
    assert.equal(activation.owns(b.agent), true, 'peer receives fresh search grants after reload')
    assertTools(ctx, b.agent, ['web_search'], 'search policy B')

    await writeFile(policyPath, READ_FETCH_POLICY)
    const fetchChallenge = activation.reload(aid)
    assert.ok(fetchChallenge, 'second policy change requires fresh confirmation')
    assert.equal(activation.owns(a.agent), false, 'second reload revokes session A grants')
    assert.equal(activation.owns(b.agent), false, 'second policy change revokes peer activation B')
    activation.accept(aid, fetchChallenge)
    assert.equal(activation.owns(a.agent), true, 'accepted read/fetch policy owns session A')
    assert.equal(activation.owns(b.agent), false, 'peer remains revoked until reloaded for the new revision')
    assertTools(ctx, a.agent, ['read', 'web_fetch'], 'read/fetch policy A')
    await reads(ctx, a.agent, 'data/note.txt', note, 'allowed native read')
    const fetched = await dispatched(
      ctx, a.agent, 'web_fetch', { url: origin + '/page' }, observer, requests, '/page', 'allowed native fetch',
    )
    assert.equal(payload(fetched).body?.content, 'received /page', 'fetch body must come from fixture')
    await denied(ctx, a.agent, 'web_search', { queries: ['denied'] }, observer, requests, 'explicitly denied web_search must not dispatch')
    assert.equal(activation.reload(bid), undefined, 'new trusted revision reuses confirmation on peer reload')
    assert.equal(activation.owns(b.agent), true, 'peer receives fresh read/fetch grants')
    assertTools(ctx, b.agent, ['read', 'web_fetch'], 'read/fetch policy B')
    await reads(ctx, b.agent, 'data/note.txt', note, 'peer allowed native read')
  } finally {
    await Promise.allSettled(agents.map(agent => agent.dispose()))
    try { await activation?.close() } catch {}
    try {
      await ctx.fiber.dispose()
    } finally {
      try {
        if (server.listening) {
          server.closeAllConnections()
          await server[Symbol.asyncDispose]()
        }
      } finally {
        for (const [key, value] of previous) {
          if (value === undefined) delete process.env[key]
          else process.env[key] = value
        }
        try {
          verify()
        } finally {
          try {
            await rm(await requireHome(home), { recursive: true })
          } finally {
            await rm(await requireHome(workspaceBase), { recursive: true })
          }
        }
      }
    }
  }
})
