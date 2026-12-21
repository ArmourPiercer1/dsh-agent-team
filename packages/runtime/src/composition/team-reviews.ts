import { createApprovalQueries, type ApprovalQueries } from '@dsh-agent-team/runtime/application/approval-queries'
import type { ActiveSession } from './active-session.ts'
import { permissionSubject } from './membership.ts'
import { createReviewSummary } from './review-summary.ts'
import type { Signals } from './signals.ts'
import { memberLink, type TeamRecord } from './team-record.ts'

type Sessions = ReadonlyMap<string, ActiveSession>

function requests(record: TeamRecord, signals: Signals, requester: ActiveSession, sessions: Sessions) {
  const { repository, clock } = signals
  const { binding } = requester.channel
  return createApprovalQueries({
    repository, clock, changes: signals, actor: record.leader, team: record.entry.team,
    subject: permissionSubject(binding.team, binding.member), admission: requester.access.permissions,
    current: () => sessions.get(binding.sessionId) === requester,
    authorize: (actor, member) => actor.sessionId === record.leader.sessionId && binding.team === actor.team &&
      binding.instanceId === actor.instanceId && member === binding.member,
  })
}

// An approval can interrupt a wait independently of chat delivery. Reattach
// both ways: a Leader may resume before or after a requesting member.
export function watchRequests(active: ActiveSession, sessions: Sessions, detach: Map<string, () => void>): void {
  const { record, signals } = active
  const leader = sessions.get(record.leader.sessionId)
  if (!leader || leader.channel.binding.team !== record.entry.team) return
  const candidates = leader === active ? sessions.values() : [active]
  for (const requester of candidates) {
    const { binding } = requester.channel
    if (binding.team !== record.entry.team || binding.instanceId !== record.entry.instanceId) continue
    detach.get(binding.sessionId)?.()
    detach.set(binding.sessionId, leader.pending.add(binding.sessionId, requests(record, signals, requester, sessions)))
  }
}

// Called under one read transaction for the authenticated owner. Absent
// sessions are never resumed just to populate a dashboard.
export function readRequests(record: TeamRecord, signals: Signals, sessions: Sessions) {
  const { repository } = signals
  const sources: ApprovalQueries[] = []
  let unavailable = 0
  for (const id of [record.state.leader, ...record.state.members.map(m => m.id)]) {
    const subject = permissionSubject(record.entry.team, id)
    if (!repository.transaction(tx => tx.approvals(subject).length)) continue
    const link = memberLink(repository, record, id)
    const active = sessions.get(link.sessionId)
    if (!active || !repository.transaction(tx => active.access.permissions.admitIn(tx))) {
      unavailable++
      continue
    }
    sources.push(requests(record, signals, active, sessions))
  }
  const result = createReviewSummary(sources).read()
  if (!unavailable) return result
  return { ...result, complete: false, pendingCount: null, resolvedCount: null, unavailable: result.unavailable + unavailable }
}
