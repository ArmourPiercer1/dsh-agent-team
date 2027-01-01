import { officerOccupied } from './officer.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Blueprint, TeamState } from '@dsh-agent-team/domain'
import type { Link, Repository, Transaction } from '@dsh-agent-team/storage'
import { initializeMemberSkills, initializeTeamSkills } from '@dsh-agent-team/runtime/application/skills'
import { createBlueprintCatalog } from './catalog.ts'
import { isRecord } from './config.ts'
import { createTeamDirectory, type DirectoryEntry } from './directory.ts'
import { teamActions } from './team-roles.ts'
import { createMembership } from './membership.ts'
import { readPlan, savePlan, type Plan } from './team-plan.ts'
import { readTeamModeIn, writeTeamMode, type TeamMode } from './managed-record.ts'

export type TeamRecord = Readonly<{
  entry: DirectoryEntry
  plan: Plan
  blueprint: Blueprint
  leader: Link
  state: TeamState
  mode: TeamMode
}>

type Confirmation = Readonly<{ current(): boolean; wasJustCreated(id: string): boolean }>
const within = (tx: Transaction): Repository => ({ transaction: run => run(tx) })
const pointer = (team: string, member: string) => 'dsh.member-session.v1:' + team + ':' + member
const skillPath = (path: string): string => path.startsWith('~/') ? join(homedir(), path.slice(2)) : path

export function quotaOf(
  blueprint: Blueprint,
  field: 'maxInstances' | 'maxConcurrent',
  perTemplate = false,
): number {
  const quotas = blueprint.data.quotas
  const bound = (part: unknown) => {
    const n = isRecord(part) ? part[field] : undefined
    if (n === undefined) return Number.MAX_SAFE_INTEGER
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) throw new Error('invalid member quota')
    return n
  }
  if (quotas === undefined) return Number.MAX_SAFE_INTEGER
  if (!isRecord(quotas)) throw new Error('invalid quota')
  return bound(perTemplate ? quotas.members : quotas.team)
}

export function recordTeam(
  repository: Repository,
  entry: DirectoryEntry,
  source: string,
  plan: Plan,
  checks: Confirmation,
  mode: TeamMode = 'native',
): void {
  repository.transaction(tx => {
    const scope = within(tx)
    const { team, leaderSessionId: sessionId, instanceId } = entry
    const { blueprint } = createBlueprintCatalog(scope).create(team, source, plan.preview)
    initializeTeamSkills(tx, team, blueprint, skillPath)
    const templates = plan.preview.templates.filter(t => t.role === 'member').map(t => t.templateId)
    const member = plan.preview.templates.find(t => t.role === 'leader')?.templateId
    if (!member || templates.includes(member)) throw new Error('missing or duplicated leader')
    savePlan(tx, team, plan)
    createMembership(scope, { sessionId, instanceId }, checks).createLeader({
      commandId: randomUUID(),
      team,
      member,
      templates,
      limit: quotaOf(blueprint, 'maxInstances'),
    })
    createTeamDirectory(scope).register(tx, entry)
    writeTeamMode(tx, team, mode)
    if (!checks.current()) throw new Error('Team creation cancelled')
  })
}

export function availableSeats(record: TeamRecord, template: string): number {
  const { state, blueprint, leader } = record
  if (!state.templates.includes(template) || !teamActions(blueprint, leader, state).includes('create-member'))
    return 0
  if (officerOccupied(blueprint, state, template)) return 0
  const team = state.limit - state.members.length
  const role =
    quotaOf(blueprint, 'maxInstances', true) - state.members.filter(m => m.template === template).length
  return Math.max(0, Math.min(team, role))
}

export function recordMember(
  repository: Repository,
  record: TeamRecord,
  sessionId: string,
  template: string,
  checks: Confirmation & { admit(tx: Transaction): boolean },
  memberId?: string,
): Link {
  return repository.transaction(tx => {
    if (!checks.admit(tx)) throw new Error('leader authorization expired')
    const { leader, entry, state } = record
    const { team, instanceId } = leader
    const member = memberId ?? randomUUID()
    const latest = readTeam(within(tx), entry.workspace, team, instanceId)
    if (
      latest.leader.sessionId !== leader.sessionId ||
      latest.state.revision !== state.revision ||
      !availableSeats(latest, template)
    )
      throw new Error('TEAM_MEMBERS_CHANGED')
    createMembership(within(tx), { sessionId: leader.sessionId, instanceId }, checks).createMember({
      commandId: randomUUID(),
      sessionId,
      member,
      template,
    })
    initializeMemberSkills(tx, team, latest.blueprint, member, template, skillPath)
    const link = tx.binding(sessionId)
    if (
      link?.role !== 'member' ||
      link.team !== team ||
      link.instanceId !== instanceId ||
      link.member !== member ||
      !checks.current()
    )
      throw new Error('Team member registration failed')
    tx.create(pointer(team, member), { sessionId })
    return link
  })
}

export function memberLink(repository: Repository, record: TeamRecord, member: string): Link {
  const { team, instanceId } = record.entry
  if (member === record.leader.member) return record.leader
  if (!record.state.members.some(row => row.id === member)) throw new Error('unknown Team member')
  return repository.transaction(tx => {
    const row = tx.get(pointer(team, member))
    if (
      row?.revision !== 1 ||
      row.appliedRevision !== 1 ||
      row.pending ||
      typeof row.value.sessionId !== 'string'
    )
      throw new Error('missing member session')
    const link = tx.binding(row.value.sessionId)
    if (
      !link ||
      link.instanceId !== instanceId ||
      link.member !== member ||
      link.team !== team ||
      link.role !== 'member'
    )
      throw new Error('unverified Team member')
    return link
  })
}

// A dashboard read uses the stored directory and binding only. It must not
// resume sessions, claim ownership of a host session or start model activity.
export function readTeam(
  repository: Repository,
  workspace: string,
  team: string,
  instanceId: string,
): TeamRecord {
  return repository.transaction(tx => {
    const scope = within(tx)
    const entry = createTeamDirectory(scope).get(
      team,
      e => e.workspace === workspace && e.instanceId === instanceId,
    )
    if (!entry) throw new Error('Team unavailable')
    const sessionId = entry.leaderSessionId
    const leader = tx.binding(sessionId)
    if (!leader || leader.role !== 'leader' || leader.team !== team || leader.instanceId !== instanceId) {
      throw new Error('invalid Team leader')
    }
    const state = createMembership(
      scope,
      { sessionId, instanceId },
      {
        current: () => tx.binding(sessionId)?.team === team,
        wasJustCreated: () => false,
      },
    ).reopen()
    const { blueprint } = createBlueprintCatalog(scope).restore(team)
    return { entry, leader, state, blueprint, plan: readPlan(scope, team), mode: readTeamModeIn(tx, team) }
  })
}
