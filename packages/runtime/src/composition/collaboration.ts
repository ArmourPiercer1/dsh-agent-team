import { createHash } from 'node:crypto'
import type { Operations } from '@dsh-agent-team/tools'
import type { ActiveSession, Collaboration } from './active-session.ts'
import { mutation } from './change.ts'
import { createDelegator } from './delegate.ts'
import { createMessageDelivery } from './deliver.ts'
import type { SessionGeneration } from './session-access.ts'
import { quotaOf } from './team-record.ts'
import { canUseTeamTool, teamActions } from './team-roles.ts'
import type { TeamSpace } from './team-space.ts'
import type { Post } from './turn.ts'

function operationId(origin: string, callId: string, kind: string): string {
  if (!callId?.trim()) throw new Error('missing host invocation')
  return (
    kind +
    '-' +
    createHash('sha256')
      .update(JSON.stringify([origin, callId]))
      .digest('hex')
  )
}

function requireSeats(leader: ActiveSession, member: string) {
  const state = leader.channel.team()
  const item = state?.members.find(m => m.id === member)
  if (!state || !item) throw new Error('unknown member')
  const other = state.members.filter(m => m.id !== member && m.status === 'RUNNING')
  if (
    other.length >= quotaOf(leader.record.blueprint, 'maxConcurrent') ||
    other.filter(m => m.template === item.template).length >=
      quotaOf(leader.record.blueprint, 'maxConcurrent', true)
  ) {
    throw new Error('concurrent member limit reached')
  }
  return state
}

