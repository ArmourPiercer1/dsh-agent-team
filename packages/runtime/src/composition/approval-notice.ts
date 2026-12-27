import type { ApprovalQueries, Summary } from '@dsh-agent-team/runtime/application/approval-queries'
import type { ActiveSession } from './active-session.ts'
import type { Signals } from './signals.ts'
import type { Message } from '@dsh-agent-team/runtime/application/messages'

const PREFIX = 'team-approval-request:'
const MAX_ID = 512
const MAX_BODY = 4000

function clean(value: unknown, max: number): string {
  return typeof value === 'string'
    ? value.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
    : ''
}

export function approvalNoticeId(summary: Pick<Summary, 'id' | 'revision'>): string {
  return `${PREFIX}${clean(summary.id, 240)}:${summary.revision}`
}

function approvalNoticeBody(summary: Summary): string {
  const deadline = Number.isFinite(summary.deadline) ? new Date(summary.deadline).toISOString() : 'unknown'
  return clean(
    `Team approval request ${summary.id} (revision ${summary.revision}) from ${summary.requester}: ` +
    `${summary.tool} — ${summary.summary}. Deadline ${deadline}. ` +
    'Use the pending-control tools or the approval decision path to review it; this notice does not approve anything.',
    MAX_BODY,
  )
}

/**
 * Put one durable notice for every pending approval request into the
 * recipient's message history. The deterministic message id makes watcher
 * re-attachment and repeated wakeups idempotent.
 */
export function notifyApprovalQueries(
  queries: ApprovalQueries,
  requester: ActiveSession,
  recipient: ActiveSession,
): void {
  let summaries: readonly Summary[]
  try { summaries = queries.list() } catch { return }
  for (const summary of summaries) {
    if (summary.status !== 'pending') continue
    const id = approvalNoticeId(summary)
    if (id.length > MAX_ID) continue
    try {
      requester.channel.messages.submit({
        id,
        recipient: recipient.channel.binding.member,
        body: approvalNoticeBody(summary),
      })
    } catch {
      // A stale requester session or a recipient that left the roster must not
      // break the reviewer's watcher. The approval ledger remains authoritative.
    }
  }
}

/**
 * Whether a mailbox item is still actionable. Non-approval messages are always
 * live; a deterministic approval notice is retired once its approval is no
 * longer pending at the recorded revision.
 */
export function approvalNoticeLive(
  repository: Signals['repository'],
  message: Pick<Message, 'id'>,
): boolean {
  const id = message.id
  if (!id.startsWith(PREFIX)) return true
  const rest = id.slice(PREFIX.length)
  const at = rest.lastIndexOf(':')
  if (at <= 0) return false
  const approvalId = rest.slice(0, at)
  const revision = Number(rest.slice(at + 1))
  if (!Number.isSafeInteger(revision) || revision < 1) return false
  try {
    return repository.transaction(tx => {
      const row = tx.approval(approvalId)
      return row !== null && row.status === 'pending' && row.revision === revision
    })
  } catch {
    // A transient or disposing repository must not silently discard a notice.
    return true
  }
}
