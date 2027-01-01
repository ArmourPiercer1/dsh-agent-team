import { inspectPermissions } from './permission-changes.ts'
import { reviewerInbox } from './reviewer-inbox.ts'
import { memberLife, type MemberLife } from './member-lifecycle.ts'
import type { SessionGeneration } from './session-access.ts'
import { randomUUID } from 'node:crypto'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { Link } from '@dsh-agent-team/storage'
import type { Agent } from '@dsh-agent-team/dsh-adapter'
import { createWorkService } from '@dsh-agent-team/runtime/application/work'
import { prepareSession, templateOf, type ActiveSession, type Definitions, type ManagedDefinitions } from './active-session.ts'
import { readSkillStatus, setSkillLibrary, removeSkillLibrary, changeMemberSkill, initialMemberSkillEntries, skillTemplatePolicies, SkillError, type SkillActor } from '@dsh-agent-team/runtime/application/skills'
import { decodeBlueprint } from '@dsh-agent-team/domain'
import { verifySkillLibrary, verifySkillLibraries } from './skill-binding.ts'
import { createAgent, resumeAgent, type ManagedAgent, type ManagedHost } from './agents.ts'
import type { ManagedSessionHost } from './session-guard.ts'
import { nextManagedGeneration } from './managed-record.ts'
import { isRecord, type TeamRuntime } from './config.ts'
import { createTeamDirectory } from './directory.ts'
import { permissionSubject } from './membership.ts'
import { createSignals, type Signals } from './signals.ts'
import { choiceOf, planTeam } from './team-plan.ts'
import { closedBinding, teamBinding } from './team-policy.ts'
import { preflightExternalToolSources, resolveExternalTools } from './declared-tools.ts'
import { teamDashboard } from './team-dashboard.ts'
import { contextWindowFailure } from './agent-errors.ts'
import { rememberEvent } from './team-events.ts'
import type { PulseSample } from './pulse.ts'
import { shellAccess } from './shell-approval.ts'
import { sessionPool } from './session-pool.ts'
import { prepareTeam } from './team-preview.ts'
import {
  availableSeats,
  readTeam,
  recordTeam,
  memberLink,
  recordMember,
  type TeamRecord,
} from './team-record.ts'

type Confirmation = () => boolean
type CreateRequest = Readonly<{ name: string; workspace: string; source: string; digest: string; managed?: boolean }>
type Target = Readonly<{ team: string; workspace: string }>
type Data = Readonly<{ signals: Signals; instanceId: string }>
const skillPath = (path: string): string => path.startsWith('~/') ? join(homedir(), path.slice(2)) : path

