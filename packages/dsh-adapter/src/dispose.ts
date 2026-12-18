// A service call must end before its registration can be released.
// Each registration owns just the work it passed to the native provider.
export function webLifetime() {
  const active = new Map<AbortController, { owner: object; done: Promise<void> }>()
  let suspended = false

  function revoke(owner?: object): Promise<void> {
    const calls = [...active].filter(([, v]) => owner === undefined || owner === v.owner)
    for (const [abort] of calls) abort.abort()
    return Promise.all(calls.map(([, v]) => v.done)).then(() => undefined)
  }

  async function run(owner: object, caller: unknown, invoke: (signal: AbortSignal) => unknown): Promise<unknown> {
    if (suspended || (caller !== undefined && !(caller instanceof AbortSignal))) {
      throw new Error('managed web refused')
    }
    const control = new AbortController()
    const signal = caller === undefined ? control.signal : AbortSignal.any([control.signal, caller])
    signal.throwIfAborted()
    let resolve!: () => void
    const promise = new Promise<void>(finish => { resolve = finish })
    active.set(control, { owner, done: promise })
    try {
      const result = await invoke(signal)
      signal.throwIfAborted()
      return result
    } finally {
      active.delete(control)
      resolve()
    }
  }

  return {
    run,
    revoke: (owner: object) => revoke(owner),
    suspend() {
      suspended = true
      return revoke()
    },
  }
}
