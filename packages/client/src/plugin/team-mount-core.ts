/**
 * P9-T9 (P9-S6) — the unique client mount of the dsh-agent-team Cordis
 * client plugin.
 *
 * This module is the pure-TypeScript core of the client plugin (D-T9-13):
 * every seam binding, slot registration, and store wiring lives here so the
 * package's executed tests can load the mount WITHOUT value-importing a
 * `.tsx` module (the plain-node runner executes only `.test.ts` files and
 * resolves no `.tsx`/`.css` — see test/client-plugin-mount.test.ts). The
 * four `.tsx` components are referenced here TYPE-ONLY (erased at runtime —
 * the executed module graph stays `.tsx`-free) and enter the runtime graph
 * exclusively through `plugin/client.ts` (the thin glue).
 *
 * Registrations (plan §P9-S6; frozen seam map
 * dev/agent-workflow/evidence/P9/host-seam-map.md pinned at cd5ef814):
 *   - `conversation.view`       -> the TeamView "团队" tab (id `team`, order 20);
 *   - `conversation.input.dock` -> the TeamDock (id `team`, order 15);
 *   - `settings.section`        -> the minimal Team settings/help page
 *     (id `team`, order 50; the SlotMap entry is mirrored below from the
 *     ui-settings shell contract — that package is not linked into this
 *     package);
 *   - `sidebar.footer.action`   -> the global New Team entry (id `team-new`,
 *     order 10; the always-discoverable, session-independent creation entry
 *     — frozen UI design §3.1 MUST / the R118 gap; the SlotMap entry is
 *     mirrored below from the ui-sidebar shell contract).
 * Explicit non-registrations: NO `conversation.chat.node` team marker and
 * NO synthetic trajectory — a native Chat/Trajectory/fork stays exactly
 * what native DSH renders; the Team surfaces are slot entries only.
 *
 * Native integration: opening a root/member session goes through the
 * public `ctx.sessions` seam (Seam 3, RENAMED `open`/`create`); the New
 * Team entry creates its native root through the same seam (Seam 3) and
 * its workspace comes from the public preset/row config; projection sync
 * is the frozen "generation invalidation + team.getProjection pull" only
 * (plan §6.3 — no live push, the CLIENT_LOCAL policy owns the retry);
 * runtime presets arrive through the public `ctx.remote.agentPresets`
 * seam (Seam 6). No private DSH import anywhere (CORE PATCH BUDGET = 0).
 *
 * D-T9-1: `dshHome` arrives through the plugin row config
 * (`apply(ctx, config?)`); absent or blank after trim -> the parameterless
 * `legacyInspect` face is OMITTED (the T8 degraded zero-state path).
 * D-T9-4: `openTeamTab` is a documented degraded no-op (Seam 4 ABSENT —
 * cross-entry view activation; the seam map forbids private store reach,
 * DOM hacks, or a new framework extension).
 *
 * Pure module: no React value imports, no node: builtins, no I/O. Erasable
 * TS only. @module @dsh-agent-team/client/plugin/team-mount-core
 */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import type { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
// Type-only: the conversation.view / conversation.input.dock slot
// declarations (declared by ui-conversation's session body) must be in the
// program for the register calls' slot-key inference.
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { SlotCore, SlotMap } from '@deepseek-ai/dsh-client-ui-slots'
import type { TeamSessionId } from '../../../contracts/src/index.js'
import type {
  ProjectionSyncAssessment,
  RemoteResponse,
} from '../../../remote/src/index.js'
import { projectionFromWire } from '../model/projection-adapter.js'
import { stopLeaderTurn, stopMember } from '../model/member-stop.js'
import type {
  MemberStopGoalSeam,
  MemberStopSessionSeam,
} from '../model/member-stop.js'
import { createTeamLedgerStore } from '../state/team-ledger-store.js'
import type {
  TeamLedgerState,
  TeamLedgerStore,
} from '../state/team-ledger-store.js'
import { createTeamProjectionStore } from '../state/team-projection-store.js'
import type {
  TeamProjectionState,
  TeamProjectionStore,
} from '../state/team-projection-store.js'
import { createTeamRefreshCoordinator } from '../state/team-refresh-coordinator.js'
import type { TeamRefreshCoordinator } from '../state/team-refresh-coordinator.js'
import { resolveTeamReadState } from '../state/team-read-state.js'
import type { TeamReadStateOutcome } from '../state/team-read-state.js'
import { resolveTeamProjection } from '../state/team-session-resolution.js'
import type { TeamProjectionMirror } from '../state/team-session-resolution.js'
import { resolveDockEntryAction } from '../model/team-dock-model.js'
import { createTeamRemoteClient } from '../transport/team-remote-client.js'
import type { TeamRemoteClient } from '../transport/team-remote-client.js'
import type { TeamRpcCarrier } from '../transport/host-seams.js'
import { en, zh, type TeamKey } from '../ui/locales.js'
import type { NewTeamEntry, NewTeamEntryInjected } from '../ui/NewTeamEntry.js'
import type { TeamDock, TeamDockInjected } from '../ui/TeamDock.js'
import type { TeamCreationHandoffFace } from '../ui/TeamCreationPanel.js'
import type { TeamGovernanceFace } from '../ui/TeamGovernance.js'
import type { TeamMembersCommandFace } from '../ui/TeamMembers.js'
import type { TeamSettingsSection } from '../ui/TeamSettingsSection.js'
import type { TeamView, TeamViewControlFace, TeamViewCreationFace, TeamViewInjected, TeamViewRootsFace } from '../ui/TeamView.js'

/**
 * Locale namespace + settings-slot declaration merges. The `team` namespace
 * (moved from the P1-T4 skeleton entry) and the `settings.section` entry
 * (mirrored from the ui-settings shell contract — upstream
 * `packages/client/ui-settings/src/client/contract/slots.ts` L54:
 * `{ kind: 'list'; scope: 'root'; owner: SettingsSectionOwnerProps }`,
 * where `SettingsSectionOwnerProps` (L123-126) is exactly the owner's
 * `close`; that package is not linked into this one, so the mirror is
 * local). The `sidebar.footer.action` entry (mirrored from the ui-sidebar
 * shell contract — upstream
 * `packages/client/ui-sidebar/src/client/contract/slots.ts` L46:
 * `{ kind: 'list'; scope: 'root'; owner: SidebarFooterActionOwnerProps }`,
 * where `SidebarFooterActionOwnerProps` (L83-86) is exactly `{ wide }`;
 * that package is not linked into this one either).
 */
declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Team UI copy: view tab, dock, members, tasks, timeline, ledger, settings. */
    team: TeamKey
  }
  interface SlotMap {
    /** One settings page per list entry (see the module-level note above). */
    'settings.section': { kind: 'list'; scope: 'root'; owner: TeamSettingsSectionOwner }
    /** The sidebar-foot action list (see the module-level note above). */
    'sidebar.footer.action': { kind: 'list'; scope: 'root'; owner: TeamNewTeamEntryOwner }
  }
}

/**
 * One slot-injection effect returned to the slot registry (mirrors the
 * ui-renderer `SlotInjectionEffect` — the ui-renderer package is not linked
 * into this package, so the mirror is local): a bare disposer or an
 * iterable of disposers.
 */
export type TeamPluginEffect = (() => void) | Iterable<() => void>

/**
 * The owner share of one settings section (mirrored from the ui-settings
 * shell contract `SettingsSectionOwnerProps` — the shell owns the open
 * state; the registrant only closes it).
 */
export interface TeamSettingsSectionOwner {
  /** Close the settings panel (the shell owns the open state). */
  close: () => void
}

/**
 * The owner share of the sidebar footer action list (mirrored from the
 * ui-sidebar shell contract `SidebarFooterActionOwnerProps` — the shell
 * owns the rail/wide state and passes it to every foot entry).
 */
export interface TeamNewTeamEntryOwner {
  /** Whether the sidebar renders wide content (false = 56px rail). */
  wide: boolean
}

/** The plugin row config (D-T9-1; the S8 composition row supplies the value). */
export interface TeamPluginClientConfig {
  /**
   * The DSH home directory the parameterless `legacyInspect` face binds.
   * Absent or blank after trim -> the face is omitted (the T8 degraded
   * zero-state path; the OS home dir is deliberately NOT a substitute —
   * `generation.host.home` is the OS homedir, not the DSH home).
   */
  readonly dshHome?: string | { readonly get: () => unknown }
}

/** The plugin row config alias (the Cordis `Config` export). */
export type Config = TeamPluginClientConfig

/**
 * The connection generation face (Seam 5, SAME): snapshot + subscribe only.
 * The snapshot exposes the `id` field; the host info is deliberately
 * unread (D-T9-1).
 */
export interface TeamConnectionGeneration {
  /** The current generation snapshot; `undefined` while the channel is down. */
  getSnapshot(): { readonly id: number } | undefined
  /** Subscribe to generation changes; returns the unsubscribe function. */
  subscribe(listener: () => void): () => void
}

/** The public connection seam face (Seam 5, SAME): unary RPC + generation. */
export interface TeamConnection {
  /** The unary RPC carrier (structurally `ClientConnectionRpc`; only `call` is consumed). */
  readonly rpc: TeamRpcCarrier
  /** The connection generation (the plan §6.3 invalidation source). */
  readonly generation: TeamConnectionGeneration
}

/**
 * The session-list snapshot (the Seam 3 read face, narrowed to the current
 * selection).
 */
/**
 * 0.1.7: one catalog row as the plugin reads it — the identity plus the
 * local ownership counts. The `mainView` count IS the main-view selection
 * (the 0.1.5 `list.current` pointer no longer exists; the first-party read
 * pattern is `ui-session` publishMain: the byId row with a positive
 * `retainedBy.mainView`).
 */
export interface TeamSessionSummary {
  readonly id: string
  readonly retainedBy: Readonly<Record<string, number | undefined>>
  /**
   * The session working directory as the host list reports it (the
   * upstream `SessionSummary.cwd`, present whenever the session header
   * carries one). Issue #832: the created-root workspace attach uses it
   * as the fallback workspace path when the create request named none.
   */
  readonly cwd?: string
}

/**
 * The 0.1.7 session-list snapshot, narrowed to the rows the plugin reads
 * (the upstream `SessionListState` carries more; the port keeps only the
 * read face — R121 prefill + open-mode reset).
 */
export interface TeamSessionListSnapshot {
  readonly byId: Readonly<Record<string, TeamSessionSummary>>
}

/** One session's local ownership counts (0.1.7 upstream `SessionRetainInfo`). */
export interface TeamSessionRetainInfo {
  readonly referenceCount: number
  readonly retainedBy: Readonly<Record<string, number | undefined>>
}

/**
 * The public sessions seam face (Seam 3, RENAMED `open`/`create`, plus the
 * `list` read face the global New Team entry prefills from — R121).
 * 0.1.7: `open` left this face with the multi-instance session model —
 * main-view selection moved to the public `UiWorkspace.openSession`
 * (see `TeamUiWorkspace`) — and the list read face narrowed to the
 * `byId` rows (the selection is now derived from `retainedBy.mainView`).
 */
