/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R3.2","variant":"leases","evidence":["test:pass"],"tests":[["v040-r32-leases","managed calls require the creation event and unchanged service and tool bindings","A controlled host lists Web before delivering agent creation. Ownership, pre-step and dispatch require completed leases. Replacing the service, a method or a same-name definition never delegates to its replacement."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { compilePolicy } from '@dsh-agent-team/policy'
import { registerPreset } from '../../../packages/dsh-adapter/src/preset.ts'
import { newHome, requireHome } from '../support/home.mjs'
import { rm } from 'node:fs/promises'

function binding(workspace) {
  const context = { subject: { host: 'rc31', session: 'managed', generation: 1, product: 'guard' }, workspace, revision: 1 }
  const key = { source: 'native', owner: 'dsh-agent-team', name: 'read' }
  const web = { web_search: { source: 'dsh-native', owner: 'dsh.web', name: 'web_search' } }
  const allow = { read: { allow: ['.'] } }, internet = { web: 'allow' }
  const compiled = compilePolicy({
    context, backend: 'landlock',
    capabilities: [
      { key, service: 'files', executor: 'fs', effects: ['read'] },
      { key: web.web_search, service: 'web', executor: 'web', effects: ['web'] },
    ],
    tools: [
      { key, hard: [{ source: 'deployment', rules: allow }], template: allow },
      { key: web.web_search, hard: [{ source: 'deployment', rules: internet }], template: internet },
    ],
  })
  if (!compiled.ok) assert.fail(compiled.reason)
  return { context, key, web, snapshot: compiled.value, service: 'files' }
}

// This deliberately schedules creation after discovery. The rc31 fixture in
// activation.test.mjs separately exercises real native tools and Web requests.
function delayedHost(cwd) {
  const id = 'dsh-guard-v040', hooks = new Map(), services = new Map()
  const noop = () => {}
  const on = (event, callback) => { hooks.set(event, callback); return () => hooks.delete(event) }
  const agent = {
    session: { id: 'managed', header: { cwd, agentPreset: id } },
    ctx: { tools: { restrict: () => noop }, on, effect: noop },
  }
  const definitions = { read: { name: 'read' }, web_search: { name: 'web_search' } }
  const builtins = { group: {} }
  let count = 0
  const web = { searchReady: () => true, fetchReady: () => true, search: () => ++count, fetch: noop }
  const ctx = {
    loader: { builtins }, on, web,
    agents: { get: session => session === agent.session.id ? agent : undefined },
    fs: { resolve: noop, processPath: noop, stat: noop },
    tools: {
      getAll: () => Object.values(definitions), get: name => definitions[name],
      guard: callback => on('guard', callback),
    },
    agentPresets: {
      register: () => noop, mount: noop,
      acquireScope() {
        const provider = Object.values(builtins).find(value => typeof value.apply === 'function')
        provider.apply({ provide: (key, value) => services.set(key, value), effect: noop })
        return { key: 'managed', [Symbol.asyncDispose]: noop }
      },
      serviceFor: (_, key) => services.get(key), composedPreset: () => id, presetForSession: () => id,
    },
  }
  const call = name => ({ name, agent, host: false, definition: definitions[name] })
  return {
    ctx, agent, definitions, web, calls: () => count,
    created: () => hooks.get('agent/created')({ agent }),
    step: () => hooks.get('agent/pre-step')({ agent }, () => 'next'),
    guard: name => hooks.get('guard')(call(name)),
    search: () => hooks.get('tools/execute')(call('web_search'), () => services.get('web').search({ query: 'example' })),
  }
}

test('managed calls require the creation event and unchanged service and tool bindings', async () => {
  const workspace = await newHome('ordinary-lease')
  const h = delayedHost(workspace)
  let registration
  try {
    registration = await registerPreset(h.ctx, 'guard', () => true)
    await registration.setup(h.agent.ctx, h.agent, () => binding(workspace))
    async function blocked(reason) {
      assert.equal(registration.owns(h.agent), false, reason)
      assert.deepEqual(h.step(), { kind: 'reject' }, reason)
      assert.equal(h.guard('read'), 'managed read refused', reason)
      assert.equal(h.guard('web_search'), 'managed web refused', reason)
      const before = h.calls()
      await assert.rejects(h.search(), /managed web refused/)
      assert.equal(h.calls(), before, reason)
    }
    await blocked('visible before creation')
    h.created()
    assert.equal(registration.owns(h.agent), true)
    assert.equal(h.step(), 'next')
    assert.equal(h.guard('read'), undefined)
    assert.equal(h.guard('web_search'), undefined)
    await h.search()
    assert.equal(h.calls(), 1)

    let replacements = 0
    const replace = () => ++replacements
    h.ctx.web = { ...h.web, search: replace }
    await blocked('different service')
    h.ctx.web = h.web
    const search = h.web.search
    h.web.search = replace
    await blocked('different method')
    h.web.search = search
    assert.equal(replacements, 0)
    assert.equal(registration.owns(h.agent), true)
    h.definitions.web_search = { name: 'web_search' }
    h.created()
    await blocked('same name after repeated creation')
  } finally {
    try { await registration?.dispose() } finally { await rm(await requireHome(workspace), { recursive: true }) }
  }
})
