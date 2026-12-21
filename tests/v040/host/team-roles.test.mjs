/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"team-roles","evidence":["test:pass"],"tests":[
  ["v040-r51-team-roles-1","teamRoles intersects Leader envelopes and appends only to the Leader ceiling","An organizational grant and a tool grant are checked independently for the current member"],
  ["v040-r51-team-roles-2","teamRoles restricts Members to the Member ceiling and envelope intersection","An organizational grant and a tool grant are checked independently for the current member"],
  ["v040-r51-team-roles-3","teamRoles rejects mismatched role bindings","An organizational grant and a tool grant are checked independently for the current member"],
  ["v040-r51-team-roles-4","an archived session and a removed member have no organizational rights","An organizational grant and a tool grant are checked independently for the current member"]
]}]
*/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { teamActions, canUseTeamTool } from '../../../packages/runtime/src/composition/team-roles.ts'

const fixture = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const lines = fixture.split(/\r?\n/)
const closing = lines.indexOf('---', 1)
assert.ok(closing > 0, 'fixture frontmatter is closed')
const sourceDocument = parse(lines.slice(1, closing).join('\n'))
assert.equal(sourceDocument.schemaVersion, 7)
assert.ok(sourceDocument.members.length >= 1)

const leaderTemplate = sourceDocument.leader.templateId
const memberTemplate = sourceDocument.members[0].templateId
const all = ['assign-task', 'create-member', 'send-message', 'request-control', 'resolve-control']

function blueprinted({ team, leader, member, denyLeaderTeamTools = false }) {
  const document = JSON.parse(JSON.stringify(sourceDocument))
  document.teamEnvelope = { allow: [...team], deny: [] }
  if (denyLeaderTeamTools) {
    document.leader.capabilities = {
      teamTools: { kind: 'deny' },
      builtinToolDeny: [],
      skills: { kind: 'deny' },
      mcp: { kind: 'deny' },
    }
  }
  const envelopes = new Map((document.memberEnvelopes ?? []).map(entry => [entry.templateId, entry]))
  envelopes.set(leaderTemplate, { templateId: leaderTemplate, envelope: { allow: [...leader], deny: [] } })
  envelopes.set(memberTemplate, { templateId: memberTemplate, envelope: { allow: [...member], deny: [] } })
  document.memberEnvelopes = [...envelopes.values()]
  return decodeBlueprint(writeBlueprint(document))
}

const teamId = 'team-two'
const leaderMember = 'leader-instance'
const peerMember = 'member-instance'
const state = {
  id: teamId,
  leader: leaderMember,
  templates: [memberTemplate],
  limit: 2,
  revision: 0,
  members: [{
    id: peerMember,
    template: memberTemplate,
    status: 'SETTLED',
    generation: 1,
    history: [],
  }],
}
const link = (role, member = role === 'leader' ? leaderMember : peerMember, team = teamId) => ({
  sessionId: `session-${member}`,
  instanceId: 'instance-1',
  role,
  team,
  member,
})

test('teamRoles intersects Leader envelopes and appends only to the Leader ceiling', () => {
  const blueprint = blueprinted({ team: all, leader: all, member: all, denyLeaderTeamTools: true })
  assert.deepEqual(teamActions(blueprint, link('leader'), state), [
    'assign-task',
    'create-member',
    'send-message',
    'resolve-control',
  ])

  assert.equal(canUseTeamTool(blueprint, link('leader'), state, 'team_status'), false)
  const narrowed = blueprinted({
    team: ['assign-task', 'create-member', 'send-message', 'request-control'],
    leader: ['assign-task', 'send-message', 'request-control'],
    member: all,
  })
  assert.deepEqual(teamActions(narrowed, link('leader'), state), ['assign-task', 'send-message'])
})

test('teamRoles restricts Members to the Member ceiling and envelope intersection', () => {
  const blueprint = blueprinted({ team: all, leader: all, member: all })
  assert.deepEqual(teamActions(blueprint, link('member'), state), ['send-message', 'request-control'])

  const narrowed = blueprinted({
    team: ['assign-task', 'send-message', 'request-control'],
    leader: all,
    member: ['assign-task', 'send-message', 'resolve-control'],
  })
  assert.equal(canUseTeamTool(narrowed, link('member'), state, 'team_status'), true)
  assert.deepEqual(teamActions(narrowed, link('member'), state), ['send-message'])
})

test('teamRoles rejects mismatched role bindings', () => {
  const blueprint = blueprinted({ team: all, leader: all, member: all })
  assert.deepEqual(teamActions(blueprint, link('leader', peerMember), state), [])
  assert.deepEqual(teamActions(blueprint, link('member', leaderMember), state), [])
  assert.deepEqual(teamActions(blueprint, link('member', 'missing-member'), state), [])
  assert.deepEqual(teamActions(blueprint, link('leader', leaderMember, 'other-team'), state), [])
  assert.deepEqual(
    teamActions(blueprint, link('member'), { ...state, templates: ['other-template'] }),
    [],
  )
  assert.deepEqual(teamActions(blueprint, link('operator'), state), [])
})

test('an archived session and a removed member have no organizational rights', () => {
  const blueprint = blueprinted({ team: all, leader: all, member: all })
  for (const status of ['ARCHIVED', 'DISPOSED']) {
    const closed = { ...state, members: [{ ...state.members[0], status }] }
    assert.deepEqual(teamActions(blueprint, link('member'), closed), [])
    assert.equal(canUseTeamTool(blueprint, link('member'), closed, 'team_status'), false)
  }
  const doc = structuredClone(sourceDocument)
  doc.members[0].capabilities = {
    teamTools: { kind: 'allow', items: ['team_report'] }, builtinToolDeny: [],
    skills: { kind: 'deny' }, mcp: { kind: 'deny' },
  }
  const filtered = decodeBlueprint(writeBlueprint(doc))
  assert.equal(canUseTeamTool(filtered, link('member'), state, 'team_report'), true)
  assert.equal(canUseTeamTool(filtered, link('member'), state, 'team_status'), false)
})
