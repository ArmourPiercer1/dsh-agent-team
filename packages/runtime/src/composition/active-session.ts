import { canUseTeamTool } from './team-roles.ts'
import type { Agent, Host } from '@dsh-agent-team/dsh-adapter'
import type { Link } from '@dsh-agent-team/storage'
import type { ManagedAgent } from './agents.ts'
import { createChannels, type Channel } from './channels.ts'
import type { TeamRuntime } from './config.ts'
import { createPending, type PendingAggregator } from './pending.ts'
import { createSessionAccess, type SessionGeneration } from './session-access.ts'
import type { Signals } from './signals.ts'
import { choiceOf } from './team-plan.ts'
import type { TeamScope } from './team-policy.ts'
import type { TeamRecord } from './team-record.ts'
import { resolveExternalTools } from './declared-tools.ts'
import { createInboxDelivery, type InboxDelivery } from './inbox-delivery.ts'
import { approvalNoticeLive } from './approval-notice.ts'
import type { Post } from './turn.ts'

export type Collaboration = Readonly<{
  agent: Agent
  record: TeamRecord
  channel: Channel
  pending: PendingAggregator
  signals: Signals
  delivery: InboxDelivery
}>

export type Definitions = (session: Collaboration, generation: SessionGeneration) => readonly object[]
export type ActiveSession = Collaboration &
  Readonly<{
    scope: TeamScope
    access: ReturnType<typeof createSessionAccess>
    stop(): Promise<void>
  }>

export function templateOf(record: TeamRecord, link: Link): string {
  if (link.team !== record.entry.team || link.instanceId !== record.entry.instanceId) {
    throw new Error('foreign Team binding')
  }
  if (
    link.role === 'leader' &&
    link.sessionId === record.entry.leaderSessionId &&
    link.member === record.state.leader
  )
    return record.state.leader
  const item = record.state.members.find(m => m.id === link.member)
  if (link.role !== 'member' || !item || item.status === 'ARCHIVED' || item.status === 'DISPOSED') {
    throw new Error('member not available')
  }
  return item.template
}

export function prepareSession(
  host: Host,
  runtime: TeamRuntime,
  signals: Signals,
  record: TeamRecord,
  link: Link,
  managed: ManagedAgent,
  definitions: Definitions,
  current: () => boolean,
  post: Post,
): ActiveSession {
  const { registration, installation } = runtime
  const { agent } = managed
  const template = templateOf(record, link)
  const workspace = record.entry.workspace
  if (agent.session.id !== link.sessionId || agent.session.header.cwd !== workspace || !current()) {
    throw new Error('Team activation does not match this session')
  }
  const pending = createPending()
  const channel = createChannels({
    binding: link,
    repository: signals.repository,
    changes: signals,
    current,
    clock: signals.clock,
    approvals: pending,
    generation: record.state.members.find(m => m.id === link.member)?.generation,
  })
  let access: ReturnType<typeof createSessionAccess> | undefined
  const delivery = createInboxDelivery({
    agent,
    messages: channel.messages,
    signals,
    post,
    ready: () => access !== undefined && access.ready() && current(),
    live: message => approvalNoticeLive(signals.repository, message),
  })
  const collaboration: Collaboration = Object.freeze({ agent, record, channel, pending, signals, delivery })
  const scope = {
    link,
    template,
    workspace,
    installation,
    blueprint: record.blueprint,
    webAvailable: !!host.web,
    externalTools: resolveExternalTools(host, record.blueprint, record.plan.externalTools),
  }
  const currentAccess = createSessionAccess({
    host,
    managed,
    registration,
    repository: signals.repository,
    current,
    scope,
    routes: [choiceOf(record.plan, template)],
    openExternal: runtime.openExternal,
    allowResults: canUseTeamTool(record.blueprint, link, record.state, 'team_read_result'),
    allowQuestions:
      link.role === 'leader' && canUseTeamTool(record.blueprint, link, record.state, 'ask_user_question'),
    onReady: () => delivery.kick(),
    definitions: generation => definitions(collaboration, generation),
  })
  access = currentAccess
  const stop = async () => {
    delivery.stop()
    pending.close()
    channel.dispose()
    await currentAccess.stop()
  }
  return Object.freeze({ ...collaboration, access: currentAccess, scope, stop })
}
