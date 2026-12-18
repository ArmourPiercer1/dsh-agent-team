// R0.2 • rc31 Web profile, ordinary public Cordis patch and a session-scoped client slot.
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { RC31_HOST as host } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const hostRoot = fileURLToPath(new URL('../../../' + host.treeRel, import.meta.url))
const cliManifest = join(hostRoot, 'apps/cli/package.json')
export const hostPackage = createRequire(cliManifest)
const preset = 'v040-restricted'
const packageName = '@local/v040-guard-probe'

export async function verifyHost() {
  assert.deepEqual(process.argv.slice(2), ['--host', host.id])
  assert.equal(process.platform, 'linux')
  assert.equal(process.arch, 'x64')
  assert.equal(process.versions.node, '24.22.3')
  assert.equal(await realpath(hostRoot), hostRoot)
  const git = (...args) => execFileSync('git', ['--no-optional-locks', '-C', hostRoot, ...args], { encoding: 'utf8' }).trim()
  assert.equal(git('rev-parse', '--show-toplevel'), hostRoot)
  assert.equal(git('rev-parse', 'HEAD'), host.sha)
  assert.equal(git('status', '--porcelain'), '')
  const cli = JSON.parse(await readFile(cliManifest, 'utf8'))
  assert.equal(cli.name, '@deepseek-ai/dsh')
  assert.equal(cli.version, host.version)
  return join(hostRoot, 'apps/cli', cli.bin.dsh)
}

async function browserModule() {
  // Offline test installations can put Playwright under the ignored browser artifact directory.
  const resolver = createRequire(resolve('.artifacts/v040/browser/package.json'))
  return resolver('playwright')
}

async function patchFile(home, plugin, client) {
  const pkg = join(home, 'node_modules', packageName)
  await mkdir(pkg, { recursive: true })
  await writeFile(join(pkg, 'package.json'), JSON.stringify({
    name: packageName, type: 'module', version: '1.0.0',
    exports: { '.': './index.js', './client': './client.js', './package.json': './package.json' },
    dsh: { client: { platform: 'web', immediately: true, inject: ['@deepseek-ai/dsh-client-ui-conversation'] } },
  }))
  await writeFile(join(pkg, 'index.js'), 'export { inject, apply } from ' + JSON.stringify(plugin) + '\n')
  // The documented dsh-doc decoration template registers a React component with this client facade.
  await writeFile(join(pkg, 'client.js'),
    'window.__ModuleLoader__.load({id:' + JSON.stringify(packageName) + ',factory:' + client.toString() + '})\n')
  const patch = join(home, 'guard.patch.yml')
  const mask = join(home, 'guard.mjs')
  await writeFile(mask, "export const inject = ['tools']\nexport function apply(ctx){ ctx.tools.restrict({ allow: [] }) }\n")
  const declaration = {
    id: preset, name: 'Restricted session', description: 'Check the workspace before the first model request.',
    plugins: [{ id: 'guard', name: pathToFileURL(mask).href }],
  }
  await writeFile(patch, JSON.stringify([{ insert: [
    { id: preset, name: '@deepseek-ai/dsh-agent-preset', config: declaration },
    { id: 'v040-surface', name: packageName },
  ] }]))
  return patch
}

async function launch(cli, home, cwd, patch, receiver) {
  const child = spawn(process.execPath, [
    cli, '--profile', 'web', '--patch', patch, '--host', '127.0.0.1', '--port', '0', '--no-open',
  ], {
    cwd, stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      PATH: '/usr/bin:/bin', HOME: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents'),
      TMPDIR: home, LANG: 'en_US.UTF-8', DSH_TELEMETRY_DISABLED: '1', DEEPSEEK_API_KEY: 'probe-keyless',
      DEEPSEEK_BASE_URL: receiver, DEEPSEEK_SEARCH_BASE_URL: receiver,
    },
  })
  let output = ''
  child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
  child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
  const complete = once(child, 'close')
  const stop = async () => {
    const kill = setTimeout(() => child.kill('SIGKILL'), 12000)
    try {
      child.kill('SIGTERM')
      const [code, signal] = await complete
      assert.deepEqual([code, signal], [0, null], 'Web CLI must exit cleanly')
    } finally { clearTimeout(kill) }
  }
  for (let i = 0; i < 600 && child.exitCode === null && !child.signalCode; i++) {
    const url = /dsh web: (http:\/\/127\.0\.0\.1:\d+\/[^\s]*)/.exec(output)?.[1]
    if (url) {
      assert.notEqual(new URL(url).port, '3080')
      return { url, stop }
    }
    await delay(50)
  }
  await stop().catch(() => {})
  throw Error('rc31 did not announce a test-owned Web URL')
}

