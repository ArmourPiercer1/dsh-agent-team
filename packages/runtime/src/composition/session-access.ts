import { observeReply } from './session-status.ts'
import { watchResults } from './artifacts.ts'
import { createModelRouteGrant, type ModelRoute } from '@dsh-agent-team/dsh-adapter/models'
import type { Binding, Host, Registration } from '@dsh-agent-team/dsh-adapter'
import type { Repository } from '@dsh-agent-team/storage'
import {
  createPermissions,
  type ReplaceInput,
  type RevocationResult,
} from '@dsh-agent-team/runtime/application/permissions'
import type { ManagedAgent } from './agents.ts'
import type { ManagedMember } from '@dsh-agent-team/tools'
import type { ManagedSessionHost } from './session-guard.ts'
import { permissionSubject } from './membership.ts'
import { createPermissionLifetime } from './permission-lifetime.ts'
import type { TeamRuntime } from './config.ts'
import { teamBinding, type TeamScope } from './team-policy.ts'
import { mountControlledExternalTools } from './declared-tools.ts'
import { ensureDirectory } from '@dsh-agent-team/execution'
import { coversPath } from '@dsh-agent-team/policy'

export type SessionGeneration = Readonly<{
  readResult?: NonNullable<ReturnType<typeof watchResults>>['read']
  binding: Binding
  signal: AbortSignal
  allowed(): boolean
  modelActivity?: ReturnType<typeof observeReply>
  denialNotes: Map<string, { note?: string }>
}>

type SessionOptions = Readonly<{
  host: Host
  scope: TeamScope
  managed: ManagedAgent
  registration: Registration
  repository: Repository
  routes: readonly ModelRoute[]
  allowQuestions: boolean
  allowResults?: boolean
  openExternal?: TeamRuntime['openExternal']
  definitions(active: SessionGeneration): readonly object[]
  current(): boolean
  managedHost?: ManagedSessionHost
  managedMember?(active: SessionGeneration): ManagedMember
}>

