/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"team-http","evidence":["test:pass"],"tests":[
  ["v040-r51-team-http-1","returns an owner JSON envelope from the captured route","Only a connected owner receives the current response envelope"],
  ["v040-r51-team-http-2","rejects invalid method origin fetch site and media type before dispatch","Cross-site and non-JSON requests never dispatch"],
  ["v040-r51-team-http-3","rejects invalid owner claims and unavailable hub identity","Missing owner identity, interaction rights or device presence block management calls"],
  ["v040-r51-team-http-4","rejects stale readiness before parsing or dispatch","A stopped team rejects all work before dispatch"],
  ["v040-r51-team-http-5","rejects readiness that turns stale during dispatch","A result cannot be returned after losing authority"],
  ["v040-r51-team-http-6","unregisters the captured route and closes its handler","A retired route rejects stale callers"],
  ["v040-r51-team-http-7","returns bounded conflict responses for dispatch failures","Failures disclose only stable error codes"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTeamHttp } from '../../../packages/runtime/src/composition/team-http.ts'

const ORIGIN = 'https://team.example'
const owner = () => ({ principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal })

const input = (body, { method = 'POST', headers = {} } = {}) => ({
  method,
  headers: { 'sec-fetch-site': 'same-origin', origin: ORIGIN, 'content-type': 'application/json', ...headers },
  async *[Symbol.asyncIterator]() { yield typeof body === 'string' ? body : JSON.stringify(body) },
})

function response() {
  const res = { destroyed: false, status: 0, headers: {}, body: '',
    writeHead(status, headers) { res.status = status; res.headers = headers }, end(body = '') { res.body = body } }
  return res
}

function route(dispatch = async () => null, { ready = () => true, hub } = {}) {
  let registered, releases = 0
  const host = {
    webServer: { getOrigin: () => ORIGIN, register(value) { registered = value; return async () => { releases += 1 } } },
    deviceHub: hub ?? { lookup: value => value, hasPresence: () => true },
  }
  const unregister = registerTeamHttp(host, dispatch, ready)
  assert.equal(typeof unregister, 'function')
  return { registered, unregister, releases: () => releases }
}

async function call(app, peer = owner(), options, body = { action: 'team-status', data: {} }) {
  const res = response()
  await app.registered.handler(input(body, options), res, peer)
  return res
}

function assertError(res, status = 403, error = 'TEAM_OWNER_REQUIRED') {
  assert.deepEqual([res.status, JSON.parse(res.body)], [status, { error }])
}

test('returns an owner JSON envelope from the captured route', async () => {
  const peer = owner(), body = { action: 'team-status', data: { teamId: 'team-1' } }
  let received, seen
  const hub = { lookup(value) { seen = value; return { id: 'owner-1' } }, hasPresence(value) { return value === seen } }
  const app = route(async (request, current) => {
    assert.equal(current(), true)
    received = request
    return { revision: 4 }
  }, { hub })
  assert.deepEqual([app.registered.kind, app.registered.path, app.registered.auth], ['exact', '/dsh-agent-team/v040', 'required'])
  const res = await call(app, peer, undefined, body)
  assert.deepEqual(received, body)
  assert.equal(seen, peer)
  assert.equal(res.status, 200)
  assert.equal(res.body, JSON.stringify({ value: { revision: 4 } }))
  assert.deepEqual(res.headers, {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store',
    'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY',
  })
})

test('rejects invalid method origin fetch site and media type before dispatch', async () => {
  let dispatched = 0
  const app = route(async () => { dispatched += 1 })
  const cases = [{ method: 'GET' }, { headers: { 'sec-fetch-site': 'cross-site' } }, { headers: { origin: undefined } },
    { headers: { origin: 'https://other.example' } }, { headers: { 'content-type': 'application/json; charset=utf-8' } }]
  for (const options of cases) assertError(await call(app, owner(), options))
  assert.equal(dispatched, 0)
})

test('rejects invalid owner claims and unavailable hub identity', async () => {
  let dispatched = 0
  const dispatch = async () => { dispatched += 1 }
  const peers = [{ ...owner(), principal: { kind: 'guest' } }, { ...owner(), signal: AbortSignal.abort() },
    { ...owner(), interactions: 'observe' }]
  const app = route(dispatch)
  for (const peer of peers) assertError(await call(app, peer))
  for (const hub of [{ lookup: () => undefined, hasPresence: () => true }, { lookup: () => ({}), hasPresence: () => false }])
    assertError(await call(route(dispatch, { hub })))
  assert.equal(dispatched, 0)
})

test('rejects stale readiness before parsing or dispatch', async () => {
  let dispatched = 0
  const app = route(async () => { dispatched += 1 }, { ready: () => false })
  assertError(await call(app, owner(), undefined, '{'))
  assert.equal(dispatched, 0)
})

test('rejects readiness that turns stale during dispatch', async () => {
  let ready = true, dispatched = 0
  const app = route(async (request, current) => {
    dispatched += 1; assert.equal(current(), true); ready = false
    return { revision: 9 }
  }, { ready: () => ready })
  assertError(await call(app))
  assert.equal(dispatched, 1)
  ready = true
  const interrupted = route(async () => {
    ready = false
    throw new Error('TEAM_MEMBERS_CHANGED')
  }, { ready: () => ready })
  assertError(await call(interrupted))
})

test('unregisters the captured route and closes its handler', async () => {
  let dispatched = 0
  const app = route(async () => { dispatched += 1 })
  await app.unregister()
  assert.equal(app.releases(), 1)
  assertError(await call(app))
  assert.equal(dispatched, 0)
})

test('returns bounded conflict responses for dispatch failures', async () => {
  const app = route(async request => { throw new Error(request.data.known ? 'TEAM_POLICY_UNAVAILABLE' : 'private storage detail') })
  const known = await call(app, owner(), undefined, { action: 'team-status', data: { known: true } })
  assertError(known, 409, 'TEAM_POLICY_UNAVAILABLE')
  assertError(await call(app), 409, 'TEAM_ACTION_UNAVAILABLE')
})
