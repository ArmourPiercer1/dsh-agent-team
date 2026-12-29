// Fixture checks only. R4.1 consumes the same cases at the product boundary after B.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { parse } from 'yaml'

const read = file => readFileSync(new URL(file, import.meta.url))
const sha = bytes => createHash('sha256').update(bytes).digest('hex')

// Original frontmatter at v0.3.6, under packages/domain/test/:
// a4p1-blueprint-v3-governance.test.ts (V1_SOURCE, V2_SOURCE, V3_SOURCE),
// a5sr2-blueprint-v4-grammar.test.ts (parseBlueprintV4 source),
// a6-pr1-review-routing-grammar.test.ts (source(5) with and without ROUTING),
// blueprint-v6-sandbox.test.ts (source(routing) and both explicit backends).
// The manifest freezes parseBlueprint results from that revision. Recompute
// independently for these minimal cases only. Absent routing and backend stay
// absent, while the optional scalar slots in the v3 projection are null.
function checkContentHash(doc, expected, file) {
  const template = fields => ({
    displayName: null, description: null, modelPreference: null, contextPolicy: null,
    capabilities: null, ...fields,
  })
  const projection = {
    displayName: null, description: null, teamEnvelope: null, quotas: null, capabilityPolicy: null,
    ...doc, leader: template(doc.leader), members: doc.members.map(template),
  }
  const canonical = JSON.stringify(projection, (_, value) =>
    value && typeof value === 'object' && !Array.isArray(value)
      ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]]))
      : value)
  assert.equal('sha256:' + sha(canonical), expected, file + ' contentHash')
}

function checkBlueprints(samples) {
  assert.deepEqual(samples.map(x => x.version), [1, 2, 3, 4, 5, 5, 6, 6, 6, 7])
  const docs = samples.map(({ file, version, sha256, refusal, contentHash, effectiveBackend }) => {
    const bytes = read(file)
    assert.equal(sha(bytes), sha256, file + ' raw bytes')
    const text = bytes.toString('utf8')
    assert.match(text, /^---\n[\s\S]+\n---\n?$/)
    const doc = parse(text.slice(4, text.lastIndexOf('\n---')))
    assert.equal(doc.schemaVersion, version, file)
    assert.equal(refusal, version < 3 ? 'SCHEMA_VERSION_MISMATCH' : undefined, file)
    if (version >= 3 && version <= 6) checkContentHash(doc, contentHash, file)
    else assert.equal(contentHash, undefined, file)
    if (version === 6) assert.equal(effectiveBackend, doc.sandboxBackend ?? 'landlock', file)
    return doc
  })
  const [, , v3, , bare5, routed5, bare6, landlock, bwrap, v7] = docs
  assert.equal(v3.permissionMutationEnvelope.rules[0].maximumEffect, 'allow')
  assert.equal(v3.teamHardEnvelope.rules[0].maximumEffect, 'ask')
  assert.ok(!Object.hasOwn(bare5, 'reviewRouting'))
  assert.equal(routed5.reviewRouting.officerTemplateId, 'officer')
  assert.ok(!Object.hasOwn(bare6, 'sandboxBackend'))
  assert.deepEqual(landlock, { ...bare6, sandboxBackend: 'landlock' })
  assert.deepEqual(bwrap, { ...bare6, sandboxBackend: 'bwrap' })
  assert.equal(new Set(samples.filter(x => x.version === 6).map(x => x.contentHash)).size, 3)
  assert.deepEqual(v7.memberIoCeilings.map(({ templateId, toolRestrictions }) =>
    [templateId, toolRestrictions.map(t => [t.owner, t.name, t.io.read.allow])]), [
    ['researcher', [['dsh.subprocess', 'bash', []]]],
    ['operator', [['dsh.search', 'grep', []]]],
  ])
  return v7
}

// Hand-authored outcomes from 06 A1–A3, B1, B3 and 31 §6. Cross-check the
// trace against the same team, independent sessions and retained work history.
function checkMembers(trace, blueprint) {
  const { leader, instances, steps, history } = trace
  assert.equal(trace.blueprintId, blueprint.blueprintId)
  assert.equal(leader.templateId, blueprint.leader.templateId)
  assert.deepEqual(trace.leaderSets, [
    { ids: [], accepted: false },
    { ids: [leader.id], accepted: true },
    { ids: [leader.id, 'another'], accepted: false },
  ])
  assert.equal(trace.modelTurnsOnTeamCreation, 0)
  assert.deepEqual(instances.map(i => i.templateId), ['researcher', 'researcher'])
  for (const field of ['id', 'session']) {
    const values = [leader, ...instances].map(i => i[field])
    assert.ok(values.every(Boolean), field)
    assert.equal(new Set(values).size, 3, field)
  }
  assert.notEqual(instances[0].workspace, instances[1].workspace)
  const [first, second] = instances
  const on = instance => steps.filter(s => s.id === instance.id)
  for (const instance of instances) {
    assert.deepEqual(on(instance).flatMap(s => s.starts), history[instance.session], instance.session)
  }
  let previous = {}
  for (const step of steps) {
    const { id, action, refused, states, starts } = step
    assert.ok(id === first.id || id === second.id, 'instance required')
    if (action === 'create' || action === 'restore') assert.deepEqual(step.assignments, [], action)
    const peer = id === first.id ? second : first
    assert.equal(states[peer.id], previous[peer.id], 'another instance changed during ' + action)
    if (refused) assert.deepEqual(states, previous, action + ' refused')
    const delegated = action === 'delegate' && !refused
    assert.deepEqual(starts, delegated ? [step.work] : [], action + ' ' + id)
    previous = states
  }
  const path = instance => on(instance).map(s => [s.action, s.states[instance.id], !!s.refused])
  assert.deepEqual(path(first), [
    ['create', 'CREATED', false],
    ['delegate', 'RUNNING', false],
    ['archive', 'ARCHIVED', false],
    ['delegate', 'ARCHIVED', true],
    ['restore', 'SETTLED', false],
    ['delegate', 'RUNNING', false],
    ['settle', 'SETTLED', false],
    ['dispose', 'DISPOSED', false],
    ['restore', 'DISPOSED', true],
    ['delegate', 'DISPOSED', true],
  ])
  assert.deepEqual(path(second), [['create', 'CREATED', false], ['delegate', 'RUNNING', false]])
  const [, initial, archive, , , followUp, settled] = on(first)
  assert.equal(archive.stopBeforeArchive, initial.work)
  assert.equal(archive.states[second.id], 'RUNNING')
  assert.equal(settled.work, followUp.work)
  assert.equal(new Set(steps.flatMap(s => s.starts)).size, 3, 'no replay')
}

test('independent blueprint bytes, content hashes and member trace agree with the frozen cases', () => {
  const v7 = checkBlueprints(JSON.parse(read('blueprints.json')).samples)
  checkMembers(JSON.parse(read('member-trace.json')), v7)
})
