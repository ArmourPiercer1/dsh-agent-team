import { createHash, randomUUID } from 'node:crypto'

type Row = Readonly<{ subject: string; revision: number; value: unknown }>
export type SkillRepository = Readonly<{ transaction<T>(run: (tx: SkillTransaction) => T): T }>
export type SkillTransaction = Readonly<{
  get(subject: string): Row | null
  create(subject: string, value: unknown): Row
  change(expected: Row, value: unknown, intent: null): Row
  append(subject: string, id: string, type: string, body: unknown): unknown
}>

export type SkillErrorCode =
  | 'SKILL_LIBRARY_INVALID'
  | 'SKILL_ENTRY_UNKNOWN'
  | 'SKILL_ENTRY_DISABLED'
  | 'SKILL_ENTRY_NOT_MOUNTABLE'
  | 'SKILL_MOUNT_MISSING'
  | 'SKILL_MOUNT_CONFLICT'
  | 'SKILL_MOUNT_STALE'
  | 'SKILL_ENTRY_IN_USE'
  | 'SKILL_REVISION_CONFLICT'
  | 'SKILL_CONTENT_INVALID'
  | 'SKILL_BLUEPRINT_VERSION_REQUIRED'
  | 'SKILL_HOST_UNSUPPORTED'
  | 'SKILL_FORBIDDEN'

export class SkillError extends Error {
  readonly code: SkillErrorCode
  constructor(code: SkillErrorCode, message: string) {
    super(`${code}: ${message}`)
    this.name = 'SkillError'
    this.code = code
  }
}

export type SkillContentFailureKind = 'missing_file' | 'hash_mismatch' | 'frontmatter_invalid'

export type SkillContentFailure = Readonly<{
  library: string
  skill: string
  kind: SkillContentFailureKind
  reason: string
}>

export class SkillContentError extends SkillError {
  readonly failures: readonly SkillContentFailure[]
  constructor(failures: readonly SkillContentFailure[]) {
    if (!Array.isArray(failures) || failures.length === 0 || failures.length > 256) {
      throw new TypeError('expected 1 through 256 skill content failures')
    }
    const shown = failures.slice(0, 3)
      .map(item => `${item.library}/${item.skill} (${item.kind}: ${item.reason})`).join('; ')
    super('SKILL_CONTENT_INVALID', `skill content unavailable: ${shown}${failures.length > 3 ? `; +${failures.length - 3} more` : ''}`)
    this.name = 'SkillContentError'
    this.failures = Object.freeze(failures.map(item => Object.freeze({
      library: item.library,
      skill: item.skill,
      kind: item.kind,
      reason: item.reason,
    })))
  }
}

type Obj = Record<string, unknown>
type BlueprintLike = Readonly<{ version: number; data: Obj }>
type PolicyEntry = Readonly<{ library: string; name: string; availability: 'available' | 'disabled'; mountOnStart: boolean }>
type Policy = Readonly<{ default: 'disabled' | 'runtime-adjustable'; entries: readonly PolicyEntry[] }>
export type RuntimeSkillEntry = Readonly<{ name: string; hash: string; revision: number }>
export type RuntimeSkillLibrary = Readonly<{ id: string; path: string; digest: string; skills: readonly RuntimeSkillEntry[] }>
export type RuntimeSkillMount = Readonly<{ library: string; name: string; hash: string; path: string; revision: number }>
type SkillState = Readonly<{ version: 1; team: string; revision: number; libraries: readonly RuntimeSkillLibrary[]; mounts: Readonly<Record<string, readonly RuntimeSkillMount[]>> }>
export type SkillStatusMount = RuntimeSkillMount & Readonly<{ stale: boolean; effective: boolean }>
export type SkillStatus = Readonly<{ revision: number; libraries: readonly RuntimeSkillLibrary[]; members: Readonly<Record<string, readonly SkillStatusMount[]>> }>
export type SkillLibraryInput = Readonly<{ id: string; path: string; skills: readonly Readonly<{ name: string; hash: string }>[] }>
export type MemberSkillChange = Readonly<{ action: 'mount' | 'update' | 'unmount'; library: string; name: string }>
export type SkillActor = Readonly<{ kind: 'leader' | 'member' | 'owner'; member?: string }>

const SUBJECT = 'dsh.skill.v1:'
const ID = /^[a-z][a-z0-9-]{0,63}$/
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const HASH = /^sha256:[0-9a-f]{64}$/
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/
const MAX_PATH = 1024

