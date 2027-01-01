// Optional P5.2 acceptance exercise for the real Team product with a fixed
// Guard build. This is intentionally not a *.test.mjs case: Guard is a separate
// product repository/BUILD INPUT, never imported as source. Run:
//
//   DSH_SESSION_GUARD_ROOT=/path/to/built/dsh-session-guard/package \
//     [DSH_AGENT_TEAM_ROOT=/path/to/built/dsh-agent-team/package] \
//     node tests/v040/team/managed-integration.mjs
//
// It proves the Guard-first and Team-first load orders, a real Leader/Member
// managed session, fixed collaboration tools, no Team-native resource fallback,
// and a Guard resource lease joining the same Agent's tool directory.
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { installHost, addWorkspace, callTool } from '../ordinary/host.mjs'
import { source } from '../host/team-kit.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'
const teamEntry = process.env.DSH_AGENT_TEAM_ROOT === undefined
  ? pathToFileURL(join(import.meta.dirname, '../../../packages/runtime/src/composition/team.ts')).href
  : pathToFileURL(join(process.env.DSH_AGENT_TEAM_ROOT, 'dist', 'index.mjs')).href
const { startTeam } = await import(teamEntry)

const guardRoot = process.env.DSH_SESSION_GUARD_ROOT
if (!guardRoot) {
  console.error('DSH_SESSION_GUARD_ROOT must point at a built dsh-session-guard package root')
  process.exit(2)
}
const guardEntry = pathToFileURL(join(guardRoot, 'dist', 'index.mjs')).href
const MANAGED = 'dsh-guard-managed-v040'

function toolNames(ctx, agent) {
  return ctx.tools.getAll(agent).map(tool => tool.name).sort()
}

