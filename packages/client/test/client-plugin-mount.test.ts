/**
 * P9-T9 (P9-S6) client mount behavior test: the unique client mount is
 * driven end-to-end through `applyTeamMount` (the core of
 * `src/plugin/client.ts`) against a structural double of the five public
 * seams (host-seam-map, dev/agent-workflow/evidence/P9/host-seam-map.md,
 * pinned cd5ef814) plus a frozen-channel dispatcher double.
 *
 * Shim constraints (same as the T4 store test, scripts/test-vitest-shim.mjs):
 * `it()` bodies are SYNCHRONOUS only — the async scenarios run at module
 * level (top-level await) and the `it` blocks assert on the captured data.
 * The executed graph stays `.tsx`-free: this file imports the core module
 * only (never `src/plugin/client.js`, whose value imports resolve the
 * four `.tsx` components the plain-node runner cannot load).
 *
 * Covered: the four slot registrations (specs, orders, labels, component
 * identity), the locale dictionary effect, the fiber effects, the view /
 * dock inject faces (hooks sources, the S5-A/B/C/D faces, the dshHome-bound
 * legacyInspect), the READ-STATE-DRIVEN cold read (PR #35 follow-up,
 * P0-1/P0-2: the `team.getReadState` probe answers ownership for the
 * SESSION — team-root / team-member / none — and the frozen
 * `team.getProjection` pull targets the OWNING root only when the frame
 * is missing or stale; an authoritative `none` probe ends the round with
 * NO projection request; the mount-level D-T9-5 single-flight dedupes
 * concurrent cold reads of an unattached session), the first-frame ledger
 * auto-open, the authoritative-none zero state (the ordinary session),
 * the preset mapping (R168: a `broken` row keeps its host reason — D-T9-9),
 * the native sessions seam members (D-T9-10), the generation
 * rebaseline (D-T9-7 + P1-5: loss schedules the CLIENT_LOCAL backoff
 * retry — the store's own lane — restore clears the loss episode
 * WITHOUT a store pull via `noteConnectionRestored`, and the
 * invalidation pull is the coordinator's `connection-restored` forced
 * round for the ATTACHED session: exactly one probe + one pull),
 * teardown (no carrier call after dispose), the read-state hook source
 * (hooks.sessionReadStates — the last probe outcome per session), the
 * D4-A1 post-mutation pull wiring (the view / sidebar entry inject face
 * carries pullProjection; the coordinator's mutation lane), and the
 * D-T9-1 dshHome-absent/blank variants (the legacyInspect face omitted).
 * Explicitly NOT exercised here: the reconnection-state internals (the
 * T4 store unit test), transport loss (the T3 remote-client test), and
 * the coordinator's round internals (the dedicated coordinator unit
 * test — this file drives the coordinator through the MOUNT's wiring).
 */
import { describe, expect, it, vi } from 'vitest'

import type { TeamSessionId } from '../../contracts/src/index.js'
import {
  REMOTE_CONTRACT_VERSION,
  REMOTE_CONTRACT_VERSION_V2,
  REMOTE_CONTRACT_VERSION_V3,
  REMOTE_CONTRACT_VERSION_V6,
  buildRemoteError,
  buildRemoteSuccess,
  type RemoteResponse,
} from '../../remote/src/index.js'
import {
  applyTeamMount,
  type TeamAgentPresetRow,
  type TeamAgentPresetsListResult,
  type TeamMountComponents,
  type TeamPluginClientConfig,
  type TeamPluginClientContext,
  type TeamPluginEffect,
  type TeamSessionListSnapshot,
  type TeamSlots,
  type TeamUserTextRule,
  type TeamWorkspaceRow,
} from '../src/plugin/team-mount-core.js'
import type { TeamRpcCarrier } from '../src/transport/host-seams.js'
import { en, zh } from '../src/ui/locales.js'
import type { NewTeamEntryProps } from '../src/ui/NewTeamEntry.js'
import type { TeamDockInjected, TeamDockProps } from '../src/ui/TeamDock.js'
import type { TeamSettingsSectionProps } from '../src/ui/TeamSettingsSection.js'
import type { TeamViewInjected, TeamViewProps } from '../src/ui/TeamView.js'

// ---------------------------------------------------------------------------
// Fixtures (the T4 projection fixtures, verbatim shape)
// ---------------------------------------------------------------------------

const METHOD = 'team.getProjection'

/**
 * One frozen `team.getProjection` success envelope (G8 provenance
 * intact). team-view-sync-complete: the production mount pulls with
 * CONTRACT v6, so the double answers with the v6 freshness PAIR inside
 * data.projection (`durableGeneration` === the durable generation + a
 * deterministic `liveToken`) and the v6 provenance contract version.
 * The live token is stable per (team, generation) — a live-only change
 * would move it (the mount spec exercises durable advances only).
 */
function projectionSuccess(
  teamSessionId: string,
  generation: number,
  provenanceGeneration?: number,
): RemoteResponse {
  return buildRemoteSuccess(
    {
      projection: {
        schemaVersion: 1,
        teamSessionId,
        blueprint: { blueprintId: 'b1', blueprintRevision: 1 },
        generation,
        generatedAt: '2026-08-29T00:00:00.000Z',
        root: { rootSessionId: teamSessionId },
        templates: [],
        members: [],
        ledger: { total: 0 },
        durableGeneration: generation,
        liveToken: `lt-v1-fake:${teamSessionId}:g${generation}`,
      },
    },
    {
      method: METHOD,
      endpoint: METHOD,
      contractVersion: REMOTE_CONTRACT_VERSION_V6,
      requestToken: null,
      projectionGeneration: provenanceGeneration === undefined ? generation : provenanceGeneration,
    },
  )
}

/** One frozen typed RPC error envelope. */
function projectionError(code: string, message: string): RemoteResponse {
  return buildRemoteError(code, message, {
    method: METHOD,
    endpoint: METHOD,
    contractVersion: REMOTE_CONTRACT_VERSION,
    requestToken: null,
  })
}

/** One typed `team.getLedgerPage` error (the test double's default page). */
function ledgerPageError(): RemoteResponse {
  return buildRemoteError('ledger-page-denied', 'ledger page denied by the test double', {
    method: 'team.getLedgerPage',
    endpoint: 'team.getLedgerPage',
    contractVersion: REMOTE_CONTRACT_VERSION,
    requestToken: null,
  })
}

/** Drain microtasks (the shim has no fake timers; the default scheduler's 1s
 * backoff macro-tasks never fire inside a microtask drain). */
async function flush(turns = 16): Promise<void> {
  for (let i = 0; i < turns; i++) await Promise.resolve()
}

// ---------------------------------------------------------------------------
// The v6 read-state fixtures (PR #35 follow-up — the lightweight probe)
// ---------------------------------------------------------------------------

const READ_STATE_METHOD = 'team.getReadState'

/**
 * One frozen v6 `team.getReadState` TEAM-ROOT success envelope: the
 * session IS the root, carrying the freshness PAIR the coordinator
 * compares. The token convention matches `projectionSuccess`
 * (`lt-v1-fake:<team>:g<generation>`) so a probe pair pinned to a
 * pulled generation reads as UNCHANGED (the round no-ops — no second
 * pull), while an advanced pin reads as CHANGED (the round pulls).
 */
function readStateRootSuccess(
  sessionId: string,
  durableGeneration: number,
  liveToken: string = `lt-v1-fake:${sessionId}:g${durableGeneration}`,
): RemoteResponse {
  return buildRemoteSuccess(
    {
      relation: 'team-root',
      teamSessionId: sessionId,
      memberInstanceId: null,
      disposed: false,
      durableGeneration,
      liveToken,
    },
    {
      method: READ_STATE_METHOD,
      endpoint: READ_STATE_METHOD,
      contractVersion: REMOTE_CONTRACT_VERSION_V6,
      requestToken: null,
      projectionGeneration: null,
    },
  )
}

/** One frozen v6 `team.getReadState` NONE success envelope (the
 *  positively confirmed no-team answer — every cell null). */
function readStateNoneSuccess(): RemoteResponse {
  return buildRemoteSuccess(
    {
      relation: 'none',
      teamSessionId: null,
      memberInstanceId: null,
      disposed: false,
      durableGeneration: null,
      liveToken: null,
    },
    {
      method: READ_STATE_METHOD,
      endpoint: READ_STATE_METHOD,
      contractVersion: REMOTE_CONTRACT_VERSION_V6,
      requestToken: null,
      projectionGeneration: null,
    },
  )
}

// ---------------------------------------------------------------------------
// The mount test double (five public seams + the fiber effect)
// ---------------------------------------------------------------------------

interface CarrierCall {
  readonly endpoint: string
  readonly params: Record<string, unknown>
}

interface MountFixture {
  readonly ctx: TeamPluginClientContext
  readonly config: TeamPluginClientConfig | undefined
  readonly components: TeamMountComponents
  /** Every carrier call, in order (endpoint + the frozen envelope params). */
  readonly log: CarrierCall[]
  /**
   * Queue one FIFO responder for an endpoint (consumed before the default).
   * The responder receives the decoded envelope params, so a `team.create`
   * responder can model the host's own request handling (Issue #832: the
   * cold retry carries `workspace`).
   */
  readonly enqueue: (
    endpoint: string,
    responder: (params: Record<string, unknown>) => RemoteResponse | Promise<RemoteResponse>,
  ) => void
  readonly localeRegs: Array<{ readonly ns: string; readonly dicts: unknown }>
  readonly injects: Array<{ readonly key: string; readonly dispose: () => void }>
  readonly registers: Array<{
    readonly options: Record<string, unknown>
    readonly component: unknown
  }>
  readonly effects: Array<{ readonly label: string | undefined; readonly dispose: () => void }>
  /** PD-34: the public goals/session namespace calls (not the /team-remote carrier). */
  readonly remoteLog: Array<{ readonly seam: string; readonly method: string; readonly args: readonly unknown[] }>
  /** Dispose every inject entry, then every tracked effect (reverse order). */
  readonly disposeAll: () => void
  /** Drive the connection generation seam (the plan §6.3 invalidation). */
  readonly generation: {
    readonly set: (snapshot: { readonly id: number } | undefined) => void
  }
  /**
   * The `team.getReadState` default authority (PR #35 follow-up): pin
   * one session's TEAM-ROOT freshness pair (the probe answers the pinned
   * pair unless an explicit responder is queued), or flip a session to
   * the authoritative no-team answer.
   */
  readonly readState: {
    readonly pinTeam: (
      sessionId: string,
      durableGeneration: number,
      liveToken?: string,
    ) => void
    readonly setNone: (sessionId: string) => void
  }
  readonly sessions: {
    readonly created: Array<{ workspaceId?: string } | null>
    /** Park a host-created session id for the next `refresh` (D-3 lag). */
    readonly announceHostSession: (sessionId: string) => void
    /** The `refresh` call count (the creation-path re-pull lane). */
    readonly refreshCount: () => number
    /** Make an id openable by the `uiWorkspace` double (the R-series tests). */
    readonly addKnown: (sessionId: string) => void
    /** Re-publish the session-list snapshot (drives the list subscriptions). */
    readonly publishList: (snapshot: TeamSessionListSnapshot) => void
    /**
     * Set one session's local retain counts (independent of catalog
     * membership — the 0.1.7 `retainInfo` contract) and notify watchers.
     */
    readonly setRetainInfo: (sessionId: string, retainedBy: Record<string, number>) => void
    /** The active retainInfo subscription count for one id (churn proof). */
    readonly retainInfoSubCount: (sessionId: string) => number
  }
  /** The 0.1.7 navigation seam double (0.1.5: `sessions.open`). */
  readonly uiWorkspace: {
    readonly opened: string[]
    /** R178: the Workspace session-id union the main view saw at each open. */
    readonly membershipAtOpen: string[][]
  }
  /** Issue #832: the public Workspace service double's observables. */
  readonly workspaces: {
    readonly rows: () => readonly TeamWorkspaceRow[]
    readonly createPaths: string[]
  }
  /**
   * Issue #832: the `team.create` double. `hostResponder` models the host's
   * own request handling — a request that carries `workspace` re-drives
   * `Workspace.attachSession` (append the root into the row at that path,
   * creating the row when absent, exactly as `workspaces.create` would),
   * while a create-only request touches no Workspace row. `coldRetries`
   * exposes the completion's retries — `team.create` calls that carry a
   * `workspace` on a root this mount already created (the documented cold
   * retry; a create request naming a workspace is not a retry).
   */
  readonly teamCreate: {
    readonly hostResponder: (options?: {
      /** The durable `defaultWorkspace` the host binds in the success value. */
      readonly defaultWorkspace?: string
      /** `false` models the rc.5 false success (ok, but nothing attached). */
      readonly attach?: boolean
    }) => (params: Record<string, unknown>) => RemoteResponse
    readonly coldRetries: () => readonly {
      readonly rootSessionId: string
      readonly workspace: string
      readonly blueprintId: string
    }[]
  }
  /**
   * Issue #851: the registered UserText display rules (the rule that hides
   * the `[team-root-work requestToken=…]` envelope from the drawn bubble).
   */
  readonly uiConversation: {
    readonly userTextRules: readonly TeamUserTextRule[]
  }
  /**
   * Issue #832 (round 176) guard: every call to the retired
   * `ctx.remote.session.create` route, recorded by the tripwire below —
   * the completion must never take that rc.5-broken path again.
   */
  readonly sessionCreateCalls: readonly unknown[]
}

