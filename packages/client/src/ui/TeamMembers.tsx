/**
 * The "团队" tab's member-group section (the second of the four sections):
 * the fixed leading leader row (the "回到 leader" entry, anchored to the
 * first leader-kind instance — synthesized from the team session when the
 * rows carry none, rendered even then) plus one group per member template.
 * A group's container row reads `Name · N 活跃`; its expansion lists the
 * member's instance rows — the five-state display status
 * (created/running/settled/archived/disposed, read straight from the
 * snapshot per plan §7.2), the latest tool call or the action placeholder,
 * and a waiting badge while control requests are unresolved (the badge is
 * completeness-aware per plan §7.3: hidden under a partial ledger).
 * Clicking the leading row or an instance row switches the current session
 * to the child session (D9); the group and instance rows whose session is
 * the current one highlight (D7).
 *
 * P9-T5 (S3-C) mechanical adaptation (plan §8.4): the section reads the
 * Team-mode snapshot + durable-ledger model instead of the leader-keyed view;
 * the three-state status vocabulary becomes the five-state §7.2 display
 * status (the "bound" state is superseded by "created").
 *
 * P9-T7 (S5-B) extension (UI §17/§23/§40, Gate P9-G5): an instance row is
 * now a container `div` wrapping the session-navigation button and a
 * lifecycle-gated action cluster — send work / follow-up / message /
 * archive / restore / dispose (the §40 matrix; `Yes` = lifecycle-allowed,
 * policy may still block at admission). Each command runs through the
 * injected command face with a fresh local request token; NO optimistic
 * authority patch is applied (the post-success projection pull is the
 * state authority), and a typed failure lands verbatim (code + message +
 * token echo) in the row's error note. Teammate group rows carry the §17
 * "+" create-instance entry (never the leader row) opening the §17.1
 * template / label / group / workspace dialog (with the
 * `fresh_per_delegation` copy). When the command face is absent the
 * section stays display-only (T5 behavior).
 */
import { useMemo, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import { StateDot, type StateDotState } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  ProjectionSyncAssessment,
  RemoteMemberCreateParams,
  RemoteMemberFollowupParams,
  RemoteMemberLifecycleParams,
  RemoteMemberSendParams,
  RemoteResponse,
} from '../../../remote/src/index.js'
import type {
  TeamUiLedgerModel, TeamUiSnapshot,
} from '../model/team-ui-snapshot.js'
import {
  deriveTeamMembers,
  type TeamMemberGroupRow, type TeamMemberInstanceRow,
} from '../model/team-members-model.js'
import {
  buildMemberCreateParams,
  buildMemberFollowupParams,
  buildMemberLifecycleParams,
  buildMemberSendParams,
  createRequestTokenGenerator,
  memberActionLabel,
  memberActionsForLifecycle,
  parseMemberCommandOutcome,
  type MemberActionLabel,
  type MemberCommandKind,
  type MemberCommandOutcome,
  type MemberInstanceCommand,
  type MemberLifecycle,
} from '../model/team-member-commands.js'
import type {
  MemberStopCancelOutcome,
  MemberStopOutcome,
} from '../model/member-stop.js'
import type { TeamWorkspaceOption } from '../model/team-intent-model.js'
import type { TeamOpenModeOutcome } from '../plugin/team-mount-core.js'
import {
  TeamConfirmDialog,
  TeamCreateMemberDialog,
  TeamMemberMessageDialog,
  TeamMemberPromptDialog,
  type MemberCreateDraft,
} from './TeamMemberDialogs.js'
import type { TeamKey } from './locales.js'
import styles from './TeamMembers.module.css'

/** The members section props: the vNext snapshot pair, the current session, the D9 navigation callback, and the team dictionary. */
export interface TeamMembersProps {
  /** The normalized team snapshot (the projection side of the §7.1 pair). */
  snapshot: TeamUiSnapshot
  /** The durable ledger model (the completeness-aware badge authority). */
  ledger: TeamUiLedgerModel
  /**
   * G5 (2026-10-16 round): the ledger sequences named by the v9
   * `team.listCorruptControlLegs` read (the same set the ledger joins for
   * its corrupt-record marker). A pending row the strict reader refused is
   * not adjudicable by anyone, so it must not inflate a member's pending
   * badge. Absent (pre-v9 host / no corruption read wired) → the legacy
   * count stands unchanged.
   */
  corruptControlSequences?: ReadonlySet<number>
  /** The current session id (the framework session kit); its group and instance rows highlight. */
  currentSessionId: string
  /** Switch the current session to the clicked row's child session. */
  onSelectSession: (sessionId: string) => void
  /** The S5-B command face; absent → the section stays display-only. */
  memberCommands?: TeamMembersCommandFace
  /**
   * D2 (Team D1-D6 repair v2, D6): the explicit open-in-Team-mode entry —
   * the AWAITED two-phase sequence over the team session (the v3
   * `team.ensureRootLive` guarantee before the native open). Absent → the
   * leader row stays the D1 surface (no entry, no badge).
   */
  openTeamMode?: (rootSessionId: string) => Promise<TeamOpenModeOutcome>
  /**
   * D3 (Team D1-D6 repair v2, D6) — C1 rewire (guide §10.2): the
   * EXPLICIT ordinary-mode fallback entry ("以普通模式打开", v2 plan
   * §1.1.3) — the AWAITED two-phase sequence in the mount (the v5
   * `team.prepareOrdinaryOpen` one-shot permit, then the pure native
   * session open; ZERO Team ensure / ZERO Team Agent side effects — no
   * ensure-live step). A settled rejection renders the leader row's
   * async error note (never a silent failure). The entry's promise is
   * "no Team ensure is performed / activated as an ordinary Session
   * Agent" — never a tool-removal claim (a live Team agent is adopted
   * as-is). Present ONLY on the root/leader row. Absent → the leader
   * row stays the D2 surface (no ordinary entry).
   */
  openOrdinaryMode?: (rootSessionId: string) => Promise<void>
  /**
   * D2/D3 (D6): the per-root client-local open-mode read — WHICH explicit
   * entry this client used while the session selection is still on the
   * root: 'team' for openTeamMode, 'ordinary' for the ordinary entry
   * (D3); `null` otherwise (reset on every session switch away). The
   * mode badge source. Absent → no badge.
   */
  teamOpenMode?: (rootSessionId: string) => 'team' | 'ordinary' | null
  /** The workspace choices for the create dialog (absent/empty → hidden field). */
  workspaces?: readonly TeamWorkspaceOption[]
  /** The team dictionary translate seat. */
  t: PropsLocale<'team'>['t']
}

