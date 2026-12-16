/**
 * a5sf-member-ask-unenforceable — round 185 Fix A: a Member template's
 * `capabilities.permissions.ask` must never be silently overridden by the
 * Member ceiling lane.
 *
 * THE MEASURED DEFECT (evidence: `.artifacts/r184/fleet/r184-w1-diag/REPORT.md`,
 * probe A): the production governed composition compiles ADMISSION lanes from
 * `memberIoCeilings` + `toolBindings` only. A template's
 * `capabilities.permissions.ask` rule is NOT represented in that plane, so a
 * ceiling lane that ALLOWS the same locator silently wins: the tool call
 * EXECUTED with `decidedBy=ALLOW` and `intervention.list` stayed empty. That is
 * a fail-OPEN hole — the operator asked a human to decide and got no case.
 *
 * THE LAW PINNED HERE: an ask is a DECISION, not an OS/ceiling grant. When the
 * derived ceiling would grant the very operation the template asked a human to
 * decide, the composition REFUSES at compile time with the typed install code
 * `MEMBER_ASK_UNENFORCEABLE` — before any Member realm, any tool, any
 * execution. The refusal names the template, the tool, the operation, the lane
 * path and the authoring fix.
 *
 * NEGATIVE CONTROL: the SHIPPED trial blueprint (`docs/trial/trial-team.v5.yaml`)
 * still compiles. Its only ask is the process-class `dsh.subprocess/bash` ask,
 * which IS carried by `toolBindings[].authorization` (the admission plane reads
 * it), so it is enforceable and must not be refused.
 *
 * @module @dsh-agent-team/runtime/test/a5sf-member-ask-unenforceable
 */

import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { parseBlueprint } from '../../domain/blueprint/src/index.js'
import { ALL_MUTATION_OPS, ENVELOPE_EXEC_OPS } from '../admission/index.js'
import { deriveProductRealmPlanFromBlueprint } from '../team-services/src/index.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKTREE = resolve(HERE, '..', '..', '..')

const AUTHORITY = Object.freeze({ revision: 'rev-185', admitted: true })
const FACES = Object.freeze({ web: true, process: true })

const LEADER = [
  'leader:',
  '  templateId: leader',
  '  persona: "Lead."',
  '  capabilities:',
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
  '      default: ask',
  '      allow: []',
  '      ask: []',
  '      deny: []',
]

/** The write ceiling lane's authored lines (default: allow everything under /work). */
interface WriteLane {
  readonly allow: string
  readonly ask: string
  readonly deny: string
}

const WRITE_ALLOW: WriteLane = { allow: '["/work"]', ask: '[]', deny: '[]' }
const WRITE_ASK: WriteLane = { allow: '[]', ask: '["/work/report.md"]', deny: '[]' }
const WRITE_DENY: WriteLane = { allow: '[]', ask: '[]', deny: '["/work"]' }

/** member `worker`: an ask on writing one file, plus the decidable envelope. */
function memberSource(askLines: string[], write: WriteLane = WRITE_ALLOW): string {
  return [
    '---',
    'schemaVersion: 5',
    'blueprintId: r185.ask.lanes',
    'revision: "1"',
    ...LEADER,
    'members:',
    '  - templateId: worker',
    '    persona: "Worker."',
    '    capabilities:',
    '      teamTools:',
    '        kind: allow',
    '        items: []',
    '      builtinToolDeny: []',
    '      skills:',
    '        kind: allow',
    '        items: []',
    '      mcp:',
    '        kind: allow',
    '        items: []',
    '      permissions:',
    '        default: deny',
    '        allow: []',
    '        ask:',
    ...askLines,
    '        deny: []',
    'requirements: []',
    // For the HOLD to be decidable on EVERY host the caller must hold the
    // case-less fallback op ('request-control'); the case path is not
    // envelope-checked, so a blueprint cannot rely on it.
    'memberEnvelopes:',
    '  - templateId: worker',
    '    envelope:',
    '      allow: [request-control]',
    '      deny: []',
    'policyStates: []',
    'permissionMutationEnvelope:',
    '  rules: []',
    'teamHardEnvelope:',
    '  rules: []',
    'memberIoCeilings:',
    '  - templateId: worker',
    '    io:',
    '      read:',
    '        mode: restricted',
    '        allow: ["/work"]',
    '        ask: []',
    '        deny: []',
    '      write:',
    '        mode: restricted',
    `        allow: ${write.allow}`,
    `        ask: ${write.ask}`,
    `        deny: ${write.deny}`,
    '      network:',
    '        mode: deny',
    '        default: deny',
    'metadata: {}',
    '---',
    '',
  ].join('\n')
}