/** Build one seam-double fixture; the mount is applied by the caller. */
function makeMount(
  opts: {
    readonly config?: TeamPluginClientConfig
    readonly presets?: readonly TeamAgentPresetRow[]
    /**
     * The 0.1.7 roster policy flag (default `true` — the public default,
     * the upstream `remote-default-responses` value). The F2 policy cases
     * flip it per scenario.
     */
    readonly modeSelectionEnabled?: boolean
    /**
     * PD-34: the goal the fake `goals.get` answers (the per-Member Stop
     * wiring test; absent = no current goal).
     */
    readonly goalView?: { readonly id: string; readonly revision: number; readonly phase: 'active' | 'paused' | 'blocked' | 'complete' } | undefined
    /**
     * Issue #832: the Workspace rows the public `workspaces` double starts
     * with (a create that names a workspace preseeded here is the
     * "already attached / no new row" case).
     */
    readonly workspaces?: readonly TeamWorkspaceRow[] | undefined
    /** Issue #832: make `workspaces.create` reject (the typed failure lane). */
    readonly workspaceCreateFailure?: string | undefined
    /**
     * Issue #851: omit the host UserText registry (the pinned 0.2.0-rc.2
     * shape, where `uiConversation.userText` does not exist) — the mount
     * must still apply and simply skip the display rule.
     */
    readonly withoutUserText?: boolean | undefined
  } = {},
): MountFixture {
  const log: CarrierCall[] = []
  /** PD-34: the public goals/session namespace calls (not the /team-remote carrier). */
  const remoteLog: Array<{ readonly seam: string; readonly method: string; readonly args: readonly unknown[] }> = []
  /** PD-35: what `goals.get` answers AFTER the pause wrote the durable state. */
  let pausedView: { readonly id: string; readonly revision: number; readonly phase: 'paused' } | undefined
  const queues: Record<string, Array<(params: Record<string, unknown>) => RemoteResponse | Promise<RemoteResponse>>> = {}
  const enqueue = (
    endpoint: string,
    responder: (params: Record<string, unknown>) => RemoteResponse | Promise<RemoteResponse>,
  ): void => {
    const existing = queues[endpoint]
    if (existing === undefined) queues[endpoint] = [responder]
    else existing.push(responder)
  }

  // The `team.getReadState` DEFAULT authority (PR #35 follow-up — the
  // lightweight probe the refresh coordinator runs first): per-session
  // default answers the carrier uses when no explicit responder is
  // queued for the endpoint. `pinTeamReadState(session, generation,
  // token?)` pins the TEAM-ROOT freshness pair for a session (the
  // default when nothing is pinned = the pair (1,
  // `lt-v1-fake:<session>:g1`) — matching `projectionSuccess`'s token
  // convention, so a probe pinned to a pulled generation reads as
  // UNCHANGED: the round no-ops without a second pull; advancing the
  // pin reads as CHANGED: the round pulls). `setReadStateNone(session)`
  // flips a session to the authoritative no-team answer (the ordinary
  // session — the round ends with NO projection request).
  const readStatePins = new Map<string, number>()
  const readStateTokens = new Map<string, string>()
  const readStateNones = new Set<string>()
  const pinTeamReadState = (
    sessionId: string,
    durableGeneration: number,
    liveToken?: string,
  ): void => {
    readStatePins.set(sessionId, durableGeneration)
    if (liveToken !== undefined) readStateTokens.set(sessionId, liveToken)
  }
  const setReadStateNone = (sessionId: string): void => {
    readStateNones.add(sessionId)
  }
  const readStateDefault = (params: Record<string, unknown>): RemoteResponse => {
    const sessionId =
      typeof params['sessionId'] === 'string' ? (params['sessionId'] as string) : ''
    if (readStateNones.has(sessionId)) return readStateNoneSuccess()
    const generation = readStatePins.get(sessionId) ?? 1
    const token =
      readStateTokens.get(sessionId) ?? `lt-v1-fake:${sessionId}:g${generation}`
    return readStateRootSuccess(sessionId, generation, token)
  }

  // The carrier double: returns the RemoteResponse verbatim (the carrier
  // result IS the frozen dispatcher result — the T4 "no re-wrap" rule) and
  // records every call.
  const carrier: TeamRpcCarrier = {
    call: async (channel, endpoint, payload) => {
      if (channel !== '/team-remote') {
        throw new Error(`mount test: unexpected channel ${String(channel)}`)
      }
      const params = ((payload as { params?: unknown }).params ?? {}) as Record<string, unknown>
      log.push({ endpoint, params })
      const queue = queues[endpoint]
      const next = queue !== undefined ? queue.shift() : undefined
      let response: RemoteResponse
      if (next !== undefined) response = await next(params)
      else if (endpoint === 'team.getLedgerPage') response = ledgerPageError()
      else if (endpoint === 'team.getReadState') response = readStateDefault(params)
      else
        response = buildRemoteSuccess({}, {
          method: endpoint,
          endpoint,
          contractVersion: REMOTE_CONTRACT_VERSION,
          requestToken: null,
        })
      return response
    },
  }

  // The connection generation double (starts connected, id 1).
  let generationSnapshot: { readonly id: number } | undefined = { id: 1 }
  const generationListeners = new Set<() => void>()
  const generation = {
    getSnapshot: (): { readonly id: number } | undefined => generationSnapshot,
    subscribe: (listener: () => void): (() => void) => {
      generationListeners.add(listener)
      return () => {
        generationListeners.delete(listener)
      }
    },
    set: (snapshot: { readonly id: number } | undefined): void => {
      generationSnapshot = snapshot
      for (const listener of [...generationListeners]) listener()
    },
  }

  // The public sessions seam double (Seam 3, 0.1.7 shape: `open` left the
  // face with the multi-instance session model — the main-view open moved
  // to the `uiWorkspace` double below; the `byId` read face is the R121
  // prefill source — no main-view session in the fixture (every row's
  // `retainedBy` is empty), so the mount's retention-backed main-session
  // resolution (retainInfo-first, byId-scan fallback — the 0.1.7
  // first-party `ui-session` publishMain order) answers null). D-3: the open throws for an unknown id (the 0.1.7
  // `resolveTarget` contract) — the host-created root may not be in the
  // client list store when the RPC lands, so the double models the lag:
  // `announceHostSession` parks an id that the next `refresh` lands in the
  // known set.
  const opened: string[] = []
  const created: Array<{ workspaceId?: string } | null> = []
  const knownSessions = new Set<string>(['m1'])
  const pendingHostSessions: string[] = []
  let refreshCount = 0
  // The 0.1.7 list double (publishable — the R-series tests re-publish the
  // byId rows to model catalog refresh / generation-replacement windows).
  let listState: TeamSessionListSnapshot = { byId: {} }
  const listListeners = new Set<() => void>()
  // The 0.1.7 retainInfo double: per-id local retain counts INDEPENDENT of
  // catalog membership (the upstream contract — zero counts when none is
  // live), with per-id subscriptions (the open-mode reset watches the
  // current main-view session's source, the `watchMainRetention` pattern).
  const retainStates = new Map<string, Readonly<Record<string, number | undefined>>>()
  const retainListeners = new Map<string, Set<() => void>>()
  const retainInfo = (sessionId: string): {
    readonly getSnapshot: () => {
      readonly referenceCount: number
      readonly retainedBy: Readonly<Record<string, number | undefined>>
    }
    readonly subscribe: (listener: () => void) => () => void
  } => {
    let listeners = retainListeners.get(sessionId)
    if (listeners === undefined) {
      listeners = new Set()
      retainListeners.set(sessionId, listeners)
    }
    return {
      getSnapshot: (): {
        readonly referenceCount: number
        readonly retainedBy: Readonly<Record<string, number | undefined>>
      } => ({ referenceCount: 0, retainedBy: retainStates.get(sessionId) ?? {} }),
      subscribe: (listener: () => void): (() => void) => {
        listeners.add(listener)
        return (): void => {
          listeners.delete(listener)
        }
      },
    }
  }
  const sessions = {
    create: async (o?: { readonly workspaceId?: string }): Promise<string> => {
      created.push(o ?? null)
      const id = `root-${created.length + 1}`
      knownSessions.add(id)
      return id
    },
    refresh: async (): Promise<void> => {
      refreshCount++
      for (const id of pendingHostSessions.splice(0)) knownSessions.add(id)
    },
    list: {
      getSnapshot: (): TeamSessionListSnapshot => listState,
      subscribe: (listener: () => void): (() => void) => {
        listListeners.add(listener)
        return (): void => {
          listListeners.delete(listener)
        }
      },
    },
    retainInfo,
  }
  const publishList = (snapshot: TeamSessionListSnapshot): void => {
    listState = snapshot
    for (const listener of [...listListeners]) listener()
  }
  const setRetainInfo = (sessionId: string, retainedBy: Record<string, number>): void => {
    retainStates.set(sessionId, retainedBy)
    for (const listener of [...(retainListeners.get(sessionId) ?? [])]) listener()
  }
  const retainInfoSubCount = (sessionId: string): number => retainListeners.get(sessionId)?.size ?? 0
  const addKnown = (sessionId: string): void => {
    knownSessions.add(sessionId)
  }
  // The 0.1.7 public navigation seam double (0.1.5: `sessions.open`): the
  // main-view selection through `UiWorkspace.openSession`; unknown id
  // throws synchronously (the upstream `resolveTarget` contract).
  // Issue #832 (R178): the Workspace membership EXACTLY as the main view saw
  // it at each open. The host composer's `inert`/`chipTitle` inputs are
  // computed from this same client mirror, so the ordering guarantee
  // (complete the Workspace, THEN open the root) is observable here.
  const workspaceMembershipAtOpen: string[][] = []
  const uiWorkspace = {
    openSession: (sessionId: string): void => {
      if (!knownSessions.has(sessionId)) {
        throw new Error(`sessions.retain: unknown session ${sessionId}`)
      }
      opened.push(sessionId)
      workspaceMembershipAtOpen.push(workspaceRows.flatMap((row) => [...row.sessionIds]))
    },
  }
  const announceHostSession = (sessionId: string): void => {
    pendingHostSessions.push(sessionId)
  }

  // Issue #832: the public Workspace client service double. `create` is
  // idempotent by path (the upstream contract: an already-registered path
  // resolves to its existing row) and records the requested paths. The host
  // `attachSession` effect now rides the `team.create` COLD RETRY (the
  // `hostResponder` below), never a `session/create` command.
  let workspaceRows: TeamWorkspaceRow[] = [...(opts.workspaces ?? [])]
  const workspaceCreatePaths: string[] = []
  const workspaces = {
    list: {
      getSnapshot: (): { readonly items: readonly TeamWorkspaceRow[] } => ({
        items: workspaceRows,
      }),
    },
    create: async (input: { readonly path: string }): Promise<TeamWorkspaceRow> => {
      workspaceCreatePaths.push(input.path)
      if (opts.workspaceCreateFailure !== undefined) {
        throw new Error(opts.workspaceCreateFailure)
      }
      const existing = workspaceRows.find((row) => row.path === input.path)
      if (existing !== undefined) return existing
      const row: TeamWorkspaceRow = {
        workspaceId: `ws-${workspaceRows.length + 1}`,
        path: input.path,
        sessionIds: [],
      }
      workspaceRows = [...workspaceRows, row]
      return row
    },
  }

  // Issue #832: the faithful host model for `team.create`. A create-only
  // request attaches nothing (the host binds a Workspace only when the
  // request names one); the completion's cold retry carries `workspace`,
  // so the host re-drives its own `Workspace.attachSession` — the row at
  // that path gains the root (the row is created when absent, exactly as
  // `workspaces.create` would have done). `attach: false` models the
  // rc.5 false success: the envelope says ok, the registry stays empty.
  const teamCreateHostResponder =
    (options: {
      readonly defaultWorkspace?: string
      readonly attach?: boolean
    } = {}) =>
    (params: Record<string, unknown>): RemoteResponse => {
      const rootSessionId =
        typeof params['rootSessionId'] === 'string' ? (params['rootSessionId'] as string) : ''
      const workspacePath =
        typeof params['workspace'] === 'string' ? (params['workspace'] as string) : undefined
      if (workspacePath !== undefined && options.attach !== false) {
        const existing = workspaceRows.find((row) => row.path === workspacePath)
        if (existing === undefined) {
          workspaceRows = [
            ...workspaceRows,
            {
              workspaceId: `ws-${workspaceRows.length + 1}`,
              path: workspacePath,
              sessionIds: [rootSessionId],
            },
          ]
        } else if (!existing.sessionIds.includes(rootSessionId)) {
          workspaceRows = workspaceRows.map((row) =>
            row.workspaceId === existing.workspaceId
              ? { ...row, sessionIds: [...row.sessionIds, rootSessionId] }
              : row,
          )
        }
      }
      return teamCreateSuccess({
        rootSessionId,
        ...(options.defaultWorkspace === undefined
          ? {}
          : { defaultWorkspace: options.defaultWorkspace }),
      })
    }
  // A cold retry is a `team.create` that carries `workspace` on a root the
  // mount ALREADY created through a previous `team.create` call — the
  // create request itself may legitimately name a workspace, so the call
  // position (not the `workspace` field alone) identifies the retry.
  const teamCreateColdRetries = (): Array<{
    readonly rootSessionId: string
    readonly workspace: string
    readonly blueprintId: string
  }> => {
    const createdRoots = new Set<string>()
    const retries: Array<{
      readonly rootSessionId: string
      readonly workspace: string
      readonly blueprintId: string
    }> = []
    for (const call of log) {
      if (call.endpoint !== 'team.create') continue
      const rootSessionId =
        typeof call.params['rootSessionId'] === 'string'
          ? (call.params['rootSessionId'] as string)
          : ''
      const workspace =
        typeof call.params['workspace'] === 'string'
          ? (call.params['workspace'] as string)
          : undefined
      if (createdRoots.has(rootSessionId) && workspace !== undefined) {
        retries.push({
          rootSessionId,
          workspace,
          blueprintId:
            typeof call.params['blueprintId'] === 'string'
              ? (call.params['blueprintId'] as string)
              : '',
        })
      }
      createdRoots.add(rootSessionId)
    }
    return retries
  }

  // Issue #832 (round 176) tripwire: the completion must never call the
  // rc.5-broken `session/create` route (it mints a DIFFERENT session for an
  // unattached root and answers ok). Any such call is recorded and refused
  // loudly; the old attach double is gone.
  const sessionCreateCalls: unknown[] = []

  // The public remote seam double (Seam 6, SAME). The upstream public
  // contract answers the RemoteResult envelope (roster in `value`), so the
  // double wraps the rows accordingly. The 0.1.7 `modeSelectionEnabled`
  // roster policy flag defaults to `true` (the public default); the F2
  // policy cases flip it per scenario.
  const presets: readonly TeamAgentPresetRow[] = opts.presets ?? []
  const modeSelectionEnabled = opts.modeSelectionEnabled ?? true
  const remote = {
    agentPresets: {
      list: async (): Promise<TeamAgentPresetsListResult> => ({
        ok: true,
        value: { presets, modeSelectionEnabled },
      }),
    },
    // PD-34: the two public namespaces the per-Member Stop rides. The double
    // records the calls so the mount-level wiring test can prove the face
    // reaches THESE namespaces (the goal bar's own) and not a local imitation.
    goals: {
      get: async (memberSessionId: string) => {
        remoteLog.push({ seam: 'goals', method: 'get', args: [memberSessionId] })
        // PD-35: the re-read is the ONLY stop oracle, so the double has to
        // answer the post-pause durable state (not the pre-pause view twice).
        return { ok: true as const, value: pausedView ?? opts.goalView }
      },
      pause: async (memberSessionId: string, ref: { readonly id: string; readonly revision: number }) => {
        remoteLog.push({ seam: 'goals', method: 'pause', args: [memberSessionId, ref] })
        pausedView = { id: ref.id, revision: ref.revision + 1, phase: 'paused' as const }
        return { ok: true as const, value: pausedView }
      },
    },
    session: {
      cancel: async (request: { readonly sessionId: string }) => {
        remoteLog.push({ seam: 'session', method: 'cancel', args: [request] })
        return { ok: true as const, value: { accepted: true } }
      },
      // Issue #832 (round 176) tripwire — NOT the old attach double: the
      // completion's attach no longer rides `session/create` (rc.5 mints a
      // different session for an unattached root). Record + refuse.
      create: async (request: { readonly workspaceId: string; readonly sessionId: string }) => {
        sessionCreateCalls.push(request)
        remoteLog.push({ seam: 'session', method: 'create', args: [request] })
        throw new Error(
          'mount test: Issue #832 completion must not call remote.session.create (round 176 route)',
        )
      },
    },
  }

  // The locale runtime double (records registrations; bound translator
  // echoes `ns:key` so label assertions are exact).
  const localeRegs: Array<{ readonly ns: string; readonly dicts: unknown }> = []
  const locale = {
    // Rest-parameter signature: assignable to the real runtime's overloaded
    // generic `register` (both the namespace + dictionaries and the
    // ns/locale/dict forms) under strictFunctionTypes.
    register: (ns: string, ...rest: unknown[]): (() => void) => {
      localeRegs.push({ ns, dicts: rest[0] })
      return () => {}
    },
    bind: (ns: string) => (key: string): string => `${ns}:${key}`,
  }

  // The slots seam double: `register` records the option literal +
  // component; `inject` runs the callback immediately (the renderer
  // declaration-present path) and collects its effect.
  const registers: Array<{
    readonly options: Record<string, unknown>
    readonly component: unknown
  }> = []
  const injects: Array<{ readonly key: string; readonly dispose: () => void }> = []
  const slots: TeamSlots = {
    register: (options: object, component: unknown) => {
      registers.push({ options: options as Record<string, unknown>, component })
      return () => {}
    },
    inject: (key: string, callback: () => TeamPluginEffect) => {
      const entry: { key: string; dispose: () => void } = { key, dispose: () => {} }
      injects.push(entry)
      const effectResult = callback()
      if (typeof effectResult === 'function') {
        entry.dispose = effectResult
      } else {
        const disposers: Array<() => void> = [...effectResult]
        entry.dispose = () => {
          for (const dispose of disposers) dispose()
        }
      }
      return entry.dispose
    },
  }

  // The fiber effect double: runs the executor now; stores the disposer.
  const effects: Array<{ readonly label: string | undefined; readonly dispose: () => void }> = []
  const effect = (execute: () => TeamPluginEffect, label?: string): void => {
    const result = execute()
    let dispose: () => void
    if (typeof result === 'function') {
      dispose = result
    } else {
      const disposers: Array<() => void> = [...result]
      dispose = () => {
        for (const d of disposers) d()
      }
    }
    effects.push({ label, dispose })
  }

  // Issue #851: the UserText registry double. The mount registers ONE
  // display rule; `rules` keeps them so the test can evaluate the matcher.
  const userTextRules: TeamUserTextRule[] = []
  const uiConversation = {
    userText: {
      register: (rule: TeamUserTextRule) => {
        userTextRules.push(rule)
        return () => {}
      },
    },
  }

  const ctx: TeamPluginClientContext = {
    slots,
    locale,
    uiConversation: opts.withoutUserText === true ? undefined : uiConversation,
    sessions,
    workspaces,
    uiWorkspace,
    connection: { rpc: carrier, generation },
    remote,
    effect,
  }

  // The component doubles (never rendered: the mount only registers them).
  const components: TeamMountComponents = {
    view: (_props: TeamViewProps) => {
      throw new Error('mount test: component must not render')
    },
    dock: (_props: TeamDockProps) => {
      throw new Error('mount test: component must not render')
    },
    settings: (_props: TeamSettingsSectionProps) => {
      throw new Error('mount test: component must not render')
    },
    newTeamEntry: (_props: NewTeamEntryProps) => {
      throw new Error('mount test: component must not render')
    },
  }

  const disposeAll = (): void => {
    for (const entry of [...injects].reverse()) entry.dispose()
    for (const entry of [...effects].reverse()) entry.dispose()
  }

  return {
    ctx,
    config: opts.config,
    components,
    log,
    enqueue,
    localeRegs,
    injects,
    registers,
    effects,
    remoteLog,
    disposeAll,
    generation: { set: generation.set },
    readState: { pinTeam: pinTeamReadState, setNone: setReadStateNone },
    sessions: {
      created,
      announceHostSession,
      refreshCount: () => refreshCount,
      addKnown,
      publishList,
      setRetainInfo,
      retainInfoSubCount,
    },
    uiWorkspace: {
      opened,
      membershipAtOpen: workspaceMembershipAtOpen,
    },
    workspaces: {
      rows: () => workspaceRows,
      createPaths: workspaceCreatePaths,
    },
    teamCreate: {
      hostResponder: teamCreateHostResponder,
      coldRetries: teamCreateColdRetries,
    },
    uiConversation: { userTextRules },
    sessionCreateCalls,
  }
}

