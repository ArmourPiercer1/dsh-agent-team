import type { Operations } from './operations.ts'
import { fields, type Operation } from './codec.ts'

function validReviewNote(note: unknown): note is string {
  return (
    typeof note === 'string' &&
    note.length <= 600 &&
    note.trim().length > 0 &&
    !/[\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}\p{Cs}]/u.test(note) &&
    [...note].length <= 300
  )
}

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
        note: {
          type: 'string',
          description:
            'Only for deny. Give a short correction to the requesting member. One line of at most 300 characters, without private information.',
        },
      },
      async run(input) {
        const args = fields(input, ['member', 'id', 'digest', 'revision', 'decision', 'note'])
        const { member, id, digest, revision, decision } = args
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
        if (Object.hasOwn(args, 'note')) {
          const note = args.note
          if (decision !== 'deny' || !validReviewNote(note)) throw new TypeError('Invalid review note')
          return resolveControl({ member, id, digest, revision, decision, note })
        }
        return resolveControl({ member, id, digest, revision, decision })
      },
    },
  ]
}
