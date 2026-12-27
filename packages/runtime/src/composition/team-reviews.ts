import {
  createApprovalQueries,
  recordedDecisions,
  type ApprovalQueries,
  type Summary,
} from '@dsh-agent-team/runtime/application/approval-queries'
import type { ActiveSession } from './active-session.ts'
import { permissionSubject } from './membership.ts'
import { createReviewSummary } from './review-summary.ts'
import type { Signals } from './signals.ts'
import { officerTemplate } from './officer.ts'
import { notifyApprovalQueries } from './approval-notice.ts'
import { reviewerFor, type Sessions } from './review-routing.ts'
import { readTeam, memberLink, type TeamRecord } from './team-record.ts'

export function requests(
  record: TeamRecord,
  signals: Signals,
  requester: ActiveSession,
  sessions: Sessions,
  reviewer = record.leader,
) {
  const { repository, clock } = signals
  const { binding } = requester.channel
  return createApprovalQueries({
    repository,
    clock,
    changes: signals,
    actor: reviewer,
    team: record.entry.team,
    subject: permissionSubject(binding.team, binding.member),
    admission: requester.access.permissions,
    current: () => sessions.get(binding.sessionId) === requester,
    authorize: (actor, member) =>
      actor.sessionId === reviewer.sessionId &&
      binding.team === actor.team &&
      binding.instanceId === actor.instanceId &&
      member === binding.member,
  })
}

// Approval requests are durable inbox notifications as well as pending
// decisions. Reattach both ways so a reviewer that opens or resumes sees every
// pending request once, regardless of whether it is currently waiting.
export function watchRequests(
  active: ActiveSession,
  sessions: Sessions,
  detach: Map<string, () => void>,
): void {
  const { signals, scope } = active
  const { entry, blueprint } = active.record
  const supervisory = scope.link.role === 'leader' || scope.template === officerTemplate(blueprint)
  const candidates = supervisory ? sessions.values() : [active]
  const record = readTeam(signals.repository, entry.workspace, entry.team, entry.instanceId)
  for (const requester of candidates) {
    const { binding } = requester.channel
    if (binding.team !== entry.team || binding.instanceId !== entry.instanceId) continue
    const id = binding.sessionId
    detach.get(id)?.()
    detach.delete(id)
    if (binding.role === 'leader') continue
    const recipient = reviewerFor(record, binding.member, sessions)
    if (!recipient || recipient === requester) continue
    const stream = requests(record, signals, requester, sessions, recipient.channel.binding)
    const detachPending = recipient.pending.add(id, stream)
    let detachNotice: (() => void) | undefined
    try {
      // Approval notifications need their own eager subscription: pending
      // aggregation only subscribes when someone waits on it.
      const stop = stream.subscribe(() => notifyApprovalQueries(stream, requester, recipient))
      if (typeof stop === 'function') detachNotice = stop
    } catch {}
    notifyApprovalQueries(stream, requester, recipient)
    detach.set(id, () => {
      detachPending()
      try { detachNotice?.() } catch {}
    })
  }
}

// Called under one read transaction for the authenticated owner. Absent
// sessions are never resumed just to populate a dashboard.
export function readRequests(record: TeamRecord, signals: Signals, sessions: Sessions) {
  const { repository } = signals
  const sources: ApprovalQueries[] = []
  const history: Summary[] = []
  let unavailable = 0
  for (const id of [record.state.leader, ...record.state.members.map(m => m.id)]) {
    const subject = permissionSubject(record.entry.team, id)
    if (!repository.transaction(tx => tx.approvals(subject).length)) continue
    const link = memberLink(repository, record, id)
    const active = sessions.get(link.sessionId)
    if (!active) {
      try {
        const result = repository.transaction(tx => {
          // A session that is no longer open can never consume its old
          // generation again (reopening always reserves a newer one). Retire
          // those requests durably instead of reporting them as unverified
          // pending rows forever.
          for (const row of tx.approvals(subject)) {
            if (row.status === 'pending') tx.decide(row, 'revoked')
          }
          return recordedDecisions(tx, subject, record.leader, link, signals.clock.now())
        })
        history.push(...result.resolved)
        if (result.unverified) unavailable++
      } catch {
        unavailable++
      }
      continue
    }
    if (!repository.transaction(tx => active.access.permissions.admitIn(tx))) {
      unavailable++
      continue
    }
    sources.push(requests(record, signals, active, sessions))
  }
  const result = createReviewSummary(sources, history).read()
  if (!unavailable) return result
  return {
    ...result,
    complete: false,
    pendingCount: null,
    resolvedCount: null,
    unavailable: result.unavailable + unavailable,
  }
}