export interface TeamSessions {
  /**
   * The session-list snapshot (the Seam 3 read face). Re-published on
   * every local retain/release (the upstream `publishRetention` folds the
   * row counts into the list snapshot).
   */
  readonly list: ObservableSnapshot<TeamSessionListSnapshot>
  /**
   * Create one native root session.
   * @param opts - optional workspace binding.
   * @returns the new session id.
   */
  create(opts?: { readonly workspaceId?: string }): Promise<string>
  /**
   * Observe one session's local ownership counts without retaining (the
   * 0.1.7 public `ISessions.retainInfo`). The open-mode reset watches the
   * current main-view session's counts (the first-party `ui-session`
   * watchMainRetention pattern).
   */
  retainInfo(sessionId: string): ObservableSnapshot<TeamSessionRetainInfo>
  /**
   * Re-pull the host-authoritative session list (the public `ISessions
   * .refresh`). The creation path needs it: a host-created root session
   * may not be in the client list store when the `team.create` /
   * `handoff.create` response lands (the list increment rides the stream
   * and may lag the RPC).
   */
  refresh(): Promise<void>
  /**
   * Borrow one already-retained Session binding without extending its
   * lifetime (the public `ISessions.binding`). Absent on a harness that has
   * not materialized the session yet; the dock jump-hint path then degrades
   * to the silent no-op it replaced (issue #832 / R145).
   */
  binding?(sessionId: string): { readonly ctx: TeamAgentScope } | undefined
  /**
   * Borrow one already-retained Agent-scoped Context (the public
   * `ISessions.scope`, no lifetime extension) — the `binding()` fallback.
   */
  scope?(sessionId: string): TeamAgentScope | undefined
}

/**
 * The slice of one Agent-scoped client Context the dock notice path needs
 * (structural mirror: the core keeps zero DSH context type imports).
 */
export interface TeamAgentScope {
  /** Resolve one service by its cordis identity. */
  get(id: string): unknown
}

/**
 * The host's per-session composer notice seam (upstream
 * `SessionInputResolver`, `contract/input.ts`): the DOCUMENTED channel for
 * business notifications that arrive outside the input machine's own effect
 * stream, routed to the addressed session's composer.
 */
export interface TeamConversationNotice {
  readonly input?: {
    for(scope: TeamAgentScope): { notify(level: 'info' | 'error', text: string): void }
  }
}

/**
 * The 0.1.7 public workspace-navigation seam (upstream `UiWorkspace`),
 * narrowed to the one action the plugin performs. Main-view session
 * selection left `ctx.sessions` in 0.1.7 (multi-instance model); this
 * service is the public replacement: select the session and show its
 * conversation as one UI navigation action. An unknown id throws
 * synchronously (the upstream `resolveTarget` contract), which the
 * creation-path robust open relies on.
 */
export interface TeamUiWorkspace {
  openSession(sessionId: string): void
}

/**
 * One client Workspace row as the mount reads it (the upstream
 * `WorkspaceView`, narrowed to the identity + membership cells; Issue
 * #832 reads `sessionIds` for the already-attached check and `path` for
 * the existing-row match).
 */
export interface TeamWorkspaceRow {
  readonly workspaceId: string
  readonly path: string
  /** The Session ids the host currently attributes to this Workspace. */
  readonly sessionIds: readonly string[]
}

/** One Workspace-list snapshot (the upstream `WorkspaceSnapshot` read face). */
export interface TeamWorkspaceListSnapshot {
  readonly items: readonly TeamWorkspaceRow[]
}

/**
 * The public Workspace client service face (`ctx.workspaces`, the SAME
 * service the UI-workspace renderer reads). Issue #832: the creation
 * flow uses it to register an existing directory as a Workspace when a
 * created root session belongs to none — `create` is idempotent upstream
 * (an already-registered path resolves to its existing row).
 */
export interface TeamWorkspaces {
  /** The identity-stable Workspace-list read face. */
  readonly list: {
    getSnapshot(): TeamWorkspaceListSnapshot
  }
  /**
   * Register an existing path as a Workspace.
   * @param input - the host create payload.
   * @returns the created or idempotently resolved Workspace row.
   */
  create(input: { readonly path: string }): Promise<TeamWorkspaceRow>
}

/**
 * One runtime AgentPreset row (Seam 6, CHANGED at 0.1.7: the upstream
 * roster row dropped the `trust` lane and the `authorable` roster flag;
 * `broken` is now the one-line activation diagnostic string. The 0.1.7
 * shape mirrors `AgentPresetRow` of
 * `@deepseek-ai/dsh-agent-preset-registry`).
 */
export interface TeamAgentPresetRow {
  /** The preset id (the wire value, verbatim). */
  readonly id: string
  /** The display name (absent for id-only rows). */
  readonly name?: string
  /** The description line (absent for id-only rows). */
  readonly description?: string
  /** True for the provider-flagged default row. */
  readonly isDefault: boolean
  /**
   * The activation diagnostic on rows that cannot compose. R168
   * (operator-measured): the row stays in the roster with this string so the
   * New Team dialog can render it disabled with the reason; filtering it here
   * made a broken shipped preset read as "the presets are missing".
   */
  readonly broken?: string
}

/**
 * The frozen public seam's `agentPresets/list` payload — the upstream
 * generated remote client answers `RemoteResult<AgentPresetRoster>` (the
 * gateway facade never unwraps): the roster rides in `value`, which carries
 * the row list plus the chooser policy the 0.1.5 `authorable` flag was
 * replaced by in 0.1.7 — `modeSelectionEnabled`, a field the host has since
 * RETIRED. The registry no longer declares it: its roster type is
 * `{ presets }` alone and `remoteExportList` answers exactly that (host
 * `packages/preset/agent-preset-registry/src/types.ts` `AgentPresetRoster`,
 * `src/index.ts` `remoteExportList`), and a profile patch that still carries
 * the key is neither read nor rewritten (host
 * `packages/preset/agent-preset-registry/tests/registry.spec.ts` — "ignores
 * a retired modeSelectionEnabled field in the user patch"). So the field is
 * OPTIONAL here and three-valued at the seam — `true`, `false`, ABSENT — and
 * ABSENT (every host from the preset registry onward) means the host imposed
 * no chooser policy; see `listAgentPresets` for what each state does. The
 * error side is the typed Remote failure (`code` + `message`, e.g.
 * `invocation-unavailable`).
 */
export type TeamAgentPresetsListResult =
  | {
      readonly ok: true
      readonly value: {
        readonly presets: readonly TeamAgentPresetRow[]
        /** The retired 0.1.7 chooser policy; absent = no policy declared. */
        readonly modeSelectionEnabled?: boolean
      }
    }
  | {
      readonly ok: false
      readonly error: { readonly code: string; readonly message: string }
    }

/** The public remote seam face (Seam 6, SAME): the agent-preset list only. */
export interface TeamRemote {
  /** The runtime agent preset rows. */
  readonly agentPresets: {
    /**
     * List the runtime agent preset rows.
     *
     * The upstream public contract answers the RemoteResult envelope (the
     * roster in `value`), not the row array — the seam-6 mapping that
     * follows unwraps it and carries each row's `broken` diagnostic through.
     */
    list(): Promise<TeamAgentPresetsListResult>
  }
  /**
   * PD-34: the public goal namespace (`ctx.remote.goals` — the SAME proxy
   * the goal bar injects; its endpoints are the `/api/goals/*` RPCs). The
   * Team view uses it to withdraw a Member's goal continuation durably.
   * Absent on a composition that does not serve the upstream goal package;
   * the stop control then stays display-only (never simulated locally).
   */
  readonly goals?: MemberStopGoalSeam | undefined
  /**
   * PD-34: the public session namespace (`ctx.remote.session`; the
   * `session/cancel` RPC). Absent → the stop control's turn abort is
   * reported as `unavailable` rather than faked.
   */
  readonly session?: MemberStopSessionSeam | undefined
}

/**
 * The public slots seam face: the typed `register` (preserved from the
 * linked ui-slots) plus the renderer's `inject` (mirrored — the ui-renderer
 * package is not linked into this one).
 */
export interface TeamSlots {
  /** Register one contribution into a declared slot; returns the disposer. */
  readonly register: SlotCore['register']
  /**
   * Register one contribution under a deferred declaration (waits on the
   * actual declaration, removes the contribution when it collapses, reruns
   * after redeclaration); returns the disposer.
   */
  readonly inject: (
    key: keyof SlotMap & string,
    callback: () => TeamPluginEffect,
  ) => () => void
}

/**
 * The `text` node of the host's UserText display seam (structural mirror;
 * issue #851). `data.display` is display-only: an empty string hides the
 * drawn range while the stored text, copy actions and the model input keep
 * the original characters.
 */
export interface TeamUserTextNode {
  readonly id: 'text'
  readonly start: number
  readonly end: number
  readonly data: { readonly text: string; readonly display?: string }
}

/**
 * One registered UserText rule (structural mirror of the host's forward
 * matcher contract). Only the parts the team envelope rule uses are named.
 */
export interface TeamUserTextRule {
  readonly id: string
  readonly order: number
  match(text: string, from: number): TeamUserTextNode | undefined
}

/** The UserText rule registry face (`register` returns its disposer). */
export interface TeamUserTextRegistry {
  register(rule: TeamUserTextRule): () => void
}

/**
 * The public UiConversation service face the mount reads. `userText` is the
 * ONLY field used — and it exists only on hosts that ship the UserText
 * display seam (0.2.2-rc.5+); on the pinned 0.2.0-rc.2 tree the service has
 * no registry, so the field stays optional and the mount skips registration
 * (the envelope then renders as before — a display downgrade, never a
 * failure).
 */
export interface TeamUiConversation {
  readonly userText?: TeamUserTextRegistry | undefined
}

/**
 * The minimal Cordis client plugin context the mount consumes (structural
 * mirror of the five public seams + the fiber effect; no DSH context type
 * import).
 */
export interface TeamPluginClientContext {
  /** The slot registry face (register + inject). */
  readonly slots: TeamSlots
  /** The locale runtime (register the dictionaries, bind one translator). */
  readonly locale: Pick<LocaleRuntime, 'register' | 'bind'>
  /**
   * The public UiConversation service (issue #851: the UserText display
   * seam that hides the `[team-root-work requestToken=…]` transport
   * envelope from the DRAWN user bubble). Optional in the mirror so a
   * composition without the seam still mounts.
   */
  readonly uiConversation?: TeamUiConversation | undefined
  /** The public sessions seam (Seam 3; 0.1.7: no `open` — see TeamUiWorkspace). */
  readonly sessions: TeamSessions
  /**
   * The public Workspace client service (Issue #832: the created-root
   * workspace attach registers the root's cwd through it). Absent on a
   * composition that does not serve the workspace-controller client —
   * the attach then records the typed `workspaces-unavailable` outcome
   * instead of failing the team creation.
   */
  readonly workspaces?: TeamWorkspaces | undefined
  /** The public workspace-navigation seam (0.1.7 `UiWorkspace`; the main-view open). */
  readonly uiWorkspace: TeamUiWorkspace
  /** The public connection seam (Seam 5). */
  readonly connection: TeamConnection
  /** The public remote seam (Seam 6). */
  readonly remote: TeamRemote
  /** Track a disposer in the owning fiber so stop/update removes it. */
  effect(execute: () => TeamPluginEffect, label?: string): void
}

/**
 * The four registered components (TYPE-ONLY at the core — D-T9-13: the
 * concrete `.tsx` components enter the runtime graph exclusively through
 * the glue's `apply` wrapper). The real component types keep the register
 * call sites checked against the slot's full `ComposedProps` at compile
 * time; the imports are type-only and erased, so the executed module graph
 * stays `.tsx`-free.
 */
export interface TeamMountComponents {
  /** The TeamView "团队" tab (the `conversation.view` entry). */
  readonly view: typeof TeamView
  /** The TeamDock (the `conversation.input.dock` entry). */
  readonly dock: typeof TeamDock
  /** The minimal Team settings/help page (the `settings.section` entry). */
  readonly settings: typeof TeamSettingsSection
  /** The global New Team entry (the `sidebar.footer.action` entry). */
  readonly newTeamEntry: typeof NewTeamEntry
}

