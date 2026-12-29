/* v040-scenarios
[{"group":"bootstrap","product":"team","host":"rc31","backend":"none","owner":"I","variant":"rc31-db","evidence":["test:pass"],"tests":[["V040-BOOTSTRAP-01","v040 rc31 storage bootstraps fresh data and resumes only verified live bindings","Creates an empty rc31 store, refuses overlapping and concurrent startup without writes, persists and reopens a real host session through a second Context, rejects absent, mismatched and unbound bindings, keeps every unsafe fixture byte-identical, and detects a sacrificial legacy mutation."]]}]
*/
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { readFile, writeFile, chmod, lstat, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { startStorage } from '../../../packages/runtime/src/composition/start-storage.ts'
import { createDomainCase, treeDigest } from '../fixtures/domains.mjs'
import { newHome } from '../support/home.mjs'

// Fixture bytes are shared with R0.1. Exercise content checks even under a permissive umask.
async function domainFixture(home, kind) {
  await createDomainCase(home, kind)
  if (!['empty', 'partial-marker', 'partial-db', 'unknown', 'mixed', 'interrupted'].includes(kind)) return
  const dir = join(home, 'dsh-team-v040')
  assert.ok((await lstat(dir)).isDirectory())
  await chmod(dir, 0o700)
  for (const entry of await readdir(dir, {withFileTypes: true})) {
    if (entry.isFile()) await chmod(join(dir, entry.name), 0o600)
  }
}

// Hold both processes at the same barrier. The winner keeps its lock until
// both processes have reported, so success cannot be sequential.
async function raceInitializers(workspace) {
  const home = await newHome('bootstrap-race')
  await domainFixture(home, 'empty')
  const source = `
    import { startStorage } from './packages/runtime/src/composition/start-storage.ts'
    const home = process.env.DSH_HOME, workspace = process.argv[2]
    const services = {resolveDshHome: () => home, configuredHome: home, workspace, hostSession() {}}
    let opened
    process.once('message', () => {
      try {
        opened = startStorage(services, {mode: 'initialize'})
        process.send({instanceId: opened.store.instanceId})
      } catch (error) {
        process.send({error: error.message})
      }
    })
    process.once('disconnect', () => opened?.store.close())
    process.send('ready')
  `
  const controller = AbortSignal.timeout(15_000)
  const runners = [0, 1].map(() => {
    const proc = spawn(process.execPath, ['--input-type=module', '-', workspace], {
      env: {DSH_HOME: home}, stdio: ['pipe', 'ignore', 'inherit', 'ipc'], signal: controller,
    })
    const exited = once(proc, 'exit')
    const ready = once(proc, 'message', {signal: controller})
    proc.stdin.end(source)
    return {proc, ready, exited}
  })
  let winner
  try {
    for (const runner of runners) assert.equal((await runner.ready)[0], 'ready')
    const results = await Promise.all(runners.map(async ({proc}) => {
      const reply = once(proc, 'message', {signal: controller})
      proc.send('start')
      return (await reply)[0]
    }))
    assert.equal(results.filter(result => result.error === 'home is already locked').length, 1, JSON.stringify(results))
    winner = results.find(result => result.instanceId)?.instanceId
    assert.ok(winner)
  } finally {
    for (const {proc} of runners) if (proc.connected) proc.disconnect()
    for (const {exited} of runners) assert.deepEqual(await exited, [0, null])
  }
  const check = startStorage({resolveDshHome: () => home, configuredHome: home, workspace, hostSession() {}}, {mode: 'new-team'})
  try { assert.equal(check.store.instanceId, winner) } finally { check.store.close() }
}

// An unchanged digest alone does not show whether the probe observed a real commit.
async function storageState(home) {
  const digest = await treeDigest(home)
  const dir = join(home, 'dsh-team-v040')
  const names = await readdir(home, {withFileTypes: true})
  if (!names.find(item => item.name === 'dsh-team-v040')?.isDirectory()) return {digest}
  const entries = await readdir(dir, {withFileTypes: true})
  if (!entries.find(item => item.name === 'team.sqlite')?.isFile()) return {digest}
  const bytes = await readFile(join(dir,'team.sqlite'))
  const header = bytes.length >= 100 && bytes.subarray(0, 16).toString('latin1') === 'SQLite format 3\0'
  return {digest, created: true, changes: header ? bytes.readUInt32BE(24) : null}
}

test('v040 rc31 storage bootstraps fresh data and resumes only verified live bindings', async () => {
  const home = await newHome('bootstrap-home')
  const workspace = await newHome('bootstrap-workspace')
  const savedHost = process.env.TEAM_TEST_HOST
  const savedDshHome = process.env.DSH_HOME
  const handles = []
  const trace = []
  let first
  let second

  try {
    process.env.TEAM_TEST_HOST = 'rc31'
    process.env.DSH_HOME = home
    await raceInitializers(workspace)
    await domainFixture(home, 'empty')
    await import('../../next-host/host-loader.mjs')
    await import('../../next-host/host-version-guard.mjs')

    const { resolveDshHome } = await import('@deepseek-ai/dsh-home-paths')
    const calls = []
    const { LlmAdapter, createUserMessage } = await import('@deepseek-ai/dsh-llm')
    class LocalOnly extends LlmAdapter {
      async *stream({ model, sessionId }) {
        calls.push({model, sessionId})
        yield {type: 'block-start', index: 0, blockType: 'text'}
        yield {type: 'text-delta', index: 0, text: 'ready'}
        yield {type: 'block-end', index: 0, block: {type: 'text', text: 'ready'}}
        yield {type: 'usage', usage: {inputTokens: 1, outputTokens: 1}}
        yield {type: 'finish', reason: {kind: 'stop'}}
      }
    }
    const { Context } = await import('@deepseek-ai/cordis')
    const persistence = await import('@deepseek-ai/dsh-session-persistence-jsonl')
    const { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } =
      await import('@deepseek-ai/dsh-agent-loop-testkit')

    assert.equal(resolveDshHome(), home)
    const storageDigest = () => treeDigest(join(home, 'dsh-team-v040'))

    async function mountHost() {
      const ctx = new Context()
      await mountAgentLoopTestDependencies(ctx, { systemPrompt: { includeRuntimeContext: false } })
      await ctx.plugin(persistence, { root: join(home, 'sessions') })
      await mountAgentLoopTestHarness(ctx)
      ctx.llm.registerAdapter(['primary'], new LocalOnly())
      return ctx
    }

    function observedServices(expectedHome, ctx, targetWorkspace = workspace) {
      return {
        resolveDshHome: () => {
          const resolved = resolveDshHome()
          trace.push(resolved === expectedHome ? 'resolve-home:ok' : 'resolve-home:mismatch')
          return resolved
        },
        configuredHome: expectedHome,
        workspace: targetWorkspace,
        hostSession: id => {
          const found = ctx.agents.get(id)
          trace.push(found?.id === id ? 'host-session:present' : 'host-session:missing')
          return found
        },
      }
    }

    function observedStart(ctx, expectedHome, request, targetWorkspace = workspace) {
      trace.length = 0
      const opened = startStorage(observedServices(expectedHome, ctx, targetWorkspace), request)
      trace.push('returned')
      return opened
    }

    first = await mountHost()
    const leaderId = 'v040-leader'
    const unboundId = 'v040-unbound'
    const agentOptions = { provider: 'primary', model: 'leader' }
    const { agent: original } = await first.agents.create({ sessionId: leaderId, agentOptions })
    assert.equal(first.agents.get(leaderId), original)
    await first.sessions.flush(original.session)

    let fresh
    await first.plugin({
      name: 'v040-independent-store',
      apply() {
        fresh = observedStart(first, home, { mode: 'initialize' })
      },
    })
    assert.deepEqual(trace, ['resolve-home:ok', 'returned'])
    assert.ok(fresh)
    handles.push(fresh.store)
    assert.equal(fresh.binding, null)
    const instanceId = fresh.store.instanceId
    const initial = await storageState(home)
    assert.equal(initial.created, true)
    assert.equal(calls.length, 0)
    const afterInitialize = await storageDigest()

    assert.throws(() => observedStart(first, home, { mode: 'initialize' }), /already locked/)
    assert.deepEqual(trace, ['resolve-home:ok'])
    assert.equal(await storageDigest(), afterInitialize)

    fresh.store.close()
    fresh.store.close()
    assert.throws(() => fresh.store.db.prepare('SELECT 1'))

    const seeded = observedStart(first, home, { mode: 'new-team' })
    assert.deepEqual(trace, ['resolve-home:ok', 'returned'])
    assert.equal(seeded.binding, null)
    handles.push(seeded.store)
    const inserted = seeded.store.db
      .prepare('INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, ?, ?, ?)')
      .run(leaderId, instanceId, 'leader', 'team', 'lead')
    assert.equal(inserted.changes, 1)
    seeded.store.close()
    assert.ok((await storageState(home)).changes > initial.changes)

    const beforeOverlap = await storageDigest()
    assert.throws(() => observedStart(first, home, { mode: 'new-team' }, home), /workspace overlaps home/)
    assert.deepEqual(trace, ['resolve-home:ok'])
    assert.equal(await storageDigest(), beforeOverlap)

    await first.fiber.dispose()
    first = undefined
    second = await mountHost()
    assert.equal(second.agents.get(leaderId), undefined)
    const { agent: restored } = await second.agents.resume({
      resumeSessionId: leaderId,
      agentOptions,
    })
    assert.notEqual(restored, original)
    assert.equal(second.agents.get(leaderId), restored)

    const resumed = observedStart(second, home, { mode: 'resume', sessionId: leaderId, instanceId })
    assert.deepEqual(trace, ['resolve-home:ok', 'host-session:present', 'returned'])
    assert.deepEqual(resumed.binding, {
      sessionId: leaderId,
      instanceId,
      role: 'leader',
      team: 'team',
      member: 'lead',
    })
    handles.push(resumed.store)
    resumed.store.close()

    assert.deepEqual(calls, [])
    restored.followup(createUserMessage({content: [{type: 'text', text: 'verify resume'}], source: {kind: 'user'}}))
    await restored.whenIdle()
    await second.sessions.flush(restored.session)
    assert.deepEqual(calls, [{model: 'leader', sessionId: leaderId}])
    const { agent: unbound } = await second.agents.create({ sessionId: unboundId, agentOptions })
    assert.equal(second.agents.get(unboundId), unbound)
    await second.sessions.flush(unbound.session)
    const events = [restored, unbound].map(agent => agent.session.snapshotEvents().length)
    const beforeHome = await storageState(home)
    const beforeWorkspace = await treeDigest(workspace)
    const wrongInstanceId = (instanceId.charAt(0) === '0' ? '1' : '0') + instanceId.slice(1)
    assert.notEqual(wrongInstanceId, instanceId)

    let before = await storageDigest()
    assert.throws(() => observedStart(second, home, {
      mode: 'resume', sessionId: 'v040-absent-leader', instanceId,
    }), /host session is not current/)
    assert.deepEqual(trace, ['resolve-home:ok', 'host-session:missing'])
    assert.equal(await storageDigest(), before)

    before = await storageDigest()
    assert.throws(() => observedStart(second, home, {
      mode: 'resume', sessionId: leaderId, instanceId: wrongInstanceId,
    }), /instance identity mismatch/)
    assert.deepEqual(trace, ['resolve-home:ok', 'host-session:present'])
    assert.equal(await storageDigest(), before)

    before = await storageDigest()
    assert.throws(() => observedStart(second, home, {
      mode: 'resume', sessionId: unboundId, instanceId,
    }), /verified session binding not found/)
    assert.deepEqual(trace, ['resolve-home:ok', 'host-session:present'])
    assert.equal(await storageDigest(), before)

    const invalidKinds = [
      'legacy-directory', 'legacy-file', 'legacy-state', 'mixed', 'unknown',
      'partial-marker', 'partial-db', 'symlink', 'interrupted',
    ]
    for (const kind of invalidKinds) {
      const fixture = await newHome('bad-' + kind)
      await domainFixture(fixture, kind)
      const fixtureBefore = await storageState(fixture)
      const previousHome = process.env.DSH_HOME
      process.env.DSH_HOME = fixture
      try {
        assert.equal(resolveDshHome(), fixture)
        assert.throws(() => observedStart(second, fixture, {
          mode: 'resume', sessionId: leaderId, instanceId,
        }))
        assert.deepEqual(trace, ['resolve-home:ok', 'host-session:present'])
        assert.deepEqual(await storageState(fixture), fixtureBefore)
        assert.throws(() => observedStart(second, fixture, {mode: 'initialize'}))
        assert.deepEqual(trace, ['resolve-home:ok'])
        assert.deepEqual(await storageState(fixture), fixtureBefore)
      } finally {
        process.env.DSH_HOME = previousHome
      }
    }

    const sacrificial = await newHome('mutation-sacrificial')
    await createDomainCase(sacrificial, 'legacy-directory')
    const sacrificialBefore = await treeDigest(sacrificial)
    const previousHome = process.env.DSH_HOME
    process.env.DSH_HOME = sacrificial
    try {
      assert.equal(resolveDshHome(), sacrificial)
      assert.throws(() => observedStart(second, sacrificial, {
        mode: 'resume', sessionId: leaderId, instanceId,
      }))
      assert.deepEqual(trace, ['resolve-home:ok', 'host-session:present'])
      assert.equal(await treeDigest(sacrificial), sacrificialBefore)
    } finally {
      process.env.DSH_HOME = previousHome
    }
    await writeFile(join(sacrificial, 'team-state'), '{"rows":[{"id":"legacy","data":"inert"}]}\n', { flag: 'wx' })
    const mutated = await treeDigest(sacrificial)
    assert.notEqual(mutated, sacrificialBefore)
    process.env.DSH_HOME = sacrificial
    try {
      assert.throws(() => observedStart(second, sacrificial, {mode: 'initialize'}))
      assert.equal(await treeDigest(sacrificial), mutated)
    } finally { process.env.DSH_HOME = previousHome }

    await Promise.all([restored.whenIdle(), unbound.whenIdle()])
    assert.equal(second.agents.get(leaderId), restored)
    assert.equal(second.agents.get(unboundId), unbound)
    assert.equal(second.agents.get('v040-absent-leader'), undefined)
    assert.deepEqual([restored, unbound].map(agent => agent.session.snapshotEvents().length), events)
    assert.deepEqual(calls, [{model: 'leader', sessionId: leaderId}])
    assert.deepEqual(await storageState(home), beforeHome)
    assert.equal(await treeDigest(workspace), beforeWorkspace)
  } finally {
    for (const handle of handles.reverse()) {
      try { handle.close() } catch {}
    }
    try {
      await second?.fiber.dispose()
    } finally {
      try {
        await first?.fiber.dispose()
      } finally {
        if (savedHost === undefined) delete process.env.TEAM_TEST_HOST
        else process.env.TEAM_TEST_HOST = savedHost
        if (savedDshHome === undefined) delete process.env.DSH_HOME
        else process.env.DSH_HOME = savedDshHome
      }
    }
  }
})
