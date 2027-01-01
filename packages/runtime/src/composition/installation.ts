import { inspectTeam } from './server-diagnostics.ts'
import { mayReview } from './review-routing.ts'
import { launchRequirements } from '@dsh-agent-team/policy'
import type { Host } from '@dsh-agent-team/dsh-adapter'
import { teamDefinitions, type HostDefinition, type ManagedMember, type Operations } from '@dsh-agent-team/tools'
import { collaboration } from './collaboration.ts'
import { memberPost } from './turn.ts'
import type { ManagedHost } from './agents.ts'
import { isRecord, type TeamRuntime } from './config.ts'
import type { StageRelease } from './readiness.ts'
import { askShell } from './ask-shell.ts'
import { canUseTeamTool, teamActions } from './team-roles.ts'
import { teamCommands } from './team-commands.ts'
import { registerTeamHttp } from './team-http.ts'
import { whenAvailable } from './host-services.ts'
import { createTeamSpace, type TeamSpace } from './team-space.ts'
import { createManagedSessionHost } from './session-guard.ts'
import type { Collaboration } from './active-session.ts'
import type { SessionGeneration } from './session-access.ts'

export async function productSpace(host: ManagedHost, runtime: TeamRuntime): Promise<TeamSpace> {
  const tools: unknown = await import('@deepseek-ai/dsh-tools')
  if (!isRecord(tools) || typeof tools.defineTool !== 'function') throw new Error('Team tools unavailable')
  const define = tools.defineTool as (definition: HostDefinition) => object
  const post = await memberPost()
  const managedHost = createManagedSessionHost(host, define, { enabled: runtime.managedMode })
  let space!: TeamSpace
  function operationsFor(session: Collaboration, generation: SessionGeneration): Operations {
    const { channel, record } = session
    const { binding: link } = channel
    const { context, snapshot } = generation.binding
    const key = runtime.installation?.bash?.capability.key
    const permits = (name: string) => canUseTeamTool(record.blueprint, link, record.state, name)
    const leader = link.role === 'leader'
    const managesSkills = leader && teamActions(record.blueprint, link, record.state).includes('manage-skills')
    const skillTool = (name: string) => managesSkills && permits(name)
    const skillTarget = { team: record.entry.team, workspace: record.entry.workspace }
    const skillActor = { kind: 'leader' as const, member: link.member }
    const ask = key && !leader && permits('team_shell_ask') &&
      teamActions(record.blueprint, link, record.state).includes('request-control') &&
      launchRequirements(snapshot, { key, context }).ok
    return {
      ...collaboration(space, session, generation, post),
      readResult: generation.readResult,
      ...(mayReview(session) ? {
        listControl: () => space.inboxFor(channel,generation).list(),
        resolveControl: (input) => space.inboxFor(channel,generation).decide(input),
      } : {}),
      status: leader && permits('team_status') ? () => {
        const state = channel.team()
        if (!state) throw new Error('Team unavailable')
        return { revision: state.revision, templates: state.templates,
          members: state.members.map(({ id, template, status }) => ({ id, template, status })) }
      } : undefined,
      wait: (leader || mayReview(session)) && permits('wait_agent') ? request => channel.wait({ ...request, close: generation.signal }) : undefined,
      ask: ask ? (input, signal) => askShell(space.live(channel), runtime.installation, input, signal) : undefined,
      skillStatus: skillTool('team_skill_status')
        ? () => space.skillStatus(skillTarget, generation.allowed)
        : undefined,
      skillLibrarySet: skillTool('team_skill_library_set')
        ? input => space.skillLibrarySet(skillTarget, input.library, input.expectedRevision, generation.allowed, skillActor)
        : undefined,
      skillLibraryRemove: skillTool('team_skill_library_remove')
        ? input => space.skillLibraryRemove(skillTarget, input.library, input.expectedRevision, generation.allowed, skillActor)
        : undefined,
      memberSkillChange: skillTool('team_member_skill_change')
        ? input => space.memberSkillChange(skillTarget, input, input.expectedRevision, generation.allowed, skillActor)
        : undefined,
    }
  }
  const COLLABORATION_OPERATION: Readonly<Record<string, keyof Operations>> = Object.freeze({
    team_status: 'status',
    team_read_result: 'readResult',
    team_inbox: 'inbox',
    team_delegate: 'assign',
    team_collect: 'result',
    team_send_message: 'send',
    team_report_progress: 'report',
    team_finish: 'finish',
  })
  function managedMember(session: Collaboration, generation: SessionGeneration): ManagedMember {
    const operations = operationsFor(session, generation)
    return Object.freeze({
      operations,
      allowed: () => generation.allowed(),
      permits: (name: string) => {
        const key = COLLABORATION_OPERATION[name]
        return key !== undefined && typeof operations[key] === 'function'
      },
    })
  }
  space = createTeamSpace(
    host,
    runtime,
    (session, generation) => teamDefinitions(operationsFor(session, generation), spec => define(spec), generation.allowed),
    managedHost,
    managedMember,
  )
  void managedHost.ready().catch(() => undefined)
  return space
}

export async function installTeam(
  ctx: Host, host: ManagedHost, runtime: TeamRuntime, stage: StageRelease, ready: () => boolean,
): Promise<void> {
  const space = await productSpace(host, runtime)
  stage(space.stop)
  const dispatch = teamCommands(space, () => inspectTeam(host, runtime))
  await whenAvailable(ctx, stage, ['webServer', 'deviceHub'], scope => registerTeamHttp(scope, dispatch, ready))
}
