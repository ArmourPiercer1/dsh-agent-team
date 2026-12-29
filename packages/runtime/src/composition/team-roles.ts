import { officerTemplate } from './officer.ts'
import type { Blueprint, TeamState } from '@dsh-agent-team/domain'
import type { Link } from '@dsh-agent-team/storage'
import { isRecord } from './config.ts'

const rights = {
  leader: [
    'assign-task',
    'create-member',
    'send-message',
    'resolve-control',
    'archive-member',
    'restore-member',
    'manage-skills',
  ],
  member: ['send-message', 'request-control', 'report-progress'],
} as const

export function roleInfo(
  blueprint: Blueprint,
  template: string,
): Readonly<Record<string, unknown>> | undefined {
  const { leader, members } = blueprint.data
  if (isRecord(leader) && leader.templateId === template) return leader
  if (!Array.isArray(members)) return undefined
  return members.find((item: unknown) => isRecord(item) && item.templateId === template)
}

function role(blueprint: Blueprint, link: Link, state: TeamState) {
  if (link.team !== state.id) return undefined
  if (link.role === 'leader' && link.member === state.leader) {
    const leader = blueprint.data.leader
    return isRecord(leader) ? leader : undefined
  }
  if (link.role !== 'member' || link.member === state.leader) return undefined
  const item = state.members.find(candidate => candidate.id === link.member)
  if (
    !item ||
    !state.templates.includes(item.template) ||
    item.status === 'ARCHIVED' ||
    item.status === 'DISPOSED'
  )
    return undefined
  return roleInfo(blueprint, item.template)
}

function permits(value: unknown, name: string): boolean {
  return (
    isRecord(value) &&
    Array.isArray(value.allow) &&
    value.allow.includes(name) &&
    (value.deny === undefined || (Array.isArray(value.deny) && !value.deny.includes(name)))
  )
}

// An organizational grant permits an action. The agent also needs the specific
// Team tool. The human owner's action is not an agent tool invocation.
export function teamActions(blueprint: Blueprint, link: Link, state: TeamState): readonly string[] {
  const template = role(blueprint, link, state)
  const { teamEnvelope, memberEnvelopes } = blueprint.data
  if (!template || !Array.isArray(memberEnvelopes)) return []
  const entry: unknown = memberEnvelopes.find(
    (item: unknown) => isRecord(item) && item.templateId === template.templateId,
  )
  if (!isRecord(entry)) return []
  const grants =
    link.role === 'member' && template.templateId === officerTemplate(blueprint)
      ? [...rights.member, 'resolve-control']
      : rights[link.role]
  return grants.filter(name => permits(teamEnvelope, name) && permits(entry.envelope, name))
}

export function canUseTeamTool(blueprint: Blueprint, link: Link, state: TeamState, name: string): boolean {
  const template = role(blueprint, link, state)
  if (!template) return false
  if (template.capabilities === undefined) return true
  if (!isRecord(template.capabilities)) return false
  const grants = template.capabilities.teamTools
  return (
    isRecord(grants) && grants.kind === 'allow' && Array.isArray(grants.items) && grants.items.includes(name)
  )
}
