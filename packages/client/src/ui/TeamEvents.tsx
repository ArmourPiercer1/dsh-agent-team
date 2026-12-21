import * as React from 'react'
import type { EventItem } from './gateway.ts'

const labels: Record<string, string> = {
  'team.create': '创建团队',
  create: '添加成员',
  assign: '分配工作',
  finish: '交回结果',
  archive: '归档成员',
  restore: '恢复成员',
  terminate: '停止工作',
  unload: '卸载成员',
  'message.submitted': '消息已排队',
  'message.claimed': '正在投递消息',
  'message.delivered': '消息已送达',
  'message.failed': '消息投递失败',
  'message.unknown': '消息回执未确认',
}
const stamp = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})
const filters = ['全部', '团队与工作', '消息'] as const

export function TeamEvents({
  events,
  names,
  focus,
}: {
  events: readonly EventItem[]
  names: ReadonlyMap<string, string>
  focus(id: string): void
}) {
  const [filter, change] = React.useState<(typeof filters)[number]>('全部')
  const [limit, show] = React.useState(24)
  const rows = events.filter(
    (e) => filter === '全部' || e.kind.startsWith('message.') === (filter === '消息'),
  )
  return (
    <section aria-label="团队事件">
      <div className="event-filter" role="group" aria-label="事件类别">
        {filters.map((f) => (
          <button
            key={f}
            type="button"
            aria-pressed={filter === f}
            className={'filter-pill' + (filter === f ? ' is-on' : '')}
            onClick={() => {
              change(f)
              show(24)
            }}
          >
            {f}
          </button>
        ))}
        <span>{rows.length} 条记录</span>
      </div>
      {!rows.length ? (
        <p className="crew-empty">暂无此类事件。</p>
      ) : (
        <ol className="team-events">
          {rows.slice(0, limit).map((row) => {
            const member = row.member
            return (
              <li key={row.id}>
                <time dateTime={new Date(row.at).toISOString()}>{stamp.format(row.at)}</time>
                <span>{labels[row.kind] ?? '团队更新'}</span>
                {member && names.has(member) && (
                  <button type="button" className="mini-btn" onClick={() => focus(member)}>
                    {names.get(member)}
                  </button>
                )}
              </li>
            )
          })}
        </ol>
      )}
      {limit < rows.length && (
        <button type="button" className="mini-btn" onClick={() => show(limit + 24)}>
          加载更多
        </button>
      )}
      {events.length === 100 && <p className="crew-empty">仅显示最近 100 条事件。</p>}
    </section>
  )
}
