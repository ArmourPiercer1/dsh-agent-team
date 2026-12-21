import type { ActiveSession } from './active-session.ts'
import type { SessionGeneration } from './session-access.ts'
import { readTeam } from './team-record.ts'
import { requests } from './team-reviews.ts'
import { mayReview, reviewerFor, type Sessions } from './review-routing.ts'
import { shellAccess } from './shell-approval.ts'

type Decision = {
  member: string
  id: string
  revision: number
  digest: string
  decision: 'approve' | 'deny'
  note?: string
}

// No actor or workspace comes from a model argument. Re-evaluate the current
// assignment on every call, and bind the actual reviewer's host session to
// the storage transaction. A user decision goes through the owner route.
export function reviewerInbox(
  sessions: Sessions,
  channel: ActiveSession['channel'],
  generation: SessionGeneration,
) {
  const caller = sessions.get(channel.binding.sessionId)
  if (
    !caller ||
    caller.channel !== channel ||
    caller.access.generation() !== generation ||
    !mayReview(caller)
  ) {
    throw new Error('Review not available')
  }
  const { entry } = caller.record
  const record = readTeam(caller.signals.repository, entry.workspace, entry.team, entry.instanceId)
  function access(session: ActiveSession) {
    const { binding } = session.channel
    const launch = session.scope.installation
    if (
      !launch ||
      session === caller ||
      binding.role !== 'member' ||
      binding.team !== entry.team ||
      binding.instanceId !== entry.instanceId ||
      reviewerFor(record, binding.member, sessions) !== caller
    )
      return null
    const epoch = session.access.generation()
    return epoch && shellAccess(session, epoch, launch)
  }
  return {
    list() {
      const pending = []
      for (const subject of sessions.values()) {
        const review = access(subject)
        if (!review) continue
        for (const row of requests(record, caller.signals, subject, sessions, channel.binding).list()) {
          const detail = review.lookup(row.id)
          if (detail && detail.item.status === 'pending' && generation.allowed())
            pending.push({
              member: row.requester,
              id: row.id,
              revision: row.revision,
              deadline: row.deadline,
              digest: detail.item.intentDigest,
              ...detail.operation.payload,
            })
        }
      }
      return { pending }
    },
    decide({ member, id, digest, revision, decision, note }: Decision) {
      for (const subject of sessions.values()) {
        if (subject.channel.binding.member !== member) continue
        const review = access(subject)
        if (!review) continue
        if (review.lookup(id)?.item.intentDigest !== digest || !generation.allowed()) break
        const result = review.decide(id, revision, decision, channel.binding, note)
        return { id, status: result?.status ?? 'stale' }
      }
      return { id, status: 'stale' }
    },
  }
}
