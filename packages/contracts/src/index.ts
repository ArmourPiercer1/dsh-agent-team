// This is the serialized Team protocol. Both ends still validate untrusted input.
export type DiagnosticReport = {
  version: string | null
  status: 'ready' | 'unavailable' | 'missing-evidence'
  checks: readonly { id: string, label: string, code: string, status: 'ready' | 'unavailable' | 'missing-evidence', message: string, advice: string }[]
}

export type Folder = { path: string; selected: boolean }
export type Target = { team: string; workspace: string }
export type ToolInfo = {
  name: string
  executor: string
  access: 'allow' | 'ask' | 'deny' | null
  read: readonly { root: string; except: readonly string[] }[]
  write: readonly { root: string; except: readonly string[] }[]
}
export type Role = { id: string; title: string; provider: string; model: string; tools: ToolInfo[] | null }
export type ManagedStatus = Readonly<{
  enabled: boolean
  available: boolean
  reason?: string
  state: 'waiting' | 'active' | 'released' | 'expired' | 'incompatible' | 'unavailable'
  activeBindings: number
}>
export type Preview = {
  digest: string
  roles: (Role & { role: string })[]
  title: string
  description: string
  backend: string
  managed?: Readonly<{ enabled: boolean; available: boolean; reason?: string }>
}
export type Detail = {
  id: string
  member: string
  revision: number
  digest: string
  command: string
  cwd: string
  read: readonly string[]
  write: readonly string[]
}
export type Review = {
  id: string
  requester: string
  revision: number
  generation: number
  tool: string
  summary: string
  deadline: number
  status: string
  execution: string
}
export type EventItem = { id: string; at: number; kind: string; actor: string | null; member: string | null }
// Omitted when there is no observed in-flight model request. Durations refer
// to this process only. They carry no model output or diagnosis of failure.
export type ModelActivity = { stage: 'waiting' | 'streaming'; quietSeconds: number }
export type Team = Target & {
  memberLifecycle?: boolean
  events: readonly EventItem[]
  sampledAt: number
  samples: readonly { at: number; active: number; waiting: number }[]
  reviews: {
    complete: boolean
    pendingCount: number | null
    resolvedCount: number | null
    pending: readonly Review[]
    resolved: readonly Review[]
  }
  roles: (Role & { remaining: number })[]
  members: { id: string; template: string; status: string; generation: number; waiting: boolean; modelActivity?: ModelActivity }[]
  name: string
  leaderSessionId: string
  description: string
  blueprintRevision: string
  generation: number
  revision: number
  blueprint: string
  backend: string
  remaining: number
  mode?: 'native' | 'managed'
  managed?: ManagedStatus
}
type Opened = { sessionId: string; team: string }
type Created = { member: string }
type Page = {
  items: { team: string; name: string; leaderSessionId: string }[]
  total: number
  nextAfter: number | null
}
export type LegacyTeamSummary = {
  rootSessionId: string
  name: string
  workspace: string
  createdAt: string
  blueprintId: string
  memberCount: number
}
export type SessionCompatibility =
  | { kind: 'ordinary' }
  | { kind: 'legacy'; role: 'leader' | 'member'; rootSessionId: string }
  | { kind: 'conflict'; reason: string }
  | { kind: 'new'; team: string; workspace: string }
type ToolKey = { source: string; owner: string; name: string }
export type Right = 'read' | 'write' | 'execute' | 'web'
export type MemberRights = {
  member: string
  revision: number
  appliedRevision: number
  status: 'active' | 'paused' | 'offline' | 'archived'
  tools: {
    key: ToolKey
    rules: {
      action: Right
      source: 'template' | 'instance'
      regions?: readonly { root: string; except: readonly string[] }[]
      access?: 'ask' | 'allow' | 'deny'
    }[]
  }[]
}
export type PermissionEdit = {
  expectedRevision: number
  key: ToolKey
  action: Right
  value: null | 'deny' | { allow: never[]; default: 'deny' }
}
export type SkillLibraryEntry = Readonly<{ name: string; hash: string }>
export type SkillLibraryInput = Readonly<{ id: string; path: string; skills: readonly SkillLibraryEntry[] }>
export type SkillStatus = Readonly<{
  revision: number
  libraries: readonly Readonly<{
    id: string
    path: string
    digest: string
    skills: readonly Readonly<{ name: string; hash: string; revision: number }>[]
  }>[]
  members: Readonly<Record<string, readonly Readonly<{
    library: string
    name: string
    hash: string
    path: string
    revision: number
    stale: boolean
    effective: boolean
  }>[]>>
  templates?: Readonly<Record<string, Readonly<{
    default: 'disabled' | 'runtime-adjustable'
    entries: readonly Readonly<{
      library: string
      name: string
      availability: 'available' | 'disabled'
      mountOnStart: boolean
    }>[]
  }>>>
}>
export type Requests = {
  permissions: [Target & { member: string }, MemberRights]
  change: [Target & { member: string; change: PermissionEdit }, {
    status: 'applied' | 'paused' | 'refused' | 'busy'
    revision?: number | null
    unknown?: boolean
    accepted?: boolean
  }]
  diagnostics: [Record<string, never>, DiagnosticReport]
  workspaces: [{ sessionId?: string }, Folder[]]
  list: [{ workspace: string; after?: number }, Page]
  preview: [{ workspace: string; source: string }, Preview]
  identify: [{ sessionId: string }, Target | null]
  compatibility: [{ sessionId: string }, SessionCompatibility]
  archived: [{ workspace: string }, readonly LegacyTeamSummary[]]
  show: [Target, Team]
  review: [Target & { member: string; id: string }, Detail | null]
  decide: [
    Target & { member: string; id: string; revision: number; digest: string; decision: 'approve' | 'deny' },
    { id: string; status: string },
  ]
  'member-life': [
    Target & {
      member: string
      requestId: string
      revision: number
      operation: 'archive' | 'restore'
    },
    { member: string; status: string; revision: number },
  ]
  hire: [Target & { template: string; revision: number }, Created]
  open: [Target & { member?: string }, Opened]
  create: [{ workspace: string; source: string; digest: string; name: string; managed?: boolean }, Opened]
  skills: [Target, SkillStatus]
  'skill-library-set': [Target & { revision: number; library: SkillLibraryInput }, { revision: number }]
  'skill-library-remove': [Target & { revision: number; library: string }, { revision: number }]
  'member-skill-change': [
    Target & {
      revision: number
      member: string
      library: string
      name: string
      action: 'mount' | 'update' | 'unmount'
    },
    { revision: number },
  ]
}