/**
 * The S5-B member command face (Gate P9-G5): the frozen Remote command
 * wrappers (raw `RemoteResponse`, typed error intact) plus the
 * post-success projection pull.
 */
export interface TeamMembersCommandFace {
  /** `member.create` — admit one member instance. */
  memberCreate: (params: RemoteMemberCreateParams) => Promise<RemoteResponse>
  /** `member.send` — a coordination message to the member's Chat. */
  memberSend: (params: RemoteMemberSendParams) => Promise<RemoteResponse>
  /** `member.followup` — send work / follow-up / resume (new-work admission). */
  memberFollowup: (params: RemoteMemberFollowupParams) => Promise<RemoteResponse>
  /** `member.archive`. */
  memberArchive: (params: RemoteMemberLifecycleParams) => Promise<RemoteResponse>
  /** `member.restore` (ARCHIVED → SETTLED, no model call). */
  memberRestore: (params: RemoteMemberLifecycleParams) => Promise<RemoteResponse>
  /** `member.dispose`. */
  memberDispose: (params: RemoteMemberLifecycleParams) => Promise<RemoteResponse>
  /**
   * PD-34 (MEMBER-STOP) — stop ONE Member: durably pause its goal, abort its
   * current turn, and re-read the durable phase. Optional so the existing
   * command faces (and their tests) keep compiling unchanged; absent → the
   * per-Member stop control is not rendered (the section never imitates a
   * stop locally).
   */
  memberStop?: (params: {
    readonly teamSessionId: string
    readonly instanceId: string
    readonly sessionId: string
  }) => Promise<MemberStopOutcome>
  /**
   * PD-34 — stop the LEADER's CURRENT TURN only. Deliberately NOT the team
   * stop: Preview does not propagate a Leader stop to the Members it already
   * delegated to (measured in PD-30 S5), and the Leader row says so.
   */
  leaderStopTurn?: (rootSessionId: string) => Promise<MemberStopCancelOutcome>
  /** The post-success projection pull (the final-state authority).
   * (repair 20260927, S1-C2) the tightened assessment: the member-command
   * background read reports its failure through the SAME visible state
   * surface — the projection store state the TeamView header renders
   * (the pull itself publishes it; no per-row note lane). */
  pullProjection: (teamSessionId: string) => Promise<ProjectionSyncAssessment>
}

/** PD-34: the lifecycle states whose Member can still be stopped (live rows). */
function canStopMember(lifecycle: MemberLifecycle): boolean {
  return lifecycle !== 'ARCHIVED' && lifecycle !== 'DISPOSED'
}

/**
 * PD-34: the human-readable cancel token (the outcome's explicit abort
 * result; never inferred from the RPC's mere arrival).
 * @param cancel - the typed abort outcome.
 * @returns a short stable token for the note.
 */
function cancelToken(cancel: MemberStopCancelOutcome): string {
  return cancel.kind === 'refused' ? `refused:${cancel.code}` : cancel.kind
}

/**
 * PD-34/PD-35: render one stop outcome as a note. Every branch names what was
 * OBSERVED (the phase re-read from the goal service) or the verbatim refusal.
 * `stopped` is reserved for a re-read that confirmed `paused`; the other two
 * pause-written results say the stop is NOT confirmed and never render "已停止".
 * @param outcome - the settled stop outcome.
 * @param t - the team dictionary.
 * @returns the note text.
 */
function stopNote(
  outcome: MemberStopOutcome,
  t: PropsLocale<'team'>['t'],
): string {
  switch (outcome.kind) {
    case 'stopped':
      return t('member.stop.stopped', {
        phase: outcome.observedPhase,
        revision: outcome.revision,
        cancel: cancelToken(outcome.cancel),
      })
    case 'pause-contradicted':
      return t('member.stop.contradicted', {
        phase: outcome.observedPhase,
        revision: outcome.revision,
        cancel: cancelToken(outcome.cancel),
      })
    case 'pause-unverified':
      return t('member.stop.unverified', {
        revision: outcome.revision,
        cancel: cancelToken(outcome.cancel),
      })
    case 'no-goal':
      return t('member.stop.noGoal', { cancel: cancelToken(outcome.cancel) })
    case 'already-inactive':
      return t('member.stop.already', {
        phase: outcome.phase,
        cancel: cancelToken(outcome.cancel),
      })
    case 'read-refused':
      return t('member.stop.error', { code: outcome.code, message: outcome.message })
    case 'pause-refused':
      return t('member.stop.error', { code: outcome.code, message: outcome.message })
    case 'unavailable':
      return t('member.stop.unavailable')
  }
}