/** Resolve the registered conversation.view inject face for one session. */
function viewFaceOf(fixture: MountFixture, sessionId: string): TeamViewInjected {
  const viewReg = fixture.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'conversation.view',
  )
  if (viewReg === undefined) throw new Error('mount test: conversation.view registration missing')
  const inject = (viewReg.options as { inject: (sessionId: string) => TeamViewInjected }).inject
  return inject(sessionId)
}

/** Resolve the registered conversation.input.dock inject face. */
function dockFaceOf(fixture: MountFixture): TeamDockInjected {
  const dockReg = fixture.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'conversation.input.dock',
  )
  if (dockReg === undefined) throw new Error('mount test: conversation.input.dock registration missing')
  return (dockReg.options as { inject: () => TeamDockInjected }).inject()
}

// ---------------------------------------------------------------------------
// Scenario A: the base mount (config dshHome + the preset rows)
// ---------------------------------------------------------------------------

const aScenario = await (async () => {
  const a = makeMount({
    config: { dshHome: '/dsh-home' },
    presets: [
      { id: 'a', isDefault: false },
      { id: 'b', name: 'B', isDefault: true, broken: 'x' },
      { id: 'team', isDefault: false },
    ],
  })
  applyTeamMount(a.ctx, { config: a.config, components: a.components })

  const viewFace = viewFaceOf(a, 't1')
  const dockFace = dockFaceOf(a)
  // The mount always provides the creation face; narrow the optional type.
  const creation = viewFace.creation
  if (creation === undefined) throw new Error('mount test: creation face missing')
  // The mount starts from the zero state: before the first cold read the
  // published mirror is empty (captured here because the `it` blocks run
  // after every scenario, when the live store already holds scenario B).
  const mirrorBeforeColdRead = viewFace.hooks.projectionMirror.getSnapshot()

  // The S5-A catalog list (the frozen endpoint, empty params).
  await creation.listCatalog()

  // (PR #35 follow-up, frozen §1.2) the cold read is the coordinator's
  // FORCED round: the lightweight `team.getReadState` probe for the
  // session FIRST (the default authority answers team-root with the g1
  // pair — no applied frame yet, so the round pulls), then the frozen
  // projection endpoint for the owning root.
  a.enqueue('team.getProjection', () => projectionSuccess('t1', 1))
  await viewFace.ensureProjection('t1')
  await flush()
  const mirrorAfterT1 = viewFace.hooks.projectionMirror.getSnapshot()
  const ledgerStatesAfterT1 = viewFace.hooks.teamLedgers.getSnapshot()
  const ledgerLogAfterT1 = a.log.filter((c) => c.endpoint === 'team.getLedgerPage').length
  const t1ProbeCall = a.log.find(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 't1',
  )
  const t1ProbeIndex = a.log.findIndex(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 't1',
  )
  const t1PullIndex = a.log.findIndex(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't1',
  )

  // Concurrent cold reads single-flight on the session (the responder
  // hangs on purpose: the episode never settles in the test). The second
  // trigger COALESCES behind the in-flight round (no second probe, no
  // second pull — the frozen single-flight).
  a.enqueue('team.getProjection', () => new Promise<RemoteResponse>(() => {}))
  const pendingA = viewFace.ensureProjection('t2')
  const pendingB = viewFace.ensureProjection('t2')
  void pendingA
  void pendingB
  await flush()
  const t2Calls = a.log.filter(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't2',
  ).length
  const t2ProbeCalls = a.log.filter(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 't2',
  ).length

  // An ordinary session (frozen §1.2 / E2): the probe answers the
  // AUTHORITATIVE `none` — the round ends with NO projection request and
  // the mirror stays untouched (a no-team session never pays the full
  // pull).
  a.readState.setNone('ordinary-1')
  await viewFace.ensureProjection('ordinary-1')
  await flush()
  const mirrorAfterOrdinary = viewFace.hooks.projectionMirror.getSnapshot()
  const ordinaryProbeCall = a.log.find(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 'ordinary-1',
  )
  const ordinaryAttempt = a.log.some(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 'ordinary-1',
  )

  // The dshHome-bound legacyInspect face.
  await viewFace.legacyInspect?.()

  // The preset mapping (R168: the broken `b` row survives with its reason;
  // 0.1.7 rows carry no trust lane to drop).
  const presetsOut = await creation.listAgentPresets()

  // The ledger refresh re-requests the page (one more typed failure).
  a.enqueue('team.getLedgerPage', ledgerPageError)
  await viewFace.refreshTeamLedger()
  const ledgerLogAfterRefresh = a.log.filter((c) => c.endpoint === 'team.getLedgerPage').length

  // The native seam members (the public sessions seam) — D-3: the creation
  // face no longer pre-creates natively (createRootSession is gone; the
  // host mints the root during team.create). It carries the robust
  // creation-path open: the host list lag is modeled by the double
  // (open misses, ONE refresh lands the session, the retry open succeeds);
  // a session the host never creates rejects verbatim after the re-pull;
  // a known session opens without a re-pull.
  a.sessions.announceHostSession('host-root-1')
  let createdOpenOk = false
  await creation.openCreatedSession('host-root-1').then(() => {
    createdOpenOk = true
  })
  const refreshAfterLag = a.sessions.refreshCount()
  const failingOpenMessage = await creation
    .openCreatedSession('host-root-2')
    .then(
      () => 'RESOLVED (unexpected)',
      (error: unknown) => (error instanceof Error ? error.message : String(error)),
    )
  const refreshAfterFail = a.sessions.refreshCount()
  await creation.openCreatedSession('m1')
  const refreshAfterKnown = a.sessions.refreshCount()
  viewFace.openSession('m1')

  const settingsReg = a.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'settings.section',
  )
  const viewReg = a.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'conversation.view',
  )
  const dockReg = a.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'conversation.input.dock',
  )
  const newTeamReg = a.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'sidebar.footer.action',
  )

  return {
    fixture: a,
    localeReg: a.localeRegs[0],
    localeRegsCount: a.localeRegs.length,
    injectKeys: a.injects.map((e) => e.key),
    effectLabels: a.effects.map((e) => e.label),
    effectsCount: a.effects.length,
    settingsOptions: settingsReg?.options,
    settingsComponent: settingsReg?.component,
    viewOptions: viewReg?.options,
    viewComponent: viewReg?.component,
    dockOptions: dockReg?.options,
    dockComponent: dockReg?.component,
    newTeamOptions: newTeamReg?.options,
    newTeamComponent: newTeamReg?.component,
    components: a.components,
    viewFace,
    dockFace,
    catalogCall: a.log.find((c) => c.endpoint === 'catalog.list'),
    t1Call: a.log.find(
      (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't1',
    ),
    t1ProbeCall,
    probePrecedesPull: t1ProbeIndex !== -1 && t1PullIndex !== -1 && t1ProbeIndex < t1PullIndex,
    mirrorBeforeColdRead,
    mirrorAfterT1,
    ledgerStatesAfterT1,
    ledgerLogAfterT1,
    t2Calls,
    t2ProbeCalls,
    mirrorAfterOrdinary,
    ordinaryProbeCall,
    ordinaryAttempt,
    legacyCall: a.log.find((c) => c.endpoint === 'legacy.inspect'),
    presetsOut,
    ledgerLogAfterRefresh,
    createdOpenOk,
    refreshAfterLag,
    refreshAfterFail,
    refreshAfterKnown,
    failingOpenMessage,
    created: a.sessions.created,
    opened: a.uiWorkspace.opened,
  }
})()

// ---------------------------------------------------------------------------
// Scenario B: the generation rebaseline (continuing A)
// ---------------------------------------------------------------------------

