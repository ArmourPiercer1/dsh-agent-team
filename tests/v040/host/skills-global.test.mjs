/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.10","variant":"skills-global","evidence":["test:pass"],"tests":[
  ["v040-global-skill-isolated","a headless host skill tool stays outside the Team member skill surface","A globally registered skill is unavailable to a Team member while the member keeps its own scoped skill tool"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../ordinary/host.mjs'
import { withTeam } from './team-kit.mjs'

test('a headless host skill tool stays outside the Team member skill surface', async () => {
  await withTeam(async ({ ctx, member }) => {
    const globalSkill = ctx.tools.get('skill')
    assert.ok(globalSkill, 'the host global skill tool must exist for this case')
    const memberSkill = ctx.tools.get('skill', member.agent)
    assert.ok(memberSkill, 'the Team preset must install its own skill tool')
    assert.notEqual(memberSkill, globalSkill, 'the member must not inherit the host global skill tool')

    const release = ctx.skills.register({
      name: 'global-only',
      description: 'Visible only through the host skill service.',
      content: 'host-only body',
    })
    try {
      const denied = await callTool(ctx, member.agent, 'skill', { name: 'global-only' })
      assert.equal(denied.isError, true, 'a global skill must stay outside the Team member surface')
      assert.match(denied.content?.[0]?.text ?? '', /unknown|not available/i)
    } finally {
      release()
    }
  }, { globalSkill: true })
})
