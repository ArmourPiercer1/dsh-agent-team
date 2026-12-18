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

  const leader = structuredClone(narrowed)
  leader.memberIoCeilings[0].templateId = leader.leader.templateId
  assert.throws(() => writeBlueprint(leader), /cannot exclude/)
  leader.sandboxBackend = 'bwrap'
  assert.equal(decodeBlueprint(writeBlueprint(leader)).backend, 'bwrap')

  const writableSecret = structuredClone(leader)
  for (const source of [writableSecret.memberIoCeilings[0], writableSecret.toolBindings[1],
    writableSecret.memberIoCeilings[0].toolRestrictions[0]]) {
    source.io.write.allow = ['/w/c']
  }
  assert.throws(() => writeBlueprint(writableSecret), /hidden subtree/)

  for (const path of [' /w', '/w ', '/w/ leading', '/w/trailing /file']) {
    const doc = fixture()
    for (const lane of [doc.memberIoCeilings[0], doc.toolBindings[0], doc.memberIoCeilings[0].toolRestrictions[0]]) {
      const before = lane.io.read.allow
      lane.io.read.allow = [path]
      assert.throws(() => writeBlueprint(doc), /locator/)
      lane.io.read.allow = before
    }
  }
  const legacy = fixture()
  legacy.schemaVersion = 4
  for (const member of legacy.memberIoCeilings) delete member.toolRestrictions
  assert.doesNotThrow(() => writeBlueprint(legacy))
  legacy.memberIoCeilings[0].io.read.allow = [' /w']
  assert.throws(() => writeBlueprint(legacy), /locator/)

  for (const path of ['C:\\w\\ bad', '/w\\ bad', '/w\\bad \\x']) {
    legacy.memberIoCeilings[0].io.read.allow = [path]
    assert.throws(() => writeBlueprint(legacy), /locator/)
    const disabled = fixture()
    disabled.toolBindings[0].authorization = 'deny'
    disabled.toolBindings[0].io.read.allow = [path]
    assert.throws(() => writeBlueprint(disabled), /locator/)
  }
  const interior = fixture()
  interior.memberIoCeilings[0].io.read.allow = ['/w/project files']
  assert.doesNotThrow(() => writeBlueprint(interior))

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

  const privateKey = 'privateMarker'
  const privateValue = 'privateMarkerValue'
  const invalidPrivateKey = `${privateKey}!`
  const expectRedactedRefusal = (label: string, mutate: (document: ReturnType<typeof fixture>) => void): void => {
    const document = fixture()
    mutate(document)
    let caught: unknown
    try {
      decodeBlueprint(writeBlueprint(document))
    } catch (error) {
      caught = error
    }
    assert.ok(caught instanceof Error, `${label}: expected refusal`)
    const path = (caught as Error & { path?: unknown }).path
    const diagnostic = `${caught.message}\n${typeof path === 'string' ? path : ''}`
    assert.ok(!diagnostic.includes(privateValue), `${label}: canary value leaked`)
    assert.ok(!diagnostic.includes(privateKey), `${label}: canary key leaked`)
  }

  const conflict = fixture()
  const operation = 'private-marker-token'
  conflict.teamEnvelope = { allow: [operation], deny: [operation] }
  assert.throws(() => writeBlueprint(conflict), (error: unknown) =>
    error instanceof Error && error.message.includes('both allow and deny') && !error.message.includes(operation))

  const metadataDocument = fixture()
  metadataDocument.metadata = { ...(metadataDocument.metadata ?? {}), [privateKey]: privateValue }
  const accepted = decodeBlueprint(writeBlueprint(metadataDocument))
  assert.equal((accepted.data['metadata'] as Record<string, unknown>)[privateKey], privateValue)

  expectRedactedRefusal('invalid capabilityPolicy key', document => {
    document.capabilityPolicy = { ...(document.capabilityPolicy ?? {}), [invalidPrivateKey]: privateValue }
  })
  expectRedactedRefusal('invalid metadata key', document => {
    document.metadata = { ...(document.metadata ?? {}), [invalidPrivateKey]: privateValue }
  })
  expectRedactedRefusal('unknown tool binding key', document => {
    document.toolBindings[0][privateKey] = privateValue
  })
  expectRedactedRefusal('unknown tool execution key', document => {
    document.toolBindings[0].execution[privateKey] = privateValue
  })
  expectRedactedRefusal('unknown member ceiling key', document => {
    document.memberIoCeilings[0][privateKey] = privateValue
  })
  expectRedactedRefusal('unknown capability key', document => {
    const capabilities = document.members[0].capabilities ??= {
      teamTools: { kind: 'deny' },
      builtinToolDeny: [],
      skills: { kind: 'deny' },
      mcp: { kind: 'deny' },
    }
    capabilities[privateKey] = privateValue
  })
  expectRedactedRefusal('routing officer mismatch', document => {
    document.reviewRouting = {
      enabled: true,
      officerTemplateId: privateValue,
      ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
      whenOfficerUnavailable: 'hold',
    }
  })
  expectRedactedRefusal('routing exception member mismatch', document => {
    document.reviewRouting = {
      enabled: true,
      officerTemplateId: document.members[0].templateId,
      ordinaryToolApprovals: {
        default: 'officer',
        leaderExceptions: [{
          memberTemplateId: privateValue,
          tool: { owner: 'dsh', name: 'read' },
        }],
      },
      whenOfficerUnavailable: 'hold',
    }
  })
  expectRedactedRefusal('routing duplicate exception tool', document => {
    const memberTemplateId = document.members[0].templateId
    document.reviewRouting = {
      enabled: true,
      officerTemplateId: memberTemplateId,
      ordinaryToolApprovals: {
        default: 'officer',
        leaderExceptions: [
          { memberTemplateId, tool: { owner: privateValue, name: privateKey } },
          { memberTemplateId, tool: { owner: privateValue, name: privateKey } },
        ],
      },
      whenOfficerUnavailable: 'hold',
    }
  })
})
