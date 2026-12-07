/**
 * P8-S6 A31 + A33 + A34 — the production remote-handler registration, the
 * ledger-page pagination completion, and the production dispatcher of the
 * Remote contract v1 (plan §20; closes CR-12 together with A30/A32).
 *
 * The frozen `packages/remote` library ships a SYNCHRONOUS dispatcher and
 * twelve synchronous ports (its design note §6: the ports are pure reads
 * over injected tables). The Team-mode production facades are ASYNC (durable
 * repository writes, the action router's team lock, the lifecycle chains,
 * the compatibility prober). This module is the PRODUCTION async mirror:
 *
 * - the dispatcher mirrors the frozen seven invariants byte-for-byte
 *   (unknown endpoint BEFORE the envelope; the closed envelope; the
 *   per-method closed param schema; the typed-error pass-through with the
 *   source identity under `details.cause`; the untyped-throw →
 *   `internal-error` with no leak; the lossless-JSON check before the
 *   success reply; the promise that never rejects) — the ONLY divergence
 *   is the `await` of the category handler (invariant 4), forced by the
 *   async facades;
 * - the twelve ports are host adapters over the runtime authorities ONLY
 *   (plan §20.4: a remote handler must call Runtime/Team service
 *   authority — never a direct repository mutation, never a direct
 *   Agent.followup, never a local compatibility recompute);
 * - every client-claimed principal (`caller` / `actor` / `acknowledgedBy`)
 *   is derived SERVER-SIDE through the installed `serverPrincipalDerivation`
 *   seam (A32; closes CR-4) — the claim is input to the derivation, never
 *   authority;
 * - `team.getLedgerPage` additionally flows through the pagination
 *   completion (A34): the frozen `createLedgerPageTracker` (the A33
 *   wiring) gates every served page (plan §20.5/§20.6: the stable cursor,
 *   the load-earlier session, the growth-safe historical window).
 *
 * The wire contract is UNCHANGED: every `outcome.data` shape mirrors the
 * frozen category handlers (one dotted endpoint per method, the same
 * value shapes, the same provenance cells), so a frozen-contract client
 * cannot tell the mirror apart from the frozen dispatcher.
 *
 * Pure assembly module: no `node:` builtins, no DSH imports (the DSH side
 * arrives exclusively through the injected ports).
 * @module @dsh-agent-team/runtime/plugin/s6-remote
 */

import {
  REMOTE_CATEGORIES,
  isRemoteMethod,
  remoteCategoryOf,
} from '../../../remote/src/contracts/catalog.js'
import {
  REMOTE_CONTRACT_ERROR_CODES,
  isRemoteContractError,
  remoteContractError,
} from '../../../remote/src/contracts/errors.js'
import { REMOTE_INTERVENTION_ACT_OUTCOMES } from '../../../remote/src/contracts/types.js'
import {
  parseRemoteMethodParams,
  parseRemoteTeamGetLedgerPageParams,
} from '../../../remote/src/contracts/params.js'
import type {
  RemoteCatalogGetParams,
  RemoteCompatibilityAckParams,
  RemoteCompatibilityGetParams,
  RemoteCompatibilityReprobeParams,
  RemoteHandoffCreateParams,
  RemoteHandoffPrepareParams,
  RemoteIntentProbeParams,
  // A4-PR6 §6.B (contract v8): the closed v8 param shapes.
  RemoteInterventionActParams,
  RemoteInterventionGetParams,
  RemoteInterventionListParams,
  RemoteLegacyInspectParams,
  RemoteMemberCreateParams,
  RemoteMemberFollowupParams,
  RemoteMemberLifecycleParams,
  RemoteMemberSendParams,
  RemoteMethodParams,
  RemoteOverrideGetParams,
  RemoteOverrideGetPermissionParams,
  RemoteOverrideGetPermissionAdministrationParams,
  RemoteOverrideResetParamsV7,
  RemoteOverrideMutatePermissionParams,
  RemoteOverrideSetParamsV7,
  RemotePolicyStateGetParams,
  RemotePolicyStateSetParams,
  RemoteTeamAdmitInitialWorkParams,
  RemoteTeamCreateParams,
  RemoteTeamCreateParamsV2,
  RemoteTeamEnsureRootLiveParams,
  RemoteTeamGetLedgerPageParams,
  RemoteTeamGetProjectionParams,
  RemoteTeamGetReadStateParams,
  RemoteTeamListCorruptControlLegsParams,
  RemoteTeamResolveControlParams,
} from '../../../remote/src/contracts/params.js'
import { parseRemoteRequest } from '../../../remote/src/contracts/request.js'
import type { RemoteRequest } from '../../../remote/src/contracts/request.js'
import {
  buildRemoteError,
  buildRemoteSuccess,
} from '../../../remote/src/contracts/response.js'
import type {
  RemoteProvenanceContext,
  RemoteResponse,
} from '../../../remote/src/contracts/response.js'
import {
  REMOTE_PROJECTION_FIELDS,
  type RemoteLedgerEntryValue,
  type RemoteLedgerPageValue,
} from '../../../remote/src/contracts/types.js'
import {
  REMOTE_CONTRACT_VERSION,
  REMOTE_CONTRACT_VERSION_V2,
} from '../../../remote/src/contracts/version.js'
import {
  PROJECTION_SHAPES,
  TEAM_CREATE_FLAVORS,
  projectionShapeOf,
  teamCreateFlavorOf,
  withLiveProjectionFreshness,
} from '../../../remote/src/contracts/semantic.js'
import type { RemoteSafeRecord } from '../../../remote/src/contracts/remote-safe.js'
import { REMOTE_BACKING_ERROR_CODE_SET } from '../../../remote/src/handlers/dispatch.js'
// A4-PR6 §6.B — the CLOSED-shape validation laws of the intervention wire
// DTOs live in the remote package's handler (one law, two dispatchers: the
// generic dispatcher runs it on its port edge, this production lane runs the
// SAME functions on the same port edge — a drift between the two would be a
// contract bug the tests of either lane could not see).
import {
  validateAdministration as validateRemotePermissionAdministration,
  validateItem as validateRemoteInterventionItem,
} from '../../../remote/src/handlers/intervention.js'
// A4-PR7 W1 (contract v9) — the corrupt-legs wire law (closed shape +
// bounded list). ONE law, two dispatchers (the `validateItem` precedent
// directly above): the generic dispatcher runs it on its port edge, this
// production lane runs the SAME function — a drift would be a contract
// bug neither lane's tests could see.
import { corruptControlLegsValue } from '../../../remote/src/handlers/team.js'
// A4-PR7 W1 — the control service's corrupt-leg echo record (the type the
// host closure hands this lane). Direct `control/types.js` import (the
// `permission-plane.ts` precedent): a pure type import, the control
// package stays unmodified and this lane reads/judges NOTHING itself.
import type { ControlCorruptLegRecord } from '../../control/types.js'
// ROUND 74 — the ONE closed S6 command-effect classification (see the module docs). The dispatcher
// consults it for every endpoint; an unclassified command is NOT control-plane and is refused.
import { isS6ControlPlaneCommand } from './s6-command-classification.js'
import { compatibilityNoticesOf } from './vnext/compatibility-notices.js'
import type { HostSurfaceDenial } from './vnext/host-surface-refusal.mjs'
import type { RemoteDispatcher } from '../../../remote/src/handlers/dispatch.js'
import type { RemoteHandlerOutcome } from '../../../remote/src/handlers/ports.js'
import { REMOTE_RPC_CHANNEL } from '../../../remote/src/handlers/register.js'
import { LEADER_INSTANCE_ID } from '../../../contracts/src/index.js'
import type {
  ConnectionLike,
  RemoteRegistration,
} from '../../../remote/src/handlers/register.js'
import { createLedgerPageTracker } from '../../../remote/src/push/ledger-page.js'
import type { PageCheckResult } from '../../../remote/src/push/types.js'
import type { TeamRootWireRow } from '../team-ownership-index.js'
import type { BlueprintVersionState } from './blueprint-authority.js'
import { TeamPluginError } from './types.js'
import type {
  RemoteHandlerRegistration,
  RemoteQueryCommandCompletion,
  ServerPrincipalDerivation,
  WorkspaceAttachPort,
} from './types.js'
import {
  S6_PRINCIPAL_ERROR_CODES,
  SERVER_PRINCIPAL_TRANSPORTS,
  createServerPrincipalContext,
  isServerPrincipalContext,
} from './s6-principal.js'
import type { ServerPrincipalContext } from './s6-principal.js'
import type { SessionReadStateDurableValue } from './team-read-state.js'
import {
  computeLiveTokenFromProjectedMembers,
  type ProjectedLiveMember,
} from './live-token.js'
import type { TeamDomainRepositories } from '../../../storage/repositories/index.js'
import type {
  ActionCaller,
  TeamRuntime,
  TeamRuntimeActionOutcome,
  TeamRuntimeActionRequest,
} from '../../admission/index.js'
import {
  resolveCaller,
  TEAM_RUNTIME_ERROR_CODES,
  TeamRuntimeError,
} from '../../admission/index.js'
import type {
  AdmitRootInitialWork,
  RootInitialWorkArgs,
  RootInitialWorkResult,
} from '../../action-router/index.js'
import type { InstanceId, TeamSessionId } from '../../../contracts/src/index.js'
import { canonicalJsonStringify } from '../../../contracts/src/index.js'
import type { LifecycleService } from '../../lifecycle/index.js'
import { committedPolicyState } from '../../effective-policy/index.js'
import type {
  MessagingCoordinator,
  SendTeamMessageOutcome,
  SendTeamMessageRequest,
} from '../../messaging/index.js'
import type {
  MutationActor,
  MutationAuthority,
  OverrideRecordView,
  PolicyEntry,
  PolicyStateTransitionRecord,
  PolicyStateView,
} from '../../mutation/index.js'
import type { GovernanceMutationService } from '../../governance/index.js'
import {
  PROBE_TRIGGER_VALUES,
  compatibilityRequirementsOf,
} from '../../compatibility/index.js'
import type { CompatibilityProber } from '../../compatibility/index.js'

/**
 * The remote-facing subset of the per-TeamSession compatibility prober.
 * The compatibility.* remote methods operate on the ADDRESS-RESOLVED
 * TeamSession (never the boot root's prober), so the production root
 * supplies a per-root factory: one lazily-created prober per addressed
 * root, serialized on that root's shared coordination chain. The FULL
 * `CompatibilityProber` (incl. the new-work gate) stays host-internal —
 * the remote surface never admits work.
 */
export type S6RemoteCompatibilityOperations = Pick<
  CompatibilityProber,
  'current' | 'probe' | 'acknowledge'
>
import {
  evaluateCompatibility,
  parseEnvironmentFacts,
} from '../../../domain/compatibility/src/index.js'
import {
  assessBuiltinToolDeny,
  TOOL_DENY_REFUSAL_CODES,
} from './vnext/tool-deny-admission.mjs'
import type { EnvironmentFact } from '../../../domain/compatibility/src/index.js'
import { dropSeedFilledPendingFacts } from '../../requirement-facts/index.js'
import type { RequirementFactsResolution } from '../../requirement-facts/index.js'
import type {
  BlueprintCatalog,
  BlueprintTemplate,
  TeamBlueprint,
} from '../../../domain/blueprint/src/index.js'
import { sha256Hex } from '../../../domain/blueprint/src/index.js'
import { DEFAULT_POLICY_STATE_ID } from '../../../domain/policy/src/index.js'
import type {
  ColdRootBindingInput,
  FreshRootBindingInput,
  RootBindingResult,
} from '../../root-binding/index.js'
import type { HandoffService } from '../../handoff/index.js'
import type { LegacyHomePort, LegacyInspectFn } from './legacy-surface.js'
import type { ProjectionService } from '../../projection/index.js'
// A4-PR6 — the governance-warning lane (the start gate + the warning plane)
// and the intervention lane (the projection the v8 surface serves). The
// intervention import is the SINGLE admitted production edge into the lane
// (reviewed amendment, `a4p3-intervention-lane-hygiene.test.ts`); it rides
// the BARREL only.
import type { GovernanceWarningService, GovernanceStartOutcome } from '../../governance-warning/index.js'
import {
  createGovernanceWarningSourceAdapter,
  projectInterventions,
} from '../../intervention/index.js'
import type {
  InterventionControlSource,
  InterventionWarningSourceView,
  RequiredAuthorityFacts,
  RequiredAuthorityReaderInput,
} from '../../intervention/index.js'

// --- the stable S6 remote error codes (the typed domain errors) ----------------------

/**
 * ROUND 83 — the EXISTING host-surface wire code, reused (NO new wire code) for the work-delivery
 * seam's fail-closed absence. A row that does not wire the delivery port (`messaging` for
 * `member.send`, `admission` for `member.create` / `member.followup`) cannot deliver work, and it
 * must say so TYPED before the handler body — never crash out of a handler into `internal-error`.
 * The wire semantics stay "this S6 command is not available through this row's management plane";
 * the `details.reason` names the missing seam.
 */
export const S6_WORK_DELIVERY_SEAM_CODE = 'ADMISSION_REMOTE_UNAVAILABLE'

/** The stable error codes the S6 remote surfaces throw (CR-4/CR-12 boundary). */
export const S6_REMOTE_ERROR_CODES = {
  /** A34 — the ledger-page tracker rejected the page (the 20.5/20.6 boundary). */
  LEDGER_PAGE_REJECTED: 'TEAM_REMOTE_LEDGER_PAGE_REJECTED',
  /** A31 — no durable compatibility state to read (fail-closed). */
  COMPATIBILITY_STATE_ABSENT: 'TEAM_REMOTE_COMPATIBILITY_STATE_ABSENT',
  /** A31 — the durable compatibility state is structurally malformed. */
  COMPATIBILITY_STATE_MALFORMED: 'TEAM_REMOTE_COMPATIBILITY_STATE_MALFORMED',
  /** A31 — the requested PolicyState is outside the bound blueprint's closed set. */
  POLICY_STATE_UNKNOWN: 'TEAM_REMOTE_POLICY_STATE_UNKNOWN',
  /** A31 — a catalog revision is not a safe integer (host bug, fail-closed). */
  CATALOG_REVISION_MALFORMED: 'TEAM_REMOTE_CATALOG_REVISION_MALFORMED',
  /** A31 — a durable ledger entry is structurally malformed (fail-closed). */
  LEDGER_ENTRY_MALFORMED: 'TEAM_REMOTE_LEDGER_ENTRY_MALFORMED',
  /** A31 — handoff.prepare: the production root exposes no source-session read surface. */
  HANDOFF_PREPARE_UNAVAILABLE: 'TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE',
  /** A31 — legacy.inspect: no legacy home port is bound to this root. */
  LEGACY_HOME_UNAVAILABLE: 'TEAM_REMOTE_LEGACY_HOME_UNAVAILABLE',
  /** A31 — an instance-scoped override request carries no target instance. */
  OVERRIDE_TARGET_REQUIRED: 'TEAM_REMOTE_OVERRIDE_TARGET_REQUIRED',
  /** A31 — team.create names a blueprint snapshot the bound TeamSession does not carry. */
  TEAM_CREATE_BLUEPRINT_MISMATCH: 'TEAM_REMOTE_TEAM_CREATE_BLUEPRINT_MISMATCH',
  /** D-3 — team.create: the live glue exposes no root-agent start port (a
   *  created team must own a live leader; failing closed). */
  TEAM_CREATE_ROOT_START_UNAVAILABLE: 'TEAM_REMOTE_TEAM_CREATE_ROOT_START_UNAVAILABLE',
  /** D-3 — team.create: starting the root (leader) agent of the created or
   *  retained root failed (the durable bind is preserved; the retry
   *  re-drives the start on the cold path). */
  TEAM_CREATE_ROOT_START_FAILED: 'TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED',
  /** TCM vNext §15.5 — v2 team.create: no registered workspace for the
   *  requested path (typed at the workspace port BEFORE any durable
   *  effect; the upstream reason rides in the message). The closed wire
   *  code the M1 backing vocabulary established for this condition. */
  TEAM_CREATE_WORKSPACE_NOT_FOUND: 'TEAM_CREATE_WORKSPACE_NOT_FOUND',
  /** TCM vNext §15.6 — v2 team.create cold retry: the durable
   *  `defaultWorkspace` differs from the requested canonical workspace
   *  path (zero writes). */
  TEAM_CREATE_WORKSPACE_MISMATCH: 'TEAM_CREATE_WORKSPACE_MISMATCH',
  /** TCM vNext §15.6 — v2 team.create: the public `Workspace.attachSession`
   *  rejected AFTER the durable bind (the bind is preserved — the typed
   *  retryable failure; the retry re-drives the attach, idempotent
   *  upstream). */
  TEAM_CREATE_WORKSPACE_ATTACH_FAILED: 'TEAM_CREATE_WORKSPACE_ATTACH_FAILED',
  /** TCM vNext §15.8 — the Root initial-work paths (the v1 create's
   *  `initialWork` + the v2 `team.admitInitialWork`): the production root
   *  exposes no Root initial-work authority (glue without the
   *  `deliverRootWork` port) — fail-closed BEFORE any durable effect. */
  TEAM_CREATE_ROOT_WORK_UNAVAILABLE: 'TEAM_CREATE_ROOT_WORK_UNAVAILABLE',
  /** TCM vNext §15.6 — the Root initial work: same token, different
   *  canonical payload (the strategy's typed ROOT_WORK_PAYLOAD_MISMATCH,
   *  zero writes; mapped onto the M1 closed wire vocabulary). */
  TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH: 'TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH',
  /** TCM vNext §15.6 — the Root initial work: a delivery fault (the
   *  durable admission is retained, no terminal fact; the same-token
   *  retry recovers. The strategy's WORK_DELIVERY_FAILED mapped onto the
   *  M1 closed wire vocabulary). */
  TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED: 'TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED',
  /** D1 (Team D1-D6 repair v2, remote contract v3) — team.listRoots:
   *  the host wiring exposes no listRoots port (the TeamDomain
   *  repositories are not reachable from this root) — fail-closed
   *  BEFORE any read; never a silent empty list. */
  TEAM_ROOTS_UNAVAILABLE: 'TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE',
  /** D1 (Team D1-D6 repair v2, remote contract v3) — team.ensureRootLive:
   *  the v3 method is reserved; the production host handler is wired by
   *  D2 (over the live glue's `ensureLiveAgent`, A3 Q2). Until then the
   *  method fails closed typed — NEVER a silent success. */
  TEAM_ROOT_LIVE_NOT_IMPLEMENTED: 'TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED',
  /** D2-RESERVED (A3 Q2) — the ensureRootLive glue port is absent. */
  TEAM_ROOT_LIVE_PORT_UNAVAILABLE: 'TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE',
  /** D2-RESERVED (A3 Q2) — the root has no durable session artifact. */
  TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT: 'TEAM_REMOTE_TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT',
  /** D2-RESERVED (A3 Q2) — the session is already live OUTSIDE the Team glue. */
  TEAM_ROOT_LIVE_OUTSIDE_TEAM: 'TEAM_REMOTE_TEAM_ROOT_LIVE_OUTSIDE_TEAM',
  /** D2-RESERVED (A3 Q2) — the glue start failed for another reason. */
  TEAM_ROOT_LIVE_START_FAILED: 'TEAM_REMOTE_TEAM_ROOT_LIVE_START_FAILED',
  /** A4-PR6 (plan §6.A) — the Team start gate found an UNACKNOWLEDGED
   *  governance warning for the bound v3 documents: the durable root row
   *  EXISTS and stays NOT LIVE (the Leader does not start; zero agent
   *  creation). Acknowledgement re-enters the SAME gate through
   *  `team.ensureRootLive` — the wire error is the pointer, the warning
   *  itself is discovered through `intervention.list` (the wire-level 6.A
   *  test owns that ride; the message must never be the only carrier). */
  TEAM_START_GOVERNANCE_WARNING: 'TEAM_REMOTE_TEAM_START_GOVERNANCE_WARNING',
  /** A4-PR6 — the start-gate authority-document read FAILED CLOSED
   *  (unreadable or corrupt): start is blocked and the condition is NOT
   *  acknowledgeable (plan:602). */
  TEAM_START_GOVERNANCE_CORRUPT: 'TEAM_REMOTE_TEAM_START_GOVERNANCE_CORRUPT',
  /** A4-PR6 — reserved arm (PR7 7.2 replaces the v1/v2 bridge with this
   *  refusal): NO acknowledgement clears it, in PR6 or after (plan:594).
   *  Unreachable through the PR6 bridge; the code exists so the wire
   *  vocabulary is complete before the flip. */
  TEAM_START_MIGRATION_REQUIRED: 'TEAM_REMOTE_TEAM_START_MIGRATION_REQUIRED',
  /** F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) —
   *  team.resolveControl: the host wiring exposes no control-service
   *  closure (the durable control plane is not reachable from this
   *  root) — fail-closed BEFORE any decision; NEVER a silent success
   *  (never a default decision, never a no-op). */
  TEAM_RESOLVE_CONTROL_UNAVAILABLE: 'TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE',
  /** C1 (restart-recovery, guide §10.2/§12) — team.prepareOrdinaryOpen:
   *  the host wiring exposes no ordinary-open permit armer (no
   *  activation fence) — fail-closed BEFORE arming anything; NEVER a
   *  silent success (a `permitted: true` response must always have
   *  armed the one-shot permit). Host-side vocabulary: the wire
   *  exposure of the method is Commit 3 (the frozen Remote catalog). */
  TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE: 'TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE',
  /** ISSUE #826 (round 137) — team.prepareOrdinaryOpen against a durable
   *  Team root that the boot could NOT bring back to life (a typed COLD
   *  root): the ordinary-mode permit is NOT armed. The demotion of a
   *  durable Team root to a plain Session Agent would remove the Leader
   *  tool surface silently, so it is refused typed BEFORE any arming —
   *  the refusal carries the boot's COLD cause. An explicit demotion, if
   *  ever offered, must be its own user-visible act; it can never ride
   *  the ordinary-open path. Nothing is written here (a refusal leaves
   *  the durable rows exactly as found). */
  TEAM_ROOT_COLD_REVIVE_UNAVAILABLE: 'TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE',
  /** team-view-sync-complete (remote contract v6) — team.getReadState:
   *  the host wiring exposes no read-state closure (the durable
   *  session-affiliation resolver is not reachable from this root) —
   *  fail-closed BEFORE any read; NEVER a silent `none` (a `none` answer
   *  must always rest on a positively confirmed no-affiliation). */
  TEAM_READ_STATE_PORT_UNAVAILABLE: 'TEAM_REMOTE_TEAM_READ_STATE_PORT_UNAVAILABLE',
  /** team-view-sync-complete (remote contract v6) — the v6 projection
   *  freshness pair: the host wiring exposes no live-token closure (the
   *  semantic-live-state token cannot be computed) — fail-closed. PR #35
   *  second follow-up P0-2: the v6 PROJECTION no longer calls this port
   *  (its token is computed from the same snapshot's projection members),
   *  so the port serves the LIGHTWEIGHT `team.getReadState` probe only —
   *  a team relation whose token cannot be computed fails the read
   *  typed, never with a null token. */
  TEAM_LIVE_TOKEN_PORT_UNAVAILABLE: 'TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE',
} as const

export type S6RemoteErrorCode = (typeof S6_REMOTE_ERROR_CODES)[keyof typeof S6_REMOTE_ERROR_CODES]

/**
 * ISSUE #826 (round 137) — the typed COLD state of ONE durable Team root
 * that the boot could not revive in-process. `code` is the wire refusal
 * code (TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE); `cause` is the
 * stable machine token of WHY (the underlying typed code when the failure
 * threw one, or the boot classification: `no-durable-team-session`,
 * `generation-mismatch`, `revive-cap-exceeded`, `revive-failed`,
 * `root-enumeration-failed`, and — ISSUE #838 — the anchor's
 * `session-persistence-not-found`); `message` is the human-readable detail
 * the open response and the Team surface carry VERBATIM (never swallowed).
 * The record is PROCESS-LOCAL boot state — no durable row is written by
 * the revive attempt or by recording its failure.
 */
export interface S6ColdRootState {
  readonly code: string
  readonly cause: string
  readonly message: string
}

/**
 * A4-PR6 review round 1 (BLOCKER 1) — ONE mapper, every gated entrance.
 *
 * Builds the typed refusal of a non-`open` governance start outcome. The
 * mapper is module-level and exported because the gate is not only a
 * WIRE concern: the three `team.create`/`team.ensureRootLive` sites call
 * it through `governanceStartGate` (below, inside the ports factory) and
 * the two non-wire entrances the review found ungated — the handoff
 * target start (`root.ts` → `createAndStartTeam`, which the with-context
 * handoff ALWAYS reaches) and the production boot (create and resume) —
 * call the SAME function from `root.ts`. Every entrance therefore
 * produces byte-identical arms (the `method` prefix aside): drift
 * between entrances is structurally impossible, and no second copy of
 * the three wire codes may exist anywhere (pinned by
 * `a4p6-start-gate-entrances.test.ts`, behaviour + source law).
 *
 * The arms (the union is CLOSED — `GOVERNANCE_START_STATUSES`):
 * - `warning-required`: the durable root row EXISTS and stays NOT LIVE —
 *   the typed error carries the `interventionId`; the warning itself is
 *   discovered through `intervention.list`, and acknowledgement re-enters
 *   the SAME gate through `team.ensureRootLive`, never bypasses it;
 * - `corrupt`: blocked, NOT acknowledgeable (fail closed);
 * - `migration-required`: the PR7 arm — ack-immune by law (plan:594).
 * There is no arm this mapper can turn into `wait-for-response`, and
 * nothing here mints a ControlRequest — the warning is not an approval
 * case. The service's own throws propagate UNMAPPED (they are backing
 * faults, invariant 4b); only the outcomes are interpreted.
 */
export function governanceStartRefusal(
  method: string,
  outcome: Exclude<GovernanceStartOutcome, { status: 'open' }>,
): TeamPluginError {
  if (outcome.status === 'warning-required') {
    return new TeamPluginError(
      S6_REMOTE_ERROR_CODES.TEAM_START_GOVERNANCE_WARNING,
      `${method}: the Team start is gated by an unacknowledged governance warning ` +
        `(intervention '${outcome.interventionId}'); the durable root stays not-live and ` +
        `acknowledgement re-enters this gate through team.ensureRootLive`,
      { reason: 'governance-warning-required', interventionId: outcome.interventionId },
    )
  }
  if (outcome.status === 'corrupt') {
    return new TeamPluginError(
      S6_REMOTE_ERROR_CODES.TEAM_START_GOVERNANCE_CORRUPT,
      `${method}: the authority-document read failed closed (${outcome.reason}) — ` +
        `start is blocked and this condition is not acknowledgeable`,
      { reason: 'governance-authority-document-fault', document: outcome.reason },
    )
  }
  // `migration-required` (the closed fourth arm; PR7 7.2 reaches it when
  // the v1/v2 bridge flips). No acknowledgement path exists or may exist.
  return new TeamPluginError(
    S6_REMOTE_ERROR_CODES.TEAM_START_MIGRATION_REQUIRED,
    `${method}: the bound Blueprint document predates the v3 governance grammar; ` +
      `start is refused until the Team is migrated (acknowledgement never clears this)`,
    { reason: 'blueprint-migration-required' },
  )
}

// --- the production port vocabulary (the async mirror of the frozen twelve) ----------

/**
 * The admission request the `member.create` / `member.send` /
 * `member.followup` handlers build (the structural mirror of the frozen
 * `RemoteAdmissionRequest`). `callerClaim` is the CLIENT'S claim: it is
 * input to the server-side principal derivation (A32) and NEVER authority —
 * the port acts on the derived caller only (plan §20.3, CR-4).
 */
export interface S6RemoteAdmissionRequest {
  readonly rootSessionId: string
  readonly action: 'create-member' | 'send-message' | 'follow-up'
  /** The client's caller claim (derivation input only). */
  readonly callerClaim: unknown
  readonly requestToken: string
  readonly targetInstanceId?: string
  readonly delegationTemplateId?: string
  readonly delegationInstanceId?: string
  readonly body?: string
  readonly subject?: string
  readonly payload?: RemoteSafeRecord
}

/** The `override.set` request (the structural mirror of the frozen shape). */
/**
 * PR4 ROUND 5 (FIX-2b) — `override.mutatePermission` request (v7-only): one
 * grant/revoke into the durable permission overlay through the ONE
 * governance mutation authority. NO client-supplied authority: it rides the
 * host-derived ActionCaller (operator for humans, leader for the Leader
 * lane); NO client-supplied canonical keys: exact/subtree rule values are
 * raw paths canonicalized SERVER-SIDE at the TARGET member's effective
 * workspace (the same doctrine as the team_grant_permission tool).
 */
/** The CLOSED structured exec intent (round 7, parent item 3) — structurally
 *  identical to the remote contract's RemotePermissionExecIntent and the
 *  tools package's TeamPermissionExecIntent (one shape, three layers,
 *  independently pinned by each package's parser). */
export interface S6RemotePermissionExecIntent {
  readonly tool: 'bash' | 'pwsh'
  readonly command: string
  readonly workdir?: string
  readonly run_in_background?: boolean
  readonly timeoutMs?: number
  readonly sandbox_permissions?: string
}

export interface S6RemotePermissionMutateRequest {
  readonly teamSessionId: string
  readonly memberInstanceId: string
  /** The client's actor claim (derivation input only — the port authority
   *  comes from the derived ActionCaller, never from this field). */
  readonly actorClaim: unknown
  readonly kind: 'grant_instance' | 'revoke_permission'
  readonly mutationId: string
  /** ROUND 7: REQUIRED provenance (the wire contract requires it; the
   *  governance kernel always did). */
  readonly reason: string
  readonly rules: readonly {
    readonly operationClass: string
    readonly matcher:
      | { readonly kind: 'exact' | 'subtree'; readonly value: string }
      | { readonly kind: 'exec'; readonly intent: S6RemotePermissionExecIntent }
    readonly effect: 'allow' | 'ask' | 'deny'
  }[]
}

export interface S6RemoteOverrideSetRequest {
  readonly teamSessionId: string
  readonly capability: string
  readonly value: RemoteSafeRecord
  /** The client's actor claim (derivation input only). */
  readonly actorClaim: unknown
  readonly scope?: 'team' | 'instance'
  readonly targetInstanceId?: string
  /**
   * pre-alpha3 W1 fix-A (F10) — the client-supplied slot-generation
   * guard (remote contract v7, optional): ABSENT is legacy-compatible
   * (no conflict check); PRESENT is the optimistic guard — the
   * Governance service compares it against the current slot winner
   * INSIDE the shared chain and answers the typed
   * `OVERRIDE_GENERATION_CONFLICT` with zero write on mismatch (the
   * stale-UI / stale-tab overwrite the shared Team chain alone does not
   * catch). A plain (server-parsed) value — NEVER a client claim of
   * authority.
   */
  readonly expectedGeneration?: number
}

