/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"versions","evidence":["test:pass"],"tests":[["v040-independent-blueprint-grammar","v040 preserves independent blueprint versions and refuses unsafe grammar","historical bytes and hashes stay exact while invalid versions, YAML, fields, I/O and widened declarations fail safely"]]}]
*/
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { newHome } from '../support/home.mjs'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/blueprint/src/decode.ts'

type Sample = Readonly<{ file: string; version: number; sha256: string; refusal?: string; contentHash?: string; effectiveBackend?: 'landlock' | 'bwrap' }>
type Manifest = Readonly<{ legacyRevision: string; samples: readonly Sample[] }>
type DocumentFields = Record<string, unknown>

const object = (value: unknown): DocumentFields =>
  value === null || typeof value !== 'object' || Array.isArray(value) ? assert.fail('plain object required') : (value as DocumentFields)
const array = (value: unknown): unknown[] =>
  Array.isArray(value) ? (value as unknown[]) : assert.fail('array required')
const clone = (document: DocumentFields): DocumentFields => JSON.parse(JSON.stringify(document)) as DocumentFields
const errorCode = (run: () => unknown, label: string): string => {
  let caught: unknown; try { run() } catch (error) { caught = error }
  if (!(caught instanceof Error)) assert.fail(`${label}: coded refusal expected`)
  const code = (caught as Error & { readonly code?: unknown }).code
  if (typeof code !== 'string') assert.fail(`${label}: code missing`)
  assert.match(code, /^[A-Z][A-Z0-9_]+$/)
  assert.ok(!caught.message.includes('privateMarker'), `${label}: raw detail leaked`)
  return code
}
const edit = (source: string, from: string, to: string): string => {
  assert.ok(source.includes(from), `missing fixture text: ${from}`)
  return source.replace(from, to)
}
const append = (source: string, ...lines: readonly string[]): string => {
  const close = source.lastIndexOf('\n---')
  if (close < 0) assert.fail('frontmatter close missing')
  return `${source.slice(0, close)}\n${lines.join('\n')}${source.slice(close)}`
}
const frozen = (value: unknown): boolean =>
  value === null || typeof value !== 'object' || (Object.isFrozen(value) && Object.values(value).every(frozen))
const restriction = (document: DocumentFields): DocumentFields =>
  object(array(object(array(document.memberIoCeilings)[0]).toolRestrictions)[0])