export function skillSubject(team: string): string {
  return SUBJECT + team
}

function hasOwn(value: object, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(value, key)
}
function isRecord(value: unknown): value is Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const proto: unknown = Object.getPrototypeOf(value)
  return proto === Object.prototype || proto === null
}
function string(value: unknown, label: string, max = 4096): string {
  if (typeof value !== 'string' || value.length === 0 || value.length > max || CONTROL.test(value)) {
    throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  }
  return value
}
function skillName(value: unknown, label: string): string {
  const name = string(value, label, 128)
  if (!NAME.test(name)) throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  return name
}
function hash(value: unknown, label: string): string {
  if (typeof value !== 'string' || !HASH.test(value)) throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  return value
}
function resolvedPath(value: unknown, resolvePath: (path: string) => string, label: string): string {
  const raw = string(value, label, MAX_PATH)
  if (raw !== '~' && !raw.startsWith('/') && !raw.startsWith('~/')) {
    throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  }
  if (raw.split('/').some(part => part === '.' || part === '..')) {
    throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  }
  const resolved = resolvePath(raw)
  if (typeof resolved !== 'string' || !resolved.startsWith('/') || resolved.length > MAX_PATH || CONTROL.test(resolved)) {
    throw new SkillError('SKILL_LIBRARY_INVALID', `invalid ${label}`)
  }
  return resolved
}
function digest(path: string, skills: readonly RuntimeSkillEntry[]): string {
  const canonical = JSON.stringify({
    path,
    skills: [...skills].sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
      .map(skill => ({ name: skill.name, hash: skill.hash, revision: skill.revision })),
  })
  return 'sha256:' + createHash('sha256').update(canonical).digest('hex')
}
function blueprintVersion(blueprint: BlueprintLike): void {
  if (blueprint.version < 8) throw new SkillError('SKILL_BLUEPRINT_VERSION_REQUIRED', 'skill runtime requires blueprint v8 or later')
}
function templateOf(blueprint: BlueprintLike, templateId: string): Obj | undefined {
  const leader = blueprint.data.leader
  if (isRecord(leader) && leader.templateId === templateId) return leader
  const members = blueprint.data.members
  if (!Array.isArray(members)) return undefined
  return members.find(member => isRecord(member) && member.templateId === templateId)
}
function policyOf(blueprint: BlueprintLike, templateId: string): Policy | undefined {
  if (blueprint.version < 8) return undefined
  const template = templateOf(blueprint, templateId)
  if (!isRecord(template)) return undefined
  const capabilities = template.capabilities
  if (!isRecord(capabilities)) return undefined
  const skills = capabilities.skills
  if (!isRecord(skills)) return undefined
  const fallback = skills.default
  if (fallback !== 'disabled' && fallback !== 'runtime-adjustable') {
    throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid skills default')
  }
  const entriesRaw = skills.entries
  const entries = entriesRaw === undefined ? [] : Array.isArray(entriesRaw) ? entriesRaw : (() => {
    throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid skills entries')
  })()
  const entriesParsed = entries.map((entry): PolicyEntry => {
    if (!isRecord(entry) || typeof entry.library !== 'string' || typeof entry.name !== 'string' ||
      (entry.availability !== 'available' && entry.availability !== 'disabled') ||
      (entry.mountOnStart !== undefined && typeof entry.mountOnStart !== 'boolean')) {
      throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid skills entry')
    }
    return {
      library: entry.library,
      name: entry.name,
      availability: entry.availability,
      mountOnStart: entry.mountOnStart === true,
    }
  })
  return { default: fallback, entries: entriesParsed }
}
function policyEntry(policy: Policy | undefined, library: string, name: string): PolicyEntry | undefined {
  return policy?.entries.find(entry => entry.library === library && entry.name === name)
}
function mountable(policy: Policy | undefined, library: string, name: string): boolean {
  if (policy === undefined) return false
  const entry = policyEntry(policy, library, name)
  if (entry !== undefined) return entry.availability === 'available'
  return policy.default === 'runtime-adjustable'
}
function initialMountable(policy: Policy | undefined, library: string, name: string): boolean {
  const entry = policyEntry(policy, library, name)
  return entry !== undefined && entry.availability === 'available' && entry.mountOnStart
}
function libraryOf(state: SkillState, id: string): RuntimeSkillLibrary | undefined {
  return state.libraries.find(library => library.id === id)
}
function entryOf(library: RuntimeSkillLibrary | undefined, name: string): RuntimeSkillEntry | undefined {
  return library?.skills.find(entry => entry.name === name)
}
function emptyState(team: string): SkillState {
  return Object.freeze({ version: 1, team, revision: 0, libraries: [], mounts: {} })
}
function readStateRow(tx: SkillTransaction, team: string): Row | null {
  return tx.get(skillSubject(team))
}
function decodeState(row: Row | null, team: string): SkillState {
  if (row === null) return emptyState(team)
  const value = row.value
  if (!isRecord(value) || value.version !== 1 || value.team !== team ||
    !Array.isArray(value.libraries) || !isRecord(value.mounts) ||
    !Number.isSafeInteger(value.revision) || (value.revision as number) < 1) {
    throw new SkillError('SKILL_LIBRARY_INVALID', 'corrupt skill state')
  }
  return value as unknown as SkillState
}
function encodeState(team: string, revision: number, libraries: readonly RuntimeSkillLibrary[], mounts: Readonly<Record<string, readonly RuntimeSkillMount[]>>): Obj {
  return { version: 1, team, revision, libraries, mounts }
}
function appendAudit(tx: SkillTransaction, subject: string, body: Obj): void {
  tx.append(subject, randomUUID(), 'skill', body)
}
function stateFor(tx: SkillTransaction, team: string, blueprint: BlueprintLike, resolvePath: (path: string) => string): { row: Row | null; state: SkillState } {
  blueprintVersion(blueprint)
  const row = readStateRow(tx, team)
  if (row === null) {
    const state = initialTeamState(team, blueprint, resolvePath)
    const created = tx.create(skillSubject(team), encodeState(team, 1, state.libraries, state.mounts))
    return { row: created, state: { ...state, revision: 1 } }
  }
  return { row, state: decodeState(row, team) }
}

