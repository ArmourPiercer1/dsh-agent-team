import { fields, type Operation } from './codec.ts'
import type { Operations } from './operations.ts'

const revision = {
  type: 'integer',
  required: true,
  description: 'Current skill revision returned by team_skill_status.',
} as const
const text = (description: string) => ({ type: 'string', required: true, description }) as const

function expectedRevision(input: unknown): number {
  const value = fields(input, ['expectedRevision']).expectedRevision
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Error('invalid skill revision')
  }
  return value
}

export function skills(operations: Operations): Operation[] {
  const result: Operation[] = []
  const { skillStatus, skillLibrarySet, skillLibraryRemove, memberSkillChange } = operations
  if (skillStatus) {
    result.push({
      name: 'team_skill_status',
      description: 'Read the team runtime skill libraries, revisions, and member mounts.',
      parameters: {},
      async run(input) {
        fields(input, [])
        return skillStatus()
      },
    })
  }
  if (skillLibrarySet) {
    result.push({
      name: 'team_skill_library_set',
      description: 'Add or replace one runtime skill library descriptor and its inventory.',
      parameters: {
        expectedRevision: revision,
        library: { type: 'json', required: true, description: 'Library id, path, and skills with content hashes.' },
      },
      async run(input) {
        const args = fields(input, ['expectedRevision', 'library'])
        const expected = expectedRevision({ expectedRevision: args.expectedRevision })
        return skillLibrarySet({ expectedRevision: expected, library: args.library })
      },
    })
  }
  if (skillLibraryRemove) {
    result.push({
      name: 'team_skill_library_remove',
      description: 'Remove one runtime skill library that has no mounted skills.',
      parameters: {
        expectedRevision: revision,
        library: text('Runtime library id.'),
      },
      async run(input) {
        const args = fields(input, ['expectedRevision', 'library'])
        const expected = expectedRevision({ expectedRevision: args.expectedRevision })
        if (typeof args.library !== 'string' || !args.library) throw new Error('invalid library')
        return skillLibraryRemove({ expectedRevision: expected, library: args.library })
      },
    })
  }
  if (memberSkillChange) {
    result.push({
      name: 'team_member_skill_change',
      description: 'Mount, refresh, or unmount one skill for a member within its template policy.',
      parameters: {
        expectedRevision: revision,
        member: text('Member instance id.'),
        library: text('Runtime library id.'),
        name: text('Skill name.'),
        action: {
          type: 'string',
          required: true,
          enum: ['mount', 'update', 'unmount'],
          description: 'Mount, refresh an existing mount, or unmount.',
        },
      },
      async run(input) {
        const args = fields(input, ['expectedRevision', 'member', 'library', 'name', 'action'])
        const expected = expectedRevision({ expectedRevision: args.expectedRevision })
        const { member, library, name, action } = args
        if (typeof member !== 'string' || !member || typeof library !== 'string' || !library ||
          typeof name !== 'string' || !name || action !== 'mount' && action !== 'update' && action !== 'unmount') {
          throw new Error('invalid member skill change')
        }
        return memberSkillChange({ expectedRevision: expected, member, library, name, action })
      },
    })
  }
  return result
}