const ASK_WRITE_REPORT = [
  '          - tool: write',
  '            resource:',
  '              kind: exact',
  '              path: "/work/report.md"',
]

const ASK_WRITE_ANY = [
  '          - tool: write',
  '            resource:',
  '              kind: any',
]

/** Compile the governed realm plan (the production entry for Member ceilings). */
function compile(source: string): ReturnType<typeof deriveProductRealmPlanFromBlueprint> {
  return deriveProductRealmPlanFromBlueprint({
    blueprint: parseBlueprint(source),
    authority: AUTHORITY,
    availableFaces: FACES,
  })
}

/** Capture the typed install refusal of a compilation. */
function refusal(source: string): { code: string; message: string; detail: string; path: string } {
  try {
    compile(source)
  } catch (error) {
    const typed = error as { code?: string; message: string; detail?: string; reveal?: string }
    return {
      code: String(typed.code),
      message: typed.message,
      detail: String(typed.detail),
      path: String(typed.reveal),
    }
  }
  throw new Error('the composition was expected to REFUSE, but it compiled')
}

describe('r185 Fix A: an unenforceable Member ask is refused at compile time', () => {
  it('REFUSES a ceiling that allows the exact locator the template asked to hold', () => {
    const refused = refusal(memberSource(ASK_WRITE_REPORT))
    expect(refused.code).toBe('MEMBER_ASK_UNENFORCEABLE')
    // The message states the law and names the authoring fix.
    expect(refused.message.includes('An ask is a DECISION, not an OS/ceiling grant')).toBe(true)
    expect(refused.message.includes("MemberTemplate 'worker'")).toBe(true)
    expect(refused.message.includes("tool 'write'")).toBe(true)
    expect(refused.message.includes("exact locator '/work/report.md'")).toBe(true)
    expect(refused.message.includes('memberIoCeilings[0].io.write')).toBe(true)
    expect(refused.message.includes('request-control')).toBe(false)
    // The lane path is carried, so the refusal points at the authoring site.
    expect(refused.path).toBe('memberIoCeilings[0].io.write.ask')
  })

  it('REFUSES a whole-tool (any) ask when the ceiling lane grants a positive allow', () => {
    const refused = refusal(memberSource(ASK_WRITE_ANY))
    expect(refused.code).toBe('MEMBER_ASK_UNENFORCEABLE')
    expect(refused.message.includes('the whole tool (resource: any)')).toBe(true)
    expect(refused.message.includes('memberIoCeilings[0].io.write')).toBe(true)
  })

  it('does NOT refuse when the ceiling lane ALREADY asks for the same locator (ask honoured)', () => {
    const plan = compile(memberSource(ASK_WRITE_REPORT, WRITE_ASK))
    expect(plan.members.length).toBe(1)
  })

  it('does NOT refuse when the ceiling DENIES the asked locator (already fail-closed)', () => {
    const plan = compile(memberSource(ASK_WRITE_REPORT, WRITE_DENY))
    expect(plan.members.length).toBe(1)
  })
})

describe('r185 Fix A: the shipped trial blueprint is NOT refused (negative control)', () => {
  it('compiles docs/trial/trial-team.v5.yaml (its ask is the enforceable process class)', () => {
    const source = readFileSync(resolve(WORKTREE, 'docs/trial/trial-team.v5.yaml'), 'utf8')
    const plan = compile(source)
    // The shipped team declares two Members (worker + officer).
    expect(plan.members.length).toBe(2)
    expect(plan.members.map((member) => member.templateId).sort()).toEqual(['officer', 'worker'])
  })
})

/**
 * ISSUE #853 — a shipped envelope token the runtime does not know is not a
 * fence, it is a comment that looks like a fence.
 *
 * THE MEASURED DEFECT: `docs/trial/trial-team.v5.yaml` declared
 * `teamEnvelope.deny: [delete-team]`. The runtime's closed vocabulary
 * (`ALL_MUTATION_OPS`, mirrored by `admission/actions.ts:18` "Blueprint
 * envelopes allow/deny EXACTLY these op names") never contained `delete-team`,
 * and no remote method or client surface produces it either — so the deny could
 * never match an operation and deletion was never gated by it. The blueprint
 * parser cannot catch this by construction: envelope tokens are OPEN slugs
 * (`validate.ts validateEnvelope` only enforces the lowercase-slug shape)
 * because the same fields also carry the exec-authorization tokens
 * `bash` / `pwsh`. Closedness therefore has to be pinned by a test over the
 * SHIPPED artifact, which is what this block does.
 */