const bScenario = await (async () => {
  const a = aScenario.fixture
  const viewFace = aScenario.viewFace
  // (PR #35 follow-up, P1-5) the invalidation pull is the COORDINATOR's
  // connection-restored round: the view attach arms the session scope,
  // and the host-side PAIR advanced while the channel was down (the
  // read-state pin moves to g2 — the probe detects the change and the
  // round pulls). The store's own backoff lane stays separate:
  // noteConnectionRestored clears the loss episode (the pending retry is
  // cancelled) and fires NO store-owned pull.
  const coordFace = viewFace.refreshCoordinator
  if (coordFace === undefined) {
    throw new Error('mount test: refreshCoordinator face missing')
  }
  a.readState.pinTeam('t1', 2)
  // The restore round's response (the newer generation).
  a.enqueue('team.getProjection', () => projectionSuccess('t1', 2))
  coordFace.attach('t1')
  // Loss: the bound projection store schedules the CLIENT_LOCAL backoff
  // retry (a 1s macro-task — it never fires inside the microtask drain).
  a.generation.set(undefined)
  // Restore: exactly ONE pull fires — the coordinator's round (the
  // frozen §6.3 guarantee — no live push; the store's retry is dead).
  a.generation.set({ id: 2 })
  await flush()
  coordFace.detach('t1') // disarm the 3s tick (the test never waits on it)
  const t1Calls = a.log.filter(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't1',
  ).length
  const t1ProbeCalls = a.log.filter(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 't1',
  ).length
  const mirrorT1 = viewFace.hooks.projectionMirror.getSnapshot()['t1' as TeamSessionId]
  // Ledger liveness: the applied frame advancing the generation (gen 1 ->
  // 2) re-pulls the ledger page at the tracker's anchor — one more call in
  // this double world (the default typed failure).
  const ledgerLogAfterGenAdvance = a.log.filter(
    (c) => c.endpoint === 'team.getLedgerPage',
  ).length
  return { t1Calls, t1ProbeCalls, mirrorT1, ledgerLogAfterGenAdvance }
})()

// ---------------------------------------------------------------------------
// Scenario C: the teardown (continuing B)
// ---------------------------------------------------------------------------

const cScenario = await (async () => {
  const a = aScenario.fixture
  const logBefore = a.log.length
  a.disposeAll()
  a.generation.set({ id: 3 })
  await flush()
  return { carrierUnchanged: a.log.length === logBefore }
})()

// ---------------------------------------------------------------------------
// Scenario D: the dshHome variants (absent + blank -> face omitted)
// ---------------------------------------------------------------------------

const dScenario = await (async () => {
  // rc.1 uses synced config references, even for an unavailable home.
  const projected = makeMount({ config: { dshHome: { get: () => undefined } } })
  applyTeamMount(projected.ctx, { config: projected.config, components: projected.components })
  const synced = makeMount({ config: { dshHome: { get: () => '  /dsh-home  ' } } })
  applyTeamMount(synced.ctx, { config: synced.config, components: synced.components })
  const d1 = makeMount()
  applyTeamMount(d1.ctx, { components: d1.components })
  const d1Face = viewFaceOf(d1, 't1')
  const d2 = makeMount({ config: { dshHome: '   ' } })
  applyTeamMount(d2.ctx, { config: d2.config, components: d2.components })
  const d2Face = viewFaceOf(d2, 't1')
  return {
    syncedLegacy: viewFaceOf(synced, 't1').legacyInspect,
    projectedLegacy: viewFaceOf(projected, 't1').legacyInspect,
    d1HasLegacy: d1Face.legacyInspect !== undefined,
    d2HasLegacy: d2Face.legacyInspect !== undefined,
    d1InjectKeys: d1.injects.map((e) => e.key),
    d1EffectsCount: d1.effects.length,
  }
})()

// ---------------------------------------------------------------------------
// Scenario E: D4-A1 — the post-mutation pull wiring (view + entry faces)
// ---------------------------------------------------------------------------

const eScenario = await (async () => {
  const e = makeMount()
  applyTeamMount(e.ctx, { components: e.components })
  const viewFace = viewFaceOf(e, 't9')
  const entryReg = e.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'sidebar.footer.action',
  )
  if (entryReg === undefined) throw new Error('mount test: sidebar.footer.action registration missing')
  const entryInject = (entryReg.options.inject as () => Record<string, unknown>)()

  // (PR #35 follow-up) the view face's D4-A1 pull RIDES THE COORDINATOR:
  // the 'mutation' forced round probes the session first (the default
  // authority answers team-root g1 — no applied frame yet, so the round
  // pulls), then round-trips the frozen endpoint for the named team.
  e.enqueue('team.getProjection', () => projectionSuccess('t9', 1))
  await viewFace.pullProjection('t9')
  const t9CallsAfterPull = e.log.filter(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't9',
  ).length

  // Single-flight regression (D-T9-5 unchanged by D4-A1 / the follow-up):
  // concurrent cold reads on the SAME new session dedupe (the mount-level
  // single-flight) into ONE probe + ONE pull — no second round at all.
  e.enqueue('team.getProjection', () => projectionSuccess('t9b', 1))
  const pendingA = viewFace.ensureProjection('t9b')
  const pendingB = viewFace.ensureProjection('t9b')
  await Promise.all([pendingA, pendingB])
  const t9bCalls = e.log.filter(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't9b',
  ).length
  const t9bProbeCalls = e.log.filter(
    (c) => c.endpoint === 'team.getReadState' && c.params.sessionId === 't9b',
  ).length

  // The entry face carries the same pull and round-trips it for the named
  // team (the overlay create-success path targets the NEW team's id). The
  // host-side pair advanced while the overlay ran (the pin moves to g2) —
  // the probe detects the change, so the entry pull is a REAL pull.
  e.readState.pinTeam('t9', 2)
  e.enqueue('team.getProjection', () => projectionSuccess('t9', 2))
  const entryPull = entryInject.pullProjection
  await (entryPull as (id: string) => Promise<unknown>)('t9')
  const t9CallsAfterEntryPull = e.log.filter(
    (c) => c.endpoint === 'team.getProjection' && c.params.teamSessionId === 't9',
  ).length

  // Failure discipline: a typed pull failure settles in the store and NEVER
  // rejects (the panel's fire-and-forget success lane cannot break).
  e.enqueue('team.getProjection', () => buildRemoteError(
    'TEAM_UNKNOWN',
    'no such team',
    { method: METHOD, endpoint: METHOD, contractVersion: REMOTE_CONTRACT_VERSION, requestToken: null },
  ))
  let pullRejected = false
  try {
    await viewFace.pullProjection('t-nope')
  } catch {
    pullRejected = true
  }

  e.disposeAll()
  return {
    viewHasPull: typeof viewFace.pullProjection === 'function',
    entryHasPull: typeof entryPull === 'function',
    t9CallsAfterPull,
    singleFlightT9b: t9bCalls === 1 && t9bProbeCalls === 1,
    t9CallsAfterEntryPull,
    pullRejected,
  }
})()

// ---------------------------------------------------------------------------
// Scenario F: repair 20260927 (S1-C1/S1-C2) — the projection STORE states
// published into the view hooks: the no-frame error state is PUBLISHED
// (the view's failure surface is data, not a guess), the hook source is
// bound (snapshot + notifications), the pull's assessment is NOT lost
// (a resolved Promise carries the closed round-trip verdict), and a cold
// success opens the ledger store so the ledger refresh is a REAL re-read
// (before the first frame the refresh is a silent no-op).
// ---------------------------------------------------------------------------

const fScenario = await (async () => {
  const f = makeMount()
  applyTeamMount(f.ctx, { components: f.components })
  const face = viewFaceOf(f, 'plain-1')
  const hook = face.hooks.projectionStates
  if (typeof hook?.getSnapshot !== 'function' || typeof hook?.subscribe !== 'function') {
    throw new Error('mount test: the view hooks.projectionStates source is missing')
  }
  const initialStates = hook.getSnapshot()
  const initialEmpty = Object.keys(initialStates).length === 0

  // (a) the hook notifies on a publish (a listener subscribed BEFORE the
  // failing cold pull sees the published error state).
  let notifications = 0
  const unsubscribe = hook.subscribe(() => { notifications += 1 })

  // (b) the no-frame typed failure: the pull RESOLVES (never rejects) with
  // the closed assessment, and the STORE state is published into the hook.
  f.enqueue(METHOD, () => projectionError('TEAM_REMOTE_INTERNAL_ERROR', 'internal boom'))
  let assessment: { readonly status: string; readonly code?: string; readonly receivedGeneration: number | null } | null = null
  let pullRejected = false
  try {
    assessment = await face.pullProjection('plain-1')
  } catch {
    pullRejected = true
  }
  const stateAfterError = hook.getSnapshot()['plain-1' as TeamSessionId]
  unsubscribe()
  const errorStatePublished =
    stateAfterError !== undefined
    && stateAfterError.status === 'error'
    && stateAfterError.frame === null
    && stateAfterError.lastError?.code === 'TEAM_REMOTE_INTERNAL_ERROR'
    && stateAfterError.lastError?.message === 'internal boom'
    && stateAfterError.lastAssessment?.status === 'rpc-error'

  // (c) the assessment is NOT lost: the resolved value IS the closed
  // round-trip verdict (status + the typed code), not void/unknown.
  const assessmentIntact =
    assessment !== null
    && assessment.status === 'rpc-error'
    && assessment.code === 'TEAM_REMOTE_INTERNAL_ERROR'
    && assessment.receivedGeneration === null

  // (d) the ledger refresh before any frame is a SILENT no-op (no team
  // resolvable, no store open — and it is never displayed as a success).
  const pageCalls = (): number => f.log.filter(
    (c) => c.endpoint === 'team.getLedgerPage',
  ).length
  await face.refreshTeamLedger()
  await face.refreshTeamLedger()
  const pageCallsBeforeFrame = pageCalls()

  // (e) the COLD SUCCESS opens the ledger store (the bridge subscribes
  // during the publish) — the first page call is the catch-up, and the
  // EXPLICIT refresh after the pull is a REAL re-read (one more page
  // call). The frame's root IS the pulled session id, so the face
  // injected for THAT session resolves the team.
  const faceT = viewFaceOf(f, 'tf1')
  f.enqueue(METHOD, () => projectionSuccess('tf1', 1))
  const coldAssessment = await faceT.pullProjection('tf1')
  const pageCallsAfterColdSuccess = pageCalls()
  await faceT.refreshTeamLedger()
  const pageCallsAfterRefresh = pageCalls()
  const coldAssessmentApplied = coldAssessment.status === 'apply'

  f.disposeAll()
  return {
    initialEmpty,
    notifications,
    pullRejected,
    errorStatePublished,
    assessmentIntact,
    pageCallsBeforeFrame,
    pageCallsAfterColdSuccess,
    pageCallsAfterRefresh,
    coldAssessmentApplied,
  }
})()

// ---------------------------------------------------------------------------
// Scenario N: Issue #832 — the created-root workspace completion
// ---------------------------------------------------------------------------

/**
 * One `team.create` success envelope, shaped like the real value the host
 * answers: `buildRemoteSuccess` puts the argument under `value.data`, so
 * the durable TeamSession facts land at
 * `response.value.data.durable.teamSession` — exactly where the mount's
 * `durableDefaultWorkspaceOf` reads them.
 */
function teamCreateSuccess(durable?: {
  readonly rootSessionId: string
  readonly defaultWorkspace?: string
}): RemoteResponse {
  return buildRemoteSuccess(
    durable === undefined
      ? {}
      : {
          durable: {
            teamSession: {
              rootSessionId: durable.rootSessionId,
              ...(durable.defaultWorkspace === undefined
                ? {}
                : { defaultWorkspace: durable.defaultWorkspace }),
            },
          },
        },
    {
      method: 'team.create',
      endpoint: 'team.create',
      contractVersion: REMOTE_CONTRACT_VERSION_V2,
      requestToken: null,
    },
  )
}

