import { decide, type Snapshot } from '@dsh-agent-team/policy'
import type { ActiveSession } from './active-session.ts'
import { permissionSubject } from './membership.ts'
import type { Signals } from './signals.ts'
import { memberLink, type TeamRecord } from './team-record.ts'

// Project the same compiled snapshot used by the active tool. Never rebuild
// instance permissions from a template or publish a pending revision as live.
function visibleTools(snapshot: Snapshot) {
  return snapshot.tools.map(tool => {
    const { key, effects } = tool.capability
    return {
      key,
      rules: effects.map(action => {
        const source: 'instance' | 'template' = Object.hasOwn(tool.instance, action) ? 'instance' : 'template'
        if (action === 'read' || action === 'write') {
          return { action, source, regions: tool[action] }
        }
        const decision = decide(snapshot, { context: snapshot.context, key, effects: [{ effect: action }] })
        return { action, source, access: decision.verdict }
      }),
    }
  })
}

export function inspectPermissions(
  signals: Signals,
  record: TeamRecord,
  sessions: ReadonlyMap<string, ActiveSession>,
  member: string,
) {
  const { repository } = signals
  const link = memberLink(repository, record, member)
  if (link.role !== 'member') throw new Error('Expected a Team member')
  const row = repository.transaction(tx => tx.get(permissionSubject(link.team, member)))
  if (!row) throw new Error('Member permissions unavailable')
  const { revision, appliedRevision } = row
  const inactive = (status: 'offline' | 'paused' | 'archived') => ({
    member,
    revision,
    appliedRevision,
    status,
    tools: [],
  })
  if (row.pending !== null || appliedRevision !== revision) return inactive('paused')
  if (row.value.open === false) return inactive('archived')
  if (row.value.open !== true) return inactive('paused')
  const live = sessions.get(link.sessionId)
  if (!live) return inactive('offline')
  const snapshot = live.signals === signals ? live.access.snapshot() : undefined
  const subject = snapshot?.context.subject
  if (
    !snapshot ||
    snapshot.context.revision !== revision ||
    subject?.product !== 'team' ||
    subject.role !== 'member' ||
    subject.member !== member ||
    subject.session !== link.sessionId ||
    subject.teamRoot !== link.team
  ) {
    return inactive('paused')
  }
  return { member, revision, appliedRevision, status: 'active' as const, tools: visibleTools(snapshot) }
}
