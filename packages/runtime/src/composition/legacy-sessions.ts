import type { LegacyTeamArchive } from './legacy-team.ts'

export const LEGACY_TOOL_DENIAL = '旧版 Team 会话已归档，禁止执行工具'

type Target = object
type Disposer = () => void | Promise<void>

function readValue(target: unknown, key: string): unknown {
  if (target === null || (typeof target !== 'object' && typeof target !== 'function')) return undefined
  try {
    return Reflect.get(target, key)
  } catch {
    return undefined
  }
}

function expectedText(target: unknown, key: string): string | undefined {
  const value = readValue(target, key)
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function agentIds(agent: unknown): readonly string[] {
  const session = readValue(agent, 'session')
  const sessionId = expectedText(session, 'id')
  const id = expectedText(agent, 'id')
  const values: string[] = []
  if (sessionId !== undefined) values.push(sessionId)
  if (id !== undefined && id !== sessionId) values.push(id)
  return values
}

function archivedAgent(archive: LegacyTeamArchive, agent: unknown): boolean {
  return agentIds(agent).some(id => archive.has(id))
}

function executionAgent(execution: unknown): unknown {
  return readValue(execution, 'agent')
}

/**
 * Install the host-visible protection for archived legacy Team sessions.
 * The host API is read through reflection because the adapter's public Host
 * type intentionally does not enumerate these lifecycle hooks. An archived
 * session can still be opened as an ordinary readable history, but any new
 * step is rejected, its visible tools are emptied and every execution is
 * denied. The returned disposer releases listeners, guards and restrictions.
 */
export function installLegacyArchiveGuard(host: unknown, archive: LegacyTeamArchive): Disposer {
  if (!archive.hasSessions) return () => undefined
  const on = readValue(host, 'on')
  const tools = readValue(host, 'tools')
  const registerGuard = readValue(tools, 'guard')
  if (typeof on !== 'function' || typeof registerGuard !== 'function') {
    throw new Error('archived legacy Team sessions require host event and tool guard support')
  }
  const disposers: Disposer[] = []
  const restricted = new WeakSet<Target>()
  let released = false

  const release: Disposer = () => {
    if (released) return
    released = true
    for (const dispose of disposers.reverse()) {
      try {
        const result = dispose()
        if (result !== undefined && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch(() => undefined)
        }
      } catch {
        // Release every remaining protection even when one disposer fails.
      }
    }
    disposers.length = 0
  }

  const keep = (value: unknown, label: string): void => {
    if (typeof value !== 'function') {
      release()
      throw new Error(`host did not provide a release for ${label}`)
    }
    disposers.push(value as Disposer)
  }

  const restrictAgent = (agent: unknown): void => {
    if (typeof agent !== 'object' || agent === null) return
    if (restricted.has(agent)) return
    const scope = readValue(agent, 'ctx')
    const agentTools = readValue(scope, 'tools')
    const restrict = readValue(agentTools, 'restrict')
    if (typeof restrict !== 'function') return
    try {
      const stop = Reflect.apply(restrict, agentTools, [{ allow: [] }])
      if (typeof stop === 'function') {
        disposers.push(stop as Disposer)
        restricted.add(agent)
      }
    } catch {
      // The pre-step rejection and global guard remain authoritative.
    }
  }

  try {
    const stopGuard = Reflect.apply(registerGuard, tools, [
      (execution: unknown) =>
        archivedAgent(archive, executionAgent(execution)) ? LEGACY_TOOL_DENIAL : undefined,
    ])
    keep(stopGuard, 'tools.guard')

    const stopPreStep = Reflect.apply(on, host, [
      'agent/pre-step',
      (payload: unknown, next: unknown) => {
        if (archivedAgent(archive, readValue(payload, 'agent'))) return { kind: 'reject' }
        return typeof next === 'function' ? Reflect.apply(next, undefined, []) : undefined
      },
    ])
    keep(stopPreStep, 'agent/pre-step')

    const stopCreated = Reflect.apply(on, host, [
      'agent/created',
      (payload: unknown) => {
        const agent = readValue(payload, 'agent')
        if (archivedAgent(archive, agent)) restrictAgent(agent)
      },
    ])
    keep(stopCreated, 'agent/created')

    const agents = readValue(host, 'agents')
    const list = readValue(agents, 'list')
    if (typeof list === 'function') {
      let live: unknown
      try {
        live = Reflect.apply(list, agents, [])
      } catch {
        live = undefined
      }
      if (Array.isArray(live)) {
        for (const agent of live) {
          if (archivedAgent(archive, agent)) restrictAgent(agent)
        }
      }
    }
  } catch (error) {
    release()
    throw error
  }
  return release
}
