/**
 * Round 130 — the bundled-skill contract.
 *
 * The two shipped skills are model-facing product surfaces: if they name a tool
 * that does not exist, quote a command that is not in the tree, or carry a
 * blueprint the real parser refuses, the model will confidently do the wrong
 * thing. This suite is the collected check the repo did not have:
 *
 *   1. each SKILL.md parses: YAML frontmatter delimited by `---`, a `name` that
 *      matches its directory, and a non-empty one-paragraph `description` that
 *      states when to use the skill;
 *   2. every `team_*` name quoted by either skill is either REGISTERED by
 *      `createTeamTools` (enumerated from code, not a literal list) or is named
 *      only inside an explicit negative statement (a retired / nonexistent tool
 *      the skill warns about) — and in that case it must really be unregistered;
 *   3. every registered coordination tool is named by the Leader skill, so the
 *      closed fifteen cannot silently grow past the documentation;
 *   4. the complete blueprint example embedded in the authoring skill is parsed
 *      by the production `parseBlueprint()` — a documentation example that the
 *      product refuses is a documentation defect, not a parser problem;
 *   5. (round 131) the authoring skill names exactly ONE recommended document
 *      version, matching the version derived from the production run set, and
 *      every `docs/trial/trial-team.vN.yaml` it cites exists;
 *   6. (round 131) the shipped trial blueprint is on that recommended version
 *      and carries an ENABLED `reviewRouting` block naming a MemberTemplate, so
 *      the trial cannot silently stop exercising the real Alpha.6 approval chain.
 *
 * @module @dsh-agent-team/testkit/test/round130-skill-contract
 */
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { createTeamTools } from '../../tools/src/index.js'
import { parseBlueprint } from '../../domain/blueprint/src/index.js'
import { SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS } from '../../domain/blueprint/src/schema.js'

/**
 * The frozen blueprint type on the domain package describes the v3 face; the
 * parser ACCEPTS v4/v5 documents and returns their extra families at runtime.
 * The checks below read those families through this narrow view rather than
 * casting to `any` at every use.
 */
interface ParsedBlueprintView {
  schemaVersion: number
  blueprintId: string
  leader: { templateId: string }
  members: { templateId: string }[]
  reviewRouting?: {
    enabled?: boolean
    officerTemplateId?: string
    whenOfficerUnavailable?: string
    ordinaryToolApprovals?: { default?: string; leaderExceptions?: unknown[] }
  }
  memberIoCeilings?: { templateId: string }[]
}

/**
 * The recommended version is DERIVED from the production run set — the parser's
 * own highest accepted version — so this control cannot drift from the product by
 * editing a literal here. A human restating a lower number in the docs reddens it.
 */
const RECOMMENDED_VERSION = Math.max(...SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS)

/** The one canonical sentence both the skill and the versions doc must state. */
const RECOMMENDED_SENTENCE = /Recommended version for new documents:\s*`(\d+)`/g

function recommendedMentions(source: string): string[] {
  return [...source.matchAll(RECOMMENDED_SENTENCE)].map((match) => match[1] ?? '')
}

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = resolve(HERE, '../../..')
const SKILLS_DIR = join(REPO_ROOT, '.agents', 'skills')

/** The single source of truth for document versions. */
const VERSIONS_DOC = join(REPO_ROOT, 'docs', 'BLUEPRINT-VERSIONS.md')

const SKILLS = ['team-blueprint-authoring', 'team-leader-operations'] as const

/** The REAL registry: construction only closes over ports, no call is made. */
const REGISTERED = createTeamTools({} as never).tools
const REGISTERED_NAMES = new Set(REGISTERED.map((tool) => tool.name))

/**
 * Names the skills deliberately quote as NOT part of the product. Each must be
 * absent from the registry (asserted), and each occurrence in prose must sit in
 * a sentence that says so (asserted) — otherwise the warning becomes the claim.
 */
const DELIBERATELY_UNREGISTERED = ['team_grep', 'team_glob', 'team_bash', 'team_stop'] as const

