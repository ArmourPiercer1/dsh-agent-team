import type { Agent, Host, Product } from './services.ts'
import { present } from './identity.ts'

type RuntimeServices = Readonly<{ fs: object; binding: object; subprocess?: object }>
type Generation = RuntimeServices & Readonly<{ state: { active: boolean } }>
type BindingService = Readonly<{ generation: number; fs: object; owns(agent: Agent): boolean }>
export const FS = 'fs',
  BINDING = 'managedBinding'

export function presetBinding(
  ctx: Host,
  id: string,
  product: Product,
  current: () => Generation | undefined,
) {
  const other = product === 'guard' ? 'dsh-team-v040' : 'dsh-guard-v040'

  function runtime(agent: Agent, gen: RuntimeServices): boolean {
    try {
      return (
        ctx.agentPresets.composedPreset(agent.ctx) === id &&
        ctx.agentPresets.presetForSession(agent.session) === id &&
        ctx.agentPresets.serviceFor(agent, FS) === gen.fs &&
        ctx.agentPresets.serviceFor(agent, BINDING) === gen.binding &&
        (!gen.subprocess || ctx.agentPresets.serviceFor(agent, 'subprocess') === gen.subprocess)
      )
    } catch {
      return false
    }
  }
  function ordinary(agent: Agent): boolean {
    try {
      const composed = ctx.agentPresets.composedPreset(agent.ctx),
        selected = ctx.agentPresets.presetForSession(agent.session)
      return (
        typeof composed === 'string' &&
        composed.length > 0 &&
        composed === selected &&
        composed !== id &&
        composed !== other
      )
    } catch {
      return false
    }
  }
  function handoff(agent: Agent, old: Generation | undefined): boolean {
    const composed = ctx.agentPresets.composedPreset(agent.ctx),
      selected = ctx.agentPresets.presetForSession(agent.session)
    const foreign = composed === other && selected === other,
      same = composed === id && selected === id
    if (!foreign && !same) return false
    if (same && old?.state.active && current() === old) return false
    const fs = ctx.agentPresets.serviceFor(agent, FS),
      binding = ctx.agentPresets.serviceFor(agent, BINDING)
    if (!present(fs) || !present(binding) || (old && (fs === old.fs || binding === old.binding))) return false
    const next = binding as Partial<BindingService>
    if (
      next.fs !== fs ||
      !Number.isSafeInteger(next.generation) ||
      !Object.isFrozen(binding) ||
      !Object.isFrozen(fs)
    )
      return false
    const owns = next.owns
    return (
      typeof owns === 'function' &&
      (owns as (this: object, agent: Agent) => unknown).call(binding, agent) === true
    )
  }
  function handedOff(agent: Agent, old: Generation | undefined): boolean {
    try {
      return handoff(agent, old)
    } catch {
      return false
    }
  }
  function ours(agent: Agent): boolean {
    if (agent.session.header.agentPreset === id) return true
    return (
      ctx.agentPresets.composedPreset(agent.ctx) === id ||
      ctx.agentPresets.presetForSession(agent.session) === id
    )
  }
  return { runtime, ordinary, handoff, handedOff, ours }
}
