import assert from 'node:assert/strict'
import { readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { productSpace } from '../../../packages/runtime/src/composition/installation.ts'
import { writeBlueprint, decodeBlueprint } from '@dsh-agent-team/domain'
import { startTeam } from '../../../packages/runtime/src/composition/team.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace } from '../ordinary/host.mjs'
import { newHome, requireHome } from '../support/home.mjs'

export async function source(members = 1) {
  const text = await readFile(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const config = parse(text.split('---')[1])
  const binding = config.toolBindings[0]
  binding.owner = 'dsh.fs'
  binding.name = 'read'
  binding.execution.executionBoundary = 'trusted-host'
  config.toolBindings = [binding]
  config.memberEnvelopes.push({ templateId: config.leader.templateId, envelope: {
    allow: ['assign-task', 'create-member', 'send-message', 'resolve-control'], deny: [],
  } })
  config.quotas.members.maxInstances = members
  config.quotas.members.maxConcurrent = members
  for (const ceiling of config.memberIoCeilings) delete ceiling.toolRestrictions
  return decodeBlueprint(writeBlueprint(config))
}

export async function mount(home, workspace, options = {}) {
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  let controller
  let space
  let stopped = false
  const stop = async () => {
    if (stopped) return
    stopped = true
    try { await space?.stop() } finally {
      try { await controller?.stop() } finally { await ctx.fiber.dispose() }
    }
  }
  try {
    await installHost(ctx, home, options.origin ?? 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    if (options.headless === true) {
      ctx.provide('profileContext', {
        name: 'headless', dir: home, patchPath: join(home, 'cordis.patch.yml'), home, cwd: workspace,
        installAnchor: join(home, 'package.json'), startedBundles: [], overlayPaths: [], telemetryDisabledEnv: undefined,
      })
      ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'local', model: 'one' }) })
    }
    if (options.globalSkill === true) {
      const skill = load('@deepseek-ai/dsh-skill')
      const filesystem = load('@deepseek-ai/dsh-skill-filesystem')
      await ctx.plugin(skill.default ?? skill, {})
      await ctx.plugin(filesystem.default ?? filesystem, {})
      await ctx.plugin(load('@deepseek-ai/dsh-tool-skill'), {})
    }
    controller = startTeam(ctx, { home })
    const status = await controller.ready
    assert.equal(status.state, 'ready', status.startupError?.cause?.stack ?? status.startupError?.stack ?? status.startupError?.message)
    // Only discovery is substituted. Credential-free fixtures use the same
    // public host preset, per-agent tools, storage and policy as the product.
    const host = new Proxy(ctx, {
      get(target, key) {
        if (key === 'agents' && options.decorate) return options.decorate(ctx.agents)
        if (key === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'local', model: options.selected?.() ?? 'one' }) }
        if (key === 'llm') return {
          listProviders: () => [{ id: 'local' }],
          listModels: async provider => (options.models?.() ?? ['one']).map(id => ({ id, provider })),
        }
        return Reflect.get(target, key)
      },
    })
    space = await productSpace(host, controller.runtime)
    return { ctx, controller, space, stop }
  } catch (error) { await stop(); throw error }
}

export async function withTeam(run, options = {}) {
  const home = await newHome('team-space'), workspace = await newHome('team-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  Object.assign(process.env, env)
  let host
  try {
    host = await mount(home, workspace, options)
    const current = () => true
    const { space } = host
    const blueprint = await source(options.members)
    const { digest } = await space.preview(blueprint.source, workspace)
    const leader = await space.create({ workspace, name: 'Test team', source: blueprint.source, digest }, current)
    const member = await space.hire(leader, 'researcher', current)
    return await run({ ...host, leader, member, workspace, current })
  } finally {
    try { await host?.stop() } finally {
      for (const [key, value] of Object.entries(saved)) if (value === undefined) delete process.env[key]; else process.env[key] = value
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
}
