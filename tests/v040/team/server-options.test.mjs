/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"server-timeouts","evidence":["test:pass"],"tests":[
  ["v040-server-timeouts-1","Leader and member use the configured timeouts of their own external servers","Compare the same request against two authenticated services with opposite timeout settings in both active roles and count attempts"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { source } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'
import { withReceiver } from '../support/external.mjs'
import { withConnections } from './configured.mjs'

test('Leader and member use the configured timeouts of their own external servers', async () => {
  await withReceiver(async fast => withReceiver(async normal => {
    const spec = (name, fixture, toolCallTimeoutMs) => ({
      name, toolCallTimeoutMs, transport: 'streamable-http', url: fixture.url, headers: fixture.headers,
      tools: ['echo', 'slow', 'long_text'],
    })
    await withConnections(async ({ ctx, rpc, workspace }) => {
      const document = structuredClone((await source()).data)
      for (const role of [document.leader, document.members.find(item => item.templateId === 'researcher')]) {
        role.capabilities = {
          teamTools: { kind: 'allow', items: ['team_read_result'] }, builtinToolDeny: [],
          skills: { kind: 'deny' }, mcp: { kind: 'allow', items: ['short', 'ample'] },
        }
      }
      const text = writeBlueprint(document)
      const { digest } = await rpc('preview', { workspace, source: text })
      const { team, sessionId } = await rpc('create', { workspace, source: text, name: 'Duration', digest })
      const target = { team, workspace }
      const { revision } = await rpc('show', target)
      const { member } = await rpc('hire', { ...target, template: 'researcher', revision })
      const { sessionId: id } = await rpc('open', { ...target, member })
      const registered = owner => ctx.tools.get('mcp__short__slow', ctx.agents.get(owner))
      assert.ok(registered(sessionId))
      assert.ok(registered(id))
      assert.notEqual(registered(sessionId), registered(id))
      for (const owner of [sessionId, id]) {
        const run = name => callTool(ctx, ctx.agents.get(owner), 'mcp__' + name + '__slow',
          { delayMs: 650, steps: 3, text: 'finished once' })
        const truncated = await run('short')
        assert.equal(truncated.isError, true)
        assert.equal(truncated.error?.info?.code, 'MCP_TIMEOUT')
        assert.match(truncated.content[0].text, /may have completed/)
        assert.match(truncated.content[0].text, /before retrying/)
        const completed = await run('ample')
        assert.equal(completed.isError, false)
        assert.match(JSON.stringify(completed), /finished once/)
      }
      for (const receiver of [fast, normal]) {
        assert.equal(receiver.events.filter(item => item.event === 'tools/call').length, 2)
        assert.equal(receiver.events.filter(item => item.event === 'initialize').length, 2)
      }
    }, { mcpServers: [spec('short', fast, 180), spec('ample', normal, 120000)] })
  }))
})
