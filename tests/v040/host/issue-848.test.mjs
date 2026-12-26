/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"issue-848","evidence":["test:pass"],"tests":[
  ["v040-r848-headless-owner","A normal headless session gets owner-equivalent Team controls and delivery","A normal session calls team_owner to add a workspace, preview/create a Team, deliver work to its Leader, await the reply, hire and archive a member; Team agents cannot see the tool"],
  ["v040-r848-no-implicit-owner","The owner tool is not registered without the headless profile","A standard session on a host without the headless profile receives no team_owner tool"],
  ["v040-r848-headless-cli","A one-shot headless session creates and drives a Team through team_owner","An installed headless profile offers team_owner to the normal model; the model adds a workspace, previews and creates a Team, delivers a prompt to the Leader and receives its reply"]]}]
*/
import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { buildProduct } from '../../../scripts/v040/build.mjs'
import { RC31_HOST } from '../../paths.mjs'
import { serveModel } from '../support/model-stream.mjs'
import { newHome, requireHome } from '../support/home.mjs'
import {
  headlessEnvironment, headlessObserverPatch, headlessObserverSource, prepareHeadlessHome, unlockTree,
} from '../fixtures/headless-profile.mjs'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { source, withTeam } from './team-kit.mjs'
import { callTool, createAgent } from '../ordinary/host.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

function parse(result) {
  assert.equal(result.isError, false, JSON.stringify(result))
  const text = result.content?.find(block => block.type === 'text')?.text
  assert.equal(typeof text, 'string', 'team_owner must return JSON text')
  return JSON.parse(text)
}

