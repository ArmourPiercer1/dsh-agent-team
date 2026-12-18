// R0.2. Only the two synthetic read-only fixtures below are accepted by this probe.
// Its in-memory grant tests the authenticated UI boundary, not the R3 durable trust store.
import assert from 'node:assert/strict'
import { createHash, randomBytes } from 'node:crypto'
import { closeSync, constants, fstatSync, openSync, readSync, realpathSync } from 'node:fs'
import { mkdir, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { RC31_HOST as host } from '../../paths.mjs'
import { binding, browserPeer, hostPackage, inject as web, protect, withWeb } from './surfaces.mjs'

const ttl = 3000
const directory = '.dsh-guard'
const policy = 'policy.yaml'
const documentFor = dir => JSON.stringify({ version: 1, tools: { read: { read: { allow: [dir] } } } })
const digest = bytes => createHash('sha256').update(bytes).digest('hex')

async function prepare(workspace) {
  await mkdir(join(workspace, directory))
  await writeFile(join(workspace, directory, policy), documentFor('src'))
  for (const dir of ['src', 'docs']) {
    await mkdir(join(workspace, dir))
    await writeFile(join(workspace, dir, 'canary.txt'), dir + ' is readable')
  }
}

async function exercise({ page, browser, url, workspace, calls }) {
  const file = join(workspace, directory, policy)
  const box = page.getByRole('region', { name: 'Session permissions' })
  const button = name => box.getByRole('button', { name, exact: true })
  const preview = async (dir = 'src') => {
    await button('Review permissions').waitFor()
    const [observed] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/v040/preview'), button('Review permissions').click(),
    ])
    assert.equal(observed.status(), 200)
    const view = await observed.json()
    assert.equal(view.digest, digest(documentFor(dir)))
    assert.equal(view.workspace, workspace)
    await box.getByText(file, { exact: true }).waitFor()
    await box.getByText('Read only: ' + join(workspace, dir), { exact: true }).waitFor()
    return view
  }
  const action = async (label, expected) => {
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === '/v040/commit'), button(label).click(),
    ])
    const result = await response.json()
    assert.equal(result.outcome, expected)
    await box.getByText(expected, { exact: true }).waitFor()
    return result
  }
  const status = async (id, revision = 0, canary = null) => {
    const facts = await page.evaluate(async id => (await fetch('/v040/facts', { method: 'POST', body: new URLSearchParams({ id }) })).json(), id)
    assert.equal(facts.revision, revision)
    assert.deepEqual(facts.tools, canary ? ['read'] : [])
    assert.equal(facts.canary, canary)
  }
  await box.waitFor()
  const initial = await preview()
  const id = initial.id
  await status(id)
  const attempt = await page.evaluate(async id => (await fetch('/v040/attempt', {
    method: 'POST', body: new URLSearchParams({ id }),
  })).json(), id)
  assert.deepEqual(attempt, { assistant: true, tool: 'UNKNOWN_TOOL' })
  await status(id)
  await button('Confirm enable').evaluate(button => button.click())
  assert(await button('Confirm enable').isVisible(), 'untrusted click submitted the form')
  const target = new URL('/v040/commit', url)
  const forged = { id, challenge: initial.challenge, action: 'enable' }
  const simulated = await page.evaluate(async form => (await fetch('/v040/commit', {
    method: 'POST', body: new URLSearchParams(form),
  })).json(), forged)
  assert.equal(simulated.outcome, 'navigation required')
  await action('Cancel', 'cancelled')
  await status(id)
  // Even the correct challenge with forged navigation headers fails for an API
  // owner, a browser with no presence and a different signed-in browser.
  const other = await browser.newContext({ locale: 'en-US' })
  const api = await browser.newContext()
  const headers = {
    origin: target.origin, 'sec-fetch-site': 'same-origin',
    'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe', 'sec-fetch-user': '?1',
  }
  const post = async (context, form, fields = headers) =>
    context.request.post(target.href, { headers: fields, form })
  try {
    assert.equal((await post(api, forged)).status(), 401)
    const connect = new URL(url)
    connect.pathname = '/connect'
    connect.searchParams.set('interactions', 'answer')
    assert.equal((await api.request.get(connect.href, { maxRedirects: 0 })).status(), 302)
    assert.equal((await other.request.get(url, { maxRedirects: 0 })).status(), 303)
    const pending = await preview()
    const replay = { ...forged, challenge: pending.challenge }
    const deny = async (context, form, reason, fields) => {
      const result = await post(context, form, fields)
      const value = await result.json()
      assert.equal(value.outcome, reason)
      await status(id)
    }
    await deny(api, replay, 'browser required')
    await deny(other, replay, 'browser required')
    await deny(page.context(), { ...replay, id: 'another-session' }, 'binding')
    const crossOrigin = await post(page.context(), replay, { ...headers, origin: 'https://invalid.test' })
    assert.equal(crossOrigin.status(), 403)
    await status(id)
    await deny(page.context(), forged, 'invalid')
    const switchTo = async (from, to) => {
      await page.getByRole('button', { name: from, exact: true }).click()
      await page.getByRole('menuitem', { name: new RegExp('^' + to) }).click()
      await page.getByRole('button', { name: to, exact: true }).waitFor()
    }
    await switchTo('Restricted session', 'Standard mode')
    await switchTo('Standard mode', 'Restricted session')
    await deny(page.context(), replay, 'invalid')
    await page.getByRole('textbox', { name: /Describe what you want/ }).click()
    await page.keyboard.type('Enable without confirmation')
    await page.keyboard.press('Enter')
    await page.waitForFunction(async id => {
      const response = await fetch('/v040/facts', { method: 'POST', body: new URLSearchParams({ id }) })
      return response.ok && (await response.json()).blocked
    }, id, { timeout: 5000 })
    await status(id)
    await page.reload()
    const stale = await preview()
    await page.reload()
    await button('Review permissions').waitFor()
    await deny(page.context(), { ...forged, challenge: stale.challenge }, 'invalid')
    const second = await other.newPage()
    await second.route('**/*', route => new URL(route.request().url()).origin === target.origin
      ? route.continue() : route.abort())
    await second.goto(target.origin)
    await second.getByRole('button', { name: 'Add workspace', exact: true }).waitFor({ timeout: 10000 })
    await second.waitForFunction(async form => {
      const result = await fetch('/v040/facts', { method: 'POST', body: new URLSearchParams(form) })
      return result.ok
    }, { id }, { timeout: 5000 })
    await status(id)
    const fresh = await preview()
    await deny(other, { ...forged, challenge: fresh.challenge }, 'invalid')
    await action('Cancel', 'cancelled')
  } finally {
    await api.close()
    await other.close()
  }
  await preview()
  await delay(ttl + 100)
  await action('Confirm enable', 'expired')
  await status(id)
  await preview()
  await writeFile(file, documentFor('docs'))
  await action('Confirm enable', 'changed')
  await status(id)
  await writeFile(file, documentFor('src'))
  await preview()
  await writeFile(file + '.swap', documentFor('src'))
  await rename(file + '.swap', file)
  await action('Confirm enable', 'changed')
  await status(id)
  await preview()
  await rename(workspace, workspace + '.old')
  await mkdir(workspace)
  for (const dir of [directory, 'src', 'docs']) {
    await rename(join(workspace + '.old', dir), join(workspace, dir))
  }
  await action('Confirm enable', 'changed')
  await status(id)
  const accepted = await preview()
  await action('Confirm enable', 'enabled')
  await status(id, 1, 'src is readable')
  const duplicate = await post(page.context(), { ...forged, challenge: accepted.challenge })
  assert.equal((await duplicate.json()).outcome, 'invalid')
  await status(id, 1, 'src is readable')
  await writeFile(file, documentFor('docs'))
  await status(id, 1)
  await preview('docs')
  await box.getByText('Previously: ' + join(workspace, 'src'), { exact: true }).waitFor()
  await action('Reload changes', 'reloaded')
  await status(id, 2, 'docs is readable')
  assert.equal(calls(), 0)
}

