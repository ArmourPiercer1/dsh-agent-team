/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R7.11","variant":"issue-1074","evidence":["test:pass"],"tests":[
  ["v040-issue-1074-missing-write-root","A member can be hired when its allowed write root is absent","A real v8 Team member with an authorized write root that does not yet exist activates successfully while host and Team MCP servers are active"],
  ["v040-issue-1074-root-safety","Write-root creation refuses symlinks and files without replacing them","ensureDirectory follows no symlink or file at an authorized root and leaves its target unchanged"]]}]
*/
import assert from 'node:assert/strict'
import { lstat, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { hostPackage } from '../probes/surfaces.mjs'
import { source } from '../host/team-kit.mjs'
import { withReceiver } from '../support/external.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import { ensureDirectory } from '@dsh-agent-team/execution'
import { withConnections } from './configured.mjs'

const tools = ['echo', 'long_text', 'slow']
const server = ({ url, headers }) => ({ name: 'localdev', transport: 'streamable-http', url, headers, tools })
const rule = (...paths) => ({ mode: 'restricted', allow: paths.map(p => '@WORKSPACE@' + (p ? '/' + p : '')), ask: [], deny: [] })

async function project(rpc, workspace) {
  const document = structuredClone((await source()).data)
  document.schemaVersion = 8
  document.skillLibraries = []
  const readBinding = document.toolBindings[0]
  document.toolBindings.push({
    ...readBinding, name: 'write',
    io: { ...readBinding.io, read: rule(), write: rule('work/sim') },
  })
  document.toolBindings.push({
    owner: 'dsh.subprocess', name: 'bash', authorization: 'allow',
    io: { read: rule('work/sim'), write: rule('work/sim'), network: { mode: 'deny', default: 'deny' } },
    execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
  })
  for (const template of [document.leader, ...document.members]) {
    template.capabilities = {
      teamTools: { kind: 'allow', items: [] }, builtinToolDeny: [],
      skills: { default: 'disabled', entries: [] },
      mcp: { kind: 'allow', items: template.templateId === 'researcher' ? ['localdev'] : [] },
    }
  }
  document.memberIoCeilings.find(item => item.templateId === 'researcher').io.write = rule('work/sim')
  const text = writeBlueprint(document)
  const { digest } = await rpc('preview', { workspace, source: text })
  const { team, sessionId } = await rpc('create', { workspace, source: text, name: 'Missing write root lab', digest })
  const target = { team, workspace }
  const { revision } = await rpc('show', target)
  const { member } = await rpc('hire', { ...target, template: 'researcher', revision })
  const { sessionId: id } = await rpc('open', { ...target, member })
  return { target, member, agentId: id }
}

test('A member can be hired when its allowed write root is absent', async () => {
  await withReceiver(async fixture => {
    await withConnections(async ({ ctx, rpc, workspace }) => {
      const bridge = hostPackage('@deepseek-ai/dsh-mcp-client')
      let rootHost
      const fiber = ctx.inject(bridge.inject, scope => { rootHost = new bridge.McpClientHost(scope) })
      await fiber
      const connection = rootHost.mount(rootHost.validate({
        transport: 'streamable-http', url: fixture.url, headers: { ...fixture.headers },
        expandTemplates: false, serverName: 'root', toolLoading: 'eager', failOnStartupError: true,
        toolCallTimeoutMs: 2500,
      }, ['root']))
      try {
        assert.equal((await connection.ready).current().state, 'connected')
        const { agentId } = await project(rpc, workspace)
        assert.ok(ctx.agents.get(agentId), 'member agent should exist after hire')
        assert.equal((await lstat(join(workspace, 'work', 'sim'))).isDirectory(), true)
      } finally {
        await connection.dispose()
        await fiber.dispose()
      }
    }, { mcpServers: [server(fixture)] })
  })
})

test('Write-root creation refuses symlinks and files without replacing them', async () => {
  const home = await newHome('r1074-root-safety')
  try {
    await mkdir(join(home, 'work'), { recursive: true })
    await mkdir(join(home, 'outside'))
    await symlink(join(home, 'outside'), join(home, 'work', 'sim'))
    assert.throws(() => ensureDirectory(join(home, 'work', 'sim'), () => true, () => true))
    assert.equal((await lstat(join(home, 'work', 'sim'))).isSymbolicLink(), true)
    assert.deepEqual(await readdir(join(home, 'outside')), [])

    await writeFile(join(home, 'work', 'file'), 'keep')
    assert.throws(() => ensureDirectory(join(home, 'work', 'file'), () => true, () => true))
    assert.equal(await readFile(join(home, 'work', 'file'), 'utf8'), 'keep')
  } finally {
    await rm(await requireHome(home), { recursive: true, force: true })
  }
})