export function collaboration(
  space: TeamSpace,
  { record, channel }: Collaboration,
  generation: SessionGeneration,
  post: Post,
): Operations {
  const { binding, messages } = channel
  const { entry, blueprint } = record
  const leader = binding.role === 'leader'
  const permits = (tool: string, right?: string) =>
    canUseTeamTool(blueprint, binding, record.state, tool) &&
    (!right || teamActions(blueprint, binding, record.state).includes(right))
  const id = (call: string, kind: string) => operationId(binding.sessionId, call, kind)
  const current = generation.allowed
  const self = (state = channel.team()) => state?.members.find(member => member.id === binding.member)
  const life = (action: 'archive' | 'restore') =>
    leader && permits('team_' + action + '_member', action + '-member')
      ? (call: string, member: string, expectedRevision: number) =>
          space.memberTool(
            space.live(channel),
            { action, member, expectedRevision, commandId: id(call, action) },
            generation,
          )
      : undefined
  return {
    archive: life('archive'),
    restore: life('restore'),
    memberPermissions:
      leader && permits('team_member_permissions', 'resolve-control')
        ? async id => {
            const facts = await space.permissionFacts(entry, id, current)
            if (!current() || !permits('team_member_permissions', 'resolve-control')) {
              throw new Error('member permissions unavailable')
            }
            return facts
          }
        : undefined,
    mayChange: tool => leader && permits(tool, 'resolve-control'),
    change:
      leader && teamActions(blueprint, binding, record.state).includes('resolve-control')
        ? async (id, tool, change) => {
            if (!permits(tool)) throw new Error('unavailable control')
            const member = await space.recipient(entry, id, current)
            if (!member) throw new Error('member permissions unavailable')
            const session = space.live(channel)
            return mutation(member.scope, member, { kind: 'leader', session, tool }, change)
          }
        : undefined,
    hire:
      leader && permits('team_create_member', 'create-member')
        ? async template => {
            const member = await space.hire(space.live(channel), template, current)
            return { member: member.channel.binding.member, template }
          }
        : undefined,
    assign:
      leader && permits('team_delegate', 'assign-task')
        ? async (call, input, abort) => {
            const signal = abort ? AbortSignal.any([generation.signal, abort]) : generation.signal
            const live = () => !signal.aborted && current()
            const work = id(call, 'work')
            const actor = space.live(channel)
            const member = await space.open(entry, live, input.member)
            if (member === actor || !member.access.ready() || !live()) throw new Error('inactive member')
            const state = requireSeats(actor, input.member)
            const delegator = createDelegator({
              work: channel.work,
              signal,
              launch(request) {
                const ready = () =>
                  live() &&
                  member.access.ready() &&
                  member.channel
                    .team()
                    ?.members.some(
                      m =>
                        m.id === request.member &&
                        m.generation === request.generation &&
                        m.active === request.work &&
                        m.status === 'RUNNING',
                    ) === true
                const text =
                  'Team assignment ' +
                  request.work +
                  '\n' +
                  input.prompt +
                  '\nWhen complete, use team_finish for this assignment.'
                const sent = post(member.agent, text, ready)
                return sent === 'submitted' ? 'queued' : 'unknown'
              },
            })
            return delegator.delegate({
              member: input.member,
              work,
              mode: input.mode,
              expectedRevision: state.revision,
            })
          }
        : undefined,
    result: permits('team_collect') ? work => channel.result(work) : undefined,
    send: permits('team_send_message', 'send-message')
      ? async (call, to, body, abort) => {
          const live = () => !abort?.aborted && current()
          const peer = await space.recipient(entry, to, live)
          if (!live() || (peer && peer.channel === channel)) throw new Error('unavailable recipient')
          const item = messages.submit({ id: id(call, 'mail'), recipient: to, body })
          if (item.status !== 'queued') return item
          // No current ready session: keep the durable message queued instead
          // of waking or rebuilding the recipient.
          if (!peer) return item
          const delivery = createMessageDelivery(peer.channel.messages, batch => {
            const sent = post(
              peer.agent,
              JSON.stringify(batch.map(({ sender, body }) => ({ sender, body }))),
              () => live() && peer.access.ready(),
            )
            if (sent === 'offline') return { refused: 'offline', detail: 'unavailable recipient' }
            return batch.map(row => ({
              id: row.id,
              status: sent === 'submitted' ? 'delivered' : 'unknown',
            }))
          })
          try {
            // The host post is the only submission point. A refusal before it
            // returns the whole unsubmitted batch to the queue; a caller abort
            // that happens after submission must not rewrite delivered facts.
            const result = await delivery.deliver({ releaseUncommitted: true })
            return {
              id: item.id,
              status: result.outcomes.find(row => row.id === item.id)?.status ?? 'queued',
            }
          } finally {
            delivery.release()
          }
        }
      : undefined,
    inbox: permits('team_inbox') ? after => channel.inbox({ afterSequence: after, limit: 50 }) : undefined,
    report:
      !leader && permits('team_report_progress', 'report-progress')
        ? (call, text) => {
            const assignment = self()?.active
            if (!assignment) throw new Error('no active work')
            return messages.submit({ id: id(call, 'report'), recipient: record.leader.member, body: text })
          }
        : undefined,
    finish:
      !leader && permits('team_finish', 'report-progress')
        ? async (call, work, result) => {
            const owner = await space.open(entry, current)
            if (
              !owner.access.ready() ||
              !current() ||
              !teamActions(blueprint, owner.channel.binding, owner.record.state).includes('assign-task')
            ) {
              throw new Error('inactive assignment owner')
            }
            const state = channel.team()
            if (!state) throw new Error('no matching assignment')
            // The member projection only returns its own finished work. Feed the
            // original revision back to the receipt check so an exact replay can
            // repair a missing notification, even after another assignment.
            const prior = channel.result(work)
            if (!prior && self(state)?.active !== work) throw new Error('no matching assignment')
            // The Leader's assignment authorizes completing only this member's exact
            // active work. Neither caller identity nor destination comes from the report.
            owner.channel.work.evolve({
              kind: 'finish',
              id: binding.member,
              work,
              result,
              commandId: id(call, 'finish'),
              expectedRevision: prior ? prior.revision - 1 : state.revision,
            })
            messages.submit({
              id: id(call, 'completion'),
              recipient: record.leader.member,
              body: 'Completed ' + work,
            })
            return { work, status: 'finished' }
          }
        : undefined,
  }
}
