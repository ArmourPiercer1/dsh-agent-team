/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R3.2","variant":"attached","evidence":["test:pass"],"tests":[["v040-r32-attached","guard late-attaches managed native reads and revokes them per agent","attachment reuses a real mounted scope without remounting, refuses reads and pre-step before authorization or after a false current condition, preserves revoked denials while current remains true, and leaves another guard agent and ordinary session independent"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'
import { compilePolicy } from '@dsh-agent-team/policy'
import { registerManaged as registerGuard } from '../../../packages/session-guard/src/index.ts'
import { RC31_HOST } from '../../paths.mjs'
import { newHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const readKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })

const details = (cwd, preset) => ({ sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: preset } })

function bindingFor(agent, file, current = () => true) {
  const workspace = agent.session.header.cwd
  const context = { workspace, revision: 1, subject: { host: 'rc31', session: agent.session.id, generation: 1, product: 'guard' } }
  const compiled = compilePolicy({
    context, backend: 'landlock',
    capabilities: [{ key: readKey, service: 'files', executor: 'fs', effects: ['read'] }],
    tools: [{ key: readKey, hard: [{ source: 'deployment', rules: { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow' } }], template: { read: { allow: [file] } } }],
  })
  if (!compiled.ok) assert.fail(compiled.reason)
  return { context, snapshot: compiled.value, key: readKey, service: 'files', current }
}

function zeroToolBindingFor(agent, current = () => true) {
  const workspace = agent.session.header.cwd
  const context = { workspace, revision: 1, subject: { host: 'rc31', session: agent.session.id, generation: 1, product: 'guard' } }
  const compiled = compilePolicy({ context, backend: 'landlock', capabilities: [], tools: [] })
  if (!compiled.ok) assert.fail(compiled.reason)
  assert.deepEqual(compiled.value.tools, [])
  return { context, snapshot: compiled.value, key: readKey, service: 'files', current }
}

function preStepReachesNext(ctx, agent) {
  let reached = false
  ctx.emit('agent/pre-step', { agent }, () => {
    reached = true
    return { kind: 'allow' }
  })
  return reached
}

async function installHost(ctx, home) {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({ id: 'standard', plugins: [{ id: 'native', name: 'cordis:read', config: readOnly }] })
  const workspaceRegistry = createRequire(load.resolve('@deepseek-ai/dsh-agent'))('@deepseek-ai/dsh-workspace')
  const storage = name => createRequire(new URL('../../../' + RC31_HOST.treeRel + '/packages/storage/' + name + '/package.json', import.meta.url))('@deepseek-ai/dsh-' + name)
  await ctx.plugin(storage('storage').default)
  await ctx.plugin(storage('storage-sqlite'), { path: join(home, 'workspace.sqlite') })
  await ctx.plugin(storage('storage-domain'), { backend: 'sqlite' })
  await ctx.plugin(workspaceRegistry.default ?? workspaceRegistry)
}

async function addWorkspace(ctx, path) {
  const registry = ctx.workspaceRegistry
  assert.ok(registry && typeof registry.list === 'function', 'real workspace registry must be mounted')
  assert.equal(typeof registry.create, 'function', 'real workspace registry must expose create(path)')
  await registry.create(path)
  assert.equal(registry.list().filter(root => root.path === path).length, 1, 'workspace root must be registered: ' + path)
}

function assertWorkspaceMembership(ctx, agent, label) {
  const sessionId = agent.session.id
  const cwd = agent.session.header.cwd
  const matches = ctx.workspaceRegistry.list().filter(root =>
    root.path === cwd && Array.isArray(root.sessionIds) && root.sessionIds.includes(sessionId))
  assert.equal(matches.length, 1, label + ': real workspace registry must bind the session to its cwd')
}

async function createMounted(ctx, cwd, preset) {
  const created = await ctx.agents.create({
    ...details(cwd, preset),
    async setup(scope) { await ctx.agentPresets.mount(scope, preset) },
  })
  const root = ctx.workspaceRegistry.list().find(item => item.path === cwd)
  await root.attachSession(created.agent.session.id)
  assertWorkspaceMembership(ctx, created.agent, 'mounted ' + preset + ' agent')
  return created
}

async function invokeRead(ctx, agent, path) {
  const batch = await ctx.tools.execute({ agent, signal: AbortSignal.timeout(3000), calls: [
    { type: 'tool-call', id: randomUUID(), name: 'read', arguments: JSON.stringify({ file_path: path }) },
  ] })
  assert.equal(batch.results.length, 1)
  return batch.results[0].result
}

async function reads(ctx, agent, path, token, label) {
  const result = await invokeRead(ctx, agent, path)
  assert.equal(result.isError, false, label + ': ' + result.error?.message)
  assert.equal(result.value.lines.map(line => line.text).join('\n'), token, label)
}

async function refuses(ctx, agent, path, secret, label) {
  const result = await invokeRead(ctx, agent, path)
  assert.equal(result.isError, true, label)
  assert.equal(JSON.stringify(result).includes(secret), false, label + ' leaked content')
}

function blockedCount(agent) {
  return agent.session.snapshotEvents().filter(event => event.type === 'turn/end' && event.data.reason.kind === 'blocked').length
}

function providerRequests(agent) {
  return agent.session.snapshotEvents().filter(event => event.type === 'request/header').length
}

async function assertBlocked(agent, createUserMessage, label) {
  const blockedBefore = blockedCount(agent)
  const requestsBefore = providerRequests(agent)
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'verify attached pre-step' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  assert.equal(blockedCount(agent), blockedBefore + 1, label)
  assert.equal(providerRequests(agent), requestsBefore, label + ': provider must receive no request')
  assert.equal(providerRequests(agent), 0, label + ': zero provider requests')
}

function assertOrdinary(ctx, agent, label) {
  assert.deepEqual([
    ctx.agentPresets.serviceFor(agent, 'fs'), ctx.agentPresets.serviceFor(agent, 'managedBinding'),
    ctx.agentPresets.composedPreset(agent.ctx), ctx.agentPresets.presetForSession(agent.session),
  ], [undefined, undefined, 'standard', 'standard'], label)
}

test('guard late-attaches managed native reads and revokes them per agent', async () => {
  const verify = () => assert.match(execFileSync(process.execPath, ['scripts/provision-next-host.mjs', '--host', 'rc31', '--verify'], { encoding: 'utf8' }), /NEXT-HOST-VERIFIED/)
  verify()
  const previous = { ...process.env }
  const home = await newHome('ordinary-attached')
  Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
  const managedDir = join(home, 'managed'), ordinaryDir = join(home, 'ordinary')
  const allowed = 'allowed-' + randomUUID(), denied = 'denied-' + randomUUID(), plain = 'ordinary-' + randomUUID()
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  try {
    await Promise.all([mkdir(managedDir), mkdir(ordinaryDir)])
    await Promise.all([
      writeFile(join(managedDir, 'allowed.txt'), allowed),
      writeFile(join(managedDir, 'denied.txt'), denied),
      writeFile(join(ordinaryDir, 'plain.txt'), plain),
    ])
    await installHost(ctx, home)
    await addWorkspace(ctx, managedDir)
    await addWorkspace(ctx, ordinaryDir)
    const { createUserMessage } = load('@deepseek-ai/dsh-llm')
    const guard = await registerGuard(ctx)
    const ordinary = await createMounted(ctx, ordinaryDir, 'standard')
    assertOrdinary(ctx, ordinary.agent, 'ordinary baseline')
    await reads(ctx, ordinary.agent, 'plain.txt', plain, 'ordinary baseline read')

    const unknownId = 'unknown-' + randomUUID()
    const unknown = {
      id: unknownId,
      ctx: {},
      session: { id: unknownId, header: { cwd: managedDir, agentPreset: guard.id } },
    }
    let resolvedUnknown = false
    assert.throws(
      () => guard.attach(unknown, () => { resolvedUnknown = true; return zeroToolBindingFor(unknown) }),
      /untrusted agent/,
      'guard.attach must reject an agent unknown to the host',
    )
    assert.equal(resolvedUnknown, false, 'unknown agent must be rejected before resolving its binding')
    assert.equal(guard.owns(unknown), false, 'guard must not own an unknown agent')

    const pending = await createMounted(ctx, managedDir, guard.id)
    assert.equal(ctx.agentPresets.composedPreset(pending.agent.ctx), guard.id, 'unattached agent must compose the managed preset')
    assert.equal(ctx.agentPresets.presetForSession(pending.agent.session), guard.id, 'unattached agent must select the managed preset')
    assert.ok(ctx.tools.get('read', pending.agent), 'mounted unattached agent must have a real native read')
    assert.equal(guard.owns(pending.agent), false, 'creation must not attach without an explicit call')
    await refuses(ctx, pending.agent, 'allowed.txt', allowed, 'mounted agent must refuse native read before attachment')
    assert.equal(providerRequests(pending.agent), 0, 'read refusal must not issue a provider request')

    const first = await createMounted(ctx, managedDir, guard.id)
    const fsBefore = ctx.agentPresets.serviceFor(first.agent, 'fs')
    const bindingBefore = ctx.agentPresets.serviceFor(first.agent, 'managedBinding')
    const readBefore = ctx.tools.get('read', first.agent)
    assert.ok(readBefore, 'first agent must have a real native read before attachment')
    assert.ok(fsBefore && typeof fsBefore === 'object', 'first agent must have a mounted fs service')
    assert.ok(bindingBefore && typeof bindingBefore === 'object', 'first agent must have a mounted binding service')
    assert.equal(ctx.agentPresets.composedPreset(first.agent.ctx), guard.id, 'first agent must compose the managed preset before attachment')
    assert.equal(ctx.agentPresets.presetForSession(first.agent.session), guard.id, 'first agent must select the managed preset before attachment')
    assert.equal(guard.owns(first.agent), false, 'creation leaves attachment to the caller')
    await refuses(ctx, first.agent, 'allowed.txt', allowed, 'first mounted agent must refuse read before attachment')
    let firstCurrent = true
    guard.attach(first.agent, agent => bindingFor(agent, 'allowed.txt', () => firstCurrent))
    assert.equal(guard.owns(first.agent), true, 'attach must own the created managed agent')
    assert.equal(ctx.agentPresets.serviceFor(first.agent, 'fs'), fsBefore, 'attach must reuse the mounted fs service')
    assert.equal(ctx.agentPresets.serviceFor(first.agent, 'managedBinding'), bindingBefore, 'attach must reuse the mounted binding service')
    assert.equal(ctx.tools.get('read', first.agent), readBefore, 'attach must reuse the mounted native read')
    await reads(ctx, first.agent, 'allowed.txt', allowed, 'attached read of the exact allowed file')
    await refuses(ctx, first.agent, 'denied.txt', denied, 'attached managed read must deny other files')

    let secondCurrent = true
    const second = await createMounted(ctx, managedDir, guard.id)
    assert.equal(ctx.agentPresets.composedPreset(second.agent.ctx), guard.id, 'second agent must compose the managed preset before attachment')
    assert.equal(guard.owns(second.agent), false, 'second agent is not attached during creation')
    guard.attach(second.agent, agent => bindingFor(agent, 'allowed.txt', () => secondCurrent))
    assert.equal(guard.owns(second.agent), true, 'second agent attaches after creation')
    await reads(ctx, second.agent, 'allowed.txt', allowed, 'second attached read of the allowed file')
    const revoked = second.agent
    const retainedRead = ctx.tools.get('read', revoked)
    guard.revoke(second.agent)
    guard.revoke(second.agent)
    assert.equal(secondCurrent, true, 'revoked predicate remains true')
    assert.equal(ctx.tools.get('read', revoked), retainedRead, 'revocation keeps the mounted native tool reference')
    assert.equal(ctx.agentPresets.composedPreset(revoked.ctx), guard.id, 'revoked agent must remain composed under the managed preset')
    assert.equal(guard.owns(revoked), false, 'revoke releases the targeted agent binding')
    await refuses(ctx, revoked, 'allowed.txt', allowed, 'revoked agent reference must stay refused even while current returns true')
    await assertBlocked(revoked, createUserMessage, 'revoked agent reference must reject pre-step while current returns true')

    guard.attach(revoked, agent => bindingFor(agent, 'allowed.txt', () => secondCurrent))
    assert.equal(guard.owns(revoked), true, 'revoked agent can be reattached on the same instance with a fresh lease')
    await reads(ctx, revoked, 'allowed.txt', allowed, 'reattached read-only agent reads its allowed file')
    await refuses(ctx, revoked, 'denied.txt', denied, 'reattached read-only agent denies its sibling file')
    const stale = invokeRead(ctx, revoked, 'allowed.txt')
    guard.revoke(revoked)
    const staleResult = await stale
    assert.equal(staleResult.isError, true, 'in-flight read must be refused after revocation')
    assert.equal(JSON.stringify(staleResult).includes(allowed), false, 'stale lease must not return file content')
    assert.equal(guard.owns(revoked), false, 'stale lease must not remain owned')
    guard.attach(revoked, agent => bindingFor(agent, 'allowed.txt', () => secondCurrent))
    assert.equal(guard.owns(revoked), true, 'fresh lease must attach after a stale read')
    await reads(ctx, revoked, 'allowed.txt', allowed, 'fresh lease reads after the stale refusal')

    assert.equal(guard.owns(first.agent), true, 'first guard agent survives the second revocation')
    await reads(ctx, first.agent, 'allowed.txt', allowed, 'first guard agent remains active after the second revocation')
    await reads(ctx, ordinary.agent, 'plain.txt', plain, 'ordinary session remains active after the second revocation')
    assertOrdinary(ctx, ordinary.agent, 'ordinary remains standard after revocation')

    firstCurrent = false
    assert.equal(guard.owns(first.agent), false, 'false current condition invalidates managed ownership')
    assert.equal(ctx.agentPresets.composedPreset(first.agent.ctx), guard.id, 'invalidated agent must remain composed under the managed preset')
    await refuses(ctx, first.agent, 'allowed.txt', allowed, 'false current condition must refuse the managed read')
    await assertBlocked(first.agent, createUserMessage, 'false current condition must reject managed pre-step')
    await reads(ctx, ordinary.agent, 'plain.txt', plain, 'ordinary session remains active after false current condition')
    assertOrdinary(ctx, ordinary.agent, 'ordinary remains standard after managed invalidation')

    assert.equal(guard.owns(pending.agent), false, 'pending managed agent must remain unauthorized')
    assert.equal(ctx.agentPresets.composedPreset(pending.agent.ctx), guard.id, 'pending managed agent must remain composed')
    // Target production obligation: a composed managed preset must reject pre-step
    // even before attach() has authorized it. The reader currently installs its
    // agent/pre-step hook only in activate() when a lease is acquired, so this
    // expectation stays red until a mandatory hook protects every mounted managed
    // agent. Do not weaken this to an error turn or skip it.
    await assertBlocked(pending.agent, createUserMessage, 'mounted agent must reject pre-step before authorization')

    guard.attach(pending.agent, agent => zeroToolBindingFor(agent))
    assert.equal(guard.owns(pending.agent), true, 'zero-tool binding must be authorized')
    assert.deepEqual(ctx.tools.getAll(pending.agent).map(tool => tool.name), [], 'zero-tool binding must expose no native tools')
    assert.equal(ctx.tools.get('read', pending.agent), undefined, 'zero-tool binding must hide native read lookup')
    assert.equal(preStepReachesNext(ctx, pending.agent), true, 'zero-tool authorization must allow model pre-step')
    await refuses(ctx, pending.agent, 'allowed.txt', allowed, 'zero-tool binding must refuse direct native reads')

    const agents = [ordinary.agent, pending.agent, first.agent, second.agent]
    await Promise.all([ordinary.dispose(), pending.dispose(), first.dispose(), second.dispose()])
    for (const agent of agents) assert.equal(guard.owns(agent), false, 'agent disposal must release guard ownership')
    await guard.dispose()
    await guard.dispose()
    for (const agent of agents) assert.equal(guard.owns(agent), false, 'guard disposal must clear ownership')
    assert.throws(
      () => guard.attach(pending.agent, () => { throw new Error('resolver must not run after disposal') }),
      /registration disposed/,
      'disposed guard must reject attachment',
    )
  } finally {
    try { await ctx.fiber.dispose() } finally {
      for (const key of ['HOME', 'TMPDIR', 'DSH_HOME', 'DSH_AGENTS_HOME']) {
        if (Object.hasOwn(previous, key)) process.env[key] = previous[key]
        else delete process.env[key]
      }
      verify()
    }
  }
})
