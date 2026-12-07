import { describe, expect, it, vi } from 'vitest'
import {
  createAlpha6RootControlNotifier,
  createComposedControlNotifier,
  renderOfficerReviewWake,
} from '../alpha6/notifier.js'
import { decideAlpha6Composition } from '../alpha6/composition.js'
import { createLeaderControlNotifier } from '../control/leader-notification.js'
import type { ControlRequestRecord } from '../control/types.js'
import { createAlpha6RootRouter } from '../alpha6/root-router.js'
import type { ReviewRouting } from '../../domain/blueprint/src/index.js'

const request: ControlRequestRecord = {
  requestId: 'req-a6-pr6-1',
  rootSessionId: 'root-a6-pr6',
  kind: 'leader-approval',
  requester: { kind: 'instance', instanceId: 'worker-1' },
  subject: { kind: 'instance', instanceId: 'worker-1' },
  targetInstanceId: 'worker-1',
  toolName: 'team_delegate',
  summary: 'write ./out',
  status: 'pending',
  createdAt: 1,
} as unknown as ControlRequestRecord

const alpha = decideAlpha6Composition({
  enabled: true,
  blueprintDocumentVersion: 5,
  reviewRouting: { enabled: true, officerTemplateId: 'officer' },
  activeMemberTemplateIds: ['worker', 'officer'],
  leaderTemplateId: 'leader',
})

describe('A6-PR6 notifier composition', () => {
  it('renders a deterministic Officer wake with the dedup token and no decision', () => {
    const text = renderOfficerReviewWake(request)
    expect(text.startsWith('[team-review-wake requestId=req-a6-pr6-1]')).toBe(true)
    expect(text).toContain('team_resolve_control')
    expect(text).not.toMatch(/\ballow\b|\bdeny\b/)
    expect(renderOfficerReviewWake(request)).toBe(text)
  })

  it('alpha6 wakes ONLY the assigned Officer session', async () => {
    const legacy = createLeaderControlNotifier({ deliver: vi.fn(async () => {}) })
    const leaderNotify = vi.spyOn(legacy, 'notifyLeaderRequest')
    const wake = vi.fn(async () => {})
    const composed = createComposedControlNotifier({
      decision: alpha,
      legacy,
      wake,
      recipientSessionId: 'session-officer',
    })
    await composed.notifyLeaderRequest(request)
    expect(leaderNotify).not.toHaveBeenCalled()
    expect(wake).toHaveBeenCalledWith({
      targetSessionId: 'session-officer',
      wakeId: 'review:req-a6-pr6-1',
      text: renderOfficerReviewWake(request),
    })
  })

  it('legacy keeps the exact Leader notifier byte-identical', async () => {
    const deliver = vi.fn(async () => {})
    const legacy = createLeaderControlNotifier({ deliver })
    const wake = vi.fn(async () => {})
    const composed = createComposedControlNotifier({
      decision: { mode: 'legacy', reason: 'disabled' },
      legacy,
      wake,
      recipientSessionId: 'session-officer',
    })
    await composed.notifyLeaderRequest(request)
    expect(wake).not.toHaveBeenCalled()
    expect(deliver).toHaveBeenCalledTimes(1)
    expect((deliver.mock.calls[0] as unknown[])[0]).toMatchObject({
      rootSessionId: 'root-a6-pr6',
      requestId: 'req-a6-pr6-1',
    })
  })
})

