/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R7.12","variant":"issue-1079","evidence":["test:pass"],"tests":[
  ["v040-r1079-autonomous-context-stop","An autonomous member that exhausts its context notifies the Leader even without assigned work","A real Team member that runs with no assigned work and hits the provider context limit leaves a durable Leader notice naming the member instead of failing silently"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { writeBlueprint } from '@dsh-agent-team/domain'
import { callTool } from '../ordinary/host.mjs'
import { source } from './team-kit.mjs'
import { withManagement } from './management.mjs'
import { hostPackage as load } from '../probes/surfaces.mjs'

const contextText = '400: This model\'s maximum context length is 262144 tokens. However, you requested 32768 output tokens and your prompt contains at least 229377 input tokens, for a total of at least 262145 tokens.'

test('An autonomous member that exhausts its context notifies the Leader even without assigned work', { timeout: 30_000 }, async () => {
  await withManagement(async ({ ctx, rpc, workspace }) => {
    const document = structuredClone((await source()).data)
    document.members.find(item => item.templateId === 'researcher').modelPreference = 'failure/long'
    const blueprint = writeBlueprint(document)
    const { LlmAdapter, createUserMessage } = load('@deepseek-ai/dsh-llm')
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
      workspace, name: 'Autonomous context failure lab', source: blueprint, digest: preview.digest,
    })
    const target = { workspace, team: created.team }
    const leader = ctx.agents.get(created.sessionId)
    assert.ok(leader, 'created Team Leader must be active')
    const initial = await rpc('show', target)
    const hired = await rpc('hire', { ...target, template: 'researcher', revision: initial.revision })
    const opened = await rpc('open', { ...target, member: hired.member })
    const member = ctx.agents.get(opened.sessionId)
    assert.ok(member, 'hired member session must be active')

    const before = await rpc('show', target)
    const idle = before.members.find(item => item.id === hired.member)
    assert.notEqual(idle?.status, 'RUNNING', JSON.stringify(idle))
    assert.equal(idle?.active, undefined, JSON.stringify(idle))

    member.followup(createUserMessage({
      content: [{ type: 'text', text: 'Team announcement: start your independent part now.' }],
      source: { kind: 'user' },
    }))
    await member.whenIdle()
    assert.ok(modelCalls > 0, 'the failing member model must have been called')

    let notice
    const deadline = Date.now() + 10_000
    for (;;) {
      const inbox = await callTool(ctx, leader, 'team_inbox', {})
      assert.equal(inbox.isError, false, JSON.stringify(inbox))
      const messages = JSON.parse(inbox.value).messages
      notice = messages.find(message =>
        message.sender === hired.member &&
        message.body.includes('model context window exceeded') &&
        message.body.includes(hired.member))
      if (notice !== undefined || Date.now() >= deadline) break
      await new Promise(resolve => setTimeout(resolve, 10))
    }
    assert.ok(notice, 'the Leader must receive a context-exhaustion notice for the idle member')
    assert.match(notice.body, /No assigned work was active\./)
    assert.match(notice.body, /maximum context length/)

    const after = await rpc('show', target)
    const row = after.members.find(item => item.id === hired.member)
    assert.equal(row?.active, undefined, JSON.stringify(row))
  })
})