/** The `override.reset` request (the structural mirror of the frozen shape). */
export interface S6RemoteOverrideResetRequest {
  readonly teamSessionId: string
  readonly capability: string
  /** The client's actor claim (derivation input only). */
  readonly actorClaim: unknown
  readonly scope?: 'team' | 'instance'
  readonly targetInstanceId?: string
  /**
   * pre-alpha3 W1 fix-A (F10) — the client-supplied slot-generation
   * guard (remote contract v7, optional): ABSENT is legacy-compatible
   * (no conflict check); PRESENT is the optimistic guard — the
   * Governance service compares it against the current slot winner
   * INSIDE the shared chain and answers the typed
   * `OVERRIDE_GENERATION_CONFLICT` with zero write on mismatch. A
   * plain (server-parsed) value — NEVER a client claim of authority.
   */
  readonly expectedGeneration?: number
}

/** The `policyState.set` request (the structural mirror of the frozen shape). */
export interface S6RemotePolicyStateSwitchRequest {
  readonly teamSessionId: string
  readonly target: RemoteSafeRecord
  /** The client's actor claim (derivation input only). */
  readonly actorClaim: unknown
}

/**
 * The migration state of ONE catalog identity, as `catalog.list` carries it
 * (A4-PR7 Ruling 1). The producer is the Blueprint authority's own listing, so the
 * value on the wire is the value `resolve()` refuses on — one carrier seen twice,
 * never two carriers that can disagree.
 */
export interface S6CatalogMigrationState {
  readonly blueprintId: string
  /** The revision in the identity's OWN spelling (the catalog's revision string). */
  readonly revision: string
  /**
   * The DOCUMENT version the identity's own document declares — absent when the
   * document could not be read at all. Absent is not zero, not `1`, and not the
   * storage row's L3 stamp: the wire omits the field rather than ship a number an
   * operator would read as a version and act on (finding F1: a frozen row's
   * `2` was the storage shape's number, not the Blueprint's).
   */
  readonly schemaVersion?: number
  readonly migrationState: BlueprintVersionState
  /**
   * R173 (issue #838) — the one-line HOST reason this identity cannot be used,
   * carried only when the projection actually resolved the identity and the
   * strong parser refused it. Absent means "the projection did not find a
   * reason", never "the document is fine": a broken producer still reaches the
   * client as `unreadable`, only without a reason to print.
   *
   * The field rides the existing `revisionStates` entry additively (the same
   * shape R168 gave `agentPresets/list`), so it is not a contract-version bump:
   * the `catalog.list` RESULT shape has never been version-selected.
   */
  readonly broken?: string
}

/** The states this remote will put on the wire. Anything else is not a state. */
const CATALOG_MIGRATION_STATES: readonly BlueprintVersionState[] = [
  'current',
  'migration-required',
  'unreadable',
]

/**
 * The `revisionStates` entry for one revision.
 *
 * An identity the catalog can name that NOBODY supplied a state for is reported
 * `unreadable` — never `current`. That is the whole failure mode of this ruling
 * stated as a default: advertising a document as current because nothing said
 * otherwise is exactly the lie the boolean used to tell, and a host that stops
 * wiring the reader has to produce a loud catalog, not a quiet one.
 *
 * `schemaVersion` rides along exactly when the producer could read one. Both
 * unknown arms therefore reach the client the same way — a state and NO number —
 * whether nobody supplied a state or the document itself has no readable version;
 * the difference between them is the host's to know, and neither is a version.
 */
function catalogRevisionState(
  states: ReadonlyMap<string, S6CatalogMigrationState>,
  blueprintId: string,
  revision: number,
  revisionSpelling: string,
): RemoteSafeRecord {
  const state = states.get(`${blueprintId}@${revisionSpelling}`)
  if (state === undefined || !CATALOG_MIGRATION_STATES.includes(state.migrationState)) {
    return { revision, migrationState: 'unreadable' }
  }
  return {
    revision,
    ...(state.schemaVersion === undefined ? {} : { schemaVersion: state.schemaVersion }),
    // R173 (issue #838) — the R168 marker shape: a row that cannot be used
    // stays on the listing with the host's own one-line reason, instead of
    // being filtered out or advertised as usable. Additive and optional; the
    // producer (`root.ts` catalogMigrationStates) is the one that decides it.
    ...(state.broken === undefined ? {} : { broken: state.broken }),
    migrationState: state.migrationState,
  }
}

/** Port 1/12 — blueprint catalog discovery (`catalog.*`). */
export interface S6RemoteCatalogPort {
  /**
   * Every blueprint the catalog knows: its revisions AND each revision's migration
   * state, i.e. `{ blueprintId, revisions: number[], revisionStates: […] }`.
   */
  list(): Promise<readonly RemoteSafeRecord[]>
  get(blueprintId: string, blueprintRevision?: number): Promise<RemoteSafeRecord>
}
/**
 * Port 2/12 — the pre-creation compatibility probe (`intent.probe`).
 *
 * T1.4-B (U5/T1-B strict; the shared v4 semantic entry 2, CF2; the wire
 * shape is UNCHANGED — same v1 method, same params, same result shape;
 * only the host-side fact completion changed): the probe is a FAITHFUL
 * PREDICTOR of the post-creation admission gate. It evaluates the SAME
 * world the gate consumes: the host row-config environment facts (the
 * same injected source — {@link S6RemoteOptions.environmentFacts})
 * merged with the caller's wire facts under the strict U5 rule:
 *
 * - the caller contributes ONLY the `persona` domain (the selected
 *   preset is the explicit user intent; the row's persona fact is the
 *   deployment default and yields to the selection — diverging against
 *   a required persona makes the probe STRICTER than the gate, the
 *   documented safe direction; the §7.4 complete:true preset-conflict
 *   semantics are untouched);
 * - every other domain is host-only: caller capability claims are
 *   DISCARDED, not overridden (the fact-forgery hole closed — a wire
 *   payload cannot self-attest the environment, CR-4 discipline).
 *
 * INV-9.4: "A compatibility verdict is authoritative only when every
 * required requirement domain is represented by an authoritative
 * environment fact source. Missing required facts remain fail-closed;
 * the fix for incomplete observation is to complete the observation,
 * not weaken the verdict." — required → FATAL (no downgrade, no
 * Continue-anyway), optional → WARNING + the explicit ack path, all
 * preserved (compatibility red line, Architecture §27.2, invariant 47).
 */
export interface S6RemoteIntentPort {
  probe(
    blueprintId: string,
    blueprintRevision: number | undefined,
    environmentFacts: readonly RemoteSafeRecord[],
  ): Promise<RemoteSafeRecord>
}
/** Port 3/12 — TeamSession creation via the root binding (`team.create` v1). */
export interface S6RemoteTeamCreateEmbeddedWorkPort {
  /**
   * Bind a fresh root or rehydrate a cold root for the requested
   * blueprint. `initialWork` (BC-03 / R1-A) is optional: when present it
   * is admitted as part of the creation through the SAME Root-specific
   * initial-work authority the v2 `team.admitInitialWork` command uses
   * (TCM vNext §15.4/G1: the plan §15.8 closure over the shared
   * coordination chains + the single compatibility gate — NEVER the
   * generic Member `follow-up` on `inst-leader`, which needs a durable
   * Leader member record + `childSessionId` + the lifecycle settlement
   * the honest Leader v2 must not carry). Absent, the behavior is
   * unchanged.
   * @returns the value object
   *   `{ path: 'fresh-root' | 'cold-root', durable: <state> | null,
   *   bind: <bind result> }` (lossless JSON).
   */
  create(
    rootSessionId: string,
    blueprintId: string,
    blueprintRevision?: number,
    initialWork?: RemoteSafeRecord,
  ): Promise<RemoteSafeRecord>
}
/** TCM vNext §15.6 — the v2 workspace-aware `team.create` port (the
 *  production async mirror of the frozen `RemoteTeamCreateWorkspacePort`).
 *  CREATE-ONLY: it never carries initial work (that travels the v2-only
 *  `team.admitInitialWork` command, {@link S6RemoteTeamAdmitInitialWorkPort},
 *  after the root is open). Typed failures raised here (the closed
 *  `TEAM_CREATE_WORKSPACE_*` codes) pass through the dispatcher unchanged
 *  (the closed backing vocabulary, invariant 4b). */
export interface S6RemoteTeamCreateWorkspacePort {
  /**
   * Bind a fresh root (or rehydrate a cold root) for the requested
   * blueprint. When `workspace` is present it is resolved through the
   * host workspace registry BEFORE any durable effect (the canonical
   * path is the registry's, verbatim), bound as the TeamSession's
   * `defaultWorkspace`, and the materialized root session is attached to
   * the workspace through the public `Workspace.attachSession` AFTER the
   * bind + the Root agent start (plan §2.2 creation order). When absent,
   * the host default workspace carries (unchanged pre-v2 behavior) and no
   * attach runs.
   * @param rootSessionId - the validated root session id.
   * @param blueprintId - the validated blueprint id.
   * @param blueprintRevision - the requested revision, or `undefined`
   *   for the latest.
   * @param workspace - the selected workspace path (the client's
   *   `TeamWorkspaceOption.path`), or `undefined` for the host default.
   * @returns the same value object as v1:
   *   `{ path: 'fresh-root' | 'cold-root', durable: <state> | null,
   *   bind: <bind result> }` (lossless JSON).
   */
  create(
    rootSessionId: string,
    blueprintId: string,
    blueprintRevision: number | undefined,
    workspace: string | undefined,
  ): Promise<RemoteSafeRecord>
}
/** TCM vNext §15.6 — the v2-only `team.admitInitialWork` port (the
 *  production async mirror of the frozen
 *  `RemoteTeamAdmitInitialWorkPort`): the creation-time initial work
 *  command. It calls the SAME Root-specific authority the v1 create's
 *  `initialWork` uses (the plan §15.8 closure — never the generic Member
 *  follow-up). Idempotent per `(rootSessionId, requestToken)`: a replayed
 *  terminal success redelivers nothing; the same token with a different
 *  canonical payload is a typed mismatch; the team's one initial-work
 *  slot occupied by another token is a typed rejection. Typed failures
 *  raised here (the closed `TEAM_CREATE_ROOT_WORK_*` codes + the
 *  strategy's already-closed runtime codes) pass through the dispatcher
 *  unchanged (invariant 4b). */
export interface S6RemoteTeamAdmitInitialWorkPort {
  /**
   * Admit (or replay-reject) the creation-time initial work for one root.
   * @param rootSessionId - the validated root session id.
   * @param requestToken - the caller-stable opaque work token
   *   (idempotency identity).
   * @param prompt - the initial work prompt (free-form, 1..200000).
   * @param attachedContext - optional attached context text
   *   (free-form, 1..200000); the host folds it into the delivered work.
   * @returns the admission outcome (lossless JSON).
   */
  admit(
    rootSessionId: string,
    requestToken: string,
    prompt: string,
    attachedContext: string | undefined,
  ): Promise<RemoteSafeRecord>
}
/** D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
 *  `team.listRoots` port (the production async mirror of the frozen
 *  `RemoteTeamRootsPort`): the durable Team root ownership / identity
 *  list. READ-ONLY: no repository writes, no agent effects. The
 *  production backing is the D1 pure ownership-index module
 *  (`team-ownership-index.ts` over the already-injected TeamDomain
 *  repositories); it FAILS CLOSED on a corrupt or inconsistent row (the
 *  index's `TEAM_OWNERSHIP_INDEX_*` codes + the storage layer's
 *  `RECORD_INVALID` / `MALFORMED_DTO` codes — all members of the closed
 *  backing vocabulary, invariant 4b), never a silent empty list. */
export interface S6RemoteTeamRootsPort {
  /** The durable root wire rows, sorted by root session id. */
  listRoots(): Promise<readonly TeamRootWireRow[]>
}
/** D2 (Team D1-D6 repair v2, remote contract v3) — the v3-only
 *  `team.ensureRootLive` port (the production async mirror of the frozen
 *  `RemoteTeamEnsureRootLivePort`). TEAM-SCOPED like `team.admitInitialWork`:
 *  the bound-root guard runs BEFORE anything else (fail-closed
 *  FOREIGN_TEAM). D2 answers a guarded call by driving the host's
 *  `ensureRootLive` option (the live glue's `ensureLiveAgent`, A3 Q2 —
 *  live-first: the upstream agent registry resolves a live agent and
 *  reuses it, so a second agent under one root is structurally impossible)
 *  and mapping the port's rejections onto the closed
 *  TEAM_REMOTE_TEAM_ROOT_LIVE_* vocabulary (OUTSIDE_TEAM /
 *  NO_DURABLE_ARTIFACT / START_FAILED; PORT_UNAVAILABLE when the option
 *  is absent) — NEVER a silent success, never a silent adoption. */
export interface S6RemoteTeamEnsureRootLivePort {
  /**
   * Ensure the named root is live in Team mode.
   * @param teamSessionId - the validated TeamSession (root session) id.
   * @returns the closed v3 success shape
   *   `{ rootSessionId, mode: "team", live: true }` (lossless JSON).
   */
  ensureRootLive(teamSessionId: string): Promise<RemoteSafeRecord>
}
/** C1 (restart-recovery, guide §10.2) — the host-side
 *  `team.prepareOrdinaryOpen` port (the D3 ordinary-mode compatibility):
 *  TEAM-SCOPED like `team.ensureRootLive` — the bound-root guard runs
 *  BEFORE anything else (fail-closed FOREIGN_TEAM; an unknown/foreign
 *  root is NEVER permitted — test R3). The handler arms the fence's
 *  one-shot ordinary activation permit (process-local, single-use,
 *  TTL-bounded, consumed at the awaited agent/created — NEVER at this
 *  call) and returns the closed success shape `{ rootSessionId,
 *  permitted: true }`. The permit arms NOTHING on the Team side beyond
 *  the process-local fact: NO Team ensure, NO TeamDomain mutation, NO
 *  governance, NO tool registration, NO persistence (guide §10.1 — the
 *  product invariant is "zero Team ensure / zero Team Agent side
 *  effects", not "zero team.* remote calls").
 *
 *  NOTE (Commit 2 scope): the method is HOST-SIDE only — the frozen
 *  Remote catalog (packages/remote) does not yet know
 *  `team.prepareOrdinaryOpen`, so a WIRE call fails closed with
 *  UNKNOWN_METHOD until Commit 3 extends the frozen contract. The
 *  port-level surface (the option + this port + the handler case) is
 *  Commit 2's deliverable (guide §12). */
export interface S6RemoteTeamPrepareOrdinaryOpenPort {
  /**
   * Arm the one-shot ordinary activation permit for the named owned root.
   * @param teamSessionId - the validated TeamSession (root session) id.
   * @returns the closed success shape `{ rootSessionId, permitted: true }`.
   */
  prepareOrdinaryOpen(teamSessionId: string): Promise<RemoteSafeRecord>
}
/** F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the v4-only
 *  `team.resolveControl` port (the production async mirror of the frozen
 *  `RemoteTeamResolveControlPort`). TEAM-SCOPED like `team.admitInitialWork`:
 *  the bound-root guard runs BEFORE anything else (fail-closed
 *  FOREIGN_TEAM). The wire params carry NO caller/role/principal fields
 *  (adjudication U3) — the host derives the human principal from the
 *  T12-B4 trusted principal seam (the connection-gate authority basis;
 *  the single authenticated operator) and passes it HERE, stamped:
 *  `caller` is host-derived, never a client claim. The port drives the
 *  host's `resolveControl` option (the existing durable control service,
 *  A25 — `CONTROL_RESOLVER_ROLES` + the durable exactly-once semantics
 *  UNCHANGED; this port is the command surface, not a second authority)
 *  and passes the service's closed CONTROL_* failures through unmapped
 *  (invariant 4b) — NEVER a silent success, never a default decision. */
