import type { ModelActivity } from '@dsh-agent-team/contracts'
import type { Host } from '@dsh-agent-team/dsh-adapter'
import type { ActiveSession } from './active-session.ts'
import type { Signals } from './signals.ts'
import { recentEvents } from './team-events.ts'
import { readRequests } from './team-reviews.ts'
import { sampleWindow, type PulseSample } from './pulse.ts'
import type { TeamRuntime } from './config.ts'
import { permissionSubject } from './membership.ts'
import { blueprintDetails, profile, projectRoles } from './team-preview.ts'
import { availableSeats, type TeamRecord } from './team-record.ts'

// No agent acquisition and no model discovery on this path. A temporarily
// missing host capability must not prevent inspection of existing members.
export function teamDashboard(
  host: Host,
  runtime: TeamRuntime,
  record: TeamRecord,
  signals: Signals,
  sessions: ReadonlyMap<string, ActiveSession>,
  previous: readonly PulseSample[] = [],
) {
  const { repository } = signals
  const { team, workspace, name, leaderSessionId } = record.entry
  const { state, blueprint, plan } = record
  const permissions = repository.transaction(tx => tx.get(permissionSubject(team, state.leader)))
  if (!permissions) throw new Error('Team permissions unavailable')
  const projections = () => {
    try {
      return projectRoles(host, runtime, workspace, blueprint, plan)
    } catch {
      return []
    }
  }
  const roles = projections()
  const reviews = readRequests(record, signals, sessions)
  const waiting = new Set(reviews.pending.map(row => row.requester))
  const responding = new Map<string, ModelActivity>()
  for (const session of sessions.values()) {
    const { team: bound, member } = session.channel.binding
    if (
      bound !== team ||
      session.record.entry.workspace !== workspace ||
      session.channel.binding.role !== 'member'
    )
      continue
    const activity = session.access.modelActivity()
    if (activity) responding.set(member, activity)
  }
  const members = state.members.map(({ id, status, template, generation }) => {
    const modelActivity = status === 'ARCHIVED' || status === 'DISPOSED' ? undefined : responding.get(id)
    return {
      id,
      status,
      template,
      generation,
      waiting: waiting.has(id),
      ...(modelActivity ? { modelActivity } : {}),
    }
  })
  const working = members.filter(
    member => member.status === 'RUNNING' || member.waiting || member.modelActivity,
  )
  const sampledAt = signals.clock.now()
  const samples = reviews.complete
    ? sampleWindow(previous, {
        at: sampledAt,
        active: working.length,
        waiting: working.filter(member => member.waiting).length,
      })
    : previous.filter(s => s.at > sampledAt - 3_600_000)
  const events = repository.transaction(tx => recentEvents(tx, state))
  const available = state.templates.map(id => ({
    ...profile(blueprint, plan, id),
    remaining: availableSeats(record, id),
    tools: roles.find(item => item.id === id)?.tools ?? null,
  }))
  const { blueprint: id, blueprintRevision, description } = blueprintDetails(blueprint)
  return {
    team,
    workspace,
    name,
    leaderSessionId,
    reviews,
    samples,
    events,
    sampledAt,
    memberLifecycle: true,
    revision: state.revision,
    leader: state.leader,
    members,
    roles: available,
    remaining: Math.min(
      state.limit - state.members.length,
      available.reduce((n, row) => n + row.remaining, 0),
    ),
    generation: permissions.appliedRevision,
    blueprint: id,
    blueprintRevision,
    description,
    models: plan.choices,
    backend: blueprint.backend,
    mode: record.mode,
  }
}
