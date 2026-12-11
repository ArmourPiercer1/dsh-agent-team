/**
 * C1 (leader-approval reachability) — the `team_list_pending_control`
 * tool unit tests (plan §9.1, nine cases):
 *
 *   1. Leader + zero pending        -> empty list
 *   2. Leader + one pending         -> the exact request record is returned
 *   3. a decided request            -> excluded
 *   4. a pending user-approval      -> LISTED (A4-PR4 inversion of the
 *                                      single-carrier filter, ADR A1-11)
 *   5. a pending envelope-mutation  -> LISTED (same inversion)
 *   6. multiple requests            -> sorted by durable requestSequence
 *   7. `limit`                      -> deterministic truncation (+ flag)
 *   8. an unassigned member instance -> the normal EMPTY listing (not a
 *                                      permission error); a NON-instance
 *                                      caller keeps the typed refusal
 *   9. the read                     -> zero ledger writes, zero decisions,
 *                                      zero consumption (durable evidence)
 *  10. a case whose leg ROSED       -> listed by its CURRENT leg at the new
 *                                      carrier, once; the closed leg never
 *                                      (the A1-11 duty itself)
 *
 * World: the full tool-suite world over the P6-T4 durable world (real
 * TeamDomain over a scratch dir + real control service + the sanctioned
 * satellite set + `createTeamTools`), the P6-T6 pattern re-seeded on the
 * P6-T4 blueprint (whose member envelope admits `request-control` — the
 * P6-T6 member envelope does not). Requests are seeded through the SAME
 * durable `controlService.requestControl` authority the production
 * pre-execute path uses (the tool under test is never asked to create
 * requests).
 */

import { describe, expect, it } from 'vitest'

import { createActivityLedger } from '../../runtime/activity/index.js'
import type { ActivityLedger } from '../../runtime/activity/index.js'
import type { ActionCaller, TeamRuntime } from '../../runtime/admission/index.js'
import {
  CONTROL_DECISION_REASONS,
  CONTROL_REQUEST_KINDS,
  createControlService,
} from '../../runtime/control/index.js'
import type { ControlService } from '../../runtime/control/index.js'
import { createMessagingCoordinator } from '../../runtime/messaging/index.js'
import type { MessagingCoordinator } from '../../runtime/messaging/index.js'
import type { P6T1World } from '../../runtime/test/p6t1-helpers.js'
import { destroyP6T1World } from '../../runtime/test/p6t1-helpers.js'
import { createP6T2Runtime } from '../../runtime/test/p6t2-helpers.js'
import {
  P6T4_NOW,
  P6T4_ROOT,
  P6T4_SEEDS,
  createP6T4World,
  memberCaller,
} from '../../runtime/test/p6t4-helpers.js'
import { createTeamTools } from '../src/index.js'
import type {
  ResolvedTeamToolCaller,
  TeamToolDefinition,
  TeamToolsResult,
} from '../src/index.js'

const WORKER_ID = String(P6T4_SEEDS.worker.instanceId)
const WORKER_SESSION = String(P6T4_SEEDS.worker.childSessionId)
const LEADER_ID = 'inst-leader'
/** A NON-instance caller (the team owner) — see case 8b. */
const HUMAN_SESSION = 'c1-human-owner-session'

/** A recording fake session-input port (the P6-T6 pattern; the
 *  messaging coordinator needs it, this suite does not drive it). */
function createFakeSessionInput() {
  return {
    calls: [] as Array<{ sessionId: string; text: string }>,
    failNext: 0,
    async submitAttributedInput(input: {
      sessionId: string
      text: string
      attribution: unknown
    }): Promise<void> {
      if (this.failNext > 0) {
        this.failNext -= 1
        throw new Error('fake session input: injected fault')
      }
      this.calls.push({ sessionId: input.sessionId, text: input.text })
    },
  }
}

/** The C1 tool world (P6-T4 durable world + satellite set + tools). */
interface C1ToolWorld {
  readonly world: P6T1World
  readonly runtime: TeamRuntime
  readonly control: ControlService
  readonly messaging: MessagingCoordinator
  readonly activity: ActivityLedger
  readonly tools: readonly TeamToolDefinition[]
  findTool(name: string): TeamToolDefinition
}

/**
 * The authority point this file's operation cases are declared over (ADR A1-14,
 * A4-PR7 Task 7.0).
 *
 * An operation case must now name WHAT the approval is over, not only which
 * invocation it is: the fingerprint says the invocation, the authority scope says
 * the point, and the consumption-point re-check consumes the second one. This
 * file seeds its legs straight through `controlService.requestApprovalLeg` — the
 * same authority the production pre-execute path uses — so it carries its own
 * scope rather than inheriting one from a fixture helper.
 *
 * Nothing here EXECUTES these legs: the scenarios list them, escalate them and
 * count them. So the scope is declared to satisfy the write-time law and is never
 * asserted against; a test that starts deciding over this point must pick the
 * point on purpose, the way `a4p3-approval-case.test.ts` does.
 */
const C1_AUTHORITY_SCOPE = {
  operationClass: 'fs.write',
  matcher: { kind: 'exact', resource: 'c1-list-pending:fileA' },
} as const

type ReviewerPort = Parameters<
  typeof createControlService
>[0]['currentReviewerForTransfer']

/**
 * R153 (R149-D2): the assigned-Officer branch of the list read is only
 * reachable when the trusted reviewer port assigns a leg to the caller, so the
 * world factory takes that one port. Every pre-existing call site passes no
 * options and keeps its exact wiring (no port -> the Leader-only path).
 */
