/* v040-scenarios
[{"group":"team","product":"team","host":"rc31","backend":"none","owner":"R5.2","variant":"reopen","evidence":["test:pass"],"tests":[
  ["v040-reopen-1","opening a member survives a disconnected caller while another owner is waiting","One owner leaves a shared resume. Only the other receives the real restored member and exactly one agent is started"],
  ["v040-reopen-2","opening a member releases the host agent if all owners disconnect","Losing the last caller while resume is pending releases the agent without publishing a managed session"]
]}]
*/
import { setImmediate } from 'node:timers/promises'
import test from 'node:test'
import assert from 'node:assert/strict'
import { withTeam } from '../host/team-kit.mjs'

async function withPausedResume(run) {
  const started = Promise.withResolvers()
  const allow = Promise.withResolvers()
  let count = 0
  await withTeam(async ({ ctx, space, member, leader, current, workspace }) => {
    const { member: id, sessionId } = member.channel.binding
    const target = { team: leader.record.entry.team, workspace }
    for (const [expectedRevision, action] of ['archive', 'restore'].entries()) {
      await space.memberLife(leader, {
        member: id, action, commandId: 'reopen-' + action, expectedRevision: expectedRevision + 1,
      }, current)
    }
    assert.equal(ctx.agents.get(sessionId), undefined)
    const callers = []
    const open = valid => {
      const call = space.open(target, valid, id)
      callers.push(call)
      return call
    }
    try {
      await run({ open, started: started.promise, resume: allow.resolve, live: () => ctx.agents.get(sessionId) })
      assert.equal(count, 1, 'concurrent requests must share one host resume')
    } finally {
      allow.resolve()
      await Promise.allSettled(callers)
    }
  }, {
    decorate: agents => new Proxy(agents, {
      get(target, key) {
        if (key !== 'resume') return Reflect.get(target, key)
        return async request => {
          count++
          started.resolve()
          await allow.promise
          return target.resume(request)
        }
      },
    }),
  })
}

test('opening a member survives a disconnected caller while another owner is waiting', async () => {
  await withPausedResume(async ({ open, started, resume, live }) => {
    let connected = true
    const first = assert.rejects(open(() => connected), /cancelled/)
    await started
    const second = open(() => true)
    // The original caller can no longer see the result. The joiner still
    // needs the session, including its original identity and access checks.
    await setImmediate()
    connected = false
    resume()
    const [, active] = await Promise.all([first, second])
    assert.equal(active.agent, live())
    assert.equal(active.access.ready(), true)
  })
})

test('opening a member releases the host agent if all owners disconnect', async () => {
  await withPausedResume(async ({ open, started, resume, live }) => {
    let connected = true
    const first = assert.rejects(open(() => connected), /cancelled/)
    await started
    const second = assert.rejects(open(() => connected), /cancelled/)
    await setImmediate()
    connected = false
    resume()
    await Promise.all([first, second])
    assert.equal(live(), undefined)
  })
})
