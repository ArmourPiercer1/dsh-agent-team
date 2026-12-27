/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"team-space","evidence":["test:pass"],"tests":[
  ["v040-r51-team-space","Team creation, view and member recovery use the same durable links and preserve model choices across a host restart","Installed host sessions retain identity, roles and event history while passive reads never start agents","Work launch and message delivery do not repeat on replay, and revocation retires the old session tools"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { collaboration } from '../../../packages/runtime/src/composition/collaboration.ts'
import { teamCommands } from '../../../packages/runtime/src/composition/team-commands.ts'
import { mount as boot, source } from './team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'
import { newHome, requireHome } from '../support/home.mjs'

test('Team creation, view and member recovery use the same durable links and preserve model choices across a host restart', async () => {
  const home = await newHome('team-space'), workspace = await newHome('team-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map(k => [k, process.env[k]]))
  Object.assign(process.env, env)
  const current = () => true
  let ctx, controller, space, selected = 'one', models = ['one', 'two']
  let stop
  const mount = async () => {
    const active = await boot(home, workspace, { selected: () => selected, models: () => models })
    ctx = active.ctx
    controller = active.controller
    space = active.space
    stop = active.stop
  }
  try {
    const blueprint = await source()
    await mkdir(join(workspace, 'src'))
    await writeFile(join(workspace, 'src/notes.txt'), 'persisted team content')
    await mount()
    const input = { workspace, name: '示例团队', source: blueprint.source }
    const plan = await space.preview(input.source, workspace)
    const dispatch = teamCommands(space)
    const rpc = (action, data, live = current) => dispatch({ action, data }, live)
    const preview = await rpc('preview', { workspace, source: input.source })
    assert.equal(preview.digest, plan.digest)
    assert.equal(preview.roles.find(r => r.id === 'researcher').tools[0].name, 'read')
    const unsupported = input.source.replace('dsh.fs', 'uninstalled')
    await assert.rejects(rpc('preview', { workspace, source: unsupported }))
    await assert.rejects(rpc('create', { ...input, digest: plan.digest, source: unsupported }))
    await assert.rejects(rpc('preview', { workspace: home, source: input.source }))
    await assert.rejects(rpc('preview', { workspace, source: input.source }, () => false))
    const request = { ...input, digest: plan.digest }
    assert.equal((await space.list(workspace, current)).total, 0)
    assert.equal(controller.runtime.diagnostics().storesOpened, 0)
    await assert.rejects(space.create(request, () => false))
    await assert.rejects(space.create({ ...request, digest: 'wrong' }, current))
    assert.equal(controller.runtime.diagnostics().storesOpened, 0)
    const leader = await space.create(request, current)
    assert.equal(leader.channel.team().members.length, 0)
    const entry = leader.record.entry
    assert.deepEqual((await space.list(workspace, current)).items, [entry])
    await assert.rejects(space.hire(leader, 'unknown', current))
    const target = { team: entry.team, workspace }
    const recruit = { ...target, template: 'researcher', revision: 0 }
    await assert.rejects(rpc('hire', { ...recruit, member: 'outsider' }))
    await assert.rejects(rpc('hire', { ...recruit, revision: 1 }))
    await assert.rejects(rpc('hire', recruit, () => false))
    const [a, b] = await Promise.allSettled([rpc('hire', recruit), rpc('hire', recruit)])
    assert.equal([a, b].filter(r => r.status === 'fulfilled').length, 1)
    const listing = await rpc('show', target)
    assert.equal(listing.members.length, 1)
    assert.deepEqual(listing.events.map(e=>e.kind), ['create','team.create'])
    assert.equal(listing.events[0].member, listing.members[0].id)
    assert.ok(listing.events.every(e=>Number.isSafeInteger(e.at) && e.at>0))
    assert.equal(listing.events.some(e=>'result' in e || 'body' in e),false)
    assert.equal(listing.reviews.pendingCount, 0)
    assert.equal(listing.reviews.resolvedCount, 0)
    assert.equal(listing.samples.at(-1).active, 0)
    assert.equal(listing.samples.at(-1).waiting, 0)
    assert.equal(listing.roles.find(r => r.id === 'researcher').remaining, 0)
    assert.equal(listing.roles.find(r => r.id === 'operator').remaining, 1)
    await assert.rejects(rpc('hire', { ...recruit, revision: listing.revision }))
    const member = await space.open(entry, current, listing.members[0].id)
    assert.equal((a.value ?? b.value).member, member.channel.binding.member)
    const link = member.channel.binding
    const read = agent => callTool(ctx, agent, 'read', { file_path: 'src/notes.txt' })
    assert.match(JSON.stringify(await read(member.agent)), /persisted team content/)
    assert.ok((await read(leader.agent)).isError)
    assert.equal(leader.channel.team().members.length, 1)
    const status = await callTool(ctx, leader.agent, 'team_status', {})
    assert.equal(JSON.parse(status.value).members[0].id,link.member)
    assert.deepEqual(JSON.parse(status.value).pendingInbox, { host: 0, team: 0 })
    assert.ok((await callTool(ctx, member.agent, 'team_status', {})).isError)
    assert.equal(await space.open(entry, current, link.member), member)
    await assert.rejects(space.hire(member, 'researcher', current))
    await stop()
    selected = 'two'
    await mount()
    const data = await space.read(entry, current)
    assert.equal(data.record.state.members[0].id, link.member)
    const restored = await space.dashboard(entry,current)
    assert.deepEqual(restored.events,listing.events)
    assert.equal(restored.reviews.pendingCount,0)
    assert.equal(ctx.agents.get(entry.leaderSessionId), undefined)
    assert.equal(ctx.agents.get(link.sessionId), undefined)
    models = ['two']
    await assert.rejects(space.open(entry, current), /MODEL/)
    assert.equal(ctx.agents.get(entry.leaderSessionId), undefined)
    models = ['one', 'two']
    const [reopened, second] = await Promise.all([space.open(entry, current), space.open(entry, current)])
    assert.equal(reopened, second)
    assert.equal(reopened.agent.session.id, entry.leaderSessionId)
    assert.equal(reopened.record.plan.choices[0].model, 'one')
    assert.equal(ctx.agents.get(link.sessionId), undefined)
    await rpcAfterRestart()
    async function rpcAfterRestart() {
      const send = teamCommands(space)
      const identity = await send({ action: 'identify', data: { sessionId: link.sessionId } }, current)
      assert.equal(identity.member, link.member)
      const opened = await send({ action: 'open', data: { ...target, member: link.member } }, current)
      assert.equal(opened.sessionId, link.sessionId)
    }
    const resumed = await space.open(entry, current, link.member)
    assert.equal(resumed.agent.session.id, link.sessionId)
    assert.match(JSON.stringify(await read(resumed.agent)), /persisted team content/)
    const posts = []
    const post = (agent, text, live) => {
      assert.equal(live(), true)
      posts.push({ id:agent.session.id, text })
      return 'submitted'
    }
    const service = (agent) => collaboration(space, agent, agent.access.generation(), post)
    const owner = service(reopened)
    const recipient = service(resumed)
    assert.equal(recipient.assign, undefined)
    assert.equal(owner.finish, undefined)
    const assign = { member:link.member, prompt:'Read the documents', mode:'async' }
    const first = await owner.assign('invocation-1',assign)
    assert.equal(first.status,'acknowledged')
    assert.equal((await owner.assign('invocation-1',assign)).status,'existing')
    assert.equal(posts.length,1)
    assert.equal(posts[0].id,link.sessionId)
    assert.match(posts[0].text,/Read the documents/)
    const progress = recipient.report('invocation-2','reading')
    assert.equal(progress.sender,link.member)
    assert.equal(posts.length,1)
    await assert.rejects(recipient.finish('invocation-3','different','invalid'))
    const outcome = await recipient.finish('invocation-4',first.work,'examined')
    assert.equal(outcome.status,'finished')
    assert.equal(owner.result(first.work).result,'examined')
    assert.equal(recipient.result(first.work).result,'examined')
    const sent = await owner.send('invocation-5',link.member,'one more')
    assert.equal(sent.status,'queued')
    assert.equal(posts.length,1)
    let delivered
    for (const deadline = Date.now() + 3000; Date.now() < deadline;) {
      delivered = recipient.inbox(0).messages.find(message => message.id === sent.id)
      if (delivered?.status === 'delivered') break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.equal(delivered?.status,'delivered')
    assert.equal((await owner.send('invocation-5',link.member,'one more')).status,'delivered')
    assert.equal(posts.length,1)
    const currentAccess = resumed.access.generation()
    await assert.rejects(owner.change(link.member,'team_revoke_permission',{
      expectedRevision:currentAccess.binding.context.revision, key:currentAccess.binding.key, action:'read', value:{allow:['.']},
    }))
    assert.equal(currentAccess.allowed(),true)
    const commands = teamCommands(space)
    const change = { key:currentAccess.binding.key, action:'read', value:{allow:[]},
      expectedRevision:currentAccess.binding.context.revision }
    const command = { action:'change', data:{...target, member:link.member, change} }
    await assert.rejects(commands(command,()=>false))
    await assert.rejects(commands({...command,data:{...command.data,actor:'user'}},current))
    const changed = await commands(command,current)
    assert.equal(changed.status,'applied',changed.reason)
    assert.equal(currentAccess.signal.aborted,true)
    assert.equal(currentAccess.allowed(),false)
    assert.ok((await read(resumed.agent)).isError)
    assert.equal((await commands(command,current)).status,'refused')
    await assert.rejects(space.open({ ...entry, workspace: home }, current))
    await assert.rejects(space.open(entry, current, 'unknown'))
  } finally {
    try { await stop?.() } finally {
      for (const [k, value] of Object.entries(saved)) if (value === undefined) delete process.env[k]; else process.env[k] = value
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
