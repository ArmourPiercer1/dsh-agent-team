/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"agents","evidence":["test:pass"],"tests":[["v040-r51-agents","R5.1 composes managed agents with trusted workspaces, distinct guarded instances and clean registration lifetimes","createAgent attaches real rc31 workspace memberships, blocks unauthorized routes before dispatch, denies missing or conflicting workspaces, resumes persisted sessions, stops stale guards on disposal and cleans failed setup using an in-memory synthetic model"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, rm } from 'node:fs/promises'
import { RC31_HOST } from '../../paths.mjs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import { createModelRouteGrant } from '../../../packages/dsh-adapter/src/models.ts'
import { createAgent, resumeAgent } from '../../../packages/runtime/src/composition/agents.ts'
import { registerManaged } from '../../../packages/runtime/src/composition/team.ts'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const readKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })
const ENV_KEYS = ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']

function bindingFor(agent) {
  const workspace = agent.session.header.cwd
  const subject = {
    host: 'rc31', session: agent.session.id, generation: 1, product: 'team',
    teamRoot: join(workspace, '.team'), role: 'leader',
  }
  const context = { subject, workspace, revision: 1 }
  const compiled = compilePolicy({
    context,
    backend: 'landlock',
    capabilities: [{ key: readKey, service: 'files', executor: 'fs', effects: ['read'] }],
    tools: [{
      key: readKey,
      hard: [{ source: 'deployment', rules: { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow' } }],
      template: { read: { allow: ['.'] } },
    }],
  })
  if (!compiled.ok) throw new Error('policy failed: ' + compiled.reason)
  return { context, snapshot: compiled.value, key: readKey, service: 'files' }
}

async function installHost(ctx, home) {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({
    id: 'standard',
    plugins: [{ id: 'native', name: 'cordis:read', config: readOnly }],
  })
  const workspaceRegistry = createRequire(load.resolve('@deepseek-ai/dsh-agent'))('@deepseek-ai/dsh-workspace')
  const storage = name => createRequire(new URL('../../../' + RC31_HOST.treeRel + '/packages/storage/' + name + '/package.json', import.meta.url))('@deepseek-ai/dsh-' + name)
  await ctx.plugin(storage('storage').default)
  await ctx.plugin(storage('storage-sqlite'), { path: join(home, 'workspace.sqlite') })
  await ctx.plugin(storage('storage-domain'), { backend: 'sqlite' })
  await ctx.plugin(workspaceRegistry.default ?? workspaceRegistry)
}

function workspaceRoot(ctx, path) {
  const matches = ctx.workspaceRegistry.list().filter(root => root.path === path)
  assert.equal(matches.length, 1, 'expected one workspace root for ' + path)
  return matches[0]
}

function membershipsFor(ctx, sessionId) {
  return ctx.workspaceRegistry.list().filter(root =>
    Array.isArray(root.sessionIds) && root.sessionIds.includes(sessionId))
}

function assertWorkspaceBound(ctx, sessionId, path, label) {
  const matches = membershipsFor(ctx, sessionId)
  assert.equal(matches.length, 1, label + ': session must belong to exactly one workspace root')
  assert.equal(matches[0].path, path, label + ': session must belong to its workspace root')
}

function sessionIdsAt(ctx, path) {
  return [...workspaceRoot(ctx, path).sessionIds]
}

test('R5.1 composes managed agents with trusted workspaces, distinct guarded instances and clean registration lifetimes', async () => {
  const previousEnv = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  const home = await newHome('host-agents')
  Object.assign(process.env, {
    HOME: home,
    TMPDIR: home,
    DSH_HOME: home,
    DSH_AGENTS_HOME: join(home, '.agents'),
  })
  const alpha = join(home, 'alpha')
  const beta = join(home, 'beta')
  const gamma = join(home, 'gamma')
  const ordinaryDir = join(home, 'ordinary')
  const unregistered = join(home, 'unregistered')
  let ctx

  try {
    await Promise.all([mkdir(alpha), mkdir(beta), mkdir(gamma), mkdir(ordinaryDir), mkdir(unregistered)])
    ctx = new (load('@deepseek-ai/cordis').Context)()
    await installHost(ctx, home)
    for (const root of [alpha, beta, gamma, ordinaryDir]) await ctx.workspaceRegistry.create(root)
    const { LlmAdapter, createUserMessage } = load('@deepseek-ai/dsh-llm')
    const received = []

    class OfflineAdapter extends LlmAdapter {
      async *stream({ provider, model, sessionId }) {
        received.push({ provider, model, sessionId })
        const text = provider + '/' + model
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: text.length } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }

    for (const provider of ['primary', 'secondary', 'ordinary']) {
      ctx.llm.registerAdapter([provider], new OfflineAdapter())
    }

    async function turn(agent, label) {
      const firstCalls = received.length
      const firstEvents = agent.session.snapshotEvents().length
      agent.followup(createUserMessage({ content: [{ type: 'text', text: label }], source: { kind: 'user' } }))
      let timer
      try {
        await Promise.race([
          agent.whenIdle(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('Turn timed out: ' + label)), 5000)
          }),
        ])
      } finally {
        clearTimeout(timer)
      }
      const events = agent.session.snapshotEvents().slice(firstEvents)
      const end = events.find(event => event.type === 'turn/end')
      const reply = events.find(event => event.type === 'assistant/message')
      return {
        sent: received.slice(firstCalls),
        reason: end?.data.reason.kind,
        reply: reply?.data.message.content[0].text,
      }
    }

    function assertDispatched(result, route, agent, label) {
      assert.deepEqual(result.sent, [{ provider: route.provider, model: route.model, sessionId: agent.id }], label)
      assert.equal(result.reason, 'completed', label)
      assert.equal(result.reply, route.provider + '/' + route.model, label)
    }

    function assertBlocked(result, label) {
      assert.deepEqual(result.sent, [], label + ': rejected before dispatch')
      assert.equal(result.reason, 'blocked', label)
      assert.equal(result.reply, undefined, label)
    }

    const primary = { provider: 'primary', model: 'leader' }
    const secondary = { provider: 'secondary', model: 'member' }
    const ordinaryRoute = { provider: 'ordinary', model: 'plain' }

    const ordinary = await ctx.agents.create({
      sessionId: randomUUID(),
      agentOptions: ordinaryRoute,
      meta: { cwd: ordinaryDir, agentPreset: 'standard' },
      async setup(scope) { await ctx.agentPresets.mount(scope, 'standard') },
    })
    assertDispatched(await turn(ordinary.agent, 'ordinary baseline'), ordinaryRoute, ordinary.agent, 'ordinary baseline')

    const registration = await registerManaged(ctx)
    assert.equal(registration.id, 'dsh-team-v040')
    const authorities = new Map()
    const authority = (sessionId, agent) => {
      const route = authorities.get(sessionId)
      return route === undefined ? undefined : createModelRouteGrant(agent, 1, [route])
    }
    const bound = []
    const bind = agent => {
      bound.push({ id: agent.session.id, cwd: agent.session.header.cwd })
      return bindingFor(agent)
    }

    const sessionA = randomUUID()
    authorities.set(sessionA, primary)
    const a = await createAgent(ctx, registration, authority, {
      sessionId: sessionA, cwd: alpha, agentOptions: primary, binding: bind,
    })
    const sessionB = randomUUID()
    authorities.set(sessionB, secondary)
    const b = await createAgent(ctx, registration, authority, {
      sessionId: sessionB, cwd: beta, agentOptions: secondary, binding: bind,
    })

    assert.equal(a.agent.session.header.cwd, alpha)
    assert.equal(b.agent.session.header.cwd, beta)
    assert.deepEqual(bound, [{ id: sessionA, cwd: alpha }, { id: sessionB, cwd: beta }])
    for (const [agent, sessionId, workspace, label] of [
      [a.agent, sessionA, alpha, 'agent A'],
      [b.agent, sessionB, beta, 'agent B'],
    ]) {
      assert.equal(ctx.agents.get(sessionId), agent, label + ': public agent identity')
      assert.equal(registration.owns(agent), true, label + ': registration lease')
      assert.equal(ctx.agentPresets.composedPreset(agent.ctx), registration.id, label + ': composed preset')
      assert.equal(ctx.agentPresets.presetForSession(agent.session), registration.id, label + ': selected preset')
      assertWorkspaceBound(ctx, sessionId, workspace, label)
    }
    assert.notEqual(a.agent, b.agent)
    assert.notEqual(a.guard, b.guard)
    assertDispatched(await turn(a.agent, 'A allowed route'), primary, a.agent, 'A allowed route')
    assertDispatched(await turn(b.agent, 'B allowed route'), secondary, b.agent, 'B allowed route')
    b.agent.model.select(primary)
    assertBlocked(await turn(b.agent, 'B cross-route'), 'B cross-route must not use A guard')
    assertDispatched(await turn(a.agent, 'A unaffected'), primary, a.agent, 'A guard unaffected')
    b.agent.model.select(secondary)
    assertDispatched(await turn(b.agent, 'B restored route'), secondary, b.agent, 'B restored route')

    const failedSession = randomUUID()
    let failedAgent
    const gammaBeforeFailure = sessionIdsAt(ctx, gamma)
    authorities.set(failedSession, primary)
    await assert.rejects(createAgent(ctx, registration, authority, {
      sessionId: failedSession,
      cwd: gamma,
      agentOptions: primary,
      binding(agent) {
        failedAgent = agent
        throw new Error('binding setup failed')
      },
    }), /binding setup failed/)
    assert.ok(failedAgent)
    assert.equal(ctx.agents.get(failedSession), undefined)
    assert.equal(registration.owns(failedAgent), false)
    assert.deepEqual(sessionIdsAt(ctx, gamma), gammaBeforeFailure)
    assert.equal(membershipsFor(ctx, failedSession).length, 0)

    const missingSession = randomUUID()
    authorities.set(missingSession, primary)
    let missingBindingCalls = 0
    await assert.rejects(createAgent(ctx, registration, authority, {
      sessionId: missingSession,
      cwd: unregistered,
      agentOptions: primary,
      binding() {
        missingBindingCalls += 1
        throw new Error('binding must not run without a registered workspace')
      },
    }), /workspace|registered|available/i)
    assert.equal(missingBindingCalls, 0)
    assert.equal(ctx.agents.get(missingSession), undefined)
    assert.equal(membershipsFor(ctx, missingSession).length, 0)

    const conflictSession = randomUUID()
    const conflictRoot = workspaceRoot(ctx, gamma)
    assert.equal(typeof conflictRoot.attachSession, 'function')
    const original = await ctx.agents.create({
      sessionId: conflictSession,
      agentOptions: ordinaryRoute,
      meta: { cwd: gamma, agentPreset: 'standard' },
      async setup(scope) { await ctx.agentPresets.mount(scope, 'standard') },
    })
    await conflictRoot.attachSession(conflictSession)
    await original.dispose()
    const alphaBeforeConflict = sessionIdsAt(ctx, alpha)
    const gammaBeforeConflict = sessionIdsAt(ctx, gamma)
    assert.equal(gammaBeforeConflict.includes(conflictSession), true)
    authorities.set(conflictSession, primary)
    let conflictBindingCalls = 0
    await assert.rejects(createAgent(ctx, registration, authority, {
      sessionId: conflictSession,
      cwd: alpha,
      agentOptions: primary,
      binding() {
        conflictBindingCalls += 1
        throw new Error('binding must not run for conflicting membership')
      },
    }), /workspace|membership|conflict/i)
    assert.equal(conflictBindingCalls, 0)
    assert.equal(ctx.agents.get(conflictSession), undefined)
    const alphaAfterConflict = sessionIdsAt(ctx, alpha)
    const gammaAfterConflict = sessionIdsAt(ctx, gamma)
    assert.deepEqual(alphaAfterConflict, alphaBeforeConflict)
    assert.equal(alphaAfterConflict.includes(conflictSession), false)
    assert.deepEqual(gammaAfterConflict, gammaBeforeConflict)
    assert.equal(gammaAfterConflict.includes(conflictSession), true)

    const sessionC = randomUUID()
    const c = await createAgent(ctx, registration, authority, {
      sessionId: sessionC, cwd: alpha, agentOptions: primary, binding: bind,
    })
    assertWorkspaceBound(ctx, sessionC, alpha, 'agent C')
    assertBlocked(await turn(c.agent, 'ungranted default route'), 'ungranted agent must not fall back to default')
    assert.equal(c.guard.replace(createModelRouteGrant(c.agent, 1, [primary])), true)
    assertDispatched(await turn(c.agent, 'granted route'), primary, c.agent, 'granted route dispatches')

    await a.dispose()
    assert.equal(a.guard.stopped, true)
    assert.equal(a.guard.allows(a.agent, primary), false)
    assert.equal(a.guard.replace(createModelRouteGrant(a.agent, 4, [primary])), false)
    assert.equal(registration.owns(a.agent), false)
    assertDispatched(await turn(b.agent, 'B after A dispose'), secondary, b.agent, 'B survives neighbor dispose')

    await registration.dispose()
    assert.equal(registration.owns(b.agent), false)
    assert.equal(registration.owns(c.agent), false)
    const staleSession = randomUUID()
    const gammaBeforeStale = sessionIdsAt(ctx, gamma)
    await assert.rejects(createAgent(ctx, registration, authority, {
      sessionId: staleSession, cwd: gamma, agentOptions: primary, binding: bind,
    }), Error)
    assert.equal(ctx.agents.get(staleSession), undefined)
    assert.deepEqual(sessionIdsAt(ctx, gamma), gammaBeforeStale)
    assert.equal(membershipsFor(ctx, staleSession).length, 0)

    const replacement = await registerManaged(ctx)
    assert.notEqual(replacement, registration)
    assert.equal(replacement.id, registration.id)
    assert.equal(replacement.owns(b.agent), false)
    assert.equal(replacement.owns(c.agent), false)
    const sessionD = randomUUID()
    authorities.set(sessionD, secondary)
    const d = await createAgent(ctx, replacement, authority, {
      sessionId: sessionD, cwd: gamma, agentOptions: secondary, binding: bind,
    })
    assert.equal(replacement.owns(d.agent), true)
    assertWorkspaceBound(ctx, sessionD, gamma, 'agent D')
    assertDispatched(await turn(d.agent, 'new registration route'), secondary, d.agent, 'new registration dispatches')
    assertDispatched(await turn(ordinary.agent, 'ordinary after unload'), ordinaryRoute, ordinary.agent, 'ordinary survives unload')

    await d.dispose()
    assert.equal(d.guard.stopped, true)
    assert.equal(replacement.owns(d.agent), false)
    const resumed = await resumeAgent(ctx, replacement, authority, {
      sessionId: sessionD, agentOptions: secondary, binding: bind,
    })
    assert.notEqual(resumed.agent, d.agent)
    assert.equal(ctx.agents.get(sessionD), resumed.agent)
    assert.equal(replacement.owns(resumed.agent), true)
    assert.equal(ctx.agentPresets.composedPreset(resumed.agent.ctx), replacement.id)
    assert.equal(ctx.agentPresets.presetForSession(resumed.agent.session), replacement.id)
    assertWorkspaceBound(ctx, sessionD, gamma, 'resumed agent D')
    assertDispatched(await turn(resumed.agent, 'resumed route'), secondary, resumed.agent, 'resumed agent dispatches')
    resumed.agent.model.select(primary)
    assertBlocked(await turn(resumed.agent, 'resumed cross-route'), 'resumed agent must reject cross-route')
    resumed.agent.model.select(secondary)
    assertDispatched(await turn(resumed.agent, 'resumed restored route'), secondary, resumed.agent, 'resumed restored route')
    await resumed.dispose()
    assert.equal(resumed.guard.stopped, true)
    assert.equal(replacement.owns(resumed.agent), false)

    await Promise.all([b.dispose(), c.dispose(), d.dispose(), ordinary.dispose()])
    await replacement.dispose()
  } finally {
    try {
      if (ctx !== undefined) await ctx.fiber.dispose()
    } finally {
      try {
        await rm(await requireHome(home), { recursive: true, force: true })
      } finally {
        for (const key of ENV_KEYS) {
          const value = previousEnv[key]
          if (value === undefined) delete process.env[key]
          else process.env[key] = value
        }
      }
    }
  }
})