function adapter(replies) {
  const { LlmAdapter } = load('@deepseek-ai/dsh-llm')
  const calls = []
  class ReplyAdapter extends LlmAdapter {
    async listModels(provider) {
      return [{ provider, id: 'one', name: 'One', inputModalities: ['text'] }]
    }
    async *stream({ provider, model, sessionId }) {
      const index = calls.filter(call => call.sessionId === sessionId).length
      calls.push({ provider, model, sessionId })
      const text = replies(sessionId, index)
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: text.length } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  return { adapter: new ReplyAdapter(), calls }
}

test('A normal headless session gets owner-equivalent Team controls and delivery', async () => {
  await withTeam(async ({ ctx, workspace, leader, member }) => {
    const ordinary = await createAgent(ctx, workspace, 'standard')
    const run = (action, data) => callTool(ctx, ordinary.agent, 'team_owner', { action, data })
    assert.ok(ctx.tools.getAll(ordinary.agent).some(tool => tool.name === 'team_owner'))
    assert.equal(ctx.tools.get('team_owner', leader.agent), undefined)
    assert.equal(ctx.tools.get('team_owner', member.agent), undefined)
    const definition = ctx.tools.get('team_owner', ordinary.agent)
    assert.equal(typeof definition?.execute, 'function')
    await assert.rejects(
      () => definition.execute({ action: 'workspaces' }, { agent: leader.agent, signal: new AbortController().signal }),
      /Team owner unavailable for this session/,
    )

    const side = join(workspace, 'added-side')
    await mkdir(side)
    assert.equal(parse(await run('workspace-add', { path: side })).path, side)
    assert.ok(parse(await run('workspaces', {})).some(entry => entry.path === side))

    const project = structuredClone((await source()).data)
    const blueprint = writeBlueprint(project)
    const { adapter: model, calls } = adapter(() => 'LEADER_REPLY')
    ctx.llm.registerAdapter(['local'], model)

    const preview = parse(await run('preview', { source: blueprint, workspace }))
    assert.equal(typeof preview.digest, 'string')
    const created = parse(await run('create', {
      workspace, name: 'Headless owner team', source: blueprint, digest: preview.digest,
    }))
    assert.equal(typeof created.team, 'string')
    assert.equal(ctx.agents.get(created.sessionId)?.session.id, created.sessionId)

    const initial = parse(await run('show', { workspace, team: created.team }))
    assert.equal(initial.members.length, 0)
    const hired = parse(await run('hire', {
      workspace, team: created.team, template: 'researcher', revision: initial.revision,
    }))
    assert.equal(typeof hired.member, 'string')
    const afterHire = parse(await run('show', { workspace, team: created.team }))
    assert.equal(afterHire.members[0].id, hired.member)

    const delivered = parse(await run('deliver', {
      workspace, team: created.team, prompt: 'Summarize the team state.', wait: true,
    }))
    assert.equal(delivered.sessionId, created.sessionId)
    assert.equal(delivered.role, 'leader')
    assert.equal(delivered.reply, 'LEADER_REPLY')
    const firstLeaderCalls = calls.filter(call => call.sessionId === created.sessionId).length
    assert.equal(firstLeaderCalls, 1)
    assert.equal(calls[0].provider, 'local')
    assert.equal(calls[0].model, 'one')

    const queued = parse(await run('deliver', {
      workspace, team: created.team, prompt: 'Second Team task.', wait: false,
    }))
    assert.equal(queued.status, 'submitted')
    const awaited = parse(await run('await', { workspace, team: created.team }))
    assert.equal(awaited.status, 'idle')
    assert.equal(awaited.reply, 'LEADER_REPLY')
    assert.ok(calls.filter(call => call.sessionId === created.sessionId).length >= 2)

    const archived = parse(await run('member-life', {
      workspace, team: created.team, member: hired.member, operation: 'archive',
      revision: afterHire.revision, requestId: 'headless-archive-1',
    }))
    assert.equal(archived.status, 'ARCHIVED')
    assert.equal(parse(await run('show', {
      workspace, team: created.team,
    })).members.find(item => item.id === hired.member).status, 'ARCHIVED')
  }, { headless: true })
})

test('The owner tool is not registered without the headless profile', async () => {
  await withTeam(async ({ ctx, workspace }) => {
    const ordinary = await createAgent(ctx, workspace, 'standard')
    assert.equal(ctx.tools.get('team_owner', ordinary.agent), undefined)
  })
})


const CLI = fileURLToPath(new URL('../../../' + RC31_HOST.treeRel + '/apps/cli/lib/bin.js', import.meta.url))

function latestToolResult(body) {
  const messages = Array.isArray(body?.messages) ? body.messages : []
  for (let index = messages.length - 1; index >= 0; index--) {
    const content = messages[index]?.content
    if (!Array.isArray(content)) continue
    for (let part = content.length - 1; part >= 0; part--) {
      const item = content[part]
      if (item?.type !== 'tool_result') continue
      const text = Array.isArray(item.content)
        ? item.content.filter(block => block?.type === 'text').map(block => block.text).join('')
        : ''
      return { text, isError: item.is_error === true }
    }
  }
  return undefined
}

test('A one-shot headless session creates and drives a Team through team_owner', { timeout: 120_000 }, async () => {
  const artifacts = await newHome('issue-848-build')
  const home = await newHome('issue-848-home')
  const workspace = await newHome('issue-848-workspace')
  const project = structuredClone((await source()).data)
  const blueprint = writeBlueprint(project)
  let built
  let server
  try {
    built = await buildProduct('team', artifacts)
    await prepareHeadlessHome(home)
    await mkdir(workspace, { recursive: true })
    execFileSync(process.execPath, [
      CLI, 'plugin', '--profile', 'headless', 'add', '--offline', '--ignore-scripts', built.archive,
    ], { cwd: home, env: headlessEnvironment(home), encoding: 'utf8', stdio: 'pipe', timeout: 90_000, maxBuffer: 8 * 1024 * 1024 })
    const observer = join(home, 'headless-observer.mjs')
    await writeFile(observer, headlessObserverSource)
    await writeFile(join(home, 'profiles', 'headless', 'cordis.patch.yml'), headlessObserverPatch(observer))

    const seen = { rootTools: [], leaderReplies: 0 }
    let rootStep = 0
    let lastResult
    const decide = (body) => {
      const names = Array.isArray(body.tools) ? body.tools.map(tool => tool.name) : []
      const isRoot = names.includes('team_owner') && !names.some(name => name.startsWith('team_') && name !== 'team_owner')
      if (!isRoot) {
        if (names.some(name => name.startsWith('team_') && name !== 'team_owner')) {
          seen.leaderReplies++
          return [{ type: 'text', text: 'LEADER_REPLY' }]
        }
        return [{ type: 'text', text: 'title fixture' }]
      }
      if (rootStep === 0) seen.rootTools = names
      const result = latestToolResult(body)
      lastResult = result
      const step = rootStep++
      const tool = (id, name, input) => [{ type: 'tool_use', id, name, input }]
      if (step === 0) return tool('root-1', 'team_owner', { action: 'workspace-add', data: { path: workspace } })
      if (step === 1) return tool('root-2', 'team_owner', { action: 'preview', data: { source: blueprint, workspace } })
      if (step === 2) {
        if (!result || result.isError) throw new Error('workspace-add/preview failed: ' + JSON.stringify(result))
        const preview = JSON.parse(result.text)
        if (typeof preview.digest !== 'string') throw new Error('preview returned no digest')
        return tool('root-3', 'team_owner', { action: 'create', data: { workspace, name: 'Headless 848 Team', source: blueprint, digest: preview.digest } })
      }
      if (step === 3) {
        if (!result || result.isError) throw new Error('create failed: ' + JSON.stringify(result))
        const created = JSON.parse(result.text)
        if (typeof created.team !== 'string') throw new Error('create returned no team')
        return tool('root-4', 'team_owner', { action: 'deliver', data: { workspace, team: created.team, prompt: 'Return the Leader reply for issue 848.', wait: true } })
      }
      if (step === 4) {
        if (!result || result.isError) throw new Error('deliver failed: ' + JSON.stringify(result))
        const delivered = JSON.parse(result.text)
        const ok = delivered.reply === 'LEADER_REPLY' && delivered.role === 'leader'
        return [{ type: 'text', text: ok ? 'HEADLESS_848_OK' : 'HEADLESS_848_FAIL' }]
      }
      throw new Error('unexpected root step ' + step)
    }

    server = createServer(async (request, response) => {
      const chunks = []
      for await (const chunk of request) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
      const raw = Buffer.concat(chunks)
      try {
        const body = JSON.parse(raw.toString('utf8'))
        const blocks = decide(body)
        const replay = { url: request.url, method: request.method, async *[Symbol.asyncIterator]() { yield raw } }
        await serveModel(replay, response, () => blocks, () => {})
      } catch (error) {
        seen.prepareError = String(error?.stack ?? error)
        response.writeHead(500, { 'content-type': 'application/json' })
        response.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'fixture model failed' } }))
      }
    })
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const receiver = 'http://127.0.0.1:' + server.address().port
    const child = spawn(process.execPath, [CLI, '--profile', 'headless', 'Create and drive a Team for issue 848.'], {
      cwd: home, stdio: ['ignore', 'pipe', 'pipe'],
      env: {
        ...headlessEnvironment(home), DEEPSEEK_API_KEY: 'fixture',
        DEEPSEEK_BASE_URL: receiver, DEEPSEEK_SEARCH_BASE_URL: receiver,
      },
    })
    let output = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { output += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { output += chunk })
    const complete = once(child, 'close')
    const killer = setTimeout(() => child.kill('SIGKILL'), 90_000)
    const [code, signal] = await complete
    clearTimeout(killer)
    assert.deepEqual([code, signal], [0, null], 'headless CLI must exit cleanly:\n' + output + '\n' + JSON.stringify(seen))
    assert.match(output, /HEADLESS_848_OK/, output + '\n' + JSON.stringify(seen) + '\n' + (lastResult?.text ?? ''))
    assert.ok(seen.rootTools.includes('team_owner'), 'normal headless session must receive team_owner')
    assert.ok(seen.rootTools.includes('wait_agent'), 'the host wait_agent must be present so Team shadows its scoped tool')
    assert.equal(seen.prepareError, undefined)
    assert.equal(seen.leaderReplies, 1)
    assert.equal(rootStep, 5)
    const observed = /HEADLESS_TEAM (\{.*\})/.exec(output)
    assert.ok(observed, 'headless observer output missing')
    assert.equal(JSON.parse(observed[1]).webServer, false)
  } finally {
    if (server?.listening) await new Promise(resolve => server.close(resolve))
    for (const dir of [home, workspace, artifacts]) {
      try {
        const resolved = await requireHome(dir)
        await unlockTree(resolved)
        await rm(resolved, { recursive: true, force: true })
      } catch {}
    }
    if (built) for (const dir of [join(built.root, 'dist'), built.root, artifacts]) {
      await chmod(dir, 0o700).catch(() => {})
    }
  }
})