describe('A6 root control notifier — trusted reviewer resolution', () => {
  const legRequest = {
    ...request,
    approvalCaseId: 'case-a6-root-1',
    legOrdinal: 1,
  } as ControlRequestRecord

  it('resolves the current Officer through the facts port and wakes that child session', async () => {
    const deliver = vi.fn(async () => {})
    const resolve = vi.fn(async () => ({ instanceId: 'inst-officer' }))
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: resolve,
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
    })
    await notifier.notifyLeaderRequest(legRequest)
    expect(resolve).toHaveBeenCalledWith({
      rootSessionId: 'root-a6-pr6',
      approvalCaseId: 'case-a6-root-1',
      currentLegRequestId: 'req-a6-pr6-1',
      legOrdinal: 1,
    })
    expect(deliver).toHaveBeenCalledWith('root-a6-pr6', {
      targetSessionId: 'session-officer-child',
      wakeId: 'review:req-a6-pr6-1',
      text: renderOfficerReviewWake(legRequest),
      // ROUND 84: the routed reviewer and the durable leg ride the delivery, so the governed
      // delivery fact can name exactly who was woken for which request.
      recipientInstanceId: 'inst-officer',
      requestId: 'req-a6-pr6-1',
    })
  })

  it('throws instead of falling back to the Leader when no reviewer resolves', async () => {
    const deliver = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: async () => null,
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
    })
    await expect(notifier.notifyLeaderRequest(legRequest)).rejects.toThrow(/no Leader fallback/)
    expect(deliver).not.toHaveBeenCalled()
  })
})

describe('A6 root notifier — trusted merge', () => {
  const legs = ['1', '2', '3'].map((n) => ({
    ...request,
    requestId: `req-a6-merge-${n}`,
    approvalCaseId: `case-a6-merge-${n}`,
    legOrdinal: 1,
    reviewAuthority: 'leader' as const,
  } as ControlRequestRecord))

  it('merges three delegable legs for one reviewer into ONE wake', async () => {
    const deliver = vi.fn(async (_root: string, _wake: { targetSessionId: string; wakeId: string; text: string }) => {})
    const resolve = vi.fn(async () => ({ instanceId: 'inst-officer' }))
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: resolve,
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
      readRequests: async (_root: string) => legs,
      reviewFacts: async () => ({
        reviewRouting: {
          enabled: true,
          officerTemplateId: 'officer',
          ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
          whenOfficerUnavailable: 'hold',
        },
        fixedLeaderOrHumanCategory: false,
        requiresHuman: false,
      }),
    })
    await notifier.notifyLeaderRequest(legs[0]!)
    expect(deliver).toHaveBeenCalledTimes(1)
    const wake = deliver.mock.calls[0]![1]
    expect(wake.wakeId).toBe('review:req-a6-merge-1,req-a6-merge-2,req-a6-merge-3')
    expect(wake.text).toContain('requests=3')
  })

  it('excludes a fixed Leader/Human leg from the merge', async () => {
    const deliver = vi.fn(async (_root: string, _wake: { targetSessionId: string; wakeId: string; text: string }) => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
      readRequests: async (_root: string) => legs,
      reviewFacts: async (query) => ({
        reviewRouting: {
          enabled: true,
          officerTemplateId: 'officer',
          ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
          whenOfficerUnavailable: 'hold',
        },
        fixedLeaderOrHumanCategory: query.currentLegRequestId === 'req-a6-merge-2',
        requiresHuman: false,
      }),
    })
    await notifier.notifyLeaderRequest(legs[0]!)
    expect(deliver).toHaveBeenCalledTimes(1)
    const wake = deliver.mock.calls[0]![1]
    expect(wake.wakeId).toBe('review:req-a6-merge-1,req-a6-merge-3')
  })
})

describe('A6 root notifier — coordinator seam', () => {
  const legs = ['1', '2', '3'].map((n) => ({
    ...request,
    requestId: `req-a6-latch-${n}`,
    approvalCaseId: `case-a6-latch-${n}`,
    legOrdinal: 1,
    reviewAuthority: 'leader' as const,
  } as ControlRequestRecord))

  it('hands the merged leg set to the coordinator seam once', async () => {
    const dispatchWake = vi.fn(
      async (_input: {
        reviewerInstanceId: string
        targetSessionId: string
        currentLegIds: readonly string[]
      }) => {},
    )
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver: async () => {
        throw new Error('direct delivery must not run when the latch seam exists')
      },
      dispatchWake,
      readRequests: async (_root: string) => legs,
      reviewFacts: async () => ({
        reviewRouting: {
          enabled: true,
          officerTemplateId: 'officer',
          ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
          whenOfficerUnavailable: 'hold',
        },
        fixedLeaderOrHumanCategory: false,
        requiresHuman: false,
      }),
    })
    await notifier.notifyLeaderRequest(legs[0]!)
    expect(dispatchWake).toHaveBeenCalledTimes(1)
    expect(dispatchWake.mock.calls[0]![0].currentLegIds).toEqual([
      'req-a6-latch-1',
      'req-a6-latch-2',
      'req-a6-latch-3',
    ])
  })
})

