/**
 * Issue #870 — the GUI approval card must show WHAT is being asked, not just
 * a sha256.
 *
 * #847 option A already writes the NON-AUTHORITATIVE human intent copy into
 * the durable approval row (`reviewPayload.intent`) and the model-facing
 * `team_list_pending_control` surfaces it. The GUI intervention card read
 * only `blockScope`, which carried the fingerprint alone, so a human
 * approving from the browser could only approve or reject blind.
 *
 * The legs below pin the projection law:
 *
 *   I1  an operation scope whose leg carries `reviewPayload.intent` exposes
 *       the intent's scalar leaves IN ADDITION to the unchanged
 *       `operationFingerprint`;
 *   I2  a leg WITHOUT an intent produces the byte-identical pre-#870 scope
 *       (no `intent` key at all — every legacy row renders as before);
 *   I3  malformed payloads (wrong types, arrays, null) degrade to I2 and
 *       never throw — a display copy must not be able to fail an approval;
 *   I4  the intent changes NO action: the legal-action set with and without
 *       the intent is identical (it participates in no decision);
 *   I5  the shared text renderer keeps the model-visible Leader line
 *       byte-stable and bounded.
 */
import { describe, expect, it } from 'vitest'
import type {
  ApprovalCaseIdentity,
  ApprovalCaseState,
  ControlRequestRecord,
} from '../control/types.js'
import { humanIntentLeaves, humanIntentText } from '../control/intent-display.js'
import { deriveInterventionItem } from '../intervention/derivation.js'
import type { RequiredAuthorityFacts } from '../intervention/types.js'

const FINGERPRINT = 'sha256:870-operation-fingerprint'
const AT = '2026-12-07T02:00:00.000Z'

const IDENTITY: ApprovalCaseIdentity = {
  approvalCaseId: 'case-issue-870',
  subject: { kind: 'instance', instanceId: 'inst-worker-870' },
  beneficiaryAuthority: 'leader',
  requestedEffect: 'ask',
  operationFingerprint: FINGERPRINT,
  correlation: 'admission:call-issue-870',
}

/** A shell-class human intent exactly as `buildHumanIntent` writes it. */
const SHELL_INTENT = {
  command: "printf '%s' 'R870_ASK'",
  operationClass: 'bash',
  workdir: '/home/user/lane-a',
  timeoutMs: 30000,
} as const

function leg(reviewPayload?: unknown): ControlRequestRecord {
  return {
    requestId: 'ctrl-issue-870',
    rootSessionId: 'root-issue-870',
    kind: 'leader-approval',
    requester: { kind: 'instance', instanceId: 'inst-worker-870', role: 'member' },
    subject: IDENTITY.subject,
    targetInstanceId: 'inst-worker-870',
    actionName: 'admission-ask',
    toolName: 'bash',
    correlation: IDENTITY.correlation,
    operationFingerprint: FINGERPRINT,
    ...(reviewPayload !== undefined
      ? { reviewPayload: reviewPayload as ControlRequestRecord['reviewPayload'] }
      : {}),
    status: 'pending',
    createdAt: AT,
    requestSequence: 11,
    approvalCaseId: IDENTITY.approvalCaseId,
    legOrdinal: 1,
    reviewAuthority: 'leader',
  }
}

function caseState(reviewPayload?: unknown): ApprovalCaseState {
  const current = leg(reviewPayload)
  return {
    identity: IDENTITY,
    legs: [current],
    escalations: [],
    currentLeg: current,
    status: 'open',
    reviewedBy: [],
  }
}

function facts(overrides: Partial<RequiredAuthorityFacts> = {}): RequiredAuthorityFacts {
  return {
    requiredAuthority: 'leader',
    reviewerAtOrAboveRequiredAuthority: true,
    desiredEffectWithinGrantCeiling: true,
    ceilingUndetermined: false,
    principalAlreadyActed: false,
    resolverExists: true,
    ...overrides,
  }
}

const reader = async (): Promise<RequiredAuthorityFacts> => facts()

