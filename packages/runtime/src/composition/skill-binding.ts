import { createHash } from 'node:crypto'
import { lstat, readFile, realpath } from 'node:fs/promises'
import { dirname, join, sep } from 'node:path'
import { parseDocument } from 'yaml'
import type { Agent, SkillBinding, SkillDefinition, SkillSummary } from '@dsh-agent-team/dsh-adapter'
import { effectiveSkillMounts, normalizeSkillLibraryInput, SkillContentError, type RuntimeSkillMount, type SkillContentFailure, type SkillContentFailureKind } from '@dsh-agent-team/runtime/application/skills'
import { readTeam } from './team-record.ts'
import type { TeamOperations } from './config.ts'

type Parsed = Readonly<{
  name: string
  description: string
  whenToUse?: string
  invocation: Readonly<{ modelInvocable: boolean; userInvocable: boolean }>
  content: string
}>
type Locator = Readonly<{ path: string; name: string; hash: string }>
const ACTIVE_PROVIDER = 'dsh-agent-team'
const MAX_BYTES = 1024 * 1024

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}

function safeReason(value: string): string {
  const text = value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length <= 300 ? text : text.slice(0, 299) + '…'
}

function parseReason(error: unknown, fallback: string): string {
  try {
    if (error instanceof Error && typeof error.message === 'string') return safeReason(error.message)
    if (typeof error === 'string') return safeReason(error)
  } catch {}
  return fallback
}

function parseSkill(text: string, expectedName: string): { ok: true; parsed: Parsed } | { ok: false; reason: string } {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  if (lines[0] !== '---') return { ok: false, reason: 'SKILL.md must start with YAML frontmatter ("---")' }
  const close = lines.indexOf('---', 1)
  if (close < 0) return { ok: false, reason: 'YAML frontmatter is missing its closing "---"' }
  let document
  try {
    document = parseDocument(lines.slice(1, close).join('\n'), { strict: true, uniqueKeys: true, merge: false })
  } catch (error) {
    return { ok: false, reason: `invalid YAML frontmatter: ${parseReason(error, 'parse failed')}` }
  }
  const first = document.errors[0]
  if (first !== undefined) {
    return { ok: false, reason: `invalid YAML frontmatter: ${safeReason(first.message)}` }
  }
  let fields: unknown
  try { fields = document.toJS({ maxAliasCount: 0 }) } catch (error) {
    return { ok: false, reason: `invalid YAML frontmatter: ${parseReason(error, 'decode failed')}` }
  }
  if (!isRecord(fields)) return { ok: false, reason: 'frontmatter must be a YAML mapping' }
  if (fields.name !== expectedName) {
    return {
      ok: false,
      reason: `frontmatter name ${JSON.stringify(fields.name)} must equal directory name ${JSON.stringify(expectedName)}`,
    }
  }
  if (typeof fields.description !== 'string' || fields.description.length === 0) {
    return { ok: false, reason: 'frontmatter description must be a non-empty string' }
  }
  if (fields.whenToUse !== undefined && typeof fields.whenToUse !== 'string') {
    return { ok: false, reason: 'frontmatter whenToUse must be a string when present' }
  }
  const disable = fields['disable-model-invocation']
  const user = fields['user-invocable']
  if (disable !== undefined && typeof disable !== 'boolean') {
    return { ok: false, reason: 'frontmatter disable-model-invocation must be a boolean when present' }
  }
  if (user !== undefined && typeof user !== 'boolean') {
    return { ok: false, reason: 'frontmatter user-invocable must be a boolean when present' }
  }
  const invocation = Object.freeze({ modelInvocable: disable !== true, userInvocable: user !== false })
  return {
    ok: true,
    parsed: {
      name: expectedName,
      description: fields.description,
      ...(fields.whenToUse === undefined ? {} : { whenToUse: fields.whenToUse }),
      invocation,
      content: lines.slice(close + 1).join('\n'),
    },
  }
}

type SkillRead = { ok: true; parsed: Parsed; file: string; locator: Locator } | { ok: false; failure: SkillContentFailure }