describe('A6 root notifier — exclusion laws', () => {
  const legs = ['1', '2'].map((n) => ({
    ...request,
    requestId: `req-a6-exclude-${n}`,
    approvalCaseId: `case-a6-exclude-${n}`,
    legOrdinal: 1,
    reviewAuthority: 'leader' as const,
  } as ControlRequestRecord))

  it('excludes a requiresHuman leg and a leg resolved to another reviewer', async () => {
    const deliver = vi.fn(async (_root: string, _wake: { targetSessionId: string; wakeId: string; text: string }) => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-pr6',
      resolveCurrentReviewer: async (query) =>
        query.currentLegRequestId === 'req-a6-exclude-2'
          ? { instanceId: 'inst-other-officer' }
          : { instanceId: 'inst-officer' },
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
      readRequests: async (_root: string) => legs,
      reviewFacts: async (query) => ({
        reviewRouting: {
          enabled: true,
          officerTemplateId: 'officer',
          ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
          whenOfficerUnavailable: 'hold',
        },
        fixedLeaderOrHumanCategory: false,
        requiresHuman: query.currentLegRequestId === 'req-a6-exclude-1',
      }),
    })
    await notifier.notifyLeaderRequest({
      ...request,
      requestId: 'req-a6-seed',
      approvalCaseId: 'case-a6-seed',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
    } as ControlRequestRecord)
    expect(deliver).toHaveBeenCalledTimes(1)
    expect(deliver.mock.calls[0]![1].wakeId).toBe('review:req-a6-seed')
  })
})

