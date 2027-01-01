import { inspectStore } from '@dsh-agent-team/storage'
import type { Host, HostScope, Installation, Registration } from '@dsh-agent-team/dsh-adapter'
import { teamHost } from './host-services.ts'
import type { ManagedHost } from './agents.ts'
import { parseServers, allowedServers } from './external-tools.ts'
import { mountServers } from './mcp.ts'
import { installTeam } from './installation.ts'
import { createReadiness } from './readiness.ts'
import type { ReadinessController, ReadinessSnapshot, ReadinessStep } from './readiness.ts'
import { teamInstallation } from './team-policy.ts'
import { preparePrograms } from '@dsh-agent-team/dsh-adapter'
import {
  defineTeamConfig,
  failTeam,
  isTeamCompositionError,
  loadHomeResolver,
  objectValue,
  parseTeamStartOptions,
  requireHost,
  resolveHostHome,
} from './config.ts'
import type {
  HomeResolver,
  LifecycleContext,
  TeamController,
  TeamOperations,
  TeamRootConfig,
  TeamRuntime,
  TeamRuntimeDiagnostics,
  TeamStartOptions,
  WebServiceStatus,
} from './config.ts'
import { createTeamOperations, registerManaged, webStatusOf } from './operations.ts'
import { createSkillBinding } from './skill-binding.ts'
import { inspectLegacyTeam, type LegacyTeamArchive } from './legacy-team.ts'
import { installLegacyArchiveGuard } from './legacy-sessions.ts'

export { webServiceStatus } from './operations.ts'
export type { TeamController, TeamStartOptions, WebServiceStatus }

export type ProductHostContext = Host & Pick<HostScope, 'effect'>
export type ProductHostLifecycle = Pick<TeamController, 'ready' | 'status' | 'webStatus' | 'stop'>

const active = new WeakMap<object, symbol>()

export function installLifecycleOnly(ctx: Host | LifecycleContext): void {
  if (!objectValue(ctx)) throw new TypeError('team lifecycle context is unavailable')
  if (active.has(ctx)) throw new Error('plugin already active on this context')
  const incarnation = Symbol('team-lifecycle')
  active.set(ctx, incarnation)
  try {
    const register: unknown = Reflect.get(ctx, 'on')
    if (typeof register !== 'function') {
      throw new TypeError('team lifecycle context does not expose on')
    }
    Reflect.apply(register, ctx, [
      'dispose',
      () => {
        if (active.get(ctx) === incarnation) active.delete(ctx)
      },
    ])
  } catch (error) {
    if (active.get(ctx) === incarnation) active.delete(ctx)
    throw error
  }
}

