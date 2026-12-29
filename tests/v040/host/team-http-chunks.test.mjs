/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"a6-team-http-chunks","evidence":["test:pass"],"tests":[
  ["v040-a6-1012-chunks","Team HTTP parses a large multibyte JSON body from many tiny chunks","Reject quadratic chunk accumulation by parsing a near-limit UTF-8 body split across hundreds of thousands of one-byte chunks without losing the JSON value or the time bound"],
  ["v040-a6-1012-invalid","Team HTTP keeps the size, UTF-8 and JSON request failures","Oversized bodies, invalid UTF-8, empty bodies and malformed JSON are rejected before dispatch with the existing bounded response"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTeamHttp } from '../../../packages/runtime/src/composition/team-http.ts'

const ORIGIN = 'https://team.example'
const owner = () => ({ principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal })

function request(chunks, { method = 'POST', headers = {} } = {}) {
  return {
    method,
    headers: { 'sec-fetch-site': 'same-origin', origin: ORIGIN, 'content-type': 'application/json', ...headers },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function chunked(bytes, size) {
  return request((function* () {
    for (let offset = 0; offset < bytes.length; offset += size) {
      yield bytes.subarray(offset, Math.min(offset + size, bytes.length))
    }
  })())
}

function response() {
  const res = { destroyed: false, status: 0, headers: {}, body: '',
    writeHead(status, headers) { res.status = status; res.headers = headers }, end(body = '') { res.body = body } }
  return res
}

function route(dispatch = async () => null) {
  let registered
  const host = {
    webServer: { getOrigin: () => ORIGIN, register(value) { registered = value; return async () => {} } },
    deviceHub: { lookup: value => value, hasPresence: () => true },
  }
  registerTeamHttp(host, dispatch, () => true)
  return { registered }
}

async function invoke(app, body, peer = owner()) {
  const res = response()
  await app.registered.handler(body, res, peer)
  return res
}

test('Team HTTP parses a large multibyte JSON body from many tiny chunks', async () => {
  let received
  const app = route(async (request, current) => {
    assert.equal(current(), true)
    received = request
    return { ok: true }
  })
  const pad = '😀'.repeat(120000)
  const payload = { action: 'team-status', data: { pad } }
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  assert.ok(bytes.length > 450_000 && bytes.length < 1024 * 1024)
  const started = performance.now()
  const res = await invoke(app, chunked(bytes, 1))
  const elapsed = performance.now() - started
  assert.equal(res.status, 200, res.body)
  assert.deepEqual(received, payload)
  assert.equal(res.body, JSON.stringify({ value: { ok: true } }))
  assert.ok(elapsed < 15000, `tiny-chunk parse took ${elapsed}ms`)
})

test('Team HTTP keeps the size, UTF-8 and JSON request failures', async () => {
  let dispatched = 0
  const app = route(async () => {
    dispatched += 1
    return { ok: true }
  })
  const tooLarge = new TextEncoder().encode(JSON.stringify({ action: 'team-status', data: { pad: 'x'.repeat(1024 * 1024) } }))
  assert.ok(tooLarge.length > 1024 * 1024)
  const cases = [
    chunked(tooLarge, 4096),
    request([Buffer.from('{"action":"team-status","data":{"pad":"'), Buffer.from([0xff]), Buffer.from('"}}')]),
    request([]),
    request([Buffer.from('{')]),
  ]
  for (const candidate of cases) {
    const res = await invoke(app, candidate)
    assert.deepEqual([res.status, JSON.parse(res.body)], [400, { error: 'TEAM_REQUEST_INVALID' }])
  }
  assert.equal(dispatched, 0)
})
