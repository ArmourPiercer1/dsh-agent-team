import type { Agent, Host, Product } from './services.ts'

export type TeamToolSet = Readonly<{
  definitions: ReadonlyMap<string, object>
  install(tools?: readonly object[]): void
  release(): Promise<void>
}>

// Registration and teardown are owned by the same lease, including a
// partially registered set. An unavailable disposer is a cleanup failure.
export function teamTools(host: Host, agent: Agent, product: Product): TeamToolSet {
  const definitions = new Map<string, object>()
  const stops: Array<() => unknown> = []
  const release = async () => {
    definitions.clear()
    const pending = stops.splice(0).reverse().map(async stop => { await stop() })
    const results = await Promise.allSettled(pending)
    const failures = results.flatMap(r => r.status === 'rejected' ? [r.reason] : [])
    if (failures.length) throw new AggregateError(failures, 'Team tools could not be removed')
  }
  function install(tools?: readonly object[]): void {
    if (tools === undefined) return
    if (product !== 'team' || !Array.isArray(tools)) throw new Error('unexpected Team registration')
    const catalog = (agent.ctx as unknown as { tools: { register(tool: object): () => unknown } }).tools
    for (const tool of tools) {
      const name: unknown = Object.getOwnPropertyDescriptor(tool, 'name')?.value
      if (typeof name !== 'string' || !/^(?:team_[a-z][a-z0-9_]*|wait_agent)$/.test(name) ||
          definitions.has(name) || host.tools.get(name, agent) != null) throw new Error('invalid Team tool')
      const stop = catalog.register(tool)
      if (typeof stop !== 'function') {
        const error = new Error('missing Team tool disposer')
        stops.push(() => { throw error })
        throw error
      }
      stops.push(stop)
      if (host.tools.get(name, agent) !== tool) throw new Error('unverified Team tool')
      definitions.set(name, tool)
    }
  }
  return { definitions, install, release }
}
