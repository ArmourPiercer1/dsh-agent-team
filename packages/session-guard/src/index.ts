import { registerPreset, type Host } from '@dsh-agent-team/dsh-adapter'

interface Lifecycle {
  on(event: 'dispose', release: () => void): unknown
}

const active = new WeakMap<Lifecycle, symbol>()

// A package can be unloaded and added again in the same host process.
export function apply(ctx: Lifecycle) {
  if (active.has(ctx)) throw new Error('plugin already active on this context')
  const incarnation = Symbol()
  active.set(ctx, incarnation)
  const release = () => {
    if (active.get(ctx) === incarnation) active.delete(ctx)
  }
  try { ctx.on('dispose', release) } catch (error) { release(); throw error }
}

export async function registerManaged(ctx: Host) {
  return registerPreset(ctx, 'guard')
}