export function normalizeSkillLibraryInput(input: SkillLibraryInput, resolvePath: (path: string) => string): { id: string; path: string; skills: readonly { name: string; hash: string; revision: number }[] } {
  if (!isRecord(input)) throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid library')
  const id = string(input.id, 'library id', 64)
  if (!ID.test(id)) throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid library id')
  const path = resolvedPath(input.path, resolvePath, 'library path')
  if (!Array.isArray(input.skills) || input.skills.length === 0) {
    throw new SkillError('SKILL_LIBRARY_INVALID', 'library skills must be a non-empty array')
  }
  const names = new Set<string>()
  const skills = input.skills.map((skill): RuntimeSkillEntry => {
    if (!isRecord(skill)) throw new SkillError('SKILL_LIBRARY_INVALID', 'invalid skill entry')
    const name = skillName(skill.name, 'skill name')
    if (names.has(name)) throw new SkillError('SKILL_LIBRARY_INVALID', 'duplicate skill name')
    names.add(name)
    return { name, hash: hash(skill.hash, 'skill hash'), revision: 1 }
  })
  return { id, path, skills }
}

function initialTeamState(team: string, blueprint: BlueprintLike, resolvePath: (path: string) => string): SkillState {
  const raw = blueprint.data.skillLibraries
  const librariesRaw = Array.isArray(raw) ? raw : []
  const libraries: RuntimeSkillLibrary[] = librariesRaw.map((item, index) => {
    if (!isRecord(item)) throw new SkillError('SKILL_LIBRARY_INVALID', `invalid library ${index}`)
    const normalized = normalizeSkillLibraryInput(item as unknown as SkillLibraryInput, resolvePath)
    return { id: normalized.id, path: normalized.path, digest: digest(normalized.path, normalized.skills), skills: normalized.skills }
  })
  const leader = blueprint.data.leader
  const leaderTemplate = isRecord(leader) && typeof leader.templateId === 'string' ? leader.templateId : undefined
  const mounts: Record<string, RuntimeSkillMount[]> = {}
  if (leaderTemplate !== undefined) {
    const policy = policyOf(blueprint, leaderTemplate)
    if (policy !== undefined) {
      const initial = policy.entries.filter(entry => initialMountable(policy, entry.library, entry.name))
      if (initial.length > 0) {
        mounts[leaderTemplate] = initial.map(entry => {
          const library = libraries.find(item => item.id === entry.library)
          const skill = library?.skills.find(item => item.name === entry.name)
          if (library === undefined || skill === undefined) throw new SkillError('SKILL_ENTRY_UNKNOWN', `initial skill unavailable: ${entry.library}/${entry.name}`)
          return { library: library.id, name: skill.name, hash: skill.hash, path: library.path, revision: skill.revision }
        })
      }
    }
  }
  return { version: 1, team, revision: 0, libraries, mounts }
}

