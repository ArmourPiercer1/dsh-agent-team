import type { Agent } from './services.ts'

export type ScopeFactory = (pluginCtx: unknown, agent: unknown) => {
  ctx: { get(name: string): unknown }
  dispose(): unknown
}

export type SkillResourceBase =
  | Readonly<{ kind: 'directory'; path: string }>
  | Readonly<{ kind: 'url'; url: string }>
  | Readonly<{ kind: 'opaque'; description: string }>

export type SkillSummary = Readonly<{
  name: string
  description: string
  whenToUse?: string
  invocation: Readonly<{ modelInvocable: boolean; userInvocable: boolean }>
  source: string
  provider: string
  rank: number
  locator: unknown
  path?: string
  resourceBase?: SkillResourceBase
}>

export type SkillDefinition = SkillSummary & Readonly<{
  content: string
  metadata?: Readonly<Record<string, unknown>>
}>

export type SkillBinding = Readonly<{
  list(agent: Agent, signal?: AbortSignal): Promise<readonly SkillSummary[]>
  get(agent: Agent, locator: unknown, signal?: AbortSignal): Promise<SkillDefinition | undefined>
  subscribe(listener: (agentId?: string) => void): () => void
}>

type Control = { invalidate(): void }
type BindingRecord = { control?: Control; scope: { dispose(): unknown } }

const PROVIDER = 'dsh-agent-team'

/** Preset-scoped plugin that attaches one public skill provider to each agent. */
export function skillBinder(skills: SkillBinding, createScope: ScopeFactory): object {
  return {
    inject: ['skills'],
    apply(pluginCtx: {
      on(event: string, listener: (...args: unknown[]) => unknown): unknown
      effect(callback: () => unknown): unknown
    }): void {
      const records = new Map<string, BindingRecord>()
      const register = (agent: Agent) => {
        if (typeof agent.id !== 'string' || records.has(agent.id)) return
        const scoped = createScope(pluginCtx, agent)
        const registry = scoped.ctx.get('skills') as {
          registerProvider?: (create: (control: Control) => {
            name: string
            list(options: { signal?: AbortSignal }): Promise<readonly SkillSummary[]>
            get(candidate: { locator: unknown }, options: { signal?: AbortSignal }): Promise<SkillDefinition | undefined>
          }) => () => void
        } | undefined
        if (!registry || typeof registry.registerProvider !== 'function') {
          void scoped.dispose()
          return
        }
        const record: BindingRecord = { scope: scoped }
        const dispose = registry.registerProvider(control => {
          record.control = control
          return {
            name: PROVIDER,
            list: options => skills.list(agent, options?.signal),
            get: (candidate, options) => skills.get(agent, candidate.locator, options?.signal),
          }
        })
        records.set(agent.id, record)
        agent.ctx.effect(() => () => {
          try { dispose() } catch { /* best effort */ }
          try { void scoped.dispose() } catch { /* best effort */ }
          records.delete(agent.id)
        })
      }
      pluginCtx.on('agent/created', (value: unknown) => {
        const agent = (value as { agent?: Agent } | undefined)?.agent
        if (agent) register(agent)
      })
      pluginCtx.effect(() => skills.subscribe(agentId => {
        for (const [id, record] of records) {
          if (agentId === undefined || agentId === id) {
            try { record.control?.invalidate() } catch { /* best effort */ }
          }
        }
      }))
    },
  }
}
