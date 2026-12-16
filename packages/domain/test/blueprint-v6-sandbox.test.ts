import { describe, expect, it } from 'vitest'
import { intersectPathRuleSets, matchLocator } from '../blueprint/src/path-rules.js'
import { checkSandboxPaths, inspectBlueprintSource, parseBlueprint, resolveSandboxBackend } from '../blueprint/src/index.js'

function source(extra = '', version = 6): string {
  return `---
schemaVersion: ${String(version)}
blueprintId: team.sandbox
revision: "1"
leader: { templateId: leader, persona: Lead. }
members: [{ templateId: worker, persona: Work. }]
requirements: []
memberEnvelopes: []
policyStates: []
permissionMutationEnvelope: { rules: [] }
teamHardEnvelope: { rules: [] }
metadata: {}
${extra}
---
`
}

const routing = `reviewRouting:
  enabled: true
  officerTemplateId: worker
  ordinaryToolApprovals: { default: officer, leaderExceptions: [] }
  whenOfficerUnavailable: hold`

function lane(allow: string[], deny: string[] = [], ask: string[] = []) {
  return { mode: 'restricted' as const, allow, deny, ask }
}
const workspace = lane(['/work'])
const hidden = lane(['/work'], ['/work/.secret'])
const both = { read: hidden, write: hidden }
const network = { mode: 'deny', default: 'deny' }

function policies(member = both, tool = { read: workspace, write: workspace }, authorization = 'allow', executionBoundary = 'confined-subprocess') {
  return `memberIoCeilings:
  - templateId: worker
    io: ${JSON.stringify({ ...member, network })}
toolBindings:
  - owner: dsh.subprocess
    name: bash
    authorization: ${authorization}
    execution: { implementationOrigin: dsh-native, executionBoundary: ${executionBoundary} }
    io: ${JSON.stringify({ ...tool, network })}`
}

describe('v6 sandbox backend', () => {
  it('binds only authored values to content identity and inherits routing', () => {
    const bare = parseBlueprint(source(routing))
    const explicit = parseBlueprint(source(`${routing}\nsandboxBackend: landlock`))
    const other = parseBlueprint(source(`${routing}\nsandboxBackend: bwrap`))
    expect(bare).not.toHaveProperty('sandboxBackend')
    expect(resolveSandboxBackend(bare)).toBe('landlock')
    expect(resolveSandboxBackend(explicit)).toBe('landlock')
    expect(resolveSandboxBackend(other)).toBe('bwrap')
    expect(other.reviewRouting?.officerTemplateId).toBe('worker')
    expect(Object.isFrozen(other)).toBe(true)
    expect(new Set([bare.contentHash, explicit.contentHash, other.contentHash]).size).toBe(3)
    expect(other.contentHash).not.toBe(parseBlueprint(source('sandboxBackend: bwrap')).contentHash)
  })

  it.each([3, 4, 5])('keeps version %i closed and defaulted to Landlock', (version) => {
    expect(resolveSandboxBackend(parseBlueprint(source('', version)))).toBe('landlock')
    expect(() => parseBlueprint(source('sandboxBackend: bwrap', version))).toThrow()
  })

  it.each(['null', 'auto', 'BWRAP', 'false', '{}', '[]', '" landlock"'])('refuses %s at the strong boundary only', (value) => {
    const text = source(`sandboxBackend: ${value}`)
    expect(inspectBlueprintSource(text)).toMatchObject({ status: 'ok', identity: { schemaVersion: 6 } })
    expect(() => parseBlueprint(text)).toThrow(expect.objectContaining({
      code: 'MALFORMED_DTO',
      details: { problems: [expect.objectContaining({ path: '$.sandboxBackend', legalValues: ['landlock', 'bwrap'] })] },
    }))
  })

  it('rejects a required mask under default or explicit Landlock, including pending authorizations', () => {
    for (const field of ['', 'sandboxBackend: landlock']) {
      expect(() => parseBlueprint(source(`${field}\n${policies(both, undefined, 'ask')}`))).toThrow(/worker.*bash.*landlock.*\/work\/\.secret/i)
    }
    expect(parseBlueprint(source(`sandboxBackend: bwrap\n${policies()}`)).sandboxBackend).toBe('bwrap')
    expect(parseBlueprint(source(policies(), 5)).schemaVersion).toBe(5)
  })

  it('checks the intersection and skips unavailable tools and mediated filesystem operations', () => {
    const narrow = lane(['/work/public'])
    expect(parseBlueprint(source(policies(both, { read: narrow, write: narrow }))).schemaVersion).toBe(6)
    expect(parseBlueprint(source(policies(both, undefined, 'deny'))).schemaVersion).toBe(6)
    expect(parseBlueprint(source(policies(both, undefined, 'allow', 'trusted-host').replace('bash', 'write'))).schemaVersion).toBe(6)
  })

  it('requires bounded effective grants, with a single all lane acting as the identity', () => {
    const unlimited = '{ "mode": "all", "deny": [] }'
    const bounded = policies({ read: workspace, write: workspace })
    const mixed = bounded.replace(JSON.stringify(workspace), unlimited)
    expect(parseBlueprint(source(mixed)).schemaVersion).toBe(6)
    const unbounded = bounded.replaceAll(JSON.stringify(workspace), unlimited)
    expect(() => parseBlueprint(source(unbounded))).toThrow(/worker.*bash.*read.mode/)
    const empty = { read: lane([]), write: lane([]) }
    expect(parseBlueprint(source(policies(empty, empty))).schemaVersion).toBe(6)
  })

  it('rejects an unsupported network restriction even under bwrap', () => {
    const policy = policies().replace(JSON.stringify(network), JSON.stringify({ ...lane([]), default: 'deny' }))
    expect(() => parseBlueprint(source(`sandboxBackend: bwrap\n${policy}`))).toThrow(/worker.*bash.*bwrap.*network/)
  })

  it('checks a tool exclusion against possible approvals even if no root is currently granted', () => {
    const pending = lane([], [], ['/work'])
    expect(() => parseBlueprint(source(policies({ read: pending, write: pending }, both)))).toThrow(/toolBindings.*deny/)
  })
})

