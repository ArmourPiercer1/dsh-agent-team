// R0.2 • real rc31 AgentPresetRegistry, JSONL resume, native read and persistent PTYs.
import assert from 'node:assert/strict'
import { AsyncLocalStorage } from 'node:async_hooks'
import { randomUUID } from 'node:crypto'
import { mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { RC31_HOST as host } from '../../paths.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load, verifyHost } from './surfaces.mjs'

const managed = 'v040-restricted'
const readOnly = { read: true, readImage: false, write: false, edit: false }

async function invoke(ctx, agent, path) {
  const batch = await ctx.tools.execute({
    agent, signal: AbortSignal.timeout(3000),
    calls: [{ type: 'tool-call', id: randomUUID(), name: 'read', arguments: JSON.stringify({ file_path: path }) }],
  })
  assert.equal(batch.results.length, 1)
  return batch.results[0].result
}

async function read(ctx, agent, path, token) {
  const result = await invoke(ctx, agent, path)
  assert.equal(result.isError, false, result.error?.message)
  assert.deepEqual(result.value.lines.map(line => line.text), [token])
}

async function refused(ctx, agent, path, token) {
  const result = await invoke(ctx, agent, path)
  assert.equal(result.isError, true, 'uncontrolled read: ' + path)
  assert(!JSON.stringify(result).includes(token))
}

async function fixtures(home) {
  const matrix = new Map()
  for (const allow of ['A', 'B']) {
    const dir = join(home, 'workspace-' + allow)
    await mkdir(dir)
    const files = {}
    for (const name of ['A', 'B']) {
      files[name] = randomUUID()
      await writeFile(join(dir, name), files[name], { flag: 'wx' })
    }
    matrix.set(dir, { dir, allow, files })
  }
  const [a, b] = matrix.values()
  await symlink(join(b.dir, 'B'), join(a.dir, 'link'))
  return matrix
}

async function install(ctx, home) {
  // Resolve only public package names from the selected CLI's dependency graph.
  const preset = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registry = createRequire(preset.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  ctx.loader.builtins.group = registry('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  ctx.loader.builtins.pty = load('@deepseek-ai/dsh-terminal').default
  ctx.loader.builtins.bash = load('@deepseek-ai/dsh-terminal-bash')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(load('@deepseek-ai/dsh-subprocess-local').default)
  await ctx.plugin(load('@deepseek-ai/dsh-sandbox-local').default)
  await ctx.plugin(load('@deepseek-ai/dsh-sandbox-policy').default, { mode: 'workspace-write', workspaceRoot: home })
  await ctx.plugin(preset('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
}

async function testPreset(ctx, matrix) {
  const [a, b] = matrix.values()
  const reader = { id: 'native', name: 'cordis:read', config: readOnly }
  await ctx.agentPresets.register({ id: 'standard', plugins: [reader] })
  const active = new WeakMap()
  const controlled = new WeakSet()
  const shell = 'probe-' + randomUUID()
  let enabled = true
  const dispatch = new AsyncLocalStorage()
  const readThrough = []
  let mounted = 0
  let disposed = 0
  let factory
  function owns(agent) {
    const lease = active.get(agent)
    // Cordis returns a new proxy for a Service on each lookup. The plain
    // immutable provider identifies the generation. Bind its unique backend
    // to the same isolated group and check the registered native reader.
    return enabled && lease && lease.factory === factory &&
      ctx.agents.get(agent.session.id) === agent &&
      ctx.agentPresets.composedPreset(agent.ctx) === managed &&
      ctx.agentPresets.presetForSession(agent.session) === managed &&
      ctx.agentPresets.serviceFor(agent, 'probeState') === factory &&
      ctx.agentPresets.serviceFor(agent, 'fs') === factory.fs &&
      ctx.agentPresets.serviceFor(agent, 'terminals')?.listBackends().join(',') === shell &&
      ctx.tools.get('read', agent) === lease.reader
  }
  ctx.loader.builtins.guard = {
    apply(owner) {
      const generation = ++mounted
      const fs = Object.freeze({
        async readRegular(path, { cwd, signal }) {
          const exec = dispatch.getStore()
          if (!exec || !owns(exec.agent)) throw Error('stale call')
          const lease = active.get(exec.agent)
          if (path !== lease.allow || cwd !== lease.dir) throw Error('fixture refused')
          const target = await ctx.fs.resolve(path, { cwd, signal })
          if (ctx.fs.processPath(target) !== join(cwd, path)) throw Error('foreign target')
          const info = await ctx.fs.stat(target, signal)
          if (!owns(exec.agent) || active.get(exec.agent) !== lease) throw Error('binding changed')
          const content = await ctx.fs.readText(target, signal)
          readThrough.push({ session: exec.agent.session.id, path })
          return { status: 'file', target, info, content }
        },
        processPath: target => ctx.fs.processPath(target),
      })
      const service = Object.freeze({
        generation, fs,
        bind(agent, reader) {
          const fixture = matrix.get(agent.session.header.cwd)
          assert(fixture && ctx.agentPresets.serviceFor(agent, 'probeState') === service)
          const terminals = ctx.agentPresets.serviceFor(agent, 'terminals')
          assert(terminals && ctx.agentPresets.serviceFor(agent, 'fs') === fs)
          assert(!active.has(agent))
          const lease = Object.freeze({ factory: service, reader, terminals, dir: fixture.dir, allow: fixture.allow })
          controlled.add(agent)
          active.set(agent, lease)
          agent.ctx.effect(() => () => { active.delete(agent) })
          return lease
        },
      })
      factory = service
      owner.provide('fs', fs)
      owner.provide('probeState', service)
      owner.effect(() => () => { disposed++ })
    },
  }
  const definition = {
    id: managed, plugins: [{
      id: 'isolated', name: 'cordis:group', group: true,
      isolate: { fs: true, probeState: true, terminals: true },
      config: [
        { id: 'provider', name: 'cordis:guard' }, reader,
        { id: 'terminal', name: 'cordis:pty' },
        { id: 'bash', name: 'cordis:bash', config: { timeoutMs: 5000, backendType: shell } },
      ],
    }],
  }
  const unregister = await ctx.agentPresets.register(definition)
  const scope = await ctx.agentPresets.acquireScope(managed)
  const native = ctx.tools.get('read', scope.key)
  assert(native)
  await scope[Symbol.asyncDispose]()
  ctx.tools.guard(exec => {
    if (!controlled.has(exec.agent)) return
    if (exec.name !== 'read' || exec.host || !owns(exec.agent)) return 'wrong executor'
  })
  ctx.on('tools/execute', (exec, next) => dispatch.run(exec, next))
  async function create(dir, id = managed) {
    return ctx.agents.create({
      sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd: dir, agentPreset: id },
      setup: async (scope, agent) => {
        await ctx.agentPresets.mount(scope, id)
        if (id === managed) factory.bind(agent, native)
      },
    })
  }
  const ordinary = await create(a.dir, 'standard')
  const first = await create(a.dir)
  const same = await create(a.dir)
  const other = await create(b.dir)
  assert.equal(mounted, 1)
  assert.equal(ctx.get('probeState'), undefined)
  assert.equal(ctx.agentPresets.serviceFor(ordinary.agent, 'fs'), undefined)
  assert.equal(ctx.agentPresets.serviceFor(ordinary.agent, 'probeState'), undefined)
  assert.notEqual(ctx.tools.get('read', ordinary.agent), native)
  for (const { agent } of [first, same, other]) {
    assert(owns(agent))
    assert.deepEqual(ctx.tools.getAll(agent).map(t => t.name), ['read'])
  }
  assert.notEqual(active.get(first.agent), active.get(same.agent))
  assert.equal(readThrough.length, 0)
  await read(ctx, ordinary.agent, 'B', a.files.B)
  await read(ctx, first.agent, 'A', a.files.A)
  await read(ctx, other.agent, 'B', b.files.B)
  await refused(ctx, first.agent, 'B', a.files.B)
  await refused(ctx, other.agent, 'A', b.files.A)
  await refused(ctx, same.agent, 'link', b.files.B)
  assert.equal(readThrough.length, 2)
  const attempts = []
  const shadow = { ...native, execute: () => { attempts.push('shadow'); throw Error('shadow control') } }
  const control = ordinary.agent.ctx.tools.register(shadow)
  try {
    assert((await invoke(ctx, ordinary.agent, 'B')).isError)
    assert.deepEqual(attempts, ['shadow'])
  } finally { control() }
  attempts.length = 0
  const remove = same.agent.ctx.tools.register(shadow)
  try {
    assert.equal(ctx.tools.get('read', same.agent), shadow)
    assert(!owns(same.agent))
    await refused(ctx, same.agent, 'A', a.files.A)
    assert.equal(attempts.length, 0)
    assert.equal(readThrough.length, 2)
  } finally { remove() }
  assert(owns(same.agent))
  // The backend marker follows this particular managed group. Exercise the
  // native PTY here only for owner lifetimes. Sandbox enforcement belongs to C.
  const terminals = active.get(first.agent).terminals
  assert.deepEqual(terminals.listBackends(), [shell])
  const a1 = await terminals.spawn(first.agent, { type: shell, name: 'same' })
  const a2 = await terminals.spawn(same.agent, { type: shell, name: 'same' })
  assert(Number.isInteger(a1.pid) && Number.isInteger(a2.pid))
  assert.notEqual(a1.pid, a2.pid)
  assert.deepEqual(terminals.list(first.agent).map(t => t.sessionId), [a1.sessionId])
  assert.deepEqual(terminals.list(same.agent).map(t => t.sessionId), [a2.sessionId])
  await assert.rejects(terminals.kill(same.agent, a1.sessionId))
  // Empty rc31 sessions can be dropped. Drive an actual blocked turn before
  // closing the writer and reacquiring the persisted session.
  const { createUserMessage } = load('@deepseek-ai/dsh-llm')
  first.agent.ctx.on('agent/pre-step', async () => ({ kind: 'reject' }))
  first.agent.followup(createUserMessage({ content: [{ type: 'text', text: 'record preset' }], source: { kind: 'user' } }))
  await first.agent.whenIdle()
  assert(first.agent.session.snapshotEvents().some(e => e.type === 'turn/end' && e.data.reason.kind === 'blocked'))
  const id = first.agent.session.id
  const prior = active.get(first.agent)
  await first.dispose()
  assert(!active.has(first.agent))
  assert.deepEqual(terminals.list(first.agent), [])
  assert.equal(terminals.list(same.agent)[0].pid, a2.pid)
  await terminals.kill(same.agent, a2.sessionId)
  const restored = await ctx.agents.resume({
    resumeSessionId: id, agentOptions: { provider: 'loopback', model: 'none' },
    setup: async (scope, agent) => {
      await ctx.agentPresets.mount(scope, managed)
      factory.bind(agent, native)
    },
  })
  assert(owns(restored.agent) && !owns(first.agent))
  assert.notEqual(active.get(restored.agent), prior)
  await read(ctx, restored.agent, 'A', a.files.A)
  await refused(ctx, restored.agent, 'B', a.files.B)
  enabled = false
  await unregister()
  await refused(ctx, restored.agent, 'A', a.files.A)
  assert.equal(readThrough.length, 3)
  await read(ctx, ordinary.agent, 'B', a.files.B)
  await Promise.all([same.dispose(), other.dispose(), restored.dispose(), ordinary.dispose()])
  assert.equal(disposed, 1)
  console.log(JSON.stringify({ probe: 'preset', host: host.sha, outcome: 'PASS',
    tools: ['read'], controlledReads: readThrough.map(x => x.path), uncontrolled: attempts.length, terminals: 'two independent owners',
    resume: 'new binding', disabled: 'closed', ordinary: 'unaffected' }))
}

await verifyHost()
const home = await newHome('preset')
try {
  process.env = { PATH: '/usr/bin:/bin', HOME: home, TMPDIR: home, DSH_HOME: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const { Context } = load('@deepseek-ai/cordis')
  const ctx = new Context()
  try {
    await install(ctx, home)
    await testPreset(ctx, await fixtures(home))
  } finally { await ctx.fiber.dispose() }
} finally {
  await rm(await requireHome(home), { recursive: true })
  await verifyHost()
}
