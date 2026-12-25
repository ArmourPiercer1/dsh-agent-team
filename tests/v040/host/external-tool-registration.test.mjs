/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.11","variant":"external-tools","evidence":["test:pass"],"tests":[
["v040-external-tools-fs","a registered external fs tool is exposed and reads through Team-managed fs","A registered external file tool is visible to a hired member and its allowed and denied reads follow the member lane"],
["v040-external-tools-subset","an unregistered tool from the same plugin is not exposed; a none declaration passes through","Mounting a plugin only exposes declared controlled tools; unregistered and absent tools stay invisible"],
["v040-external-tools-none","a none tool without an imported plugin source runs on the host path","A none declaration does not load the plugin source and keeps the host tool behavior"],
["v040-external-tools-install","installing a plugin after team creation does not expose its registered tool until a new team","An existing team keeps its pinned availability; a new team created from the same blueprint sees the installed tool"],
["v040-external-tools-uninstall","uninstalling a vendor plugin keeps the team usable while hiding the external tool","Removing the plugin makes the tool unavailable but does not prevent the team from hiring a member"],
["v040-external-tools-change","a plugin update that changes the registered tool definition is refused","A changed definition produces EXTERNAL_TOOL_CHANGED and requires a new blueprint and team"],
["v040-external-tools-refusal","reserved names and unsupported external control declarations are refused before creation","Reserved names, subprocess control and ask authorization fail during blueprint review with typed errors"],
["v040-external-tools-deny","deny hides an external tool without requiring io lanes","A denied tool is absent and its declaration does not need an io block"],
["v040-external-tools-source","a controlled external tool source that cannot be loaded is reported with its declaration path","An unimportable controlled source fails the declaration's source path with EXTERNAL_TOOL_SOURCE_UNAVAILABLE"],
["v040-external-tools-network","an external network tool is exposed only when the member network lane allows it","A network tool appears for an allowed member lane and stays hidden when the member ceiling denies network"],
["v040-external-tools-write","a registered external write tool follows the member write lane","A write tool writes only within its declared write range and refuses other paths"],
["v040-external-tools-nobindings","a controlled external tool needs no native toolBindings row","A v9 controlled external fs tool is exposed and constrained even when the blueprint has no native tool bindings"]
]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { withTeam, source } from './team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

const fsPlugin = new URL('../fixtures/external-fs-tool.mjs', import.meta.url)
const extraPlugin = new URL('../fixtures/external-extra-tool.mjs', import.meta.url)
const webPlugin = new URL('../fixtures/external-web-tool.mjs', import.meta.url)
const writePlugin = new URL('../fixtures/external-fs-write-tool.mjs', import.meta.url)

const fsTool = (extra = {}) => ({
  name: 'external_read',
  source: fsPlugin.href,
  effect: 'read',
  constraintMethod: 'fs',
  authorization: 'allow',
  io: {
    read: { mode: 'restricted', allow: ['@WORKSPACE@/src'], ask: [], deny: [] },
    write: { mode: 'restricted', allow: [], ask: [], deny: [] },
    network: { mode: 'deny', default: 'deny' },
  },
  ...extra,
})

function pluginWithTools(tools) {
  return {
    name: 'inline-external-plugin',
    inject: ['tools'],
    apply(ctx) {
      for (const [name, description] of tools) {
        ctx.tools.register(defineTool({
          name,
          description,
          parameters: {},
          output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
          execute: async () => description,
        }))
      }
    },
  }
}

async function document(externalTools) {
  const data = structuredClone((await source()).data)
  data.schemaVersion = 9
  data.externalTools = externalTools
  return data
}

async function createTeam(space, workspace, blueprint, current) {
  const text = writeBlueprint(blueprint)
  const preview = await space.preview(text, workspace)
  const leader = await space.create({ name: 'External tools', workspace, source: text, digest: preview.digest }, current)
  return { text, preview, leader }
}

test('a registered external fs tool is exposed and reads through Team-managed fs', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    await writeFile(join(workspace, 'secret.txt'), 'secret\n')
    await ctx.plugin(await import(fsPlugin.href))
    const doc = await document([fsTool()])
    const { preview, leader } = await createTeam(space, workspace, doc, current)
    const researcher = preview.roles.find(role => role.id === 'researcher')
    assert.ok(researcher.tools.some(tool => tool.name === 'external_read' && tool.executor === 'fs'))
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_read'))
    const allowed = await callTool(ctx, member.agent, 'external_read', { file_path: 'src/allowed.txt' })
    assert.equal(allowed.isError, false, allowed.content?.[0]?.text)
    assert.match(allowed.content?.[0]?.text ?? '', /allowed/)
    const denied = await callTool(ctx, member.agent, 'external_read', { file_path: 'secret.txt' })
    assert.equal(denied.isError, true)
  })
})