describe('process path capabilities', () => {
  it('keeps an ancestor ask over a narrower tool grant in either operand order', () => {
    const parent = lane(['/work'], [], ['/work/private'])
    const child = lane(['/work/private/x'])
    for (const effective of [intersectPathRuleSets(parent, child), intersectPathRuleSets(child, parent)]) {
      expect(matchLocator(effective, '/work/private/x/file')).toBe('ask')
      expect(matchLocator(effective, '/work/private/y')).toBe('deny')
    }
  })

  it('checks exclusions inside the approved intersection of a broad ask and a narrower grant', () => {
    const member = { read: lane([], [], ['/work']), write: lane([]) }
    const tool = { read: lane(['/work/private'], ['/work/private/secret']), write: lane([]) }
    expect(() => parseBlueprint(source(policies(member, tool)))).toThrow(/toolBindings.*deny/)
  })

  it('distinguishes masks, read-only subtrees, nested and independent write-only directories', () => {
    expect(checkSandboxPaths(both, 'landlock').ok).toBe(false)
    expect(checkSandboxPaths(both, 'bwrap')).toEqual({ ok: true, mask: ['/work/.secret'], readOnly: [], requireLandlock: false })
    expect(checkSandboxPaths({ read: workspace, write: hidden }, 'bwrap')).toMatchObject({ ok: true, readOnly: ['/work/.secret'] })
    expect(checkSandboxPaths({ read: hidden, write: workspace }, 'bwrap').ok).toBe(false)
    expect(checkSandboxPaths({ read: hidden, write: lane(['/work', '/drop'], ['/work/.secret']) }, 'bwrap')).toMatchObject({
      ok: true, mask: ['/work/.secret'], requireLandlock: true,
    })
  })

  it('only constrains actual recursive grants, respecting component boundaries and pending asks', () => {
    const pending = lane(['/work'], [], ['/work/private'])
    expect(checkSandboxPaths({ read: pending, write: pending }, 'landlock').ok).toBe(false)
    expect(checkSandboxPaths({ read: pending, write: pending }, 'bwrap')).toMatchObject({ ok: true, mask: ['/work/private'] })
    expect(checkSandboxPaths({ read: lane(['/work'], ['/workspace']), write: lane([]) }, 'landlock').ok).toBe(true)
    expect(checkSandboxPaths({ read: { mode: 'all', deny: ['/work'] }, write: lane([]) }, 'landlock').ok).toBe(false)
  })
})