async function readSkill(mount: RuntimeSkillMount): Promise<SkillRead> {
  const failed = (kind: SkillContentFailureKind, reason: string): SkillRead => ({
    ok: false,
    failure: Object.freeze({ library: mount.library, skill: mount.name, kind, reason: safeReason(reason) }),
  })
  let root: string
  try { root = await realpath(mount.path) } catch { return failed('missing_file', 'skill library directory is missing or inaccessible') }
  const directory = join(root, mount.name)
  const file = join(directory, 'SKILL.md')
  try {
    const dir = await lstat(directory)
    if (!dir.isDirectory() || dir.isSymbolicLink()) return failed('missing_file', 'skill directory is missing or is not a real directory')
    const info = await lstat(file)
    if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_BYTES) {
      return failed('missing_file', 'SKILL.md is missing, is not a regular file, or exceeds 1 MiB')
    }
    const actual = await realpath(file)
    if (!actual.startsWith(root + sep)) return failed('missing_file', 'SKILL.md resolves outside the skill library')
    const bytes = await readFile(actual)
    if (bytes.byteLength > MAX_BYTES) return failed('missing_file', 'SKILL.md exceeds 1 MiB')
    const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex')
    if (digest !== mount.hash) {
      return failed('hash_mismatch', `sha256 mismatch: expected ${mount.hash}, got ${digest}`)
    }
    const parsed = parseSkill(bytes.toString('utf8'), mount.name)
    if (!parsed.ok) return failed('frontmatter_invalid', parsed.reason)
    return { ok: true, parsed: parsed.parsed, file: actual, locator: { path: actual, name: mount.name, hash: mount.hash } }
  } catch {
    return failed('missing_file', 'SKILL.md is missing or unreadable')
  }
}

function summaryOf(parsed: Parsed, locator: Locator): SkillSummary {
  return {
    name: parsed.name,
    description: parsed.description,
    ...(parsed.whenToUse === undefined ? {} : { whenToUse: parsed.whenToUse }),
    invocation: parsed.invocation,
    source: 'runtime',
    provider: ACTIVE_PROVIDER,
    rank: 100,
    locator,
  }
}

export async function verifySkillLibrary(input: { id: string; path: string; skills: readonly { name: string; hash: string }[] }, resolvePath: (path: string) => string = path => path): Promise<void> {
  const normalized = normalizeSkillLibraryInput(input, resolvePath)
  const failures: SkillContentFailure[] = []
  for (const entry of normalized.skills) {
    const found = await readSkill({ library: normalized.id, name: entry.name, hash: entry.hash, path: normalized.path, revision: 1 })
    if (!found.ok) failures.push(found.failure)
  }
  if (failures.length > 0) throw new SkillContentError(failures)
}

export async function verifySkillLibraries(
  libraries: readonly { id: string; path: string; skills: readonly { name: string; hash: string }[] }[],
  resolvePath: (path: string) => string = path => path,
): Promise<void> {
  const failures: SkillContentFailure[] = []
  for (const library of libraries) {
    try {
      await verifySkillLibrary(library, resolvePath)
    } catch (error) {
      if (error instanceof SkillContentError) failures.push(...error.failures)
      else throw error
    }
  }
  if (failures.length > 0) throw new SkillContentError(failures)
}

export type RuntimeSkillBinding = SkillBinding & Readonly<{ notify(agentId?: string): void }>

export function createSkillBinding(getOperations: () => TeamOperations | undefined): RuntimeSkillBinding {
  const listeners = new Set<(agentId?: string) => void>()
  const notify = (agentId?: string): void => {
    for (const listener of listeners) {
      try { listener(agentId) } catch { /* observer failure is isolated */ }
    }
  }
  async function mountsFor(agent: Agent): Promise<readonly RuntimeSkillMount[]> {
    const operations = getOperations()
    if (operations === undefined) return []
    const cwd = agent.session.header.cwd
    if (typeof cwd !== 'string' || cwd.length === 0) return []
    try {
      const store = await operations.workspaceStore(cwd, false)
      if (store === undefined) return []
      const link = store.repository.transaction(tx => tx.binding(agent.session.id))
      if (link === null) return []
      const record = readTeam(store.repository, cwd, link.team, store.instanceId)
      if (record.blueprint.version < 8) return []
      const templateId = link.role === 'leader'
        ? (record.blueprint.data.leader as { templateId?: string } | undefined)?.templateId
        : record.state.members.find(member => member.id === link.member)?.template
      if (typeof templateId !== 'string') return []
      return effectiveSkillMounts(store.repository, link.team, link.member)
    } catch {
      return []
    }
  }
  return Object.freeze({
    async list(agent: Agent): Promise<readonly SkillSummary[]> {
      const result: SkillSummary[] = []
      for (const mount of await mountsFor(agent)) {
        const skill = await readSkill(mount)
        if (!skill.ok) continue
        result.push(summaryOf(skill.parsed, skill.locator))
      }
      return result
    },
    async get(agent: Agent, locator: unknown): Promise<SkillDefinition | undefined> {
      if (!isRecord(locator) || typeof locator.path !== 'string' || typeof locator.name !== 'string' || typeof locator.hash !== 'string') {
        return undefined
      }
      const mounts = await mountsFor(agent)
      const mount = mounts.find(item => item.name === locator.name && item.hash === locator.hash)
      if (mount === undefined) return undefined
      const skill = await readSkill(mount)
      if (!skill.ok || skill.file !== locator.path) return undefined
      return {
        ...summaryOf(skill.parsed, skill.locator),
        content: skill.parsed.content,
        resourceBase: { kind: 'directory', path: dirname(skill.file) },
      }
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    notify,
  })
}