function publicStatus(state: SkillState, revision: number): SkillStatus {
  const members: Record<string, SkillStatusMount[]> = {}
  for (const [member, mounts] of Object.entries(state.mounts)) {
    members[member] = mounts.map(mount => {
      const library = libraryOf(state, mount.library)
      const entry = entryOf(library, mount.name)
      const effective = library !== undefined && entry !== undefined && entry.revision === mount.revision &&
        entry.hash === mount.hash && library.path === mount.path
      return { ...mount, stale: !effective, effective }
    })
  }
  return { revision, libraries: state.libraries, members }
}
function effectiveMounts(state: SkillState, member: string): readonly RuntimeSkillMount[] {
  return (state.mounts[member] ?? []).filter(mount => {
    const library = libraryOf(state, mount.library)
    const entry = entryOf(library, mount.name)
    return library !== undefined && entry !== undefined && entry.revision === mount.revision &&
      entry.hash === mount.hash && library.path === mount.path
  })
}


export function skillTemplatePolicies(blueprint: BlueprintLike): Record<string, {
  default: 'disabled' | 'runtime-adjustable'
  entries: readonly { library: string; name: string; availability: 'available' | 'disabled'; mountOnStart: boolean }[]
}> {
  if (blueprint.version < 8) return {}
  const result: Record<string, {
    default: 'disabled' | 'runtime-adjustable'
    entries: readonly { library: string; name: string; availability: 'available' | 'disabled'; mountOnStart: boolean }[]
  }> = {}
  const templates: string[] = []
  const leader = blueprint.data.leader
  if (isRecord(leader) && typeof leader.templateId === 'string') templates.push(leader.templateId)
  const members = blueprint.data.members
  if (Array.isArray(members)) {
    for (const member of members) {
      if (isRecord(member) && typeof member.templateId === 'string') templates.push(member.templateId)
    }
  }
  for (const templateId of templates) {
    const policy = policyOf(blueprint, templateId)
    if (policy === undefined) continue
    result[templateId] = {
      default: policy.default,
      entries: policy.entries.map(entry => ({
        library: entry.library,
        name: entry.name,
        availability: entry.availability,
        mountOnStart: entry.mountOnStart,
      })),
    }
  }
  return result
}

export function initialMemberSkillEntries(
  blueprint: BlueprintLike,
  templateId: string,
  resolvePath: (path: string) => string = path => path,
): readonly { library: string; path: string; name: string; hash: string }[] {
  if (blueprint.version < 8) return []
  const policy = policyOf(blueprint, templateId)
  if (policy === undefined) return []
  const raw = blueprint.data.skillLibraries
  const libraries = Array.isArray(raw) ? raw : []
  const result: { library: string; path: string; name: string; hash: string }[] = []
  for (const entry of policy.entries) {
    if (!initialMountable(policy, entry.library, entry.name)) continue
    const libraryRaw = libraries.find(item => isRecord(item) && item.id === entry.library)
    if (!isRecord(libraryRaw) || !Array.isArray(libraryRaw.skills)) {
      throw new SkillError('SKILL_ENTRY_UNKNOWN', `initial skill unavailable: ${entry.library}/${entry.name}`)
    }
    const skillRaw = libraryRaw.skills.find(item => isRecord(item) && item.name === entry.name)
    if (!isRecord(skillRaw) || typeof skillRaw.hash !== 'string') {
      throw new SkillError('SKILL_ENTRY_UNKNOWN', `initial skill unavailable: ${entry.library}/${entry.name}`)
    }
    result.push({
      library: entry.library,
      path: resolvedPath(libraryRaw.path, resolvePath, 'library path'),
      name: entry.name,
      hash: skillRaw.hash,
    })
  }
  return result
}

export function readSkillStatus(repository: SkillRepository, team: string): SkillStatus {
  return repository.transaction(tx => {
    const row = readStateRow(tx, team)
    if (row === null) return publicStatus(emptyState(team), 0)
    const state = decodeState(row, team)
    return publicStatus(state, row.revision)
  })
}

export function effectiveSkillMounts(repository: SkillRepository, team: string, member: string): readonly RuntimeSkillMount[] {
  return repository.transaction(tx => {
    const row = readStateRow(tx, team)
    if (row === null) return []
    return effectiveMounts(decodeState(row, team), member)
  })
}

