/**
 * Round 149 — the Leader-facing TRANSFER notice.
 *
 * WHY THIS EXISTS (measured, round 149):
 *
 * The A6-PR2c transfer consumer re-notified the Leader through the SAME
 * creation-time renderer (`renderLeaderApprovalNotification`), which derives
 * every line from the durable REQUEST record. That record is
 * byte-identical before and after a transfer (`reviewAuthority: "leader"`
 * is the case's authority FLOOR, written at creation; the transfer is a
 * SEPARATE durable fact). Consequence: the Leader's only model-visible
 * channel could not distinguish
 *
 *   "a delegated leg is with the Officer — not yours to decide"
 * from
 *   "the Officer just handed this leg back to you — decide now",
 *
 * so a Leader that had correctly left a delegated leg to the Officer kept
 * leaving it alone after the handoff. Measured in world `r148-ship`
 * blueprint revision 3: ask recorded 00:29:10.815Z, wake routed to the
 * Officer (not the Leader), `control-current-leg-transferred` (cause
 * `officer-handoff`, with a reason) at 00:29:21.011Z, and then NO decision
 * for 8 m 52 s until a human told the Leader in the GUI that the leg was
 * its own to decide.
 *
 * The fix is TEXT ONLY, on the LEADER side, and deliberately so:
 * - the durable authority is unchanged (the transfer fact is the authority;
 *   `team_resolve_control` still re-reads the leg and still refuses a
 *   decided/terminal leg);
 * - the notice carries NO decision and names NO capability;
 * - the token is DISTINCT (`[team-control-transferred requestId=…]`) so an
 *   at-least-once redelivery is recognizable and cannot be mistaken for
 *   the creation-time `[team-control requestId=…]` notice;
 * - the text names the handoff actor, cause, reason and timestamp — the
 *   fields that actually tell a Leader the leg moved, none of which the
 *   request record carries.
 *
 * The creation-time renderer is untouched: its bytes are pinned by the C1
 * goldens, and a pre-Alpha.6 row has no transfer at all.
 */

import type { ControlRequestRecord, ControlSubject, CurrentLegTransferRecord } from './types.js'

/** The delivery seam shape (the glue's `deliverRootControlNotification`). */
export interface LeaderTransferNotifierDeliver {
  (input: {
    readonly rootSessionId: string
    readonly requestId: string
    readonly text: string
  }): Promise<void>
}

/** Defensively bound one display field (same bound as the creation notice). */
const FIELD_DISPLAY_MAX = 256

function bounded(value: string | undefined): string | undefined {
  if (value === undefined) return undefined
  const text = value.length > 0 ? value.replace(/\s+/g, ' ').trim() : ''
  if (text.length === 0) return undefined
  return text.length > FIELD_DISPLAY_MAX ? `${text.slice(0, FIELD_DISPLAY_MAX - 1)}…` : text
}

function subjectOfDisplay(subject: ControlSubject): string {
  switch (subject.kind) {
    case 'instance':
      return `instance ${subject.instanceId}`
    case 'template':
      return `template ${subject.templateId}`
    case 'team':
      return `team ${subject.rootSessionId}`
  }
}

function actorOfDisplay(transfer: CurrentLegTransferRecord): string {
  return transfer.actor.kind === 'officer'
    ? `officer ${transfer.actor.instanceId}`
    : 'trusted-team-runtime'
}

/**
 * Render the model-visible LEADER notice for ONE durable current-leg
 * transfer (pure: no ports, no clock, deterministic per fact).
 *
 * @param request - the durable leg row the transfer points at.
 * @param transfer - the durable `control-current-leg-transferred` record.
 */
export function renderLeaderTransferNotification(
  request: ControlRequestRecord,
  transfer: CurrentLegTransferRecord,
): string {
  const requester =
    request.requester.kind === 'instance'
      ? request.requester.instanceId
      : `human:${request.requester.humanId}`
  const lines: string[] = [
    `[team-control-transferred requestId=${transfer.currentLegRequestId}]`,
    'The review of this Team member operation was handed back to you. It is now YOURS to decide.',
    '',
    `requestId: ${transfer.currentLegRequestId}`,
    `requester: ${requester}`,
    `subject: ${subjectOfDisplay(request.subject)}`,
    ...(request.targetInstanceId !== undefined ? [`target: ${request.targetInstanceId}`] : []),
  ]
  const tool = bounded(request.toolName)
  if (tool !== undefined) lines.push(`tool: ${tool}`)
  const summary = bounded(request.summary)
  if (summary !== undefined) lines.push(`summary: ${summary}`)
  lines.push(
    `approvalCase: ${transfer.approvalCaseId}`,
    `leg: ${String(transfer.legOrdinal)}`,
    `reviewAuthority: ${request.reviewAuthority ?? 'leader'}`,
    `handedOffBy: ${actorOfDisplay(transfer)}`,
    `cause: ${transfer.cause}`,
    ...(transfer.reason !== undefined ? [`reason: ${bounded(transfer.reason) ?? transfer.reason}`] : []),
    `transferredAt: ${transfer.transferredAt}`,
    '',
    'This leg is no longer with the previous reviewer: that reviewer has no act left on it and cannot decide it.',
    'Decide with `team_resolve_control` using this EXACT requestId and a `decision` of `allow` or `deny`.',
    'Recover or inspect pending requests with `team_list_pending_control`.',
  )
  return lines.join('\n')
}