const nScenario = await (async () => {
  // (a) NO workspace selected: the created root belongs to none, so the
  // open completes it — it registers the create response's durable
  // `defaultWorkspace` as a Workspace and attaches the root through the
  // documented COLD RETRY of the v2 `team.create` (the host re-drives its
  // own `Workspace.attachSession`), never `session/create`.
  const n = makeMount()
  const nHandle = applyTeamMount(n.ctx, { components: n.components })
  const nCreation = viewFaceOf(n, 'root-a').creation
  if (nCreation === undefined) throw new Error('mount test: creation face missing')
  n.sessions.addKnown('root-a')
  n.sessions.announceHostSession('root-a')
  n.sessions.publishList({
    byId: { 'root-a': { id: 'root-a', retainedBy: {}, cwd: '/proj/a' } },
  })
  n.enqueue('team.create', n.teamCreate.hostResponder({ defaultWorkspace: '/proj/a' }))
  // The completion's cold retry consumes the SECOND `team.create` responder
  // (the host re-drives attachSession on the already-bound root).
  n.enqueue('team.create', n.teamCreate.hostResponder({ defaultWorkspace: '/proj/a' }))
  await nCreation.teamCreate({ rootSessionId: 'root-a', blueprintId: 'bp-1' })
  // The create itself never touches the Workspace registry: the completion
  // is the OPEN's job (the frozen create → open order).
  const createPathsBeforeOpen = [...n.workspaces.createPaths]
  const coldRetriesBeforeOpen = n.teamCreate.coldRetries().length
  await nCreation.openCreatedSession('root-a')
  const firstOutcome = nHandle.rootWorkspaceAttachOutcome('root-a')
  const firstCreatePaths = [...n.workspaces.createPaths]
  const firstColdRetries = n.teamCreate.coldRetries().map((call) => ({ ...call }))
  const rowsAfterFirst = n.workspaces.rows().map((row) => ({
    workspaceId: row.workspaceId,
    path: row.path,
    sessionIds: [...row.sessionIds],
  }))
  const openedRoot = n.uiWorkspace.opened.includes('root-a')
  // R178 (issue #832): the completion ran BEFORE the open, so the very FIRST
  // paint of the blank root already sees it as a Workspace member — that is
  // the client mirror the host composer's `inert`/`chipTitle` read.
  const membershipAtFirstOpen = n.uiWorkspace.membershipAtOpen[0] ?? []

  // (b) RERUN: the panel's create/open retry replays BOTH stages — the
  // membership check sees the root already attached, so there is no
  // second row, no second cold retry, and the outcome is `already-attached`.
  n.enqueue('team.create', n.teamCreate.hostResponder({ defaultWorkspace: '/proj/a' }))
  await nCreation.teamCreate({ rootSessionId: 'root-a', blueprintId: 'bp-1' })
  await nCreation.openCreatedSession('root-a')
  const rerunOutcome = nHandle.rootWorkspaceAttachOutcome('root-a')
  const rerunCreatePaths = [...n.workspaces.createPaths]
  const rerunColdRetries = n.teamCreate.coldRetries().length
  const rerunRowCount = n.workspaces.rows().length

  // (c) WITH workspace: the host already attached the root during
  // `team.create` → no workspace row added, no cold retry issued.
  const w = makeMount({
    workspaces: [{ workspaceId: 'ws-existing', path: '/proj/b', sessionIds: ['root-b'] }],
  })
  const wHandle = applyTeamMount(w.ctx, { components: w.components })
  const wCreation = viewFaceOf(w, 'root-b').creation
  if (wCreation === undefined) throw new Error('mount test: creation face missing')
  w.sessions.addKnown('root-b')
  w.sessions.publishList({
    byId: { 'root-b': { id: 'root-b', retainedBy: {}, cwd: '/proj/b' } },
  })
  w.enqueue('team.create', w.teamCreate.hostResponder({ defaultWorkspace: '/proj/b' }))
  await wCreation.teamCreate({
    rootSessionId: 'root-b',
    blueprintId: 'bp-1',
    workspace: '/proj/b',
  })
  await wCreation.openCreatedSession('root-b')
  const withWorkspaceOutcome = wHandle.rootWorkspaceAttachOutcome('root-b')
  const withWorkspaceCreatePaths = [...w.workspaces.createPaths]
  const withWorkspaceColdRetries = w.teamCreate.coldRetries().length
  const withWorkspaceRowCount = w.workspaces.rows().length

  // (d) NOT a root this mount created (e.g. a handoff-created session):
  // no attach is attempted and no outcome is recorded.
  n.sessions.addKnown('m1')
  await nCreation.openCreatedSession('m1')
  const unrecordedOutcome = nHandle.rootWorkspaceAttachOutcome('m1')
  const unrecordedCreatePaths = [...n.workspaces.createPaths]
  const unrecordedColdRetries = n.teamCreate.coldRetries().length

  // (e) the Workspace registration fails: the open STILL resolves (team
  // creation succeeds) and the failure is a typed inspectable outcome. No
  // cold retry runs (there is no workspace to attach into).
  const fail = makeMount({ workspaceCreateFailure: 'disk full' })
  const failHandle = applyTeamMount(fail.ctx, { components: fail.components })
  const failCreation = viewFaceOf(fail, 'root-c').creation
  if (failCreation === undefined) throw new Error('mount test: creation face missing')
  fail.sessions.addKnown('root-c')
  fail.sessions.publishList({
    byId: { 'root-c': { id: 'root-c', retainedBy: {}, cwd: '/proj/c' } },
  })
  fail.enqueue('team.create', fail.teamCreate.hostResponder({ defaultWorkspace: '/proj/c' }))
  await failCreation.teamCreate({ rootSessionId: 'root-c', blueprintId: 'bp-1' })
  let failOpenResolved = false
  await failCreation.openCreatedSession('root-c').then(() => {
    failOpenResolved = true
  })
  const createFailureOutcome = failHandle.rootWorkspaceAttachOutcome('root-c')
  const createFailureColdRetries = fail.teamCreate.coldRetries().length

  // (f) the host REFUSES the cold retry (a typed `team.create` error): the
  // code/message are preserved verbatim and the root stays unattached
  // (never silently attached, never a thrown creation failure).
  const refuse = makeMount()
  const refuseHandle = applyTeamMount(refuse.ctx, { components: refuse.components })
  const refuseCreation = viewFaceOf(refuse, 'root-d').creation
  if (refuseCreation === undefined) throw new Error('mount test: creation face missing')
  refuse.sessions.addKnown('root-d')
  refuse.sessions.publishList({
    byId: { 'root-d': { id: 'root-d', retainedBy: {}, cwd: '/proj/d' } },
  })
  refuse.enqueue('team.create', refuse.teamCreate.hostResponder({ defaultWorkspace: '/proj/d' }))
  refuse.enqueue('team.create', () =>
    buildRemoteError('TEAM_CREATE_WORKSPACE_ATTACH_FAILED', 'workspace attach refused', {
      method: 'team.create',
      endpoint: 'team.create',
      contractVersion: REMOTE_CONTRACT_VERSION_V2,
      requestToken: null,
    }),
  )
  await refuseCreation.teamCreate({ rootSessionId: 'root-d', blueprintId: 'bp-1' })
  await refuseCreation.openCreatedSession('root-d')
  const refuseOutcome = refuseHandle.rootWorkspaceAttachOutcome('root-d')
  const refuseMembership = refuse.workspaces.rows().some(
    (row) => row.sessionIds.includes('root-d'),
  )
  const refuseColdRetries = refuse.teamCreate.coldRetries().map((call) => ({ ...call }))

  // (g) THE rc.5 FALSE-SUCCESS REGRESSION: the cold retry answers ok:true
  // but attaches NOTHING (the `session/create` failure mode, reproduced on
  // the cold-retry seam). The live snapshot never lists the root, so the
  // outcome is `attach-unconfirmed` — NEVER a success — after the ~1 s
  // confirmation poll.
  const unconfirmed = makeMount()
  const unconfirmedHandle = applyTeamMount(unconfirmed.ctx, {
    components: unconfirmed.components,
  })
  const unconfirmedCreation = viewFaceOf(unconfirmed, 'root-e').creation
  if (unconfirmedCreation === undefined) throw new Error('mount test: creation face missing')
  unconfirmed.sessions.addKnown('root-e')
  unconfirmed.sessions.publishList({
    byId: { 'root-e': { id: 'root-e', retainedBy: {}, cwd: '/proj/e' } },
  })
  unconfirmed.enqueue(
    'team.create',
    unconfirmed.teamCreate.hostResponder({ defaultWorkspace: '/proj/e' }),
  )
  // The lying host: ok with a durable defaultWorkspace, no membership write.
  unconfirmed.enqueue(
    'team.create',
    unconfirmed.teamCreate.hostResponder({ defaultWorkspace: '/proj/e', attach: false }),
  )
  await unconfirmedCreation.teamCreate({ rootSessionId: 'root-e', blueprintId: 'bp-1' })
  await unconfirmedCreation.openCreatedSession('root-e')
  const unconfirmedOutcome = unconfirmedHandle.rootWorkspaceAttachOutcome('root-e')
  const unconfirmedMembership = unconfirmed.workspaces
    .rows()
    .some((row) => row.sessionIds.includes('root-e'))

  // (h) PATH PREFERENCE: when the create response carries a durable
  // `defaultWorkspace`, THE COMPLETION REGISTERS THAT PATH — not the root
  // session's cwd (here deliberately different).
  const pref = makeMount()
  const prefHandle = applyTeamMount(pref.ctx, { components: pref.components })
  const prefCreation = viewFaceOf(pref, 'root-f').creation
  if (prefCreation === undefined) throw new Error('mount test: creation face missing')
  pref.sessions.addKnown('root-f')
  pref.sessions.publishList({
    byId: { 'root-f': { id: 'root-f', retainedBy: {}, cwd: '/proj/cwd-f' } },
  })
  pref.enqueue('team.create', pref.teamCreate.hostResponder({ defaultWorkspace: '/proj/durable-f' }))
  pref.enqueue('team.create', pref.teamCreate.hostResponder({ defaultWorkspace: '/proj/durable-f' }))
  await prefCreation.teamCreate({ rootSessionId: 'root-f', blueprintId: 'bp-1' })
  await prefCreation.openCreatedSession('root-f')
  const prefCreatePaths = [...pref.workspaces.createPaths]
  const prefColdRetries = pref.teamCreate.coldRetries().map((call) => ({ ...call }))
  const prefOutcome = prefHandle.rootWorkspaceAttachOutcome('root-f')
  const prefRows = pref.workspaces.rows().map((row) => ({
    workspaceId: row.workspaceId,
    path: row.path,
    sessionIds: [...row.sessionIds],
  }))

  // (i) PATH AUTHORITY (R178): the picker's spelling is NOT authoritative.
  // The host canonicalises and stores its OWN `defaultWorkspace`; the
  // completion must restate THAT string, else the cold retry hits
  // `TEAM_CREATE_WORKSPACE_MISMATCH` and the root silently stays unattached.
  const prio = makeMount()
  const prioHandle = applyTeamMount(prio.ctx, { components: prio.components })
  const prioCreation = viewFaceOf(prio, 'root-g').creation
  if (prioCreation === undefined) throw new Error('mount test: creation face missing')
  prio.sessions.addKnown('root-g')
  prio.sessions.publishList({
    byId: { 'root-g': { id: 'root-g', retainedBy: {}, cwd: '/proj/g' } },
  })
  // The create BINDS a canonical workspace but does not attach (the shape
  // that leaves the root in no row, which is what the completion repairs).
  prio.enqueue(
    'team.create',
    prio.teamCreate.hostResponder({ defaultWorkspace: '/proj/canonical-g', attach: false }),
  )
  prio.enqueue(
    'team.create',
    prio.teamCreate.hostResponder({ defaultWorkspace: '/proj/canonical-g' }),
  )
  await prioCreation.teamCreate({
    rootSessionId: 'root-g',
    blueprintId: 'bp-1',
    workspace: '/proj/stated-g/',
  })
  await prioCreation.openCreatedSession('root-g')
  const prioCreatePaths = [...prio.workspaces.createPaths]
  const prioColdRetries = prio.teamCreate.coldRetries().map((call) => ({ ...call }))
  const prioOutcomeState =
    prioHandle.rootWorkspaceAttachOutcome('root-g')?.ok === true
      ? prioHandle.rootWorkspaceAttachOutcome('root-g')?.state
      : 'not-recorded'

  for (const fixture of [n, w, fail, refuse, unconfirmed, pref, prio]) fixture.disposeAll()

  const firstWorkspaceId = rowsAfterFirst[0]?.workspaceId
  const sessionCreateCallCount = [n, w, fail, refuse, unconfirmed, pref, prio].reduce(
    (sum, fixture) => sum + fixture.sessionCreateCalls.length,
    0,
  )
  return {
    createPathsBeforeOpen,
    coldRetriesBeforeOpen,
    openedRoot,
    membershipAtFirstOpen,
    firstOutcomeState: firstOutcome?.ok === true ? firstOutcome.state : 'not-recorded',
    firstWorkspaceId,
    firstCreatePaths,
    firstColdRetries,
    rowsAfterFirst,
    rerunOutcomeState: rerunOutcome?.ok === true ? rerunOutcome.state : 'not-recorded',
    rerunCreatePaths,
    rerunColdRetries,
    rerunRowCount,
    withWorkspaceOutcomeState:
      withWorkspaceOutcome?.ok === true ? withWorkspaceOutcome.state : 'not-recorded',
    withWorkspaceCreatePaths,
    withWorkspaceColdRetries,
    withWorkspaceRowCount,
    unrecordedOutcome,
    unrecordedCreatePaths,
    unrecordedColdRetries,
    failOpenResolved,
    createFailureOutcome,
    createFailureColdRetries,
    refuseOutcome,
    refuseMembership,
    refuseColdRetries,
    unconfirmedOutcome,
    unconfirmedMembership,
    prefOutcomeState: prefOutcome?.ok === true ? prefOutcome.state : 'not-recorded',
    prefCreatePaths,
    prefColdRetries,
    prefRows,
    prioCreatePaths,
    prioColdRetries,
    prioOutcomeState,
    sessionCreateCallCount,
  }
})()

// ---------------------------------------------------------------------------
// Assertions (synchronous; the scenarios above are captured)
// ---------------------------------------------------------------------------