export function initializeTeamSkills(
  tx: SkillTransaction,
  team: string,
  blueprint: BlueprintLike,
  resolvePath: (path: string) => string = path => path,
): void {
  if (blueprint.version < 8) return
  if (readStateRow(tx, team) !== null) return
  const state = initialTeamState(team, blueprint, resolvePath)
  tx.create(skillSubject(team), encodeState(team, 1, state.libraries, state.mounts))
  appendAudit(tx, skillSubject(team), { actor: { kind: 'owner' }, action: 'initialize', revision: 1 })
}

export function initializeMemberSkills(
  tx: SkillTransaction,
  team: string,
  blueprint: BlueprintLike,
  member: string,
  templateId: string,
  resolvePath: (path: string) => string = path => path,
): void {
  if (blueprint.version < 8) return
  const { row, state } = stateFor(tx, team, blueprint, resolvePath)
  const policy = policyOf(blueprint, templateId)
  if (policy === undefined) return
  const initial = policy.entries.filter(entry => initialMountable(policy, entry.library, entry.name))
  if (initial.length === 0) return
  const mounts = [...(state.mounts[member] ?? [])]
  for (const entry of initial) {
    const library = libraryOf(state, entry.library)
    const skill = entryOf(library, entry.name)
    if (library === undefined || skill === undefined) {
      throw new SkillError('SKILL_ENTRY_UNKNOWN', `initial skill unavailable: ${entry.library}/${entry.name}`)
    }
    if (mounts.some(mount => mount.name === entry.name)) {
      throw new SkillError('SKILL_MOUNT_CONFLICT', `initial skill name conflict: ${entry.name}`)
    }
    if (mounts.some(mount => mount.library === entry.library && mount.name === entry.name)) {
      throw new SkillError('SKILL_MOUNT_CONFLICT', `initial skill already mounted: ${entry.library}/${entry.name}`)
    }
    mounts.push({ library: library.id, name: skill.name, hash: skill.hash, path: library.path, revision: skill.revision })
  }
  const nextRevision = (state.revision ?? 0) + 1
  const nextMounts = { ...state.mounts, [member]: mounts }
  tx.change(row!, encodeState(team, Math.max((row?.revision ?? 0) + 1, nextRevision), state.libraries, nextMounts), null)
  appendAudit(tx, skillSubject(team), { actor: { kind: 'owner' }, action: 'initial-mount', member, revision: Math.max((row?.revision ?? 0) + 1, nextRevision) })
}

function requireRevision(row: NonNullable<Row | null>, expectedRevision: number): void {
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || row.revision !== expectedRevision) {
    throw new SkillError('SKILL_REVISION_CONFLICT', 'skill revision changed')
  }
}

export function setSkillLibrary(
  repository: SkillRepository,
  team: string,
  blueprint: BlueprintLike,
  input: SkillLibraryInput,
  expectedRevision: number,
  actor: SkillActor,
  resolvePath: (path: string) => string = path => path,
): { revision: number } {
  blueprintVersion(blueprint)
  const normalized = normalizeSkillLibraryInput(input, resolvePath)
  return repository.transaction(tx => {
    const { row, state } = stateFor(tx, team, blueprint, resolvePath)
    requireRevision(row!, expectedRevision)
    const old = libraryOf(state, normalized.id)
    const nextSkills = normalized.skills.map(skill => {
      const previous = old?.skills.find(item => item.name === skill.name)
      return { ...skill, revision: previous === undefined ? 1 : previous.revision + 1 }
    })
    if (old !== undefined) {
      const kept = new Set(nextSkills.map(skill => skill.name))
      for (const entry of old.skills) {
        if (kept.has(entry.name)) continue
        if (Object.values(state.mounts).some(mounts => mounts.some(mount => mount.library === old.id && mount.name === entry.name))) {
          throw new SkillError('SKILL_ENTRY_IN_USE', `skill is mounted: ${old.id}/${entry.name}`)
        }
      }
    }
    const library: RuntimeSkillLibrary = { id: normalized.id, path: normalized.path, digest: digest(normalized.path, nextSkills), skills: nextSkills }
    const libraries = old === undefined ? [...state.libraries, library] : state.libraries.map(item => item.id === old.id ? library : item)
    const nextRevision = row!.revision + 1
    tx.change(row!, encodeState(team, nextRevision, libraries, state.mounts), null)
    appendAudit(tx, skillSubject(team), { actor, action: old === undefined ? 'library-add' : 'library-update', library: library.id, revision: nextRevision })
    return { revision: nextRevision }
  })
}

