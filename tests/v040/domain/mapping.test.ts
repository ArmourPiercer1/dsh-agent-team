/* v040-scenarios
[{"group":"domain","product":"team","host":"none","backend":"none","owner":"R4.1","variant":"mapping","evidence":["test:pass"],"tests":[["v040-mapping-real-team","maps real team blueprints into independently constrained member policies","allows each member's authorized reads, preserves launch requirements and instance isolation, and rejects unbound or unbounded inputs"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { parse } from 'yaml'
import { readFile } from 'node:fs/promises'
import { newHome } from '../support/home.mjs'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide, launchRequirements } from '@dsh-agent-team/policy'
import type { Capability, Context, Effect, PolicyInput, Rules, ToolKey, Verdict } from '@dsh-agent-team/policy'

const grepKey: ToolKey = { source: 'dsh-native', owner: 'dsh.search', name: 'grep' }
const bashKey: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const runtime = { read: ['/runtime/bin/helper'], write: [] } as const
const registry: readonly Capability[] = [
  { key: grepKey, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime: runtime },
  { key: bashKey, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime: runtime },
]

function context(workspace: string, member: string): Context {
  return { workspace, revision: 1, subject: { product: 'team', host: 'rc31', session: `session-${member}`, generation: 1, teamRoot: 'team-a', role: 'member', member } }
}

function snapshot(input: PolicyInput) {
  const result = compilePolicy(input)
  if (!result.ok) assert.fail(result.reason)
  return result.value
}

function verdict(snapshot: ReturnType<typeof snapshot>, context: Context, key: ToolKey, effect: Effect, want: Verdict): void {
  const decision = decide(snapshot, { context, key, effects: [effect] })
  assert.equal(decision.verdict, want, decision.reason)
}

function sameKey(left: ToolKey, right: ToolKey): boolean {
  return left.source === right.source && left.owner === right.owner && left.name === right.name
}

function narrowGrep(input: PolicyInput, allow: readonly string[], key: ToolKey): PolicyInput {
  return { ...input, tools: input.tools.map((tool): PolicyInput['tools'][number] => {
    if (!sameKey(tool.key, key)) return tool
    return { ...tool, instance: { read: { allow: [...allow] } } }
  }) }
}

function rejected(run: () => unknown): string {
  let thrown: unknown
  try { run() } catch (error: unknown) { thrown = error }
  assert.ok(thrown instanceof Error, 'memberPolicy must reject invalid or unbounded input')
  const code = (thrown as Error & { code?: unknown }).code
  assert.ok(typeof code === 'string' && code.length > 0, 'expected a coded BlueprintError')
  return code
}

function stripTop(source: string, keys: readonly string[]): string {
  const blocked = new Set(keys)
  const kept: string[] = []
  let drop = false
  for (const line of source.split('\n')) {
    if (line.length > 0 && !line.startsWith(' ') && !line.startsWith('\t')) {
      drop = blocked.has(line.endsWith(':') ? line.slice(0, -1) : '')
    }
    if (!drop) kept.push(line)
  }
  return kept.join('\n')
}

const read = (target: string): Effect => ({ effect: 'read', target })
const write = (target: string): Effect => ({ effect: 'write', target })
const execute: Effect = { effect: 'execute' }

test('maps real team blueprints into independently constrained member policies', async t => {
  const workspace = String(await newHome('mapping'))
  const source = await readFile(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const doc = decodeBlueprint(source)
  const researcher = context(workspace, 'researcher-alice')
  const operator = context(workspace, 'operator')
  const deployment: Rules = {
    read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'deny',
  }
  const researcherSnap = snapshot(memberPolicy(doc, 'researcher', researcher, registry, deployment))
  const operatorSnap = snapshot(memberPolicy(doc, 'operator', operator, registry, deployment))
  const src = `${workspace}/src`
  const out = `${workspace}/out`

  verdict(researcherSnap, researcher, grepKey, read(src), 'allow')
  verdict(researcherSnap, researcher, grepKey, write(out), 'deny')
  verdict(researcherSnap, researcher, bashKey, read(src), 'deny')
  verdict(researcherSnap, researcher, bashKey, write(out), 'deny')
  verdict(operatorSnap, operator, grepKey, read(src), 'deny')
  verdict(operatorSnap, operator, bashKey, read(src), 'allow')
  verdict(operatorSnap, operator, bashKey, write(out), 'allow')
  verdict(operatorSnap, operator, bashKey, write(src), 'deny')

  const grepLaunch = launchRequirements(researcherSnap, { context: researcher, key: grepKey })
  if (!grepLaunch.ok) assert.fail(grepLaunch.reason)
  assert.equal(grepLaunch.value.service, 'search')
  assert.equal(grepLaunch.value.executor, 'process')
  assert.deepEqual(grepLaunch.value.read, [{ root: src, except: [] }])
  assert.deepEqual(grepLaunch.value.write, [])
  const bashLaunch = launchRequirements(operatorSnap, { context: operator, key: bashKey })
  if (!bashLaunch.ok) assert.fail(bashLaunch.reason)
  assert.equal(bashLaunch.value.service, 'pty')
  assert.equal(bashLaunch.value.executor, 'terminal')
  assert.deepEqual(bashLaunch.value.read, [{ root: src, except: [] }])
  assert.deepEqual(bashLaunch.value.write, [{ root: out, except: [] }])

  // Both templates explicitly restrict the very same search tool.
  const pair = parse(source.split('---')[1])
  const limit = structuredClone(pair.memberIoCeilings[1].toolRestrictions[0])
  limit.io.read.allow = ['@WORKSPACE@/src/public']
  pair.memberIoCeilings[0].toolRestrictions.push(limit)
  const narrowedDoc = decodeBlueprint(writeBlueprint(pair))
  const limited = memberPolicy(narrowedDoc, 'researcher', researcher, registry, deployment)
  const other = memberPolicy(narrowedDoc, 'operator', operator, registry, deployment)
  verdict(snapshot(limited), researcher, grepKey, read(src + '/public'), 'allow')
  verdict(snapshot(limited), researcher, grepKey, read(src + '/other'), 'deny')
  verdict(snapshot(other), operator, grepKey, read(src + '/public'), 'deny')
  assert.equal(compilePolicy(narrowGrep(limited, [src], grepKey)).ok, false)

  const narrow = `${src}/selected`
  const bob = context(workspace, 'researcher-bob')
  const narrowed = narrowGrep(
    memberPolicy(doc, 'researcher', researcher, registry, deployment), [narrow], grepKey,
  )
  const narrowedSnap = snapshot(narrowed)
  verdict(narrowedSnap, researcher, grepKey, read(narrow), 'allow')
  verdict(narrowedSnap, researcher, grepKey, read(src), 'deny')
  const bobSnap = snapshot(memberPolicy(doc, 'researcher', bob, registry, deployment))
  verdict(bobSnap, bob, grepKey, read(src), 'allow')
  verdict(bobSnap, bob, grepKey, read(narrow), 'allow')

  const wrongSource: ToolKey = { source: 'team-trusted-extension', owner: 'dsh.search', name: 'grep' }
  const unlisted: ToolKey = { source: 'dsh-native', owner: 'dsh.unlisted', name: 'write' }
  const noisyRegistry: readonly Capability[] = [
    ...registry,
    { key: wrongSource, executor: 'process', effects: ['read', 'execute'], service: 'search-shadow', runtime: runtime },
    { key: unlisted, executor: 'fs', effects: ['read', 'write'], service: 'unexpected' },
  ]
  const noisySnap = snapshot(memberPolicy(doc, 'researcher', researcher, noisyRegistry, deployment))
  assert.deepEqual(noisySnap.tools.map(tool => tool.capability.service).toSorted(), ['pty', 'search'])
  verdict(noisySnap, researcher, wrongSource, execute, 'deny')
  verdict(noisySnap, researcher, unlisted, read(src), 'deny')
  verdict(noisySnap, researcher, grepKey, read(src), 'allow')

  for (const schemaVersion of [4, 5]) {
    const older = parse(source.split('---')[1])
    older.schemaVersion = schemaVersion
    for (const ceiling of older.memberIoCeilings) delete ceiling.toolRestrictions
    const decode = () => decodeBlueprint('---\n' + JSON.stringify(older) + '\n---\n')
    const compatible = decode()
    assert.equal(compatible.version, schemaVersion)
    assert.equal(memberPolicy(compatible, 'researcher', researcher, registry, deployment).backend, 'landlock')
    older.toolBindings[0].io.read.deny = ['@WORKSPACE@/src/.secret']
    const incompatible = decode()
    assert.equal(incompatible.version, schemaVersion)
    assert.equal(rejected(() => memberPolicy(incompatible, 'researcher', researcher, registry, deployment)), 'MALFORMED_DTO')
  }

  const missingGrep = registry.filter(item => !sameKey(item.key, grepKey))
  assert.match(rejected(() => memberPolicy(doc, 'researcher', researcher, missingGrep, deployment)), /^[A-Z][A-Z0-9_]*$/)
  const noCeilingDoc = decodeBlueprint(stripTop(source, ['memberIoCeilings']))
  assert.match(rejected(() => memberPolicy(noCeilingDoc, 'operator', operator, registry, deployment)), /^[A-Z][A-Z0-9_]*$/)
  const legacySource = stripTop(source, [
    'memberIoCeilings', 'toolBindings',
  ]).replace(/^schemaVersion: 7$/m, 'schemaVersion: 3')
  const legacyDoc = decodeBlueprint(legacySource)
  assert.equal(legacyDoc.version, 3)
  assert.match(rejected(() => memberPolicy(legacyDoc, 'researcher', researcher, registry, deployment)), /^[A-Z][A-Z0-9_]*$/)
})