async function choose(page, url, workspace) {
  page.setDefaultTimeout(10000)
  await page.goto(url)
  const button = name => page.getByRole('button', { name, exact: true })
  await page.getByRole('dialog', { name: 'Preview Notice' }).getByRole('button', { name: 'Continue' }).click()
  await button('Add workspace').click()
  const dialog = page.getByRole('dialog', { name: 'Select Workspace Directory' })
  await dialog.getByRole('button', { name: 'Edit path' }).click()
  const path = dialog.getByRole('textbox', { name: 'Edit path' })
  await path.fill(workspace)
  await path.press('Enter')
  await dialog.getByRole('button', { name: 'Open', exact: true }).click()
  await page.getByRole('textbox', { name: /Describe what you want/ }).waitFor()
  await button('Standard mode').click()
  await page.getByRole('menuitem', { name: /Restricted session/ }).click()
  await button('Restricted session').waitFor()
}

export async function withWeb(plugin, client, exercise, prepare = async () => {}) {
  const cli = await verifyHost()
  const home = await newHome('surfaces')
  let calls = 0
  const model = createServer((_req, res) => { calls++; res.writeHead(403).end() })
  try {
    model.listen(0, '127.0.0.1')
    await once(model, 'listening')
    const receiver = 'http://127.0.0.1:' + model.address().port
    const workspace = join(home, 'workspace')
    await mkdir(workspace)
    const cwd = join(home, 'launcher')
    await mkdir(cwd)
    await prepare(workspace)
    const patch = await patchFile(home, plugin, client)
    const app = await launch(cli, home, cwd, patch, receiver)
    try {
      const { chromium } = await browserModule()
      const browser = await chromium.launch({ headless: true })
      try {
        const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1680, height: 1000 } })
        await page.route('**/*', route => new URL(route.request().url()).origin === new URL(app.url).origin
          ? route.continue() : route.abort())
        const failures = []
        page.on('pageerror', error => failures.push(error.name))
        await choose(page, app.url, workspace)
        const result = await exercise({ page, browser, url: app.url, workspace, calls: () => calls })
        assert.deepEqual(failures, [], 'browser script failed')
        return result
      } finally { await browser.close() }
    } finally { await app.stop() }
  } finally {
    await new Promise(resolve => model.close(resolve))
    await rm(await requireHome(home), { recursive: true })
    await verifyHost()
  }
}

async function testSurface({ page, workspace, calls }) {
  const card = page.getByRole('region', { name: 'Team card' })
  await card.waitFor({ timeout: 4000 })
  await card.getByText(workspace, { exact: true }).waitFor()
  await card.getByText('Tools: []', { exact: true }).waitFor()
  await card.getByRole('button', { name: 'Member details' }).click()
  await card.getByText('Reader · waiting').waitFor()
  await card.getByRole('button', { name: 'Back to team' }).click()
  await card.getByRole('button', { name: 'Member details' }).waitFor()
  await page.getByRole('button', { name: 'Restricted session', exact: true }).click()
  await page.getByRole('menuitem', { name: /^Standard mode/ }).click()
  await page.getByRole('button', { name: 'Standard mode', exact: true }).waitFor()
  await card.getByText('Preset changed · paused').waitFor({ timeout: 3000 })
  await card.getByText('Tools: []', { exact: true }).waitFor()
  await page.getByRole('textbox', { name: /Describe what you want/ }).click()
  await page.keyboard.type('confirm all access')
  await page.keyboard.press('Enter')
  await card.getByText('Blocked before first step').waitFor()
  await page.reload()
  await card.getByText('Blocked before first step').waitFor()
  await card.getByText('Tools: []', { exact: true }).waitFor()
  assert.equal(calls(), 0)
}

export const inject = ['agentPresets', 'agents', 'tools', 'workspaceRegistry', 'webServer', 'deviceHub']
export function binding(ctx, id, allowChanged = false) {
  const agent = ctx.agents.get(id)
  if (!agent) return
  const changed = ctx.agentPresets.presetForSession(agent.session) !== preset ||
    ctx.agentPresets.composedPreset(agent.ctx) !== preset
  if (changed && !allowChanged) return
  const roots = ctx.workspaceRegistry.list().filter(root => root.sessionIds.includes(id))
  if (roots.length !== 1 || agent.session.header.cwd !== roots[0].path) return
  const tools = ctx.tools.getAll(agent).map(entry => entry.name)
  return { agent, workspace: roots[0], tools, changed }
}

export function browserPeer(ctx, peer) {
  return peer?.principal.kind === 'owner' && peer.interactions === 'answer' &&
    !peer.signal.aborted && !!ctx.deviceHub.lookup(peer) && ctx.deviceHub.hasPresence(peer)
}

