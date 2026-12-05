/**
 * Alpha.6 — the REVIEWER's durable activity edges (CREATED/SETTLED -> RUNNING -> SETTLED).
 *
 * ## The gap this closes (measured, r141 trial)
 *
 * An Alpha.6 Officer is a review-only member: it receives review wakes, reads
 * the assigned control legs and records decisions. It never receives a
 * `team_delegate` work unit, and the work chain is the ONLY place that commits
 * §29 lifecycle edges. So the Officer's durable row stayed `CREATED` for its
 * whole life — even after it had adjudicated real asks.
 *
 * That is not a cosmetic lie. Architecture §29 has NO `CREATED -> ARCHIVED`
 * edge (Archive is legal only from quiescent `SETTLED`, §30.1), so an Officer
 * that had reviewed work could never be archived — and therefore never
 * replaced. "Officer death -> the Leader relaunches an Officer" (the Alpha.6
 * acceptance row) was unreachable by construction: `team_archive_member`
 * answered `TEAM_RUNTIME_LIFECYCLE_TRANSITION_REJECTED` / `LIFECYCLE_ILLEGAL_STATE`
 * (`CREATED -> ARCHIVED illegal; legal targets [RUNNING, DISPOSED]`), and
 * `team_list_members` reported a reviewer that had already decided asks as one
 * that had never run.
 *
 * ## Why these two edges are the faithful ones
 *
 * The review turn IS the reviewer's admitted work. §29 spells the edge pair as
 * `CREATED --new admitted work--> RUNNING --turn/work settles--> SETTLED`, and
 * §30.3 lets `SETTLED -> RUNNING` admit new work again. The wake-turn start
 * (a wake was claimed and a turn is about to run) and the wake-turn end (the
 * turn finished) are exactly those two boundaries, so the fixture is wired
 * there: `ADMIT_WORK` on start, `SETTLE` on end.
 *
 * ## The discipline
 *
 * - No new fact type and no new action name: both vocabularies are FROZEN, and
 *   the wake's own `control-review-wake-routed` / `control-review-wake-delivered`
 *   rows already bump the team generation the client fold reads.
 * - The commit goes through the SAME compare-and-swap port the work chain uses
 *   (`LifecycleCommitPort.commitTransition`): `expectedActivityVersion` is the
 *   version of the row just read, so a concurrent writer that moved the row
 *   first makes the commit FAIL instead of overwriting it.
 * - Only FSM-legal edges are attempted (`canTransition`); an already-correct
 *   state is a no-op.
 * - NOTHING here may fail the review turn: a lost CAS, a terminal row or a
 *   durable fault is swallowed. The review has already happened; the row is
 *   corrected by the next boundary that can take the edge.
 *
 * @module @dsh-agent-team/runtime/alpha6/reviewer-activity
 */

import { canTransition } from '../../domain/lifecycle/src/index.js'
import type { LifecycleOperation } from '../../domain/lifecycle/src/index.js'

/** The two §29 operations a review turn can commit. */
export type ReviewerActivityOperation = Extract<LifecycleOperation, 'ADMIT_WORK' | 'SETTLE'>

/** The target state of each operation on this lane (never a caller choice). */
const OPERATION_TARGET = {
  ADMIT_WORK: 'RUNNING',
  SETTLE: 'SETTLED',
} as const

/** The reviewed member row fields this lane reads (nothing else is consulted). */
export interface ReviewerActivityRow {
  readonly lifecycle: string
  readonly activityVersion: number
}

/** The ports the lane needs: one fresh read, one CAS commit. */
export interface ReviewerActivityPorts {
  /** The durable member row of the reviewer, read fresh at the boundary. */
  readonly readMember: (rootSessionId: string, instanceId: string) => ReviewerActivityRow | undefined
  /** The lifecycle CAS commit port (`LifecycleCommitPort.commitTransition`). */
  readonly commitTransition: (args: {
    readonly rootSessionId: string
    readonly instanceId: string
    readonly expectedActivityVersion: number
    readonly from: string
    readonly operation: LifecycleOperation
    readonly to: string
  }) => Promise<void>
}

/** One boundary invocation. */
export interface ReviewerActivityInput {
  readonly rootSessionId: string
  readonly instanceId: string
  readonly operation: ReviewerActivityOperation
}

/** The closed outcome vocabulary of one boundary (evidence + tests; never thrown). */
export type ReviewerOutcome =
  | 'committed'
  | 'no-member-row'
  | 'already-in-target'
  | 'illegal-edge'
  | 'not-committed'

/**
 * Commit the reviewer's activity edge for ONE wake-turn boundary.
 *
 * Returns the closed outcome instead of throwing, so the turn boundary can log
 * or ignore it without ever failing a review. `not-committed` covers a lost CAS
 * (`expectedActivityVersion` moved) and any durable fault.
 *
 * @param ports - the fresh-read + CAS-commit ports.
 * @param input - the reviewer instance and the boundary operation.
 * @returns the closed outcome of this attempt.
 */
export async function commitReviewerActivity(
  ports: ReviewerActivityPorts,
  input: ReviewerActivityInput,
): Promise<ReviewerOutcome> {
  const row = ports.readMember(input.rootSessionId, input.instanceId)
  // The Leader row carries no lifecycle at all; an unknown instance has no row.
  if (row === undefined || row.lifecycle === undefined || row.lifecycle === null) {
    return 'no-member-row'
  }
  const from = row.lifecycle
  const to = OPERATION_TARGET[input.operation]
  if (from === to) return 'already-in-target'
  // Only the FSM's own edges: this lane never asserts a transition the domain
  // would reject (that rejection is the bug being fixed, not an available tool).
  // A value outside the matrix (a corrupt row) is 'illegal-edge', never a throw.
  let legal = false
  try {
    legal = canTransition(from as never, to as never)
  } catch {
    legal = false
  }
  if (!legal) return 'illegal-edge'
  try {
    await ports.commitTransition({
      rootSessionId: input.rootSessionId,
      instanceId: input.instanceId,
      expectedActivityVersion: row.activityVersion,
      from,
      operation: input.operation,
      to,
    })
    return 'committed'
  } catch {
    // A lost CAS / terminal row / durable fault must never fail a review turn.
    return 'not-committed'
  }
}
