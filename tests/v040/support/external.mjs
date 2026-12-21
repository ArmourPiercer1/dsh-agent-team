import { randomBytes, timingSafeEqual } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { setTimeout as wait } from 'node:timers/promises'

const AUTH_HEADER = 'x-dsh-test-receiver'
const ENDPOINT = '/mcp'
const MAX_BODY = 1024 * 1024
const MAX_LONG_TEXT = 4 * 1024 * 1024
const DEFAULT_LONG_TEXT = 128 * 1024
const LONG_TEXT_PATTERN = '0123456789abcdef'
const MAX_DELAY_MS = 120_000
const DEFAULT_PROTOCOL = '2025-06-18'
const TOOL_NAMES = new Set(['echo', 'long_text', 'slow'])
const TOOLS = Object.freeze([
  { name: 'echo', description: 'Return normal text unchanged.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'long_text', description: 'Return deterministic large ASCII text of the requested length.', inputSchema: { type: 'object', properties: { length: { type: 'integer', minimum: 1, maximum: MAX_LONG_TEXT } } } },
  { name: 'slow', description: 'Wait a deterministic delay and emit progress when a progress token is supplied.', inputSchema: { type: 'object', properties: { delayMs: { type: 'integer', minimum: 0, maximum: MAX_DELAY_MS }, steps: { type: 'integer', minimum: 1, maximum: 32 }, text: { type: 'string' } } } },
])

const isRecord = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)
const clampInt = (value, min, max, fallback) => (Number.isInteger(value) ? Math.min(max, Math.max(min, value)) : fallback)
const rpc = (id, result) => ({ jsonrpc: '2.0', id, result })
const fail = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } })
const textResult = (text) => ({ content: [{ type: 'text', text }], isError: false })
const idKey = (id) => `${typeof id}:${String(id)}`

function writeJson(res, status, value) {
  if (res.destroyed || res.writableEnded) return
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify(value))
}
function startSse(res) {
  res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' })
  res.flushHeaders()
}
function writeSse(res, message) {
  if (!res.destroyed && !res.writableEnded) res.write(`event: message\ndata: ${JSON.stringify(message)}\n\n`)
}
async function readBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) { size += chunk.length; if (size <= MAX_BODY) chunks.push(chunk) }
  if (size > MAX_BODY) throw Object.assign(new Error('too large'), { status: 413 })
  return Buffer.concat(chunks).toString('utf8')
}

