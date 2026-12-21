/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"models","evidence":["test:pass"],"tests":[
  ["v040-r51-models-1","guard callbacks reject after stop and retry failed hook disposal","Rejected hooks stay closed, including after disposal failures"],
  ["v040-r51-models-2","guard callbacks reject wrong or unverifiable agent identities","Agent and owner identity must match before each model dispatch"],
  ["v040-r51-models-3","route replacements require current verified grants for the bound agent","Only live route grants can replace the session model selection"],
  ["v040-r51-models-4","guard rejects malformed or inexact targets before dispatch","Unverifiable or ambiguous routes never dispatch"],
  ["v040-r51-models-5","R5.1 enforces model routes before dispatch across guard lifetimes","The real host reaches only the explicitly verified provider and route"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { createModelGuard, createModelRouteGrant } from '../../../packages/dsh-adapter/src/models.ts'

function hookScope(dispose = () => undefined) {
  let handler
  let registrations = 0
  const scope = {
    on(event, listener) {
      registrations += 1
      assert.equal(event, 'agent/pre-step')
      assert.equal(typeof listener, 'function')
      handler = listener
      return dispose
    },
  }
  return {
    scope,
    registrations: () => registrations,
    invoke(event, next) {
      assert.equal(typeof handler, 'function')
      return handler(event, next)
    },
  }
}

test('guard callbacks reject after stop and retry failed hook disposal', async () => {
  const managed = { id: 'managed' }
  const allowed = { provider: 'primary', model: 'leader' }
  let disposals = 0
  const binding = hookScope(() => { disposals += 1 })
  const guard = createModelGuard(binding.scope, managed, [allowed])
  let advances = 0
  const next = () => { advances += 1; return 'advanced' }
  assert.equal(binding.invoke({ agent: managed, modelSelection: { ...allowed } }, next), 'advanced')
  assert.equal(advances, 1)

  await guard.stop()
  assert.equal(disposals, 1)
  assert.equal(guard.stopped, true)
  assert.deepEqual(binding.invoke({ agent: managed, modelSelection: { ...allowed } }, next), { kind: 'reject' })
  assert.equal(advances, 1)
  assert.equal(guard.allows(managed, allowed), false)

  const failure = new Error('hook disposal failed')
  let attempts = 0
  const failing = hookScope(() => {
    attempts += 1
    if (attempts === 1) throw failure
  })
  const retryable = createModelGuard(failing.scope, managed, [allowed])
  await assert.rejects(retryable.stop(), error => error === failure)
  assert.equal(attempts, 1)
  assert.equal(retryable.stopped, true)
  assert.deepEqual(failing.invoke({ agent: managed, modelSelection: allowed }, next), { kind: 'reject' })
  assert.equal(advances, 1)
  await retryable.stop()
  assert.equal(attempts, 2)
  await retryable.stop()
  assert.equal(attempts, 2)

  const asyncFailure = new Error('async hook disposal failed')
  let asyncAttempts = 0
  const asyncFailing = hookScope(() => {
    asyncAttempts += 1
    return asyncAttempts === 1 ? Promise.reject(asyncFailure) : Promise.resolve()
  })
  const asyncRetryable = createModelGuard(asyncFailing.scope, managed, [allowed])
  await assert.rejects(asyncRetryable.stop(), error => error === asyncFailure)
  assert.equal(asyncAttempts, 1)
  assert.equal(asyncRetryable.stopped, true)
  await asyncRetryable.stop()
  assert.equal(asyncAttempts, 2)

  assert.throws(() => createModelGuard({ on() { return undefined } }, managed, [allowed]), TypeError)
  assert.throws(() => createModelGuard({}, managed, [allowed]), TypeError)
})

test('guard callbacks reject wrong or unverifiable agent identities', () => {
  const managed = { id: 'managed' }
  const clone = { id: 'managed' }
  const allowed = { provider: 'primary', model: 'leader' }
  const binding = hookScope()
  const guard = createModelGuard(binding.scope, managed, [allowed])
  let advances = 0
  const next = () => { advances += 1; return 'advanced' }
  for (const event of [
    { agent: clone, modelSelection: allowed },
    { modelSelection: allowed },
    null,
    42,
    [],
  ]) {
    assert.deepEqual(binding.invoke(event, next), { kind: 'reject' })
  }
  const unreadable = {}
  Object.defineProperty(unreadable, 'agent', {
    get() { throw new Error('unreadable agent') },
  })
  assert.deepEqual(binding.invoke(unreadable, next), { kind: 'reject' })
  assert.equal(advances, 0)
  assert.equal(guard.allows(clone, allowed), false)
  assert.equal(guard.allows(managed, allowed), true)
})

test('route replacements require current verified grants for the bound agent', async () => {
  const managed = { id: 'managed' }
  const other = { id: 'other' }
  const initial = { provider: 'primary', model: 'leader' }
  const replacement = { provider: 'secondary', model: 'member' }
  const binding = hookScope()
  const guard = createModelGuard(binding.scope, managed, [initial])

  const first = createModelRouteGrant(managed, 1, [replacement])
  assert.equal(guard.replace(first), true)
  assert.equal(guard.allows(managed, replacement), true)
  assert.equal(guard.allows(managed, initial), false)

  assert.equal(guard.replace(createModelRouteGrant(managed, 1, [initial])), false)
  assert.equal(guard.replace({ agent: managed, revision: 99, routes: [initial] }), false)
  assert.equal(guard.replace(createModelRouteGrant(other, 2, [initial])), false)
  assert.equal(guard.allows(managed, replacement), true)
  assert.equal(guard.allows(managed, initial), false)

  const second = createModelRouteGrant(managed, 2, [initial])
  assert.equal(guard.replace(second), true)
  assert.equal(guard.replace(first), false)
  assert.equal(guard.allows(managed, initial), true)
  assert.equal(guard.allows(managed, replacement), false)

  assert.throws(() => createModelRouteGrant(managed, -1, [initial]), TypeError)
  assert.throws(() => createModelRouteGrant(managed, 1.5, [initial]), TypeError)
  assert.throws(() => createModelRouteGrant(managed, 3, [{ provider: 'primary', model: ' ' }]), TypeError)
  assert.throws(() => createModelRouteGrant(managed, 3, [{ provider: 'primary', model: 7 }]), TypeError)
  assert.throws(() => createModelRouteGrant(managed, 3, null), TypeError)
  assert.throws(
    () => createModelGuard(hookScope().scope, managed, createModelRouteGrant(other, 1, [initial])),
    TypeError,
  )

  await guard.stop()
  assert.equal(guard.replace(createModelRouteGrant(managed, 3, [replacement])), false)
  assert.equal(guard.allows(managed, initial), false)
})

test('guard rejects malformed or inexact targets before dispatch', () => {
  const managed = { id: 'managed' }
  const allowed = { provider: 'primary', model: 'leader' }
  const binding = hookScope()
  const guard = createModelGuard(binding.scope, managed, [allowed])
  let advances = 0
  const next = () => { advances += 1; return 'advanced' }
  const throwingSelection = new Proxy({}, {
    get() { throw new Error('unreadable target') },
  })
  const malformed = [
    null,
    undefined,
    {},
    { provider: 'primary' },
    { model: 'leader' },
    { provider: '', model: 'leader' },
    { provider: 'primary', model: ' ' },
    { provider: 7, model: 'leader' },
    { provider: 'primary', model: ['leader'] },
    ['primary', 'leader'],
    throwingSelection,
    { provider: 'primary', model: 'alternate' },
    { provider: 'secondary', model: 'leader' },
    { provider: 'PRIMARY', model: 'leader' },
    { provider: ' primary ', model: 'leader' },
  ]
  for (const modelSelection of malformed) {
    assert.deepEqual(binding.invoke({ agent: managed, modelSelection }, next), { kind: 'reject' })
    assert.equal(guard.allows(managed, modelSelection), false)
  }
  assert.deepEqual(binding.invoke({ agent: managed }, next), { kind: 'reject' })
  assert.deepEqual(
    binding.invoke({ agent: managed, modelSelection: { ...allowed } }, undefined),
    { kind: 'reject' },
  )
  assert.equal(advances, 0)
  assert.equal(guard.allows({ id: 'stale' }, allowed), false)
  assert.equal(guard.allows(null, allowed), false)
  assert.equal(binding.invoke({ agent: managed, modelSelection: { ...allowed } }, next), 'advanced')
  assert.equal(advances, 1)
})

test('R5.1 enforces model routes before dispatch across guard lifetimes', async () => {
  const previousHome = process.env.DSH_HOME
  const home = await newHome('host-models')
  process.env.DSH_HOME = home
  const servers = new Map()
  let ctx

  async function disposeContext() {
    const current = ctx
    ctx = undefined
    if (current !== undefined) await current.fiber.dispose()
  }

  try {
    const { Context } = load('@deepseek-ai/cordis')
    const { LlmAdapter, attributionHeaders, createUserMessage } = load('@deepseek-ai/dsh-llm')
    const persistence = load('@deepseek-ai/dsh-session-persistence-jsonl')
    const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = load('@deepseek-ai/dsh-agent-loop-testkit')
    const leaderDefault = { provider: 'primary', model: 'leader' }
    const memberDefault = { provider: 'secondary', model: 'member' }
    const override = { provider: 'primary', model: 'alternate' }
    const forbidden = { provider: 'forbidden', model: 'alternate' }
    const ordinaryDefault = { provider: 'forbidden', model: 'ordinary' }

    const received = []
    async function listen(server) {
      for (const port of portsOfBands(RC31_HOST.portBands)) {
        try {
          server.listen(port, '127.0.0.1')
          await once(server, 'listening')
          return
        } catch (error) {
          if (error.code !== 'EADDRINUSE') throw error
        }
      }
      throw new Error('No free rc31 model receiver port')
    }

    async function receiver(name) {
      const server = createServer(async (req, res) => {
        const entry = { receiver: name }
        received.push(entry)
        try {
          if (req.method !== 'POST' || req.url !== '/generate') throw new Error('Unexpected receiver request')
          let body = ''
          for await (const chunk of req) {
            body += chunk
            if (body.length >= 4096) throw new Error('Receiver request too large')
          }
          const { provider, model, sessionId } = JSON.parse(body)
          if (typeof provider !== 'string' || typeof model !== 'string' || typeof sessionId !== 'string') {
            throw new Error('Invalid receiver payload')
          }
          Object.assign(entry, { provider, model, sessionId, status: 200 })
          res.writeHead(200, { 'content-type': 'text/plain' }).end(name + '/' + model)
        } catch {
          res.writeHead(400).end()
        }
      })
      await listen(server)
      servers.set(name, server)
    }

    class LoopbackAdapter extends LlmAdapter {
      constructor(server) {
        super()
        this.url = 'http://127.0.0.1:' + server.address().port + '/generate'
      }

      async *stream({ provider, model, sessionId, signal }) {
        const response = await fetch(this.url, {
          method: 'POST',
          headers: attributionHeaders(),
          redirect: 'error',
          body: JSON.stringify({ provider, model, sessionId }),
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        })
        const text = await response.text()
        if (!response.ok) {
          yield { type: 'finish', reason: { kind: 'error', failure: { code: 'HTTP_' + response.status, status: response.status, message: 'receiver error' } } }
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

    async function mount() {
      const next = new Context()
      try {
        await mountAgentLoopTestDependencies(next, { systemPrompt: { includeRuntimeContext: false } })
        await next.plugin(persistence, { root: join(home, 'sessions') })
        await mountAgentLoopTestHarness(next)
        for (const [provider, server] of servers) next.llm.registerAdapter([provider], new LoopbackAdapter(server))
        return next
      } catch (error) {
        await next.fiber.dispose()
        throw error
      }
    }

    async function turn(agent, text, route) {
      const before = received.length
      const first = agent.session.snapshotEvents().length
      agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
      let timer
      try {
        await Promise.race([
          agent.whenIdle(),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Turn timed out: ' + text)), 10000) }),
        ])
      } finally {
        clearTimeout(timer)
      }
      const events = agent.session.snapshotEvents().slice(first)
      const captured = received.slice(before)
      if (route === null) {
        assert.deepEqual(captured, [], text + ': rejected before dispatch')
        assert.equal(events.find(event => event.type === 'turn/end')?.data.reason.kind, 'blocked', text)
        assert.equal(events.find(event => event.type === 'assistant/message'), undefined, text)
        return
      }
      assert.deepEqual(captured, [{
        receiver: route.provider,
        provider: route.provider,
        model: route.model,
        sessionId: agent.id,
        status: 200,
      }], text)
      assert.equal(events.find(event => event.type === 'turn/end')?.data.reason.kind, 'completed', text)
      const reply = events.find(event => event.type === 'assistant/message')
      assert.equal(reply?.data.message.content[0].text, route.provider + '/' + route.model, text)
    }

    ctx = await mount()
    const leaderId = 'leader-' + randomUUID()
    const memberId = 'member-' + randomUUID()
    const ungrantedId = 'ungranted-' + randomUUID()
    const ordinaryId = 'ordinary-' + randomUUID()
    const { agent: leader } = await ctx.agents.create({
      sessionId: leaderId, agentOptions: leaderDefault,
      setup(scope, agent) { createModelGuard(scope, agent, [leaderDefault, memberDefault]) },
    })
    let memberGuard
    const { agent: member } = await ctx.agents.create({
      sessionId: memberId, agentOptions: memberDefault,
      setup(scope, agent) { memberGuard = createModelGuard(scope, agent, [memberDefault]) },
    })
    const { agent: ungranted } = await ctx.agents.create({
      sessionId: ungrantedId, agentOptions: leaderDefault,
      setup(scope, agent) { createModelGuard(scope, agent, []) },
    })
    const { agent: ordinary } = await ctx.agents.create({
      sessionId: ordinaryId, agentOptions: ordinaryDefault,
      setup() {},
    })

    await turn(leader, 'Leader default', leaderDefault)
    await turn(member, 'Member default', memberDefault)
    await turn(ungranted, 'New member must not fall back to its default', null)
    await turn(ordinary, 'Ordinary default is independent', ordinaryDefault)
    leader.model.select(memberDefault)
    await turn(leader, 'Leader permitted switch', memberDefault)

    const memberGrant = createModelRouteGrant(member, 1, [override])
    assert.equal(memberGuard.replace(memberGrant), true)
    await turn(member, 'Revoked member default must not dispatch', null)
    member.model.select(override)
    await turn(member, 'Replacement member route', override)
    assert.equal(memberGuard.replace(createModelRouteGrant(member, 2, [])), true)
    assert.equal(memberGuard.replace(memberGrant), false)
    await turn(member, 'Revoked replacement route must not dispatch', null)
    await turn(ordinary, 'Ordinary survives member revocation', ordinaryDefault)

    leader.model.select(forbidden)
    await Promise.all([
      ctx.sessions.flush(leader.session),
      ctx.sessions.flush(member.session),
      ctx.sessions.flush(ordinary.session),
    ])
    const staleMemberGuard = memberGuard
    await disposeContext()

    ctx = await mount()
    let freshMemberGuard
    const { agent: restoredMember } = await ctx.agents.resume({
      resumeSessionId: memberId, agentOptions: memberDefault,
      setup(scope, agent) { freshMemberGuard = createModelGuard(scope, agent, [memberDefault, override]) },
    })
    const { agent: restoredLeader } = await ctx.agents.resume({
      resumeSessionId: leaderId, agentOptions: leaderDefault,
      setup(scope, agent) { createModelGuard(scope, agent, [leaderDefault, memberDefault]) },
    })
    const { agent: restoredOrdinary } = await ctx.agents.resume({
      resumeSessionId: ordinaryId, agentOptions: ordinaryDefault,
      setup() {},
    })
    assert.notEqual(restoredMember, member)
    assert.equal(staleMemberGuard.allows(restoredMember, override), false)
    await staleMemberGuard.stop()
    assert.equal(staleMemberGuard.stopped, true)
    assert.equal(staleMemberGuard.allows(member, override), false)
    assert.ok(freshMemberGuard)
    assert.equal(freshMemberGuard.allows(restoredMember, override), true)
    assert.equal(freshMemberGuard.allows(member, memberDefault), false)
    assert.equal(freshMemberGuard.allows(member, override), false)
    assert.equal(freshMemberGuard.allows(restoredMember, forbidden), false)

    await turn(restoredMember, 'Restored member retains its permitted selection', override)
    restoredMember.model.select(memberDefault)
    await turn(restoredMember, 'Fresh guard permits member default', memberDefault)
    restoredMember.model.select(forbidden)
    await turn(restoredMember, 'Fresh guard rejects forbidden after stale stop', null)
    await turn(restoredLeader, 'Persisted unauthorized choice must not fall back', null)
    restoredLeader.model.select(leaderDefault)
    await turn(restoredLeader, 'Leader resumes only after an allowed selection', leaderDefault)
    await turn(restoredOrdinary, 'Ordinary remains independent after remount', ordinaryDefault)

    const counts = Object.fromEntries(
      [...servers.keys()].map(name => [name, received.filter(entry => entry.receiver === name).length]),
    )
    assert.deepEqual(counts, { primary: 4, secondary: 3, forbidden: 3 })
  } finally {
    try {
      await disposeContext()
    } finally {
      try {
        await Promise.allSettled([...servers.values()].map(server => server[Symbol.asyncDispose]()))
      } finally {
        try {
          await rm(await requireHome(home), { recursive: true })
        } finally {
          if (previousHome === undefined) delete process.env.DSH_HOME
          else process.env.DSH_HOME = previousHome
        }
      }
    }
  }
})
