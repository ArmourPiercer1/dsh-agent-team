// Run from the repo root with a disposable DSH_HOME under tests/homes:
// TEAM_TEST_HOST=rc31 node --import ./tests/next-host/host-loader.mjs --test dev/agent-workflow/evidence/approval-wait-20261218/rc31-wait.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import SubagentRuntime from '@deepseek-ai/dsh-subagent'
import * as control from '@deepseek-ai/dsh-tool-subagent-control'
import { createRootDelivery } from '../../../../packages/runtime/dist/packages/runtime/src/plugin/vnext/root-delivery.mjs'
import '../../../../tests/next-host/host-version-guard.mjs'

test('Leader approval ends the native wait_agent inside a running turn', { timeout: 8000 }, async (t) => {
  assert.equal(process.env.TEAM_TEST_HOST, 'rc31')
  const ctx = new Context()
  t.after(() => ctx.fiber.dispose())
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true, systemPrompt: { includeRuntimeContext: false } })
  const harness = await mountAgentLoopTestHarness(ctx)
  await ctx.plugin(SubagentRuntime)
  await ctx.plugin(control)
  const agent = await harness.create('leader', { provider: 'fixture', model: 'test' })

  // Hold a real turn open without contacting a model. Dispatch wait_agent
  // through DSH's tool executor and wait for admission before sending.
  const ready = Promise.withResolvers()
  const release = Promise.withResolvers()
  const entered = Promise.withResolvers()
  ctx.on('agent/pre-step', async () => {
    ready.resolve()
    await release.promise
    return { kind: 'reject' }
  })
  ctx.on('tools/execute', (exec, next) => {
    const result = next()
    if (exec.name === 'wait_agent' && exec.agent === agent) entered.resolve()
    return result
  })
  const root = createRootDelivery({
    ensureLiveAgent: async () => ({ agent }),
    prepareAgentForRequest: async () => ({ verdict: { blocked: true } }),
    machineInputs: { note() {} },
  })
  try {
    agent.followup(createUserMessage({ content: [{ type: 'text', text: 'begin' }], source: { kind: 'user' } }))
    await ready.promise
    assert.equal(agent.status, 'running')
    const pending = executeToolFixture(ctx, {
      name: 'wait_agent', callId: 'wait', rootCallId: 'wait', arguments: { timeout_ms: 10000 },
      agent, signal: t.signal,
    })
    await Promise.race([entered.promise, pending.then(() => assert.fail('wait ended before admission'))])
    const text = '[team-control requestId=review-1]'
    await root.deliverRootControlNotification({ rootSessionId: agent.id, requestId: 'review-1', text })
    const result = await pending
    assert.equal(result.isError, false)
    assert.equal(result.value.timedOut, false)
    assert.equal(agent.inbox.nextTurn.length, 0)
    assert.equal(agent.inbox.nextStep.length, 1)
    assert.equal(agent.inbox.nextStep[0].source.kind, 'plugin:dsh-agent-team')
    assert.equal(agent.inbox.nextStep[0].content[0].text, text)
  } finally {
    agent.cancel({ kind: 'user' })
    release.resolve()
    await agent.whenIdle()
  }
})