/**
 * The injected services (only the seams the mount actually reads — Team-mode
 * registers NO conversation chat node, so the legacy marker event face is
 * never consumed; `uiConversation` is injected for its UserText DISPLAY
 * registry only, see issue #851 below).
 * `remote.agentPresets` is the dotted traced-namespace service itself: a
 * `ctx.remote.<ns>` read is authorized by the context proxy under that
 * dotted key, so the bare `remote` service alone does not open the
 * namespace. PD-34 adds `remote.goals` / `remote.session` for the SAME
 * reason: the per-Member Stop must ride the public `/api/goals/*` and
 * `/api/session/cancel` commands, never a client-side imitation.
 * Issue #832 adds `workspaces`: the created-root workspace attach reads the
 * public Workspace client service (the SAME one the UI-workspace renderer
 * injects) — no private store reach.
 * Issue #851 adds `uiConversation`: the created Root's initial work is
 * delivered as `[team-root-work requestToken=…] <body>` (the model-side
 * dedupe identity, frozen by the runtime contract). The bubble must not show
 * that transport envelope, so the mount registers ONE UserText display rule
 * through the public seam — a display transform, not a conversation chat
 * node. `userText` itself is host-version-dependent (absent on the pinned
 * 0.2.0-rc.2 tree), hence the optional read below.
 */
export const inject = ['slots', 'locale', 'uiConversation', 'sessions', 'workspaces', 'uiWorkspace', 'connection', 'remote', 'remote.agentPresets', 'remote.goals', 'remote.session'] as const

/** Stable Cordis plugin name of the dsh-agent-team client half. */
export const name = 'dsh-agent-team-client'

/**
 * Issue #851 — the transport envelope the runtime prepends to a Root's
 * initial work: `[team-root-work requestToken=…] <body>`
 * (`root-delivery.mjs`'s `rootWorkText`). It is the MODEL-SIDE dedupe
 * identity (the model must keep receiving it), not something the user
 * typed, so only the DRAWN text hides it.
 */
const ROOT_WORK_ENVELOPE = /^\[team-root-work requestToken=[^\]\s]+\]/

/** The registered UserText rule ID (stable across reloads; duplicates throw). */
export const TEAM_ENVELOPE_RULE_ID = 'team-root-work-envelope'

/**
 * Create the UserText rule that hides a LEADING `[team-root-work
 * requestToken=…]` envelope from the drawn user bubble (issue #851).
 *
 * It returns a `text` node with `data.display: ''` over the envelope plus
 * its single trailing space, so the bubble starts at the user's own words.
 * The node's `data.text` is the exact source substring (the host contract
 * keeps source coordinates intact), and the message text, copy actions and
 * the model input are untouched — only rendering changes.
 *
 * Only an envelope at the START of a line is matched: a `[team-root-work …]`
 * quoted inside ordinary prose stays visible.
 * @returns the rule (order 100: after the credential matcher, before the
 *   plain-text fallback).
 */
export function createTeamEnvelopeTextRule(): TeamUserTextRule {
  return {
    id: TEAM_ENVELOPE_RULE_ID,
    order: 100,
    match: (text, from) => {
      let start = text.indexOf('[team-root-work ', from)
      while (start !== -1) {
        const atLineStart = start === 0 || text[start - 1] === '\n'
        const match = atLineStart ? ROOT_WORK_ENVELOPE.exec(text.slice(start)) : null
        if (match !== null) {
          const covered = start + match[0].length + (text[start + match[0].length] === ' ' ? 1 : 0)
          return {
            id: 'text',
            start,
            end: covered,
            data: { text: text.slice(start, covered), display: '' },
          }
        }
        start = text.indexOf('[team-root-work ', start + 1)
      }
      return undefined
    },
  }
}

/**
 * D2 (Team D1-D6 repair v2, D6) — the settled outcome of the explicit
 * open-in-Team-mode entry (`openTeamMode`): the AWAITED two-phase
 * sequence (A3 Q1 live-first) — (a) the v3 `team.ensureRootLive`
 * guarantee MUST complete before (b) the native `uiWorkspace.openSession`
 * (0.1.5: `sessions.open`). On a
 * typed ensure failure the session is NOT opened (never a silent open,
 * never a silent adoption — the host's OUTSIDE_TEAM discipline) and the
 * typed error (code + message) is returned for the UI's explicit error
 * lane. NO remote field, NO push/event/polling: the per-root open-mode
 * fact is CLIENT-LOCAL (the mount's state map, reset on session switch).
 */
export type TeamOpenModeOutcome =
  | { readonly ok: true }
  | { readonly ok: false; readonly code: string; readonly message: string }

/**
 * Issue #832 — the settled outcome of "attach the created root session to
 * a Workspace" (the client-side completion of the team-creation flow the
 * host does NOT do when the create request named no workspace: the root
 * then belongs to no Workspace, so the host composer stays inert at
 * 「选择一个工作区开始」).
 *
 * Recorded per root session at the mount and exposed through
 * {@link TeamMountHandle.rootWorkspaceAttachOutcome} — a TYPED, inspectable
 * fact (never a console line): a failure here NEVER fails the team
 * creation (the create + open already succeeded; the root stays usable).
 */
export type TeamRootWorkspaceAttachOutcome =
  /** The root already belonged to a Workspace (no row added, no re-attach). */
  | {
      readonly ok: true
      readonly state: 'already-attached'
      readonly sessionId: string
      readonly workspaceId: string
      readonly path: string
    }
  /** The root was registered/attached into the named Workspace. */
  | {
      readonly ok: true
      readonly state: 'attached'
      readonly sessionId: string
      readonly workspaceId: string
      readonly path: string
    }
  /**
   * The attach could not even be attempted (no path to register, or the
   * composition serves no `workspaces` service): the root stayed
   * workspace-less, the team creation still succeeded.
   */
  | {
      readonly ok: false
      readonly state:
        | 'path-unresolved'
        | 'workspaces-unavailable'
        | 'create-unavailable'
        | 'plan-unavailable'
      readonly sessionId: string
      readonly code: string
      readonly message: string
      readonly path?: string
      readonly workspaceId?: string
    }
  /**
   * The Workspace registration or the attach command failed, typed — or the
   * host answered but the membership is not observable (`attach-unconfirmed`:
   * never reported as a success; round 176).
   */
  | {
      readonly ok: false
      readonly state: 'workspace-create-failed' | 'attach-failed' | 'attach-unconfirmed'
      readonly sessionId: string
      readonly code: string
      readonly message: string
      readonly path?: string
      readonly workspaceId?: string
    }

/**
 * The handle {@link applyTeamMount} returns: the mount's client-local,
 * inspectable records. Currently the per-root created-root workspace
 * attach outcome (Issue #832) — `undefined` when this mount never
 * attempted an attach for that root (a session it did not create, or the
 * attach is still in flight).
 */
export interface TeamMountHandle {
  /** The recorded attach outcome for one created root session. */
  rootWorkspaceAttachOutcome(rootSessionId: string): TeamRootWorkspaceAttachOutcome | undefined
}

/**
 * The 0.1.7 "current main-view session" read in FIRST-PARTY ORDER (the
 * upstream `ui-session` `publishMain`): the previously resolved id is
 * checked through its own `retainInfo` source FIRST — the local retain
 * counts are independent of catalog membership, so the source keeps
 * reporting a live `mainView` retain while the catalog row is temporarily
 * absent (a generation replacement / catalog refresh / reconnect window).
 * Only a current whose retain is actually released falls through to the
 * byId scan (which also finds a freshly retained id whose catalog row is
 * not in the snapshot yet). `null` when the selection is cleared (no
 * `mainView` reference anywhere — the New Session view state releases it).
 *
 * PR #29 review supplement (F3): the pre-fix read scanned ONLY `byId`, so
 * a catalog gap on the current row answered `null` and the open-mode reset
 * wrongly cleared the current Team's mode mark in that window.
 */
function resolveCurrentMainSessionId(
  previousId: string | undefined,
  sessions: TeamSessions,
): string | null {
  if (previousId !== undefined) {
    const info = sessions.retainInfo(previousId).getSnapshot()
    if ((info.retainedBy.mainView ?? 0) > 0) return previousId
  }
  for (const summary of Object.values(sessions.list.getSnapshot().byId)) {
    if ((summary.retainedBy.mainView ?? 0) > 0) return summary.id
  }
  return null
}

/**
 * Mount the Team client on the public seams (the full P9-S6 body).
 *
 * @param ctx - the Cordis client plugin context (the six public seams + effect).
 * @param opts - the plugin row config (the `dshHome` bind) and the three
 *   concrete components (the `.tsx` entries).
 * @returns the mount's client-local inspectable records (the Issue #832
 *   created-root workspace attach outcomes).
 */
