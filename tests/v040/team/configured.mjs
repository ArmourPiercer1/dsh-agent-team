import assert from 'node:assert/strict'
import { mkdir, readdir, symlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { hostPackage } from '../probes/surfaces.mjs'
import { withManagement as withInstalledTeam } from '../host/management.mjs'

// Reapply the same installed package, changing only its owner-supplied options.
// Keep using the original host and workspace, including the live tools service.
export async function withConnections(run, options) {
  return withInstalledTeam(async ({ ctx, workspace, controller, route }) => {
    const home = controller.runtime.config.home
    const builds = (await readdir(home)).filter(name => /^team-[a-zA-Z0-9]{6}$/.test(name))
    assert.equal(builds.length, 1)
    const entry = join(home, builds[0], 'package', 'dist', 'index.mjs')
    const { startTeam } = await import(pathToFileURL(entry).href)
    // Direct imports lack the rc31 CLI's profile peer resolver. Bind the advertised
    // client peer to the CLI's actual module so its per-agent scope key is shared.
    const peers = join(home, 'node_modules', '@deepseek-ai')
    await mkdir(peers, { recursive: true })
    const client = '@deepseek-ai/dsh-mcp-client'
    await symlink(dirname(hostPackage.resolve(client + '/package.json')), join(peers, 'dsh-mcp-client'), 'dir')
    const previous = route()
    await controller.stop()
    assert.equal(route(), undefined)
    const current = startTeam(ctx, { ...options, home })
    try {
      const result = await current.ready
      assert.equal(result.state, 'ready')
      assert.notEqual(route(), previous)
      const origin = ctx.webServer.getOrigin()
      const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' }
      const owner = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
      async function request(action, data) {
        const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield JSON.stringify({ action, data }) } }
        let status, payload
        const res = { destroyed: false, writeHead(value) { status = value }, end(body) { payload = JSON.parse(body) } }
        await route().handler(req, res, owner)
        return { status, payload }
      }
      async function rpc(action, data) {
        const { status, payload } = await request(action, data)
        assert.equal(status, 200, action + ' / ' + payload?.error)
        return payload.value
      }
      return await run({ ctx, workspace, rpc, request, controller: current })
    } finally { await current.stop() }
  })
}