test('an unregistered tool from the same plugin is not exposed; a none declaration passes through', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    await ctx.plugin(await import(extraPlugin.href))
    const doc = await document([
      fsTool({ source: extraPlugin.href }),
      { name: 'external_unlisted_none', source: 'label-only', effect: 'read', constraintMethod: 'none', authorization: 'allow' },
    ])
    const { leader } = await createTeam(space, workspace, doc, current)
    const member = await space.hire(leader, 'researcher', current)
    const names = ctx.tools.getAll(member.agent).map(tool => tool.name)
    assert.ok(names.includes('external_read'))
    assert.ok(!names.includes('external_unlisted'))
    assert.ok(!names.includes('external_unlisted_none'))
    const read = await callTool(ctx, member.agent, 'external_read', { file_path: 'src/allowed.txt' })
    assert.equal(read.isError, false)
  })
})

test('a none tool without an imported plugin source runs on the host path', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await ctx.plugin(pluginWithTools([['external_none', 'original host logic']]))
    const doc = await document([
      { name: 'external_none', source: 'label-only', effect: 'read', constraintMethod: 'none', authorization: 'allow' },
    ])
    const { leader } = await createTeam(space, workspace, doc, current)
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_none'))
    const result = await callTool(ctx, member.agent, 'external_none', {})
    assert.equal(result.isError, false)
    assert.equal(result.content?.[0]?.text, 'original host logic')
  })
})

test('installing a plugin after team creation does not expose its registered tool until a new team', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    const doc = await document([fsTool()])
    const { text, leader } = await createTeam(space, workspace, doc, current)
    await ctx.plugin(await import(fsPlugin.href))
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(!ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_read'))
    const preview = await space.preview(text, workspace)
    const second = await space.create({ name: 'New external team', workspace, source: text, digest: preview.digest }, current)
    const secondMember = await space.hire(second, 'researcher', current)
    assert.ok(ctx.tools.getAll(secondMember.agent).some(tool => tool.name === 'external_read'))
  })
})

test('uninstalling a vendor plugin keeps the team usable while hiding the external tool', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    const fiber = await ctx.plugin(await import(fsPlugin.href))
    const doc = await document([fsTool()])
    const { leader } = await createTeam(space, workspace, doc, current)
    await fiber.dispose()
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(!ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_read'))
  })
})

test('a plugin update that changes the registered tool definition is refused', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    const fiber = await ctx.plugin(await import(fsPlugin.href))
    const doc = await document([fsTool()])
    const { leader } = await createTeam(space, workspace, doc, current)
    await fiber.dispose()
    await ctx.plugin(pluginWithTools([['external_read', 'changed implementation']]))
    await assert.rejects(() => space.hire(leader, 'researcher', current), error => {
      assert.equal(error.name, 'BlueprintError')
      assert.equal(error.code, 'EXTERNAL_TOOL_CHANGED')
      assert.match(error.message, /external_read/)
      return true
    })
  })
})

test('reserved names and unsupported external control declarations are refused before creation', async () => {
  await withTeam(async ({ ctx, space, workspace }) => {
    const cases = [
      [{ name: 'read', source: 'label', effect: 'read', constraintMethod: 'none', authorization: 'allow' }, 'EXTERNAL_TOOL_NAME_CONFLICT'],
      [{ name: 'external_process', source: 'label', effect: 'read', constraintMethod: 'subprocess', authorization: 'allow',
        io: { read: { mode: 'restricted', allow: [], ask: [], deny: [] }, write: { mode: 'restricted', allow: [], ask: [], deny: [] }, network: { mode: 'deny', default: 'deny' } } }, 'EXTERNAL_TOOL_CONTROL_UNSUPPORTED'],
      [{ name: 'external_ask', source: 'label', effect: 'read', constraintMethod: 'none', authorization: 'ask' }, 'EXTERNAL_TOOL_ASK_UNSUPPORTED'],
    ]
    for (const [entry, code] of cases) {
      const text = writeBlueprint(await document([entry]))
      await assert.rejects(() => space.preview(text, workspace), error => {
        assert.equal(error.name, 'BlueprintError')
        assert.equal(error.code, code)
        return true
      }, code)
    }
  })
})

test('deny hides an external tool without requiring io lanes', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await ctx.plugin(pluginWithTools([['external_denied', 'denied']]))
    const doc = await document([
      { name: 'external_denied', source: 'label', effect: 'read', constraintMethod: 'fs', authorization: 'deny' },
    ])
    const { leader } = await createTeam(space, workspace, doc, current)
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(!ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_denied'))
  })
})

