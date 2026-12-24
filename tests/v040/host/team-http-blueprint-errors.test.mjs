/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"team-http-blueprint-errors","evidence":["test:pass"],"tests":[
  ["v040-r51-team-http-blueprint-errors","blueprint refusals carry bounded code, path and message while other dispatch failures stay generic","BlueprintError details survive only a validated, bounded conflict response; the client shows them while unknown or malformed failures keep the generic reason"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { registerTeamHttp } from '../../../packages/runtime/src/composition/team-http.ts'
import { BlueprintError } from '../../../packages/domain/blueprint/src/fields.ts'
import { decodeBlueprint } from '../../../packages/domain/blueprint/src/decode.ts'
import { reason, rpc } from '../../../packages/client/src/ui/gateway.ts'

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

function route(dispatch) {
  let registered
  const host = {
    webServer: { getOrigin: () => ORIGIN, register(value) { registered = value; return async () => {} } },
    deviceHub: { lookup: value => value, hasPresence: () => true },
  }
  assert.equal(typeof registerTeamHttp(host, dispatch, () => true), 'function')
  return { registered }
}

async function call(app, body) {
  const res = response()
  await app.registered.handler(input(body), res, owner())
  return res
}

function refusal(source) {
  try { decodeBlueprint(source) } catch (error) { return error }
  assert.fail('expected a blueprint refusal')
}

test('blueprint refusals carry bounded code, path and message while other dispatch failures stay generic', async () => {
  const invalid = refusal('---\nschemaVersion: 9\n---\n')
  const app = route(async request => {
    const data = request.data
    if (data.kind === 'blueprint' || data.source === 'invalid') throw invalid
    if (data.kind === 'oversized' || data.source === 'oversized') throw new BlueprintError(
      'BLUEPRINT_INVALID', '$.members[' + 'p'.repeat(1000) + ']', 'detail ' + 'd'.repeat(2000))
    if (data.kind === 'unsafe') throw Object.assign(new Error('private storage detail'), {
      name: 'BlueprintError', code: 'not a safe code', path: '/host/private', message: 'private storage detail',
    })
    throw new Error('private storage detail')
  })

  const blueprint = await call(app, { action: 'preview', data: { kind: 'blueprint' } })
  assert.equal(blueprint.status, 409)
  const refusalBody = JSON.parse(blueprint.body)
  assert.deepEqual(Object.keys(refusalBody).sort(), ['code', 'error', 'message', 'path'])
  assert.equal(refusalBody.error, 'TEAM_BLUEPRINT_INVALID')
  assert.equal(refusalBody.code, 'SCHEMA_VERSION_MISMATCH')
  assert.equal(refusalBody.path, 'schemaVersion')
  assert.match(refusalBody.message, /supported blueprint schema versions are 3 through 7/)

  const oversized = await call(app, { action: 'preview', data: { kind: 'oversized' } })
  assert.equal(oversized.status, 409)
  const clipped = JSON.parse(oversized.body)
  assert.equal(clipped.error, 'TEAM_BLUEPRINT_INVALID')
  assert.equal(clipped.code, 'BLUEPRINT_INVALID')
  assert.ok(clipped.path.length <= 200 && clipped.path.endsWith('…'), 'blueprint path must be bounded')
  assert.ok(clipped.message.length <= 400 && clipped.message.endsWith('…'), 'blueprint message must be bounded')

  const unsafe = await call(app, { action: 'preview', data: { kind: 'unsafe' } })
  assert.deepEqual([unsafe.status, JSON.parse(unsafe.body)], [409, { error: 'TEAM_ACTION_UNAVAILABLE' }])
  assert.ok(!unsafe.body.includes('private storage detail') && !unsafe.body.includes('/host/private'))

  const unknown = await call(app, { action: 'preview', data: { kind: 'unknown' } })
  assert.deepEqual([unknown.status, JSON.parse(unknown.body)], [409, { error: 'TEAM_ACTION_UNAVAILABLE' }])
  assert.ok(!unknown.body.includes('private storage detail'))

  const saved = globalThis.fetch
  try {
    globalThis.fetch = async (_url, init) => {
      const request = JSON.parse(init.body)
      const res = response()
      await app.registered.handler(input({ action: request.action, data: request.data }), res, owner())
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json' } })
    }
    const shown = await rpc('preview', { workspace: '/work', source: 'invalid' }).then(
      () => assert.fail('expected a blueprint refusal'),
      failure => failure,
    )
    assert.equal(shown.message, 'TEAM_BLUEPRINT_INVALID')
    assert.equal(shown.code, 'SCHEMA_VERSION_MISMATCH')
    assert.equal(shown.path, 'schemaVersion')
    const text = reason(shown)
    assert.match(text, /蓝图核对失败/)
    assert.match(text, /SCHEMA_VERSION_MISMATCH/)
    assert.match(text, /schemaVersion/)
    assert.ok(text.length <= 600, 'blueprint reason must be bounded')

    const boundError = await rpc('preview', { workspace: '/work', source: 'oversized' }).then(
      () => assert.fail('expected a blueprint refusal'),
      failure => failure,
    )
    const boundText = reason(boundError)
    assert.match(boundText, /BLUEPRINT_INVALID/)
    assert.ok(boundText.length <= 600, 'bounded blueprint reason must stay bounded')

    globalThis.fetch = async () => new Response(JSON.stringify({
      error: 'TEAM_BLUEPRINT_INVALID', code: 'not a safe code', path: '/host/private', message: 'private storage detail',
    }), { status: 409, headers: { 'content-type': 'application/json' } })
    const malformed = await rpc('preview', { workspace: '/work', source: 'invalid' }).then(
      () => assert.fail('expected a blueprint refusal'),
      failure => failure,
    )
    assert.equal(reason(malformed), '暂时无法完成操作，请刷新后重试。')
  } finally {
    globalThis.fetch = saved
  }

  assert.equal(reason(new Error('TEAM_POLICY_UNAVAILABLE')), '蓝图需要当前环境无法提供的工具或权限，请核对配置。')
  assert.equal(reason(new Error('private storage detail')), '暂时无法完成操作，请刷新后重试。')
})
