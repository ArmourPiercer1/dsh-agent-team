/**
 * r185-member-ask-wire — round 185 Fix B, WIRE REACHABILITY: the
 * `MEMBER_ASK_WITHOUT_CONTROL` refusal must reach a remote caller as a typed,
 * legible refusal that carries its stable subcode — never as `internal-error`.
 *
 * WHAT THE FIX B CHECK IS (domain side, `packages/domain/blueprint/src/
 * validate.ts`): every MEMBER template declaring at least one
 * `capabilities.permissions.ask` rule must carry a `memberEnvelopes` entry
 * whose envelope allows `request-control`. Without it the ask can never be
 * DECIDED: writing the approval case for a held call is itself the
 * `request-control` mutation-envelope operation, evaluated in the CALLER's
 * envelope. The rule is a NEW diagnostics check — every pre-existing refusal
 * text is untouched; the contract code stays the closed-vocabulary
 * `MALFORMED_DTO` (adding to `TeamContractErrorCode` would change a frozen v1
 * surface), and the stable subcode rides `details.code`.
 *
 * WHY THIS FILE EXISTS SEPARATELY FROM THE DOMAIN TEST. "It reaches the caller"
 * is a WIRE fact, not a thrower fact: the blueprint authority wraps the domain
 * error into the closed plugin code `TEAM_BLUEPRINT_SOURCE_INVALID` (issue
 * #839: the DOCUMENT is wrong, not the request), preserving the domain details
 * under `detail`. This file drives the REAL source index + REAL authority (no
 * dispatcher stub, no re-parsed YAML) and pins three things:
 *
 *   1. the refusal is `TEAM_BLUEPRINT_SOURCE_INVALID`, with the source's name
 *      in the message and the DOMAIN code + stable subcode in `detail`;
 *   2. `TEAM_BLUEPRINT_SOURCE_INVALID` IS a member of the closed remote backing
 *      vocabulary, so the transport passes it through with code + message +
 *      details (invariant 4a/4b) instead of degrading to `internal-error`;
 *   3. the refusal is local to the broken document: a healthy sibling source on
 *      the same host still resolves.
 *
 * @module @dsh-agent-team/runtime/test/r185-member-ask-wire
 */

import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { afterAll, describe, expect, it } from 'vitest'

import { REMOTE_BACKING_ERROR_CODE_SET } from '../../remote/src/handlers/dispatch.js'
import { createBlueprintAuthority } from '../src/plugin/blueprint-authority.js'
import type {
  BlueprintRegistryPort,
  BlueprintRegistryRecordView,
} from '../src/plugin/blueprint-authority.js'
import { createBlueprintSourceIndex } from '../src/plugin/blueprint-source-index.js'
import { isTeamPluginError } from '../src/plugin/types.js'

const HERE = dirname(fileURLToPath(import.meta.url))
const SCRATCH = join(HERE, '.tmp-r185-wire')
rmSync(SCRATCH, { recursive: true, force: true })
mkdirSync(SCRATCH, { recursive: true })

afterAll(() => {
  rmSync(SCRATCH, { recursive: true, force: true })
})

/** An in-memory registry that never freezes (the saved-source lane only). */
class EmptyRegistry implements BlueprintRegistryPort {
  get(): BlueprintRegistryRecordView | undefined {
    return undefined
  }
  list(): readonly BlueprintRegistryRecordView[] {
    return []
  }
  async freeze(): Promise<BlueprintRegistryRecordView> {
    throw new Error('never frozen in this test')
  }
}

/** The LEADER block (no permissions: the leader is exempt from the check). */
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

/** A member that asks for a hold but whose envelope cannot write the case. */
const BROKEN_SOURCE = [
  '---',
  'schemaVersion: 3',
  'blueprintId: r185.wire.broken',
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
  '          - tool: write',
  '            resource:',
  '              kind: exact',
  '              path: "/work/report.md"',
  '        deny: []',
  'requirements: []',
  'memberEnvelopes: []',
  'policyStates: []',
  'permissionMutationEnvelope:',
  '  rules: []',
  'teamHardEnvelope:',
  '  rules: []',
  'metadata: {}',
  '---',
  '',
].join('\n')

/** The same document with the authoring fix applied. */
const HEALTHY_SOURCE = BROKEN_SOURCE
  .replace('blueprintId: r185.wire.broken', 'blueprintId: r185.wire.healthy')
  .replace(
    'memberEnvelopes: []',
    ['memberEnvelopes:', '  - templateId: worker', '    envelope:', '      allow: [request-control]', '      deny: []'].join('\n'),
  )

writeFileSync(join(SCRATCH, 'broken.yaml'), BROKEN_SOURCE)
writeFileSync(join(SCRATCH, 'healthy.yaml'), HEALTHY_SOURCE)

/** The host's inline anchor (unrelated identity; keeps the saved lane clean). */
const BOOTSTRAP_SOURCE = [
  '---',
  'schemaVersion: 3',
  'blueprintId: r185.wire.anchor',
  'revision: "1"',
  'leader:',
  '  templateId: leader',
  '  persona: "Lead."',
  'members: []',
  'requirements: []',
  'policyStates: []',
  'permissionMutationEnvelope:',
  '  rules: []',
  'teamHardEnvelope:',
  '  rules: []',
  'metadata: {}',
  '---',
  '',
].join('\n')

const authority = createBlueprintAuthority({
  bootstrapSource: BOOTSTRAP_SOURCE,
  sourceIndex: createBlueprintSourceIndex({ blueprintDir: SCRATCH }),
  registry: new EmptyRegistry(),
})

/** Capture a throw without depending on the async shim. */
function capture(fn: () => unknown): unknown {
  try {
    fn()
    return undefined
  } catch (error) {
    return error
  }
}

describe('r185 Fix B wire: the member-ask-without-control refusal is typed and legible', () => {
  it('resolves the broken source as TEAM_BLUEPRINT_SOURCE_INVALID carrying the stable subcode', () => {
    const error = capture(() => authority.resolve('r185.wire.broken', '1'))
    expect(isTeamPluginError(error)).toBe(true)
    expect((error as { code?: string }).code).toBe('TEAM_BLUEPRINT_SOURCE_INVALID')
    const detail = (error as { detail?: Record<string, unknown> }).detail ?? {}
    // The domain refusal + its NEW stable subcode survive the wrapper.
    expect(detail['domainCode']).toBe('MALFORMED_DTO')
    expect(detail['code']).toBe('MEMBER_ASK_WITHOUT_CONTROL')
    expect(detail['reason']).toBe('member-ask-without-control')
    expect(detail['templateId']).toBe('worker')
    expect(detail['path']).toBe('$.memberEnvelopes')
    // The caller is told what to author.
    const message = String((error as Error).message)
    expect(message.includes('broken.yaml')).toBe(true)
    expect(message.includes('request-control')).toBe(true)
  })

  it('TEAM_BLUEPRINT_SOURCE_INVALID is a closed remote backing code (no internal-error)', () => {
    expect(REMOTE_BACKING_ERROR_CODE_SET.has('TEAM_BLUEPRINT_SOURCE_INVALID')).toBe(true)
  })

  it('a healthy sibling on the same host still resolves (the refusal is local)', () => {
    const healthy = authority.resolve('r185.wire.healthy', '1')
    expect(String(healthy.blueprintId)).toBe('r185.wire.healthy')
  })
})