export function createTeamSpace(
  host: ManagedHost,
  runtime: TeamRuntime,
  definitions: Definitions,
  managedHost?: ManagedSessionHost,
  managedDefinitions?: ManagedDefinitions,
) {
  let data: Data | undefined,
    closed = false
  const pool = sessionPool()
  const { sessions } = pool
  const epochs = new Map<string, number>()
  const lifecycle = {
    sessions,
    async retire(id: string) {
      // A queued open and a pending activation must not outlive an archive.
      epochs.set(id, (epochs.get(id) ?? 0) + 1)
      const pending = opening.get(id)
      await pool.retire(id)
      if (pending) await pending.task.catch(() => undefined)
    },
  }
  const samples = new Map<string, readonly PulseSample[]>()
  const opening = new Map<string, { callers: Set<Confirmation>; task: Promise<ActiveSession> }>()
  const inFlight = new Set<Promise<unknown>>()
  const observedAgents = new WeakSet<Agent>()

  function check(current: Confirmation): void {
    if (closed || !current()) throw new Error('Team operation cancelled')
  }
  async function settle(access: ActiveSession['access'], current: Confirmation): Promise<void> {
    while (access.applying()) {
      await access.settled()
      check(current)
    }
  }
  function observeAgent(agent: Agent): void {
    if (observedAgents.has(agent)) return
    observedAgents.add(agent)
    let stop: unknown
    try {
      stop = agent.ctx.on('agent/error', (payload: unknown) => {
        if (!isRecord(payload) || payload.agent !== agent || !Object.hasOwn(payload, 'error')) return
        void track(() => agentError(agent, payload.error)).catch(() => undefined)
      })
    } catch {
      return
    }
    if (typeof stop === 'function') {
      agent.ctx.effect(() => () => { Reflect.apply(stop, undefined, []) })
    }
  }
  function track<T>(task: () => Promise<T>): Promise<T> {
    if (closed) return Promise.reject(new Error('Team is stopped'))
    const result = Promise.resolve().then(task)
    inFlight.add(result)
    const clear = () => {
      inFlight.delete(result)
    }
    void result.then(clear, clear)
    return result
  }
  async function workspace(path: string, create: boolean, current: Confirmation): Promise<Data | undefined> {
    check(current)
    const store = await runtime.workspaceStore(path, create)
    check(current)
    if (!store) return undefined
    if (!data)
      data = {
        instanceId: store.instanceId,
        signals: createSignals(store.repository, Date.now, rememberEvent),
      }
    if (data.instanceId !== store.instanceId) throw new Error('Team data domain changed')
    return data
  }
  async function locate(target: Target, current: Confirmation) {
    const state = await workspace(target.workspace, false, current)
    if (!state) throw new Error('Team not found')
    const { signals, instanceId } = state
    const record = readTeam(signals.repository, target.workspace, target.team, instanceId)
    return { record, signals }
  }

  async function newBinding(id: string, current: Confirmation) {
    const registry = host.workspaceRegistry?.list() ?? []
    const paths: string[] = []
    for (const entry of registry) {
      if (typeof entry.path === 'string' && !paths.includes(entry.path)) paths.push(entry.path)
    }
    let state: Data | undefined
    let opened: string | undefined
    for (const path of paths) {
      check(current)
      const found = await workspace(path, false, current)
      if (found) {
        state = found
        opened = path
        break
      }
    }
    if (!state || opened === undefined) return undefined
    const { repository } = state.signals
    const { instanceId } = state
    const binding = repository.transaction(tx => tx.binding(id))
    if (!binding || binding.instanceId !== instanceId) return undefined
    const entry = createTeamDirectory(repository).list({
      canView: e => e.team === binding.team && e.instanceId === instanceId,
      limit: 1000,
    }).items[0]
    const attached = registry.find(item => Array.isArray(item.sessionIds) && item.sessionIds.includes(id))?.path
    return {
      team: binding.team,
      workspace: entry?.workspace ?? attached ?? opened,
    }
  }

  async function activate(
    signals: Signals,
    previous: TeamRecord,
    link: Link,
    managed: ManagedAgent,
    current: Confirmation,
  ): Promise<ActiveSession> {
    check(current)
    const { sessionId: id, team, instanceId } = link
    if (runtime.legacy.has(id)) throw new Error('TEAM_LEGACY_CONFLICT')
    const epoch = epochs.get(id)
    const present = () => !closed && epochs.get(id) === epoch && host.agents.get(id) === managed.agent
    const restored = runtime.restore(id, instanceId)
    const record = readTeam(signals.repository, previous.entry.workspace, team, instanceId)
    if (
      record.plan.digest !== previous.plan.digest ||
      restored.binding?.member !== link.member ||
      memberLink(signals.repository, record, link.member).sessionId !== id
    )
      throw new Error('Team identity changed')
    if (link.role === 'member' && record.mode !== 'managed') {
      const externalTools = resolveExternalTools(host, record.blueprint, record.plan.externalTools)
      await preflightExternalToolSources(host, record.blueprint, externalTools)
      check(current)
    }
    observeAgent(managed.agent)
    const session = prepareSession(
      host, runtime, signals, record, link, managed, definitions, present, managedHost, managedDefinitions,
    )
    pool.retain(id, session.stop)
    if (!session.channel.team()) throw new Error('Team is not current')
    const result = await session.access.recover()
    if (result.status !== 'applied' || !session.access.ready())
      throw new Error('Team session permissions unavailable' + (
        'reason' in result && typeof result.reason === 'string' && result.reason.trim()
          ? `: ${result.reason}`
          : ''
      ))
    if (!present() || !current()) throw new Error('Team activation cancelled')
    pool.publish(session)
    return session
  }
  async function reopen(signals: Signals, record: TeamRecord, link: Link, current: Confirmation) {
    if (runtime.legacy.has(link.sessionId)) throw new Error('TEAM_LEGACY_CONFLICT')
    const { sessionId: id, team } = link
    const template = templateOf(record, link)
    const active = sessions.get(id)
    if (active?.access.ready()) return active
    // A published session that still owns the host agent is not stale. It may
    // be in the middle of a permission replacement; destroying it here would
    // cancel that work. Wait for the replacement and otherwise leave it intact.
    if (active && active.signals === signals && host.agents.get(id) === active.agent) {
      check(current)
      await settle(active.access, current)
      if (active.access.ready()) return active
      throw new Error('Team session not ready')
    }
    await pool.retire(id)
    check(current)
    const plan = await planTeam(host, record.blueprint.source, record.plan)
    check(current)
    const registration = record.mode === 'managed' ? managedHost?.registration : runtime.registration
    if (registration === undefined) throw new Error('managed Team session is unavailable')
    if (record.mode === 'managed') {
      await managedHost!.ready()
      check(current)
      managedHost!.prepare({
        sessionId: id,
        instanceId: link.instanceId,
        team: link.team,
        member: link.member,
        role: link.role,
        generation: nextManagedGeneration(signals.repository, id),
      })
    }
    let managed: ManagedAgent
    try {
      managed = await resumeAgent(host, registration, () => undefined, {
        retain: dispose => pool.retain(id, dispose),
        sessionId: id,
        agentOptions: choiceOf(plan, template),
        binding: a => closedBinding(a, team),
      })
    } catch (error) {
      if (record.mode === 'managed') managedHost?.cancel(id)
      throw error
    }
    pool.retain(id, managed.dispose)
    try {
      return await activate(signals, record, link, managed, current)
    } catch (error) {
      await pool.retire(id)
      throw error
    }
  }
  async function obtain(signals: Signals, record: TeamRecord, link: Link, current: Confirmation) {
    check(current)
    if (runtime.legacy.has(link.sessionId)) throw new Error('TEAM_LEGACY_CONFLICT')
    const key = link.sessionId
    let pending = opening.get(key)
    if (!pending) {
      const epoch = epochs.get(key)
      // Coalesce the host activation, never its caller's authority. An owner
      // may leave during a reconnect while another is still opening the tab.
      const callers = new Set([current])
      const live = () => epochs.get(key) === epoch && [...callers].some(connected => connected())
      const task = reopen(signals, record, link, live)
      pending = { callers, task }
      opening.set(key, pending)
      const clear = () => {
        opening.delete(key)
      }
      void task.then(clear, clear)
    } else pending.callers.add(current)
    const session = await pending.task
    check(current)
    if (sessions.get(key) === session) await settle(session.access, current)
    if (sessions.get(key) !== session || !session.access.ready()) throw new Error('Team session retired')
    return session
  }

  async function create(input: CreateRequest, current: Confirmation) {
    const { name, workspace: path, source, digest } = input
    check(current)
    if (!name.trim() || name.length > 255) throw new Error('invalid Team name')
    const { plan, summary } = await prepareTeam(host, runtime, path, source)
    const decoded = decodeBlueprint(source)
    if (decoded.version >= 8) {
      const libraries = decoded.data.skillLibraries
      if (Array.isArray(libraries)) {
        await verifySkillLibraries(libraries as { id: string; path: string; skills: readonly { name: string; hash: string }[] }[], skillPath)
      }
    }
    const leader = plan.preview.templates.find(t => t.role === 'leader')
    if (!leader || summary.digest !== digest) throw new Error('Team preview changed')
    const state = await workspace(path, true, current)
    if (!state) throw new Error('Team storage unavailable')
    const { signals, instanceId } = state
    const team = randomUUID(),
      leaderSessionId = randomUUID()
    const managedTeam = input.managed === true
    if (managedTeam) {
      if (managedHost === undefined || managedHost.enabled !== true) {
        throw new Error('managed Team creation is disabled')
      }
      await managedHost.ready()
      check(current)
      managedHost.prepare({
        sessionId: leaderSessionId,
        instanceId,
        team,
        member: leader.templateId,
        role: 'leader',
        generation: nextManagedGeneration(signals.repository, leaderSessionId),
      })
    }
    const registration = managedTeam ? managedHost!.registration : runtime.registration
    let managed: ManagedAgent
    try {
      managed = await createAgent(host, registration, () => undefined, {
        retain: dispose => pool.retain(leaderSessionId, dispose),
        sessionId: leaderSessionId,
        cwd: path,
        agentOptions: choiceOf(plan, leader.templateId),
        binding: a => closedBinding(a, team),
      })
    } catch (error) {
      if (managedTeam) managedHost?.cancel(leaderSessionId)
      throw error
    }
    pool.retain(leaderSessionId, managed.dispose)
    try {
      check(current)
      runtime.startTask(leaderSessionId, 'new-team')
      const entry = { team, leaderSessionId, name: name.trim(), workspace: path, instanceId }
      recordTeam(signals.repository, entry, source, plan, {
        current: () => !closed && current() && host.agents.get(leaderSessionId) === managed.agent,
        wasJustCreated: id => id === leaderSessionId,
      }, managedTeam ? 'managed' : 'native')
      runtime.skillBinding?.notify()
      const record = readTeam(signals.repository, path, team, instanceId)
      return await activate(signals, record, record.leader, managed, current)
    } catch (error) {
      await pool.retire(leaderSessionId)
      throw error
    }
  }

  async function hire(leader: ActiveSession, template: string, current: Confirmation, revision?: number) {
    const { entry } = leader.record
    const stable = () =>
      sessions.get(entry.leaderSessionId) === leader &&
      host.agents.get(entry.leaderSessionId) === leader.agent
    const present = () => !closed && current() && stable()
    const valid = () => present() && leader.access.ready()
    check(valid)
    const { record, signals } = await locate(entry, valid)
    if ((revision !== undefined && record.state.revision !== revision) || !availableSeats(record, template)) {
      throw new Error('TEAM_MEMBERS_CHANGED')
    }
    const plan = await planTeam(host, record.blueprint.source, record.plan)
    check(valid)
    if (record.blueprint.version >= 8) {
      await verifySkillLibraries(initialMemberSkillEntries(record.blueprint, template, skillPath)
        .map(requirement => ({ id: requirement.library, path: requirement.path, skills: [{ name: requirement.name, hash: requirement.hash }] })), skillPath)
      check(valid)
    }
    const sessionId = randomUUID()
    const managedMode = record.mode === 'managed'
    const memberId = managedMode ? randomUUID() : undefined
    if (managedMode) {
      if (managedHost === undefined) throw new Error('managed Team session is unavailable')
      await managedHost.ready()
      check(valid)
      managedHost.prepare({
        sessionId,
        instanceId: entry.instanceId,
        team: entry.team,
        member: memberId!,
        role: 'member',
        generation: nextManagedGeneration(signals.repository, sessionId),
      })
    }
    const registration = managedMode ? managedHost!.registration : runtime.registration
    let managed: ManagedAgent
    try {
      managed = await createAgent(host, registration, () => undefined, {
        retain: dispose => pool.retain(sessionId, dispose),
        sessionId,
        cwd: entry.workspace,
        agentOptions: choiceOf(plan, template),
        binding: a => closedBinding(a, entry.team),
      })
    } catch (error) {
      if (managedMode) managedHost?.cancel(sessionId)
      throw error
    }
    pool.retain(sessionId, managed.dispose)
    try {
      check(valid)
      runtime.startTask(sessionId, 'new-team')
      const link = recordMember(signals.repository, record, sessionId, template, {
        // recordMember holds a storage transaction. Its confirmation must not
        // re-enter permissions.admit(), which opens another transaction; the
        // transaction's own admit(tx) and membership permission row still gate
        // the write. Only verify the host/session identity captured before it.
        current: () => !closed && stable() && host.agents.get(sessionId) === managed.agent,
        admit: tx => leader.access.permissions.admitIn(tx) !== null,
        wasJustCreated: id => id === sessionId,
      }, memberId)
      runtime.skillBinding?.notify()
      return await activate(signals, record, link, managed, valid)
    } catch (error) {
      await pool.retire(sessionId)
      throw error
    }
  }
  async function requestAccess(target: Target, member: string, current: Confirmation) {
    const { signals, record } = await locate(target, current)
    const link = memberLink(signals.repository, record, member)
    const active = sessions.get(link.sessionId)
    const generation = active?.access.generation()
    if (!active || active.signals !== signals || !generation || !runtime.installation) return null
    return shellAccess(active, generation, runtime.installation)
  }

  // Resolve an existing member session without creating, resuming or retiring
  // anything. A permission replacement that is still running is allowed to
  // finish first; a replacement that ended without a ready session stays
  // untouched and is reported as unavailable.
  async function recipient(target: Target, member: string, current: Confirmation) {
    const { signals, record } = await locate(target, current)
    const link = memberLink(signals.repository, record, member)
    templateOf(record, link)
    check(current)
    const active = sessions.get(link.sessionId)
    if (!active || active.signals !== signals) return null
    if (active.access.ready()) return active
    await settle(active.access, current)
    if (active.access.ready()) return active
    return null
  }

  // Read the durable permission snapshot without opening or resuming the
  // target session. Pending or archived records are not published as live.
  async function permissionFacts(target: Target, member: string, current: Confirmation) {
    const { signals, record } = await locate(target, current)
    const link = memberLink(signals.repository, record, member)
    if (link.role !== 'member') throw new Error('Expected a Team member')
    const subject = permissionSubject(link.team, member)
    const { row, lease } = signals.repository.transaction(tx => ({
      row: tx.get(subject),
      lease: tx.get('activation:' + subject),
    }))
    if (
      !row ||
      row.pending !== null ||
      row.appliedRevision !== row.revision ||
      row.value.open !== true
    ) throw new Error('Member permissions unavailable')
    check(current)
    const template = templateOf(record, link)
    const generation =
      lease && Number.isSafeInteger(lease.revision) && lease.revision > 0 ? lease.revision : 0
    const binding = teamBinding({
      link,
      template,
      workspace: record.entry.workspace,
      installation: runtime.installation,
      blueprint: record.blueprint,
      webAvailable: !!host.web,
      externalTools: resolveExternalTools(host, record.blueprint, record.plan.externalTools),
    }, { subject, revision: row.revision, generation, value: row.value })
    return {
      revision: row.revision,
      tools: binding.snapshot.tools.map(tool => tool.capability.key),
    }
  }

  async function skillStatus(target: Target, current: Confirmation) {
    const { signals, record } = await locate(target, current)
    check(current)
    return { ...readSkillStatus(signals.repository, target.team), templates: skillTemplatePolicies(record.blueprint) }
  }
  async function skillLibrarySet(target: Target, library: unknown, expectedRevision: number, current: Confirmation, actor: SkillActor) {
    const { signals, record } = await locate(target, current)
    check(current)
    if (record.blueprint.version >= 8) await verifySkillLibrary(library as { id: string; path: string; skills: readonly { name: string; hash: string }[] }, skillPath)
    check(current)
    const result = setSkillLibrary(signals.repository, target.team, record.blueprint, library as never, expectedRevision, actor, skillPath)
    runtime.skillBinding?.notify()
    return result
  }
  async function skillLibraryRemove(target: Target, library: string, expectedRevision: number, current: Confirmation, actor: SkillActor) {
    const { signals, record } = await locate(target, current)
    check(current)
    const result = removeSkillLibrary(signals.repository, target.team, record.blueprint, library, expectedRevision, actor)
    runtime.skillBinding?.notify()
    return result
  }
  async function memberSkillChange(target: Target, input: { member: string; library: string; name: string; action: 'mount' | 'update' | 'unmount' }, expectedRevision: number, current: Confirmation, actor: SkillActor) {
    const { signals, record } = await locate(target, current)
    check(current)
    const link = memberLink(signals.repository, record, input.member)
    let template: string
    if (link.role === 'leader') {
      template = record.state.leader
    } else {
      const item = record.state.members.find(candidate => candidate.id === link.member)
      if (item === undefined || item.status === 'DISPOSED') {
        throw new SkillError('SKILL_FORBIDDEN', 'member is no longer active')
      }
      if (item.status === 'ARCHIVED' && input.action !== 'unmount') {
        throw new SkillError('SKILL_FORBIDDEN', 'archived members can only be unmounted')
      }
      template = item.template
    }
    if (input.action !== 'unmount') {
      const status = readSkillStatus(signals.repository, target.team)
      const library = status.libraries.find(item => item.id === input.library)
      const entry = library?.skills.find(item => item.name === input.name)
      if (library !== undefined && entry !== undefined) {
        await verifySkillLibrary({ id: library.id, path: library.path, skills: [{ name: entry.name, hash: entry.hash }] }, skillPath)
      }
    }
    const result = changeMemberSkill(signals.repository, target.team, record.blueprint, input.member, template, input, expectedRevision, actor)
    runtime.skillBinding?.notify()
    return result
  }

  function failureCode(error: unknown): string | undefined {
    if (typeof error !== 'object' || error === null) return undefined
    try {
      const code: unknown = Reflect.get(error, 'code')
      return typeof code === 'string' ? code : undefined
    } catch {
      return undefined
    }
  }

  // A provider context rejection ends the member's model turn. When a work is
  // still RUNNING in Team state, close it with a durable error result. An
  // autonomous member may have no assigned work at all, so tell the Leader
  // about that stop as well instead of leaving the member silently unusable.
  async function agentError(agent: Agent, error: unknown) {
    const failure = contextWindowFailure(error)
    if (!failure) return
    const active = [...sessions.values()].find(session => session.agent === agent)
    if (!active || active.channel.binding.role !== 'member') return
    const binding = active.channel.binding
    const leader = active.record.leader
    const work = createWorkService(active.signals.repository, leader, { current: () => !closed })
    let settled: { work: string } | undefined
    let idle = false
    for (let attempt = 0; attempt < 3 && !closed; attempt++) {
      const state = work.get()
      if (!state) return
      const member = state.members.find(item => item.id === binding.member)
      if (!member) return
      if (member.status !== 'RUNNING' || member.active === undefined) {
        idle = true
        break
      }
      try {
        work.evolve({
          kind: 'finish', id: binding.member, work: member.active,
          commandId: 'context-exhausted:' + randomUUID(),
          expectedRevision: state.revision,
          result: {
            failed: true,
            code: failure.code,
            message: failure.message,
            member: binding.member,
            work: member.active,
          },
        })
        settled = { work: member.active }
        break
      } catch (cause) {
        const code = failureCode(cause)
        if (code === 'STALE_REVISION') continue
        if (code === 'WORK_NOT_ACTIVE' || code === 'INVALID_TRANSITION' || code === 'MEMBER_NOT_FOUND' || code === 'FORBIDDEN') return
        throw cause
      }
    }
    if (settled === undefined && !idle) return
    const detail = settled === undefined
      ? 'No assigned work was active.'
      : `Active work ${settled.work} was closed with an error result.`
    try {
      active.channel.messages.submit({
        id: 'context-exhausted:' + randomUUID(),
        recipient: leader.member,
        body: `Member ${binding.member} stopped: model context window exceeded. ${detail} Archive this member and use a replacement before retrying. ` + failure.message,
      })
    } catch {
      // The work result is durable even if the member mailbox has already ended.
    }
  }

  async function stop(): Promise<void> {
    closed = true
    await Promise.allSettled([...inFlight])
    try {
      await pool.stop()
    } finally {
      data?.signals.dispose()
      await managedHost?.dispose()
    }
  }

  return Object.freeze({
    workspaces: (current: Confirmation, session?: string) => {
      check(current)
      return (host.workspaceRegistry?.list() ?? []).map(entry => ({
        path: entry.path,
        selected: !!session && entry.sessionIds.includes(session),
      }))
    },
    identify: (id: string, current: Confirmation) =>
      track(async () => {
        check(current)
        if (runtime.legacy.has(id)) return null
        const roots = host.workspaceRegistry?.list().filter(w => w.sessionIds.includes(id)) ?? []
        const path = roots.length === 1 ? roots[0]?.path : undefined
        if (!path) return null
        const state = await workspace(path, false, current)
        if (!state) return null
        const { repository } = state.signals
        const binding = repository.transaction(tx => tx.binding(id))
        if (!binding || binding.instanceId !== state.instanceId) return null
        const record = readTeam(repository, path, binding.team, state.instanceId)
        if (memberLink(repository, record, binding.member).sessionId !== id) return null
        return {
          team: binding.team,
          workspace: path,
          member: binding.member,
          role: binding.role,
          name: record.entry.name,
          leaderSessionId: record.entry.leaderSessionId,
        }
      }),
    compatibility: (id: string, current: Confirmation) =>
      track(async () => {
        check(current)
        const legacy = runtime.legacy.identity(id)
        const found = await newBinding(id, current)
        check(current)
        if (legacy !== undefined && found !== undefined) {
          return {
            kind: 'conflict' as const,
            reason: '此会话同时存在旧版 Team 记录与新版 Team 绑定，无法确认归属；新版 Team 不会接管该会话。',
          }
        }
        if (legacy !== undefined) {
          return { kind: 'legacy' as const, role: legacy.role, rootSessionId: legacy.rootSessionId }
        }
        if (found !== undefined) return { kind: 'new' as const, team: found.team, workspace: found.workspace }
        return { kind: 'ordinary' as const }
      }),
    archived: (path: string, current: Confirmation) =>
      track(async () => {
        check(current)
        return runtime.legacy.teamsFor(path)
      }),
    preview: (source: string, path: string) =>
      track(async () => {
        const summary = (await prepareTeam(host, runtime, path, source)).summary
        if (managedHost === undefined) return summary
        const reason = managedHost.diagnostics()
        return {
          ...summary,
          managed: {
            enabled: managedHost.enabled === true,
            available: managedHost.available(),
            ...(reason === undefined ? {} : { reason }),
          },
        }
      }),
    create: (request: CreateRequest, current: Confirmation) => track(() => create(request, current)),
    list: (path: string, current: Confirmation, after?: number) =>
      track(async () => {
        const state = await workspace(path, false, current)
        if (!state) return { items: [], total: 0, nextAfter: null }
        return createTeamDirectory(state.signals.repository).list({
          canView: e => e.workspace === path && e.instanceId === state.instanceId,
          ...(after !== undefined ? { after } : {}),
        })
      }),
    dashboard: (target: Target, current: Confirmation) =>
      track(async () => {
        const data = await workspace(target.workspace, false, current)
        if (!data) throw new Error('Team not found')
        check(current)
        const { signals, instanceId } = data
        const snapshot = signals.repository.transaction(tx => {
          const repository = { transaction: <T>(run: (view: typeof tx) => T) => run(tx) }
          const record = readTeam(repository, target.workspace, target.team, instanceId)
          return teamDashboard(
            host,
            runtime,
            record,
            { ...signals, repository },
            sessions,
            samples.get(target.team),
          )
        })
        if (snapshot.samples.length) samples.set(target.team, snapshot.samples)
        if (snapshot.mode !== 'managed' || managedHost === undefined) return snapshot
        return { ...snapshot, managed: managedHost.teamStatus(target.team) }
      }),
    memberLife: (leader: ActiveSession, input: MemberLife, current: Confirmation) =>
      track(() => memberLife(lifecycle, leader, input, { owner: () => !closed && current() }).finally(() => runtime.skillBinding?.notify())),
    memberTool: (leader: ActiveSession, input: MemberLife, generation: SessionGeneration) =>
      track(() => memberLife(lifecycle, leader, input, { generation })),
    live: (channel: ActiveSession['channel']) => {
      const active = sessions.get(channel.binding.sessionId)
      if (closed || !active || active.channel !== channel || !active.access.ready())
        throw new Error('inactive session')
      return active
    },
    inboxFor: (channel: ActiveSession['channel'], generation: SessionGeneration) =>
      reviewerInbox(sessions, channel, generation),
    review: (target: Target, member: string, id: string, current: Confirmation) =>
      track(async () => {
        const review = await requestAccess(target, member, current)
        check(current)
        const found = review?.live() && review.lookup(id)
        if (!found || found.item.status !== 'pending' || found.item.payload.deadline <= Date.now())
          return null
        const { revision, intentDigest } = found.item
        return { id, member, revision, digest: intentDigest, ...found.operation.payload }
      }),
    decide: (
      target: Target,
      member: string,
      id: string,
      revision: number,
      digest: string,
      decision: 'approve' | 'deny',
      current: Confirmation,
    ) =>
      track(async () => {
        const review = await requestAccess(target, member, current)
        check(current)
        if (!review || review.lookup(id)?.item.intentDigest !== digest) return { id, status: 'stale' }
        const result = review.decide(id, revision, decision)
        return { id, status: result?.status ?? 'stale' }
      }),
    permissions: (target: Target, member: string, current: Confirmation) =>
      track(async () => {
        const { record, signals } = await locate(target, current)
        check(current)
        return inspectPermissions(signals, record, sessions, member)
      }),
    permissionFacts: (target: Target, member: string, current: Confirmation) =>
      track(() => permissionFacts(target, member, current)),
    recipient: (target: Target, member: string, current: Confirmation) =>
      track(() => recipient(target, member, current)),
    read: (target: Target, current: Confirmation) => track(() => locate(target, current)),
    open: (target: Target, current: Confirmation, member?: string) =>
      track(async () => {
        const { signals, record } = await locate(target, current)
        const link = member === undefined ? record.leader : memberLink(signals.repository, record, member)
        return obtain(signals, record, link, current)
      }),
    hire: (leader: ActiveSession, template: string, current: Confirmation, revision?: number) =>
      track(() => hire(leader, template, current, revision)),
    skillStatus: (target: Target, current: Confirmation) => track(() => skillStatus(target, current)),
    skillLibrarySet: (target: Target, library: unknown, expectedRevision: number, current: Confirmation, actor: SkillActor) =>
      track(() => skillLibrarySet(target, library, expectedRevision, current, actor)),
    skillLibraryRemove: (target: Target, library: string, expectedRevision: number, current: Confirmation, actor: SkillActor) =>
      track(() => skillLibraryRemove(target, library, expectedRevision, current, actor)),
    memberSkillChange: (target: Target, input: { member: string; library: string; name: string; action: 'mount' | 'update' | 'unmount' }, expectedRevision: number, current: Confirmation, actor: SkillActor) =>
      track(() => memberSkillChange(target, input, expectedRevision, current, actor)),
    stop,
  })
}

export type TeamSpace = ReturnType<typeof createTeamSpace>