async function createC1ToolWorld(
  basename: string,
  options: { readonly currentReviewerForTransfer?: ReviewerPort } = {},
): Promise<C1ToolWorld> {
  const world = await createP6T4World(basename, ['leader', 'worker'])
  const runtime = createP6T2Runtime(world)
  const control = createControlService({
    teamDomain: world.domain,
    blueprintCatalog: world.catalog,
    externalPolicyFacts: world.ports.externalPolicyFacts,
    now: () => P6T4_NOW,
    ...(options.currentReviewerForTransfer !== undefined
      ? { currentReviewerForTransfer: options.currentReviewerForTransfer }
      : {}),
  })
  const sessionInput = createFakeSessionInput()
  const messaging = createMessagingCoordinator({
    teamRuntime: runtime,
    teamDomain: world.domain,
    sessionInput,
    now: () => P6T4_NOW,
  })
  const activity = createActivityLedger({
    teamDomain: world.domain,
    runtime,
    now: () => P6T4_NOW,
  })
  const bySession = new Map<string, ActionCaller>()
  bySession.set(P6T4_ROOT, { kind: 'instance', instanceId: LEADER_ID })
  bySession.set(WORKER_SESSION, { kind: 'instance', instanceId: WORKER_ID })
  bySession.set(HUMAN_SESSION, { kind: 'human', humanId: 'c1-human-owner' })
  const { tools } = createTeamTools({
    teamRuntime: runtime,
    controlService: control,
    messaging,
    activity,
    async resolveCaller(sessionId: string): Promise<ResolvedTeamToolCaller> {
      const caller = bySession.get(sessionId)
      if (caller === undefined) {
        throw new Error(`c1 tool world: no caller for session ${sessionId}`)
      }
      // P0: the single-root fixture world — every seeded session owns the
      // fixture root.
      return { caller, rootSessionId: String(P6T4_ROOT) }
    },
  })
  return {
    world,
    runtime,
    control,
    messaging,
    activity,
    tools,
    findTool(name: string): TeamToolDefinition {
      const tool = tools.find((candidate) => candidate.name === name)
      if (tool === undefined) {
        throw new Error(`c1 tool world: no registered tool named ${name}`)
      }
      return tool
    },
  }
}

function execFor(sessionId: string, callId = 'call-1') {
  return { callId, name: '', arguments: {}, agent: { id: sessionId } }
}

async function runTool(
  env: C1ToolWorld,
  name: string,
  args: Record<string, unknown>,
  sessionId: string,
): Promise<TeamToolsResult> {
  return await env.findTool(name).execute(args, execFor(sessionId))
}

