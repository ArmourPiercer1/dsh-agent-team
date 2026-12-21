/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.4首","variant":"agent-mcp","evidence":["test:pass"],"tests":[
  ["v040-agent-mcp-1","The public MCP client attaches to one agent scope and cleans its registrations","Observe exact registration, a real authenticated call, same-name replacement denial, the sibling scope and disposal using the public host client"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { teamTools } from '../../../packages/dsh-adapter/src/team-tools.ts'
import { createAgent, callTool } from '../ordinary/host.mjs'
import { hostPackage } from '../probes/surfaces.mjs'
import { withReceiver } from '../support/external.mjs'
import { withManagement } from './management.mjs'

test('The public MCP client attaches to one agent scope and cleans its registrations', async () => {
  await withManagement(async ({ ctx, workspace }) => {
    const one = await createAgent(ctx, workspace, 'standard')
    try {
      const two = await createAgent(ctx, workspace, 'standard')
      try { await withReceiver(fixture => verifyClient(ctx, one.agent, two.agent, fixture)) }
      finally { await two.dispose() }
    } finally { await one.dispose() }
  })
})

async function verifyClient(ctx, agent, other, { url, headers, events }) {
  const bridge = hostPackage('@deepseek-ai/dsh-mcp-client')
  let api
  const fiber = agent.ctx.inject(bridge.inject, scope => { api = new bridge.McpClientHost(scope.isolate('mcpClientHost')) })
  const names = owner => ctx.tools.getAll(owner).map(tool => tool.name).filter(name => name.startsWith('mcp__')).sort()
  const lease = teamTools(ctx, agent, 'team')
  const name = 'mcp__probe__echo'
  try {
    await fiber
    const instance = api.mount(api.validate({
      transport: 'streamable-http', url, headers: { ...headers }, expandTemplates: false,
      serverName: 'probe', toolLoading: 'eager', failOnStartupError: true, toolCallTimeoutMs: 2500,
    }, ['probe']))
    try {
      const status = await instance.ready
      assert.equal(status.current().state, 'connected')
      assert.deepEqual(names(agent), [name, 'mcp__probe__long_text', 'mcp__probe__slow'])
      assert.deepEqual(names(other), [])
      const trusted = ctx.tools.get(name, agent)
      assert.ok(status.registers(trusted))
      const proof = {
        owns: (candidate, key, tool) => candidate === agent && key === name &&
          status.current().state === 'connected' && status.registers(tool),
        async release() { assert.equal((await instance.dispose())?.closeConfirmed, true) },
      }
      assert.equal(lease.accepts(name, trusted), false)
      assert.throws(() => teamTools(ctx, agent, 'guard').install([], proof))
      lease.install([], proof)
      assert.equal(lease.accepts(name, trusted), true)
      assert.equal(lease.accepts(name, { ...trusted }), false)
      assert.equal(lease.accepts('mcp__probe__slow', ctx.tools.get('mcp__probe__slow', agent)), false)
      assert.equal(teamTools(ctx, other, 'team').accepts(name, trusted), false)
      const result = await callTool(ctx, agent, name, { text: 'agent scope' })
      assert.ok(!result.isError)
      assert.match(JSON.stringify(result), /agent scope/)
      assert.equal(events.filter(item => item.event === 'tools/call').length, 1)
      await withSibling(bridge, other, { url, headers }, async sibling => {
        const second = ctx.tools.get(name, other)
        assert.ok(second)
        assert.notEqual(second, trusted)
        assert.ok(sibling.registers(second))
        assert.equal(sibling.registers(trusted), false)
        assert.equal(lease.accepts(name, second), false)
        await lease.release()
        await lease.release()
        assert.equal(lease.accepts(name, trusted), false)
        assert.deepEqual(names(agent), [])
        assert.equal(ctx.tools.get(name, other), second)
        const reply = await callTool(ctx, other, name, { text: 'sibling kept' })
        assert.equal(reply.isError, false)
        assert.match(JSON.stringify(reply), /sibling kept/)
        assert.equal(events.filter(item => item.event === 'tools/call').length, 2)
      })
      assert.deepEqual(names(other), [])
    } finally { await instance.dispose() }
  } finally {
    try { await lease.release() } finally { await fiber.dispose() }
  }
}

async function withSibling(bridge, agent, { url, headers }, run) {
  let client
  const scope = agent.ctx.inject(bridge.inject, ctx => {
    client = new bridge.McpClientHost(ctx.isolate('mcpClientHost'))
  })
  try {
    await scope
    const connection = client.mount(client.validate({
      transport: 'streamable-http', url, headers: { ...headers }, expandTemplates: false,
      serverName: 'probe', toolLoading: 'eager', failOnStartupError: true, toolCallTimeoutMs: 2500,
    }, ['probe']))
    try { await run(await connection.ready) }
    finally { assert.equal((await connection.dispose())?.closeConfirmed, true) }
  } finally { await scope.dispose() }
}
