import * as React from 'react'
import { CrewPanel, type Member } from './CrewPanel.tsx'
import type { Team } from './gateway.ts'

const statuses: Record<string, string> = {
  CREATED: '空闲',
  RUNNING: '工作中',
  SETTLED: '已完成',
  ARCHIVED: '已归档',
  DISPOSED: '已停止',
}

function describeReply({ stage, quietSeconds }: NonNullable<Team['members'][number]['modelActivity']>) {
  const waiting = stage === 'waiting'
  const label = waiting ? '正在等待模型回复' : '正在接收模型回复'
  return quietSeconds ? label + (waiting ? ' · 已等待 ' : ' · 距上次更新 ') + quietSeconds + ' 秒' : label
}

export function people(team: Team, online = true) {
  const roles = new Map(team.roles.map(role => [role.id, role]))
  const counts = new Map<string, number>()
  return team.members.map(({ id, template, status, waiting, modelActivity }) => {
    const role = roles.get(template)
    const index = (counts.get(template) ?? 0) + 1
    counts.set(template, index)
    const title = role?.title ?? template
    return {
      id,
      status,
      name: title + ' ' + index,
      role: role?.model ?? template,
      state: waiting ? '等待授权' : modelActivity && online ? '工作中' : (statuses[status] ?? status),
      waiting,
      archived: status === 'ARCHIVED' || status === 'DISPOSED',
      active: status === 'RUNNING' || waiting || !!modelActivity,
      action: modelActivity
        ? online
          ? describeReply(modelActivity)
          : '离线，当前进度未知'
        : !waiting && status === 'CREATED'
          ? '等待分配工作'
          : undefined,
    }
  })
}

export function MemberList({
  members,
  activeOnly,
  focus,
}: {
  members: ReturnType<typeof people>
  activeOnly: boolean
  focus: (id: string) => void
}) {
  const [archived, setArchived] = React.useState(false)
  const [query, setQuery] = React.useState('')
  const [limit, setLimit] = React.useState(20)
  const matches = members.filter(
    m =>
      (activeOnly ? m.active : m.archived === archived) &&
      [m.name, m.state, m.role, m.id].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  )
  const rows: Member[] = matches.slice(0, limit)
  return (
    <CrewPanel
      rows={rows}
      total={matches.length}
      activeOnly={activeOnly}
      archived={archived}
      query={query}
      busy={false}
      more={matches.length > limit}
      focus={focus}
      load={() => setLimit(n => n + 20)}
      change={(text, archive) => {
        setQuery(text)
        setArchived(archive)
        setLimit(20)
      }}
    />
  )
}
