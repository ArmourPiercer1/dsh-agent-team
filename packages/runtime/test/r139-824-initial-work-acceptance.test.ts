/**
 * r139-824-initial-work-acceptance.test.ts — R139 / ISSUE #824: the
 * create-with-an-initial-task handover on a GOVERNED row.
 *
 * THE MEASURED DEFECT (issue #824). `team.create` v2 is served on a governed
 * row, but `team.admitInitialWork` was classified `agent-execution` and
 * refused with `ADMISSION_REMOTE_UNAVAILABLE`, so "create a Team with an
 * initial task" could never deliver the task. The UI's retry then created a
 * SECOND TeamSession.
 *
 * THE CONTRACT THIS FILE PINS (the acceptance boundary):
 *  1. the command is SERVED on a governed row and answers with
 *     `delivery: 'accepted'` at inbox ACCEPTANCE — it never awaits the root
 *     turn (round-83 delivery law);
 *  2. it commits the durable `team-work-admitted` + `team-root-work-delivered`
 *     pair BEFORE the acknowledgement;
 *  3. it drives the ACCEPTANCE port exactly once with the request's
 *     `(rootSessionId, requestToken)` and NEVER the awaiting legacy port;
 *  4. the identical retry is a terminal REPLAY (zero new facts, zero further
 *     port calls — the retry cannot mint a second delivery/session);
 *  5. the post-acceptance tail is detached AND drained: closing the runtime
 *     aborts it and writes a durable `team-root-work-delivery-fault` fact
 *     (accepted-but-never-ran cannot disappear silently).
 *
 * The dispatcher under test is the PRODUCTION `createS6RemotePorts` +
 * `createS6RemoteDispatcher` over a real P6-T2 TeamDomain world, with the
 * governed row's `refuseExecutionCommand` hook installed (the trip-wire
 * that must NOT fire for a delivery). Only host-boundary seams are fakes.
 *
 * Test pattern of this repo (the plain-node shim's `it` is synchronous):
 * the scenario runs at MODULE level (top-level await) and the `it` body is
 * pure synchronous assertions.
 *
 * @module @dsh-agent-team/runtime/test/r139-824-initial-work-acceptance
 */

import { describe, expect, it } from 'vitest'

import { createS6RemoteDispatcher, createS6RemotePorts } from '../src/plugin/s6-remote.js'
import type { S6RemoteOptions } from '../src/plugin/s6-remote.js'
import type { GovernanceMutationService } from '../governance/index.js'
import { createServerPrincipalDerivation } from '../src/plugin/s6-principal.js'
import { REMOTE_CONTRACT_VERSION_V2 } from '../../remote/src/index.js'
import type { RemoteResponse } from '../../remote/src/index.js'
import { createAdmitRootInitialWork } from '../action-router/index.js'
import type { RootWorkAbortChannel } from '../action-router/index.js'
import { createTeamOperationCoordinator } from '../coordination/index.js'
import { P6T2_NOW, P6T2_ROOT, createP6T2Runtime, createP6T2World } from './p6t2-helpers.js'
import { destroyP6T1World } from './p6t1-helpers.js'
import type { P6T1World } from './p6t1-helpers.js'
import {
  bindFreshTeamRoot,
  createTeamDomainWritePort,
  rehydrateColdTeamRoot,
} from '../root-binding/index.js'
import { createTeamDomainReadHandle } from '../agent-setup/binder/index.js'

const BP_ID = 'P6T2-BP'
const LEADER_ID = 'inst-leader'
/** The caller-stable work token (idempotency identity) and the prompt. */
const TOKEN = 'tok-r139-824-1'
const PROMPT = 'read the README and report one line'
/** The bound the acceptance must answer inside on the FIXED tree. */
const ACCEPT_BOUND_MS = 2000

type Dispatcher = (endpoint: string, payload: unknown) => Promise<RemoteResponse>

function succeeded(response: RemoteResponse): Record<string, unknown> {
  if (!response.ok) {
    throw new Error(`expected a success envelope, got ${JSON.stringify(response.error)}`)
  }
  return response.value.data as Record<string, unknown>
}

