/* v040-scenarios
[{"group":"collaboration","product":"team","host":"none","backend":"none","owner":"R4.4","variant":"messages-compaction","evidence":["test:pass"],"tests":[
 ["v040-r1081-mailbox-compaction","A large mailbox compacts settled history instead of failing every send","A real storage mailbox that reaches the record size limit through delivered history keeps accepting messages while pruning old settled entries, preserving queued work and sequence continuity"],
 ["v040-r1081-mailbox-overflow","A mailbox whose queued backlog cannot be compacted reports the record size limit","A mailbox filled with queued messages beyond the storage record limit fails with the Team LIMIT_REACHED code naming the record instead of the generic Invalid record data, and writes nothing"]]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { openStore } from '@dsh-agent-team/storage'
import { newHome } from '../support/home.mjs'
import { createWorkService } from '../../../packages/runtime/src/application/work.ts'
import { createMessages, MessageError, MESSAGE_ERROR_CODES as CODES } from '../../../packages/runtime/src/application/messages.ts'

type Box = ReturnType<typeof createMessages>

// 64 Ki characters of a 3-byte UTF-8 character: one message is ~192 KiB, so a
// small number of messages can reach the 8 MiB record limit.
const BODY = '汉'.repeat(65536)
const RECORD_MAX_BYTES = 8 * 1024 * 1024
const team = 'team-r1081',
  leader = 'leader-r1081',
  member = 'member-r1081',
  subject = 'mailbox:team-r1081'
const leaderSession = 'session-leader-r1081',
  memberSession = 'session-member-r1081',
  owner = 'owner-r1081'

async function lab(prefix: string) {
  const home = await newHome(prefix)
  const workspace = await newHome(prefix + '-ws')
  const opened = openStore({ home, workspace, mode: 'initialize' })
  const instanceId = opened.instanceId
  const current = (): boolean => true
  opened.repository.transaction((tx) => {
    tx.bind({ sessionId: leaderSession, instanceId, role: 'leader', team, member: leader })
    tx.bind({ sessionId: memberSession, instanceId, role: 'member', team, member })
  })
  const leaderBinding = { sessionId: leaderSession, instanceId, role: 'leader' as const, team, member: leader }
  const memberBinding = { sessionId: memberSession, instanceId, role: 'member' as const, team, member }
  const roster = createWorkService(opened.repository, leaderBinding, { current })
  roster.create({ commandId: 'init', templates: ['worker'], limit: 4 })
  roster.evolve({ kind: 'create', id: member, template: 'worker', commandId: 'create', expectedRevision: 0 })
  const leaderBox = createMessages(opened.repository, { subject, binding: leaderBinding, owner, current })
  const memberBox = createMessages(opened.repository, { subject, binding: memberBinding, generation: 1, owner, current })
  return { opened, leaderBox, memberBox }
}

function readMailbox(opened: ReturnType<typeof openStore>): {
  value: string
  state: { nextSequence: number, nextFence: number, queues: readonly { head: number, messages: readonly { id: string, sequence: number, status: string }[] }[], claims: Record<string, { fence: number, ids: readonly string[] }> }
} {
  const row = opened.db.prepare('SELECT value_json FROM subjects WHERE subject = ?').get(subject) as { value_json?: string } | undefined
  assert.ok(row && typeof row.value_json === 'string', 'mailbox record must exist')
  const value = row.value_json
  return { value, state: JSON.parse(value) }
}

async function deliverNext(leaderBox: Box, memberBox: Box, sequence: number, body: string): Promise<string> {
  const id = `msg-${sequence}`
  leaderBox.submit({ id, recipient: member, body })
  const receipt = memberBox.claim({ claimId: `claim-${sequence}` })
  assert.equal(receipt.messages.length, 1)
  memberBox.recordOutcomes([{ id, status: 'delivered', detail: 'ok', claimId: receipt.claimId, fence: receipt.fence }])
  return id
}

test('A large mailbox compacts settled history instead of failing every send', { timeout: 180_000 }, async () => {
  const { opened, leaderBox, memberBox } = await lab('collab-messages-compaction')
  try {
    // Settled history alone must be able to exceed the record limit: 45
    // messages of ~192 KiB with their claim receipts are ~9 MiB if retained.
    for (let sequence = 1; sequence <= 45; sequence += 1) await deliverNext(leaderBox, memberBox, sequence, BODY)
    const afterHistory = readMailbox(opened)
    assert.ok(Buffer.byteLength(afterHistory.value, 'utf8') < RECORD_MAX_BYTES, 'settled history is compacted below the storage limit')
    assert.ok(Buffer.byteLength(afterHistory.value, 'utf8') < 7 * 1024 * 1024, 'the mailbox stays in its compaction band')
    const retained = afterHistory.state.queues.flatMap((queue) => queue.messages)
    assert.ok(retained.length < 36, `settled history is bounded, got ${retained.length}`)
    const delivered = retained.filter((message) => message.status === 'delivered')
    assert.ok(delivered.length < 36 && delivered.length > 0, 'settled history is pruned but stays readable')
    assert.equal(afterHistory.state.nextSequence, 46, 'sequence continuity survives compaction')
    // The queue head still points at the first non-settled message; delivering
    // more work must not renumber or replay pruned history.
    const final = await deliverNext(leaderBox, memberBox, 46, 'after compaction')
    const afterSend = readMailbox(opened)
    assert.equal(afterSend.state.nextSequence, 47)
    const last = afterSend.state.queues.flatMap((queue) => queue.messages).find((message) => message.id === final)
    assert.ok(last, 'the post-compaction message is retained')
    assert.equal(last.status, 'delivered')
    const inbox = memberBox.query()
    assert.ok(inbox.messages.some((message) => message.id === final), 'delivery after compaction is readable')
    for (const queue of afterSend.state.queues) {
      assert.ok(queue.head <= queue.messages.length, 'compacted head stays in range')
      for (const [index, message] of queue.messages.entries()) {
        if (index < queue.head) assert.ok(message.status === 'delivered' || message.status === 'failed' || message.status === 'unknown')
      }
    }
  } finally {
    opened.close()
  }
})

test('A mailbox whose queued backlog cannot be compacted reports the record size limit', { timeout: 120_000 }, async () => {
  const { opened, leaderBox } = await lab('collab-messages-overflow')
  try {
    let error: unknown
    let written = 0
    for (let sequence = 1; sequence <= 60; sequence += 1) {
      try {
        leaderBox.submit({ id: `msg-${sequence}`, recipient: member, body: BODY })
        written = sequence
      } catch (thrown) {
        error = thrown
        break
      }
    }
    assert.ok(error instanceof MessageError, `expected a Team mailbox error, got ${String(error)}`)
    assert.equal(error.code, CODES.LIMIT_REACHED)
    assert.match(error.message, /size limit/)
    assert.match(error.message, /mailbox:team-r1081/)
    assert.ok(written > 0 && written < 60, 'the queued backlog reached the limit')
    const after = readMailbox(opened)
    assert.equal(after.state.queues.flatMap((queue) => queue.messages).length, written, 'the rejected send writes nothing')
    assert.equal(after.state.nextSequence, written + 1)
  } finally {
    opened.close()
  }
})
