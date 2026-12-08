/**
 * The global New Team entry (frozen UI design §3.1 MUST, the R118 gap):
 * an additive action fixed at `sidebar.footer.action`, independent of any
 * session — the always-discoverable way into the Team-owned creation
 * overlay. Opening the overlay creates NO DSH Session (§3.1: "不创建 DSH
 * Session"; §2.2: no fake blank Session); the overlay mounts the SAME
 * TeamCreationPanel the zero-state "Start Team from Here" path uses, with
 * no handoff face or source (the panel then renders exactly the T7
 * surface — TeamCreationPanel.tsx: absent source → no handoff block).
 *
 * Visual pattern: the native sidebar New Session row (SidebarRoot.tsx
 * L189–200: Tooltip delay 500ms disabled in the wide state, where the
 * button carries its own label; icon-only + tooltip on the rail). The
 * glyph is IconUserOutlineMedium (a member icon, deliberately NOT the native
 * New Session chat glyph — §3.1: "不与原生 New Session 使用完全相同 icon").
 *
 * The component is registered by the mount core through the
 * `sidebar.footer.action` slot (id `team-new`, order 10); the inject face
 * carries the frozen S5-A creation wrappers plus the native session
 * switch, so the overlay's create-success navigation goes through the
 * same public `ctx.uiWorkspace.openSession` seam as every other Team
 * surface (0.1.5: `ctx.sessions.open`).
 */
import { useMemo, useState } from 'react'
import { IconUserOutlineMedium, Tooltip } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
// Type-only: the ui-conversation contract merge carries the global
// `useWorkspaces` seat (GlobalStandardProps) this component reads; the
// `sidebar.footer.action` SlotMap entry itself is mirrored by
// team-mount-core.ts (ui-sidebar is not linked into this package).
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {
  ProjectionSyncAssessment,
  RemoteCatalogGetParams,
  RemoteIntentProbeParams,
  RemoteResponse,
  RemoteTeamAdmitInitialWorkParams,
  RemoteTeamCreateParamsV2,
} from '../../../remote/src/index.js'
import type { TeamPresetRow } from '../model/team-intent-model.js'
import {
  emptyTeamIntentDraft,
  teamWorkspaceOptions,
} from '../model/team-intent-model.js'
import { TeamCreationPanel } from './TeamCreationPanel.js'
import styles from './NewTeamEntry.module.css'

/**
 * The injected face of the global New Team entry: the S5-A creation face
 * members (the frozen Remote wrappers verbatim) plus the creation-path
 * session open (D-3 — the host-created root, with the one host-list
 * re-pull) — the same seams the TeamView zero-state panel consumes — and
 * the current-selection read the R121 draft prefill consumes.
 */
export interface NewTeamEntryInjected {
  /** `catalog.list` (raw RemoteResponse). */
  readonly listCatalog: () => Promise<RemoteResponse>
  /** `catalog.get` (one blueprint at one revision). */
  readonly getCatalog: (params: RemoteCatalogGetParams) => Promise<RemoteResponse>
  /** `intent.probe` (the pre-creation compatibility probe). */
  readonly probeCompatibility: (params: RemoteIntentProbeParams) => Promise<RemoteResponse>
  /**
   * `team.create` (contract v2, TCM M4 / plan §15.6) — the workspace-
   * aware CREATE-ONLY creation (binds the TeamSession to the resolved
   * workspace on the named root; stamps contract version 2).
   */
  readonly teamCreate: (params: RemoteTeamCreateParamsV2) => Promise<RemoteResponse>
  /**
   * `team.admitInitialWork` (contract v2, v2-only method, TCM M4 / plan
   * §15.6) — the deferred creation-time initial work (stamps contract
   * version 2).
   */
  readonly teamAdmitInitialWork: (params: RemoteTeamAdmitInitialWorkParams) => Promise<RemoteResponse>
  /**
   * The creation-path session open (D-3): opens the host-created root
   * session, re-pulling the host list once when the stream increment
   * lags the RPC. Rejects when the session is unknown after the re-pull.
   */
  readonly openCreatedSession: (sessionId: string) => Promise<void>
  /** ISSUE #834: the durable post-creation progress notice (best-effort). */
  readonly announceCreatedTeam?: (teamSessionId: string) => void
  /**
   * D4-A1 (Team D1-D6 repair v2): the post-mutation projection refresh —
   * the existing generation-safe pull. The overlay's creation panel calls
   * it exactly once per terminal create/handoff success, targeting the
   * NEW team's id, so a UI-initiated team creation updates without F5.
   */
  readonly pullProjection: (teamSessionId: string) => Promise<ProjectionSyncAssessment>
  /** The runtime preset rows (the S0 seam-6 mapping; broken rows filtered). */
  readonly listAgentPresets: () => Promise<readonly TeamPresetRow[]>
  /** The currently selected native session id (the 0.1.7 main-view read, `retainedBy.mainView`; null = none). */
  readonly currentSessionId: () => string | null
}

