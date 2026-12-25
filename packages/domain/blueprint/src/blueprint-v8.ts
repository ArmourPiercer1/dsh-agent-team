import type { Obj, Stage } from './fields.ts'
import { invalid, list, oneOf, record } from './fields.ts'
import { decode7 } from './blueprint-v7.ts'

const SKILL_ID = /^[a-z][a-z0-9-]{0,63}$/
const SKILL_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SHA256 = /^sha256:[0-9a-f]{64}$/
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const DEFAULTS = ['disabled', 'runtime-adjustable'] as const
const AVAILABILITIES = ['available', 'disabled'] as const
const LIBRARY_FIELDS = ['id', 'path', 'skills']
const ENTRY_FIELDS = ['name', 'hash']
const SKILLS_FIELDS = ['default', 'entries']
const POLICY_ENTRY_FIELDS = ['library', 'name', 'availability', 'mountOnStart']

type SkillEntry = Readonly<{ name: string; hash: string }>
type SkillLibrary = Readonly<{ id: string; path: string; skills: readonly SkillEntry[] }>
type PolicyEntry = Readonly<{ library: string; name: string; availability: 'available' | 'disabled'; mountOnStart: boolean }>
type SkillPolicy = Readonly<{ default: 'disabled' | 'runtime-adjustable'; entries: readonly PolicyEntry[] }>

function isRecord(value: unknown): value is Obj {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function nonEmptyText(value: unknown, path: string, max: number): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max || CONTROL.test(value)) {
    invalid(path, `must be a non-empty string of at most ${max} characters without control characters`, 'SKILL_LIBRARY_INVALID')
  }
  return value
}

function parsePath(value: unknown, path: string): string {
  const text = nonEmptyText(value, path, 1024)
  if (!text.startsWith('/') && !text.startsWith('~/')) {
    invalid(path, 'must be an absolute path or start with ~/', 'SKILL_LIBRARY_INVALID')
  }
  const parts = text.split('/')
  if (parts.some(part => part === '.' || part === '..')) {
    invalid(path, 'must not contain . or .. path segments', 'SKILL_LIBRARY_INVALID')
  }
  return text
}

function parseName(value: unknown, path: string): string {
  const text = nonEmptyText(value, path, 128)
  if (!SKILL_NAME.test(text)) invalid(path, 'must be a kebab-case skill name', 'SKILL_LIBRARY_INVALID')
  return text
}

function parseHash(value: unknown, path: string): string {
  if (typeof value !== 'string' || !SHA256.test(value)) {
    invalid(path, 'must be a sha256:<64 lowercase hex> hash', 'SKILL_LIBRARY_INVALID')
  }
  return value
}

function parseLibraries(value: unknown): readonly SkillLibrary[] {
  if (value === undefined) return []
  const entries = list(value, '$.skillLibraries')
  const ids = new Set<string>()
  const libraries = entries.map((item, index): SkillLibrary => {
    const path = `$.skillLibraries[${index}]`
    const source = record(item, path, LIBRARY_FIELDS)
    const id = nonEmptyText(source['id'], `${path}.id`, 64)
    if (!SKILL_ID.test(id)) invalid(`${path}.id`, 'must be a lowercase slug of at most 64 characters', 'SKILL_LIBRARY_INVALID')
    if (ids.has(id)) invalid(`${path}.id`, 'library ids must be unique', 'SKILL_LIBRARY_INVALID')
    ids.add(id)
    const libraryPath = parsePath(source['path'], `${path}.path`)
    const skillItems = list(source['skills'], `${path}.skills`)
    if (skillItems.length === 0) invalid(`${path}.skills`, 'must contain at least one skill', 'SKILL_LIBRARY_INVALID')
    const names = new Set<string>()
    const skills = skillItems.map((skill, skillIndex): SkillEntry => {
      const skillPath = `${path}.skills[${skillIndex}]`
      const entry = record(skill, skillPath, ENTRY_FIELDS)
      const name = parseName(entry['name'], `${skillPath}.name`)
      if (names.has(name)) invalid(`${skillPath}.name`, 'skill names must be unique in a library', 'SKILL_LIBRARY_INVALID')
      names.add(name)
      const hash = parseHash(entry['hash'], `${skillPath}.hash`)
      return { name, hash }
    })
    return { id, path: libraryPath, skills }
  })
  return libraries
}

