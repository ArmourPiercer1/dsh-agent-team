import type { Installation } from '@dsh-agent-team/dsh-adapter'
import { canonicalPath, decide, launchRequirements } from '@dsh-agent-team/policy'
import {
  decodeApproval,
  sameLink,
  type ConsumeCallback,
  type Link,
} from '@dsh-agent-team/runtime/application/approval'
import type { ActiveSession } from './active-session.ts'
import { permissionSubject } from './membership.ts'
import { createReviewAuthority } from './review-authority.ts'
import type { SessionGeneration } from './session-access.ts'
import { createShellPreflight, parseShellPayload, type ShellPayload } from './shell-request.ts'
import { canUseTeamTool, teamActions } from './team-roles.ts'

const MEMBER = Symbol('requesting session')
const REVIEWER = Symbol('verified team reviewer')
const OWNER = Symbol('authenticated user')
const lifetime = 10 * 60_000

export function shellAccess(
  active: ActiveSession,
  generation: SessionGeneration,
  installation: Installation,
) {
  const { record, channel, access, signals } = active
  const { blueprint, leader } = record
  const { binding: link } = channel
  const action = installation.bash?.capability.key
  const { context, snapshot } = generation.binding
  const { workspace, subject } = context
  if (
    !action ||
    subject.product !== 'team' ||
    subject.role !== 'member' ||
    subject.member !== link.member ||
    subject.session !== link.sessionId ||
    subject.teamRoot !== link.team ||
    link.role !== 'member' ||
    workspace !== record.entry.workspace ||
    !canUseTeamTool(blueprint, link, record.state, 'team_shell_ask') ||
    !teamActions(blueprint, link, record.state).includes('request-control')
  )
    return null
  const launch = launchRequirements(snapshot, { context, key: action })
  if (!launch.ok || launch.value.service !== 'pty' || launch.value.executor !== 'terminal') return null
  const requester = { ...link, id: link.member }
  const permission = permissionSubject(link.team, link.member)
  const { clock, repository } = signals
  const preflight = createShellPreflight({
    context,
    action,
    preflight(caller, request, payload) {
      if (
        !sameLink(link, caller) ||
        request.target !== workspace ||
        payload.cwd !== workspace ||
        Buffer.byteLength(payload.command) > 8192 ||
        payload.read.length + payload.write.length === 0
      )
        return false
      for (const effect of ['read', 'write'] as const) {
        for (const target of payload[effect]) {
          if (
            canonicalPath(target, workspace) !== target ||
            decide(snapshot, { context, key: action, effects: [{ effect, target }] }).verdict !== 'ask'
          )
            return false
        }
      }
      return true
    },
  })

  // The authenticated owner acts through the team's recorded principal.
  // Neither credential is a value that a tool or an HTTP body can supply.
  const authority = (consume: ConsumeCallback, reviewer?: Link) =>
    createReviewAuthority({
      ...(reviewer?.role === 'member' ? { officer: reviewer } : {}),
      subject: permission,
      requester: link,
      gate: access.permissions,
      repository,
      clock,
      ttlMs: lifetime,
      changes: signals,
      preflight,
      consume,
      resolve(auth) {
        if (generation.signal.aborted) return null
        if (auth === MEMBER) return requester
        if (auth === REVIEWER && reviewer) return { ...reviewer, id: reviewer.member }
        return auth === OWNER ? { ...leader, id: leader.member } : null
      },
      authorize(caller, op, member) {
        if (member !== link.member || generation.signal.aborted) return false
        if (sameLink(caller, leader) || (reviewer && sameLink(caller, reviewer)))
          return op === 'approve' || op === 'deny'
        return (
          sameLink(caller, link) &&
          (op === 'request' || op === 'consume' || op === 'withdraw' || op === 'expire')
        )
      },
    })
  const review = authority(() => false)
  function lookup(id: string) {
    const row = repository.transaction(tx => tx.approval(id))
    if (!row || row.subject !== permission) return null
    const item = decodeApproval(row)
    const { actor, generation: epoch } = item.payload
    if (item.revision !== context.revision || !sameLink(actor, link) || epoch !== subject.generation)
      return null
    const payload = parseShellPayload(item.payload.payload)
    if (!payload) return null
    const operation = { action: item.payload.action, target: item.payload.target, payload }
    const proof = preflight(requester, operation)
    if (!proof || proof.digest !== item.intentDigest || proof.payload !== item.payload.payload) return null
    return { item, operation }
  }
  const live = () => access.generation() === generation
  return Object.freeze({
    requester,
    permission,
    live,
    request(input: ShellPayload) {
      if (!live()) return null
      return review.request(MEMBER, {
        expectedRevision: context.revision,
        action,
        target: workspace,
        payload: input,
      })
    },
    lookup,
    withdraw(id: string) {
      return review.decide(MEMBER, 'withdraw', id, context.revision)
    },
    expire(id: string) {
      if (!live()) return null
      const found = lookup(id)
      if (
        !found ||
        found.item.status !== 'pending' ||
        signals.clock.now() < found.item.payload.deadline
      )
        return null
      return review.decide(MEMBER, 'expire', id, context.revision)
    },
    decide(id: string, revision: number, decision: 'approve' | 'deny', reviewer?: Link, note?: string) {
      if (!live() || revision !== context.revision) return null
      const found = lookup(id)
      if (!found || found.item.status !== 'pending') return null
      const result = reviewer
        ? authority(() => false, reviewer).decide(REVIEWER, decision, id, revision)
        : review.decide(OWNER, decision, id, revision)
      if (reviewer && decision === 'deny' && note !== undefined && result?.status === 'denied') {
        const pending = generation.denialNotes.get(id)
        if (pending) pending.note = note
      }
      return result
    },
    consume(id: string, claim: ConsumeCallback) {
      if (!live()) return false
      const found = lookup(id)
      if (!found || found.item.status !== 'approved') return false
      return (
        authority(claim).consume(MEMBER, {
          approvalId: id,
          expectedRevision: context.revision,
          callId: found.item.payload.callId,
          operation: found.operation,
        }).status === 'consumed'
      )
    },
  })
}

export type ShellAccess = NonNullable<ReturnType<typeof shellAccess>>
