/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"A6","variant":"mutation-envelope-shell","evidence":["test:pass"],"tests":[
  ["v040-a6-mutation-envelope-shell-rejected","rejects shell permission mutation envelopes before mapping","v3 through v7 reject bash and pwsh permissionMutationEnvelope rules with a field path while file operation classes still decode"],
  ["v040-a6-mutation-envelope-file-retained","retains file permission mutation ceilings","A read subtree permissionMutationEnvelope still decodes and yields a leader ceiling for the read capability"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { decodeBlueprint, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { leaderCeiling } from '../../../packages/runtime/src/composition/leader-ceiling.ts'
import type { Capability } from '@dsh-agent-team/policy'

const v3Source = readFileSync(new URL('../domain/blueprints/v3.yaml', import.meta.url), 'utf8')
const v7Source = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const workspace = '/tmp/ws-a6-envelope'
const readCapability: Capability = {
  key: { source: 'dsh-native', owner: 'dsh.fs', name: 'read' },
  service: 'files', executor: 'fs', effects: ['read'],
}

function v3Fixture() {
  return parse(v3Source.split('---')[1])
}
function v7Fixture(version: number) {
  const document = parse(v7Source.split('---')[1])
  document.schemaVersion = version
  if (version < 7) {
    for (const ceiling of document.memberIoCeilings) delete ceiling.toolRestrictions
  }
  return document
}
function refusal(run: () => unknown): Error {
  let thrown: unknown
  try { run() } catch (error: unknown) { thrown = error }
  assert.ok(thrown instanceof Error, 'expected a coded refusal')
  return thrown as Error
}
function codeOf(error: Error): string {
  const code = (error as Error & { code?: unknown }).code
  assert.equal(typeof code, 'string')
  return code as string
}
function pathOf(error: Error): string {
  const path = (error as Error & { path?: unknown }).path
  assert.equal(typeof path, 'string')
  return path as string
}
function shellRule(operationClass: string) {
  return {
    operationClass,
    matcher: { kind: 'fingerprint', fingerprint: `${operationClass} -lc true` },
    maximumEffect: 'allow',
  }
}

test('rejects shell permission mutation envelopes before mapping', () => {
  for (const operationClass of ['bash', 'pwsh']) {
    const legacy = v3Fixture()
    legacy.permissionMutationEnvelope.rules = [shellRule(operationClass)]
    const legacyFailure = refusal(() => writeBlueprint(legacy))
    assert.equal(codeOf(legacyFailure), 'UNSUPPORTED_SHELL_AUTHORITY', `${operationClass} v3`)
    assert.equal(pathOf(legacyFailure), '$.permissionMutationEnvelope.rules[0].operationClass', `${operationClass} v3 path`)

    for (const version of [4, 5, 6, 7]) {
      const document = v7Fixture(version)
      document.permissionMutationEnvelope.rules = [shellRule(operationClass)]
      const failure = refusal(() => writeBlueprint(document))
      assert.equal(codeOf(failure), 'UNSUPPORTED_SHELL_AUTHORITY', `${operationClass} v${version}`)
      assert.equal(pathOf(failure), '$.permissionMutationEnvelope.rules[0].operationClass', `${operationClass} v${version} path`)
    }
  }

  const hard = v7Fixture(7)
  hard.teamHardEnvelope.rules = [shellRule('bash')]
  const hardFailure = refusal(() => writeBlueprint(hard))
  assert.equal(codeOf(hardFailure), 'UNSUPPORTED_SHELL_AUTHORITY')
  assert.equal(pathOf(hardFailure), '$.teamHardEnvelope.rules[0].operationClass')
})

test('retains file permission mutation ceilings', () => {
  for (const version of [4, 5, 6, 7]) {
    const document = v7Fixture(version)
    document.permissionMutationEnvelope.rules = [{
      operationClass: 'read',
      matcher: { kind: 'subtree', path: '@WORKSPACE@/src' },
      maximumEffect: 'allow',
    }]
    const blueprint = decodeBlueprint(writeBlueprint(document))
    const ceiling = leaderCeiling(blueprint, readCapability, workspace)
    assert.ok(ceiling, `read ceiling expected for v${version}`)
    assert.ok(ceiling.read, `read rule expected for v${version}`)
  }
})