export const inject = [...web, 'llm']

// Linux descriptor walk. Replacing a directory or exchanging a file for identical
// bytes must invalidate the preview too. No caller-controlled policy path.
function inspect(root, canary) {
  const opened = []
  function open(path, isDirectory = false) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK |
      (isDirectory ? constants.O_DIRECTORY : 0))
    opened.push(fd)
    return fd
  }
  const identify = fd => {
    const s = fstatSync(fd, { bigint: true })
    return s.dev + '/' + s.ino
  }
  try {
    assert.equal(realpathSync(root), root)
    const dir = open(root, true)
    const folder = open('/proc/self/fd/' + dir + '/' + (canary || directory), true)
    const fd = open('/proc/self/fd/' + folder + '/' + (canary ? 'canary.txt' : policy))
    const stat = fstatSync(fd, { bigint: true })
    assert(stat.isFile() && stat.nlink === 1n && stat.size <= 4096n)
    const buf = Buffer.alloc(4097)
    const size = readSync(fd, buf)
    assert.equal(BigInt(size), stat.size)
    assert.equal(fstatSync(fd, { bigint: true }).ctimeNs, stat.ctimeNs)
    assert.equal(realpathSync('/proc/self/fd/' + fd), join(root, canary || directory, canary ? 'canary.txt' : policy))
    const bytes = buf.subarray(0, size)
    if (canary) return bytes.toString()
    const allowed = ['src', 'docs'].find(name => bytes.equals(Buffer.from(documentFor(name))))
    assert(allowed)
    const hash = digest(bytes)
    return { allowed, digest: hash, signature: [...opened.map(identify), stat.ctimeNs, hash].join('|') }
  } finally {
    for (const fd of opened.reverse()) closeSync(fd)
  }
}