/** Resolve `{ timedOut: true }` when the acceptance bound elapses first. */
async function bounded<T>(promise: Promise<T>): Promise<{ timedOut: false; value: T } | { timedOut: true }> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<{ timedOut: true }>((resolve) => {
    timer = setTimeout(() => resolve({ timedOut: true }), ACCEPT_BOUND_MS)
  })
  try {
    return await Promise.race([promise.then((value) => ({ timedOut: false as const, value })), timeout])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/** A settle continuation that only completes on abort (a tail that never runs on its own). */
// The drain channel the strategy hands to `settle` is the STRUCTURAL
// `RootWorkAbortChannel` (that module is also compiled where `AbortSignal`
// does not exist); the live glue passes a real AbortSignal through it.
function neverSettling(signal?: RootWorkAbortChannel): Promise<void> {
  return new Promise<void>((_resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new Error('aborted before the root turn settled'))
      return
    }
    signal?.addEventListener('abort', () => reject(new Error('aborted before the root turn settled')), {
      once: true,
    })
  })
}

interface Capture {
  readonly createdOk: boolean
  readonly createdError: string
  readonly firstTimedOut: boolean
  readonly firstOk: boolean
  readonly firstData: Record<string, unknown>
  readonly firstError: string
  readonly secondTimedOut: boolean
  readonly secondOk: boolean
  readonly secondData: Record<string, unknown>
  readonly secondError: string
  readonly acceptingCallsAfterFirst: number
  readonly acceptingCallsAfterSecond: number
  readonly legacyCalls: number
  readonly acceptingRootIds: readonly string[]
  readonly acceptingTokens: readonly string[]
  readonly admittedAfterFirst: number
  readonly deliveredAfterFirst: number
  readonly admittedAfterSecond: number
  readonly deliveredAfterSecond: number
  readonly tripwire: readonly string[]
  readonly faultFactsAfterDrain: number
  readonly faultReasons: readonly string[]
}

