/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"session-access","evidence":["test:pass"],"tests":[
  ["v040-r51-session-access","Team opens only the current durable generation in a real host session and resumes it without broadening","Activation, permission generation and released tool ownership agree on the same host agent"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from 'yaml'
import { writeBlueprint, decodeBlueprint } from '@dsh-agent-team/domain'
import { createMembership } from '../../../packages/runtime/src/composition/membership.ts'
import { createAgent, resumeAgent } from '../../../packages/runtime/src/composition/agents.ts'
import { closedBinding } from '../../../packages/runtime/src/composition/team-policy.ts'
import { createSessionAccess } from '../../../packages/runtime/src/composition/session-access.ts'
import { startTeam } from '../../../packages/runtime/src/composition/team.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'
import { installHost, addWorkspace, callTool } from '../ordinary/host.mjs'
import { newHome, requireHome } from '../support/home.mjs'

async function source() {
  const text = await readFile(new URL('../cases/two-members.v7.yaml', import.meta.url), 'utf8')
  const config = parse(text.split('---')[1])
  const binding = config.toolBindings[0]
  binding.owner = 'dsh.fs'
  binding.name = 'read'
  binding.execution.executionBoundary = 'trusted-host'
  config.toolBindings = [binding]
  for (const ceiling of config.memberIoCeilings) delete ceiling.toolRestrictions
  return decodeBlueprint(writeBlueprint(config))
}

test('Team opens only the current durable generation in a real host session and resumes it without broadening', async () => {
  const home = await newHome('team-access'), workspace = await newHome('access-work')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home,'.agents') }
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  Object.assign(process.env, env)
  let controller, ctx, leader, member, access
  try {
    ctx = new (load('@deepseek-ai/cordis').Context)()
    const blueprint = await source()
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/notes.txt'), 'member-only test')
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    controller = startTeam(ctx, { home })
    const status = await controller.ready
    assert.equal(status.state, 'ready', status.startupError?.message)
    let { runtime, registration } = controller
    const team = randomUUID(), lead = randomUUID(), worker = randomUUID()
    const choice = { provider: 'loopback', model: 'none' }
    const options = sessionId => ({
      sessionId, cwd: workspace, agentOptions: choice, binding: a => closedBinding(a, team),
    })
    leader = await createAgent(ctx, registration, () => undefined, options(lead))
    const { store } = runtime.startTask(lead, 'initialize')
    const { instanceId, repository } = store
    const fresh = new Set([lead])
    const membership = createMembership(repository, { sessionId: lead, instanceId }, {
      current: () => ctx.agents.get(lead) === leader.agent, wasJustCreated: id => fresh.has(id),
    })
    membership.createLeader({ team, member: 'lead', templates: ['researcher'], commandId: 'lead', limit: 2 })
    member = await createAgent(ctx, registration, () => undefined, options(worker))
    fresh.add(worker)
    membership.createMember({ sessionId: worker, member: 'researcher-1', template: 'researcher', commandId: 'hire' })
    fresh.clear()
    const read = async agent => callTool(ctx, agent, 'read', { file_path: 'src/notes.txt' })
    assert.ok((await read(member.agent)).isError)
    assert.equal(member.guard.allows(member.agent, choice), false)
    let generation
    const { defineTool } = load('@deepseek-ai/dsh-tools')
    function activate(managed, store) {
      const link = store.repository.transaction(tx => tx.binding(worker))
      return createSessionAccess({
        host: ctx, repository: store.repository, managed, registration, routes: [choice], current: () => true,
        scope: { link, workspace, template: 'researcher', blueprint, webAvailable: false },
        definitions: active => {
          generation = active
          return [defineTool({
            name: 'team_status', description: 'Inspect own status', parameters: {},
            output: { schema: { type: 'string' }, render: (_, output) => [{ type: 'text', text: output }] },
            execute: async () => active.allowed() ? 'ok' : 'paused',
          })]
        },
      })
    }
    access = activate(member, store)
    const start = await access.recover()
    assert.equal(start.status, 'applied', start.reason)
    assert.equal(member.guard.allows(member.agent, choice), true)
    assert.equal(access.ready(), true)
    assert.equal((await callTool(ctx, member.agent, 'team_status', {})).value, 'ok')
    assert.match(JSON.stringify(await read(member.agent)), /member-only test/)
    assert.ok((await read(leader.agent)).isError)
    const prior = generation
    const replacing = access.replace({ expectedRevision: start.revision,
      value: { open: true, overrides: [{ key: prior.binding.key, instance: { read: { allow: [] } } }] },
      intent: { action: 'restrict' },
    })
    assert.equal(prior.allowed(), false)
    const restricted = await replacing
    assert.equal(restricted.status, 'applied', restricted.reason)
    assert.ok(restricted.generation > start.generation)
    assert.equal(prior.signal.aborted, true)
    assert.ok((await read(member.agent)).isError)
    assert.equal((await callTool(ctx, member.agent, 'team_status', {})).value, 'ok')
    await access.stop()
    assert.equal(generation.allowed(), false)
    await leader.dispose()
    await controller.stop()
    await ctx.fiber.dispose()
    ctx = new (load('@deepseek-ai/cordis').Context)()
    await installHost(ctx, home, 'http://127.0.0.1:1', { delegates: [] })
    await addWorkspace(ctx, workspace)
    controller = startTeam(ctx, { home })
    assert.equal((await controller.ready).state, 'ready')
    runtime = controller.runtime
    registration = controller.registration
    member = await resumeAgent(ctx, registration, () => undefined, options(worker))
    const opened = runtime.restore(worker, instanceId)
    assert.notEqual(opened.store, store)
    assert.equal(opened.store.instanceId, instanceId)
    assert.equal(runtime.restore(worker, instanceId).store, opened.store)
    assert.equal(runtime.diagnostics().storesOpened, 1)
    assert.equal(opened.binding.member, 'researcher-1')
    assert.throws(() => runtime.restore(worker, randomUUID()))
    assert.throws(() => runtime.startTask(worker, 'initialize'))
    assert.throws(() => runtime.startTask(worker, 'new-team'))
    access = activate(member, opened.store)
    const recovered = await access.recover()
    assert.equal(recovered.status, 'applied', recovered.reason)
    assert.ok(recovered.generation > restricted.generation)
    assert.ok((await read(member.agent)).isError)
    assert.equal((await callTool(ctx, member.agent, 'team_status', {})).value, 'ok')
  } finally {
    try {
      await access?.stop()
      await member?.dispose()
      await leader?.dispose()
      await controller?.stop()
      await ctx?.fiber.dispose()
    } finally {
      for (const [k, value] of Object.entries(saved)) if (value === undefined) delete process.env[k]; else process.env[k] = value
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
