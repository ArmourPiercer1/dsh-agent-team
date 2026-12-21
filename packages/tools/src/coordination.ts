import { fields, type Operation } from './codec.ts'
import type { Operations } from './operations.ts'

const ID_LIMIT = 2048
const RECIPIENT_LIMIT = 512
const TEXT_LIMIT = 65536

type DelegationMode = 'sync' | 'async'

function invalid(name: string): never {
  throw new Error(`invalid ${name}`)
}

function text(value: unknown, limit: number, name: string): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.length > limit) return invalid(name)
  return value
}

function delegationMode(value: unknown): DelegationMode {
  if (value === 'sync' || value === 'async') return value
  return invalid('mode')
}

function stringField(description: string) {
  return { type: 'string', description, required: true } as const
}

export function coordination(ops: Operations): Operation[] {
  const operations: Operation[] = []
  const { hire, assign, result, send, report, finish } = ops

  if (hire) {
    operations.push({
      name: 'team_create_member',
      description:
        'Create a Team member from a template. Returns the new member ID for delegation and messages.',
      parameters: {
        template: stringField('Template ID to instantiate.'),
      },
      async run(input) {
        const args = fields(input, ['template'])
        return hire(text(args.template, ID_LIMIT, 'template'))
      },
    })
  }

  if (assign) {
    operations.push({
      name: 'team_delegate',
      timeoutMs: 610_000,
      description:
        'Delegate a task to a Team member and return a work ID. mode defaults to async. Retrieve the finished result with team_collect.',
      parameters: {
        member: stringField('Member ID that will receive the work.'),
        prompt: stringField('Instructions or task for the member.'),
        mode: {
          type: 'string',
          enum: ['sync', 'async'],
          description: 'Delegation mode; defaults to async.',
        },
      },
      async run(input, signal, callId) {
        const args = fields(input, ['member', 'prompt', 'mode'])
        const member = text(args.member, ID_LIMIT, 'member')
        const prompt = text(args.prompt, TEXT_LIMIT, 'prompt')
        const mode = 'mode' in args ? delegationMode(args.mode) : 'async'
        return assign(callId, { member, prompt, mode }, signal)
      },
    })
  }

  if (result) {
    operations.push({
      name: 'team_collect',
      description: 'Read the result of delegated work by work ID. Returns null until the work has finished.',
      parameters: {
        work: stringField('Work ID returned by team_delegate.'),
      },
      async run(input) {
        const args = fields(input, ['work'])
        return result(text(args.work, ID_LIMIT, 'work'))
      },
    })
  }

  if (send) {
    operations.push({
      name: 'team_send_message',
      description: 'Send a message to a Team member by member ID.',
      parameters: {
        member: stringField('Member ID that will receive the message.'),
        body: stringField('Message body.'),
      },
      async run(input, signal, callId) {
        const args = fields(input, ['member', 'body'])
        const member = text(args.member, RECIPIENT_LIMIT, 'member')
        const body = text(args.body, TEXT_LIMIT, 'body')
        return send(callId, member, body, signal)
      },
    })
  }

  if (report) {
    operations.push({
      name: 'team_report_progress',
      description:
        'Report progress on your active work to the Team leader. Use team_finish to complete the work.',
      parameters: {
        text: stringField('Progress update.'),
      },
      async run(input, _signal, callId) {
        const args = fields(input, ['text'])
        return report(callId, text(args.text, TEXT_LIMIT, 'text'))
      },
    })
  }

  if (finish) {
    operations.push({
      name: 'team_finish',
      description:
        'Complete your active work with a final result. The Team leader retrieves it with team_collect.',
      parameters: {
        work: stringField('Active work ID to complete.'),
        result: stringField('Final result for the work.'),
      },
      async run(input, _signal, callId) {
        const args = fields(input, ['work', 'result'])
        const work = text(args.work, ID_LIMIT, 'work')
        const value = text(args.result, TEXT_LIMIT, 'result')
        return finish(callId, work, value)
      },
    })
  }

  for (const action of ['archive', 'restore'] as const) {
    const run = ops[action]
    if (run)
      operations.push({
        name: 'team_' + action + '_member',
        description:
          action === 'archive'
            ? 'Archive a member and stop their current work.'
            : 'Make an archived member available without restarting old work.',
        parameters: {
          member: stringField('Member ID.'),
          expectedRevision: {
            type: 'integer',
            required: true,
            description: 'Revision returned by team_status.',
          },
        },
        async run(input, _signal, callId) {
          const { member, expectedRevision } = fields(input, ['member', 'expectedRevision'])
          if (
            typeof expectedRevision !== 'number' ||
            !Number.isSafeInteger(expectedRevision) ||
            expectedRevision < 0
          )
            throw new Error('invalid Team revision')
          return run(callId, text(member, ID_LIMIT, 'member'), expectedRevision)
        },
      })
  }
  return operations
}