test('v040 preserves independent blueprint versions and refuses unsafe grammar', async () => {
  const home = await newHome('blueprint')
  const manifestUrl = new URL('./blueprints.json', import.meta.url)
  const manifest = JSON.parse(readFileSync(manifestUrl, 'utf8')) as Manifest
  assert.equal(manifest.legacyRevision, '6280d6762b8ba4d96e1cb57d7e0bc3cf73e0589f')
  assert.deepEqual(manifest.samples.map(sample => sample.version), [1, 2, 3, 4, 5, 5, 6, 6, 6, 7])
  const decoded = new Map<string, ReturnType<typeof decodeBlueprint>>()
  const refuseSource = (source: string, label: string): string => {
    const file = join(home, `${label}.yaml`)
    writeFileSync(file, source)
    return errorCode(() => decodeBlueprint(readFileSync(file, 'utf8')), label)
  }
  for (const sample of manifest.samples) {
    const bytes = readFileSync(new URL(sample.file, manifestUrl))
    assert.equal(createHash('sha256').update(bytes).digest('hex'), sample.sha256, `${sample.file} bytes`)
    const source = bytes.toString('utf8')
    if (sample.version < 3) {
      assert.equal(refuseSource(source, `v${sample.version}`), sample.refusal, sample.file)
      continue
    }
    const document = decodeBlueprint(source)
    assert.equal(document.version, sample.version, sample.file)
    assert.equal(document.source, source, `${sample.file} source`)
    assert.equal(document.backend, sample.effectiveBackend ?? 'landlock', `${sample.file} backend`)
    if (sample.version <= 6) assert.equal(document.contentHash, sample.contentHash, `${sample.file} hash`)
    else assert.equal(document.contentHash, 'sha256:bf8cc15e24c3d01bb1c75d2df35c1f451884e06c9296382ecf4f7282ce6fdb75')
    decoded.set(sample.file, document)
  }
  const get = (file: string): ReturnType<typeof decodeBlueprint> => {
    const found = decoded.get(file)
    if (found === undefined) assert.fail(`missing sample ${file}`)
    return found
  }
  const v3 = get('blueprints/v3.yaml')
  const v4 = get('blueprints/v4.yaml')
  const v5 = get('blueprints/v5.yaml')
  const routed5 = get('blueprints/v5-routing.yaml')
  const v6 = get('blueprints/v6.yaml')
  const landlock = get('blueprints/v6-landlock.yaml')
  const bwrap = get('blueprints/v6-bwrap.yaml')
  const v7 = get('../cases/two-members.v7.yaml')
  assert.deepEqual([Object.hasOwn(v3.data, 'toolBindings'), Object.hasOwn(v4.data, 'toolBindings'),
    Object.hasOwn(v3.data, 'reviewRouting'), Object.hasOwn(v5.data, 'reviewRouting'), Object.hasOwn(v6.data, 'sandboxBackend')],
    [false, false, false, false, false])
  const explicit4 = decodeBlueprint(append(v4.source, 'toolBindings: []'))
  assert.deepEqual(explicit4.data.toolBindings, [])
  assert.notEqual(explicit4.contentHash, v4.contentHash)
  refuseSource(append(v3.source, 'toolBindings: []'), 'v3-with-v4-field')
  assert.deepEqual([Object.hasOwn(routed5.data, 'reviewRouting'), Object.hasOwn(v7.data, 'memberIoCeilings'),
    landlock.data.sandboxBackend, bwrap.data.sandboxBackend], [true, true, 'landlock', 'bwrap'])
  const unversioned = clone(v7.data)
  delete unversioned.schemaVersion
  const emitted = writeBlueprint(unversioned)
  assert.match(emitted, /^---\n[\s\S]+\n---\n?$/)
  assert.equal(createHash('sha256').update(emitted).digest('hex'), '2e9ad15d358a30bd066315e2974d56fad10c92b754f4ea4e1ae2445763dd6323')
  const roundTrip = decodeBlueprint(emitted)
  assert.equal(roundTrip.contentHash, 'sha256:a28ba4900fa3fa10e34303bad75a3f0023239b253ee2fb83e3e8f9eb22019295')
  assert.equal(roundTrip.version, 8)
  assert.deepEqual(roundTrip.data, { ...unversioned, schemaVersion: 8 })
  assert.ok(frozen(roundTrip))
  const v7Source = v7.source
  assert.equal(refuseSource(edit(v7Source, 'schemaVersion: 7', 'schemaVersion: 10'), 'unknown-version'), 'SCHEMA_VERSION_MISMATCH')
  refuseSource(append(edit(v7Source, 'metadata: {}', 'metadata: &meta {}'), '<<: *meta'), 'merge-key')
  refuseSource(append(v7Source, 'schemaVersion: 7'), 'duplicate-key')
  refuseSource(edit(edit(v7Source, 'blueprintId: two-members', 'blueprintId: &id two-members'), 'description: Two members sharing one workspace with different read and write tools.', 'description: *id'), 'alias')
  refuseSource(edit(v7Source, 'metadata: {}', 'metadata: !privateMarker {}'), 'custom-tag')
  refuseSource(`${v7Source}privateMarker\n`, 'body')
  refuseSource(edit(routed5.source, 'enabled: true', 'enabled: privateMarker'), 'invalid-flag')
  refuseSource(edit(v7Source, 'network: { mode: deny, default: deny }', 'network: { mode: deny, default: privateMarker }'), 'nested-io')
  refuseSource(edit(v7Source, 'network: { mode: deny, default: deny }', 'network: { mode: deny, default: deny, targets: [privateMarker] }'), 'target-filter')
  refuseSource(edit(v7Source, 'owner: dsh.subprocess', 'owner: dsh.unknown'), 'unknown-tool')
  refuseSource(edit(v7Source, 'owner: dsh.subprocess', 'owner: privateMarker'), 'untrusted-owner')
  refuseSource(append(v7Source, 'memberIoCeiling: []'), 'misspelled-field')
  refuseSource(edit(v7Source, 'implementationOrigin: dsh-native', 'implementationOrigin: privateMarker'), 'source-change')
  const widened = clone(v7.data)
  const widenedRead = object(object(restriction(widened).io).read)
  widenedRead.allow = ['@WORKSPACE@/src', '@WORKSPACE@/out']
  errorCode(() => writeBlueprint(widened), 'permissions-widening')
  const duplicated = clone(v7.data)
  const duplicateTools = array(object(array(duplicated.memberIoCeilings)[0]).toolRestrictions)
  duplicateTools.push({ ...restriction(duplicated) })
  errorCode(() => writeBlueprint(duplicated), 'duplicate-restriction')
})
