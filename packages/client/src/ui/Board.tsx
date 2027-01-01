import * as React from 'react'
import { MemberActions } from './MemberActions.tsx'
import { Intervention, reviewStyles, decisionLabel } from './TeamInterventions.tsx'
import { TeamView, type View } from './TeamView.tsx'
import { TeamEvents } from './TeamEvents.tsx'
import { SkillsPanel } from './SkillsPanel.tsx'
import { WorkPulse } from './WorkPulse.tsx'
import { Invite } from './Invite.tsx'
import { MemberList, people } from './MemberList.tsx'
import { type Team, toolNames, rpc, reason } from './gateway.ts'

export function Board({
  team,
  sessionId,
  refresh,
  visit,
  online,
  syncing,
}: {
  team: Team
  sessionId: string
  refresh(): void
  visit(member?: string): Promise<void>
  online: boolean
  syncing: boolean
}) {
  const [mode, select] = React.useState<'invite' | 'info' | null>(null)
  const [busy, pending] = React.useState(false)
  const [error, fail] = React.useState('')
  const [selected, inspect] = React.useState<string>()
  const roster = people(team, online)
  const person = roster.find(m => m.id === selected)
  const names = new Map(roster.map(m => [m.id, m.name]))
  const { reviews } = team
  const active = roster.filter(m => m.active)
  const archived = roster.filter(m => m.archived)
  const leader = sessionId === team.leaderSessionId
  const dismiss = () => {
    select(null)
    fail('')
  }
  const focus = (id: string) => {
    inspect(id)
    select(null)
  }
  const add = async (template: string) => {
    pending(true)
    fail('')
    try {
      await rpc('hire', { team: team.team, workspace: team.workspace, revision: team.revision, template })
      dismiss()
    } catch (e) {
      fail(reason(e))
    } finally {
      pending(false)
      refresh()
    }
  }
  const storageKey = 'dsh-agent-team.view.' + team.leaderSessionId + '.' + sessionId
  const eventList = { events: team.events, names, focus, storageKey: storageKey + '.events' }
  function panel(kind: View) {
    if (kind === 'active' || kind === 'members')
      return <MemberList members={roster} activeOnly={kind === 'active'} focus={focus} />
    return <ReviewList kind={kind} team={team} names={names} refresh={refresh} online={online} />
  }
  return (
    <>
      <TeamView
        storageKey={storageKey}
        active
        team={{
          title: team.name,
          id: team.team,
          workspace: team.workspace,
          goal: team.description,
          generation: team.generation,
          preset: leader ? 'Leader 会话' : '成员会话',
          mode: team.mode,
          managed: team.managed,
          blueprint: team.blueprint,
          revision: team.blueprintRevision,
        }}
        counts={{
          members: roster.length - archived.length,
          active: active.length,
          pending: reviews.pendingCount,
          resolved: reviews.resolvedCount,
          archived: archived.length,
        }}
        singleDecision={reviews.resolved.length === 1 ? decisionLabel(reviews.resolved[0]!) : undefined}
        online={online}
        syncing={syncing}
        syncText={syncing ? '正在更新' : online ? '已同步' : '已离线'}
        boundaries={() => select(mode === 'info' ? null : 'info')}
        refresh={refresh}
        panel={panel}
        backToLeader={leader ? undefined : () => void visit()}
        detail={
          person && (
            <MemberDetail
              key={person.id}
              member={person}
              lifecycle={
                leader && team.memberLifecycle && person.status !== 'DISPOSED' ? (
                  <MemberActions
                    key={person.status}
                    team={team}
                    member={person}
                    online={online}
                    refresh={refresh}
                  />
                ) : null
              }
              close={() => inspect(undefined)}
              enter={online && !person.archived ? () => void visit(person.id) : undefined}
            />
          )
        }
        addMember={leader && team.remaining > 0 ? () => select('invite') : undefined}
        overview={(show, expanded) => (
          <>
            {mode === 'info' && <TeamBoundaries team={team} close={dismiss} />}
            {leader && <SkillsPanel team={team} online={online} refresh={refresh} />}
            <WorkPulse
              samples={team.samples}
              members={active}
              idle={roster.filter(m => !m.archived)}
              hideList={expanded === 'members' || expanded === 'active'}
              total={active.length}
              waiting={reviews.complete ? active.filter(m => m.waiting).length : null}
              focus={focus}
              showCrew={show}
              boundaries={() => select('info')}
            />
            {expanded !== 'pending' && reviews.pending.length > 0 && panel('pending')}
          </>
        )}
        events={<TeamEvents {...eventList} />}
      />
      {mode === 'invite' && (
        <Invite
          roles={team.roles.map(r => ({
            id: r.id,
            title: r.title,
            description:
              r.remaining > 0 ? '当前可添加 ' + r.remaining + ' 名' + r.title : '该角色的名额已用完',
            model: r.provider + '/' + r.model,
            permissions: toolNames(r.tools),
            disabledReason: !r.tools ? '角色工具不可用' : r.remaining === 0 ? '名额已满' : undefined,
          }))}
          busy={busy}
          remaining={team.remaining}
          error={error}
          cancel={dismiss}
          add={add}
        />
      )}
    </>
  )
}