async function order(kind) {
  const home = await newHome('p5-team-' + kind)
  const workspace = await newHome('p5-team-ws-' + kind)
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map(key => [key, process.env[key]]))
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let controller
  let guardFiber
  try {
    Object.assign(process.env, env)
    await chmod(home, 0o700)
    await mkdir(join(workspace, 'src'))
    await mkdir(join(workspace, 'out'))
    await mkdir(join(workspace, '.dsh-guard'))
    await writeFile(join(workspace, 'src', 'note.txt'), 'managed-note-' + kind)
    await writeFile(join(workspace, 'src', 'large.txt'), Array.from({ length: 1000 }, (_, line) => 'large-managed-' + kind + '-' + line + '-' + 'x'.repeat(20)).join('\n') + '\n')
    await writeFile(join(workspace, '.dsh-guard', 'policy.yaml'),
      'version: 1\ntools:\n  read:\n    read:\n      allow: [src]\n')
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    const routes = new Map()
    const origin = 'https://team.example'
    ctx.provide('webServer', {
      getOrigin: () => origin,
      register(route) { routes.set(route.path, route); return () => routes.delete(route.path) },
    })
    ctx.provide('deviceHub', { lookup: peer => peer, hasPresence: () => true })
    ctx.provide('approval', { request: async () => 'unavailable', overrideOf: () => undefined })
    ctx.provide('subagents', { startActivation: async () => { throw new Error('unavailable') } })
    ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'one' }) })
    const { LlmAdapter } = await import('@deepseek-ai/dsh-llm')
    ctx.llm.registerAdapter(['local'], new (class extends LlmAdapter {
      async listModels(provider) {
        return [{ id: 'one', name: 'Local fixture', provider, inputModalities: ['text'] }]
      }
      async *stream() { throw new Error('unexpected model request') }
    })())
    const startGuard = async () => {
      guardFiber = await ctx.plugin(await import(guardEntry), {})
      for (let i = 0; i < 400 && !ctx.get('sessionGuard'); i++) await new Promise(resolve => setTimeout(resolve, 25))
      assert.ok(ctx.get('sessionGuard'), kind + ': Guard service registered')
    }
    if (kind === 'guard-first') await startGuard()
    controller = startTeam(ctx, { home, managedMode: true })
    const startup = await controller.ready
    assert.equal(startup.state, 'ready', kind + ': ' + startup.startupError?.message)
    if (kind === 'team-first') await startGuard()
    const teamRoute = () => {
      const route = routes.get('/dsh-agent-team/v040')
      assert.ok(route, kind + ': Team route registered')
      return route
    }
    const headers = { 'content-type': 'application/json', origin, 'sec-fetch-site': 'same-origin' }
    const peer = { principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal }
    async function request(action, data) {
      const req = { method: 'POST', headers, async *[Symbol.asyncIterator]() { yield JSON.stringify({ action, data }) } }
      let status, result
      const res = { destroyed: false, writeHead(value) { status = value }, end(body) { result = JSON.parse(body) } }
      await teamRoute().handler(req, res, peer)
      return { status, result }
    }
    async function rpc(action, data) {
      const { status, result } = await request(action, data)
      assert.equal(status, 200, kind + ': ' + action + ' ' + JSON.stringify(result))
      return result.value
    }
    const blueprint = await source(1)
    const preview = await rpc('preview', { source: blueprint.source, workspace })
    assert.equal(preview.managed?.enabled, true, kind + ': preview advertises the managed-mode entry')
    assert.equal(preview.managed?.available, true, kind + ': preview advertises Guard availability')
    const { digest } = preview
    const created = await rpc('create', {
      workspace, name: 'Managed ' + kind, source: blueprint.source, digest, managed: true,
    })
    const leader = ctx.agents.get(created.sessionId)
    assert.ok(leader, kind + ': leader Agent exists')
    assert.equal(ctx.agentPresets.presetForSession(leader.session), MANAGED, kind + ': leader managed preset')
    assert.equal(ctx.agentPresets.composedPreset(leader.ctx), MANAGED, kind + ': leader composed preset')
    const leaderTools = toolNames(ctx, leader)
    assert.ok(leaderTools.includes('team_status'), kind + ': leader collaboration tool')
    assert.ok(!leaderTools.includes('read'), kind + ': no Team-native resource fallback before Guard lease')
    assert.ok(!leaderTools.includes('team_shell_ask'), kind + ': team_shell_ask excluded')
    assert.ok(!leaderTools.includes('wait_agent'), kind + ': wait_agent excluded')
    const status = await callTool(ctx, leader, 'team_status', {})
    assert.equal(status.isError, false, kind + ': team_status executes: ' + status.error?.message)

    const shown = await rpc('show', { workspace, team: created.team })
    const hired = await rpc('hire', {
      workspace, team: created.team, template: 'researcher', revision: shown.revision,
    })
    const opened = await rpc('open', { workspace, team: created.team, member: hired.member })
    const member = ctx.agents.get(opened.sessionId)
    assert.ok(member, kind + ': member Agent exists')
    assert.equal(ctx.agentPresets.presetForSession(member.session), MANAGED, kind + ': member managed preset')
    const memberTools = toolNames(ctx, member)
    assert.ok(!memberTools.includes('read'), kind + ': member has no Team-native read')
    assert.ok(!memberTools.includes('team_shell_ask'), kind + ': member excludes team_shell_ask')
    assert.ok(memberTools.some(name => name.startsWith('team_')), kind + ': member collaboration tools')

    async function guardPost(path, form, navigation = false) {
      const route = routes.get(path)
      assert.ok(route, kind + ': missing Guard route ' + path)
      const body = new URLSearchParams(form).toString()
      const req = {
        method: 'POST',
        headers: {
          origin, 'sec-fetch-site': 'same-origin',
          'content-type': navigation ? 'application/x-www-form-urlencoded' : 'application/json',
          ...(navigation ? { 'sec-fetch-user': '?1', 'sec-fetch-dest': 'iframe', 'sec-fetch-mode': 'navigate' } : {}),
        },
        async *[Symbol.asyncIterator]() { yield body },
      }
      let status, text
      const res = { destroyed: false, writeHead(value) { status = value }, end(value) { text = value } }
      await route.handler(req, res, peer)
      return { status, body: text === undefined ? undefined : JSON.parse(text) }
    }
    // Exercise both trust scopes introduced by the Guard P4 increment: the
    // workspace scope is shared by same-workspace Guard sessions, the session
    // scope is in-memory for the current Guard activation. Team only passes the
    // human's explicit choice through; it never grants trust itself.
    for (const [sessionId, trustScope] of [
      [created.sessionId, 'workspace'],
      [opened.sessionId, 'session'],
    ]) {
      const preview = await guardPost('/dsh-session-guard/preview', { id: sessionId })
      assert.equal(preview.status, 200, kind + ': ' + JSON.stringify(preview.body))
      if (preview.body.outcome === 'preview') {
        const committed = await guardPost('/dsh-session-guard/commit', {
          id: sessionId, challenge: preview.body.challenge, action: preview.body.action, scope: trustScope,
        }, true)
        assert.equal(committed.status, 200, kind + ': ' + JSON.stringify(committed.body))
        assert.equal(committed.body.outcome, 'enabled', kind + ': human trust enables Guard resources')
        assert.equal(committed.body.scope, trustScope, kind + ': Guard reports the selected trust scope')
      }
      const lease = await ctx.sessionGuard.establish({ sessionId, consumer: 'p5-team-integration', tools: ['read'] })
      assert.equal(lease.ok, true, kind + ': Guard resource lease ' + JSON.stringify(lease))
    }
    const withResource = toolNames(ctx, leader)
    assert.ok(withResource.includes('read'), kind + ': Guard resource tool joins the managed Agent')
    assert.ok(withResource.includes('team_status'), kind + ': collaboration survives the resource lease')
    assert.ok(withResource.includes('team_read_result'), kind + ': managed Leader exposes the result reader')
    const allowed = await callTool(ctx, leader, 'read', { file_path: 'src/note.txt' })
    assert.equal(allowed.isError, false, kind + ': Guard read allowed')
    assert.match(JSON.stringify(allowed), new RegExp('managed-note-' + kind))
    const denied = await callTool(ctx, leader, 'read', { file_path: 'out/other.txt' })
    assert.equal(denied.isError, true, kind + ': Guard read denied outside policy')
    const large = await callTool(ctx, leader, 'read', { file_path: 'src/large.txt' })
    assert.equal(large.isError, false, kind + ': Guard large read allowed: ' + large.error?.message)
    const hintMatch = large.content[0].text.match(/\{[^{}]*"tool":"team_read_result"[^{}]*\}/)
    assert.ok(hintMatch, kind + ': rendered read envelope exposes the paging hint')
    const hint = JSON.parse(hintMatch[0])
    assert.equal(hint.tool, 'team_read_result', kind + ': large resource result is paged through team_read_result')
    assert.ok(hint.bytes > 8192, kind + ': large result was captured above the inline limit')
    assert.ok(hint.handle, kind + ': result capture returned a handle')
    const page = await callTool(ctx, leader, hint.tool, { handle: hint.handle })
    assert.equal(page.isError, false, kind + ': managed team_read_result allowed: ' + page.error?.message)
    const first = JSON.parse(page.content[0].text)
    assert.match(first.text, new RegExp('large-managed-' + kind), kind + ': result reader returns the captured resource text')

    // Team unload releases the fixed set; a fresh Team over the same durable
    // records must reopen the managed team through Guard rather than falling
    // back to the native Team preset.
    await controller.stop()
    controller = undefined
    controller = startTeam(ctx, { home, managedMode: true })
    const restarted = await controller.ready
    assert.equal(restarted.state, 'ready', kind + ': restarted Team ready ' + restarted.startupError?.message)
    const reopened = await rpc('open', { workspace, team: created.team, member: hired.member })
    const resumed = ctx.agents.get(reopened.sessionId)
    assert.ok(resumed, kind + ': member resumed after Team restart')
    assert.equal(ctx.agentPresets.presetForSession(resumed.session), MANAGED, kind + ': resumed member keeps managed preset')
    const resumedTools = toolNames(ctx, resumed)
    assert.ok(resumedTools.some(name => name.startsWith('team_')), kind + ': resumed member regains collaboration through Guard')
    assert.ok(!resumedTools.includes('team_shell_ask'), kind + ': resumed member excludes team_shell_ask')
    assert.ok(!resumedTools.includes('read'), kind + ': resumed member has no resource without a new human lease')
    const resumedLeaderSession = (await rpc('open', { workspace, team: created.team })).sessionId
    const resumedLeader = ctx.agents.get(resumedLeaderSession)
    assert.ok(resumedLeader, kind + ': leader resumed after Team restart')
    assert.equal(ctx.agentPresets.presetForSession(resumedLeader.session), MANAGED, kind + ': resumed leader keeps managed preset')
    assert.ok(toolNames(ctx, resumedLeader).some(name => name.startsWith('team_')), kind + ': resumed leader regains collaboration')
    assert.ok(!toolNames(ctx, resumedLeader).includes('read'), kind + ': resumed leader has no resource without a new human lease')
    console.log('PASS managed Team integration (' + kind + '):', withResource.join(', '))
  } finally {
    try { await controller?.stop() } catch {}
    try { await guardFiber?.dispose() } catch {}
    try { await ctx.fiber.dispose() } catch {}
    for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value
    for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
  }
}

await order('guard-first')
await order('team-first')
console.log('PASS managed Team integration in both load orders')