describe('P9-T9 (P9-S6) client mount — base mount (scenario A)', () => {
  it('registers the team locale dictionaries once under the team namespace', () => {
    expect(aScenario.localeRegsCount).toBe(1)
    expect(aScenario.localeReg).toEqual({ ns: 'team', dicts: { zh, en } })
  })

  it('injects exactly the four expected slot keys, in order', () => {
    expect(aScenario.injectKeys).toEqual([
      'settings.section',
      'conversation.view',
      'conversation.input.dock',
      'sidebar.footer.action',
    ])
  })

  it('tracks exactly six fiber effects, in mount order (D2 adds the open-mode reset on session switch; team-view-sync-complete adds the refresh visibility gate; issue #851 adds the UserText envelope rule)', () => {
    expect(aScenario.effectsCount).toBe(6)
    expect(aScenario.effectLabels).toEqual([
      'dsh-agent-team: dictionaries',
      'dsh-agent-team: user-text envelope',
      'dsh-agent-team: store teardown',
      'dsh-agent-team: open-mode reset on session switch',
      'dsh-agent-team: generation rebaseline',
      'dsh-agent-team: refresh visibility',
    ])
  })

  it('registers the settings.section entry (id team, order 50, nav label, no inject)', () => {
    const options = aScenario.settingsOptions
    expect(options !== undefined).toBe(true)
    const o = options as Record<string, unknown>
    expect(o.name).toBe('settings.section')
    expect(o.id).toBe('team')
    expect(o.order).toBe(50)
    expect(o.locale).toBe('team')
    expect(typeof o.label).toBe('function')
    expect((o.label as () => string)()).toBe('team:nav')
    expect('inject' in o).toBe(false)
    expect(aScenario.settingsComponent).toBe(aScenario.components.settings)
  })

  it('registers the conversation.view entry (id team, order 20, view label + inject)', () => {
    const options = aScenario.viewOptions
    expect(options !== undefined).toBe(true)
    const o = options as Record<string, unknown>
    expect(o.name).toBe('conversation.view')
    expect(o.id).toBe('team')
    expect(o.order).toBe(20)
    expect(o.locale).toBe('team')
    expect(typeof o.label).toBe('function')
    expect((o.label as () => string)()).toBe('team:view.team')
    expect(typeof o.inject).toBe('function')
    expect(aScenario.viewComponent).toBe(aScenario.components.view)
  })

  it('registers the conversation.input.dock entry (id team, order 15, inject, no label)', () => {
    const options = aScenario.dockOptions
    expect(options !== undefined).toBe(true)
    const o = options as Record<string, unknown>
    expect(o.name).toBe('conversation.input.dock')
    expect(o.id).toBe('team')
    expect(o.order).toBe(15)
    expect(o.locale).toBe('team')
    expect(typeof o.inject).toBe('function')
    expect('label' in o).toBe(false)
    expect(aScenario.dockComponent).toBe(aScenario.components.dock)
  })

  it('registers the sidebar.footer.action entry (id team-new, order 10, entry label + inject — R118)', () => {
    const options = aScenario.newTeamOptions
    expect(options !== undefined).toBe(true)
    const o = options as Record<string, unknown>
    expect(o.name).toBe('sidebar.footer.action')
    expect(o.id).toBe('team-new')
    expect(o.order).toBe(10)
    expect(o.locale).toBe('team')
    expect(typeof o.label).toBe('function')
    expect((o.label as () => string)()).toBe('team:entry.label')
    expect(typeof o.inject).toBe('function')
    expect(aScenario.newTeamComponent).toBe(aScenario.components.newTeamEntry)
    // The injected face: the S5-A creation face members plus the
    // creation-path session open (D-3). NO handoff face — the overlay is
    // the T7 surface (frozen UI design §3.1: the global entry is
    // session-independent). TCM M4 (plan §15.3/§15.6): the creation
    // members are the TWO v2 wrappers (contract version 2) — the
    // workspace-aware CREATE-ONLY `team.create` and the v2-only
    // `team.admitInitialWork`.
    const inject = (o.inject as () => Record<string, unknown>)()
    expect(typeof inject.listCatalog).toBe('function')
    expect(typeof inject.getCatalog).toBe('function')
    expect(typeof inject.probeCompatibility).toBe('function')
    expect(typeof inject.teamCreate).toBe('function')
    expect(typeof inject.teamAdmitInitialWork).toBe('function')
    expect('teamCreateEmbeddedWork' in inject).toBe(false)
    expect(typeof inject.openCreatedSession).toBe('function')
    expect(typeof inject.listAgentPresets).toBe('function')
    expect(typeof inject.currentSessionId).toBe('function')
    expect('openSession' in inject).toBe(false)
    expect('createRootSession' in inject).toBe(false)
    // R121: the prefill read face answers the Seam 3 current selection
    // (null in the fixture — no session is selected). `toBe(null)` — the
    // plain-node shim exposes no toBeNull matcher (Object.is semantics).
    expect((inject.currentSessionId as () => string | null)()).toBe(null)
    expect('handoff' in inject).toBe(false)
  })

  it('the view inject face carries the full P9-S6 face set (legacyInspect bound)', () => {
    const face = aScenario.viewFace
    expect(aScenario.mirrorBeforeColdRead).toEqual({})
    expect(typeof face.ensureProjection).toBe('function')
    expect(typeof face.refreshTeamLedger).toBe('function')
    expect(typeof face.openSession).toBe('function')
    expect(typeof face.creation).toBe('object')
    const creation = face.creation
    if (creation === undefined) throw new Error('mount test: creation face missing')
    expect(typeof creation.listCatalog).toBe('function')
    expect(typeof creation.openCreatedSession).toBe('function')
    expect(typeof creation.listAgentPresets).toBe('function')
    expect(typeof face.memberCommands).toBe('object')
    expect(typeof face.governance).toBe('object')
    expect(typeof face.handoff).toBe('object')
    expect(typeof face.legacyInspect).toBe('function')
  })

  it('PD-34: the per-Member stop face reaches the public goals/session namespaces (the goal bar RPCs)', async () => {
    const fixture = makeMount({ goalView: { id: 'g-1', revision: 2, phase: 'active' } })
    applyTeamMount(fixture.ctx, { components: fixture.components })
    const face = viewFaceOf(fixture, 'plain-1')
    const stop = face.memberCommands?.memberStop
    const leaderStop = face.memberCommands?.leaderStopTurn
    if (stop === undefined || leaderStop === undefined) {
      throw new Error('mount test: the PD-34 stop faces are not wired')
    }

    // The Member stop: goals.get -> goals.pause -> session.cancel -> goals.get,
    // through the PUBLIC namespaces (not a /team-remote endpoint and not a
    // local state mutation).
    const outcome = await stop({ teamSessionId: 'team-1', instanceId: 'm-1', sessionId: 'child-1' })
    expect(outcome.kind).toBe('stopped')
    expect(fixture.remoteLog.map(entry => `${entry.seam}.${entry.method}`)).toEqual([
      'goals.get', 'goals.pause', 'session.cancel', 'goals.get',
    ])
    expect(fixture.remoteLog[1]?.args).toEqual(['child-1', { id: 'g-1', revision: 2 }])
    expect(fixture.remoteLog[2]?.args).toEqual([{ sessionId: 'child-1' }])

    // The Leader entry stops the ROOT turn only: no goal read, no pause.
    fixture.remoteLog.length = 0
    const leader = await leaderStop('team-1')
    expect(leader.kind).toBe('accepted')
    expect(fixture.remoteLog.map(entry => `${entry.seam}.${entry.method}`)).toEqual(['session.cancel'])
    expect(fixture.remoteLog[0]?.args).toEqual([{ sessionId: 'team-1' }])

    // None of the four calls rode the frozen /team-remote carrier.
    expect(fixture.log.filter(call => call.endpoint.startsWith('member.'))).toEqual([])
    fixture.disposeAll()
  })

  it('the dock inject face shares the view projection mirror source (D-T9-4: the seam-blocked jump stays carrier-free)', () => {
    expect(aScenario.dockFace.hooks.projectionMirror).toBe(aScenario.viewFace.hooks.projectionMirror)
    expect(typeof aScenario.dockFace.ensureProjection).toBe('function')
    expect(typeof aScenario.dockFace.openTeamTab).toBe('function')
    // D-T9-4 / R145: no public seam reaches the view tab, so the jump must not
    // reach for one — no carrier call — and a session with no borrowed scope
    // (this fixture has no `sessions.binding`) degrades to the silent path
    // instead of throwing.
    const callsBefore = aScenario.fixture.log.length
    expect(() => { aScenario.dockFace.openTeamTab('team-1') }).not.toThrow()
    expect(aScenario.fixture.log.length).toBe(callsBefore)
  })

  it('R145: the seam-blocked jump hands the actionable hint to the clicked session through the host notice seam', () => {
    const notifications: Array<{ level: string; text: string }> = []
    const scope = {
      get: (id: string) => (id === 'conversation'
        ? {
            input: {
              for: () => ({
                notify: (level: 'info' | 'error', text: string) => { notifications.push({ level, text }) },
              }),
            },
          }
        : undefined),
    }
    const sessions = aScenario.fixture.ctx.sessions as unknown as Record<string, unknown>
    const restore = sessions.binding
    sessions.binding = () => ({ ctx: scope })
    try {
      const callsBefore = aScenario.fixture.log.length
      aScenario.dockFace.openTeamTab('team-1')
      // The hint is addressed to THIS session and rides the documented
      // business-notification channel — never a carrier RPC.
      expect(notifications).toEqual([{ level: 'info', text: 'team:dock.jumpHint' }])
      expect(aScenario.fixture.log.length).toBe(callsBefore)
    } finally {
      if (restore === undefined) delete sessions.binding
      else sessions.binding = restore
    }
  })

  it('R147 / #834: the post-create notice lands in the created root session through the host notice seam (no carrier RPC)', () => {
    const notifications: Array<{ level: string; text: string }> = []
    const scope = {
      get: (id: string) => (id === 'conversation'
        ? {
            input: {
              for: () => ({
                notify: (level: 'info' | 'error', text: string) => { notifications.push({ level, text }) },
              }),
            },
          }
        : undefined),
    }
    const creation = aScenario.viewFace.creation
    const announce = creation?.announceCreatedTeam
    if (announce === undefined) {
      throw new Error('mount test: the creation face does not expose announceCreatedTeam')
    }
    const sessions = aScenario.fixture.ctx.sessions as unknown as Record<string, unknown>
    const restore = sessions.binding
    sessions.binding = () => ({ ctx: scope })
    try {
      const callsBefore = aScenario.fixture.log.length
      announce('session-new-root')
      // Addressed to the NEW root and carried by the documented business
      // notification channel — the progress feedback outlives the panel.
      expect(notifications).toEqual([{ level: 'info', text: 'team:intent.createdNotice' }])
      expect(aScenario.fixture.log.length).toBe(callsBefore)
    } finally {
      if (restore === undefined) delete sessions.binding
      else sessions.binding = restore
    }
  })

  it('R147 / #834: a missing scope degrades to a silent no-throw (one list re-pull, still no carrier RPC)', async () => {
    const announce = aScenario.viewFace.creation?.announceCreatedTeam
    if (announce === undefined) {
      throw new Error('mount test: the creation face does not expose announceCreatedTeam')
    }
    const callsBefore = aScenario.fixture.log.length
    expect(() => { announce('session-not-listed') }).not.toThrow()
    // The host-list re-pull is local; the notice itself is not a carrier call.
    expect(aScenario.fixture.log.length).toBe(callsBefore)
  })

  it('the catalog list rides the frozen channel endpoint with empty params', () => {
    expect(aScenario.catalogCall).toEqual({ endpoint: 'catalog.list', params: {} })
  })

  it('the cold read probes the read-state FIRST and pulls the frozen projection endpoint for the owning root (frozen §1.2)', () => {
    // The lightweight probe answered (the session IS the root — the
    // default authority), and it preceded the full pull.
    expect(aScenario.t1ProbeCall).toEqual({
      endpoint: 'team.getReadState',
      params: { sessionId: 't1' },
    })
    expect(aScenario.probePrecedesPull).toBe(true)
    expect(aScenario.t1Call).toEqual({
      endpoint: 'team.getProjection',
      params: { teamSessionId: 't1' },
    })
  })

  it('the applied frame lands in the published projection mirror', () => {
    const t1 = aScenario.mirrorAfterT1['t1' as TeamSessionId]
    expect(t1 !== undefined).toBe(true)
    expect(t1?.teamSessionId).toBe('t1')
    expect(t1?.generation).toBe(1)
  })

  it('the first frame auto-opens the team ledger store (typed failure settles)', () => {
    expect(aScenario.ledgerLogAfterT1).toBe(1)
    const ledgerState = aScenario.ledgerStatesAfterT1['t1']
    expect(ledgerState !== undefined).toBe(true)
    expect(ledgerState?.teamSessionId).toBe('t1')
    expect(ledgerState?.loading).toBe(false)
    expect(ledgerState?.error !== undefined).toBe(true)
  })

  it('concurrent cold reads single-flight on the session (the mount-level D-T9-5 dedupe — NO second round at all)', () => {
    // The second cold read returned the first round's promise (the
    // in-flight pull hangs on purpose): exactly ONE probe + ONE pull
    // exist — no second round was started.
    expect(aScenario.t2ProbeCalls).toBe(1)
    expect(aScenario.t2Calls).toBe(1)
  })

  it('an ordinary session cold read is the authoritative NONE probe — NO projection request (frozen §1.2 / E2)', () => {
    // The probe answered the positively confirmed no-team (the round
    // ends there — the ordinary session never pays the full pull).
    expect(aScenario.ordinaryProbeCall).toEqual({
      endpoint: 'team.getReadState',
      params: { sessionId: 'ordinary-1' },
    })
    expect(aScenario.ordinaryAttempt).toBe(false)
    expect('ordinary-1' in aScenario.mirrorAfterOrdinary).toBe(false)
    // Snapshot identity stability: the no-team round republished nothing.
    expect(aScenario.mirrorAfterOrdinary).toBe(aScenario.mirrorAfterT1)
  })

  it('the legacyInspect face binds the dshHome closure (D-T9-1)', () => {
    expect(aScenario.legacyCall).toEqual({
      endpoint: 'legacy.inspect',
      params: { dshHome: '/dsh-home' },
    })
  })

  it('the preset face keeps the broken row with its verbatim host reason (R168)', () => {
    expect(aScenario.presetsOut).toEqual([
      { id: 'a', name: undefined, description: undefined, isDefault: false, broken: undefined },
      { id: 'b', name: 'B', description: undefined, isDefault: true, broken: 'x' },
      { id: 'team', name: undefined, description: undefined, isDefault: false, broken: undefined },
    ])
  })

  it('refreshTeamLedger re-requests the team ledger page', () => {
    expect(aScenario.ledgerLogAfterRefresh).toBe(2)
  })

  it('the creation-path open re-pulls the host list once for a lagging host-created root (D-3)', () => {
    expect(aScenario.createdOpenOk).toBe(true)
    // Exactly ONE re-pull for the lagging root; a known session opens
    // without one (the plain path is untouched).
    expect(aScenario.refreshAfterLag).toBe(1)
    expect(aScenario.refreshAfterKnown).toBe(aScenario.refreshAfterFail)
    // The lag path: the retry open lands after the refresh; the plain D9
    // open lane still works for a known session.
    expect(aScenario.opened).toEqual(['host-root-1', 'm1', 'm1'])
    // D-3: no native pre-creation anywhere in the mount (the host mints
    // the root during team.create).
    expect(aScenario.created).toEqual([])
  })

  it('a creation-path open that survives the re-pull rejects verbatim (D-3)', () => {
    expect(aScenario.failingOpenMessage).toBe('sessions.retain: unknown session host-root-2')
    // The failed open still consumed exactly one re-pull attempt.
    expect(aScenario.refreshAfterFail).toBe(aScenario.refreshAfterLag + 1)
  })
})

describe('P9-T9 (P9-S6) client mount — generation rebaseline (scenario B)', () => {
  it('loss then restore fires exactly one rebaseline PULL through the coordinator lane (the store retry is cancelled, no store-owned pull — P1-5)', () => {
    // Scenario A made one t1 cold read; the restore round (the
    // connection-restored forced trigger for the attached session —
    // its probe saw the CHANGED pair pinned to g2 while the channel was
    // down) adds exactly one pull. The store's own backoff lane
    // contributed nothing (noteConnectionRestored clears the episode
    // without a pull — the 1s retry never fires in the microtask drain
    // either way).
    expect(bScenario.t1Calls).toBe(2)
    // The restore round's probe: the cold read's probe + the restore
    // round's probe = 2 t1 probes in the whole world so far.
    expect(bScenario.t1ProbeCalls).toBe(2)
  })

  it('the restore pull applies the newer generation to the mirror', () => {
    expect(bScenario.mirrorT1?.generation).toBe(2)
  })

  it('the generation advance re-pulls the ledger page (ledger liveness)', () => {
    // Scenario A: the open catch-up + the manual refresh = 2 calls; the
    // gen 1 -> 2 applied frame adds exactly one refresh re-read at the
    // tracker's current anchor (the UI doc §27.5 real-time append).
    expect(bScenario.ledgerLogAfterGenAdvance).toBe(3)
  })
})