export function applyTeamMount(
  ctx: TeamPluginClientContext,
  opts: {
    readonly config?: TeamPluginClientConfig
    readonly components: TeamMountComponents
  },
): TeamMountHandle {
  const { config, components } = opts

  // (1) The team locale dictionaries (the renderer rebinds on locale change).
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-agent-team: dictionaries')
  const t = ctx.locale.bind(NS)

  // (1b) Issue #851 — hide the initial-work TRANSPORT envelope from the drawn
  // user bubble. The stored message text and the model input keep it (the
  // host contract makes `display` display-only), and a host without the
  // UserText registry (pinned 0.2.0-rc.2) simply keeps the old rendering.
  ctx.effect(() => {
    const userText = ctx.uiConversation?.userText
    if (userText === undefined) return () => {}
    return userText.register(createTeamEnvelopeTextRule())
  }, 'dsh-agent-team: user-text envelope')

  // (2) The frozen Remote client on the one seam channel.
  const teamRemote: TeamRemoteClient = createTeamRemoteClient(ctx.connection.rpc)

  // (3) The per-team store registries + the teardown effect (disposers run
  // in reverse registration order; reset cancels pending backoff retries so
  // a stopped mount issues no stray carrier call).
  const projectionStores = new Map<string, TeamProjectionStore>()
  const ledgerStores = new Map<string, TeamLedgerStore>()
  const storeDisposers: Array<() => void> = []
  const ledgerOpened = new Set<string>()
  // Last applied projection generation per team (drives the ledger re-pull:
  // a generation advance means the durable ledger may hold new entries).
  const ledgerRefreshGeneration = new Map<string, number>()
  // D2 (Team D1-D6 repair v2, D6) — the per-root CLIENT-LOCAL open-mode
  // state: WHICH explicit entry this client last used to sit the current
  // session on the root — `'team'` when the openTeamMode two-phase
  // sequence completed, `'ordinary'` when the explicit ordinary entry
  // (D3, the pure native open) was used — for as long as the session
  // selection is still on that root (reset on every session switch away —
  // see the list effect below). The fact is deliberately NOT remote: the
  // host's `team.ensureRootLive` is the Team-mode guarantee, the mode mark
  // is the client's own knowledge of which entry was used (no remote
  // field, no push/event/polling).
  const openModeByRoot = new Map<string, 'team' | 'ordinary'>()
  ctx.effect(
    () => () => {
      for (const dispose of storeDisposers.splice(0).reverse()) dispose()
      for (const store of projectionStores.values()) store.reset()
      for (const store of ledgerStores.values()) store.reset()
      ledgerRefreshGeneration.clear()
      openModeByRoot.clear()
    },
    'dsh-agent-team: store teardown',
  )

  // (4) The published observables (the inject `hooks` compartment):
  // the team-keyed projection mirror, the per-team ledger states, and —
  // (repair 20260927, S1-C1) — the per-team FULL projection store states
  // (not just applied frames): the first-read loading, the no-frame
  // transport loss / typed error, and the no-frame foreign/inconsistent
  // verdicts must reach the view (the old frame-only mirror made the
  // states the view needs most — before the first frame — invisible).
  // Keyed by team session id; the view selects the current team through
  // `resolution?.team.teamSessionId ?? sessionId`.
  const mirrorStore = createSnapshotStore<TeamProjectionMirror>({})
  const ledgerStatesStore =
    createSnapshotStore<Readonly<Record<string, TeamLedgerState>>>({})
  const projectionStatesStore =
    createSnapshotStore<Readonly<Record<string, TeamProjectionState>>>({})
  // (PR #35 follow-up, frozen §1.2) the per-session READ-STATE store: the
  // latest `team.getReadState` outcome per session (the authoritative
  // ownership + the freshness pair). The refresh coordinator records
  // every probe result here (every round, before the optional pull);
  // the Team view subscribes through the hooks compartment
  // (`sessionReadStates` → `useSessionReadStates`) and takes its
  // zero-state / ownership conclusions from it — a probe that FAILED
  // (remote-error / malformed / transport-loss) never degrades to a
  // `none` conclusion here either (the closed outcome rides through
  // intact).
  const sessionReadStatesStore = createSnapshotStore<
    Readonly<Record<string, TeamReadStateOutcome>>
  >({})
  const recordSessionReadState = (
    sessionId: string,
    outcome: TeamReadStateOutcome,
  ): void => {
    const current = sessionReadStatesStore.getSnapshot()
    sessionReadStatesStore.set({ ...current, [sessionId]: outcome })
  }

  // (5) The lazy per-team ledger store (published onto the ledger-states
  // observable; the page pull rides the frozen Remote client).
  const ledgerStoreOf = (teamSessionId: string): TeamLedgerStore => {
    const existing = ledgerStores.get(teamSessionId)
    if (existing !== undefined) return existing
    const store = createTeamLedgerStore({
      getLedgerPage: (id, afterSequence, limit) =>
        teamRemote.getLedgerPage(id, afterSequence, limit),
    })
    const dispose = store.subscribe(() => {
      const snapshot = store.getState()
      const current = ledgerStatesStore.getSnapshot()
      // The ledger store publishes `entriesBySequence` by reference (the
      // T4 "published by reference" contract: the store stays the
      // mutation authority). The snapshot store's `set()` deep-freezes
      // state outside production, so the bridge republishes a Map copy:
      // the published state is freeze-safe and the live Map — the one
      // object the store mutates (page merge, team switch, reset) — is
      // never embedded, so `reset()` cannot die on a frozen collection.
      ledgerStatesStore.set({
        ...current,
        [teamSessionId]: {
          ...snapshot,
          entriesBySequence: new Map(snapshot.entriesBySequence),
        },
      })
    })
    storeDisposers.push(dispose)
    ledgerStores.set(teamSessionId, store)
    return store
  }

  // (6) The lazy per-team projection store (publishes the applied frame onto
  // the mirror; the first applied frame opens the team's ledger store —
  // `open` never rejects; a typed failure settles into `state.error`).
  const projectionStoreOf = (teamSessionId: string): TeamProjectionStore => {
    const existing = projectionStores.get(teamSessionId)
    if (existing !== undefined) return existing
    // (team-view-sync-complete, frozen decisions 3 + 4) the projection
    // pull is the freshness-pair pull: the host answers the same
    // endpoint with `durableGeneration` (=== the durable generation) +
    // `liveToken` inside data.projection; the store assesses against
    // the applied PAIR through the client's wrapper-bound semantic
    // bindings (pre-alpha3 PR-F §F.3: the wire version is bound at the
    // client wrapper — the store itself is contract-free). A live-only
    // apply (equal durable generation, changed token) does NOT advance
    // `appliedGeneration`, so the applied-generation advance below
    // stays the client's single ledger-refresh trigger.
    const store = createTeamProjectionStore(teamRemote.projectionBindings)
    const dispose = store.subscribe(() => {
      const state = store.getState()
      // (repair 20260927, S1-C1) KEY ORDER: publish the COMPLETE store
      // state FIRST — including the `frame === null` states (the
      // first-read loading, the no-frame transport loss / typed error,
      // the no-frame foreign/inconsistent verdict) — then handle the
      // frame/mirror/ledger. The old early `frame === null` return made
      // the very failures the view needs most (before the first frame)
      // invisible. The store's snapshot reference is stable between
      // changes, so a per-team identity check keeps the published map
      // identity-stable (client AGENTS reactive rule 5).
      const currentState = projectionStatesStore.getSnapshot()
      if (currentState[teamSessionId] !== state) {
        projectionStatesStore.set({ ...currentState, [teamSessionId]: state })
      }
      const frame = state.frame
      if (frame === null) return
      const dto = projectionFromWire(frame.projection)
      const current = mirrorStore.getSnapshot()
      // Status-only store changes keep the same frame reference: skip the
      // republish so the mirror snapshot stays identity-stable between
      // changes (client AGENTS reactive rule 5).
      if (current[teamSessionId as TeamSessionId] === dto) return
      // The ONE documented boundary cast in the mount (house style of
      // team-session-resolution: plain string wire ids, branded mirror keys).
      mirrorStore.set({ ...current, [teamSessionId as TeamSessionId]: dto })
      if (!ledgerOpened.has(teamSessionId)) {
        ledgerOpened.add(teamSessionId)
        void ledgerStoreOf(teamSessionId).open(teamSessionId)
      }
      // Ledger liveness (UI doc §27.2/§27.5: the Team Events section is the
      // Team-wide aggregate chronology and real-time new events append to
      // it): an applied frame advancing the generation means the durable
      // ledger may hold new entries (member.create, member.send, lifecycle,
      // policy…). Refresh re-reads at the tracker's current anchor (frozen
      // stable re-read; the dedupe merge keeps the loaded window
      // un-reordered; single-flight coalesces bursts). The first frame's
      // catch-up from the head already covers everything up to it, so no
      // refresh is issued there.
      const appliedGeneration = store.getState().appliedGeneration
      if (appliedGeneration !== null) {
        const lastGeneration = ledgerRefreshGeneration.get(teamSessionId)
        if (lastGeneration !== undefined && appliedGeneration > lastGeneration) {
          void ledgerStoreOf(teamSessionId).refresh()
        }
        ledgerRefreshGeneration.set(teamSessionId, appliedGeneration)
      }
    })
    storeDisposers.push(dispose)
    projectionStores.set(teamSessionId, store)
    return store
  }

  // (7) The cold read (plan §6.1; PR #35 follow-up — READ-STATE DRIVEN):
  // the cold read is now the coordinator's FORCED round for the SESSION
  // (probe → conditional pull): the `team.getReadState` probe answers
  // ownership for the session — a cold member's root is resolved through
  // the probe (the invariant-9 "the session id is itself the TeamSession
  // id to pull" guess is gone), and the full projection pull happens
  // only when the probe says the frame is missing or stale (an
  // ordinary session's cold read ends with the authoritative `none`
  // probe and makes NO projection request). The coordinator's
  // single-flight governs EVERY session lane (PR #35 third follow-up
  // P1: the first unattached trigger creates a TRANSIENT coordinator
  // entry — one scope per session, attached or not); the mount-level
  // D-T9-5 map below stays as the concurrent-cold-read dedupe for the
  // ensureProjection CALLERS (two ensureProjection calls for the same
  // session before the first round settles share one trigger).
  const inflightRounds = new Map<string, Promise<void>>()
  const ensureProjection = (sessionId: string): Promise<void> => {
    const existing = inflightRounds.get(sessionId)
    if (existing !== undefined) return existing
    const round = refreshCoordinator
      .trigger(sessionId, 'manual')
      .then(() => undefined)
    inflightRounds.set(sessionId, round)
    void round.finally(() => {
      if (inflightRounds.get(sessionId) === round) inflightRounds.delete(sessionId)
    })
    return round
  }

  // (8) The per-session ledger refresh (no-op when the session resolves to
  // no team or the team's ledger store was never opened).
  const refreshTeamLedgerFor =
    (sessionId: string): (() => Promise<void>) =>
    () => {
      const resolution = resolveTeamProjection(mirrorStore.getSnapshot(), sessionId)
      if (resolution === undefined) return Promise.resolve()
      const store = ledgerStores.get(resolution.team.teamSessionId)
      if (store === undefined) return Promise.resolve()
      return store.refresh()
    }

  // (9) Native session switch (0.1.7: the public `UiWorkspace.openSession`
  // — main-view selection left `ctx.sessions` with the multi-instance
  // session model; 0.1.5 called `ctx.sessions.open`).
  const openSession = (sessionId: string): void => {
    ctx.uiWorkspace.openSession(sessionId)
  }

  // (9.0) D2 (Team D1-D6 repair v2, D6) — the explicit open-in-Team-mode
  // entry (the dedicated "以 Team 模式打开 / 回到 Leader" entry): the
  // AWAITED two-phase sequence (A3 Q1 live-first): (a) the v3
  // `team.ensureRootLive` guarantee MUST settle BEFORE (b) the native
  // `uiWorkspace.openSession` (0.1.5: `ctx.sessions.open`) — on a typed
  // ensure failure the session is NOT opened (never a silent open, never
  // a silent adoption) and the typed error is returned for the UI's
  // explicit error lane (no error swallowing). On success the per-root
  // open-mode mark is set ('team'); the session switch itself drives the
  // badge re-render (the sessions.list effect below keeps the map honest
  // on every switch). NO remote field, NO push/event/polling.
  //
  // C1 (restart-0.1.7-rc.1 recovery, verdict gate-5 / Q2 finding): after
  // a SUCCESSFUL takeover the mount ALSO re-pulls the host-authoritative
  // session list (the D-3 robust-open seam: `ctx.sessions.refresh()`,
  // whose list increment may lag the RPC response). The Q2 browser
  // finding: a cold Team root ordinary-open → fence veto leaves the
  // SPA's session-state sticky (the list-driven main-selection /
  // session-binding derivation in the upstream ui-session publishMain
  // order holds a stale window — the upstream doc's own "catalog
  // refresh window" note); the successful Team-mode takeover does NOT
  // clear that state within the same page load, so the composer stays
  // locked ("会话不可用") until the user reloads. The refresh re-pulls
  // the fresh host list, the list re-publishes, the main-selection /
  // session-binding derivation re-runs with the current row present —
  // the veto's error/unavailable state reconciles WITHOUT a reload.
  // The takeover FAILURE path never reaches this step (no open, no
  // refresh — the typed error lane stays loud, nothing is swallowed).
  // No new global store, no private store reach: the public `sessions`
  // seam only (CORE PATCH BUDGET = 0).
  const openTeamMode = async (
    rootSessionId: string,
    liveness?: { readonly live: boolean },
  ): Promise<TeamOpenModeOutcome> => {
    // R152 (governed-row reachability) — the ensure GUARANTEE is needed only
    // when liveness is genuinely unknown. When the host's own roots read
    // already reports the root LIVE (`row.live === true`, ISSUE #826
    // accounting), the ensure step is skipped and the native open proceeds
    // directly. This is the documented discipline of the round-83 table
    // (`team.ensureRootLive` is `agent-execution`, refused on a governed
    // row: "the client only calls it when liveness is genuinely unknown"),
    // which the previous unconditional call contradicted: every governed
    // row answered `ADMISSION_REMOTE_UNAVAILABLE` and the GUI had no way
    // back into a live team. A root with `live !== true` keeps the
    // original sequence verbatim (typed failure, no open, no mark).
    if (liveness?.live !== true) {
      const result = await teamRemote.ensureRootLive(rootSessionId)
      if (result.ok === false) {
        // The ensure failed typed: never open, never mark, never refresh
        // (a stale mark from a prior attempt of the same root is cleared
        // too; the typed failure rides the UI's explicit error lane).
        openModeByRoot.delete(rootSessionId)
        return { ok: false, code: result.error.code, message: result.error.message }
      }
    }
    // (b) only AFTER the guarantee settled: the native switch.
    ctx.uiWorkspace.openSession(rootSessionId)
    openModeByRoot.set(rootSessionId, 'team')
    // (c) gate-5 (Q2 finding): the post-takeover session-state reconcile
    // (above) — the composer must be usable again WITHOUT a reload.
    await ctx.sessions.refresh()
    return { ok: true }
  }

  // (9.0c) D3 (Team D1-D6 repair v2, D6) — the EXPLICIT ordinary-mode
  // fallback entry ("以普通模式打开", v2 plan §1.1.3), REWIRE for the C1
  // restart-0.1.7-rc.1 recovery (guide §10.2 client): the AWAITED
  // two-phase sequence (the guide snippet, verbatim shape): (a) the v5
  // `team.prepareOrdinaryOpen` one-shot permit MUST settle BEFORE (b)
  // the native `openSession` — a typed permit failure throws (the UI's
  // async error lane) and the session is NOT opened and NOT marked;
  // (b) only after the permit settled, the EXISTING `openSession`
  // verbatim (0.1.7: the pure `uiWorkspace.openSession`) and the
  // 'ordinary' mode mark.
  //
  // SEMANTICS (C4 / A3 Q1 caveat 2): the entry promises "no Team ensure
  // is performed / activated as an ordinary Session Agent" — it is NOT a
  // tool-removal operation (a root whose agent is ALREADY live with the
  // Team setup is adopted as-is; the `team_*` tools remain registered —
  // the mode badge shows which entry was used, so the UI never claims a
  // removal). The prepare permit is a Team CONTROL-PLANE RPC (the fence's
  // one-shot activation-allow fact) — this entry therefore performs ZERO
  // Team ensure and ZERO Team Agent side effects, but it is NOT
  // "zero team.* remote calls" (the prepare permit itself is one). NO
  // `session/create`-with-preset (A3 Q1 caveat: that path is rejected on
  // a live Team root), NO ensure-live step, NO list refresh.
  //
  // Open first, mark after: the session switch (and the reset effect it
  // drives) settles before the mode fact is written, and a failed native
  // open (unknown id — the seam's own throw) leaves the prior mark
  // intact (a failed switch is no switch). A native-open failure also
  // leaves the armed permit to its TTL expiry — there is NO revoke RPC
  // (guide §10.2: the armed permit simply expires).
  const openOrdinaryMode = async (rootSessionId: string): Promise<void> => {
    // (a) the one-shot ordinary-activation permit (v5 control-plane RPC —
    // the ONLY team.* call of this entry; NO Team ensure, NO Team Agent
    // side effect).
    const permit = await teamRemote.prepareOrdinaryOpen(rootSessionId)
    if (permit.ok === false) {
      // Typed permit failure (foreign root / no fence armed / port
      // unavailable): never open, never mark (a stale mark from a prior
      // attempt of the same root is cleared too); the typed error rides
      // the UI's async error lane (no swallowing).
      openModeByRoot.delete(rootSessionId)
      throw new Error(`${permit.error.code}: ${permit.error.message}`)
    }
    // (b) only AFTER the permit settled: the native switch, then the
    // mode mark (a failed open throws — no mark, the permit lapses by
    // TTL).
    openSession(rootSessionId)
    openModeByRoot.set(rootSessionId, 'ordinary')
  }

  // (9.0b) D2 (D6) — the open-mode reset: when the main-view current
  // selection changes, every root whose mark is NOT the new current
  // loses it (the mode badge is a per-client-session fact — the root is
  // only "opened in Team mode" while this client sits on it).
  // 0.1.7: `list.current` is gone — the current session is resolved in the
  // first-party `ui-session` publishMain order: the last resolved id
  // through its own `retainInfo` source first (the retain counts are
  // independent of catalog membership — a generation replacement /
  // catalog refresh window may drop the current row from `byId` while its
  // `mainView` retain is still live, and the mark must survive it), then
  // the byId scan (the list snapshot re-publishes on every retain/release,
  // the upstream `publishRetention`). The resolve state (`watchedMainId`)
  // lives at the mount scope so the sidebar entry's `currentSessionId`
  // read (19.1) shares the exact same retention-backed answer.
  let watchedMainId: string | undefined
  ctx.effect(
    () => {
      let disposeWatch: (() => void) | undefined
      const reset = (): void => {
        const current = resolveCurrentMainSessionId(watchedMainId, ctx.sessions)
        for (const root of [...openModeByRoot.keys()]) {
          if (root !== current) openModeByRoot.delete(root)
        }
        // The churn guard (the upstream `watchMainRetention`): re-subscribe
        // only when the resolved id CHANGES — a notification that resolves
        // to the same id keeps the existing subscription (no meaningless
        // unsubscribe/resubscribe per list/retain event).
        if (current !== watchedMainId) {
          watchedMainId = current === null ? undefined : current
          disposeWatch?.()
          disposeWatch = undefined
          if (current !== null) {
            disposeWatch = ctx.sessions.retainInfo(current).subscribe(() => {
              if (watchedMainId === current) void reset()
            })
          }
        }
      }
      const disposeList = ctx.sessions.list.subscribe(() => {
        void reset()
      })
      reset()
      return () => {
        disposeList()
        disposeWatch?.()
        disposeWatch = undefined
        watchedMainId = undefined
      }
    },
    'dsh-agent-team: open-mode reset on session switch',
  )

  // (9.1) The creation-path session open (D-3): the host mints the root
  // session during `team.create` / `handoff.create`, and its list
  // increment may land AFTER the RPC response — a bare open of an unknown
  // id throws (0.1.7: the upstream `resolveTarget` contract, through
  // `UiWorkspace.openSession`). Try the plain open; on failure re-pull the
  // host-authoritative list once, then retry. A failure that survives the
  // retry rethrows (the panel's typed error lane keeps it loud).
  //
  // (9.2) Issue #832 — the created-root WORKSPACE COMPLETION. The host
  // attaches a root to a Workspace only when the create request named one
  // (`s6-remote.ts`: `if (requestedWorkspace !== undefined)`). With no
  // workspace selected the root belongs to NO Workspace, so the host
  // composer stays inert on it (「选择一个工作区开始」) and the fresh team
  // is a dead end. The completion runs AFTER a successful open, only for
  // roots THIS mount created through `teamCreate` (the recorded intent):
  // already-attached → no-op; otherwise register the path as a Workspace
  // (the selected path, else the durable `defaultWorkspace` the create
  // response carried, else the root session's host-reported cwd) and
  // attach the root through the DOCUMENTED COLD RETRY of the v2 create
  // (`team.create` with `workspace` on an already-bound root: the host
  // re-drives its own `Workspace.attachSession`).
  //
  // ROUND 176 — WHY NOT `session/create {workspaceId, sessionId}` (the
  // shipped .36 route): on 0.2.2-rc.5 that command reuses a session ONLY
  // when it is ALREADY a member of the named workspace
  // (`session-controller/src/commands.ts`, the `reusable` predicate), so
  // for a root that is in no workspace it mints a NEW session, attaches
  // THAT one, and answers `ok:true` with a different `sessionId` — a false
  // success (measured on r176-w2: holders=0, one junk session per call).
  // rc.5 serves no remote command that attaches an EXISTING session, so the
  // completion runs through a seam BOTH host versions serve. The outcome is
  // never reported from the envelope alone: `attached` requires the live
  // snapshot to show the membership (`attach-unconfirmed` otherwise), so
  // that false success cannot recur.
  //
  // Idempotent by construction: the membership check runs on the live
  // workspace snapshot every attempt, `workspaces.create` is idempotent by
  // path upstream, the host `attachSession` is idempotent, and a repeated
  // cold retry re-drives the same durable snapshot. A failure never fails
  // the creation: it is recorded typed (the handle) and the open resolves.
  const createdRootWorkspaceIntent = new Map<
    string,
    {
      readonly selectedPath?: string | undefined
      readonly blueprintId: string
      readonly blueprintRevision?: number | undefined
      defaultWorkspace?: string | undefined
    }
  >()
  const rootWorkspaceAttachOutcomes = new Map<string, TeamRootWorkspaceAttachOutcome>()
  const messageOf = (error: unknown): string =>
    error instanceof Error ? error.message : String(error)

  // The durable `defaultWorkspace` path of a `team.create` success value:
  // the path the host bound as the TeamSession's Workspace (a create that
  // named no `workspace` inherits the host default). Structural read on
  // purpose — the envelope is lossless JSON, and a host that does not carry
  // the field simply yields `undefined`.
  const durableDefaultWorkspaceOf = (response: RemoteResponse): string | undefined => {
    if (response.ok !== true) return undefined
    const data: unknown = response.value.data
    if (data === null || typeof data !== 'object') return undefined
    const durable = (data as { readonly durable?: unknown }).durable
    if (durable === null || typeof durable !== 'object') return undefined
    const teamSession = (durable as { readonly teamSession?: unknown }).teamSession
    if (teamSession === null || typeof teamSession !== 'object') return undefined
    const path = (teamSession as { readonly defaultWorkspace?: unknown }).defaultWorkspace
    return typeof path === 'string' && path.length > 0 ? path : undefined
  }

  /**
   * The attach is REPORTED from the live Workspace snapshot, never from the
   * command envelope: the write is durable before the RPC answers, but the
   * client feed may lag one increment, so up to ~1 s of reads is polled.
   * @param sessionId - the root whose membership to observe.
   * @returns the holding row, or `undefined` when no row lists the session.
   */
  const confirmRootMembership = async (
    sessionId: string,
  ): Promise<TeamWorkspaceRow | undefined> => {
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const row = ctx.workspaces?.list
        .getSnapshot()
        .items.find((candidate) => candidate.sessionIds.includes(sessionId))
      if (row !== undefined) return row
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100)
      })
    }
    return undefined
  }

  const attachCreatedRootToWorkspace = async (
    sessionId: string,
  ): Promise<TeamRootWorkspaceAttachOutcome> => {
    const workspaces = ctx.workspaces
    if (workspaces === undefined || workspaces.list === undefined) {
      return {
        ok: false,
        state: 'workspaces-unavailable',
        sessionId,
        code: 'ROOT_WORKSPACE_SERVICE_UNAVAILABLE',
        message: 'the composition serves no public workspaces client service',
      }
    }
    // Already a member of ANY workspace → nothing to register, nothing to
    // re-attach (the host may have attached it for a with-workspace create,
    // or a previous attempt of this same client already did).
    const snapshot = workspaces.list.getSnapshot()
    const member = snapshot.items.find((row) => row.sessionIds.includes(sessionId))
    if (member !== undefined) {
      return {
        ok: true,
        state: 'already-attached',
        sessionId,
        workspaceId: member.workspaceId,
        path: member.path,
      }
    }
    // The path to register, in the host's own order of authority: the
    // durable `defaultWorkspace` the create response carried (the CANONICAL
    // path the host actually bound — and the exact string its cold-retry
    // comparison restates), else the path the create request selected (the
    // host would have attached that one, so this is the self-heal lane),
    // else the root session's host-reported cwd (the cwd the host minted it
    // with). R178 (issue #832): the durable key comes FIRST because the
    // picker's spelling of a path is not authoritative — the host compares
    // canonically (`TEAM_CREATE_WORKSPACE_MISMATCH`), so a non-canonical
    // `selectedPath` would fail the retry and leave the root unattached.
    const intent = createdRootWorkspaceIntent.get(sessionId)
    const sessionCwd = ctx.sessions.list.getSnapshot().byId[sessionId]?.cwd
    const path = intent?.defaultWorkspace ?? intent?.selectedPath ?? sessionCwd
    if (path === undefined || path.length === 0) {
      return {
        ok: false,
        state: 'path-unresolved',
        sessionId,
        code: 'ROOT_WORKSPACE_PATH_UNRESOLVED',
        message: `no selected workspace path, no durable defaultWorkspace and no host-reported cwd for root "${sessionId}"`,
      }
    }
    // The cold retry must restate the SAME blueprint identity the create
    // bound (the host refuses a foreign snapshot, `TEAM_CREATE_BLUEPRINT_MISMATCH`).
    const blueprintId = intent?.blueprintId
    if (blueprintId === undefined || blueprintId.length === 0) {
      return {
        ok: false,
        state: 'plan-unavailable',
        sessionId,
        path,
        code: 'ROOT_WORKSPACE_PLAN_UNAVAILABLE',
        message: `no recorded create plan (blueprint identity) for root "${sessionId}"`,
      }
    }
    // A Workspace row for the same path may already exist (registered but
    // not yet holding this session): reuse it — never a second row.
    const existing = snapshot.items.find((row) => row.path === path)
    let workspaceId: string
    if (existing !== undefined) {
      workspaceId = existing.workspaceId
    } else {
      try {
        const created = await workspaces.create({ path })
        workspaceId = created.workspaceId
      } catch (error) {
        return {
          ok: false,
          state: 'workspace-create-failed',
          sessionId,
          path,
          code: 'ROOT_WORKSPACE_CREATE_FAILED',
          message: messageOf(error),
        }
      }
    }
    // THE ATTACH — the documented cold retry of the v2 create: an
    // already-bound root re-drives the host's own `Workspace.attachSession`
    // (idempotent upstream). Works on every supported host version; there
    // is no remote command that attaches an EXISTING session elsewhere
    // (round 176: `session/create` reuses only a session already in the
    // named workspace and otherwise mints a different one).
    let response: RemoteResponse
    try {
      response = await teamRemote.teamCreate({
        rootSessionId: sessionId,
        blueprintId,
        ...(intent?.blueprintRevision === undefined
          ? {}
          : { blueprintRevision: intent.blueprintRevision }),
        workspace: path,
      })
    } catch (error) {
      return {
        ok: false,
        state: 'attach-failed',
        sessionId,
        workspaceId,
        path,
        code: 'ROOT_WORKSPACE_ATTACH_FAILED',
        message: messageOf(error),
      }
    }
    if (response.ok !== true) {
      return {
        ok: false,
        state: 'attach-failed',
        sessionId,
        workspaceId,
        path,
        code: response.error.code,
        message: response.error.message,
      }
    }
    // TRUTHFUL CONFIRMATION — the host answered ok, but the outcome is
    // `attached` ONLY when the live snapshot shows the membership. This is
    // the belt for the round-176 false success (`ok:true` for a DIFFERENT
    // session id leaves `holders=0` and the user still sees 「未分组」).
    const holder = await confirmRootMembership(sessionId)
    if (holder === undefined) {
      return {
        ok: false,
        state: 'attach-unconfirmed',
        sessionId,
        workspaceId,
        path,
        code: 'ROOT_WORKSPACE_ATTACH_UNCONFIRMED',
        message: `the host accepted the workspace attach for root "${sessionId}" but no Workspace row lists it`,
      }
    }
    return {
      ok: true,
      state: 'attached',
      sessionId,
      workspaceId: holder.workspaceId,
      path: holder.path,
    }
  }

  const openCreatedSession = async (sessionId: string): Promise<void> => {
    // Issue #832: only roots created by THIS mount's `team.create` are
    // eligible; the intent is consumed by the attempt (a replayed
    // create/open re-records it, so the membership check decides again).
    //
    // R178 (issue #832, round 178): the completion runs BEFORE the main view
    // is opened, not after it. The host composer's `inert` predicate
    // (`ConversationContent`: `hero && chipTitle === undefined`) is fed by
    // the CLIENT Workspace mirror's `sessionIds` membership; a blank root
    // paints in hero posture, so opening first showed 「选择一个工作区开始」
    // with a dead composer until (or unless) a workspace follow frame
    // arrived. `attachCreatedRootToWorkspace` waits for that mirror to list
    // the root (`confirmRootMembership`), so completing first means the
    // first paint already has a Workspace row and the composer is live.
    if (createdRootWorkspaceIntent.has(sessionId)) {
      // The completion's last-resort path is the root's host-reported cwd, read
      // from this list. The host-created root may not be in it yet (the open's
      // own refresh used to cover that) — pull once, never fatally.
      if (ctx.sessions.list.getSnapshot().byId[sessionId] === undefined) {
        try {
          await ctx.sessions.refresh()
        } catch {
          // degrade: the completion reports `path-unresolved` instead
        }
      }
      try {
        rootWorkspaceAttachOutcomes.set(sessionId, await attachCreatedRootToWorkspace(sessionId))
      } catch (error) {
        rootWorkspaceAttachOutcomes.set(sessionId, {
          ok: false,
          state: 'attach-failed',
          sessionId,
          code: 'ROOT_WORKSPACE_ATTACH_FAILED',
          message: messageOf(error),
        })
      } finally {
        createdRootWorkspaceIntent.delete(sessionId)
      }
    }
    try {
      ctx.uiWorkspace.openSession(sessionId)
    } catch {
      await ctx.sessions.refresh()
      ctx.uiWorkspace.openSession(sessionId)
    }
  }

  // (10) D-T9-4 degraded no-op — RE-VERIFIED and now self-explaining (R145,
  // issue #832). Seam 4 (cross-entry view activation) is ABSENT in the served
  // web app, and the seam map forbids private store reach, DOM hacks (the
  // legacy tab click), or a new framework extension. This round pinned the
  // absence to exact lines of the pinned 0.2.0-rc.2 source: the visible tab is
  // the per-session Conversation store cell `useStore(s => s.view)`
  // (`skeleton/ConversationSession.tsx` L63-64), written ONLY by the
  // header/view entries' injected `selectView` / `openView`
  // (`contract/slots.ts` L320-345; `apply.ts` L413-416) — while
  // `ctx.get('uiConversation')` offers just `binding(s).activate(target)`,
  // which fills the monotonic DATA-target set and never writes that cell
  // (`conversation/assembly.ts` L237-262; `apply.ts` L193-199), and the dock's
  // `conversation.input.dock` owner props are `InputZone` (session + input)
  // with no view-selection callback. The seam we need is a service-level
  // `selectView` (or the store handle on `InputZone`); a core patch is out of
  // budget (CORE PATCH BUDGET = 0) and localStorage/DOM reach is forbidden.
  //
  // So the click stays a no-op that no longer leaves the user guessing: it
  // surfaces the actionable hint through the host's DOCUMENTED business-
  // notification seam (`conversation.input.for(actx).notify`, upstream
  // `contract/input.ts` L~190: "business notifications render through here"),
  // routed to the clicked session's composer.
  const hintTeamTab = (sessionId: string): void => {
    try {
      const actx = ctx.sessions.binding?.(sessionId)?.ctx ?? ctx.sessions.scope?.(sessionId)
      if (actx === undefined) return
      const conversation = actx.get('conversation') as TeamConversationNotice | undefined
      conversation?.input?.for(actx).notify('info', t('dock.jumpHint'))
    } catch {
      // Best-effort by contract: a scope torn down mid-click (or a host
      // without the notice seam) must not turn a dock click into an error.
    }
  }

  // R160/R161 (issue #832) — the click is no longer ALWAYS the hint, and the
  // hint is no longer a lie. Live measurement of the reported dead end on the
  // installed `.29` bytes showed what the hero actually is: the browser
  // restores the Team root session, and that session is still BLANK, so the
  // host hides the whole header chrome (`conversation.session.header` gets
  // `hideChrome: true` while `session.blank`, so no 对话/轨迹/团队 tabs exist
  // yet — upstream `skeleton/ConversationHeader.tsx` L24 +
  // `ConversationSession.tsx` L66). The team page was therefore unreachable
  // for a real reason, not for lack of a session to open: the tab strip only
  // appears with the first message. R161 fixed the COPY for that state (the
  // old notice pointed at a tab strip that is not on screen); the structural
  // half stays the documented `CORE_SEAM_BLOCKER` (no service-level
  // `selectView`, and blank chrome is a host rule).
  //
  // When the dock's session resolves to a team and is NOT the page's current
  // main-view session, a plain native open IS available (the same robust open
  // the creation path uses — no `ensureRootLive`, so a governed row never
  // meets the `agent-execution` refusal). Only when the user already sits on
  // that session does the view-tab notice apply. A failed open degrades to the
  // notice: the click is a navigation convenience, never an error surface.
  const openTeamTab = (sessionId: string): void => {
    const resolution = resolveTeamProjection(mirrorStore.getSnapshot(), sessionId)
    const currentSessionId = resolveCurrentMainSessionId(watchedMainId, ctx.sessions)
    const action = resolveDockEntryAction({
      sessionId,
      currentSessionId,
      teamResolved: resolution !== undefined,
    })
    if (action === 'hint') {
      hintTeamTab(sessionId)
      return
    }
    void openCreatedSession(sessionId).catch(() => { hintTeamTab(sessionId) })
  }

  // ISSUE #834 (round 147) — the durable creation-progress notice. The
  // panel's terminal success is otherwise only visible while the
  // modal/overlay is open; here the same DOCUMENTED business-notification
  // seam used by the dock hint (`conversation.input.for(actx).notify`) puts
  // a line into the NEW root session's own conversation, which outlives the
  // panel. The just-created root may not be in the client list store yet
  // (the list increment rides the stream and lags the RPC), so a missing
  // scope gets ONE host-list re-pull + retry — the same robust-open
  // rationale as (9). Best-effort by contract: a torn-down scope or a host
  // without the notice seam must not turn a successful creation into an
  // error.
  const announceCreatedTeam = (sessionId: string): void => {
    const notify = (): boolean => {
      try {
        const actx = ctx.sessions.binding?.(sessionId)?.ctx ?? ctx.sessions.scope?.(sessionId)
        if (actx === undefined) return false
        const conversation = actx.get('conversation') as TeamConversationNotice | undefined
        conversation?.input?.for(actx).notify('info', t('intent.createdNotice'))
        return true
      } catch {
        return true
      }
    }
    if (notify()) return
    void ctx.sessions.refresh().then(() => {
      notify()
    }).catch(() => {
      // A failed re-pull leaves the notice unsent; creation itself already
      // succeeded and must not be reported as failed.
    })
  }

  // (11b) team-view-sync-complete (frozen decisions 2 + 5; PR #35
  // follow-up — the READ-STATE-DRIVEN round, frozen §1.2): the
  // mount-level per-SESSION REFRESH COORDINATOR — the client-owned
  // polling engine (NO server push): one 3s tick per ATTACHED
  // (Team-view-visible) SESSION while the host tab is visible; hidden →
  // paused. A round = the LIGHTWEIGHT v6 `team.getReadState` probe for
  // the session (the authoritative ownership + the freshness PAIR) → a
  // full `team.getProjection` pull ONLY when the probe says the applied
  // identity actually changed (a no-team / unchanged-pair round makes
  // NO projection request — the frozen target cadence). The coordinator
  // UNIFIES the refresh trigger sources (manual view refresh,
  // post-mutation-success refresh, visibility-resume, CONNECTION-
  // RESTORED) with the tick: per-session single-flight + dirty
  // coalescing, forced rounds always run, and a failed read is a
  // resolved outcome — the coordinator NEVER re-fires the mutation that
  // preceded a refresh (mutations are one-shot UI RPCs). The pull it
  // gates is the SAME generation-safe store pull the cold read uses;
  // the store's channel-episode pulls (backoff retry) are the separate
  // frozen lane — both lanes land on the same F1-ordered,
  // generation-assessed pull. The probe outcomes are recorded into the
  // per-session read-state store (the authoritative ownership surface
  // the Team view subscribes through the hooks compartment).
  const refreshCoordinator: TeamRefreshCoordinator = createTeamRefreshCoordinator({
    readState: (sessionId) => resolveTeamReadState(teamRemote, sessionId),
    pullProjection: (teamSessionId) =>
      projectionStoreOf(teamSessionId).pull(teamSessionId),
    getAppliedIdentity: (teamSessionId) => {
      const store = projectionStores.get(teamSessionId)
      if (store === undefined) return null
      const state = store.getState()
      // A missing applied PAIR cell (the pre-first-frame state, or a
      // v6 frame whose token cell was never filled) is "no applied
      // identity": the round re-pulls.
      if (
        state.frame === null ||
        state.appliedGeneration === null ||
        state.appliedLiveToken === null
      ) {
        return null
      }
      return {
        teamSessionId,
        durableGeneration: state.appliedGeneration,
        liveToken: state.appliedLiveToken,
      }
    },
    onReadState: (sessionId, outcome) => recordSessionReadState(sessionId, outcome),
    tickMs: 3000,
  })

  // (11) The post-success projection pull (the final-state authority).
  // D4-A1 (Team D1-D6 repair v2): every EXISTING Team UI mutation callback
  // goes through this pull after success — the S5-B member commands, the
  // S5-C governance commands, and the two creation flows (the standard
  // two-stage `team.create` v2 flow and `handoff.create`), which target
  // the NEW team's id (invariant 9: the minted Root id IS the team id).
  // Agent/tool-originated mutations are OUT of this pull's coverage (they
  // bypass every React callback) — that is the D4-A2 design item.
  // (repair 20260927, S1-C2) the return type is TIGHTENED from
  // `Promise<unknown>` to the frozen assessment: a resolved Promise is
  // NOT a success — `rpc-error` / `transport-loss` / `foreign` /
  // `inconsistent` all settle as RESOLVED assessments, and the caller
  // must inspect the result (no success-toast over a failed round trip).
  // (team-view-sync-complete) this pull now RIDES THE REFRESH COORDINATOR
  // (frozen decision 5): every mutation-success refresh is a `'mutation'`
  // forced trigger — single-flighted per team, coalesced behind an
  // in-flight tick/refresh, never re-fired on a failed read. The zero-
  // state creation panel's post-success pull of the NEW team's id lands
  // on the coordinator's COLD path (PR #35 third follow-up P1: the
  // first unattached trigger creates a transient session entry — a real
  // scope, dropped after the round settles since the new team's view is
  // not mounted yet; a later view attach reuses it if it still exists).
  // (PR #35 follow-up) the trigger now runs the READ-STATE ROUND (probe
  // → conditional pull) and returns a round result; the mutation face
  // still speaks the frozen assessment, so the no-pull outcomes are
  // mapped: a round that pulled settles with that assessment (unchanged
  // above); a failed-closed probe maps to the corresponding assessment
  // (`remote-error` → the typed `rpc-error` pass-through; the other
  // failures → `transport-loss`); a no-pull round over a healthy probe
  // (no-team or unchanged pair — e.g. the mutation raced a tick that
  // already applied the new generation) settles as `duplicate` (a
  // resolved no-op — still NOT a success: the caller inspects the
  // result, the read-state store carries the probe's typed outcome).
  const pullProjection = (teamSessionId: string): Promise<ProjectionSyncAssessment> =>
    refreshCoordinator.trigger(teamSessionId, 'mutation').then((round) => {
      if (round.projectionAssessment !== null) return round.projectionAssessment
      if (round.readState.status === 'remote-error') {
        return {
          status: 'rpc-error',
          code: round.readState.code,
          receivedGeneration: null,
        }
      }
      if (round.readState.status === 'ok') {
        return { status: 'duplicate', receivedGeneration: null }
      }
      return { status: 'transport-loss', receivedGeneration: null }
    })

  // (12) The S5-A New Team creation face (frozen Remote wrappers + the
  // native seam members; the seam-6 preset mapping carries the `broken`
  // rows through with their host diagnostic — R168, operator-measured: the
  // shipped `team-standard`/`team-cordis` presets were broken on a supported
  // host and the dialog showed neither them nor the reason. 0.1.7: no
  // `trust` field to drop, that lane was removed from the upstream row).
  const creation: TeamViewCreationFace = {
    listCatalog: () => teamRemote.catalogList(),
    getCatalog: (params) => teamRemote.catalogGet(params),
    probeCompatibility: (params) => teamRemote.intentProbe(params),
    // TCM M4 (plan §15.3/§15.6): the new creation flow uses ONLY the two
    // v2 wrappers (contract version 2): the workspace-aware CREATE-ONLY
    // `team.create` and the v2-only `team.admitInitialWork`. Every
    // non-create wrapper on `teamRemote` stays on the frozen v1 default.
    teamCreate: async (params) => {
      // Issue #832: record the create intent BEFORE the RPC — the open that
      // follows it is the only place the created root can be completed into
      // a Workspace. The selected workspace PATH (when the request names
      // one) is the preferred registration path; the blueprint identity is
      // what the completion's cold retry must restate.
      createdRootWorkspaceIntent.set(params.rootSessionId, {
        ...(params.workspace === undefined ? {} : { selectedPath: params.workspace }),
        blueprintId: params.blueprintId,
        ...(params.blueprintRevision === undefined
          ? {}
          : { blueprintRevision: params.blueprintRevision }),
      })
      const response = await teamRemote.teamCreate(params)
      // The durable defaultWorkspace the host bound (the request may have
      // named none) — the completion's preferred registration path.
      const defaultWorkspace = durableDefaultWorkspaceOf(response)
      const intent = createdRootWorkspaceIntent.get(params.rootSessionId)
      if (intent !== undefined && defaultWorkspace !== undefined) {
        createdRootWorkspaceIntent.set(params.rootSessionId, { ...intent, defaultWorkspace })
      }
      return response
    },
    teamAdmitInitialWork: (params) => teamRemote.teamAdmitInitialWork(params),
    openCreatedSession,
    announceCreatedTeam,
    listAgentPresets: async () => {
      // The frozen public seam answers the RemoteResult envelope (the roster
      // rides in `value` — the gateway facade never unwraps), so unwrap
      // before the seam-6 row mapping. A refused envelope rejects: the
      // panel's catch degrades to the empty-roster state, the same failure
      // treatment the upstream `ui-agent-preset` consumer applies.
      //
      // 0.1.7 `modeSelectionEnabled` roster policy (PR #29 review
      // supplement, F2): the roster row the 0.1.5 `authorable` flag was
      // replaced by — "whether visible mode selection is enabled for
      // unnamed new sessions". `false` must NOT keep presenting the full
      // chooser roster (the pre-fix behavior): expose ONLY the
      // provider-flagged default row (default-only — the UI then offers no
      // mode switch and the default is auto-selected). Deliberately NOT an
      // empty roster: "chooser disabled" and "host has no presets" are
      // different states (an empty roster reads as the latter). And when
      // the chooser is disabled but no usable default exists, fail
      // VISIBLE — never fall back to another usable preset (that would be
      // the plugin deciding the host's policy).
      //
      // The policy keys on an EXPLICIT `false` and on nothing else. The
      // field is retired on the host — see `TeamAgentPresetsListResult`: the
      // preset registry no longer declares it (`remoteExportList` answers
      // `{ presets }`) and leaves a stale patch entry unread, so an ABSENT
      // key is what every current host actually answers, and absence carries
      // no statement about mode selection. The previous
      // `modeSelectionEnabled ? … : …` read folded absence into `false`, so
      // every real host was rendered as "chooser closed" and the runtime
      // preset control showed the one default row — the state an operator
      // reads as "the plugin cannot see the presets". Absence therefore
      // behaves exactly like `true`: the full roster.
      //
      // R168 (operator-measured): broken rows are NOT filtered here. The
      // panel renders them as disabled options and names their reason; the
      // seam only carries the host's own `broken` string through. The
      // chooser-closed policy still trims to the provider-flagged default
      // row, and a broken DEFAULT row is kept for the same reason (the
      // panel must be able to say why it is unusable rather than showing an
      // empty roster); fail-visible now means "no default row at all".
      const result = await ctx.remote.agentPresets.list()
      if (result.ok === false) {
        throw new Error(`agentPresets/list: ${result.error.code} ${result.error.message}`)
      }
      const { presets, modeSelectionEnabled } = result.value
      const chooserClosed = modeSelectionEnabled === false
      const visible = chooserClosed
        ? presets.filter((row) => row.isDefault === true)
        : presets
      if (chooserClosed && visible.length === 0) {
        throw new Error(
          'agentPresets/list: mode selection is disabled (modeSelectionEnabled=false) ' +
            'but the host roster declares no default preset',
        )
      }
      return visible.map((row) => ({
        id: row.id,
        name: row.name,
        description: row.description,
        isDefault: row.isDefault,
        broken: row.broken,
      }))
    },
  }

  // (13) The S5-B member command face (frozen Remote wrappers verbatim).
  const memberCommands: TeamMembersCommandFace = {
    memberCreate: (params) => teamRemote.memberCreate(params),
    memberSend: (params) => teamRemote.memberSend(params),
    memberFollowup: (params) => teamRemote.memberFollowup(params),
    memberArchive: (params) => teamRemote.memberArchive(params),
    memberRestore: (params) => teamRemote.memberRestore(params),
    memberDispose: (params) => teamRemote.memberDispose(params),
    // PD-34: the per-Member Stop rides the public `goals`/`session`
    // namespaces (the goal bar's own RPCs). The sequence — durable CAS
    // `pause`, then `session/cancel`, then a durable re-read — lives in
    // `model/member-stop.ts`, so the click and the evidence share it. The
    // Leader entry is DELIBERATELY cancel-only: Preview does not propagate
    // a Leader stop to the Members it already delegated to.
    memberStop: (params) => stopMember({ goals: ctx.remote.goals, session: ctx.remote.session }, params.sessionId),
    leaderStopTurn: (rootSessionId) => stopLeaderTurn({ goals: ctx.remote.goals, session: ctx.remote.session }, rootSessionId),
    pullProjection,
  }

  // (14) The S5-C governance face (frozen Remote wrappers verbatim; the
  // compat-ack wire gap stays UI-disabled on the T8 surface).
  const governance: TeamGovernanceFace = {
    compatibilityGet: (params) => teamRemote.compatibilityGet(params),
    compatibilityAck: (params) => teamRemote.compatibilityAck(params),
    compatibilityReprobe: (params) => teamRemote.compatibilityReprobe(params),
    policyStateGet: (params) => teamRemote.policyStateGet(params),
    policyStateSet: (params) => teamRemote.policyStateSet(params),
    overrideGet: (params) => teamRemote.overrideGet(params),
    overrideSet: (params) => teamRemote.overrideSet(params),
    overrideReset: (params) => teamRemote.overrideReset(params),
    pullProjection,
    // A4-PR6 §6.D — the v8 intervention slice, the frozen Remote wrappers
    // verbatim (no adapter, no extra fields — the closed bodies stay
    // closed on their way to the UI; ADR A1-2).
    interventionList: (params) => teamRemote.interventionList(params),
    interventionAct: (params) => teamRemote.interventionAct(params),
    permissionAdministrationGet: (params) => teamRemote.permissionAdministrationGet(params),
  }

  // (15) The S5-D handoff face (frozen Remote wrappers verbatim).
  const handoff: TeamCreationHandoffFace = {
    prepare: (params) => teamRemote.handoffPrepare(params),
    create: (params) => teamRemote.handoffCreate(params),
  }

  // (15b) D1 (Team D1-D6 repair v2, remote contract v3) — the persisted
  // root-identity face (frozen Remote wrappers verbatim): the zero-state
  // Team UI reads the durable roots through `listRoots` and opens a
  // persisted root in Team mode through `ensureRootLive` (INERT until D2 —
  // the host handler is wired by D2; until then the call resolves to the
  // typed TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED failure, never a
  // silent success). Always present (no config gate — the transport is a
  // hard seam).
  const roots: TeamViewRootsFace = {
    listRoots: () => teamRemote.listRoots(),
    ensureRootLive: (teamSessionId) => teamRemote.ensureRootLive(teamSessionId),
  }

  // (15c) F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the
  // human control-resolution face (frozen Remote wrapper verbatim): the
  // v4-only `team.resolveControl` command stamps contract version 4; the
  // host derives the human principal from the trusted authenticated
  // UI/session ownership (the T12-B4 connection-gate authority basis —
  // the closed v4 wire carries no caller/role fields, adjudication U3).
  // Always present (no config gate — the transport is a hard seam; the
  // production host always builds the A25 control service).
  const control: TeamViewControlFace = {
    resolveControl: (params) => teamRemote.resolveControl(params),
    // A4-PR7 W1 (contract v9) — the corrupt-leg visibility read (frozen
    // Remote wrapper verbatim; a pure READ — RULING 5-B warning-first).
    listCorruptControlLegs: (params) => teamRemote.listCorruptControlLegs(params),
  }

  // (16) D-T9-1: the parameterless legacyInspect face binds the `dshHome`
  // closure here; absent/blank config -> the face is omitted (the T8
  // degraded zero-state path).
  // rc.1 provides synced configuration references. Older profiles supply plain strings.
  const home = config?.dshHome
  const value = typeof home === 'object' && typeof home?.get === 'function' ? home.get() : home
  const dshHome = typeof value === 'string' ? value.trim() : ''
  const legacyInspect =
    dshHome === ''
      ? undefined
      : (): Promise<RemoteResponse> => teamRemote.legacyInspect({ dshHome })

  // (17) The connection-generation rebaseline (plan §6.3: the frozen
  // guarantee is generation invalidation + the team.getProjection pull
  // only — no live push). `undefined` -> markConnectionLost on every bound
  // PROJECTION store (schedules the CLIENT_LOCAL backoff retry); defined ->
  // (PR #35 follow-up, P1-5) noteConnectionRestored on every bound PROJECTION
  // store (the loss episode is CLEARED — pending retry cancelled, attempt
  // counter reset, the `reconnecting` status closed — but NO store-owned
  // pull) plus the refresh coordinator's CONNECTION-RESTORED forced round
  // for every ATTACHED session (the channel notice enters the coordinator
  // lane — the read-state-driven invalidation pull). Both are no-ops on an
  // unbound store, so no initial-snapshot read is taken (the maps are empty
  // at apply time; stores self-bind on their first pull). Ledger stores are
  // deliberately NOT rebaselined: the frozen guarantee covers the projection
  // pull only — a ledger page failure surfaces in `state.error` and is
  // re-requested through `refreshTeamLedger`.
  ctx.effect(
    () => {
      const unsubscribe = ctx.connection.generation.subscribe(() => {
        const snapshot = ctx.connection.generation.getSnapshot()
        if (snapshot === undefined) {
          // A channel loss: the store's own backoff lane owns the retry.
          for (const store of projectionStores.values()) {
            store.markConnectionLost()
          }
        } else {
          // A channel restoration (P1-5): the store clears the loss
          // episode ONLY — the invalidation pull is the coordinator's
          // connection-restored round (the read-state-driven lane).
          for (const store of projectionStores.values()) {
            store.noteConnectionRestored()
          }
          for (const sessionId of refreshCoordinator.attached()) {
            void refreshCoordinator.trigger(sessionId, 'connection-restored')
          }
        }
      })
      return unsubscribe
    },
    'dsh-agent-team: generation rebaseline',
  )

  // (17b) team-view-sync-complete (frozen decision 2): the host-tab
  // VISIBILITY gate of the refresh coordinator — hidden → the 3s ticks
  // pause (no round trips); visible → resume + the immediate trigger for
  // every attached session. The connection-restore IMMEDIATE round is
  // the coordinator's own lane (effect 17 — PR #35 follow-up: the
  // connection-restored forced trigger); this effect owns the
  // tab-visibility pause/resume only. Headless (no `document` — the
  // node test environments) → no visibility signal, the coordinator
  // runs unpaused.
  ctx.effect(
    () => {
      const doc = typeof document === 'undefined' ? null : document
      if (doc === null) return () => {}
      if (doc.visibilityState !== 'visible') refreshCoordinator.pause()
      const onVisibilityChange = (): void => {
        if (doc.visibilityState === 'visible') refreshCoordinator.resume()
        else refreshCoordinator.pause()
      }
      doc.addEventListener('visibilitychange', onVisibilityChange)
      return () => doc.removeEventListener('visibilitychange', onVisibilityChange)
    },
    'dsh-agent-team: refresh visibility',
  )

  // (18) The injected faces (the `hooks` compartment carries the bare
  // observable sources; everything else is plain data + callbacks).
  // (repair 20260927, S1-C1) `projectionStates` joins the compartment:
  // the generic renderer binding maps the standard source name onto the
  // component's `useProjectionStates` hook prop (no renderer change).
  // (PR #35 follow-up, frozen §1.2) `sessionReadStates` joins the
  // compartment the same way (→ the `useSessionReadStates` hook prop):
  // the per-session `team.getReadState` outcomes — the authoritative
  // ownership surface the view takes its zero-state conclusions from.
  const viewInject = (sessionId: string): TeamViewInjected => ({
    hooks: {
      projectionMirror: mirrorStore,
      teamLedgers: ledgerStatesStore,
      projectionStates: projectionStatesStore,
      sessionReadStates: sessionReadStatesStore,
    },
    ensureProjection,
    // D4-A1: the zero-state creation panel's post-success refresh (the
    // same generation-safe pull; targets the NEW team's id).
    pullProjection,
    // team-view-sync-complete (frozen decisions 2 + 5; PR #35 follow-up):
    // the per-SESSION refresh-coordinator face — the Team view ATTACHES
    // on mount (arming the 3s visible tick for its session) and DETACHES
    // on unmount (stopping it). The manual refresh + the post-mutation
    // refreshes ride the same coordinator (the manual refresh through
    // the `trigger` face; the mutation refreshes through the mounted
    // `pullProjection` wrapper).
    refreshCoordinator: {
      attach: (sessionId) => refreshCoordinator.attach(sessionId),
      detach: (sessionId) => refreshCoordinator.detach(sessionId),
      trigger: (sessionId, reason) => refreshCoordinator.trigger(sessionId, reason),
    },
    refreshTeamLedger: refreshTeamLedgerFor(sessionId),
    openSession,
    // D2 (Team D1-D6 repair v2, D6): the explicit open-in-Team-mode entry
    // (the AWAITED two-phase sequence).
    openTeamMode,
    // D3 (Team D1-D6 repair v2, D6) — C1 rewire (guide §10.2): the
    // explicit ordinary-mode fallback entry (the AWAITED two-phase
    // sequence — the v5 `team.prepareOrdinaryOpen` one-shot permit, then
    // the pure native open; ZERO Team ensure / ZERO Team Agent side
    // effects — the prepare permit is the entry's single Team
    // control-plane RPC, never an ensure; its promise is "no Team ensure
    // is performed / activated as an ordinary Session Agent", never a
    // tool-removal claim).
    openOrdinaryMode,
    // D2/D3: the per-root client-local open-mode read face — the badge
    // source showing WHICH explicit entry was used ('team' / 'ordinary')
    // while this client sits on the root; null otherwise.
    teamOpenMode: (rootSessionId) => openModeByRoot.get(rootSessionId) ?? null,
    creation,
    memberCommands,
    governance,
    handoff,
    roots,
    control,
    ...(legacyInspect === undefined ? {} : { legacyInspect }),
  })
  const dockInject = (): TeamDockInjected => ({
    hooks: { projectionMirror: mirrorStore },
    ensureProjection,
    openTeamTab,
  })

  // (19) The four slot registrations (inline option literals: the slot
  // key is inferred from `name` per call; the legacy orders/labels are
  // preserved verbatim).
  ctx.slots.inject('settings.section', () =>
    ctx.slots.register(
      {
        name: 'settings.section',
        id: 'team',
        order: 50,
        locale: NS,
        label: () => t('nav'),
      },
      components.settings,
    ),
  )
  ctx.slots.inject('conversation.view', () =>
    ctx.slots.register(
      {
        name: 'conversation.view',
        id: 'team',
        order: 20,
        locale: NS,
        label: () => t('view.team'),
        inject: (sessionId) => viewInject(sessionId),
      },
      components.view,
    ),
  )
  ctx.slots.inject('conversation.input.dock', () =>
    ctx.slots.register(
      {
        name: 'conversation.input.dock',
        id: 'team',
        order: 15,
        locale: NS,
        inject: (): TeamDockInjected => dockInject(),
      },
      components.dock,
    ),
  )
  // (19.1) The global New Team entry (frozen UI design §3.1 MUST / the R118
  // gap): the session-independent creation entry fixed at the sidebar foot.
  // Root scope -> the inject factory receives no session argument; the face
  // is the S5-A creation face plus the robust creation-path session open
  // (D-3 — no handoff face or source: the overlay panel is the T7 surface
  // only). R121: the face also carries the Seam 3 `list` current-selection
  // read, which the entry uses to prefill the fresh draft's workspace.
  ctx.slots.inject('sidebar.footer.action', () =>
    ctx.slots.register(
      {
        name: 'sidebar.footer.action',
        id: 'team-new',
        order: 10,
        locale: NS,
        label: () => t('entry.label'),
        inject: (): NewTeamEntryInjected => ({
          listCatalog: creation.listCatalog,
          getCatalog: creation.getCatalog,
          probeCompatibility: creation.probeCompatibility,
          teamCreate: creation.teamCreate,
          teamAdmitInitialWork: creation.teamAdmitInitialWork,
          openCreatedSession: creation.openCreatedSession,
          // ISSUE #834: the post-create progress notice (lands in the NEW
          // root session's conversation, outliving the overlay).
          announceCreatedTeam: creation.announceCreatedTeam,
          // D4-A1: the overlay create-success refresh (the same
          // generation-safe pull; targets the NEW team's id).
          pullProjection,
          listAgentPresets: creation.listAgentPresets,
          // 0.1.7: the main-view selection read — the retention-backed
          // first-party resolution (retainInfo-first, byId-scan fallback),
          // sharing the open-mode reset effect's `watchedMainId` so the
          // prefill answer survives a catalog-refresh window (review F3).
          currentSessionId: () => resolveCurrentMainSessionId(watchedMainId, ctx.sessions),
        }),
      },
      components.newTeamEntry,
    ),
  )

  // (20) The mount handle (Issue #832): the client-local, typed record of
  // the created-root workspace completion — inspectable without a UI edit
  // and without a console line.
  return {
    rootWorkspaceAttachOutcome: (rootSessionId) =>
      rootWorkspaceAttachOutcomes.get(rootSessionId),
  }
}

/** The locale namespace owned by this plugin (literal type preserved). */
const NS = 'team'
