/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"issue-1075","evidence":["test:pass"],"tests":[
  ["v040-r1075-context-error","A context-window provider rejection settles active member work and notifies the Leader","A real Team member whose model rejects the context limit leaves RUNNING/SETTLED with an error work result and a Leader notice instead of remaining busy forever"],
  ["v040-r1075-context-classifier","Context-window failures are recognized from provider text without classifying unrelated errors","Provider maximum-context and structured context-window errors are recognized; ordinary provider failures remain unchanged"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool } from '../ordinary/host.mjs'
import { source } from './team-kit.mjs'
import { withManagement } from './management.mjs'
import { contextWindowFailure } from '../../../packages/runtime/src/composition/agent-errors.ts'
import { hostPackage as load } from '../probes/surfaces.mjs'

const contextText = '400: This model\'s maximum context length is 262144 tokens. However, you requested 64000 output tokens and your prompt contains at least 198145 input tokens, for a total of at least 262145 tokens.'

test('Context-window failures are recognized from provider text without classifying unrelated errors', () => {
  assert.deepEqual(contextWindowFailure(new Error(contextText)), {
    code: 'CONTEXT_WINDOW_EXCEEDED',
    message: contextText,
  })
  assert.equal(contextWindowFailure({ code: 'CONTEXT_WINDOW_EXCEEDED', message: 'too large' }).code, 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(contextWindowFailure({ code: 'HTTP_400', failure: { message: contextText } }).code, 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(contextWindowFailure(new Error('outer', { cause: new Error(contextText) })).code, 'CONTEXT_WINDOW_EXCEEDED')
  assert.equal(contextWindowFailure(new Error('network unavailable')), undefined)
  assert.equal(contextWindowFailure(undefined), undefined)
})

test('A context-window provider rejection settles active member work and notifies the Leader', { timeout: 30_000 }, async () => {
  await withManagement(async ({ ctx, rpc, workspace }) => {
    const document = structuredClone((await source()).data)
    document.members.find(item => item.templateId === 'researcher').modelPreference = 'failure/long'
    const blueprint = writeBlueprint(document)
    const { LlmAdapter } = load('@deepseek-ai/dsh-llm')
    let modelCalls = 0
    class FailingAdapter extends LlmAdapter {
      async listModels(provider) {
        return [{ provider, id: 'long', name: 'Long context fixture', inputModalities: ['text'] }]
      }
      async *stream() {
        modelCalls++
        throw new Error(contextText)
      }
    }
    ctx.llm.registerAdapter(['failure'], new FailingAdapter())

    const preview = await rpc('preview', { source: blueprint, workspace })
    const created = await rpc('create', {
      workspace, name: 'Context failure lab', source: blueprint, digest: preview.digest,
    })
    const target = { workspace, team: created.team }
    const leader = ctx.agents.get(created.sessionId)
    assert.ok(leader, 'created Team Leader must be active')
    const initial = await rpc('show', target)
    const hired = await rpc('hire', { ...target, template: 'researcher', revision: initial.revision })

    const delegated = await callTool(ctx, leader, 'team_delegate', {
      member: hired.member, prompt: 'Long running research task', mode: 'sync',
    })
    assert.equal(delegated.isError, false, JSON.stringify(delegated))
    const work = JSON.parse(delegated.value)
    assert.equal(work.status, 'acknowledged')

    let shown
    const deadline = Date.now() + 10_000
    for (;;) {
      shown = await rpc('show', target)
      const row = shown.members.find(member => member.id === hired.member)
      if (row?.status === 'SETTLED' && modelCalls > 0) break
      if (Date.now() >= deadline) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    const member = shown.members.find(item => item.id === hired.member)
    assert.equal(member?.status, 'SETTLED', JSON.stringify(member))
    assert.ok(modelCalls > 0, 'the failing member model must have been called')

    const collected = await callTool(ctx, leader, 'team_collect', { work: work.work })
    assert.equal(collected.isError, false, JSON.stringify(collected))
    const outcome = JSON.parse(collected.value)
    assert.equal(outcome.result?.failed, true)
    assert.equal(outcome.result?.code, 'CONTEXT_WINDOW_EXCEEDED')
    assert.match(outcome.result?.message, /maximum context length/)
    assert.equal(outcome.result?.member, hired.member)
    assert.equal(outcome.result?.work, work.work)

    const inbox = await callTool(ctx, leader, 'team_inbox', {})
    assert.equal(inbox.isError, false, JSON.stringify(inbox))
    const messages = JSON.parse(inbox.value).messages
    assert.ok(messages.some(message => message.sender === hired.member &&
      message.body.includes('model context window exceeded') && message.body.includes(work.work)))
    const after = await rpc('show', target)
    assert.equal(after.members.find(item => item.id === hired.member)?.status, 'SETTLED')
  })
})