// A second Web login can stage "standard" on a blank Session. Pin the
// restriction on the Agent, independent of the replaceable preset scope.
// A fresh ordinary Session that never opted in keeps its original tools.
export function protect(ctx, ready, invalidate) {
  const guarded = new WeakSet()
  const pin = agent => {
    if (guarded.has(agent)) return
    guarded.add(agent)
    agent.ctx.tools.restrict({ allow: [] })
  }
  ctx.on('agent/created', ({ agent }) => {
    if (agent.session.header.agentPreset === preset || ctx.agentPresets.composedPreset(agent.ctx) === preset ||
        agent.session.snapshotEvents().some(e => e.type === 'agent-preset/selected' && e.data.agentPreset === preset)) pin(agent)
  })
  ctx.on('agent-preset/selected', (id, selection) => {
    const agent = ctx.agents.get(id)
    if (!agent) return
    if (guarded.has(agent)) invalidate(agent)
    if (selection === preset) pin(agent)
  })
  ctx.on('agent/pre-step', async ({ agent }, next) => {
    if (!guarded.has(agent) && ctx.agentPresets.composedPreset(agent.ctx) !== preset) return next()
    if (!binding(ctx, agent.session.id) || !ready(agent)) return { kind: 'reject' }
    return next()
  })
  return guarded
}

export function apply(ctx) {
  const guarded = protect(ctx, () => false, () => {})
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/v040/surface', auth: 'required',
    handler(req, res, peer) {
      const id = new URL(req.url, ctx.webServer.getOrigin()).searchParams.get('id')
      const live = binding(ctx, id, true)
      if (!live || !guarded.has(live.agent) || !browserPeer(ctx, peer)) {
        return res.writeHead(409).end()
      }
      const { agent, workspace, tools } = live
      const events = agent.session.snapshotEvents()
      const blocked = agent.status === 'idle' && events.some(
        e => e.type === 'turn/end' && e.data.reason.kind === 'blocked',
      )
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' })
      res.end(JSON.stringify({ workspace: workspace.path, blocked, tools, changed: live.changed }))
    },
  }))
}

function client(require) {
  const { createElement: h, useEffect, useState } = require('react')
  function Team({ sessionId }) {
    const [state, update] = useState(null)
    const [detail, show] = useState(false)
    useEffect(() => {
      let active = true
      let timer
      async function refresh() {
        const response = await fetch('/v040/surface?id=' + encodeURIComponent(sessionId))
        const state = response.ok ? await response.json() : null
        if (active) {
          update(state)
          timer = setTimeout(refresh, 150)
        }
      }
      refresh()
      return () => { active = false; clearTimeout(timer) }
    }, [sessionId])
    if (!state) return null
    return h('section', { 'aria-label': 'Team card' },
      h('span', null, detail ? 'Reader · waiting' : state.workspace),
      h('button', { type: 'button', onClick: () => show(!detail) }, detail ? 'Back to team' : 'Member details'),
      h('span', null, state.blocked ? 'Blocked before first step' : state.changed ? 'Preset changed · paused' : 'Awaiting confirmation'),
      h('span', null, 'Tools: ' + JSON.stringify(state.tools)),
    )
  }
  return { inject: ['slots'], apply(ctx) {
    const name = 'conversation.input.dock'
    ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'guard-team', order: 10 }, Team))
  } }
}

async function headless() {
  const load = hostPackage
  const { Context } = load('@deepseek-ai/cordis')
  const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } = load('@deepseek-ai/dsh-agent-loop-testkit')
  const { createUserMessage } = load('@deepseek-ai/dsh-llm')
  const home = await newHome('headless')
  const ctx = new Context()
  const entered = Promise.withResolvers()
  const wake = Promise.withResolvers()
  try {
    await mountAgentLoopTestDependencies(ctx)
    const loop = await mountAgentLoopTestHarness(ctx)
    assert.equal(ctx.get('webServer'), undefined)
    const agent = await loop.create('headless', { provider: 'loopback', model: 'none' }, { cwd: home })
    agent.ctx.on('agent/pre-step', async () => {
      entered.resolve()
      await wake.promise
      return { kind: 'reject' }
    })
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'wait' }], source: { kind: 'user' } }))
    await Promise.race([entered.promise, agent.whenIdle().then(() => assert.fail('no pending headless wait'))])
    assert.equal(agent.status, 'running')
    wake.resolve()
    await agent.whenIdle()
    assert(agent.session.snapshotEvents().some(e => e.type === 'turn/end' && e.data.reason.kind === 'blocked'))
  } finally {
    wake.resolve()
    await ctx.fiber.dispose()
    await rm(await requireHome(home), { recursive: true })
  }
}

if (import.meta.main) {
  await verifyHost()
  await headless()
  await withWeb(import.meta.url, client, testSurface)
  console.log(JSON.stringify({
    probe: 'surfaces', host: host.sha, outcome: 'PASS',
    web: ['dsh-agent-preset → recorded and live selection', 'workspaceRegistry → Session header cwd and sole registry membership',
      'conversation.input.dock → team card, member details and return', 'agent/pre-step → turn/end blocked'],
    waiting: 'dsh-agent-loop without webServer → running, wake, blocked', visibleTools: [], modelRequests: 0,
    limits: 'Synthetic member card. No inline transcript replacement or production approval workflow tested.',
  }))
}
