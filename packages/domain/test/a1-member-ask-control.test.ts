/**
 * ROUND 185 — the MEMBER ask lane must be DECIDABLE, refused at parse time
 * (`MEMBER_ASK_WITHOUT_CONTROL`).
 *
 * MEASURED DEFECT (`.artifacts/r184/fleet/r184-w1-diag/REPORT.md`, M2): a
 * member template declared a shell-class `ask` lane while its `memberEnvelopes`
 * entry omitted `request-control`. The blueprint LOADED, `team.create`
 * SUCCEEDED, and the failure only appeared at TOOL-CALL time as the illegible
 * `ADMISSION_ALPHA6_CASE_LEG_REFUSED` ("operation 'request-control' ... is
 * outside the caller's mutation envelope"). Writing the approval case for a
 * held call is itself a mutation-envelope operation, so without
 * `request-control` in the caller's envelope the declared ask can never be
 * opened, never be decided and never be consumed.
 *
 * This is a CROSS-FIELD invariant (template capabilities × memberEnvelopes),
 * so it lives in the document validator, not in the per-template capabilities
 * validator. The stable name is carried in `details.code` — the closed
 * `TeamContractErrorCode` v1 vocabulary stays untouched (contract change rules:
 * `packages/contracts/src/errors.ts`), exactly like the existing
 * `details.reason` facts.
 *
 * What this file pins:
 *  - REJECT: member ask + no `memberEnvelopes` entry at all;
 *  - REJECT: member ask + an envelope that omits `request-control`;
 *  - ACCEPT: member ask + `request-control` in the envelope (the ask survives
 *    parsing verbatim — the check decides decidability, never the lane);
 *  - ACCEPT: the LEADER is exempt (its asks ride the human approval waterfall,
 *    not the Member control leg);
 *  - ACCEPT: `permissions.default: 'ask'` is NOT an ask RULE (no rule, no hold
 *    to decide, so no envelope is owed);
 *  - ACCEPT: a member with `request-control` and no ask lane is untouched
 *    (the pre-existing, correct shape must not be tightened).
 *
 * @module @dsh-agent-team/domain/test/a1-member-ask-control
 */

import { describe, expect, it } from 'vitest'

import {
  BLUEPRINT_COMPOSITION_REFUSAL_CODES,
  parseBlueprint,
} from '../blueprint/src/index.js'
import type { TemplatePermissionPolicy } from '../blueprint/src/index.js'
import { expectCode } from './t2-helpers.js'

/** `capabilities.permissions` lines for a MEMBER template (6/8-space indent). */
function memberAskWrite(): string[] {
  return [
    '      permissions:',
    '        default: deny',
    '        allow: []',
    '        ask:',
    '          - tool: write',
    '            resource:',
    '              kind: exact',
    '              path: "/work/report.md"',
    '        deny: []',
  ]
}

/** `capabilities.permissions` lines for a LEADER template (4/6-space indent). */
function leaderAskBash(): string[] {
  return [
    '    teamTools:',
    '      kind: allow',
    '      items: []',
    '    builtinToolDeny: []',
    '    skills:',
    '      kind: allow',
    '      items: []',
    '    mcp:',
    '      kind: allow',
    '      items: []',
    '    permissions:',
    '      default: deny',
    '      allow: []',
    '      ask:',
    '        - tool: bash',
    '          resource:',
    '            kind: any',
    '      deny: []',
  ]
}

/** A member policy whose only disposition is `default: ask` (no rule). */
function memberDefaultAskOnly(): string[] {
  return [
    '      permissions:',
    '        default: ask',
    '        allow: []',
    '        ask: []',
    '        deny: []',
  ]
}

const NO_ASK_MEMBER: string[] = [
  '      permissions:',
  '        default: deny',
  '        allow: []',
  '        ask: []',
  '        deny: []',
]

/** The member envelope entries (already indented), or the empty list. */
function envelopeLines(entries: readonly string[][]): string[] {
  if (entries.length === 0) return ['memberEnvelopes: []']
  return ['memberEnvelopes:', ...entries.flat()]
}

function withRequestControl(): string[] {
  return [
    '  - templateId: worker',
    '    envelope:',
    '      allow:',
    '        - send-message',
    '        - request-control',
    '      deny: []',
  ]
}

function withoutRequestControl(): string[] {
  return [
    '  - templateId: worker',
    '    envelope:',
    '      allow:',
    '        - send-message',
    '        - report-progress',
    '      deny: []',
  ]
}

interface SourceOptions {
  readonly leaderPermissions?: readonly string[]
  readonly memberPermissions?: readonly string[]
  readonly envelopes?: readonly string[][]
}

