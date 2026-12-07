/**
 * issue #871 — the work-unit / messaging liveness receipts.
 *
 * The live-trial defect this file pins, facet by facet:
 *
 *  - FACET 1 (`team_collect` could not tell WORKING from WEDGED): a member
 *    stuck in a dead LLM stream (`pi-ai stream idle timeout after 300000ms`)
 *    was reported as `{status:'running', resumePossible:true, admittedAt}` and
 *    nothing more. The child session's own log knew (`step/start` with no
 *    `step/end`, an `llm/retry` failure) — this suite pins the read that
 *    surfaces `lastActivityAt` / `lastActivityKind` / `lastStepFailure` /
 *    `stalledForMs`, and pins that the read stays honest: no liveness port,
 *    no live handle, no clock ⇒ no fabricated fields, and a TERMINAL unit
 *    never consults the live peek at all.
 *
 *  - FACET 2 (`delivered` hid "queued behind a turn that may never end"):
 *    `queuedBehindOpenTurn` shipped earlier; this round adds the queue INDEX
 *    at acceptance and the explicit consequence `visibleAfterTurnEnd`, and
 *    this suite pins both at the REAL glue boundary (a running recipient ⇒
 *    `{queuedAtIndex: 0, visibleAfterTurnEnd: true}`; an idle recipient ⇒ no
 *    index and `false`).
 *
 *  - FACET 3 (a drop silently ate the queued input): when the residency is
 *    dropped, the entries still queued behind the open turn used to vanish —
 *    upstream logged `agent/inbox/spliced {removedCount, outcome:'canceled'}`
 *    and the sender heard NOTHING. This suite pins the structured receipt
 *    (`outcome:'canceled'` + `removedCount` + the send's `requestToken`) and
 *    the model-visible notice delivered to the team root.
 *
 * House pattern: async world construction at the top level (one block per
 * scenario, destroyed in `finally`), every `it` synchronous over captured
 * constants.
 *
 * @module @dsh-agent-team/runtime/test/i871-work-liveness
 */

import { describe, expect, it } from 'vitest'
import { LEADER_INSTANCE_ID } from '../../contracts/src/index.js'
import type { TeamDomainRepositories } from '../../storage/repositories/index.js'
import type { WorkLivenessPort } from '../admission/types.js'
import { scanWorkStatus } from '../action-router/work-execution.js'
import {
  createRelayInputRegistry,
  formatInboxDiscardedNotice,
  MESSAGE_DISCARDED_ENVELOPE,
} from '../src/plugin/vnext/inbox-discard-receipt.mjs'
import {
  createWorkLivenessReader,
  deriveWorkLiveness,
} from '../src/plugin/vnext/work-liveness.mjs'
import {
  createLiveWorld,
  removeFixtureHome,
  withDshHome,
  writeDurableFixture,
  WORKTREE_ROOT,
} from './t12a-live-bridge.mjs'
import { destroyDir, scratchDir } from '../../testkit/fault-injection/file-seam.mjs'

const NOW = '2026-12-08T01:00:00.000Z'

// ══ facet 1 — the projection (durable facts + live peek) ══

/** The minimal ledger read surface `scanWorkStatus` uses. */
function repositoriesWith(facts: readonly object[]): TeamDomainRepositories {
  return { ledger: { list: () => facts } } as unknown as TeamDomainRepositories
}

const ROOT = 'session-i871-projection-root'

const admittedFact = (requestToken: string, extra: Record<string, unknown> = {}) => ({
  schemaVersion: 2,
  sequence: 1,
  rootSessionId: ROOT,
  factType: 'team-work-admitted',
  createdAt: '2026-12-08T00:20:00.000Z',
  payload: {
    action: 'delegate',
    targetInstanceId: 'inst-worker',
    childSessionId: 'session-i871-child',
    requestToken,
    at: '2026-12-08T00:20:00.000Z',
    ...extra,
  },
})

