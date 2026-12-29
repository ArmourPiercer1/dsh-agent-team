/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.6","variant":"legacy-upgrade","evidence":["test:pass"],"tests":[
  ["v040-a7-legacy-upgrade","Known v0.3.6 Team data coexists read-only with the new Team domain while archived sessions stay readable but blocked","A real host opens a home with a real-shaped old team_domain.json and the new Team domain together; old bytes stay untouched; archived leader and member histories stay readable while new steps, model calls and tool execution are rejected; ordinary and new Team sessions keep working; compatibility and archived RPCs report ordinary, legacy, new and conflict results; a conflict binding refuses takeover; and a restart preserves the new Team and the archive guard"],
  ["v040-a7-legacy-malformed","Unknown, incomplete or symbolic-link old Team markers still fail closed before any Team runtime is installed","The real host refuses malformed, team-state and symbolic-link old markers with TEAM_STORAGE_FAILED caused by LegacyTeamDataError and leaves their bytes unchanged"],
  ["v040-a7-legacy-blueprint","Independent v3-v7 blueprint sources still decode for new Teams while v1 and v2 keep their explicit refusal","Every independent v3-v7 blueprint fixture still decodes with its version and source, while v1 and v2 refuse with BlueprintError SCHEMA_VERSION_MISMATCH at schemaVersion"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace, callTool, createAgent } from '../ordinary/host.mjs'
import { mount as boot, source } from './team-kit.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import { startTeam } from '../../../packages/runtime/src/composition/team.ts'
import { LegacyTeamDataError } from '../../../packages/storage/src/index.ts'
import { decodeBlueprint } from '@dsh-agent-team/domain'

const ENV_KEYS = ['HOME', 'DSH_HOME', 'TMPDIR', 'DSH_AGENTS_HOME']
const ROUTE = Object.freeze({ provider: 'loopback', model: 'none' })
const CONFLICT_REASON = '此会话同时存在旧版 Team 记录与新版 Team 绑定，无法确认归属；新版 Team 不会接管该会话。'
const { LlmAdapter, createUserMessage } = load('@deepseek-ai/dsh-llm')

class CountingAdapter {
  constructor(tag) {
    this.tag = tag
    this.calls = []
    const owner = this
    this.adapter = new class extends LlmAdapter {
      async *stream({ provider, model, sessionId }) {
        const count = owner.calls.push({ provider, model, sessionId })
        const text = `reply-${owner.tag}-${count}`
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text }
        yield { type: 'block-end', index: 0, block: { type: 'text', text } }
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: text.length } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }()
  }
}

function historyText(events, type) {
  return events.filter(event => event.type === type).map(event =>
    event.data.message?.content?.[0]?.text ?? event.data.content?.[0]?.text)
}

