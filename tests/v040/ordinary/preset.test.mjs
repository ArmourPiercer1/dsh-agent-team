/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"A","variant":"preset","evidence":["test:pass"],"tests":[["v040-a-preset","A isolates managed native reads across product presets and lifetimes","single and combined products isolate opposite permissions, remounts, duplicate setups and stale providers while ordinary sessions stay native"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import { registerManaged as registerGuard } from '../../../packages/session-guard/src/index.ts'
import { registerManaged as registerTeam } from '../../../packages/runtime/src/composition/team.ts'
import { newHome } from '../support/home.mjs'
import { execFileSync } from 'node:child_process'
import { hostPackage as load } from '../probes/surfaces.mjs'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const readKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })

function bindingFor(agent, product, file) {
  const workspace = agent.session.header.cwd
  const subject = product === 'guard'
    ? { host: 'rc31', session: agent.session.id, generation: 1, product }
    : { host: 'rc31', session: agent.session.id, generation: 1, product, teamRoot: join(workspace, '.team'), role: 'leader' }
  const context = { subject, workspace, revision: 1 }
  const compiled = compilePolicy({
    context, backend: 'landlock',
    capabilities: [{ key: readKey, service: 'files', executor: 'fs', effects: ['read'] }],
    tools: [{
      key: readKey,
      hard: [{ source: 'deployment', rules: { read: { allow: ['.'] }, write: { allow: ['.'] }, execute: 'allow', web: 'allow' } }],
      template: { read: { allow: [file] } },
    }],
  })
  if (!compiled.ok) assert.fail(compiled.reason)
  return { context, snapshot: compiled.value, key: readKey, service: 'files' }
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
}

