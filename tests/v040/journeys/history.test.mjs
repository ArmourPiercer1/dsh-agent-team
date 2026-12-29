/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"history","evidence":["test:pass"],"tests":[
  ["v040-r61-history","Restart preserves every Team while restoring only the explicitly opened session","Paginated directory and visible details stay passive, repeated open reuses one agent, and unopened Teams remain unchanged across another restart"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import { join } from 'node:path'
import { mount as boot, source } from '../host/team-kit.mjs'
import { newHome, requireHome } from '../support/home.mjs'

const COUNT = 21

function watch(agents, calls) {
  return new Proxy(agents, {
    get(target, key) {
      const member = Reflect.get(target, key, target)
      if (typeof member !== 'function') return member
      return (...args) => {
        if (key === 'create' || key === 'resume')
          calls.push({ method: key, sessionId: args[0].resumeSessionId ?? args[0].sessionId })
        return Reflect.apply(member, target, args)
      }
    },
  })
}

test('Restart preserves every Team while restoring only the explicitly opened session', async () => {
  const home = await newHome('history'),
    workspace = await newHome('history-project')
  const env = { HOME: home, DSH_HOME: home, TMPDIR: home, DSH_AGENTS_HOME: join(home, '.agents') }
  const saved = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]))
  Object.assign(process.env, env)
  const current = () => true
  let host,
    calls = [],
    discoveries = [],
    teams = [],
    ids = []
  const start = async () => {
    calls = []
    discoveries = []
    host = await boot(home, workspace, {
      decorate: (agents) => watch(agents, calls),
      models: () => {
        discoveries.push(true)
        return ['one']
      },
    })
  }
  const live = () => ids.filter((id) => host.ctx.agents.get(id) !== undefined)
  const scan = async () => {
    const first = await host.space.list(workspace, current)
    assert.equal(first.items.length, 20)
    assert.equal(first.total, COUNT)
    assert.notEqual(first.nextAfter, null)
    const items = [...first.items]
    let after = first.nextAfter
    while (after !== null) {
      assert.ok(items.length < COUNT, 'duplicate pagination cursor')
      const page = await host.space.list(workspace, current, after)
      assert.equal(page.total, COUNT)
      items.push(...page.items)
      after = page.nextAfter
    }
    assert.deepEqual(
      items,
      teams.map((team) => team.entry),
    )
    assert.equal(new Set(items.map((entry) => entry.team)).size, COUNT)
  }
  const inspect = async (team) => {
    const view = await host.space.dashboard({ workspace, team: team.entry.team }, current)
    assert.equal(view.team, team.entry.team)
    assert.equal(view.name, team.entry.name)
    assert.equal(view.leaderSessionId, team.entry.leaderSessionId)
    assert.deepEqual(
      view.members.map((member) => member.id),
      team.members.map((member) => member.id),
    )
    const stable = { ...view }
    delete stable.samples
    delete stable.sampledAt
    return stable
  }
  try {
    await start()
    const blueprint = await source(2)
    const { digest } = await host.space.preview(blueprint.source, workspace)
    for (let index = 0; index < COUNT; index += 1) {
      const leader = await host.space.create(
        {
          workspace,
          name: `History team ${index + 1}`,
          source: blueprint.source,
          digest,
        },
        current,
      )
      const members = []
      if ([0, 5, 10, COUNT - 1].includes(index)) {
        const member = await host.space.hire(leader, 'researcher', current)
        members.push({ id: member.channel.binding.member, sessionId: member.agent.session.id })
      }
      teams.push({ entry: leader.record.entry, members })
    }
    ids = teams.flatMap((team) => [
      team.entry.leaderSessionId,
      ...team.members.map((member) => member.sessionId),
    ])
    await host.stop()
    await start()
    await scan()
    const baseline = new Map()
    for (const team of teams) baseline.set(team.entry.team, await inspect(team))
    assert.equal(calls.length, 0)
    assert.equal(discoveries.length, 0)
    assert.deepEqual(live(), [])
    const chosen = teams.at(-1),
      target = { workspace, team: chosen.entry.team }
    const opened = await host.space.open(target, current)
    assert.ok(calls.length === 1 && calls[0].method === 'resume')
    assert.deepEqual([...new Set(calls.map((call) => call.sessionId))], [chosen.entry.leaderSessionId])
    assert.equal(opened.agent.session.id, chosen.entry.leaderSessionId)
    assert.deepEqual(live(), [chosen.entry.leaderSessionId])
    assert.equal(discoveries.length, 1)
    const issued = calls.length
    assert.equal(await host.space.open(target, current), opened)
    assert.equal(calls.length, issued)
    assert.equal(discoveries.length, 1)
    await host.stop()
    await start()
    assert.deepEqual(live(), [])
    await scan()
    for (const team of teams) {
      if (team !== chosen) assert.deepEqual(await inspect(team), baseline.get(team.entry.team))
    }
    assert.equal(calls.length, 0)
    assert.equal(discoveries.length, 0)
  } finally {
    try {
      await host?.stop()
    } finally {
      for (const [key, value] of Object.entries(saved))
        if (value === undefined) delete process.env[key]
        else process.env[key] = value
      for (const dir of [workspace, home]) await rm(await requireHome(dir), { recursive: true })
    }
  }
})
