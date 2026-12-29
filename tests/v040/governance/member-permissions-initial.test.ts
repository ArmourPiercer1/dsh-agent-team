/* v040-scenarios
[{"group":"governance","product":"team","host":"none","backend":"none","owner":"A6","variant":"member-permissions-initial","evidence":["test:pass"],"tests":[
  ["v040-a6-member-permissions-initial","treats template capabilities.permissions as replaceable initial rules","Without an instance override the template permission restriction still denies src/b, while an authorized override to src/b compiles and is accepted inside the mutation envelope"],
  ["v040-a6-member-permissions-hard-limits","keeps real ceilings and governance ceilings authoritative","Overrides beyond the member io ceiling fail compilation, overrides beyond the mutation envelope are denied, and a leader expansion without an envelope is refused"],
  ["v040-a6-member-permissions-action-scope","keeps untouched actions on their initial rules","An instance override replaces only its own action while sibling actions on the same tool continue to inherit capabilities.permissions"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'
import { decodeBlueprint, memberPolicy, writeBlueprint } from '../../../packages/domain/src/index.ts'
import { compilePolicy, decide } from '@dsh-agent-team/policy'
import type { Capability, Context, Effect, PolicyInput, Rules, ToolKey, Verdict } from '@dsh-agent-team/policy'
import {
  applyOverrides, createMutationService,
} from '../../../packages/runtime/governance/permission-mutation.ts'
import { leaderCeiling } from '../../../packages/runtime/src/composition/leader-ceiling.ts'
import type {
  PermissionRepository, PermissionTransaction, ReplaceInput, RevocationResult,
} from '../../../packages/runtime/src/application/permissions.ts'

const source = readFileSync(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
const workspace = '/tmp/ws-a6-initial'
const runtime = { read: ['/runtime/bin/helper'], write: [] } as const
const readKey: ToolKey = { source: 'dsh-native', owner: 'dsh.fs', name: 'read' }
const grepKey: ToolKey = { source: 'dsh-native', owner: 'dsh.search', name: 'grep' }
const bashKey: ToolKey = { source: 'dsh-native', owner: 'dsh.subprocess', name: 'bash' }
const readCapability: Capability = { key: readKey, executor: 'fs', effects: ['read'], service: 'files' }
const registry: readonly Capability[] = [
  readCapability,
  { key: grepKey, executor: 'process', effects: ['read', 'execute'], service: 'search', runtime },
  { key: bashKey, executor: 'terminal', effects: ['read', 'write', 'execute'], service: 'pty', runtime },
]
const deployment: Rules = { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'deny' }

function context(): Context {
  return {
    workspace, revision: 1,
    subject: {
      product: 'team', host: 'rc31', session: 'session-researcher', generation: 1,
      teamRoot: 'team-a', role: 'member', member: 'researcher',
    },
  }
}
function fixture() {
  const document = parse(source.split('---')[1])
  document.members[0].capabilities = {
    teamTools: { kind: 'deny' }, builtinToolDeny: [],
    skills: { kind: 'deny' }, mcp: { kind: 'deny' },
    permissions: {
      default: 'deny',
      allow: [{ tool: 'read', resource: { kind: 'subtree', path: '@WORKSPACE@/src/a' } }],
      ask: [], deny: [],
    },
  }
  document.toolBindings.push({
    owner: 'dsh.fs', name: 'read', authorization: 'allow',
    io: {
      read: { mode: 'restricted', allow: ['@WORKSPACE@/src'], ask: [], deny: [] },
      write: { mode: 'restricted', allow: [], ask: [], deny: [] },
      network: { mode: 'deny', default: 'deny' },
    },
    execution: { implementationOrigin: 'dsh-native', executionBoundary: 'trusted-host' },
  })
  document.permissionMutationEnvelope.rules = [{
    operationClass: 'read',
    matcher: { kind: 'subtree', path: '@WORKSPACE@/src/b' },
    maximumEffect: 'allow',
  }]
  const blueprint = decodeBlueprint(writeBlueprint(document))
  const base = memberPolicy(blueprint, 'researcher', context(), registry, deployment)
  return { blueprint, base }
}
function compile(input: PolicyInput) {
  const result = compilePolicy(input)
  if (!result.ok) assert.fail(result.reason)
  return result.value
}
function verdict(snapshot: ReturnType<typeof compile>, key: ToolKey, effect: Effect, want: Verdict): void {
  const decision = decide(snapshot, { context: snapshot.context, key, effects: [effect] })
  assert.equal(decision.verdict, want, decision.reason)
}
function override(target: string) {
  return {
    open: true,
    overrides: [{ key: readKey, instance: { read: { allow: [target], default: 'deny' } } }],
  }
}
function makeService(base: PolicyInput, blueprint: ReturnType<typeof fixture>['blueprint'], envelope: boolean) {
  const subject = 'permissions-a6'
  const leader = { sessionId: 'leader-session', instanceId: 'instance-a6', role: 'leader' as const, team: 'team-a', member: 'leader' }
  const admission = { subject, team: 'team-a', revision: 1, generation: 1, actor: leader }
  let row: NonNullable<ReturnType<PermissionTransaction['get']>> = {
    subject, revision: 1, appliedRevision: 1, value: { open: true }, pending: null,
  }
  const permissions = {
    admit: () => admission,
    isCurrent: () => true,
    replace: async (input: ReplaceInput): Promise<RevocationResult> => {
      row = {
        ...row,
        revision: row.revision + 1,
        appliedRevision: row.revision + 1,
        value: input.value,
        pending: null,
      }
      return { status: 'applied', subject, revision: row.revision, generation: 1 }
    },
  }
  const repository: PermissionRepository = {
    transaction<T>(operation: (tx: PermissionTransaction) => T): T {
      const tx: PermissionTransaction = {
        get: id => id === subject ? row : null,
        create: () => { throw new Error('unused') },
        change: () => { throw new Error('unused') },
        applied: () => { throw new Error('unused') },
        binding: () => null,
      }
      return operation(tx)
    },
  }
  const tool = base.tools.find(item => item.key.name === 'read')
  assert.ok(tool, 'read tool expected')
  const binding = tool.hard.find(item => item.source === 'tool-binding')
  assert.ok(binding, 'tool-binding hard row expected')
  return createMutationService({
    permissions, repository, subject,
    resolve: auth => auth === 'leader' ? 'leader' : null,
    policy: () => base,
    envelope: actor => ({
      hard: binding.rules,
      envelope: actor === 'leader' && envelope ? leaderCeiling(blueprint, readCapability, workspace) : null,
    }),
  })
}

test('treats template capabilities.permissions as replaceable initial rules', async () => {
  const { blueprint, base } = fixture()
  const readTool = base.tools.find(item => item.key.name === 'read')
  assert.ok(readTool, 'read tool expected')
  assert.ok(readTool.hard.some(row => row.source === 'member-permissions'), 'mapping keeps the initial-rule row')
  const initial = compile(base)
  verdict(initial, readKey, { effect: 'read', target: `${workspace}/src/a/file.txt` }, 'allow')
  verdict(initial, readKey, { effect: 'read', target: `${workspace}/src/b/file.txt` }, 'deny')

  // Empty overrides still inherit the template permission restriction.
  const inherited = compile(applyOverrides(base, { open: true }))
  verdict(inherited, readKey, { effect: 'read', target: `${workspace}/src/a/file.txt` }, 'allow')
  verdict(inherited, readKey, { effect: 'read', target: `${workspace}/src/b/file.txt` }, 'deny')

  const target = override(`${workspace}/src/b`)
  const overridden = compile(applyOverrides(base, target))
  verdict(overridden, readKey, { effect: 'read', target: `${workspace}/src/b/file.txt` }, 'allow')
  verdict(overridden, readKey, { effect: 'read', target: `${workspace}/src/a/file.txt` }, 'deny')

  const service = makeService(base, blueprint, true)
  const result = await service.change('leader', {
    expectedRevision: 1, key: readKey, action: 'read',
    value: { allow: [`${workspace}/src/b`], default: 'deny' },
  })
  assert.equal(result.status, 'applied')
})

test('keeps real ceilings and governance ceilings authoritative', async () => {
  const { blueprint, base } = fixture()
  assert.throws(
    () => applyOverrides(base, override(`${workspace}/outside`)),
    /exceeds member-ceiling/,
  )

  const envelopeService = makeService(base, blueprint, true)
  const outsideEnvelope = await envelopeService.change('leader', {
    expectedRevision: 1, key: readKey, action: 'read',
    value: { allow: [`${workspace}/src/c`], default: 'deny' },
  })
  assert.equal(outsideEnvelope.status, 'refused')
  if (outsideEnvelope.status === 'refused') assert.match(outsideEnvelope.reason, /exceeding mutation envelope/)

  const outsideCeiling = await makeService(base, blueprint, true).change('leader', {
    expectedRevision: 1, key: readKey, action: 'read',
    value: { allow: [`${workspace}/outside`], default: 'deny' },
  })
  assert.equal(outsideCeiling.status, 'refused')

  const withoutEnvelope = await makeService(base, blueprint, false).change('leader', {
    expectedRevision: 1, key: readKey, action: 'read',
    value: { allow: [`${workspace}/src/b`], default: 'deny' },
  })
  assert.equal(withoutEnvelope.status, 'refused')
  if (withoutEnvelope.status === 'refused') assert.match(withoutEnvelope.reason, /mutation envelope is absent/)
})

test('keeps untouched actions on their initial rules', () => {
  const key: ToolKey = { source: 'dsh-native', owner: 'dsh.fs', name: 'edit' }
  const capability: Capability = { key, executor: 'fs', effects: ['read', 'write'], service: 'files' }
  const base: PolicyInput = {
    context: context(), backend: 'landlock', capabilities: [capability],
    tools: [{
      key,
      hard: [
        { source: 'deployment', rules: { read: { allow: ['/'] }, write: { allow: ['/'] } } },
        { source: 'member-ceiling', rules: { read: { allow: [`${workspace}/src`] }, write: { allow: [`${workspace}/src`] } } },
        {
          source: 'member-permissions',
          rules: {
            read: { allow: [`${workspace}/src/a`], default: 'deny' },
            write: { allow: [`${workspace}/src/a`], default: 'deny' },
          },
        },
      ],
      template: {
        read: { allow: [`${workspace}/src`], default: 'deny' },
        write: { allow: [`${workspace}/src`], default: 'deny' },
      },
    }],
  }
  const compiled = compile(applyOverrides(base, {
    open: true,
    overrides: [{ key, instance: { read: { allow: [`${workspace}/src/b`], default: 'deny' } } }],
  }))
  verdict(compiled, key, { effect: 'read', target: `${workspace}/src/b/file.txt` }, 'allow')
  verdict(compiled, key, { effect: 'read', target: `${workspace}/src/a/file.txt` }, 'deny')
  verdict(compiled, key, { effect: 'write', target: `${workspace}/src/b/file.txt` }, 'deny')
  verdict(compiled, key, { effect: 'write', target: `${workspace}/src/a/file.txt` }, 'allow')
})