export interface S6RemoteTeamResolveControlPort {
  /**
   * Resolve one pending control request (allow / deny) as the derived
   * human principal.
   * @param teamSessionId - the validated TeamSession (root session) id.
   * @param requestId - the validated opaque control request id.
   * @param decision - the frozen decision (`allow` / `deny`).
   * @param note - the decider's free-form note (1..2048), or `undefined`.
   * @param caller - the HOST-DERIVED ActionCaller (the T12-B4 seam; the
   *   v4 branch stamps `{ kind: 'human', humanId: <owned teamSessionId> }`
   *   — never a client claim).
   * @returns the durable decision record (lossless JSON).
   */
  resolveControl(
    teamSessionId: string,
    requestId: string,
    decision: 'allow' | 'deny',
    note: string | undefined,
    caller: ActionCaller,
  ): Promise<RemoteSafeRecord>
}
/** Port 4/12 — the whole-projection observation (`team.getProjection`). */
export interface S6RemoteProjectionPort {
  project(teamSessionId: string): Promise<RemoteSafeRecord>
}
/** Port 5/12 — the durable ledger behind the D-5 slicer (`team.getLedgerPage`). */
export interface S6RemoteLedgerPort {
  listEntries(teamSessionId: string): Promise<readonly RemoteLedgerEntryValue[]>
  countEntries(teamSessionId: string): Promise<number>
}
/** Port 6/12 — member admission over the TeamRuntime facade (`member.*`). */
export interface S6RemoteAdmissionPort {
  performAction(
    request: S6RemoteAdmissionRequest,
    caller: ActionCaller,
  ): Promise<TeamRuntimeActionOutcome>
}
/** Port 7/12 — member lifecycle over the LifecycleService (`member.*`). */
export interface S6RemoteLifecyclePort {
  archive(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>
  restore(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>
  dispose(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>
}
/** Port 8/12 — governance overrides over the mutation admission (`override.*`). */
export interface S6RemoteOverridePort {
  get(
    teamSessionId: string,
    capability: string,
    scope?: 'team' | 'instance',
    targetInstanceId?: string,
  ): Promise<RemoteSafeRecord | null>
  set(request: S6RemoteOverrideSetRequest, caller: ActionCaller): Promise<RemoteSafeRecord>
  reset(request: S6RemoteOverrideResetRequest, caller: ActionCaller): Promise<{ readonly removed: boolean }>
  /** PR4 ROUND 5 (FIX-2b): the permission grant/revoke lane (v7-only
   *  `override.mutatePermission`); authority from the host-derived caller,
   *  file rules canonicalized server-side at the TARGET member basis. */
  mutatePermission(
    request: S6RemotePermissionMutateRequest,
    caller: ActionCaller,
  ): Promise<RemoteSafeRecord>
  /** alpha.3 PR5 (ROOT BLOCK-1): the permission overlay READ pair (v7-only
   *  `override.getPermission`) — the current authority + audit history for
   *  one exact (team, member) pair through the root-assembled append-
   *  narrowed read projection. Wire-seam access gate (operator / Leader /
   *  member-self); pure read, never an authorization input. */
  getPermission(
    request: { readonly teamSessionId: string; readonly memberInstanceId: string },
    caller: ActionCaller,
  ): Promise<RemoteSafeRecord>
}
/** Port 9/12 — the TeamSession PolicyState over the mutation service (`policyState.*`). */
export interface S6RemotePolicyStatePort {
  read(teamSessionId: string): Promise<RemoteSafeRecord>
  switchState(request: S6RemotePolicyStateSwitchRequest, caller: ActionCaller): Promise<RemoteSafeRecord>
}
/** Port 10/12 — the durable compatibility state over the prober (`compatibility.*`). */
export interface S6RemoteCompatibilityPort {
  current(teamSessionId: string): Promise<RemoteSafeRecord>
  acknowledge(teamSessionId: string, requirementId: string, caller: ActionCaller, note?: string): Promise<RemoteSafeRecord>
  probe(teamSessionId: string, trigger: string): Promise<RemoteSafeRecord>
}
/** Port 11/12 — start-a-team-from-here over the handoff service (`handoff.*`). */
export interface S6RemoteHandoffPort {
  prepareSource(sourceSessionId: string): Promise<RemoteSafeRecord>
  start(sourceSessionId: string, requestToken: string, staged?: RemoteSafeRecord): Promise<RemoteSafeRecord>
}
/** Port 12/12 — the read-only legacy inspection (`legacy.inspect`). */
export interface S6RemoteLegacyPort {
  inspect(dshHome: string, workspaceCwd?: string, projectDir?: string): Promise<RemoteSafeRecord>
}

/** The sixteen production ports (the frozen twelve + the T12-V16 messaging
 *  coordinator port + the two TCM vNext §15.6 create-flavor ports + the
 *  D1 remote-contract-v3 `team.listRoots` port). */
/**
 * A4-PR6 §6.B (contract v8) — the intervention-plane read/verb seam of the
 * production ports. The `caller` is ALWAYS the derived principal (never a
 * client claim); the wire params carry no actor field. `list`/`get` return
 * items ALREADY validated through the remote package's closed-shape law;
 * the verb arms return only the closed receipt cell.
 */
export interface S6RemoteInterventionPort {
  list(request: {
    readonly teamSessionId: string
    readonly caller: ActionCaller
  }): Promise<readonly RemoteSafeRecord[]>
  get(request: {
    readonly teamSessionId: string
    readonly caller: ActionCaller
    readonly interventionId: string
  }): Promise<RemoteSafeRecord>
  act(request: {
    readonly teamSessionId: string
    readonly caller: ActionCaller
    readonly interventionId: string
    readonly action: string
    readonly note?: string
  }): Promise<{ readonly outcome: string }>
  permissionAdministration(request: {
    readonly teamSessionId: string
    readonly memberInstanceId?: string
  }): Promise<RemoteSafeRecord>
}

/**
 * A4-PR7 W1 (remote contract v9) — the port behind
 * `team.listCorruptControlLegs`: the bound-root-guarded READ of the
 * control service's `listControlState().corruptLegs` echo (the strict
 * reader's refusal list). The port READS the ONE authority's already
 * built records — it re-reads, re-parses, re-judges and attributes
 * nothing (RULING 5-B: visibility only, never a gate). The closed wire
 * projection + list bound run in the shared
 * `corruptControlLegsValue` law (the remote handler), identical on both
 * dispatchers.
 */
export interface S6RemoteCorruptControlLegsPort {
  listCorruptLegs(request: {
    readonly teamSessionId: string
  }): Promise<{ readonly corruptLegs: readonly ControlCorruptLegRecord[] }>
}

export interface S6RemotePorts {
  readonly catalog: S6RemoteCatalogPort
  readonly intent: S6RemoteIntentPort
  readonly teamCreateEmbeddedWork: S6RemoteTeamCreateEmbeddedWorkPort
  /** TCM vNext §15.6 (G1) — the v2 workspace-aware `team.create` port. */
  readonly teamCreateWorkspace: S6RemoteTeamCreateWorkspacePort
  /** TCM vNext §15.6 (G1) — the v2-only `team.admitInitialWork` port. */
  readonly teamAdmitInitialWork: S6RemoteTeamAdmitInitialWorkPort
  /** D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
   *  `team.listRoots` port (the durable root ownership list). */
  readonly teamRoots: S6RemoteTeamRootsPort
  /** D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
   *  `team.ensureRootLive` port (D1: fails closed typed; D2: the live
   *  glue's Team-mode ensure). */
  readonly teamEnsureRootLive: S6RemoteTeamEnsureRootLivePort
  /** C1 (restart-recovery, guide §10.2) — the host-side
   *  `team.prepareOrdinaryOpen` port (the D3 ordinary-mode one-shot
   *  activation permit; host-side only until Commit 3 extends the
   *  frozen Remote catalog). */
  readonly teamPrepareOrdinaryOpen: S6RemoteTeamPrepareOrdinaryOpenPort
  /** F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the v4-only
   *  `team.resolveControl` port (the human control-resolution command). */
  readonly teamResolveControl: S6RemoteTeamResolveControlPort
  readonly projection: S6RemoteProjectionPort
  readonly ledger: S6RemoteLedgerPort
  readonly admission: S6RemoteAdmissionPort
  readonly lifecycle: S6RemoteLifecyclePort
  readonly override: S6RemoteOverridePort
  readonly policyState: S6RemotePolicyStatePort
  readonly compatibility: S6RemoteCompatibilityPort
  readonly handoff: S6RemoteHandoffPort
  readonly legacy: S6RemoteLegacyPort
  /** A4-PR6 §6.B (contract v8): the governance read/verb seam. */
  readonly intervention: S6RemoteInterventionPort
  /** T12-V16 — the P6-T3 messaging coordinator behind `member.send`:
   *  facade admission + LIVE delivery at admission time (the window-latch
   *  fix; t12v-finding-360s-first-turn.md). The bound-root guard lives in
   *  the port (fail-closed FOREIGN_TEAM on a foreign teamSessionId). */
  readonly messaging: S6RemoteMessagingPort
  /** team-view-sync-complete (remote contract v6) — the v6-only
   *  `team.getReadState` port: resolves ONE DSH session's durable Team
   *  affiliation + the owning TeamSession's durable generation from the
   *  host's own TeamDomain (fail-closed: a storage/integrity failure
   *  throws typed and never degrades to a `none` answer). NO bound-root
   *  guard — the query addresses a SESSION, not a team (the session may
    *  be ordinary). The port answers the DURABLE-ONLY value (no
   *  `liveToken` cell — PR #35 follow-up: the dispatcher merges
   *  the SAME live-token closure the v6 projection derives from
   *  its snapshot onto the team relations and `null` onto a `none`
   *  answer; a team relation whose token cannot be computed fails
   *  the read typed, never with a null token). */
  readonly teamReadState: S6RemoteReadStatePort
  /** team-view-sync-complete (remote contract v6) — the semantic-live-
   *  state token port serving the LIGHTWEIGHT `team.getReadState` probe
   *  (PR #35 second follow-up P0-2: the v6 PROJECTION no longer calls
   *  this port — its token is computed from the same snapshot's
   *  projection members, so the probe stays projection-free). A
   *  deterministic opaque string over the sorted
   *  `{instanceId, residency}` pairs — no clock facts, frozen decisions
   *  3 + 7. */
  readonly liveToken: S6RemoteLiveTokenPort
  /** A4-PR7 W1 (remote contract v9) — the v9-only
   *  `team.listCorruptControlLegs` port: the corrupt-leg VISIBILITY read
   *  over the control service's `listControlState().corruptLegs`
   *  (bound-root guarded; unwired host → the typed `internal-error`
   *  refusal, NEVER a silently empty report — an empty list must mean
   *  "the strict reader refused nothing", not "nobody was listening"). */
  readonly teamControlCorruption: S6RemoteCorruptControlLegsPort
}

/** The P6-T3 messaging coordinator port (T12-V16). */
export interface S6RemoteMessagingPort {
  sendTeamMessage(request: SendTeamMessageRequest): Promise<SendTeamMessageOutcome>
}

/** The v6 read-state port (team-view-sync-complete). */
export interface S6RemoteReadStatePort {
  /** Resolve one session's durable read-state (the closed value; `null`
   *  cells typed). Throws typed on any storage/integrity failure
   *  (fail-closed pass-through, invariant 4b). */
  readState(sessionId: string): Promise<SessionReadStateDurableValue>
}

/** The v6 live-token port (team-view-sync-complete). */
export interface S6RemoteLiveTokenPort {
  /** Compute one team's deterministic live token (a non-empty opaque
   *  string) for the LIGHTWEIGHT `team.getReadState` probe (the v6
   *  projection computes its own token from the same snapshot's
   *  projection members — PR #35 second follow-up P0-2). Throws typed
   *  on any storage failure (fail-closed: a team relation's read-state
   *  without its token cell is impossible). */
  token(teamSessionId: string): Promise<string>
}

// --- the construction inputs ------------------------------------------------------------

/** The root-binding surface the `team.create` port drives. */
export interface S6RootBindingPort {
  bindFresh(input: FreshRootBindingInput): Promise<RootBindingResult>
  rehydrateCold(input: ColdRootBindingInput): Promise<RootBindingResult>
}

/** The construction inputs of the S6 remote surfaces (all injected). */
/**
 * BP-G (issue #2 blueprint-loading, plan §12.2) — the in-process
 * read-only boot readiness state of the team runtime: `starting` (the
 * root is constructed and the remote route is mounted, the live boot has
 * not settled yet), `ready` (the live boot settled), `failed` (the live
 * boot rejected — the route STAYS registered; the state is terminal for
 * this process's lifetime: no automatic retry, no re-boot).
 */
export type RemoteReadiness = 'starting' | 'ready' | 'failed'

/**
 * ISSUE #823 (round 132) — the denyable tool surface the AUTHORING check
 * validates `builtinToolDeny` against. It is the surface the host's
 * `tools.restrict({ deny })` accepts: the global tools ∪ the agent scope's
 * ancestor (preset) names. `scopeOnly` names are visible on an agent but are
 * its OWN-scope registrations (not restrictable); `complete: false` means no
 * agent/preset scope has been observed yet, so the authoring check must
 * refuse rather than guess.
 */
export interface DenyableToolSurfaceObservation {
  readonly denyable: ReadonlySet<string>
  readonly scopeOnly: ReadonlySet<string>
  readonly complete: boolean
  /** Round 169: provenance of a declared (pre-agent) preset standing-scope observation. */
  readonly source?: 'declared'
  /** Round 169: per-role declared surfaces (`leader` / `member`). */
  readonly roles?: Readonly<Record<string, DenyableToolSurfaceObservation>>
}

/** ISSUE #823 (round 132) — the typed cause attached to a failed readiness. */
export interface RemoteReadinessFailure {
  readonly code: string
  readonly detail: string
}

/**
 * BP-G (issue #2 blueprint-loading, plan §12.2) — the methods the
 * readiness gate does NOT refuse while the state is not `ready`: the
 * read-only catalog queries. They depend only on the Blueprint source
 * authority + the opened domain — never on the live boot outcome (the
 * whole point of the mount-before-boot reorder is that a failed live
 * boot leaves them servable — the 405 symptom the repair removes).
 * Every other closed contract method is refused with the frozen
 * `internal-error` failure envelope (no new wire code, no protocol
 * bump, plan §12.3).
 */
export const REMOTE_READINESS_INDEPENDENT_METHODS: ReadonlySet<string> = new Set([
  'catalog.list',
  'catalog.get',
])

/**
 * R173 (issue #838) — the BOUNDED boot wait the readiness gate performs for a
 * non-catalog call that arrives while the state is still `starting`.
 *
 * WHY a wait at all: the remote route is mounted BEFORE the live boot is
 * awaited (BP-G, plan §12.1), so a GUI `team.create` issued in the first
 * moments of a host start used to be refused immediately with the frozen
 * `runtime-not-ready` envelope even though the SAME call succeeds a moment
 * later (r169 evidence: refused at boot+0ms, the same-root retry admitted at
 * boot+~1s). That made a normal boot latency look like a creation failure.
 *
 * WHY 10s: the measured boot window is sub-second to a few seconds under the
 * tag-world fleet; 10s is an order of magnitude of headroom for a loaded
 * host while still bounding a request that would otherwise hang forever.
 * The wait ends EARLY the moment the boot settles (ready OR failed), so a
 * failed boot still answers at once with its typed cause; only a boot that
 * never settles pays the full bound and then receives the UNCHANGED frozen
 * envelope (no new wire code, no protocol bump — plan §12.3).
 */
export const REMOTE_READINESS_BOOT_WAIT_MS = 10_000

export interface S6RemoteOptions {
  /** The bound root session id (this host's boot root TeamSession). */
  readonly rootSessionId: string
  /**
   * P9-S8 — the durable-ownership predicate over TeamSession roots: the
   * roots this host durably owns (a TeamSession record exists for the id).
   * The bound-root guard accepts the bound root AND any owned root, so a
   * team created after boot through the public remote creation faces
   * (`team.create` / `handoff.create`) is servable by this same remote.
   * Absent (tests, single-root fixtures): the T12 single-root semantics —
   * bound root only. Genuinely foreign TeamSession ids are rejected either
   * way (fail-closed; CR-4 — the browser payload still cannot self-appoint
   * authority; ownership is host-owned durable state, never a claim).
   */
  readonly isOwnedRoot?: (teamSessionId: string) => boolean
  /**
   * P9-S8 — the host default workspace (the row config): a team created
   * through this remote inherits it on its fresh bind (the team's
   * `defaultWorkspace` — inherited by its members; the projection fold
   * resolves the effective workspace against it). Absent: the created
   * team carries no default workspace.
   */
  readonly defaultWorkspace?: string
  /**
   * T1.4-B (U5/T1-B strict, CF2 entry 2) — the authoritative host
   * row-config environment facts: the SAME injected source the
   * post-creation admission gate consumes (the production root passes
   * its fresh-read fact source over `config.environmentFacts — the very
   * source the prober / authority / runtime wiring reads).
   *
   * PF-1 fix (2026-09-30, adjudicated product defect) — the source is
   * PER-BLUEPRINT: `intent.probe` calls it with the RESOLVED requested
   * blueprint, and the host resolves the live provider against THAT
   * blueprint's team requirements (the same seam the per-root
   * compatibility prober and the admission gates consume). Pre-fix this
   * was a boot-blueprint-scoped thunk: on a multi-blueprint host (boot
   * blueprint ≠ requested blueprint) the feed was mis-scoped and a
   * configured + healthy live server probed as a spurious FATAL,
   * breaking the frozen INV-9.4 two-worlds identity. A legacy
   * no-argument thunk remains assignable (it ignores the blueprint —
   * byte-identical on a single-blueprint host / factory world).
   *
   * `intent.probe` merges these with the caller's wire facts under the
   * strict U5 rule ({@link mergeProbeEnvironmentFacts}): the caller
   * contributes ONLY the `persona` domain (the selected preset — user
   * intent); every other domain is taken exclusively from these host
   * facts (caller capability claims are discarded, not overridden —
   * the fact-forgery hole closed). Absent (factory / test worlds
   * without the host entry): the capability world is EMPTY — the
   * merge still applies, so a caller claim can NEVER substitute for a
   * host fact (fail-closed, the same direction the admission gate
   * fails when its facts source is empty; INV-9.4: missing required
   * facts remain fail-closed — the observation is completed, the
   * verdict is never weakened).
   */
  readonly environmentFacts?: (
    blueprint: TeamBlueprint,
  ) => Promise<readonly EnvironmentFact[]>
  /**
   * D-3 (2026-09-30, adjudicated product semantics — fail-closed
   * PENDING) — the PER-BLUEPRINT FULL-RESOLUTION live read: the atomic
   * pair of the 3-state observations and the 2-state feed of ONE
   * `resolveFacts` call (the same seam the admission gates consume).
   *
   * When PRESENT, `intent.probe` reads the host facts from THIS port and
   * drops the SEED-FILLED facts of every REQUIRED requirement whose live
   * observation is `unknown` AND IN-FLIGHT ({@link dropSeedFilledPendingFacts}
   * — the ONE shared classifier predicate, the PF-2 tri-state, 2026-09-30
   * option A): the engine then reports a missing required fact (FATAL),
   * so the probe BLOCKS with BLOCKED_FATAL — the faithful, STRICTER
   * prediction of the post-creation gate's typed PENDING block (the
   * probe's wire verdict is the engine's 2-state vocabulary; INV-9.4
   * "complete the observation, not weaken the verdict" — strict is the
   * documented safe direction; plan §C.3 禁止 false OPEN + E.3). A
   * NEVER-OBSERVED required unknown (no fiber / pending slot / failed
   * slot on ANY live session — the first-create bootstrap window) is NOT
   * dropped: the probe consumes the seed truth exactly as the gate does
   * (seed available `true` → OPEN, `false`/absent → FATAL — the PF-2
   * first-create bootstrap exemption; probe == gate, INV-9.4 RESTORED AND
   * MAINTAINED — the probe no longer diverges from the gate in the
   * never-observed world that was the pre-fix mcp-domain FATAL/OPEN
   * split). The `persona` domain is NEVER touched (U5 caller-only persona
   * merge FROZEN — T1.4-B).
   *
   * When ABSENT (legacy wiring / factory worlds): the facts-only
   * `environmentFacts` port stands, byte-identical (the PENDING rule is
   * off — no live 3-state observations ⇒ no pending materialization).
   */
  readonly environmentFactsRead?: (
    blueprint: TeamBlueprint,
  ) => Promise<RequirementFactsResolution>
  /**
   * TCM vNext §15.5 (M2) — the narrow workspace attach port (the host
   * entry's closure over the hard-injected public `workspaceRegistry`
   * service). A v2 `team.create` carrying `workspace` resolves it through
   * this port BEFORE any durable effect and attaches the materialized
   * root session to it AFTER the bind + the Root agent start (plan §2.2).
   * Absent (factory worlds without the host entry): a v2 create carrying
   * `workspace` fails closed with the typed TEAM_CREATE_WORKSPACE_NOT_FOUND
   * (the path cannot be resolved without the registry).
   */
  readonly workspaceAttach?: WorkspaceAttachPort
  /**
   * TCM vNext §15.8 (M3) — the Root initial-work closure:
   * `withTeamLock` (the root's shared coordination chains) →
   * `enforceCompatibilityGate` (the existing single compatibility
   * authority, INSIDE the lock) → `executeRootInitialWorkLocked` (the
   * two-fact scanner + strategy). The ONE authority both Root initial-work
   * paths call: the v1 `team.create`'s `initialWork` and the v2
   * `team.admitInitialWork` command (plan §15.4 — the v1 create's initial
   * work re-routes through the same strategy; never the generic Member
   * follow-up). Absent (a live glue without the `deliverRootWork` port):
   * both paths fail closed with the typed TEAM_CREATE_ROOT_WORK_UNAVAILABLE
   * before any durable effect.
   */
  readonly admitRootInitialWork?: AdmitRootInitialWork
  /** The open TeamDomain repositories (the durable rows). */
  readonly repositories: TeamDomainRepositories
  /** The host blueprint catalog (the single bound blueprint). */
  readonly catalog: BlueprintCatalog
  /**
   * A4-PR7 Ruling 1 — the migration state of every identity the catalog lists, read
   * at the moment of the listing (so a caller may not cache it), which
   * `catalog.list` publishes beside each revision.
   *
   * Optional AT THIS LEVEL ONLY, because the factory root has no authority to ask;
   * `root.ts` always supplies it — from the live authority where there is one, from
   * its own classified anchor where there is not. Absent, the payload answers
   * `unreadable` for everything, and NEVER guesses `current`: guessing is the
   * defect this ruling deletes, so the cost of dropping this wiring is a catalog
   * that shouts, not one that shrugs.
   */
  readonly catalogMigrationStates?: () => readonly S6CatalogMigrationState[]
  /** The bound blueprint (policy-state closed set, template quota). */
  readonly blueprint: TeamBlueprint
  /** The bound leader's instance id (the leader authority). */
  readonly leaderInstanceId: string
  /** The projection service (durable source + the S6 overlay). */
  readonly projection: ProjectionService
  /** The TeamRuntime action facade (the ONLY admission authority). */
  readonly runtime: TeamRuntime
  /** The lifecycle service (the ONLY lifecycle authority). */
  readonly lifecycle: LifecycleService
  /**
   * pre-alpha3 PR-A (ADR-03) — the SINGLE governance mutation authority
   * (durable `overrides` + the PolicyState transitions): override.set /
   * override.reset / policyState.set route through it — serialized on
   * the shared per-team chain, the write-time envelope + external hard
   * checks applied, the durable write committed BEFORE the ack. The
   * forked remote-side paths (direct slot scan + admission glue + direct
   * reset delete) are gone.
   */
  readonly governance: GovernanceMutationService
  /**
   * PR4 ROUND 5 (FIX-2b): the permission mutation lane behind
   * `override.mutatePermission` — root wires it to the SAME governance
   * service the Leader tool + the in-process entries use (ONE authority).
   * Absent = the method refuses typed (zero write).
   */
  readonly permission?: {
    readonly mutatePermission: (
      mutationArgs: Record<string, unknown>,
    ) => Promise<Record<string, unknown>>
    /** alpha.3 PR5 (ROOT BLOCK-1): the permission overlay READ seam — the
     *  root-assembled, append-NARROWED read projection over the SAME shared
     *  durable overlay port (current authority + audit history for one
     *  exact (team, member) pair). Purely read: never consulted by
     *  execution/authorization (ADR §9), and the projection type has no
     *  append member — the seam cannot write even by accident. Absent =
     *  the method refuses typed (zero read, zero write). */
    readonly getPermission?: (
      teamSessionId: string,
      memberInstanceId: string,
    ) => Promise<Record<string, unknown>>
    /** ROUND 7 (parent item 3): canonicalize a CLOSED structured exec intent
     *  into the EXACT execution fingerprint (the same canonicalizer the
     *  pre-execute plane uses). Absent = exec-intent rules refuse typed. */
    readonly canonicalizeExecIntent?: (
      teamSessionId: string,
      targetInstanceId: string,
      intent: S6RemotePermissionExecIntent,
    ) => Promise<string>
  }
  /** PR4 ROUND 5 (FIX-2b): the server-side fs canonicalizer (the same seam
   *  the authority facts + the grant tool share). Absent = file rules
   *  refuse typed. (ROUND 7: there is no longer any client-supplied
   *  fingerprint passthrough — exec scope canonicalizes through
   *  permission.canonicalizeExecIntent.) */
  readonly permissionCanonicalize?: (path: string, cwd: string) => Promise<string>
  /** The mutation store's transition rows (the durable PolicyState read). */
  readonly mutationTransitions: (teamSessionId: string) => readonly PolicyStateTransitionRecord[]
  /** The override record identity source (the durable `overrides` rows). */
  readonly overrideRecords: (rootSessionId: string) => readonly RemoteSafeRecord[]
  /** The root binding (fresh + cold). */
  readonly rootBinding: S6RootBindingPort
  /**
   * The per-TeamSession compatibility prober factory (the ONLY
   * compatibility authority, addressed per root). The remote
   * compatibility.* methods resolve the addressed TeamSession FIRST
   * (assertBoundRoot) and then read/probe/acknowledge through the
   * prober that OWNS that root's generation line — never the boot
   * root's prober. The production root supplies a lazily-created,
   * per-root prober bound to the root's OWN bound blueprint snapshot
   * (boundBlueprintFor), serialized on that root's shared
   * coordination chain (withTeamLock). The FULL prober (incl. the
   * new-work gate) stays host-internal — the remote surface never
   * admits work (it consumes only current / probe / acknowledge).
   */
  readonly compatibilityFor: (teamSessionId: string) => S6RemoteCompatibilityOperations
  /** The handoff service (the ONLY handoff authority). */
  readonly handoff: HandoffService
  /**
   * The handoff prepare source producer (P8-S7-R4 A28 un-wiring): the
   * EXACTLY-ONE canonical surface freeze + the one-shot NON-MODEL
   * deterministic digest, returned as the remote-safe `summary` payload.
   * ABSENT → `handoff.prepare` fails closed exactly as before (the S5A
   * boot world and test worlds without the DSH session read service).
   */
  readonly handoffPrepare?: (sourceSessionId: string) => Promise<RemoteSafeRecord>
  /** The frozen legacy reader's operational entry. */
  readonly legacyInspect: LegacyInspectFn
  /** The legacy home port (ABSENT in the boot world: fail-closed). */
  readonly legacyHome: LegacyHomePort | undefined
  /** The installed A32 principal derivation (the seam's `current()`). */
  readonly principal: ServerPrincipalDerivation
  /**
   * ROUND 74 (owner ruling `docs/reviews/20261122-1536.txt` §3) — the governed
   * row's per-command refusal hook. Present ONLY on a centre-configured row
   * (`root.ts` builds it from the SAME host-surface refusal point the other
   * host-surface refusals use); absent on a row that never configured the
   * centre, where the S6 plane keeps its pre-round behaviour byte-for-byte.
   *
   * The DISPATCHER — not the root, not a handler — classifies every endpoint
   * against the ONE closed table (`s6-command-classification.ts`) and calls
   * this hook for every command whose effect is agent execution BEFORE the
   * contract envelope, the params or a handler are touched. The hook records
   * the durable fact + settlement and returns the centre's admission denial;
   * the dispatcher then answers the caller with that typed code. It is never
   * consulted for a control-plane command, and it cannot widen: the surface
   * rejects, it never forwards.
   */
  readonly refuseExecutionCommand?: (method: string) => HostSurfaceDenial
  /**
   * The P6-T3 messaging coordinator (the live send path: facade admission
   * + the durable intent fact, LIVE delivery of the attributed input, the
   * confirmation fact). The `member.send` remote method routes through it
   * (T12-V16: the pre-fix admission-only facade call left every relay
   * intent undelivered until a `recoverPendingDeliveries` scan happened to
   * run — the T12 window latch of runs #5-#13).
   */
  readonly messaging: MessagingCoordinator
  /**
   * D-3 — the root (leader) agent start surface behind `team.create`:
   * starts (create-or-ensure, idempotent per rootSessionId) the real DSH
   * Agent for the created or retained root through the SAME glue port the
   * with-context handoff uses (`createRootAgent`). A fresh root has no
   * session artifact yet, so the port takes the `agents.create` path (the
   * validated handoff shape: the host owns the session — NO native root).
   * Absent (test worlds without a live glue): `team.create` fails closed
   * with a typed error — a created team must own a live leader, and a
   * remote that cannot start one must not pretend otherwise.
   */
  readonly startRootAgent?: (rootSessionId: string) => Promise<void>
  /**
   * D2 (Team D1-D6 repair v2, remote contract v3) — the Team-mode live
   * ensure behind the v3-only `team.ensureRootLive`: the live glue's
   * `ensureLiveAgent` (create-or-ensure on the persisted root WITH the
   * Team setup — A3 Q1 live-first: the upstream agent registry resolves
   * a live agent and reuses it, so a second agent under one root is
   * structurally impossible via the registry `enter()` collision).
   * Absent (test worlds without the live glue): `team.ensureRootLive`
   * fails closed with the typed TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE
   * — the same discipline as `startRootAgent` / `listRoots`. The
   * production host entry (root.ts) wires it; the port's rejections are
   * mapped by the handler onto the closed TEAM_REMOTE_TEAM_ROOT_LIVE_*
   * vocabulary (a TeamPluginError raised by the closure rethrows
   * unchanged, invariant 4a/4b).
   */
  readonly ensureRootLive?: (rootSessionId: string) => Promise<void>
  /**
   * A4-PR6 (plan §6.A) — the ONE governance-warning port: the Team-start
   * gate (consumed at EXACTLY the two `team.create` sites after the durable
   * bind and before the root start, and at `team.ensureRootLive` after the
   * fail-closed bound-root preflight), the runtime boundary observation
   * (fire-after-commit, never blocking), the warning fold for
   * `intervention.list`, and the acknowledgement plane for
   * `intervention.act` (warning arm). Assembled by the host where the ONE
   * bound-Blueprint reader lives (ADR A5-12; Ruling PR6-H) and forwarded by
   * `root.ts`. Absent (test worlds / a root without the authority facts):
   * today's behavior stands — start is ungated and the warning arms of the
   * v8 surface answer `governance-unavailable` (disclosed; the production
   * host ALWAYS wires it).
   */
  readonly governanceWarning?: GovernanceWarningService
  /**
   * A4-PR6 (plan §6.B) — the open-approval-case slice the v8 intervention
   * projection reads (the structural `InterventionControlSource` the lane
   * was designed around; satisfied by the durable ControlService). Absent →
   * `intervention.list` projects warnings only (a root without the control
   * plane is a test world).
   */
  readonly interventionControl?: InterventionControlSource
  /**
   * A4-PR7 W1 (plan W1, remote contract v9) — the corrupt-leg reader
   * behind `team.listCorruptControlLegs`: the closure returns ONLY the
   * `corruptLegs` echo of the control service's `listControlState()`
   * (root.ts assembles it from the ONE ControlService; this module
   * re-reads and re-judges NOTHING — the strict reader stays the sole
   * authority, RULING 5-B visibility-first). Absent → the read fails
   * closed with the typed `internal-error` (reason `port-unwired`) —
   * never a silently empty report.
   */
  readonly corruptControlLegs?: (
    rootSessionId: string,
  ) => Promise<readonly ControlCorruptLegRecord[]>
  /**
   * A4-PR6 — the fresh required-authority facts reader behind the
   * projection's legality law (the lane-B reader-callback ruling at the
   * wire: root.ts assembles it from the ONE ceiling-context port; this
   * module never evaluates authority itself). The caller ref rides because
   * `principalAlreadyActed` is caller-relative (spec 24.5).
   */
  readonly requiredAuthorityFacts?: (
    teamSessionId: string,
    callerRef: string,
    input: RequiredAuthorityReaderInput,
  ) => Promise<RequiredAuthorityFacts | undefined>
  /**
   * A4-PR6 §6.B — the escalate arm of `intervention.act`: the control
   * service's `escalateApprovalLeg` (the ONE authoritative entry for
   * "this leg recuses upward"; the wire never re-implements ladder
   * arithmetic — A1-2). Absent: `escalate` fails closed with the typed
   * `internal-error` (reason `port-unwired`), never a silent leg push.
   */
  readonly interventionEscalate?: (args: {
    readonly rootSessionId: string
    readonly caller: ActionCaller
    readonly requestId: string
    readonly reason?: string
  }) => Promise<RemoteSafeRecord>
  /**
   * A4-PR6 §6.B — the RICH permission-administration record behind the
   * v8-only `override.getPermissionAdministration`. The record may carry
   * whatever the permission plane holds; the s6 port STRIPS it through the
   * remote package's closed-field law before anything reaches the wire
   * (the strip is the handler law, not the caller's politeness). Absent:
   * the read fails closed with the typed `internal-error` (reason
   * `port-unwired`).
   */
  readonly permissionAdministration?: (args: {
    readonly rootSessionId: string
    readonly memberInstanceId?: string
  }) => Promise<RemoteSafeRecord>
  /**
   * C1 (restart-recovery, guide §10.2) — the one-shot ordinary activation
   * permit armer behind the host-side `team.prepareOrdinaryOpen` (the D3
   * ordinary-mode compatibility): the live glue's
   * `allowOrdinaryActivationOnce` (the fence's `permitOrdinaryOnce`
   * passthrough). The arming does NOTHING on the Team side beyond the
   * process-local permit fact — no resume, no TeamDomain mutation, no
   * governance, no tool registration, no persistence (guide §10.1).
   * Absent (test worlds without the activation fence):
   * `team.prepareOrdinaryOpen` fails closed with the typed
   * TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE — NEVER a silent
   * success (a `permitted: true` response must always have armed the
   * one-shot permit). The production host entry (root.ts) wires it.
   */
  readonly prepareOrdinaryOpen?: (rootSessionId: string) => Promise<void> | void
  /**
   * ISSUE #826 (round 137) — the PROCESS-LOCAL cold-state read behind
   * `team.prepareOrdinaryOpen`: the boot's revive accounting for ONE
   * durable Team root. A record means the boot could NOT bring that
   * root's Team identity back to life (typed COLD: the underlying cause
   * is recorded, never swallowed), so the ordinary-mode permit MUST NOT
   * be armed — arming it would demote the durable Team root to a plain
   * Session Agent and silently remove the Leader tool surface. Absent
   * (no record) = the root is LIVE or was never classified cold; the
   * ordinary-open path keeps its pre-#826 semantics byte-for-byte (the
   * C1 explicit-ordinary compatibility entry). The production host
   * entry (root.ts) wires it; a world without the port keeps the
   * pre-#826 behaviour (nothing is invented).
   */
  readonly rootColdState?: (rootSessionId: string) => S6ColdRootState | undefined
  /**
   * F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the
   * durable control-service closure behind the v4-only
   * `team.resolveControl`: resolves ONE pending control request of the
   * addressed owned root through the EXISTING control-service authority
   * (A25: `CONTROL_RESOLVER_ROLES` + the durable exactly-once decision
   * semantics — unchanged; the wire is the command surface, never a
   * second authority). The `caller` argument is HOST-DERIVED (the T12-B4
   * trusted principal seam stamps the human operator of the addressed
   * root — never a client claim; the v4 wire carries no caller fields).
   * Absent (test worlds without the control-plane wiring):
   * `team.resolveControl` fails closed with the typed
   * TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE — never a silent
   * success, never a default decision. The production host entry
   * (root.ts) wires it over the always-built A25 control service.
   */
  readonly resolveControl?: (args: {
    readonly rootSessionId: string
    readonly caller: ActionCaller
    readonly requestId: string
    readonly decision: 'allow' | 'deny'
    readonly note?: string
  }) => Promise<RemoteSafeRecord>
  /**
   * D1 (Team D1-D6 repair v2, remote contract v3) — the read-only
   * durable root ownership list behind the v3-only `team.listRoots`:
   * the host entry's closure over the already-injected TeamDomain
   * repositories (the D1 pure ownership-index module — see
   * `team-ownership-index.ts`; NO repository writes, NO agent effects).
   * Absent (test worlds without the TeamDomain wiring): `team.listRoots`
   * fails closed with the typed TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE —
   * never a silent empty list. The production host entry (root.ts)
   * wires it; a typed integrity failure raised by the closure propagates
   * unchanged through the dispatcher (invariant 4b).
   */
  readonly listRoots?: () => Promise<readonly TeamRootWireRow[]>
  /**
   * team-view-sync-complete (remote contract v6) — the durable
   * session-affiliation resolver behind the v6-only `team.getReadState`:
   * the host entry's closure over the already-injected TeamDomain
   * repositories (the pure `team-read-state.ts` module — NO repository
   * writes, NO agent effects). The TeamDomain durable rows are the SOLE
   * authority: a `none` answer rests only on a positively confirmed
   * no-affiliation, and EVERY storage/integrity failure fails closed
   * typed (the closure's TEAM_READ_STATE_* + the storage layer's
   * RECORD_INVALID / SEAM_FAILURE vocabulary — closed backing codes,
   * invariant 4b) — never a silent `none`. Absent (test worlds without
   * the TeamDomain wiring): `team.getReadState` fails closed with the
   * typed TEAM_REMOTE_TEAM_READ_STATE_PORT_UNAVAILABLE. The production
   * host entry (root.ts) wires it. The closure answers the DURABLE-ONLY
   * value (no `liveToken` cell — PR #35 follow-up: the dispatcher merges
   * the SAME live-token closure the v6 projection uses onto the team
   * relations and `null` onto a `none` answer; a team relation whose
   * token cannot be computed fails the read typed, never with a null
   * token).
   */
  readonly readState?: (
    sessionId: string,
  ) => SessionReadStateDurableValue | Promise<SessionReadStateDurableValue>
  /**
   * team-view-sync-complete (remote contract v6) — the semantic-live-
   * state token closure serving the LIGHTWEIGHT `team.getReadState`
   * probe (PR #35 second follow-up P0-2: the v6 PROJECTION no longer
   * calls this closure — it computes the token from the SAME snapshot's
   * projection members via `computeLiveTokenFromProjectedMembers`, so
   * the frame and the token are one-snapshot-consistent by
   * construction). The host entry's closure over the already-injected
   * TeamDomain member rows + the TEAM-SCOPED installed live-residency
   * overlay (the pure `live-token.ts` module — the deterministic opaque
   * string over the sorted `{instanceId, residency}` pairs; NO clock
   * facts enter the token, frozen decisions 3 + 7). Absent (test worlds
   * without the overlay wiring): a v6 `team.getReadState` team relation
   * fails closed with the typed
   * TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE (a team relation must
   * ALWAYS carry its token cell — never a null token). The production
   * host entry (root.ts) wires it.
   */
  readonly liveToken?: (teamSessionId: string) => string | Promise<string>
  /** The deterministic clock (ISO-8601). */
  readonly now: () => string
  /**
   * BP-G (issue #2 blueprint-loading, plan §12.2, optional additive): the
   * in-process read-only boot readiness getter. ABSENT (every pre-BP-G
   * world — factory roots, test worlds): the mounted dispatcher runs
   * unguarded (the legacy behavior, byte-for-byte). PRESENT: the mounted
   * dispatcher gates every closed method EXCEPT
   * REMOTE_READINESS_INDEPENDENT_METHODS (catalog.list / catalog.get) on
   * the state — a non-`ready` state answers the frozen `internal-error`
   * envelope (the route itself stays registered: the host mounts BEFORE
   * it awaits the live boot, plan §12.1; unknown endpoints are NOT
   * gated — they get the frozen UNKNOWN_METHOD either way, so the error
   * vocabulary stays state-invariant). The getter reads the CURRENT
   * state per call (the host's closure over its own state variable).
   */
  readonly readiness?: () => RemoteReadiness
  /**
   * ISSUE #823 (round 132) — the typed cause of a failed boot. Present only
   * after `readiness()` answered `failed`; the gate renders
   * `boot failed: <code> <detail>` so every refused method carries the real
   * cause instead of the pre-fix generic "not ready" sentence.
   */
  readonly readinessFailure?: () => RemoteReadinessFailure | undefined
  /**
   * ISSUE #823 (round 132) — the host's bounded re-boot entry, called once by
   * the readiness gate at the next non-catalog method while `failed`. If it
   * does not reach `ready`, the gate still refuses (BP-G unchanged: a call is
   * served only on a real `ready`).
   */
  readonly readinessRetry?: () => Promise<void>
  /**
   * R173 (issue #838) — the host's boot-settled signal: it resolves when the
   * live boot settles (readiness becomes `ready` OR `failed`). The readiness
   * gate awaits it, bounded by
   * {@link REMOTE_READINESS_BOOT_WAIT_MS}, ONLY while the state is `starting`;
   * it is never called for `ready`/`failed`. ABSENT → the pre-R173 immediate
   * refusal (legacy behavior, byte-for-byte), which is what factory/test
   * worlds without a production boot keep.
   */
  readonly readinessWait?: () => Promise<void>
  /**
   * R173 — the wait bound override (tests drive a deterministic tiny bound;
   * the production host uses the default). Must be a positive finite number.
   */
  readonly readinessWaitTimeoutMs?: number
  /**
   * ISSUE #823 (round 132) — the authoring-time denyable tool surface.
   * `intent.probe` refuses a blueprint whose `builtinToolDeny` names are not
   * denyable here with a FATAL compatibility result (the existing GUI path);
   * absent/null/`complete:false` refuses a non-empty deny with
   * `TOOL_DENY_SURFACE_UNAVAILABLE` — never a silent pass.
   */
  readonly denyableToolSurface?: () => DenyableToolSurfaceObservation | null
  /**
   * ROUND 169 (issue #838) — the LAZY async completion of the authoring-time
   * surface. `denyableToolSurface` is a synchronous read of the memory an agent
   * observation writes; on a FRESH process no agent has bound yet, so that read
   * answers null/incomplete and every deny-carrying blueprint used to be
   * refused with `TOOL_DENY_SURFACE_UNAVAILABLE` (the chicken-and-egg: the Team
   * that would create the observation could never be created). When present,
   * this hook is called ONLY while the sync read is not complete; it resolves
   * the configured preset standing scope(s) through the public
   * `agentPresets.acquireScope` seam and records the DECLARED surface. It must
   * fail closed (return null or an incomplete observation when the scope cannot
   * be read) — it never synthesises names. The registry work is deferred to
   * this probe (already async), never to row activation.
   */
  readonly ensureDenyableToolSurface?: (
    blueprint: TeamBlueprint,
  ) => Promise<DenyableToolSurfaceObservation | null>
}

// --- small local helpers ------------------------------------------------------------------

/** True for a plain (non-array, non-null) object. */
function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** A safe non-negative integer. */
function isSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

/**
 * BC-03 / R1-A — the stable logical-operation token of one creation-time
 * work admission: the content hash of the initial work's canonical JSON.
 * The work chain's token protocol (closure plan §CR2) then makes a retried
 * `team.create` carrying the SAME initial work a replay/resume (zero
 * duplicate `team-work-admitted` facts), while a different payload is a
 * distinct logical operation (a fresh admission through the same gates).
 * The token scan is root-scoped, so identical payloads on different teams
 * never collide.
 */
function initialWorkRequestToken(initialWork: RemoteSafeRecord): string {
  return `team-create:initial-work:sha256:${sha256Hex(canonicalJsonStringify(initialWork))}`
}

/** Map the derived caller to the mutation authority (server-side). */
function authorityOf(caller: ActionCaller, leaderInstanceId: string): MutationAuthority {
  if (caller.kind === 'human') return { kind: 'operator' }
  if (caller.instanceId === leaderInstanceId) return { kind: 'leader' }
  return { kind: 'member', instanceId: caller.instanceId }
}

/** Map the derived caller to the mutation actor (server-side). */
function actorOf(
  caller: ActionCaller,
  rootSessionId: string,
  leaderInstanceId: string,
): MutationActor {
  if (caller.kind === 'human') return { kind: 'human' }
  if (caller.instanceId === leaderInstanceId) return { kind: 'leader' }
  return {
    kind: 'member',
    member: { rootSessionId: rootSessionId as TeamSessionId, instanceId: caller.instanceId as InstanceId },
  }
}

/** Map a blueprint template to its wire discovery record. */
function templateToRecord(template: BlueprintTemplate): RemoteSafeRecord {
  const record: Record<string, unknown> = { templateId: template.templateId, persona: template.persona }
  if (template.displayName !== undefined) record['displayName'] = template.displayName
  if (template.description !== undefined) record['description'] = template.description
  if (template.modelPreference !== undefined) record['modelPreference'] = template.modelPreference
  if (template.contextPolicy !== undefined) record['contextPolicy'] = template.contextPolicy
  return record as RemoteSafeRecord
}

/** Map a resolved blueprint to its wire discovery record. */
function blueprintToRecord(blueprint: TeamBlueprint): RemoteSafeRecord {
  const record: Record<string, unknown> = {
    schemaVersion: blueprint.schemaVersion,
    blueprintId: blueprint.blueprintId,
    revision: blueprint.revision,
    contentHash: blueprint.contentHash,
    leader: templateToRecord(blueprint.leader),
    members: [...blueprint.members.map((template) => templateToRecord(template))],
    requirements: [
      ...blueprint.requirements.map((requirement) => ({
        domain: requirement.domain,
        name: requirement.name,
        optional: requirement.optional,
      })),
    ],
    policyStates: [
      ...blueprint.policyStates.map((state) => {
        const stateRecord: Record<string, unknown> = { id: state.id, fields: [...state.fields] }
        if (state.description !== undefined) stateRecord['description'] = state.description
        return stateRecord
      }),
    ],
  }
  if (blueprint.displayName !== undefined) record['displayName'] = blueprint.displayName
  if (blueprint.description !== undefined) record['description'] = blueprint.description
  if (blueprint.quotas !== undefined) {
    const quotaOf = (quota: { maxInstances?: number; maxConcurrent?: number } | undefined) =>
      quota === undefined
        ? null
        : {
            maxInstances: quota.maxInstances ?? null,
            maxConcurrent: quota.maxConcurrent ?? null,
          }
    record['quotas'] = {
      team: quotaOf(blueprint.quotas.team),
      members: quotaOf(blueprint.quotas.members),
    }
  }
  return record as RemoteSafeRecord
}

/**
 * ROUND 83 — the work-delivery seam preflight. A work-delivery command is SERVED on a governed row,
 * so its absence is not the round-74 refusal: it is a row that did not wire the delivery port. It
 * fails closed with the existing host-surface wire code and a `reason` that names the missing seam,
 * BEFORE any claim read, parameter use or durable write.
 *
 * @param command - the S6 command being served (for the message and the durable-facing detail).
 * @param seam - the port the command's handover requires.
 */
function requireWorkDeliverySeam (command: string, seam: unknown): void {
  const present =
    seam !== undefined &&
    seam !== null &&
    (typeof seam === 'object' || typeof seam === 'function') &&
    Object.keys(seam as object).length > 0
  if (present) return
  throw new TeamPluginError(
    S6_WORK_DELIVERY_SEAM_CODE,
    `${command} is a work-delivery command and this row wires no delivery seam for it — the command is not available through this management plane (it would have to execute, and the plane never executes)`,
    { reason: 'work-delivery-seam-unwired', command },
  )
}

/** The durable effect sequence of an admission outcome (the frozen rule, verbatim). */
function admissionEffectSequence(outcome: Record<string, unknown>): number | undefined {
  const effect = outcome['effect']
  if (effect === null || typeof effect !== 'object' || Array.isArray(effect)) return undefined
  const effectRecord = effect as Record<string, unknown>
  let candidate: unknown
  switch (typeof effectRecord['kind'] === 'string' ? effectRecord['kind'] : '') {
    case 'fact-recorded':
    case 'work-admitted':
    case 'lifecycle-changed':
      candidate = effectRecord['sequence']
      break
    case 'member-activated':
      candidate = effectRecord['ledgerSequence']
      break
    default:
      return undefined
  }
  if (typeof candidate === 'number' && Number.isSafeInteger(candidate)) {
    return candidate
  }
  return undefined
}

/** One ledger entry from a durable row (the frozen wire shape, field-by-field). */
function ledgerEntryWire(record: Record<string, unknown>): RemoteLedgerEntryValue {
  const schemaVersion = record['schemaVersion']
  const sequence = record['sequence']
  const rootSessionId = record['rootSessionId']
  const factType = record['factType']
  const payload = record['payload']
  const createdAt = record['createdAt']
  if (!isSafeInt(schemaVersion)) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      `durable ledger entry carries a malformed schemaVersion (${String(schemaVersion)})`,
      { reason: 'malformed-schema-version' },
    )
  }
  if (!isSafeInt(sequence) || sequence < 1) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      `durable ledger entry carries a malformed sequence (${String(sequence)})`,
      { reason: 'malformed-sequence' },
    )
  }
  if (typeof rootSessionId !== 'string' || rootSessionId.length === 0) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      'durable ledger entry carries a malformed rootSessionId',
      { reason: 'malformed-root-session-id' },
    )
  }
  if (typeof factType !== 'string' || factType.length === 0) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      'durable ledger entry carries a malformed factType',
      { reason: 'malformed-fact-type' },
    )
  }
  if (!isPlainRecord(payload)) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      'durable ledger entry carries a malformed payload',
      { reason: 'malformed-payload' },
    )
  }
  if (typeof createdAt !== 'string' || createdAt.length === 0) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.LEDGER_ENTRY_MALFORMED,
      'durable ledger entry carries a malformed createdAt',
      { reason: 'malformed-created-at' },
    )
  }
  const operationId = record['operationId']
  return {
    schemaVersion,
    sequence,
    rootSessionId,
    factType,
    payload: payload as RemoteSafeRecord,
    operationId: operationId === undefined ? null : (operationId as string),
    createdAt,
  }
}