export function removeSkillLibrary(
  repository: SkillRepository,
  team: string,
  blueprint: BlueprintLike,
  libraryId: string,
  expectedRevision: number,
  actor: SkillActor,
): { revision: number } {
  blueprintVersion(blueprint)
  return repository.transaction(tx => {
    const { row, state } = stateFor(tx, team, blueprint, path => path)
    requireRevision(row!, expectedRevision)
    const library = libraryOf(state, libraryId)
    if (library === undefined) throw new SkillError('SKILL_LIBRARY_INVALID', 'unknown library')
    if (Object.values(state.mounts).some(mounts => mounts.some(mount => mount.library === libraryId))) {
      throw new SkillError('SKILL_ENTRY_IN_USE', 'library has mounted skills')
    }
    const nextRevision = row!.revision + 1
    tx.change(row!, encodeState(team, nextRevision, state.libraries.filter(item => item.id !== libraryId), state.mounts), null)
    appendAudit(tx, skillSubject(team), { actor, action: 'library-remove', library: libraryId, revision: nextRevision })
    return { revision: nextRevision }
  })
}

export function changeMemberSkill(
  repository: SkillRepository,
  team: string,
  blueprint: BlueprintLike,
  member: string,
  templateId: string,
  input: MemberSkillChange,
  expectedRevision: number,
  actor: SkillActor,
): { revision: number } {
  blueprintVersion(blueprint)
  return repository.transaction(tx => {
    const { row, state } = stateFor(tx, team, blueprint, path => path)
    requireRevision(row!, expectedRevision)
    if (member !== templateId && !(blueprint.data.members as unknown[] | undefined)?.some(item => isRecord(item) && item.templateId === templateId)) {
      // The caller supplies the verified template; keep the identity check at the use-case boundary.
      throw new SkillError('SKILL_FORBIDDEN', 'unverified member template')
    }
    const policy = policyOf(blueprint, templateId)
    const mounts = [...(state.mounts[member] ?? [])]
    const at = mounts.findIndex(mount => mount.library === input.library && mount.name === input.name)
    if (input.action === 'unmount') {
      if (at < 0) throw new SkillError('SKILL_MOUNT_MISSING', 'mount not found')
      mounts.splice(at, 1)
    } else {
      const library = libraryOf(state, input.library)
      const entry = entryOf(library, input.name)
      if (library === undefined || entry === undefined) throw new SkillError('SKILL_ENTRY_UNKNOWN', 'skill is not registered in the runtime library')
      if (!mountable(policy, input.library, input.name)) {
        const explicit = policyEntry(policy, input.library, input.name)
        throw new SkillError(explicit?.availability === 'disabled' ? 'SKILL_ENTRY_DISABLED' : 'SKILL_ENTRY_NOT_MOUNTABLE', 'skill is not mountable for this template')
      }
      if (input.action === 'mount' && at >= 0) throw new SkillError('SKILL_MOUNT_CONFLICT', 'skill is already mounted')
      if (input.action === 'update' && at < 0) throw new SkillError('SKILL_MOUNT_MISSING', 'mount not found')
      if (mounts.some((mount, index) => index !== at && mount.name === input.name)) {
        throw new SkillError('SKILL_MOUNT_CONFLICT', 'another skill with this name is mounted')
      }
      const next: RuntimeSkillMount = { library: library.id, name: entry.name, hash: entry.hash, path: library.path, revision: entry.revision }
      if (at >= 0) mounts[at] = next
      else mounts.push(next)
    }
    const nextRevision = row!.revision + 1
    const nextMounts = { ...state.mounts, [member]: mounts }
    tx.change(row!, encodeState(team, nextRevision, state.libraries, nextMounts), null)
    appendAudit(tx, skillSubject(team), { actor, action: 'member-skill-' + input.action, member, library: input.library, name: input.name, revision: nextRevision })
    return { revision: nextRevision }
  })
}

export function clearMemberMounts(
  tx: SkillTransaction,
  team: string,
  member: string,
  actor: SkillActor = { kind: 'owner' },
): void {
  const row = readStateRow(tx, team)
  if (row === null) return
  const state = decodeState(row, team)
  if (state.mounts[member] === undefined) return
  const mounts = { ...state.mounts }
  delete mounts[member]
  const nextRevision = row.revision + 1
  tx.change(row, encodeState(team, nextRevision, state.libraries, mounts), null)
  appendAudit(tx, skillSubject(team), { actor, action: 'member-dispose', member, revision: nextRevision })
}
