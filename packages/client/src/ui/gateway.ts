export type Folder = { path: string; selected: boolean }
export type Target = { team: string; workspace: string }
export type ToolInfo = {
  name: string
  executor: string
  access: 'allow' | 'ask' | 'deny' | null
  read: { root: string; except: string[] }[]
  write: { root: string; except: string[] }[]
}
export type Role = { id: string; title: string; provider: string; model: string; tools: ToolInfo[] | null }
export type Preview = {
  digest: string
  roles: (Role & { role: string })[]
  title: string
  description: string
  backend: string
}
export type Detail = {
  id: string
  member: string
  revision: number
  digest: string
  command: string
  cwd: string
  read: string[]
  write: string[]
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
export type Team = Target & {
  memberLifecycle?: boolean
  events: EventItem[]
  sampledAt: number
  samples: { at: number; active: number; waiting: number }[]
  reviews: {
    complete: boolean
    pendingCount: number | null
    resolvedCount: number | null
    pending: Review[]
    resolved: Review[]
  }
  roles: (Role & { remaining: number })[]
  members: { id: string; template: string; status: string; generation: number; waiting: boolean }[]
  name: string
  leaderSessionId: string
  description: string
  blueprintRevision: string
  generation: number
  revision: number
  blueprint: string
  backend: string
  remaining: number
}
type Opened = { sessionId: string; team: string }
type Created = { member: string }
type Page = {
  items: { team: string; name: string; leaderSessionId: string }[]
  total: number
  nextAfter: number | null
}
type Requests = {
  workspaces: [{ sessionId?: string }, Folder[]]
  list: [{ workspace: string; after?: number }, Page]
  preview: [{ workspace: string; source: string }, Preview]
  identify: [{ sessionId: string }, Target | null]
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
  create: [{ workspace: string; source: string; digest: string; name: string }, Opened]
}
const errors: Record<string, string> = {
  TEAM_MEMBERS_CHANGED: '团队成员或可用名额已变化，请刷新后重试。',
  TEAM_OWNER_REQUIRED: '请用有权管理团队的设备重新连接。',
  TEAM_POLICY_UNAVAILABLE: '蓝图需要当前环境无法提供的工具或权限，请核对配置。',
  TEAM_WORKSPACE_UNAVAILABLE: '找不到这个工作区，请重新选择。',
  TEAM_MODEL_REQUIRED: '请先在 DSH 里选择一个默认模型。',
  TEAM_MODEL_PROVIDER_UNAVAILABLE: '请先在 DSH 中配置蓝图要求的模型服务。',
}
export const reason = (e: unknown) =>
  (e instanceof Error && errors[e.message]) || '暂时无法完成操作，请刷新后重试。'
export async function rpc<K extends keyof Requests>(
  action: K,
  data: Requests[K][0],
  signal?: AbortSignal,
): Promise<Requests[K][1]> {
  const res = await fetch('/dsh-agent-team/v040', {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, data }),
  })
  if (res.status === 401 || res.status === 403) throw new Error('TEAM_OWNER_REQUIRED')
  const reply = await res.json()
  if (!res.ok || !Object.hasOwn(reply, 'value')) throw new Error(reply.error)
  return reply.value
}

export function toolNames(tools: Role['tools']): string[] {
  if (!tools) return ['工具暂不可用']
  return tools.map((t) => {
    if (t.executor === 'web') return t.name + (t.access === 'allow' ? ' 已开启' : ' 未开启')
    if (t.executor === 'fs' && t.name === 'read') return t.read.length ? '读取文件' : '读取受限'
    return t.name
  })
}
export type Navigate = (id: string, title?: string) => Promise<void>
