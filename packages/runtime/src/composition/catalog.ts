import { createHash } from 'node:crypto'
import { decodeBlueprint, type Blueprint } from '@dsh-agent-team/domain'
import type { Data, Repository } from '@dsh-agent-team/storage'

export type BlueprintSource = string | Uint8Array
export type PermissionResourcePreview = Readonly<{ kind: 'any' }> | Readonly<{ kind: 'exact' | 'subtree'; path: string }>
export type PermissionRulePreview = Readonly<{ tool: string; resource: PermissionResourcePreview }>
export type TemplatePermissionsPreview = Readonly<{
  default: 'ask' | 'deny'
  allow: readonly PermissionRulePreview[]
  ask: readonly PermissionRulePreview[]
  deny: readonly PermissionRulePreview[]
}>
export type TemplatePreview = Readonly<{
  templateId: string
  role: 'leader' | 'member'
  modelPreference: string | null
  permissions: TemplatePermissionsPreview | null
}>
export type BlueprintPreview = Readonly<{
  version: number
  contentHash: string
  sandboxBackend: Blueprint['backend']
  bytesHash: string
  templates: readonly TemplatePreview[]
}>
export type BlueprintSnapshot = Readonly<{ teamId: string; bytesHash: string; contentHash: string; blueprint: Blueprint }>
export type BlueprintCatalog = Readonly<{
  preview(source: BlueprintSource): BlueprintPreview
  create(teamId: string, source: BlueprintSource, preview: BlueprintPreview): BlueprintSnapshot
  restore(teamId: string): BlueprintSnapshot
}>
export type CatalogErrorCode =
  | 'INVALID_SOURCE' | 'INVALID_TEAM_ID' | 'PREVIEW_STALE' | 'BLUEPRINT_EXISTS'
  | 'BLUEPRINT_NOT_FOUND' | 'CORRUPT_SNAPSHOT' | 'INVALID_BLUEPRINT_SHAPE'

export class CatalogError extends Error {
  readonly code: CatalogErrorCode
  constructor(code: CatalogErrorCode, message: string) {
    super(message)
    this.name = 'CatalogError'
    this.code = code
  }
}

type Fields = Readonly<Record<string, unknown>>
type Prepared = Readonly<{ bytesBase64: string; bytesHash: string; blueprint: Blueprint }>
const RECORD_KIND = 'team-blueprint-snapshot'
const SUBJECT_PREFIX = 'dsh.team.blueprint.'
const RECORD_KEYS = ['blueprintVersion', 'bytesBase64', 'bytesHash', 'contentHash', 'record', 'recordVersion', 'teamId'] as const

