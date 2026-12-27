/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"inbox-delivery-live","evidence":["test:pass"],"tests":[
  ["v040-inbox-live-idle","a real Team member receives an idle Team message as one injected turn without duplicate delivery","A message submitted to an idle member is claimed, injected as a host user message, runs one model turn, and remains in history as delivered"],
  ["v040-inbox-live-busy","a real Team member queues a message during a running turn and injects it only after the turn becomes idle","No host injection happens while a model turn is active; the queued message is delivered in order after the agent returns to idle"],
  ["v040-inbox-live-wait","a waiting Leader consumes a member Team message immediately without waiting for timeout","A real wait_agent waiter receives and consumes the arriving message in order as its result"],
  ["v040-inbox-live-host","a waiting Leader consumes a host user message immediately and does not replay it","A real host user steering message inserted during wait_agent ends the wait with the host-origin item and leaves no queued native turn"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { callTool } from '../ordinary/host.mjs'
import { withTeam } from './team-kit.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

function adapter() {
  const requests = []
  let gate
  let firstGate = false
  const waiters = []
  class RecordingAdapter extends (load('@deepseek-ai/dsh-llm').LlmAdapter) {
    async *stream(request) {
      requests.push(request)
      if (firstGate && requests.length === 1) {
        await new Promise(resolve => { gate = resolve; waiters.push(resolve) })
      }
      const text = 'ack'
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text }
      yield { type: 'block-end', index: 0, block: { type: 'text', text } }
      yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 3 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
  return {
    adapter: new RecordingAdapter(),
    requests,
    blockFirst() { firstGate = true },
    release() { for (const resolve of waiters) resolve(); waiters.length = 0; gate = undefined },
  }
}

async function until(check, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > deadline) throw new Error('timed out waiting for condition')
    await new Promise(resolve => setTimeout(resolve, 5))
  }
}

test('a real Team member receives an idle Team message as one injected turn without duplicate delivery', async () => {
  await withTeam(async ({ ctx, leader, member }) => {
    const model = adapter()
    ctx.llm.registerAdapter(['local'], model.adapter)
    const target = member.channel.binding.member
    const sent = await callTool(ctx, leader.agent, 'team_send_message', { member: target, body: 'hello-live-idle' })
    assert.equal(sent.isError, false, JSON.stringify(sent))
    await until(() => model.requests.length === 1)
    await member.agent.whenIdle()
    assert.match(JSON.stringify(model.requests[0].messages), /hello-live-idle/)
    const history = member.channel.messages.query({ afterSequence: 0, limit: 10 })
    assert.deepEqual(history.messages.map(message => [message.body, message.status]), [
      ['hello-live-idle', 'delivered'],
    ])
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(model.requests.length, 1, 'a delivered message must not start a second turn')
  })
})

test('a real Team member queues a message during a running turn and injects it only after the turn becomes idle', async () => {
  await withTeam(async ({ ctx, leader, member }) => {
    const model = adapter()
    model.blockFirst()
    ctx.llm.registerAdapter(['local'], model.adapter)
    const { createUserMessage } = load('@deepseek-ai/dsh-llm')
    member.agent.followup(createUserMessage({
      content: [{ type: 'text', text: 'blocking local turn' }],
      source: { kind: 'user' },
    }))
    await until(() => model.requests.length === 1)
    assert.equal(member.agent.status, 'running')
    const target = member.channel.binding.member
    const sent = await callTool(ctx, leader.agent, 'team_send_message', { member: target, body: 'queued-live-busy' })
    assert.equal(sent.isError, false, JSON.stringify(sent))
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(model.requests.length, 1, 'a running member must not receive an injected turn')
    assert.equal(member.channel.messages.query({ afterSequence: 0, limit: 10 }).counts.queued, 1)
    model.release()
    await until(() => model.requests.length === 2)
    await member.agent.whenIdle()
    assert.match(JSON.stringify(model.requests[1].messages), /queued-live-busy/)
    const history = member.channel.messages.query({ afterSequence: 0, limit: 10 })
    assert.deepEqual(history.messages.map(message => message.status), ['delivered'])
  })
})

test('a waiting Leader consumes a member Team message immediately without waiting for timeout', async () => {
  await withTeam(async ({ ctx, leader, member }) => {
    const model = adapter()
    ctx.llm.registerAdapter(['local'], model.adapter)
    const leaderId = leader.channel.binding.member
    const waiting = callTool(ctx, leader.agent, 'wait_agent', { timeout_ms: 5000 })
    await new Promise(resolve => setTimeout(resolve, 30))
    const sent = await callTool(ctx, member.agent, 'team_send_message', { member: leaderId, body: 'arrived-while-waiting' })
    assert.equal(sent.isError, false, JSON.stringify(sent))
    const result = await waiting
    assert.equal(result.isError, false, JSON.stringify(result))
    const outcome = JSON.parse(result.value)
    assert.equal(outcome.reason, 'message')
    assert.deepEqual(outcome.messages.map(message => [message.body, message.status]), [
      ['arrived-while-waiting', 'delivered'],
    ])
    assert.equal(model.requests.length, 0, 'wait consumption must not create a duplicate model turn')
    assert.equal(leader.channel.messages.query({ afterSequence: 0, limit: 10 }).counts.queued, 0)
    assert.equal(leader.channel.messages.query({ afterSequence: 0, limit: 10 }).counts.delivered, 1)
  })
})


test('a waiting Leader consumes a host user message immediately and does not replay it', async () => {
  await withTeam(async ({ ctx, leader }) => {
    const { LlmAdapter, createUserMessage } = load('@deepseek-ai/dsh-llm')
    const requests = []
    class WaitingAdapter extends LlmAdapter {
      async *stream(request) {
        requests.push(request)
        if (requests.length === 1) {
          const args = JSON.stringify({ timeout_ms: 5000 })
          yield { type: 'block-start', index: 0, blockType: 'tool-call' }
          yield { type: 'tool-call-delta', index: 0, id: 'wait-call', name: 'wait_agent', argumentsDelta: args }
          yield { type: 'block-end', index: 0, block: { type: 'tool-call', id: 'wait-call', name: 'wait_agent', arguments: args } }
          yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 5 } }
          yield { type: 'finish', reason: { kind: 'tool-calls' } }
          return
        }
        yield { type: 'block-start', index: 0, blockType: 'text' }
        yield { type: 'text-delta', index: 0, text: 'steering handled' }
        yield { type: 'block-end', index: 0, block: { type: 'text', text: 'steering handled' } }
        yield { type: 'usage', usage: { inputTokens: 1, outputTokens: 2 } }
        yield { type: 'finish', reason: { kind: 'stop' } }
      }
    }
    ctx.llm.registerAdapter(['local'], new WaitingAdapter())
    leader.agent.followup(createUserMessage({
      content: [{ type: 'text', text: 'start waiting' }],
      source: { kind: 'user' },
    }))
    await until(() => requests.length === 1 && leader.agent.status === 'running')
    // Let the tool step start its wait_agent call while the host turn is live.
    await new Promise(resolve => setTimeout(resolve, 30))
    leader.agent.followup(createUserMessage({
      content: [{ type: 'text', text: 'host finalize now' }],
      source: { kind: 'user' },
    }))
    await until(() => requests.length === 2)
    const toolMessage = requests[1].messages.find(message => message.role === 'tool')
    assert.ok(toolMessage, 'the model must receive the wait_agent tool result')
    const outcome = JSON.parse(toolMessage.content[0].text)
    assert.equal(outcome.reason, 'message')
    assert.deepEqual(outcome.messages.map(message => [message.origin, message.sender, message.body, message.status]), [
      ['host', 'user', 'host finalize now', 'delivered'],
    ])
    assert.equal(requests.length, 2)
    assert.equal(leader.agent.inbox.nextTurn.length + leader.agent.inbox.nextStep.length, 0)
    await leader.agent.whenIdle()
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(requests.length, 2, 'consumed host steering must not start another model turn')
  })
})
