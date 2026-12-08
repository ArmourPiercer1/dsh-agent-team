/**
 * P9-T7 (S5-A) — the New Team creation panel (UI doc §3–§9, plan P9-S5
 * S5-A; Gate P9-G5): the blueprint picker over the frozen `catalog.list` /
 * `catalog.get` rows, the revision select, the native workspace picker
 * (`useWorkspaces` rows, hidden when the feed is empty), the runtime
 * AgentPreset select (UI §7: `team` recommended default; free switching
 * re-runs the probe), the initial-work draft, and the live `intent.probe`
 * compatibility block — PASS ✓ Ready, WARNING list + explicit (never
 * default-checked) acknowledgement, FATAL ✕ with no Continue-anyway
 * (the §7.4 complete-persona preset conflict gets its dedicated copy).
 *
 * Create sequence (UI §4.3 canonical order, locked T7; D-3 revision; TCM
 * M4 two-stage v2, plan §15.6): CREATING → freeze the attempt snapshot
 * ({@link planTeamCreateAttempt}: the minted Root session id
 * `session-<uuid>`, {@link mintRootSessionId}; the selected workspace's
 * OPTION PATH — never the id; the trimmed prompt; the draft-owned stable
 * work token) → `team.create` v2 (workspace-aware, CREATE-ONLY: NO
 * initialWork — the host binds the TeamSession to the resolved workspace,
 * creates the session under the minted id, and starts the root leader
 * agent: NO native pre-created session, which would carry the standard
 * preset agent the host cannot replace) → `openCreatedSession(rootId)`
 * (one host-list re-pull covers the stream increment lagging the RPC) →
 * when the attempt carries initial work: `team.admitInitialWork` v2 (the
 * deferred creation-time initial work through the Team
 * compatibility/admission authority). On a typed failure at ANY stage the
 * panel stays mounted on the retained lane with the typed error preserved
 * verbatim (NO optimistic authority patch) and a RETRY: a stage
 * create/open failure re-runs the flow from `team.create` v2 on the SAME
 * retained root (cold-root recovery); a stage work failure re-sends ONLY
 * the admit with the SAME stable token + prompt (the real Root stays
 * open). The flow never calls a native `sessions.create` and never falls
 * into an ordinary New Session.
 *
 * Authority discipline: the selected preset reaches the pre-creation
 * probe ONLY through the frozen `environmentFacts` channel (a persona
 * fact for the selected preset id; the domain engine treats a missing
 * fact as unavailable, which is how the §7.4 structural FATAL is
 * reached). The warning ack is a LOCAL UI gate: the frozen probe carries
 * no ack param, and the durable `compatibility.ack` applies
 * post-creation. Everything rendered after the create click is either the
 * retained typed Remote error or the opened Root session — never a
 * locally patched "success".
 */
