/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"startup-rollback","evidence":["test:pass"],"tests":[
  ["v040-r51-startup-rollback-1","R5.1 startup retains raw release and retire failures until retry confirms cleanup","An unsuccessful startup retains the failed host cleanup step and never repeats successful steps"],
  ["v040-r51-startup-rollback-2","R5.1 resume retains setup and retire failures without repeating acknowledged cleanup","A failed resume retries the incomplete registration release after setup rejects"],
  ["v040-r51-startup-rollback-3","Creation never releases another host agent and uses the verified cleanup exactly once","Only the verified agent cleanup closure is retained and retried after setup"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { createAgent, resumeAgent } from '../../../packages/runtime/src/composition/agents.ts'
import { closedBinding } from '../../../packages/runtime/src/composition/team-policy.ts'
import { withTeam } from './team-kit.mjs'

const bindingFor = agent => closedBinding(agent, 'rollback-team')

function registrationWith(base, overrides) {
  return Object.create(base, Object.getOwnPropertyDescriptors(overrides))
}

function releasing(raw, onDispose) {
  return { agent: raw.agent, dispose: () => onDispose(raw) }
}

function retention() {
  let callback
  return { retain(dispose) { assert.equal(callback, undefined); callback = dispose }, async retry() { assert.equal(typeof callback, 'function'); await callback() } }
}
const request = (sessionId, workspace, retain, binding = bindingFor) => ({ sessionId, cwd: workspace, agentOptions: { provider: 'primary', model: 'leader' }, binding, retain })
test('R5.1 startup retains raw release and retire failures until retry confirms cleanup', async () => {
  await withTeam(async ({ ctx, workspace, controller }) => {
    const base = controller.runtime.registration, create = ctx.agents.create.bind(ctx.agents)
    for (const fault of ['release', 'retire']) {
      const pending = retention()
      let retireCalls = 0, releaseCalls = 0
      const registration = registrationWith(base, {
        async retire(agent) {
          retireCalls += 1
          if (fault === 'retire' && retireCalls === 1) throw new Error('retire failed')
          return base.retire(agent)
        },
      })
      const createWithFault = async payload => releasing(await create(payload), target => {
        releaseCalls += 1
        if (fault === 'release' && releaseCalls === 1) throw new Error('raw release failed')
        return target.dispose()
      })
      const subject = {
        sessions: { flush: async () => false }, agentPresets: ctx.agentPresets,
        workspaceRegistry: ctx.workspaceRegistry, agents: { create: createWithFault, get: id => ctx.agents.get(id) },
      }
      await assert.rejects(createAgent(subject, registration, () => undefined, request(randomUUID(), workspace, pending.retain)), /persist/)
      assert.deepEqual({ retireCalls, releaseCalls }, { retireCalls: 1, releaseCalls: 1 })
      await pending.retry()
      assert.deepEqual({ retireCalls, releaseCalls }, fault === 'release' ? { retireCalls: 1, releaseCalls: 2 } : { retireCalls: 2, releaseCalls: 1 })
    }
  })
})
test('R5.1 resume retains setup and retire failures without repeating acknowledged cleanup', async () => {
  await withTeam(async ({ ctx, workspace, controller }) => {
    const base = controller.runtime.registration, sessionId = randomUUID()
    const seeded = await createAgent(ctx, base, () => undefined, request(sessionId, workspace, undefined))
    await seeded.dispose()
    const pending = retention()
    let setupCalls = 0, retireCalls = 0, failedAgent
    const registration = registrationWith(base, {
      async setup(scope, agent, bind) {
        setupCalls += 1
        await base.setup(scope, agent, bind); throw new Error('registration setup failed')
      },
      async retire(agent) {
        retireCalls += 1
        if (retireCalls === 1) throw new Error('retire rejected')
        return base.retire(agent)
      },
    })
    const resumeRequest = { sessionId, agentOptions: { provider: 'primary', model: 'leader' }, binding(agent) { failedAgent = agent; return bindingFor(agent) }, retain: pending.retain }
    await assert.rejects(resumeAgent(ctx, registration, () => undefined, resumeRequest), /registration setup failed/)
    assert.deepEqual({ setupCalls, retireCalls }, { setupCalls: 1, retireCalls: 1 })
    await pending.retry()
    assert.deepEqual({ setupCalls, retireCalls }, { setupCalls: 1, retireCalls: 2 })
    assert.equal(base.owns(failedAgent), false)
  })
})

test('Creation never releases another host agent and uses the verified cleanup exactly once', async () => {
  await withTeam(async ({ ctx, leader, workspace, controller }) => {
    const registration = controller.runtime.registration
    for (const foreign of [true, false]) {
      let actual, reads = 0, released = 0, other = 0
      const subject = {
        sessions: { flush: async () => false }, agentPresets: ctx.agentPresets,
        workspaceRegistry: ctx.workspaceRegistry,
        agents: {
          get: id => ctx.agents.get(id),
          async create(input) {
            actual = await ctx.agents.create(input)
            return {
              agent: foreign ? leader.agent : actual.agent,
              get dispose() {
                reads++
                if (foreign || reads > 1) return () => { other++ }
                return () => { released++; return actual.dispose() }
              },
            }
          },
        },
      }
      try {
        await assert.rejects(createAgent(subject, registration, () => undefined, request(randomUUID(), workspace)),
          foreign ? /identity mismatch/ : /persist/)
        assert.equal(other, 0)
        assert.equal(reads, foreign ? 0 : 1)
        assert.equal(released, foreign ? 0 : 1)
        assert.ok(leader.access.ready())
      } finally {
        if (actual && !released) await actual.dispose()
      }
    }
  })
})
