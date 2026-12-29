/* v040-scenarios
[{"group":"host","product":"team","host":"rc31","backend":"none","owner":"R5.1","variant":"permission-lifetime","evidence":["test:pass"],"tests":[
  ["v040-r51-permission-lifetime-1","prepare stays closed until an exact activate succeeds","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-2","a failed preparation is released for an immediate retry","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-3","a late preparation is invalidated, stopped and cannot overlap the next activation","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-4","close waits for asynchronous stop, coalesces retries and never fakes a stop","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-5","failed stop stays visible, blocks replacement, and is retried by close","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-6","stale revisions, reused generations and mismatched close targets are refused","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-7","null-generation close proves emptiness only after active shutdown completes","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-8","dispose is permanent and retries an uncertain active stop","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-9","dispose waits for a late preparation and stops its concrete handle","Only the current activation admits work and a failed retirement cannot revive stale access"],
  ["v040-r51-permission-lifetime-10","an invalid prepared handle is never exposed and is stopped before release","Only the current activation admits work and a failed retirement cannot revive stale access"]
]}]
*/
import test from 'node:test'
import assert from 'node:assert/strict'
import { createPermissionLifetime } from '../../../packages/runtime/src/composition/permission-lifetime.ts'

const subject = 'session-1'

function input(overrides = {}) {
  return { subject, revision: 1, generation: 1, value: { open: true }, ...overrides }
}

function target(overrides = {}) {
  return { subject, revision: 1, generation: 1, ...overrides }
}

