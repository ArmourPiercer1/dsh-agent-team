/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"issue-1076","evidence":["test:pass"],"tests":[
  ["v040-r1076-skill-diagnostics","Skill content failures carry library, skill, kind and reason through create, HTTP and the UI","A real v8 Team create with bad skills across two libraries returns all structured failures with bounded reasons and no host paths; the client shows every failure"],
  ["v040-r1076-skill-diagnostics-safe","Malformed or foreign errors do not leak paths and stay bounded","Skill error details are emitted only for this runtime's explicit SkillContentError, bounded in HTTP and client text; forged errors fall back to the generic code message"]]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { registerTeamHttp } from '../../../packages/runtime/src/composition/team-http.ts'
import { SkillContentError } from '../../../packages/runtime/src/application/skills.ts'
import { reason, rpc } from '../../../packages/client/src/ui/gateway.ts'
import { source } from './team-kit.mjs'
import { withManagement } from './management.mjs'

const hashOf = text => 'sha256:' + createHash('sha256').update(text).digest('hex')
const ORIGIN = 'https://team.example'
const owner = () => ({ principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal })
const input = (body, { headers = {} } = {}) => ({
  method: 'POST',
  headers: { 'sec-fetch-site': 'same-origin', origin: ORIGIN, 'content-type': 'application/json', ...headers },
  async *[Symbol.asyncIterator]() { yield JSON.stringify(body) },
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
  return registered
}
async function call(app, body) {
  const res = response()
  await app.handler(input(body), res, owner())
  return res
}

test('Skill content failures carry library, skill, kind and reason through create, HTTP and the UI', { timeout: 30_000 }, async () => {
  await withManagement(async ({ controller, request, rpc: rpcHost, workspace }) => {
    const home = controller.runtime.config.home
    const alpha = join(home, 'alpha-skills'), beta = join(home, 'beta-skills')
    const files = {
      alpha: {
        'good-skill': '---\nname: good-skill\ndescription: good skill\n---\n\nGood.\n',
        'hash-skill': '---\nname: hash-skill\ndescription: hash skill\n---\n\nHash body.\n',
      },
      beta: {
        'bad-yaml-skill': '---\nname: bad-yaml-skill\ndescription: uses: unquoted colon\n---\n\nBody.\n',
        'bad-name-skill': '---\nname: other-name\ndescription: wrong name\n---\n\nBody.\n',
      },
    }
    for (const [library, entries] of Object.entries(files)) {
      for (const [name, text] of Object.entries(entries)) {
        await mkdir(join(home, library === 'alpha' ? 'alpha-skills' : 'beta-skills', name), { recursive: true })
        await writeFile(join(home, library === 'alpha' ? 'alpha-skills' : 'beta-skills', name, 'SKILL.md'), text)
      }
    }
    const document = structuredClone((await source(1)).data)
    document.schemaVersion = 8
    document.skillLibraries = [
      { id: 'alpha', path: alpha, skills: [
        { name: 'good-skill', hash: hashOf(files.alpha['good-skill']) },
        { name: 'missing-skill', hash: hashOf('missing') },
        { name: 'hash-skill', hash: 'sha256:' + 'b'.repeat(64) },
      ] },
      { id: 'beta', path: beta, skills: [
        { name: 'bad-yaml-skill', hash: hashOf(files.beta['bad-yaml-skill']) },
        { name: 'bad-name-skill', hash: hashOf(files.beta['bad-name-skill']) },
      ] },
    ]
    const blueprint = writeBlueprint(document)
    const preview = await rpcHost('preview', { workspace, source: blueprint })
    const refused = await request('create', {
      workspace, name: 'Bad Skill Team', source: blueprint, digest: preview.digest,
    })
    assert.equal(refused.status, 409)
    const body = refused.result
    assert.equal(body.error, 'SKILL_CONTENT_INVALID')
    assert.ok(Array.isArray(body.failures))
    assert.equal(body.failures.length, 4)
    assert.equal(body.library, body.failures[0].library)
    assert.equal(body.skill, body.failures[0].skill)
    assert.equal(body.kind, body.failures[0].kind)
    assert.equal(body.reason, body.failures[0].reason)
    const bySkill = Object.fromEntries(body.failures.map(item => [item.skill, item]))
    assert.equal(bySkill['missing-skill'].library, 'alpha')
    assert.equal(bySkill['missing-skill'].kind, 'missing_file')
    assert.match(bySkill['missing-skill'].reason, /missing|unreadable/i)
    assert.equal(bySkill['hash-skill'].kind, 'hash_mismatch')
    assert.match(bySkill['hash-skill'].reason, /sha256 mismatch/)
    assert.equal(bySkill['bad-yaml-skill'].library, 'beta')
    assert.equal(bySkill['bad-yaml-skill'].kind, 'frontmatter_invalid')
    assert.match(bySkill['bad-yaml-skill'].reason, /YAML frontmatter/)
    assert.equal(bySkill['bad-name-skill'].kind, 'frontmatter_invalid')
    assert.match(bySkill['bad-name-skill'].reason, /must equal directory name/)
    assert.ok(!JSON.stringify(body).includes(home), 'skill diagnostics must not expose the host library path')
    assert.ok(!JSON.stringify(body).includes('stack'))

    const saved = globalThis.fetch
    globalThis.fetch = async (_url, init) => {
      const payload = JSON.parse(init.body)
      const result = await request(payload.action, payload.data)
      return new Response(JSON.stringify(result.result), { status: result.status, headers: { 'content-type': 'application/json' } })
    }
    try {
      const shown = await rpc('create', {
        workspace, name: 'Bad Skill Team', source: blueprint, digest: preview.digest,
      }).then(() => assert.fail('expected a skill content refusal'), failure => failure)
      assert.equal(shown.message, 'SKILL_CONTENT_INVALID')
      const text = reason(shown)
      assert.match(text, /技能内容不可用（4 项）/)
      for (const skill of Object.values(bySkill)) {
        assert.ok(text.includes(`${skill.library}/${skill.skill}`), `reason must name ${skill.library}/${skill.skill}`)
        assert.ok(text.includes(skill.kind), `reason must name ${skill.kind}`)
      }
      assert.ok(!text.includes(home), 'UI reason must not expose the host library path')
      assert.ok(text.length <= 2000, 'skill reason must stay bounded')
    } finally {
      globalThis.fetch = saved
    }
  })
})

test('Malformed or foreign errors do not leak paths and stay bounded', async () => {
  const privateReason = '/host/private/secret ' + 'r'.repeat(1000)
  const app = route(async request => {
    const kind = request.action === 'preview' ? request.data?.source : request.action
    if (kind === 'bounded') {
      throw new SkillContentError([{
        library: 'a'.repeat(200), skill: 'b'.repeat(200), kind: 'missing_file', reason: privateReason,
      }])
    }
    if (kind === 'forged') {
      throw Object.assign(new Error('private storage detail'), {
        code: 'SKILL_CONTENT_INVALID',
        failures: [{ library: 'local', skill: 'evil', kind: 'missing_file', reason: privateReason }],
      })
    }
    throw new Error('private storage detail')
  })

  const bounded = await call(app, { action: 'bounded', data: {} })
  assert.equal(bounded.status, 409)
  const boundedBody = JSON.parse(bounded.body)
  assert.equal(boundedBody.error, 'SKILL_CONTENT_INVALID')
  assert.equal(boundedBody.failures.length, 1)
  assert.ok(boundedBody.library.length <= 128 && boundedBody.library.endsWith('…'))
  assert.ok(boundedBody.skill.length <= 128 && boundedBody.skill.endsWith('…'))
  assert.ok(boundedBody.reason.length <= 600 && boundedBody.reason.endsWith('…'))
  assert.equal(boundedBody.kind, 'missing_file')

  const forged = await call(app, { action: 'forged', data: {} })
  assert.deepEqual([forged.status, JSON.parse(forged.body)], [409, { error: 'SKILL_CONTENT_INVALID' }])
  assert.ok(!forged.body.includes('private storage detail') && !forged.body.includes('/host/private'))

  const saved = globalThis.fetch
  try {
    globalThis.fetch = async (_url, init) => {
      const payload = JSON.parse(init.body)
      const res = response()
      await app.handler(input(payload), res, owner())
      return new Response(res.body, { status: res.status, headers: { 'content-type': 'application/json' } })
    }
    const shown = await rpc('preview', { workspace: '/work', source: 'forged' }).then(
      () => assert.fail('expected the refusal'), failure => failure,
    )
    const text = reason(shown)
    assert.ok(text.includes('技能内容不可用'))
    assert.ok(!text.includes('/host/private'))
    assert.ok(text.length <= 2000)
  } finally {
    globalThis.fetch = saved
  }

  globalThis.fetch = async () => new Response(JSON.stringify({
    error: 'SKILL_CONTENT_INVALID',
    failures: [{ library: 'local', skill: 'evil', kind: 'not-a-kind', reason: privateReason }],
  }), { status: 409, headers: { 'content-type': 'application/json' } })
  try {
    const bad = await rpc('preview', { workspace: '/work', source: 'malformed' }).then(
      () => assert.fail('expected the refusal'), failure => failure,
    )
    assert.equal(reason(bad).includes('/host/private'), false)
    assert.ok(reason(bad).length <= 2000)
  } finally {
    globalThis.fetch = saved
  }
})