/** The sentence shapes that make a negative mention honest. */
const NEGATIVE = /no longer exist|does not exist|do not exist|there is no|not exist|retired|removed|never existed|\bgone\b|are gone/i

function readSkill(name: string): string {
  return readFileSync(join(SKILLS_DIR, name, 'SKILL.md'), 'utf8')
}

function parseFrontmatter(source: string): Record<string, string> {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(source)
  if (match === null) throw new Error('SKILL.md has no leading YAML frontmatter block')
  const fields: Record<string, string> = {}
  for (const line of (match[1] ?? '').split(/\r?\n/)) {
    const field = /^([A-Za-z][A-Za-z0-9_-]*):\s*(.*)$/.exec(line)
    const key = field?.[1]
    if (key !== undefined) fields[key] = (field?.[2] ?? '').trim()
  }
  return fields
}

function yamlBlocks(source: string): string[] {
  return [...source.matchAll(/```yaml\r?\n([\s\S]*?)\r?\n```/g)].map((m) => m[1] ?? '')
}

describe('bundled skills — frontmatter contract', () => {
  for (const name of SKILLS) {
    it(`${name}: frontmatter name matches the directory and the description says when to use it`, () => {
      const frontmatter = parseFrontmatter(readSkill(name))
      expect(frontmatter.name, 'frontmatter must carry a name').toBe(name)
      expect(
        Object.keys(frontmatter).sort(),
        'frontmatter is closed to name + description (extra keys are not read by the skill loader)',
      ).toEqual(['description', 'name'])
      const description = frontmatter.description ?? ''
      expect(description.length, 'the description is what the model sees when choosing the skill').toBeGreaterThan(80)
      expect(description.split(/\r?\n/).length, 'the description is ONE paragraph').toBe(1)
      expect(description, 'the description must say when to use the skill').toMatch(/Use when/i)
    })
  }
})

describe('bundled skills — quoted tool names exist in the registry', () => {
  for (const name of SKILLS) {
    it(`${name}: every quoted team_* name is registered or explicitly negative`, () => {
      const source = readSkill(name)
      // `team_domain.json` is a STORE FILENAME, not a tool; a tool token is
      // never followed by a dot.
      const quoted = [...new Set(
        [...source.matchAll(/\bteam_[a-z][a-z0-9_]*/g)]
          .filter((m) => source[(m.index ?? 0) + m[0].length] !== '.')
          .map((m) => m[0]),
      )]
      expect(quoted.length).toBeGreaterThan(0)
      for (const toolName of quoted) {
        if (REGISTERED_NAMES.has(toolName)) continue
        expect(
          DELIBERATELY_UNREGISTERED,
          `${name} quotes ${JSON.stringify(toolName)}, which is not a registered team tool and not a declared negative`,
        ).toContain(toolName)
        // The mention must be a WARNING: it sits in a PARAGRAPH that says the
        // tool is gone (prose wraps, so a line-local check would be a formatting
        // assertion rather than a claim assertion).
        const paragraphs = source.split(/\n\s*\n/).filter((block) => block.includes(toolName))
        expect(paragraphs.length, `${name}: ${toolName} must appear`).toBeGreaterThan(0)
        expect(
          paragraphs.every((block) => NEGATIVE.test(block)),
          `${name}: ${toolName} is unregistered, so every mention must be an explicit negative`,
        ).toBe(true)
        expect(REGISTERED_NAMES.has(toolName), `${toolName} must really be absent from the registry`).toBe(false)
      }
    })
  }

  it('the Leader skill names every registered coordination tool (the set cannot grow past the docs)', () => {
    const leader = readSkill('team-leader-operations')
    const missing = [...REGISTERED_NAMES].filter((toolName) => !leader.includes(toolName))
    expect(missing, `tools registered but not documented: ${missing.join(', ')}`).toEqual([])
    expect(REGISTERED_NAMES.size, 'the closed coordination set is fifteen').toBe(15)
  })
})