// The session is published by DSH with a closed model guard and no working
// tools. Only after identity and permissions are durable can we admit a call.
export function createSessionAccess(options: SessionOptions) {
  const { host, registration, managed, repository, scope } = options
  const { agent, guard } = managed,
    { link } = scope
  const managedHost = options.managedHost
  const managedMode = managedHost !== undefined
  const owns = () => (managedMode ? managedHost!.owns(agent) : registration.owns(agent))
  const subject = permissionSubject(link.team, link.member)
  let enabled = false,
    stopped = false,
    routeRevision = 0
  const current = () =>
    !stopped &&
    options.current() &&
    agent.session.id === link.sessionId &&
    agent.session.header.cwd === scope.workspace &&
    host.agents.get(link.sessionId) === agent
  const setRoutes = (routes: readonly ModelRoute[]): void => {
    if (!guard.replace(createModelRouteGrant(agent, ++routeRevision, routes)))
      throw new Error('model grant unavailable')
  }

  let active: SessionGeneration | undefined
  const lifetime = createPermissionLifetime(async (input, live) => {
    const control = new AbortController()
    const valid = () => live() && current() && !control.signal.aborted
    const allowed = (): boolean => {
      if (!enabled || !valid()) return false
      const ticket = permissions.admit()
      return ticket !== null && ticket.generation === input.generation && ticket.revision === input.revision
    }
    let externalTools: Binding['externalTools']
    let results: ReturnType<typeof watchResults>
    const stop = async () => {
      if (active?.signal === control.signal) active = undefined
      control.abort()
      // Also close the connection when attachment never reached the registry.
      try {
        await results?.close()
      } finally {
        try {
          if (managedMode) await managedHost!.detach(agent)
          else await registration.retire(agent)
        } finally {
          await externalTools?.release()
        }
      }
    }
    const binding = teamBinding(scope, input)
    try {
      if (!valid()) throw new Error('stale activation')
      // The native persistent programs (bash, grep, glob) preflight their
      // sandbox immediately. Sandbox roots must be real directories, so create
      // only the effective write roots those programs were already granted.
      // This keeps missing write roots from turning session activation into
      // the generic "permissions unavailable" failure. Never create read roots.
      if (!managedMode) {
        // The native Team reader owns resource execution. Guard-managed sessions
        // never create native write roots, mount external MCP tools, or capture
        // resource results as if Team executed them.
        const workspace = binding.snapshot.context.workspace
        const writeRoots = new Set<string>()
        for (const tool of binding.snapshot.tools) {
          if (tool.capability.executor !== 'process' && tool.capability.executor !== 'terminal') continue
          for (const region of tool.write) {
            if (region.root !== workspace && coversPath(workspace, region.root)) writeRoots.add(region.root)
          }
        }
        for (const root of writeRoots) {
          ensureDirectory(root, valid, candidate => coversPath(workspace, candidate) && coversPath(candidate, root))
        }
        if (!valid()) throw new Error('retired during write-root setup')
        if (link.role === 'member' && scope.externalTools !== undefined && scope.externalTools.length > 0) {
          await mountControlledExternalTools(host, agent, scope.blueprint, scope.externalTools,
            new Set((binding.declaredTools ?? []).map(tool => tool.name)))
          if (!valid()) throw new Error('retired during tool mount')
        }
        if (options.openExternal) {
          externalTools = await options.openExternal(agent, scope.blueprint, scope.template, control.signal)
          if (!valid()) throw new Error('retired during discovery')
        }
        results = watchResults(
          host,
          agent,
          binding,
          () => allowed() && owns(),
          control.signal,
          externalTools,
          options.allowResults === true,
        )
      } else if (options.allowResults === true) {
        // Managed resources execute under Guard. Team only captures their large
        // text results for the blueprint-authorized team_read_result reader;
        // it never owns or re-executes the resource tool.
        results = watchResults(
          host,
          agent,
          binding,
          () => allowed() && owns(),
          control.signal,
          undefined,
          true,
          true,
        )
      }
      const generation = {
        binding,
        signal: control.signal,
        allowed,
        readResult: results?.read,
        modelActivity: link.role === 'member' ? observeReply(agent, control.signal) : undefined,
        denialNotes: new Map<string, { note?: string }>(),
      }
      if (managedMode) {
        const member = options.managedMember?.(generation)
        if (member === undefined) throw new Error('managed Team collaboration is unavailable')
        managedHost!.attach(agent, member)
      } else {
        registration.attach(agent, () => ({
          externalTools,
          ...binding,
          current: valid,
          admit: allowed,
          allowQuestions: link.role === 'leader' && options.allowQuestions,
          teamTools: options.definitions(generation),
        }))
        await registration.ready?.(agent)
      }
      if (!valid()) throw new Error('retired during installation')
      active = generation
      return { valid: () => valid() && owns(), stop }
    } catch (error) {
      await stop()
      throw error
    }
  })
  const permissions = createPermissions({
    repository,
    runtime: lifetime,
    actor: link,
    subject,
    team: link.team,
  })
  let pending = false
  let settling: Promise<void> = Promise.resolve()
  async function apply(change?: ReplaceInput): Promise<RevocationResult> {
    if (!current()) throw new Error('Team session no longer current')
    if (pending) return { status: 'busy', subject }
    pending = true
    let settled!: () => void
    settling = new Promise<void>(resolve => { settled = resolve })
    try {
      if (!enabled) {
        if (managedMode) await managedHost!.refresh(agent, false)
        else await registration.retire(agent)
      }
      const result = await (change ? permissions.replace(change) : permissions.recover())
      if (result.status === 'applied') {
        if (!current() || !owns()) throw new Error('Team session unavailable')
        if (managedMode) await managedHost!.refresh(agent, true)
        setRoutes(options.routes)
        enabled = true
      } else if (result.status === 'paused' && enabled) {
        enabled = false
        if (managedMode) await managedHost!.refresh(agent, false)
        setRoutes([])
      }
      return result
    } catch (error) {
      enabled = false
      await lifetime.dispose()
      if (!guard.stopped) setRoutes([])
      throw error
    } finally {
      pending = false
      settled()
    }
  }
  async function stop(): Promise<void> {
    enabled = false
    stopped = true
    const result = await lifetime.dispose()
    await managed.dispose()
    if (result.status !== 'ok') throw new Error('Team session did not stop cleanly')
  }
  const ready = (): boolean =>
    current() && enabled && permissions.admit() !== null && owns()
  const generation = () => (active?.allowed() ? active : undefined)
  const snapshot = () =>
    enabled && !pending && current() && owns() && active && !active.signal.aborted
      ? active.binding.snapshot
      : undefined
  return Object.freeze({
    permissions,
    ready,
    applying: () => pending,
    settled: () => settling,
    generation,
    modelActivity: () => (snapshot() ? active?.modelActivity?.() : undefined),
    snapshot,
    recover: () => apply(),
    replace: (change: ReplaceInput) => apply(change),
    stop,
  })
}
