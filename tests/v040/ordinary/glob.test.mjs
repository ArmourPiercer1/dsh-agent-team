/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"R5.4首","variant":"guard-glob","evidence":["test:pass"],"tests":[
  ["v040-guard-glob-1","guard keeps glob and grep search grants independent","Real native file search sees only its own directory and sorts matching files in the selected sandbox"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { randomUUID } from 'node:crypto'
import { activateGuard, preparePrograms } from '../../../packages/session-guard/src/index.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { fixture } from '../linux/fixture.ts'
import { installHost, addWorkspace, createAgent, callTool } from './host.mjs'

test('guard keeps glob and grep search grants independent', { timeout: 65000 }, async () => {
  const home = await newHome('ordinary-glob')
  const fx = await fixture('bwrap')
  await chmod(home, 0o700)
  const previous = ['HOME', 'DSH_HOME', 'TMPDIR', 'DSH_AGENTS_HOME'].map(key => [key, process.env[key]])
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let activation, created
  try {
    Object.assign(process.env, {
      HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, 'agents'),
    })
    const globDir = 'glob-only'
    const grepDir = 'grep-only'
    const globFile = 'glob-visible-4c1e.txt'
    const grepFile = 'grep-visible-8a2d.txt'
    const globToken = 'glob-content-6f91'
    const grepToken = 'grep-content-2b73'
    await mkdir(join(fx.workspace, globDir, 'nested'), { recursive: true })
    await mkdir(join(fx.workspace, grepDir), { recursive: true })
    await writeFile(join(fx.workspace, globDir, 'nested', globFile), globToken + '\n')
    await writeFile(join(fx.workspace, grepDir, grepFile), grepToken + '\n')
    await writeFile(fx.secret, `version: 1
sandboxBackend: bwrap
tools:
  glob:
    read:
      allow: [${globDir}]
  grep:
    read:
      allow: [${grepDir}]
`)

    await installHost(ctx, home, 'http://127.0.0.1', { delegates: [] })
    const terminal = load('@deepseek-ai/dsh-terminal').default
    await ctx.plugin(terminal)
    ctx.loader.builtins.terminal = terminal
    const search = load('@deepseek-ai/dsh-tool-fs-search')
    ctx.loader.builtins.fsSearch = search
    ctx.loader.builtins.bashPersistent = load('@deepseek-ai/dsh-tool-bash-persistent')
    const programs = await preparePrograms(home, {
      helper: pathToFileURL(fx.helper), sha256: fx.helperSha256, resolveRg: search.resolveRgPath,
    })
    assert.ok(programs?.glob && programs?.grep && programs?.bash)
    await addWorkspace(ctx, fx.workspace)
    activation = await activateGuard(ctx, {
      programs,
      home,
      user: String(process.geteuid()),
      hostId: randomUUID(),
      workspaces: () => ctx.workspaceRegistry.list(),
    })
    created = await createAgent(ctx, fx.workspace, activation.id)
    const { agent } = created
    const sessionId = agent.session.id
    const ticket = activation.begin(sessionId)
    assert.ok(ticket)
    activation.accept(sessionId, ticket)
    await activation.ready(agent)
    assert.deepEqual(ctx.tools.getAll(agent).map(tool => tool.name).sort(), ['glob', 'grep'])

    const invoke = async (name, args) => {
      const result = await callTool(ctx, agent, name, args)
      assert.ok(!result.isError, name + ': ' + JSON.stringify(result))
      return JSON.stringify(result.value)
    }

    const globbed = await invoke('glob', { pattern: '**/*.txt', path: globDir })
    assert.ok(globbed.includes(globFile))
    assert.ok(!globbed.includes(grepFile))

    const grepped = await invoke('grep', { pattern: grepToken, path: grepDir })
    assert.ok(grepped.includes(grepToken))
    assert.ok(grepped.includes(grepFile))
    assert.ok(!grepped.includes(globToken))

    const crossGlob = await callTool(ctx, agent, 'glob', { pattern: '**/*.txt', path: grepDir })
    assert.ok(!JSON.stringify(crossGlob).includes(grepFile))
    const crossGrep = await callTool(ctx, agent, 'grep', { pattern: globToken, path: globDir })
    assert.ok(!JSON.stringify(crossGrep).includes(globFile))
  } finally {
    try {
      await Promise.allSettled([created?.dispose()])
      await activation?.close()
    } finally {
      await ctx.fiber.dispose()
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      }
      await rm(await requireHome(home), { recursive: true })
      await rm(await requireHome(dirname(fx.workspace)), { recursive: true })
    }
  }
})
