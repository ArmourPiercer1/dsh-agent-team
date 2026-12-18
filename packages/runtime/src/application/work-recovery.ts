import type { Assignment, TeamState } from '@dsh-agent-team/domain'
import type { Message } from './messages.ts'

export type WorkRecoveryWork = Readonly<{ get(): TeamState | null }>
export type WorkRecoveryMailbox = Readonly<{ recoverUnknown(): readonly Message[] }>
export type WorkRecoveryInput = Readonly<{
  work: WorkRecoveryWork
  mailboxes: readonly WorkRecoveryMailbox[]
}>
export type PendingWork = Readonly<{
  member: string
  work: string
  mode: Assignment['mode']
}>
export type WorkRecoveryResult = Readonly<{
  team: TeamState | null
  pending: readonly PendingWork[]
  recovered: readonly Message[]
}>

export class RecoveryError extends Error {
  readonly partial: WorkRecoveryResult

  constructor(partial: WorkRecoveryResult, cause: unknown) {
    super('work recovery partially failed', { cause })
    this.name = 'RecoveryError'
    this.partial = partial
  }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function invalid(message: string): never {
  throw new TypeError(message)
}

function pendingOf(team: TeamState | null): readonly PendingWork[] {
  if (team === null) return Object.freeze([])
  const pending: PendingWork[] = []
  for (const member of team.members) {
    for (const assignment of member.history) {
      if (assignment.status === 'active') {
        pending.push(Object.freeze({ member: member.id, work: assignment.work, mode: assignment.mode }))
      }
    }
  }
  return Object.freeze(pending)
}

function resultOf(
  team: TeamState | null,
  pending: readonly PendingWork[],
  recovered: readonly Message[],
): WorkRecoveryResult {
  return Object.freeze({ team, pending, recovered: Object.freeze(recovered.slice()) })
}

export function recoverWork(input: WorkRecoveryInput): WorkRecoveryResult {
  if (!record(input)) invalid('invalid recovery input')
  const work = input.work
  const mailboxes = input.mailboxes
  if (!record(work) || typeof work.get !== 'function') invalid('invalid work reader')
  const rawMailboxes: unknown = mailboxes
  if (!Array.isArray(rawMailboxes)) invalid('invalid mailbox list')
  for (const mailbox of mailboxes) {
    if (!record(mailbox) || typeof mailbox.recoverUnknown !== 'function') invalid('invalid mailbox')
  }
  const team = work.get()
  const pending = pendingOf(team)
  const recovered: Message[] = []
  for (const mailbox of mailboxes) {
    let changed: readonly Message[]
    try {
      changed = mailbox.recoverUnknown()
    } catch (cause) {
      throw new RecoveryError(resultOf(team, pending, recovered), cause)
    }
    if (!Array.isArray(changed)) invalid('invalid mailbox recovery')
    for (const message of changed) recovered.push(message)
  }
  return resultOf(team, pending, recovered)
}
