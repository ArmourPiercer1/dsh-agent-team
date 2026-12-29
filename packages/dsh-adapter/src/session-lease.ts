import type { Agent } from './services.ts'

export function releaseQueue() {
  // Revoke synchronously, then let the activation owner await cleanup for this
  // agent only. Repeated revocation must observe the same outcome.
  const retired = new WeakMap<Agent, Promise<void>>()
  const draining = new Set<Promise<void>>()
  function stopped(agent: Agent): Promise<void> {
    return retired.get(agent) ?? Promise.resolve()
  }
  function finish(agent: Agent, parts: Promise<void>[]): void {
    const done = Promise.allSettled([stopped(agent), ...parts]).then(results => {
      const errors = results.flatMap(r => (r.status === 'rejected' ? [r.reason] : []))
      if (errors.length) throw new AggregateError(errors, 'managed release incomplete')
    })
    retired.set(agent, done)
    draining.add(done)
    void done.then(
      () => {
        draining.delete(done)
        if (retired.get(agent) === done) retired.delete(agent)
      },
      () => undefined,
    )
  }
  function pending(): readonly Promise<void>[] {
    return [...draining]
  }
  return { finish, stopped, pending }
}