const S = await (async () => {
  const env = await createC1ToolWorld('c1-list-pending')

  // (case 1) zero pending -> empty list, no truncation.
  const empty = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-1' },
    P6T4_ROOT,
  )

  const workerCaller: ActionCaller = { kind: 'instance', instanceId: WORKER_ID }
  async function seedLeaderApproval(correlation: string, summary?: string) {
    return env.control.requestControl({
      rootSessionId: P6T4_ROOT,
      caller: workerCaller,
      kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
      targetInstanceId: WORKER_ID,
      actionName: 'write-file',
      toolName: 'fs.write',
      correlation,
      ...(summary !== undefined ? { summary } : {}),
    })
  }

  // (case 2) one pending leader-approval -> the EXACT record surfaces.
  const one = await seedLeaderApproval('c1-corr-one')
  const single = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-2' },
    P6T4_ROOT,
  )

  // (case 3) a decided request is excluded.
  const decided = await seedLeaderApproval('c1-corr-decided')
  await env.control.resolveControl({
    rootSessionId: P6T4_ROOT,
    caller: { kind: 'instance', instanceId: LEADER_ID },
    requestId: decided.requestId,
    decision: 'allow',
  })
  const afterDecide = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-3' },
    P6T4_ROOT,
  )

  // (case 4) A4-PR4 INVERSION (ADR A1-11): a pending USER approval is now
  // INCLUDED. It was excluded by a carrier filter (`kind ===
  // 'leader-approval'`), not by an authority rule — nothing about the row
  // changed, the list's filter did. The Leader can see that a Human User is
  // the resolver (`kind`/`reviewAuthority` ride on the record) without being
  // able to decide it itself, which the service's closed resolver roles
  // enforce; hiding the wait entirely left the operation blocked with nobody
  // on the discovery surface able to say why.
  await env.control.requestControl({
    rootSessionId: P6T4_ROOT,
    caller: workerCaller,
    kind: CONTROL_REQUEST_KINDS.USER_APPROVAL,
    targetInstanceId: WORKER_ID,
    actionName: 'write-file',
    toolName: 'fs.write',
    correlation: 'c1-corr-user',
  })
  const userPending = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-4' },
    P6T4_ROOT,
  )

  // (case 5) A4-PR4 INVERSION (ADR A1-11): same for ENVELOPE-MUTATION — the
  // list is no longer a single-carrier list.
  await env.control.requestControl({
    rootSessionId: P6T4_ROOT,
    caller: workerCaller,
    kind: CONTROL_REQUEST_KINDS.ENVELOPE_MUTATION,
    targetInstanceId: WORKER_ID,
    actionName: 'update-envelope',
    correlation: 'c1-corr-envelope',
  })
  const envelopePending = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-5' },
    P6T4_ROOT,
  )

  // (case 6) multiple pending requests are sorted by durable
  // requestSequence ascending — created in correlation order m-c, m-a,
  // m-b on purpose, so a correlation-order sort would fail.
  const m1 = await seedLeaderApproval('c1-corr-m-c')
  const m2 = await seedLeaderApproval('c1-corr-m-a')
  const m3 = await seedLeaderApproval('c1-corr-m-b')
  const multi = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-6', limit: 100 },
    P6T4_ROOT,
  )

  // (case 7) limit truncates deterministically (the oldest sequences
  // first, the `truncated` flag says so).
  const page = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-7', limit: 2 },
    P6T4_ROOT,
  )

  // (case 8) an unassigned MEMBER INSTANCE gets the normal EMPTY listing — no
  // approval leg is assigned to it right now, which is a shared normal state,
  // NOT a denial of its identity. The read stays root-scoped and creates
  // nothing: the ledger / decision / consumption counts are identical either
  // side of it.
  const ledger = env.world.domain.repositories.ledger
  const ledgerBeforeMember = ledger.list().length
  const stateBeforeMember = await env.control.listControlState(P6T4_ROOT)
  const memberAttempt = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-8' },
    WORKER_SESSION,
  )
  const ledgerAfterMember = ledger.list().length
  const stateAfterMember = await env.control.listControlState(P6T4_ROOT)

  // (case 10) A4-PR4, the case-derivation guarantee of A1-11. Two facts the
  // old row-scan could not give: the list shows a case's CURRENT leg (a leg an
  // escalation CLOSED is never actionable work), and it shows it at whatever
  // rung that leg waits on — a risen leg keeps its carrier
  // (`service.ts:3966` writes `kind: leg.payload.kind`; only
  // `reviewAuthority` rises), so under a carrier filter the rung was
  // invisible, and on a non-`leader-approval` carrier the whole case was. A
  // carrier also fixes its fingerprint vocabulary
  // (`mutation-proposal-fingerprint-required`), so an operation case here is
  // an operation-carried one.
  const rose = await env.control.requestApprovalLeg({
    rootSessionId: P6T4_ROOT,
    caller: workerCaller,
    kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
    reviewAuthority: 'leader',
    requiredAuthorityAtCreation: 'leader',
    identity: {
      subject: { kind: 'instance', instanceId: WORKER_ID },
      beneficiaryAuthority: 'member',
      requestedEffect: 'allow',
      // Exactly ONE fingerprint is required by the frozen identity rule
      // (`fingerprint-cardinality`): an operation case names its operation.
      operationFingerprint: 'a4p4-c1-rose-operation-fingerprint',
      authorityScope: C1_AUTHORITY_SCOPE,
      correlation: 'c1-corr-rose',
    },
    actionName: 'write-file',
    toolName: 'fs.write',
  })
  if (rose.kind !== 'leg') {
    throw new Error(`case 10 setup: expected a durable leg, got '${rose.kind}'`)
  }
  const closedLeg = rose.leg
  const roseEscalation = await env.control.escalateApprovalLeg({
    rootSessionId: P6T4_ROOT,
    caller: { kind: 'instance', instanceId: LEADER_ID },
    requestId: closedLeg.requestId,
    reason: 'the Leader declines to decide this scope',
  })
  const roseListed = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-10', limit: 100 },
    P6T4_ROOT,
  )

  // (case 9) zero durable side effects: the ledger fact count, the
  // decision count and the consumption count are IDENTICAL before and
  // after a list read (the read is a fresh ledger scan — invariant 45).
  const before = ledger.list().length
  const stateBefore = await env.control.listControlState(P6T4_ROOT)
  const audit = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-9' },
    P6T4_ROOT,
  )
  const after = ledger.list().length
  const stateAfter = await env.control.listControlState(P6T4_ROOT)

  // (case 11 — PD-39 Gap 2 / the P2 count semantics, measured 2026-11-12)
  // A request that is UNDECIDED but TERMINALLY ABANDONED is not "pending" in
  // either surface: the projection count and this list both exclude it, by
  // the same terminal-mark rule. The operator-facing description must SAY so,
  // because the request stays readable by id on the ledger page and an
  // operator who trusts only the list would see it vanish.
  const abandonLeg = await env.control.requestApprovalLeg({
    rootSessionId: P6T4_ROOT,
    caller: workerCaller,
    kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
    reviewAuthority: 'leader',
    requiredAuthorityAtCreation: 'leader',
    identity: {
      subject: { kind: 'instance', instanceId: WORKER_ID },
      beneficiaryAuthority: 'member',
      requestedEffect: 'allow',
      operationFingerprint: 'a4p4-c1-abandon-operation-fingerprint',
      authorityScope: C1_AUTHORITY_SCOPE,
      correlation: 'c1-corr-abandon',
    },
    actionName: 'write-file',
    toolName: 'fs.write',
  })
  if (abandonLeg.kind !== 'leg') {
    throw new Error(`case 11 setup: expected a durable leg, got '${abandonLeg.kind}'`)
  }
  const abandonedRecord = await env.control.abandonControlRequest({
    rootSessionId: P6T4_ROOT,
    caller: { kind: 'instance', instanceId: LEADER_ID },
    requestId: abandonLeg.leg.requestId,
    reason: 'invocation-abandoned',
  })
  const stateAfterAbandon = await env.control.listControlState(P6T4_ROOT)
  const afterAbandon = await runTool(
    env,
    'team_list_pending_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-11', limit: 100 },
    P6T4_ROOT,
  )
  const listToolDescription = env.findTool('team_list_pending_control').description

  await destroyP6T1World(env.world)

  return {
    env,
    empty,
    one,
    single,
    decided,
    afterDecide,
    userPending,
    envelopePending,
    closedLeg,
    roseEscalation,
    roseListed,
    m1,
    m2,
    m3,
    multi,
    page,
    memberAttempt,
    ledgerBeforeMember,
    ledgerAfterMember,
    stateBeforeMember,
    stateAfterMember,
    before,
    after,
    stateBefore,
    stateAfter,
    audit,
    abandonedRecord,
    stateAfterAbandon,
    afterAbandon,
    listToolDescription,
  }
})()

