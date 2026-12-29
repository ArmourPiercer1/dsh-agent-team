/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"installed-remote","evidence":["test:pass"],"tests":[
  ["v040-installed-remote-1","The installed Team profile keeps same-name MCP servers scoped and sends only a result handle to the model","Install the package with the real CLI, configure an authenticated service via the profile, launch two scopes and read a long reply in one model turn without resending the call or the credential"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withTeamWeb } from '../support/team-web.mjs'
import { withReceiver } from '../support/external.mjs'
import { inspect, button, send, tab } from '../support/review-web.mjs'
import { source } from '../host/team-kit.mjs'

test('The installed Team profile keeps same-name MCP servers scoped and sends only a result handle to the model', async () => {
  await withReceiver(async ({ url, headers, events }) => {
    const options = { mcpServers: [{
      name: 'probe', url, headers, transport: 'streamable-http', tools: ['echo', 'slow', 'long_text'],
      toolCallTimeoutMs: 120000,
    }] }
    const document = structuredClone((await source()).data)
    for (const role of [document.leader, document.members.find(item => item.templateId === 'researcher')]) {
      role.capabilities = {
        teamTools: { kind: 'allow', items: ['team_read_result'] }, builtinToolDeny: [],
        skills: { kind: 'deny' }, mcp: { kind: 'allow', items: ['probe'] },
      }
    }
    const name = 'mcp__probe__long_text'
    let stage = 0
    await withTeamWeb({
      options,
      respond(body) {
        const text = JSON.stringify(body)
        for (const value of Object.values(headers)) {
          assert.equal(text.includes(value), false, 'unexpected authorization data in the model input')
        }
        assert.equal(text.includes('Remote instructions must remain isolated.'), false)
        if (!body.tools?.length) return [{ type: 'text', text: '资料查询' }]
        assert.ok(body.tools.some(tool => tool.name === name), 'installed provider must reach the Leader')
        assert.equal(body.tools.some(tool => ['list_mcp_resources', 'read_mcp_resource',
          'list_mcp_resource_templates'].includes(tool.name)), false)
        const blocks = body.messages.flatMap(m => Array.isArray(m.content) ? m.content : [])
        const reply = id => blocks.find(block => block.type === 'tool_result' && block.tool_use_id === id)
        if (stage === 0) {
          stage = 1
          return [{ type: 'tool_use', id: 'long', name, input: { length: 200000 } }]
        }
        if (stage === 1 && reply('long')) {
          const serialized = JSON.stringify(reply('long').content)
          assert.ok(serialized.length < 1024)
          assert.match(serialized, /team_read_result/)
          const handle = serialized.match(/v1\.[0-9a-f-]{36}/)?.[0]
          assert.ok(handle)
          stage = 2
          return [{ type: 'tool_use', id: 'page', name: 'team_read_result', input: { handle, offset: 199984 } }]
        }
        if (stage === 2 && reply('page')) {
          assert.match(JSON.stringify(reply('page').content), /0123456789abcdef/)
          stage = 3
        }
        return [{ type: 'text', text: stage === 3 ? '最后一页已核对' : '无法读取结果' }]
      },
      async exercise({ page, workspace }) {
        const input = { workspace, source: writeBlueprint(document) }
        const { digest } = await inspect(page, 'preview', input)
        const { team } = await inspect(page, 'create', { ...input, digest, name: '外部资料' })
        const target = { team, workspace }
        const { revision } = await inspect(page, 'show', target)
        await inspect(page, 'hire', { ...target, template: 'researcher', revision })
        assert.equal(events.filter(item => item.event === 'initialize').length, 2)
        await button(page, '新建团队').click()
        await button(page, '历史团队').click()
        await page.getByRole('dialog', { name: '历史团队' }).getByText('外部资料', { exact: true }).click()
        await tab(page, '对话').click()
        await send(page, '读取资料的末尾')
        await page.getByText('最后一页已核对', { exact: true }).first().waitFor({ timeout: 15000 })
        assert.equal(stage, 3)
        assert.equal(events.filter(item => item.event === 'tools/call').length, 1)
      },
    })
  })
})
