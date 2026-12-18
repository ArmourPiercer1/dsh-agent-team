/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"edges","evidence":["test:pass"],"tests":[["R4.1-edges","v040 preserves executable v7 intersections and rejects duplicate ceilings and padded paths","valid Landlock restrictions survive decode while duplicate ceilings, padded permission paths, and padded authority matcher paths are refused"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/src/index.ts'

const sample = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const fixture = () => parse(sample.split('---')[1])

test('v040 preserves executable v7 intersections and rejects duplicate ceilings and padded paths', () => {
  const narrowed = fixture()
  const ceiling = narrowed.memberIoCeilings[0]
  Object.assign(ceiling.io.read, {allow: ['/w'], deny: ['/w/c']})
  narrowed.toolBindings[1].io.read.allow = ['/w']
  ceiling.toolRestrictions[0].io.read.allow = ['/w/s']
  assert.equal(decodeBlueprint(writeBlueprint(narrowed)).backend, 'landlock')
  ceiling.toolRestrictions[0].io.read.allow = ['/w']
  assert.throws(() => writeBlueprint(narrowed), /exceeds/)
  ceiling.toolRestrictions[0].io.read.deny = ['/w/c']
  assert.throws(() => writeBlueprint(narrowed), /cannot exclude/)

  const duplicate = fixture()
  duplicate.memberIoCeilings.push(structuredClone(duplicate.memberIoCeilings[0]))
  assert.throws(() => writeBlueprint(duplicate), /duplicate|already has/)

  const resource = fixture()
  const path = { kind: 'exact', path: '/w s' }
  resource.members[0].capabilities = {
    teamTools: {kind: 'deny'}, builtinToolDeny: [], skills: {kind: 'deny'}, mcp: {kind: 'deny'},
    permissions: {default: 'deny', allow: [{tool: 'read', resource: path}], ask: [], deny: []},
  }
  assert.doesNotThrow(() => writeBlueprint(resource))
  path.path = ' /w '
  assert.throws(() => writeBlueprint(resource), /path/)

  const authority = fixture()
  const matcher = {kind: 'exact', path: '/w s'}
  authority.teamHardEnvelope.rules.push({operationClass: 'read', matcher, maximumEffect: 'allow'})
  assert.doesNotThrow(() => writeBlueprint(authority))
  matcher.path = '/w '
  assert.throws(() => writeBlueprint(authority), /path/)
})
