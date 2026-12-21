/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.4首","variant":"retired-reads","evidence":["test:pass"],"tests":[
  ["v040-retired-reads-1","A revoked managed read stops before further filesystem delegation while a replacement session reads normally","Pause real filesystem resolution, revoke the old registration, activate another session and count subsequent filesystem delegations"],
  ["v040-retired-reads-2","resident bash preserves visible output on truncation and exit while its peer survives","Real managed bash clips a long stream, returns both final user markers and code 7 without wrapper data, and retires only the correct session"],
  ["v040-retired-reads-3","Native questions require an available service, a Team Leader and an explicit grant","Without the public question service the preset still starts. Verify native visibility for both roles on real rc31 sessions with and without permission."],
  ["v040-retired-reads-4","A delayed shell status poll preserves the exit code until retirement","Poll the published terminal after the send went idle and the bridge exited. Retire it and confirm neither another send nor an old exit is exposed."],
  ["v040-retired-reads-5","A terminal publication cannot act on a replacement without a fresh bash dispatch","Replace the native generation then reuse the ID after closing the old handle. Neither stale invocation nor delayed cleanup reaches the replacement."],
  ["v040-retired-reads-6","Cancelled search requests and waits remain distinct from invalid signals","For glob and grep a cancelled launch starts no work, a cancelled wait resolves false, an ordinary wait still completes and invalid signals remain invalid."]
]}]
*/
import test from 'node:test'
import { createSearchBridge } from '../../../packages/dsh-adapter/src/services.ts'
import { createResidentBridge, nativeLifetime } from '../../../packages/dsh-adapter/src/dispose.ts'
import { parse } from 'yaml'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withManagement } from './management.mjs'
import { reviewBlueprint } from '../support/review-web.mjs'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import { registerPreset } from '@dsh-agent-team/dsh-adapter'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace, callTool } from '../ordinary/host.mjs'

const readKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })

