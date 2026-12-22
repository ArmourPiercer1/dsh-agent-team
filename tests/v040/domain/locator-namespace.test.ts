/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"locator-namespace","evidence":["test:pass"],"tests":[["v040-locator-namespace","v040 validates blueprint locators in one namespace and at the mapped workspace","Equivalent @WORKSPACE@, relative, and absolute locator forms agree at decode and mapping; mixed lanes and backend-unrepresentable exclusions fail with actionable fields before launch; valid narrowing and bwrap masks still work"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide, launchRequirements } from '@dsh-agent-team/policy'
import type { Capability, Context, Effect, PolicyInput, Rules, ToolKey, Verdict } from '@dsh-agent-team/policy'

const sample = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const fixture = () => parse(sample.split('---')[1])
const workspace = '/tmp/ws-x'
const grepKey: ToolKey = { source: 'dsh-native', owner: 'dsh.search', name: 'grep' }
const bashKey: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const runtime = { read: ['/runtime/bin/helper'], write: [] } as const
const registry: readonly Capability[] = [
  { key: grepKey, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: bashKey, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
]
const deployment: Rules = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'deny' }

function context(ws = workspace, member = 'researcher'): Context {
  return { workspace: ws, revision: 1, subject: { product: 'team', host: 'rc31', session: `session-${member}`, generation: 1, teamRoot: 'team-a', role: 'member', member } }
}
function compiled(input: PolicyInput) {
  const result = compilePolicy(input)
  if (!result.ok) assert.fail(result.reason)
  return result.value
}
function mapped(doc: Parameters<typeof memberPolicy>[0], ws = workspace, member = 'researcher') {
  return compiled(memberPolicy(doc, member, context(ws, member), registry, deployment))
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
function verdict(snapshot: ReturnType<typeof compiled>, key: ToolKey, effect: Effect, want: Verdict, ws = workspace): void {
  const decision = decide(snapshot, { context: context(ws), key, effects: [effect] })
  assert.equal(decision.verdict, want, decision.reason)
}
function noRestrictions(document: ReturnType<typeof fixture>): ReturnType<typeof fixture> {
  for (const ceiling of document.memberIoCeilings) delete ceiling.toolRestrictions
  return document
}
function asV5(document: ReturnType<typeof fixture>): ReturnType<typeof fixture> {
  document.schemaVersion = 5
  return noRestrictions(document)
}
function setGrepRestriction(document: ReturnType<typeof fixture>, allow: readonly string[]): void {
  document.memberIoCeilings[0].toolRestrictions = [{
    owner: 'dsh.search',
    name: 'grep',
    io: {
      read: { mode: 'restricted', allow: [...allow], ask: [], deny: [] },
      write: { mode: 'restricted', allow: [], ask: [], deny: [] },
      network: { mode: 'deny', default: 'deny' },
    },
  }]
}

test('v040 validates blueprint locators in one namespace and at the mapped workspace', () => {
  // v7 narrowing is compared with the resolved workspace: cross-namespace
  // locators that are legal for this workspace must not be reported as widening.
  for (const allowed of [['@WORKSPACE@/src/public'], ['src/public'], ['/tmp/ws-x/src/public']]) {
    const document = fixture()
    document.memberIoCeilings[0].io.read.allow = ['@WORKSPACE@/src']
    document.toolBindings[0].io.read.allow = ['@WORKSPACE@/src']
    setGrepRestriction(document, allowed)
    const decoded = decodeBlueprint(writeBlueprint(document))
    const snapshot = mapped(decoded)
    verdict(snapshot, grepKey, { effect: 'read', target: `${workspace}/src/public` }, 'allow')
    verdict(snapshot, grepKey, { effect: 'read', target: `${workspace}/src/other` }, 'deny')
  }
  const widened = fixture()
  widened.memberIoCeilings[0].io.read.allow = ['@WORKSPACE@/src']
  widened.toolBindings[0].io.read.allow = ['@WORKSPACE@/src']
  setGrepRestriction(widened, ['/tmp/ws-x/out'])
  const widenedDoc = decodeBlueprint(writeBlueprint(widened))
  const widening = refusal(() => mapped(widenedDoc))
  assert.equal(codeOf(widening), 'RESTRICTION_EXCEEDS_MEMBER_CEILING')
  assert.equal(pathOf(widening), '$.memberIoCeilings[0].toolRestrictions[0].io.read')

  // A single lane may not mix absolute and workspace-relative locators because
  // decode has no workspace to compare them; decoded forms are consistent.
  const forms = [
    ['@WORKSPACE@/secret', 'landlock'],
    ['secret', 'landlock'],
    ['/tmp/ws-x/secret', 'namespace'],
  ] as const
  for (const [deny, expected] of forms) {
    const document = fixture()
    document.memberIoCeilings[0] = {
      ...document.memberIoCeilings[0],
      io: {
        read: { mode: 'restricted', allow: ['@WORKSPACE@'], ask: [], deny: [deny] },
        write: { mode: 'restricted', allow: [], ask: [], deny: [] },
        network: { mode: 'deny', default: 'deny' },
      },
    }
    document.toolBindings[0].io.read.allow = ['@WORKSPACE@']
    document.toolBindings[0].io.read.deny = []
    delete document.memberIoCeilings[0].toolRestrictions
    const failure = refusal(() => decodeBlueprint(writeBlueprint(document)))
    assert.equal(codeOf(failure), 'MALFORMED_DTO')
    assert.equal(pathOf(failure), '$.memberIoCeilings[0].io.read.deny[0]')
    assert.match(failure.message, expected === 'landlock' ? /cannot exclude/ : /mix absolute and workspace-relative/)
  }

  // v4/v5 keep their authored bytes and hashes; the mapping stage still checks
  // the resolved workspace, so every equivalent denied-subtree form fails there.
  for (const deny of ['/tmp/ws-x/secret', '@WORKSPACE@/secret', 'secret']) {
    const document = asV5(fixture())
    document.memberIoCeilings[0].io.read.allow = ['@WORKSPACE@']
    document.memberIoCeilings[0].io.read.deny = [deny]
    document.toolBindings[0].io.read.allow = ['@WORKSPACE@']
    document.toolBindings[0].io.read.deny = []
    const decoded = decodeBlueprint(writeBlueprint(document))
    assert.equal(decoded.version, 5)
    const failure = refusal(() => mapped(decoded))
    assert.equal(codeOf(failure), 'MALFORMED_DTO')
    assert.equal(pathOf(failure), '$.memberIoCeilings[0].io.read.deny[0]')
    assert.match(failure.message, /landlock cannot exclude/)
  }

  // Mixed-source locators are deferred by decode but resolved by mapping: a
  // bwrap hidden subtree may not contain a writable grant.
  const conflict = fixture()
  conflict.sandboxBackend = 'bwrap'
  noRestrictions(conflict)
  conflict.memberIoCeilings[0].io.read = { mode: 'all', deny: ['/tmp/ws-x/secret'] }
  conflict.memberIoCeilings[0].io.write = { mode: 'restricted', allow: ['@WORKSPACE@'], ask: [], deny: [] }
  conflict.toolBindings[0].io.read = { mode: 'restricted', allow: ['@WORKSPACE@'], ask: [], deny: [] }
  conflict.toolBindings[0].io.write = { mode: 'restricted', allow: ['@WORKSPACE@'], ask: [], deny: [] }
  const conflictDoc = decodeBlueprint(writeBlueprint(conflict))
  const hidden = refusal(() => mapped(conflictDoc))
  assert.equal(codeOf(hidden), 'MALFORMED_DTO')
  assert.equal(pathOf(hidden), '$.memberIoCeilings[0].io.read.deny[0]')
  assert.match(hidden.message, /hidden subtree/)

  const masked = fixture()
  masked.sandboxBackend = 'bwrap'
  noRestrictions(masked)
  masked.memberIoCeilings[0].io.read = { mode: 'all', deny: ['/tmp/ws-x/secret'] }
  masked.memberIoCeilings[0].io.write = { mode: 'restricted', allow: ['@WORKSPACE@/out'], ask: [], deny: [] }
  masked.toolBindings[0].io.read = { mode: 'restricted', allow: ['@WORKSPACE@'], ask: [], deny: [] }
  masked.toolBindings[0].io.write = { mode: 'restricted', allow: ['@WORKSPACE@/out'], ask: [], deny: [] }
  const maskedSnapshot = mapped(decodeBlueprint(writeBlueprint(masked)))
  const launch = launchRequirements(maskedSnapshot, { context: context(), key: grepKey })
  if (!launch.ok) assert.fail(launch.reason)
  assert.equal(launch.value.backend, 'bwrap')
  assert.deepEqual(launch.value.read, [{ root: workspace, except: [`${workspace}/secret`] }])
  assert.deepEqual(launch.value.write, [])

  // The decoded sandbox backend also follows the real workspace: writes that
  // looked safe as @WORKSPACE@ are refused once the workspace resolves to /usr.
  const runtimeWrite = asV5(fixture())
  runtimeWrite.memberIoCeilings[0].io.read.allow = ['@WORKSPACE@']
  runtimeWrite.memberIoCeilings[0].io.write.allow = ['@WORKSPACE@']
  runtimeWrite.toolBindings[0].io.read.allow = ['@WORKSPACE@']
  runtimeWrite.toolBindings[0].io.write.allow = ['@WORKSPACE@']
  const runtimeDoc = decodeBlueprint(writeBlueprint(runtimeWrite))
  const runtimeFailure = refusal(() => mapped(runtimeDoc, '/usr/local/demo'))
  assert.equal(codeOf(runtimeFailure), 'MALFORMED_DTO')
  assert.match(runtimeFailure.message, /cannot grant writes to the trusted runtime/)
})