describe('P9-T9 (P9-S6) client mount — teardown (scenario C)', () => {
  it('teardown unsubscribes the generation seam and resets the stores', () => {
    // After disposeAll, a generation change issues no carrier call.
    expect(cScenario.carrierUnchanged).toBe(true)
  })
})

describe('P9-T9 (P9-S6) client mount — dshHome variants (scenario D)', () => {
  it('mounts when the host projects a non-string dshHome', () => {
    expect(typeof dScenario.syncedLegacy).toBe('function')
    expect(dScenario.projectedLegacy).toBeUndefined()
  })
  it('absent config omits the legacyInspect face (the T8 degraded zero state)', () => {
    expect(dScenario.d1HasLegacy).toBe(false)
  })

  it('blank config omits the legacyInspect face', () => {
    expect(dScenario.d2HasLegacy).toBe(false)
  })

  it('the registration shape is unchanged without the legacyInspect face', () => {
    expect(dScenario.d1InjectKeys).toEqual([
      'settings.section',
      'conversation.view',
      'conversation.input.dock',
      'sidebar.footer.action',
    ])
    // team-view-sync-complete: the fifth fiber effect is the refresh
    // visibility gate (present in every scenario); issue #851's UserText
    // rule effect is the sixth (present even when the host offers no
    // registry — it then registers nothing).
    expect(dScenario.d1EffectsCount).toBe(6)
  })
})