/** The preserved typed error of one command (G5: verbatim wire values). */
export type MemberCommandError = Extract<MemberCommandOutcome, { readonly ok: false }>

const INSTANCE_STATUS_KEYS = {
  created: 'view.members.created',
  running: 'view.members.running',
  settled: 'view.members.settled',
  archived: 'view.members.archived',
  disposed: 'view.members.disposed',
} as const satisfies Record<TeamMemberInstanceRow['status'], TeamKey>

const ACTION_LABEL_KEYS = {
  sendWork: 'member.action.sendWork',
  followup: 'member.action.followup',
  resume: 'member.action.resume',
  message: 'member.action.message',
  archive: 'member.action.archive',
  restore: 'member.action.restore',
  dispose: 'member.action.dispose',
} as const satisfies Record<MemberActionLabel, TeamKey>

/**
 * Map an instance display status onto the four StateDot states.
 * Provisional T5 mapping (T6 may refine lifecycle colors): created: amber,
 * running: blue, settled/archived/disposed: green (terminal states).
 * @param status - the instance row's display status.
 * @returns the dot state.
 */
function memberDot(status: TeamMemberInstanceRow['status']): StateDotState {
  switch (status) {
    case 'created': return 'warning'
    case 'running': return 'ongoing'
    case 'settled': return 'done'
    case 'archived': return 'done'
    case 'disposed': return 'done'
  }
}

/**
 * The instance id carried by the row key
 * (`instanceId:childSessionId:index`, team-members-model).
 * @param instance - the row.
 * @returns the instance id.
 */
function instanceInstanceKey(instance: TeamMemberInstanceRow): string {
  return instance.key.split(':')[0]!
}

/** The one-open-dialog state (exactly one dialog at a time). */
type OpenMemberDialog =
  | { readonly kind: 'create'; readonly group: TeamMemberGroupRow }
  | { readonly kind: 'followup'; readonly instance: TeamMemberInstanceRow }
  | { readonly kind: 'send'; readonly instance: TeamMemberInstanceRow }
  | { readonly kind: 'archive'; readonly instance: TeamMemberInstanceRow }
  | { readonly kind: 'dispose'; readonly instance: TeamMemberInstanceRow }

/** The instance-row props: the projection row, the highlight, the switch callback, the command state, and the dictionary. */
interface InstanceRowProps {
  readonly instance: TeamMemberInstanceRow
  /** True when the instance's session is the current session. */
  readonly current: boolean
  /** Switch to the instance's session; absent when the row binds none. */
  readonly onSelect?: (() => void) | undefined
  /** Start one allowed command for the row; absent → display-only. */
  readonly onCommand?: ((kind: MemberInstanceCommand) => void) | undefined
  /** The in-flight command kind for the row (disables the cluster). */
  readonly pendingKind?: MemberInstanceCommand | undefined
  /** The last typed failure for the row (the error note). */
  readonly error?: MemberCommandError | undefined
  /**
   * PD-34 — start the per-Member Stop for this row; absent when the host
   * exposes no goal/session namespace (then no control is rendered).
   */
  readonly onStop?: (() => void) | undefined
  /** PD-34 — the stop request is in flight (disables the control). */
  readonly stopPending?: boolean | undefined
  /** PD-34 — the settled stop outcome (the observed note under the row). */
  readonly stopOutcome?: MemberStopOutcome | undefined
  readonly t: PropsLocale<'team'>['t']
}

/** One instance row: the navigation button, the lifecycle-gated action cluster, the error note. */
function InstanceRow({
  instance, current, onSelect, onCommand, pendingKind, error, onStop, stopPending, stopOutcome, t,
}: InstanceRowProps): React.JSX.Element {
  const pending = instance.pendingControlCount
  const actions = onCommand === undefined
    ? []
    : memberActionsForLifecycle(instance.lifecycle)
  return (
    <div
      className={styles.instanceRow}
      data-member-instance
      data-status={instance.status}
      data-current={current || undefined}
      data-member-command-pending={pendingKind}
    >
      <button
        type="button"
        className={styles.instanceNav}
        data-member-instance-nav
        disabled={onSelect === undefined}
        onClick={onSelect}
      >
        <span className={styles.dotSlot} aria-hidden="true">
          <StateDot state={memberDot(instance.status)} />
        </span>
        <span className={styles.instanceStatus} data-member-status-text>{t(INSTANCE_STATUS_KEYS[instance.status])}</span>
        <span className={styles.instanceAction} data-member-action>
          {instance.currentAction ?? t('view.members.action.empty')}
        </span>
        {pending !== null && pending > 0
          ? <span className={styles.waitingBadge} data-member-waiting>{t('view.members.waiting', { count: pending })}</span>
          : null}
      </button>
      {actions.length > 0
        ? (
          <div className={styles.actions} data-member-actions>
            {actions.map(kind => (
              <button
                key={kind}
                type="button"
                className={styles.actionButton}
                data-member-action-button={kind}
                disabled={pendingKind !== undefined}
                onClick={() => {
                  if (onCommand !== undefined) onCommand(kind)
                }}
              >
                {t(ACTION_LABEL_KEYS[memberActionLabel(kind, instance.lifecycle)])}
              </button>
            ))}
          </div>
        )
        : null}
      {error !== undefined
        ? (
          <div className={styles.commandError} data-member-command-error>
            {t('member.command.error', { code: error.code, message: error.message })}
            {error.requestToken !== null ? ` [${error.requestToken}]` : ''}
          </div>
        )
        : null}
      {/* PD-34 — the FIRST-CLASS per-Member Stop: it pauses THIS Member's
          goal durably and aborts its current turn. It is deliberately NOT
          the lifecycle `archive` (which ends the Member) and NOT a team-wide
          stop. The hint states the scope so the two are never confused. */}
      {onStop !== undefined
        ? (
          <div className={styles.memberStopRow} data-member-stop-row>
            <button
              type="button"
              className={styles.memberStopButton}
              data-member-stop
              title={t('member.stop.hint')}
              aria-label={t('member.stop.hint')}
              disabled={stopPending === true || undefined}
              onClick={onStop}
            >
              {t('member.stop.label')}
            </button>
            {stopOutcome !== undefined
              ? (
                <span className={styles.memberStopNote} data-member-stop-note>
                  {stopNote(stopOutcome, t)}
                </span>
              )
              : null}
          </div>
        )
        : null}
    </div>
  )
}

