/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"ports","evidence":["test:pass"],"tests":[
  ["v040-team-ports","Team HTTP and direct commands share authority and settle one approved action","Owner-only HTTP and direct commands observe identical reads, stale decisions do not write, and one approved shell request runs once"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { reviewBlueprint } from '../support/review-web.mjs'
import { registerTeamHttp } from '../../../packages/runtime/src/composition/team-http.ts'
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import { callTool } from '../ordinary/host.mjs'
import { withManagement } from '../host/management.mjs'
import { withTeam } from '../host/team-kit.mjs'

const ORIGIN = 'https://team.example'
const owner = () => ({ principal: { kind: 'owner' }, interactions: 'answer', signal: new AbortController().signal })
const guest = () => ({ ...owner(), principal: { kind: 'member' } })

const wire = (body, { method = 'POST', headers = {} } = {}) => ({
  method,
  headers: { 'sec-fetch-site': 'same-origin', origin: ORIGIN, 'content-type': 'application/json', ...headers },
  async *[Symbol.asyncIterator]() { yield typeof body === 'string' ? body : JSON.stringify(body) },
})
function reply() {
  const value = { destroyed: false, status: 0, headers: {}, body: '',
    writeHead(status, headers) { value.status = status; value.headers = headers }, end(body = '') { value.body = body } }
  return value
}
const stable = ({ team, workspace, name, revision, leader, members, generation, reviews }) =>
  ({ team, workspace, name, revision, leader, members, generation, reviews })

test('Team HTTP and direct commands share authority and settle one approved action', async () => {
  await withTeam(async ({ space, workspace, current, leader }) => {
    const target = {team:leader.channel.binding.team, workspace}
    const commands = teamCommands(space), captured = []
    let registered, ready = true, expire = false
    const unregister = registerTeamHttp({
      webServer: { getOrigin: () => ORIGIN, register(route) { registered = route; return async () => {} } },
      deviceHub: { lookup: peer => peer, hasPresence: peer => peer.principal.kind === 'owner' },
    }, async (request, live) => {
      captured.push(structuredClone(request))
      const result = await commands(request, live)
      if (expire) ready = false
      return result
    }, () => ready)
    assert.equal(typeof unregister, 'function')
    const direct = (action, data, live = current) => commands({ action, data }, live)
    async function http(body, peer = owner()) {
      const res = reply()
      await registered.handler(wire(body), res, peer)
      const json = JSON.parse(res.body)
      assert.equal(res.body, JSON.stringify(json))
      return { status: res.status, headers: res.headers, json }
    }
    async function both(action, data, project = value => value) {
      const mark = captured.length
      const value = await direct(action, data)
      const res = await http({ action, data })
      assert.deepEqual(captured.slice(mark), [{action,data}])
      assert.equal(res.status, 200)
      assert.deepEqual(Object.keys(res.json), ['value'])
      assert.deepEqual(project(res.json.value), project(JSON.parse(JSON.stringify(value))))
      return value
    }

    const listed = await both('list', { workspace })
    assert.ok(listed.items.some(item => item.team === target.team))
    assert.equal((await both('identify', { sessionId: leader.channel.binding.sessionId })).team, target.team)
    const initial = await both('show', target, stable)
    assert.equal(initial.reviews.pendingCount, 0)
    const beforeGuest = captured.length
    const denied = await http({ action: 'show', data: target }, guest())
    assert.deepEqual([denied.status, denied.json], [403, { error: 'TEAM_OWNER_REQUIRED' }])
    assert.equal(captured.length, beforeGuest)
    await assert.rejects(direct('show', { ...target, actor: 'guest' }), /unsupported Team command/)
    assert.deepEqual((await http({ action: 'show', data: { ...target, actor: 'guest' } })).json, { error: 'TEAM_ACTION_UNAVAILABLE' })
    await assert.rejects(direct('list', { workspace, after: -1 }), /invalid Team cursor/)
    const badCursor = await http({ action: 'list', data: { workspace, after: -1 } })
    assert.deepEqual([badCursor.status, badCursor.json], [409, { error: 'TEAM_ACTION_UNAVAILABLE' }])
    assert.deepEqual((await both('list', { workspace })).items, listed.items)
    await assert.rejects(direct('list', { workspace }, () => false), /invalid Team command/)
    ready = false
    const beforeStale = captured.length
    assert.deepEqual((await http({ action: 'list', data: { workspace } })).json, { error: 'TEAM_OWNER_REQUIRED' })
    assert.equal(captured.length, beforeStale)
    ready = true
    expire = true
    assert.deepEqual((await http({ action: 'show', data: target })).json, { error: 'TEAM_OWNER_REQUIRED' })
    expire = false
    ready = true

    await unregister()
    assert.equal((await http({action:'show',data:target})).status,403)
  })

  // Commands with effects are sent only through the installed owner endpoint.
  await withManagement(async ({ctx,workspace,request:post,rpc}) => {
    const review = join(workspace, 'review')
    const counter = join(review, 'runs')
    const text = await reviewBlueprint(workspace)
    const { digest } = await rpc('preview', { source: text, workspace })
    const { team, sessionId } = await rpc('create', { source: text, name: 'Actions', workspace, digest })
    const target = { team, workspace }
    const { revision } = await rpc('show', target)
    const { member: id } = await rpc('hire', { ...target, template: 'researcher', revision })
    const { sessionId: hired } = await rpc('open', { ...target, member: id })
    const leader = ctx.agents.get(sessionId), member = ctx.agents.get(hired)

    const request = {
      command: 'read -r first < review/notes.txt && echo "$first" && echo once >> review/runs',
      read: ['review'], write: ['review'],
    }
    const waiting = callTool(ctx, leader, 'wait_agent', { timeout_ms: 3000 })
    const pending = callTool(ctx, member, 'team_shell_ask',request)
    const wake = JSON.parse((await waiting).value)
    assert.equal(wake.reason, 'message')
    assert.equal(wake.messages.length, 1)
    assert.equal(wake.messages[0].status, 'delivered')
    assert.match(wake.messages[0].body, /^Team approval request /)
    const interrupted = await rpc('show', target)
    assert.equal(interrupted.reviews.pendingCount, 1)
    const row = interrupted.reviews.pending[0]
    const identity = { ...target, member: id, id: row.id }
    const detail = await rpc('review', identity)
    assert.equal(detail.command, request.command)
    assert.equal(detail.cwd, workspace)
    assert.deepEqual([detail.read, detail.write], [[review], [review]])
    assert.equal(detail.revision, row.revision)
    const decision = { ...identity,revision:row.revision,digest:detail.digest,decision:'approve'}
    const denied = await post('decide', decision, guest())
    assert.deepEqual(denied, {status:403,result:{error:'TEAM_OWNER_REQUIRED'}})
    const decide = (overrides = {}) => rpc('decide',{...decision,...overrides})
    for (const wrong of [{ digest: 'wrong' }, { revision: row.revision + 1 }]) {
      assert.deepEqual(await decide(wrong), { id: row.id, status: 'stale' })
    }
    await assert.rejects(readFile(counter), { code: 'ENOENT' })
    const still = await rpc('show',target)
    assert.deepEqual([still.reviews.pendingCount, still.reviews.pending[0].id], [1, row.id])
    assert.deepEqual(await decide(), { id: row.id, status: 'approved' })
    assert.deepEqual(await decide(), { id: row.id, status: 'stale' })
    const settled = JSON.parse((await pending).value)
    assert.deepEqual([settled.id, settled.status, settled.code], [row.id, 'exited', 0])
    assert.match(settled.output, /approved data/)
    const final = await rpc('show',target)
    assert.equal(final.reviews.pendingCount, 0)
    assert.equal(final.reviews.resolved.find(item => item.id === row.id).execution, 'succeeded')
    assert.equal(await readFile(counter, 'utf8'), 'once\n')
    assert.equal(await readFile(join(review, 'notes.txt'), 'utf8'), 'approved data\n')
    assert.deepEqual((await readdir(review)).sort(), ['notes.txt', 'runs'])
  })
})