// The terminal fact is the member lifecycle's SETTLED transition (the
// `member-lifecycle-changed` fact), NOT a separate `team-work-settled` type:
// the business status is served only from its CCR-5 persisted `memberResult`.
const settledFact = (requestToken: string, memberResult: object) => ({
  schemaVersion: 2,
  sequence: 2,
  rootSessionId: ROOT,
  factType: 'member-lifecycle-changed',
  createdAt: '2026-12-08T00:30:00.000Z',
  payload: {
    instanceId: 'inst-worker',
    requestToken,
    to: 'SETTLED',
    memberResult,
    at: '2026-12-08T00:30:00.000Z',
  },
})

/** A liveness port double that records its calls. */
function livenessPort(snapshot: object | undefined) {
  const calls: object[] = []
  const port: WorkLivenessPort = {
    inspect(args) {
      calls.push(args)
      return snapshot as never
    },
  }
  return { port, calls }
}

let projectionRunningWithLiveness: ReturnType<typeof scanWorkStatus>
let projectionNoPort: ReturnType<typeof scanWorkStatus>
let projectionTerminal: ReturnType<typeof scanWorkStatus>
let projectionPortCallsForTerminal = 0
{
  const facts = [admittedFact('i871-running'), settledFact('i871-done', { requestToken: 'i871-done', status: 'succeeded', summary: 'ok' })]
  const unreachable = livenessPort({ lastActivityAt: '2026-12-08T00:59:00.000Z' })
  projectionTerminal = scanWorkStatus(repositoriesWith(facts), ROOT, ['i871-done'], {
    liveness: unreachable.port,
    now: () => NOW,
  })
  projectionPortCallsForTerminal = unreachable.calls.length

  const live = livenessPort({
    lastActivityAt: '2026-12-08T00:40:00.000Z',
    lastActivityKind: 'step/start',
    lastStepFailure: {
      code: 'LLM_STREAM_IDLE_TIMEOUT',
      message: 'pi-ai stream idle timeout after 300000ms',
      at: '2026-12-08T00:40:00.000Z',
    },
  })
  projectionRunningWithLiveness = scanWorkStatus(repositoriesWith(facts), ROOT, ['i871-running'], {
    liveness: live.port,
    now: () => NOW,
  })
  // capture what the projection told the port (the durable identifiers)
  ;(globalThis as Record<string, unknown>)['__i871PortArgs'] = live.calls

  projectionNoPort = scanWorkStatus(repositoriesWith(facts), ROOT, ['i871-running'], { now: () => NOW })
}

// ══ facet 1 — the live reader (pure derivation + the live-handle peek) ══

const timeoutEvents = [
  { type: 'turn/start', seq: 1, time: Date.parse('2026-12-08T00:24:00.000Z'), data: { turn: 1 } },
  { type: 'step/start', seq: 2, time: Date.parse('2026-12-08T00:25:00.000Z'), data: { turn: 1, step: 1 } },
  {
    type: 'llm/retry',
    seq: 3,
    time: Date.parse('2026-12-08T00:30:00.000Z'),
    data: {
      turn: 1,
      step: 1,
      provider: 'pi-ai',
      retry: 1,
      failure: { code: 'LLM_STREAM_IDLE_TIMEOUT', message: 'pi-ai stream idle timeout after 300000ms' },
    },
  },
]

const derivedWedged = deriveWorkLiveness(timeoutEvents)
const derivedRecovered = deriveWorkLiveness([
  ...timeoutEvents,
  { type: 'step/end', seq: 4, time: Date.parse('2026-12-08T00:31:00.000Z'), data: { turn: 1, step: 1 } },
])
const derivedTurnError = deriveWorkLiveness([
  { type: 'step/start', seq: 1, time: Date.parse('2026-12-08T00:20:00.000Z'), data: { turn: 1, step: 1 } },
  {
    type: 'turn/end',
    seq: 2,
    time: Date.parse('2026-12-08T00:21:00.000Z'),
    data: { turn: 1, reason: { kind: 'error', error: { code: 'LLM_ABORTED', message: 'stream aborted' } } },
  },
])
const derivedEmpty = deriveWorkLiveness([])
const derivedUndefined = deriveWorkLiveness(undefined)

