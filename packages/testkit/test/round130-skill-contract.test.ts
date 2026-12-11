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
  memberIoCeilings?: { templateId: string; io?: IoLanes }[]
  /**
   * Round 138 (issue #830): the tool-level execution authorization. It is NOT
   * optional for a trial that claims a Worker can run anything: admission
   * refuses a process tool whose binding carries no compiled authorization +
   * execution boundary (`ADMISSION_EXECUTION_UNAUTHORIZED`).
   */
  toolBindings?: {
    owner: string
    name: string
    authorization: string
    io?: IoLanes
    execution?: { implementationOrigin?: string; executionBoundary?: string }
  }[]
}

interface PathLane {
  mode: string
  allow?: string[]
  ask?: string[]
  deny?: string[]
}

interface IoLanes {
  read?: PathLane
  write?: PathLane
  network?: { mode: string; default?: string }
}

/** `owner/name` — the identity admission compiles a binding under. */
function bindingId(binding: { owner: string; name: string }): string {
  return `${binding.owner}/${binding.name}`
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
    expect(REGISTERED_NAMES.size, 'the closed coordination set is sixteen').toBe(16)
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

  it('the shipped trial declares the tool-level execution authorization a Worker run needs (issue #830)', () => {
    const trialPath = join(REPO_ROOT, 'docs', 'trial', 'trial-team.v5.yaml')
    const blueprint = parseBlueprint(readFileSync(trialPath, 'utf8')) as unknown as ParsedBlueprintView
    const bindings = blueprint.toolBindings ?? []
    expect(
      bindings.length,
      'issue #830: a trial with NO toolBindings compiles no tool-level execution authorization, so every Worker bash call is refused ADMISSION_EXECUTION_UNAUTHORIZED',
    ).toBeGreaterThan(0)

    // Every declared binding must carry BOTH halves admission reads: an
    // authorization and a closed execution boundary. A binding with no
    // execution block is the measured #830 shape and must not come back.
    for (const binding of bindings) {
      expect(binding.authorization, `${bindingId(binding)}: no authorization`).toMatch(/^(allow|ask)$/)
      expect(
        binding.execution?.executionBoundary,
        `${bindingId(binding)}: no execution.executionBoundary — admission refuses it as ADMISSION_EXECUTION_UNAUTHORIZED`,
      ).toMatch(/^(trusted-host|confined-subprocess|delegated-remote)$/)
      expect(binding.execution?.implementationOrigin).toMatch(
        /^(dsh-native|team-trusted-extension|standalone-runner|remote-provider)$/,
      )
    }

    // The shell the Worker persona tells the model to run: `bash`, confined,
    // AND held for review. Revision 2 (round 141) moved the ONE approval lane
    // here, from the Fs write lane: an IO-lane `ask` cannot be compiled into the
    // OS profile (`compileExecutionProfile` refuses it as
    // SUBPROCESS_PROFILE_REFUSED / PATH_LANE_UNSUPPORTED), while a tool-level
    // `authorization: ask` is a real durable control request whose `allow`
    // really runs the confined child (measured live in round 141).
    const bash = bindings.find((binding) => bindingId(binding) === 'dsh.subprocess/bash')
    expect(bash, 'the trial must authorise `bash` under its real owner coordinate dsh.subprocess/bash').toBeDefined()
    expect(bash?.authorization).toBe('ask')
    expect(
      bash?.execution?.executionBoundary,
      'a Worker shell must run in the confined-subprocess boundary, never on the trusted host',
    ).toBe('confined-subprocess')
    // The process lane is workspace-scoped on both halves and carries no ask of
    // its own: the question is asked once, at the tool authorization above, and
    // the Member × Tool intersection still bounds what the child may touch.
    expect(bash?.io?.read?.mode).toBe('restricted')
    expect(bash?.io?.read?.allow ?? []).toEqual(['@WORKSPACE@'])
    expect(bash?.io?.write?.mode).toBe('restricted')
    expect(bash?.io?.write?.allow ?? []).toEqual(['@WORKSPACE@'])
    expect(bash?.io?.write?.deny ?? []).toEqual([])
    expect(bash?.io?.read?.ask ?? []).toEqual([])
    expect(bash?.io?.write?.ask ?? []).toEqual([])

    // Exactly ONE ask lane, and it is the shell: a trial that asked on two
    // bindings would produce two different kinds of case for one human-level
    // question, and revision 2 deliberately kept the surface to one.
    expect(
      bindings.filter((binding) => binding.authorization === 'ask').map(bindingId),
      'revision 2 has exactly one ask lane — the bash binding',
    ).toEqual(['dsh.subprocess/bash'])

    // The file writer stays declared (an Alpha.6 case leg needs a binding for
    // the EXECUTING tool) on the trusted host and on `allow`; its lanes are the
    // workspace with no ask, which is what makes the OS profile compilable.
    const write = bindings.find((binding) => bindingId(binding) === 'dsh.fs/write')
    expect(write, 'the trial must declare dsh.fs/write for the approval lane to be executable').toBeDefined()
    expect(write?.authorization).toBe('allow')
    expect(write?.execution?.executionBoundary).toBe('trusted-host')
    expect(write?.io?.write?.mode).toBe('restricted')
    expect(write?.io?.write?.allow ?? []).toEqual(['@WORKSPACE@'])
    expect(
      write?.io?.write?.ask ?? [],
      'revision 2 removed the IO-lane ask: it cannot be compiled into the OS profile (PATH_LANE_UNSUPPORTED)',
    ).toEqual([])

    // The same law at the ceiling: the Worker keeps a real allow subtree and no
    // ask of its own, so its authority comes from the one binding-level ask.
    const worker = blueprint.memberIoCeilings?.find((row) => row.templateId === 'worker')
    expect((worker?.io?.write?.allow ?? []).length, 'issue #825: the Worker needs a real write allow subtree').toBeGreaterThan(0)
    expect(
      (worker?.io?.write?.ask ?? []).length,
      'revision 2: the Worker ceiling carries no ask — the approval lane is the bash tool authorization',
    ).toBe(0)
    expect((worker?.io?.read?.allow ?? []).length).toBeGreaterThan(0)
    expect((worker?.io?.read?.ask ?? []).length).toBe(0)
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