function corrupt(detail: string): never { throw new CatalogError('CORRUPT_SNAPSHOT', detail) }
function fields(value: unknown, label: string, code: CatalogErrorCode = 'INVALID_BLUEPRINT_SHAPE'): Fields {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new CatalogError(code, `${label} must be an object`)
  return value as Fields
}
function text(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.length === 0) throw new CatalogError('INVALID_BLUEPRINT_SHAPE', `${label} must be non-empty text`)
  return value
}
function decodeUtf8(bytes: Uint8Array): string {
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new CatalogError('INVALID_SOURCE', 'blueprint bytes must be valid UTF-8') }
}
function sourceBytes(source: BlueprintSource): Uint8Array {
  if (typeof source === 'string') return Uint8Array.from(Buffer.from(source, 'utf8'))
  if (source instanceof Uint8Array) return Uint8Array.from(source)
  throw new CatalogError('INVALID_SOURCE', 'blueprint source must be text or bytes')
}
function bytesHash(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}
function prepare(source: BlueprintSource): Prepared {
  const bytes = sourceBytes(source), decoded = decodeUtf8(bytes)
  if (typeof source === 'string' && decoded !== source) throw new CatalogError('INVALID_SOURCE', 'blueprint text must be well-formed Unicode')
  const blueprint = decodeBlueprint(decoded)
  return { bytesBase64: Buffer.from(bytes).toString('base64'), bytesHash: bytesHash(bytes), blueprint }
}
function readRule(value: unknown, label: string): PermissionRulePreview {
  const rule = fields(value, label), resource = fields(rule['resource'], `${label}.resource`)
  const tool = text(rule['tool'], `${label}.tool`), kind = text(resource['kind'], `${label}.resource.kind`)
  if (kind === 'any') return { tool, resource: { kind } }
  if (kind !== 'exact' && kind !== 'subtree') throw new CatalogError('INVALID_BLUEPRINT_SHAPE', `${label}.resource.kind is invalid`)
  return { tool, resource: { kind, path: text(resource['path'], `${label}.resource.path`) } }
}
function readRules(value: unknown, label: string): readonly PermissionRulePreview[] {
  if (!Array.isArray(value)) throw new CatalogError('INVALID_BLUEPRINT_SHAPE', `${label} must be an array`)
  return (value as readonly unknown[]).map((item, index) => readRule(item, `${label}[${index}]`))
}
function readPermissions(value: unknown, label: string): TemplatePermissionsPreview | null {
  if (value === undefined) return null
  const policy = fields(value, label), fallback = policy['default']
  if (fallback !== 'ask' && fallback !== 'deny') throw new CatalogError('INVALID_BLUEPRINT_SHAPE', `${label}.default is invalid`)
  return {
    default: fallback,
    allow: readRules(policy['allow'], `${label}.allow`),
    ask: readRules(policy['ask'], `${label}.ask`),
    deny: readRules(policy['deny'], `${label}.deny`),
  }
}
function readTemplate(value: unknown, role: 'leader' | 'member', label: string): TemplatePreview {
  const template = fields(value, label), model = template['modelPreference'], capabilities = template['capabilities']
  return {
    templateId: text(template['templateId'], `${label}.templateId`),
    role,
    modelPreference: model === undefined ? null : text(model, `${label}.modelPreference`),
    permissions: capabilities === undefined ? null
      : readPermissions(fields(capabilities, `${label}.capabilities`)['permissions'], `${label}.capabilities.permissions`),
  }
}
function freezePreview(value: unknown): void {
  if (Array.isArray(value)) {
    for (const item of value as readonly unknown[]) freezePreview(item)
    Object.freeze(value)
  } else if (value !== null && typeof value === 'object') {
    const record = value as Fields
    for (const key of Object.keys(record)) freezePreview(record[key])
    Object.freeze(value)
  }
}
function buildPreview(prepared: Prepared): BlueprintPreview {
  const blueprint = prepared.blueprint, members = blueprint.data['members']
  if (!Array.isArray(members)) throw new CatalogError('INVALID_BLUEPRINT_SHAPE', '$.members must be an array')
  const preview: BlueprintPreview = {
    version: blueprint.version,
    contentHash: blueprint.contentHash,
    sandboxBackend: blueprint.backend,
    bytesHash: prepared.bytesHash,
    templates: [
      readTemplate(blueprint.data['leader'], 'leader', '$.leader'),
      ...(members as readonly unknown[]).map((item, index) => readTemplate(item, 'member', `$.members[${index}]`)),
    ],
  }
  freezePreview(preview)
  return preview
}
function subjectFor(teamId: string): string {
  if (typeof teamId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,127}$/.test(teamId))
    throw new CatalogError('INVALID_TEAM_ID', 'team id must be a non-empty identifier')
  return `${SUBJECT_PREFIX}${teamId}`
}
function assertPreview(preview: BlueprintPreview, prepared: Prepared): void {
  const blueprint = prepared.blueprint
  if (preview.bytesHash !== prepared.bytesHash || preview.contentHash !== blueprint.contentHash ||
      preview.version !== blueprint.version || preview.sandboxBackend !== blueprint.backend)
    throw new CatalogError('PREVIEW_STALE', 'blueprint bytes changed since preview')
}
function storedRecord(teamId: string, prepared: Prepared): Data {
  return { record: RECORD_KIND, recordVersion: 1, teamId, blueprintVersion: prepared.blueprint.version,
    contentHash: prepared.blueprint.contentHash, bytesHash: prepared.bytesHash, bytesBase64: prepared.bytesBase64 }
}
function snapshot(teamId: string, prepared: Prepared): BlueprintSnapshot {
  return Object.freeze({ teamId, bytesHash: prepared.bytesHash, contentHash: prepared.blueprint.contentHash, blueprint: prepared.blueprint })
}
function restoreValue(teamId: string, value: unknown): BlueprintSnapshot {
  const record = fields(value, 'stored blueprint', 'CORRUPT_SNAPSHOT')
  const keys = Object.keys(record).sort()
  if (keys.length !== RECORD_KEYS.length || keys.some((key, index) => key !== RECORD_KEYS[index]))
    return corrupt('stored blueprint has an unexpected shape')
  if (record['record'] !== RECORD_KIND || record['recordVersion'] !== 1 || record['teamId'] !== teamId)
    return corrupt('stored blueprint identity does not match')
  const encoded = record['bytesBase64']
  if (typeof encoded !== 'string' || encoded.length === 0) return corrupt('stored blueprint bytes are missing')
  const bytes = Buffer.from(encoded, 'base64')
  if (bytes.toString('base64') !== encoded) return corrupt('stored blueprint bytes are not canonical base64')
  if (bytesHash(bytes) !== record['bytesHash']) return corrupt('stored blueprint byte hash mismatch')
  let decoded: string
  try { decoded = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { return corrupt('stored blueprint bytes are not valid UTF-8') }
  let blueprint: Blueprint
  try { blueprint = decodeBlueprint(decoded) }
  catch (error) { return corrupt(`stored blueprint failed to decode: ${error instanceof Error ? error.message : 'unknown error'}`) }
  if (record['blueprintVersion'] !== blueprint.version || record['contentHash'] !== blueprint.contentHash)
    return corrupt('stored blueprint metadata does not match its bytes')
  return snapshot(teamId, { bytesBase64: encoded, bytesHash: bytesHash(bytes), blueprint })
}

export function previewBlueprint(source: BlueprintSource): BlueprintPreview {
  return buildPreview(prepare(source))
}

export function createBlueprintCatalog(repository: Repository): BlueprintCatalog {
  return Object.freeze({
    preview: previewBlueprint,
    create(teamId, source, preview) {
      const subject = subjectFor(teamId), prepared = prepare(source)
      assertPreview(preview, prepared)
      return repository.transaction((tx) => {
        if (tx.get(subject) !== null) throw new CatalogError('BLUEPRINT_EXISTS', `blueprint snapshot already exists for team '${teamId}'`)
        tx.create(subject, storedRecord(teamId, prepared))
        return snapshot(teamId, prepared)
      })
    },
    restore(teamId) {
      const subject = subjectFor(teamId)
      return repository.transaction((tx) => {
        const row = tx.get(subject)
        if (row === null) throw new CatalogError('BLUEPRINT_NOT_FOUND', `blueprint snapshot not found for team '${teamId}'`)
        return restoreValue(teamId, row.value)
      })
    },
  })
}