describe('team_list_pending_control (C1) — the Leader pending-approval discovery read', () => {
  it('is registered as the 12th closed team tool', () => {
    const names = S.env.tools.map((t) => t.name)
    expect(names).toContain('team_list_pending_control')
    // The catalog grew: archive-member round → 13; PR4 round 5 appends
    // team_grant_permission + team_revoke_permission → 15; the one-shot
    // shell-task round appends team_shell_task → 16. C1's tool keeps its 12th
    // registration position.
    expect(names).toHaveLength(16)
  })

  it('case 1: Leader + zero pending -> the empty list (count 0, not truncated)', () => {
    const r = S.empty
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    expect(r.rootSessionId).toBe(P6T4_ROOT)
    expect(r.pending).toEqual([])
    expect(r.count).toBe(0)
    expect(r.truncated).toBe(false)
  })

  it('case 2: Leader + one pending leader-approval -> the EXACT request record', () => {
    const r = S.single
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    expect(r.count).toBe(1)
    expect(r.truncated).toBe(false)
    expect(r.pending).toHaveLength(1)
    const record = r.pending[0]!
    expect(record.requestId).toBe(S.one.requestId)
    expect(record.kind).toBe(CONTROL_REQUEST_KINDS.LEADER_APPROVAL)
    expect(record.targetInstanceId).toBe(WORKER_ID)
    expect(record.status).toBe('pending')
    expect(record.requestSequence).toBe(S.one.requestSequence)
    expect(record.toolName).toBe('fs.write')
  })

  it('case 3: a decided request is excluded from the pending list', () => {
    const r = S.afterDecide
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const ids = r.pending.map((p) => p.requestId)
    expect(ids).not.toContain(S.decided.requestId)
    expect(ids).toContain(S.one.requestId)
    expect(r.count).toBe(1)
  })

  it('case 11 (PD-39 P2): an abandoned request is NOT listed and the tool description names the terminal exclusion + ledger lookup', () => {
    expect(S.abandonedRecord.reason).toBe('invocation-abandoned')
    const r = S.afterAbandon
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const ids = r.pending.map((p) => p.requestId)
    // The request survives durably (readable by id) with its terminal mark,
    // but is NOT pending in the list.
    expect(
      S.stateAfterAbandon.requests.some((row) => row.requestId === S.abandonedRecord.requestId),
    ).toBe(true)
    expect(
      S.stateAfterAbandon.abandonments.some(
        (row) => row.requestId === S.abandonedRecord.requestId && row.reason === 'invocation-abandoned',
      ),
    ).toBe(true)
    expect(ids).not.toContain(S.abandonedRecord.requestId)
    // The surface must disclose that the count/list is live-undecided only,
    // and that the abandoned row is found on the ledger page instead.
    expect(S.listToolDescription).toContain('ABANDONED')
    expect(S.listToolDescription).toContain('ledger page')
    expect(S.listToolDescription).toContain('re-issue')
  })

  it('case 4 (A1-11 inversion): a pending user-approval is now listed (the carrier filter is gone)', () => {
    const r = S.userPending
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const kinds = r.pending.map((p) => p.kind)
    expect(kinds).toContain(CONTROL_REQUEST_KINDS.USER_APPROVAL)
    expect(kinds).toContain(CONTROL_REQUEST_KINDS.LEADER_APPROVAL)
    // Being listed is not being a resolver: this row's closed resolver roles
    // are human-only, and the service still refuses a Leader decision.
    const listed = r.pending.find((p) => p.kind === CONTROL_REQUEST_KINDS.USER_APPROVAL)
    expect(listed?.status).toBe('pending')
  })

  it('case 5 (A1-11 inversion): a pending envelope-mutation is now listed too', () => {
    const r = S.envelopePending
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const kinds = r.pending.map((p) => p.kind)
    expect(kinds).toContain(CONTROL_REQUEST_KINDS.ENVELOPE_MUTATION)
    expect(kinds).toContain(CONTROL_REQUEST_KINDS.LEADER_APPROVAL)
  })

  it('case 10 (A1-11): a case is listed at its CURRENT leg and rung; a CLOSED leg never appears', () => {
    const nextLeg = S.roseEscalation.nextLeg
    expect(nextLeg === undefined).toBe(false)
    if (nextLeg === undefined) return
    const r = S.roseListed
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const ids = r.pending.map((p) => p.requestId)
    // The risen leg is on the list, and it waits on the rung it rose to...
    expect(ids).toContain(nextLeg.requestId)
    expect(nextLeg.reviewAuthority).toBe('human-user')
    // ...while riding the carrier it started on (stated, not assumed).
    expect(nextLeg.kind).toBe(CONTROL_REQUEST_KINDS.LEADER_APPROVAL)
    // ...and exactly once (the two durable sources are deduplicated by id)...
    expect(ids.filter((id) => id === nextLeg.requestId)).toHaveLength(1)
    // ...while the leg the escalation CLOSED is not open work at all
    // (A1-10: its id is never reused, and it never comes back).
    expect(ids).not.toContain(S.closedLeg.requestId)
    const listed = r.pending.find((p) => p.requestId === nextLeg.requestId)
    expect(listed?.approvalCaseId).toBe(S.closedLeg.approvalCaseId)
    expect(listed?.legOrdinal).toBe(2)
  })

  it('case 6: multiple requests are sorted by durable requestSequence ascending', () => {
    const r = S.multi
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    const seqs = r.pending.map((p) => p.requestSequence)
    const sorted = [...seqs].sort((a, b) => a - b)
    expect(seqs).toEqual(sorted)
    const ids = r.pending.map((p) => p.requestId)
    expect(ids).toContain(S.m1.requestId)
    expect(ids).toContain(S.m2.requestId)
    expect(ids).toContain(S.m3.requestId)
    // creation order was m1, m2, m3 — the durable sequence order must be
    // m1 < m2 < m3 and the returned list must match it exactly (the
    // correlations were deliberately out of order: c, a, b).
    expect(ids.indexOf(S.m1.requestId)).toBeLessThan(ids.indexOf(S.m2.requestId))
    expect(ids.indexOf(S.m2.requestId)).toBeLessThan(ids.indexOf(S.m3.requestId))
  })

  it('case 7: limit truncates deterministically and sets the truncated flag', () => {
    const r = S.page
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    expect(r.count).toBe(2)
    expect(r.truncated).toBe(true)
    // the first page carries the OLDEST sequence (the list is
    // sequence-sorted before the clamp is applied).
    const all = S.multi
    expect(all.status).toBe('pending-control-listed')
    if (all.status === 'pending-control-listed') {
      expect(r.pending[0]!.requestSequence).toBe(all.pending[0]!.requestSequence)
    }
  })

  it('case 8: an unassigned member instance gets the EMPTY listing, not a permission refusal', () => {
    const r = S.memberAttempt
    expect(r.status).toBe('pending-control-listed')
    if (r.status !== 'pending-control-listed') return
    expect(r.rootSessionId).toBe(P6T4_ROOT)
    // "No approval task assigned to me right now" is a normal empty state.
    expect(r.pending).toEqual([])
    expect(r.count).toBe(0)
    expect(r.truncated).toBe(false)
    // Least privilege is unchanged: the Leader-only decision history does not
    // ride on an unassigned instance's answer.
    expect(r.recentDecisions).toBeUndefined()
    // The empty answer is still a READ: zero durable side effects.
    expect(S.ledgerAfterMember).toBe(S.ledgerBeforeMember)
    expect(S.stateAfterMember.decisions.length).toBe(S.stateBeforeMember.decisions.length)
    expect(S.stateAfterMember.consumptions.length).toBe(S.stateBeforeMember.consumptions.length)
  })

  it('case 8b: a NON-instance caller keeps the typed refusal before any read', async () => {
    const env = await createC1ToolWorld('c1-list-pending-non-instance')
    try {
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'c1-l-8b' },
        HUMAN_SESSION,
      )
      expect(r.status).toBe('rejected')
      if (r.status !== 'rejected') return
      expect(r.code).toBe('TEAM_TOOL_PENDING_LIST_NOT_LEADER')
      expect(r.message).toContain('requires an instance caller')
    } finally {
      await destroyP6T1World(env.world)
    }
  })

  it('case 9: the list read causes zero ledger writes / zero decisions / zero consumption', () => {
    expect(S.after).toBe(S.before)
    expect(S.stateAfter.decisions.length).toBe(S.stateBefore.decisions.length)
    expect(S.stateAfter.consumptions.length).toBe(S.stateBefore.consumptions.length)
    // the read itself still returned the live pending set (it read, it
    // wrote nothing)
    expect(S.audit.status).toBe('pending-control-listed')
    if (S.audit.status === 'pending-control-listed') {
      expect(S.audit.pending.length).toBeGreaterThan(0)
    }
  })
})