function closeTarget(overrides = {}) {
  return { subject, revision: 1, generation: 1, ...overrides }
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

function handle(overrides = {}) {
  const state = { stops: 0 }
  const value = {
    valid: overrides.valid ?? (() => true),
    async stop() {
      state.stops += 1
      if (overrides.stop) await overrides.stop(state.stops)
    },
  }
  return { state, value }
}

test('prepare stays closed until an exact activate succeeds', async () => {
  let current
  const created = handle()
  const runtime = createPermissionLifetime(async (prepared, isCurrent) => {
    current = isCurrent
    assert.equal(prepared.subject, subject)
    assert.equal(prepared.revision, 1)
    assert.equal(prepared.generation, 1)
    assert.deepEqual(prepared.value, { open: true })
    assert.equal(runtime.active(), null)
    assert.equal(isCurrent(), true)
    return created.value
  })
  const preparing = runtime.prepare(input())
  assert.equal(runtime.active(), null)
  assert.deepEqual(await preparing, { status: 'ok' })
  assert.equal(runtime.active(), null)
  assert.equal(current(), true)
  assert.equal(runtime.activate(target({ generation: 2 })).status, 'failed')
  assert.equal(runtime.activate(target({ revision: 2 })).status, 'failed')
  assert.equal(runtime.active(), null)
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  assert.equal(runtime.active(), 1)
  assert.equal(current(), true)
  assert.equal(runtime.activate(target()).status, 'failed')
  assert.equal(created.state.stops, 0)
})

test('a failed preparation is released for an immediate retry', async () => {
  let calls = 0
  const created = handle()
  const runtime = createPermissionLifetime(async () => {
    calls += 1
    if (calls === 1) throw new Error('prepare exploded')
    return created.value
  })
  const first = await runtime.prepare(input())
  assert.equal(first.status, 'failed')
  assert.match(first.reason, /prepare exploded/)
  assert.equal(runtime.active(), null)
  assert.deepEqual(await runtime.prepare(input()), { status: 'ok' })
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  assert.deepEqual(await runtime.close(closeTarget()), { status: 'ok' })
  assert.equal(created.state.stops, 1)
})

test('a late preparation is invalidated, stopped and cannot overlap the next activation', async () => {
  const late = deferred()
  let lateCurrent
  let lateStops = 0
  const second = handle()
  const runtime = createPermissionLifetime(async (prepared, current) => {
    if (prepared.generation === 1) {
      lateCurrent = current
      await late.promise
      assert.equal(current(), false)
      return {
        valid: () => current(),
        async stop() {
          lateStops += 1
        },
      }
    }
    return second.value
  })
  const first = runtime.prepare(input({ generation: 1 }))
  assert.equal(typeof lateCurrent, 'function')
  assert.equal(runtime.active(), null)
  assert.deepEqual(await runtime.prepare(input({ generation: 2 })), { status: 'ok' })
  assert.equal(lateCurrent(), false)
  assert.equal(runtime.active(), null)
  assert.equal(runtime.activate(target({ generation: 2 })).status, 'failed')
  late.resolve()
  const firstResult = await first
  assert.equal(firstResult.status, 'failed')
  assert.equal(lateStops, 1)
  assert.deepEqual(runtime.activate(target({ generation: 2 })), { status: 'ok' })
  assert.equal(runtime.active(), 2)
  assert.deepEqual(await runtime.close(closeTarget({ generation: 2 })), { status: 'ok' })
  assert.equal(second.state.stops, 1)
})

test('close waits for asynchronous stop, coalesces retries and never fakes a stop', async () => {
  const stopGate = deferred()
  let current
  let stops = 0
  const runtime = createPermissionLifetime(async (_prepared, isCurrent) => {
    current = isCurrent
    return {
      valid: () => true,
      stop: () => {
        stops += 1
        return stopGate.promise
      },
    }
  })
  assert.deepEqual(await runtime.prepare(input()), { status: 'ok' })
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  assert.equal(current(), true)
  const first = runtime.close(closeTarget())
  const second = runtime.close(closeTarget())
  assert.equal(current(), false)
  await flush()
  assert.equal(stops, 1)
  assert.equal(runtime.active(), 1)
  stopGate.resolve()
  assert.deepEqual(await Promise.all([first, second]), [{ status: 'ok' }, { status: 'ok' }])
  assert.equal(runtime.active(), null)
  assert.deepEqual(await runtime.close(closeTarget()), { status: 'ok' })
  assert.equal(stops, 1)
})

test('failed stop stays visible, blocks replacement, and is retried by close', async () => {
  const created = handle({
    stop: async (call) => {
      if (call === 1) throw new Error('still running')
    },
  })
  const lifetimes = []
  const runtime = createPermissionLifetime(async (_input, current) => {
    lifetimes.push(current)
    return created.value
  })
  await runtime.prepare(input())
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  assert.equal(lifetimes[0](), true)
  const first = await runtime.close(closeTarget())
  assert.equal(first.status, 'unknown')
  assert.match(first.reason, /still running/)
  assert.equal(lifetimes[0](), false)
  assert.equal(runtime.active(), 1)
  assert.equal((await runtime.prepare(input({ generation: 2 }))).status, 'failed')
  assert.deepEqual(await runtime.close(closeTarget()), { status: 'ok' })
  assert.equal(created.state.stops, 2)
  assert.equal(runtime.active(), null)
  assert.deepEqual(await runtime.prepare(input({ generation: 2 })), { status: 'ok' })
  assert.deepEqual(runtime.activate(target({ generation: 2 })), { status: 'ok' })
  assert.equal(lifetimes[0](), false)
  assert.equal(lifetimes[1](), true)
  assert.equal(runtime.active(), 2)
})

test('stale revisions, reused generations and mismatched close targets are refused', async () => {
  let factories = 0
  const runtime = createPermissionLifetime(async () => {
    factories += 1
    return handle().value
  })
  assert.deepEqual(await runtime.prepare(input()), { status: 'ok' })
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  assert.equal((await runtime.close(closeTarget({ generation: 2 }))).status, 'failed')
  assert.equal((await runtime.close(closeTarget({ revision: 2 }))).status, 'failed')
  assert.equal(runtime.active(), 1)
  assert.deepEqual(await runtime.close(closeTarget()), { status: 'ok' })
  assert.equal((await runtime.prepare(input())).status, 'failed')
  assert.equal(factories, 1)
  assert.equal((await runtime.prepare(input({ revision: 2, generation: 1 }))).status, 'failed')
  assert.deepEqual(await runtime.prepare(input({ revision: 2, generation: 2 })), { status: 'ok' })
  assert.deepEqual(runtime.activate(target({ revision: 2, generation: 2 })), { status: 'ok' })
  assert.equal(runtime.activate(target()).status, 'failed')
  assert.equal((await runtime.close(closeTarget({ revision: 1, generation: null }))).status, 'failed')
  assert.equal(runtime.active(), 2)
  assert.deepEqual(await runtime.close(closeTarget({ revision: 2, generation: 2 })), { status: 'ok' })
  assert.deepEqual(await runtime.prepare(input({ revision: 2, generation: 3 })), { status: 'ok' })
  assert.equal((await runtime.prepare(input({ revision: 2, generation: 2 }))).status, 'failed')
  assert.equal(runtime.activate(target({ revision: 2, generation: 2 })).status, 'failed')
  assert.deepEqual(runtime.activate(target({ revision: 2, generation: 3 })), { status: 'ok' })
  assert.equal(runtime.active(), 3)
  assert.deepEqual(await runtime.close(closeTarget({ revision: 2, generation: 3 })), { status: 'ok' })
  assert.equal((await runtime.prepare(input({ revision: 3, generation: 3 }))).status, 'failed')
  assert.deepEqual(await runtime.prepare(input({ revision: 3, generation: 4 })), { status: 'ok' })
  assert.deepEqual(await runtime.close(closeTarget({ revision: 3, generation: 4 })), { status: 'ok' })
})

test('null-generation close proves emptiness only after active shutdown completes', async () => {
  const stopGate = deferred()
  let stops = 0
  const runtime = createPermissionLifetime(async () => ({
    valid: () => true,
    stop: () => {
      stops += 1
      return stopGate.promise
    },
  }))
  assert.deepEqual(await runtime.close(closeTarget({ generation: null })), { status: 'ok' })
  await runtime.prepare(input())
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  const closing = runtime.close(closeTarget({ generation: null }))
  await flush()
  assert.equal(stops, 1)
  assert.equal(runtime.active(), 1)
  stopGate.resolve()
  assert.deepEqual(await closing, { status: 'ok' })
  assert.equal(runtime.active(), null)
})

test('dispose is permanent and retries an uncertain active stop', async () => {
  let stops = 0
  const runtime = createPermissionLifetime(async () => ({
    valid: () => true,
    stop: async () => {
      stops += 1
      if (stops === 1) throw new Error('busy')
    },
  }))
  await runtime.prepare(input())
  assert.deepEqual(runtime.activate(target()), { status: 'ok' })
  const first = await runtime.dispose()
  assert.equal(first.status, 'unknown')
  assert.equal(runtime.active(), 1)
  assert.equal((await runtime.prepare(input({ generation: 2 }))).status, 'failed')
  assert.equal(runtime.activate(target()).status, 'failed')
  assert.deepEqual(await runtime.dispose(), { status: 'ok' })
  assert.equal(stops, 2)
  assert.equal(runtime.active(), null)
  assert.deepEqual(await runtime.dispose(), { status: 'ok' })
  assert.equal((await runtime.prepare(input({ generation: 2 }))).status, 'failed')
})

test('dispose waits for a late preparation and stops its concrete handle', async () => {
  const gate = deferred()
  let current
  let stops = 0
  const runtime = createPermissionLifetime(async (_prepared, isCurrent) => {
    current = isCurrent
    await gate.promise
    return {
      valid: () => current(),
      async stop() {
        stops += 1
      },
    }
  })
  const preparing = runtime.prepare(input())
  const disposing = runtime.dispose()
  assert.equal(current(), false)
  assert.equal(runtime.active(), null)
  gate.resolve()
  const [preparedResult, disposeResult] = await Promise.all([preparing, disposing])
  assert.equal(preparedResult.status, 'failed')
  assert.deepEqual(disposeResult, { status: 'ok' })
  assert.equal(stops, 1)
  assert.equal(runtime.active(), null)
})

test('an invalid prepared handle is never exposed and is stopped before release', async () => {
  const stopGate = deferred()
  let stops = 0
  const runtime = createPermissionLifetime(async () => ({
    valid: () => false,
    stop: () => {
      stops += 1
      return stopGate.promise
    },
  }))
  assert.deepEqual(await runtime.prepare(input()), { status: 'ok' })
  assert.equal(runtime.active(), null)
  assert.equal(runtime.activate(target()).status, 'failed')
  assert.equal(runtime.active(), null)
  const closing = runtime.close(closeTarget())
  await flush()
  assert.equal(stops, 1)
  assert.equal(runtime.active(), null)
  let finished = false
  closing.then(() => {
    finished = true
  })
  await flush()
  assert.equal(finished, false)
  stopGate.resolve()
  assert.deepEqual(await closing, { status: 'ok' })
  assert.equal(runtime.active(), null)
})
