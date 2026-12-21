/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"close-web","evidence":["test:pass"],"tests":[["v040-close-web","Stopping one Team member releases a live Web fetch and leaves the other member online","After a local receiver accepts the first fetch, stopping its owner must close the stale request without admitting more traffic. The other Team member still reaches the receiver."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool } from '../ordinary/host.mjs'
import { withTeam, source } from '../host/team-kit.mjs'
import { RC31_HOST, portsOfBands } from '../../paths.mjs'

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

test(
  'Stopping one Team member releases a live Web fetch and leaves the other member online',
  { timeout: 25_000 },
  async t => {
    const requests = []
    const arrived = Promise.withResolvers()
    const closed = Promise.withResolvers()
    const receiver = createServer((req, res) => {
      requests.push(req.url)
      if (req.url === '/held') {
        res.once('close', closed.resolve)
        arrived.resolve()
        return
      }
      res.setHeader('content-type', 'text/plain')
      res.end('received ' + req.url)
    })
    const origin = 'http://127.0.0.1:' + (await listen(receiver))
    t.after(async () => {
      receiver.closeAllConnections()
      await receiver[Symbol.asyncDispose]()
    })
    await withTeam(
      async ({ ctx, space, workspace, current }) => {
        const config = structuredClone((await source(2)).data)
        config.toolBindings.push(webBinding('web_search'), webBinding('web_fetch'))
        for (const ceiling of config.memberIoCeilings) ceiling.io.network = { mode: 'allow' }
        const sourceText = writeBlueprint(config)
        const { digest } = await space.preview(sourceText, workspace)
        const leader = await space.create(
          { workspace, name: 'Web lifetime', source: sourceText, digest },
          current,
        )
        const first = await space.hire(leader, 'researcher', current)
        const other = await space.hire(leader, 'operator', current)
        const captured = ctx.agentPresets.serviceFor(first.agent, 'web')
        const call = (member, path) => callTool(ctx, member.agent, 'web_fetch', { url: origin + path })
        const held = call(first, '/held')
        await Promise.race([
          arrived.promise,
          held.then(r => assert.fail(r.error?.message ?? 'fetch returned early')),
        ])
        const stopping = first.stop()
        const stale = Promise.resolve().then(() => captured.search({ queries: ['stale'] }))
        const fresh = call(first, '/late')
        await assert.rejects(stale, /managed web refused/)
        await stopping
        assert.equal((await fresh).isError, true)
        const result = await held
        assert.equal(result.isError, true)
        assert.match(result.error.message, /^TEAM_RESULT_REVOKED\b/)
        await closed.promise
        assert.deepEqual(requests, ['/held'])
        assert.equal((await call(other, '/other')).isError, false)
        assert.deepEqual(requests, ['/held', '/other'])
      },
      { origin },
    )
  },
)