// ---------------------------------------------------------------------------
// A4-PR5 rebase round (PR4 hand-off duty b): the model-facing ESCALATION arm.
// PR4 shipped `escalateApprovalLeg` service-only, because the closed
// `TeamToolsResult` union had no arm for it and the tool advertised
// `allow | deny` only — so "a reviewer can escalate" was unproven at the
// surface. The union now admits `control-escalated`, the tool enum admits
// `escalate`, and this group measures WHAT IS TRUE at the tool: the reviewer
// of the current leg escalates through the same `team_resolve_control` entry;
// a non-reviewer is refused by the service law and the leg SURVIVES for its
// reviewer; a pre-Alpha.4 row without a case identity keeps its closed
// refusal; and — the examined assumption PR4 named — a member is not the
// reviewer of ANY current kind (leader-approval/user-approval/envelope-
// mutation resolver closures), so no member leg exists to escalate: the
// member refusal below is the measurement, not an assumption.
// ---------------------------------------------------------------------------
const E = await (async () => {
  const env = await createC1ToolWorld('c1-escalate-arm')
  const leaderCaller: ActionCaller = { kind: 'instance', instanceId: LEADER_ID }
  const workerCaller: ActionCaller = { kind: 'instance', instanceId: WORKER_ID }
  async function openLeg(correlation: string) {
    const opened = await env.control.requestApprovalLeg({
      rootSessionId: P6T4_ROOT,
      caller: workerCaller,
      kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
      reviewAuthority: 'leader',
      requiredAuthorityAtCreation: 'leader',
      identity: {
        subject: { kind: 'instance', instanceId: WORKER_ID },
        beneficiaryAuthority: 'member',
        requestedEffect: 'allow',
        operationFingerprint: `a4p5-escalate-${correlation}`,
        authorityScope: C1_AUTHORITY_SCOPE,
        correlation,
      },
      actionName: 'write-file',
      toolName: 'fs.write',
    })
    if (opened.kind !== 'leg') {
      throw new Error(`escalate arm setup: expected a durable leg, got '${opened.kind}'`)
    }
    return opened.leg
  }

  // (1) THE reviewer escalates THROUGH THE TOOL: the arm is honest.
  const leg1 = await openLeg('c1-esc-1')
  const escalated = await runTool(
    env,
    'team_resolve_control',
    {
      rootSessionId: P6T4_ROOT,
      requestToken: 'c1-esc-t1',
      requestId: leg1.requestId,
      decision: 'escalate',
      note: 'above my rung',
    },
    P6T4_ROOT,
  )

  // (2) A NON-REVIEWER (the worker — a member, which is no kind's reviewer)
  // is refused, and the refusal leaves the leg alive for its reviewer.
  const leg2 = await openLeg('c1-esc-2')
  let workerRefusal: unknown
  try {
    workerRefusal = await runTool(
      env,
      'team_resolve_control',
      { rootSessionId: P6T4_ROOT, requestToken: 'c1-esc-t2', requestId: leg2.requestId, decision: 'escalate' },
      WORKER_SESSION,
    )
  } catch (error) {
    workerRefusal = error
  }
  const afterRefusal = await runTool(
    env,
    'team_resolve_control',
    { rootSessionId: P6T4_ROOT, requestToken: 'c1-esc-t3', requestId: leg2.requestId, decision: 'escalate' },
    P6T4_ROOT,
  )

  // (3) The decision enum still refuses garbage — now naming all three arms.
  let badDecision: unknown
  try {
    badDecision = await runTool(
      env,
      'team_resolve_control',
      { rootSessionId: P6T4_ROOT, requestToken: 'c1-esc-t4', requestId: leg1.requestId, decision: 'maybe' },
      P6T4_ROOT,
    )
  } catch (error) {
    badDecision = error
  }

  // (4) A pre-Alpha.4 row (no case identity) keeps its closed refusal.
  const legacy = await env.control.requestControl({
    rootSessionId: P6T4_ROOT,
    caller: workerCaller,
    kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
    targetInstanceId: WORKER_ID,
    actionName: 'write-file',
    toolName: 'fs.write',
    correlation: 'c1-esc-legacy',
  })
  let legacyRefusal: unknown
  try {
    legacyRefusal = await runTool(
      env,
      'team_resolve_control',
      { rootSessionId: P6T4_ROOT, requestToken: 'c1-esc-t5', requestId: legacy.requestId, decision: 'escalate' },
      P6T4_ROOT,
    )
  } catch (error) {
    legacyRefusal = error
  }
  void leaderCaller
  // The scratch world is closed once every scenario above is computed (the
  // file's established pattern at the S block: destroy before returning —
  // vitest double-loads the module and a surviving TeamDomain fails closed
  // on the second load, which is exactly how this group's first attempt
  // died).
  await destroyP6T1World(env.world)
  return { leg1RequestId: leg1.requestId, escalated, workerRefusal, afterRefusal, badDecision, legacyRefusal }
})()