function details(cwd, preset) {
  return { sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: preset } }
}
function builtinKeys(ctx) { return Object.keys(ctx.loader.builtins).sort() }
function managedServices(ctx, agent, label) {
  const fs = ctx.agentPresets.serviceFor(agent, 'fs')
  const binding = ctx.agentPresets.serviceFor(agent, 'managedBinding')
  assert.ok(fs && typeof fs === 'object', label + ': isolated fs service')
  assert.ok(binding && typeof binding === 'object', label + ': isolated managedBinding service')
  return { fs, binding }
}
function assertOrdinary(ctx, agent, label) {
  assert.equal(ctx.agentPresets.serviceFor(agent, 'fs'), undefined, label + ': no managed fs service')
  assert.equal(ctx.agentPresets.serviceFor(agent, 'managedBinding'), undefined, label + ': no managed binding service')
  assert.equal(ctx.agentPresets.composedPreset(agent.ctx), 'standard', label + ': standard composed preset')
  assert.equal(ctx.agentPresets.presetForSession(agent.session), 'standard', label + ': standard session preset')
}
async function createOrdinary(ctx, cwd) {
  return ctx.agents.create({
    ...details(cwd, 'standard'),
    async setup(scope) { await ctx.agentPresets.mount(scope, 'standard') },
  })
}
async function createManaged(ctx, registration, product, cwd, file) {
  return ctx.agents.create({
    ...details(cwd, registration.id),
    async setup(scope, agent) {
      await registration.setup(scope, agent, current => bindingFor(current, product, file))
    },
  })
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
async function assertBlocked(agent, createUserMessage, label) {
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'verify managed pre-step' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  const blocked = agent.session.snapshotEvents().some(event => event.type === 'turn/end' && event.data.reason.kind === 'blocked')
  assert.equal(blocked, true, label)
}
function assertManaged(ctx, registration, agent, label) {
  assert.equal(registration.owns(agent), true, label + ': registration owns agent')
  assert.equal(ctx.agentPresets.composedPreset(agent.ctx), registration.id, label + ': composed preset')
  assert.equal(ctx.agentPresets.presetForSession(agent.session), registration.id, label + ': session preset')
  return managedServices(ctx, agent, label)
}

async function pair(ctx, registration, product, fx) {
  const first = await createManaged(ctx, registration, product, fx.alpha, 'one.txt')
  const second = await createManaged(ctx, registration, product, fx.beta, 'two.txt')
  assertManaged(ctx, registration, first.agent, product + ' first')
  assertManaged(ctx, registration, second.agent, product + ' second')
  await reads(ctx, first.agent, 'one.txt', fx.alphaOne, product + ' alpha allowed')
  await refuses(ctx, first.agent, 'two.txt', fx.alphaTwo, product + ' alpha denied beta file')
  await refuses(ctx, second.agent, 'one.txt', fx.betaOne, product + ' beta denied alpha file')
  await reads(ctx, second.agent, 'two.txt', fx.betaTwo, product + ' beta allowed')
  return [first, second]
}

async function together(ctx, firstRegister, firstProduct, secondRegister, secondProduct, fx, ordinary) {
  const first = await firstRegister(ctx)
  const second = await secondRegister(ctx)
  try {
    const a = await createManaged(ctx, first, firstProduct, fx.alpha, 'one.txt')
    const b = await createManaged(ctx, second, secondProduct, fx.beta, 'two.txt')
    const aServices = assertManaged(ctx, first, a.agent, firstProduct + ' combined')
    const bServices = assertManaged(ctx, second, b.agent, secondProduct + ' combined')
    assert.equal(first.owns(b.agent), false, firstProduct + ' must not own other product agent')
    assert.equal(second.owns(a.agent), false, secondProduct + ' must not own other product agent')
    assert.notEqual(aServices.fs, bServices.fs, 'combined products must not share fs service')
    assert.notEqual(aServices.binding, bServices.binding, 'combined products must not share binding service')
    assertOrdinary(ctx, ordinary.agent, 'ordinary with both products')
    await reads(ctx, a.agent, 'one.txt', fx.alphaOne, firstProduct + ' combined allows own')
    await refuses(ctx, a.agent, 'two.txt', fx.alphaTwo, firstProduct + ' combined denies other')
    await reads(ctx, b.agent, 'two.txt', fx.betaTwo, secondProduct + ' combined allows own')
    await refuses(ctx, b.agent, 'one.txt', fx.betaOne, secondProduct + ' combined denies other')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary with both products')
    await first.dispose()
    assert.equal(first.owns(a.agent), false, firstProduct + ' disposed releases ownership')
    assert.equal(second.owns(b.agent), true, secondProduct + ' survives other disposal')
    await refuses(ctx, a.agent, 'one.txt', fx.alphaOne, firstProduct + ' disposed in combination')
    await reads(ctx, b.agent, 'two.txt', fx.betaTwo, secondProduct + ' survives other disposal')
    const revived = await firstRegister(ctx)
    try {
      assert.equal(revived.owns(a.agent), false, firstProduct + ' remount must not revive stale lease')
      await refuses(ctx, a.agent, 'one.txt', fx.alphaOne, firstProduct + ' stale after remount')
      const c = await createManaged(ctx, revived, firstProduct, fx.alpha, 'one.txt')
      const cServices = assertManaged(ctx, revived, c.agent, firstProduct + ' remounted')
      assert.notEqual(cServices.fs, aServices.fs, firstProduct + ' remount must replace fs service')
      assert.notEqual(cServices.binding, aServices.binding, firstProduct + ' remount must replace binding service')
      assert.notEqual(cServices.fs, bServices.fs, firstProduct + ' remount must stay isolated from ' + secondProduct)
      assert.notEqual(cServices.binding, bServices.binding, firstProduct + ' remount binding must stay isolated')
      await reads(ctx, c.agent, 'one.txt', fx.alphaOne, firstProduct + ' remounted beside ' + secondProduct)
      await a.dispose()
      assert.equal(revived.owns(c.agent), true, firstProduct + ' fresh lease survives delayed old callback')
      await reads(ctx, c.agent, 'one.txt', fx.alphaOne, firstProduct + ' fresh lease read after delayed old callback')
      await reads(ctx, b.agent, 'two.txt', fx.betaTwo, secondProduct + ' survives neighbor remount')
      await c.dispose()
      assert.equal(revived.owns(c.agent), false, firstProduct + ' agent disposal releases lease')
    } finally {
      await revived.dispose()
    }
    await second.dispose()
    assert.equal(second.owns(b.agent), false, secondProduct + ' disposed after combination')
    await refuses(ctx, b.agent, 'two.txt', fx.betaTwo, secondProduct + ' disposed after combination read')
    await b.dispose()
  } finally {
    await Promise.allSettled([first.dispose(), second.dispose()])
  }
}

test('A isolates managed native reads across product presets and lifetimes', async () => {
  const verify = () => assert.match(execFileSync(process.execPath, [
    'scripts/provision-next-host.mjs', '--host', 'rc31', '--verify',
  ], { encoding: 'utf8' }), /NEXT-HOST-VERIFIED/)
  verify()
  const previous = { ...process.env }
  const home = await newHome('ordinary-preset')
  Object.assign(process.env, { HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') })
  const alpha = join(home, 'alpha'), beta = join(home, 'beta'), ordinaryDir = join(home, 'ordinary')
  const fx = {
    alpha, beta, alphaOne: 'alpha-one-' + randomUUID(), alphaTwo: 'alpha-two-' + randomUUID(),
    betaOne: 'beta-one-' + randomUUID(), betaTwo: 'beta-two-' + randomUUID(), plain: 'ordinary-' + randomUUID(),
  }
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  try {
    await Promise.all([mkdir(alpha), mkdir(beta), mkdir(ordinaryDir)])
    await Promise.all([
      writeFile(join(alpha, 'one.txt'), fx.alphaOne), writeFile(join(alpha, 'two.txt'), fx.alphaTwo),
      writeFile(join(beta, 'one.txt'), fx.betaOne), writeFile(join(beta, 'two.txt'), fx.betaTwo),
      writeFile(join(ordinaryDir, 'plain.txt'), fx.plain),
    ])
    await installHost(ctx, home)
    const { createUserMessage } = load('@deepseek-ai/dsh-llm')
    const ordinary = await createOrdinary(ctx, ordinaryDir)
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary baseline')
    assertOrdinary(ctx, ordinary.agent, 'ordinary baseline')
    const hostBuiltins = builtinKeys(ctx)

    let child
    await ctx.plugin({ inject: ['loader', 'agentPresets', 'agents', 'fs', 'tools'], apply(scope) { child = scope } })
    const registering = registerGuard(child)
    const unloading = child.fiber.dispose()
    await assert.rejects(registering, Error, 'unload during registration must reject')
    await unloading
    assert.deepEqual(builtinKeys(ctx), hostBuiltins, 'interrupted registration leaked a provider builtin')

    const collision = await ctx.agentPresets.register({ id: 'dsh-guard-v040', plugins: [{ id: 'native', name: 'cordis:read', config: readOnly }] })
    await assert.rejects(registerGuard(ctx), Error, 'guard preset collision must reject')
    assert.deepEqual(builtinKeys(ctx), hostBuiltins, 'failed guard collision leaked a provider builtin')
    await collision()

    let guard = await registerGuard(ctx)
    assert.equal(guard.id, 'dsh-guard-v040')
    await assert.rejects(ctx.agents.create({
      ...details(alpha, guard.id),
      async setup(scope, agent) { await guard.setup(scope, agent, () => { throw new Error('resolve failed') }) },
    }), Error, 'failed guard setup must reject')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary after failed managed setup')
    const activeBuiltins = builtinKeys(ctx)
    await assert.rejects(registerGuard(ctx), Error, 'duplicate guard registration must reject')
    assert.deepEqual(builtinKeys(ctx), activeBuiltins, 'failed duplicate guard registration leaked a provider builtin')

    const [g1, g2] = await pair(ctx, guard, 'guard', fx)
    assertOrdinary(ctx, ordinary.agent, 'ordinary with guard active')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary after guard')
    managedServices(ctx, g2.agent, 'guard second')
    const guardServices = managedServices(ctx, g1.agent, 'guard first')
    const native = ctx.tools.get('read', g1.agent)
    assert.ok(native, 'native read must exist')
    assert.notEqual(native, ctx.tools.get('read', ordinary.agent), 'managed and ordinary reads must be distinct')

    let shadowCalls = 0
    const shadow = { ...native, execute() { shadowCalls += 1; throw new Error('shadow executed') } }
    const removeShadow = g1.agent.ctx.tools.register(shadow)
    try {
      assert.equal(ctx.tools.get('read', g1.agent), shadow, 'replacement read must be installed')
      assert.equal(guard.owns(g1.agent), false, 'replaced read must not be owned')
      await refuses(ctx, g1.agent, 'two.txt', fx.alphaTwo, 'late shadow refused')
      assert.equal(shadowCalls, 0, 'late shadow must not execute')
      await assertBlocked(g1.agent, createUserMessage, 'invalid managed ownership must block pre-step')
      assert.equal(guard.owns(g2.agent), true, 'neighbor ownership survives replacement')
    } finally { removeShadow() }
    assert.equal(guard.owns(g1.agent), true, 'ownership must return after replacement removal')
    await reads(ctx, g1.agent, 'one.txt', fx.alphaOne, 'read restored after shadow removal')

    await guard.dispose()
    await guard.dispose()
    assert.equal(guard.owns(g1.agent), false, 'disposed guard must not own first agent')
    assert.equal(guard.owns(g2.agent), false, 'disposed guard must not own second agent')
    await refuses(ctx, g1.agent, 'one.txt', fx.alphaOne, 'guard revoked')
    await refuses(ctx, g2.agent, 'two.txt', fx.betaTwo, 'guard revoked independently')
    await assert.rejects(guard.setup(g1.agent.ctx, g1.agent, agent => bindingFor(agent, 'guard', 'one.txt')), Error, 'late guard setup')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary after guard disposal')
    assertOrdinary(ctx, ordinary.agent, 'ordinary after guard disposal')
    assert.deepEqual(builtinKeys(ctx), hostBuiltins, 'disposed guard leaked a provider builtin')

    guard = await registerGuard(ctx)
    await refuses(ctx, g1.agent, 'one.txt', fx.alphaOne, 'stale guard agent stays revoked')
    assert.equal(guard.owns(g1.agent), false, 'remount must not revive stale guard lease')
    const g3 = await createManaged(ctx, guard, 'guard', alpha, 'one.txt')
    const guardRemountServices = assertManaged(ctx, guard, g3.agent, 'guard remounted')
    assert.notEqual(guardRemountServices.fs, guardServices.fs, 'guard remount must replace fs service')
    assert.notEqual(guardRemountServices.binding, guardServices.binding, 'guard remount must replace binding service')
    await reads(ctx, g3.agent, 'one.txt', fx.alphaOne, 'guard remount works')
    await Promise.all([g1.dispose(), g2.dispose()])
    assert.equal(guard.owns(g3.agent), true, 'fresh guard lease survives delayed old callback')
    await reads(ctx, g3.agent, 'one.txt', fx.alphaOne, 'fresh guard lease read after delayed old callback')
    await guard.dispose()
    await refuses(ctx, g3.agent, 'one.txt', fx.alphaOne, 'guard remount revoked')
    await g3.dispose()

    let team = await registerTeam(ctx)
    assert.equal(team.id, 'dsh-team-v040')
    await assert.rejects(registerTeam(ctx), Error, 'duplicate team registration')
    const [t1, t2] = await pair(ctx, team, 'team', fx)
    assertOrdinary(ctx, ordinary.agent, 'ordinary with team active')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary after team')
    await team.dispose()
    await refuses(ctx, t1.agent, 'one.txt', fx.alphaOne, 'team revoked')
    await refuses(ctx, t2.agent, 'two.txt', fx.betaTwo, 'team revoked independently')
    await assert.rejects(team.setup(t1.agent.ctx, t1.agent, agent => bindingFor(agent, 'team', 'one.txt')), Error, 'late team setup')
    team = await registerTeam(ctx)
    await refuses(ctx, t1.agent, 'one.txt', fx.alphaOne, 'stale team agent stays revoked')
    assert.equal(team.owns(t1.agent), false, 'remount must not revive stale team lease')
    const t3 = await createManaged(ctx, team, 'team', beta, 'two.txt')
    assertManaged(ctx, team, t3.agent, 'team remounted')
    await reads(ctx, t3.agent, 'two.txt', fx.betaTwo, 'team remount works')
    await t1.dispose()
    assert.equal(team.owns(t3.agent), true, 'fresh team lease survives delayed old callback')
    await reads(ctx, t3.agent, 'two.txt', fx.betaTwo, 'fresh team lease read after delayed old callback')
    await team.dispose()
    await refuses(ctx, t3.agent, 'two.txt', fx.betaTwo, 'team remount revoked')
    await Promise.all([t2.dispose(), t3.dispose()])

    await together(ctx, registerGuard, 'guard', registerTeam, 'team', fx, ordinary)
    await together(ctx, registerTeam, 'team', registerGuard, 'guard', fx, ordinary)
    assertOrdinary(ctx, ordinary.agent, 'ordinary after all products')
    await reads(ctx, ordinary.agent, 'plain.txt', fx.plain, 'ordinary final')
    assert.deepEqual(builtinKeys(ctx), hostBuiltins, 'disposed product entries leaked provider builtins')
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
