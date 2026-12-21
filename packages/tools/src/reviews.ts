import type { Operations } from './operations.ts'
import { fields, type Operation } from './codec.ts'

export function reviews({ listControl, resolveControl }: Operations): Operation[] {
  if (!listControl || !resolveControl) return []
  return [
    {
      name: 'team_list_pending_control',
      description:
        'List one-time shell requests assigned to this reviewer. Review the command and the additional paths before deciding.',
      parameters: {},
      async run(input) {
        fields(input, [])
        return listControl()
      },
    },
    {
      name: 'team_resolve_control',
      description:
        'Approve once or deny the exact pending request returned by team_list_pending_control. A stale request must be reviewed again.',
      parameters: {
        member: { type: 'string', required: true, description: 'Requesting member ID.' },
        id: { type: 'string', required: true, description: 'Request ID.' },
        digest: { type: 'string', required: true, description: 'Full request digest.' },
        revision: { type: 'integer', required: true, description: 'Request revision.' },
        decision: { type: 'string', required: true, description: 'approve or deny.' },
      },
      async run(input) {
        const { member, id, digest, revision, decision } = fields(input, [
          'member',
          'id',
          'digest',
          'revision',
          'decision',
        ])
        if (
          typeof member !== 'string' ||
          !member ||
          typeof id !== 'string' ||
          !id ||
          typeof digest !== 'string' ||
          !digest ||
          typeof revision !== 'number' ||
          !Number.isSafeInteger(revision) ||
          revision < 0 ||
          (decision !== 'approve' && decision !== 'deny')
        ) {
          throw new TypeError('Invalid review decision')
        }
        return resolveControl({ member, id, digest, revision, decision })
      },
    },
  ]
}