async function scenario(): Promise<Capture> {
  const world: P6T1World = await createP6T2World('r139-824-acceptance', ['leader', 'worker'])
  const tripwire: string[] = []
  const acceptingRootIds: string[] = []
  const acceptingTokens: string[] = []
  let acceptingCalls = 0
  let legacyCalls = 0
  let acceptingCallsAfterFirst = 0
  let acceptingCallsAfterSecond = 0

  // R139 symbols are resolved at RUNTIME so the same file can be run against the PRE-FIX tree to
  // capture the RED baseline (issue #824: the command is refused before any handler runs).
  const actionRouter = await import('../action-router/index.js')
  const createRootWorkDetachedTails = (actionRouter as unknown as {
    readonly createRootWorkDetachedTails?: (input: {
      readonly repositories: P6T1World['domain']['repositories']
      readonly now: () => string
    }) => { readonly run: (ref: never) => void; readonly drain: () => Promise<void> }
  }).createRootWorkDetachedTails
  const faultFactType =
    (actionRouter as unknown as { readonly FACT_ROOT_WORK_DELIVERY_FAULT?: string }).FACT_ROOT_WORK_DELIVERY_FAULT ??
    'team-root-work-delivery-fault'
  const tails =
    createRootWorkDetachedTails !== undefined
      ? createRootWorkDetachedTails({ repositories: world.domain.repositories, now: () => P6T2_NOW })
      : undefined
  const admitRootInitialWork = createAdmitRootInitialWork({
    teamLocks: createTeamOperationCoordinator().chains,
    repositories: world.domain.repositories,
    environmentFacts: world.ports.environmentFacts,
    now: () => P6T2_NOW,
    // THE OLD SEAM: never resolves. If the strategy ever awaits it (the
    // pre-R139 behaviour) the request hangs past the acceptance bound.
    deliverRootWork: {
      deliverRootWork: () => {
        legacyCalls += 1
        return new Promise<void>(() => {})
      },
      // THE ACCEPTANCE SEAM: answers the handover and hands back the
      // detached settlement tail.
      deliverRootWorkAccepted: (input) => {
        acceptingCalls += 1
        acceptingRootIds.push(input.rootSessionId)
        acceptingTokens.push(input.requestToken)
        return Promise.resolve({ settle: neverSettling })
      },
    },
    ...(tails !== undefined ? { detachedTails: tails } : {}),
  })

  const unused = (): never => {
    throw new Error('this test only routes team.create / team.admitInitialWork')
  }
  const options: S6RemoteOptions = {
    rootSessionId: P6T2_ROOT,
    defaultWorkspace: 'C:/agent-team/work/r139-host',
    repositories: world.domain.repositories,
    catalog: world.catalog,
    blueprint: world.blueprint,
    leaderInstanceId: LEADER_ID,
    projection: { project: unused } as never,
    runtime: createP6T2Runtime(world),
    lifecycle: { switchState: unused } as never,
    governance: {} as unknown as GovernanceMutationService,
    mutationTransitions: () => [],
    overrideRecords: () => [],
    rootBinding: {
      bindFresh: (input) => bindFreshTeamRoot({
        teamDomain: createTeamDomainReadHandle(world.domain.repositories),
        writes: createTeamDomainWritePort(world.domain.repositories),
        surface: world.surface,
        now: () => P6T2_NOW,
        blueprintCatalog: world.catalog,
      }, input),
      rehydrateCold: (input) => rehydrateColdTeamRoot({
        teamDomain: createTeamDomainReadHandle(world.domain.repositories),
        writes: createTeamDomainWritePort(world.domain.repositories),
        surface: world.surface,
        now: () => P6T2_NOW,
        blueprintCatalog: world.catalog,
      }, input),
    },
    compatibilityFor: (() => {
      throw new Error('unused in this test')
    }) as never,
    handoff: {} as never,
    legacyInspect: unused as never,
    legacyHome: undefined,
    messaging: { sendTeamMessage: unused, recoverPendingDeliveries: unused },
    workspaceAttach: { resolvePath: unused, attachSession: unused } as never,
    admitRootInitialWork,
    principal: createServerPrincipalDerivation({
      rootSessionId: P6T2_ROOT,
      repositories: world.domain.repositories,
      leaderInstanceId: LEADER_ID,
    }),
    startRootAgent: () => Promise.resolve(),
    now: () => P6T2_NOW,
  }
  const ports = createS6RemotePorts(options)
  const dispatcher: Dispatcher = createS6RemoteDispatcher(
    ports,
    options.principal,
    undefined,
    // THE GOVERNED ROW: a per-command execution refusal. A delivery must never reach it.
    (method) => {
      tripwire.push(method)
      return {
        kind: 'deny' as const,
        code: 'ADMISSION_REMOTE_UNAVAILABLE',
        reason: `R139 trip-wire: a governed row must not refuse the work-delivery command ${method}`,
      }
    },
  )

  // The GUI-equivalent flow: create the team (v2), then hand over its initial task.
  const created = await dispatcher('team.create', {
    version: REMOTE_CONTRACT_VERSION_V2,
    params: { rootSessionId: P6T2_ROOT, blueprintId: BP_ID },
  })
  const createdOk = created.ok
  const createdError = created.ok ? '' : JSON.stringify(created.error)

  const admitParams = { rootSessionId: P6T2_ROOT, requestToken: TOKEN, prompt: PROMPT }
  const firstRun = await bounded(dispatcher('team.admitInitialWork', { version: REMOTE_CONTRACT_VERSION_V2, params: admitParams }))
  acceptingCallsAfterFirst = acceptingCalls
  const admittedAfterFirst = world.domain.repositories.ledger
    .list()
    .filter((entry) => entry.factType === 'team-work-admitted' && entry.payload['targetKind'] === 'root').length
  const deliveredAfterFirst = world.domain.repositories.ledger
    .list()
    .filter((entry) => entry.factType === 'team-root-work-delivered' && entry.payload['targetKind'] === 'root').length

  // The retry with the SAME token + payload: a terminal replay, not a second delivery.
  const secondRun = await bounded(dispatcher('team.admitInitialWork', { version: REMOTE_CONTRACT_VERSION_V2, params: admitParams }))
  acceptingCallsAfterSecond = acceptingCalls
  const admittedAfterSecond = world.domain.repositories.ledger
    .list()
    .filter((entry) => entry.factType === 'team-work-admitted' && entry.payload['targetKind'] === 'root').length
  const deliveredAfterSecond = world.domain.repositories.ledger
    .list()
    .filter((entry) => entry.factType === 'team-root-work-delivered' && entry.payload['targetKind'] === 'root').length

  // Close semantics: the detached tail is aborted + drained, and the
  // accepted-but-never-ran delivery leaves a durable FAULT fact.
  await tails?.drain()
  const faultFacts = world.domain.repositories.ledger
    .list()
    .filter((entry) => entry.factType === faultFactType)
  const faultReasons = faultFacts.map((entry) => String(entry.payload['reason']))

  const first = firstRun.timedOut ? undefined : firstRun.value
  const second = secondRun.timedOut ? undefined : secondRun.value
  const captured: Capture = {
    createdOk,
    createdError,
    firstTimedOut: firstRun.timedOut,
    firstOk: first?.ok === true,
    firstData: first?.ok === true ? succeeded(first) : {},
    firstError: first !== undefined && !first.ok ? JSON.stringify(first.error) : '',
    secondTimedOut: secondRun.timedOut,
    secondOk: second?.ok === true,
    secondData: second?.ok === true ? succeeded(second) : {},
    secondError: second !== undefined && !second.ok ? JSON.stringify(second.error) : '',
    acceptingCallsAfterFirst,
    acceptingCallsAfterSecond,
    legacyCalls,
    acceptingRootIds: [...acceptingRootIds],
    acceptingTokens: [...acceptingTokens],
    admittedAfterFirst,
    deliveredAfterFirst,
    admittedAfterSecond,
    deliveredAfterSecond,
    tripwire: [...tripwire],
    faultFactsAfterDrain: faultFacts.length,
    faultReasons,
  }
  destroyP6T1World(world)
  return captured
}