/** A minimal, otherwise well-formed v3 document with one `worker` member. */
function blueprintSource(options: SourceOptions = {}): string {
  const memberPermissions = options.memberPermissions ?? memberDefaultAskOnly()
  return [
    '---',
    'schemaVersion: 3',
    'blueprintId: team.ask',
    'revision: "1"',
    'leader:',
    '  templateId: leader',
    '  persona: "Lead."',
    ...(options.leaderPermissions === undefined
      ? []
      : ['  capabilities:', ...options.leaderPermissions]),
    'members:',
    '  - templateId: worker',
    '    persona: "Worker."',
    '    capabilities:',
    '      teamTools:',
    '        kind: deny',
    '      builtinToolDeny: []',
    '      skills:',
    '        kind: allow',
    '        items: []',
    '      mcp:',
    '        kind: allow',
    '        items: []',
    ...memberPermissions,
    'requirements: []',
    ...envelopeLines(options.envelopes ?? []),
    'policyStates: []',
    'permissionMutationEnvelope:',
    '  rules: []',
    'teamHardEnvelope:',
    '  rules: []',
    'metadata: {}',
    '---',
    '',
  ].join('\n')
}

/** Read the worker's normalized policy (fails the test if absent). */
function workerPolicyOf(source: string): TemplatePermissionPolicy {
  const blueprint = parseBlueprint(source)
  const worker = blueprint.members[0]
  if (worker === undefined || worker.capabilities === undefined
    || worker.capabilities.permissions === undefined) {
    throw new Error('expected the worker capabilities to carry a permissions policy')
  }
  return worker.capabilities.permissions
}

describe('round 185: a MEMBER ask lane requires request-control in its envelope', () => {
  it('refuses a member ask lane when the template has NO memberEnvelopes entry', () => {
    const error = expectCode(
      () => parseBlueprint(blueprintSource({ memberPermissions: memberAskWrite() })),
      'MALFORMED_DTO',
    )
    expect(error.details?.['code']).toBe(
      BLUEPRINT_COMPOSITION_REFUSAL_CODES.MEMBER_ASK_WITHOUT_CONTROL,
    )
    expect(error.details?.['reason']).toBe('member-ask-without-control')
    expect(error.details?.['templateId']).toBe('worker')
    expect(error.details?.['path']).toBe('$.memberEnvelopes')
    expect(error.message.includes("MemberTemplate 'worker'")).toBe(true)
    expect(error.message.includes("'write'")).toBe(true)
    expect(error.message.includes('request-control')).toBe(true)
    expect(error.message.includes('fail closed at tool-call time')).toBe(true)
  })

  it('refuses a member ask lane whose envelope omits request-control', () => {
    const error = expectCode(
      () => parseBlueprint(blueprintSource({
        memberPermissions: memberAskWrite(),
        envelopes: [withoutRequestControl()],
      })),
      'MALFORMED_DTO',
    )
    expect(error.details?.['code']).toBe(
      BLUEPRINT_COMPOSITION_REFUSAL_CODES.MEMBER_ASK_WITHOUT_CONTROL,
    )
    expect(error.details?.['templateId']).toBe('worker')
    expect(error.details?.['path']).toBe('$.memberEnvelopes[0].envelope.allow')
    expect(error.details?.['askTools']).toEqual(['write'])
  })

  it('accepts a member ask lane when the envelope allows request-control', () => {
    const policy = workerPolicyOf(blueprintSource({
      memberPermissions: memberAskWrite(),
      envelopes: [withRequestControl()],
    }))
    expect(policy.ask.length).toBe(1)
    expect(policy.ask[0]?.tool).toBe('write')
  })

  it('keeps the LEADER exempt: a leader ask lane needs no envelope at all', () => {
    const blueprint = parseBlueprint(blueprintSource({
      leaderPermissions: leaderAskBash(),
      envelopes: [],
    }))
    const leaderPolicy = blueprint.leader.capabilities?.permissions
    expect(leaderPolicy?.ask.length).toBe(1)
    expect(leaderPolicy?.ask[0]?.tool).toBe('bash')
  })

  it('does not treat permissions.default: ask as an ask RULE', () => {
    // The worker's policy has NO ask rule, so there is no hold to decide and no
    // envelope is owed: this is the legacy `default: ask` shape and must parse.
    const policy = workerPolicyOf(blueprintSource({
      memberPermissions: memberDefaultAskOnly(),
      envelopes: [],
    }))
    expect(policy.default).toBe('ask')
    expect(policy.ask.length).toBe(0)
  })

  it('leaves a member with request-control and no ask lane untouched', () => {
    const policy = workerPolicyOf(blueprintSource({
      memberPermissions: NO_ASK_MEMBER,
      envelopes: [withRequestControl()],
    }))
    expect(policy.ask.length).toBe(0)
    expect(policy.deny.length).toBe(0)
  })
})
