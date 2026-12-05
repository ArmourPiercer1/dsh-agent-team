/**
 * Pure projection of the vNext team snapshot into the input dock bar: the
 * D23 team-wide counts (running member instances, the frozen pending
 * control count) for the collapsed readout, plus the compact expanded
 * content (current-roster member status rows and current-work activity
 * rows). React-free; the renderer supplies the snapshot. Every field is
 * read straight from the projection — the raw frozen lifecycle plus the
 * §7.2 display status — and never re-derived here (D20).
 *
 * R158-D1: the running count covers work, not the Leader's durable root —
 * see `deriveTeamDockCounts` for the decided semantics.
 *
 * P9-T5 (S3-C) mechanical adaptation of the legacy dock model (plan §8.6):
 * the running count moves from the session-log overlay to the projection
 * lifecycle (never from the session log); the pending count moves from the
 * per-row sum to the frozen team-wide `ledgerSummary.pendingControlCount`
 * read directly; the compact task rows become the snapshot's current-work
 * activity rows. History-only (disposed) rows are excluded from the live
 * readout.
 */
import type {
  TeamUiMemberInstance, TeamUiSnapshot,
} from './team-ui-snapshot.js'
import type { ProgressValue } from '../../../contracts/src/index.js'

/** The D23 dock readout counts over the whole team. */
export interface TeamDockCounts {
  /**
   * N: the NON-leader member instances in the running lifecycle
   * (multi-instance counts per instance; history-only rows excluded; the
   * Leader row is excluded — see `deriveTeamDockCounts` and R158-D1).
   */
  readonly runningSessions: number
  /** M: the frozen team-wide pending control count (read directly from the ledger summary, never summed). */
  readonly pendingControls: number
}

/** One expanded member status row (current-roster instances; history-only rows skipped). */
export interface TeamDockMemberRow {
  /** Stable React key across projection frames (the instance id is unique within one team). */
  readonly key: string
  /** The instance id (the D19 authority). */
  readonly instanceId: string
  /** The instance label (the row's own field, never re-resolved). */
  readonly name: string
  /** The §7.2 display status of the row. */
  readonly status: TeamUiMemberInstance['displayStatus']
}

/** One expanded activity row (the snapshot's current-work row, compact). */
export interface TeamDockActivityRow {
  /** Stable React key across projection frames (one current-work row per instance). */
  readonly key: string
  /** The instance the row belongs to. */
  readonly instanceId: string
  /** The instance label. */
  readonly label: string
  /** The admitted-work progress status; absent = no dot and no status text. */
  readonly status?: ProgressValue
  /** The row text (the subject, else the summary, else the live current action). */
  readonly subject?: string
}

/** The dock's expanded content: the member status rows plus the activity rows. */
export interface TeamDockContent {
  /** The current-roster member instances in snapshot order (the leader instance included). */
  readonly members: readonly TeamDockMemberRow[]
  /** The current-work activity rows in snapshot order. */
  readonly activities: readonly TeamDockActivityRow[]
}

/**
 * Whether the snapshot row is the Leader's own instance.
 *
 * R158-D1 (display semantics, decided 2026-12-06): the Leader row's
 * `RUNNING` lifecycle is a STRUCTURAL derivation, not a fact about work.
 * A durable Team root's member row carries no stored lifecycle at all
 * (`LeaderInstanceRecordDto`, invariant 14 — neither `childSessionId` nor
 * `lifecycle`), so the read port derives `RUNNING` for it on every frame
 * ("the leader of a live TeamSession is the admitted-active coordinator",
 * `projection-source.ts`). Counting that derived value made an entirely
 * idle team read 「1 运行中」 for its whole life — the count could never
 * reach zero, which is exactly what a trial user reported. So N counts
 * WORK: non-leader instances only. Nothing is hidden — the expanded
 * roster still lists the Leader row with its own status.
 *
 * Identity only, never inference: the leader is the row the projection
 * marked as such (`childSessionId === null`, the §7.2 leader contract) or
 * whose template is a `leader` template. Labels and ids are not consulted.
 * @param member - one roster row.
 * @param leaderTemplateIds - the template ids declared `kind: 'leader'`.
 * @returns `true` when the row is the Leader instance.
 */