function parsePolicy(value: unknown, path: string, libraries: readonly SkillLibrary[]): SkillPolicy {
  const source = record(value, path, SKILLS_FIELDS)
  const fallback = oneOf(source['default'], `${path}.default`, DEFAULTS)
  const entriesRaw = source['entries']
  const entries = entriesRaw === undefined ? [] : list(entriesRaw, `${path}.entries`)
  const seen = new Set<string>()
  const initiallyMounted = new Set<string>()
  const normalized = entries.map((item, index): PolicyEntry => {
    const entryPath = `${path}.entries[${index}]`
    const entry = record(item, entryPath, POLICY_ENTRY_FIELDS)
    const library = nonEmptyText(entry['library'], `${entryPath}.library`, 64)
    if (!SKILL_ID.test(library)) invalid(`${entryPath}.library`, 'must be a lowercase slug of at most 64 characters', 'SKILL_LIBRARY_INVALID')
    const name = parseName(entry['name'], `${entryPath}.name`)
    const availability = oneOf(entry['availability'], `${entryPath}.availability`, AVAILABILITIES)
    const mountRaw = entry['mountOnStart']
    if (mountRaw !== undefined && typeof mountRaw !== 'boolean') {
      invalid(`${entryPath}.mountOnStart`, 'must be a boolean')
    }
    const mountOnStart = mountRaw === true
    const libraryEntry = libraries.find(candidate => candidate.id === library)
    if (libraryEntry === undefined || !libraryEntry.skills.some(skill => skill.name === name)) {
      invalid(`${entryPath}.name`, `skill (${library}, ${name}) is not declared in skillLibraries`, 'SKILL_ENTRY_UNKNOWN')
    }
    if (availability === 'disabled' && mountOnStart) {
      invalid(`${entryPath}.mountOnStart`, 'a disabled skill cannot be mounted on start', 'SKILL_ENTRY_DISABLED')
    }
    const key = `${library}\0${name}`
    if (seen.has(key)) invalid(entryPath, 'duplicate template skill entry', 'SKILL_LIBRARY_INVALID')
    seen.add(key)
    if (availability === 'available' && mountOnStart) {
      if (initiallyMounted.has(name)) {
        invalid(entryPath, `two available entries mount the same skill name on start: ${name}`, 'SKILL_MOUNT_CONFLICT')
      }
      initiallyMounted.add(name)
    }
    return { library, name, availability, mountOnStart }
  })
  return { default: fallback, entries: normalized }
}

function templatePolicy(template: unknown, path: string, libraries: readonly SkillLibrary[]): SkillPolicy | undefined {
  if (!isRecord(template)) return undefined
  const capabilities = template['capabilities']
  if (!isRecord(capabilities) || !Object.hasOwn(capabilities, 'skills')) return undefined
  return parsePolicy(capabilities['skills'], `${path}.capabilities.skills`, libraries)
}

function sanitizeTemplate(template: unknown, policy: SkillPolicy | undefined): unknown {
  if (!isRecord(template) || policy === undefined) return template
  const capabilities = template['capabilities']
  if (!isRecord(capabilities)) return template
  return {
    ...template,
    capabilities: { ...capabilities, skills: { kind: 'deny' } },
  }
}

function attachPolicy<T>(template: T, policy: SkillPolicy | undefined): T {
  if (!isRecord(template) || policy === undefined) return template
  const capabilities = template['capabilities']
  if (!isRecord(capabilities)) return template
  return { ...template, capabilities: { ...capabilities, skills: policy } } as T
}

export function decode8(raw: Obj): Stage {
  const doc = record(raw, '$')
  if (doc['schemaVersion'] !== 8) {
    invalid(
      '$.schemaVersion',
      typeof doc['schemaVersion'] === 'number'
        ? `the v8 authoring grammar requires schemaVersion 8, got ${String(doc['schemaVersion'])}`
        : 'the v8 authoring grammar requires integer schemaVersion 8',
      Number.isInteger(doc['schemaVersion']) ? 'SCHEMA_VERSION_MISMATCH' : 'SCHEMA_VERSION_UNSUPPORTED',
    )
  }
  // A bare version marker with no document body is not a resolvable v8
  // document; keep the legacy version refusal shape used by the HTTP refusal
  // contract rather than reporting a missing field inside an empty document.
  if (Object.keys(doc).length === 1) {
    invalid('schemaVersion', 'supported blueprint schema versions are 3 through 7 and 8 or 9', 'SCHEMA_VERSION_MISMATCH')
  }

  const libraries = parseLibraries(doc['skillLibraries'])
  const hasLibraries = Object.hasOwn(doc, 'skillLibraries')
  const leaderRaw = doc['leader']
  const leaderPolicy = templatePolicy(leaderRaw, '$.leader', libraries)
  const membersRaw = doc['members']
  const memberPolicies: (SkillPolicy | undefined)[] = []
  let sanitizedMembers: unknown = membersRaw
  if (Array.isArray(membersRaw)) {
    sanitizedMembers = membersRaw.map((member, index) => {
      const path = `$.members[${index}]`
      const policy = templatePolicy(member, path, libraries)
      memberPolicies[index] = policy
      return sanitizeTemplate(member, policy)
    })
  }
  const input7: Obj = {
    ...doc,
    schemaVersion: 7,
    leader: sanitizeTemplate(leaderRaw, leaderPolicy),
    ...(membersRaw !== undefined ? { members: sanitizedMembers } : {}),
  }
  delete input7['skillLibraries']

  const stage7 = decode7(input7)
  const dataBase = stage7.data
  const hashBase = stage7.hashable
  const data: Obj = {
    ...dataBase,
    schemaVersion: 8,
    ...(hasLibraries ? { skillLibraries: libraries } : {}),
    ...(leaderPolicy !== undefined ? { leader: attachPolicy(dataBase['leader'], leaderPolicy) } : {}),
    ...(Array.isArray(dataBase['members'])
      ? {
          members: (dataBase['members'] as unknown[]).map((member, index) =>
            attachPolicy(member, memberPolicies[index]),
          ),
        }
      : {}),
  }
  const hashable: Obj = {
    ...hashBase,
    schemaVersion: 8,
    ...(hasLibraries ? { skillLibraries: libraries } : {}),
    ...(leaderPolicy !== undefined ? { leader: attachPolicy(hashBase['leader'], leaderPolicy) } : {}),
    ...(Array.isArray(hashBase['members'])
      ? {
          members: (hashBase['members'] as unknown[]).map((member, index) =>
            attachPolicy(member, memberPolicies[index]),
          ),
        }
      : {}),
  }
  return { data, hashable }
}
