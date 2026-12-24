/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R7.8","variant":"skill-library","evidence":["test:pass"],"tests":[
  ["v040-skill-library-grammar","v8 skill libraries validate closed fields, entry references and initial mount combinations","The v8 grammar rejects unknown libraries, disabled initial mounts and duplicate entries while preserving v7 parsing"]
]}]
*/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/blueprint/src/decode.ts'

const digest = 'sha256:' + 'a'.repeat(64)
const fixture = () => {
  const text = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const doc = structuredClone(decodeBlueprint(text).data)
  doc.schemaVersion = 8
  doc.skillLibraries = [{ id: 'local', path: '/skill-library', skills: [{ name: 'probe-skill', hash: digest }] }]
  for (const template of [doc.leader, ...doc.members]) template.capabilities = {
    teamTools: { kind: 'allow', items: [] },
    builtinToolDeny: [],
    skills: { default: 'disabled', entries: [{ library: 'local', name: 'probe-skill', availability: 'available', mountOnStart: true }] },
    mcp: { kind: 'allow', items: [] },
  }
  return doc
}

test('v8 skill libraries validate closed fields, entry references and initial mount combinations', () => {
  const valid = fixture()
  const decoded = decodeBlueprint(writeBlueprint(valid))
  assert.equal(decoded.version, 8)
  assert.equal(decoded.data.skillLibraries[0].id, 'local')
  assert.equal(decoded.data.leader.capabilities.skills.entries[0].mountOnStart, true)

  const unknownLibrary = fixture()
  unknownLibrary.leader.capabilities.skills.entries[0].library = 'missing'
  assert.throws(() => writeBlueprint(unknownLibrary), /not declared/)

  const disabledMount = fixture()
  const entry = disabledMount.leader.capabilities.skills.entries[0]
  entry.availability = 'disabled'
  assert.throws(() => writeBlueprint(disabledMount), /disabled skill cannot be mounted/)

  const duplicate = fixture()
  duplicate.members[0].capabilities.skills.entries.push({ ...duplicate.leader.capabilities.skills.entries[0] })
  assert.throws(() => writeBlueprint(duplicate), /duplicate template skill entry/)

  const badPath = fixture()
  badPath.skillLibraries[0].path = 'relative/skills'
  assert.throws(() => writeBlueprint(badPath), /absolute path/)

  const old = decodeBlueprint(readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8'))
  assert.equal(old.version, 7)
  assert.equal(old.data.skillLibraries, undefined)
})