function isLeaderRow(
  member: TeamUiMemberInstance,
  leaderTemplateIds: ReadonlySet<string>,
): boolean {
  return member.childSessionId === null || leaderTemplateIds.has(member.templateId)
}

/**
 * Count the D23 readout over the whole team: N is the NON-leader member
 * instances in the running lifecycle (the raw frozen lifecycle — never the
 * session-log overlay — archived/disposed instances never counted, and the
 * Leader's structurally-derived row excluded per R158-D1), M is the frozen
 * team-wide pending control count read directly from the ledger summary.
 * @param snapshot - the normalized team snapshot.
 * @returns the team-wide counts.
 */
export function deriveTeamDockCounts(snapshot: TeamUiSnapshot): TeamDockCounts {
  const leaderTemplateIds = new Set(
    snapshot.templates
      .filter(template => template.kind === 'leader')
      .map(template => template.templateId),
  )
  let runningSessions = 0
  for (const member of snapshot.members) {
    if (member.fromHistory) continue
    if (isLeaderRow(member, leaderTemplateIds)) continue
    if (member.lifecycle === 'RUNNING') runningSessions += 1
  }
  return { runningSessions, pendingControls: snapshot.ledgerSummary.pendingControlCount }
}

/**
 * Project the expanded content: every current-roster member instance
 * (history-only rows skipped, the leader instance included) plus every
 * current-work activity row, each field read straight from the snapshot.
 * @param snapshot - the normalized team snapshot.
 * @returns the compact member status rows and activity rows.
 */
export function deriveTeamDockContent(snapshot: TeamUiSnapshot): TeamDockContent {
  const members: TeamDockMemberRow[] = []
  for (const member of snapshot.members) {
    if (member.fromHistory) continue
    members.push({
      key: member.instanceId,
      instanceId: member.instanceId,
      name: member.label,
      status: member.displayStatus,
    })
  }
  const activities: TeamDockActivityRow[] = snapshot.activity.map(row => ({
    key: row.instanceId,
    instanceId: row.instanceId,
    label: row.label,
    ...(row.status !== undefined ? { status: row.status } : {}),
    ...(row.subject !== undefined ? { subject: row.subject }
      : row.summary !== undefined ? { subject: row.summary }
      : row.currentAction !== undefined ? { subject: row.currentAction }
      : {}),
  }))
  return { members, activities }
}

/**
 * What the dock title button does on THIS render (R160, issue #832).
 *
 * The dock's own session is a team session, and clicking 「团队」 while the
 * page already sits on that session can only explain where the view tab is
 * (Seam 4 — cross-entry view activation — is absent from the served app; see
 * `openTeamTab` in the mount). But the SAME dock also renders on the hero
 * (a page with no session selected, e.g. after a reload of a world whose
 * durable Team root is alive): there the user is outside the team and the
 * native `openSession` seam IS available, so the button must take them back
 * instead of explaining a tab they cannot reach.
 *
 * `teamResolved` is the projection check (only a session that resolves to a
 * team may be opened from this summary); `currentSessionId` is the
 * main-view selection resolved in the first-party `publishMain` order.
 *
 * @param input - the click context.
 * @returns `'open'` when the native session open is the right action,
 *   `'hint'` when the view-tab notice is.
 */
export function resolveDockEntryAction(input: {
  readonly sessionId: string
  readonly currentSessionId: string | null
  readonly teamResolved: boolean
}): 'open' | 'hint' {
  if (!input.teamResolved) return 'hint'
  if (input.currentSessionId === input.sessionId) return 'hint'
  return 'open'
}