/**
 * The durable PolicyState read (the ledger's transition rows).
 *
 * pre-alpha3 PR-B (plan §B.2): the remote read reports the COMMITTED
 * state — the last durable transition in COMMIT order (or the default
 * state when the ledger is empty). The production step clock is retired
 * as a decision source (the legacy step fields keep parse/display only):
 * the pinned (requested 0 / effective 1) stamp is a record field, and the
 * client reads back the state it committed.
 */
function policyStateReadOf(
  transitions: readonly PolicyStateTransitionRecord[],
): PolicyStateView {
  return committedPolicyState(transitions).state
}

/** The compatibility verdict of one durable state record (defensive read). */
function compatibilityCurrentOf(state: Record<string, unknown>): RemoteSafeRecord {
  const status = state['status']
  const fingerprint = state['fingerprint']
  const generation = state['generation']
  const computedAt = state['computedAt']
  const outcomes = state['outcomes']
  if (
    typeof status !== 'string' ||
    typeof fingerprint !== 'string' ||
    !isSafeInt(generation) ||
    typeof computedAt !== 'string' ||
    !isPlainRecord(outcomes)
  ) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
      'the durable compatibility state is structurally malformed',
      { reason: 'malformed-state' },
    )
  }
  const counts = outcomes['counts']
  if (
    !isPlainRecord(counts) ||
    !isSafeInt(counts['pass']) ||
    !isSafeInt(counts['warning']) ||
    !isSafeInt(counts['fatal']) ||
    !isSafeInt(counts['unackedWarning']) ||
    !isSafeInt(counts['staleAcknowledgement'])
  ) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
      'the durable compatibility state carries a malformed counts block',
      { reason: 'malformed-counts' },
    )
  }
  return {
    status,
    environmentFingerprint: fingerprint,
    generation,
    recordedAt: computedAt,
    counts: {
      pass: counts['pass'],
      warning: counts['warning'],
      fatal: counts['fatal'],
      unackedWarning: counts['unackedWarning'],
      staleAcknowledgement: counts['staleAcknowledgement'],
    },
    // ISSUE #825: the compatibility-visible statement (additive; the verdict's
    // status/counts are untouched — a notice is never a verdict weakening).
    notices: compatibilityNoticesOf(outcomes) as unknown as RemoteSafeRecord[],
  }
}

// --- T1.4-B the strict probe/gate fact merge (U5 / T1-B, CF2 entry 2) -----------------------

/**
 * T1.4-B (U5/T1-B strict, CF2 entry 2) — the strict probe/gate fact
 * merge (INV-9.4: the probe and the admission gate evaluate the SAME
 * world — "complete the observation, never weaken the verdict"):
 *
 * - every domain EXCEPT `persona` comes exclusively from the host
 *   row-config facts — the same injected source the post-creation
 *   admission gate consumes. The caller's capability claims (any
 *   non-persona fact on the wire) are DISCARDED: the wire channel
 *   cannot self-attest the environment (the fact-forgery hole closed —
 *   a caller claiming `mcpServer/X available: true` against an
 *   unavailable host row changes nothing, and a caller denying an
 *   available host capability changes nothing either; CR-4 discipline:
 *   a claim is input, never authority);
 * - the `persona` domain is driven by the caller's selected preset
 *   (the explicit user intent): the row's persona fact is the
 *   deployment default and yields to the explicit selection. When the
 *   two diverge against a required persona, the probe is strictly
 *   STRICTER than the gate (it refuses a creation the gate would
 *   admit) — the documented safe direction (U5 nuance); the §7.4
 *   complete:true preset-conflict semantics are untouched. A caller
 *   without persona facts sees an EMPTY persona world (fail-closed —
 *   identical to the pre-T1.4 pure-caller evaluation).
 *
 * The merge never creates a duplicate (domain, subject) pair across the
 * two halves (persona subjects come from the caller only; every other
 * subject from the host only), so the engine's duplicate-fact
 * validation fires on the merged world exactly as it fired pre-T1.4 on
 * the caller's own list — the wire validation behavior is unchanged.
 *
 * Pure: no I/O, no mutation (returns a new array; the inputs —
 * deep-frozen domain facts — are never touched).
 *
 * @param hostFacts - the authoritative host row-config facts.
 * @param callerFacts - the caller's (already-validated) wire facts.
 * @returns the merged environment fact list for the probe evaluation.
 */
export function mergeProbeEnvironmentFacts(
  hostFacts: readonly EnvironmentFact[],
  callerFacts: readonly EnvironmentFact[],
): readonly EnvironmentFact[] {
  return [
    ...callerFacts.filter((fact) => fact.domain === 'persona'),
    ...hostFacts.filter((fact) => fact.domain !== 'persona'),
  ]
}

// --- the port builders ---------------------------------------------------------------------

/**
 * Build the thirteen production remote ports over the host's owned roots
 * (the bound root + any TeamSession root the host durably owns — P9-S8:
 * teams created after boot through `team.create` / `handoff.create` are
 * servable by this same remote; the frozen twelve + the T12-V16 messaging
 * coordinator port).
 *
 * Every port asserts the bound-root guard first (the foreign-team guard —
 * the A32 seam re-asserts it for the claim-carrying methods; the other
 * methods assert it here, so NO team-scoped remote method can address a
 * TeamSession this host does not own). Every authority call goes to the runtime facade; the
 * ports themselves perform no repository writes except the single
 * `override.reset` deletion of the ADDRESS-RESOLVED record (the reset
 * authority: the admission's identity resolution + the durable delete —
 * the mutation admission is the set authority, the delete is the
 * audit-preserving revoke the frozen contract names).
 * @param options - the root-bound inputs.
 * @returns the thirteen ports.
 */