/** The group props: the model group, the resolved highlight, the current session, the switch callback, the command state, and the dictionary. */
interface MemberGroupProps {
  readonly group: TeamMemberGroupRow
  /** The group-row highlight (the caller resolves the leader against the team session). */
  readonly current: boolean
  /** The current session id (the per-instance highlight). */
  readonly currentSessionId: string
  /** Switch the current session to the named child session. */
  readonly onSelectSession: (sessionId: string) => void
  /** Switch to the team session (D10); present only on the leading row. */
  readonly onSelectLeader?: (() => void) | undefined
  /** Start one allowed command for a row; absent → display-only rows. */
  readonly onCommand?: ((kind: MemberInstanceCommand, instance: TeamMemberInstanceRow) => void) | undefined
  /** The in-flight command kind per instance key (the row cluster disable). */
  readonly pendingByInstance?: Readonly<Record<string, MemberCommandKind>>
  /** The last typed failure per instance key (the row error note). */
  readonly errorsByInstance?: Readonly<Record<string, MemberCommandError>>
  /** The §17 "+" entry; present only on teammate groups with a command face. */
  readonly onCreateInstance?: (() => void) | undefined
  /** PD-34 — stop one instance row (goal pause + turn abort). */
  readonly onStopInstance?: ((instance: TeamMemberInstanceRow) => void) | undefined
  /** PD-34 — the in-flight stop per instance key (disables the control). */
  readonly stopPendingByInstance?: Readonly<Record<string, boolean>>
  /** PD-34 — the settled stop outcome per instance key (the observed note). */
  readonly stopOutcomesByInstance?: Readonly<Record<string, MemberStopOutcome>>
  /** PD-34 — stop the LEADER's current turn only (present on the leader row). */
  readonly onStopLeader?: (() => void) | undefined
  /** PD-34 — the in-flight Leader-turn stop (disables the control). */
  readonly leaderStopPending?: boolean
  /** PD-34 — the settled Leader-turn stop outcome (the note under the row). */
  readonly leaderStopOutcome?: MemberStopCancelOutcome | undefined
  /** The in-flight create for the group's template (disables the "+" entry). */
  readonly createPending?: boolean
  /** The last typed create failure for the group's template (the group note). */
  readonly createError?: MemberCommandError | undefined
  /**
   * D2 (D6): the explicit open-in-Team-mode trigger — present ONLY on the
   * leader group row (absent → the leader row stays the D1 surface).
   */
  readonly openTeamMode?: (() => void) | undefined
  /** D2 (D6): the in-flight open-in-Team-mode mark (disables the entry). */
  readonly teamModePending?: boolean
  /** D2 (D6): the last typed open-in-Team-mode failure (the group note). */
  readonly teamModeError?: { readonly code: string; readonly message: string } | undefined
  /**
   * D3 (D6) — C1 rewire (guide §10.2): the explicit ordinary-mode
   * fallback trigger — present ONLY on the leader group row (the AWAITED
   * two-phase sequence in the mount — the v5 prepare permit, then the
   * pure native open; ZERO Team ensure / ZERO Team Agent side effects;
   * no ensure-live step; the promise is "no Team ensure is performed /
   * activated as an ordinary Session Agent", never a tool-removal
   * claim). Absent → the leader row stays the D2 surface (no ordinary
   * entry).
   */
  readonly openOrdinaryMode?: (() => Promise<void>) | undefined
  /** D3 (D6): the in-flight ordinary-mode open mark (disables the entry). */
  readonly ordinaryPending?: boolean
  /** D3 (D6): the last settled ordinary-mode open failure (the group note). */
  readonly ordinaryError?: { readonly code: string; readonly message: string } | undefined
  /**
   * D2/D3 (D6): the current open mode of the root — which explicit entry
   * this client used ('team' / 'ordinary') — or null (no badge).
   */
  readonly openMode?: 'team' | 'ordinary' | null
  readonly t: PropsLocale<'team'>['t']
}