function bindingFor(agent, file, role = 'leader') {
  const workspace = agent.session.header.cwd
  const context = {
    subject: {
      host: 'rc31', session: agent.session.id, generation: 1, product: 'team',
      teamRoot: join(workspace, '.team'), role, ...(role === 'member' ? { member: 'worker' } : {}),
    },
    workspace,
    revision: 1,
  }
  const compiled = compilePolicy({
    context,
    backend: 'landlock',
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

function traceFiles(ctx) {
  const real = ctx.fs
  const counts = { resolve: 0, processPath: 0, stat: 0 }
  let paused = false
  let reachedResolve
  let releaseResolve
  const entered = new Promise(resolve => { reachedResolve = resolve })
  const released = new Promise(resolve => { releaseResolve = resolve })
  const fs = {
    resolve(path, options) {
      counts.resolve += 1
      const result = Promise.resolve(real.resolve(path, options))
      if (!paused) return result
      paused = false
      return result.then(target => {
        reachedResolve()
        return released.then(() => target)
      })
    },
    processPath(target) {
      counts.processPath += 1
      return real.processPath(target)
    },
    stat(target, signal) {
      counts.stat += 1
      return real.stat(target, signal)
    },
  }
  return {
    fs, counts, entered,
    arm() { paused = true },
    release() { releaseResolve() },
    reset() { counts.resolve = counts.processPath = counts.stat = 0 },
  }
}

test('A revoked managed read stops before further filesystem delegation while a replacement session reads normally', async () => {
  const home = await newHome('adapter-read')
  const workspace = join(home, 'workspace')
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  const agents = []
  let registration, release
  try {
    await mkdir(workspace)
    await writeFile(join(workspace, 'note.txt'), 'adapter read text')
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    const files = traceFiles(ctx)
    release = files.release
    const host = {
      loader: ctx.loader,
      agentPresets: ctx.agentPresets,
      agents: ctx.agents,
      workspaceRegistry: ctx.workspaceRegistry,
      fs: files.fs,
      tools: ctx.tools,
      on: (...args) => ctx.on(...args),
    }
    registration = await registerPreset(host, 'team')

    async function start() {
      const created = await ctx.agents.create({
        sessionId: randomUUID(),
        agentOptions: { provider: 'loopback', model: 'none' },
        meta: { cwd: workspace, agentPreset: registration.id },
        async setup(scope, agent) {
          await registration.setup(scope, agent, current => bindingFor(current, 'note.txt'))
        },
      })
      agents.push(created)
      const root = ctx.workspaceRegistry.list().find(item => item.path === workspace)
      await root.attachSession(created.agent.session.id)
      return created.agent
    }

    const first = await start()
    const normal = await callTool(ctx, first, 'read', { file_path: 'note.txt' })
    assert.ok(!normal.isError, JSON.stringify(normal).slice(0,200))
    assert.match(JSON.stringify(normal), /adapter read text/)
    const normalPathCalls = files.counts.processPath
    assert.ok(normalPathCalls > 0)
    assert.deepEqual(files.counts, { resolve: 1, processPath: normalPathCalls, stat: 1 })

    files.reset()
    files.arm()
    const pending = callTool(ctx, first, 'read', { file_path: 'note.txt' })
    await Promise.race([files.entered, pending.then(() => assert.fail('read skipped host resolve'))])
    assert.deepEqual(files.counts, { resolve: 1, processPath: 0, stat: 0 })

    registration.revoke(first)
    assert.equal(registration.owns(first), false)

    const second = await start()
    const replacement = await callTool(ctx, second, 'read', { file_path: 'note.txt' })
    assert.ok(!replacement.isError)
    assert.match(JSON.stringify(replacement), /adapter read text/)
    assert.deepEqual(files.counts, { resolve: 2, processPath: normalPathCalls, stat: 1 })

    files.release()
    const stale = await pending
    assert.equal(stale.isError, true)
    assert.deepEqual(files.counts, { resolve: 2, processPath: normalPathCalls, stat: 1 })
    assert.equal(registration.owns(second), true)
  } finally {
    release?.()
    try {
      for (const item of agents.reverse()) await item.dispose()
      await registration?.dispose()
    } finally {
      await ctx.fiber.dispose()
      await rm(await requireHome(home), { recursive: true })
    }
  }
})

async function withManagedBash(run) {
  await withManagement(async ({ ctx, rpc, workspace, controller }) => {
    const blueprint = parse((await reviewBlueprint(workspace)).split('---')[1])
    blueprint.quotas.members.maxInstances = 2
    blueprint.quotas.members.maxConcurrent = 2
    for (const access of Object.values(blueprint.toolBindings.find(t => t.name === 'bash').io)) {
      if (access.mode === 'restricted') {
        access.allow = ['@WORKSPACE@/review']
        access.ask = []
      }
    }
    const input = { workspace, source: writeBlueprint(blueprint) }
    const { digest } = await rpc('preview', input)
    const { team } = await rpc('create', { ...input, digest, name: 'Terminal checks' })
    const target = { team, workspace }
    const hire = async template => {
      const { revision } = await rpc('show', target)
      const { member } = await rpc('hire', { ...target, revision, template })
      const { sessionId } = await rpc('open', { ...target, member })
      return ctx.agents.get(sessionId)
    }
    const first = await hire('researcher')
    const second = await hire('operator')
    await run({ ctx, activation: controller.registration, first, second })
  })
}

test('resident bash preserves visible output on truncation and exit while its peer survives', { timeout: 65000 }, async () => {
  await withManagedBash(async ({ ctx, activation, first, second }) => {
    assert.equal(activation.owns(first), true)
    assert.equal(activation.owns(second), true)

    const bulk = await callTool(ctx, first, 'bash', {
      command: `prefix='journey-bulk'
suffix='visible-0123456789abcdefghijklmnopqrstuvwxyz'
chunk="$prefix-$suffix"
i=0
while [ "$i" -lt 2400 ]; do printf '%s\\n' "$chunk"; i=$((i+1)); done`,
    })
    assert.equal(bulk.isError, false)
    assert.match(bulk.value, /response clipped/)
    assert.match(bulk.value, /journey-bulk-visible-0123456789abcdefghijklmnopqrstuvwxyz/)
    assertNoEnvelope(bulk)

    const exited = await callTool(ctx, first, 'bash', {
      command: "printf 'journey-%s\\n' stdout; printf 'journey-%s\\n' stderr >&2; exit 7",
    })
    // rc31 treats a real non-zero shell exit as a successful invocation
    // with an explicit status line. Both streams precede this line.
    assert.match(exited.value, /journey-stdout\njourney-stderr\n[\s\S]*\[shell exited: code 7\]/)
    assertNoEnvelope(exited)
    assert.equal(activation.owns(first), false)
    assert.equal(activation.owns(second), true)
    const peer = await callTool(ctx, second, 'bash', { command: "printf 'journey-%s\\n' peer" })
    assert.equal(peer.isError, false)
    assert.match(peer.value, /journey-peer/)
    assertNoEnvelope(peer)
  })
})

test('A delayed shell status poll preserves the exit code until retirement', async () => {
  const owner = {}
  const session = { async run() { return { kind: 'sent' } }, async close() { return 'stopped' } }
  const terminal = createResidentBridge(session, {}, { ...readKey, name: 'bash' }, () => true)
  const current = {
    terminal,
    running: () => terminal.status().kind === 'running',
    close: () => terminal.close('retired'),
  }
  const machines = nativeLifetime(undefined)
  const published = machines.publish(owner, 'late-exit', () => current, () => current)
  try {
    const send = published.startSend({ text: 'exit 7', submit: true })
    terminal.output('final output\n')
    const idle = await send.done
    assert.equal(idle.waitReason, 'inferred_idle')
    assert.equal(idle.sessionStatus.kind, 'running')
    terminal.exited(7)
    assert.equal(current.running(), false)
    assert.deepEqual(published.status(), { kind: 'exited', exitCode: 7, signal: null })
    assert.throws(() => published.startSend({ text: 'echo stale', submit: true }))
  } finally {
    await published.close()
  }
  assert.deepEqual(published.status(), { kind: 'exited', exitCode: null, signal: null })
  assert.throws(() => published.startSend({ text: 'echo stale', submit: true }))
})

test('A terminal publication cannot act on a replacement without a fresh bash dispatch', async () => {
  const owner = {}
  const lifetime = nativeLifetime(undefined)
  const create = () => {
    const session = { async run() { return { kind: 'sent' } }, async close() { return 'stopped' } }
    const terminal = createResidentBridge(session, {}, { ...readKey, name: 'bash' }, () => true)
    return { terminal, running: () => terminal.status().kind === 'running', close: () => terminal.close('done') }
  }
  const initial = create(), replacement = create()
  let selected = initial
  const publish = () => lifetime.publish(owner, 'same-id', () => selected, () => selected)
  const stale = publish()
  const check = () => {
    assert.equal(stale.status().kind, 'exited')
    assert.throws(() => stale.read({}))
    assert.throws(() => stale.startSend({ text: 'stale', submit: true }))
  }
  try {
    await initial.close()
    selected = replacement
    check()
    await stale.close()
    assert.equal(replacement.running(), true)
    const live = publish()
    check()
    await stale.close()
    assert.equal(live.status().kind, 'running')
    await live.close()
    assert.equal(replacement.running(), false)
  } finally {
    await Promise.all([initial.close(), replacement.close()])
  }
})

function assertNoEnvelope(result) {
  const text = JSON.stringify(result)
  assert.doesNotMatch(text, /__dsh_persistent_bash|\.dsh-guard|sandboxBackend|policy\.yaml|private-config|helperSha256/i)
}

test('Native questions require an available service, a Team Leader and an explicit grant', async () => {
  for (const questions of [false, true]) {
    const home = await newHome('adapter-questions')
    const workspace = join(home, 'workspace')
    const ctx = new (load('@deepseek-ai/cordis').Context)()
    let registration
    try {
      await mkdir(workspace)
      await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [], questions })
      await addWorkspace(ctx, workspace)
      const host = {
        loader: ctx.loader, agentPresets: ctx.agentPresets, agents: ctx.agents,
        workspaceRegistry: ctx.workspaceRegistry, fs: ctx.fs, tools: ctx.tools,
        on: (...args) => ctx.on(...args), questionsReady: questions,
      }
      registration = await registerPreset(host, 'team')
      for (const [role, allowQuestions] of [['leader', true], ['member', true], ['leader', false]]) {
        const entry = await ctx.agents.create({
          sessionId: randomUUID(), agentOptions: { provider: 'local', model: 'none' },
          meta: { cwd: workspace, agentPreset: registration.id },
          async setup(scope, agent) {
            await registration.setup(scope, agent, current => ({
              ...bindingFor(current, 'note.txt', role), allowQuestions,
            }))
          },
        })
        try {
          const names = ctx.tools.getAll(entry.agent).map(tool => tool.name).sort()
          const expected = questions && role === 'leader' && allowQuestions ? ['ask_user_question', 'read'] : ['read']
          assert.deepEqual(names, expected)
        } finally { await entry.dispose() }
      }
    } finally {
      try { await registration?.dispose() } finally {
        await ctx.fiber.dispose()
        await rm(await requireHome(home), { recursive: true })
      }
    }
  }
})

test('Cancelled search requests and waits remain distinct from invalid signals', async () => {
  for (const [name, args] of [
    ['grep', ['--no-config', '--json', '--regexp=term', '--', '.']],
    ['glob', ['--files', '--glob=*.ts', '--sort=modified', '--no-ignore', '--hidden']],
  ]) {
    let calls = 0
    const session = {
      async run() {
        calls++
        return { kind: 'exit', code: 0, truncated: false, output: '' }
      },
    }
    const bridge = createSearchBridge(session, {}, { name }, () => true, 'rg', '/work')
    const spec = {
      cwd: '/work', graceMs: 30, argv: ['rg', ...args],
      stdio: { stdin: 'ignore', stdout: { maxBytes: 64 }, stderr: { maxBytes: 64 } },
    }
    const cancelled = AbortSignal.abort()
    const invalid = Object.create(AbortSignal.prototype)
    assert.throws(() => bridge.spawn({ ...spec, signal: cancelled }), { name: 'AbortError' })
    assert.throws(() => bridge.spawn({ ...spec, signal: invalid }), /unsupported subprocess/)
    assert.equal(calls, 0)
    const handle = bridge.spawn({ ...spec, signal: new AbortController().signal })
    assert.equal(await handle.waitForExit(cancelled), false)
    await assert.rejects(handle.waitForExit(invalid), TypeError)
    assert.equal(await handle.waitForExit(), true)
    assert.equal(calls, 1)
  }
})