const captured = await scenario()

describe('R139 / ISSUE #824 — governed create-with-initial-task', () => {
  it('R139-824-A: create is served and the governed row does NOT refuse team.admitInitialWork', () => {
    expect(captured.createdOk).toBe(true)
    expect(captured.createdError).toBe('')
    expect(captured.tripwire).toEqual([])
  })

  it('R139-824-B: the handover answers at inbox ACCEPTANCE (delivery: accepted) inside the bound', () => {
    expect(captured.firstTimedOut).toBe(false)
    // Asserted BEFORE the ok flag so a RED baseline quotes the typed refusal.
    expect(captured.firstError).toBe('')
    expect(captured.firstOk).toBe(true)
    expect(captured.firstData['delivery']).toBe('accepted')
    expect(captured.firstData['mode']).toBe('fresh')
    expect(captured.firstData['delivered']).toBe(true)
    expect(captured.firstData['requestToken']).toBe(TOKEN)
    expect(captured.firstData['rootSessionId']).toBe(P6T2_ROOT)
  })

  it('R139-824-C: the durable two-fact pair is committed before the acknowledgement', () => {
    expect(captured.admittedAfterFirst).toBe(1)
    expect(captured.deliveredAfterFirst).toBe(1)
  })

  it('R139-824-D: the acceptance port is driven exactly once; the awaiting legacy seam is never touched', () => {
    expect(captured.acceptingCallsAfterFirst).toBe(1)
    expect(captured.legacyCalls).toBe(0)
    expect(captured.acceptingRootIds).toEqual([P6T2_ROOT])
    expect(captured.acceptingTokens).toEqual([TOKEN])
  })

  it('R139-824-E: the identical retry is a terminal replay — zero new facts, zero further port calls', () => {
    expect(captured.secondTimedOut).toBe(false)
    expect(captured.secondOk).toBe(true)
    expect(captured.secondError).toBe('')
    expect(captured.secondData['mode']).toBe('replay')
    expect(captured.secondData['delivered']).toBe(false)
    expect(captured.secondData['delivery']).toBe('accepted')
    expect(captured.acceptingCallsAfterSecond).toBe(1)
    expect(captured.admittedAfterSecond).toBe(1)
    expect(captured.deliveredAfterSecond).toBe(1)
  })

  it('R139-824-F: the detached tail is drained at close and leaves a durable delivery-fault fact', () => {
    expect(captured.faultFactsAfterDrain).toBe(1)
    expect(captured.faultReasons[0]).toContain('aborted before the root turn settled')
  })
})
