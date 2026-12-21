import * as React from 'react'
import { Icon } from './Icon.tsx'

export type Sample = Readonly<{ at: number; active: number; waiting: number }>
export type Person = Readonly<{
  id: string
  name: string
  role: string
  waiting: boolean
  state: string
  action?: string
}>
export type Pulse = Readonly<{
  samples: readonly Sample[]
  members: readonly Person[]
  total: number | null
  waiting: number | null
}>

const clock = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function Density({ samples }: Pick<Pulse, 'samples'>) {
  const last = samples.at(-1)
  if (!last) return <p className="pulse-foot-note">还没有可显示的工作记录。</p>
  const end = Math.floor(last.at / 60_000)
  const values = new Map(samples.map((s) => [Math.floor(s.at / 60_000), s]))
  const slots = Array.from({ length: 60 }, (_, i) => values.get(end - 59 + i))
  const peak = Math.max(...samples.map((s) => s.active))
  const scale = Math.max(2, Math.ceil(peak / 2) * 2)
  return (
    <>
      <div className="pulse-top">
        <div className="pulse-legend">
          <span className="legend-item">
            <span className="legend-swatch live" />
            在办成员
          </span>
          <span className="legend-item">
            <span className="legend-swatch waiting" />
            其中等待授权
          </span>
        </div>
        <span className="pulse-foot-note">最近 60 分钟</span>
      </div>
      <div
        className="density-chart"
        role="img"
        aria-label={
          '在办成员随时间的变化，峰值 ' + peak + ' 位，最近一次采样 ' + samples.at(-1)?.active + ' 位'
        }
      >
        <div className="density-yaxis" aria-hidden="true">
          {[scale, scale / 2, 0].map((v) => (
            <span key={v} className="density-ylabel">
              {v}
            </span>
          ))}
        </div>
        <div className="density-main">
          <div className="density-plot">
            <span className="density-gridline" />
            <div className="density-bars">
              {slots.map((s, i) =>
                !s ? (
                  <span className="density-col" aria-hidden="true" key={'gap' + i} />
                ) : (
                  <span
                    key={s.at}
                    className="density-col"
                    title={clock.format(s.at) + ' · ' + s.active + ' 位在办，' + s.waiting + ' 位等待授权'}
                  >
                    <span
                      className="density-bar"
                      style={{ height: s.active ? (100 * s.active) / scale + '%' : '2px' }}
                    >
                      {s.waiting > 0 && (
                        <span
                          className="density-wait"
                          style={{ height: (100 * s.waiting) / s.active + '%' }}
                        />
                      )}
                    </span>
                  </span>
                ),
              )}
            </div>
            <span className="density-now" />
          </div>
          <div className="density-axis" aria-hidden="true">
            {[1, 0.75, 0.5, 0.25, 0].map((ratio) => (
              <span key={ratio} className={'density-tick' + (ratio ? '' : ' now')}>
                {ratio ? Math.round(60 * ratio) + 'm' : '最近'}
              </span>
            ))}
          </div>
        </div>
      </div>
    </>
  )
}

type Props = Pulse & {
  idle: readonly Person[]
  hideList: boolean
  focus(id: string): void
  showCrew(): void
  boundaries(): void
}
export function WorkPulse({
  samples,
  members,
  idle,
  hideList,
  total,
  waiting,
  focus,
  showCrew,
  boundaries,
}: Props) {
  const roster = members.slice(0, 24)
  const additional = total === null ? null : total - roster.length
  return (
    <>
      <div className="section-head">
        <h2 className="section-title">工作脉冲</h2>
        <span className="section-note">按时间查看在办人数和等待授权人数</span>
      </div>
      <section className="pulse-card" aria-label="工作脉冲">
        <div className="pulse-wrap">
          <Density samples={samples} />
          <div className="roster-strip">
            <div className="roster-head">
              <span className="roster-title">
                当前在办 <strong>{total ?? '—'}</strong> 位
              </span>
              {waiting !== null && waiting > 0 && <span className="roster-wait">等待授权 {waiting} 位</span>}
              <button type="button" className="mini-btn roster-link" onClick={showCrew}>
                成员列表 <Icon name="arrowRight" size={12} />
              </button>
            </div>
            <div className="roster-dots">
              {roster.map((person) => (
                <button
                  key={person.id}
                  type="button"
                  title={person.name + ' · ' + person.role}
                  className={'roster-chip' + (person.waiting ? ' waiting' : '')}
                  aria-label={'查看 ' + person.name + ' 的详情，' + person.state}
                  onClick={() => focus(person.id)}
                >
                  <span className="avatar">{Array.from(person.name)[0]}</span>
                </button>
              ))}
              {additional !== null && additional > 0 && (
                <button
                  type="button"
                  className="roster-chip roster-overflow"
                  aria-label={'查看其余 ' + additional + ' 位在办成员'}
                  onClick={showCrew}
                >
                  +{additional}
                </button>
              )}
              {total === 0 && <span className="roster-empty">当前没有在办成员。</span>}
            </div>
          </div>
        </div>
        <div className="pulse-foot">
          <span className="pulse-foot-note">仅统计在办成员。空白时段没有采样。</span>
          <button type="button" className="mini-btn" onClick={boundaries}>
            <Icon name="shield" size={13} />
            当前边界
          </button>
        </div>
      </section>
      {!hideList && (
        <>
          <div className="section-head">
            <h2 className="section-title">{total === 0 && idle.length ? '在场成员' : '此刻'}</h2>
            <span className="section-note">点击成员查看详情</span>
          </div>
          <div className="now-list">
            {(total === 0 ? idle : members).slice(0, 5).map((p) => (
              <button
                key={p.id}
                type="button"
                className={'now-row' + (p.waiting ? ' waiting' : '')}
                onClick={() => focus(p.id)}
              >
                <span className="avatar">{Array.from(p.name)[0]}</span>
                <span className="now-main">
                  <span className="now-line-one">
                    <span className="now-name">{p.name}</span>
                    <span className="now-role">{p.role}</span>
                  </span>
                  <span className="now-action">{p.action}</span>
                </span>
                <span className="now-right">
                  <span className={'now-state ' + (p.waiting ? 'blocked' : total ? 'working' : '')}>
                    {p.state}
                  </span>
                </span>
              </button>
            ))}
            {total === 0 && <p className="now-empty">可以在 Leader 会话中分配工作。</p>}
            {total !== null && total > 5 && (
              <div className="now-more">
                <button type="button" className="mini-btn" onClick={showCrew}>
                  查看全部 {total} 位在办成员
                </button>
              </div>
            )}
          </div>
        </>
      )}
    </>
  )
}