let readerReadsChildSession: ReturnType<ReturnType<typeof createWorkLivenessReader>['inspect']>
let readerCallCount = 0
{
  const liveAgents = new Map<string, unknown>([
    [
      'session-i871-child',
      { agent: { session: { ownEvents: () => { readerCallCount += 1; return timeoutEvents } } } },
    ],
    ['session-i871-throwing', { agent: { session: { ownEvents: () => { throw new Error('teardown race') } } } }],
    ['session-i871-no-events', { agent: { session: {} } }],
  ])
  const reader = createWorkLivenessReader({ liveAgents: liveAgents as never })
  readerReadsChildSession = reader.inspect({
    rootSessionId: ROOT,
    childSessionId: 'session-i871-child',
    admittedAt: '2026-12-08T00:20:00.000Z',
  })
  const reads = {
    missingSession: reader.inspect({ rootSessionId: ROOT, childSessionId: 'session-i871-absent' }),
    noChildId: reader.inspect({ rootSessionId: ROOT, instanceId: 'inst-worker' }),
    throwing: reader.inspect({ rootSessionId: ROOT, childSessionId: 'session-i871-throwing' }),
    noOwnEvents: reader.inspect({ rootSessionId: ROOT, childSessionId: 'session-i871-no-events' }),
  }
  ;(globalThis as Record<string, unknown>)['__i871ReaderReads'] = reads
}

// ══ facet 2 + 3 — the REAL glue boundary (acceptance + residency drop) ══

const WORLD_ROOT = 'session-i871-glue-root'
const WORLD_MEMBER = {
  instanceId: 'inst-i871worker',
  templateId: 't12a-worker',
  label: 'i871-worker',
  childSessionId: 'session-child-i871-w1',
}

destroyDir(scratchDir('i871-glue'))
const world = await createLiveWorld({
  rootSessionId: WORLD_ROOT,
  members: [
    {
      childSessionId: WORLD_MEMBER.childSessionId,
      instanceId: WORLD_MEMBER.instanceId,
      templateId: WORLD_MEMBER.templateId,
    },
  ],
  teamSession: {
    rootSessionId: WORLD_ROOT,
    sessionId: WORLD_ROOT,
    blueprintId: 'team.t12a',
    generation: 1,
  },
  configOverrides: { mcpServer: null },
  // issue #871: the child's scripted session log (the liveness read's input).
  // The bridge forwards `options.agents` verbatim into the agents double, so
  // the log rides there (`options.sessionEvents[sessionId]`).
  agents: { sessionEvents: { [WORLD_MEMBER.childSessionId]: timeoutEvents } },
})

