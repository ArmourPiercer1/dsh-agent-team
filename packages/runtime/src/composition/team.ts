import type { Host } from '@dsh-agent-team/dsh-adapter'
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
    throw snapshot.releaseError ?? snapshot.startupError ?? new Error('Team startup was cancelled')
  })
}
