/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.11","variant":"issue-1059","evidence":["test:pass"],"tests":[
  ["v040-issue-1059-live-access-hire","Hiring a member through a real repository succeeds when the live leader access is checked","A real rc31 host and its storage repository hire a member with a permission-aware confirmation callback; no nested storage transaction error occurs and the member has a durable binding"],
  ["v040-issue-1059-tool-hire","The team_create_member tool creates a member through the real host permission path","The leader team_create_member tool succeeds on a real rc31 host without a nested storage transaction error and adds the member to the team"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../ordinary/host.mjs'
import { withTeam } from './team-kit.mjs'

test('Hiring a member through a real repository succeeds when the live leader access is checked', async () => {
  await withTeam(async ({ leader, space }) => {
    const live = () => leader.access.ready()
    assert.equal(live(), true)
    const hired = await space.hire(leader, 'operator', live)
    assert.ok(hired.channel.binding.member)
    assert.ok(leader.channel.team().members.some(member => member.id === hired.channel.binding.member))
  })
})

test('The team_create_member tool creates a member through the real host permission path', async () => {
  await withTeam(async ({ ctx, leader }) => {
    const before = leader.channel.team().members.length
    const result = await callTool(ctx, leader.agent, 'team_create_member', { template: 'operator' })
    assert.equal(result.isError ?? false, false, JSON.stringify(result))
    assert.equal(leader.channel.team().members.length, before + 1)
  })
})
