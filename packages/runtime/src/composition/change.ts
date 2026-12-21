import { createMutationService } from '@dsh-agent-team/runtime/application/permission-mutation'
import type { ActiveSession } from './active-session.ts'
import { isRecord } from './config.ts'
import { teamActions, canUseTeamTool } from './team-roles.ts'
import { leaderCeiling } from './leader-ceiling.ts'
import { permissionSubject } from './membership.ts'
import { teamPolicy, type TeamScope } from './team-policy.ts'

type Principal = Readonly<{ kind: 'owner'; current(): boolean }> |
  Readonly<{ kind: 'leader'; session: ActiveSession; tool: string }>

export function mutation(
  scope: TeamScope, target: Pick<ActiveSession, 'access' | 'signals' | 'record'>, principal: Principal, input: unknown,
) {
  const { blueprint, link, workspace } = scope
  if (link.role !== 'member') throw new Error('only member permissions can change')
  // A revoke-only tool must not be able to express a grant or a reset.
  if (principal.kind === 'leader' && principal.tool === 'team_revoke_permission') {
    if (!isRecord(input) || Object.hasOwn(input, 'value')) throw new Error('invalid revocation')
    input = { ...input, value: input.action === 'read' || input.action === 'write' ? { allow: [], default: 'deny' } : 'deny' }
  }
  const { access, signals, record } = target
  const { permissions } = access
  const admitted = permissions.admit()
  if (!admitted || !access.ready()) throw new Error('member permissions unavailable')
  const base = teamPolicy(scope, admitted)
  const service = createMutationService({
    subject: permissionSubject(link.team, link.member), repository: signals.repository,
    permissions: { admit: permissions.admit, isCurrent: permissions.isCurrent, replace: access.replace },
    resolve(auth, tx) {
      if (auth !== principal) return null
      if (principal.kind === 'owner') return principal.current() ? 'user' : null
      const { session, tool } = principal
      const leader = session.channel.binding
      return session.agent.session.id === record.leader.sessionId &&
        leader.role === 'leader' && leader.instanceId === link.instanceId && leader.team === link.team &&
        session.access.permissions.admitIn(tx) !== null && session.signals === signals &&
        (tool === 'team_grant_permission' || tool === 'team_revoke_permission') &&
        canUseTeamTool(blueprint, leader, record.state, tool) &&
        teamActions(blueprint, leader, record.state).includes('resolve-control') ? 'leader' : null
    },
    policy: () => base,
    envelope(actor, key) {
      const same = (row: { key: typeof key }) => key.source === row.key.source && key.owner === row.key.owner && key.name === row.key.name
      const capability = base.capabilities.find(same)
      const policy = base.tools.find(same)
      // The compiler also intersects deployment, role, template and instance limits.
      const hard = policy?.hard.find(bound => bound.source === 'tool-binding')?.rules ?? null
      const envelope = actor === 'leader' && capability ? leaderCeiling(blueprint, capability, workspace) : null
      return { hard, envelope }
    },
  })
  return service.change(principal, input)
}