describe('A6 root notifier — the shared router is the recipient authority', () => {
  it('notifies the LEADER (never the Officer) when the router routes to the Leader', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({ kind: 'recipient', target: { kind: 'instance', instanceId: 'inst-leader', templateId: 'leader', routeRole: 'leader' }, reason: 'fixed Leader category' }),
      notifyLeader,
    })
    await notifier.notifyLeaderRequest({ ...request, requestId: 'req-route-leader', approvalCaseId: 'case-route-leader', legOrdinal: 1 } as ControlRequestRecord)
    expect(notifyLeader).toHaveBeenCalledTimes(1)
    expect(deliver).not.toHaveBeenCalled()
  })

  it('never lets an authored hold become a Leader decision', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({ kind: 'hold', holdReason: 'officer-availability-unconfirmed', reason: 'policy says hold' }),
      notifyLeader,
    })
    const held = {
      ...request,
      requestId: 'req-route-held',
      approvalCaseId: 'case-route-held',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
      operationToolOwner: 'dsh-agent-team',
      operationToolName: 'bash',
      perEffectRequiredAuthorities: ['leader'],
    } as ControlRequestRecord
    await expect(notifier.notifyLeaderRequest(held)).rejects.toThrow(/is hold/)
    expect(notifyLeader).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it('ISSUE #825: a HOLD invokes the onHold port BEFORE the typed refusal throws (never a decision)', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const onHold = vi.fn(async (_input: unknown) => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({ kind: 'hold', holdReason: 'officer-not-admitted', reason: 'no live Officer instance is admitted' }),
      onHold,
      notifyLeader,
    })
    const held = {
      ...request,
      requestId: 'req-route-825-held',
      approvalCaseId: 'case-route-825-held',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
      operationToolOwner: 'dsh-agent-team',
      operationToolName: 'bash',
      perEffectRequiredAuthorities: ['leader'],
    } as ControlRequestRecord
    await expect(notifier.notifyLeaderRequest(held)).rejects.toThrow(/officer-not-admitted/)
    expect(onHold).toHaveBeenCalledTimes(1)
    expect(onHold.mock.calls[0]?.[0]).toMatchObject({
      holdReason: 'officer-not-admitted',
      reason: 'no live Officer instance is admitted',
      request: expect.objectContaining({ requestId: 'req-route-825-held' }),
    })
    // A hold is a NOTICE: no Leader decision prompt and no Officer wake.
    expect(notifyLeader).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it('never sends an UNROUTABLE A6 ordinary ask to the Leader either', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({ kind: 'unroutable', reason: 'not a delegable ordinary tool ask' }),
      notifyLeader,
    })
    const a6 = {
      ...request,
      requestId: 'req-route-a6-unroutable',
      approvalCaseId: 'case-route-a6-unroutable',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
      operationToolOwner: 'dsh-agent-team',
      operationToolName: 'bash',
    } as ControlRequestRecord
    await expect(notifier.notifyLeaderRequest(a6)).rejects.toThrow(/is unroutable/)
    expect(notifyLeader).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it('delivers an UNROUTABLE legacy guard row to the Leader, not an A6 ordinary ask', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({ kind: 'unroutable', reason: 'not a delegable ordinary tool ask' }),
      notifyLeader,
    })
    const legacy = {
      ...request,
      requestId: 'req-route-legacy',
      approvalCaseId: 'case-route-legacy',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
      actionName: 'parameter-permission',
    } as ControlRequestRecord
    await notifier.notifyLeaderRequest(legacy)
    expect(notifyLeader).toHaveBeenCalledTimes(1)
    expect(deliver).not.toHaveBeenCalled()
  })

  // J06 (2026-11-11) — the measured defect, pinned.
  //
  // An Alpha.6-identified ask whose identity carry could NOT name a verified
  // tool coordinate used to satisfy the legacy carve-out (no tool owner/name,
  // and no blueprint facts were being written on this lane at all), so the
  // Leader received it by default. Once the bound-Blueprint identity is written
  // the row is provably Alpha.6's, and the typed refusal must surface instead of
  // the fallback.
  it('J06 refuses a bound-identity unroutable ask instead of falling back to the Leader', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => ({
        kind: 'unroutable',
        reason: 'operation-tool-identity-unavailable (no verified governance ToolBinding)',
      }),
      notifyLeader,
    })
    const boundNoTool = {
      ...request,
      requestId: 'req-route-a6-no-tool',
      approvalCaseId: 'case-route-a6-no-tool',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
      actionName: 'parameter-permission',
      blueprintContentHash: 'sha256-bound-identity',
      blueprintRevision: '3',
    } as ControlRequestRecord
    await expect(notifier.notifyLeaderRequest(boundNoTool)).rejects.toThrow(/operation-tool-identity-unavailable/)
    expect(notifyLeader).not.toHaveBeenCalled()
    expect(deliver).not.toHaveBeenCalled()
  })

  it('resolves a non-route wake against the REQUEST root, not the boot root', async () => {
    const deliver = vi.fn(async () => {})
    const resolve = vi.fn(async () => ({ instanceId: 'inst-officer' }))
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-boot',
      resolveCurrentReviewer: resolve,
      memberSession: (_root: string, _instanceId: string) => ({ childSessionId: 'session-officer-child' }),
      deliver,
    })
    const childRow = {
      ...request,
      rootSessionId: 'root-a6-request',
      approvalCaseId: 'case-a6-request-root',
      legOrdinal: 1,
      reviewAuthority: 'leader' as const,
    } as ControlRequestRecord
    await notifier.notifyLeaderRequest(childRow)
    expect(resolve).toHaveBeenCalledWith({
      rootSessionId: 'root-a6-request',
      approvalCaseId: 'case-a6-request-root',
      currentLegRequestId: 'req-a6-pr6-1',
      legOrdinal: 1,
    })
    expect(deliver).toHaveBeenCalledWith('root-a6-request', expect.objectContaining({ targetSessionId: 'session-officer-child' }))
  })

  it('delivers a CASE-LESS leader-approval row to the Leader instead of throwing', async () => {
    const deliver = vi.fn(async () => {})
    const notifyLeader = vi.fn(async () => {})
    const notifier = createAlpha6RootControlNotifier({
      rootSessionId: 'root-a6-route',
      resolveCurrentReviewer: async () => ({ instanceId: 'inst-officer' }),
      memberSession: () => ({ childSessionId: 'session-officer' }),
      deliver,
      route: async () => null,
      notifyLeader,
    })
    const caseLess = { ...request, requestId: 'req-route-plain', approvalCaseId: undefined, legOrdinal: undefined, kind: 'leader-approval' as const }
    await notifier.notifyLeaderRequest(caseLess as ControlRequestRecord)
    expect(notifyLeader).toHaveBeenCalledTimes(1)
    expect(deliver).not.toHaveBeenCalled()
  })
})