let idleLanding: Record<string, unknown> | undefined
let runningLanding: Record<string, unknown> | undefined
let glueLiveness: ReturnType<typeof world.binding.workLiveness.inspect>
let droppedReceipts: readonly Record<string, unknown>[] = []
let noticeTexts: string[] = []
let droppedFlag: unknown
let routeDrop: Record<string, unknown> | undefined
const GLUE_HOME = `${WORKTREE_ROOT}/.tmp-i871-glue-home`
try {
  // The member must be a LIVE resident (the liveness peek and the discard
  // receipt both read the in-process handle): the durable fixture stands in
  // for the on-disk session, and the cold resume is exactly the production
  // path a first `team_send_message` takes.
  await withDshHome(GLUE_HOME, async () => {
    await world.binding.boot()
    writeDurableFixture(GLUE_HOME, WORLD_MEMBER.childSessionId)
    await world.binding.ensureLiveAgent(WORLD_MEMBER.childSessionId)

    // (a) the IDLE acceptance: accepted, no queue index, not hidden behind a turn.
    idleLanding = (await world.binding.sessionInput.submitAttributedInput({
      sessionId: WORLD_MEMBER.childSessionId,
      text: 'idle ping',
      deliveryMode: 'direct',
      attribution: {
        kind: 'team-relay',
        fromInstanceId: LEADER_INSTANCE_ID,
        intendedForInstanceId: WORLD_MEMBER.instanceId,
        correlation: { requestToken: 'tok-i871-idle', factSequence: 1 },
      },
    })) as Record<string, unknown> | undefined

    // The recipient's next turn CLAIMS that entry (upstream `send` splices it
    // out of `nextTurn` at turn start) — the double models the claim by
    // emptying the queue, so the later drop cannot see it any more.
    const handle = world.agents.handles.get(WORLD_MEMBER.childSessionId)
    if (handle === undefined) throw new Error('issue #871: the member was not resident after the resume')
    handle.agent.inbox.nextTurn.length = 0
    handle.agent.status = 'running'

    // (b) the RUNNING recipient: the acceptance reports the queue position and
    //     the explicit "your model cannot see this yet" consequence.
    runningLanding = (await world.binding.sessionInput.submitAttributedInput({
      sessionId: WORLD_MEMBER.childSessionId,
      text: 'queued ping',
      deliveryMode: 'direct',
      attribution: {
        kind: 'team-relay',
        fromInstanceId: LEADER_INSTANCE_ID,
        intendedForInstanceId: WORLD_MEMBER.instanceId,
        correlation: { requestToken: 'tok-i871-queued', factSequence: 2 },
      },
    })) as Record<string, unknown> | undefined

    // (c) the live liveness peek over the resident (the REAL map), reading the
    //     scripted child session log the double's `ownEvents()` serves.
    glueLiveness = world.binding.workLiveness.inspect({
      rootSessionId: WORLD_ROOT,
      childSessionId: WORLD_MEMBER.childSessionId,
    })

    // (d) the residency drop: the still-queued relay input becomes a
    //     structured discard receipt, and the sender (the team root) gets the
    //     model-visible notice.
    droppedFlag = world.binding.residency.dropResidency(WORLD_MEMBER.childSessionId)
    droppedReceipts = world.binding.discardedRelayInputs(WORLD_MEMBER.childSessionId)
    // (e) the ROUTE-facing teardown (the async `dropResidency` binding) must
    //     produce the SAME receipt: the binding declares `discardedInputs`, and
    //     a promise kept on only one of the two drop paths is a lie to callers.
    await world.binding.ensureLiveAgent(WORLD_MEMBER.childSessionId)
    const routeHandle = world.agents.handles.get(WORLD_MEMBER.childSessionId)
    if (routeHandle === undefined) throw new Error('issue #871: the member was not resident for the route drop')
    routeHandle.agent.inbox.nextTurn.length = 0
    routeHandle.agent.status = 'running'
    await world.binding.sessionInput.submitAttributedInput({
      sessionId: WORLD_MEMBER.childSessionId,
      text: 'route-drop ping',
      deliveryMode: 'direct',
      attribution: {
        kind: 'team-relay',
        fromInstanceId: LEADER_INSTANCE_ID,
        intendedForInstanceId: WORLD_MEMBER.instanceId,
        correlation: { requestToken: 'tok-i871-route-drop', factSequence: 3 },
      },
    })
    routeDrop = (await world.binding.dropResidency(WORLD_MEMBER.childSessionId)) as Record<string, unknown>

    // let the (best-effort, fire-and-forget) notice delivery settle
    for (let attempt = 0; attempt < 40; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5))
      noticeTexts = world.records.followups
        .filter((entry: { sessionId: string }) => entry.sessionId === WORLD_ROOT)
        .map((entry) => {
          const message = entry.message as { readonly content?: readonly { readonly text?: string }[] }
          return message.content?.[0]?.text ?? ''
        })
        .filter((text: string) => text.startsWith(`[${MESSAGE_DISCARDED_ENVELOPE}`))
      if (noticeTexts.length > 0) break
    }
  })
  ;(globalThis as Record<string, unknown>)['__i871DroppedFlag'] = droppedFlag
} finally {
  destroyDir(scratchDir('i871-glue'))
  removeFixtureHome(GLUE_HOME)
}

