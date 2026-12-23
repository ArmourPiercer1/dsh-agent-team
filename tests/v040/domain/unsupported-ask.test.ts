/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"A6","variant":"unsupported-ask","evidence":["test:pass"],"tests":[
  ["v040-a6-unsupported-nonshell-ask","rejects non-shell authorization ask across supported schemas","v4 through v7 reject read and web authorization ask with the binding field path before mapping while shell bash ask still compiles"],
  ["v040-a6-unsupported-network-ask","rejects network default ask across supported schemas","v4 through v7 reject web network default ask on bindings and member ceilings with the exact field path"],
  ["v040-a6-shell-ask-valid","keeps shell authorization ask representable","A bash binding with authorization ask still decodes and compiles its execution ask"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide } from '@dsh-agent-team/policy'
import type { Capability, Context, Rules, ToolKey } from '@dsh-agent-team/policy'

const source = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const workspace = '/tmp/ws-a6-ask'
const runtime = { read: ['/runtime/bin/helper'], write: [] } as const
const grepKey: ToolKey = { source: 'dsh-native', owner: 'dsh.search', name: 'grep' }
const bashKey: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const registry: readonly Capability[] = [
  { key: grepKey, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: bashKey, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
]
const deployment: Rules = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'deny' }

function fixture(version: number) {
  const document = parse(source.split('---')[1])
  document.schemaVersion = version
  if (version < 7) {
    for (const ceiling of document.memberIoCeilings) delete ceiling.toolRestrictions
  }
  return document
}
function context(): Context {
  return {
    workspace, revision: 1,
    subject: {
      product: 'team', host: 'rc31', session: 'session-researcher', generation: 1,
      teamRoot: 'team-a', role: 'member', member: 'researcher',
    },
  }
}
function readBinding(authorization: string) {
  return {
    owner: 'dsh.fs', name: 'read', authorization,
    io: {
      read: { mode: 'restricted', allow: ['@WORKSPACE@/src'], ask: [], deny: [] },
      write: { mode: 'restricted', allow: [], ask: [], deny: [] },
      network: { mode: 'deny', default: 'deny' },
    },
    execution: { implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' },
  }
}
function webBinding(authorization: string) {
  return {
    owner: 'dsh.web', name: 'web_search', authorization,
    io: {
      read: { mode: 'restricted', allow: [], ask: [], deny: [] },
      write: { mode: 'restricted', allow: [], ask: [], deny: [] },
      network: { mode: 'deny', default: 'ask' },
    },
    execution: { implementationOrigin: 'dsh-native', executionBoundary: 'delegated-remote' },
  }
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

test('rejects non-shell authorization ask across supported schemas', () => {
  for (const version of [4, 5, 6, 7]) {
    const document = fixture(version)
    const index = document.toolBindings.length
    document.toolBindings.push(readBinding('ask'))
    const failure = refusal(() => writeBlueprint(document))
    assert.equal(codeOf(failure), 'UNSUPPORTED_ASK_AUTHORIZATION', `read ask v${version}`)
    assert.equal(pathOf(failure), `$.toolBindings[${index}].authorization`, `read ask path v${version}`)
  }
  for (const version of [4, 5, 6, 7]) {
    const document = fixture(version)
    const index = document.toolBindings.length
    document.toolBindings.push(webBinding('ask'))
    const failure = refusal(() => writeBlueprint(document))
    assert.equal(codeOf(failure), 'UNSUPPORTED_ASK_AUTHORIZATION', `web ask v${version}`)
    assert.equal(pathOf(failure), `$.toolBindings[${index}].authorization`, `web ask path v${version}`)
  }
})

test('rejects network default ask across supported schemas', () => {
  for (const version of [4, 5, 6, 7]) {
    const document = fixture(version)
    const index = document.toolBindings.length
    document.toolBindings.push(webBinding('allow'))
    const failure = refusal(() => writeBlueprint(document))
    assert.equal(codeOf(failure), 'UNSUPPORTED_NETWORK_ASK', `binding network ask v${version}`)
    assert.equal(pathOf(failure), `$.toolBindings[${index}].io.network.default`, `binding network ask path v${version}`)
  }
  for (const version of [4, 5, 6, 7]) {
    const document = fixture(version)
    document.memberIoCeilings[0].io.network.default = 'ask'
    const failure = refusal(() => writeBlueprint(document))
    assert.equal(codeOf(failure), 'UNSUPPORTED_NETWORK_ASK', `ceiling network ask v${version}`)
    assert.equal(pathOf(failure), '$.memberIoCeilings[0].io.network.default', `ceiling network ask path v${version}`)
  }
  const restricted = fixture(7)
  restricted.memberIoCeilings[0].toolRestrictions[0].io.network.default = 'ask'
  const restrictionFailure = refusal(() => writeBlueprint(restricted))
  assert.equal(codeOf(restrictionFailure), 'UNSUPPORTED_NETWORK_ASK')
  assert.equal(pathOf(restrictionFailure), '$.memberIoCeilings[0].toolRestrictions[0].io.network.default')
})

test('keeps shell authorization ask representable', () => {
  const document = fixture(7)
  const index = document.toolBindings.findIndex((binding: { name?: unknown }) => binding.name === 'bash')
  assert.ok(index >= 0, 'bash binding expected')
  document.toolBindings[index].authorization = 'ask'
  const blueprint = decodeBlueprint(writeBlueprint(document))
  const result = compilePolicy(memberPolicy(blueprint, 'researcher', context(), registry, deployment))
  if (!result.ok) assert.fail(result.reason)
  const snapshot = result.value
  assert.equal(decide(snapshot, { context: context(), key: bashKey, effects: [{ effect: 'execute' }] }).verdict, 'ask')
})