/** One member group: the container row (plus the §17 "+" on teammate rows) and the instance expansion. */
function MemberGroup({
  group, current, currentSessionId, onSelectSession, onSelectLeader,
  onCommand, pendingByInstance, errorsByInstance, onCreateInstance,
  onStopInstance, stopPendingByInstance, stopOutcomesByInstance,
  onStopLeader, leaderStopPending, leaderStopOutcome,
  createPending, createError, openTeamMode, teamModePending, teamModeError,
  openOrdinaryMode, ordinaryPending, ordinaryError, openMode, t,
}: MemberGroupProps): React.JSX.Element {
  const name = group.name ?? t('member.leader')
  const label = `${name} · ${t('view.members.active', { count: group.activeCount })}`
  // PD-34: the per-Member stop is rendered only when the host face exists AND
  // the row still has a live lifecycle + a bound child session to address.
  const stopEnabled = onStopInstance !== undefined
  return (
    <div className={styles.group} data-member-group data-current={current || undefined}>
      {onSelectLeader === undefined
        ? (
          <div className={styles.groupRow} data-member-group-row>
            <span className={styles.groupName} data-member-group-name>{label}</span>
            {onCreateInstance !== undefined
              ? (
                <button
                  type="button"
                  className={styles.createButton}
                  data-member-create-instance
                  aria-label={t('member.action.create')}
                  disabled={createPending || undefined}
                  onClick={onCreateInstance}
                >
                  +
                </button>
              )
              : null}
          </div>
        )
        : (
          <>
          <button
            type="button"
            className={styles.groupRow}
            data-member-group-row
            data-leader="true"
            onClick={onSelectLeader}
          >
            <span className={styles.groupName} data-member-group-name>{label}</span>
          </button>
           {/* D2 (D6): the dedicated open-in-Team-mode entry on the root/
               leader row (the explicit "以 Team 模式打开 / 回到 Leader"
               entry — the face-only trigger; the AWAITED two-phase
               sequence lives in the mount). ABSENT without the face (the
               D1 surface is unchanged). D3 (D6): the explicit
               ordinary-mode fallback entry ("以普通模式打开") shares the
               SAME row — the pure native open (no team-remote call, no
               ensure-live step); its title carries the semantic promise
               (no Team ensure is performed / team_* tools are NOT
               guaranteed — never a tool-removal claim). The current
               open-mode badge renders beside the entries while this
               client sits on the root: 'team' for the Team entry,
               'ordinary' for the ordinary entry (v2 plan §1.1.5). */}
           {(openTeamMode !== undefined || openOrdinaryMode !== undefined)
             ? (
               <div className={styles.teamModeRow} data-team-mode-row>
                 {openTeamMode !== undefined
                   ? (
                     <button
                       type="button"
                       className={styles.teamModeOpen}
                       data-team-mode-open
                       disabled={teamModePending === true || undefined}
                       onClick={openTeamMode}
                     >
                       {t('view.members.openTeamMode')}
                     </button>
                   )
                   : null}
                 {openOrdinaryMode !== undefined
                   ? (
                     <button
                       type="button"
                       className={styles.teamModeOpen}
                       data-team-ordinary-open
                       disabled={ordinaryPending === true || undefined}
                       title={t('view.members.openOrdinaryMode.hint')}
                       onClick={openOrdinaryMode}
                     >
                       {t('view.members.openOrdinaryMode')}
                     </button>
                   )
                   : null}
                 {(openMode === 'team' || openMode === 'ordinary')
                   ? (
                     <span
                       className={styles.teamModeBadge}
                       data-team-mode-badge
                       data-open-mode={openMode}
                     >
                       {openMode === 'team'
                         ? t('view.members.openMode.team')
                         : t('view.members.openMode.ordinary')}
                     </span>
                   )
                   : null}
               </div>
             )
             : null}
          {teamModeError !== undefined
            ? (
              <div className={styles.commandError} data-member-command-error data-team-mode-error>
                {t('view.members.openMode.error', {
                  code: teamModeError.code,
                  message: teamModeError.message,
                })}
              </div>
            )
            : null}
          {/* PD-34 — the LEADER row's stop entry. Its copy is deliberately
              different from a Member's: it stops the Leader's CURRENT TURN
              only. Preview does not propagate that to the Members the Leader
              already delegated to (PD-30 S5 measured +14/+13/+13 rounds on
              three Members after the root turn aborted), so the hint says so
              and the note repeats it after the click. */}
          {onStopLeader !== undefined
            ? (
              <div className={styles.memberStopRow} data-leader-stop-row>
                <button
                  type="button"
                  className={styles.memberStopButton}
                  data-leader-stop
                  title={t('member.stop.leader.hint')}
                  aria-label={t('member.stop.leader.hint')}
                  disabled={leaderStopPending === true || undefined}
                  onClick={onStopLeader}
                >
                  {t('member.stop.leader.label')}
                </button>
                {leaderStopOutcome !== undefined
                  ? (
                    <span className={styles.memberStopNote} data-leader-stop-note>
                      {leaderStopOutcome.kind === 'refused'
                        ? t('member.stop.leader.error', {
                          code: leaderStopOutcome.code,
                          message: leaderStopOutcome.message,
                        })
                        : t('member.stop.leader.note', { cancel: cancelToken(leaderStopOutcome) })}
                    </span>
                  )
                  : null}
              </div>
            )
            : null}
          {/* D3 (D6) — C1 rewire (guide §10.2): the settled rejection of
              the ordinary entry (typed code + message, the async error
              lane — never a silent failure, never swallowed). */}
          {ordinaryError !== undefined
            ? (
              <div className={styles.commandError} data-member-command-error data-team-ordinary-open-error>
                {t('view.members.openOrdinaryMode.error', {
                  code: ordinaryError.code,
                  message: ordinaryError.message,
                })}
              </div>
            )
            : null}
          </>
        )}
      {createError !== undefined
        ? (
          <div className={styles.commandError} data-member-command-error data-member-create-error>
            {t('member.command.error', { code: createError.code, message: createError.message })}
            {createError.requestToken !== null ? ` [${createError.requestToken}]` : ''}
          </div>
        )
        : null}
      <div className={styles.instances} data-member-instances>
        {group.instances.length === 0
          ? <span className={styles.noInstances} data-member-no-instances>{t('view.members.noInstances')}</span>
          : group.instances.map(instance => {
            const instanceId = instanceInstanceKey(instance)
            // Instance keys only ever hold instance commands; the group-row
            // 'create' lives under the separate `template:*` key space.
            const instancePending = pendingByInstance?.[instanceId]
            return (
              <InstanceRow
                key={instance.key}
                instance={instance}
                current={instance.childSessionId !== '' && instance.childSessionId === currentSessionId}
                onSelect={instance.childSessionId === '' ? undefined : () => { onSelectSession(instance.childSessionId) }}
                onCommand={onCommand === undefined ? undefined : kind => { onCommand(kind, instance) }}
                pendingKind={instancePending === 'create' ? undefined : instancePending}
                error={errorsByInstance?.[instanceId]}
                onStop={stopEnabled && canStopMember(instance.lifecycle) && instance.childSessionId !== ''
                  ? () => { onStopInstance?.(instance) }
                  : undefined}
                stopPending={stopPendingByInstance?.[instanceId] === true}
                stopOutcome={stopOutcomesByInstance?.[instanceId]}
                t={t}
              />
            )
          })}
      </div>
    </div>
  )
}