describe('A6 root router — real idle Officer liveness', () => {
  const routing: ReviewRouting = {
    enabled: true,
    officerTemplateId: 'officer',
    ordinaryToolApprovals: { default: 'officer', leaderExceptions: [] },
    whenOfficerUnavailable: 'hold',
  }
  const leg = {
    requestId: 'ctrl-a6-router-1',
    approvalCaseId: 'case-a6-router-1',
    legOrdinal: 1,
    status: 'pending',
    kind: 'leader-approval',
    reviewAuthority: 'leader',
    requestedEffect: 'allow',
    operationFingerprint: 'sha256:op',
    authorityScope: { kind: 'exact', path: '/tmp/a6-router' },
    reviewPayload: { authorityScope: { kind: 'exact', path: '/tmp/a6-router' } },
    operationToolOwner: 'dsh-agent-team',
    operationToolName: 'bash',
    operationOwnerTemplateId: 'worker',
    perEffectRequiredAuthorities: ['leader'],
  } as never
  const routerWith = (lifecycle: string) => createAlpha6RootRouter({
    rootSessionId: 'root-a6-router',
    routing,
    leaderTemplateId: 'leader',
    control: { readControlState: async () => ({ requests: [leg], transfers: [] } as never) },
    members: {
      list: () => [
        { instanceId: 'inst-officer', templateId: 'officer', childSessionId: 'session-child', lifecycle, rootSessionId: 'root-a6-router' },
        { instanceId: 'inst-leader', templateId: 'leader' },
      ],
    },
    fixedLeaderOrHumanCategory: () => false,
  })

  for (const lifecycle of ['CREATED', 'RUNNING', 'SETTLED'] as const) {
    it(`routes to a ${lifecycle} Officer`, async () => {
      await expect(routerWith(lifecycle).route('ctrl-a6-router-1', 'root-a6-router')).resolves.toMatchObject({
        kind: 'recipient',
        target: { kind: 'instance', instanceId: 'inst-officer', routeRole: 'officer' },
      })
    })
  }

  it('uses the CHILD root policy when its officerTemplateId differs from the boot policy', async () => {
    const childRouting: ReviewRouting = {
      ...routing,
      officerTemplateId: 'child-officer',
    }
    const router = createAlpha6RootRouter({
      rootSessionId: 'root-a6-router',
      routing,
      leaderTemplateId: 'leader',
      routingForRoot: (root) => root === 'root-child'
        ? { routing: childRouting, leaderTemplateId: 'leader' }
        : { routing, leaderTemplateId: 'leader' },
      control: {
        readControlState: async () => ({ requests: [leg], transfers: [] } as never),
      },
      members: {
        list: (root) => root === 'root-child'
          ? [
              { instanceId: 'inst-child-officer', templateId: 'child-officer', childSessionId: 'child-session', lifecycle: 'SETTLED', rootSessionId: 'root-child' },
              { instanceId: 'inst-leader', templateId: 'leader' },
            ]
          : [
              { instanceId: 'inst-boot-officer', templateId: 'officer', childSessionId: 'boot-session', lifecycle: 'SETTLED', rootSessionId: 'root-a6-router' },
              { instanceId: 'inst-leader', templateId: 'leader' },
            ],
      },
      fixedLeaderOrHumanCategory: () => false,
    })
    await expect(router.route('ctrl-a6-router-1', 'root-child')).resolves.toMatchObject({
      kind: 'recipient',
      target: { kind: 'instance', instanceId: 'inst-child-officer', routeRole: 'officer' },
    })
  })

  it('holds when the child root has no resolvable frozen policy', async () => {
    const router = createAlpha6RootRouter({
      rootSessionId: 'root-a6-router',
      routing,
      leaderTemplateId: 'leader',
      routingForRoot: () => null,
      control: { readControlState: async () => ({ requests: [leg], transfers: [] } as never) },
      members: { list: () => [] },
      fixedLeaderOrHumanCategory: () => false,
    })
    await expect(router.route('ctrl-a6-router-1', 'root-child')).resolves.toMatchObject({
      kind: 'hold',
      holdReason: 'config-invalid',
    })
  })

  it('holds when the only Officer is ARCHIVED', async () => {
    await expect(routerWith('ARCHIVED').route('ctrl-a6-router-1')).resolves.toMatchObject({ kind: 'hold' })
  })
})