function ReviewList({
  kind,
  team,
  names,
  refresh,
  online,
}: {
  kind: 'pending' | 'resolved'
  team: Team
  names: ReadonlyMap<string, string>
  refresh(): void
  online: boolean
}) {
  const { reviews } = team
  const rows = kind === 'pending' ? reviews.pending : reviews.resolved
  return (
    <div
      className="review-rows dsh-team-reviews"
      role="region"
      aria-label={kind === 'pending' ? '待我审批' : '已裁决'}
    >
      <style>{reviewStyles}</style>
      {!reviews.complete && <p role="status">部分会话尚未恢复，审批记录可能不完整。</p>}
      {reviews.complete && !rows.length && (
        <p>{kind === 'pending' ? '暂无待处理的审批。' : '暂无已处理的审批。'}</p>
      )}
      {rows.map(row => (
        <Intervention
          key={row.id + '/' + row.revision}
          row={row}
          target={team}
          refresh={refresh}
          online={online}
          name={names.get(row.requester) ?? '团队成员'}
        />
      ))}
    </div>
  )
}

function TeamBoundaries({ team, close }: { team: Team; close(): void }) {
  return (
    <section className="inline-panel">
      <h2>团队边界</h2>
      <p style={{ overflowWrap: 'anywhere' }}>
        {team.backend} · {team.workspace}
      </p>
      {team.roles.map(role => (
        <p key={role.id}>
          {role.title} · {toolNames(role.tools).join('、')}
        </p>
      ))}
      <button type="button" onClick={close} className="mini-btn">
        收起边界
      </button>
    </section>
  )
}

function MemberDetail({
  member,
  close,
  enter,
  lifecycle,
}: {
  lifecycle: React.ReactNode
  member: ReturnType<typeof people>[number]
  close(): void
  enter?: () => void
}) {
  const region = React.useRef<HTMLElement>(null)
  React.useLayoutEffect(() => {
    const trigger = document.activeElement
    region.current?.focus({ preventScroll: true })
    region.current?.scrollIntoView({ block: 'nearest' })
    return () => {
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true })
    }
  }, [])
  return (
    <section
      aria-label="成员详情"
      className="inline-panel member-detail"
      ref={region}
      tabIndex={-1}
      onKeyDown={e => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.stopPropagation()
          close()
        }
      }}
    >
      <div className="panel-head">
        <h2 className="panel-title">{member.name}</h2>
        <button type="button" className="mini-btn" onClick={close}>
          收起详情
        </button>
      </div>
      <div className="panel-tools">
        <span>
          {member.role} · {member.state}
        </span>
        {member.action && <span>{member.action}</span>}
        {lifecycle}
        {enter && (
          <button type="button" className="btn btn-primary btn-sm" onClick={enter}>
            进入成员会话
          </button>
        )}
      </div>
      <p className="section-note">工作区的文件变化也可能来自其他进程。请对照成员会话中的工具记录确认来源。</p>
    </section>
  )
}