export function startTeam(ctx: Host, options?: TeamStartOptions): TeamController {
  if (!objectValue(ctx)) failTeam('TEAM_HOST_UNSUPPORTED', 'host', 'team host is unavailable')
  if (active.has(ctx)) throw new Error('plugin already active on this context')
  const selection = parseTeamStartOptions(options)
  const servers = parseServers(selection.mcpServers)
  const incarnation = Symbol('team-lifecycle')
  active.set(ctx, incarnation)
  const clearActive = (): void => {
    if (active.get(ctx) === incarnation) active.delete(ctx)
  }

  let verifiedHost: ManagedHost | undefined
  let verifiedConfig: TeamRootConfig | undefined
  let verifiedResolver: HomeResolver | undefined
  let verifiedLegacy: LegacyTeamArchive | undefined
  let operations: TeamOperations | undefined
  let runtime: TeamRuntime | undefined
  let stopping: Promise<ReadinessSnapshot> | undefined
  let stopRequested = false

  let createdReadiness: ReadinessController
  try {
    createdReadiness = createReadiness({
      startStorage: async stage => {
        if (stopRequested) return
        const host = requireHost(ctx)
        // A Cordis plugin's effect is released on fiber disposal. A string
        // event named "dispose" is not a substitute for that lifecycle.
        let armed = true
        const register = Reflect.get(host, 'effect')
        if (typeof register !== 'function') {
          return failTeam('TEAM_LIFECYCLE_UNAVAILABLE', 'lifecycle', 'host lacks lifecycle effects')
        }
        const release: unknown = Reflect.apply(register, host, [
          () => () => {
            if (!armed || stopRequested) return
            armed = false
            return stop().then(() => undefined)
          },
        ])
        if (typeof release !== 'function') {
          return failTeam(
            'TEAM_LIFECYCLE_UNAVAILABLE',
            'lifecycle',
            'team lifecycle hook did not return a disposer',
          )
        }
        stage(async () => {
          const detach = armed
          armed = false
          if (detach) await Reflect.apply(release, undefined, [])
          clearActive()
        })
        const resolver = await loadHomeResolver()
        if (stopRequested) return
        let config: TeamRootConfig
        if (selection.explicit) {
          config = defineTeamConfig(selection.value)
          resolveHostHome(resolver, config.home)
        } else {
          config = Object.freeze({ home: resolveHostHome(resolver) })
        }
        if (stopRequested) return
        try {
          // The new domain is checked first. Known v0.3.6 Team data may share
          // the home; any unknown or malformed old marker is rejected by the
          // read-only legacy reader below before Team services are installed.
          inspectStore(config.home, { allowLegacy: true })
        } catch (error) {
          return failTeam(
            'TEAM_STORAGE_FAILED',
            'storage',
            '无法确认团队数据版本。请保留原目录，选择空的 DSH 数据目录或已验证的同版本目录。',
            error,
          )
        }
        let legacy: LegacyTeamArchive
        try {
          legacy = await inspectLegacyTeam(config.home)
        } catch (error) {
          return failTeam(
            'TEAM_STORAGE_FAILED',
            'storage',
            '无法确认团队数据版本。请保留原目录，选择空的 DSH 数据目录或已验证的同版本目录。',
            error,
          )
        }
        if (legacy.hasSessions) {
          try {
            const release = installLegacyArchiveGuard(host, legacy)
            stage(release)
          } catch (error) {
            return failTeam(
              'TEAM_STORAGE_FAILED',
              'storage',
              '无法安装旧版 Team 会话保护。请保留原目录并确认宿主支持会话与工具保护接口。',
              error,
            )
          }
        }
        verifiedHost = await teamHost(host, stage)
        verifiedConfig = config
        verifiedResolver = resolver
        verifiedLegacy = legacy
      },

      registerServices: async stage => {
        if (stopRequested) return
        const host = verifiedHost
        const config = verifiedConfig
        const resolver = verifiedResolver
        const legacy = verifiedLegacy
        if (host === undefined || config === undefined || resolver === undefined || legacy === undefined) {
          return failTeam('TEAM_STORAGE_FAILED', 'storage', 'team storage startup did not complete')
        }
        let registration: Registration
        let programs: Installation | undefined
        const skills = createSkillBinding(() => operations)
        try {
          programs = teamInstallation(await preparePrograms(config.home))
          if (stopRequested) return
          registration = await registerManaged(host, programs, skills)
        } catch (cause) {
          if (isTeamCompositionError(cause)) throw cause
          return failTeam('TEAM_PRESET_UNAVAILABLE', 'preset', 'team preset registration failed', cause)
        }
        stage(() => registration.dispose())
        if (stopRequested) return
        const created = createTeamOperations(host, config, resolver, registration, legacy)
        stage(created.shutdown)
        operations = created
        const value: TeamRuntime = Object.freeze({
          managedMode: selection.managedMode,
          config: created.config,
          installation: programs,
          registration,
          skillBinding: skills,
          workspaceStore: created.workspaceStore,
          startTask: created.startTask,
          restore: created.restore,
          legacy: created.legacy,
          diagnostics: (): TeamRuntimeDiagnostics => teamDiagnostics(created),
          dispose: async (): Promise<void> => {
            await stop()
          },
        })
        runtime = value
      },

      startSurface: async stage => {
        if (stopRequested) return
        if (!runtime || !verifiedHost) throw new Error('Team services unavailable')
        const host = verifiedHost
        const installed: TeamRuntime =
          servers.length === 0
            ? runtime
            : {
                ...runtime,
                openExternal: (agent, blueprint, template, signal) =>
                  mountServers(host, agent, allowedServers(servers, blueprint, template), signal),
              }
        await installTeam(
          ctx,
          host,
          installed,
          stage,
          () => !stopRequested && readability.status.state === 'ready',
        )
        if (!stopRequested) return selection.surface?.(stage)
      },
    })
  } catch (error) {
    clearActive()
    throw error
  }
  const readability = createdReadiness

  function teamDiagnostics(created: TeamOperations): TeamRuntimeDiagnostics {
    const base = created.diagnostics()
    if (readability.status.state === 'release-blocked') {
      const result: TeamRuntimeDiagnostics = { ...base, cleanup: 'failed' }
      return Object.freeze(result)
    }
    if (stopping !== undefined && base.cleanup !== 'failed') {
      const result: TeamRuntimeDiagnostics = { ...base, cleanup: 'pending' }
      return Object.freeze(result)
    }
    return base
  }

  function stop(): Promise<ReadinessSnapshot> {
    stopRequested = true
    if (stopping !== undefined) return stopping
    const attempt = (async (): Promise<ReadinessSnapshot> => {
      const snapshot = await (readability.status.state === 'release-blocked'
        ? readability.retryRelease()
        : readability.cancel())
      if (snapshot.state === 'release-blocked') {
        if (snapshot.releaseError !== undefined) throw snapshot.releaseError
        return failTeam('TEAM_CLEANUP_FAILED', 'lifecycle', 'team lifecycle release blocked')
      }
      clearActive()
      return snapshot
    })()
    stopping = attempt
    const clear = (): void => {
      if (stopping === attempt) stopping = undefined
    }
    void attempt.then(clear, clear)
    return attempt
  }

  function requireRuntime(): TeamRuntime {
    const current = runtime
    if (current === undefined || stopping !== undefined || readability.status.state !== 'ready') {
      const disposed = operations?.diagnostics().state === 'disposed'
      return failTeam(
        disposed ? 'TEAM_DISPOSED' : 'TEAM_LIFECYCLE_UNAVAILABLE',
        'lifecycle',
        disposed ? 'team runtime is disposed' : 'team runtime is not ready',
      )
    }
    return current
  }

  void readability.ready.then(snapshot => {
    if (snapshot.state === 'failed' || snapshot.state === 'cancelled') clearActive()
  })

  return Object.freeze({
    get state(): ReadinessSnapshot['state'] {
      return readability.status.state
    },
    get ready(): Promise<ReadinessSnapshot> {
      return readability.ready
    },
    get runtime(): TeamRuntime {
      return requireRuntime()
    },
    get registration(): Registration {
      return requireRuntime().registration
    },
    status: (): ReadinessSnapshot => readability.status,
    webStatus: () => webStatusOf(verifiedHost ?? ctx),
    stop,
  })
}

export async function bootTeam(host: Host, input: unknown): Promise<TeamRuntime> {
  defineTeamConfig(input)
  const controller = startTeam(host, { config: input })
  const snapshot = await controller.ready
  if (snapshot.state !== 'ready') {
    if (snapshot.startupError !== undefined) throw snapshot.startupError
    if (snapshot.releaseError !== undefined) throw snapshot.releaseError
    return failTeam('TEAM_LIFECYCLE_UNAVAILABLE', 'lifecycle', 'team runtime did not become ready')
  }
  return controller.runtime
}

export function createHostLifecycle(
  ctx: ProductHostContext,
  startSurface?: ReadinessStep,
): ProductHostLifecycle {
  return startTeam(ctx, startSurface === undefined ? undefined : { startSurface })
}
