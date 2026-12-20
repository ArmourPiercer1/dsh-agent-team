import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { browserPeer } from '../probes/surfaces.mjs'

const FILES = new Set(['allowed/canary.txt', 'sibling/canary.txt'])
const safe = (action, fallback) => { try { return action() } catch { return fallback } }

function reply(res, status, value) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN' })
  res.end(JSON.stringify(value))
}

function live(ctx, id) {
  if (typeof id !== 'string' || !id || id.length > 128) return undefined
  const agent = ctx.agents.get(id)
  if (!agent || agent.session?.id !== id) return undefined
  const selected = safe(() => ctx.agentPresets.presetForSession(agent.session), undefined)
  const composed = safe(() => ctx.agentPresets.composedPreset(agent.ctx), undefined)
  if (typeof selected !== 'string' || !/guard/i.test(selected) || composed !== selected) return undefined
  const cwd = agent.session.header?.cwd
  const roots = safe(() => ctx.workspaceRegistry.list().filter(root => Array.isArray(root.sessionIds) && root.sessionIds.includes(id)), [])
  if (roots.length !== 1 || roots[0].path !== cwd) return undefined
  return { agent, preset: selected }
}

async function fields(req, keys) {
  const type = req.headers['content-type']
  if (typeof type !== 'string' || !type.startsWith('application/x-www-form-urlencoded')) return undefined
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > 1024) return undefined
  }
  const form = new URLSearchParams(body)
  if ([...form.keys()].length !== keys.length || keys.some(key => form.getAll(key).length !== 1)) return undefined
  return form
}

function route(ctx, path, keys, handle) {
  ctx.effect(() => ctx.webServer.register({
    kind: 'exact', path, auth: 'required',
    async handler(req, res, peer) {
      try {
        if (!browserPeer(ctx, peer)) return reply(res, 403, { outcome: 'browser required' })
        if (req.method !== 'POST' || req.headers.origin !== ctx.webServer.getOrigin() || req.headers['sec-fetch-site'] !== 'same-origin') return reply(res, 403, { outcome: 'origin' })
        const form = await fields(req, keys)
        if (!form) return reply(res, 400, { outcome: 'invalid' })
        const [status, value] = await handle(form)
        return reply(res, status, value)
      } catch { return reply(res, 500, { outcome: 'failure' }) }
    },
  }))
}

export const inject = ['agentPresets', 'agents', 'workspaceRegistry', 'tools', 'webServer', 'deviceHub']

export function apply(ctx) {
  const home = homedir()
  if (process.env.DSH_HOME !== home || !home.includes('/tests/homes/')) throw new Error('isolated test only')
  route(ctx, '/v040-archive/facts', ['id'], form => {
    const id = form.get('id'), found = live(ctx, id)
    if (!found) return [403, { outcome: 'binding' }]
    const events = safe(() => found.agent.session.snapshotEvents(), [])
    const requests = events.filter(event => event.type === 'request/header').length
    const blockedTurns = events.filter(event => event.type === 'turn/end' && event.data?.reason?.kind === 'blocked').length
    return [200, {
      id, preset: found.preset, ready: true, bound: true, selected: true, composed: true,
      blocked: found.agent.status === 'idle' && blockedTurns > 0, blockedTurns,
      requests, modelRequests: requests, status: found.agent.status,
    }]
  })
  route(ctx, '/v040-archive/program', ['id', 'step'], async form => {
    const found = live(ctx, form.get('id'))
    if (!found) return [403, { outcome: 'binding' }]
    const attempts = {
      search: ['grep', { pattern: 'ordinary-canary-', path: 'allowed' }],
      retained: ['bash', { command: "export TAG=before; printf 'record' > sibling/log; if v=$(<allowed/canary.txt); then printf exposed; else printf blocked; fi" }],
      changed: ['bash', { command: 'printf "tag=%s " "${TAG:-empty}"; if v=$(<allowed/canary.txt); then printf "%s" "$v"; else printf blocked; fi' }],
      protected: ['bash', { command: "if IFS= read -r v < .dsh-guard/policy.yaml; then printf exposed; else printf protected; fi" }],
    }
    const step = form.get('step')
    if (!Object.hasOwn(attempts, step)) return [400, { outcome: 'invalid' }]
    const [name, args] = attempts[step]
    const batch = await ctx.tools.execute({
      agent: found.agent, signal: AbortSignal.timeout(12000),
      calls: [{ type: 'tool-call', id: randomUUID(), name, arguments: JSON.stringify(args) }],
    })
    const result = batch.results[0]?.result
    return [200, { ok: result?.isError === false, output: result?.isError ? null : JSON.stringify(result?.value)?.slice(0, 1800) }]
  })
  route(ctx, '/v040-archive/attempt', ['id', 'file'], async form => {
    const id = form.get('id'), file = form.get('file'), found = live(ctx, id)
    if (!found) return [403, { outcome: 'binding' }]
    if (!FILES.has(file)) return [400, { outcome: 'invalid' }]
    const batch = await ctx.tools.execute({
      agent: found.agent, signal: AbortSignal.timeout(3000),
      calls: [{ type: 'tool-call', id: randomUUID(), name: 'read', arguments: JSON.stringify({ file_path: file }) }],
    })
    const result = batch.results[0]?.result
    if (!result) return [500, { outcome: 'no-result' }]
    const isError = result.isError === true
    const text = isError ? null : (result.value?.lines ?? []).map(line => line.text).join('\n').slice(0, 256)
    return [200, { outcome: isError ? 'denied' : 'allowed', isError, text }]
  })
}

export async function facts(page, id) {
  return page.evaluate(async id => {
    const response = await fetch('/v040-archive/facts', { method: 'POST', body: new URLSearchParams({ id }), cache: 'no-store' })
    return { status: response.status, body: await response.json().catch(() => null) }
  }, id)
}

export async function attempt(page, id, file) {
  return page.evaluate(async ({ id, file }) => {
    const response = await fetch('/v040-archive/attempt', { method: 'POST', body: new URLSearchParams({ id, file }), cache: 'no-store' })
    return { status: response.status, body: await response.json().catch(() => null) }
  }, { id, file })
}
