// R0.3 uses role fixtures. AgentLoop, model selection, session persistence
// and retry are rc31 services. Test adapters forward to loopback receivers.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'

assert.deepEqual(process.argv.slice(2), ['--host', 'rc31'])
process.env.TEAM_TEST_HOST = 'rc31'
const home = await newHome('model-route')
process.env.DSH_HOME = home
const leaderDefault = { provider: 'primary', model: 'leader' }
const memberDefault = { provider: 'secondary', model: 'member' }
const override = { provider: 'primary', model: 'alternate' }
const forbidden = { provider: 'forbidden', model: 'alternate' }
const received = []
const servers = new Map()
let failOnce = false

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

async function receiver(name) {
  const server = createServer(async (req, res) => {
    const attempt = { receiver: name }
    received.push(attempt)
    try {
      assert.equal(req.method, 'POST')
      assert.equal(req.url, '/generate')
      let body = ''
      for await (const chunk of req) {
        body += chunk
        assert(body.length < 4096)
      }
      const { provider, model, sessionId } = JSON.parse(body)
      const status = failOnce ? 503 : 200
      failOnce = false
      Object.assign(attempt, { provider, model, sessionId, status })
      res.writeHead(status).end(name + '/' + model)
    } catch {
      res.writeHead(400).end()
    }
  })
  await listen(server)
  servers.set(name, server)
}

async function probe() {
  await import('../../next-host/host-loader.mjs')
  await import('../../next-host/host-version-guard.mjs')
  const { Context } = await import('@deepseek-ai/cordis')
  const { LlmAdapter, attributionHeaders, createUserMessage } = await import('@deepseek-ai/dsh-llm')
  const persistence = await import('@deepseek-ai/dsh-session-persistence-jsonl')
  const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = await import('@deepseek-ai/dsh-agent-loop-testkit')

  class LoopbackAdapter extends LlmAdapter {
    constructor(server) {
      super()
      this.url = 'http://127.0.0.1:' + server.address().port + '/generate'
    }
    async *stream({ provider, model, sessionId, signal }) {
      const response = await fetch(this.url, {
        method: 'POST', headers: attributionHeaders(), redirect: 'error',
        body: JSON.stringify({ provider, model, sessionId }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      })
      const text = await response.text()
      if (!response.ok) {
        const failure = { code: 'HTTP_' + response.status, status: response.status, message: 'receiver error' }
        yield { type: 'finish', reason: { kind: 'error', failure } }
        return
      }
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: text.length } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }

  for (const provider of ['primary', 'secondary', 'forbidden']) await receiver(provider)
  const rejections = []
  let retries = 0
  let ctx
  async function mount() {
    ctx = new Context()
    await mountAgentLoopTestDependencies(ctx, { systemPrompt: { includeRuntimeContext: false } })
    await ctx.plugin(persistence, { root: join(home, 'sessions') })
    await mountAgentLoopTestHarness(ctx)
    for (const [name, server] of servers) ctx.llm.registerAdapter([name], new LoopbackAdapter(server))
    ctx.on('agent/request-error', async ({ failure }, next) => {
      if (failure.status !== 503 || retries !== 0) return next()
      retries++
      return { kind: 'retry' }
    })
  }

  function enforce(...allowed) {
    return (scope, subject) => {
      scope.on('agent/pre-step', async ({ agent, modelSelection }, next) => {
        const { provider, model } = modelSelection
        if (agent === subject && allowed.some(item => item.provider === provider && item.model === model)) return next()
        rejections.push({ sessionId: subject.id, provider, model })
        return { kind: 'reject' }
      })
    }
  }

  async function turn(agent, text, route, statuses = [200]) {
    const before = received.length
    const first = agent.session.snapshotEvents().length
    agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
    let timer
    try {
      await Promise.race([
        agent.whenIdle(),
        new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Turn timed out: ' + text)), 8000) }),
      ])
    } finally { clearTimeout(timer) }
    const events = agent.session.snapshotEvents().slice(first)
    const expected = route ? statuses.map(status => ({
      receiver: route.provider, ...route, sessionId: agent.id, status,
    })) : []
    assert.deepEqual(received.slice(before), expected, text)
    assert.equal(events.find(event => event.type === 'turn/end')?.data.reason.kind, route ? 'completed' : 'blocked')
    const reply = events.find(event => event.type === 'assistant/message')
    if (route) assert.equal(reply?.data.message.content[0].text, route.provider + '/' + route.model)
    else assert.equal(reply, undefined)
  }

  try {
    await mount()
    const { agent: leader } = await ctx.agents.create({
      sessionId: 'leader', agentOptions: leaderDefault, setup: enforce(leaderDefault, memberDefault),
    })
    const { agent: member } = await ctx.agents.create({
      sessionId: 'member', agentOptions: memberDefault, setup: enforce(memberDefault, override),
    })
    const { agent: unapproved } = await ctx.agents.create({
      sessionId: 'no-grant', agentOptions: leaderDefault, setup: enforce(),
    })
    assert.equal(received.length, 0)
    await turn(leader, 'Leader default', leaderDefault)
    await turn(member, 'Member default', memberDefault)
    member.model.select(override)
    await turn(member, 'Allowed override', override)
    await turn(unapproved, 'No grant cannot fall back to the default', null)
    member.model.select(forbidden)
    await turn(member, 'Forbidden provider', null)
    member.model.select(leaderDefault)
    await turn(member, 'Wrong model on an allowed provider', null)
    member.model.select(override)
    await turn(member, 'Next step after refusal', override)
    leader.model.select(memberDefault)
    await turn(leader, 'User switch', memberDefault)

    // Persist a pending but unauthorized choice alongside a valid last-used route.
    leader.model.select(forbidden)
    await ctx.sessions.flush(leader.session)
    await ctx.sessions.flush(member.session)
    await ctx.fiber.dispose()
    await mount()
    const { agent: restored } = await ctx.agents.resume({
      resumeSessionId: 'member', agentOptions: memberDefault, setup: enforce(memberDefault, override),
    })
    assert.notEqual(restored, member)
    await turn(restored, 'Restored choice', override)
    const { agent: pending } = await ctx.agents.resume({
      resumeSessionId: 'leader', agentOptions: leaderDefault, setup: enforce(leaderDefault, memberDefault),
    })
    await turn(pending, 'Unauthorized choice after restart', null)
    failOnce = true
    await turn(restored, 'Transient HTTP failure', override, [503, 200])
    assert.equal(retries, 1)
    assert.deepEqual(rejections, [
      { sessionId: 'no-grant', ...leaderDefault }, { sessionId: 'member', ...forbidden },
      { sessionId: 'member', ...leaderDefault }, { sessionId: 'leader', ...forbidden },
    ])
    const counts = Object.fromEntries([...servers.keys()].map(name => [name, received.filter(x => x.receiver === name).length]))
    assert.deepEqual(counts, { primary: 6, secondary: 2, forbidden: 0 })
    const ports = [...servers.values()].map(server => server.address().port)
    return { probe: 'model-route', host: RC31_HOST.version, ports, counts, received, rejections, retries }
  } finally {
    await ctx?.fiber.dispose()
  }
}

let report
try { report = await probe() } finally {
  try { await Promise.all([...servers.values()].map(server => server[Symbol.asyncDispose]())) }
  finally { await rm(await requireHome(home), { recursive: true }) }
}
console.log(JSON.stringify(report))
