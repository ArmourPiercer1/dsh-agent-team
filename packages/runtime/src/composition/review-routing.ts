import type { ActiveSession, Collaboration } from './active-session.ts'
import { officerTemplate, reviewDestination } from './officer.ts'
import { canUseTeamTool, teamActions } from './team-roles.ts'
import type { TeamRecord } from './team-record.ts'

export type Sessions = ReadonlyMap<string, ActiveSession>

// Routing never enlarges the governance envelope. Without the opt-in the
// Leader is notified, but decisions stay with the authenticated human.
export function mayReview(session: Collaboration) {
  const { blueprint, state } = session.record
  const link = session.channel.binding
  return (
    !!officerTemplate(blueprint) &&
    teamActions(blueprint, link, state).includes('resolve-control') &&
    canUseTeamTool(blueprint, link, state, 'team_list_pending_control') &&
    canUseTeamTool(blueprint, link, state, 'team_resolve_control')
  )
}

export function reviewerFor(record: TeamRecord, requester: string, sessions: Sessions) {
  const { blueprint, state, leader } = record
  const primary = sessions.get(leader.sessionId)
  if (!officerTemplate(blueprint)) return primary
  let officer: ActiveSession | undefined
  const route = reviewDestination(
    blueprint,
    state,
    requester,
    { owner: 'dsh.subprocess', name: 'bash' },
    id => {
      for (const current of sessions.values()) {
        const link = current.channel.binding
        if (
          link.instanceId === leader.instanceId &&
          link.team === leader.team &&
          link.member === id &&
          current.access.ready() &&
          mayReview(current)
        ) {
          officer = current
          return true
        }
      }
      return false
    },
  )
  if (route.kind === 'officer') return officer
  return route.kind === 'leader' ? primary : undefined
}
