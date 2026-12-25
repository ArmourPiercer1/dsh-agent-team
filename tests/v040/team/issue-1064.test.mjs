/* v040-scenarios
[{"group":"team","product":"team","host":"none","backend":"none","owner":"R7.11","variant":"issue-1064","evidence":["test:pass"],"tests":[
  ["v040-issue-1064-shell-description","The team_shell_ask tool description states the minimal member shell runtime","The Leader- and member-visible tool description names the minimal Bash runtime and the absence of coreutils/Python/other system programs"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { teamDefinitions } from '../../../packages/tools/src/tools.ts'

test('The team_shell_ask tool description states the minimal member shell runtime', () => {
  const [definition] = teamDefinitions({ ask: async () => null }, definition => definition, () => true)
  assert.ok(definition)
  assert.equal(definition.name, 'team_shell_ask')
  assert.match(definition.description, /only Bash and its loader\/libraries/i)
  assert.match(definition.description, /coreutils, Python, and other system programs are unavailable/i)
})
