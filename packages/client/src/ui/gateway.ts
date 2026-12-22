import type { Requests, Role } from '@dsh-agent-team/contracts'
export type { Folder, Target, ToolInfo, Role, Preview, Detail, Review, EventItem, Team, Right, MemberRights, PermissionEdit } from '@dsh-agent-team/contracts'

const errors: Record<string, string> = {
  TEAM_LEGACY_HOME: '检测到旧版团队数据，Team 已暂停。请保留原目录，用独立的空 DSH_HOME 启动新版，或用原版本打开旧团队。',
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
