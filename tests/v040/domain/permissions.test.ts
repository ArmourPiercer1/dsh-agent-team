/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"member-limits","evidence":["test:pass"],"tests":[["R4.1-limits","v040 enforces member permission limits on native read and bash","honors allow, ask, deny, and default verdicts for read and bash while rejecting exact file rules without leaking path values"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { newHome } from '../support/home.mjs'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide } from '@dsh-agent-team/policy'
import type { Capability, Context, Effect, PolicyInput, Rules, ToolKey, Verdict } from '@dsh-agent-team/policy'

const source = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const fixture = () => parse(source.split('---')[1])
const runtime = { read: ['/runtime/bin/helper'], write: [] } as const
const readKey: ToolKey = { source: 'dsh-native', owner: 'dsh.fs', name: 'read' }
const bashKey: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const registry: readonly Capability[] = [
  { key: readKey, executor: 'fs', effects: ['read'], service: 'filesystem' },
  { key: { source: 'dsh-native', owner: 'dsh.search', name: 'grep' }, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: bashKey, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
]
const deployment: Rules = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'deny' }

function context(workspace: string): Context {
  return { workspace, revision: 1, subject: { product: 'team', host: 'rc31', session: 'session-researcher', generation: 1, teamRoot: 'team-a', role: 'member', member: 'researcher' } }
}
function addRead(document: ReturnType<typeof fixture>): void {
  const binding = structuredClone(document.toolBindings[0])
  Object.assign(binding, { owner: 'dsh.fs', name: 'read', execution: { ...binding.execution, implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' } })
  document.toolBindings.push(binding)
}
function setPolicy(document: ReturnType<typeof fixture>, permissions: unknown): void {
  document.members[0].capabilities = {
    teamTools: { kind: 'deny' }, builtinToolDeny: [], skills: { kind: 'deny' }, mcp: { kind: 'deny' }, permissions,
  }
}
function policy(document: ReturnType<typeof fixture>, workspace: string): PolicyInput {
  const decoded = decodeBlueprint(writeBlueprint(document))
  return memberPolicy(decoded, 'researcher', context(workspace), registry, deployment)
}
function compiled(input: PolicyInput) {
  const result = compilePolicy(input)
  if (!result.ok) assert.fail(result.reason)
  return result.value
}
function verdict(snapshot: ReturnType<typeof compiled>, ctx: Context, key: ToolKey, effect: Effect, want: Verdict): void {
  const decision = decide(snapshot, { context: ctx, key, effects: [effect] })
  assert.equal(decision.verdict, want, decision.reason)
}
function rejected(run: () => unknown): Error {
  let thrown: unknown
  try { run() } catch (error: unknown) { thrown = error }
  assert.ok(thrown instanceof Error, 'expected memberPolicy to reject the blueprint')
  return thrown as Error
}

test('v040 enforces member permission limits on native read and bash', async t => {
  const workspace = String(await newHome('permissions'))
  const ctx = context(workspace)
  const denyDoc = fixture()
  addRead(denyDoc)
  setPolicy(denyDoc, {
    default: 'deny',
    allow: [{ tool: 'read', resource: { kind: 'subtree', path: '@WORKSPACE@/src/allowed' } }],
    ask: [{ tool: 'read', resource: { kind: 'subtree', path: '@WORKSPACE@/src/review' } }],
    deny: [{ tool: 'read', resource: { kind: 'subtree', path: '@WORKSPACE@/src/allowed/private' } }],
  })
  const denySnap = compiled(policy(denyDoc, workspace))
  verdict(denySnap, ctx, readKey, { effect: 'read', target: `${workspace}/src/allowed/file` }, 'allow')
  verdict(denySnap, ctx, readKey, { effect: 'read', target: `${workspace}/src/allowed/private/file` }, 'deny')
  verdict(denySnap, ctx, readKey, { effect: 'read', target: `${workspace}/src/review/file` }, 'ask')
  verdict(denySnap, ctx, readKey, { effect: 'read', target: `${workspace}/src/other/file` }, 'deny')
  verdict(denySnap, ctx, bashKey, { effect: 'execute' }, 'deny')
  const askDoc = fixture()
  addRead(askDoc)
  setPolicy(askDoc, { default: 'ask', allow: [], ask: [], deny: [] })
  const askSnap = compiled(policy(askDoc, workspace))
  const askTarget = {effect: 'read', target: workspace + '/src/allowed/file'} as const
  verdict(askSnap, ctx, readKey, askTarget, 'ask')
  // The explicit per-tool restriction still wins over the legacy default.
  verdict(askSnap, ctx, bashKey, askTarget, 'deny')
  delete askDoc.memberIoCeilings[0].toolRestrictions
  verdict(compiled(policy(askDoc, workspace)), ctx, bashKey, askTarget, 'ask')
  verdict(askSnap, ctx, bashKey, { effect: 'execute' }, 'ask')
  const exactDoc = fixture()
  addRead(exactDoc)
  setPolicy(exactDoc, { default: 'deny', allow: [{ tool: 'read', resource: { kind: 'exact', path: '@WORKSPACE@/src/private.txt' } }], ask: [], deny: [] })
  const exactError = rejected(() => policy(exactDoc, workspace))
  assert.match(String((exactError as Error & { code?: unknown }).code), /^[A-Z][A-Z0-9_]*$/)
  assert.match(String((exactError as Error & { path?: unknown }).path), /permissions/)
  assert.doesNotMatch(exactError.message, /private\.txt/)
})
