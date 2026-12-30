import type { Host } from '@dsh-agent-team/dsh-adapter'
import type { ManagedHost } from './agents.ts'
import { isRecord } from './config.ts'
import type { StageRelease } from './readiness.ts'

type Lifecycle = {
  effect(install: () => () => void | Promise<void>): unknown
}
type Injectable = Host & {
  inject(
    keys: string[],
    apply: (scope: Host & Lifecycle) => void,
  ): PromiseLike<unknown> & { dispose(): Promise<void> }
}
function injectable(host: Host): host is Injectable {
  return typeof Reflect.get(host, 'inject') === 'function'
}

// Cordis treats every key in a plugin's inject map as required. Optional
// services must be obtained through a child scope that can be reloaded without
// stopping the Team process. Disposing that scope invalidates its old handle.
export async function whenAvailable(
  host: Host,
  stage: StageRelease,
  keys: string[],
  start: (scope: Host) => (() => void | Promise<void>) | undefined,
): Promise<void> {
  if (!injectable(host)) throw new Error('Team requires host service scopes')
  const fiber = host.inject(keys, scope => {
    const close = start(scope)
    if (close) scope.effect(() => close)
  })
  stage(async () => {
    await fiber.dispose()
  })
  await fiber
}

function managed(host: Host): host is ManagedHost {
  const sessions: unknown = Reflect.get(host, 'sessions')
  return (
    isRecord(sessions) &&
    typeof sessions.flush === 'function' &&
    typeof Reflect.get(host.agents, 'create') === 'function' &&
    typeof Reflect.get(host.agents, 'resume') === 'function'
  )
}

export async function teamHost(ctx: Host, stage: StageRelease): Promise<ManagedHost> {
  if (!managed(ctx)) throw new Error('Team requires DSH session creation, persistence and resume')
  let webScope: Host | undefined
  let models: Host | undefined
  let questions: Host | undefined
  await whenAvailable(ctx, stage, ['userQuestions'], scope => {
    questions = scope
    return () => {
      if (questions === scope) questions = undefined
    }
  })
  await whenAvailable(ctx, stage, ['web'], scope => {
    webScope = scope
    return () => {
      if (webScope === scope) webScope = undefined
    }
  })
  await whenAvailable(ctx, stage, ['agentDefaultModel', 'llm'], scope => {
    models = scope
    return () => {
      if (models === scope) models = undefined
    }
  })
  const host = {
    loader: ctx.loader,
    fs: ctx.fs,
    agentPresets: ctx.agentPresets,
    tools: ctx.tools,
    agents: ctx.agents,
    sessions: ctx.sessions,
    workspaceRegistry: ctx.workspaceRegistry,
    on: ctx.on.bind(ctx),
    ...(typeof ctx.get === 'function' ? { get: (name: string) => ctx.get!(name) } : {}),
    get questionsReady() {
      const service: unknown = questions && Reflect.get(questions, 'userQuestions')
      return isRecord(service) && typeof service.ask === 'function' && typeof service.askTimed === 'function'
    },
    get web() {
      return webScope?.web
    },
    get llm(): unknown {
      return models && Reflect.get(models, 'llm')
    },
    get agentDefaultModel(): unknown {
      return models && Reflect.get(models, 'agentDefaultModel')
    },
  }
  return host
}