export function createS6RemotePorts(options: S6RemoteOptions): S6RemotePorts {
  const { rootSessionId, repositories, catalog, blueprint, leaderInstanceId, isOwnedRoot } = options

  /** The bound-root guard's acceptance: the bound root OR a durably owned
   *  root (P9-S8 — a team created after boot by this host). Without the
   *  predicate (single-root fixtures) this is the T12 bound-root-only
   *  check. */
  function ownsRoot(teamSessionId: string): boolean {
    return teamSessionId === rootSessionId || (isOwnedRoot?.(teamSessionId) ?? false)
  }

  function assertBoundRoot(method: string, teamSessionId: unknown): string {
    if (typeof teamSessionId !== 'string' || !ownsRoot(teamSessionId)) {
      throw new TeamPluginError(
        S6_PRINCIPAL_ERROR_CODES.FOREIGN_TEAM,
        `remote method '${method}' addresses TeamSession '${String(teamSessionId)}' which this host does not own (bound root '${rootSessionId}')`,
        { reason: 'foreign-team', requested: String(teamSessionId), bound: rootSessionId },
      )
    }
    return teamSessionId
  }

  function resolveBlueprint(blueprintId: string, revision: number | undefined): TeamBlueprint {
    if (revision === undefined) return catalog.resolveLatest(blueprintId)
    if (!Number.isSafeInteger(revision)) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.CATALOG_REVISION_MALFORMED,
        `blueprint revision '${String(revision)}' is not a safe integer`,
        { reason: 'malformed-revision', blueprintId },
      )
    }
    return catalog.resolve(blueprintId, String(revision))
  }

  // P9-S8 (F1-lite v3): filter by the ASSERTED addressed root — the bound
  // root alone would serve the boot team's ledger to every host-owned team.
  function rootLedgerEntries(addressedRoot: string): readonly Record<string, unknown>[] {
    return repositories.ledger
      .list()
      .filter((entry) => entry.rootSessionId === addressedRoot) as unknown as readonly Record<string, unknown>[]
  }

  /**
   * D-3 — the fail-closed `team.create` preflight: the created or
   * retained root must own a LIVE leader agent (the team tools, the
   * leader persona, the leader model), started through the SAME glue
   * port the with-context handoff uses (`createRootAgent`). Runs BEFORE
   * any durable effect (the handoff preflight discipline: a failed
   * preflight leaves no partial team).
   */
  function requireStartRootAgentPort(): (rootSessionId: string) => Promise<void> {
    const port = options.startRootAgent
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_ROOT_START_UNAVAILABLE,
        'team.create cannot start the root (leader) agent: the live glue does not provide the createRootAgent port; a created team must own a live leader — failing closed before any durable effect',
        { reason: 'root-start-unavailable' },
      )
    }
    return port
  }

  /**
   * D-3 — the root (leader) agent start behind `team.create` (the
   * create-or-ensure, idempotent per rootSessionId). A port rejection is
   * typed: the durable bind already landed, the team row stays durable,
   * and the retry (cold path) re-drives the start.
   */
  async function startRootAgent(rootSessionId: string): Promise<void> {
    try {
      await requireStartRootAgentPort()(rootSessionId)
    } catch (error) {
      if (error instanceof TeamPluginError) throw error
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_ROOT_START_FAILED,
        `team.create: starting the root (leader) agent for '${rootSessionId}' failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { reason: 'root-start-failed' },
      )
    }
  }

  /**
   * A4-PR6 (plan §6.A) — THE Team-start governance gate. Exactly one port
   * (`options.governanceWarning`), exactly three control points: the two
   * `team.create` start sites (post durable bind, pre root start) and
   * `team.ensureRootLive` (post bound-root preflight, pre live ensure).
   *
   * The law at this edge:
   * - `warning-required`: the durable root row EXISTS and stays NOT LIVE —
   *   the typed error carries the `interventionId`; the warning itself is
   *   discovered through `intervention.list`, and acknowledgement re-enters
   *   the SAME gate through `team.ensureRootLive`, never bypasses it;
   * - `corrupt`: blocked, NOT acknowledgeable (fail closed);
   * - `migration-required`: the PR7 arm — ack-immune by law (plan:594);
   * - the outcome union is CLOSED (`GOVERNANCE_START_STATUSES`): there is no
   *   arm this function can turn into `wait-for-response`, and nothing here
   *   mints a ControlRequest — the warning is not an approval case.
   * The port's own throws propagate UNMAPPED (they are backing faults,
   * invariant 4b); only the four outcomes are interpreted here.
   */
  async function governanceStartGate(
    method: string,
    teamSessionId: string,
    entry: 'create' | 'resume',
  ): Promise<void> {
    const service = options.governanceWarning
    if (service === undefined) return
    const outcome: GovernanceStartOutcome =
      entry === 'create'
        ? await service.checkStart(teamSessionId)
        : await service.checkEnsureRootLive(teamSessionId)
    if (outcome.status === 'open') return
    throw governanceStartRefusal(method, outcome)
  }

  /** A4-PR6 — the runtime boundary observation: fire AFTER a committed
   *  permission mutation; NEVER blocks, NEVER throws at the caller (spec
   *  §15.2 runtime stage — the Team keeps running). */
  async function observeGovernanceBoundary(teamSessionId: string): Promise<void> {
    const service = options.governanceWarning
    if (service === undefined) return
    await service.observeRuntime(teamSessionId)
  }

  /**
   * D1 (Team D1-D6 repair v2, remote contract v3) — the fail-closed
   * `team.listRoots` preflight: the host wiring must expose the
   * read-only durable root ownership list. Absent → the typed
   * TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE BEFORE any read (never a silent
   * empty list). A typed integrity failure the closure raises (the D1
   * index's TEAM_OWNERSHIP_INDEX_* codes, the storage layer's
   * RECORD_INVALID / MALFORMED_DTO) is rethrown UNMAPPED (invariant 4b
   * pass-through); only an untyped throw is re-wrapped as the same
   * unavailable code with the message preserved for diagnosis.
   */
  function requireListRootsPort(): () => Promise<readonly TeamRootWireRow[]> {
    const port = options.listRoots
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOTS_UNAVAILABLE,
        'team.listRoots cannot read the durable root ownership list: the host wiring does not provide the listRoots port — failing closed (never a silent empty list)',
        { reason: 'team-roots-unavailable' },
      )
    }
    return port
  }

  async function listRoots(): Promise<readonly TeamRootWireRow[]> {
    try {
      return await requireListRootsPort()()
    } catch (error) {
      if (error instanceof TeamPluginError) throw error
      // A typed non-TeamPluginError whose string code is a member of the
      // closed backing vocabulary (the D1 index's TEAM_OWNERSHIP_INDEX_*
      // codes, the storage layer's RECORD_INVALID / MALFORMED_DTO, …)
      // propagates UNMAPPED (invariant 4b — the dispatcher passes code +
      // message through). Only a genuinely untyped throw is re-wrapped.
      const code = error instanceof Error ? (error as Error & { readonly code?: unknown }).code : undefined
      if (typeof code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(code)) {
        throw error
      }
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOTS_UNAVAILABLE,
        `team.listRoots failed while reading the durable root ownership list: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { reason: 'team-roots-unavailable' },
      )
    }
  }

  /**
   * D2 (Team D1-D6 repair v2, remote contract v3) — the fail-closed
   * `team.ensureRootLive` preflight: the host wiring must expose the
   * Team-mode live ensure (the live glue's `ensureLiveAgent`). Absent →
   * the typed TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE BEFORE any
   * agent effect (the `startRootAgent` / `listRoots` discipline mirrored).
   */
  function requireEnsureRootLivePort(): (rootSessionId: string) => Promise<void> {
    const port = options.ensureRootLive
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_PORT_UNAVAILABLE,
        'team.ensureRootLive cannot ensure the root live: the host wiring does not provide the ensureRootLive port — failing closed before any agent effect',
        { reason: 'team-root-live-port-unavailable' },
      )
    }
    return port
  }

  /**
   * D2 (A3 Q2) + C1 (restart-recovery, guide §11) — the typed mapping of
   * the `ensureRootLive` port's rejections onto the closed
   * TEAM_REMOTE_TEAM_ROOT_LIVE_* vocabulary:
   *   (a) the 0.1.7 WRITER-HELD markers — TYPED FIRST (never a
   *       message-substring-only authority, guide §7.1/§11): the
   *       SessionPersistence `SessionAlreadyOwnedError` (error `name`)
   *       and the api/session-controller remote code `session/writer-held`
   *       (error `code`) → OUTSIDE_TEAM (the existing diagnostic — guide
   *       §11: prefer reusing OUTSIDE_TEAM, never expand the frozen
   *       contract for diagnosis only);
   *   (b) the upstream registry collision (`agent "<id>" is already
   *       registered` — the core/agent `enter()` boundary; the pattern
   *       also covers the glue's own fail-closed
   *       `agent "<id>" is already registered outside the Team glue`
   *       message — both are the same OUTSIDE_TEAM condition) →
   *       OUTSIDE_TEAM (fail closed, never a silent adoption);
   *   (c) the compatibility message `already owned by an active write
   *       handle` (LAST — the fallback tier of guide §7.1) → OUTSIDE_TEAM;
   *   (d) the glue's no-durable-artifact rejection (`neither live nor
   *       durable`) → NO_DURABLE_ARTIFACT;
   *   (e) every other glue failure → START_FAILED (the message preserved
   *       for diagnosis).
   * A TeamPluginError raised by the closure itself rethrows unchanged
   * (invariant 4a/4b — the caller maps it).
   */
  function mapEnsureRootLiveError(error: unknown, teamSessionId: string): TeamPluginError {
    const message = error instanceof Error ? error.message : String(error)
    // (a) the TYPED writer-held markers (name / code) — the 0.1.7
    // SessionAlreadyOwnedError and its structured remote code.
    if (
      (error instanceof Error && error.name === 'SessionAlreadyOwnedError') ||
      (typeof error === 'object' &&
        error !== null &&
        (error as { readonly code?: unknown }).code === 'session/writer-held')
    ) {
      return new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_OUTSIDE_TEAM,
        `team.ensureRootLive: the session writer of '${teamSessionId}' is held by an active ordinary write handle (writer-held conflict: ${message}) — the Team-mode ensure refuses a second agent under one session`,
        { reason: 'team-root-live-outside-team', teamSessionId },
      )
    }
    // (b) the upstream registry collision + the glue's own OUTSIDE_TEAM
    // fail-closed message (both: a session already live outside the Team
    // glue).
    if (/^agent ".+" is already registered/.test(message)) {
      return new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_OUTSIDE_TEAM,
        `team.ensureRootLive: session '${teamSessionId}' is already live outside the Team glue (the upstream agent registry refuses a second agent under one session id) — refusing to adopt it silently`,
        { reason: 'team-root-live-outside-team', teamSessionId },
      )
    }
    // (c) the compatibility message (guide §7.1's LAST tier — a fallback,
    // never the sole authority).
    if (message.includes('already owned by an active write handle')) {
      return new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_OUTSIDE_TEAM,
        `team.ensureRootLive: the session writer of '${teamSessionId}' is held by an active ordinary write handle (writer-held conflict: ${message}) — the Team-mode ensure refuses a second agent under one session`,
        { reason: 'team-root-live-outside-team', teamSessionId },
      )
    }
    // (d) the no-durable-artifact rejection.
    if (message.includes('neither live nor durable')) {
      return new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT,
        `team.ensureRootLive: session '${teamSessionId}' has no durable session artifact and is not live — the Team-mode ensure cannot resume it: ${message}`,
        { reason: 'team-root-live-no-durable-artifact', teamSessionId },
      )
    }
    // (e) every other glue failure.
    return new TeamPluginError(
      S6_REMOTE_ERROR_CODES.TEAM_ROOT_LIVE_START_FAILED,
      `team.ensureRootLive: the Team-mode ensure of '${teamSessionId}' failed: ${message}`,
      { reason: 'team-root-live-start-failed', teamSessionId },
    )
  }

  /**
   * D2 (Team D1-D6 repair v2, remote contract v2→v3) — the v3-only
   * `team.ensureRootLive` port body (A3 Q2): the bound-root guard runs
   * FIRST (fail-closed FOREIGN_TEAM), then the host's Team-mode ensure
   * (the live glue's `ensureLiveAgent`, live-first — the upstream
   * `resolve()` reuses a live agent, so a second agent under one root is
   * structurally impossible). Success resolves to the closed v3 shape
   * `{ rootSessionId, mode: "team", live: true }`; a port rejection is
   * mapped by {@link mapEnsureRootLiveError} (TeamPluginError rethrows
   * unchanged). The durable root row is never touched.
   */
  async function ensureRootLive(requestedTeamSessionId: string): Promise<RemoteSafeRecord> {
    const teamSessionId = assertBoundRoot('team.ensureRootLive', requestedTeamSessionId)
    // A4-PR6 §6.A — the SAME gate, RE-ENTERED (never bypassed): an
    // acknowledgement that let the Team start, or a start deferred by a
    // warning, both flow back through this exact check before the live
    // ensure. Placed AFTER the fail-closed bound-root preflight (a foreign
    // or unbound root is refused before governance is ever consulted).
    await governanceStartGate('team.ensureRootLive', teamSessionId, 'resume')
    try {
      await requireEnsureRootLivePort()(teamSessionId)
    } catch (error) {
      if (error instanceof TeamPluginError) throw error
      throw mapEnsureRootLiveError(error, teamSessionId)
    }
    return { rootSessionId: teamSessionId, mode: 'team', live: true }
  }

  /**
   * C1 (restart-recovery, guide §10.2) — the fail-closed
   * `team.prepareOrdinaryOpen` preflight: the host wiring must expose the
   * one-shot ordinary permit armer (the live glue's
   * `allowOrdinaryActivationOnce` — the fence's `permitOrdinaryOnce`
   * passthrough). Absent → the typed
   * TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE BEFORE arming anything
   * (the `startRootAgent` / `listRoots` / `ensureRootLive` discipline
   * mirrored — NEVER a silent success).
   */
  function requirePrepareOrdinaryOpenPort(): (
    rootSessionId: string,
  ) => Promise<void> | void {
    const port = options.prepareOrdinaryOpen
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE,
        'team.prepareOrdinaryOpen cannot arm the ordinary permit: the host wiring does not provide the prepareOrdinaryOpen port (no activation fence) — failing closed before any permit',
        { reason: 'team-ordinary-open-port-unavailable' },
      )
    }
    return port
  }

  /**
   * C1 (restart-recovery, guide §10.2) — the host-side
   * `team.prepareOrdinaryOpen` port body: the bound-root guard runs FIRST
   * (fail-closed FOREIGN_TEAM — an unknown/foreign root is NEVER
   * permitted, test R3), then the one-shot permit is armed (the
   * process-local, single-use, TTL-bounded fact — NO Team ensure, NO
   * TeamDomain mutation, NO governance, NO tool registration, NO
   * persistence, test R4/R5), then the closed success shape
   * `{ rootSessionId, permitted: true }`. The durable root row is never
   * touched. Host-side only: the frozen Remote catalog does not know the
   * method yet (Commit 3 exposes it on the wire).
   */
  async function prepareOrdinaryOpen(requestedTeamSessionId: string): Promise<RemoteSafeRecord> {
    const teamSessionId = assertBoundRoot('team.prepareOrdinaryOpen', requestedTeamSessionId)
    // The arming port is resolved FIRST (its absence keeps its own typed
    // refusal, byte-for-byte the pre-#826 contract); the cold check below then
    // runs BEFORE anything is armed.
    const armPermit = requirePrepareOrdinaryOpenPort()
    // ISSUE #826 (round 137) — a durable Team root the boot could not
    // revive is COLD: its ordinary-mode permit is REFUSED typed before any
    // arming. Silently arming it lets the next native activation mount a
    // plain Session Agent over the durable Team identity, dropping the
    // Leader tool surface (the #826 demotion). The refusal carries the
    // boot's recorded cause; nothing durable is written.
    const cold = options.rootColdState?.(teamSessionId)
    if (cold !== undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE,
        `team.prepareOrdinaryOpen: the durable Team root '${teamSessionId}' could not be brought back to life at boot ` +
          `(${cold.cause}: ${cold.message}) — opening it as a plain Session Agent would silently remove the Leader ` +
          `tool surface, so the ordinary-mode permit is refused (zero agent effect, nothing written)`,
        { reason: cold.cause, teamSessionId, coldCode: cold.code },
      )
    }
    try {
      await armPermit(teamSessionId)
    } catch (error) {
      if (error instanceof TeamPluginError) throw error
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE,
        `team.prepareOrdinaryOpen: the ordinary permit arming for '${teamSessionId}' failed: ${
          error instanceof Error ? error.message : String(error)
        }`,
        { reason: 'team-ordinary-open-port-unavailable', teamSessionId },
      )
    }
    return { rootSessionId: teamSessionId, permitted: true }
  }

  /**
   * F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the v4-only
   * `team.resolveControl` port body: the bound-root guard runs FIRST
   * (fail-closed FOREIGN_TEAM — before any decision), then the host's
   * control-service closure (the EXISTING A25 authority:
   * `CONTROL_RESOLVER_ROLES` + the durable exactly-once decision
   * semantics — UNCHANGED; the wire is the command surface, never a
   * second authority). The `caller` argument is HOST-DERIVED (the T12-B4
   * trusted principal seam stamps `{ kind: 'human', humanId: <owned
   * teamSessionId> }` — never a client claim; the v4 wire carries no
   * caller/role fields, adjudication U3). A missing closure fails closed
   * with the typed TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE (before
   * any decision — never a silent success, never a default decision).
   * The service's closed CONTROL_* rejections (the facade-reused
   * TeamRuntimeError codes + the control service's ControlError codes)
   * propagate UNCHANGED — invariant 4b (every resolveControl-reachable
   * code is a member of the closed backing vocabulary).
   */
  // A4-PR6 §6.B — the ONE projection read for list/get: the projection
  // kit over the reserved options. An unwired CONTROL source is the only
  // wiring gap that can make the reads meaningless, so it refuses with
  // the typed `internal-error` (reason `port-unwired`); an absent warning
  // service or facts reader is a LEGAL world (no warning items; items with
  // no facts carry no legal actions — spec 18.3's honest absence), and the
  // projection answers accordingly.
  async function projectForRoot(
    root: string,
    caller: ActionCaller,
  ): Promise<readonly RemoteSafeRecord[]> {
    const control = options.interventionControl
    if (control === undefined) {
      throw remoteContractError(
        'internal-error',
        'intervention.list: the control source is unwired on this surface — zero read',
        { reason: 'port-unwired' },
      )
    }
    const callerRef = caller.kind === 'human' ? caller.humanId : root
    const factsReader = options.requiredAuthorityFacts
    const items = await projectInterventions({
      rootSessionId: root,
      control,
      ...(options.governanceWarning === undefined
        ? {}
        : {
            adapters: [
              createGovernanceWarningSourceAdapter({
                list: (teamSessionId: string) =>
                  options.governanceWarning!.listWarnings(teamSessionId) as unknown as Promise<
                    readonly InterventionWarningSourceView[]
                  >,
              }),
            ],
          }),
      ...(factsReader === undefined
        ? {}
        : {
            reader: (readerInput: RequiredAuthorityReaderInput) =>
              factsReader(root, callerRef, readerInput),
          }),
    })
    return items.map((item, index) => validateRemoteInterventionItem(item, `items[${index}]`))
  }

  async function resolveControl(
    requestedTeamSessionId: string,
    requestId: string,
    decision: 'allow' | 'deny',
    note: string | undefined,
    caller: ActionCaller,
  ): Promise<RemoteSafeRecord> {
    const teamSessionId = assertBoundRoot('team.resolveControl', requestedTeamSessionId)
    const port = options.resolveControl
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_RESOLVE_CONTROL_UNAVAILABLE,
        'team.resolveControl cannot resolve the control request: the host wiring does not provide the control-service closure — failing closed before any decision',
        { reason: 'team-resolve-control-unavailable', teamSessionId },
      )
    }
    return port({
      rootSessionId: teamSessionId,
      caller,
      requestId,
      decision,
      ...(note !== undefined ? { note } : {}),
    })
  }

  // --- TCM vNext §15 (G1) — the Root initial-work authority + the workspace port ---

  /**
   * TCM vNext §15.8 — the fail-closed preflight of BOTH Root initial-work
   * paths (the v1 create's `initialWork` + the v2 `team.admitInitialWork`):
   * the production root must expose the Root initial-work closure (the
   * plan §15.8 closure — shared coordination chains + the single
   * compatibility gate + the two-fact scanner). Runs BEFORE any durable
   * effect (a failed preflight leaves no partial team).
   */
  function requireAdmitRootInitialWorkPort(): AdmitRootInitialWork {
    const admit = options.admitRootInitialWork
    if (admit === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_ROOT_WORK_UNAVAILABLE,
        'the production root exposes no Root initial-work authority (the live glue does not provide the deliverRootWork port) — the creation-time initial work is fail-closed before any durable effect',
        { reason: 'root-work-unavailable' },
      )
    }
    return admit
  }

  /**
   * TCM vNext §15.6 — map the Root initial-work strategy's closed runtime
   * codes onto the wire vocabulary the M1 closed backing set established
   * for the TCM team-create v2 surface. The dispatcher passes a typed
   * code through ONLY when its string `code` is a member of the closed
   * backing set (invariant 4b) — anything else degrades to
   * `internal-error`. The strategy's OTHER codes (REQUEST_MALFORMED /
   * COMPATIBILITY_BLOCKED / INITIAL_WORK_ALREADY_ADMITTED /
   * DURABLE_WRITE_FAILED) are already members of the closed set and pass
   * through unchanged.
   */
  function mapRootWorkError(error: unknown): never {
    if (error instanceof TeamRuntimeError) {
      switch (error.code) {
        case TEAM_RUNTIME_ERROR_CODES.ROOT_WORK_PAYLOAD_MISMATCH:
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH,
            error.message,
            error.details !== undefined ? { ...error.details } : undefined,
          )
        case TEAM_RUNTIME_ERROR_CODES.WORK_DELIVERY_FAILED:
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED,
            error.message,
            error.details !== undefined ? { ...error.details } : undefined,
          )
        default:
          throw error
      }
    }
    throw error
  }

  /**
   * TCM vNext §15.8 (G1) — the ONE call site of the Root initial-work
   * authority (both the v1 create's `initialWork` and the v2
   * `team.admitInitialWork` route here): the preflight + the closure call
   * + the closed wire-code mapping (plan §15.4: the v1 single-call
   * initialWork re-routes through the SAME strategy; never the generic
   * Member follow-up on `inst-leader`).
   */
  async function admitRootWorkMapped(args: RootInitialWorkArgs): Promise<RootInitialWorkResult> {
    const admit = requireAdmitRootInitialWorkPort()
    try {
      return await admit(args)
    } catch (error) {
      mapRootWorkError(error)
    }
  }

  /**
   * TCM vNext §15.4 — the v1 `initialWork` record is a free-form lossless
   * client payload; the Root strategy consumes its `prompt` (a non-empty
   * string — the frozen v1 behavior: a missing/blank prompt rejects with
   * the existing TEAM_RUNTIME_REQUEST_MALFORMED pass-through, BEFORE any
   * durable effect) and its optional `attachedContext` (a non-empty
   * string; any other shape is treated as ABSENT — the record's
   * free-form fields are not part of the plan §15.7 durable
   * representation).
   */
  function rootWorkFromInitialWork(initialWork: RemoteSafeRecord): {
    readonly prompt: string
    readonly attachedContext?: string
  } {
    const prompt = initialWork['prompt']
    if (typeof prompt !== 'string' || prompt.length === 0) {
      throw new TeamPluginError(
        TEAM_RUNTIME_ERROR_CODES.REQUEST_MALFORMED,
        'the initialWork record carries no non-empty string prompt (the creation-time initial work is prompt-bearing content)',
        { reason: 'initial-work-malformed' },
      )
    }
    const attachedContext = initialWork['attachedContext']
    return {
      prompt,
      ...(typeof attachedContext === 'string' && attachedContext.length > 0
        ? { attachedContext }
        : {}),
    }
  }

  /**
   * TCM vNext §15.5 — resolve the v2 `workspace` request path through the
   * narrow workspace attach port (the host's closure over the public
   * workspace registry). EVERY resolution failure is the typed
   * TEAM_CREATE_WORKSPACE_NOT_FOUND (the upstream reason is preserved in
   * the message) — a missing path, an existing unowned directory, and a
   * world without the port all resolve to the same closed code. Runs
   * BEFORE any durable effect (plan §2.2: typed rejection before bind).
   */
  async function resolveRequestedWorkspace(
    workspace: string,
  ): Promise<{ readonly workspaceId: string; readonly canonicalPath: string }> {
    const port = options.workspaceAttach
    if (port === undefined) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_WORKSPACE_NOT_FOUND,
        `no workspace is registered for path "${workspace}" (this production root carries no workspace attach port — the path cannot be resolved)`,
        { reason: 'workspace-attach-port-unavailable' },
      )
    }
    try {
      const resolution = await port.resolvePath(workspace)
      return { workspaceId: resolution.workspaceId, canonicalPath: resolution.path }
    } catch (error) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_WORKSPACE_NOT_FOUND,
        error instanceof Error ? error.message : String(error),
        { reason: 'workspace-not-found' },
      )
    }
  }

  /**
   * TCM vNext §15.5 — the public `Workspace.attachSession` drive (AFTER
   * the durable bind + the Root agent start — the plan §2.2 creation
   * order). EVERY upstream attach rejection is the typed
   * TEAM_CREATE_WORKSPACE_ATTACH_FAILED (the durable bind stays durable:
   * the typed retryable failure — the retry re-drives the attach, which
   * is idempotent upstream).
   */
  async function attachWorkspaceSession(workspaceId: string, rootSessionId: string): Promise<void> {
    const port = options.workspaceAttach
    if (port === undefined) {
      // Unreachable (resolveRequestedWorkspace gates it) — fail closed anyway.
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_WORKSPACE_ATTACH_FAILED,
        'the production root carries no workspace attach port — the attach cannot run',
        { reason: 'workspace-attach-port-unavailable' },
      )
    }
    try {
      await port.attachSession(workspaceId, rootSessionId)
    } catch (error) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_WORKSPACE_ATTACH_FAILED,
        error instanceof Error ? error.message : String(error),
        { reason: 'workspace-attach-failed' },
      )
    }
  }

  /**
   * TCM vNext §15.8 (G1) — the gate blueprint of the TARGET team (the v2
   * `team.admitInitialWork` is team-scoped: the created team already
   * exists): the durable TeamSession's bound snapshot ref resolved under
   * the same three-case bound-Blueprint contract as the production
   * resolver (bound-blueprint.ts): a missing row fails closed typed; a
   * no-ref pre-repair legacy row resolves to the row anchor BY
   * DEFINITION (the documented legacy binding — legacy rows predate
   * per-team binding, so the anchor IS their bound blueprint, not a
   * fallback to a different one); a bound ref resolves through the
   * catalog, and a content hash the catalog cannot reproduce is the
   * existing typed blueprint mismatch (fail-closed before the gate —
   * the anchor is NEVER consulted for a bound ref).
   */
  function resolveTargetBlueprint(rootSessionId: string): TeamBlueprint {
    const row = repositories.teamSessions.get(rootSessionId)
    if (row === undefined) {
      // Unreachable behind assertBoundRoot — fail closed anyway.
      throw new TeamPluginError(
        TEAM_RUNTIME_ERROR_CODES.TEAM_SESSION_NOT_FOUND,
        `no durable TeamSession for root "${rootSessionId}" — team.admitInitialWork addresses an existing team`,
        { reason: 'team-session-not-found' },
      )
    }
    const snapshot = row.blueprint
    if (snapshot === undefined) {
      // No-ref pre-repair legacy row: its bound blueprint is the row
      // anchor BY DEFINITION (case 2 of the three-case contract — the
      // documented legacy binding, not a boot fallback).
      return blueprint
    }
    const resolved = resolveBlueprint(String(snapshot.blueprintId), Number(snapshot.revision))
    if (String(resolved.contentHash) !== String(snapshot.contentHash)) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.TEAM_CREATE_BLUEPRINT_MISMATCH,
        `the durable TeamSession of root "${rootSessionId}" carries blueprint '${String(snapshot.blueprintId)}' (revision '${String(snapshot.revision)}') with a content hash the catalog cannot reproduce`,
        { reason: 'blueprint-hash-mismatch' },
      )
    }
    return resolved
  }

  /**
   * The migration states for ONE listing, keyed `<blueprintId>@<revision>` in the
   * catalog's own revision spelling. Built per call and not cached: it is a read of
   * a live authority, and two listings in one process are allowed to differ.
   */
  const migrationStatesByKey = (): ReadonlyMap<string, S6CatalogMigrationState> => {
    const states = new Map<string, S6CatalogMigrationState>()
    for (const state of options.catalogMigrationStates?.() ?? []) {
      states.set(`${state.blueprintId}@${state.revision}`, state)
    }
    return states
  }

  return {
    // --- 1/12 catalog: host catalog discovery (read-only) ---------------------------
    catalog: {
      async list(): Promise<readonly RemoteSafeRecord[]> {
        const states = migrationStatesByKey()
        const rows: RemoteSafeRecord[] = []
        for (const blueprintId of catalog.blueprintIds) {
          const revisions: number[] = []
          const revisionStates: RemoteSafeRecord[] = []
          for (const revision of catalog.listRevisions(blueprintId)) {
            const value = Number(revision)
            if (!Number.isSafeInteger(value)) {
              throw new TeamPluginError(
                S6_REMOTE_ERROR_CODES.CATALOG_REVISION_MALFORMED,
                `blueprint '${blueprintId}' carries a malformed revision '${revision}'`,
                { reason: 'malformed-revision', blueprintId, revision },
              )
            }
            revisions.push(value)
            // One entry per revision, in `revisions` order: a consumer must never
            // have to join two arrays by hand and hope they stayed in step — that
            // join is where a boolean would have been "good enough" and where a
            // listing and a resolve would have started disagreeing.
            revisionStates.push(catalogRevisionState(states, blueprintId, value, revision))
          }
          rows.push({ blueprintId, revisions, revisionStates })
        }
        return rows
      },
      async get(blueprintId: string, blueprintRevision?: number): Promise<RemoteSafeRecord> {
        return blueprintToRecord(resolveBlueprint(blueprintId, blueprintRevision))
      },
    },

    // --- 2/12 intent: the host-completed pre-creation probe (T1.4-B) ------------
    // INV-9.4 — the probe and the post-creation admission gate evaluate the
    // SAME world: the authoritative host row-config facts (the same
    // injected source the gate consumes — options.environmentFacts),
    // completed with the caller's wire facts under the strict U5 rule
    // ({@link mergeProbeEnvironmentFacts}: the caller contributes ONLY the
    // persona domain — the selected preset is the explicit user intent;
    // every other domain is host-only, caller capability claims
    // discarded — the fact-forgery hole closed). The wire shape is
    // UNCHANGED (the v1 method, same params, same result shape); the
    // caller list is validated with the EXACT frozen engine parser first
    // (malformed caller facts still fail loud MALFORMED_DTO, exactly as
    // pre-T1.4). Required → FATAL (no downgrade, no Continue-anyway),
    // optional → WARNING + the explicit ack path, missing host fact →
    // unavailable → fail-closed: all preserved (Architecture §27.2,
    // invariant 47).
    intent: {
      async probe(
        blueprintId: string,
        blueprintRevision: number | undefined,
        environmentFacts: readonly RemoteSafeRecord[],
      ): Promise<RemoteSafeRecord> {
        const resolved = resolveBlueprint(blueprintId, blueprintRevision)
        const callerFacts = parseEnvironmentFacts(environmentFacts)
        // PF-1 fix (2026-09-30) — resolve the host feed against the
        // REQUESTED blueprint's team scope (the SAME world the
        // post-creation admission gate consumes — the frozen INV-9.4
        // two-worlds identity). Pre-fix this read the boot-scoped thunk,
        // which on a multi-blueprint host mis-scoped the feed against the
        // requested blueprint (a configured + healthy live server probed
        // as a spurious FATAL). A legacy no-argument thunk ignores the
        // argument (byte-identical on a single-blueprint host).
        const baseRequirements = compatibilityRequirementsOf(resolved)
        // ISSUE #823 (round 132) — the AUTHORING refusal: a builtinToolDeny
        // name this runtime cannot actually restrict is a complete:true FATAL
        // on the SAME compatibility result the GUI already renders, BEFORE any
        // boot. The pre-fix grammar accepted the name and the failure only
        // surfaced (untyped, unbootable) at agent setup. An unreadable surface
        // is refused too (`TOOL_DENY_SURFACE_UNAVAILABLE`), never passed.
        //
        // ROUND 169 (issue #838) — the fresh-process chicken-and-egg. The sync
        // thunk only sees memory an AGENT observation wrote; before the first
        // bind that memory is empty, so the probe refused the very blueprint
        // whose creation would produce the observation. The lazy async
        // `ensureDenyableToolSurface` step fills the memory from the configured
        // preset STANDING scopes (public `agentPresets.acquireScope`) FIRST,
        // then the SAME assessment runs. An agent observation always wins: the
        // sync read is used untouched whenever it is already complete.
        let denyableSurface: DenyableToolSurfaceObservation | null =
          options.denyableToolSurface === undefined ? null : options.denyableToolSurface()
        if (
          (denyableSurface === null || denyableSurface.complete !== true) &&
          options.ensureDenyableToolSurface !== undefined
        ) {
          try {
            const ensured = await options.ensureDenyableToolSurface(resolved)
            if (ensured !== null && ensured !== undefined) denyableSurface = ensured
          } catch {
            // FAIL CLOSED: a declared-scope step that throws leaves the
            // pre-existing (null/incomplete) surface in place, so the refusal
            // below still fires. It never turns an error into a pass.
          }
        }
        const denyAssessment = assessBuiltinToolDeny(resolved, denyableSurface)
        const denyRequirements: { requirementId: string, type: 'tool', subjects: string[], complete: true }[] = []
        const denyFacts: EnvironmentFact[] = []
        if (!denyAssessment.ok) {
          const rows = denyAssessment.refusals.length > 0
            ? denyAssessment.refusals
            : [{
                name: 'builtinToolDeny',
                templateId: '',
                code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
                reason: 'no complete denyable tool surface has been observed in this runtime',
                detail: denyAssessment.detail ?? TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
              }]
          for (const row of rows) {
            const subject = `${row.name} (${row.code}: ${row.reason})`
            const requirementId = `builtinToolDeny:${row.templateId}:${row.name}`.slice(0, 200)
            if (!denyRequirements.some((entry) => entry.requirementId === requirementId)) {
              denyRequirements.push({
                requirementId,
                type: 'tool',
                subjects: [subject],
                complete: true,
              })
              // One fact per (domain, subject): the SAME name may be denied by
              // two templates, and the compatibility input refuses duplicate
              // (domain, subject) facts (the requirement rows stay per-template).
              if (!denyFacts.some((fact) => fact.domain === 'tool' && fact.subject === subject)) {
                denyFacts.push({
                  domain: 'tool',
                  subject,
                  available: false,
                  generation: 0,
                  detail: row.detail,
                })
              }
            }
          }
        }
        const requirements = [...baseRequirements, ...denyRequirements]
        let hostFacts: readonly EnvironmentFact[]
        if (options.environmentFactsRead !== undefined) {
          // D-3 (2026-09-30) + PF-2 tri-state (2026-09-30 option A) — the
          // full-resolution read (the atomic observations + feed pair of
          // ONE resolveFacts call): drop the SEED-FILLED facts of every
          // REQUIRED requirement whose live observation is `unknown` AND
          // IN-FLIGHT (the shared classifier predicate) — the engine then
          // reports a missing required fact (FATAL → BLOCKED_FATAL), the
          // faithful, STRICTER prediction of the post-creation gate's
          // typed PENDING block (INV-9.4; strict = the documented safe
          // direction; the persona domain is untouched — U5 FROZEN). A
          // NEVER-OBSERVED required unknown keeps its seed-filled fact —
          // the probe consumes the seed truth exactly as the gate does
          // (the first-create bootstrap exemption; probe == gate).
          const resolution = await options.environmentFactsRead(resolved)
          hostFacts = dropSeedFilledPendingFacts({
            feed: resolution.environmentFacts,
            observations: resolution.observations,
            requirements,
          })
        } else {
          hostFacts = (await options.environmentFacts?.(resolved)) ?? []
        }
        const result = evaluateCompatibility({
          requirements,
          environmentFacts: [
            ...mergeProbeEnvironmentFacts(hostFacts, callerFacts),
            ...denyFacts,
          ],
        })
        return result as unknown as RemoteSafeRecord
      },
    },

    // --- 3/12 teamCreateEmbeddedWork: the root binding (fresh or cold), v1 -----------------------
    teamCreateEmbeddedWork: {
      async create(
        requestedRootSessionId: string,
        blueprintId: string,
        blueprintRevision: number | undefined,
        initialWork: RemoteSafeRecord | undefined,
      ): Promise<RemoteSafeRecord> {
        // P9-S8 — team.create is the CREATION method: the bound-root guard
        // does not apply to it. The requested root is either NEW (the
        // client's minted id — the standard UI flow, UI §4.3: fresh bind,
        // the host creates and then OWNS the team) or already host-OWNED
        // (the cold rehydrate path — the durable row's bound snapshot must
        // match, enforced below). The frozen request parser already
        // validated the id shape. CR-4 is preserved: creation is a
        // host-authority operation (blueprint snapshot, uniqueness,
        // admission all host-validated) and grants NO authority over
        // existing teams — every other team-scoped method still asserts
        // ownership.
        // D-3 — the fail-closed preflight: the created or retained root must
        // own a LIVE leader agent (the team tools, the leader persona, the
        // leader model) started through the glue's createRootAgent port.
        // Absent port → typed UNAVAILABLE BEFORE any durable effect (no
        // partial team; the handoff preflight discipline).
        requireStartRootAgentPort()
        const resolved = resolveBlueprint(blueprintId, blueprintRevision)
        // TCM vNext §15.4 (G1): the creation-time initial work is admitted
        // through the SAME Root-specific authority the v2
        // `team.admitInitialWork` command uses (the plan §15.8 closure —
        // the shared coordination chains + the single compatibility gate +
        // the two-fact scanner). It NEVER runs the generic Member
        // `follow-up` on `inst-leader` (that chain needs a durable Leader
        // member record + a childSessionId + the member-lifecycle-changed
        // settlement the honest Leader v2 must not carry — the original
        // TEAM_RUNTIME_WORK_STATE_REJECTED symptom). The v1 wire contract
        // is preserved: the same closed fields, the same reply shape, and
        // the frozen malformed-prompt behavior (REQUEST_MALFORMED, before
        // any durable effect). R139 / ISSUE #824: the reply now returns at
        // inbox ACCEPTANCE (the round-83 delivery law); the root-turn
        // settlement continues in a detached, drained tail and a durable
        // `team-root-work-delivery-fault` fact records a handover that
        // never ran.
        const initialWorkTarget =
          initialWork !== undefined
            ? {
                work: rootWorkFromInitialWork(initialWork),
                caller: resolveCaller(
                  repositories,
                  requestedRootSessionId,
                  await options.principal({
                    method: 'team.create',
                    request: {
                      version: REMOTE_CONTRACT_VERSION,
                      params: {
                        rootSessionId: requestedRootSessionId,
                        blueprintId,
                        ...(blueprintRevision !== undefined ? { blueprintRevision } : {}),
                        initialWork,
                      },
                    },
                  }),
                ),
                // BC-03 / R1-A — the stable logical-operation token of one
                // creation-time work admission: the content hash of the
                // initial work's canonical JSON. A retried create carrying
                // the SAME initial work is a replay/resume (zero duplicate
                // admission facts), a different payload is a distinct
                // logical operation.
                requestToken: initialWorkRequestToken(initialWork),
              }
            : undefined
        // A create carrying initialWork needs the Root work authority too
        // (BEFORE any durable effect — the C1e no-partial-creation rule).
        if (initialWorkTarget !== undefined) requireAdmitRootInitialWorkPort()
        // P9-S8 — the durable-row check addresses the REQUESTED root (a
        // NEW root has no row → the fresh path; an already-owned root →
        // the cold path with the snapshot match above).
        const durableRow = repositories.teamSessions.get(requestedRootSessionId)
        let result: RootBindingResult
        if (durableRow !== undefined) {
          // The cold path: the durable row's bound snapshot is the truth;
          // a request naming a different snapshot is a foreign intent.
          if (
            durableRow.blueprint.blueprintId !== resolved.blueprintId ||
            (blueprintRevision !== undefined &&
              Number(durableRow.blueprint.revision) !== blueprintRevision)
          ) {
            throw new TeamPluginError(
              S6_REMOTE_ERROR_CODES.TEAM_CREATE_BLUEPRINT_MISMATCH,
              `team.create names blueprint '${resolved.blueprintId}' (revision ${String(blueprintRevision ?? 'latest')}) but the bound TeamSession carries '${durableRow.blueprint.blueprintId}' (revision '${durableRow.blueprint.revision}')`,
              { reason: 'blueprint-mismatch' },
            )
          }
          result = await options.rootBinding.rehydrateCold({ rootSessionId: requestedRootSessionId as TeamSessionId })
        } else {
          result = await options.rootBinding.bindFresh({
            rootSessionId: requestedRootSessionId as TeamSessionId,
            blueprint: {
              blueprintId: resolved.blueprintId,
              revision: resolved.revision,
              contentHash: resolved.contentHash,
            },
            // P9-S8 — inherit the host default workspace (the projection
            // fold resolves the created team's effective workspace against
            // it; the team is host-scoped, so the host default IS the
            // team default).
            ...(options.defaultWorkspace !== undefined
              ? { defaultWorkspace: options.defaultWorkspace }
              : {}),
          })
        }
        // D-3 — the created/retained root must own a LIVE leader agent:
        // start it (create-or-ensure) BEFORE any initial work delivery —
        // the delivery admits work to the live leader, and a fresh root
        // has no session artifact yet (the port takes the `agents.create`
        // path, the validated handoff shape: the host owns the session,
        // NO native root). The durable bind already landed: a start
        // failure is typed, the team row stays durable, and the retry
        // (cold path) re-drives the start.
        // A4-PR6 §6.A — THE start gate: post durable bind, pre root start.
        await governanceStartGate('team.create', requestedRootSessionId, 'create')
        await startRootAgent(requestedRootSessionId)
        // TCM vNext §15.4 (G1) — AFTER the bind + the start, the Root
        // initial work runs the plan §15.8 closure (lock → gate →
        // two-fact scanner → the live Root input seam); the gate's
        // blueprint input is the create's resolved snapshot (the cold
        // path verified it against the durable row above).
        if (initialWorkTarget !== undefined) {
          await admitRootWorkMapped({
            rootSessionId: requestedRootSessionId,
            caller: initialWorkTarget.caller,
            requestToken: initialWorkTarget.requestToken,
            prompt: initialWorkTarget.work.prompt,
            ...(initialWorkTarget.work.attachedContext !== undefined
              ? { attachedContext: initialWorkTarget.work.attachedContext }
              : {}),
            blueprint: resolved,
          })
        }
        return {
          path: result.path,
          durable: result.durable ?? null,
          bind: result.bind as unknown as RemoteSafeRecord,
        } as unknown as RemoteSafeRecord
      },
    },

    // --- TCM vNext §15.6 (G1): the v2 workspace-aware team.create ---------------------
    teamCreateWorkspace: {
      async create(
        requestedRootSessionId: string,
        blueprintId: string,
        blueprintRevision: number | undefined,
        workspace: string | undefined,
      ): Promise<RemoteSafeRecord> {
        // Same creation semantics as the v1 port (P9-S8 creation method,
        // no bound-root guard; CR-4 preserved) — CREATE-ONLY: the v2
        // closed field set carries NO initialWork (the creation-time
        // initial work travels the v2-only `team.admitInitialWork` after
        // the root is open).
        // D-3 — the fail-closed preflight (BEFORE any durable effect).
        requireStartRootAgentPort()
        const resolved = resolveBlueprint(blueprintId, blueprintRevision)
        // TCM vNext §2.2 (G1) — the requested workspace is resolved
        // through the host workspace registry BEFORE any durable effect;
        // the canonical path is the registry's, VERBATIM (the seam never
        // re-normalizes). Unknown path / unowned directory / absent port
        // → the typed TEAM_CREATE_WORKSPACE_NOT_FOUND (no partial team).
        const requestedWorkspace =
          workspace !== undefined ? await resolveRequestedWorkspace(workspace) : undefined
        // P9-S8 — the durable-row check addresses the REQUESTED root (a
        // NEW root has no row → the fresh path; an already-owned root →
        // the cold path with the snapshot match below).
        const durableRow = repositories.teamSessions.get(requestedRootSessionId)
        let result: RootBindingResult
        if (durableRow !== undefined) {
          // The cold path: the durable row's bound snapshot is the truth;
          // a request naming a different snapshot is a foreign intent.
          if (
            durableRow.blueprint.blueprintId !== resolved.blueprintId ||
            (blueprintRevision !== undefined &&
              Number(durableRow.blueprint.revision) !== blueprintRevision)
          ) {
            throw new TeamPluginError(
              S6_REMOTE_ERROR_CODES.TEAM_CREATE_BLUEPRINT_MISMATCH,
              `team.create names blueprint '${resolved.blueprintId}' (revision ${String(blueprintRevision ?? 'latest')}) but the bound TeamSession carries '${durableRow.blueprint.blueprintId}' (revision '${durableRow.blueprint.revision}')`,
              { reason: 'blueprint-mismatch' },
            )
          }
          // TCM vNext §2.2 (G1) — a cold retry asserting a workspace
          // different from the durable defaultWorkspace is a typed
          // mismatch (zero writes). An omitted workspace asserts nothing
          // (the durable workspace stands; the host-default semantics).
          if (
            requestedWorkspace !== undefined &&
            String(durableRow.defaultWorkspace) !== requestedWorkspace.canonicalPath
          ) {
            throw new TeamPluginError(
              S6_REMOTE_ERROR_CODES.TEAM_CREATE_WORKSPACE_MISMATCH,
              `team.create asserts workspace '${requestedWorkspace.canonicalPath}' but the bound TeamSession carries defaultWorkspace '${String(durableRow.defaultWorkspace)}'`,
              { reason: 'workspace-mismatch' },
            )
          }
          result = await options.rootBinding.rehydrateCold({ rootSessionId: requestedRootSessionId as TeamSessionId })
        } else {
          result = await options.rootBinding.bindFresh({
            rootSessionId: requestedRootSessionId as TeamSessionId,
            blueprint: {
              blueprintId: resolved.blueprintId,
              revision: resolved.revision,
              contentHash: resolved.contentHash,
            },
            // TCM vNext §2.2 (G1) — the selected workspace is bound as
            // the TeamSession's defaultWorkspace; when the request omits
            // it, the host default workspace carries (unchanged pre-v2
            // behavior — an unregistered host default is NOT created into
            // a workspace by this fix).
            ...(requestedWorkspace !== undefined
              ? { defaultWorkspace: requestedWorkspace.canonicalPath }
              : options.defaultWorkspace !== undefined
                ? { defaultWorkspace: options.defaultWorkspace }
                : {}),
          })
        }
        // D-3 — the created/retained root must own a LIVE leader agent:
        // start it (create-or-ensure) BEFORE the workspace attach (the
        // plan §2.2 order: bind → start/materialize → attach). The
        // durable bind already landed: a start failure is typed, the team
        // row stays durable, and the retry (cold path) re-drives the
        // start + the attach.
        // A4-PR6 §6.A — THE start gate (v2 path): post durable bind, pre
        // root start — the SAME port, the SAME law as the v1 site above.
        await governanceStartGate('team.create', requestedRootSessionId, 'create')
        await startRootAgent(requestedRootSessionId)
        // TCM vNext §2.2 (G1) — the public Workspace.attachSession
        // (idempotent upstream: the same-root/workspace retry re-drives
        // without duplicating). A failure keeps the durable bind: the
        // typed retryable TEAM_CREATE_WORKSPACE_ATTACH_FAILED.
        if (requestedWorkspace !== undefined) {
          await attachWorkspaceSession(requestedWorkspace.workspaceId, requestedRootSessionId)
        }
        return {
          path: result.path,
          durable: result.durable ?? null,
          bind: result.bind as unknown as RemoteSafeRecord,
        } as unknown as RemoteSafeRecord
      },
    },

    // --- TCM vNext §15.6 (G1): the v2-only team.admitInitialWork ----------------------
    teamAdmitInitialWork: {
      async admit(
        requestedRootSessionId: string,
        requestToken: string,
        prompt: string,
        attachedContext: string | undefined,
      ): Promise<RemoteSafeRecord> {
        // TCM vNext §15.6 (G1) — team.admitInitialWork is TEAM-SCOPED
        // (unlike the creation methods): the created team must exist and
        // be owned — the bound-root guard, fail-closed.
        const rootSessionId = assertBoundRoot('team.admitInitialWork', requestedRootSessionId)
        // A32 — the caller claim is derivation input, never authority
        // (the closed param schema already validated the fields).
        const caller = resolveCaller(
          repositories,
          rootSessionId,
          await options.principal({
            method: 'team.admitInitialWork',
            request: {
              version: REMOTE_CONTRACT_VERSION_V2,
              params: {
                rootSessionId,
                requestToken,
                prompt,
                ...(attachedContext !== undefined ? { attachedContext } : {}),
              },
            },
          }),
        )
        // The gate's blueprint input: the TARGET team's durable bound
        // snapshot (the team already exists — unlike the creation paths).
        const blueprint = resolveTargetBlueprint(rootSessionId)
        // TCM vNext §15.8 (G1) — the SAME Root-specific authority the v1
        // create's initialWork uses: withTeamLock (the shared
        // coordination.chains) → enforceCompatibilityGate (the existing
        // single compatibility authority, INSIDE the lock) → the two-fact
        // scanner + the live Root input seam. Never the generic Member
        // follow-up (no Member lifecycle, no childSessionId, no new
        // schema, no new ledger category).
        const outcome = await admitRootWorkMapped({
          rootSessionId,
          caller,
          requestToken,
          prompt,
          ...(attachedContext !== undefined ? { attachedContext } : {}),
          blueprint,
        })
        // The outcome is a plain lossless-JSON record (all fields
        // primitive; the dispatcher's invariant-6 check keeps it honest).
        return outcome as unknown as RemoteSafeRecord
      },
    },

    // --- D1 (Team D1-D6 repair v2, remote contract v3): team.listRoots ---------
    teamRoots: {
      listRoots(): Promise<readonly TeamRootWireRow[]> {
        // v3-only READ-ONLY: the host answers from its own durable
        // TeamDomain (no root addressed — the bound-root guard does not
        // apply; no repository writes, no agent effects). Typed integrity
        // failures propagate unchanged (invariant 4b).
        return listRoots()
      },
    },

    // --- D2 (Team D1-D6 repair v2, remote contract v3): team.ensureRootLive ----
    teamEnsureRootLive: {
      ensureRootLive(requestedTeamSessionId: string): Promise<RemoteSafeRecord> {
        // The D2 production handler (the A3 Q2 wiring): the bound-root
        // guard FIRST (fail-closed FOREIGN_TEAM), then the host's
        // Team-mode ensure over the live glue, with the typed failure
        // vocabulary TEAM_REMOTE_TEAM_ROOT_LIVE_* (PORT_UNAVAILABLE /
        // NO_DURABLE_ARTIFACT / OUTSIDE_TEAM / START_FAILED). NEVER a
        // silent success; the durable root row is never touched.
        return ensureRootLive(requestedTeamSessionId)
      },
    },

    // --- C1 (restart-recovery, guide §10.2): team.prepareOrdinaryOpen ---
    // (host-side only until Commit 3 extends the frozen Remote catalog)
    teamPrepareOrdinaryOpen: {
      prepareOrdinaryOpen(requestedTeamSessionId: string): Promise<RemoteSafeRecord> {
        // The C1 D3 ordinary-mode handler: the bound-root guard FIRST
        // (fail-closed FOREIGN_TEAM — an unknown/foreign root is NEVER
        // permitted), then the one-shot ordinary activation permit is
        // armed (process-local, single-use, TTL-bounded — NO Team
        // ensure, NO TeamDomain mutation, NO governance, NO tools, NO
        // persistence), then the closed success shape { rootSessionId,
        // permitted: true }. NEVER a silent success (the port-unavailable
        // preflight fails closed typed); the durable root row is never
        // touched.
        return prepareOrdinaryOpen(requestedTeamSessionId)
      },
    },

    // --- F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4):
    // --- team.resolveControl (the human control-resolution command) ----
    teamResolveControl: {
      resolveControl(
        requestedTeamSessionId: string,
        requestId: string,
        decision: 'allow' | 'deny',
        note: string | undefined,
        caller: ActionCaller,
      ): Promise<RemoteSafeRecord> {
        // The F9 production handler: the bound-root guard FIRST (fail-
        // closed FOREIGN_TEAM — before any decision), then the host's
        // control-service closure (the existing A25 authority —
        // CONTROL_RESOLVER_ROLES + the durable exactly-once semantics,
        // UNCHANGED). The `caller` is HOST-DERIVED (the T12-B4 seam; the
        // wire carries no caller fields — adjudication U3). Typed
        // CONTROL_* failures propagate unchanged (invariant 4b); a
        // missing closure fails closed typed. NEVER a silent success.
        return resolveControl(requestedTeamSessionId, requestId, decision, note, caller)
      },
    },

    // --- team-view-sync-complete (remote contract v6): team.getReadState ---
    teamReadState: {
      async readState(sessionId: string): Promise<SessionReadStateDurableValue> {
        // The v6 read-state handler: NO bound-root guard (the query
        // addresses a SESSION, not a team — the session may be ordinary);
        // the host's durable resolver answers from its own TeamDomain.
        // Absent port → the typed
        // TEAM_REMOTE_TEAM_READ_STATE_PORT_UNAVAILABLE preflight (fail
        // closed BEFORE any read — never a silent `none`). The closure's
        // typed integrity failures (TEAM_READ_STATE_* + the storage
        // layer's RECORD_INVALID / SEAM_FAILURE / NOT_OPEN) rethrow
        // UNMAPPED (invariant 4b pass-through); only an untyped throw is
        // re-wrapped as the same unavailable code with the message
        // preserved for diagnosis.
        const port = options.readState
        if (port === undefined) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_READ_STATE_PORT_UNAVAILABLE,
            'team.getReadState cannot read the durable session affiliation: the host wiring does not provide the readState port — failing closed (never a silent none)',
            { reason: 'team-read-state-unavailable' },
          )
        }
        try {
          return await port(sessionId)
        } catch (error) {
          if (error instanceof TeamPluginError) throw error
          const code =
            error instanceof Error ? (error as Error & { readonly code?: unknown }).code : undefined
          if (typeof code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(code)) {
            throw error
          }
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_READ_STATE_PORT_UNAVAILABLE,
            `team.getReadState failed while reading the durable session affiliation: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { reason: 'team-read-state-unavailable' },
          )
        }
      },
    },

    // --- A4-PR7 W1 (remote contract v9): the corrupt-leg visibility read --
    teamControlCorruption: {
      async listCorruptLegs(request): Promise<{
        readonly corruptLegs: readonly ControlCorruptLegRecord[]
      }> {
        // TEAM-SCOPED read: the bound-root guard runs FIRST (a foreign
        // teamSessionId fails closed FOREIGN_TEAM before any control
        // read — the same law every team-scoped method runs). The
        // closure is the host's ONE control service
        // (`listControlState().corruptLegs`); absent → the typed
        // `internal-error` refusal (reason `port-unwired`, the v8
        // intervention-lane vocabulary) — never a silently empty
        // report. The service's typed failures (e.g.
        // TEAM_RUNTIME_TEAM_SESSION_NOT_FOUND — an unknown root reads
        // NOTHING, invariant 4b) pass through UNMAPPED; only an
        // untyped throw is re-wrapped typed.
        const root = assertBoundRoot('team.listCorruptControlLegs', request.teamSessionId)
        const read = options.corruptControlLegs
        if (read === undefined) {
          throw remoteContractError(
            'internal-error',
            'team.listCorruptControlLegs: the v9 corrupt-leg read seam is unwired on this surface — zero read',
            { reason: 'port-unwired' },
          )
        }
        try {
          return { corruptLegs: await read(root) }
        } catch (error) {
          if (error instanceof TeamPluginError) throw error
          const code =
            error instanceof Error ? (error as Error & { readonly code?: unknown }).code : undefined
          if (typeof code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(code)) {
            throw error
          }
          throw remoteContractError(
            'internal-error',
            `team.listCorruptControlLegs failed reading the control state: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { reason: 'corrupt-leg-read-failed' },
          )
        }
      },
    },

    // --- team-view-sync-complete (remote contract v6): the live token ----
    liveToken: {
      async token(teamSessionId: string): Promise<string> {
        // The v6 live-token handler (PR #35 second follow-up P0-2: the
        // LIGHTWEIGHT path — the v6 PROJECTION computes its token from
        // the same snapshot's projection members and no longer calls
        // this port): the host's closure over the durable member rows +
        // the TEAM-SCOPED live overlay snapshot (the deterministic
        // opaque string — frozen decisions 3 + 7), serving the v6
        // `team.getReadState` probe. Absent port → the typed
        // TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE preflight: a team
        // relation's read-state must ALWAYS carry its liveToken cell, so
        // a host that cannot compute one fails the read typed (never a
        // team relation with a null token). Typed storage failures from
        // the closure propagate UNMAPPED (invariant 4b).
        const port = options.liveToken
        if (port === undefined) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_LIVE_TOKEN_PORT_UNAVAILABLE,
            "team.getReadState cannot compute the live token: the host wiring does not provide the liveToken port — failing closed (a team relation's read-state must always carry its liveToken cell)",
            { reason: 'team-live-token-unavailable' },
          )
        }
        try {
          return await port(teamSessionId)
        } catch (error) {
          if (error instanceof TeamPluginError) throw error
          const code =
            error instanceof Error ? (error as Error & { readonly code?: unknown }).code : undefined
          if (typeof code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(code)) {
            throw error
          }
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.TEAM_LIVE_TOKEN_PORT_UNAVAILABLE,
            `team.getReadState failed while computing the live token: ${
              error instanceof Error ? error.message : String(error)
            }`,
            { reason: 'team-live-token-unavailable' },
          )
        }
      },
    },

    // --- 4/12 projection: the projection service (durable source + overlay) ---------
    projection: {
      async project(teamSessionId: string): Promise<RemoteSafeRecord> {
        assertBoundRoot('team.getProjection', teamSessionId)
        const projection = options.projection.project(teamSessionId as TeamSessionId)
        return projection as unknown as RemoteSafeRecord
      },
    },

    // --- 5/12 ledger: the durable rows behind the D-5 slicer (root-filtered) --------
    ledger: {
      async listEntries(teamSessionId: string): Promise<readonly RemoteLedgerEntryValue[]> {
        const root = assertBoundRoot('team.getLedgerPage', teamSessionId)
        return rootLedgerEntries(root).map((record) => ledgerEntryWire(record))
      },
      async countEntries(teamSessionId: string): Promise<number> {
        const root = assertBoundRoot('team.getLedgerPage', teamSessionId)
        return rootLedgerEntries(root).length
      },
    },

    // --- 6/12 admission: the TeamRuntime facade (NEVER the claimed caller) ----------
    admission: {
      async performAction(
        request: S6RemoteAdmissionRequest,
        caller: ActionCaller,
      ): Promise<TeamRuntimeActionOutcome> {
        // P9-S8 (F1-lite v3): admit on the ADDRESSED root (guard-asserted),
        // never the closure bound root — F1-lite v1 fixed team.create but
        // left this port on the bound root, so every host-owned team's
        // member action executed on the boot team (attempt-25 S5: the
        // worker instance + ledger landed on the bound root while the UI
        // projected the handoff root, whose static generation then made the
        // post-create pull a G2 duplicate).
        const addressedRoot = assertBoundRoot(
          request.action === 'create-member'
            ? 'member.create'
            : request.action === 'send-message'
              ? 'member.send'
              : 'member.followup',
          request.rootSessionId,
        )
        const base = {
          rootSessionId: addressedRoot as TeamSessionId,
          caller,
          requestToken: request.requestToken,
        }
        let facadeRequest: TeamRuntimeActionRequest
        if (request.action === 'create-member') {
          facadeRequest = {
            ...base,
            action: 'create-member',
            ...(request.delegationTemplateId !== undefined
              ? { delegationTemplateId: request.delegationTemplateId }
              : {}),
            ...(request.delegationInstanceId !== undefined
              ? { delegationInstanceId: request.delegationInstanceId }
              : {}),
            ...(request.payload !== undefined ? { payload: { ...request.payload } } : {}),
          }
        } else if (request.action === 'send-message') {
          // The authoritative recipient/body come from the parsed params;
          // the client's extra payload fields merge UNDER them (no
          // override of the authority fields).
          const payload: Record<string, unknown> = { ...(request.payload ?? {}) }
          payload['recipientInstanceId'] = request.targetInstanceId
          payload['body'] = request.body
          if (request.subject !== undefined) payload['subject'] = request.subject
          facadeRequest = {
            ...base,
            action: 'send-message',
            targetInstanceId: request.targetInstanceId as InstanceId,
            payload,
          }
        } else {
          facadeRequest = {
            ...base,
            action: 'follow-up',
            targetInstanceId: request.targetInstanceId as InstanceId,
            // ROUND 83 — THE DELIVERY LAW at the facade. `async` is closed to the WORK actions
            // (`delegate` / `follow-up`) by the facade's own validation: Phase A commits the durable
            // admission and that receipt is returned; Phase B/C detach into the Team runtime WITHOUT
            // the caller's signal. The management request therefore never waits on — and never
            // observes — the Member's turn; the answer is the delivery acknowledgement.
            execution: 'async',
            ...(request.payload !== undefined ? { payload: { ...request.payload } } : {}),
          }
        }
        return options.runtime.performAction(facadeRequest)
      },
    },

    // --- 7/12 lifecycle: the LifecycleService (the only lifecycle authority) --------
    lifecycle: {
      async archive(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord> {
        // F1-lite v3: the asserted addressed root (host-owned teams).
        const root = assertBoundRoot('member.archive', teamSessionId)
        const result = await options.lifecycle.archiveMember({
          rootSessionId: root as TeamSessionId,
          instanceId: instanceId as InstanceId,
        })
        return result as unknown as RemoteSafeRecord
      },
      async restore(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord> {
        // F1-lite v3: the asserted addressed root (host-owned teams).
        const root = assertBoundRoot('member.restore', teamSessionId)
        const result = await options.lifecycle.restoreMember({
          rootSessionId: root as TeamSessionId,
          instanceId: instanceId as InstanceId,
        })
        return result as unknown as RemoteSafeRecord
      },
      async dispose(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord> {
        // F1-lite v3: the asserted addressed root (host-owned teams).
        const root = assertBoundRoot('member.dispose', teamSessionId)
        const result = await options.lifecycle.disposeMember({
          rootSessionId: root as TeamSessionId,
          instanceId: instanceId as InstanceId,
        })
        return result as unknown as RemoteSafeRecord
      },
    },

    // --- 8/12 override: the governance-override admission ----------------------------
    override: {
      async get(
        teamSessionId: string,
        capability: string,
        scope?: 'team' | 'instance',
        targetInstanceId?: string,
      ): Promise<RemoteSafeRecord | null> {
        const root = assertBoundRoot('override.get', teamSessionId)
        const records = options.overrideRecords(root)
        const effectiveScope = scope ?? 'team'
        // ENDPOINT SEMANTICS (the mixed-kind closure, external review of
        // PR #47): `override.get` is the HUMAN read plane. The durable
        // slot identity (governance/slot.ts) is KIND + scope +
        // rootSessionId + instanceId — the capability is a VALUE inside
        // the row (the full-slot re-issue `values` map), never part of
        // the key. The TeamGovernance per-member editor reads and writes
        // the EXPLICIT HUMAN override slot (the client documents the read
        // as "the Explicit Human Override record"; the set/reset handlers
        // close the slot by the host-derived authority — a human caller
        // lands in the human-override slot). So the LATEST row is
        // selected per the FULL slot identity INCLUDING KIND:
        // member/leader-kind rows (autonomy-overlay) live in their own
        // lane — the canonical effective-policy read consumes them as
        // the overlay layers — and a member-kind generation is NEVER
        // surfaced here: each kind's slot has its OWN independent
        // generation sequence (the write-path guard, selectSlotWinner,
        // is already kind-scoped — a non-human generation is never a
        // valid human CAS input).
        const inSlot = (record: RemoteSafeRecord): boolean => {
          if (record['kind'] !== 'human-override') return false
          if (record['scope'] !== effectiveScope) return false
          if (effectiveScope === 'instance' && record['instanceId'] !== targetInstanceId) return false
          if (effectiveScope === 'team' && record['instanceId'] !== undefined) return false
          return true
        }
        // The CURRENT LATEST slot winner (any capability) WITHIN the
        // human slot. The slot is a FULL-SLOT re-issue lane: the latest
        // row is the COMPLETE current state of the slot, so the read
        // derives from THAT row ONLY:
        //
        // - the target capability present in the latest row -> that row
        //   (value + its generation — the generation the WRITE path
        //   validates the next `expectedGeneration` guard against);
        // - the target capability ABSENT from the latest row -> null at
        //   the slot. This covers the RESET TOMBSTONE (the empty `values`
        //   re-issue — the durable audit-preserving reset, PR-A / ADR-03;
        //   the pre-PR-A wire behavior, when the old reset deleted the
        //   record and a read after a reset found nothing) AND a latest
        //   row written for a DIFFERENT capability after a reset: an older
        //   history row carrying the capability is AUDIT-ONLY and is NEVER
        //   scanned (resurrecting it would (a) show a value the reset
        //   revoked and (b) hand the client the OLD row's generation,
        //   making the next guarded write false-conflict against the
        //   LATEST row the guard actually checks — a deterministic
        //   OVERRIDE_GENERATION_CONFLICT with zero concurrent writers).
        let slotWinner: RemoteSafeRecord | null = null
        for (const record of records) {
          if (!inSlot(record)) continue
          const generation = record['generation']
          if (!isSafeInt(generation)) continue
          if (slotWinner === null || generation > (slotWinner['generation'] as number)) slotWinner = record
        }
        if (slotWinner === null) return null
        const values = slotWinner['values']
        if (!isPlainRecord(values) || !(capability in values)) return null
        return slotWinner
      },
      async set(request: S6RemoteOverrideSetRequest, caller: ActionCaller): Promise<RemoteSafeRecord> {
        const root = assertBoundRoot('override.set', request.teamSessionId)
        const authority = authorityOf(caller, leaderInstanceId)
        const scope = request.scope ?? 'team'
        const instanceId = scope === 'instance' ? request.targetInstanceId : undefined
        if (scope === 'instance' && (instanceId === undefined || instanceId.length === 0)) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.OVERRIDE_TARGET_REQUIRED,
            'override.set with instance scope requires a targetInstanceId',
            { reason: 'missing-target' },
          )
        }
        // pre-alpha3 PR-A (ADR-03): the SINGLE governance mutation
        // authority — slot closure by authority + the write-time
        // envelope + external-hard checks + the chain serialization +
        // the durable commit BEFORE the ack. The record id is minted
        // server-side by the service (the remote contract carries NO
        // client-supplied record id).
        // pre-alpha3 W1 fix-A (F10): the optional client-supplied
        // expectedGeneration (remote contract v7) is forwarded VERBATIM
        // into the service's optimistic guard (ABSENT = legacy, no
        // conflict check — the conditional spread keeps the field
        // structurally absent, so the service sees exactly the
        // pre-v7 call shape; PRESENT = the stale-UI overwrite the shared
        // Team chain alone does not catch → typed
        // OVERRIDE_GENERATION_CONFLICT, zero write).
        const result = await options.governance.setOverride({
          authority,
          rootSessionId: root,
          scope,
          ...(instanceId !== undefined ? { instanceId } : {}),
          ...(request.expectedGeneration !== undefined
            ? { expectedGeneration: request.expectedGeneration }
            : {}),
          cells: { [request.capability]: request.value as unknown as PolicyEntry },
        })
        // Both branches report the slot state as an override record: a
        // changed set is the freshly committed record; a no-change set is
        // the current slot winner (the desired state already holds — the
        // winner is always present on that branch: a non-empty cell set
        // can never be a no-op against an empty slot).
        const admitted = result.changed
          ? result.record
          : (result.current as OverrideRecordView)
        const record: Record<string, unknown> = {
          recordId: admitted.recordId,
          kind: admitted.kind,
          scope: admitted.scope,
          rootSessionId: admitted.rootSessionId,
          values: admitted.values as unknown as RemoteSafeRecord,
          generation: admitted.generation,
          updatedAt: admitted.updatedAt,
        }
        if (admitted.instanceId !== undefined) record['instanceId'] = admitted.instanceId
        if (admitted.origin !== undefined) record['origin'] = admitted.origin
        if (!result.changed) record['noChange'] = true
        return record as RemoteSafeRecord
      },
      async mutatePermission(
        request: S6RemotePermissionMutateRequest,
        caller: ActionCaller,
      ): Promise<RemoteSafeRecord> {
        const root = assertBoundRoot('override.mutatePermission', request.teamSessionId)
        // THE server-side authority derivation (the override-lane mirror):
        // a bound human session answers {kind:'operator'} (the PR3-pinned
        // legacy explicit-capability admission — operator mutations are not
        // envelope-gated), the Leader lane answers {kind:'leader'} (full
        // carrier gate), a MEMBER caller answers a member authority the
        // governance service rejects typed (members never mutate).
        // ROUND 8 (BLOCK-5): this documented intent is now ACTUALLY the
        // behavior — the method joined MUTATION_METHODS, so `caller` is the
        // claim DERIVED and VALIDATED by s6-principal's deriveMutationActor
        // (durable leader row / owned durable member rows / addressed-team
        // human binding), not the old host-operator default that made every
        // caller an operator and the claim inert.
        const authority = authorityOf(caller, leaderInstanceId)
        const permission = options.permission
        const canonicalize = options.permissionCanonicalize
        if (permission === undefined) {
          throw new Error(
            'override.mutatePermission: the governance permission lane is unwired on this surface — zero write',
          )
        }
        // SERVER-SIDE canonicalization at the TARGET member's effective
        // workspace (durable member row, else the durable TeamSession
        // default — the FIX-3 doctrine; NO durable row → refusal, never the
        // acting row's tail).
        const rules: Record<string, unknown>[] = []
        for (const rule of request.rules) {
          if (rule.matcher.kind === 'exec') {
            // ROUND 7 (parent item 3): the CLOSED structured exec intent is
            // canonicalized SERVER-SIDE into the EXACT execution fingerprint
            // (no client-supplied fingerprint ever reaches the overlay).
            if (permission.canonicalizeExecIntent === undefined) {
              throw new Error(
                'override.mutatePermission: exec-intent canonicalization is unwired (no exec canonicalizer seam) — refusing, zero write',
              )
            }
            const resource = await permission.canonicalizeExecIntent(
              root,
              request.memberInstanceId,
              rule.matcher.intent,
            )
            rules.push({
              operationClass: rule.operationClass,
              matcher: { kind: 'fingerprint', resource },
              effect: rule.effect,
            })
            continue
          }
          // File matcher: canonicalize at the ADDRESSED root's TARGET member
          // effective workspace (durable member row, else the durable
          // TeamSession default — the FIX-3 doctrine; NO durable row ->
          // refusal, never the acting row's tail). `root` is the REQUEST's
          // bound session (assertBoundRoot is per-call addressed).
          if (canonicalize === undefined) {
            throw new Error(
              'override.mutatePermission: file-rule canonicalization is unwired (no fs provider seam) — refusing, zero write',
            )
          }
          const workspace =
            (options.repositories.memberInstances.get(
              root as never,
              request.memberInstanceId as never,
            )?.workspace as string | undefined) ??
            (options.repositories.teamSessions.get(root as never)?.defaultWorkspace as string | undefined)
          if (typeof workspace !== 'string' || workspace.length === 0) {
            throw new Error(
              'override.mutatePermission: the addressed team/member has no durable effective workspace — refusing, zero write',
            )
          }
          const resource = await canonicalize(rule.matcher.value, workspace)
          rules.push({
            operationClass: rule.operationClass,
            matcher: { kind: rule.matcher.kind, resource },
            effect: rule.effect,
          })
        }
        const result = (await permission.mutatePermission({
          authority,
          teamSessionId: root,
          memberInstanceId: request.memberInstanceId,
          kind: request.kind,
          mutationId: request.mutationId,
          // ROUND 7 (parent item 4): the wire REQUIRES reason (option (a):
          // an honest contract beats a fabricated default under PR1
          // provenance semantics) — the propagation is unconditional.
          reason: request.reason,
          rules,
          // A4-PR5: the APPROVER identity for the durable-proposal lane —
          // the DERIVED caller (s6-principal's validation, never a host
          // claim). A bound-human remote call approves under its own human
          // identity; a Leader call is answered by the governance service's
          // own synthesized Leader caller and ignores this. The lane is a
          // Record passthrough, so no seam member is added anywhere.
          approvalCaller: caller,
        })) as Record<string, unknown>
        // A4-PR5: the PENDING arm rides the closed projection HONESTLY —
        // `changed:false` plus the named reason is the whole truth (a durable
        // proposal opened, nothing committed), and the reason slot is exactly
        // the discriminator the PR2 ceiling refusals already ride. The first
        // design here THREW a typed `PERMISSION_MUTATION_APPROVAL_PENDING`;
        // measured dead through the real dispatcher: the throw-proof mapper
        // passes ONLY codes from the closed REMOTE_BACKING_ERROR_CODES
        // vocabulary, an approval-pending code is not a member (joining it is
        // a remote-contract change outside PR5), so the refusal would have
        // arrived as INTERNAL_ERROR — indistinguishable from a crash, which
        // is how an approval gets lost on the floor. The case HANDLE
        // (approvalCaseId) stays off v7 by the closed FIELD SET — but it is
        // genuinely recoverable over v7: `getProjection` counts the policy-
        // category rows and `getLedgerPage` payloads carry the proposal rows
        // and the approval case's identity (and the ask's identity
        // correlation is deterministic), so the recovery route exists on the
        // read plane, not only in the approval lane. The terminal arms (`mutation-stale` / `denied` /
        // `authority-unavailable`) ride the same slot; the v7 contract SHAPE
        // is untouched. (A lane test pins all of this through the real
        // throw-proof dispatcher — a4p5 lane B, the s6 seam group.)
        const safe: { [key: string]: string | boolean } = { changed: result['changed'] === true }
        if (typeof result['code'] === 'string') safe['code'] = result['code']
        if (typeof result['reason'] === 'string') safe['reason'] = result['reason']
        if (safe['changed'] === true) {
          // A4-PR6 §6.A — the RUNTIME BOUNDARY OBSERVATION: fired only AFTER
          // the durable commit, never on a refusal (a refused mutation changed
          // nothing to re-check). The service's `observeRuntime` is pinned
          // never-throw / never-block (a minted warning NEVER rides the
          // mutation's response — spec §15.2); the fire-and-forget rides that
          // invariant, and the ack/discovery plane stays `intervention.*`.
          void observeGovernanceBoundary(root)
        }
        return safe
      },
      async getPermission(
        request: { readonly teamSessionId: string; readonly memberInstanceId: string },
        caller: ActionCaller,
      ): Promise<RemoteSafeRecord> {
        const root = assertBoundRoot('override.getPermission', request.teamSessionId)
        // ROOT BLOCK-1 (AD-1): the ACCESS GATE lives at the wire seam — the
        // read projection below stays pure. The transport-authenticated
        // operator (the connection-gate principal a READ derives to by the
        // EXISTING default — no new derivation branch) may read; an
        // INSTANCE caller may read ONLY the Leader position (the governance
        // actor) or its OWN overlay — a member reading another member's
        // authority is refused typed (the per-(team,member) addressing law;
        // this grants NO new authority, it only narrows who may read).
        if (caller.kind === 'instance') {
          const callerInstanceId = String(caller.instanceId)
          if (
            callerInstanceId !== LEADER_INSTANCE_ID &&
            callerInstanceId !== request.memberInstanceId
          ) {
            throw new TeamPluginError(
              S6_PRINCIPAL_ERROR_CODES.PRINCIPAL_INVALID,
              `remote method 'override.getPermission': instance caller '${callerInstanceId}' may not read the overlay of instance '${request.memberInstanceId}' (self-read or Leader only)`,
              { reason: 'cross-member-read-refused', caller: callerInstanceId, target: request.memberInstanceId },
            )
          }
        }
        const permission = options.permission
        if (permission === undefined || permission.getPermission === undefined) {
          throw new Error(
            'override.getPermission: the permission overlay read seam is unwired on this surface — zero read, zero write',
          )
        }
        // PURE READ through the root-assembled append-narrowed projection;
        // this result is NEVER consulted by execution/authorization (ADR §9
        // — the decision plane's inputs do not include the read lane).
        return (await permission.getPermission(root, request.memberInstanceId)) as RemoteSafeRecord
      },
      async reset(
        request: S6RemoteOverrideResetRequest,
        caller: ActionCaller,
      ): Promise<{ readonly removed: boolean }> {
        const root = assertBoundRoot('override.reset', request.teamSessionId)
        const authority = authorityOf(caller, leaderInstanceId)
        const scope = request.scope ?? 'team'
        const instanceId = scope === 'instance' ? request.targetInstanceId : undefined
        // pre-alpha3 PR-A (ADR-03): the reset flows through the SINGLE
        // governance mutation authority — the slot is closed by the
        // authority (a member can only reset its OWN instance slot — the
        // team-scope reset hole the forked direct-delete path opened is
        // closed), the generation guard applies, and the reset is a
        // higher-generation TOMBSTONE re-issue (never a storage delete —
        // audit-preserving), committed durably BEFORE the ack.
        // pre-alpha3 W1 fix-A (F10): the optional client-supplied
        // expectedGeneration (remote contract v7) is forwarded VERBATIM
        // into the service's optimistic guard (ABSENT = legacy, no
        // conflict check; PRESENT = typed
        // OVERRIDE_GENERATION_CONFLICT with zero write on a stale
        // winner — the same stale-UI overwrite class as override.set).
        const result = await options.governance.resetOverride({
          authority,
          rootSessionId: root,
          scope,
          ...(instanceId !== undefined ? { instanceId } : {}),
          ...(request.expectedGeneration !== undefined
            ? { expectedGeneration: request.expectedGeneration }
            : {}),
        })
        return { removed: result.removed }
      },
    },

    // --- 9/12 policyState: the mutation service (invariant 40: explicit only) -------
    policyState: {
      async read(teamSessionId: string): Promise<RemoteSafeRecord> {
        const root = assertBoundRoot('policyState.get', teamSessionId)
        const view = policyStateReadOf(options.mutationTransitions(root))
        // R2-1 (BQ-10): the surface reports the CURRENT state plus the
        // AVAILABLE AUTHORIZED TRANSITIONS — the bound blueprint's closed
        // state set (default + the declared states, declaration order)
        // minus the state already active (a self-transition is a no-op
        // the surface does not advertise). The frozen
        // RemotePolicyStateGetValue.state is an open RemoteSafeRecord, so
        // the additive key passes the remote plane unchanged. No impact
        // PREVIEW is invented: the backend provides no preview surface
        // for a not-yet-admitted transition (adjudication, documented in
        // S7R2-result.md). The A31 rejection semantics are untouched: an
        // out-of-closed-set target still fails POLICY_STATE_UNKNOWN and a
        // member actor still fails UNAUTHORIZED_TRANSITION (switchState).
        // pre-alpha3 W1 fix-A (F11): the closed set is the ADDRESSED
        // team's bound Blueprint — the durable TeamSession's bound
        // snapshot resolved under the production three-case contract
        // (bound-blueprint.ts, the SAME per-root authority the
        // Governance service's closed-set check resolves against): a
        // BOUND ref NEVER consults the host boot Blueprint (on a
        // multi-team host the boot team's policyStates are not the
        // addressed team's — the Remote precheck world must equal the
        // Governance world); an unresolvable ref / a content hash the
        // catalog cannot reproduce fails closed typed (the
        // resolveTargetBlueprint vocabulary); a no-ref pre-repair
        // legacy row IS the row anchor by definition (the documented
        // legacy binding, not a fallback to a different blueprint).
        const bound = resolveTargetBlueprint(root)
        const closedStates = new Set<string>([
          DEFAULT_POLICY_STATE_ID,
          ...bound.policyStates.map((state) => state.id),
        ])
        const availableTransitions = [...closedStates].filter(
          (stateId) => stateId !== view.stateId,
        )
        return {
          ...(view as unknown as RemoteSafeRecord),
          availableTransitions,
        }
      },
      async switchState(
        request: S6RemotePolicyStateSwitchRequest,
        caller: ActionCaller,
      ): Promise<RemoteSafeRecord> {
        const root = assertBoundRoot('policyState.set', request.teamSessionId)
        const target = request.target
        const stateId = target['stateId']
        // pre-alpha3 W1 fix-A (F11): the Remote performs SHAPE validation
        // ONLY here — the frozen param parser already closed the record
        // shape (`stateId` string + the `cells` record), and this port
        // re-asserts the string against direct port callers. The SEMANTIC
        // closed-set check is the Governance service's authority,
        // resolved per root against the ADDRESSED team's bound Blueprint
        // (the durable TeamSession's bound snapshot — the S6 service
        // deps' per-root policyStates) under the production three-case
        // contract (bound-blueprint.ts): a BOUND ref NEVER consults the
        // host boot Blueprint — on a multi-team host a boot-Blueprint
        // precheck world would DISAGREE with the Governance world (an
        // addressed-legal state absent from the boot team's policyStates
        // rejected at the wire, a boot-legal state outside the addressed
        // team accepted at the wire); a no-ref pre-repair legacy row IS
        // the row anchor by definition (the documented legacy binding,
        // not a fallback to a different blueprint). An unknown state now
        // surfaces as the service's typed POLICY_STATE_UNKNOWN (a closed
        // backing code — dispatcher invariant 4b pass-through); a bound
        // ref the authority cannot reproduce surfaces as the service's
        // typed POLICY_STATE_SNAPSHOT_MISMATCH (same pass-through).
        if (typeof stateId !== 'string') {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.POLICY_STATE_UNKNOWN,
            `policyState.set target carries a non-string stateId (${String(stateId)})`,
            { reason: 'malformed-state', stateId: String(stateId) },
          )
        }
        // pre-alpha3 PR-A (ADR-03): the switch flows through the SINGLE
        // governance mutation authority — the service's closed-set check
        // (per the ADDRESSED root's bound Blueprint, F11) keeps the typed
        // wire code, a self-transition is a typed no-op, and the durable
        // ledger row is committed BEFORE the ack (the R2-1 fire-and-
        // schedule window is closed).
        const result = await options.governance.switchPolicyState({
          actor: actorOf(caller, root, leaderInstanceId),
          rootSessionId: root,
          target: target as unknown as PolicyStateView,
        })
        if (!result.changed) {
          // Self-transition: the target state is already active (no new
          // row). The additive noChange key is honest on the open record.
          return { stateId: result.state.stateId, noChange: true }
        }
        const transition = result.transition
        return {
          entryId: transition.entryId,
          origin: transition.origin,
          state: transition.state as unknown as RemoteSafeRecord,
          requestedAtStep: transition.requestedAtStep,
          effectiveFromStep: transition.effectiveFromStep,
        }
      },
    },

    // --- 10/12 compatibility: the per-root prober (durable state; no local recompute) ---
    // S1-H2 (repair 20260927): every compatibility.* method resolves the
    // ADDRESSED TeamSession first (assertBoundRoot) and then reads/probes/
    // acknowledges through the prober that OWNS that root's generation
    // line — the factory-supplied per-root prober (bound to the root's own
    // bound blueprint snapshot, serialized on that root's shared
    // coordination chain). The boot root's prober is NEVER consulted for a
    // foreign-but-owned root (the cross-team state leak the repair closes);
    // a state-absent error names the ADDRESSED root, not the boot root.
    compatibility: {
      async current(teamSessionId: string): Promise<RemoteSafeRecord> {
        const addressed = assertBoundRoot('compatibility.get', teamSessionId)
        const state = await options.compatibilityFor(addressed).current()
        if (state === undefined) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_ABSENT,
            `no durable compatibility state exists for TeamSession '${addressed}'`,
            { reason: 'state-absent' },
          )
        }
        return compatibilityCurrentOf(state as unknown as Record<string, unknown>)
      },
      async acknowledge(
        teamSessionId: string,
        requirementId: string,
        caller: ActionCaller,
        note?: string,
      ): Promise<RemoteSafeRecord> {
        const addressed = assertBoundRoot('compatibility.ack', teamSessionId)
        const verdict = await options.compatibilityFor(addressed).acknowledge({
          requirementId,
          acknowledgedBy: caller.kind === 'human' ? caller.humanId : caller.instanceId,
          ...(note !== undefined ? { note } : {}),
        })
        return verdict as unknown as RemoteSafeRecord
      },
      async probe(teamSessionId: string, trigger: string): Promise<RemoteSafeRecord> {
        const addressed = assertBoundRoot('compatibility.reprobe', teamSessionId)
        if (!(PROBE_TRIGGER_VALUES as readonly string[]).includes(trigger)) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
            `compatibility.reprobe names trigger '${trigger}' outside the closed vocabulary`,
            { reason: 'unknown-trigger', trigger },
          )
        }
        const outcome = await options.compatibilityFor(addressed).probe(trigger as (typeof PROBE_TRIGGER_VALUES)[number])
        return outcome as unknown as RemoteSafeRecord
      },
    },

    // --- 11/12 handoff: the handoff service (§34.4 fail-closed triad) ---------------
    handoff: {
      async prepareSource(sourceSessionId: string): Promise<RemoteSafeRecord> {
        // P8-S7-R4 A28: the producer is injected by the production root
        // (the DSH public sessionQuery authority + the deterministic
        // digest). ABSENT (the S5A boot world / test worlds without the
        // session read service) → fail closed exactly as before.
        const producer = options.handoffPrepare
        if (producer === undefined) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.HANDOFF_PREPARE_UNAVAILABLE,
            `the production root exposes no DSH public session read surface for handoff prepare (source session '${sourceSessionId}')`,
            { reason: 'source-surface-unavailable' },
          )
        }
        return producer(sourceSessionId)
      },
      async start(
        sourceSessionId: string,
        requestToken: string,
        staged?: RemoteSafeRecord,
      ): Promise<RemoteSafeRecord> {
        const state = await options.handoff.startTeamFromHere({
          requestToken,
          sourceSessionId,
          ...(staged !== undefined ? { staged } : {}),
        })
        return state as unknown as RemoteSafeRecord
      },
    },

    // --- 12/12 legacy: the frozen read-only reader (fail-closed without a home) -----
    // A4-PR6 §6.B (contract v8) — the intervention plane. The projection
    // reads (list/get) run the ONE projection kit over the reserved
    // options; the verb entry (act) is a FRESH ROUTER onto the two
    // authoritative planes — warnings fold into the governance-warning
    // lane's acknowledge, approval legs drive the EXISTING control
    // service entries (no decision logic is re-implemented here, A1-2).
    // Every refusal that has a frozen wire code propagates UNCHANGED
    // (invariant 4b); only the wiring gaps mint the typed `internal-error`
    // (reason `port-unwired`), mirroring the generic lane.
    intervention: {
      async list(request) {
        const root = assertBoundRoot('intervention.list', request.teamSessionId)
        return projectForRoot(root, request.caller)
      },
      async get(request) {
        const root = assertBoundRoot('intervention.get', request.teamSessionId)
        const items = await projectForRoot(root, request.caller)
        const item = items.find((candidate) => candidate['interventionId'] === request.interventionId)
        if (item === undefined) {
          throw remoteContractError(
            'INTERVENTION_NOT_FOUND',
            `intervention.get: no intervention item '${request.interventionId}' is currently projected for team '${root}'`,
            { interventionId: request.interventionId },
          )
        }
        return item
      },
      async act(request) {
        const root = assertBoundRoot('intervention.act', request.teamSessionId)
        if (request.interventionId.startsWith('int-warn-')) {
          // The WARNING plane's verb entry. `acknowledge` is the ONLY
          // action this arm exists for; an approval action addressed at a
          // warning id is a misused verb entry, refused BEFORE any write
          // (and vice versa below). The service folds the durable
          // acknowledgement fact itself — this lane holds no ack logic.
          if (request.action !== 'acknowledge') {
            throw remoteContractError(
              'malformed-params',
              `intervention.act: action '${request.action}' does not address a governance warning (the warning plane knows only 'acknowledge')`,
              { reason: 'action-plane-mismatch' },
            )
          }
          if (options.governanceWarning === undefined) {
            throw remoteContractError(
              'internal-error',
              'intervention.act: the governance-warning lane is unwired on this surface — zero write',
              { reason: 'port-unwired' },
            )
          }
          const callerPrincipalId =
            request.caller.kind === 'human' ? request.caller.humanId : root
          const outcome = await options.governanceWarning.acknowledge({
            teamSessionId: root,
            interventionId: request.interventionId,
            callerPrincipalId,
            ...(request.note !== undefined ? { note: request.note } : {}),
          })
          if (outcome.kind === 'not-found') {
            throw remoteContractError(
              'INTERVENTION_NOT_FOUND',
              `intervention.act: no warning item '${request.interventionId}' is currently projected for team '${root}'`,
              { interventionId: request.interventionId },
            )
          }
          if (outcome.kind === 'not-acknowledgeable') {
            // The item is VISIBLE (the corrupt/migration state is exactly
            // what the client must see) but the act identity does not
            // exist to acknowledge — the projection has no ack-able row.
            // PR6 ruling: refuse under the intervention plane's own frozen
            // NOT_FOUND code with the discriminating reason in details,
            // rather than minting new frozen codes mid-contract-change.
            throw remoteContractError(
              'INTERVENTION_NOT_FOUND',
              `intervention.act: warning '${request.interventionId}' is not acknowledgeable (${outcome.reason})`,
              { interventionId: request.interventionId, reason: 'not-acknowledgeable', cause: outcome.reason },
            )
          }
          return { outcome: outcome.kind }
        }
        // The APPROVAL arm: id is `int-<approvalCaseId>`; the CURRENT leg's
        // requestId is re-read FRESH (a stale leg id is never accepted).
        if (options.interventionControl === undefined) {
          throw remoteContractError(
            'internal-error',
            'intervention.act: the control source is unwired on this surface — zero write',
            { reason: 'port-unwired' },
          )
        }
        const approvalCaseId = request.interventionId.slice('int-'.length)
        const summaries = await options.interventionControl.listOpenApprovalCases({
          rootSessionId: root,
        })
        const summary = summaries.find(
          (candidate) => candidate.state.identity.approvalCaseId === approvalCaseId,
        )
        const currentLeg = summary?.state.currentLeg
        if (currentLeg === undefined) {
          throw remoteContractError(
            'INTERVENTION_NOT_FOUND',
            `intervention.act: no OPEN approval case backs '${request.interventionId}' on team '${root}' (the case left the open projection — decided or never existed)`,
            { interventionId: request.interventionId },
          )
        }
        if (request.action === 'acknowledge') {
          throw remoteContractError(
            'malformed-params',
            "intervention.act: action 'acknowledge' does not address an approval leg (the reviewer plane knows allow/deny/escalate)",
            { reason: 'action-plane-mismatch' },
          )
        }
        if (request.action === 'escalate') {
          if (options.interventionEscalate === undefined) {
            throw remoteContractError(
              'internal-error',
              'intervention.act: the escalate closure is unwired on this surface — zero write',
              { reason: 'port-unwired' },
            )
          }
          await options.interventionEscalate({
            rootSessionId: root,
            caller: request.caller,
            requestId: currentLeg.requestId,
            ...(request.note !== undefined ? { reason: request.note } : {}),
          })
          return { outcome: 'escalated' }
        }
        // allow | deny: the EXISTING v4 control entry (bound-root guard,
        // typed unwired refusal, durable exactly-once semantics — ALL
        // reused, nothing re-implemented).
        await resolveControl(
          root,
          currentLeg.requestId,
          request.action === 'allow' ? 'allow' : 'deny',
          request.note,
          request.caller,
        )
        return { outcome: 'decided' }
      },
      async permissionAdministration(request) {
        const root = assertBoundRoot('override.getPermissionAdministration', request.teamSessionId)
        if (options.permissionAdministration === undefined) {
          throw remoteContractError(
            'internal-error',
            'override.getPermissionAdministration: the v8 governance read seam is unwired on this surface — zero read',
            { reason: 'port-unwired' },
          )
        }
        const rich = await options.permissionAdministration({
          rootSessionId: root,
          ...(request.memberInstanceId !== undefined
            ? { memberInstanceId: request.memberInstanceId }
            : {}),
        })
        // THE STRIP runs here, at the port edge — the same function the
        // generic dispatcher's handler runs (imported, not mirrored).
        return validateRemotePermissionAdministration(rich, 'administration')
      },
    },
    legacy: {
      async inspect(dshHome: string, workspaceCwd?: string, projectDir?: string): Promise<RemoteSafeRecord> {
        if (options.legacyHome === undefined) {
          throw new TeamPluginError(
            S6_REMOTE_ERROR_CODES.LEGACY_HOME_UNAVAILABLE,
            "this production root carries no legacy home port (the boot world does not bind one); legacy.inspect is fail-closed",
            { reason: 'legacy-home-unavailable' },
          )
        }
        const inspection = options.legacyInspect(options.legacyHome, {
          dshHome,
          ...(workspaceCwd !== undefined ? { workspaceCwd } : {}),
          ...(projectDir !== undefined ? { projectDir } : {}),
        })
        return inspection as unknown as RemoteSafeRecord
      },
    },

    // --- 13/13 messaging: the P6-T3 coordinator (T12-V16) ------------------------
    // `member.send` is the ONLY team-scoped remote method that needs live
    // delivery at admission time: the pre-fix facade-only path left every
    // relay intent undelivered until a `recoverPendingDeliveries` scan
    // happened to run (the T12 window latch, runs #5-#13). The port asserts
    // the bound root (fail-closed) and hands the FULL request — caller
    // included — to the injected coordinator, whose self-send policy,
    // direct/mediated plan, and at-least-once contract match the team tool
    // path exactly.
    messaging: {
      sendTeamMessage(request: SendTeamMessageRequest): Promise<SendTeamMessageOutcome> {
        return options.messaging.sendTeamMessage({
          ...request,
          rootSessionId: assertBoundRoot('member.send', request.rootSessionId),
        })
      },
    },
  }
}