/**
 * The team member-group section (D8e, D8f, D9, D10) with the D7
 * highlight and the S5-B command flows (the §40 action matrix, the §17
 * create dialog, the §23 confirmations, the G5 typed-result discipline).
 * @param props - the vNext snapshot pair, the current session, the
 *   session-switch callback, the optional command face and workspace
 *   feed, and the dictionary.
 * @returns the members section.
 */
export function TeamMembers({
  snapshot, ledger, corruptControlSequences, currentSessionId, onSelectSession,
  memberCommands, openTeamMode, openOrdinaryMode, teamOpenMode, workspaces, t,
}: TeamMembersProps): React.JSX.Element {
  const model = deriveTeamMembers(snapshot, ledger, corruptControlSequences)
  const [open, setOpen] = useState<OpenMemberDialog | null>(null)
  const [pending, setPending] = useState<Readonly<Record<string, MemberCommandKind>>>({})
  const [errors, setErrors] = useState<Readonly<Record<string, MemberCommandError>>>({})
  // D2 (Team D1-D6 repair v2, D6): the leader row's explicit open-in-Team-
  // mode entry — the in-flight mark + the last typed failure (ONE verbatim
  // note). Page-run UI state only; the open-mode FACT stays in the mount.
  const [teamModePending, setTeamModePending] = useState(false)
  const [teamModeError, setTeamModeError] = useState<
    { readonly code: string; readonly message: string } | null
  >(null)
  // D3 (D6) — C1 rewire (guide §10.2): the leader row's explicit
  // ordinary-mode entry — the in-flight mark + the last settled
  // rejection (ONE verbatim note). Page-run UI state only; the
  // open-mode FACT stays in the mount.
  const [ordinaryPending, setOrdinaryPending] = useState(false)
  const [ordinaryError, setOrdinaryError] = useState<
    { readonly code: string; readonly message: string } | null
  >(null)
  // PD-34 (MEMBER-STOP): the per-Member stop is its OWN page-run state — the
  // observed durable outcome per instance (never an optimistic guess), and the
  // Leader row's turn-stop state. The lifecycle/§40 command state is untouched.
  const [stopPending, setStopPending] = useState<Readonly<Record<string, boolean>>>({})
  const [stopOutcomes, setStopOutcomes] = useState<Readonly<Record<string, MemberStopOutcome>>>({})
  const [leaderStopPending, setLeaderStopPending] = useState(false)
  const [leaderStopOutcome, setLeaderStopOutcome] = useState<MemberStopCancelOutcome | null>(null)
  const nextToken = useMemo(() => createRequestTokenGenerator('ui'), [])
  const teamSessionId = snapshot.teamSessionId
  const workspaceOptions = workspaces ?? []

  /**
   * Run one command to settlement (G5): mark the key pending, run the
   * request, on success pull the projection (the final-state authority),
   * on a typed failure keep the verbatim error on the key, on a transport
   * loss record the loss note; always clear the pending mark when it
   * still belongs to this command.
   * @param kind - the command kind (the pending-mark identity).
   * @param key - the instance id (or `template:<id>` for create).
   * @param token - the local request token (the loss-note echo).
   * @param request - the settled request thunk.
   */
  const dispatch = (
    kind: MemberCommandKind,
    key: string,
    token: string,
    request: () => Promise<RemoteResponse>,
  ): void => {
    const commands = memberCommands
    if (commands === undefined) return
    setOpen(null)
    setPending(prev => ({ ...prev, [key]: kind }))
    setErrors(prev => {
      const next = { ...prev }
      delete next[key]
      return next
    })
    void request()
      .then(parseMemberCommandOutcome)
      .then(outcome => {
        if (outcome.ok) {
          void commands.pullProjection(teamSessionId)
        } else {
          setErrors(prev => ({ ...prev, [key]: outcome }))
        }
      })
      .catch((error: unknown) => {
        setErrors(prev => ({
          ...prev,
          [key]: {
            ok: false,
            code: 'transport-loss',
            message: error instanceof Error ? error.message : String(error),
            requestToken: token,
          },
        }))
      })
      .finally(() => {
        setPending(prev => {
          if (prev[key] !== kind) return prev
          const next = { ...prev }
          delete next[key]
          return next
        })
      })
  }

  /**
   * PD-34 — run the per-Member Stop through the face and render the OBSERVED
   * outcome (the durable phase the sequence re-read), never an optimistic
   * local patch. A transport throw is rendered as a typed failure; the row's
   * lifecycle and the projection are deliberately NOT touched locally.
   * @param instance - the target Member row (its `childSessionId` is the address).
   */
  const runStopMember = (instance: TeamMemberInstanceRow): void => {
    const commands = memberCommands
    const stop = commands?.memberStop
    if (stop === undefined) return
    const instanceId = instanceInstanceKey(instance)
    setStopPending(prev => ({ ...prev, [instanceId]: true }))
    setStopOutcomes(prev => {
      const next = { ...prev }
      delete next[instanceId]
      return next
    })
    void stop({
      teamSessionId,
      instanceId,
      sessionId: instance.childSessionId,
    })
      .then(outcome => {
        setStopOutcomes(prev => ({ ...prev, [instanceId]: outcome }))
      })
      .catch((error: unknown) => {
        setStopOutcomes(prev => ({
          ...prev,
          [instanceId]: {
            kind: 'read-refused',
            code: 'transport-loss',
            message: error instanceof Error ? error.message : String(error),
          },
        }))
      })
      .finally(() => {
        setStopPending(prev => {
          if (prev[instanceId] !== true) return prev
          const next = { ...prev }
          delete next[instanceId]
          return next
        })
      })
  }

  /**
   * PD-34 — run the LEADER row's turn stop (cancel only). The note states the
   * non-propagation fact; no Member rows are touched, locally or remotely.
   */
  const runStopLeaderTurn = (): void => {
    const commands = memberCommands
    const stop = commands?.leaderStopTurn
    if (stop === undefined) return
    setLeaderStopPending(true)
    setLeaderStopOutcome(null)
    void stop(teamSessionId)
      .then(outcome => {
        setLeaderStopOutcome(outcome)
      })
      .catch((error: unknown) => {
        setLeaderStopOutcome({
          kind: 'refused',
          code: 'transport-loss',
          message: error instanceof Error ? error.message : String(error),
        })
      })
      .finally(() => {
        setLeaderStopPending(false)
      })
  }

  /**
   * Run one instance command (send / follow-up / archive / restore /
   * dispose): build the frozen params with a fresh local token, then
   * settle through `dispatch`.
   * @param kind - the command kind.
   * @param instance - the target row.
   * @param text - the prompt text (follow-up) or message body (send).
   * @param subject - the optional message subject (send only).
   */
  const runInstanceCommand = (
    kind: MemberInstanceCommand,
    instance: TeamMemberInstanceRow,
    text?: string,
    subject?: string,
  ): void => {
    const commands = memberCommands
    if (commands === undefined) return
    const instanceId = instanceInstanceKey(instance)
    const token = nextToken()
    if (kind === 'send') {
      dispatch(kind, instanceId, token, () => commands.memberSend(buildMemberSendParams({
        teamSessionId,
        recipientInstanceId: instanceId,
        requestToken: token,
        body: text ?? '',
        ...(subject !== undefined ? { subject } : {}),
      })))
    } else if (kind === 'followup') {
      dispatch(kind, instanceId, token, () => commands.memberFollowup(buildMemberFollowupParams({
        teamSessionId,
        targetInstanceId: instanceId,
        requestToken: token,
        prompt: text ?? '',
      })))
    } else if (kind === 'archive') {
      dispatch(kind, instanceId, token, () => commands.memberArchive(buildMemberLifecycleParams(teamSessionId, instanceId)))
    } else if (kind === 'restore') {
      dispatch(kind, instanceId, token, () => commands.memberRestore(buildMemberLifecycleParams(teamSessionId, instanceId)))
    } else {
      dispatch(kind, instanceId, token, () => commands.memberDispose(buildMemberLifecycleParams(teamSessionId, instanceId)))
    }
  }

  /**
   * Run the §17 create dialog submit: the template delegation plus the
   * host-consumed payload fields (label required; group / workspace when
   * given), settled through `dispatch` on the group's template key.
   * @param group - the teammate group the "+" opened.
   * @param draft - the trimmed dialog fields.
   */
  const runCreateCommand = (group: TeamMemberGroupRow, draft: MemberCreateDraft): void => {
    const commands = memberCommands
    if (commands === undefined) return
    const token = nextToken()
    dispatch('create', `template:${group.templateId}`, token, () => commands.memberCreate(buildMemberCreateParams({
      teamSessionId,
      templateId: group.templateId,
      requestToken: token,
      label: draft.label,
      ...(draft.groupId !== undefined ? { groupId: draft.groupId } : {}),
      ...(draft.workspace !== undefined ? { workspace: draft.workspace } : {}),
    })))
  }

  /**
   * D2 (D6) — run the leader row's explicit open-in-Team-mode entry
   * through the face (the AWAITED two-phase sequence: the v3
   * `team.ensureRootLive` guarantee before the native open — the mount
   * owns the ordering and the client-local mode mark). On a typed
   * failure the note renders verbatim under the row; on success the
   * native switch (performed by the face) moves the current session and
   * the mode badge appears on the next render.
   */
  const runOpenTeamMode = (): void => {
    const face = openTeamMode
    if (face === undefined) return
    setTeamModePending(true)
    setTeamModeError(null)
    void face(teamSessionId).then(outcome => {
      if (!outcome.ok) {
        setTeamModeError({ code: outcome.code, message: outcome.message })
      }
    }).finally(() => {
      setTeamModePending(false)
    })
  }

  /**
   * D3 (D6) — C1 rewire (guide §10.2) — run the leader row's explicit
   * ordinary-mode entry through the face (the AWAITED two-phase
   * sequence: the v5 `team.prepareOrdinaryOpen` permit BEFORE the native
   * open — the mount owns the ordering and the client-local mode mark).
   * On a settled rejection the note renders verbatim under the row (the
   * typed code is the first `': '`-separated token of the mount's
   * `${code}: ${message}` error; the native-open seam error renders with
   * the fallback code) — never a silent failure, never swallowed. On
   * success the native switch (performed by the face) moves the current
   * session and the mode badge appears on the next render.
   */
  const runOpenOrdinaryMode = async (): Promise<void> => {
    const face = openOrdinaryMode
    if (face === undefined) return
    setOrdinaryPending(true)
    setOrdinaryError(null)
    try {
      await face(teamSessionId)
    } catch (error: unknown) {
      const rawMessage = error instanceof Error ? error.message : String(error)
      const separatorIndex = rawMessage.indexOf(': ')
      const code = separatorIndex > 0 ? rawMessage.slice(0, separatorIndex) : 'ORDINARY_OPEN_FAILED'
      const message = separatorIndex > 0 ? rawMessage.slice(separatorIndex + 2) : rawMessage
      setOrdinaryError({ code, message })
    } finally {
      setOrdinaryPending(false)
    }
  }

  const createTemplate = open?.kind === 'create'
    ? snapshot.templates.find(template => template.templateId === open.group.templateId)
    : undefined

  return (
    <div className={styles.root} data-team-members>
      <MemberGroup
        group={model.leader}
        current={snapshot.teamSessionId === currentSessionId}
        currentSessionId={currentSessionId}
        onSelectSession={onSelectSession}
        onSelectLeader={() => { onSelectSession(snapshot.teamSessionId) }}
        openTeamMode={openTeamMode === undefined ? undefined : runOpenTeamMode}
        teamModePending={teamModePending}
        teamModeError={teamModeError === null ? undefined : teamModeError}
        openOrdinaryMode={openOrdinaryMode === undefined ? undefined : runOpenOrdinaryMode}
        ordinaryPending={ordinaryPending}
        ordinaryError={ordinaryError === null ? undefined : ordinaryError}
        openMode={teamOpenMode?.(teamSessionId) ?? null}
        onStopLeader={memberCommands?.leaderStopTurn === undefined ? undefined : runStopLeaderTurn}
        leaderStopPending={leaderStopPending}
        leaderStopOutcome={leaderStopOutcome === null ? undefined : leaderStopOutcome}
        t={t}
      />
      {model.groups.map(group => (
        <MemberGroup
          key={group.templateId}
          group={group}
          current={group.instances.some(instance => instance.childSessionId === currentSessionId)}
          currentSessionId={currentSessionId}
          onSelectSession={onSelectSession}
          onCommand={memberCommands === undefined ? undefined : (kind, instance) => {
            if (kind === 'restore') {
              // §23.4: restore is a direct click (no confirmation, no model
              // call — ARCHIVED → SETTLED after the real admission).
              runInstanceCommand('restore', instance)
            } else {
              setOpen({ kind, instance })
            }
          }}
          pendingByInstance={pending}
          errorsByInstance={errors}
          onCreateInstance={memberCommands === undefined
            ? undefined
            : () => { setOpen({ kind: 'create', group }) }}
          createPending={pending[`template:${group.templateId}`] === 'create'}
          createError={errors[`template:${group.templateId}`]}
          onStopInstance={memberCommands?.memberStop === undefined ? undefined : runStopMember}
          stopPendingByInstance={stopPending}
          stopOutcomesByInstance={stopOutcomes}
          t={t}
        />
      ))}
      {open !== null && memberCommands !== undefined && (
        open.kind === 'create'
          ? createTemplate !== undefined
            ? (
              <TeamCreateMemberDialog
                template={createTemplate}
                workspaces={workspaceOptions}
                onSubmit={draft => { runCreateCommand(open.group, draft) }}
                onCancel={() => { setOpen(null) }}
                t={t}
              />
            )
            : null
          : open.kind === 'archive'
            ? (
              <TeamConfirmDialog
                title={t('member.archive.title')}
                body={t('member.archive.plain')}
                warning={open.instance.lifecycle === 'RUNNING' ? t('member.archive.running') : undefined}
                confirmLabel={t('member.archive.confirm')}
                cancelLabel={t('member.archive.cancel')}
                onConfirm={() => { runInstanceCommand('archive', open.instance) }}
                onCancel={() => { setOpen(null) }}
                t={t}
              />
            )
            : open.kind === 'dispose'
              ? (
                <TeamConfirmDialog
                  title={t('member.dispose.title')}
                  body={t('member.dispose.body')}
                  confirmLabel={t('member.dispose.confirm')}
                  cancelLabel={t('member.dispose.cancel')}
                  onConfirm={() => { runInstanceCommand('dispose', open.instance) }}
                  onCancel={() => { setOpen(null) }}
                  t={t}
                />
              )
              : open.kind === 'followup'
                ? (
                  <TeamMemberPromptDialog
                    title={t('member.send.title', { member: open.instance.label })}
                    placeholder={t('member.send.prompt.placeholder')}
                    submitLabel={t('member.send.submit')}
                    cancelLabel={t('member.send.cancel')}
                    onSubmit={text => { runInstanceCommand('followup', open.instance, text) }}
                    onCancel={() => { setOpen(null) }}
                    t={t}
                  />
                )
                : (
                  <TeamMemberMessageDialog
                    title={t('member.message.title', { member: open.instance.label })}
                    onSubmit={(body, subject) => { runInstanceCommand('send', open.instance, body, subject) }}
                    onCancel={() => { setOpen(null) }}
                    t={t}
                  />
                )
      )}
    </div>
  )
}
