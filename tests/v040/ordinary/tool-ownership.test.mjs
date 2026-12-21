/* v040-scenarios
[{"group":"ordinary","product":"guard","host":"rc31","backend":"none","owner":"shared-team-tools","variant":"tool-ownership","evidence":["test:pass"],"tests":[["v040-agent-owned-tools","Team pins collaboration tools to one agent while ordinary guard and inherited tools stay isolated","Real rc31 dispatch accepts exactly the registered Team definition, keeps read working and rejects cross-session, stale, duplicate, native-name and Guard attempts."]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { compilePolicy } from '@dsh-agent-team/policy'
import { registerPreset } from '@dsh-agent-team/dsh-adapter'
import { newHome, requireHome } from '../support/home.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace, callTool } from './host.mjs'

const readKey = Object.freeze({ source: 'native', owner: 'dsh-agent-team', name: 'read' })

function bindingFor(agent, product, file) {
  const workspace = agent.session.header.cwd
  const subject = product === 'guard'
    ? { host: 'rc31', session: agent.session.id, generation: 1, product }
    : { host: 'rc31', session: agent.session.id, generation: 1, product, teamRoot: join(workspace, '.team'), role: 'leader' }
  const context = { subject, workspace, revision: 1 }
  const compiled = compilePolicy({
    context, backend: 'landlock',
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

test('Team pins collaboration tools to one agent while ordinary guard and inherited tools stay isolated', async () => {
  const home = await newHome('tool-ownership')
  const workspace = join(home, 'workspace')
  const ctx = new (load('@deepseek-ai/cordis').Context)()
  const agents = []
  let team, guard
  try {
    await mkdir(workspace)
    await writeFile(join(workspace, 'note.txt'), 'native text')
    const observer = { delegates: [] }
    await installHost(ctx, home, 'http://127.0.0.1:1', observer)
    await addWorkspace(ctx, workspace)
    team = await registerPreset(ctx, 'team', () => false)
    guard = await registerPreset(ctx, 'guard')
    const { defineTool } = load('@deepseek-ai/dsh-tools')
    let calls = 0
    const create = (name, text) => defineTool({
      name, description: 'Wait for a team update', parameters: {},
      output: { schema: { type: 'string' }, render: (_input, output) => [{ type: 'text', text: output }] },
      execute: async () => { calls++; return text },
    })
    async function start(registration, definitions, admit) {
      const product = registration === team ? 'team' : 'guard'
      const created = await ctx.agents.create({
        sessionId: randomUUID(), agentOptions: { provider: 'loopback', model: 'none' },
        meta: { cwd: workspace, agentPreset: registration.id },
        async setup(scope, agent) {
          await registration.setup(scope, agent, current => ({
            ...bindingFor(current, product, 'note.txt'),
            ...(definitions && { teamTools: definitions }),
            ...(admit && { admit }),
          }))
        },
      })
      agents.push(created)
      await ctx.workspaceRegistry.list().find(item => item.path === workspace).attachSession(created.agent.session.id)
      return created.agent
    }
    const original = create('wait_agent', 'leader')
    const defs = [original]
    let open = false
    const leader = await start(team, defs, () => open)
    const sibling = await start(team)
    const ordinary = await start(guard)
    defs.length = 0
    assert.equal(team.owns(leader), true)
    assert.equal(ctx.tools.get('wait_agent', leader), original)
    assert.deepEqual(ctx.tools.getAll(leader).map(x => x.name).sort(), ['read', 'wait_agent'])
    assert.ok((await callTool(ctx, leader, 'wait_agent', {})).isError)
    assert.ok((await callTool(ctx, leader, 'read', { file_path: 'note.txt' })).isError)
    assert.equal(calls, 0)
    open = true
    assert.equal((await callTool(ctx, leader, 'wait_agent', {})).value, 'leader')
    assert.equal(calls, 1)
    for (const agent of [sibling, ordinary]) {
      assert.equal(ctx.tools.get('wait_agent', agent), undefined)
      assert.ok((await callTool(ctx, agent, 'wait_agent', {})).isError)
    }
    const read = await callTool(ctx, leader, 'read', { file_path: 'note.txt' })
    assert.equal(read.isError, false)
    assert.match(JSON.stringify(read), /native text/)
    await assert.rejects(start(guard, [original]))
    await assert.rejects(start(team, [create('read', 'shadow')]))
    await assert.rejects(start(team, [original, original]))
    assert.equal(calls, 1)
    assert.equal(guard.owns(ordinary), true)
    open = false
    assert.ok((await callTool(ctx, leader, 'wait_agent', {})).isError)
    const closing = team.retire(leader)
    assert.equal(team.owns(leader), false)
    await Promise.all([closing, team.retire(leader)])
    assert.equal(ctx.tools.get('wait_agent', leader), undefined)
    const release = leader.ctx.tools.register(create('wait_agent', 'different'))
    try {
      assert.ok((await callTool(ctx, leader, 'wait_agent', {})).isError)
      assert.equal(calls, 1)
    } finally { release() }
    await team.dispose()
    team = await registerPreset(ctx, 'team', () => false)
    const renewed = await start(team, [create('wait_agent', 'renewed')])
    assert.equal((await callTool(ctx, renewed, 'wait_agent', {})).value, 'renewed')
    assert.ok((await callTool(ctx, leader, 'wait_agent', {})).isError)
    assert.equal(calls, 2)
    assert.deepEqual(observer.delegates, [])
    // Preserve failure evidence even when registration never completed.
    // Inject disposer failures at the service boundary of this disposable host.
    for (const method of ['register', 'restrict']) {
      const target = await start(team)
      await team.retire(target)
      const api = target.ctx.tools
      const originalRelease = api[method]
      const stops = []
      api[method] = function (...args) {
        const stop = Reflect.apply(originalRelease, api, args)
        return () => {
          stop()
          stops.push(args[0].name ?? 'visibility')
          throw new Error('test release failure')
        }
      }
      try {
        const defs = [create('team_probe', 'probe')]
        if (method === 'register') defs.push(create('team_second', 'extra'), defs[0])
        const attach = () => team.attach(target, () => ({
          ...bindingFor(target, 'team', 'note.txt'), teamTools: defs,
        }))
        if (method === 'register') assert.throws(attach)
        else attach()
        await assert.rejects(team.retire(target), /managed release incomplete/)
        await assert.rejects(team.retire(target), /managed release incomplete/)
        assert.deepEqual(stops, method === 'register' ? ['team_second', 'team_probe'] : ['visibility'])
        assert.equal(team.owns(target), false)
        assert.equal(ctx.tools.get('team_probe', target), undefined)
      } finally {
        api[method] = originalRelease
      }
    }
    const unclean = team
    team = undefined
    await assert.rejects(unclean.dispose(), /managed release incomplete/)
  } finally {
    try {
      for (const item of agents.reverse()) await item.dispose()
      await guard?.dispose()
      await team?.dispose()
    } finally {
      await ctx.fiber.dispose()
      await rm(await requireHome(home), { recursive: true })
    }
  }
})