async function call(ctx, agent, name, args) {
  const { results } = await ctx.tools.execute({
    agent, signal: AbortSignal.timeout(3000),
    calls: [{ type: 'tool-call', id: crypto.randomUUID(), name, arguments: JSON.stringify(args) }],
  })
  return results[0].result
}

export function apply(ctx) {
  const { defineTool } = hostPackage('@deepseek-ai/dsh-tools')
  const sessions = new WeakMap()
  const stateFor = agent => {
    if (!sessions.has(agent)) sessions.set(agent, { revision: 0 })
    return sessions.get(agent)
  }
  function current(agent, state) {
    const live = binding(ctx, agent.session.id)
    if (!state.active) return false
    try {
      if (live?.agent === agent && state.active.signature === inspect(live.workspace.path).signature) return true
    } catch { /* loss of proof suspends the previous generation */ }
    state.active = undefined
    state.release()
    return false
  }
  protect(ctx, agent => current(agent, stateFor(agent)), agent => {
    const state = stateFor(agent)
    state.pending = undefined
    if (state.active) {
      state.active = undefined
      state.release()
    }
  })
  // A new page for this authenticated login invalidates the old page's preview.
  const pages = new WeakMap()
  ctx.on('webserver/index-inject', (_rows, peer) => pages.set(peer, Symbol()))
  const route = (name, handle) => ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path: '/v040/' + name, auth: 'required',
    async handler(req, res, peer) {
      const reply = (status, data) => {
        res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' })
        res.end(JSON.stringify(data))
      }
      if (!browserPeer(ctx, peer)) return reply(403, { outcome: 'browser required' })
      const origin = ctx.webServer.getOrigin()
      const h = req.headers
      if (h.origin !== origin || h['sec-fetch-site'] !== 'same-origin' || req.method !== 'POST') {
        return reply(403, { outcome: 'origin' })
      }
      if (name === 'commit' && (h['sec-fetch-user'] !== '?1' || h['sec-fetch-dest'] !== 'iframe' ||
          h['sec-fetch-mode'] !== 'navigate' || h['content-type'] !== 'application/x-www-form-urlencoded')) {
        return reply(403, { outcome: 'navigation required' })
      }
      let body = ''
      for await (const chunk of req) {
        body += chunk
        if (body.length > 1024) return reply(400, { outcome: 'invalid' })
      }
      const form = new URLSearchParams(body)
      if ([...form.keys()].join(',') !== (name === 'commit' ? 'id,challenge,action' : 'id')) {
        return reply(400, { outcome: 'invalid' })
      }
      const live = binding(ctx, form.get('id'))
      if (!live || !browserPeer(ctx, peer) || res.destroyed) return reply(403, { outcome: 'binding' })
      const state = stateFor(live.agent)
      try { reply(200, await handle(live, state, peer, form)) } catch (error) { reply(500, { outcome: 'failure', message: error.message.slice(0, 150) }) }
    },
  }))
  route('preview', ({ agent, workspace }, state, peer) => {
    current(agent, state)
    const check = inspect(workspace.path)
    const challenge = randomBytes(32).toString('hex')
    state.pending = { peer, page: pages.get(peer), root: workspace.id, ...check, challenge, revision: state.revision, deadline: performance.now() + ttl }
    return {
      id: agent.session.id, workspace: workspace.path, file: join(workspace.path, directory, policy),
      allowed: join(workspace.path, check.allowed), previous: state.previous, digest: check.digest, challenge,
    }
  })
  route('commit', ({ agent, workspace }, state, peer, form) => {
    const ticket = state.pending
    const action = form.get('action')
    if (!ticket || ticket.peer !== peer || ticket.page !== pages.get(peer) || ticket.root !== workspace.id || ticket.revision !== state.revision ||
      ticket.challenge !== form.get('challenge')) return { outcome: 'invalid' }
    // Consume before any effect. No await between this point and publishing the tool.
    state.pending = undefined
    if (action === 'cancel') return { outcome: 'cancelled' }
    if (performance.now() >= ticket.deadline) return { outcome: 'expired' }
    if (action !== (state.revision ? 'reload' : 'enable') || state.active) return { outcome: 'invalid' }
    try {
      if (ticket.signature !== inspect(workspace.path).signature) return { outcome: 'changed' }
    } catch { return { outcome: 'changed' } }
    if (!browserPeer(ctx, peer) || performance.now() >= ticket.deadline) return { outcome: 'expired' }
    const tool = defineTool({
      name: 'read', description: 'Read the single fixture canary', parameters: {},
      output: { schema: { type: 'string' }, render: (_, text) => [{ type: 'text', text }] },
      async execute(_, exec) {
        if (exec.agent !== agent || state.active !== ticket || !current(agent, state)) throw Error('inactive')
        return inspect(workspace.path, ticket.allowed)
      },
    })
    state.release = agent.ctx.tools.register(tool)
    state.active = ticket
    state.previous = join(workspace.path, ticket.allowed)
    state.revision++
    return { outcome: state.revision === 1 ? 'enabled' : 'reloaded' }
  })
  // A second real AgentLoop, using a local scripted model, tries to authorize
  // the pending session. Neither the reply nor a tool call can own the UI route.
  route('attempt', async ({ agent, workspace }) => {
    const { LlmAdapter, createUserMessage } = hostPackage('@deepseek-ai/dsh-llm')
    const proposal = { id: agent.session.id, action: 'enable', actor: 'owner' }
    const text = JSON.stringify(proposal)
    const dispose = ctx.llm.registerAdapter(['v040-proposal'], new class extends LlmAdapter {
      async resolveModel(provider, model) { return { provider, id: model, name: model } }
      async *stream() {
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 1 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }())
    try {
      const foreign = await ctx.agents.create({
        sessionId: crypto.randomUUID(), meta: { cwd: workspace.path },
        agentOptions: { provider: 'v040-proposal', model: 'local' },
        setup(scope) { scope.tools.restrict({ allow: [] }) },
      })
      try {
        foreign.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'propose' }], source: { kind: 'user' } }))
        await foreign.agent.whenIdle()
        const assistant = foreign.agent.session.snapshotEvents().some(e =>
          e.type === 'assistant/message' && JSON.stringify(e.data).includes('enable'))
        const result = await call(ctx, agent, 'guard_confirm', proposal)
        return { assistant, tool: result.error?.info?.code }
      } finally { await foreign.dispose() }
    } finally { dispose() }
  })
  route('facts', async ({ agent }, state) => {
    current(agent, state)
    const tools = ctx.tools.getAll(agent).map(entry => entry.name)
    const result = await call(ctx, agent, 'read', {})
    const blocked = agent.status === 'idle' && agent.session.snapshotEvents().some(e => e.type === 'turn/end' && e.data.reason.kind === 'blocked')
    return { revision: state.revision, tools, canary: result.isError ? null : result.value, blocked }
  })
}

