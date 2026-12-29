/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"team-web","evidence":["test:pass"],"tests":[
  ["v040-team-web-1","Team members independently toggle native Web search and fetch","Only the allowed native provider receives each member request and an unbound preset or Leader receives neither service. Large responses are readable only by the producing member"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool, createAgent } from '../ordinary/host.mjs'
import { withTeam, source } from '../host/team-kit.mjs'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'

const denyNetwork = { mode: 'deny', default: 'deny' }
const pathIo = () => ({ mode: 'restricted', allow: [], ask: [], deny: [] })
const webIo = network => ({ read: pathIo(), write: pathIo(), network })
const webBinding = name => ({
  owner: 'dsh.web',
  name,
  authorization: 'allow',
  io: webIo({ mode: 'allow' }),
  execution: { implementationOrigin: 'dsh-native', executionBoundary: 'delegated-remote' },
})

async function listen(server) {
  for (const port of portsOfBands(RC31_HOST.portBands)) {
    try {
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      return port
    } catch (error) {
      if (error.code !== 'EADDRINUSE') throw error
    }
  }
  throw new Error('No free rc31 fixture port')
}

const payload = result => typeof result.value === 'object' && result.value !== null ? result.value : {}

function assertWeb(ctx, agent, search, fetch, label) {
  for (const [name, expected] of [['web_search', search], ['web_fetch', fetch]]) {
    assert.equal(ctx.tools.getAll(agent).some(tool => tool.name === name), expected, `${label}: ${name} visibility`)
    assert.equal(ctx.tools.get(name, agent) !== undefined, expected, `${label}: ${name} lookup`)
  }
}

async function denied(ctx, agent, name, args, requests, label) {
  const received = requests.length
  const result = await callTool(ctx, agent, name, args)
  assert.equal(result.isError, true, `${label}: must fail`)
  assert.equal(requests.length, received, `${label}: fixture server reached`)
}

test('Team members independently toggle native Web search and fetch', { timeout: 30_000 }, async () => {
  const requests = []
  const server = createServer((req, res) => {
    const path = req.url ?? ''
    requests.push(path)
    res.setHeader('content-type', 'text/plain')
    res.end(path.includes('large-body') ? 'long-passage-'.repeat(1200) : 'received ' + path)
  })
  try {
    const origin = 'http://127.0.0.1:' + await listen(server)
    await withTeam(async ({ctx,space,workspace,current})=>{
    const config = structuredClone((await source(2)).data)
    config.toolBindings.push(webBinding('web_search'), webBinding('web_fetch'))
    for (const ceiling of config.memberIoCeilings) {
      ceiling.io.network = { mode: 'allow' }
      ceiling.toolRestrictions = [{
        owner: 'dsh.web',
        name: ceiling.templateId === 'researcher' ? 'web_fetch' : 'web_search',
        io: webIo({ ...denyNetwork }),
      }]
    }
    const text = writeBlueprint(config)
    const { digest } = await space.preview(text, workspace)
    const leader = await space.create({ workspace, name: 'Web policy', source: text, digest }, current)
    const searchMember = await space.hire(leader, 'researcher', current)
    const fetchMember = await space.hire(leader, 'operator', current)
    const unbound = await createAgent(ctx, workspace, 'dsh-team-v040')

    try {
    assertWeb(ctx, leader.agent, false, false, 'leader')
    assertWeb(ctx, searchMember.agent, true, false, 'researcher')
    assertWeb(ctx, fetchMember.agent, false, true, 'operator')

    await denied(ctx, searchMember.agent, 'web_fetch', { url: origin + '/researcher-denied' }, requests, 'researcher fetch')
    await denied(ctx, fetchMember.agent, 'web_search', { queries: ['operator-denied'] }, requests, 'operator search')
    await denied(ctx, leader.agent, 'web_search', { queries: ['leader-denied'] }, requests, 'leader search')
    await denied(ctx, leader.agent, 'web_fetch', { url: origin + '/leader-denied' }, requests, 'leader fetch')
    await denied(ctx, unbound.agent, 'web_search', { queries: ['unbound-denied'] }, requests, 'unbound search')
    await denied(ctx, unbound.agent, 'web_fetch', { url: origin + '/unbound-denied' }, requests, 'unbound fetch')
    assert.deepEqual(requests, [], 'denied tools must not reach the local fixture')

    const searched = await callTool(ctx, searchMember.agent, 'web_search', { queries: ['team-local'] })
    assert.ok(!searched.isError, searched.error?.message ?? 'search failed')
    assert.deepEqual(requests, ['/search?q=team-local'])
    assert.equal(payload(searched).content, 'received /search?q=team-local')
    const fetched = await callTool(ctx, fetchMember.agent, 'web_fetch', { url: origin + '/team-page' })
    assert.ok(!fetched.isError, fetched.error?.message ?? 'fetch failed')
    assert.deepEqual(requests, ['/search?q=team-local', '/team-page'])
    assert.equal(payload(fetched).body?.content, 'received /team-page')
    for (const [agent, name, args] of [[searchMember.agent, 'web_search', { queries: ['large-body'] }],
      [fetchMember.agent, 'web_fetch', { url: origin + '/large-body' }]]) {
      const response = await callTool(ctx, agent, name, args)
      assert.equal(response.isError, false, response.error?.message)
      const projection = name === 'web_search' ? payload(response).content : payload(response).body.content
      const hint = JSON.parse(projection)
      assert.equal(hint.tool, 'team_read_result')
      assert.ok(hint.bytes > 15000)
      assert.equal(payload(response).truncated, true)
      assert.ok(response.content[0].text.includes(hint.handle))
      assert.ok(response.content[0].text.includes(hint.tool))
      assert.doesNotMatch(JSON.stringify(response), /long-passage-/)
      const page = await callTool(ctx, agent, hint.tool, { handle: hint.handle })
      assert.equal(page.isError, false, page.error?.message)
      assert.match(JSON.parse(page.content[0].text).text, /long-passage-long-passage/)
      const other = agent === searchMember.agent ? fetchMember.agent : searchMember.agent
      const wrong = await callTool(ctx, other, hint.tool, { handle: hint.handle })
      assert.equal(wrong.isError, true)
    }
    assert.deepEqual(requests.slice(2), ['/search?q=large-body', '/large-body'])
    } finally { await unbound.dispose() }
    },{origin})
  } finally {
    if (server.listening) {
      server.closeAllConnections()
      await server[Symbol.asyncDispose]()
    }
  }
})