describe('D4-A1 client mount — post-mutation pull wiring (scenario E)', () => {
  it('the view inject face carries the D4-A1 pullProjection', () => {
    expect(eScenario.viewHasPull).toBe(true)
  })

  it('the sidebar entry inject face carries the D4-A1 pullProjection', () => {
    expect(eScenario.entryHasPull).toBe(true)
  })

  it('the view pull round-trips the frozen projection endpoint for the named team', () => {
    expect(eScenario.t9CallsAfterPull).toBe(1)
  })

  it('the entry pull round-trips the same endpoint for the named team', () => {
    expect(eScenario.t9CallsAfterEntryPull).toBe(2)
  })

  it('concurrent cold reads still single-flight (no double-pull race regression)', () => {
    expect(eScenario.singleFlightT9b).toBe(true)
  })

  it('a typed pull failure settles in the store and never rejects', () => {
    expect(eScenario.pullRejected).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// repair 20260927 (S1-C1/S1-C2) — the projection store states in the view
// hooks: the no-frame error state is PUBLISHED (the view's failure surface
// is data), the hook source is bound (snapshot + notifications), the pull
// assessment is NOT lost (a resolved Promise carries the closed verdict),
// and a cold success opens the ledger store so the explicit refresh is a
// REAL re-read (a silent no-op before the first frame).
// ---------------------------------------------------------------------------

describe('repair 20260927 client mount — the projection states in the view hooks (scenario F)', () => {
  it('the hooks.projectionStates source starts EMPTY (no team pulled yet)', () => {
    expect(fScenario.initialEmpty).toBe(true)
  })

  it('the hook source is BOUND: a listener subscribed before the publish is notified', () => {
    expect(fScenario.notifications).toBeGreaterThan(0)
  })

  it('a no-frame typed failure PUBLISHES the error state (frame null, the verbatim lastError, the rpc-error assessment)', () => {
    expect(fScenario.pullRejected).toBe(false)
    expect(fScenario.errorStatePublished).toBe(true)
  })

  it('the pull ASSESSMENT is not lost: the resolved Promise carries the closed verdict (status + typed code)', () => {
    expect(fScenario.assessmentIntact).toBe(true)
  })

  it('the ledger refresh before the first frame is a SILENT no-op (no page call, never a success)', () => {
    expect(fScenario.pageCallsBeforeFrame).toBe(0)
  })

  it('the cold success APPLIES the frame (the assessment says apply) and opens the ledger store (the catch-up page call fires)', () => {
    expect(fScenario.coldAssessmentApplied).toBe(true)
    expect(fScenario.pageCallsAfterColdSuccess).toBeGreaterThan(0)
  })

  it('the EXPLICIT refresh after the cold pull is a REAL re-read (one more page call)', () => {
    expect(fScenario.pageCallsAfterRefresh).toBe(fScenario.pageCallsAfterColdSuccess + 1)
  })
})

// ---------------------------------------------------------------------------
// F2 (PR #29 review supplement) — the 0.1.7 `modeSelectionEnabled` roster
// policy: chooser enabled → the full roster (R168: broken rows included with
// their reason); chooser disabled → default-only (never the full roster,
// never an empty roster); disabled + no default row → fail-visible (no
// fallback to another preset — the plugin must not decide the host's policy).
// R168: a broken DEFAULT row is kept, so the panel can name why it is
// unusable instead of rendering an empty roster.
// The policy belongs to an EXPLICIT `false` only: the field's state space is
// `{ true, false, ABSENT }` and every host since the preset registry retired
// the key sends ABSENT (T5–T7) — reading that as `false` trimmed the roster
// to the default row on every real host.
// ---------------------------------------------------------------------------

describe('F2 preset roster policy (0.1.7 modeSelectionEnabled)', () => {
  const mountPresets = (
    presets: readonly TeamAgentPresetRow[],
    modeSelectionEnabled: boolean,
  ): { readonly listAgentPresets: () => Promise<readonly unknown[]>; readonly dispose: () => void } => {
    const f = makeMount({ presets, modeSelectionEnabled })
    applyTeamMount(f.ctx, { config: undefined, components: f.components })
    const viewFace = viewFaceOf(f, 't1')
    const creation = viewFace.creation
    if (creation === undefined) throw new Error('F2 test: creation face missing')
    return {
      listAgentPresets: () => creation.listAgentPresets(),
      dispose: f.disposeAll,
    }
  }

  it('T1 — chooser enabled: every usable preset is exposed (behavior unchanged, chooser stays)', async () => {
    const m = mountPresets(
      [
        { id: 'standard', name: 'Standard', isDefault: true },
        { id: 'minimal', name: 'Minimal', isDefault: false },
      ],
      true,
    )
    try {
      expect(await m.listAgentPresets()).toEqual([
        { id: 'standard', name: 'Standard', description: undefined, isDefault: true },
        { id: 'minimal', name: 'Minimal', description: undefined, isDefault: false },
      ])
    } finally {
      m.dispose()
    }
  })

  it('T2 — chooser disabled: only the usable default is exposed (no chooser roster; deliberately not an empty roster)', async () => {
    const m = mountPresets(
      [
        { id: 'standard', name: 'Standard', isDefault: true },
        { id: 'minimal', name: 'Minimal', isDefault: false },
      ],
      false,
    )
    try {
      expect(await m.listAgentPresets()).toEqual([
        { id: 'standard', name: 'Standard', description: undefined, isDefault: true },
      ])
    } finally {
      m.dispose()
    }
  })

  it('T3 — chooser disabled + the default row broken: the broken default survives with its reason (NO fallback to the other preset)', async () => {
    const m = mountPresets(
      [
        { id: 'standard', name: 'Standard', isDefault: true, broken: 'preset activation failed' },
        { id: 'minimal', name: 'Minimal', isDefault: false },
      ],
      false,
    )
    try {
      expect(await m.listAgentPresets()).toEqual([
        {
          id: 'standard',
          name: 'Standard',
          description: undefined,
          isDefault: true,
          broken: 'preset activation failed',
        },
      ])
    } finally {
      m.dispose()
    }
  })

  it('T4 — chooser disabled + no default row at all: fail-visible (no silent first-row fallback)', async () => {
    const m = mountPresets(
      [{ id: 'minimal', name: 'Minimal', isDefault: false }],
      false,
    )
    try {
      await expect(m.listAgentPresets()).rejects.toThrow(
        /modeSelectionEnabled=false.*no default preset/,
      )
    } finally {
      m.dispose()
    }
  })

  // -------------------------------------------------------------------------
  // T5–T7 — the THIRD payload state. T1–T4 cover the two the F2 fix read;
  // the field's state space is `{ true, false, ABSENT }`, and ABSENT is what
  // every current host sends: `modeSelectionEnabled` is a RETIRED field the
  // registry no longer declares — the roster it answers is `{ presets }`
  // alone (host `packages/preset/agent-preset-registry/src/types.ts`
  // `AgentPresetRoster`, `src/index.ts` `remoteExportList`), and a profile
  // patch that still carries the key is neither read nor rewritten (host
  // `tests/registry.spec.ts` — "ignores a retired modeSelectionEnabled field
  // in the user patch"). Reading the absent key as `false` is what pinned the
  // runtime-preset chooser to the single default row on every real host; an
  // absent key means the host imposed no such policy, so it shows the full
  // usable roster exactly like `true`. The trimming and the fail-visible
  // branch belong to an EXPLICIT `false` and to nothing else.
  // -------------------------------------------------------------------------

  /** Mount one fixture whose roster payload carries NO retired key. */
  const mountPresetsWithoutTheRetiredKey = (
    presets: readonly TeamAgentPresetRow[],
  ): { readonly listAgentPresets: () => Promise<readonly unknown[]>; readonly dispose: () => void } => {
    const f = makeMount({ presets })
    // The payload shape the pinned host baseline actually answers with
    // (`{ presets }`), replacing the fixture default of `true`.
    vi.spyOn(f.ctx.remote.agentPresets, 'list').mockResolvedValue({
      ok: true,
      value: { presets },
    })
    applyTeamMount(f.ctx, { config: undefined, components: f.components })
    const viewFace = viewFaceOf(f, 't1')
    const creation = viewFace.creation
    if (creation === undefined) throw new Error('F2 retired-key test: creation face missing')
    return {
      listAgentPresets: () => creation.listAgentPresets(),
      dispose: f.disposeAll,
    }
  }

  it('T5 — retired key ABSENT (every current host): the full roster stays visible, the broken row keeps its reason', async () => {
    const m = mountPresetsWithoutTheRetiredKey([
      { id: 'standard', name: 'Standard', isDefault: true },
      { id: 'minimal', name: 'Minimal', isDefault: false },
      { id: 'ptc', name: 'PTC', isDefault: false, broken: 'preset activation failed' },
    ])
    try {
      expect(await m.listAgentPresets()).toEqual([
        { id: 'standard', name: 'Standard', description: undefined, isDefault: true },
        { id: 'minimal', name: 'Minimal', description: undefined, isDefault: false },
        {
          id: 'ptc',
          name: 'PTC',
          description: undefined,
          isDefault: false,
          broken: 'preset activation failed',
        },
      ])
    } finally {
      m.dispose()
    }
  })

  it('T6 — retired key ABSENT and no row flagged default: the full roster still shows (no fail-visible, no policy invented)', async () => {
    const m = mountPresetsWithoutTheRetiredKey([
      { id: 'minimal', name: 'Minimal', isDefault: false },
      { id: 'standard', name: 'Standard', isDefault: false },
    ])
    try {
      expect(await m.listAgentPresets()).toEqual([
        { id: 'minimal', name: 'Minimal', description: undefined, isDefault: false },
        { id: 'standard', name: 'Standard', description: undefined, isDefault: false },
      ])
    } finally {
      m.dispose()
    }
  })

  it('T7 — retired key ABSENT with an EMPTY roster: the empty roster is returned, never a fail-visible throw', async () => {
    const m = mountPresetsWithoutTheRetiredKey([])
    try {
      expect(await m.listAgentPresets()).toEqual([])
    } finally {
      m.dispose()
    }
  })

  it('T8 — a broken row survives the seam with its host reason (R168: never dropped)', async () => {
    const m = mountPresets(
      [
        { id: 'team-standard', name: 'Team Standard', isDefault: true },
        {
          id: 'team-cordis',
          name: 'Team Cordis',
          isDefault: false,
          broken: 'tool-schedule is not running',
        },
      ],
      true,
    )
    try {
      expect(await m.listAgentPresets()).toEqual([
        { id: 'team-standard', name: 'Team Standard', description: undefined, isDefault: true },
        {
          id: 'team-cordis',
          name: 'Team Cordis',
          description: undefined,
          isDefault: false,
          broken: 'tool-schedule is not running',
        },
      ])
    } finally {
      m.dispose()
    }
  })
})

// ---------------------------------------------------------------------------
// F3 (PR #29 review supplement) — the retention-backed main-view
// resolution: the catalog may temporarily drop the current row (generation
// replacement / catalog refresh / reconnect window) while its `mainView`
// retain is still live — the Team open-mode mark must survive the window,
// the mark clears only when the retain is truly released, and the
// `watchMainRetention` churn guard keeps exactly one subscription per
// switch (no meaningless unsubscribe/resubscribe).
// ---------------------------------------------------------------------------

/** One frozen `team.ensureRootLive` v3 success envelope (the closed shape). */
function ensureRootLiveSuccess(rootSessionId: string): RemoteResponse {
  return buildRemoteSuccess(
    { rootSessionId, mode: 'team', live: true },
    {
      method: 'team.ensureRootLive',
      endpoint: 'team.ensureRootLive',
      contractVersion: REMOTE_CONTRACT_VERSION_V3,
      requestToken: null,
    },
  )
}

/** Resolve the sidebar footer entry inject face (the R121 prefill read). */
function sidebarInjectOf(
  fixture: MountFixture,
): { readonly currentSessionId: () => string | null } {
  const reg = fixture.registers.find(
    (r) => (r.options as { name?: unknown }).name === 'sidebar.footer.action',
  )
  if (reg === undefined) throw new Error('F3 test: sidebar.footer.action registration missing')
  return (reg.options as { inject: () => { currentSessionId: () => string | null } }).inject()
}

describe('F3 main-view retention (open-mode reset, 0.1.7 retainInfo-first)', () => {
  const mountTeamRoot = async (
    fixture: MountFixture,
    root: string,
  ): Promise<{
    readonly teamOpenMode: (rootSessionId: string) => 'team' | 'ordinary' | null
    readonly currentSessionId: () => string | null
  }> => {
    const viewFace = viewFaceOf(fixture, root)
    const openTeamMode = viewFace.openTeamMode
    const teamOpenMode = viewFace.teamOpenMode
    if (openTeamMode === undefined || teamOpenMode === undefined) {
      throw new Error('F3 test: injected openTeamMode/teamOpenMode face missing')
    }
    fixture.sessions.addKnown(root)
    fixture.enqueue('team.ensureRootLive', () => ensureRootLiveSuccess(root))
    const outcome = await openTeamMode(root)
    if (outcome.ok === false) {
      throw new Error(`F3 test: openTeamMode failed: ${outcome.code} ${outcome.message}`)
    }
    return { teamOpenMode, currentSessionId: sidebarInjectOf(fixture).currentSessionId }
  }

  it('R1 — catalog gap on the current row while its mainView retain is live: current is kept, the Team mark survives, no subscription churn', async () => {
    const f = makeMount()
    applyTeamMount(f.ctx, { config: undefined, components: f.components })
    // Initial state: root is the main-view session (catalog + retain agree).
    f.sessions.publishList({ byId: { root: { id: 'root', retainedBy: { mainView: 1 } } } })
    f.sessions.setRetainInfo('root', { mainView: 1 })
    const { teamOpenMode, currentSessionId } = await mountTeamRoot(f, 'root')
    expect(teamOpenMode('root')).toBe('team')
    expect(currentSessionId()).toBe('root')
    expect(f.sessions.retainInfoSubCount('root')).toBe(1)
    // The catalog temporarily drops root (a generation replacement /
    // catalog refresh window); the retainInfo source still reports the
    // mainView retain.
    f.sessions.publishList({ byId: {} })
    expect(currentSessionId()).toBe('root') // retention-backed — NOT null
    expect(teamOpenMode('root')).toBe('team') // the mark is NOT cleared
    // A flapping refresh (identical re-publish) must not re-subscribe.
    f.sessions.publishList({ byId: {} })
    expect(f.sessions.retainInfoSubCount('root')).toBe(1) // churn guard
    f.disposeAll()
  })

  it('R2 — the mainView retain truly released: current clears and the stale mark is removed', async () => {
    const f = makeMount()
    applyTeamMount(f.ctx, { config: undefined, components: f.components })
    f.sessions.publishList({ byId: { root: { id: 'root', retainedBy: { mainView: 1 } } } })
    f.sessions.setRetainInfo('root', { mainView: 1 })
    const { teamOpenMode, currentSessionId } = await mountTeamRoot(f, 'root')
    expect(teamOpenMode('root')).toBe('team')
    // The selection moves away (the New Session view state releases the
    // mainView retain): the catalog row is gone AND the retain counts drop.
    f.sessions.publishList({ byId: {} })
    expect(teamOpenMode('root')).toBe('team') // the window: the mark still holds
    f.sessions.setRetainInfo('root', { mainView: 0 })
    expect(currentSessionId()).toBe(null) // truly released → cleared
    expect(teamOpenMode('root')).toBe(null) // the stale mark is removed
    expect(f.sessions.retainInfoSubCount('root')).toBe(0) // watcher disposed
    f.disposeAll()
  })

  it('R3 — A→B switch: the A mark clears, B becomes current, the A watcher is disposed (no residue)', async () => {
    const f = makeMount()
    applyTeamMount(f.ctx, { config: undefined, components: f.components })
    f.sessions.addKnown('B')
    f.sessions.publishList({ byId: { A: { id: 'A', retainedBy: { mainView: 1 } } } })
    f.sessions.setRetainInfo('A', { mainView: 1 })
    const { teamOpenMode, currentSessionId } = await mountTeamRoot(f, 'A')
    expect(teamOpenMode('A')).toBe('team')
    expect(f.sessions.retainInfoSubCount('A')).toBe(1)
    // The host switches the main view A → B: A's retain releases first (the
    // retain event may land before the list re-publish — the retain watcher
    // is exactly what covers that), then the catalog catches up.
    f.sessions.setRetainInfo('A', { mainView: 0 })
    f.sessions.setRetainInfo('B', { mainView: 1 })
    f.sessions.publishList({
      byId: {
        A: { id: 'A', retainedBy: { mainView: 0 } },
        B: { id: 'B', retainedBy: { mainView: 1 } },
      },
    })
    expect(currentSessionId()).toBe('B')
    expect(teamOpenMode('A')).toBe(null) // A's mark cleared
    expect(teamOpenMode('B')).toBe(null) // B was never explicitly opened (no mark minted)
    expect(f.sessions.retainInfoSubCount('A')).toBe(0) // the A watcher is disposed
    expect(f.sessions.retainInfoSubCount('B')).toBe(1) // the B watcher is armed
    f.disposeAll()
  })
})

describe('Issue #832 client mount — the created-root workspace completion (scenario N)', () => {
  it('registers the durable defaultWorkspace as a Workspace on open and attaches the root through the team.create cold retry', () => {
    expect(nScenario.openedRoot).toBe(true)
    expect(nScenario.membershipAtFirstOpen).toContain('root-a')
    // (a) The completion is the OPEN's job, never the create's.
    expect(nScenario.createPathsBeforeOpen).toEqual([])
    expect(nScenario.coldRetriesBeforeOpen).toBe(0)
    expect(nScenario.firstCreatePaths).toEqual(['/proj/a'])
    expect(nScenario.firstWorkspaceId).toBe('ws-1')
    // The cold retry restates the create's blueprint identity AND names the
    // registered workspace path (the host re-drives attachSession).
    expect(nScenario.firstColdRetries).toEqual([
      { rootSessionId: 'root-a', workspace: '/proj/a', blueprintId: 'bp-1' },
    ])
    expect(nScenario.firstOutcomeState).toBe('attached')
    // Exactly ONE workspace row, holding the root.
    expect(nScenario.rowsAfterFirst).toEqual([
      { workspaceId: 'ws-1', path: '/proj/a', sessionIds: ['root-a'] },
    ])
  })

  it('is idempotent on rerun: no second row, no second cold retry, already-attached outcome', () => {
    expect(nScenario.rerunOutcomeState).toBe('already-attached')
    expect(nScenario.rerunCreatePaths).toEqual(['/proj/a'])
    expect(nScenario.rerunColdRetries).toBe(1)
    expect(nScenario.rerunRowCount).toBe(1)
  })

  it('does not add a workspace or issue a cold retry when the create selected one (host already attached)', () => {
    expect(nScenario.withWorkspaceOutcomeState).toBe('already-attached')
    expect(nScenario.withWorkspaceCreatePaths).toEqual([])
    expect(nScenario.withWorkspaceColdRetries).toBe(0)
    expect(nScenario.withWorkspaceRowCount).toBe(1)
  })

  it('never attempts a workspace completion for a root this mount did not create', () => {
    expect(nScenario.unrecordedOutcome).toBeUndefined()
    expect(nScenario.unrecordedCreatePaths).toEqual(['/proj/a'])
    expect(nScenario.unrecordedColdRetries).toBe(1)
  })

  it('keeps the creation successful when the workspace registration fails, recording the typed failure and issuing no cold retry', () => {
    expect(nScenario.failOpenResolved).toBe(true)
    expect(nScenario.createFailureOutcome).toEqual({
      ok: false,
      state: 'workspace-create-failed',
      sessionId: 'root-c',
      path: '/proj/c',
      code: 'ROOT_WORKSPACE_CREATE_FAILED',
      message: 'disk full',
    })
    expect(nScenario.createFailureColdRetries).toBe(0)
  })

  it('preserves the refused cold retry code+message verbatim and leaves the root unattached', () => {
    expect(nScenario.refuseOutcome).toEqual({
      ok: false,
      state: 'attach-failed',
      sessionId: 'root-d',
      workspaceId: 'ws-1',
      path: '/proj/d',
      code: 'TEAM_CREATE_WORKSPACE_ATTACH_FAILED',
      message: 'workspace attach refused',
    })
    expect(nScenario.refuseColdRetries).toEqual([
      { rootSessionId: 'root-d', workspace: '/proj/d', blueprintId: 'bp-1' },
    ])
    expect(nScenario.refuseMembership).toBe(false)
  })

  it('rc.5 false-success regression: a cold retry answering ok:true but attaching nothing is attach-unconfirmed, never success', () => {
    // The host envelope said ok (and carried a durable defaultWorkspace),
    // yet no Workspace row lists the root. The outcome must be the typed
    // failure lane, never `attached` / `already-attached`.
    expect(nScenario.unconfirmedOutcome).toMatchObject({
      ok: false,
      state: 'attach-unconfirmed',
      sessionId: 'root-e',
      workspaceId: 'ws-1',
      path: '/proj/e',
      code: 'ROOT_WORKSPACE_ATTACH_UNCONFIRMED',
    })
    expect(nScenario.unconfirmedMembership).toBe(false)
  })

  it('path preference: registers the create response durable defaultWorkspace, not the session cwd', () => {
    // Root cwd is /proj/cwd-f; the create response bound /proj/durable-f.
    expect(nScenario.prefCreatePaths).toEqual(['/proj/durable-f'])
    expect(nScenario.prefCreatePaths).not.toContain('/proj/cwd-f')
    expect(nScenario.prefColdRetries).toEqual([
      { rootSessionId: 'root-f', workspace: '/proj/durable-f', blueprintId: 'bp-1' },
    ])
    expect(nScenario.prefOutcomeState).toBe('attached')
    expect(nScenario.prefRows).toEqual([
      { workspaceId: 'ws-1', path: '/proj/durable-f', sessionIds: ['root-f'] },
    ])
  })

  it('restates the host-canonical defaultWorkspace, never the picker spelling (R178 path authority)', () => {
    // The picker named `/proj/stated-g/`; the host bound `/proj/canonical-g`.
    // Registering + retrying the picker's spelling would make the host refuse
    // the retry (`TEAM_CREATE_WORKSPACE_MISMATCH`) and leave the root in no
    // workspace — the dead composer this round removes.
    expect(nScenario.prioCreatePaths).toEqual(['/proj/canonical-g'])
    expect(nScenario.prioCreatePaths).not.toContain('/proj/stated-g/')
    expect(nScenario.prioColdRetries).toEqual([
      { rootSessionId: 'root-g', workspace: '/proj/canonical-g', blueprintId: 'bp-1' },
    ])
    expect(nScenario.prioOutcomeState).toBe('attached')
  })

  it('never calls the retired remote.session.create route for the completion (round 176 guard)', () => {
    expect(nScenario.sessionCreateCallCount).toBe(0)
  })
})

// ---------------------------------------------------------------------------
// Issue #851: the initial-work transport envelope is NOT drawn
// ---------------------------------------------------------------------------

const envelopeScenario = (() => {
  const mount = makeMount({ config: { dshHome: '/dsh-home' } })
  applyTeamMount(mount.ctx, { config: mount.config, components: mount.components })
  const rule = mount.uiConversation.userTextRules.find(entry => entry.id === 'team-root-work-envelope')
  const body = '请分析这个仓库的结构'
  const leadingText = `[team-root-work requestToken=team-work-abc123] ${body}`
  const leading = rule?.match(leadingText, 0)
  const bareEnvelope = rule?.match('[team-root-work requestToken=team-work-abc123]', 0)
  const midProse = rule?.match(`请解释 ${leadingText} 这行是什么意思`, 0)
  const secondLine = rule?.match(`introduction\n${leadingText}`, 0)
  // The pinned rc.2 host has no `uiConversation.userText`: the mount must
  // still apply, with no rule registered (display downgrade, no failure).
  const noRegistry = makeMount({ config: { dshHome: '/dsh-home' }, withoutUserText: true })
  let noRegistryApplied = true
  try {
    applyTeamMount(noRegistry.ctx, { config: noRegistry.config, components: noRegistry.components })
  } catch {
    noRegistryApplied = false
  }
  return {
    ruleId: rule?.id,
    ruleOrder: rule?.order,
    ruleCount: mount.uiConversation.userTextRules.length,
    leadingText,
    leading,
    bareEnvelope,
    midProse,
    secondLine,
    noRegistryApplied,
    noRegistryRuleCount: noRegistry.uiConversation.userTextRules.length,
  }
})()

describe('Issue #851 client mount — the [team-root-work requestToken=…] envelope is hidden from the DRAWN user text', () => {
  it('registers exactly one display rule through the public UserText seam', () => {
    expect(envelopeScenario.ruleCount).toBe(1)
    expect(envelopeScenario.ruleId).toBe('team-root-work-envelope')
    expect(envelopeScenario.ruleOrder).toBe(100)
  })

  it('hides the leading envelope plus its separator space, leaving the user body', () => {
    const node = envelopeScenario.leading
    expect(node).toBeDefined()
    // A `text` node whose data.text is the EXACT source range and whose
    // display is empty: rendering hides it, the stored text/model input keep it.
    expect(node).toEqual({
      id: 'text',
      start: 0,
      end: '[team-root-work requestToken=team-work-abc123] '.length,
      data: {
        text: '[team-root-work requestToken=team-work-abc123] ',
        display: '',
      },
    })
    expect(envelopeScenario.leadingText.slice(node?.end)).toBe('请分析这个仓库的结构')
  })

  it('hides a bare envelope with no body (nothing but transport would be drawn)', () => {
    expect(envelopeScenario.bareEnvelope).toEqual({
      id: 'text',
      start: 0,
      end: '[team-root-work requestToken=team-work-abc123]'.length,
      data: { text: '[team-root-work requestToken=team-work-abc123]', display: '' },
    })
  })

  it('only matches at the start of a line: the same text quoted in prose stays visible', () => {
    expect(envelopeScenario.midProse).toBeUndefined()
  })

  it('matches an envelope that starts a later line (the model may prepend prose)', () => {
    expect(envelopeScenario.secondLine).toMatchObject({
      id: 'text',
      start: 'introduction\n'.length,
      data: { display: '' },
    })
  })

  it('applies on a host without the UserText registry and registers no rule (rc.2 shape)', () => {
    expect(envelopeScenario.noRegistryApplied).toBe(true)
    expect(envelopeScenario.noRegistryRuleCount).toBe(0)
  })
})
