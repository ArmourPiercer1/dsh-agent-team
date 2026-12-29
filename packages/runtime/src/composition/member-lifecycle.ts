import { assertVacancy } from './officer.ts'
import type { ActiveSession } from './active-session.ts'
import type { SessionGeneration } from './session-access.ts'
import { memberLink } from './team-record.ts'
import { canUseTeamTool, teamActions } from './team-roles.ts'
import type { TeamState } from '@dsh-agent-team/domain'
import type { Link, Transaction } from '@dsh-agent-team/storage'
import {
  closePermissionForArchive,
  reopenPermissionForRestore,
} from '@dsh-agent-team/runtime/application/permissions'
import { createWorkService } from '@dsh-agent-team/runtime/application/work'
import { permissionSubject } from './membership.ts'

export type Action = 'archive' | 'restore'
export type MemberLife = Readonly<{
  member: string
  commandId: string
  expectedRevision: number
  action: Action
}>

type Authority = { owner: () => boolean } | { generation: SessionGeneration }
type Pool = {
  sessions: ReadonlyMap<string, ActiveSession>
  retire(sessionId: string): Promise<void>
}

function checkAuthority(leader: ActiveSession, action: Action, auth: Authority) {
  if ('owner' in auth) {
    if (!auth.owner()) throw new Error('Team operation cancelled')
    return
  }
  const { generation } = auth
  const { blueprint } = leader.record
  const { binding } = leader.channel
  const state = leader.channel.team()
  if (
    generation !== leader.access.generation() ||
    !generation.allowed() ||
    !state ||
    !canUseTeamTool(blueprint, binding, state, 'team_' + action + '_member') ||
    !teamActions(blueprint, binding, state).includes(action + '-member')
  ) {
    throw new Error('Team lifecycle operation unavailable')
  }
}

export async function memberLife(pool: Pool, leader: ActiveSession, input: MemberLife, auth: Authority) {
  if (
    Reflect.ownKeys(input).some(
      key =>
        typeof key !== 'string' ||
        !['member', 'expectedRevision', 'commandId', 'action'].includes(key) ||
        !('value' in (Object.getOwnPropertyDescriptor(input, key) ?? {})),
    )
  ) {
    throw new TypeError('invalid member lifecycle command')
  }
  const { action, member, commandId, expectedRevision } = input
  if (action !== 'archive' && action !== 'restore') throw new TypeError('invalid member lifecycle action')
  const { binding } = leader.channel
  checkAuthority(leader, action, auth)
  if (
    binding.role !== 'leader' ||
    member === binding.member ||
    leader.record.entry.leaderSessionId !== binding.sessionId ||
    pool.sessions.get(binding.sessionId) !== leader ||
    !leader.access.ready()
  ) {
    throw new Error('Team leader identity changed')
  }

  if (action === 'restore') {
    const now = leader.channel.work.get()
    const candidate = now?.members.find(item => item.id === member)
    if (now && candidate?.status === 'ARCHIVED')
      assertVacancy(leader.record.blueprint, now, candidate.template)
  }

  // The work transition, its command receipt, the durable permission close and
  // pending approval retirement commit in one transaction. On replay the work
  // service returns the current state, which can be newer than this command.
  let state: TeamState | undefined
  let link: Link | undefined
  leader.signals.repository.transaction((tx) => {
    const storageScope: Parameters<typeof memberLink>[0] = {
      transaction<R>(operation: (current: Transaction) => R): R {
        return operation(tx)
      },
    }
    const workScope: Parameters<typeof createWorkService>[0] = {
      transaction<R>(operation: (current: Transaction) => R): R {
        return operation(tx)
      },
    }
    const next = createWorkService(workScope, leader.channel.binding, { current: () => true }).evolve({
      kind: action, id: member, commandId, expectedRevision,
    })
    const item = next.members.find(candidate => candidate.id === member)
    if (!item) throw new Error('Team member unavailable')
    const current = memberLink(storageScope, { ...leader.record, state: next }, member)
    const subject = permissionSubject(current.team, current.member)
    if (action === 'archive' && item.status === 'ARCHIVED') closePermissionForArchive(tx, subject, current)
    if (action === 'restore' && item.status !== 'ARCHIVED') reopenPermissionForRestore(tx, subject, current)
    state = next
    link = current
  })
  if (state === undefined || link === undefined) throw new Error('Team member unavailable')
  const item = state.members.find(candidate => candidate.id === member)
  if (!item) throw new Error('Team member unavailable')
  if (action === 'archive' && item.status === 'ARCHIVED') await pool.retire(link.sessionId)
  return { team: state.id, member, action, revision: state.revision, status: item.status }
}
