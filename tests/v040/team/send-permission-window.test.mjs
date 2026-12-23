/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"a6-send-window","evidence":["test:pass"],"tests":[
  ["v040-a6-1008-window","Opening or messaging a member during a permission replacement waits instead of retiring the session","Hold a real permission preparation, race the owner open and a sender message against it, then confirm the same host agent survives, the replacement applies, and the message is delivered"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { productSpace } from '../../../packages/runtime/src/composition/installation.ts'
import { startTeam } from '../../../packages/runtime/src/composition/team.ts'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace } from '../ordinary/host.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { source } from '../host/team-kit.mjs'

function within(promise, ms, label) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error(label)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

async function withWrappedTeam(run) {
  const home = await newHome('a6-window-home')
  const workspace = await newHome('a6-window-work')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  Object.assign(process.env, env)
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let controller, space
  const hold = {
    active: false,
    sessionId: undefined,
    started: Promise.withResolvers(),
    gate: Promise.withResolvers(),
  }
  try {
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    controller = startTeam(ctx, { home })
    const status = await controller.ready
    assert.equal(status.state, 'ready', status.startupError?.message)
    const base = controller.runtime
    const registration = {
      ...base.registration,
      async ready(agent) {
        if (hold.active && agent?.session?.id === hold.sessionId) {
          hold.started.resolve()
          await hold.gate.promise
        }
        return base.registration.ready?.(agent)
      },
    }
    const runtime = { ...base, registration }
    const host = new Proxy(ctx, {
      get(target, key) {
        if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'local', model: 'one' }) }
        if (key === 'llm') {
          return {
            listProviders: () => [{ id: 'local' }],
            listModels: async provider => [{ id: 'one', provider }],
          }
        }
        return Reflect.get(target, key)
      },
    })
    space = await productSpace(host, runtime)
    const blueprint = await source()
    const { digest } = await space.preview(blueprint.source, workspace)
    const current = () => true
    const leader = await space.create({
      workspace, name: 'A6 permission window', source: blueprint.source, digest,
    }, current)
    const member = await space.hire(leader, 'researcher', current)
    hold.sessionId = member.channel.binding.sessionId
    await run({ ctx, space, leader, member, workspace, current, hold })
  } finally {
    try {
      await space?.stop()
    } finally {
      try {
        await controller?.stop()
      } finally {
        try {
          await ctx.fiber.dispose()
        } finally {
          for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
          }
          for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
        }
      }
    }
  }
}

test('Opening or messaging a member during a permission replacement waits instead of retiring the session', async () => {
  await withWrappedTeam(async ({ ctx, space, leader, member, workspace, current, hold }) => {
    const target = { team: leader.record.entry.team, workspace }
    const memberId = member.channel.binding.member
    const sessionId = member.channel.binding.sessionId
    const generation = member.access.generation()
    assert.ok(generation)
    const revision = generation.binding.context.revision
    hold.active = true
    const replacing = member.access.replace({
      expectedRevision: revision,
      value: { open: true },
      intent: { action: 'a6-window' },
    })
    await within(hold.started.promise, 5000, 'permission preparation did not reach registration')
    assert.equal(member.access.applying(), true)
    assert.equal(member.access.ready(), false)

    const opening = space.open(target, current, memberId)
    const posts = []
    const sender = collaboration(space, leader, leader.access.generation(), (agent, text, live) => {
      assert.equal(live(), true)
      posts.push({ agent, text })
      return 'submitted'
    })
    const sending = sender.send('a6-window-send', memberId, 'during permission replacement')
    await new Promise(resolve => setImmediate(resolve))
    await new Promise(resolve => setImmediate(resolve))
    assert.equal(ctx.agents.get(sessionId), member.agent, 'session must not be retired while replacing')
    assert.equal(member.access.applying(), true)

    hold.active = false
    hold.gate.resolve()
    const [opened, sent, applied] = await Promise.all([opening, sending, replacing])
    assert.equal(applied.status, 'applied', applied.reason)
    assert.equal(member.access.ready(), true)
    assert.equal(ctx.agents.get(sessionId), member.agent, 'the host agent must survive the replacement')
    assert.equal(opened, member, 'open must return the same published session')
    assert.equal(sent.status, 'delivered')
    assert.equal(posts.length, 1)
    assert.equal(posts[0].agent, member.agent)
    assert.match(posts[0].text, /during permission replacement/)
    assert.equal(member.channel.inbox().messages.find(message => message.body === 'during permission replacement')?.status, 'delivered')
    assert.ok(member.access.generation().binding.context.revision > revision)
  })
})