async function sendTurn(agent, text) {
  agent.followup(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }))
  let timer
  try {
    await Promise.race([
      agent.whenIdle(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('turn timeout: ' + text)), 5000) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function withEnv(home, run) {
  const previous = Object.fromEntries(ENV_KEYS.map(key => [key, process.env[key]]))
  Object.assign(process.env, {
    HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents'),
  })
  try {
    return await run()
  } finally {
    for (const key of ENV_KEYS) {
      if (previous[key] === undefined) delete process.env[key]
      else process.env[key] = previous[key]
    }
  }
}

async function discard(dirs) {
  for (const dir of dirs) {
    try { await rm(await requireHome(dir), { recursive: true, force: true }) } catch {}
  }
}

function legacyMarker(workspace, root, member) {
  const createdAt = '2026-12-11T10:55:05.677Z'
  return {
    unit: { name: 'team_domain', version: 2 },
    global: null,
    tables: {
      schema_meta: {
        team_sessions: JSON.stringify({ schemaVersion: 2, stampedAt: createdAt, store: 'team_sessions', version: 2 }),
      },
      team_sessions: {
        [root]: JSON.stringify({
          blueprint: { blueprintId: 'team.a7.legacy', contentHash: 'sha256:a7legacy', revision: '1' },
          createdAt,
          defaultWorkspace: workspace,
          generation: 2,
          rootSessionId: root,
          schemaVersion: 1,
        }),
      },
      member_instances: {
        [`{"instanceId":"inst-a7","rootSessionId":"${root}"}`]: JSON.stringify({
          activityVersion: 1,
          childSessionId: member,
          createdAt: '2026-12-11T10:56:56.150Z',
          instanceId: 'inst-a7',
          label: 'legacy worker',
          lifecycle: 'SETTLED',
          rootSessionId: root,
          schemaVersion: 1,
          templateId: 'researcher',
        }),
      },
      session_bindings: {
        [root]: JSON.stringify({ kind: 'team-root', schemaVersion: 1, sessionId: root }),
        [member]: JSON.stringify({
          instanceId: 'inst-a7', kind: 'team-member', rootSessionId: root, schemaVersion: 1, sessionId: member,
        }),
      },
      ledger: { '1': '{"schemaVersion":2,"factType":"legacy-fact","payload":{"private":true}}' },
    },
  }
}

test('Known v0.3.6 Team data coexists read-only with the new Team domain while archived sessions stay readable but blocked', async () => {
  const home = await newHome('a7-legacy-host')
  const workspace = await newHome('a7-legacy-work')
  const dirs = [workspace, home]
  let ctx1, ctx2, host2, resumed, memberResumed, ordinarySession, ctx3, host3, resumed3
  try {
    await mkdir(join(workspace, 'src'), { recursive: true })
    const secret = 'legacy secret note ' + randomUUID()
    await writeFile(join(workspace, 'src/notes.txt'), secret)

    await withEnv(home, async () => {
      // Host 1: create two real ordinary host sessions with persisted turns.
      ctx1 = new (load('@deepseek-ai/cordis').Context)()
      await installHost(ctx1, home, 'http://127.0.0.1:1', { delegates: [] })
      await addWorkspace(ctx1, workspace)
      const adapter1 = new CountingAdapter('h1')
      ctx1.llm.registerAdapter(['loopback'], adapter1.adapter)
      const rootSession = await createAgent(ctx1, workspace, 'standard')
      const memberSession = await createAgent(ctx1, workspace, 'standard')
      const legacyRoot = rootSession.agent.session.id
      const legacyMember = memberSession.agent.session.id
      await sendTurn(rootSession.agent, 'legacy root prompt')
      await sendTurn(memberSession.agent, 'legacy member prompt')
      assert.deepEqual(adapter1.calls.map(call => call.sessionId).sort(), [legacyRoot, legacyMember].sort())
      await rootSession.dispose()
      await memberSession.dispose()
      await ctx1.fiber.dispose()
      ctx1 = undefined

      // Same DSH_HOME: a known v0.3.6 single-file Team domain.
      await mkdir(join(home, 'storages'), { recursive: true, mode: 0o700 })
      await chmod(join(home, 'storages'), 0o700)
      const markerPath = join(home, 'storages/team_domain.json')
      await writeFile(markerPath, `${JSON.stringify(legacyMarker(workspace, legacyRoot, legacyMember), null, 2)}\n`, { mode: 0o600 })
      await chmod(markerPath, 0o600)
      const markerBefore = await lstat(markerPath, { bigint: true })
      const markerBytes = await readFile(markerPath)
      const storagesBefore = await readdir(join(home, 'storages'))
      assert.deepEqual(storagesBefore, ['team_domain.json'])

      // Host 2: start the real Team runtime over the same home.
      host2 = await boot(home, workspace, { selected: () => 'one', models: () => ['one'] })
      ctx2 = host2.ctx
      const { space, controller } = host2
      assert.equal(controller.state, 'ready')
      assert.deepEqual(await readdir(join(home, 'storages')), storagesBefore)
      const restoredRoot = ctx2.workspaceRegistry.list().find(root => root.path === workspace)
      assert.ok(restoredRoot)
      assert.ok([...restoredRoot.sessionIds].includes(legacyRoot))
      assert.ok([...restoredRoot.sessionIds].includes(legacyMember))
      const adapter2 = new CountingAdapter('h2')
      ctx2.llm.registerAdapter(['loopback'], adapter2.adapter)
      let sideEffect = 0
      const { defineTool } = load('@deepseek-ai/dsh-tools')
      ctx2.tools.register(defineTool({
        name: 'a7_side_effect',
        description: 'R7.6 side-effect probe',
        parameters: {},
        output: { schema: { type: 'string' }, render: (_, output) => [{ type: 'text', text: output }] },
        async execute() { sideEffect += 1; return 'executed' },
      }))
      const resume = id => ctx2.agents.resume({
        resumeSessionId: id,
        agentOptions: ROUTE,
        async setup(scope) { await ctx2.agentPresets.mount(scope, 'standard') },
      })

      // Archived leader: history readable, tools empty, steps and tools blocked.
      resumed = await resume(legacyRoot)
      assert.equal(ctx2.agents.get(legacyRoot), resumed.agent)
      assert.ok(historyText(resumed.agent.session.snapshotEvents(), 'user/message').includes('legacy root prompt'))
      assert.deepEqual(historyText(resumed.agent.session.snapshotEvents(), 'assistant/message'), ['reply-h1-1'])
      assert.deepEqual(ctx2.tools.getAll(resumed.agent).map(tool => tool.name), [])
      const beforeEvents = resumed.agent.session.snapshotEvents().length
      await sendTurn(resumed.agent, 'blocked legacy root follow-up')
      const delta = resumed.agent.session.snapshotEvents().slice(beforeEvents)
      assert.equal(adapter2.calls.length, 0)
      assert.equal(delta.some(event => event.type === 'user/message'), false)
      assert.equal(delta.some(event => event.type === 'assistant/message'), false)
      assert.ok(delta.some(event => event.type === 'turn/end' && event.data.reason.kind === 'blocked'))
      const rootRead = await callTool(ctx2, resumed.agent, 'read', { file_path: 'src/notes.txt' })
      assert.equal(rootRead.isError, true)
      assert.match(rootRead.error.message, /旧版 Team 会话已归档/)
      assert.equal(JSON.stringify(rootRead).includes(secret), false)
      const rootProbe = await callTool(ctx2, resumed.agent, 'a7_side_effect', {})
      assert.equal(rootProbe.isError, true)
      assert.match(rootProbe.error.message, /旧版 Team 会话已归档/)
      assert.equal(sideEffect, 0)

      // Archived member: also readable and blocked.
      memberResumed = await resume(legacyMember)
      assert.ok(historyText(memberResumed.agent.session.snapshotEvents(), 'user/message').includes('legacy member prompt'))
      assert.ok(historyText(memberResumed.agent.session.snapshotEvents(), 'assistant/message').includes('reply-h1-2'))
      assert.deepEqual(ctx2.tools.getAll(memberResumed.agent).map(tool => tool.name), [])
      const memberBefore = memberResumed.agent.session.snapshotEvents().length
      await sendTurn(memberResumed.agent, 'blocked legacy member follow-up')
      const memberDelta = memberResumed.agent.session.snapshotEvents().slice(memberBefore)
      assert.equal(adapter2.calls.length, 0)
      assert.equal(memberDelta.some(event => event.type === 'user/message'), false)
      assert.equal(memberDelta.some(event => event.type === 'assistant/message'), false)
      assert.ok(memberDelta.some(event => event.type === 'turn/end' && event.data.reason.kind === 'blocked'))
      const memberProbe = await callTool(ctx2, memberResumed.agent, 'a7_side_effect', {})
      assert.equal(memberProbe.isError, true)
      assert.match(memberProbe.error.message, /旧版 Team 会话已归档/)
      assert.equal(sideEffect, 0)

      // Ordinary host session remains unaffected.
      ordinarySession = await createAgent(ctx2, workspace, 'standard')
      const ordinaryId = ordinarySession.agent.session.id
      const ordinaryTools = ctx2.tools.getAll(ordinarySession.agent).map(tool => tool.name)
      assert.ok(ordinaryTools.includes('read'))
      assert.ok(ordinaryTools.includes('a7_side_effect'))
      await sendTurn(ordinarySession.agent, 'ordinary prompt')
      assert.equal(adapter2.calls.filter(call => call.sessionId === ordinaryId).length, 1)
      assert.ok(historyText(ordinarySession.agent.session.snapshotEvents(), 'user/message').includes('ordinary prompt'))
      const ordinaryRead = await callTool(ctx2, ordinarySession.agent, 'read', { file_path: 'src/notes.txt' })
      assert.equal(ordinaryRead.isError, false)
      assert.equal(JSON.stringify(ordinaryRead).includes(secret), true)
      const ordinaryProbe = await callTool(ctx2, ordinarySession.agent, 'a7_side_effect', {})
      assert.equal(ordinaryProbe.isError, false)
      assert.equal(sideEffect, 1)

      // RPC compatibility / archived for every outcome before a new Team exists.
      const rpc = teamCommands(space)
      const call = (action, data) => rpc({ action, data }, () => true)
      assert.deepEqual(await call('compatibility', { sessionId: ordinaryId }), { kind: 'ordinary' })
      assert.deepEqual(await call('compatibility', { sessionId: legacyRoot }), {
        kind: 'legacy', role: 'leader', rootSessionId: legacyRoot,
      })
      assert.deepEqual(await call('compatibility', { sessionId: legacyMember }), {
        kind: 'legacy', role: 'member', rootSessionId: legacyRoot,
      })
      assert.deepEqual((await call('archived', { workspace })).map(team => ({ ...team })), [{
        rootSessionId: legacyRoot,
        name: 'team.a7.legacy',
        workspace,
        createdAt: '2026-12-11T10:55:05.677Z',
        blueprintId: 'team.a7.legacy',
        memberCount: 1,
      }])
      assert.deepEqual(await call('archived', { workspace: '/other' }), [])
      await assert.rejects(call('compatibility', {}))
      await assert.rejects(call('archived', {}))

      // New Team creation and open remain normal.
      const blueprint = await source()
      const plan = await space.preview(blueprint.source, workspace)
      const created = await space.create({
        workspace, name: 'A7 new team', source: blueprint.source, digest: plan.digest,
      }, () => true)
      const newTeam = created.record.entry.team
      const newLeader = created.record.entry.leaderSessionId
      assert.equal(created.agent.session.id, newLeader)
      assert.deepEqual(await call('compatibility', { sessionId: newLeader }), {
        kind: 'new', team: newTeam, workspace,
      })
      assert.ok(ctx2.tools.getAll(created.agent).some(tool => tool.name === 'team_status'))

      // A new-domain binding for an archived session is reported as a conflict.
      const store = await controller.runtime.workspaceStore(workspace, false)
      assert.ok(store)
      store.db.prepare(
        'INSERT INTO bindings (session_id, instance_id, role, team, member) VALUES (?, ?, ?, ?, ?)',
      ).run(legacyMember, store.instanceId, 'member', newTeam, 'conflict-member')
      assert.deepEqual(await call('compatibility', { sessionId: legacyMember }), {
        kind: 'conflict', reason: CONFLICT_REASON,
      })
      assert.throws(
        () => controller.runtime.restore(legacyMember, store.instanceId),
        error => error?.code === 'TEAM_LEGACY_CONFLICT',
      )
      assert.throws(
        () => controller.runtime.startTask(legacyRoot, 'new-team'),
        error => error?.code === 'TEAM_LEGACY_CONFLICT',
      )
      const conflictCalls = adapter2.calls.length
      await sendTurn(memberResumed.agent, 'blocked after conflict')
      assert.equal(adapter2.calls.length, conflictCalls)
      const conflictProbe = await callTool(ctx2, memberResumed.agent, 'a7_side_effect', {})
      assert.equal(conflictProbe.isError, true)
      assert.equal(sideEffect, 1)

      // The old marker stayed byte-identical and no lock or temp file appeared.
      const markerAfter = await lstat(markerPath, { bigint: true })
      assert.equal(Buffer.compare(await readFile(markerPath), markerBytes), 0)
      assert.equal(markerAfter.ino, markerBefore.ino)
      assert.equal(markerAfter.mode, markerBefore.mode)
      assert.equal(markerAfter.uid, markerBefore.uid)
      assert.equal(markerAfter.size, markerBefore.size)
      assert.equal(markerAfter.mtimeNs, markerBefore.mtimeNs)
      assert.deepEqual(await readdir(join(home, 'storages')), storagesBefore)

      await resumed.dispose()
      resumed = undefined
      await memberResumed.dispose()
      memberResumed = undefined
      await ordinarySession.dispose()
      ordinarySession = undefined
      await host2.stop()
      ctx2 = undefined
      host2 = undefined

      // Restart the same installed world: new Team persists, archive guard persists.
      host3 = await boot(home, workspace, { selected: () => 'one', models: () => ['one'] })
      ctx3 = host3.ctx
      const rpc3 = teamCommands(host3.space)
      const call3 = (action, data) => rpc3({ action, data }, () => true)
      const list = await host3.space.list(workspace, () => true)
      assert.ok(list.items.some(item => item.team === newTeam))
      assert.deepEqual(await call3('compatibility', { sessionId: newLeader }), {
        kind: 'new', team: newTeam, workspace,
      })
      assert.deepEqual(await call3('compatibility', { sessionId: legacyRoot }), {
        kind: 'legacy', role: 'leader', rootSessionId: legacyRoot,
      })
      assert.deepEqual(await call3('compatibility', { sessionId: legacyMember }), {
        kind: 'conflict', reason: CONFLICT_REASON,
      })
      const reopened = await host3.space.open({ team: newTeam, workspace }, () => true)
      assert.equal(reopened.agent.session.id, newLeader)
      const adapter3 = new CountingAdapter('h3')
      ctx3.llm.registerAdapter(['loopback'], adapter3.adapter)
      resumed3 = await ctx3.agents.resume({
        resumeSessionId: legacyRoot,
        agentOptions: ROUTE,
        async setup(scope) { await ctx3.agentPresets.mount(scope, 'standard') },
      })
      assert.ok(historyText(resumed3.agent.session.snapshotEvents(), 'user/message').includes('legacy root prompt'))
      assert.deepEqual(ctx3.tools.getAll(resumed3.agent).map(tool => tool.name), [])
      const restartBefore = resumed3.agent.session.snapshotEvents().length
      await sendTurn(resumed3.agent, 'blocked after restart')
      assert.equal(adapter3.calls.length, 0)
      assert.ok(resumed3.agent.session.snapshotEvents().slice(restartBefore)
        .some(event => event.type === 'turn/end' && event.data.reason.kind === 'blocked'))
      const restartRead = await callTool(ctx3, resumed3.agent, 'read', { file_path: 'src/notes.txt' })
      assert.equal(restartRead.isError, true)
      assert.equal(JSON.stringify(restartRead).includes(secret), false)
      assert.equal(Buffer.compare(await readFile(markerPath), markerBytes), 0)
      await resumed3.dispose()
      resumed3 = undefined
      await host3.stop()
      ctx3 = undefined
      host3 = undefined
    })
  } finally {
    try { await resumed?.dispose() } catch {}
    try { await memberResumed?.dispose() } catch {}
    try { await ordinarySession?.dispose() } catch {}
    try { await resumed3?.dispose() } catch {}
    try { await host2?.stop() } catch {}
    try { await host3?.stop() } catch {}
    try { await ctx1?.fiber.dispose() } catch {}
    await discard(dirs)
  }
})

test('Unknown, incomplete or symbolic-link old Team markers still fail closed before any Team runtime is installed', async () => {
  const outside = await newHome('a7-legacy-outside')
  const dirs = [outside]
  let outsideFile
  try {
    outsideFile = join(outside, 'old-team-domain.json')
    await writeFile(outsideFile, `${JSON.stringify(legacyMarker('/tmp/old', 'old-root', 'old-member'))}\n`, { mode: 0o600 })
    const kinds = ['unknown-json', 'team-state', 'symlink']
    for (const kind of kinds) {
      const home = await newHome('a7-legacy-bad')
      const workspace = await newHome('a7-legacy-bad-work')
      dirs.push(workspace, home)
      let ctx
      try {
        await withEnv(home, async () => {
          await mkdir(join(home, 'storages'), { recursive: true, mode: 0o700 })
          await chmod(join(home, 'storages'), 0o700)
          if (kind === 'unknown-json') {
            await writeFile(join(home, 'storages/team_domain.json'), '{"rows":[{"id":"old"}]}\n', { mode: 0o600 })
          } else if (kind === 'team-state') {
            await writeFile(join(home, 'team-state'), '{"approvals":[{"granted":true}]}\n', { mode: 0o600 })
          } else {
            await symlink(outsideFile, join(home, 'storages/team_domain.json'))
          }
          const markerPath = kind === 'team-state' ? join(home, 'team-state') : join(home, 'storages/team_domain.json')
          const beforeInfo = await lstat(markerPath, { bigint: true })
          const beforeBytes = await readFile(markerPath)
          ctx = new (load('@deepseek-ai/cordis').Context)()
          await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
          await addWorkspace(ctx, workspace)
          const controller = startTeam(ctx, { home })
          const snapshot = await controller.ready
          assert.equal(snapshot.state, 'failed', kind)
          assert.equal(snapshot.stage, 'start-storage', kind)
          assert.equal(snapshot.startupError?.code, 'TEAM_STORAGE_FAILED', kind)
          assert.ok(snapshot.startupError?.cause instanceof LegacyTeamDataError, kind)
          assert.throws(() => controller.runtime, error =>
            error?.code === 'TEAM_LIFECYCLE_UNAVAILABLE' || error?.code === 'TEAM_DISPOSED', kind)
          const afterInfo = await lstat(markerPath, { bigint: true })
          assert.equal(Buffer.compare(await readFile(markerPath), beforeBytes), 0, kind)
          assert.equal(afterInfo.mtimeNs, beforeInfo.mtimeNs, kind)
          assert.equal(afterInfo.ino, beforeInfo.ino, kind)
          assert.equal(afterInfo.mode, beforeInfo.mode, kind)
          await ctx.fiber.dispose()
          ctx = undefined
        })
      } finally {
        try { await ctx?.fiber.dispose() } catch {}
      }
    }
  } finally {
    await discard(dirs)
  }
})

test('Independent v3-v7 blueprint sources still decode for new Teams while v1 and v2 keep their explicit refusal', async () => {
  for (const [version, file] of [
    [3, '../domain/blueprints/v3.yaml'],
    [4, '../domain/blueprints/v4.yaml'],
    [5, '../domain/blueprints/v5.yaml'],
    [5, '../domain/blueprints/v5-routing.yaml'],
    [6, '../domain/blueprints/v6.yaml'],
    [6, '../domain/blueprints/v6-landlock.yaml'],
    [6, '../domain/blueprints/v6-bwrap.yaml'],
    [7, '../cases/two-members.v7.yaml'],
  ]) {
    const source = await readFile(new URL(file, import.meta.url), 'utf8')
    const decoded = decodeBlueprint(source)
    assert.equal(decoded.version, version, file)
    assert.equal(decoded.source, source, file)
    assert.match(decoded.contentHash, /^sha256:[0-9a-f]{64}$/, file)
  }
  for (const version of [1, 2]) {
    const source = await readFile(new URL(`../domain/blueprints/v${version}.yaml`, import.meta.url), 'utf8')
    assert.throws(() => decodeBlueprint(source), error => {
      assert.equal(error.name, 'BlueprintError')
      assert.equal(error.code, 'SCHEMA_VERSION_MISMATCH')
      assert.equal(error.path, 'schemaVersion')
      assert.match(error.message, /supported blueprint schema versions are 3 through 7/)
      return true
    }, `v${version}`)
  }
})
