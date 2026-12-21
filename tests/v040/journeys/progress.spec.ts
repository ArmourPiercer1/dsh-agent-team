/* v040-scenarios
[{"group":"journeys","product":"team","host":"rc31","backend":"none","owner":"R6.1","variant":"progress","evidence":["test:pass"],"tests":[["v040-progress-1","member progress reaches the leader once through native output validation","The real member reports Unicode progress through team_report_progress and the real leader inbox contains exactly that report once"]]}]
*/
import assert from 'node:assert/strict'
import test from 'node:test'
import { withTeam } from '../host/team-kit.mjs'
import { callTool } from '../ordinary/host.mjs'

type InboxMessage = { id: string; body: string; sender?: unknown; recipient?: unknown; sequence?: unknown }

function jsonOutput(name: string, result: { isError?: boolean; value?: unknown }) {
  assert.ok(!result.isError, `${name} unavailable, renamed, or rejected: ${String(result.value)}`)
  if (typeof result.value !== 'string') {
    assert.fail(`${name} did not satisfy its native string output schema: ${String(result.value)}`)
  }
  try {
    return JSON.parse(result.value)
  } catch {
    assert.fail(`${name} returned invalid JSON output: ${result.value}`)
  }
}

test('member progress reaches the leader once through native output validation', async () => {
  await withTeam(async ({ ctx, leader, member }) => {
    const leaderId = leader.channel.binding.member
    const memberId = member.channel.binding.member
    const progress = '进度更新：已完成 3/5，正在校验 🚀 café / cafe\u0301'

    const assignment = jsonOutput(
      'team_delegate',
      await callTool(ctx, leader.agent, 'team_delegate', {
        member: memberId,
        prompt: '执行进度上报演练',
        mode: 'async',
      }),
    )
    assert.ok(
      assignment && typeof assignment.work === 'string' && assignment.work.length > 0,
      'team_delegate did not return a work id',
    )

    const receipt = jsonOutput(
      'team_report_progress',
      await callTool(ctx, member.agent, 'team_report_progress', { text: progress }),
    )
    assert.ok(
      receipt && typeof receipt.id === 'string' && receipt.id.length > 0,
      'team_report_progress did not return a report id',
    )

    const inbox = async (): Promise<InboxMessage[]> => {
      const result = await callTool(ctx, leader.agent, 'team_inbox', {})
      const value = jsonOutput('team_inbox', result)
      assert.ok(value && Array.isArray(value.messages), 'team_inbox did not return a message list')
      return value.messages as InboxMessage[]
    }
    const reports = (messages: InboxMessage[]) => messages.filter(message => message.body === progress)

    const first = reports(await inbox())
    assert.equal(first.length, 1, `expected one leader report, received ${first.length}`)
    assert.equal(first[0].id, receipt.id)
    assert.ok(Number.isSafeInteger(first[0].sequence))
    assert.equal(first[0].sender, memberId)
    assert.equal(first[0].recipient, leaderId)

    const repeated = reports(await inbox())
    assert.equal(repeated.length, 1, 'reading the leader inbox changed the report count')
    assert.equal(repeated[0].sequence, first[0].sequence)
  })
})
