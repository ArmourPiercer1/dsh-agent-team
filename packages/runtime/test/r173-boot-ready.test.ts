/**
 * r173-boot-ready.test.ts — R173 (issue #838, boot-readiness race).
 *
 * THE DEFECT (measured in the r169 tag-world fleet): `team.create` issued
 * while the host's boot has not settled yet (`readiness() === 'starting'`)
 * is refused IMMEDIATELY with the frozen BP-G `internal-error` envelope
 * (`details.reason = 'runtime-not-ready'`). The operator reads "creation
 * failed"; the SAME root, retried a few seconds later, succeeds
 * (`.artifacts/r169/fleet/evidence/r169-w-b1/readiness-race-summary.json`:
 * first attempt refused at boot+0ms, the same-root retry admitted at
 * boot+~1s).
 *
 * THE FIX (BP-G preserved): the gate gets a BOUNDED wait on the host's
 * boot-settled signal while the state is `starting`. A call that arrives
 * during the boot window is served once readiness reaches `ready`; a call
 * whose bound expires (or whose boot fails) still gets the SAME frozen
 * envelope the gate produced before the fix — no new wire code, no protocol
 * bump, no contract change.
 *
 * This arms the REAL `createS6RemoteRegistration` gate over the REAL
 * production dispatcher (only the `teamCreateEmbeddedWork` backing port is a
 * double, the same "real dispatcher + simulated port" pattern as
 * `t12h4-s6-fail-closed.test.ts`). The wait uses a test-owned deferred so
 * the boot window is deterministic (no wall-clock sleeps in the assertions).
 *
 * Runner note: the repo shim forbids async `it()` bodies — every async
 * scenario runs at module level (top-level await); the `it` bodies are pure
 * synchronous assertions.
 *
 * @module @dsh-agent-team/runtime/test/r173-boot-ready
 */
import { describe, expect, it } from 'vitest'

import { createS6RemoteRegistration } from '../src/plugin/s6-remote.js'
import type { S6RemotePorts, RemoteReadiness } from '../src/plugin/s6-remote.js'
import type { ServerPrincipalDerivation } from '../src/plugin/types.js'
import { REMOTE_CONTRACT_VERSION } from '../../remote/src/index.js'

const ROOT = 'session-r173-boot-ready'
const BLUEPRINT = 'r173-boot-ready'

/** The exact request the GUI sends for a v1 `team.create`. */
const CREATE_PAYLOAD = {
  version: REMOTE_CONTRACT_VERSION,
  params: { rootSessionId: ROOT, blueprintId: BLUEPRINT },
}

/** The value the simulated root binding returns for a fresh create. */
const CREATE_VALUE = {
  path: 'fresh-root',
  durable: null,
  bind: { requested: 'fresh-root', bound: true, installed: true },
}

/** One registration mount over the real production dispatcher. */
function mount(options: {
  state: () => RemoteReadiness
  wait?: () => Promise<void>
  waitTimeoutMs?: number
}): {
  handler: (endpoint: string, payload: unknown) => Promise<Record<string, unknown>>
  created: string[]
} {
  const created: string[] = []
  const ports = {
    teamCreateEmbeddedWork: {
      async create(rootSessionId: string) {
        created.push(rootSessionId)
        return CREATE_VALUE
      },
    },
  } as unknown as S6RemotePorts
  // `team.create` carries no principal claim; a trip-wire proves it.
  const noPrincipal = (() => {
    throw new Error('r173 guard: principal derivation must not run for team.create')
  }) as ServerPrincipalDerivation
  const registration = createS6RemoteRegistration(
    ports,
    noPrincipal,
    undefined,
    options.state,
    undefined,
    undefined,
    undefined,
    options.wait,
    options.waitTimeoutMs,
  )
  let handler: ((endpoint: string, payload: unknown) => Promise<Record<string, unknown>>) | undefined
  registration({
    rpc: {
      handle: (
        _channel: string,
        next: (endpoint: string, payload: unknown) => Promise<Record<string, unknown>>,
      ) => {
        handler = next
        return () => {}
      },
    },
  } as never)
  if (handler === undefined) throw new Error('r173 guard: the registration did not mount a handler')
  return { handler, created }
}

const scenario: {
  booted?: Record<string, unknown>
  bootedCreated?: string[]
  bootedState?: RemoteReadiness
  timedOut?: Record<string, unknown>
  baseline?: Record<string, unknown>
} = {}

// (1) THE DEFECT ARM — a create arrives while `starting`; the boot settles
// shortly after; the SAME call must be ADMITTED (not refused). RED before the
// fix: the gate answers `internal-error`/`runtime-not-ready` immediately.
{
  let state: RemoteReadiness = 'starting'
  const { handler, created } = mount({
    state: () => state,
    // The host's boot-settled signal: the deferred resolves when the live
    // boot settles, exactly like host.ts's readinessSettled deferred.
    wait: async () => {
      await new Promise((resolve) => setTimeout(resolve, 25))
      state = 'ready'
    },
    waitTimeoutMs: 2_000,
  })
  scenario.booted = await handler('team.create', CREATE_PAYLOAD)
  scenario.bootedCreated = created
  scenario.bootedState = state
}

// (2) THE FAILURE-PATH ARM — the boot NEVER settles. After the bound expires
// the gate must answer the SAME frozen envelope it answered before the fix.
{
  const { handler } = mount({
    state: () => 'starting',
    wait: () => new Promise<void>(() => {}),
    waitTimeoutMs: 40,
  })
  scenario.timedOut = await handler('team.create', CREATE_PAYLOAD)

  // The byte-for-byte baseline: the pre-fix registration (no wait hook at all)
  // over the same state / ports / payload.
  const legacy = mount({ state: () => 'starting' })
  scenario.baseline = await legacy.handler('team.create', CREATE_PAYLOAD)
}

describe('R173 — a boot-time team.create waits for readiness instead of failing', () => {
  it('B1: a team.create that arrives while starting is ADMITTED once the boot settles', () => {
    expect(scenario.booted!['ok']).toBe(true)
    const value = scenario.booted!['value'] as Record<string, unknown>
    const data = value['data'] as Record<string, unknown>
    expect(data['path']).toBe('fresh-root')
    // The backing port ran exactly once — the SAME request was served.
    expect(scenario.bootedCreated).toEqual([ROOT])
    expect(scenario.bootedState).toBe('ready')
  })

  it('B2: when the readiness bound expires the frozen envelope is UNCHANGED', () => {
    const error = scenario.timedOut!['error'] as Record<string, unknown>
    expect(scenario.timedOut!['ok']).toBe(false)
    expect(error['code']).toBe('internal-error')
    expect((error['details'] as Record<string, unknown>)['reason']).toBe('runtime-not-ready')
    expect(String(error['message']).includes("state: starting")).toBe(true)
    // Byte-identical to the pre-fix gate's reply for the same request.
    expect(JSON.stringify(scenario.timedOut)).toBe(JSON.stringify(scenario.baseline))
  })
})
