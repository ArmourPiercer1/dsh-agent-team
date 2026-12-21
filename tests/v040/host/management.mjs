import assert from 'node:assert/strict'
import { chmod, mkdir, rm } from 'node:fs/promises'
import { join, dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace } from '../ordinary/host.mjs'
import { newHome, requireHome } from '../support/home.mjs'

export async function withManagement(run) {
  const home = await newHome('approval'), workspace = await newHome('approval-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const old = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let controller, root
  try {
    Object.assign(process.env, env)
    await chmod(home, 0o700)
    await mkdir(join(workspace, 'src'))
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await ctx.plugin(load('@deepseek-ai/dsh-terminal').default)
    ctx.loader.builtins.terminal = load('@deepseek-ai/dsh-terminal').default
    ctx.loader.builtins.fsSearch = load('@deepseek-ai/dsh-tool-fs-search')
    ctx.loader.builtins.bashPersistent = load('@deepseek-ai/dsh-tool-bash-persistent')
    await addWorkspace(ctx, workspace)
    root = (await buildProduct('team', home)).root
    const { startTeam } = await import(pathToFileURL(join(root, 'dist', 'index.mjs')).href)
    let route
    const origin = 'https://team.example'
    ctx.provide('webServer', {
      getOrigin: () => origin,
      register(value) {
        assert.ok(!route)
        route = value
        return () => { route = undefined }
      },
    })
    ctx.provide('deviceHub', { lookup: peer => peer, hasPresence: () => true })
    ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'one' }) })
    const { LlmAdapter } = await import('@deepseek-ai/dsh-llm')
    ctx.llm.registerAdapter(['local'], new class extends LlmAdapter {
      async listModels(provider) { return [{ id: 'one', name: 'Local fixture', provider, inputModalities: ['text'] }] }
      async *stream() { throw new Error('unexpected model request') }
    }())
    controller = startTeam(ctx, { home })
    const startup = await controller.ready
    assert.equal(startup.state, 'ready', startup.startupError?.message)
    assert.equal(route?.path, '/dsh-agent-team/v040')
    const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' }
    const peer = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
    const { handler } = route
    async function request(action, data, caller = peer) {
      const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield JSON.stringify({ action, data }) } }
      let status, result
      const res = { destroyed: false, writeHead(n) { status = n }, end(body) { result = JSON.parse(body) } }
      await handler(req, res, caller)
      return { status, result }
    }
    async function rpc(action, data) {
      const { status, result } = await request(action, data)
      assert.equal(status, 200, action + ': ' + result?.error)
      return result.value
    }
    await run({ ctx, rpc, workspace, request, controller, route: () => route })
  } finally {
    try { await controller?.stop() } finally {
      await ctx.fiber.dispose()
      for (const [key, value] of Object.entries(old)) if (value === undefined) delete process.env[key]; else process.env[key] = value
      if (root) for (const dir of [dirname(root), root, join(root, 'dist')]) await chmod(dir, 0o700)
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
}
