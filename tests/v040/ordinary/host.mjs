import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { RC31_HOST } from '../../paths.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

const readOnly = Object.freeze({ read: true, readImage: false, write: false, edit: false })
const details = (cwd, preset) => ({
  sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' }, meta: { cwd, agentPreset: preset },
})

let serial = 0
async function callTool(ctx, agent, name, args) {
  const batch = await ctx.tools.execute({
    agent, signal: AbortSignal.timeout(10000),
    calls: [{ type: 'tool-call', id: 'activation-' + (++serial), name, arguments: JSON.stringify(args) }],
  })
  assert.equal(batch.results.length, 1, 'one tool result expected')
  return batch.results[0].result
}


async function installHost(ctx, home, origin, observer) {
  ctx.baseUrl = new URL('./', import.meta.url).href
  await ctx.plugin(load('@deepseek-ai/cordis-plugin-loader').default)
  const presetRequire = createRequire(load.resolve('@deepseek-ai/dsh-agent-preset'))
  const registryRequire = createRequire(presetRequire.resolve('@deepseek-ai/dsh-agent-preset-registry'))
  ctx.loader.builtins.group = registryRequire('@deepseek-ai/cordis-plugin-group').default
  ctx.loader.builtins.askUser = load('@deepseek-ai/dsh-tool-ask-user')
  ctx.loader.builtins.read = load('@deepseek-ai/dsh-tool-fs')
  await ctx.plugin(load('@deepseek-ai/dsh-session-persistence-jsonl'), { root: join(home, 'sessions') })
  const kit = load('@deepseek-ai/dsh-agent-loop-testkit')
  await kit.mountAgentLoopTestDependencies(ctx, { workingDirectory: true })

  const askRequire = createRequire(load.resolve('@deepseek-ai/dsh-tool-ask-user'))
  if (observer?.questions !== false) await ctx.plugin(askRequire('@deepseek-ai/dsh-user-questions').default)
  const webRequire = createRequire(load.resolve('@deepseek-ai/dsh-tool-web'))
  const { WebRuntime } = webRequire('@deepseek-ai/dsh-web')
  class ObservedWeb extends WebRuntime {
    search(...args) { observer.delegates.push('web_search'); return super.search(...args) }
    fetch(...args) { observer.delegates.push('web_fetch'); return super.fetch(...args) }
  }
  await ctx.plugin(ObservedWeb, { searchProvider: 'local-search', fetchProvider: 'http' })
  const web = ctx.web
  if (!web) throw new Error('missing host web service')
  web.registerSearchProvider({
    id: 'local-search', available: () => true,
    async search({ query }, signal) {
      const response = await fetch(origin + '/search?q=' + encodeURIComponent(query), signal ? { signal } : {})
      return { content: await response.text(), sources: [], truncated: false }
    },
  })
  await ctx.plugin(load('@deepseek-ai/dsh-web-fetch-http'), { timeoutMs: 1500 })
  const toolWeb = load('@deepseek-ai/dsh-tool-web')
  ctx.loader.builtins.webTools = toolWeb
  await kit.mountAgentLoopTestHarness(ctx)
  await ctx.plugin(presetRequire('@deepseek-ai/dsh-agent-preset-registry').default, { default: 'standard' })
  await ctx.agentPresets.register({
    id: 'standard', plugins: [
      { id: 'native', name: 'cordis:read', config: readOnly },
      { id: 'native-web', name: 'cordis:webTools', config: {} },
    ],
  })

  const workspaceRegistry = createRequire(load.resolve('@deepseek-ai/dsh-agent'))('@deepseek-ai/dsh-workspace')
  const storage = name => createRequire(new URL(
    '../../../' + RC31_HOST.treeRel + '/packages/storage/' + name + '/package.json', import.meta.url,
  ))('@deepseek-ai/dsh-' + name)
  await ctx.plugin(storage('storage').default)
  await ctx.plugin(storage('storage-sqlite'), { path: join(home, 'workspace.sqlite') })
  await ctx.plugin(storage('storage-domain'), { backend: 'sqlite' })
  await ctx.plugin(workspaceRegistry.default ?? workspaceRegistry)
}

async function addWorkspace(ctx, path) {
  const registry = ctx.workspaceRegistry
  assert.ok(registry && typeof registry.create === 'function', 'real workspace registry must be mounted')
  await registry.create(path)
  assert.equal(registry.list().filter(root => root.path === path).length, 1, 'workspace root must be registered')
}

async function createAgent(ctx, cwd, preset) {
  const created = await ctx.agents.create({
    ...details(cwd, preset),
    async setup(scope) { await ctx.agentPresets.mount(scope, preset) },
  })
  const root = ctx.workspaceRegistry.list().find(item => item.path === cwd)
  assert.ok(root && typeof root.attachSession === 'function', 'real workspace root must be available')
  await root.attachSession(created.agent.session.id)
  return created
}


export { installHost, addWorkspace, createAgent, callTool }