describe('ISSUE #853 — the shipped trial may only name operations the runtime knows', () => {
  const SOURCE_PATH = resolve(WORKTREE, 'docs/trial/trial-team.v5.yaml')
  const KNOWN_TOKENS = new Set<string>([...ALL_MUTATION_OPS, ...ENVELOPE_EXEC_OPS])

  interface EnvelopeView {
    allow?: string[]
    deny?: string[]
  }
  interface BlueprintEnvelopeView {
    teamEnvelope?: EnvelopeView
    memberEnvelopes?: { templateId: string; envelope: EnvelopeView }[]
  }

  it('the runtime vocabulary really has no delete-team operation (the entry that shipped inert)', () => {
    // If a governed team-deletion operation is ever introduced, add it to
    // ALL_MUTATION_OPS AND restore the deny entry in the shipped trial; this
    // assertion exists so that change cannot happen silently.
    expect(ALL_MUTATION_OPS).not.toContain('delete-team')
    expect(ENVELOPE_EXEC_OPS).not.toContain('delete-team')
  })

  it('every teamEnvelope / memberEnvelopes token resolves to a known operation', () => {
    const source = readFileSync(SOURCE_PATH, 'utf8')
    const blueprint = parseBlueprint(source) as unknown as BlueprintEnvelopeView
    const collected: { where: string; token: string }[] = []
    const collect = (where: string, envelope: EnvelopeView | undefined): void => {
      for (const token of envelope?.allow ?? []) collected.push({ where: `${where}.allow`, token })
      for (const token of envelope?.deny ?? []) collected.push({ where: `${where}.deny`, token })
    }
    collect('teamEnvelope', blueprint.teamEnvelope)
    for (const entry of blueprint.memberEnvelopes ?? []) {
      collect(`memberEnvelopes[${entry.templateId}]`, entry.envelope)
    }
    const unknown = collected.filter((entry) => !KNOWN_TOKENS.has(entry.token))
    expect(
      unknown.map((entry) => `${entry.where}: '${entry.token}'`),
      'a token outside ALL_MUTATION_OPS ∪ ENVELOPE_EXEC_OPS can never match a real operation: the allow/deny entry is inert',
    ).toEqual([])
  })

  it('the shipped blueprint no longer carries the inert deny entry', () => {
    expect(readFileSync(SOURCE_PATH, 'utf8')).not.toContain('delete-team')
  })
})

function withMemberDenial(tool: string, kind: string, swap = false) {
  const source = readFileSync(resolve(WORKTREE, 'docs/trial/trial-team.v6.yaml'), 'utf8')
  const caps = `    capabilities:
      teamTools: {kind: allow, items: []}
      builtinToolDeny: [${kind === 'builtin' ? tool : ''}]
      skills: {kind: allow, items: []}
      mcp: {kind: allow, items: []}
      permissions:
        default: deny
        allow: []
        ask: []
        deny: [${kind === 'any' ? '{tool: ' + tool + ', resource: {kind: any}}' : ''}]
`
  const fixture = swap ? source.replace('executionBoundary: trusted-host', 'executionBoundary: confined-subprocess')
    .replace('executionBoundary: confined-subprocess', 'executionBoundary: trusted-host') : source
  return compile(fixture.replace('    displayName: "Worker"', caps + '    displayName: "Worker"'))
}

it.each(['builtin', 'any'])('closes execution and data lanes for a %s denial on either boundary', kind => {
  for (const tool of ['write', 'bash']) {
    for (const swap of [false, true]) {
      const plan = withMemberDenial(tool, kind, swap)
      const binding = (id: string) => plan.members.find(m => m.templateId === id)!.restrictions.find(r => r.toolName === tool)
      expect(binding('officer')?.authorization).toBe(tool === 'bash' ? 'ask' : 'allow')
      expect(binding('worker')?.authorization).toBe('deny')
      for (const axis of ['read', 'write'] as const) {
        expect(binding('worker')?.[axis]).toMatchObject({ mode: 'restricted', allow: [], ask: [] })
      }
    }
  }
})