// ══ the assertions ══

describe('issue #871 facet 1 — team_collect surfaces liveness of a running unit', () => {
  it('reports the live last activity, its kind, the standing failure and the stall duration', () => {
    expect(projectionRunningWithLiveness).toHaveLength(1)
    const entry = projectionRunningWithLiveness[0]!
    expect(entry.status).toBe('running')
    expect(entry.admittedAt).toBe('2026-12-08T00:20:00.000Z')
    expect(entry.lastActivityAt).toBe('2026-12-08T00:40:00.000Z')
    expect(entry.lastActivityKind).toBe('step/start')
    expect(entry.lastStepFailure).toEqual({
      code: 'LLM_STREAM_IDLE_TIMEOUT',
      message: 'pi-ai stream idle timeout after 300000ms',
      at: '2026-12-08T00:40:00.000Z',
    })
    // now (01:00) - lastActivityAt (00:40) = 20 minutes
    expect(entry.stalledForMs).toBe(20 * 60 * 1000)
  })

  it('tells the liveness port the durable identifiers of the unit', () => {
    const calls = (globalThis as Record<string, unknown>)['__i871PortArgs'] as Record<string, unknown>[]
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      rootSessionId: ROOT,
      instanceId: 'inst-worker',
      childSessionId: 'session-i871-child',
      admittedAt: '2026-12-08T00:20:00.000Z',
    })
  })

  it('invents nothing without a liveness port (the pre-fix durable-only read still works)', () => {
    const entry = projectionNoPort[0]!
    expect(entry.status).toBe('running')
    expect(entry.admittedAt).toBe('2026-12-08T00:20:00.000Z')
    expect(entry.lastActivityAt).toBeUndefined()
    expect(entry.lastActivityKind).toBeUndefined()
    expect(entry.lastStepFailure).toBeUndefined()
    // no live activity observed ⇒ the durable admission time is the fallback
    expect(entry.stalledForMs).toBe(40 * 60 * 1000)
  })

  it('never consults the live peek for a TERMINAL unit (the settlement is the answer)', () => {
    expect(projectionPortCallsForTerminal).toBe(0)
    const entry = projectionTerminal[0]!
    expect(entry.status).toBe('succeeded')
    expect(entry.settledAt).toBe('2026-12-08T00:30:00.000Z')
    expect(entry.lastActivityAt).toBeUndefined()
    expect(entry.lastStepFailure).toBeUndefined()
  })
})

describe('issue #871 facet 1 — the live derivation (the child session log)', () => {
  it('reads the newest event as the last activity, with its kind', () => {
    expect(derivedWedged?.lastActivityAt).toBe('2026-12-08T00:30:00.000Z')
    expect(derivedWedged?.lastActivityKind).toBe('llm/retry')
  })

  it('reports the standing llm/retry failure with the provider message', () => {
    expect(derivedWedged?.lastStepFailure).toEqual({
      code: 'LLM_STREAM_IDLE_TIMEOUT',
      message: 'pi-ai stream idle timeout after 300000ms',
      at: '2026-12-08T00:30:00.000Z',
    })
  })

  it('does NOT report a failure a later step/end already superseded', () => {
    expect(derivedRecovered?.lastStepFailure).toBeUndefined()
    expect(derivedRecovered?.lastActivityKind).toBe('step/end')
  })

  it('reads a failed turn/end as the fault too', () => {
    expect(derivedTurnError?.lastStepFailure).toEqual({
      code: 'LLM_ABORTED',
      message: 'stream aborted',
      at: '2026-12-08T00:21:00.000Z',
    })
  })

  it('returns nothing for an empty or absent log (never a fabricated snapshot)', () => {
    expect(derivedEmpty).toBeUndefined()
    expect(derivedUndefined).toBeUndefined()
  })
})