import { useEffect, useRef, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots'
import type {
  ProjectionSyncAssessment,
  RemoteCatalogGetParams,
  RemoteHandoffCreateParams,
  RemoteHandoffPrepareParams,
  RemoteIntentProbeParams,
  RemoteResponse,
  RemoteTeamAdmitInitialWorkParams,
  RemoteTeamCreateParamsV2,
} from '../../../remote/src/index.js'
import type {
  IntentBlueprintDetail,
  IntentBlueprintRow,
  IntentCatalog,
  IntentCompatibility,
  IntentCompatibilityStatus,
  IntentCreateLabel,
  TeamCreateAttempt,
  TeamIntentDraft,
  TeamPresetRow,
  TeamWorkspaceOption,
} from '../model/team-intent-model.js'
import {
  intentCreateGate,
  intentEnvironmentFacts,
  personaFatalLane,
  mintRootSessionId,
  parseBlueprintDetail,
  parseCatalogList,
  parseCompatibilityResult,
  planTeamCreateAttempt,
  selectDefaultPresetId,
} from '../model/team-intent-model.js'
import {
  runTeamCreateFlow,
  type TeamCreateFlowStage,
} from '../model/team-create-flow.js'
import {
  createRequestTokenGenerator,
} from '../model/team-member-commands.js'
import {
  HANDOFF_DECISION_OPTIONS,
  handoffDecisionActions,
  handoffRetryPlan,
  parseHandoffCreateState,
  parseHandoffPrepareValue,
  type HandoffCreateStateWire,
  type HandoffDecisionOption,
  type HandoffPrepareValueWire,
} from '../model/team-handoff.js'
import type { TeamKey } from './locales.js'
import styles from './TeamCreationPanel.module.css'

/** The create button label per gate state (the locale-owned copy). */
const CREATE_LABEL_KEYS: Record<IntentCreateLabel, TeamKey> = {
  create: 'intent.create',
  createAndSend: 'intent.createAndSend',
  acknowledge: 'intent.acknowledge',
}

/** The `data-intent-status` vocabulary (the four wire statuses + UI phases). */
type PanelCompatStatus = IntentCompatibilityStatus | 'checking' | 'unknown' | 'none'

/** The typed create failure (code + message preserved verbatim from the Remote). */
export interface TeamCreateError {
  readonly code: string
  readonly message: string
}

/**
 * The panel's create-error lane (TCM M4): the typed failure PLUS the flow
 * stage it belongs to. `create` / `open` → the retained root (RETRY re-
 * runs the flow from `team.create` v2 — cold-root recovery); `work` → the
 * real Root is already open (RETRY re-sends ONLY the admit, same stable
 * token + prompt — the at-most-one initial-work slot is per-root).
 */
export interface TeamCreateLaneError extends TeamCreateError {
  readonly stage: TeamCreateFlowStage
}

/**
 * The handoff source (UI §32.2: the current Session A + its workspace).
 * Absent (with the face) → no handoff block; the panel is the T7 surface.
 */
export interface TeamCreationHandoffSource {
  /** The source Session A (never converted, never mutated — §32.2). */
  readonly sourceSessionId: string
  /** A's workspace (the default-workspace prefill; null when unknown). */
  readonly sourceWorkspaceId: string | null
}

/**
 * The frozen `handoff.*` face (wired at T9): raw `RemoteResponse`, typed
 * error intact (G5). `handoff.prepare` is the read-only one-shot summary
 * preview; `handoff.create` is the start-team-from-here command (the host
 * snapshots the source itself — NO native root on this path).
 */
export interface TeamCreationHandoffFace {
  readonly prepare: (params: RemoteHandoffPrepareParams) => Promise<RemoteResponse>
  readonly create: (params: RemoteHandoffCreateParams) => Promise<RemoteResponse>
}

/** The New Team panel props (the injected face members are wired at T9). */
export interface TeamCreationPanelProps {
  /** `catalog.list` (raw RemoteResponse; parsing stays in the model layer). */
  readonly listCatalog: () => Promise<RemoteResponse>
  /** `catalog.get` (one blueprint at one revision). */
  readonly getCatalog: (params: RemoteCatalogGetParams) => Promise<RemoteResponse>
  /** `intent.probe` (the pre-creation compatibility probe). */
  readonly probeCompatibility: (params: RemoteIntentProbeParams) => Promise<RemoteResponse>
  /**
   * `team.create` (contract v2, TCM M4 / plan §15.6) — the workspace-
   * aware CREATE-ONLY creation: binds the TeamSession to the resolved
   * workspace, creates the host session under the named root, and starts
   * the root leader agent. Stamps contract version 2 (the ONLY creation
   * wrapper the new UI uses; every non-create wrapper stays v1, §15.3).
   */
  readonly teamCreate: (params: RemoteTeamCreateParamsV2) => Promise<RemoteResponse>
  /**
   * `team.admitInitialWork` (contract v2, v2-only method, TCM M4 / plan
   * §15.6) — the deferred creation-time initial work, admitted through
   * the Team compatibility/admission authority after the root is open.
   */
  readonly teamAdmitInitialWork: (params: RemoteTeamAdmitInitialWorkParams) => Promise<RemoteResponse>
  /**
   * The creation-path session open (D-3): opens the host-created root
   * session (the host mints it during `team.create` v2 — the client only
   * mints the id), re-pulling the host list once when the stream
   * increment lags the RPC. Rejects when the session is unknown even
   * after the re-pull (the error lane).
   */
  readonly openCreatedSession: (sessionId: string) => Promise<void>
  /**
   * TCM M4 (plan §7 minimum UI constraint) — the terminal-success face:
   * called exactly ONCE when the two-stage flow settles successfully
   * (root created + open AND, when the attempt carried initial work, the
   * deferred work admitted). The owning surface (the entry overlay / the
   * zero-state panel) may then close; on ANY failure the face is NOT
   * called and the panel keeps its error lane + retry mounted (the
   * overlay stays on the opened Root — no new banner architecture).
   */
  readonly onCreated?: () => void
  /**
   * D4-A1 (Team D1-D6 repair v2) — the post-mutation projection refresh:
   * called EXACTLY ONCE per terminal create-flow success — the standard
   * two-stage flow's `{ ok: true }`, or the `handoff.create` stored state
   * settled to `completed` / `completed-without-handoff` after the Root
   * opens — targeting the NEW team's id (invariant 9: the minted Root
   * session id IS the TeamSession id), so a UI-initiated team creation
   * updates the projection without F5. Never called on a typed /
   * transport failure, a non-terminal stored state (`awaiting-decision` /
   * `creation-failed` / `canceled`), or a read (the T7 catalog precedent).
   * Fire-and-forget: the generation-safe pull settles typed failures into
   * its own store state and never rejects, so a failed pull cannot break
   * the success lane. Absent → the T7/T8 behavior (the new session's
   * TeamView cold-pull is the only refresh).
   */
  readonly pullProjection?: (teamSessionId: string) => Promise<ProjectionSyncAssessment>
  /**
   * ISSUE #834 (round 147) — the post-creation progress notice: called
   * EXACTLY ONCE per terminal create success, right after the Root opens
   * (and, for the two-stage flow, after the deferred work is admitted),
   * with the NEW team's id. The host routes it into the created session's
   * own conversation through the documented business-notification seam, so
   * the "team was created" feedback survives the panel/overlay closing.
   * Best-effort by contract (the mount core never throws here); absent →
   * no notice (the pre-round-147 behavior).
   */
  readonly announceCreatedTeam?: (teamSessionId: string) => void
  /**
   * The runtime preset rows (the S0 seam-6 mapping; R168: broken rows stay in
   * the roster carrying the host's reason so they render disabled, never
   * disappear).
   */
  readonly listAgentPresets: () => Promise<readonly TeamPresetRow[]>
  /**
   * P9-T8 (S5-D): the handoff source (UI §32.2). Absent (or the face
   * absent) → no handoff block; the panel renders exactly as T7.
   */
  readonly handoffSource?: TeamCreationHandoffSource
  /** P9-T8 (S5-D): the frozen handoff face (see {@link TeamCreationHandoffFace}). */
  readonly handoffFace?: TeamCreationHandoffFace
  /** The native workspace feed options (absent/empty → the picker hides). */
  readonly workspaces: readonly TeamWorkspaceOption[]
  /** The draft (held by TeamView: persists within the page run, UI §5.3). */
  readonly draft: TeamIntentDraft
  /** Draft updates (the panel never mutates the draft in place). */
  readonly onDraftChange: (draft: TeamIntentDraft) => void
  /** Close the panel (the draft is retained in TeamView). */
  readonly onCancel: () => void
  /** The team dictionary translate seat. */
  readonly t: PropsLocale<'team'>['t']
}

/** A typed Remote failure rendered as `code: message` (verbatim, G5). */
function remoteFailureMessage(response: RemoteResponse): string {
  return response.ok ? '' : `${response.error.code}: ${response.error.message}`
}

/** A thrown error (channel loss / native create) rendered to a string. */
function throwableMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * The `data-intent-status` value for the current panel state (the four
 * wire statuses when a result has landed, `checking` while a probe is in
 * flight, `unknown` when none has (a loud state, never a silent ready),
 * `none` before any blueprint is selected).
 */
function panelCompatStatus(
  blueprintId: string | null,
  checking: boolean,
  compat: IntentCompatibility | undefined,
): PanelCompatStatus {
  if (blueprintId === null) return 'none'
  if (checking) return 'checking'
  if (compat === undefined || !compat.ok) return 'unknown'
  return compat.status
}

/** The New Team creation panel (UI §3–§9). */
export function TeamCreationPanel(props: TeamCreationPanelProps): React.JSX.Element {
  const {
    listCatalog, getCatalog, probeCompatibility, teamCreate, teamAdmitInitialWork,
    openCreatedSession, listAgentPresets, workspaces,
    handoffSource, handoffFace,
    draft, onDraftChange, onCancel, t, onCreated,
    pullProjection,
    announceCreatedTeam,
  } = props

  // -- catalog + per-row details (the §6 picker display names) -------------
  const [catalog, setCatalog] = useState<IntentCatalog | undefined>(undefined)
  const [catalogDetails, setCatalogDetails] = useState<Record<string, IntentBlueprintDetail | undefined>>({})
  // -- runtime presets (UI §7) ----------------------------------------------
  const [presets, setPresets] = useState<readonly TeamPresetRow[]>([])
  const [presetsReady, setPresetsReady] = useState(false)
  // -- probe + detail (generation-guarded: stale results are ignored) ------
  const [checking, setChecking] = useState(false)
  const [compat, setCompat] = useState<IntentCompatibility | undefined>(undefined)
  const [detail, setDetail] = useState<IntentBlueprintDetail | undefined>(undefined)
  // -- create (CREATING / the retained lane on the frozen attempt) ----------
  const [creating, setCreating] = useState(false)
  /**
   * TCM M4 — the frozen parameter snapshot of the current creation attempt
   * (plan §7.7): null = no attempt yet; set on the first create click and
   * retained on every later failure (the RETRY re-runs against it — a
   * changed draft can never alter a started create's parameters).
   */
  const [attempt, setAttempt] = useState<TeamCreateAttempt | null>(null)
  /** The typed failure lane (stage + code + message, verbatim, G5). */
  const [createError, setCreateError] = useState<TeamCreateLaneError | null>(null)
  // -- handoff (P9-T8 S5-D, UI §32): inert when the face or the source is
  // absent; enabled by default (§32.2) when both are present. -------------
  const [handoffEnabled, setHandoffEnabled] = useState<boolean>(
    handoffFace !== undefined && handoffSource !== undefined,
  )
  const [handoffPreparing, setHandoffPreparing] = useState(false)
  const [handoffSummary, setHandoffSummary] = useState<HandoffPrepareValueWire | null>(null)
  const [handoffPreviewOpen, setHandoffPreviewOpen] = useState(false)
  const [handoffPrepareError, setHandoffPrepareError] = useState<TeamCreateError | null>(null)
  const [handoffCreateBusy, setHandoffCreateBusy] = useState(false)
  const [handoffCreateState, setHandoffCreateState] = useState<HandoffCreateStateWire | null>(null)
  /** A typed `handoff.create` RESPONSE failure (no stored state). */
  const [handoffFailed, setHandoffFailed] = useState<TeamCreateError | null>(null)
  const [handoffRequestToken, setHandoffRequestToken] = useState<string | null>(null)
  const [handoffCanceled, setHandoffCanceled] = useState(false)
  const handoffTokenGen = useRef(createRequestTokenGenerator('handoff-create'))

  // Latest draft/face refs: async settlements must never act on a stale
  // closure, and the settle-time ack reset must not feed the probe effect.
  const draftRef = useRef(draft)
  useEffect(() => { draftRef.current = draft }, [draft])
  const probeSeq = useRef(0)
  const detailSeq = useRef(0)

  const handoffActive = handoffFace !== undefined && handoffSource !== undefined

  // §32.2 prefill: the default workspace = the source session's workspace
  // (only when the native feed carries it and the user has not picked one
  // yet; the draft is page-run UI state, never authority).
  useEffect(() => {
    const source = handoffSource
    if (!handoffActive || source === undefined) return
    const workspaceId = source.sourceWorkspaceId
    if (workspaceId === null) return
    if (draftRef.current.workspaceId !== null) return
    if (!workspaces.some(option => option.id === workspaceId)) return
    onDraftChange({ ...draftRef.current, workspaceId })
  }, [handoffActive, handoffSource, workspaces, onDraftChange])

  // §32.3: enabling the handoff runs the read-only `handoff.prepare` once
  // (the one-shot summary PREVIEW). Its failure — including the production
  // fail-closed source surface — is rendered verbatim and NEVER blocks the
  // create: the `handoff.create` path snapshots the source itself.
  useEffect(() => {
    const face = handoffFace
    const source = handoffSource
    if (face === undefined || source === undefined) return
    if (!handoffEnabled) {
      // Unchecking CANCELS the one-shot read (UI §32.3): the summary and
      // preview state clear so a stale read can never ride along on a later
      // no-handoff create; re-checking re-runs the read (the effect
      // re-fires and the `live` guard above drops any in-flight response).
      setHandoffPreparing(false)
      setHandoffSummary(null)
      setHandoffPreviewOpen(false)
      setHandoffPrepareError(null)
      return
    }
    let live = true
    setHandoffPreparing(true)
    setHandoffPrepareError(null)
    setHandoffSummary(null)
    void face
      .prepare({ sourceSessionId: source.sourceSessionId })
      .then(response => {
        if (!live) return
        if (!response.ok) {
          setHandoffPrepareError({ code: response.error.code, message: response.error.message })
          return
        }
        setHandoffSummary(parseHandoffPrepareValue(response.value.data))
      })
      .catch(error => {
        if (!live) return
        setHandoffPrepareError({ code: 'native-error', message: throwableMessage(error) })
      })
      .finally(() => {
        if (live) setHandoffPreparing(false)
      })
    return () => { live = false }
  }, [handoffFace, handoffSource, handoffEnabled])

  // The catalog load — re-entrant (BP9, issue #2 blueprint-loading,
  // plan §13): the mount-once effect and the MANUAL "Refresh blueprints"
  // button ([data-intent-refresh-catalog]) share ONE generation-guarded
  // loader. No polling, no subscription — a second load happens only
  // when the user clicks (the no-HMR authoring loop: save/edit a saved
  // source file, click Refresh, the new source state is immediate). The
  // generation counter drops stale settlements (a slow first load can
  // never clobber a refresh the user already triggered), a refresh
  // rebuilds the per-row details from scratch, and a refresh whose new
  // catalog no longer carries the current selection resets it
  // explicitly (loud — never a stale draft pointing at a disappeared
  // blueprint).
  const catalogSeq = useRef(0)
  const onDraftChangeRef = useRef(onDraftChange)
  useEffect(() => { onDraftChangeRef.current = onDraftChange }, [onDraftChange])

  const reloadCatalog = (): void => {
    const seq = ++catalogSeq.current
    // A refresh rebuilds the per-row details from scratch (plan §13).
    setCatalogDetails({})
    void listCatalog().then(async response => {
      if (catalogSeq.current !== seq) return
      if (!response.ok) {
        setCatalog({ ok: false, message: remoteFailureMessage(response) })
        return
      }
      const parsed = parseCatalogList(response.value.data)
      if (!parsed.ok) {
        setCatalog({ ok: false, message: parsed.message })
        return
      }
      const rows = parsed.rows
      const details: Record<string, IntentBlueprintDetail | undefined> = {}
      await Promise.all(rows.map(async row => {
        try {
          const detailResponse = await getCatalog({
            blueprintId: row.blueprintId,
            blueprintRevision: row.latestRevision,
          })
          if (detailResponse.ok) details[row.blueprintId] = parseBlueprintDetail(detailResponse.value.data)
        } catch {
          // Per-row fail-safe: the option falls back to the blueprint id.
        }
      }))
      // Generation guard AGAIN after the detail fan-out (a refresh the
      // user triggered while this detail pass was in flight wins).
      if (catalogSeq.current !== seq) return
      setCatalogDetails(details)
      setCatalog(parsed)
      // Plan §13: a refresh whose new catalog no longer carries the
      // current selection resets it explicitly (the selection belongs to
      // the previous catalog state — never silently retained).
      const current = draftRef.current
      if (
        current.blueprintId !== null &&
        !rows.some(row => row.blueprintId === current.blueprintId)
      ) {
        onDraftChangeRef.current({ ...current, blueprintId: null, revision: null, ack: false })
      }
    }).catch(error => {
      if (catalogSeq.current !== seq) return
      setCatalog({ ok: false, message: throwableMessage(error) })
    })
  }

  useEffect(() => {
    reloadCatalog()
    return () => {
      // Unmount: bump the generation so any in-flight settlement is
      // dropped by the guard (the mount load's cleanup, subsumed by the
      // generation counter).
      catalogSeq.current++
    }
    // The injected face is built once per mount (T9 wiring); the load is
    // deliberately mount-scoped — the refresh is the manual button.
  }, [])

  // The preset rows (mount once): after they land, preselect the §7.2
  // default when the draft has no explicit selection yet.
  useEffect(() => {
    let live = true
    void listAgentPresets().then(rows => {
      if (!live) return
      setPresets(rows)
      setPresetsReady(true)
      const current = draftRef.current
      if (current.presetId === null) {
        const id = selectDefaultPresetId(rows)
        if (id !== null) onDraftChange({ ...current, presetId: id })
      }
    }).catch(() => {
      if (live) setPresetsReady(true)
    })
    return () => { live = false }
  }, [])

  // The live probe (UI §7.3: free preset switching re-runs compatibility):
  // re-fires on blueprint / revision / preset changes; the generation
  // counter drops stale settlements. The selected preset travels as the
  // persona environment fact (the only frozen environment channel).
  useEffect(() => {
    if (draft.blueprintId === null) {
      setCompat(undefined)
      setChecking(false)
      return
    }
    const seq = ++probeSeq.current
    setChecking(true)
    const params: RemoteIntentProbeParams = {
      blueprintId: draft.blueprintId,
      ...(draft.revision !== null ? { blueprintRevision: draft.revision } : {}),
      environmentFacts: intentEnvironmentFacts(draftRef.current, presets),
    }
    void probeCompatibility(params).then(response => {
      if (probeSeq.current !== seq) return
      setChecking(false)
      setCompat(
        response.ok
          ? parseCompatibilityResult(response.value.data)
          : { ok: false, message: remoteFailureMessage(response) },
      )
      // A new verdict binds to a new mismatch set: the local ack gate
      // resets (the frozen engine's drift semantics, UI §9.2).
      const current = draftRef.current
      if (current.ack) onDraftChange({ ...current, ack: false })
    }).catch(error => {
      if (probeSeq.current !== seq) return
      setChecking(false)
      setCompat({ ok: false, message: throwableMessage(error) })
    })
  }, [draft.blueprintId, draft.revision, draft.presetId, presets])

  // The selected blueprint's detail (the §6 display block under the
  // picker): one `catalog.get` per selection, generation-guarded.
  useEffect(() => {
    if (draft.blueprintId === null || draft.revision === null) {
      setDetail(undefined)
      return
    }
    const seq = ++detailSeq.current
    void getCatalog({
      blueprintId: draft.blueprintId,
      blueprintRevision: draft.revision,
    }).then(response => {
      if (detailSeq.current !== seq) return
      setDetail(response.ok ? parseBlueprintDetail(response.value.data) : undefined)
    }).catch(() => {
      if (detailSeq.current !== seq) return
      setDetail(undefined)
    })
  }, [draft.blueprintId, draft.revision])

  // A blueprint / revision change starts a NEW creation attempt: the
  // retained attempt snapshot and its error belong to the previous
  // attempt (the old bound root stays real and reachable; it is never
  // pretended away). NOTE: the workspace / initial-work selections are
  // deliberately NOT part of the attempt identity — retry freezes the
  // snapshotted workspace path and prompt (plan §7.7).
  useEffect(() => {
    setAttempt(null)
    setCreateError(null)
  }, [draft.blueprintId, draft.revision])

  const rows: readonly IntentBlueprintRow[] = catalog !== undefined && catalog.ok ? catalog.rows : []

  const setBlueprint = (blueprintId: string): void => {
    const row = rows.find(candidate => candidate.blueprintId === blueprintId)
    onDraftChange({
      ...draft,
      blueprintId: blueprintId === '' ? null : blueprintId,
      revision: row !== undefined ? row.latestRevision : null,
      ack: false,
    })
  }

  const setRevision = (raw: string): void => {
    onDraftChange({ ...draft, revision: raw === '' ? null : Number(raw), ack: false })
  }

  const setPreset = (presetId: string): void => {
    onDraftChange({ ...draft, presetId: presetId === '' ? null : presetId, ack: false })
  }

  const setWorkspace = (workspaceId: string): void => {
    onDraftChange({ ...draft, workspaceId: workspaceId === '' ? null : workspaceId })
  }

  const setInitialWork = (initialWork: string): void => {
    onDraftChange({ ...draft, initialWork })
  }

  const setAck = (ack: boolean): void => {
    onDraftChange({ ...draft, ack })
  }

  const gate = intentCreateGate(compat, checking, draft.ack, draft.initialWork)

  const runCreate = (retry: boolean): void => {
    if (creating) return
    if (!retry && !gate.enabled) return
    // A stale lane (the blueprint change already reset the attempt):
    // nothing to retry.
    if (retry && attempt === null) return
    // TCM M4 (plan §7.7): a previous stage-`work` failure resumes ONLY
    // the admit stage — the real Root is already open, and the SAME
    // stable token + prompt replay (the at-most-one initial-work slot is
    // per-root; a fresh token would be a different work intent). Every
    // other failure (and every fresh attempt) runs the full create →
    // open → (work) sequence.
    const resumeAt: 'work' | undefined =
      createError !== null && createError.stage === 'work' ? 'work' : undefined
    setCreating(true)
    setCreateError(null)
    void (async () => {
      let snap = attempt
      if (snap === null) {
        // 1) freeze the attempt snapshot from the CURRENT draft (plan
        // §7.2): the minted Root session id (D-3 — the HOST creates the
        // session under it during `team.create` v2; a native pre-create
        // is forbidden: the standard preset agent of a natively created
        // session can never be replaced), the selected workspace
        // option's PATH (never the id), the trimmed prompt, and the
        // draft-owned stable work token.
        const blueprintId = draft.blueprintId
        if (blueprintId === null) return
        const planned = planTeamCreateAttempt(blueprintId, draft, workspaces)
        if (!planned.ok) {
          // Unknown selected workspace: NO RPC (a local typed failure,
          // the id verbatim; the user re-picks and clicks Create again).
          setCreateError({
            code: 'WORKSPACE_UNRESOLVED',
            message: planned.workspaceId,
            stage: 'create',
          })
          return
        }
        snap = { ...planned.plan, rootSessionId: mintRootSessionId() }
        if (planned.plan.requestToken !== draft.rootWorkRequestToken) {
          // The draft owned no token yet: hand the minted one back so
          // the page-run draft owns it (UI §5.3: retained across panel
          // close/reopen within the run).
          onDraftChange({ ...draft, rootWorkRequestToken: planned.plan.requestToken })
        }
        setAttempt(snap)
      }
      // 2) the two-stage v2 flow (the pure orchestrator): `team.create`
      // v2 (workspace-aware, CREATE-ONLY — NO initialWork) → open the
      // real Root → (when work is pending) `team.admitInitialWork` v2.
      // Typed failures preserved verbatim (G5); the ONLY rejection kind
      // (channel loss / failed open) maps onto the local marker.
      const outcome = await runTeamCreateFlow(
        {
          create: teamCreate,
          openCreatedSession,
          admitInitialWork: teamAdmitInitialWork,
        },
        snap,
        resumeAt,
      )
      if (outcome.ok) {
        // D4-A1: terminal success — refresh the NEW team's projection via
        // the existing pull (generation-safe; invariant 9: the minted Root
        // id IS the team id) BEFORE the owning surface closes, so the
        // UI-initiated mutation updates without F5. Fire-and-forget: the
        // store settles failures into its own state, never rejects.
        void pullProjection?.(snap.rootSessionId)
        // ISSUE #834: the durable "created" feedback lands in the NEW root
        // session's conversation BEFORE the owning surface closes, so it is
        // still there after the modal/overlay is gone.
        announceCreatedTeam?.(snap.rootSessionId)
        // Terminal success: the owning surface may close (the entry
        // overlay closes only AFTER the deferred initial work settles —
        // plan §7 minimum UI constraint).
        onCreated?.()
      } else {
        setCreateError({ code: outcome.code, message: outcome.message, stage: outcome.stage })
      }
    })().finally(() => {
      setCreating(false)
    })
  }

  // -- the handoff create flow (P9-T8 S5-D, Gate P9-G5) ---------------------
  // The frozen `handoff.create` is a command flow: NO optimistic authority
  // patch (the panel renders the stored state / typed error verbatim), the
  // typed Remote result preserved (G5(b)). On a settled `completed` /
  // `completed-without-handoff` state the NEW team's projection is pulled
  // via the existing `pullProjection` right after the Root opens (D4-A1:
  // UI-initiated mutation, no F5) and the new session's TeamView
  // cold-pull remains the mirror's backstop (G5(c); D-3: the host-created
  // session, one host-list re-pull covers the stream lag) — and the
  // rendered final state comes from that Projection (G5(d)).

  /** The display failure: the typed response failure, else the stored
   * failing create state's code/message (verbatim, G5(b)). */
  const handoffFailure: TeamCreateError | null =
    handoffFailed !== null
      ? handoffFailed
      : handoffCreateState !== null &&
          (handoffCreateState.kind === 'awaiting-decision' || handoffCreateState.kind === 'creation-failed')
        ? { code: handoffCreateState.failureCode, message: handoffCreateState.failureMessage }
        : null

  const handoffActions: readonly HandoffDecisionOption[] =
    handoffCreateState !== null
      ? handoffDecisionActions(handoffCreateState)
      : handoffFailed !== null
        ? HANDOFF_DECISION_OPTIONS
        : []

  const invokeHandoffCreate = (token: string): void => {
    const face = handoffFace
    const source = handoffSource
    if (face === undefined || source === undefined || handoffCreateBusy || creating) return
    setHandoffCreateBusy(true)
    setHandoffFailed(null)
    setHandoffCanceled(false)
    setHandoffRequestToken(token)
    void face
      .create({ sourceSessionId: source.sourceSessionId, requestToken: token })
      .then(async (response) => {
        if (!response.ok) {
          // Typed create failure (no stored state): the §32.4 triad with a
          // fresh-token retry (no operation exists under the used token).
          setHandoffFailed({ code: response.error.code, message: response.error.message })
          return
        }
        const state = parseHandoffCreateState(response.value.data)
        setHandoffCreateState(state)
        if (state.kind === 'completed' || state.kind === 'completed-without-handoff') {
          // Root + TeamSession exist (invariant 9: the same id) → open the
          // Root (D-3: the host-created session, one host-list re-pull
          // covers the stream lag); the new session's TeamView
          // cold-pulls the projection.
          await openCreatedSession(state.rootSessionId)
          // D4-A1: the handoff command succeeded — refresh the NEW team's
          // projection via the existing pull (generation-safe; fire-and-
          // forget, the store never rejects) so the UI-initiated mutation
          // updates without F5. Non-terminal states (awaiting-decision /
          // creation-failed / canceled) never reach this line.
          void pullProjection?.(state.rootSessionId)
          // ISSUE #834: same post-create notice on the handoff path.
          announceCreatedTeam?.(state.rootSessionId)
        }
      })
      .catch(error => {
        // Channel loss (the only Remote rejection kind) or a failed
        // creation-path open: a local marker.
        setHandoffFailed({ code: 'native-error', message: throwableMessage(error) })
      })
      .finally(() => {
        setHandoffCreateBusy(false)
      })
  }

  const runHandoffRetry = (): void => {
    const face = handoffFace
    const source = handoffSource
    if (face === undefined || source === undefined) return
    if (handoffCreateState === null) {
      // Typed response failure: nothing stored to replay → a fresh token.
      invokeHandoffCreate(handoffTokenGen.current())
      return
    }
    // §10.5 idempotency mapping: creation-failed → SAME token (the host
    // re-drives creation only); awaiting-decision → FRESH token.
    const plan = handoffRetryPlan(
      handoffCreateState,
      source.sourceSessionId,
      handoffRequestToken ?? '',
      handoffTokenGen.current(),
    )
    if (plan !== null) invokeHandoffCreate(plan.requestToken)
  }

  const continueWithoutHandoff = (): void => {
    // Client-local EXPLICIT user decision (§32.4; plan §10.5: no backend
    // method): the standard non-handoff create sequence (minted root id +
    // `team.create`, the host starts the leader — D-3) — a new team
    // WITHOUT handoff provenance.
    setHandoffFailed(null)
    setHandoffCreateState(null)
    setHandoffRequestToken(null)
    setHandoffCanceled(false)
    setHandoffEnabled(false)
    runCreate(false)
  }

  const cancelHandoff = (): void => {
    // Client-local: the attempt is discarded; NO Remote call (plan §10.5).
    setHandoffFailed(null)
    setHandoffCreateState(null)
    setHandoffRequestToken(null)
    setHandoffCanceled(true)
  }

  /** The create button: with the handoff on (and no stored attempt and no
   * canceled decision) the frozen `handoff.create` runs (NO native root);
   * otherwise the T7 standard sequence. A CANCELED handoff (the user's
   * explicit no-handoff decision) routes every later create to the
   * standard path: cancel is terminal within the panel run (the checkbox
   * is disabled after it), so a plain create click must not silently
   * re-open the handoff attempt. */
  const handleCreateClick = (): void => {
    if (
      handoffActive && handoffEnabled && !handoffCanceled &&
      handoffCreateState === null && handoffFailed === null &&
      !handoffCreateBusy && !creating
    ) {
      invokeHandoffCreate(handoffTokenGen.current())
      return
    }
    runCreate(false)
  }

  const status = panelCompatStatus(draft.blueprintId, checking, compat)
  const selectedRow = rows.find(row => row.blueprintId === draft.blueprintId)
  // R168 (operator-measured): the host marks an unmountable preset with a
  // one-line `broken` diagnostic. The row stays visible (disabled) and a
  // draft already pointing at it gets the verbatim reason plus the remedy —
  // it is never silently replaced by another preset.
  const selectedPresetRow = presets.find(row => row.id === draft.presetId)

  return (
    <div className={styles.panel} data-team-creation-panel>
      <h2 className={styles.title}>{t('intent.title')}</h2>

      <label className={styles.field}>
        <span className={styles.fieldLabel}>{t('intent.blueprint')}</span>
        <select
          className={styles.select}
          data-intent-blueprint
          value={draft.blueprintId ?? ''}
          // A FAILED catalog load disables the picker too (loud, never
          // silent: the surface is inert and the verbatim note states why).
          disabled={catalog === undefined || !catalog.ok}
          onChange={event => setBlueprint(event.target.value)}
        >
          {catalog === undefined && <option value="">{t('intent.blueprint.loading')}</option>}
          {catalog !== undefined && !catalog.ok && <option value="">{t('intent.blueprint.empty')}</option>}
          {catalog !== undefined && catalog.ok && catalog.rows.length === 0 && (
            <option value="">{t('intent.blueprint.empty')}</option>
          )}
          {/* Trial finding (R119): with a non-empty catalog and no explicit
              pick, the controlled value '' matches NO option, so the browser
              silently displays the first row as if selected — the user then
              sees "s8v-bp-1 (rev 1)" while draft.blueprintId is still null
              (probe never runs, create gate permanently closed, compat block
              empty). The explicit placeholder owns the empty value so the
              unselected state is loud, never silent (§38); it is disabled so
              it cannot be re-picked once a row is selected. */}
          {catalog !== undefined && catalog.ok && rows.length > 0 && draft.blueprintId === null && (
            <option value="" disabled>{t('intent.blueprint.placeholder')}</option>
          )}
          {rows.map(row => {
            const rowDetail = catalogDetails[row.blueprintId]
            return (
              <option key={row.blueprintId} value={row.blueprintId}>
                {rowDetail !== undefined && rowDetail.displayName !== undefined
                  ? `${rowDetail.displayName} (rev ${String(row.latestRevision)})`
                  : `${row.blueprintId} (rev ${String(row.latestRevision)})`}
              </option>
            )
          })}
        </select>
      </label>

      {/* BP9 (issue #2 blueprint-loading, plan §13) — the MANUAL catalog
          refresh (the recovery path after a failed first load, and the
          no-HMR authoring loop after saving/editing a saved source).
          Visible once the first load has settled (success or failure);
          never during the initial in-flight load (no accidental
          double-request). */}
      {catalog !== undefined && (
        <div className={styles.catalogActions}>
          <button
            type="button"
            className={styles.secondary}
            data-intent-refresh-catalog
            onClick={reloadCatalog}
          >
            {t('intent.blueprint.refresh')}
          </button>
        </div>
      )}

      {catalog !== undefined && !catalog.ok && (
        <div className={styles.error} data-intent-error data-intent-catalog-error>
          {t('intent.blueprint.error', { message: catalog.message })}
        </div>
      )}

      {detail !== undefined && (
        <div className={styles.detail} data-intent-detail>
          {detail.displayName !== undefined && (
            <span className={styles.detailName} data-intent-detail-name>{detail.displayName}</span>
          )}
          {detail.source !== undefined && (
            <span className={styles.detailSource} data-intent-detail-source>{detail.source}</span>
          )}
          {detail.description !== undefined && (
            <p className={styles.detailDescription} data-intent-detail-description>{detail.description}</p>
          )}
          <span className={styles.detailTemplates} data-intent-detail-templates>
            {String(detail.templateCount)}
          </span>
        </div>
      )}

      {selectedRow !== undefined && (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('intent.revision')}</span>
          <select
            className={styles.select}
            data-intent-revision
            value={draft.revision === null ? '' : String(draft.revision)}
            onChange={event => setRevision(event.target.value)}
          >
            {selectedRow.revisions.map(revision => (
              <option key={revision} value={String(revision)}>
                {String(revision)}
              </option>
            ))}
          </select>
        </label>
      )}

      {workspaces.length > 0 ? (
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('intent.workspace')}</span>
          <select
            className={styles.select}
            data-intent-workspace
            value={draft.workspaceId ?? ''}
            onChange={event => setWorkspace(event.target.value)}
          >
            <option value="">{t('intent.workspace.placeholder')}</option>
            {workspaces.map(option => (
              <option key={option.id} value={option.id}>{option.title}</option>
            ))}
          </select>
          {draft.workspaceId === null && (
            <p className={styles.hint} data-intent-workspace-unset>
              {t('intent.workspace.unsetHint')}
            </p>
          )}
        </label>
      ) : (
        // R157 (live-trial finding, R152-B; corrected for issue #854): the
        // picker renders only when the native feed has rows (UI §8), and the
        // zero-row case used to stay silent. The consequence claimed here used
        // to be "bound to the default directory and NO registry entry
        // (未分组, reload cannot restore)" — that is no longer true: the create
        // completion registers that directory as a Workspace and attaches the
        // root to it, so the team is grouped and restores. The hint now states
        // that behavior (and offers the explicit alternative).
        <p className={styles.hint} data-intent-workspace-empty>
          {t('intent.workspace.emptyHint')}
        </p>
      )}

      {handoffActive && handoffSource !== undefined && (
        <div className={styles.handoff} data-intent-handoff>
          <span className={styles.handoffTitle} data-intent-handoff-title>
            {t('handoff.title')}
          </span>
          <span data-intent-handoff-source>
            {t('handoff.source', { id: handoffSource.sourceSessionId })}
          </span>
          <label data-intent-handoff-generate>
            <input
              type="checkbox"
              data-intent-handoff-checkbox
              checked={handoffEnabled}
              disabled={
                creating || handoffCreateBusy ||
                handoffCreateState !== null || handoffFailed !== null || handoffCanceled
              }
              onChange={event => {
                const enabled = event.target.checked
                setHandoffEnabled(enabled)
                setHandoffPreparing(false)
                setHandoffSummary(null)
                setHandoffPrepareError(null)
                setHandoffPreviewOpen(false)
              }}
            />
            <span>{t('handoff.generate')}</span>
          </label>
          {handoffPreparing && (
            <p className={styles.handoffNote} data-intent-handoff-preparing>
              {t('handoff.preparing')}
            </p>
          )}
          {handoffSummary !== null && (
            <div className={styles.handoffReady} data-intent-handoff-ready>
              <span data-intent-handoff-ready-label>{t('handoff.ready')}</span>
              <button
                type="button"
                className={styles.secondary}
                data-intent-handoff-preview
                onClick={() => setHandoffPreviewOpen(open => !open)}
              >
                {t('handoff.preview')}
              </button>
              {handoffPreviewOpen && (
                <div className={styles.handoffPreview} data-intent-handoff-preview-body>
                  <p data-intent-handoff-summary-title>{handoffSummary.title}</p>
                  <ul data-intent-handoff-summary-bullets>
                    {handoffSummary.bullets.map(bullet => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
          {handoffPrepareError !== null && (
            <p className={styles.handoffError} data-intent-handoff-prepare-error>
              {t('governance.error', {
                message: `${handoffPrepareError.code}: ${handoffPrepareError.message}`,
              })}
            </p>
          )}
          {handoffFailure !== null && (
            <div
              className={styles.handoffFailed}
              data-intent-handoff-failed
              data-intent-handoff-failed-code={handoffFailure.code}
              data-intent-handoff-failed-token={handoffRequestToken ?? ''}
            >
              <p>
                {t('handoff.failed', {
                  message: `${handoffFailure.code}: ${handoffFailure.message}`,
                })}
              </p>
              <div className={styles.handoffTriad}>
                {handoffActions.includes('retry') && (
                  <button
                    type="button"
                    className={styles.secondary}
                    data-intent-handoff-retry
                    disabled={handoffCreateBusy}
                    onClick={runHandoffRetry}
                  >
                    {t('handoff.retry')}
                  </button>
                )}
                {handoffActions.includes('continue-without-handoff') && (
                  <button
                    type="button"
                    className={styles.secondary}
                    data-intent-handoff-continue
                    disabled={handoffCreateBusy}
                    onClick={continueWithoutHandoff}
                  >
                    {t('handoff.continue')}
                  </button>
                )}
                {handoffActions.includes('cancel') && (
                  <button
                    type="button"
                    className={styles.secondary}
                    data-intent-handoff-cancel
                    disabled={handoffCreateBusy}
                    onClick={cancelHandoff}
                  >
                    {t('handoff.cancel')}
                  </button>
                )}
              </div>
            </div>
          )}
          {handoffCanceled && (
            <p className={styles.handoffNote} data-intent-handoff-canceled>
              {t('handoff.canceled')}
            </p>
          )}
        </div>
      )}

      <label className={styles.field}>
        <span className={styles.fieldLabel}>{t('intent.preset')}</span>
        <select
          className={styles.select}
          data-intent-preset
          value={draft.presetId ?? ''}
          disabled={!presetsReady || presets.length === 0}
          onChange={event => setPreset(event.target.value)}
        >
          {!presetsReady && <option value="">{t('intent.blueprint.loading')}</option>}
          {presetsReady && presets.length === 0 && <option value="">{t('intent.blueprint.empty')}</option>}
          {/* R168: a NULL preset id on a non-empty roster would otherwise
              display the first (possibly broken) row as if selected while
              the draft still points at nothing. The explicit placeholder
              keeps the unselected state loud and is disabled once a row is
              chosen. */}
          {presetsReady && presets.length > 0 && draft.presetId === null && (
            <option value="" disabled>{t('intent.preset.placeholder')}</option>
          )}
          {presets.map(row => {
            const label = row.name !== undefined ? row.name : row.id
            return (
              <option key={row.id} value={row.id} disabled={row.broken !== undefined}>
                {row.broken !== undefined
                  ? t('intent.preset.brokenOption', { preset: label, reason: row.broken })
                  : label}
              </option>
            )
          })}
        </select>
      </label>
      <p className={styles.hint}>{t('intent.preset.hint')}</p>
      {selectedPresetRow?.broken !== undefined && (
        <p className={styles.presetBroken} data-intent-preset-broken role="status">
          {t('intent.preset.broken', {
            preset: selectedPresetRow.name !== undefined ? selectedPresetRow.name : selectedPresetRow.id,
            reason: selectedPresetRow.broken,
          })}
        </p>
      )}

      <label className={styles.field}>
        <span className={styles.fieldLabel}>{t('intent.initialWork')}</span>
        <textarea
          className={styles.textarea}
          data-intent-initial-work
          value={draft.initialWork}
          placeholder={t('intent.initialWork.placeholder')}
          onChange={event => setInitialWork(event.target.value)}
        />
      </label>

      <div
        className={styles.compat}
        data-intent-compatibility
        data-intent-status={status}
        role="status"
      >
        <span className={styles.compatTitle}>{t('intent.compatibility')}</span>
        {/* R145 (issue #833): the pre-blueprint state used to render an EMPTY
            status line under 兼容性 next to a grey 创建团队 button — the one
            visible precondition (a picked blueprint) was never stated. The
            note makes the empty state say what to do, and the create button
            below carries the same reason as its `title`. */}
        {status === 'none' && (
          <p className={styles.compatNote} data-intent-need-blueprint>
            {t('intent.compatibility.needBlueprint')}
          </p>
        )}
        {status === 'checking' && (
          <p className={styles.compatNote}>{t('intent.compatibility.checking')}</p>
        )}
        {status === 'OPEN' && (
          <p className={styles.compatReady}>{t('intent.compatibility.ready')}</p>
        )}
        {status === 'DEGRADED_ACKNOWLEDGED' && (
          <p className={styles.compatNote}>{t('intent.compatibility.degraded')}</p>
        )}
        {status === 'unknown' && (
          <p className={styles.compatUnknown}>
            {t('intent.compatibility.unknown', {
              message: compat !== undefined && !compat.ok ? compat.message : '',
            })}
          </p>
        )}
        {compat !== undefined && compat.ok && compat.status === 'BLOCKED_WARNING' && (
          <ul className={styles.warningList}>
            {compat.warnings.map(row => (
              <li key={row.requirementId} className={styles.warningRow} data-intent-warning>
                <span className={styles.warningOwner}>
                  {t('intent.compatibility.owner')} {row.requirementId}
                </span>
                {row.unavailableSubjects.length > 0 && (
                  <span className={styles.warningSubjects}>
                    {t('intent.compatibility.subjects')}: {row.unavailableSubjects.join(', ')}
                  </span>
                )}
                <span className={styles.warningDetail}>{row.detail}</span>
              </li>
            ))}
          </ul>
        )}
        {compat !== undefined && compat.ok && compat.status === 'BLOCKED_WARNING' && (
          <label className={styles.ack} data-intent-ack>
            <input
              type="checkbox"
              checked={draft.ack}
              onChange={event => setAck(event.target.checked)}
            />
            {t('intent.ack')}
          </label>
        )}
        {status === 'BLOCKED_FATAL' && (
          <div className={styles.fatal} data-intent-fatal>
            <p className={styles.fatalTitle}>{t('intent.compatibility.fatal')}</p>
            {compat !== undefined && compat.ok && compat.fatals.map(row => (
              <p key={row.requirementId} className={styles.fatalRow}>
                {t('intent.compatibility.owner')} {row.requirementId} — {row.detail}
              </p>
            ))}
            {(() => {
              // pre-alpha3 PR-E (plan §E.3) — the persona KIND convention:
              // both persona-preset FATAL lanes offer the preset remedy,
              // with lane-honest copy (the bare-world lane must not claim a
              // complete persona).
              const lane = personaFatalLane(compat)
              return lane === null
                ? null
                : (
                  <p className={styles.fatalPreset}>
                    {t(lane === 'conflict' ? 'intent.fatal.preset' : 'intent.fatal.presetIncompatible')}
                  </p>
                )
            })()}
          </div>
        )}
      </div>

      {createError !== null && (
        <div
          className={styles.error}
          data-intent-error
          data-intent-create-error
          data-intent-create-error-stage={createError.stage}
        >
          {createError.stage === 'work'
            ? t('intent.workError', { message: `${createError.code}: ${createError.message}` })
            : t('intent.error', { message: `${createError.code}: ${createError.message}` })}
          {createError.stage === 'work'
            ? <p className={styles.rootKept}>{t('intent.workKept')}</p>
            : attempt !== null && <p className={styles.rootKept}>{t('intent.rootKept')}</p>}
        </div>
      )}

      <div className={styles.actions}>
        {/* R145 (issue #833): a disabled primary button must be able to say
            WHY (hover / assistive tech); only the pre-blueprint state needs
            the explicit reason — later gates render their own status text. */}
        <button
          type="button"
          className={styles.primary}
          data-intent-create
          disabled={!gate.enabled || creating || handoffCreateBusy}
          title={gate.enabled || draft.blueprintId !== null
            ? undefined
            : t('intent.compatibility.needBlueprint')}
          onClick={handleCreateClick}
        >
          {creating ? t('intent.creating') : t(CREATE_LABEL_KEYS[gate.label])}
        </button>
        {/* TCM M4 — the RETRY reuses the frozen attempt: stage create/open
            re-runs from `team.create` v2 on the same retained root; stage
            work re-sends ONLY the admit (same token + prompt, the real
            Root stays open). */}
        {createError !== null && attempt !== null && (
          <button
            type="button"
            className={styles.secondary}
            data-intent-retry
            disabled={creating}
            onClick={() => runCreate(true)}
          >
            {t('intent.retry')}
          </button>
        )}
        <button
          type="button"
          className={styles.secondary}
          data-intent-cancel
          disabled={creating}
          onClick={onCancel}
        >
          {t('intent.cancel')}
        </button>
      </div>
    </div>
  )
}
