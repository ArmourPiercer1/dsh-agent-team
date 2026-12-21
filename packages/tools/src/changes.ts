import type { Operations } from './operations.ts'
import { fields, type Operation } from './codec.ts'

const member = { type: 'string', required: true, description: 'Current member ID.' }
const identity = { type: 'string', required: true }
const base = {
  member,
  expectedRevision: {
    type: 'integer',
    required: true,
    description: 'Current revision returned by team_member_permissions.',
  },
  key: {
    type: 'object',
    required: true,
    additionalProperties: false,
    properties: { source: identity, owner: identity, name: identity },
    description: 'Exact binding returned by team_member_permissions.',
  },
  action: { type: 'string', required: true, enum: ['read', 'write', 'execute', 'web'] },
}

function takeMember(input: unknown) {
  if (typeof input !== 'string' || !input.trim()) throw new Error('member is required')
  return input
}

export function changes(ops: Operations): Operation[] {
  const result: Operation[] = []
  const { memberPermissions, change, mayChange } = ops
  if (memberPermissions)
    result.push({
      name: 'team_member_permissions',
      description:
        'List the declared tool bindings of a member and current permission revision. A binding does not imply access.',
      parameters: { member },
      async run(input) {
        return memberPermissions(takeMember(fields(input, ['member']).member))
      },
    })
  if (!change || !mayChange) return result
  for (const name of ['team_grant_permission', 'team_revoke_permission'] as const) {
    if (!mayChange(name)) continue
    const grant = name === 'team_grant_permission'
    const parameters = grant
      ? {
          ...base,
          value: {
            type: 'json',
            required: true,
            description: 'File rule or effect within the approved ceiling. Use null to restore the template.',
          },
        }
      : base
    result.push({
      name,
      parameters,
      description: grant
        ? 'Change a member permission persistently within the approved ceiling.'
        : 'Revoke one member permission with a persistent explicit denial.',
      async run(input) {
        if (!mayChange(name)) throw new Error('Team permission change unavailable')
        const { member: id, ...request } = fields(input, Object.keys(parameters))
        return change(takeMember(id), name, request)
      },
    })
  }
  return result
}