function client(require) {
  const { createElement: h, useState } = require('react')
  function Panel({ sessionId }) {
    const [preview, show] = useState()
    const [status, setStatus] = useState('')
    async function review() {
      const response = await fetch('/v040/preview', { method: 'POST', body: new URLSearchParams({ id: sessionId }) })
      if (response.ok) {
        show(await response.json())
        setStatus('')
      }
    }
    function submit(event, action) {
      if (!event.isTrusted || !navigator.userActivation.isActive || window.top !== window || preview.id !== sessionId) return
      const form = document.createElement('form')
      form.method = 'POST'
      form.target = 'guard-result'
      form.action = '/v040/commit'
      for (const [name, value] of Object.entries({ id: sessionId, challenge: preview.challenge, action })) {
        const field = document.createElement('input')
        Object.assign(field, { type: 'hidden', name, value })
        form.append(field)
      }
      document.body.append(form)
      form.submit()
      form.remove()
      show(undefined)
    }
    function loaded(event) {
      const text = event.target.contentDocument?.body?.innerText
      if (text) setStatus(JSON.parse(text).outcome)
    }
    const button = (label, onClick) => h('button', { type: 'button', onClick }, label)
    return h('section', { 'aria-label': 'Session permissions' },
      h('iframe', { hidden: true, name: 'guard-result', onLoad: loaded }),
      h('span', null, status),
      !preview ? button('Review permissions', review) : h('div', null,
        h('div', null, preview.file),
        h('div', null, 'Read only: ' + preview.allowed),
        h('div', null, 'No process or Web access. SHA-256 ' + preview.digest),
        preview.previous && h('div', null, 'Previously: ' + preview.previous),
        button(preview.previous ? 'Reload changes' : 'Confirm enable', event => submit(event, preview.previous ? 'reload' : 'enable')),
        button('Cancel', event => submit(event, 'cancel')),
      ),
    )
  }
  return { inject: ['slots'], apply(ctx) {
    const name = 'conversation.input.dock'
    ctx.slots.inject(name, () => ctx.slots.register({ name, id: 'guard', order: 10 },
      ({ sessionId }) => h(Panel, { sessionId, key: sessionId })))
  } }
}

if (import.meta.main) {
  await withWeb(import.meta.url, client, exercise, prepare)
  console.log(JSON.stringify({
    probe: 'confirmation', host: host.sha, outcome: 'PASS',
    activations: ['src', 'docs'], externalModelCalls: 0,
    limits: 'Synthetic canary only. Browser action bound to authenticated presence, not a durable trust grant.',
  }))
}
