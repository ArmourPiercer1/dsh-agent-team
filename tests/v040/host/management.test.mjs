/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"management","evidence":["test:pass"],"tests":[
  ["v040-r51-management","The built Team entry registers an owner route and retires it with the controller","The built plugin activates and removes the management route, rejecting guests and limiting team_status to Leader"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../ordinary/host.mjs'
import { source } from './team-kit.mjs'
import { withManagement } from './management.mjs'

test('The built Team entry registers an owner route and retires it with the controller', async () => {
  await withManagement(async ({ ctx, rpc, request, workspace, route, controller }) => {
    const blueprint = (await source()).source
    const { digest } = await rpc('preview', { workspace, source: blueprint })
    const data = { workspace, name: 'Installation', source: blueprint, digest }
    assert.equal((await request('create', data, { principal: { kind: 'guest' }, interactions: 'answer',
      signal: new AbortController().signal })).status, 403)
    assert.equal((await rpc('list', { workspace })).total, 0)
    const { team, sessionId } = await rpc('create', data)
    const target = { workspace, team }
    const { revision } = await rpc('show', target)
    const { member } = await rpc('hire', { ...target, revision, template: 'researcher' })
    const { sessionId: memberSession } = await rpc('open', { ...target, member })
    const status = actor => callTool(ctx, ctx.agents.get(actor), 'team_status', {})
    assert.equal(JSON.parse((await status(sessionId)).value).members[0].id, member)
    assert.ok((await status(memberSession)).isError)
    await controller.stop()
    assert.equal(route(), undefined)
    assert.equal((await request('show', target)).status, 403)
  })
})
