/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"external-catalog","evidence":["test:pass"],"tests":[
  ["v040-external-catalog-1","The owner configuration rejects ambiguous identities and never invokes accessors","Reject unsafe or ambiguous owner settings and retain an immutable copy of the validated selection"],
  ["v040-external-catalog-2","An incomplete external catalog or missing authentication cannot leave any tools behind","Cause real discovery mismatch and authorization failure and check the agent catalog and authenticated receiver after rollback"],
  ["v040-external-catalog-3","Revocation rejects an old external definition even after the same server reconnects","Activate, revoke, reconnect and compare actual server registrations for the same rc31 agent"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { parseServers } from '../../../packages/runtime/src/composition/external-tools.ts'
import { mountServers } from '../../../packages/runtime/src/composition/mcp.ts'
import { withManagement } from '../host/management.mjs'
import { withReceiver } from '../support/external.mjs'
import { createAgent } from '../ordinary/host.mjs'

const spec = ({ url, headers }) => ({
  name: 'lab', transport: 'streamable-http', url, headers, tools: ['echo', 'slow', 'long_text'],
})
const visible = (ctx, agent) => ctx.tools.getAll(agent).filter(item => item.name.startsWith('mcp__'))
async function exercise(run) {
  await withManagement(async ({ ctx, workspace }) => {
    const { agent, dispose } = await createAgent(ctx, workspace, 'standard')
    try { await withReceiver(fixture => run(ctx, agent, fixture)) }
    finally { await dispose() }
  })
}

test('The owner configuration rejects ambiguous identities and never invokes accessors', () => {
  const sample = spec({ url: 'https://example.invalid/tools', headers: { Authorization: 'private-header' } })
  let called = 0
  const unsafe = { ...sample, get tools() { called++; return sample.tools } }
  for (const entry of [unsafe, { ...sample, name: '*' }, { ...sample, name: 'lab__other' },
    { ...sample, tools: ['echo', 'echo'] }, { ...sample, tools: [] }, { ...sample, tools: ['*'] },
    { ...sample, name: 'a'.repeat(33) }, { ...sample, name: 'local.remote' },
    { ...sample, toolCallTimeoutMs: 2_147_483_648 },
    { ...sample, url: 'file:///path' }, { ...sample, transport: 'stdio' }, { ...sample, command: 'x' },
    { ...sample, headers: { A: 'one', a: 'two' } }, { ...sample, toolCallTimeoutMs: -1 }]) {
    assert.throws(() => parseServers([entry]), error => error.code === 'TEAM_CONFIG_INVALID' &&
      !String(error).includes('private-header'))
  }
  assert.equal(called, 0)
  assert.throws(() => parseServers([sample, sample]))
  const [saved] = parseServers([sample])
  sample.tools.pop()
  sample.headers.Authorization = 'changed'
  assert.equal(saved.tools.length, 3)
  assert.equal(saved.headers.Authorization, 'private-header')
})

test('An incomplete external catalog or missing authentication cannot leave any tools behind', async () => {
  await exercise(async (ctx, agent, fixture) => {
    const connect = settings => mountServers(ctx, agent, parseServers([settings]), new AbortController().signal)
    const server = spec(fixture)
    await assert.rejects(connect({ ...server, tools: ['echo'] }), /registration failed/)
    assert.deepEqual(visible(ctx, agent), [])
    await assert.rejects(connect({ ...server, headers: {} }), /registration failed/)
    assert.ok(fixture.events.some(item => item.event === 'unauthorized'))
    assert.deepEqual(visible(ctx, agent), [])
    assert.ok(!fixture.events.some(item => item.event === 'tools/call'))
  })
})

test('Revocation rejects an old external definition even after the same server reconnects', async () => {
  await exercise(async (ctx, agent, fixture) => {
    const settings = parseServers([spec(fixture)])
    const control = new AbortController()
    const first = await mountServers(ctx, agent, settings, control.signal)
    const name = 'mcp__lab__echo'
    const old = ctx.tools.get(name, agent)
    assert.ok(first.owns(agent, name, old))
    assert.equal(first.owns(agent, name, { ...old }), false)
    control.abort()
    assert.equal(first.owns(agent, name, old), false)
    await Promise.all([first.release(), first.release()])
    const second = await mountServers(ctx, agent, settings, new AbortController().signal)
    try {
      const next = ctx.tools.get(name, agent)
      assert.notEqual(next, old)
      assert.equal(second.owns(agent, name, old), false)
      assert.equal(first.owns(agent, name, next), false)
      assert.ok(second.owns(agent, name, next))
    } finally { await second.release() }
    assert.deepEqual(visible(ctx, agent), [])
  })
})