// The closed tool wrapper maps a THROWING run() to the `rejected` arm
// (code + message, never a raw throw) — the refusals below are asserted as
// that arm, measured, not as thrown errors.
function rejectedArm(value: unknown): { status?: string; code?: string; message?: string } {
  return value as { status?: string; code?: string; message?: string }
}

describe('team_resolve_control escalation arm (A4-PR5, PR4 duty b)', () => {
  it('the reviewer escalates through the tool: control-escalated, terminal deny(reason escalated), the leg RISES', () => {
    expect(E.escalated.status).toBe('control-escalated')
    if (E.escalated.status !== 'control-escalated') return
    expect(E.escalated.outcome.caseOutcome).toBe('escalated')
    expect(E.escalated.outcome.terminalDecision.reason).toBe(CONTROL_DECISION_REASONS.ESCALATED)
    // The closed successor ladder: a leader leg rises to human-user (the
    // successor table is the service's law; the tool forwards it verbatim).
    expect(E.escalated.outcome.nextLeg?.reviewAuthority).toBe('human-user')
    // The durable facts the arm carries: the escalation NAMES the escalating
    // principal (never a leg — A1-10) and closes the EXACT leg it was asked
    // on, without reusing its requestId.
    expect(E.escalated.outcome.escalation.previousRequestId).toBe(E.leg1RequestId)
    expect(E.escalated.outcome.escalation.escalatedBy).toEqual(
      expect.objectContaining({ kind: 'instance', instanceId: LEADER_ID }),
    )
  })

  it('a member is refused (it is no kind of reviewer — the examined assumption), and the leg survives for its reviewer', () => {
    const arm = rejectedArm(E.workerRefusal)
    expect(arm.status).toBe('rejected')
    expect(arm.code).toBe('CONTROL_RESOLVER_NOT_AUTHORIZED')
    expect(arm.message ?? '').toContain("is not a resolver for kind 'leader-approval'")
    // The refusal was ZERO-write: the leg stayed OPEN and its reviewer
    // escalated it afterwards through the same arm.
    expect(E.afterRefusal.status).toBe('control-escalated')
  })

  it('the enum still refuses garbage and now names all three arms', () => {
    const arm = rejectedArm(E.badDecision)
    expect(arm.status).toBe('rejected')
    expect(arm.code).toBe('TEAM_TOOL_BAD_ARGUMENTS')
    expect(arm.message ?? '').toContain('allow | deny | escalate')
  })

  it('a pre-Alpha.4 row without a case identity keeps its closed escalation refusal', () => {
    const arm = rejectedArm(E.legacyRefusal)
    expect(arm.status).toBe('rejected')
    expect(arm.code).toBe('CONTROL_REQUEST_MALFORMED')
    expect(arm.message ?? '').toContain('no approval-case identity')
  })
})

