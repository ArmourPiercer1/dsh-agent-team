import type { Host } from '@dsh-agent-team/dsh-adapter'
import { LegacyTeamDataError } from '@dsh-agent-team/storage'
import { isTeamCompositionError } from './config.ts'
import { registerTeamHttp } from './team-http.ts'
import { whenAvailable } from './host-services.ts'
import type { TeamController, TeamStartOptions } from './config.ts'
import { installLifecycleOnly, startTeam } from './lifecycle.ts'

export { registerManaged } from './operations.ts'
export { startTeam }
export type { TeamController, TeamStartOptions }

export const inject = ['loader', 'sessions', 'fs', 'agentPresets', 'agents', 'tools', 'workspaceRegistry']

const HOST_SURFACES = [
  'loader',
  'agentPresets',
  'agents',
  'workspaceRegistry',
  'fs',
  'web',
  'tools',
  'fiber',
  'effect',
] as const

function lifecycleOnly(ctx: Host, options: TeamStartOptions | undefined): boolean {
  if (options !== undefined) return false
  try {
    for (const key of HOST_SURFACES) {
      if (key in ctx) return false
    }
    return true
  } catch {
    return false
  }
}

async function showLegacyNotice(ctx: Host): Promise<void> {
  const effect = Reflect.get(ctx, 'effect')
  const stage = (release: () => void | Promise<void>) => {
    Reflect.apply(effect, ctx, [() => release])
  }
  await whenAvailable(ctx, stage, ['webServer', 'deviceHub'], scope =>
    registerTeamHttp(scope, async () => { throw new Error('TEAM_LEGACY_HOME') }, () => true),
  )
}

export function apply(
  ctx: Host,
  options?: TeamStartOptions,
): Promise<void> | undefined {
  if (lifecycleOnly(ctx, options)) {
    installLifecycleOnly(ctx)
    return undefined
  }
  const controller = startTeam(ctx, options)
  return controller.ready.then(snapshot => {
    if (snapshot.state === 'ready') return
    const error = snapshot.startupError
    if (snapshot.state === 'failed' && snapshot.stage === 'start-storage' &&
        snapshot.releaseError === undefined && isTeamCompositionError(error) &&
        error.code === 'TEAM_STORAGE_FAILED' && error.cause instanceof LegacyTeamDataError) {
      // The controller has unwound. Only the host-owned notice is live.
      // No Team runtime, presets or session handlers have been installed.
      console.warn(`dsh-agent-team: 检测到旧版团队数据。Team 已暂停。请保留原目录，使用独立的空 DSH_HOME 试用新版。原因：${error.cause.message}`)
      return showLegacyNotice(ctx)
    }
    throw snapshot.releaseError ?? snapshot.startupError ?? new Error('Team startup was cancelled')
  })
}
