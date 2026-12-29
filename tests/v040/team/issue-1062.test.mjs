/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R7.11","variant":"issue-1062","evidence":["test:pass"],"tests":[
  ["v040-issue-1062-root-mcp","Root-scoped MCP tools do not prevent a Team MCP mount","With a host-scoped MCP server already active, a Team with its own allowed MCP server still creates and mounts the Team server tools"],
  ["v040-issue-1062-diagnostic","An undeclared Team MCP tool produces a named registration diagnostic","An incomplete Team MCP tool declaration fails with the unexpected tool name instead of only the generic registration message"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { hostPackage } from '../probes/surfaces.mjs'
import { source } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'
import { withReceiver } from '../support/external.mjs'
import { withManagement } from '../host/management.mjs'
import { createAgent } from '../ordinary/host.mjs'
import { parseServers } from '../../../packages/runtime/src/composition/external-tools.ts'
import { mountServers } from '../../../packages/runtime/src/composition/mcp.ts'
import { withConnections } from './configured.mjs'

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

test('Root-scoped MCP tools do not prevent a Team MCP mount', async () => {
  await withReceiver(async fixture => {
    await withConnections(async ({ ctx, rpc, workspace }) => {
      // A host-wide MCP server is already active, as in a normal rc.1 profile.
      const bridge = hostPackage('@deepseek-ai/dsh-mcp-client')
      let rootHost
      const fiber = ctx.inject(bridge.inject, scope => { rootHost = new bridge.McpClientHost(scope) })
      await fiber
      const connection = rootHost.mount(rootHost.validate({
        transport: 'streamable-http', url: fixture.url, headers: { ...fixture.headers },
        expandTemplates: false, serverName: 'root', toolLoading: 'eager', failOnStartupError: true,
        toolCallTimeoutMs: 2500,
      }, ['root']))
      try {
        const status = await connection.ready
        assert.equal(status.current().state, 'connected')
        const { agent } = await project(rpc, ctx, workspace)
        const names = ctx.tools.getAll(agent).map(tool => tool.name).filter(name => name.startsWith('mcp__'))
        assert.deepEqual(names.filter(name => name.startsWith('mcp__localdev__')).sort(), registered)
        const reply = await callTool(ctx, agent, registered[0], { text: 'root coexist' })
        assert.equal(reply.isError, false, JSON.stringify(reply))
        assert.match(JSON.stringify(reply), /root coexist/)
      } finally {
        await connection.dispose()
        await fiber.dispose()
      }
    }, { mcpServers: [server(fixture)] })
  })
})

test('An undeclared Team MCP tool produces a named registration diagnostic', async () => {
  await withReceiver(async fixture => {
    await withManagement(async ({ ctx, workspace }) => {
      const { agent, dispose } = await createAgent(ctx, workspace, 'standard')
      try {
        const settings = parseServers([{ ...server(fixture), name: 'lab', tools: ['echo'] }])
        await assert.rejects(
          mountServers(ctx, agent, settings, new AbortController().signal),
          error => {
            assert.match(error.message, /MCP session registration failed/)
            assert.match(error.message, /unexpected tool mcp__lab__/)
            return true
          },
        )
      } finally {
        await dispose()
      }
    })
  })
})
