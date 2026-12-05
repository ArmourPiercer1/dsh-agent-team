/**
 * ROUND 149 — a transfer notice must not be the creation notice.
 *
 * Measured failure (world `r148-ship`, blueprint revision 3): the A6-PR2c
 * transfer consumer re-notified the Leader with the creation-time renderer,
 * whose every line comes from the REQUEST record — byte-identical before and
 * after a transfer. The Leader therefore could not tell "the Officer handed
 * this back to you" from "a delegated leg exists", and left the handed-back
 * leg undecided for 8 m 52 s.
 *
 * These are the pins: the two renderers are different, the transfer renderer
 * names the handoff fields the request record does NOT carry, and both are
 * deterministic (at-least-once redelivery stays recognizable).
 */
import { describe, expect, it } from 'vitest'
import { renderLeaderApprovalNotification } from '../control/leader-notification.js'
import { renderLeaderTransferNotification } from '../control/leader-transfer-notification.js'
import type { ControlRequestRecord, CurrentLegTransferRecord } from '../control/types.js'

const request: ControlRequestRecord = {
  requestId: 'ctrl-transfer-notice-1',
  rootSessionId: 'root-transfer-notice',
  kind: 'leader-approval',
  requester: { kind: 'instance', instanceId: 'worker-1' },
  subject: { kind: 'instance', instanceId: 'worker-1' },
  targetInstanceId: 'worker-1',
  toolName: 'bash',
  summary: 'admission ask: bash (process.exec on "bash" requires approval)',
  status: 'pending',
  createdAt: 1,
  approvalCaseId: 'case-transfer-notice-1',
  legOrdinal: 1,
  reviewAuthority: 'leader',
  requiredAuthorityAtCreation: 'leader',
  beneficiaryAuthority: 'member',
} as unknown as ControlRequestRecord

const transfer: CurrentLegTransferRecord = {
  approvalCaseId: 'case-transfer-notice-1',
  currentLegRequestId: 'ctrl-transfer-notice-1',
  legOrdinal: 1,
  target: 'leader',
  cause: 'officer-handoff',
  actor: { kind: 'officer', instanceId: 'inst-officer-1' },
  transferredAt: '2026-12-05T00:29:21.011Z',
  reason: 'Ask is only a bash fingerprint: no command text to judge safety/scope.',
}

describe('round 149 — Leader transfer notice', () => {
  it('uses a DISTINCT dedup token so a redelivery cannot be read as a creation notice', () => {
    const text = renderLeaderTransferNotification(request, transfer)
    expect(text.startsWith('[team-control-transferred requestId=ctrl-transfer-notice-1]')).toBe(true)
    expect(text).not.toContain('[team-control requestId=')
  })

  it('is NOT byte-identical to the creation notice for the same request', () => {
    const creation = renderLeaderApprovalNotification(request)
    const handedOff = renderLeaderTransferNotification(request, transfer)
    expect(handedOff).not.toBe(creation)
    // The creation notice never claims a handoff, the transfer notice always does.
    expect(creation).not.toContain('handedOffBy')
    expect(handedOff).toContain('handedOffBy: officer inst-officer-1')
  })

  it('names the handoff actor, cause, reason and timestamp (none in the request row)', () => {
    const text = renderLeaderTransferNotification(request, transfer)
    expect(text).toContain('cause: officer-handoff')
    expect(text).toContain('reason: Ask is only a bash fingerprint')
    expect(text).toContain('transferredAt: 2026-12-05T00:29:21.011Z')
    expect(text).toContain('approvalCase: case-transfer-notice-1')
    expect(text).toContain('leg: 1')
    // The instruction the Leader needs: decide, with the EXACT id.
    expect(text).toContain('team_resolve_control')
    expect(text).toContain('requestId: ctrl-transfer-notice-1')
    // …and the fact that the previous reviewer has no act left on it.
    expect(text).toContain('no act left on it')
  })

  it('renders the trusted-runtime actor form and no reason when the fact has none', () => {
    const text = renderLeaderTransferNotification(request, {
      ...transfer,
      actor: { kind: 'trusted-team-runtime' },
      cause: 'officer-unavailable',
      reason: undefined,
    })
    expect(text).toContain('handedOffBy: trusted-team-runtime')
    expect(text).toContain('cause: officer-unavailable')
    expect(text).not.toContain('reason:')
  })

  it('is deterministic per fact and bounds a long reason', () => {
    expect(renderLeaderTransferNotification(request, transfer)).toBe(
      renderLeaderTransferNotification(request, transfer),
    )
    const long = renderLeaderTransferNotification(request, {
      ...transfer,
      reason: 'x'.repeat(2000),
    })
    expect(long.length).toBeLessThan(renderLeaderTransferNotification(request, transfer).length + 300)
    expect(long).toContain('…')
  })
})