// ---------------------------------------------------------------------------
// R153 (R149-D2) — the additive Leader decision history.
//
// MEASURED PROBLEM (round 149, re-stated by the model in round 153): the
// pending projection lists OPEN legs only, by design. A Leader asked "who
// signed that leg, and when" could therefore read the current state and still
// have to INFER the decider — the model said, correctly, that it could not
// assert it, because `team.getLedgerPage` is not one of its tools. The durable
// fact existed; no Leader-facing read carried it.
//
// THE CHANGE: the Leader arm of this read now also returns `recentDecisions`
// (the last `decisionHistoryLimit` durable decisions, newest last) with the
// `decider`, the decision, its durable time, and — for Alpha.4 legs — the
// `approvalCaseId`/`legOrdinal` joined from the durable request rows. It is a
// READ: nothing is consumed, no decision is created, no authority is granted,
// and `pending` is untouched. The assigned-Officer view deliberately stays
// scoped (A6-PR5): another case's decisions are not that Officer's to read.
// ---------------------------------------------------------------------------
describe('team_list_pending_control (C1) — R153 additive decision history (R149-D2)', () => {
  const leaderCallerShape = {
    kind: 'instance',
    instanceId: LEADER_ID,
    role: 'leader',
  } as const

  async function seedDecidedRequest(
    env: C1ToolWorld,
    correlation: string,
  ): Promise<string> {
    const request = await env.control.requestControl({
      rootSessionId: P6T4_ROOT,
      caller: { kind: 'instance', instanceId: WORKER_ID },
      kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
      targetInstanceId: WORKER_ID,
      actionName: 'write-file',
      toolName: 'fs.write',
      correlation,
    })
    await env.control.resolveControl({
      rootSessionId: P6T4_ROOT,
      caller: { kind: 'instance', instanceId: LEADER_ID },
      requestId: request.requestId,
      decision: 'allow',
    })
    return request.requestId
  }

  it('Leader: the consumed leg is citable — decider, decision and time, no inference', async () => {
    const env = await createC1ToolWorld('r153-history-leader')
    try {
      const requestId = await seedDecidedRequest(env, 'r153-corr-citable')
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r153-l-1' },
        P6T4_ROOT,
      )
      expect(r.status).toBe('pending-control-listed')
      if (r.status !== 'pending-control-listed') return
      // The decided leg is NOT pending (that stays true) ...
      expect(r.pending.map((row) => row.requestId)).not.toContain(requestId)
      // ... and the citation is now on the same response.
      expect(r.decisionHistoryLimit).toBe(10)
      expect(r.decisionHistoryTruncated).toBe(false)
      const row = (r.recentDecisions ?? []).find((d) => d.requestId === requestId)
      expect(row).toBeDefined()
      expect(row?.decision).toBe('allow')
      expect(row?.decider).toEqual(leaderCallerShape)
      expect(typeof row?.decidedAt).toBe('string')
      expect(Number.isNaN(Date.parse(row?.decidedAt ?? ''))).toBe(false)
      expect(typeof row?.decisionSequence).toBe('number')
    } finally {
      await destroyP6T1World(env.world)
    }
  })

  it('Leader: the window keeps the LAST 10 decisions, flags truncation, stays ordered', async () => {
    const env = await createC1ToolWorld('r153-history-window')
    try {
      const ids: string[] = []
      for (let i = 0; i < 12; i += 1) {
        ids.push(await seedDecidedRequest(env, `r153-corr-window-${i}`))
      }
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r153-l-2' },
        P6T4_ROOT,
      )
      expect(r.status).toBe('pending-control-listed')
      if (r.status !== 'pending-control-listed') return
      const history = r.recentDecisions ?? []
      expect(history).toHaveLength(10)
      expect(r.decisionHistoryTruncated).toBe(true)
      const shown = history.map((row) => row.requestId)
      // newest last: the two oldest are the ones the window drops.
      expect(shown).toEqual(ids.slice(-10))
      expect(shown).not.toContain(ids[0])
      expect(shown).not.toContain(ids[1])
      for (let i = 1; i < history.length; i += 1) {
        expect(history[i]!.decisionSequence).toBeGreaterThan(history[i - 1]!.decisionSequence)
      }
      // READ-ONLY: a second identical read returns the same window and the
      // same pending set — the projection consumes and writes nothing.
      const again = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r153-l-3' },
        P6T4_ROOT,
      )
      expect(again.status).toBe('pending-control-listed')
      if (again.status !== 'pending-control-listed') return
      expect(again.recentDecisions?.map((row) => row.requestId)).toEqual(shown)
      expect(again.pending).toEqual(r.pending)
    } finally {
      await destroyP6T1World(env.world)
    }
  })

  it('assigned Officer: the list is still scoped and the decision history is ABSENT (A6-PR5)', async () => {
    const env = await createC1ToolWorld('r153-history-officer', {
      currentReviewerForTransfer: async () => ({ instanceId: WORKER_ID }),
    })
    try {
      const outcome = await env.control.requestApprovalLeg({
        rootSessionId: P6T4_ROOT,
        caller: memberCaller(WORKER_ID),
        kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
        reviewAuthority: 'leader',
        requiredAuthorityAtCreation: 'leader',
        identity: {
          subject: { kind: 'instance', instanceId: WORKER_ID },
          beneficiaryAuthority: 'member',
          requestedEffect: 'ask',
          operationFingerprint: 'fp-r153-officer',
          authorityScope: C1_AUTHORITY_SCOPE,
          correlation: 'r153-corr-officer',
        },
        actionName: 'write-file',
        toolName: 'fs.write',
        summary: 'r153 officer scope leg',
        reviewPayload: { schema: 'r153-officer', note: 'officer view scope' },
        paApprovalCaseId: 'tadm:root:worker:effects:g4',
        operationOwnerTemplateId: 'worker',
        operationToolDefinitionIdentity: 'tool-def-write',
        operationToolOwner: 'dsh.fs',
        operationToolName: 'write',
        authorityGeneration: 4,
        blueprintContentHash: 'hash-r153',
        blueprintRevision: 'r1',
        perEffectRequiredAuthorities: ['leader'],
      })
      expect(outcome.kind).toBe('leg')
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r153-officer-1' },
        WORKER_SESSION,
      )
      expect(r.status).toBe('pending-control-listed')
      if (r.status !== 'pending-control-listed') return
      expect(r.pending).toHaveLength(1)
      // A6-PR5: the Officer sees its leg, and NOT the Leader's decision history.
      expect(r.recentDecisions).toBeUndefined()
      expect(r.decisionHistoryLimit).toBeUndefined()
      expect(r.decisionHistoryTruncated).toBeUndefined()
    } finally {
      await destroyP6T1World(env.world)
    }
  })

  it('the model-facing description names the history, its scope and its limits', () => {
    expect(S.listToolDescription).toContain('recentDecisions')
    expect(S.listToolDescription).toContain('decider')
    expect(S.listToolDescription).toContain('approvalCaseId')
    expect(S.listToolDescription).toContain('history only')
    expect(S.listToolDescription).toContain('assigned-Officer view')
  })
})

/**
 * R847 (issue #847) — the approval surface is no longer blind.
 *
 * The write side stores a bounded, human-readable `reviewPayload.intent`
 * (a command / a file's content hash + size); this suite pins the READ
 * half: `team_list_pending_control` surfaces that stored payload VERBATIM
 * (`reviewPayload`) and ALSO flattens it onto the entry (`intent`), for
 * BOTH durable sources — a Leader's open-case leg / legacy pending row and
 * an assigned Officer's current leg — while leaving every pre-existing
 * field byte-identical and never inventing an `intent` for a row that
 * stored none. Nothing here asserts authority from the intent: the intent
 * is display only.
 */