describe('issue #871 facet 1 — the live-handle reader', () => {
  it('peeks the live handle keyed by the child session id and derives the snapshot', () => {
    expect(readerReadsChildSession?.lastActivityKind).toBe('llm/retry')
    expect(readerReadsChildSession?.lastStepFailure?.code).toBe('LLM_STREAM_IDLE_TIMEOUT')
    expect(readerCallCount).toBe(1)
  })

  it('reports nothing when there is no live handle / no child id / no ownEvents / a racing teardown', () => {
    const reads = (globalThis as Record<string, unknown>)['__i871ReaderReads'] as Record<string, unknown>
    expect(reads['missingSession']).toBeUndefined()
    expect(reads['noChildId']).toBeUndefined()
    expect(reads['throwing']).toBeUndefined()
    expect(reads['noOwnEvents']).toBeUndefined()
  })
})

describe('issue #871 facet 2 — the acceptance receipt says WHEN the input becomes visible', () => {
  it('an IDLE recipient: accepted, not queued, visible immediately', () => {
    expect(idleLanding?.['inboxTarget']).toBe('next-turn')
    expect(idleLanding?.['recipientStatusAtAcceptance']).toBe('idle')
    expect(idleLanding?.['queuedBehindOpenTurn']).toBe(false)
    expect(idleLanding?.['visibleAfterTurnEnd']).toBe(false)
    expect(idleLanding?.['queuedAtIndex']).toBeUndefined()
  })

  it('a RUNNING recipient: queued behind the open turn, at a known index, visible only after it ends', () => {
    expect(runningLanding?.['recipientStatusAtAcceptance']).toBe('running')
    expect(runningLanding?.['queuedBehindOpenTurn']).toBe(true)
    expect(runningLanding?.['queuedAtIndex']).toBe(0)
    expect(runningLanding?.['visibleAfterTurnEnd']).toBe(true)
    // deliveryMode keeps its exact pre-#871 meaning (compat): this port is
    // called with `direct` and the receipt never re-interprets it.
    expect(runningLanding).not.toHaveProperty('deliveryMode')
  })

  it('the REAL glue liveness port reads the resident child session of the world', () => {
    expect(glueLiveness?.lastActivityKind).toBe('llm/retry')
    expect(glueLiveness?.lastStepFailure?.code).toBe('LLM_STREAM_IDLE_TIMEOUT')
  })
})

describe('issue #871 facet 3 — a residency drop receipts the discarded inbox', () => {
  it('returns a structured canceled receipt per still-queued relay input', () => {
    expect(droppedReceipts.length).toBeGreaterThanOrEqual(1)
    const queued = droppedReceipts.find((receipt) => receipt['requestToken'] === 'tok-i871-queued')
    expect(queued).toBeDefined()
    expect(queued!['outcome']).toBe('canceled')
    expect(queued!['inboxTarget']).toBe('next-turn')
    expect(queued!['recipientInstanceId']).toBe(WORLD_MEMBER.instanceId)
    expect(queued!['deliveryMode']).toBe('direct')
    expect(queued!['senderRef']).toBe(`instance:${LEADER_INSTANCE_ID}`)
    expect(queued!['senderSessionId']).toBe(WORLD_ROOT)
    expect(typeof queued!['removedCount']).toBe('number')
    expect(queued!['removedCount']).toBeGreaterThanOrEqual(1)
    expect(typeof queued!['start']).toBe('number')
  })

  it('drops the residency and tells the SENDER with the structured notice', () => {
    expect((globalThis as Record<string, unknown>)['__i871DroppedFlag']).toBe(true)
    expect(noticeTexts.length).toBeGreaterThanOrEqual(1)
    const notice = noticeTexts[0]!
    expect(notice.startsWith(`[${MESSAGE_DISCARDED_ENVELOPE} recipient=${WORLD_MEMBER.instanceId}`)).toBe(true)
    expect(notice).toContain('outcome=canceled')
    expect(notice).toContain('removedCount=')
    expect(notice).toContain('requestToken=tok-i871-queued')
    expect(notice).toContain('deliveryMode=direct')
    // the earlier `delivered` receipt's meaning is stated, not left implied
    expect(notice).toContain('never shown to the recipient')
  })

  it('keeps the same promise on the ROUTE-facing drop (the async binding)', () => {
    expect(routeDrop).toBeDefined()
    expect(routeDrop!['dropped']).toBe(true)
    expect(routeDrop!['discardedCount']).toBe(1)
    const discarded = routeDrop!['discardedInputs'] as Record<string, unknown>[]
    expect(discarded).toHaveLength(1)
    expect(discarded[0]!['requestToken']).toBe('tok-i871-route-drop')
    expect(discarded[0]!['outcome']).toBe('canceled')
    expect(discarded[0]!['inboxTarget']).toBe('next-turn')
  })
})