/** Full entry props: owner share (`wide`), injected face, and locale seat. */
export type NewTeamEntryProps =
  & PropsRuntime<'sidebar.footer.action'>
  & InjectFace<NewTeamEntryInjected>
  & PropsLocale<'team'>

/**
 * The sidebar-foot New Team action (UI §3.1): the trigger row plus the
 * Team-owned creation overlay. The draft is component-local (fresh on
 * every open, UI §5.3 page-run state — never authority); the panel is
 * the shared TeamCreationPanel, unmodified.
 * @param props - the owner `wide` flag, the injected creation face, and
 *   the team dictionary.
 * @returns the trigger row (and the overlay while open).
 */
export function NewTeamEntry(props: NewTeamEntryProps): React.JSX.Element {
  const {
    wide,
    listCatalog, getCatalog, probeCompatibility, teamCreate, teamAdmitInitialWork,
    openCreatedSession, announceCreatedTeam, pullProjection, listAgentPresets, currentSessionId,
    useWorkspaces, t,
  } = props
  const [overlayOpen, setOverlayOpen] = useState(false)
  // UI §5.3: the intent draft is page-run UI state only (never authority).
  // The overlay holds its own copy — a fresh empty draft on every open.
  const [draft, setDraft] = useState(emptyTeamIntentDraft)
  const workspaceViews = useWorkspaces(s => s.items)
  const workspaces = useMemo(() => teamWorkspaceOptions(workspaceViews), [workspaceViews])

  const openOverlay = (): void => {
    // §3.1: opening the overlay creates NO session — it only mounts the
    // Team-owned panel on a fresh draft.
    // R121 (live-trial finding): prefill the draft from the current
    // selection (the §32.2 prefill pattern, session-independent): the
    // workspace containing the current session. TCM M4 (plan §15.6): the
    // selected workspace is REAL again — the v2 `team.create` binds the
    // created TeamSession to the resolved workspace (the host resolves it
    // through the public workspace registry, TCM M2); the user can still
    // change the pick in the panel (or clear it back to Default).
    const sid = currentSessionId()
    const sourceWorkspaceId = sid === null || workspaceViews === undefined
      ? null
      : workspaceViews.find(w => w.sessionIds.some(id => id === sid))?.workspaceId ?? null
    // R157 (live-trial finding, R152-B; corrected for issue #854): a global
    // entry (no current session, or a current session that belongs to no
    // workspace — e.g. a team root created before this fix) used to open with
    // NO workspace. The create path no longer leaves such a team unregistered:
    // `attachCreatedRootToWorkspace` registers the runtime's default directory
    // as a Workspace and attaches the root to it, so the team is grouped and
    // restores after a reload/restart. The prefill remains a convenience (one
    // registered workspace → unambiguous choice); with several we keep "none"
    // and let the panel's hint say the fallback registers the default
    // directory.
    const onlyWorkspaceId = workspaceViews?.length === 1 ? workspaceViews[0]?.workspaceId ?? null : null
    const workspaceId = sourceWorkspaceId ?? onlyWorkspaceId
    setDraft({ ...emptyTeamIntentDraft, workspaceId })
    setOverlayOpen(true)
  }
  const closeOverlay = (): void => {
    setOverlayOpen(false)
  }
  // The close timing (TCM M4, plan §7 minimum UI constraint): the overlay
  // closes ONLY on the panel's terminal-success face (`onCreated`) — after
  // the two-stage flow settles (root created + open AND, when initial work
  // is pending, the deferred `team.admitInitialWork` v2 admitted it). A
  // second-stage failure keeps the overlay MOUNTED on the opened real Root
  // with the panel's typed error lane + the retryable token (no new banner
  // architecture); a failed open likewise keeps the overlay visible; the
  // root remains openable from the session list either way.

  return (
    <>
      <Tooltip label={t('entry.label')} delayMs={500} disabled={wide}>
        <button
          type="button"
          className={wide ? styles.wide : styles.rail}
          aria-label={t('entry.label')}
          data-new-team-entry
          onClick={openOverlay}
        >
          <IconUserOutlineMedium size={wide ? 14 : 18} />
          {wide && <span className={styles.label}>{t('entry.label')}</span>}
        </button>
      </Tooltip>
      {overlayOpen && (
        <div
          className={styles.backdrop}
          data-new-team-overlay
          onClick={closeOverlay}
        >
          <div
            className={styles.dialog}
            role="dialog"
            aria-modal="true"
            aria-label={t('entry.label')}
            onClick={event => event.stopPropagation()}
          >
            <TeamCreationPanel
              listCatalog={listCatalog}
              getCatalog={getCatalog}
              probeCompatibility={probeCompatibility}
              teamCreate={teamCreate}
              teamAdmitInitialWork={teamAdmitInitialWork}
              openCreatedSession={openCreatedSession}
              announceCreatedTeam={announceCreatedTeam}
              onCreated={closeOverlay}
              pullProjection={pullProjection}
              listAgentPresets={listAgentPresets}
              workspaces={workspaces}
              draft={draft}
              onDraftChange={setDraft}
              onCancel={closeOverlay}
              t={t}
            />
          </div>
        </div>
      )}
    </>
  )
}
