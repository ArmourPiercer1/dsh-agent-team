import type { Blueprint, TeamState } from '@dsh-agent-team/domain'
import { isRecord } from './config.ts'

type Tool = Readonly<{ owner: string; name: string }>
type Destination = { kind: 'leader' } | { kind: 'officer'; member: string } | { kind: 'hold'; reason: string }

function routingOf(blueprint: Blueprint): Record<PropertyKey, unknown> | undefined {
  const value = blueprint.data.reviewRouting
  return isRecord(value) && value.enabled === true && typeof value.officerTemplateId === 'string'
    ? value
    : undefined
}

export function officerTemplate(blueprint: Blueprint): string | undefined {
  const id = routingOf(blueprint)?.officerTemplateId
  return typeof id === 'string' ? id : undefined
}

function active(status: string): boolean {
  return status !== 'ARCHIVED' && status !== 'DISPOSED'
}

export function officerOccupied(blueprint: Blueprint, state: TeamState, template: string): boolean {
  const officer = officerTemplate(blueprint)
  return (
    template === officer && state.members.some(member => member.template === officer && active(member.status))
  )
}

export function assertVacancy(blueprint: Blueprint, state: TeamState, template: string): void {
  if (officerOccupied(blueprint, state, template)) {
    throw new Error('OFFICER_ALREADY_ACTIVE')
  }
}

function excepted(route: Record<PropertyKey, unknown>, template: string | undefined, tool: Tool): boolean {
  if (template === undefined) return false
  const ordinary = route.ordinaryToolApprovals
  if (!isRecord(ordinary) || !Array.isArray(ordinary.leaderExceptions)) return false
  return ordinary.leaderExceptions.some((entry: unknown) => {
    if (!isRecord(entry) || entry.memberTemplateId !== template || !isRecord(entry.tool)) return false
    return entry.tool.owner === tool.owner && entry.tool.name === tool.name
  })
}

export function reviewDestination(
  blueprint: Blueprint,
  state: TeamState,
  requester: string,
  tool: Tool,
  online: (id: string) => boolean,
): Destination {
  const raw = blueprint.data.reviewRouting
  if (raw === undefined) return { kind: 'leader' }
  const route = routingOf(blueprint)
  if (route === undefined) return { kind: 'hold', reason: 'officer-routing-invalid' }
  const ordinary = route.ordinaryToolApprovals
  if (!isRecord(ordinary) || ordinary.default !== 'officer' || !Array.isArray(ordinary.leaderExceptions)) {
    return { kind: 'hold', reason: 'officer-routing-invalid' }
  }
  const requesterTemplate = state.members.find(member => member.id === requester)?.template
  if (excepted(route, requesterTemplate, tool)) return { kind: 'leader' }
  const officer = route.officerTemplateId as string
  if (!state.templates.includes(officer)) return { kind: 'hold', reason: 'officer-template-unavailable' }
  const rows = state.members.filter(member => member.template === officer)
  const present = rows.filter(member => active(member.status))
  if (present.length > 1) return { kind: 'hold', reason: 'multiple-active-officers' }
  const current = present[0]
  if (current !== undefined) {
    if (requester === current.id) return { kind: 'hold', reason: 'self-review' }
    let available = false
    try {
      available = online(current.id)
    } catch {
      return { kind: 'hold', reason: 'officer-availability-unconfirmed' }
    }
    return available
      ? { kind: 'officer', member: current.id }
      : { kind: 'hold', reason: 'officer-availability-unconfirmed' }
  }
  if (rows.length === 0) return { kind: 'hold', reason: 'officer-never-hired' }
  return route.whenOfficerUnavailable === 'leader'
    ? { kind: 'leader' }
    : {
        kind: 'hold',
        reason: route.whenOfficerUnavailable === 'hold' ? 'officer-unavailable' : 'officer-routing-invalid',
      }
}