describe('bundled skills — the authoring example is accepted by the real parser', () => {
  it('the complete Leader + Worker + Officer example parses as the recommended version', () => {
    const blocks = yamlBlocks(readSkill('team-blueprint-authoring'))
    expect(blocks.length, 'the skill carries exactly one complete example document').toBe(1)
    const blueprint = parseBlueprint(blocks[0] ?? '') as unknown as ParsedBlueprintView
    expect(blueprint.schemaVersion).toBe(RECOMMENDED_VERSION)
    expect(blueprint.blueprintId).toBe('example-team')
    expect(blueprint.leader.templateId).toBe('leader')
    const templates = blueprint.members.map((member) => member.templateId)
    expect(templates).toContain('worker')
    expect(templates).toContain('officer')
    expect(blueprint.reviewRouting?.officerTemplateId).toBe('officer')
    expect(blueprint.memberIoCeilings?.length).toBe(2)
  })

  it('the shipped trial blueprint is on the recommended version and exercises Alpha.6 routing', () => {
    const trialPath = join(REPO_ROOT, 'docs', 'trial', 'trial-team.v5.yaml')
    expect(existsSync(trialPath), 'the shipped trial blueprint must exist at docs/trial/trial-team.v5.yaml').toBe(true)
    const source = readFileSync(trialPath, 'utf8')
    const blueprint = parseBlueprint(source) as unknown as ParsedBlueprintView
    expect(
      blueprint.schemaVersion,
      `the trial must be authored at the recommended version ${String(RECOMMENDED_VERSION)} (docs/BLUEPRINT-VERSIONS.md)`,
    ).toBe(RECOMMENDED_VERSION)
    expect(blueprint.blueprintId).toBe('trial-team')
    // The field the owner caught: a v4 trial could not exercise Alpha.6 at all.
    expect(blueprint.reviewRouting, 'the trial must carry an authored reviewRouting block').toBeDefined()
    expect(blueprint.reviewRouting?.enabled, 'reviewRouting must be ENABLED (literal true)').toBe(true)
    expect(blueprint.reviewRouting?.officerTemplateId).toBe('officer')
    expect(blueprint.reviewRouting?.whenOfficerUnavailable, 'the fail-closed choice').toBe('hold')
    expect(blueprint.reviewRouting?.ordinaryToolApprovals?.default).toBe('officer')
    expect(
      blueprint.members.map((member) => member.templateId),
      'the routed Officer must name a MemberTemplate in this document',
    ).toContain('officer')
    expect(blueprint.memberIoCeilings?.map((row) => row.templateId).sort()).toEqual(['officer', 'worker'])
  })
})

describe('bundled skills — the recommended document version has ONE source of truth', () => {
  it('the authoring skill names exactly one recommended version and the file it cites exists', () => {
    const source = readSkill('team-blueprint-authoring')
    expect(
      recommendedMentions(source),
      'the skill must state the recommended version exactly once, and it must be the derived one',
    ).toEqual([String(RECOMMENDED_VERSION)])
    expect(existsSync(VERSIONS_DOC), 'the skill cites docs/BLUEPRINT-VERSIONS.md, so it must exist').toBe(true)
    const versions = readFileSync(VERSIONS_DOC, 'utf8')
    expect(
      recommendedMentions(versions),
      'the single-source doc must state the SAME recommended version',
    ).toEqual([String(RECOMMENDED_VERSION)])
  })

  it('every trial blueprint file the authoring skill cites exists', () => {
    const source = readSkill('team-blueprint-authoring')
    const cited = [...new Set([...source.matchAll(/docs\/trial\/trial-team\.v(\d+)\.yaml/g)].map((m) => m[0]))]
    expect(cited.length, 'the skill must cite the shipped trial blueprint').toBeGreaterThan(0)
    for (const relative of cited) {
      expect(existsSync(join(REPO_ROOT, relative)), `${relative} is cited by the skill but does not exist`).toBe(true)
    }
  })
})