test('a controlled external tool source that cannot be loaded is reported with its declaration path', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await ctx.plugin(pluginWithTools([['external_source_bad', 'unavailable source']]))
    const doc = await document([
      { name: 'external_source_bad', source: '@missing/not-installed-plugin', effect: 'read', constraintMethod: 'fs', authorization: 'allow',
        io: { read: { mode: 'restricted', allow: [], ask: [], deny: [] }, write: { mode: 'restricted', allow: [], ask: [], deny: [] }, network: { mode: 'deny', default: 'deny' } } },
    ])
    const { leader } = await createTeam(space, workspace, doc, current)
    await assert.rejects(() => space.hire(leader, 'researcher', current), error => {
      assert.equal(error.name, 'BlueprintError')
      assert.equal(error.code, 'EXTERNAL_TOOL_SOURCE_UNAVAILABLE')
      assert.equal(error.path, '$.externalTools[0].source')
      assert.match(error.message, /@missing\/not-installed-plugin/)
      return true
    })
  })
})

test('an external network tool is exposed only when the member network lane allows it', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await ctx.plugin(await import(webPlugin.href))
    const allow = structuredClone((await source()).data)
    allow.schemaVersion = 9
    for (const ceiling of allow.memberIoCeilings) ceiling.io.network = { mode: 'allow' }
    allow.externalTools = [{
      name: 'external_web', source: webPlugin.href, effect: 'network', constraintMethod: 'fs', authorization: 'allow',
      io: {
        read: { mode: 'restricted', allow: [], ask: [], deny: [] },
        write: { mode: 'restricted', allow: [], ask: [], deny: [] },
        network: { mode: 'allow' },
      },
    }]
    const preview = await space.preview(writeBlueprint(allow), workspace)
    const allowRole = preview.roles.find(role => role.id === 'researcher')
    assert.equal(allowRole.tools.find(tool => tool.name === 'external_web')?.access, 'allow')
    const allowLeader = await space.create({ name: 'Web allowed', workspace, source: writeBlueprint(allow), digest: preview.digest }, current)
    const allowMember = await space.hire(allowLeader, 'researcher', current)
    assert.ok(ctx.tools.getAll(allowMember.agent).some(tool => tool.name === 'external_web'))

    const deny = structuredClone((await source()).data)
    deny.schemaVersion = 9
    deny.externalTools = [{
      name: 'external_web', source: webPlugin.href, effect: 'network', constraintMethod: 'fs', authorization: 'allow',
      io: {
        read: { mode: 'restricted', allow: [], ask: [], deny: [] },
        write: { mode: 'restricted', allow: [], ask: [], deny: [] },
        network: { mode: 'allow' },
      },
    }]
    const denySource = writeBlueprint(deny)
    const denyPreview = await space.preview(denySource, workspace)
    const denyLeader = await space.create({ name: 'Web denied', workspace, source: denySource, digest: denyPreview.digest }, current)
    const denyMember = await space.hire(denyLeader, 'researcher', current)
    assert.ok(!ctx.tools.getAll(denyMember.agent).some(tool => tool.name === 'external_web'))
  })
})

test('a registered external write tool follows the member write lane', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await mkdir(join(workspace, 'out'))
    await ctx.plugin(await import(writePlugin.href))
    const doc = await document([{
      name: 'external_write', source: writePlugin.href, effect: 'write', constraintMethod: 'fs', authorization: 'allow',
      io: {
        read: { mode: 'restricted', allow: [], ask: [], deny: [] },
        write: { mode: 'restricted', allow: ['@WORKSPACE@/out'], ask: [], deny: [] },
        network: { mode: 'deny', default: 'deny' },
      },
    }])
    const { leader } = await createTeam(space, workspace, doc, current)
    const member = await space.hire(leader, 'operator', current)
    const allowed = await callTool(ctx, member.agent, 'external_write', { file_path: 'out/result.txt', content: 'ok' })
    assert.equal(allowed.isError, false, allowed.content?.[0]?.text)
    const denied = await callTool(ctx, member.agent, 'external_write', { file_path: 'src/result.txt', content: 'no' })
    assert.equal(denied.isError, true)
  })
})

test('a controlled external tool needs no native toolBindings row', async () => {
  await withTeam(async ({ ctx, space, workspace, current }) => {
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/allowed.txt'), 'allowed\n')
    await ctx.plugin(await import(fsPlugin.href))
    const doc = await document([fsTool()])
    delete doc.toolBindings
    const { leader } = await createTeam(space, workspace, doc, current)
    const member = await space.hire(leader, 'researcher', current)
    assert.ok(ctx.tools.getAll(member.agent).some(tool => tool.name === 'external_read'))
    const allowed = await callTool(ctx, member.agent, 'external_read', { file_path: 'src/allowed.txt' })
    assert.equal(allowed.isError, false, allowed.content?.[0]?.text)
  })
})
