/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"external-sessions","evidence":["test:pass"],"tests":[
  ["v040-external-sessions-1","Only the selected Team session can discover and call the authenticated external service","Exercise the installed Team bundle with a real local MCP receiver and compare the two sessions, call counters and cleanup on archive"],
  ["v040-external-sessions-2","A service declared only by the plugin never enters an unrelated Team template","Start a real Team with a different template grant and check that not even server discovery occurs"],
  ["v040-external-sessions-3","A large MCP reply is paged only by its producing member without a filesystem grant","Obtain a real long response, read the first and final pages, deny the same token to the Leader and the native read tool, and count one upstream invocation"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { source } from '../host/team-kit.mjs'
import { withConnections } from './configured.mjs'
import { callTool } from '../ordinary/host.mjs'
import { withReceiver } from '../support/external.mjs'

const tools = ['echo', 'long_text', 'slow']
const registered = tools.map(name => 'mcp__localdev__' + name)
const server = ({ url, headers }) => ({ name: 'localdev', transport: 'streamable-http', url, headers, tools })

async function project(rpc, ctx, workspace, requested = 'localdev') {
  const document = structuredClone((await source()).data)
  document.members.find(item => item.templateId === 'researcher').capabilities = {
    teamTools: { kind: 'allow', items: ['team_read_result'] }, builtinToolDeny: [], skills: { kind: 'deny' },
    mcp: { kind: 'allow', items: [requested] },
  }
  const text = writeBlueprint(document)
  const { digest } = await rpc('preview', { workspace, source: text })
  const { team, sessionId } = await rpc('create', { workspace, source: text, name: 'Approval lab', digest })
  const target = { team, workspace }
  const { revision } = await rpc('show', target)
  const { member } = await rpc('hire', { ...target, template: 'researcher', revision })
  const { sessionId: id } = await rpc('open', { ...target, member })
  return { target, member, agent: ctx.agents.get(id), leader: ctx.agents.get(sessionId) }
}

test('Only the selected Team session can discover and call the authenticated external service', async () => {
  await withReceiver(async fixture => {
    const mcpServers = [server(fixture)]
    await withConnections(async ({ ctx, rpc, workspace, controller }) => {
      const { target, member, agent, leader } = await project(rpc, ctx, workspace)
      const names = owner => ctx.tools.getAll(owner).map(tool => tool.name).filter(name => name.startsWith('mcp__')).sort()
      assert.deepEqual(names(leader), [])
      assert.deepEqual(names(agent), registered)
      const calls = () => fixture.events.filter(item => item.event === 'tools/call').length
      const echo = current => callTool(ctx, current, registered[0], { text: 'from selected session' })
      assert.equal((await echo(leader)).isError, true)
      assert.equal(calls(), 0)
      const result = await echo(agent)
      assert.ok(!result.isError, result.content?.[0]?.text)
      assert.match(JSON.stringify(result), /from selected session/)
      assert.equal(calls(), 1)
      const view = await rpc('show', target)
      for (const item of [fixture.url, ...Object.values(fixture.headers)]) {
        assert.ok(!JSON.stringify([view, controller.runtime.config, controller.runtime.diagnostics()]).includes(item))
      }
      await rpc('member-life', { ...target, member, revision: view.revision, operation: 'archive', requestId: 'finish' })
      assert.deepEqual(names(agent), [])
      assert.deepEqual(names(leader), [])
      assert.equal(calls(), 1)
    }, { mcpServers })
  })
})

test('A service declared only by the plugin never enters an unrelated Team template', async () => {
  await withReceiver(async fixture => {
    await withConnections(async ({ ctx, rpc, workspace }) => {
      const { agent } = await project(rpc, ctx, workspace, 'other')
      assert.ok(!ctx.tools.getAll(agent).some(tool => tool.name.startsWith('mcp__')))
      assert.deepEqual(fixture.events, [])
    }, { mcpServers: [server(fixture)] })
  })
})

test('A large MCP reply is paged only by its producing member without a filesystem grant', async () => {
  await withReceiver(async fixture => {
    await withConnections(async ({ ctx, rpc, workspace }) => {
      const { agent, leader } = await project(rpc, ctx, workspace)
      const large = await callTool(ctx, agent, 'mcp__localdev__long_text', { length: 200000 })
      assert.equal(large.isError, false)
      assert.ok(JSON.stringify(large).length < 2048)
      const hint = JSON.parse(large.content[0].text)
      assert.equal(hint.bytes, 200000)
      assert.equal(hint.tool, 'team_read_result')
      const first = await callTool(ctx, agent, hint.tool, { handle: hint.handle })
      assert.ok(!first.isError, JSON.stringify(first).slice(0, 155))
      const page = JSON.parse(first.content[0].text)
      assert.equal(page.done, false)
      assert.equal(page.text, '0123456789abcdef'.repeat(256))
      const last = await callTool(ctx, agent, hint.tool, { handle: hint.handle, offset: hint.bytes - 16 })
      assert.deepEqual(JSON.parse(last.content[0].text), { text: '0123456789abcdef', nextOffset: 200000, done: true })
      assert.equal((await callTool(ctx, leader, hint.tool, { handle: hint.handle })).isError, true)
      assert.equal((await callTool(ctx, agent, 'read', { file_path: hint.handle })).isError, true)
      assert.equal(fixture.events.filter(item => item.event === 'tools/call').length, 1)
    }, { mcpServers: [server(fixture)] })
  })
})
