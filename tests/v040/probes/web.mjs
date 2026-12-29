// R0.3 exercises the native tools in two production AgentLoop sessions.
// The switch and binding checks here are probe fixtures for the later G test.
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'

assert.deepEqual(process.argv.slice(2), ['--host', 'rc31'])
process.env.TEAM_TEST_HOST = 'rc31'
const home = await newHome('web')
process.env.DSH_HOME = home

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
  throw new Error('No free rc31 receiver port')
}

async function probe() {
  await import('../../next-host/host-loader.mjs')
  await import('../../next-host/host-version-guard.mjs')
  const { Context } = await import('@deepseek-ai/cordis')
  const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = await import('@deepseek-ai/dsh-agent-loop-testkit')
  const { WebRuntime } = await import('@deepseek-ai/dsh-web')
  const toolWeb = await import('@deepseek-ai/dsh-tool-web')
  const httpFetch = await import('@deepseek-ai/dsh-web-fetch-http')

  const ctx = new Context()
  const requests = []
  const delegates = []
  const grants = new Map()
  const invocation = new AsyncLocalStorage()
  const hiddenCalls = []
  const hostFailures = []
  let bindingRefusals = 0
  let searchAvailable = true
  const receiver = createServer((req, res) => {
    requests.push(req.url)
    if (req.url === '/wait') return
    res.setHeader('content-type', 'text/plain')
    res.end(req.url === '/large' ? 'large-a-' + 'x'.repeat(1024 * 128) : 'received ' + req.url)
  })

  // The native tool body captures ctx.web. Bind the actual method and service
  // to this invocation, and count only calls entering the real WebRuntime.
  class ObservedWeb extends WebRuntime {
    owner = Symbol()
    async forward(name, execute) {
      const call = invocation.getStore()
      if (!call?.grant || grants.get(call.agent) !== call.grant || call.grant.agent !== call.agent
        || call.grant.owner !== this.owner || call.name !== name || call.grant.name !== name
        || call.grant.definition !== call.definition) {
        bindingRefusals++
        throw new Error('web binding refused')
      }
      delegates.push(call.agent.id + '/' + name)
      try { return await execute() } catch (error) {
        hostFailures.push(error.code)
        throw error
      }
    }
    search(...args) { return this.forward('web_search', () => super.search(...args)) }
    fetch(...args) { return this.forward('web_fetch', () => super.fetch(...args)) }
  }

  try {
    const port = await listen(receiver)
    const origin = 'http://127.0.0.1:' + port
    await mountAgentLoopTestDependencies(ctx, { systemPrompt: { includeRuntimeContext: false } })
    await ctx.plugin(ObservedWeb, { searchProvider: 'local-search', fetchProvider: 'http' })
    ctx.web.registerSearchProvider({
      id: 'local-search', available: () => searchAvailable,
      async search({ query }, signal) {
        const response = await fetch(origin + '/search?q=' + encodeURIComponent(query), { signal })
        return { content: await response.text(), sources: [], truncated: false }
      },
    })
    await ctx.plugin(httpFetch, { timeoutMs: 1500 })
    await ctx.plugin(toolWeb, {})
    const harness = await mountAgentLoopTestHarness(ctx)
    const a = await harness.create('web-a', {}, { cwd: home })
    const b = await harness.create('web-b', {}, { cwd: home })
    assert.notEqual(a.session, b.session)

    const definitions = new Map(['web_search', 'web_fetch'].map(name => [name, ctx.tools.get(name, a)]))
    function bind(agent, name) {
      const definition = definitions.get(name)
      assert(definition && definition === ctx.tools.get(name, agent))
      grants.set(agent, { agent, owner: ctx.web.owner, name, definition })
      const dispose = agent.ctx.tools.restrict({ allow: [name] })
      assert.deepEqual(ctx.tools.getAll(agent).map(tool => tool.name), [name])
      return dispose
    }
    ctx.on('tools/execute', (exec, next) => invocation.run({
      agent: exec.agent, name: exec.name, definition: exec.definition, grant: grants.get(exec.agent),
    }, next))
    const unbindA = bind(a, 'web_search')
    const unbindB = bind(b, 'web_fetch')

    let serial = 0
    async function call(agent, name, args) {
      const batch = await ctx.tools.execute({
        agent, signal: AbortSignal.timeout(5000),
        calls: [{ type: 'tool-call', id: 'call-' + ++serial, name, arguments: JSON.stringify(args) }],
      })
      return batch.results[0].result
    }
    const search = { queries: ['alpha'] }
    const page = { url: origin + '/page' }
    async function denied(agent, name, args, hidden = true) {
      const before = [delegates.length, requests.length]
      const result = await call(agent, name, args)
      assert.equal(result.isError, true)
      if (hidden) {
        assert.equal(result.error.info.code, 'UNKNOWN_TOOL')
        hiddenCalls.push(agent.id + '/' + name)
      } else assert.match(result.error.message, /web binding refused/)
      assert.deepEqual([delegates.length, requests.length], before)
    }

    const s = await call(a, 'web_search', search)
    assert.equal(s.value?.content, 'received /search?q=alpha')
    const f = await call(b, 'web_fetch', page)
    assert.equal(f.value?.body.content, 'received /page')
    assert.deepEqual(requests, ['/search?q=alpha', '/page'])
    assert.deepEqual(delegates, ['web-a/web_search', 'web-b/web_fetch'])
    await denied(a, 'web_fetch', page)
    await denied(b, 'web_search', search)

    const binding = grants.get(b)
    const faults = [{ agent: a }, { owner: Symbol() }, { name: 'web_search' }, { definition: definitions.get('web_search') }]
    for (const fault of faults) {
      grants.set(b, { ...binding, ...fault })
      await denied(b, 'web_fetch', page, false)
    }
    grants.delete(b)
    await denied(b, 'web_fetch', page, false)
    grants.set(b, binding)
    // A later dispatch wrapper replaces an otherwise identical grant in flight.
    const removeRace = ctx.on('tools/execute', (_, next) => {
      grants.set(b, { ...binding })
      return next()
    })
    await denied(b, 'web_fetch', page, false)
    await removeRace()
    await unbindA()
    await unbindB()
    bind(a, 'web_fetch')
    bind(b, 'web_search')
    await denied(a, 'web_search', search)
    await denied(b, 'web_fetch', page)
    const [large, other] = await Promise.all([
      call(a, 'web_fetch', { url: 'http://localhost:' + port + '/large' }),
      call(b, 'web_search', { queries: ['beta'] }),
    ])
    assert.equal(large.value?.truncated, true)
    assert(large.value.body.content.startsWith('large-a-'))
    assert.equal(other.value?.content, 'received /search?q=beta')
    assert.deepEqual(requests.slice(2).sort(), ['/large', '/search?q=beta'])
    assert.deepEqual(delegates.slice(2).sort(), ['web-a/web_fetch', 'web-b/web_search'])

    // Host refusal, first at native provider selection and then in the native
    // HTTP transport. Neither should issue a request to the receiver.
    searchAvailable = false
    const unavailable = await call(b, 'web_search', search)
    assert.equal(unavailable.error?.info.code, 'WEB_PROVIDER_CONFIGURED_UNAVAILABLE')
    const blocked = await call(a, 'web_fetch', { url: origin.replace('://', '://fixture@') + '/page' })
    assert.equal(blocked.error?.info.code, 'WEB_BLOCKED_URL')
    assert.deepEqual(delegates.slice(4), ['web-b/web_search', 'web-a/web_fetch'])
    assert.equal(requests.length, 4)
    assert.deepEqual(hostFailures, ['WEB_PROVIDER_CONFIGURED_UNAVAILABLE', 'WEB_BLOCKED_URL'])

    const timeout = await call(a, 'web_fetch', { url: origin + '/wait' })
    assert.equal(timeout.error?.info.code, 'WEB_FETCH_TIMEOUT')
    assert.deepEqual(requests.slice(4), ['/wait'])
    assert.deepEqual(delegates.slice(6), ['web-a/web_fetch'])
    assert.equal(hostFailures[2], 'WEB_FETCH_TIMEOUT')
    await assert.rejects(ctx.web.fetch(page), /web binding refused/)
    assert.equal(delegates.length, 7)
    assert.equal(requests.length, 5)
    assert.equal(bindingRefusals, 7)
    return { probe: 'web', host: RC31_HOST.version, port, delegates, requests, hiddenCalls, bindingRefusals, hostFailures }
  } finally {
    try { await ctx.fiber.dispose() } finally {
      if (receiver.listening) await receiver[Symbol.asyncDispose]()
    }
  }
}

let report
try { report = await probe() } finally { await rm(await requireHome(home), { recursive: true }) }
console.log(JSON.stringify(report))