describe('team_list_pending_control (C1) — R847 human-readable intent (issue #847)', () => {
  const CASE_INTENT = {
    operationClass: 'bash',
    command: 'echo r847-case',
    workdir: '/work/member',
  }
  const LEGACY_INTENT = {
    operationClass: 'file',
    tool: 'write',
    resourceKey: '/work/member/a.txt',
    contentHash: `sha256:${'a'.repeat(64)}`,
    byteLength: 12,
  }

  it('Leader: a case leg AND a legacy pending row both surface reviewPayload + the flattened intent, additively', async () => {
    const env = await createC1ToolWorld('r847-intent-leader')
    try {
      const legOutcome = await env.control.requestApprovalLeg({
        rootSessionId: P6T4_ROOT,
        caller: { kind: 'instance', instanceId: WORKER_ID },
        kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
        reviewAuthority: 'leader',
        requiredAuthorityAtCreation: 'leader',
        identity: {
          subject: { kind: 'instance', instanceId: WORKER_ID },
          beneficiaryAuthority: 'member',
          requestedEffect: 'allow',
          operationFingerprint: 'r847-case-operation-fingerprint',
          authorityScope: C1_AUTHORITY_SCOPE,
          correlation: 'r847-corr-case',
        },
        actionName: 'write-file',
        toolName: 'fs.write',
        // The payload the case path now writes: the authority scope (unchanged,
        // what the router/matcher read) + the display-only intent.
        reviewPayload: { authorityScope: C1_AUTHORITY_SCOPE, intent: CASE_INTENT },
      })
      expect(legOutcome.kind).toBe('leg')
      if (legOutcome.kind !== 'leg') return
      // A LEGACY pending row (no case identity) carrying an intent from an
      // ordinary/plain ask.
      const legacy = await env.control.requestControl({
        rootSessionId: P6T4_ROOT,
        caller: { kind: 'instance', instanceId: WORKER_ID },
        kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
        targetInstanceId: WORKER_ID,
        actionName: 'write-file',
        toolName: 'fs.write',
        correlation: 'r847-corr-legacy',
        reviewPayload: { intent: LEGACY_INTENT },
      })
      // And one row that stored NO intent, to pin the additive-only rule.
      const plain = await env.control.requestControl({
        rootSessionId: P6T4_ROOT,
        caller: { kind: 'instance', instanceId: WORKER_ID },
        kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
        targetInstanceId: WORKER_ID,
        actionName: 'write-file',
        toolName: 'fs.write',
        correlation: 'r847-corr-no-intent',
      })
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r847-l-1', limit: 100 },
        P6T4_ROOT,
      )
      expect(r.status).toBe('pending-control-listed')
      if (r.status !== 'pending-control-listed') return
      expect(r.count).toBe(3)
      expect(r.truncated).toBe(false)

      const state = await env.control.listControlState(P6T4_ROOT)
      const durable = (requestId: string) => {
        const row = state.requests.find((candidate) => candidate.requestId === requestId)
        expect(row).toBeDefined()
        return row!
      }
      const projected = (requestId: string) => {
        const row = r.pending.find((candidate) => candidate.requestId === requestId)
        expect(row).toBeDefined()
        return row!
      }

      // Both sources (the open-case leg and the legacy row) project the SAME
      // durable row plus exactly one added `intent` field.
      expect(projected(legOutcome.leg.requestId)).toEqual({
        ...durable(legOutcome.leg.requestId),
        intent: CASE_INTENT,
      })
      expect(projected(legacy.requestId)).toEqual({
        ...durable(legacy.requestId),
        intent: LEGACY_INTENT,
      })
      // `reviewPayload` rides AS-IS (the stored payload, not a re-encoding)...
      expect(projected(legOutcome.leg.requestId).reviewPayload).toEqual({
        authorityScope: C1_AUTHORITY_SCOPE,
        intent: CASE_INTENT,
      })
      expect(projected(legacy.requestId).reviewPayload).toEqual({ intent: LEGACY_INTENT })
      // ...and the scope INSIDE it is still the durable scope, untouched by the
      // display-only intent (the scope is what authorisation reads; the intent
      // is never hoisted into the matcher path).
      const payloadScopeOf = (requestId: string) =>
        (projected(requestId).reviewPayload as { authorityScope?: unknown } | undefined)
          ?.authorityScope
      expect(payloadScopeOf(legOutcome.leg.requestId)).toEqual(C1_AUTHORITY_SCOPE)
      expect(payloadScopeOf(legacy.requestId)).toBeUndefined()
      // A row with no stored intent is byte-identical to its durable projection
      // (the key is ABSENT, never present-but-undefined).
      expect(projected(plain.requestId)).toEqual(durable(plain.requestId))
      expect(Object.hasOwn(projected(plain.requestId), 'intent')).toBe(false)
    } finally {
      await destroyP6T1World(env.world)
    }
  })

  it('assigned Officer: the flattened intent rides the Officer-scoped leg too', async () => {
    const env = await createC1ToolWorld('r847-intent-officer', {
      currentReviewerForTransfer: async () => ({ instanceId: WORKER_ID }),
    })
    try {
      const intent = {
        operationClass: 'bash',
        command: 'echo r847-officer',
      }
      const outcome = await env.control.requestApprovalLeg({
        rootSessionId: P6T4_ROOT,
        caller: memberCaller(WORKER_ID),
        kind: CONTROL_REQUEST_KINDS.LEADER_APPROVAL,
        reviewAuthority: 'leader',
        requiredAuthorityAtCreation: 'leader',
        identity: {
          subject: { kind: 'instance', instanceId: WORKER_ID },
          beneficiaryAuthority: 'member',
          requestedEffect: 'ask',
          operationFingerprint: 'fp-r847-officer',
          authorityScope: C1_AUTHORITY_SCOPE,
          correlation: 'r847-corr-officer',
        },
        actionName: 'write-file',
        toolName: 'fs.write',
        summary: 'r847 officer intent leg',
        reviewPayload: { authorityScope: C1_AUTHORITY_SCOPE, intent },
        paApprovalCaseId: 'tadm:root:worker:effects:r847',
        operationOwnerTemplateId: 'worker',
        operationToolDefinitionIdentity: 'tool-def-write',
        operationToolOwner: 'dsh.fs',
        operationToolName: 'write',
        authorityGeneration: 4,
        blueprintContentHash: 'hash-r847',
        blueprintRevision: 'r1',
        perEffectRequiredAuthorities: ['leader'],
      })
      expect(outcome.kind).toBe('leg')
      const r = await runTool(
        env,
        'team_list_pending_control',
        { rootSessionId: P6T4_ROOT, requestToken: 'r847-officer-1' },
        WORKER_SESSION,
      )
      expect(r.status).toBe('pending-control-listed')
      if (r.status !== 'pending-control-listed') return
      expect(r.pending).toHaveLength(1)
      const row = r.pending[0]!
      // The Officer source (`listMyReviewTasks` -> the durable projection) is
      // NOT special-cased in the tool: it carries the same stored payload.
      expect(row.reviewPayload).toEqual({ authorityScope: C1_AUTHORITY_SCOPE, intent })
      expect(row.intent).toEqual(intent)
      // Least privilege is unchanged: still no Leader decision history.
      expect(r.recentDecisions).toBeUndefined()
    } finally {
      await destroyP6T1World(env.world)
    }
  })
})