// --- the category handlers (the async mirror of the frozen nine) ------------------------

/** One async category handler as wired by the production dispatcher. */
type S6CategoryHandler = (
  method: string,
  params: RemoteMethodParams,
  envelope: RemoteRequest,
) => Promise<RemoteHandlerOutcome>

/**
 * Wire the thirteen ports into the nine category handlers.
 *
 * Every value shape mirrors the frozen handler byte-for-byte (the wire
 * contract). The claim-carrying methods derive the principal through the
 * A32 seam BEFORE the port call (the port acts on the derived caller).
 */
function buildS6CategoryHandlers(ports: S6RemotePorts, principal: ServerPrincipalDerivation) {
  return {
    [REMOTE_CATEGORIES.CATALOG]:
      ((method: string, params: RemoteMethodParams): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'catalog.list': {
            return ports.catalog.list().then((blueprints) => ({ data: { blueprints } }))
          }
          case 'catalog.get': {
            const getParams = params as RemoteCatalogGetParams
            return ports
              .catalog.get(getParams.blueprintId, getParams.blueprintRevision)
              .then((blueprint) => ({ data: { blueprint } }))
          }
          default:
            return Promise.reject(new Error(`catalog handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.INTENT]:
      ((method: string, params: RemoteMethodParams): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'intent.probe': {
            const probeParams = params as RemoteIntentProbeParams
            return ports
              .intent.probe(probeParams.blueprintId, probeParams.blueprintRevision, probeParams.environmentFacts)
              .then((compatibility) => ({ data: { compatibility } }))
          }
          default:
            return Promise.reject(new Error(`intent handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.TEAM]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'team.create': {
            // pre-alpha3 PR-F (plan §F.3) — the shared parser already
            // validated the closed field set per wire version; the
            // ENVELOPE version is translated to the SEMANTIC create flavor
            // by the contracts semantic adapter (the only version branch
            // in the wire surface), and this handler routes on the flavor:
            // embedded-work (the optional `initialWork`) vs workspace
            // (the optional `workspace`, NO initial work).
            const flavor = teamCreateFlavorOf(envelope.version)
            if (flavor === TEAM_CREATE_FLAVORS.workspace) {
              const workspaceCreateParams = params as RemoteTeamCreateParamsV2
              return ports
                .teamCreateWorkspace.create(
                  workspaceCreateParams.rootSessionId,
                  workspaceCreateParams.blueprintId,
                  workspaceCreateParams.blueprintRevision,
                  workspaceCreateParams.workspace,
                )
                .then((created) => ({ data: { path: created['path'], durable: created['durable'], bind: created['bind'] } }))
            }
            const createParams = params as RemoteTeamCreateParams
            return ports
              .teamCreateEmbeddedWork.create(
                createParams.rootSessionId,
                createParams.blueprintId,
                createParams.blueprintRevision,
                createParams.initialWork,
              )
              .then((created) => ({ data: { path: created['path'], durable: created['durable'], bind: created['bind'] } }))
          }
          case 'team.admitInitialWork': {
            // TCM vNext §15.6 (G1) — the v2-only creation-time initial
            // work command (team-scoped: the created team must exist and
            // be owned). The port runs the SAME Root-specific authority
            // the v1 create's initialWork uses; typed failures pass
            // through the dispatcher unchanged (the closed backing
            // vocabulary, invariant 4b).
            const admitParams = params as RemoteTeamAdmitInitialWorkParams
            return ports
              .teamAdmitInitialWork.admit(
                admitParams.rootSessionId,
                admitParams.requestToken,
                admitParams.prompt,
                admitParams.attachedContext,
              )
              .then((result) => ({ data: result }))
          }
          case 'team.listRoots': {
            // D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
            // durable ownership / root-identity query. The version-aware
            // param parser guarantees the request version is 3 (an
            // older-version request is typed-rejected before dispatch).
            // READ-ONLY, no root addressed (the host-authority read of the
            // host's own durable TeamDomain — the bound-root guard does
            // not apply); the port fails closed typed when the host wiring
            // is absent, and the index's integrity failures propagate
            // unchanged (the closed backing vocabulary, invariant 4b).
            return ports.teamRoots.listRoots().then((roots) => ({ data: { roots } }))
          }
          case 'team.ensureRootLive': {
            // D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
            // explicit open-in-Team-mode guarantee. TEAM-SCOPED like
            // `team.admitInitialWork`: the bound-root guard runs in the
            // port (fail-closed FOREIGN_TEAM), and D1's port body fails
            // closed with the typed TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED
            // — the production host handler is wired by D2 (over the live
            // glue's `ensureLiveAgent`, A3 Q2; the reserved
            // TEAM_REMOTE_TEAM_ROOT_LIVE_* failure codes are already in
            // the closed backing set). Typed failures pass through the
            // dispatcher unchanged (the closed backing vocabulary,
            // invariant 4b).
            const ensureParams = params as RemoteTeamEnsureRootLiveParams
            return ports
              .teamEnsureRootLive.ensureRootLive(ensureParams.teamSessionId)
              .then((result) => ({ data: result }))
          }
          case 'team.prepareOrdinaryOpen': {
            // C1 (restart-recovery, guide §10.2) — the D3 ordinary-mode
            // one-shot activation permit. HOST-SIDE ONLY: the frozen
            // Remote catalog (packages/remote) does not yet know this
            // method, so a WIRE call is typed-rejected with
            // UNKNOWN_METHOD by the dispatcher BEFORE reaching this case
            // (Commit 3 extends the frozen contract and makes the case
            // wire-reachable). The port is TEAM-SCOPED like
            // `team.ensureRootLive`: the bound-root guard runs in the
            // port (fail-closed FOREIGN_TEAM), and the port body fails
            // closed with the typed
            // TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE when the
            // host wiring exposes no permit armer. Typed failures pass
            // through the dispatcher unchanged (the closed backing
            // vocabulary, invariant 4b). The param shape follows guide
            // §10.2 (`{ teamSessionId }`); the frozen wire type arrives
            // with Commit 3.
            const ordinaryOpenParams = params as {
              readonly teamSessionId: string
            }
            return ports
              .teamPrepareOrdinaryOpen.prepareOrdinaryOpen(ordinaryOpenParams.teamSessionId)
              .then((result) => ({ data: result }))
          }
          case 'team.resolveControl': {
            // F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) —
            // the v4-only human control-resolution command (TEAM-SCOPED
            // like `team.admitInitialWork`). The derivation runs FIRST:
            // the T12-B4 trusted principal seam stamps the human operator
            // of the addressed (assertTeamScoped-validated, owned) root —
            // the v4 wire params carry NO caller/role fields
            // (adjudication U3), and a foreign teamSessionId fails closed
            // FOREIGN_TEAM before any port work. The port then drives the
            // existing control-service authority (A25 —
            // CONTROL_RESOLVER_ROLES + the durable exactly-once semantics,
            // UNCHANGED); the service's closed CONTROL_* failures pass
            // through the dispatcher unchanged (the closed backing
            // vocabulary, invariant 4b). Success: the durable decision
            // record under `data.decision` (the closed v4 shape).
            const resolveParams = params as RemoteTeamResolveControlParams
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) =>
              ports.teamResolveControl.resolveControl(
                resolveParams.teamSessionId,
                resolveParams.requestId,
                resolveParams.decision,
                resolveParams.note,
                caller,
              ),
            ).then((decision) => ({ data: { decision } }))
          }
          case 'team.getProjection': {
            const projectionParams = params as RemoteTeamGetProjectionParams
            return ports.projection.project(projectionParams.teamSessionId).then((raw) => {
              const projection = normalizeS6Projection(raw)
              const generation = projection['generation']
              // pre-alpha3 PR-F (plan §F.3) — the ENVELOPE version is
              // translated to the SEMANTIC projection shape by the
              // contracts semantic adapter (the only version branch in the
              // wire surface); this handler branches on the shape. The
              // `live` shape = the SAME durable projection plus the
              // `durableGeneration` (=== the durable generation) and the
              // `liveToken` (the deterministic semantic-live-state token —
              // frozen decisions 3 + 4) INSIDE data.projection, applied
              // through the SHARED wire application
              // `withLiveProjectionFreshness` (one definition, both
              // dispatchers). Every other wire version stays byte-identical
              // (the frozen `base` shape — no live fields).
              //
              // PR #35 second follow-up P0-2 (same-snapshot): the token is
              // computed FROM THIS projection's already-materialized
              // member rows (the Team-scoped overlay snapshot the fold
              // read exactly once) via the pure
              // `computeLiveTokenFromProjectedMembers` helper — the frame
              // and the token can NEVER come from two different live
              // snapshots, and no second live read happens on the `live`
              // path. The token is a pure function of the served frame's
              // own `members[].liveActivity` cells (recomputing it from a
              // received frame reproduces the served token — the client
              // same-snapshot check).
              if (projectionShapeOf(envelope.version) === PROJECTION_SHAPES.live) {
                const liveTokenValue = computeLiveTokenFromProjectedMembers(
                  projection['members'] as unknown as readonly ProjectedLiveMember[],
                )
                return {
                  data: {
                    projection: withLiveProjectionFreshness(projection, liveTokenValue),
                  },
                  projectionGeneration: generation,
                }
              }
              return {
                data: { projection },
                projectionGeneration: generation,
              }
            })
          }
          case 'team.getReadState': {
            // team-view-sync-complete (remote contract v6): the v6-only
            // per-session read-state query. The durable TeamDomain rows
            // are the sole authority (fail-closed — the port's typed
            // failures pass through, invariant 4b; never a silent
            // `none`). The closed wire value is `data` verbatim (the
            // pure handler's normalizeTeamGetReadStateValue equivalent
            // — the port's value is the resolver's closed DURABLE output,
            // typed SessionReadStateDurableValue; the dispatcher adds the
            // liveToken cell below (PR #35 follow-up) before the value
            // reaches the closed wire shape).
            const readStateParams = params as RemoteTeamGetReadStateParams
            return ports.teamReadState.readState(readStateParams.sessionId).then((value) => {
              // PR #35 follow-up (frozen: the read-state is the
              // LIGHTWEIGHT probe): the wire value = the DURABLE
              // resolver answer plus the `liveToken` cell — the SAME
              // live-token closure the v6 projection uses (consistency:
              // at the same moment, getReadState and getProjection
              // answer the same durableGeneration + liveToken pair). A
              // `none` answer carries `null` (there is no owning
              // TeamSession whose live state to token); a team relation
              // whose token cannot be computed fails the read typed
              // (TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE — NEVER a
              // team relation with a null token).
              if (value.relation === 'none') {
                return { data: { ...value, liveToken: null } }
              }
              return ports.liveToken
                .token(value.teamSessionId)
                .then((liveToken) => ({ data: { ...value, liveToken } }))
            })
          }
          case 'team.getLedgerPage': {
            const pageParams = params as RemoteTeamGetLedgerPageParams
            return Promise.all([
              ports.ledger.listEntries(pageParams.teamSessionId),
              ports.ledger.countEntries(pageParams.teamSessionId),
            ]).then(([allEntries, total]) => {
              const entriesAfter: RemoteLedgerEntryValue[] = []
              for (const entry of allEntries) {
                if (entry.sequence > pageParams.afterSequence) entriesAfter.push(entry)
              }
              const page = entriesAfter.slice(0, pageParams.limit)
              let nextAfterSequence: number | null = null
              if (entriesAfter.length > pageParams.limit) {
                const last = page[page.length - 1]
                if (last === undefined) {
                  throw new TeamPluginError(
                    S6_REMOTE_ERROR_CODES.LEDGER_PAGE_REJECTED,
                    'internal ledger slicing error',
                    { reason: 'internal-slicing-error' },
                  )
                }
                nextAfterSequence = last.sequence
              }
              return { data: { entries: page, nextAfterSequence, total } }
            })
          }
          case 'team.listCorruptControlLegs': {
            // v9-only (the frozen param-parse chain rejects v<9
            // envelopes): the corrupt-leg VISIBILITY read (A4-PR7 W1,
            // RULING 5-B warning-first). A READ — the principal is the
            // DERIVED caller by the EXISTING host-operator default and
            // this lane carries NO caller claim (the wire params are
            // exactly `{ teamSessionId }`); the bound-root guard + the
            // unwired refusal live in the port. The closed projection
            // (count exact, list bounded, per-row echo validated) is the
            // SHARED `corruptControlLegsValue` law — the same function
            // the generic dispatcher runs, so the two lanes can never
            // serve two different shapes of this report.
            const corruptParams = params as RemoteTeamListCorruptControlLegsParams
            return ports.teamControlCorruption
              .listCorruptLegs({ teamSessionId: corruptParams.teamSessionId })
              .then(({ corruptLegs }) =>
                corruptControlLegsValue(corruptParams.teamSessionId, corruptLegs),
              )
          }
          default:
            return Promise.reject(new Error(`team handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.MEMBER]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'member.create': {
            // ROUND 83 — WORK DELIVERY (creation handover), not execution. The port is the ONE
            // governed creation facade; the effect is `member-activated` ONLY (the ActivationProvider
            // is the sole activation authority; no work chain, no turn, no tool). A row without the
            // facade cannot create through this plane and answers typed.
            requireWorkDeliverySeam('member.create', ports.admission)
            const createParams = params as RemoteMemberCreateParams
            const request: S6RemoteAdmissionRequest = {
              rootSessionId: createParams.teamSessionId,
              action: 'create-member',
              callerClaim: createParams.caller,
              requestToken: createParams.requestToken,
              ...(createParams.delegationTemplateId !== undefined
                ? { delegationTemplateId: createParams.delegationTemplateId }
                : {}),
              ...(createParams.delegationInstanceId !== undefined
                ? { delegationInstanceId: createParams.delegationInstanceId }
                : {}),
              ...(createParams.payload !== undefined ? { payload: createParams.payload } : {}),
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.admission.performAction(request, caller)).then((outcome) => ({
              data: { outcome: outcome as unknown as RemoteSafeRecord },
              effectSequence: admissionEffectSequence(outcome as unknown as Record<string, unknown>),
            }))
          }
          case 'member.send': {
            // ROUND 83 — WORK DELIVERY, not execution: the messaging coordinator commits the
            // durable intent fact, places the attributed input in the recipient's OWN session
            // inbox (the delivery success boundary = inbox acceptance), commits the confirmation
            // fact and returns `SendTeamMessageOutcome`. It never awaits the recipient's turn:
            // the Member's agent loop runs on its own, and every tool call in it is admitted by
            // the centre under THAT Member's Binding.
            requireWorkDeliverySeam('member.send', ports.messaging)
            const sendParams = params as RemoteMemberSendParams
            // T12-V16: the FULL coordinator path — facade admission (the
            // durable `team-coordination-recorded` intent fact) + LIVE
            // delivery of the attributed input to the bound child session
            // + the `team-message-delivered` confirmation fact. The
            // pre-fix admission-only facade call left every relay intent
            // undelivered until a `recoverPendingDeliveries` scan happened
            // to run (the T12 window latch: runs #5-#13,
            // t12v-finding-360s-first-turn.md). Self-send policy, the
            // direct/mediated plan, and the at-least-once contract all
            // come from the coordinator, exactly as for the team tool
            // path. The bound-root guard lives in the messaging port.
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.messaging.sendTeamMessage({
              rootSessionId: sendParams.teamSessionId,
              caller,
              recipientInstanceId: sendParams.recipientInstanceId,
              body: sendParams.body,
              ...(sendParams.subject !== undefined ? { subject: sendParams.subject } : {}),
              requestToken: sendParams.requestToken,
            })).then((outcome) => ({
              data: { outcome: outcome as unknown as RemoteSafeRecord },
              effectSequence: outcome.factSequence,
            }))
          }
          case 'member.followup': {
            // ROUND 83 — WORK DELIVERY, not execution: the work-action facade runs Phase A (the
            // durable `team-work-admitted` receipt) and the dispatcher answers with that receipt;
            // Phase B (delivery into the Member's own child session) and Phase C (settlement) run
            // DETACHED inside the Team runtime (see the facade port's `execution: 'async'`).
            requireWorkDeliverySeam('member.followup', ports.admission)
            const followupParams = params as RemoteMemberFollowupParams
            const request: S6RemoteAdmissionRequest = {
              rootSessionId: followupParams.teamSessionId,
              action: 'follow-up',
              callerClaim: followupParams.caller,
              requestToken: followupParams.requestToken,
              targetInstanceId: followupParams.targetInstanceId,
              ...(followupParams.payload !== undefined ? { payload: followupParams.payload } : {}),
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.admission.performAction(request, caller)).then((outcome) => ({
              data: { outcome: outcome as unknown as RemoteSafeRecord },
              effectSequence: admissionEffectSequence(outcome as unknown as Record<string, unknown>),
            }))
          }
          case 'member.archive': {
            const lifecycleParams = params as RemoteMemberLifecycleParams
            return ports.lifecycle.archive(lifecycleParams.teamSessionId, lifecycleParams.instanceId).then((result) => ({ data: result }))
          }
          case 'member.restore': {
            const lifecycleParams = params as RemoteMemberLifecycleParams
            return ports.lifecycle.restore(lifecycleParams.teamSessionId, lifecycleParams.instanceId).then((result) => ({ data: result }))
          }
          case 'member.dispose': {
            const lifecycleParams = params as RemoteMemberLifecycleParams
            return ports.lifecycle.dispose(lifecycleParams.teamSessionId, lifecycleParams.instanceId).then((result) => ({ data: result }))
          }
          default:
            return Promise.reject(new Error(`member handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.OVERRIDE]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'override.get': {
            const getParams = params as RemoteOverrideGetParams
            return ports
              .override.get(getParams.teamSessionId, getParams.capability, getParams.scope, getParams.targetInstanceId)
              .then((override) => ({ data: { override } }))
          }
          case 'override.set': {
            // pre-alpha3 W1 fix-A (F10): the V7 param type — the closed
            // set parsed for this request's declared version (v1–v6
            // carry no expectedGeneration; v7 carries the optional
            // slot-guard, forwarded VERBATIM below; ABSENT stays
            // structurally absent = legacy, no conflict check).
            const setParams = params as RemoteOverrideSetParamsV7
            const request: S6RemoteOverrideSetRequest = {
              teamSessionId: setParams.teamSessionId,
              capability: setParams.capability,
              value: setParams.value as unknown as RemoteSafeRecord,
              actorClaim: setParams.actor,
              ...(setParams.scope !== undefined ? { scope: setParams.scope } : {}),
              ...(setParams.targetInstanceId !== undefined
                ? { targetInstanceId: setParams.targetInstanceId }
                : {}),
              ...(setParams.expectedGeneration !== undefined
                ? { expectedGeneration: setParams.expectedGeneration }
                : {}),
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.override.set(request, caller)).then((result) => ({ data: result }))
          }
          case 'override.reset': {
            // pre-alpha3 W1 fix-A (F10): the V7 param type — see
            // override.set above (ABSENT = legacy, no conflict check).
            const resetParams = params as RemoteOverrideResetParamsV7
            const request: S6RemoteOverrideResetRequest = {
              teamSessionId: resetParams.teamSessionId,
              capability: resetParams.capability,
              actorClaim: resetParams.actor,
              ...(resetParams.scope !== undefined ? { scope: resetParams.scope } : {}),
              ...(resetParams.targetInstanceId !== undefined
                ? { targetInstanceId: resetParams.targetInstanceId }
                : {}),
              ...(resetParams.expectedGeneration !== undefined
                ? { expectedGeneration: resetParams.expectedGeneration }
                : {}),
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.override.reset(request, caller)).then((result) => ({ data: { removed: result.removed } }))
          }
          case 'override.mutatePermission': {
            // PR4 ROUND 5 (FIX-2b): v7-only (the availability check in the
            // frozen param-parse chain already rejected v<7 envelopes).
            const mutateParams = params as RemoteOverrideMutatePermissionParams
            const request: S6RemotePermissionMutateRequest = {
              teamSessionId: mutateParams.teamSessionId,
              actorClaim: mutateParams.actor,
              memberInstanceId: mutateParams.memberInstanceId,
              kind: mutateParams.kind,
              mutationId: mutateParams.mutationId,
              // ROUND 7 (item 4): REQUIRED provenance end to end — no spread.
              reason: mutateParams.reason,
              rules: mutateParams.rules,
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.override.mutatePermission(request, caller)).then((result) => ({ data: result }))
          }
          case 'override.getPermission': {
            // alpha.3 PR5 (ROOT BLOCK-1): v7-only READ pair (the frozen
            // param-parse chain already rejected v<7 envelopes). A read
            // carries NO actor field — the principal is the DERIVED caller
            // (the connection-gate operator by the EXISTING default; no new
            // derivation branch). Access gating lives in the port.
            const readParams = params as RemoteOverrideGetPermissionParams
            const request = {
              teamSessionId: readParams.teamSessionId,
              memberInstanceId: readParams.memberInstanceId,
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.override.getPermission(request, caller)).then((result) => ({ data: result }))
          }
          case 'override.getPermissionAdministration': {
            // A4-PR6 §6.B (contract v8): the administration read of the
            // override plane. A READ — the principal is the DERIVED
            // caller by the EXISTING default (no new derivation branch);
            // the STRIP to the closed wire fields runs at the port edge
            // (the imported law), so authority-bearing cells cannot ride.
            const readParams = params as RemoteOverrideGetPermissionAdministrationParams
            return ports.intervention.permissionAdministration({
              teamSessionId: readParams.teamSessionId,
              ...(readParams.memberInstanceId !== undefined
                ? { memberInstanceId: readParams.memberInstanceId }
                : {}),
            }).then((administration) => ({ data: { administration } }))
          }
          default:
            return Promise.reject(new Error(`override handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.POLICY_STATE]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'policyState.get': {
            const getParams = params as RemotePolicyStateGetParams
            return ports.policyState.read(getParams.teamSessionId).then((state) => ({ data: { state } }))
          }
          case 'policyState.set': {
            const setParams = params as RemotePolicyStateSetParams
            const request: S6RemotePolicyStateSwitchRequest = {
              teamSessionId: setParams.teamSessionId,
              target: setParams.target as unknown as RemoteSafeRecord,
              actorClaim: setParams.actor,
            }
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) => ports.policyState.switchState(request, caller)).then((transition) => ({ data: { transition } }))
          }
          default:
            return Promise.reject(new Error(`policyState handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.COMPATIBILITY]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'compatibility.get': {
            const getParams = params as RemoteCompatibilityGetParams
            return ports.compatibility.current(getParams.teamSessionId).then((verdict) => ({ data: { verdict } }))
          }
          case 'compatibility.ack': {
            const ackParams = params as RemoteCompatibilityAckParams
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) =>
              ports.compatibility.acknowledge(
                ackParams.teamSessionId,
                ackParams.requirementId,
                caller,
                ackParams.note,
              ),
            ).then((verdict) => ({ data: { verdict } }))
          }
          case 'compatibility.reprobe': {
            const reprobeParams = params as RemoteCompatibilityReprobeParams
            return ports
              .compatibility.probe(reprobeParams.teamSessionId, reprobeParams.trigger)
              .then((probe) => ({ data: { probe } }))
          }
          default:
            return Promise.reject(new Error(`compatibility handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.HANDOFF]:
      ((method: string, params: RemoteMethodParams): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'handoff.prepare': {
            const prepareParams = params as RemoteHandoffPrepareParams
            return ports.handoff.prepareSource(prepareParams.sourceSessionId).then((summary) => ({
              data: { summary, sourceSessionId: prepareParams.sourceSessionId },
            }))
          }
          case 'handoff.create': {
            const createParams = params as RemoteHandoffCreateParams
            return ports
              .handoff.start(createParams.sourceSessionId, createParams.requestToken, createParams.staged)
              .then((state) => ({ data: { state } }))
          }
          default:
            return Promise.reject(new Error(`handoff handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    [REMOTE_CATEGORIES.LEGACY]:
      ((method: string, params: RemoteMethodParams): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'legacy.inspect': {
            const inspectParams = params as RemoteLegacyInspectParams
            return ports
              .legacy.inspect(inspectParams.dshHome, inspectParams.workspaceCwd, inspectParams.projectDir)
              .then((inspection) => ({ data: { inspection } }))
          }
          default:
            return Promise.reject(new Error(`legacy handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,

    // A4-PR6 §6.B (contract v8) — the intervention category. list/get are
    // READS: the principal rides the EXISTING default derivation (host
    // human), and the derived caller feeds the caller-relative facts
    // reader. act is the single GOVERNANCE-WRITING verb of the plane: its
    // caller is the DERIVED principal (`s6-principal.ts` routes
    // `intervention.act` explicitly — the wire carries no actor claim and
    // the closed four-value `action` selects only the ENTRY, never a
    // permission). Responses are the closed wire cells; every backing
    // refusal propagates UNCHANGED (invariant 4b).
    [REMOTE_CATEGORIES.INTERVENTION]:
      ((method: string, params: RemoteMethodParams, envelope: RemoteRequest): Promise<RemoteHandlerOutcome> => {
        switch (method) {
          case 'intervention.list': {
            const listParams = params as RemoteInterventionListParams
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) =>
              ports.intervention.list({ teamSessionId: listParams.teamSessionId, caller }),
            ).then((items) => ({ data: { items } }))
          }
          case 'intervention.get': {
            const getParams = params as RemoteInterventionGetParams
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) =>
              ports.intervention.get({
                teamSessionId: getParams.teamSessionId,
                caller,
                interventionId: getParams.interventionId,
              }),
            ).then((item) => ({ data: { item } }))
          }
          case 'intervention.act': {
            const actParams = params as RemoteInterventionActParams
            return Promise.resolve(
              principal({ method, request: envelope }),
            ).then((caller) =>
              ports.intervention.act({
                teamSessionId: actParams.teamSessionId,
                caller,
                interventionId: actParams.interventionId,
                action: actParams.action,
                ...(actParams.note !== undefined ? { note: actParams.note } : {}),
              }),
            ).then((receipt) => {
              // A4-PR6 review round 1 (fix 6/6): the s6 lane forwards to
              // the SAME frozen wire contract as the generic dispatcher,
              // and that dispatcher validates the act receipt against the
              // closed outcome set before it reaches the wire
              // (`remote/src/handlers/intervention.ts` — unknown outcome
              // = `internal-error` / reason `port-contract`). Forwarding
              // `receipt.outcome` unvalidated let a plane that returns a
              // non-vocabulary value mint a wire value the contract
              // closed at v8 — the client renderer's domain, not the
              // plane's. Same contract, same answer on both lanes.
              const outcome: unknown = receipt.outcome
              if (typeof outcome !== 'string' || !REMOTE_INTERVENTION_ACT_OUTCOMES.includes(outcome)) {
                throw remoteContractError(
                  'internal-error',
                  `intervention.act: the plane returned a malformed receipt outcome '${String(outcome)}'`,
                  { field: 'outcome', reason: 'port-contract' },
                )
              }
              return { data: { outcome } }
            })
          }
          default:
            return Promise.reject(new Error(`intervention handler routed an unknown method: ${method}`))
        }
      }) as S6CategoryHandler,
  }
}

/**
 * Validate the projection at the TOP LEVEL only (the frozen D-4 rule,
 * mirrored): the nine closed `TeamProjectionDto` fields must be present
 * with the right structural kinds; the nested values pass through.
 */
function normalizeS6Projection(raw: unknown): RemoteSafeRecord & { readonly generation: number } {
  if (!isPlainRecord(raw)) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
      `the projection port returned a malformed value (expected an object, got ${String(raw)})`,
      { reason: 'port-contract', field: 'projection' },
    )
  }
  for (const field of REMOTE_PROJECTION_FIELDS) {
    if (!(field in raw)) {
      throw new TeamPluginError(
        S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
        `the projection port returned a malformed value (missing field '${field}')`,
        { reason: 'port-contract', field: `projection.${field}` },
      )
    }
  }
  const schemaVersion = raw['schemaVersion']
  const generation = raw['generation']
  if (!isSafeInt(schemaVersion)) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
      "the projection port returned a malformed 'schemaVersion'",
      { reason: 'port-contract', field: 'projection.schemaVersion' },
    )
  }
  if (!isSafeInt(generation) || generation < 1) {
    throw new TeamPluginError(
      S6_REMOTE_ERROR_CODES.COMPATIBILITY_STATE_MALFORMED,
      "the projection port returned a malformed 'generation'",
      { reason: 'port-contract', field: 'projection.generation' },
    )
  }
  return raw as RemoteSafeRecord & { readonly generation: number }
}

// --- the production dispatcher (the frozen seven invariants, async) ---------------------

/**
 * Map any failure value to a typed error result (the frozen invariants
 * 4a/4b/5, mirrored verbatim).
 */
function toS6RemoteErrorResult(error: unknown, ctx: RemoteProvenanceContext): RemoteResponse {
  // Invariant 4a: the remote layer's own typed errors keep their code.
  if (isRemoteContractError(error)) {
    const details = error.details
    const field =
      details !== undefined && typeof details['field'] === 'string' ? details['field'] : undefined
    const reason =
      details !== undefined && typeof details['reason'] === 'string'
        ? details['reason']
        : undefined
    return buildRemoteError(error.code, error.message, ctx, { field, reason })
  }
  // Invariant 4b (T12-H4): ONLY an error whose string `code` is a member of
  // the closed backing vocabulary (REMOTE_BACKING_ERROR_CODE_SET, the single
  // definition shared with the pure remote dispatcher) passes through with
  // code + message; the source identity rides under details.cause (never its
  // stack, never a live object — lossless-checked under cause.details). An
  // `Error` with an out-of-vocabulary `code` (a Node ENOENT with a path in
  // the message, a synthetic code, …) degrades to invariant 5.
  if (error instanceof Error) {
    const typed = error as Error & {
      readonly code?: unknown
      readonly details?: unknown
      readonly detail?: unknown
    }
    if (typeof typed.code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(typed.code)) {
      // ISSUE #839 ROUND 183 (found by the .41 trial in six worlds): the plugin
      // carrier spells this bag `detail` (singular — the `TeamPluginError.detail`
      // field), while every other typed throw spells it `details`. Reading only
      // `details` dropped the machine half of EVERY plugin refusal: the worlds saw
      // the right code and sentence with an empty `cause.details`, so `domainCode`,
      // `sourceName`, the parser's JSON path and `sourceFile` never arrived. The
      // pure remote dispatcher (`packages/remote/src/handlers/dispatch.ts`) carries
      // the identical fallback; both are the frozen invariants 4a/4b/5 surface, so
      // they must agree. The wire field stays `cause.details`.
      const sourceDetails = typed.details !== undefined ? typed.details : typed.detail
      return buildRemoteError(typed.code, typed.message, ctx, {
        reason: 'domain-error',
        cause: { code: typed.code, message: typed.message },
        sourceDetails,
      })
    }
  }
  // Invariant 5: an untyped throw — generic message, no leak.
  return buildRemoteError(
    REMOTE_CONTRACT_ERROR_CODES.INTERNAL_ERROR,
    'internal error in remote handler',
    ctx,
    { reason: 'untyped-error' },
  )
}

/**
 * Create the production throw-proof dispatcher (the frozen seven
 * invariants; the async mirror).
 *
 * T12-B4 — the mounted entry owns the transport's trusted
 * {@link ServerPrincipalContext}: the default is the connection-gate basis
 * (the DSH web seam's gate enforced 401/403 upstream of dispatch, so every
 * request reaching this dispatcher already passed it). A caller may pass an
 * explicit context (the production surfaces do); one that fails the
 * structural guard typed-rejects EVERY request under the existing
 * `TEAM_REMOTE_PRINCIPAL_INVALID` code — before any claim is read, with no
 * new wire code. See the `ServerPrincipalContext` authority model in
 * s6-principal for the full seam contract.
 *
 * @param ports - the thirteen production ports.
 * @param principal - the installed A32 principal derivation.
 * @param principalContext - the trusted PrincipalContext of the mounting
 *   transport (defaults to the connection-gate basis).
 * @param refuseExecutionCommand - ROUND 74: the governed row's per-command
 *   refusal hook (absent = no governed row; every command keeps the pre-round
 *   path). Called for EVERY endpoint whose effect class is `agent-execution`,
 *   before the envelope/params/handler, and its denial becomes the typed wire
 *   answer. Control-plane commands are never passed to it.
 * @returns the seam entry point: `(endpoint, payload) => Promise<RemoteResponse>`.
 */
export function createS6RemoteDispatcher(
  ports: S6RemotePorts,
  principal: ServerPrincipalDerivation,
  principalContext?: ServerPrincipalContext,
  refuseExecutionCommand?: (method: string) => HostSurfaceDenial,
): RemoteDispatcher {
  const handlers = buildS6CategoryHandlers(ports, principal)
  const context: ServerPrincipalContext =
    principalContext ??
    createServerPrincipalContext({ transport: SERVER_PRINCIPAL_TRANSPORTS.CONNECTION_GATE })
  const contextValid = isServerPrincipalContext(context)
  return async (endpoint: string, payload: unknown): Promise<RemoteResponse> => {
    let ctx: RemoteProvenanceContext = {
      method: endpoint,
      endpoint,
      contractVersion: REMOTE_CONTRACT_VERSION,
      requestToken: null,
    }
    let response: RemoteResponse
    try {
      // T12-B4: the trusted PrincipalContext is consulted at the mounted
      // entry, BEFORE invariant 1 — fail-closed. No derivation, no claim
      // read, no new wire code.
      if (!contextValid) {
        throw new TeamPluginError(
          S6_PRINCIPAL_ERROR_CODES.PRINCIPAL_INVALID,
          'the remote mount does not carry the connection-gate authority basis',
          { reason: 'principal-context-broken' },
        )
      }
      // Invariant 1: unknown endpoint (checked before the envelope).
      if (!isRemoteMethod(endpoint)) {
        throw remoteContractError(
          REMOTE_CONTRACT_ERROR_CODES.UNKNOWN_METHOD,
          `endpoint '${endpoint}' is not a method of the closed Remote contract v1 catalog`,
          { reason: 'unknown-endpoint' },
        )
      }
      // ROUND 74 — THE EFFECT BOUNDARY, before the envelope, the params and
      // every handler. A governed row serves CONTROL-PLANE commands only: the
      // classification is the ONE closed table, and an unknown command has no
      // entry, so `isS6ControlPlaneCommand` answers false and it is refused
      // exactly like a known agent-execution command (a new command cannot
      // default to allowed). The hook records the durable fact + settlement
      // and returns the centre's own admission denial; this surface rejects —
      // it never forwards, so no S6 request can reach a model tool without UTE.
      if (refuseExecutionCommand !== undefined && !isS6ControlPlaneCommand(endpoint)) {
        const denial = refuseExecutionCommand(endpoint)
        throw new TeamPluginError(denial.code, denial.reason, {
          reason: 'not-a-control-plane-command',
          method: endpoint,
        })
      }
      // Invariant 2: the request envelope (closed: version + params).
      const request = parseRemoteRequest(payload)
      ctx = { ...ctx, contractVersion: request.version }
      // Invariant 3: the method's closed param schema AT THE REQUEST'S
      // version (TCM vNext §15.3: the dispatcher passes request.version
      // through; a v1 request to a v2-only method is typed-rejected here,
      // after the envelope parse).
      const parsed = parseRemoteMethodParams(request.version, endpoint, request.params)
      ctx = { ...ctx, requestToken: parsed.requestToken }
      // Invariant 4: the category handler (the backing port call) — the
      // async mirror awaits (the frozen dispatcher calls synchronously).
      const outcome = await handlers[remoteCategoryOf(endpoint)](endpoint, parsed.params, request)
      // Invariant 6: lossless check + provenance on the success value.
      response = buildRemoteSuccess(outcome.data, {
        ...ctx,
        projectionGeneration: outcome.projectionGeneration ?? null,
        effectSequence: outcome.effectSequence ?? null,
      })
    } catch (error) {
      response = toS6RemoteErrorResult(error, ctx)
    }
    // Invariant 7: the promise never rejects.
    return Promise.resolve(response)
  }
}

/**
 * R173 — await the host's boot-settled signal, bounded. It NEVER rejects and
 * never outlives the bound: a rejecting wait (a boot failure surfaced through
 * the signal) is swallowed and the caller re-reads `readiness()`, which is the
 * single source of truth (the gate's frozen envelope logic is unchanged).
 */
async function waitBoundedForReadinessSettled(
  wait: () => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      Promise.resolve()
        .then(() => wait())
        .then(() => undefined)
        .catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, timeoutMs)
        // A settled handler must not keep a test/host process alive on its own.
        if (typeof (timer as { unref?: () => void }).unref === 'function') {
          ;(timer as { unref: () => void }).unref()
        }
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

/**
 * Register the production dispatcher on the public seam (the frozen
 * register semantics, mirrored: one channel, the idempotent disposer).
 * @param ports - the thirteen production ports.
 * @param principal - the installed A32 principal derivation.
 * @param principalContext - the trusted PrincipalContext of the mounting
 *   transport (T12-B4; defaults to the connection-gate basis).
 * @param readiness - the BP-G boot-readiness gate (absent = legacy).
 * @param refuseExecutionCommand - ROUND 74: the governed row's per-command
 *   refusal hook, threaded to the dispatcher this registration mounts.
 * @param readinessWait - R173: the host's boot-settled signal, awaited
 *   (bounded) ONLY while the state is `starting`. Absent → immediate refusal.
 * @param readinessWaitTimeoutMs - R173: the wait bound override (tests).
 * @returns the `RemoteHandlerRegistration` the A31 seam installs.
 */
export function createS6RemoteRegistration(
  ports: S6RemotePorts,
  principal: ServerPrincipalDerivation,
  principalContext?: ServerPrincipalContext,
  readiness?: () => RemoteReadiness,
  refuseExecutionCommand?: (method: string) => HostSurfaceDenial,
  readinessFailure?: () => RemoteReadinessFailure | undefined,
  readinessRetry?: () => Promise<void>,
  readinessWait?: () => Promise<void>,
  readinessWaitTimeoutMs?: number,
): RemoteHandlerRegistration {
  const dispatcher = createS6RemoteDispatcher(ports, principal, principalContext, refuseExecutionCommand)
  const bootWaitMs =
    typeof readinessWaitTimeoutMs === 'number' &&
    Number.isFinite(readinessWaitTimeoutMs) &&
    readinessWaitTimeoutMs > 0
      ? readinessWaitTimeoutMs
      : REMOTE_READINESS_BOOT_WAIT_MS
  // BP-G (issue #2 blueprint-loading, plan §12.2): the readiness gate —
  // ABSENT (the pre-BP-G worlds) = the legacy unguarded dispatcher,
  // byte-for-byte. A non-`ready` state refuses EVERY closed method except
  // the readiness-independent catalog reads (catalog.list / catalog.get —
  // they depend only on the Blueprint source authority + the opened
  // domain, never on the live boot outcome; the mount-before-boot
  // reorder exists so a failed boot leaves them servable). The refusal
  // is the frozen `internal-error` failure envelope (no new wire code,
  // no protocol bump — plan §12.3); the promise never rejects
  // (invariant 7 holds through the wrapper too). Unknown endpoints are
  // NOT gated (the frozen UNKNOWN_METHOD applies either way — the error
  // vocabulary stays state-invariant).
  const mounted: RemoteDispatcher =
    readiness === undefined
      ? dispatcher
      : async (endpoint: string, payload: unknown): Promise<RemoteResponse> => {
          if (
            readiness() !== 'ready' &&
            isRemoteMethod(endpoint) &&
            !REMOTE_READINESS_INDEPENDENT_METHODS.has(endpoint)
          ) {
            // ISSUE #823 (round 132) — the BOUNDED re-boot: a failed row is
            // not terminal any more. The first non-catalog call after a
            // failure asks the host to re-run its boot once; the call is then
            // served ONLY if the state really became `ready` (BP-G is
            // unchanged: no readiness check is weakened, no method is served
            // from a failed boot). A `starting` row is never raced.
            if (readiness() === 'failed' && readinessRetry !== undefined) {
              try {
                await readinessRetry()
              } catch {
                // The retry's own failure is reported below with its typed cause.
              }
            }
            // R173 (issue #838) — the BOUNDED boot wait. The route is mounted
            // before the live boot is awaited, so a call in the boot window
            // (`starting`) is not a failure: wait for the boot to settle,
            // bounded by REMOTE_READINESS_BOOT_WAIT_MS, then re-read the
            // state. A `failed` row is NOT waited on (the #823 retry above
            // already had its one bounded chance; the typed cause answers
            // immediately). If the bound expires the state is re-read and the
            // SAME frozen envelope below answers — wire bytes unchanged.
            if (readiness() === 'starting' && readinessWait !== undefined) {
              await waitBoundedForReadinessSettled(readinessWait, bootWaitMs)
            }
            if (readiness() !== 'ready') {
              const failure = readiness() === 'failed' ? readinessFailure?.() : undefined
              const gateCtx: RemoteProvenanceContext = {
                method: endpoint,
                endpoint,
                contractVersion: REMOTE_CONTRACT_VERSION,
                requestToken: null,
              }
              const message = failure === undefined
                ? `remote method '${endpoint}' is unavailable while the team runtime is not ready (state: ${readiness()}) — the live boot is still starting or it failed; the route stays registered and the catalog reads stay servable`
                : `boot failed: ${failure.code} ${failure.detail} — remote method '${endpoint}' is unavailable while the team runtime is not ready (state: ${readiness()})`
              return buildRemoteError(
                REMOTE_CONTRACT_ERROR_CODES.INTERNAL_ERROR,
                message,
                gateCtx,
                failure === undefined
                  ? { reason: 'runtime-not-ready' }
                  : {
                      reason: 'runtime-not-ready',
                      sourceDetails: { bootFailure: { code: failure.code, detail: failure.detail } },
                    },
              )
            }
          }
          return dispatcher(endpoint, payload)
        }
  return (connection: ConnectionLike): RemoteRegistration => {
    const channel = REMOTE_RPC_CHANNEL
    const handleResult = connection.rpc.handle(channel, mounted)
    if (typeof handleResult === 'function') {
      const disposeRegistration = handleResult as () => void
      let disposed = false
      return {
        channel,
        dispose: () => {
          if (disposed) return
          disposed = true
          disposeRegistration()
        },
      }
    }
    return { channel, dispose: () => {} }
  }
}

// --- A33 + A34 the pagination completion (the tracker gate) ------------------------------

/** The tracker cache bound (single-root host; one session per start anchor). */
const S6_TRACKER_CACHE_MAX = 16

/**
 * The A33 tracker cache: one `createLedgerPageTracker` session per
 * pagination START anchor. A request at anchor A continues the session
 * whose anchor is A (a mid-pagination continuation); any other state at
 * A starts a fresh session (a load-earlier / reconnect from A — idempotent
 * re-serve; documented). The cache is bounded (oldest evicted beyond
 * {@link S6_TRACKER_CACHE_MAX}).
 */
interface S6TrackerCache {
  trackerForAnchor(afterSequence: number): { readonly tracker: ReturnType<typeof createLedgerPageTracker> }
}

function createS6TrackerCache(): S6TrackerCache {
  const sessions = new Map<number, { readonly tracker: ReturnType<typeof createLedgerPageTracker> }>()
  return {
    trackerForAnchor(afterSequence: number) {
      const existing = sessions.get(afterSequence)
      if (existing !== undefined && existing.tracker.state().anchor === afterSequence) return existing
      const tracker = createLedgerPageTracker(afterSequence)
      sessions.set(afterSequence, { tracker })
      while (sessions.size > S6_TRACKER_CACHE_MAX) {
        const oldest = sessions.keys().next().value
        if (oldest === undefined) break
        sessions.delete(oldest)
      }
      return sessions.get(afterSequence)!
    },
  }
}

/**
 * The A34 remote query/command completion (the plan §20.5/§20.6 gate).
 *
 * `team.getLedgerPage` is gated BEFORE dispatch: the expected page is
 * computed from the durable ledger (the same slicer the dispatcher path
 * serves — dispatch is synchronous w.r.t. the durable rows, so the
 * pre-computed page IS the served page), then the tracker session for the
 * request's start anchor validates it (the 20.5/20.6 invariants: the
 * stable cursor, the load-earlier session, the growth-safe window, the
 * monotonic total). A rejected page is a typed error response BEFORE any
 * dispatch (fail-closed). Every other method passes through to the
 * dispatcher unchanged.
 *
 * The returned value is the lossless-JSON `RemoteResponse` (the seam
 * contract).
 */
export function createS6RemoteQueryCommandCompletion(
  ports: S6RemotePorts,
  options: Pick<S6RemoteOptions, 'rootSessionId' | 'isOwnedRoot'>,
  dispatcher: RemoteDispatcher,
): RemoteQueryCommandCompletion {
  const { rootSessionId, isOwnedRoot } = options
  const trackers = createS6TrackerCache()

  /** The bound-root guard's acceptance (same semantics as the port guard). */
  function ownsRoot(teamSessionId: string): boolean {
    return teamSessionId === rootSessionId || (isOwnedRoot?.(teamSessionId) ?? false)
  }

  return (input: { readonly method: string; readonly request: RemoteRequest }): Promise<unknown> => {
    const { method, request } = input
    if (method !== 'team.getLedgerPage') {
      // The non-paging query/command methods: the dispatcher is the
      // completion (the same seven invariants).
      return dispatcher(method, request)
    }
    const ctx: RemoteProvenanceContext = {
      method,
      endpoint: method,
      contractVersion: request.version,
      requestToken: null,
    }
    // 1. The bound-root guard (before anything else — a foreign TeamSession
    //    never reaches the ledger).
    const rawTeamSessionId = (request.params as Record<string, unknown>)['teamSessionId']
    if (typeof rawTeamSessionId !== 'string' || !ownsRoot(rawTeamSessionId)) {
      return Promise.resolve(
        buildRemoteError(
          S6_PRINCIPAL_ERROR_CODES.FOREIGN_TEAM,
          `remote method '${method}' addresses TeamSession '${String(rawTeamSessionId)}' which this host does not own (bound root '${rootSessionId}')`,
          ctx,
          { reason: 'foreign-team' },
        ),
      )
    }
    // 2. The closed param schema (malformed → the dispatcher reports it
    //    with the frozen codes; the pre-gate never invents a third code).
    let pageParams: RemoteTeamGetLedgerPageParams
    try {
      pageParams = parseRemoteTeamGetLedgerPageParams(method, request.params)
    } catch {
      return dispatcher(method, request)
    }
    // 3. The expected page (the D-5 slicer over the durable rows).
    return Promise.all([
      ports.ledger.listEntries(pageParams.teamSessionId),
      ports.ledger.countEntries(pageParams.teamSessionId),
    ]).then(([allEntries, total]) => {
      const entriesAfter: RemoteLedgerEntryValue[] = []
      for (const entry of allEntries) {
        if (entry.sequence > pageParams.afterSequence) entriesAfter.push(entry)
      }
      const page = entriesAfter.slice(0, pageParams.limit)
      let nextAfterSequence: number | null = null
      if (entriesAfter.length > pageParams.limit) {
        const last = page[page.length - 1]
        if (last === undefined) {
          return buildRemoteError(
            S6_REMOTE_ERROR_CODES.LEDGER_PAGE_REJECTED,
            'internal ledger slicing error',
            ctx,
            { reason: 'internal-slicing-error' },
          )
        }
        nextAfterSequence = last.sequence
      }
      const pageValue: RemoteLedgerPageValue = { entries: page, nextAfterSequence, total }
      // 4. The tracker gate (the A33 session for this start anchor).
      const session = trackers.trackerForAnchor(pageParams.afterSequence)
      const check: PageCheckResult = session.tracker.applyPage(
        { afterSequence: pageParams.afterSequence, limit: pageParams.limit },
        pageValue,
      )
      if (!check.ok) {
        return buildRemoteError(
          S6_REMOTE_ERROR_CODES.LEDGER_PAGE_REJECTED,
          `the ledger page was rejected by the pagination tracker: ${check.reason}`,
          ctx,
          { reason: check.reason },
        )
      }
      // 5. The lossless-JSON success reply (the served page).
      return buildRemoteSuccess(pageValue, {
        ...ctx,
        projectionGeneration: null,
        effectSequence: null,
      })
    })
  }
}

// --- the single entry point the production root installs ---------------------------------

/** The S6 remote surfaces the production root installs into the seams. */
export interface S6RemoteSurfaces {
  /** A31 — the registration the `remoteHandlerRegistration` seam installs. */
  readonly registration: RemoteHandlerRegistration
  /** A34 — the completion the `remoteQueryCommandCompletion` seam installs. */
  readonly completion: RemoteQueryCommandCompletion
  /**
   * ROUND 7: the throw-proof dispatcher over the SAME ports/principal basis
   * the A31 registration mounts — exposed so the production-entry
   * regressions drive the ROOT-ASSEMBLED router end to end instead of
   * hand-rebuilding the options object.
   */
  readonly dispatcher: ReturnType<typeof createS6RemoteDispatcher>
}

/**
 * Build the complete S6 remote surface set (A31 + A33 + A34) over the
 * host's owned roots — the bound root + any TeamSession root the host
 * durably owns (P9-S8; the single entry point the production root calls).
 *
 * T12-B4: the production surface owns the transport's trusted
 * PrincipalContext EXPLICITLY — the DSH web seam's connection gate is the
 * authority basis of every call reaching the mounted dispatcher (and the
 * completion surface), recorded here at construction, never taken from a
 * payload claim.
 *
 * @param options - the root-bound inputs.
 * @returns the registration (A31) + the completion (A34, A33-gated).
 */
export function createS6RemoteSurfaces(options: S6RemoteOptions): S6RemoteSurfaces {
  const ports = createS6RemotePorts(options)
  const principalContext = createServerPrincipalContext({
    transport: SERVER_PRINCIPAL_TRANSPORTS.CONNECTION_GATE,
  })
  const dispatcher = createS6RemoteDispatcher(ports, options.principal, principalContext, options.refuseExecutionCommand)
  const completion = createS6RemoteQueryCommandCompletion(ports, options, dispatcher)
  return {
    registration: createS6RemoteRegistration(
      ports,
      options.principal,
      principalContext,
      options.readiness,
      options.refuseExecutionCommand,
      options.readinessFailure,
      options.readinessRetry,
      options.readinessWait,
      options.readinessWaitTimeoutMs,
    ),
    completion,
    dispatcher,
  }
}