describe('ISSUE #861 — the hold notice must not over-claim (round 194)', () => {
  const heldRequest = {
    ...request,
    requestId: 'req-861-hold',
    toolName: 'bash',
    approvalCaseId: 'case-861-hold',
  } as unknown as ControlRequestRecord

  it('still says the notice decides nothing, but no longer says the request cannot be decided', async () => {
    const { renderLeaderReviewHoldNotice } = await import('../alpha6/notifier.js')
    const text = renderLeaderReviewHoldNotice({
      request: heldRequest,
      holdReason: 'officer-availability-unconfirmed',
      reason: 'the admitted Officer row is missing',
    })
    // The notice's own authority: it grants and refuses nothing.
    expect(text).toContain('[team-review-hold requestId=req-861-hold]')
    // ISSUE #868 — the provenance envelope is still the EXACT first line, and
    // the compact summary is the second one (above the collapsed card's fold).
    const lines = text.split('\n')
    expect(text.startsWith('[team-review-hold requestId=req-861-hold]')).toBe(true)
    expect(lines[0]).toBe('[team-review-hold requestId=req-861-hold]')
    expect(lines[1]).toBe('hold=officer-availability-unconfirmed · request=req-861-hold · tool=bash')
    // ...and the previously asserted detailed content is still present below it.
    expect(text).toContain('requestId: req-861-hold')
    expect(text).toContain('hold: officer-availability-unconfirmed')
    expect(text).toContain('reason: the admitted Officer row is missing')
    expect(text).toContain('approvalCase: case-861-hold')
    expect(text).toContain('tool: bash')
    expect(text).toContain('this is a NOTICE, not an approval request')
    expect(text).toContain('grants and refuses nothing by itself')
    // The durable request stays open and a human may decide it — the release
    // contract's only decision for the hold lane (RELEASE-NOTES-0.1.6 §15).
    expect(text).toContain('team_list_pending_control')
    expect(text).toContain('team_resolve_control')
    expect(text).toContain('decider.kind=human')
    // The over-claim that issue #861 was filed against must not come back.
    expect(text).not.toContain('nothing may be')
    expect(text).not.toContain('clears only when routing can name a reviewer')
  })

  it('renders a TERMINAL counterpart naming the durable decision row (round 200)', async () => {
    const { renderLeaderReviewHoldResolvedNotice } = await import('../alpha6/notifier.js')
    const text = renderLeaderReviewHoldResolvedNotice({
      request: heldRequest,
      decision: {
        requestId: 'req-861-hold',
        decision: 'allow',
        decider: { kind: 'human', humanId: 'owner' },
        requestSequence: 7,
        decisionSequence: 9,
        createdAt: '2026-12-07T09:30:00Z',
        note: 'human resolved the held request',
        scope: {
          rootSessionId: 'root-a6-router',
          subject: { kind: 'instance', instanceId: 'inst-child-officer' },
          actionName: 'write-file',
          correlation: 'corr-861',
        },
      } as never,
    })
    // It is a NOTICE: it names the authority instead of acting as one.
    expect(text).toContain('[team-review-hold-resolved requestId=req-861-hold]')
    // ISSUE #868 — exact provenance envelope first, the decisive summary second,
    // so decision/decider/sequence/time survive the collapsed turn-trigger card.
    const lines = text.split('\n')
    expect(text.startsWith('[team-review-hold-resolved requestId=req-861-hold]')).toBe(true)
    expect(lines[0]).toBe('[team-review-hold-resolved requestId=req-861-hold]')
    expect(lines[1]).toBe(
      'decision=allow · decider=human:owner · decisionSequence=9 · decidedAt=2026-12-07T09:30:00Z',
    )
    expect(lines[1]).toContain('decision=')
    expect(lines[1]).toContain('decider=')
    expect(lines[1]).toContain('decisionSequence=')
    expect(lines[1]).toContain('decidedAt=')
    expect(text).toContain('The review hold on this request is OVER')
    expect(text).toContain('This notice decides nothing')
    // The durable row's own identity, cross-checkable against the ledger.
    expect(text).toContain('decision: allow')
    expect(text).toContain('decider: human:owner')
    expect(text).toContain('decisionSequence: 9')
    expect(text).toContain('decidedAt: 2026-12-07T09:30:00Z')
    expect(text).toContain('note: human resolved the held request')
    expect(text).toContain('team_list_pending_control')
    // The summary line precedes the detailed lines, never replacing them.
    expect(text.indexOf('\ndecisionSequence=')).toBeLessThan(text.indexOf('\ndecisionSequence: '))
    // Never a stale "still on hold" claim.
    expect(text).not.toContain('ON HOLD')
  })

  it('a terminal notice for an instance decider names the instance, not a human', async () => {
    const { renderLeaderReviewHoldResolvedNotice } = await import('../alpha6/notifier.js')
    const text = renderLeaderReviewHoldResolvedNotice({
      request: heldRequest,
      decision: {
        requestId: 'req-861-hold',
        decision: 'deny',
        decider: { kind: 'instance', instanceId: 'inst-child-officer', role: 'officer' },
        requestSequence: 7,
        decisionSequence: 10,
        createdAt: '2026-12-07T09:31:00Z',
        terminalReason: 'reviewer-unavailable',
        scope: {
          rootSessionId: 'root-a6-router',
          subject: { kind: 'instance', instanceId: 'inst-child-officer' },
          actionName: 'write-file',
          correlation: 'corr-861',
        },
      } as never,
    })
    expect(text).toContain('decider: instance:inst-child-officer')
    // ISSUE #868 — the compact summary carries the SAME instance decider value.
    expect(text.split('\n')[1]).toBe(
      'decision=deny · decider=instance:inst-child-officer · decisionSequence=10 · decidedAt=2026-12-07T09:31:00Z',
    )
    expect(text).toContain('terminalReason: reviewer-unavailable')
    expect(text).toContain('approvalCase: case-861-hold')
    expect(text).toContain('tool: bash')
  })

  it('the rendering is deterministic and carries the typed hold reason', async () => {
    const { renderLeaderReviewHoldNotice } = await import('../alpha6/notifier.js')
    const input = {
      request: heldRequest,
      holdReason: 'officer-not-admitted' as const,
      reason: 'no live Officer instance is admitted',
      currentLegId: 'leg-1',
    }
    const first = renderLeaderReviewHoldNotice(input)
    expect(renderLeaderReviewHoldNotice(input)).toBe(first)
    // ISSUE #868 — the summary stays one line and greppable.
    expect(first.split('\n')[1]).toBe('hold=officer-not-admitted · request=req-861-hold · tool=bash')
    expect(first).toContain('hold: officer-not-admitted')
    expect(first).toContain('reason: no live Officer instance is admitted')
    expect(first).toContain('leg: leg-1')
    expect(first).toContain('approvalCase: case-861-hold')
  })
})