describe('issue #871 facet 3 — the pure registry / notice contract', () => {
  const registry = createRelayInputRegistry(8)

  it('correlates by message identity, retains only pending entries, and consumes on drop', () => {
    registry.note({
      sessionId: 's1',
      messageId: 'm1',
      requestToken: 'tok-1',
      recipientInstanceId: 'inst-a',
      deliveryMode: 'direct',
      senderRef: 'instance:inst-leader',
      senderSessionId: 'root-1',
    })
    registry.note({
      sessionId: 's1',
      messageId: 'm2',
      requestToken: 'tok-2',
      recipientInstanceId: 'inst-a',
      deliveryMode: 'mediated',
      senderRef: 'human:owner',
      senderSessionId: 'root-1',
    })
    // m1 was CLAIMED by a turn: it can no longer be discarded.
    expect(registry.retain('s1', ['m2'])).toBe(1)

    const receipts = registry.collectDropped('s1', [{ id: 'm2' }])
    expect(receipts).toHaveLength(1)
    expect(receipts[0]).toMatchObject({
      requestToken: 'tok-2',
      recipientInstanceId: 'inst-a',
      deliveryMode: 'mediated',
      senderSessionId: 'root-1',
      start: 0,
      removedCount: 1,
      outcome: 'canceled',
    })
    // consumed: a second drop has nothing to report (no duplicate receipt).
    expect(registry.collectDropped('s1', [{ id: 'm2' }])).toEqual([])
    expect(registry.size).toBe(0)
  })

  it('reports nothing when the inbox entry was never a tracked relay input', () => {
    const other = createRelayInputRegistry(8)
    other.note({
      sessionId: 's2',
      messageId: 'm1',
      requestToken: 'tok-1',
      recipientInstanceId: 'inst-a',
      deliveryMode: 'direct',
    })
    expect(other.collectDropped('s2', [{ id: 'unrelated' }])).toEqual([])
    expect(other.size).toBe(1)
  })

  it('renders the stable envelope and refuses to render an empty notice', () => {
    expect(formatInboxDiscardedNotice([])).toBeUndefined()
    const notice = formatInboxDiscardedNotice(
      [
        {
          requestToken: 'tok-9',
          recipientInstanceId: 'inst-z',
          deliveryMode: 'mediated',
          senderRef: 'human:owner',
          senderSessionId: 'root-z',
          inboxTarget: 'next-turn',
          start: 2,
          removedCount: 3,
          outcome: 'canceled',
        },
      ],
      { at: '2026-12-08T01:00:00.000Z' },
    )
    expect(notice).toContain(`[${MESSAGE_DISCARDED_ENVELOPE} recipient=inst-z removedCount=3 outcome=canceled]`)
    expect(notice).toContain('requestToken=tok-9 deliveryMode=mediated queuedAtIndex=2 sender=human:owner')
    expect(notice).toContain('at=2026-12-08T01:00:00.000Z')
  })

  it('bounds the table (oldest evicted first)', () => {
    const bounded = createRelayInputRegistry(2)
    for (const id of ['a', 'b', 'c']) {
      bounded.note({
        sessionId: 's3',
        messageId: id,
        requestToken: `tok-${id}`,
        recipientInstanceId: 'inst-a',
        deliveryMode: 'direct',
      })
    }
    expect(bounded.size).toBe(2)
    expect(bounded.pendingMessageIds('s3')).toEqual(['b', 'c'])
  })
})