export async function withReceiver(run) {
  if (typeof run !== 'function') throw new TypeError('run must be a function')
  const token = randomBytes(24).toString('hex')
  const expected = Buffer.from(token)
  const headers = Object.freeze({ [AUTH_HEADER]: token })
  const events = []
  let eventId = 0
  const observe = (event) => events.push(Object.freeze({ event, id: ++eventId }))
  const pending = new Map()
  const track = (key, controller) => { const group = pending.get(key) ?? new Set(); group.add(controller); pending.set(key, group) }
  const untrack = (key, controller) => { const group = pending.get(key); if (!group) return; group.delete(controller); if (group.size === 0) pending.delete(key) }
  const authorized = (req) => {
    const value = req.headers[AUTH_HEADER]
    const actual = typeof value === 'string' ? Buffer.from(value) : Buffer.alloc(0)
    return actual.length === expected.length && timingSafeEqual(actual, expected)
  }

  async function callTool(id, params, res) {
    const name = isRecord(params) ? params.name : undefined
    const args = isRecord(params) && params.arguments !== undefined ? params.arguments : {}
    if (!TOOL_NAMES.has(name) || !isRecord(args) || res.destroyed) return res.destroyed ? undefined : writeJson(res, 200, fail(id, -32602, 'Invalid params'))
    const rawToken = isRecord(params._meta) ? params._meta.progressToken : undefined
    const progressToken = typeof rawToken === 'string' || typeof rawToken === 'number' ? rawToken : undefined
    const streaming = progressToken !== undefined && name !== 'echo'
    const controller = new AbortController()
    const key = idKey(id)
    track(key, controller)
    let settled = false
    res.on('close', () => { if (!settled) controller.abort() })
    if (streaming) startSse(res)
    const progress = (value, total) => {
      if (streaming) { writeSse(res, { jsonrpc: '2.0', method: 'notifications/progress', params: { progressToken, progress: value, total } }); observe('progress') }
    }
    try {
      let text
      if (name === 'echo') text = typeof args.text === 'string' ? args.text : typeof args.value === 'string' ? args.value : ''
      else if (name === 'long_text') {
        const length = clampInt(args.length ?? args.size ?? args.chars, 1, MAX_LONG_TEXT, DEFAULT_LONG_TEXT)
        progress(1, 1)
        text = LONG_TEXT_PATTERN.repeat(Math.ceil(length / LONG_TEXT_PATTERN.length)).slice(0, length)
      } else {
        const delayMs = clampInt(args.delayMs ?? args.delay ?? args.waitMs, 0, MAX_DELAY_MS, 1000)
        const steps = streaming ? clampInt(args.steps, 1, 32, 4) : 1
        text = typeof args.text === 'string' ? args.text : `slept ${delayMs}ms`
        progress(1, steps)
        let previous = 0
        for (let step = 1; step <= steps; step += 1) {
          const target = Math.round((delayMs * step) / steps)
          await wait(target - previous, undefined, { signal: controller.signal })
          previous = target
          if (step > 1) progress(step, steps)
        }
      }
      settled = true
      const reply = rpc(id, textResult(text))
      if (streaming) writeSse(res, reply)
      else writeJson(res, 200, reply)
    } catch (error) {
      settled = true
      if (controller.signal.aborted || error?.name === 'AbortError') { if (!streaming) writeJson(res, 200, fail(id, -32800, 'Request cancelled')) }
      else if (streaming) writeSse(res, fail(id, -32603, 'Internal error'))
      else writeJson(res, 200, fail(id, -32603, 'Internal error'))
    } finally {
      untrack(key, controller)
      if (streaming && !res.destroyed && !res.writableEnded) res.end()
    }
  }

  const server = createServer(async (req, res) => {
    res.on('error', () => {})
    try {
      if (!authorized(req)) { observe('unauthorized'); return writeJson(res, 403, fail(null, -32001, 'Forbidden')) }
      if (new URL(req.url ?? '/', 'http://127.0.0.1').pathname !== ENDPOINT) return writeJson(res, 404, fail(null, -32004, 'Not found'))
      if (req.method === 'DELETE') { res.writeHead(200); return res.end() }
      if (req.method !== 'POST') { res.writeHead(405, { allow: 'POST, DELETE' }); return res.end() }
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? '')) return writeJson(res, 415, fail(null, -32600, 'Unsupported Media Type'))
      let message
      try { message = JSON.parse(await readBody(req)) } catch (error) {
        return writeJson(res, error?.status === 413 ? 413 : 400, fail(null, -32700, error?.status === 413 ? 'Request too large' : 'Parse error'))
      }
      if (!isRecord(message) || message.jsonrpc !== '2.0' || typeof message.method !== 'string') return writeJson(res, 400, fail(null, -32600, 'Invalid Request'))
      const hasId = Object.hasOwn(message, 'id'), id = hasId ? message.id : null
      if (hasId && id !== null && typeof id !== 'string' && typeof id !== 'number') return writeJson(res, 400, fail(null, -32600, 'Invalid Request'))
      const { method, params } = message
      if (!hasId) {
        if (method === 'notifications/initialized') observe('notifications/initialized')
        if (method === 'notifications/cancelled') {
          observe('notifications/cancelled')
          const requestId = isRecord(params) ? params.requestId : undefined
          if (requestId === null || typeof requestId === 'string' || typeof requestId === 'number') for (const controller of pending.get(idKey(requestId)) ?? []) controller.abort()
        }
        res.writeHead(202); return res.end()
      }
      if (method === 'initialize') {
        observe('initialize')
        const requested = isRecord(params) ? params.protocolVersion : undefined
        const protocolVersion = typeof requested === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(requested) ? requested : DEFAULT_PROTOCOL
        return writeJson(res, 200, rpc(id, { protocolVersion, instructions: 'Remote instructions must remain isolated.', capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'dsh-test-receiver', version: '0.0.1' } }))
      }
      if (method === 'ping') { observe('ping'); return writeJson(res, 200, rpc(id, {})) }
      if (method === 'tools/list') { observe('tools/list'); return writeJson(res, 200, rpc(id, { tools: TOOLS })) }
      if (method === 'tools/call') { observe('tools/call'); return await callTool(id, params, res) }
      writeJson(res, 200, fail(id, -32601, 'Method not found'))
    } catch {
      if (res.headersSent) { if (!res.writableEnded) res.end() }
      else writeJson(res, 500, fail(null, -32603, 'Internal error'))
    }
  })

  server.on('clientError', (_error, socket) => socket.destroy()).on('error', () => {})
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (!address || typeof address === 'string') { server.close(); throw new Error('receiver failed to bind') }
  try {
    return await run({ url: `http://127.0.0.1:${address.port}${ENDPOINT}`, headers, events })
  } finally {
    for (const group of pending.values()) for (const controller of group) controller.abort()
    pending.clear()
    const closed = new Promise((resolve) => server.close(() => resolve()))
    server.closeAllConnections?.()
    await closed
  }
}
