/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"shipped-examples","evidence":["test:pass"],"tests":[
  ["v040-r51-shipped-examples","shipped examples give the Leader its Team actions","The documented envelope intersection leaves every shipped Leader able to delegate and manage the team"]
]}]
*/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parseAllDocuments } from 'yaml'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { teamActions } from '../../../packages/runtime/src/composition/team-roles.ts'

const leaderMember = 'leader-instance'
const state = {
  id: 'example-team',
  leader: leaderMember,
  templates: [],
  limit: 1,
  revision: 0,
  members: [],
}
const shippedLeaderActions = [
  'assign-task',
  'create-member',
  'send-message',
  'resolve-control',
  'archive-member',
  'restore-member',
]

function leaderActions(document) {
  const blueprint = decodeBlueprint(writeBlueprint(document))
  const team = blueprint.data.blueprintId
  return teamActions(
    blueprint,
    { sessionId: 'session-leader', instanceId: 'instance-1', role: 'leader', team, member: leaderMember },
    { ...state, id: team },
  )
}

test('shipped examples give the Leader its Team actions', () => {
  const examples = [
    ['trial v5', readFileSync(new URL('../../../docs/trial/trial-team.v5.yaml', import.meta.url), 'utf8')],
    ['trial v6', readFileSync(new URL('../../../docs/trial/trial-team.v6.yaml', import.meta.url), 'utf8')],
  ]
  const authoring = readFileSync(
    new URL('../../../.agents/skills/team-blueprint-authoring/SKILL.md', import.meta.url),
    'utf8',
  )
  const block = /```yaml\n([\s\S]*?)```/.exec(authoring)
  assert.ok(block, 'authoring skill contains a complete YAML example')
  examples.push(['authoring skill', block[1]])
  for (const [name, text] of examples) {
    const document = parseAllDocuments(text)[0].toJS()
    assert.equal(document.leader.templateId, 'leader', `${name} declares the Leader template`)
    assert.deepEqual(
      leaderActions(document),
      shippedLeaderActions,
      `${name} grants the shipped Leader its Team actions`,
    )
  }
})
