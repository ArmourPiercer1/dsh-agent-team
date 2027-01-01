/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"P5.2","variant":"managed-catalog","evidence":["test:pass"],"tests":[
  ["p5-managed-fixed-catalog","The managed collaboration catalog is fixed and resolves per executing Agent","Two Agents share one fixed Guard collaboration catalog; missing, revoked and blocked agents fail closed; no effectful or later-slice tools are present"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import {
  MANAGED_COLLABORATION_TOOL_NAMES,
  managedTeamDefinitions,
} from '../../../packages/tools/src/tools.ts'

function operations(id, calls) {
  return {
    status: () => ({ agent: id }),
    readResult: (handle, offset) => ({ agent: id, handle, offset }),
    inbox: after => ({ agent: id, after }),
    assign: async (callId, input) => ({ agent: id, callId, ...input }),
    result: work => ({ agent: id, work }),
    send: async (callId, member, body) => {
      calls.push({ agent: id, callId, member, body })
      return { agent: id, member, body }
    },
    report: (callId, text) => ({ agent: id, callId, text }),
    finish: async (callId, work, result) => ({ agent: id, callId, work, result }),
  }
}

function setup() {
  const calls = []
  const agents = {
    a: { id: 'agent-a' },
    b: { id: 'agent-b' },
    blocked: { id: 'agent-blocked' },
  }
  const enabled = { a: true, b: true, blocked: false }
  const live = new Set([agents.a, agents.b, agents.blocked])
  const permitted = {
    a: new Set(MANAGED_COLLABORATION_TOOL_NAMES),
    b: new Set(MANAGED_COLLABORATION_TOOL_NAMES),
    blocked: new Set(MANAGED_COLLABORATION_TOOL_NAMES),
  }
  const members = new Map()
  for (const key of ['a', 'b', 'blocked']) {
    members.set(agents[key], {
      operations: operations(key, calls),
      allowed: () => enabled[key],
      permits: tool => permitted[key].has(tool),
    })
  }
  const definitions = managedTeamDefinitions(agent => live.has(agent) ? members.get(agent) : undefined, definition => definition)
  const byName = new Map(definitions.map(definition => [definition.name, definition]))
  return { calls, agents, enabled, live, permitted, members, definitions, byName }
}

test('The managed collaboration catalog is fixed and resolves per executing Agent', async () => {
  const { calls, agents, enabled, live, permitted, members, definitions, byName } = setup()
  assert.deepEqual(new Set(definitions.map(definition => definition.name)), new Set(MANAGED_COLLABORATION_TOOL_NAMES))
  for (const absent of ['team_shell_ask', 'wait_agent', 'team_create_member', 'team_member_permissions', 'team_grant_permission']) {
    assert.equal(byName.has(absent), false, absent)
  }

  const status = byName.get('team_status')
  const send = byName.get('team_send_message')
  const signal = new AbortController().signal
  const a = await status.execute({}, { agent: agents.a, signal })
  const b = await status.execute({}, { agent: agents.b, signal })
  assert.deepEqual(JSON.parse(a), { agent: 'a' })
  assert.deepEqual(JSON.parse(b), { agent: 'b' })
  assert.equal(definitions.filter(definition => definition.name === 'team_status').length, 1)
  await send.execute({ member: 'member-1', body: 'hello' }, { agent: agents.a, signal })
  await send.execute({ member: 'member-2', body: 'world' }, { agent: agents.b, signal })
  assert.deepEqual(calls.map(call => [call.agent, call.member, call.body]), [
    ['a', 'member-1', 'hello'],
    ['b', 'member-2', 'world'],
  ])

  await assert.rejects(() => status.execute({}, {}), /Team tool unavailable/)
  await assert.rejects(() => status.execute({}, { agent: { id: 'intruder' }, signal }), /Team tool unavailable/)
  await assert.rejects(() => status.execute({}, { agent: agents.blocked, signal }), /Team tool unavailable/)

  permitted.a = new Set(['team_status', 'team_delegate'])
  await assert.rejects(() => send.execute({ member: 'member-1', body: 'wrong role' }, { agent: agents.a, signal }), /Team tool unavailable/)
  assert.deepEqual(JSON.parse(await status.execute({}, { agent: agents.a, signal })), { agent: 'a' })
  permitted.a = new Set(MANAGED_COLLABORATION_TOOL_NAMES)

  enabled.a = false
  await assert.rejects(() => status.execute({}, { agent: agents.a, signal }), /Team tool unavailable/)
  await assert.rejects(() => send.execute({ member: 'member-1', body: 'blocked' }, { agent: agents.a, signal }), /Team tool unavailable/)
  assert.equal(calls.length, 2)
  assert.deepEqual(JSON.parse(await status.execute({}, { agent: agents.b, signal })), { agent: 'b' })

  live.delete(agents.a)
  enabled.a = true
  await assert.rejects(() => status.execute({}, { agent: agents.a, signal }), /Team tool unavailable/)
  assert.deepEqual(JSON.parse(await status.execute({}, { agent: agents.b, signal })), { agent: 'b' })
  enabled.b = false
  await assert.rejects(() => status.execute({}, { agent: agents.b, signal }), /Team tool unavailable/)

  enabled.b = true
  permitted.b.delete('team_send_message')
  await assert.rejects(() => send.execute({ member: 'member-2', body: 'not permitted' }, { agent: agents.b, signal }), /Team tool unavailable/)
  assert.equal(calls.length, 2, 'a tool denied by permits must not execute its operation')
  assert.deepEqual(JSON.parse(await status.execute({}, { agent: agents.b, signal })), { agent: 'b' })
  permitted.b.add('team_send_message')
  await send.execute({ member: 'member-2', body: 'authorized again' }, { agent: agents.b, signal })
  assert.equal(calls.length, 3)

  live.add(agents.a)
  enabled.a = true
  enabled.b = true
  permitted.a = new Set(MANAGED_COLLABORATION_TOOL_NAMES)
  permitted.b = new Set(MANAGED_COLLABORATION_TOOL_NAMES)
  const memberA = members.get(agents.a)
  const originalSend = memberA.operations.send
  const started = Promise.withResolvers()
  const gate = Promise.withResolvers()
  members.set(agents.a, {
    ...memberA,
    operations: {
      ...memberA.operations,
      send: async (...args) => {
        started.resolve()
        await gate.promise
        return originalSend(...args)
      },
    },
  })
  const pendingA = send.execute({ member: 'member-1', body: 'slow' }, { agent: agents.a, signal })
  await started.promise
  const fastB = await send.execute({ member: 'member-2', body: 'concurrent' }, { agent: agents.b, signal })
  assert.deepEqual(JSON.parse(fastB), { agent: 'b', member: 'member-2', body: 'concurrent' })
  assert.equal(calls.length, 4, 'a pending Agent call must not block or borrow another Agent')
  enabled.a = false
  gate.resolve()
  await assert.rejects(pendingA, /Team session changed/)
  assert.equal(calls.length, 5)
  assert.deepEqual(JSON.parse(await send.execute({ member: 'member-2', body: 'still live' }, { agent: agents.b, signal })), {
    agent: 'b', member: 'member-2', body: 'still live',
  })
})