describe('issue #870 — the intervention block scope carries the human intent copy', () => {
  it('I1: an operation scope exposes the intent leaves AND the unchanged fingerprint', async () => {
    const item = await deriveInterventionItem(
      caseState({ authorityScope: { operationClass: 'bash' }, intent: SHELL_INTENT }),
      reader,
    )
    expect(item?.blockScope).toEqual({
      kind: 'operation',
      operationFingerprint: FINGERPRINT,
      intent: {
        operationClass: 'bash',
        command: "printf '%s' 'R870_ASK'",
        workdir: '/home/user/lane-a',
        timeoutMs: 30000,
      },
    })
  })

  it('I2: a leg with no intent keeps the byte-identical pre-#870 scope', async () => {
    const item = await deriveInterventionItem(caseState(), reader)
    expect(item?.blockScope).toEqual({ kind: 'operation', operationFingerprint: FINGERPRINT })
    expect(Object.keys(item?.blockScope ?? {})).toEqual(['kind', 'operationFingerprint'])
  })

  it('I3: malformed payloads degrade to I2 and never throw', async () => {
    const shapes: readonly unknown[] = [
      { intent: 'not-an-object' },
      { intent: ['not', 'an', 'object'] },
      { intent: null },
      { intent: {} },
      {},
      [],
      null,
      'opaque-string',
    ]
    for (const shape of shapes) {
      const item = await deriveInterventionItem(caseState(shape), reader)
      expect(item?.blockScope, JSON.stringify(shape)).toEqual({
        kind: 'operation',
        operationFingerprint: FINGERPRINT,
      })
    }
  })

  it('I4: the intent changes no action (display copy only)', async () => {
    const without = await deriveInterventionItem(caseState(), reader)
    const withIntent = await deriveInterventionItem(
      caseState({ intent: SHELL_INTENT }),
      reader,
    )
    expect(withIntent?.legalActions).toEqual(without?.legalActions)
    expect(withIntent?.status).toBe(without?.status)
    expect(withIntent?.responseBehavior).toBe(without?.responseBehavior)
    expect(withIntent?.derivationReasons).toEqual(without?.derivationReasons)
    // An intent that would look dangerous still derives from facts only.
    const denyFacts = async (): Promise<RequiredAuthorityFacts> => facts({
      desiredEffectWithinGrantCeiling: false,
    })
    const denied = await deriveInterventionItem(
      caseState({ intent: { command: 'rm -rf /', operationClass: 'bash' } }),
      denyFacts,
    )
    expect(denied?.legalActions).toEqual((await deriveInterventionItem(caseState(), denyFacts))?.legalActions)
  })

  it('I5: the shared text renderer stays byte-stable and bounded', () => {
    // The exact line the model-visible Leader notification prints (#847).
    expect(humanIntentText({ intent: SHELL_INTENT })).toBe(
      "bash printf '%s' 'R870_ASK' (workdir /home/user/lane-a)",
    )
    // Whitespace is collapsed (the durable command may be multi-line).
    expect(humanIntentText({ intent: { operationClass: 'bash', command: 'a\nb   c' } }))
      .toBe('bash a b c')
    // A file-class intent never carries content, only its digest and size.
    expect(humanIntentText({
      intent: {
        operationClass: 'file',
        resourceKey: 'team/notes.md',
        contentHash: 'sha256:abc',
        byteLength: 12,
        truncated: true,
      },
    })).toBe('file team/notes.md contentHash=sha256:abc bytes=12 [truncated]')
    // Bounds: one leaf is truncated with the marker, the line stays short.
    const longCommand = 'x'.repeat(5000)
    const leaves = humanIntentLeaves({ intent: { operationClass: 'bash', command: longCommand } })
    expect(leaves?.['command']).toMatch(/…$/)
    expect(String(leaves?.['command']).length).toBe(2048)
    expect(humanIntentText({ intent: { operationClass: 'bash', command: longCommand } })?.length)
      .toBeLessThanOrEqual(256)
    // No intent at all → no line.
    expect(humanIntentText({})).toBeUndefined()
    expect(humanIntentText(undefined)).toBeUndefined()
  })
})
