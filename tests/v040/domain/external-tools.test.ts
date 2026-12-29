/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R7.11","variant":"external-tools","evidence":["test:pass"],"tests":[
["v040-external-tools-grammar","v9 external tool declarations are normalized and included in document identity","v9 accepts closed external declarations, exposes them in data, and includes their content in the document hash"],
["v040-external-tools-version","v8 rejects v9 external tool declarations","Unknown externalTools stays closed for older blueprint versions"],
["v040-external-tools-invalid","v9 refuses malformed or contradictory external tool declarations","Duplicate names, none with io, missing io, invalid pty effect, no-persistent-effect and unknown fields are refused with paths"]
]}]
*/
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/blueprint/src/decode.ts'

const digest = 'sha256:' + 'a'.repeat(64)

function base(): Record<string, any> {
  const text = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const data = structuredClone(decodeBlueprint(text).data) as Record<string, any>
  data.schemaVersion = 9
  return data
}

function io(): Record<string, unknown> {
  return {
    read: { mode: 'restricted', allow: ['@WORKSPACE@/src'], ask: [], deny: [] },
    write: { mode: 'restricted', allow: [], ask: [], deny: [] },
    network: { mode: 'deny', default: 'deny' },
  }
}

test('v9 external tool declarations are normalized and included in document identity', () => {
  const doc = base()
  doc.externalTools = [
    { name: 'external_read', source: 'example-plugin', effect: 'read', constraintMethod: 'fs', authorization: 'allow', io: io() },
    { name: 'external_none', source: 'example-plugin', effect: 'read', constraintMethod: 'none', authorization: 'allow' },
  ]
  const decoded = decodeBlueprint(writeBlueprint(doc))
  assert.equal(decoded.version, 9)
  assert.equal(decoded.data.externalTools[0].name, 'external_read')
  assert.equal(decoded.data.externalTools[1].constraintMethod, 'none')

  const changed = structuredClone(doc)
  changed.externalTools[0].effect = 'write'
  assert.notEqual(decodeBlueprint(writeBlueprint(changed)).contentHash, decoded.contentHash)
})

test('v8 rejects v9 external tool declarations', () => {
  const doc = base()
  doc.schemaVersion = 8
  doc.externalTools = [
    { name: 'external_read', source: 'example-plugin', effect: 'read', constraintMethod: 'fs', authorization: 'allow', io: io() },
  ]
  assert.throws(() => writeBlueprint(doc), /unknown field/)
})

test('v9 refuses malformed or contradictory external tool declarations', () => {
  const duplicate = base()
  duplicate.externalTools = [
    { name: 'external_read', source: 'one', effect: 'read', constraintMethod: 'none', authorization: 'allow' },
    { name: 'external_read', source: 'two', effect: 'read', constraintMethod: 'none', authorization: 'allow' },
  ]
  assert.throws(() => writeBlueprint(duplicate), /already declared/)

  const noneWithIo = base()
  noneWithIo.externalTools = [
    { name: 'external_none', source: 'one', effect: 'read', constraintMethod: 'none', authorization: 'allow', io: io() },
  ]
  assert.throws(() => writeBlueprint(noneWithIo), /must not declare io/)

  const missingIo = base()
  missingIo.externalTools = [
    { name: 'external_read', source: 'one', effect: 'read', constraintMethod: 'fs', authorization: 'allow' },
  ]
  assert.throws(() => writeBlueprint(missingIo), /requires io lanes/)

  const deniedWithoutIo = base()
  deniedWithoutIo.externalTools = [
    { name: 'external_read', source: 'one', effect: 'read', constraintMethod: 'fs', authorization: 'deny' },
  ]
  assert.ok(decodeBlueprint(writeBlueprint(deniedWithoutIo)).data.externalTools[0])

  const ptyRead = base()
  ptyRead.externalTools = [
    { name: 'external_terminal', source: 'one', effect: 'read', constraintMethod: 'pty', authorization: 'allow', io: io() },
  ]
  assert.throws(() => writeBlueprint(ptyRead), /only effect write/)

  const noEffect = base()
  noEffect.externalTools = [
    { name: 'external_idle', source: 'one', effect: 'no-persistent-effect', constraintMethod: 'fs', authorization: 'allow', io: io() },
  ]
  assert.throws(() => writeBlueprint(noEffect), /must use constraintMethod none/)

  const unknownField = base()
  unknownField.externalTools = [
    { name: 'external_read', source: 'one', effect: 'read', constraintMethod: 'none', authorization: 'allow', extra: digest },
  ]
  assert.throws(() => writeBlueprint(unknownField), /unknown field/)
})
