/**
 * P8-S5A — the production root assembly (plan §19.1, A01–A29 + the four
 * S6 installation seams A30–A34; plan §19.2: the harness MOUNTS the
 * production plugin and consumes `teamRoot` — it never builds a parallel
 * backend graph).
 *
 * This is the SINGLE assembly point of the shipped production plugin
 * (frozen invariant: "production root = single assembly point, harness =
 * consumer"). Every node of the §19.1 list is constructed here through
 * its canonical factory with the root-owned ports:
 *
 * | plan | node                                    | factory / source                              |
 * | ---- | --------------------------------------- | --------------------------------------------- |
 * | A02  | TeamDomain (open)                       | `createTeamDomain` / `openTeamDomain` (host)  |
 * | A03  | blueprint catalog                       | `createBlueprintCatalog([parseBlueprint(...)])` |
 * | A04  | intent surface                          | `REMOTE_METHOD_CATALOG` (remote contracts)    |
 * | A05  | root binding (fresh)                    | `bindFreshTeamRoot`                           |
 * | A06  | root binding (cold)                     | `rehydrateColdTeamRoot`                       |
 * | A07  | leader identity                         | `leaderMemberIdentityOf` (contracts)          |
 * | A08  | member residency (fresh)                | `createFreshMember`                           |
 * | A09  | member residency (cold)                 | `rehydrateColdMember`                         |
 * | A10  | TeamAgentBinder (3 slots, default guard)| `new TeamAgentBinder`                         |
 * | A11  | persona slot                            | `createPersonaOverlaySlot`                    |
 * | A12  | model slot                              | `TeamModelOverlaySlot` + ratchet source       |
 * | A13  | capability slot                         | `createCapabilityOverlaySlot`                 |
 * | A14  | compatibility prober                    | `createCompatibilityProber`                   |
 * | A15  | compatibility authority + work gate     | `createCompatibilityAuthority` + `enforceCompatibilityGate` |
 * | A16  | activation provider (sole creation)     | `createActivationProvider`                    |
 * | A17  | TeamRuntime facade                      | `createTeamRuntime`                           |
 * | A18  | work delivery                           | `live.workDelivery` (the P8-S3 chain)         |
 * | A19  | work settlement                         | `live.workDelivery` (settleAdmittedWork owner)|
 * | A20  | lifecycle service                       | `createLifecycleService`                      |
 * | A21  | lifecycle commit port                   | `memberInstances.commitTransition`            |
 * | A22  | mutation plane (read cache)               | durable-backed transition store               |
 * | A23  | governance mutation authority (PR-A)      | `createGovernanceMutationService`             |
 * | A24  | messaging coordinator                   | `createMessagingCoordinator`                  |
 * | A25  | control service                         | `createControlService`                        |
 * | A26  | activity ledger                         | `createActivityLedger` (+ work-activity writer) |
 * | A27  | fork reconciliation                     | `reconcileForkSidecar` + `createTeamDomainForkPort` |
 * | A28  | handoff service                         | `createHandoffService` (production wiring, P8-S7-R4) |
 * | A29  | legacy reader                           | `legacyInspect` (frozen reader, entry-loaded) |
 * | A30  | projection + S6 overlay seam            | `createProjectionService` + fail-closed proxy |
 * | A31  | remote handler registration seam        | install seam (S6)                             |
 * | A32  | server principal derivation seam        | install seam (S6)                             |
 * | A34  | remote query/command completion seam    | install seam (S6)                             |
 *
 * Boot-world decisions (documented in the S5A result):
 *
 * - **Boot seeds are deterministic puts performed by the production root**
 *   (create phase), replicating the exact seed rows of the frozen scenario
 *   contract (worker/scout `RUNNING` activityVersion 1; the leader as a
 *   plain v1 member row with childSessionId = the root session). The
 *   production fresh paths (`bindFreshTeamRoot` mints a v2 LeaderInstance;
 *   `createFreshMember` writes `CREATED` activityVersion 1) cannot
 *   reproduce that frozen state — the fresh/cold paths remain fully
 *   assembled and reachable (T1-proven) but are dormant in the boot flow.
 * - **Capability facet seams are honestly empty** in the boot world
 *   (every facet `available: false`; the slot resolves fail-closed and
 *   records the reason — there are no G2-proven facet seams in the static
 *   test world).
 * - **The handoff service ports are production-wired** (P8-S7-R4):
 *   `sourceSurface` reads the source through the DSH public
 *   `sessionQuery` service (lazy resolution at use time — ABSENT there
 *   still fails closed with `TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE`,
 *   which is the S5A boot world and every test world without the
 *   service), `summarizer` is the deterministic NON-MODEL digest of
 *   ./handoff-surface.js, and `teamCreation` reuses the existing
 *   fresh-root binding path (the same binding the `team.create` entry
 *   uses) with the handoff attached as the new team's source provenance
 *   (the `handoffSourceSessionId` TeamSession record field, BQ-16).
 * - **The A22/A23 mutation plane (pre-alpha3 PR-A, ADR-03)**: the
 *   SINGLE production write authority is the governance mutation
 *   service (`createGovernanceMutationService`) — the durable
 *   `overrides` repository + the PolicyState transition ledger rows,
 *   serialized on the shared per-team chain, committed BEFORE the ack.
 *   The transition read cache is durable-backed (boot preload); the
 *   old production `MutationService` instance + the remote-side
 *   `admitGovernanceOverride` glue are demoted (the persistence
 *   primitive + the pure P7-T2 kernel — neither is a production
 *   authority).
 *
 * Pure assembly module: no `node:` builtins, no DSH imports (the DSH side
 * arrives exclusively through the injected live-agent glue bundle).
 * @module @dsh-agent-team/runtime/plugin/root
 */

import { createBlueprintCatalog, sha256Hex } from '../../../../domain/blueprint/src/index.js'
import type {
  BlueprintCatalog,
  BlueprintTemplate,
  ReviewRouting,
  TeamBlueprint,
} from '../../../../domain/blueprint/src/index.js'
import type { BlueprintAuthority, BlueprintIdentity } from '../blueprint-authority.js'
import { blueprintVersionStateOf, classifyBlueprintAnchor } from '../blueprint-authority.js'
import { DEFAULT_CONTEXT_POLICY, isContextPolicy } from '../../../../domain/member/src/index.js'
import type { EnvironmentFact } from '../../../../domain/compatibility/src/index.js'
import {
  COMPATIBILITY_REASON_CODES,
  COMPATIBILITY_STATUS,
  REQUIREMENT_OUTCOMES,
} from '../../../../domain/compatibility/src/index.js'
import {
  CAPABILITY_NAME_VALUES,
  DEFAULT_POLICY_STATE_ID,
  selectiveToTemplatePolicyValues,
  staticCapabilitiesOf,
} from '../../../../domain/policy/src/index.js'
import type {
  CapabilityName,
  ExternalPolicyFacts,
  PolicyEntry,
  TemplatePolicy,
} from '../../../../domain/policy/src/index.js'
import {
  canonicalJsonStringify,
  createBlueprintSnapshotRef,
  createMemberIdentity,
  LEADER_INSTANCE_ID,
  leaderMemberIdentityOf,
  parseBlueprintContentHash,
  parseBlueprintId,
  parseBlueprintRevision,
  parseRootSessionId,
  parseSessionId,
} from '../../../../contracts/src/index.js'
import type {
  BlueprintSnapshotRef,
  EffectiveConfigDtoV2,
  MemberIdentity,
  MemberModelStateDto,
  TeamSessionId,
} from '../../../../contracts/src/index.js'
import type { TeamSessionRecordInput } from '../../../../contracts/src/index.js'
import type { MemberInstanceRecordInput } from '../../../../contracts/src/index.js'
import { isTeamContractError } from '../../../../contracts/src/index.js'
import {
  REMOTE_METHOD_CATALOG,
} from '../../../../remote/src/contracts/catalog.js'
import {
  createTeamDomainWritePort,
  bindFreshTeamRoot,
  rehydrateColdTeamRoot,
} from '../../../root-binding/index.js'
import type {
  ColdRootBindingInput,
  FreshRootBindingInput,
  RootBindingResult,
} from '../../../root-binding/index.js'
import {
  createFreshMember,
  createMemberDomainWritePort,
  rehydrateColdMember,
} from '../../../member-residency/index.js'
import type {
  ColdMemberResult,
  FreshMemberResult,
  MemberCreateSpec,
  MemberIdentityInput,
} from '../../../member-residency/index.js'
import {
  TeamAgentBinder,
  createTeamDomainReadHandle,
} from '../../../agent-setup/binder/index.js'
import type { OverlaySlot, OverlaySlotName } from '../../../agent-setup/binder/index.js'
import { createPersonaOverlaySlot } from '../../../agent-setup/persona/index.js'
import type {
  AgentPresetSeam,
  ScopedPersonaIdentity,
  ScopedPersonaPromptSurface,
  TeamBlueprintPersonaSource,
} from '../../../agent-setup/persona/index.js'
import type { RuntimeSubstratePlan } from '../../../agent-setup/preset/index.js'
import {
  blockedScopeKeysOf,
  grantDegradationConsent,
  PENDING_BLOCK,
  PREFLIGHT_OUTCOMES,
  runCreationPreflight,
  setTemplateAvailabilityFact,
  SHIPPED_STATE_DEPLOYMENT_DEFAULT_PRESET_ID,
  scopeRequirementInputsOf,
  shippedStatePersonaObserver,
} from '../../../requirements/index.js'
import type { RequirementFactLedger } from '../../../requirements/index.js'
import { requirementFactScopeRoleOf } from '../../../requirement-facts/index.js'
import type { RequirementFactsResolution } from '../../../requirement-facts/index.js'
import {
  TeamModelOverlaySlot,
  TeamModelSelectionAdapter,
  resolveDurableModelSelection,
  initialTemplateModelGrantOf,
} from '../../../agent-setup/model/index.js'
import type { ModelSelection, ModelSelectionSource } from '../../../agent-setup/model/index.js'
import {
  CAPABILITY_FACETS,
  createCapabilityOverlaySlot,
  resolveDurableMcpFacet,
} from '../../../agent-setup/capability/index.js'
import type {
  CapabilityFacetConfig,
  CapabilityFacetSeam,
  CapabilityFacetSources,
  CapabilityOverlayConfig,
} from '../../../agent-setup/capability/index.js'
import { createActivationProvider } from '../../../activation/index.js'
import {
  ACTION_NAMES,
  enforceCompatibilityGate,
  readRequirementFacts,
  TEAM_RUNTIME_ERROR_CODES,
  TeamRuntimeError,
} from '../../../admission/index.js'
import type { LifecycleCommitPort, TemplateFeedContext } from '../../../admission/index.js'
import {
  commitDurableFact,
  createAdmitRootInitialWork,
  createRootWorkDetachedTails,
  createTeamRuntime,
  withTeamLock,
} from '../../../action-router/index.js'
import type { RootWorkAbortChannel } from '../../../action-router/index.js'
import { createTeamOperationCoordinator } from '../../../coordination/index.js'
import { createLifecycleService } from '../../../lifecycle/index.js'
import type { LifecyclePorts } from '../../../lifecycle/index.js'
import {
  PROBE_TRIGGERS,
  createCompatibilityAuthority,
  createCompatibilityProber,
  isLostStateRace,
} from '../../../compatibility/index.js'
import { createControlService, createLeaderControlNotifier, renderLeaderTransferNotification } from '../../../control/index.js'
import { createAlpha6RootWiring } from '../../../alpha6/root-composition.js'
import {
  collectAlpha6DelegableLegs,
  createAlpha6RootControlNotifier,
  renderLeaderReviewHoldNotice,
  renderLeaderReviewHoldResolvedNotice,
} from '../../../alpha6/notifier.js'
import { createFileWakeIntentDirectory } from '../../../alpha6/wake-intent-directory.js'
import { pruneAbsentReviewWakeRow } from '../../../alpha6/wake-intent.js'
import { createAlpha6RootRouter } from '../../../alpha6/root-router.js'
import type { ReviewHoldReason } from '../../../alpha6/root-router.js'
import { createAlpha6CategoryLookup } from '../../../alpha6/assigned-officer-facts.js'
import {
  liveOfficersOf,
  REVIEW_OFFICER_ALREADY_LIVE_REASON,
} from '../../../alpha6/officer-admission-guard.js'
// Alpha.6 (the reviewer's durable activity): the review-turn boundaries commit
// the reviewer's §29 edges — a review-only Officer never receives work-chain
// commits, so without this its row stayed CREATED and ARCHIVE (legal only from
// SETTLED) was unreachable.
import { commitReviewerActivity } from '../../../alpha6/reviewer-activity.js'
import type {
  ReviewerActivityOperation,
  ReviewerActivityPorts,
} from '../../../alpha6/reviewer-activity.js'
import {
  claimLatch,
  createLatchCoordinator,
  dispatchLatch,
  latchFingerprint,
  latchKeyFor,
  recoverLatch,
  releaseLatch,
  renderLatchWake,
} from '../../../alpha6/wake-dispatch.js'
import type { LatchCoordinator } from '../../../alpha6/wake-dispatch.js'
import type { PlannedWake } from '../../../alpha6/wake-plan.js'
import type { ControlRequestRecord, ControlReviewEvent } from '../../../control/types.js'
import type { ControlService } from '../../../control/index.js'
import { createWorkCompletionNotifier } from '../../../work-completion-notification/index.js'
import { createMessagingCoordinator } from '../../../messaging/index.js'
import {
  createActivityLedger,
  createWorkActivityWriter,
} from '../../../activity/index.js'
import {
  createTeamDomainForkPort,
  reconcileForkSidecar,
} from '../../../fork-reconciliation/index.js'
import type {
  ForkReconciliationInput,
  ForkReconciliationResult,
} from '../../../fork-reconciliation/index.js'
import { createHandoffService } from '../../../handoff/index.js'
import type {
  HandoffContext,
  HandoffOperationState,
  HandoffOperationView,
  HandoffTeamIntent,
  TeamCreationOutcome,
} from '../../../handoff/index.js'
import type { LegacyHomePort, LegacyInspectFn } from '../legacy-surface.js'
import {
  readCanonicalSourceSurface,
  summarizeSourceSurface,
} from '../handoff-surface.js'
import type { SessionQueryPort } from '../handoff-surface.js'
import { createProjectionService } from '../../../projection/index.js'
import type { ProjectionService } from '../../../projection/index.js'
import { createTeamTools } from '../../../../tools/src/index.js'
import type { TeamToolSet } from '../../../../tools/src/index.js'
// ONE-SHOT PER-CALL SHELL TASKS (2026-12-11): the per-member address book the
// `team_shell_ask` entry talks to. It is created ONCE here (the tool set is
// created once) and filled by each Member realm install, which owns the lane.
import { rotateMemberTerminals } from '../../../team-services/src/pty-lifecycle.js'
import { createShellTaskHub } from '../../../team-services/src/index.js'
import {
  createGovernanceMutationService,
  // A4-PR5: the durable proposal store (the ONE approval-case writer, over
  // the SAME durable ledger repo) and the late-bound approval port over the
  // shared `controlServiceRef` — the same ref pattern `boot()` uses for
  // every control consumer, so a governance service built BEFORE the
  // control service exists reads it LAZILY and an unwired boot stays on
  // PR2's typed refusal byte-identically.
  createGovernanceProposalStore,
  lateBoundPermissionMutationApprovalPort,
} from '../../../governance/index.js'
import type { GovernancePermissionLaneDeps, PermissionMutationApprovalPort } from '../../../governance/index.js'
// A4-PR6 §6.B — the fresh required-authority facts reader for the v8
// intervention projection. The reader is a KERNEL CONSUMER: it walks the
// approval-plane ceiling through the FROZEN planner (the same reviewed
// `evaluateAuthorityCeiling` consumer the PR2 mutation lane runs — no new
// kernel import edge is minted here) and answers the closed fact bag the
// projection's legality law consumes. The authority ordering is read
// through the exported rank law, never a second ordering.
import { authorityRank, planPermissionMutationApproval } from '../../../governance/index.js'
// pre-alpha3 PR4 (plan "PR4: Grant/Revoke/Lifecycle", production entry
// wiring): the production PERMISSION PLANE assembly (the overlay port's
// lane deps + the two lifecycle lanes). The root owns the wiring only —
// the durable write stays inside `mutatePermission` (ADR §2) and the
// effective answer stays inside the merged read plane (ADR §3).
import {
  createControlAuthorityRevalidation,
  createMemberLifecycleReader,
  createPermissionGovernanceLane,
  createTeamPermissionLanes,
} from '../permission-plane.js'
import { assertPermissionMutationTarget } from '../../../permission-lifecycle/mutation-lane.js'
import {
  PERMISSION_LIFECYCLE_ERROR_CODES,
  PermissionLifecycleError,
} from '../../../permission-lifecycle/types.js'
import { canonicalizeShellOperation } from '../../../operation-permission/canonical-operation.js'
// A4-PR4 lane A: the adapter that turns the injected authority-ceiling context
// reader into the OPERATION-plane facts the pre-execute listener routes on.
// Cross-lane consumption goes through the lane's own barrel (ADR X12's rule for
// governance vocabulary applies to `governance/**`; this is a lane surface).
import { createOperationApprovalFactsReader } from '../../../operation-permission/index.js'
import type { TeamPermissionExecIntent } from '../../../../tools/src/index.js'
import type { CanonicalKeyContains, TeamPermissionPlane } from '../permission-plane.js'
import type { PermissionOverlayRepositoryPort } from '../../../permission-governance/port.js'
// alpha.3 PR5 (final splice): the permission-change NOTIFICATION awareness
// layer over the merged durable authority (ADR §9 "notification is
// awareness, never authorization evidence"). The root wires the emitter
// ONLY — a post-commit DETACHED dispatch through the inject-only receipt
// gate (binding.ts). Nothing downstream ever reads a notification: no
// decision, ack, gate or read path consumes it (lane hygiene spec + the
// binding specs pin the closed surface; parent GO: delivery is PUBLIC
// `Agent.inject` only, never a wake).
import {
  createPermissionChangeNotifier,
  createPermissionDeliveryAdapter,
  createPermissionDeliveryBinding,
  createPermissionReadProjection,
  detachPermissionNotice,
} from '../../../permission-notification/index.js'
import type { PermissionOverlaySnapshot } from '../../../permission-governance/types.js'
import type { OverrideRecordView, OverrideStorePort } from '../../../mutation/index.js'
import type {
  CreationFieldRecord,
  MutationLedgerEntry,
  MutationStore,
  PolicyReader,
  PolicyStateTransitionRecord,
  StoredMutationRecord,
  SuppressionRecord,
} from '../../../mutation/types.js'
import type { TeamDomain, TeamDomainRepositories } from '../../../../storage/repositories/index.js'
import { TEAM_DOMAIN_SCHEMA_VERSION } from '../../../../storage/schema/index.js'
import type { StorageDomainSeam } from '../../../../storage/schema/index.js'
import {
  createFailClosedOverlayProxy,
  createProjectionLiveOverlaySeam,
  createRemoteHandlerRegistrationSeam,
  createRemoteQueryCommandCompletionSeam,
  createServerPrincipalDerivationSeam,
} from '../seams.js'
import { createTeamDomainReadPort } from '../projection-source.js'
import { createEffectiveConfigView } from '../effective-config-view.js'
import { createModelStateView } from '../model-state-view.js'
import type { TeamDomainReadPortDeps } from '../projection-source.js'
import {
  createDurableMutationStore,
  listDurablePolicyStateTransitions,
  writePolicyStateTransitionRow,
} from '../durable-mutation-store.js'
import { committedPolicyState } from '../../../effective-policy/index.js'
import { createLiveResidencyOverlay } from '../s6-live-overlay.js'
import { computeTeamLiveToken } from '../live-token.js'
import { resolveSessionReadState } from '../team-read-state.js'
import { createServerPrincipalDerivation } from '../s6-principal.js'
import { isAbsolute } from 'node:path'
import { createS6RemoteSurfaces, governanceStartRefusal, S6_REMOTE_ERROR_CODES } from '../s6-remote.js'
// Round 55 (C stage) — the ONE closed refusal table for capabilities with no member I/O axis. The
// host surfaces that cannot be admitted by the centre (S6 remote, Alpha.6 review routing) are
// refused HERE, at the product composition point, with their own durable fact + settlement: a row
// configured for the centre must not run them through whichever surface happens to answer first.
import { refuseHostSurfaceBefore, HOST_SURFACE_REFUSALS } from './host-surface-refusal.mjs'
// Round 68: the point CONSTRUCTION is shared with the host entry (`row-refusal-entry.ts`), so a row
// refused at validation and a root refused at construction name the same ledger/settlement files.
import { createCentreHostSurfacePoint } from './row-refusal-entry.js'
// Round 84: the Alpha.6 coherence rule is the ONE rule both gates use (the row validator and this
// root construction), so the positive answer and the typed piece refusal cannot drift apart.
import { alpha6EnablementRefusal } from './centre-config.js'
import type {
  S6CatalogMigrationState,
  S6ColdRootState,
  S6RemoteCompatibilityOperations,
} from '../s6-remote.js'
// A4-PR6 §6.A — the ONE governance-warning port type (the service is
// ASSEMBLED by host.ts, Ruling PR6-H; root.ts forwards it verbatim to the
// s6 surface and adds zero governance logic).
import type { GovernanceWarningService, GovernanceStartOutcome } from '../../../governance-warning/index.js'
import { buildTeamRootOwnershipIndex, toTeamRootWireRow } from '../../team-ownership-index.js'
import type { DurableTemplateRow } from '../../../projection/index.js'
import type { RemoteSafeRecord } from '../../../../remote/src/contracts/remote-safe.js'
import type {
  RequirementFactsAuthority,
  TeamAgentBindings,
  TeamPluginConfig,
  TeamProductionRoot,
  WorkspaceAttachPort,
} from '../types.js'
import { isTeamPluginError, TEAM_PLUGIN_ERROR_CODES, TeamPluginError } from '../types.js'

// --- the ephemeral mutation store (documented boot-world wiring) -------------------

/**
 * The ephemeral {@link MutationStore} of the S5A production root.
 *
 * The durable backend for A22 mutation records is not part of the frozen
 * S5A seam set (the Team-mode storage model carries no mutation-record table;
 * the durable mutation surface of the frozen world is the `overrides`
 * repository through A23 + the TeamSession/MemberInstance records). The
 * service itself is fully assembled and reachable; its store is
 * process-local by documented wiring (the frozen scenarios never perform
 * capability mutations through this service).
 */
function createEphemeralMutationStore(): MutationStore {
  const transitionsByTeam = new Map<string, PolicyStateTransitionRecord[]>()
  const recordsByTeam = new Map<string, StoredMutationRecord[]>()
  const creationFieldsByTeam = new Map<string, Map<string, CreationFieldRecord>>()
  const workspacesByTeam = new Map<string, Map<string, string>>()
  const runningKeys = new Set<string>()
  const ledgerByTeam = new Map<string, MutationLedgerEntry[]>()
  const suppressionsByTeam = new Map<string, SuppressionRecord[]>()
  const teamKey = (teamSessionId: string): string => teamSessionId
  const memberKey = (teamSessionId: string, instanceId: string): string =>
    `${teamSessionId}::${instanceId}`

  return {
    listTransitions(teamSessionId) {
      return transitionsByTeam.get(teamKey(String(teamSessionId))) ?? []
    },
    appendTransition(teamSessionId, transition) {
      const team = teamKey(String(teamSessionId))
      const list = transitionsByTeam.get(team) ?? []
      list.push(transition)
      transitionsByTeam.set(team, list)
    },
    listRecords(teamSessionId) {
      return recordsByTeam.get(teamKey(String(teamSessionId))) ?? []
    },
    appendRecord(teamSessionId, record) {
      const team = teamKey(String(teamSessionId))
      const list = recordsByTeam.get(team) ?? []
      list.push(record)
      recordsByTeam.set(team, list)
    },
    getCreationFields(teamSessionId, instanceId) {
      return creationFieldsByTeam
        .get(teamKey(String(teamSessionId)))
        ?.get(String(instanceId))
    },
    registerCreationFields(teamSessionId, member, fields) {
      const team = teamKey(String(teamSessionId))
      const byInstance = creationFieldsByTeam.get(team) ?? new Map<string, CreationFieldRecord>()
      byInstance.set(String(member.instanceId), {
        instanceId: String(member.instanceId),
        workspace: fields.workspace,
        contextPolicy: fields.contextPolicy,
        running: false,
      })
      creationFieldsByTeam.set(team, byInstance)
    },
    setWorkspace(teamSessionId, instanceId, workspace) {
      const team = teamKey(String(teamSessionId))
      const byInstance = workspacesByTeam.get(team) ?? new Map<string, string>()
      byInstance.set(String(instanceId), workspace)
      workspacesByTeam.set(team, byInstance)
    },
    isRunning(teamSessionId, instanceId) {
      return runningKeys.has(memberKey(String(teamSessionId), String(instanceId)))
    },
    markRunning(teamSessionId, instanceId) {
      runningKeys.add(memberKey(String(teamSessionId), String(instanceId)))
    },
    listInstances(teamSessionId) {
      const byInstance = creationFieldsByTeam.get(teamKey(String(teamSessionId)))
      return byInstance === undefined ? [] : [...byInstance.keys()]
    },
    listLedger(teamSessionId) {
      return ledgerByTeam.get(teamKey(String(teamSessionId))) ?? []
    },
    appendLedger(teamSessionId, entry) {
      const team = teamKey(String(teamSessionId))
      const list = ledgerByTeam.get(team) ?? []
      list.push(entry)
      ledgerByTeam.set(team, list)
    },
    listSuppressions(teamSessionId) {
      return suppressionsByTeam.get(teamKey(String(teamSessionId))) ?? []
    },
    appendSuppression(teamSessionId, record) {
      const team = teamKey(String(teamSessionId))
      const list = suppressionsByTeam.get(team) ?? []
      list.push(record)
      suppressionsByTeam.set(team, list)
    },
  }
}

// --- the blueprint capability-policy mapping ----------------------------------------

/**
 * Map the bound blueprint's closed capability policy (domain →
 * allow/deny decision) into the frozen policy-reader's per-capability
 * value map. Only an explicit `deny` decision is expressible losslessly:
 * the frozen resolver input VALIDATION rejects an itemless `allow`
 * ("'allow' items must be a non-empty array") and a blueprint `allow`
 * decision carries no item list to fill it with, so `allow` decisions are
 * dropped as unspecified. The drop is observationally identical at every
 * consumer: the envelope computation maps absent / empty-allow / deny all
 * to the empty item set, stage 2 fails an unspecified item capability
 * closed, and the model consumer keeps the baseline for an unspecified
 * model cell. Keys that are not closed capability names are skipped (the
 * decision map is closed by contract).
 */
function capabilityValuesOf(
  policy: Readonly<Record<string, 'allow' | 'deny'>> | undefined,
): Partial<Record<CapabilityName, PolicyEntry>> | undefined {
  if (policy === undefined) return undefined
  const values: Partial<Record<CapabilityName, PolicyEntry>> = {}
  for (const capabilityName of CAPABILITY_NAME_VALUES) {
    if (policy[capabilityName] === 'deny') {
      values[capabilityName] = { kind: 'deny' }
    }
  }
  return values
}

// --- BQ-17 / BQ-18 read surfaces (P8-S7-R4 W2 / W3) ----------------------------------------

/** BQ-18 (W3): the read-only fork reconciliation state query input. */
export interface ForkDescribeInput {
  readonly parentSessionId: string
  readonly childSessionId: string
}

/**
 * BQ-18 (W3): the EXACT fork reconciliation state vocabulary (plan
 * BQ-18, frozen). `root-fork-recovering` covers BOTH crash windows: the
 * reconciler's record-only durable phase AND a not-yet-reconciled fork
 * sidecar (`details.phase` disambiguates).
 */
export type ForkDescribeStateName =
  | 'ordinary'
  | 'root-fork-reconciled'
  | 'root-fork-recovering'
  | 'member-fork-ordinary'
  | 'integrity-conflict'

/**
 * BQ-18 (W3): the read-only fork reconciliation state (a pure read over
 * the TeamDomain SYNC repositories — zero writes; the write path stays
 * the unchanged `fork.reconcile`).
 */
export interface ForkDescribeState {
  readonly parentSessionId: string
  readonly childSessionId: string
  readonly state: ForkDescribeStateName
  /**
   * JSON-safe state details (no Host references). For
   * `integrity-conflict`, `details.conflict` names the conflict kind
   * (`binding-without-record` / `parent-binding-without-record` /
   * `blueprint-mismatch` / `reconciled-child-carries-members`).
   */
  readonly details: RemoteSafeRecord
}

/** BQ-17 (W2): the handoff operation state/provenance query input. */
export interface HandoffDescribeInput {
  readonly sourceSessionId: string
  readonly requestToken: string
}

/**
 * BQ-17 (W2): the handoff state/provenance view — the source Session
 * provenance, the snapshot/summary status, the failure choices/state,
 * and the created Team's provenance (joined with the durable
 * `handoffSourceSessionId` record field — TeamDomain is the sole durable
 * authority, invariant 41; the handoff module itself owns no durable
 * state).
 */
export interface HandoffDescribeState {
  readonly sourceSessionId: string
  readonly requestToken: string
  /** `false` for an unknown (sourceSessionId, requestToken) pair. */
  readonly known: boolean
  /** The operation's snapshot/summary freeze status. */
  readonly snapshotStatus: 'absent' | 'surface-frozen' | 'context-frozen'
  /** The operation's current state (`null` for an unknown operation). */
  readonly state: HandoffOperationState | null
  /**
   * The created team's identity + durable provenance (`undefined` when
   * the operation created no team yet).
   */
  readonly createdTeam?: {
    readonly teamSessionId: string
    readonly rootSessionId: string
    readonly handoffSourceSessionId?: string
  }
}

/**
 * Snapshot-ref equality (the same comparison the fresh-root binding uses
 * privately in `bindFreshTeamRoot` — blueprintId + revision +
 * contentHash, String-compared; root-binding is OUT OF SCOPE for this
 * task, so a local mirror instead of a shared export).
 */
function sameSnapshotRef(
  a: { readonly blueprintId: string; readonly revision: string; readonly contentHash: string },
  b: { readonly blueprintId: string; readonly revision: string; readonly contentHash: string },
): boolean {
  return (
    String(a.blueprintId) === String(b.blueprintId) &&
    String(a.revision) === String(b.revision) &&
    String(a.contentHash) === String(b.contentHash)
  )
}

/**
 * T12-B6 (plan §7-B4) — the deterministic delivery payload of one
 * frozen handoff context: the contextToken LEADS (the explicit request
 * identity of the at-least-once delivery — the target dedupes on it),
 * followed by the canonical lossless-JSON body (key-sorted, byte-stable:
 * a re-drive delivers identical bytes).
 */
function handoffContextText(context: HandoffContext): string {
  return `handoff-context ${context.contextToken}\n${canonicalJsonStringify(context)}`
}

/**
 * alpha.1 (plan §10.3) — resolve the bound-blueprint template of one
 * member identity for the static template policy read:
 *
 * - the LEADER resolves by position (Architecture §5.3/§6.1: the
 *   LeaderTemplate IS the leader's template — the durable v2 leader row
 *   carries the same templateId, the position is the authority);
 * - a MEMBER resolves through its DURABLE MemberInstance row's
 *   `templateId` (the row is the backend truth — never a caller claim;
 *   the row is re-read on every call, so a cold resume re-derives the
 *   same template from the durable identity, plan §10.9).
 *
 * An absent row (an identity the domain has no record for) or a row
 * whose templateId names no template of the bound blueprint resolves to
 * `undefined` — the caller then reads the honest empty template policy
 * (no template authority for that identity).
 *
 * @param blueprint - the bound Blueprint snapshot (the row's one
 *   blueprint document).
 * @param teamSessionId - the TeamSession the member belongs to (a branded
 *   id upstream; this helper takes `string` — the repository `get` is
 *   string-typed and the comparison is by exact value).
 * @param instanceId - the member's stable instance id.
 * @param memberInstances - the durable member-instance repository.
 * @returns the template, or `undefined` (no template authority).
 */
function staticTemplateOf(
  blueprint: TeamBlueprint,
  teamSessionId: string,
  instanceId: string,
  memberInstances: {
    get(rootSessionId: string, instanceId: string): { readonly templateId: unknown } | undefined
  },
): BlueprintTemplate | undefined {
  if (instanceId === LEADER_INSTANCE_ID) return blueprint.leader
  const row = memberInstances.get(teamSessionId, instanceId)
  if (row === undefined || row === null) return undefined
  const templateId = String(row.templateId ?? '')
  if (templateId === '') return undefined
  return blueprint.members.find((entry) => String(entry.templateId) === templateId)
}

// --- the root factory ----------------------------------------------------------------

/** The construction inputs of the production root (all injected). */
export interface TeamProductionRootParams {
  /** The validated row config (the root's input channel). */
  readonly config: TeamPluginConfig
  /** The open TeamDomain (A02; the host entry created it). */
  readonly domain: TeamDomain
  /** The storage seam the domain was opened through (diagnostics). */
  readonly storageSeam: StorageDomainSeam
  /** The live-agent glue bundle (the DSH-facing side of the root). */
  readonly live: TeamAgentBindings
  /** The deterministic clock (ISO-8601). */
  readonly now: () => string
  /**
   * The shared tool-stack reference (the glue's setup callback reads
   * `teamToolsRef.current` at agent create/resume time; the root fills it
   * during construction, the entry calls `boot()` only after).
   */
  readonly teamToolsRef: { current: TeamToolSet | undefined }
  /**
   * The shared control-service reference (A6, alpha.2 plan §11): the glue's
   * setup callback reads `controlServiceRef.current` at agent create/resume
   * time — and ONLY for a bound template that declares
   * `capabilities.permissions` (absent policy = the ref is never read, the
   * alpha.1 / legacy path installs nothing). The root fills it during
   * construction (immediately after the control service is built); the
   * entry calls `boot()` only after. Mirrors the `teamToolsRef` precedent
   * exactly (construction-time object, filled during root construction,
   * read lazily when the setup runs).
   */
  readonly controlServiceRef: { current: ControlService | undefined }
  /**
   * The frozen legacy reader's operational entry (A29) — the production
   * entry loads `inspectLegacyTeam` from the separately compiled legacy
   * dist and passes it here (the root never imports the legacy sources;
   * see ./legacy-surface.js for the type contract).
   */
  readonly legacyInspect: LegacyInspectFn
  /**
   * The read-only legacy-home port for the A31 `legacy.inspect` remote
   * method — ABSENT in the S5A boot world (the method then fails closed
   * with `TEAM_REMOTE_LEGACY_HOME_UNAVAILABLE`); the host entry injects it
   * when a legacy DSH home is bound (see ./legacy-surface.js).
   */
  readonly legacyHome?: LegacyHomePort
  /**
   * The DSH public `sessionQuery` service accessor (P8-S7-R4 A28):
   * resolved LAZILY at handoff use time (the service is registered by
   * the host before any handoff is started; the root never assumes a
   * registration order at construction time). ABSENT at use time → the
   * handoff source surface fails closed with
   * `TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE` (the S5A boot world and
   * every test world without the service keep the old behavior).
   */
  readonly getSessionQuery?: () => unknown
  /**
   * M2 (plan §15.5) — the narrow workspace attach port: the host entry's
   * closure over the hard-injected public `workspaceRegistry` service
   * (resolve a registered workspace by path; attach the materialized
   * root session). OPTIONAL at the factory level: a root assembled
   * directly (factory worlds, no host entry) carries none, and the S6 v2
   * create path that consumes it fails closed on its absence. The host
   * entry ALWAYS passes one (its bootstrap fails closed when the
   * service is absent or malformed).
   */
  readonly workspaceAttach?: WorkspaceAttachPort
  /**
   * BP5 (issue #2 blueprint-loading, plan §9) — the LIVE BlueprintCatalog
   * over the row's saved sources + the frozen registry + this row's anchor.
   * OPTIONAL at the factory level: absent → the legacy STATIC single-
   * blueprint catalog (`createBlueprintCatalog([blueprint])`), so the
   * factory-world tests and the pre-repair kits keep their behavior. The
   * production host entry ALWAYS passes one (it builds the live catalog
   * over the `config.blueprintDir` index + the domain registry); when
   * present, every catalog consumer of this root (the root/member
   * binding ports, the cold resolve, the S6 remote surfaces, the exposed
   * `root.catalog`) sees the live state.
   */
  readonly blueprintCatalog?: BlueprintCatalog
  /**
   * BP6 (issue #2 blueprint-loading, plan §10) — the live
   * BlueprintAuthority (the freeze port). OPTIONAL at the factory level:
   * absent → the fresh-root paths keep the legacy no-freeze behavior
   * (factory worlds, pre-repair kits). The production host entry ALWAYS
   * passes one; when present, every fresh TeamSession mint of this root
   * goes through the freeze barrier (the plan's write order — all pure
   * preflights, then the registry freeze, then the durable put):
   *
   *   - the real create boot + `team.create` v1/v2 — the shared
   *     `rootBinding.bindFresh` wrapper (the single choke point);
   *   - the handoff target — the pre-put freeze in `createHandoffTeam`
   *     (the handoff mints its TeamSession record directly, then reuses
   *     the same bindFresh wrapper, which re-runs the freeze idempotently);
   *   - the fixture boot seed — the explicit registry seeding of the row
   *     anchor before its durable put (the writer-audit category 3: a
   *     fixture world with an injected authority keeps the invariant).
   *
   * The fork-reconciliation child (category 2) inherits the PARENT's exact
   * snapshot ref (invariant 10), so its registry row already exists
   * through the parent's freeze (or the boot seeding for a boot-world
   * parent) — no mint of its own.
   */
  readonly blueprintAuthority?: BlueprintAuthority
  /**
   * BP-G (issue #2 blueprint-loading, plan §12.2, optional additive) —
   * the in-process read-only boot readiness getter the mounted remote
   * dispatcher gates on. ABSENT (factory worlds, every pre-BP-G test
   * world): the dispatcher runs unguarded (the legacy behavior,
   * byte-for-byte). The production host entry ALWAYS passes one: its
   * closure over the host's own `starting` / `ready` / `failed` state —
   * the route mounts BEFORE the live boot is awaited (plan §12.1), so a
   * failed boot leaves the route registered; the gate then refuses every
   * closed method except the readiness-independent catalog reads with
   * the frozen `internal-error` envelope (no new wire code, no protocol
   * bump — plan §12.3).
   */
  readonly remoteReadiness?: () => import('../s6-remote.js').RemoteReadiness
  /**
   * ISSUE #823 (round 132) — the typed cause of the current boot failure, the
   * readiness gate reports as `boot failed: <code> <detail>` on every refused
   * non-catalog method. ABSENT → the pre-fix generic "not ready" body.
   */
  readonly remoteReadinessFailure?: () => { readonly code: string, readonly detail: string } | undefined
  /**
   * ISSUE #823 (round 132) — the host's bounded re-boot entry: the readiness
   * gate calls it once at the next non-catalog remote method while the row is
   * `failed`. It must actually re-run the boot and flip readiness only on
   * success; the gate still refuses when the retry does not reach `ready`
   * (BP-G is a readiness gate, not a weakened check).
   */
  readonly remoteReadinessRetry?: () => Promise<void>
  /**
   * R173 (issue #838) — the host's boot-settled signal (resolves when the live
   * boot settles, ready OR failed). The mounted readiness gate awaits it,
   * bounded, ONLY while the row is still `starting`, so a `team.create` that
   * lands in the boot window is served instead of refused. ABSENT → the
   * pre-R173 immediate refusal (factory/test worlds unchanged).
   */
  readonly remoteReadinessWait?: () => Promise<void>
  /**
   * ISSUE #823 (round 132) — the authoring-time denyable tool surface (the
   * profile's global tools ∪ the preset/agent inherited surface). `intent.probe`
   * refuses a blueprint whose `builtinToolDeny` names are not in it, with the
   * FATAL compatibility result the GUI already renders. ABSENT → the probe
   * refuses a non-empty deny with `TOOL_DENY_SURFACE_UNAVAILABLE` (never pass).
   */
  readonly denyableToolSurface?: () => import('../s6-remote.js').DenyableToolSurfaceObservation | null
  /**
   * ROUND 169 (issue #838) — the LAZY async completion of the authoring-time
   * denyable surface on a FRESH process (before any agent observation exists).
   * The host closure resolves the configured root/member preset standing
   * scopes through the public `agentPresets.acquireScope` seam and records
   * the declared surface per role. Called by `intent.probe` ONLY while the
   * synchronous `denyableToolSurface()` read is not complete; an observed
   * surface always wins. ABSENT → the pre-round-169 refusal is unchanged.
   */
  readonly ensureDenyableToolSurface?: (
    blueprint: import('../../../../domain/blueprint/src/index.js').TeamBlueprint,
  ) => Promise<import('../s6-remote.js').DenyableToolSurfaceObservation | null>
  /**
   * ISSUE #823 (round 132) — the shared boot-time deny-degradation sink: the
   * live glue pushes dropped names here; the root records them on the durable
   * compatibility state after `live.boot()` (a non-silent WARNING, never a
   * boot rejection).
   */
  readonly denyDegradationRef?: unknown[]
  /**
   * A2 (RC2 repair, plan §5.2, optional additive) — the narrow per-Team
   * bound-blueprint resolver the persona source resolves through:
   * `(teamRootSid) => TeamBlueprint` — the durable TeamSession row's bound
   * snapshot ref through the live authority. The production host entry
   * ALWAYS passes one — its EXISTING glue resolver closure (host.ts), a
   * single source of truth; the root never builds a second resolution
   * path.
   *
   * ABSENT (factory worlds, pre-repair kits): the persona source keeps the
   * LEGACY row-anchor closure — the row's `blueprintSource` is the
   * factory's explicit fixture authority (the pre-repair behavior,
   * unchanged).
   *
   * PRESENT: the persona source resolves the OWNING team root's bound
   * snapshot PER TARGET ROOT (cached per root: the bound snapshot is
   * immutable for the root's lifetime, invariant 10, and parsing is pure).
   * A resolver failure PROPAGATES out of the slot's apply (the binder
   * wraps it as `BINDER_OVERLAY_FAILED`) — fail closed. There is NEVER a
   * silent row-anchor fallback on the production path (plan §5.3: the
   * bound snapshot is the authority; "unavailable / inconsistent" is not
   * "templateId missing").
   */
  readonly resolveBoundBlueprint?: (teamRootSid: string) => TeamBlueprint
  /**
   * pre-alpha3 W2-A (review fix F1, guide §2.3) — the runtime
   * requirement-facts authority (the #40 live environment source for the
   * RequirementAuthority: the live provider + the 3-state readiness probe
   * + the production substrate plan + the persona observer). OPTIONAL at
   * the factory level: absent → the root surface carries no
   * `requirementFacts` (factory worlds). The production host entry ALWAYS
   * passes one (it assembles the authority over the live glue + the DSH
   * public `agentPresets` seam).
   */
  readonly requirementFacts?: RequirementFactsAuthority
  /**
   * pre-alpha3 PR4 (plan PR4 "production entry wiring") — the open PR1
   * permission-overlay port (the persistence-only `append`/`latest`/`history`
   * face of the durable `permission_overlays` store). OPTIONAL at the factory
   * level, like `workspaceAttach` / `blueprintCatalog`: ABSENT (a factory or
   * test root, or a host whose overlay store failed to open) → the
   * governance service gets NO permission lane and `mutatePermission` refuses
   * `PERMISSION_MUTATION_NOT_CONFIGURED` (fail closed, zero write), and no
   * lifecycle lane is exposed. PRESENT → the canonical path is live: the
   * durable overlay is the ONE permission authority and the lifecycle gate
   * (ADR §8) guards execution.
   */
  readonly permissionOverlay?: PermissionOverlayRepositoryPort
  /**
   * pre-alpha3 PR4 — the runtime CONTAINMENT predicate over two canonical
   * keys of the SAME provider (the host entry's closure over the pinned
   * public `FileSystem.contains`, resolved lazily per call). A `subtree`
   * matcher is judged ONLY by it (plan §9.4); ABSENT → the merged PR3 gate
   * refuses a subtree mutation typed instead of guessing (the predicate is
   * never synthesized from key text here).
   */
  readonly fsContainsKeys?: CanonicalKeyContains
  /**
   * pre-alpha3 PR4 — the shared reference the root FILLS during construction
   * with the assembled permission plane (the exact `controlServiceRef` /
   * `teamToolsRef` precedent: a construction-time object, filled during
   * construction, read lazily by the live glue at agent setup). The live glue
   * consults `permissionPlaneRef.current.decisions` at the pre-execute
   * decision point; the root fills it, the entry calls `boot()` only after.
   */
  readonly permissionPlaneRef?: { current: TeamPermissionPlane | undefined }
  /**
   * Diagnostic only: a rejected/sync-throwing request notification. It never
   * changes the request outcome (the durable row stands); tests use it to
   * surface a liveness fault that is otherwise swallowed.
   */
  readonly onNotificationFailure?: (failure: {
    readonly requestId: string
    readonly kind: string
    readonly error: unknown
  }) => void
  /** PR358-B: the ONE authority facts object (host-built); its
   *  `currentCallFacts` read is published on the plane ref for the PA
   *  call-level adapter. Absent = the face stays unpublished (old worlds
   *  byte-compatible). */
  readonly permissionAuthorityFactsForRef?: {
    readonly currentCallFacts: (teamSessionId: string, memberInstanceId: string) =>
      | { readonly tuple: unknown; readonly blueprintId: string; readonly healthy: boolean }
      | undefined
  }
  /**
   * pre-alpha3 PR4 (round 4, addressed-team binding) — the bound §6
   * expansion-ceiling reader for one ADDRESSED (team, target member),
   * forwarded VERBATIM into the governance permission lane. This factory
   * grants NOTHING of its own: absent → the service's zero-envelope default
   * (no Leader expansion authority). The host entry injects the plane's
   * authority-facts reader, which resolves the ADDRESSED team's own bound
   * Blueprint (never the row anchor) and canonicalizes the carrier's file
   * matchers at the TARGET member's documented envelope path basis through
   * the real fs provider — hence async-capable (the service awaits; a
   * fixed-document sync reader stays valid). Test/legacy assemblers
   * hand-author fixed documents (sync readers).
   */
  readonly permissionEnvelope?: GovernancePermissionLaneDeps['permissionEnvelope']
  /**
   * pre-alpha3 PR4 (round 4) — the lower-layer static-facts reader for the
   * Leader's expansion comparisons, forwarded VERBATIM. The three states
   * stay DISTINCT (governance/types.ts): absent / `undefined` → UNKNOWN
   * (typed `PERMISSION_EFFECT_CONTEXT_UNAVAILABLE`), `{layers: []}` →
   * DECLARED-NONE. The host entry injects the plane's addressed-team,
   * target-member-anchored reader (async-capable, same contract as
   * {@link permissionEnvelope}).
   */
  readonly permissionStaticLayers?: GovernancePermissionLaneDeps['staticLayers']
  /**
   * A4-PR2 lane C (plan:260) — the v3 AUTHORITY-CEILING context reader, forwarded
   * VERBATIM like the other two fact readers. The production host entry injects
   * `createAuthorityCeilingReader` from `permission-plane.ts` (the v3 switch lives
   * THERE, ADR A5-12); test/legacy assemblers may omit it, which keeps the lane at
   * its Alpha.3 behaviour. Omission is a WIRING fact, never the v3 signal.
   */
  readonly permissionAuthorityCeiling?: GovernancePermissionLaneDeps['authorityCeiling']
  /**
   * A4-PR6 §6.A — the ONE governance-warning service (assembled by host.ts
   * where the bound-Blueprint reader + canonicalizer live, Ruling PR6-H).
   * Forwarded VERBATIM to the s6 surface: the Team-start gate at the two
   * `team.create` sites + `team.ensureRootLive`, the runtime boundary
   * observation, and (6.B) the v8 warning surface. root.ts adds ZERO
   * governance logic; omission (test/legacy assemblers) leaves the gate in
   * its disclosed ungated state.
   */
  readonly governanceWarning?: GovernanceWarningService
  /**
   * pre-alpha3 PR4 ROUND 5 (FIX-2a) — the server-side canonicalizer for the
   * Leader's permission grant/revoke TOOL (the SAME fs-provider seam the
   * authority facts use). The tool NEVER trusts a client-supplied canonical
   * key: file rule PATHS arrive and are canonicalized HERE, at the TARGET
   * member's effective workspace (the durable member row's workspace, else
   * the durable TeamSession default — the FIX-3 durable fallback). Absent =
   * the grant tool refuses file rules typed (zero write); fingerprint rules
   * are identities and pass through regardless. (Round 5 also REMOVED the
   * round-4 permissionLeaderAuthorityFacts ceiling reader — ADR §6 carries
   * no second policy gate.)
   */
  readonly permissionCanonicalize?: (path: string, cwd: string) => Promise<string>

}

/**
 * Assemble the complete production root (A01–A29 + the four S6 seams).
 *
 * Construction is side-effect free beyond the factory wiring (no agents,
 * no durable writes): the boot phase effects run in {@link
 * TeamProductionRoot.boot} and the close in {@link
 * TeamProductionRoot.close}.
 *
 * @param params - the injected root inputs.
 * @returns the complete {@link TeamProductionRoot} surface.
 */
/**
 * Which durable ASK rows a boot's scheme-A settlement owns.
 *
 * A consumed allow on a TOOL-EXECUTION ask lane is an authorisation whose
 * outcome this boot may have to settle when the process died before the result
 * became durable. Everything else (a Goal hand-off, a member requirement) is not
 * an execution and is left alone — she settled nothing she cannot attribute.
 *
 * The lanes are exactly three:
 *   - `pa:`-correlated rows (the PA plane's own invocation namespace);
 *   - `team-tool-execute` (the plane's Team-tool leg);
 *   - `parameter-permission` (the pre-execute adapter's ask).
 *
 * The third lane is named because its CORRELATION is the exec callId rather than
 * a `pa:` spelling, so a lane test written only against the correlation silently
 * excluded it: a consumed allow whose in-memory settlement was lost then vanished
 * with NO result and NO abandon. The joint acceptance measured exactly that on a
 * real Host after a cold boot (`ppFacts=0`, `ppConsumed=1 -> 1`).
 */
export function isExecutionAskLane(row: {
  readonly correlation?: string
  readonly actionName?: string
}): boolean {
  const correlation = String(row.correlation ?? '')
  return (
    correlation.startsWith('pa:') ||
    row.actionName === 'team-tool-execute' ||
    row.actionName === 'parameter-permission'
  )
}

/**
 * The exec call id a boot settlement should record its `unknown` against.
 *
 * `reviewPayload.callId` is the PA plane's carrier. The parameter-permission lane
 * has no such field — its durable CORRELATION IS the call id the adapter mints,
 * which is the same fallback `control.recordExecutionResult`'s matcher reads.
 * A `pa:` correlation is a namespace, never a call id, so it is not used.
 */
export function settlementCallIdOf(row: {
  readonly correlation?: string
  readonly actionName?: string
  readonly reviewPayload?: unknown
}): string | undefined {
  const review = row.reviewPayload
  const payloadCallId =
    review !== null && typeof review === 'object' && !Array.isArray(review)
      ? (review as Record<string, unknown>)['callId']
      : undefined
  if (typeof payloadCallId === 'string' && payloadCallId.length > 0) return payloadCallId
  const correlation = String(row.correlation ?? '')
  if (correlation.length === 0 || correlation.startsWith('pa:')) return undefined
  return correlation
}

export function createTeamProductionRoot(params: TeamProductionRootParams): TeamProductionRoot {
  const {
    config,
    domain,
    storageSeam,
    live,
    now,
    teamToolsRef,
    controlServiceRef,
    legacyInspect,
    getSessionQuery,
    workspaceAttach,
    blueprintCatalog,
    blueprintAuthority,
    resolveBoundBlueprint,
    requirementFacts,
    permissionOverlay,
    fsContainsKeys,
    permissionPlaneRef,
    permissionAuthorityFactsForRef,
    permissionAuthorityCeiling,
    permissionEnvelope,
    permissionStaticLayers,
    permissionCanonicalize,
    denyDegradationRef,
  } = params
  const repos: TeamDomainRepositories = domain.repositories
  const rootSid: string = config.rootSessionId

  // --- C stage (round 55): the host-surface refusal point -----------------------------------------
  // A row that configured `centreStatePath` asked the centre to be the ONE admission authority. Two
  // host surfaces cannot be judged by it (no member binding, no I/O locator): the S6 remote command
  // plane and Alpha.6 review routing. For such a row they are EXPLICITLY UNAVAILABLE — refused here,
  // before either surface runs, with the product's own fact + settlement shapes. A row that never
  // configured the centre keeps the pre-round behaviour exactly (no point is built, no file is
  // touched), which is the same boundary `MEMBER_CENTRE_UNWIRED` draws for members.
  const centreStatePath: string | undefined =
    typeof config.centreStatePath === 'string' && config.centreStatePath !== '' ? config.centreStatePath : undefined
  const hostSurfaceRefusalPoint = (capability: 'remote' | 'alpha6'): ReturnType<typeof createCentreHostSurfacePoint> =>
    createCentreHostSurfacePoint({
      capability,
      centreStatePath,
      rootSessionId: rootSid,
      onFault: (error: unknown, context: object) => {
        console.warn(
          `[dsh-agent-team] host-surface refusal could not be recorded (${capability}, ${JSON.stringify(context)}): ${String((error as { message?: string })?.message ?? error)}`,
        )
      },
    })

  // --- A02 handle / write ports ------------------------------------------------------
  const readHandle = createTeamDomainReadHandle(repos)
  const rootWritePort = createTeamDomainWritePort(repos)
  const memberWritePort = createMemberDomainWritePort(repos)

  // --- A03 blueprint + catalog ---------------------------------------------------------
  // BP5 (issue #2 blueprint-loading, plan §9): the bootstrap anchor stays
  // the strong-parsed row source (the host/compatibility wiring keeps
  // using it); the CATALOG is the injected live one when provided, else
  // the legacy static single-blueprint catalog (the factory-world
  // fallback — every consumer below derives from this single variable).
  //
  // A4-PR7 Task 7.2 (ADR A1-20(c)) — THE ANCHOR IS CLASSIFIED AT CONSTRUCTION
  // AND PARSED ON DEMAND. The classification is cheap and total (`inspectBlueprintSource`
  // never throws for content); the strong parse still happens for every document
  // this build can run, so the ordinary world is byte-identical — including the
  // throw for a document that is not a Blueprint at all. What changes is the ONE
  // case the ADR forbids: a host anchored on a version it no longer runs used to
  // die HERE, at root construction, which is a whole-host failure reached through
  // one Team's stale document. "An operator who cannot boot cannot migrate
  // anything", so the refusal moves to where it belongs — the starts that need
  // the anchor — and every start gets a typed name on the way (`requireAnchor`).
  const anchorState = classifyBlueprintAnchor(config.blueprintSource)
  const requireAnchor = (): TeamBlueprint => {
    if (anchorState.status === 'refused') {
      throw new TeamPluginError(anchorState.code, anchorState.headline, {
        rootSessionId: rootSid,
        reason: 'bootstrap-anchor-refused',
        migrationState: anchorState.migrationState,
        // Only the migration arm HAS an identity and a version — the `unreadable`
        // arm has neither, because the inspector hands out no identity for a
        // version it cannot name (A1-21). The narrow is the fact, not a
        // belt-and-braces `!== undefined` on a field the type already excludes.
        ...(anchorState.migrationState === 'migration-required'
          ? { ...anchorState.identity, schemaVersion: anchorState.schemaVersion }
          : {}),
      })
    }
    return anchorState.blueprint
  }
  // The degraded anchor's VALUE (A4-PR7 Task 7.2). Some consumers below take the
  // anchor BY REFERENCE at construction — the S6 surfaces and the returned root —
  // and cannot be deferred without changing a signature outside Task 7.2. They
  // get THIS: not a stand-in document with empty templates and no requirements
  // (that would be the second version of the same lie — an unreadable document
  // rendered as an empty one, and it would report "nothing pending" on the wire
  // for a document we cannot read), but a value that ANSWERS EVERY READ WITH THE
  // TYPED REFUSAL. Construction succeeds because nobody has to look; the first
  // operation that actually needs the document gets `BLUEPRINT_MIGRATION_REQUIRED`
  // (or `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`) naming the anchor and the action.
  const anchorRefusal = (): never => {
    if (anchorState.status === 'runnable') {
      // Unreachable: this value is handed out ONLY when the anchor is refused
      // (see `blueprint` below). Named rather than silently typed away, because
      // a future edit that hands it out on a runnable anchor must not turn a
      // readable document into a throwing one.
      throw new Error(
        `internal invariant broken: the refusing anchor value was handed out for a runnable ` +
          `bootstrap anchor on root ${String(rootSid)}`,
      )
    }
    throw new TeamPluginError(anchorState.code, anchorState.headline, {
      rootSessionId: rootSid,
      reason: 'bootstrap-anchor-read-refused',
      migrationState: anchorState.migrationState,
    })
  }
  const refusingAnchor = new Proxy({} as TeamBlueprint, {
    get: anchorRefusal,
    has: anchorRefusal,
    ownKeys: anchorRefusal,
    getOwnPropertyDescriptor: anchorRefusal,
  })
  /**
   * A4-PR7 Task 7.2 — `blueprint` is THIS root's anchor, and the anchor is the
   * bound document only for the entrances that MINT a team (the create phase and
   * the handoff target); a RESUMED team is gated on its own row's bound
   * document, never on the anchor (`boundBlueprintFor`). The two must not be
   * conflated: a host whose anchor is retired can legitimately resume a Team
   * whose bound revision is v3, and a host whose anchor is v3 must refuse a Team
   * whose row still points at v1.
   */
  const blueprint: TeamBlueprint =
    anchorState.status === 'runnable' ? anchorState.blueprint : refusingAnchor
  // An EMPTY static catalog when the anchor is refused (the factory-world
  // fallback only — the production host injects the live catalog, which lists the
  // anchor as `migration-required` through the authority): there is no runnable
  // document to catalog, and inventing an entry for it would put a Blueprint the
  // product refuses to run on the same footing as one it runs.
  const catalog: BlueprintCatalog =
    blueprintCatalog ??
    createBlueprintCatalog(anchorState.status === 'runnable' ? [anchorState.blueprint] : [])

  // A4-PR7 Ruling 1 — WHERE THE CATALOG'S MIGRATION STATE COMES FROM, and there is
  // exactly one answer. `listIdentities()` classifies every identity it is about to
  // list (from the domain's version sets, and from the inspector's status for a
  // saved source), so the remote payload carries THE SAME VALUE `resolve()` acts on:
  // "the listing says migration-required" and "the resolve says unsupported" for one
  // identity stop being two derivations that can drift, and become one read seen
  // twice. There is no second classification anywhere below this line, which is the
  // entire point of deleting the boolean.
  //
  // A factory world has no authority — but the static catalog it falls back to can
  // hold nothing except the anchor THIS construction just classified, so the
  // fallback is derived from that classification. It is not defaulted to `current`:
  // a default is the lie this ruling deletes, in a new costume. A catalog this root
  // did not build, over no authority, yields no states, and the payload then reports
  // those revisions `unreadable` rather than guessing.
  // R173 (issue #838) — THE LISTING MUST NOT ADVERTISE A DOCUMENT IT CANNOT
  // USE. The authority scan is deliberately identity-level (plan §7.4), so an
  // identity can inspect `ok` and still be refused by the strong parser; before
  // this probe the projection carried the inspector's `ok` onto the wire as
  // `migrationState: 'current'` and the operator only found out after clicking
  // in (R169 tag worlds: r169-bad-capability / -extra-field / -value-resource).
  //
  // The probe is scoped to identities that already claim `current`: an
  // `unreadable` or `migration-required` identity ALREADY fails loudly and
  // needs no second diagnosis, and firing a strong parse at it would just
  // restate the version refusal the wire already carries. This is the ONE
  // place that opts into a diagnostic strong parse — the authority's scan
  // semantics are untouched, and the reason is the parser's own annotated
  // message (it names the source file), never a generic banner.
  //
  // ONLY a document-level parse refusal (`TeamContractError`, the strong
  // parser's own name) counts here. A resolve can also throw for reasons that
  // are NOT "this document cannot be read" — a frozen row whose stored hash
  // does not match its text is a storage-integrity break, and a saved file that
  // vanished between the scan and this probe is a filesystem race; relabeling
  // either as `unreadable` would put a second, wrong diagnosis on the list and
  // would also fire on integrity fixtures that are valid documents. Those
  // refusals keep their own typed names and fail loudly at `resolve`, exactly as
  // before R173.
  const catalogBrokenReason = (identity: BlueprintIdentity): string | undefined => {
    if (blueprintAuthority === undefined) return undefined
    if (identity.migrationState !== 'current') return undefined
    try {
      blueprintAuthority.resolve(identity.blueprintId, identity.revision)
      return undefined
    } catch (error) {
      // R173's R168 marker: a `current` identity whose document does not
      // strong-parse is BROKEN. Issue #839 moved that diagnostic off the
      // domain's `TeamContractError` onto the plugin's
      // `TEAM_BLUEPRINT_SOURCE_INVALID`; the listing must still surface it, so
      // both carriers are recognised. I/O and registry-integrity failures are
      // NOT "broken documents" (the bytes are gone / the row is suspect, not
      // the content) — they keep their own typed surfaces and stay out of
      // this marker. A `NOT_FOUND` cannot occur here: the identity came from
      // the same live listing this call resolves against.
      if (isTeamContractError(error)) return error.message
      if (
        isTeamPluginError(error) &&
        error.code === TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_SOURCE_INVALID
      ) {
        return error.message
      }
      return undefined
    }
  }

  const catalogMigrationStates = (): readonly S6CatalogMigrationState[] => {
    if (blueprintAuthority !== undefined) {
      return blueprintAuthority.listIdentities().map((identity) => {
        const broken = catalogBrokenReason(identity)
        return {
          blueprintId: identity.blueprintId,
          revision: identity.revision,
          // Carried through unchanged, including its ABSENCE: the authority read
          // the number out of the document (or could not), and re-deriving it here
          // — let alone defaulting it — would put a second version authority on the
          // path to the wire, which is the mistake F1 is (finding
          // `a4-pr76-acceptance-world/LEGS.md` F1).
          ...(identity.schemaVersion === undefined ? {} : { schemaVersion: identity.schemaVersion }),
          // A broken identity is `unreadable` — the closed enum's honest arm for
          // "this build cannot read this document" — and never `current`. The
          // `broken` string beside it is the R168 marker the list page renders.
          migrationState:
            broken === undefined ? identity.migrationState : ('unreadable' as const),
          ...(broken === undefined ? {} : { broken }),
        }
      })
    }
    if (blueprintCatalog === undefined && anchorState.status === 'runnable') {
      const anchorBlueprint = anchorState.blueprint
      return [
        {
          blueprintId: anchorBlueprint.blueprintId,
          revision: anchorBlueprint.revision,
          schemaVersion: anchorBlueprint.schemaVersion,
          migrationState: blueprintVersionStateOf(anchorBlueprint.schemaVersion),
        },
      ]
    }
    return []
  }

  // The GENERIC per-root bound Blueprint resolver (model-preference routing
  // fix, guide §4.7.1): ONE per-root cache shared by EVERY consumer that
  // needs the owning root's bound snapshot (the persona source, the
  // policyReader's blueprint envelope, the policyReader's template policy
  // — and the live glue's own resolver). Production path (a resolver is
  // injected): the resolver is the authority under the exact three-case
  // contract of bound-blueprint.ts — a row WITH a bound ref NEVER
  // consults the row anchor (it fails closed typed on an unavailable /
  // inconsistent snapshot, and the binder wraps that as
  // BINDER_OVERLAY_FAILED); a no-ref pre-repair legacy row resolves to
  // the row anchor BY DEFINITION (the documented legacy binding — legacy
  // rows predate per-team binding, so the anchor IS their bound
  // blueprint; that is not a fallback to a different blueprint).
  // Factory/test world (no resolver): the bootstrap `blueprint` stands in
  // for every root (the single-blueprint factory contract).
  const boundBlueprintByRoot = new Map<string, TeamBlueprint>()
  const boundBlueprintFor = (teamSessionId: string): TeamBlueprint => {
    if (resolveBoundBlueprint === undefined) {
      return blueprint // factory-world fallback only
    }
    const key = String(teamSessionId)
    const cached = boundBlueprintByRoot.get(key)
    if (cached !== undefined) return cached
    const resolved = resolveBoundBlueprint(key)
    boundBlueprintByRoot.set(key, resolved)
    return resolved
  }

  // --- ISSUE #825 (round 136): the authored Officer is provisioned AT CREATE -----------
  // A v5 Blueprint that opts into review routing (`reviewRouting.enabled: true`)
  // declares a dedicated Officer, and the durable control plane is only as good as
  // the reviewer it names. Before this round the Team was created with the Leader
  // row ONLY; Alpha.6 knew no Officer, the composition facts resolved
  // `officer-not-admitted`, and the FIRST ordinary ask was routed to a HOLD whose
  // notification refused to wake anyone and whose failure the control service
  // swallowed fire-and-forget (issue #825: "the first ordinary ask dies
  // silently"). The fix is ordering, not authority: the Officer is admitted by
  // the SAME ActivationProvider every other member creation uses, as part of the
  // create/start path, and a runtime that cannot admit the declared Officer
  // refuses the creation LOUDLY instead of creating a Team that can never route.
  //
  // The plan/preflight is PURE (no durable write): it is evaluated BEFORE the
  // fresh bind, so the structural refusals (quota, template identity) leave ZERO
  // durable effect. The admission itself needs the durable Team row (the
  // provider's resolveTeamSession) and therefore runs AFTER the bind, through
  // the TeamRuntime facade — no second creation path is introduced.
  // Late-bound: `createTeamRuntime` is assembled LATER in this construction (the
  // control service / notifier closures need the facade), while the fresh-bind
  // wrapper above is already defined at that point. The ref is filled before the
  // first request can call it (construction is synchronous).
  const runtimeRef: { current?: ReturnType<typeof createTeamRuntime> } = {}

  type ReviewOfficerPlan = {
    readonly officerTemplateId: string
    readonly label: string
    readonly blueprint: TeamBlueprint
  }

  const reviewOfficerRefusal = (
    reason: string,
    extra?: Readonly<Record<string, unknown>>,
  ): TeamPluginError =>
    new TeamPluginError(
      TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE,
      `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE: review routing: Blueprint '${String(extra?.['blueprintId'] ?? blueprint.blueprintId)}'@'${String(extra?.['revision'] ?? blueprint.revision)}' declares a dedicated Officer but this runtime cannot admit one (${reason}) — refusing to create a Team that would silently drop its first ordinary ask`,
      { reason, ...(extra ?? {}) },
    )

  /**
   * Resolve the bound Blueprint of a FRESH bind input from the catalog (the
   * fresh TeamSession row does not exist yet, so `boundBlueprintFor` cannot be
   * used). The pinned anchor is the same document for the boot/handoff
   * entrances; a catalog that cannot resolve the exact snapshot is the
   * catalogue's own typed failure and is surfaced unchanged.
   */
  const resolveFreshBlueprint = (ref: BlueprintSnapshotRef): TeamBlueprint => {
    const blueprintId = String(ref.blueprintId)
    const revision = String(ref.revision)
    const contentHash = String(ref.contentHash)
    try {
      const resolved = catalog.resolve(blueprintId, revision)
      if (String(resolved.contentHash) !== contentHash) {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_BLUEPRINT_SNAPSHOT_MISMATCH,
          `the fresh bind names snapshot ${blueprintId}@${revision} (${contentHash}) but the catalog resolves different content (${String(resolved.contentHash)})`,
          { reason: 'blueprint-snapshot-mismatch' },
        )
      }
      return resolved
    } catch (error) {
      if (
        String(blueprint.blueprintId) === blueprintId &&
        String(blueprint.revision) === revision &&
        String(blueprint.contentHash) === contentHash
      ) {
        return blueprint
      }
      throw error
    }
  }

  /**
   * The PURE review-routing preflight. `null` means the Blueprint does not opt
   * into review routing (Alpha.5 semantics, byte-identical). Every refusal
   * happens before any durable write.
   */
  const reviewOfficerPlanOf = (bound: TeamBlueprint): ReviewOfficerPlan | null => {
    if (bound.schemaVersion !== 5 && bound.schemaVersion !== 6) return null
    // `TeamBlueprint` is the normalized cross-version face and does not carry
    // the v5-only `reviewRouting` family; the v5 document is restamped v4 with
    // that block stripped, so read it through a structural v5 view.
    const routing = (bound as TeamBlueprint & { readonly reviewRouting?: ReviewRouting }).reviewRouting
    if (routing === undefined || routing.enabled !== true) return null
    const officerTemplateId = routing.officerTemplateId
    if (officerTemplateId.length === 0) {
      throw reviewOfficerRefusal('officer-template-missing', { blueprintId: bound.blueprintId, revision: bound.revision })
    }
    if (officerTemplateId === bound.leader.templateId) {
      throw reviewOfficerRefusal('officer-template-is-leader', { officerTemplateId })
    }
    const template = bound.members.find((member) => member.templateId === officerTemplateId)
    if (template === undefined) {
      throw reviewOfficerRefusal('officer-template-unknown', { officerTemplateId })
    }
    // Quota preflight: a fresh create mints EXACTLY the Leader row before the
    // Officer admission, so the Officer needs one free slot on every quota
    // dimension the provider will charge (see activation/checks.ts checkQuota:
    // the team quota counts the Leader, the member quota counts each created
    // member).
    const teamQuota = bound.quotas?.team
    if (teamQuota?.maxInstances !== undefined && teamQuota.maxInstances < 2) {
      throw reviewOfficerRefusal('officer-quota-team-max-instances', {
        officerTemplateId, limit: teamQuota.maxInstances, required: 2,
      })
    }
    if (teamQuota?.maxConcurrent !== undefined && teamQuota.maxConcurrent < 2) {
      throw reviewOfficerRefusal('officer-quota-team-max-concurrent', {
        officerTemplateId, limit: teamQuota.maxConcurrent, required: 2,
      })
    }
    const memberQuota = bound.quotas?.members
    if (memberQuota?.maxInstances !== undefined && memberQuota.maxInstances < 1) {
      throw reviewOfficerRefusal('officer-quota-member-max-instances', {
        officerTemplateId, limit: memberQuota.maxInstances, required: 1,
      })
    }
    if (memberQuota?.maxConcurrent !== undefined && memberQuota.maxConcurrent < 1) {
      throw reviewOfficerRefusal('officer-quota-member-max-concurrent', {
        officerTemplateId, limit: memberQuota.maxConcurrent, required: 1,
      })
    }
    return {
      officerTemplateId,
      label: (template.displayName?.length ?? 0) > 0 ? String(template.displayName) : officerTemplateId,
      blueprint: bound,
    }
  }

  /**
   * The provisioning seam: admit the declared Officer through the ONE public
   * member-creation entrance (TeamRuntime.create-member over the
   * ActivationProvider). Idempotent — an existing live Officer row is the
   * answer, and the deterministic requestToken makes a retry converge on the
   * same activation operation. NEVER decides anything: it creates the reviewer
   * the Blueprint already declared.
   */
  const ensureReviewOfficer = async (
    rootSessionId: string,
    options: { readonly strict: boolean; readonly plan?: ReviewOfficerPlan } = { strict: true },
  ): Promise<void> => {
    let plan = options.plan
    if (plan === undefined) {
      const bound = boundBlueprintFor(rootSessionId)
      const candidate = reviewOfficerPlanOf(bound)
      if (candidate === null) return
      plan = candidate
    }
    const existing = repos.memberInstances
      .list(rootSessionId)
      .find(
        (member) =>
          String(member.templateId) === plan.officerTemplateId &&
          member.lifecycle !== 'ARCHIVED' &&
          member.lifecycle !== 'DISPOSED',
      )
    if (existing !== undefined) return
    const runtime = runtimeRef.current
    if (runtime === undefined) {
      const absent = reviewOfficerRefusal('activation-provider-absent', {
        officerTemplateId: plan.officerTemplateId,
      })
      if (options.strict) throw absent
      console.error(`[dsh-agent-team] ${absent.code}: ${absent.message}`)
      return
    }
    try {
      const outcome = await runtime.performAction({
        rootSessionId: parseRootSessionId(rootSessionId),
        action: 'create-member',
        caller: { kind: 'instance', instanceId: LEADER_INSTANCE_ID },
        delegationTemplateId: plan.officerTemplateId,
        requestToken: `issue-825-officer:${rootSessionId}`,
        payload: { label: plan.label },
      })
      if (outcome.status !== 'executed') {
        throw new Error(`create-member returned '${String((outcome as { status?: unknown }).status)}'`)
      }
    } catch (error) {
      const cause = error as { code?: unknown; message?: unknown } | null
      const detail = error instanceof Error ? error.message : String(error)
      const notAdmitted = new TeamPluginError(
        TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED,
        `review routing: the declared Officer '${plan.officerTemplateId}' could not be admitted for root '${rootSessionId}' (${typeof cause?.code === 'string' ? cause.code : 'activation-failed'}): ${detail}`,
        {
          reason: typeof cause?.code === 'string' ? cause.code : 'activation-failed',
          officerTemplateId: plan.officerTemplateId,
          ...(cause !== null && typeof cause?.message === 'string' ? { detail: cause.message } : {}),
        },
      )
      // ISSUE #838: the wire used to see only the re-wrapped plugin code (which
      // was outside the remote vocabulary before #839), so the operator got
      // "internal error in remote handler" with no way to learn the cause
      // without reading durable rows. Log the UNDERLYING code and detail to
      // stderr unconditionally: the host log is the one place the real reason
      // survives every transport.
      console.error(
        `[dsh-agent-team] officer admission failed for root '${rootSessionId}' ` +
        `(template '${plan.officerTemplateId}'): ${typeof cause?.code === 'string' ? cause.code : 'activation-failed'} — ${detail}`,
      )
      // A create/start path is the LOUD path: a Team that cannot admit its
      // authored reviewer must not be reported as created. A cold start of an
      // EXISTING Team is not a creation (the pre-#825 teams stay startable);
      // there the miss is recorded, never silent, and the hold fact (below)
      // names the reason if an ask arrives.
      if (options.strict) throw notAdmitted
      console.error(`[dsh-agent-team] ${notAdmitted.code}: ${notAdmitted.message}`)
    }
  }

  /**
   * A4-PR7 Task 7.2 (ADR A1-20(c) + A1-21) — the VERSION gate in front of every
   * entrance that can bring a Team's agents to life.
   *
   * THE RESOLUTION IS THE CHECK. A start needs the bound document, so the gate
   * asks the ONE question the bound document can answer — "will this build run
   * me?" — and inherits the refusal from the same resolver every other consumer
   * uses: `resolveSnapshot` for a bound ref (the Blueprint authority, Task 7.1),
   * the classified anchor for a pre-repair no-ref legacy row
   * (`bound-blueprint.ts` case 2). A second copy of the version logic here would
   * be a second answer to that question, and the two would drift.
   *
   * WHICH DOCUMENT is the whole law, and it is not the same document on both
   * paths: a MINT entrance binds the anchor's identity, so the anchor is its
   * bound document; a RESUMED Team is bound to whatever its ROW says, and the
   * anchor is irrelevant — a host whose anchor is retired still resumes a Team
   * whose bound revision this build runs, and a host with a v3 anchor still
   * refuses the Team whose row still points at v1. That is why this takes a
   * session id and why the resume path could not simply read `boundSnapshot`.
   *
   * NOT ACKNOWLEDGEABLE, in either direction of the confusion: governance
   * acknowledgement (`startGovernanceGate`, and the wire's
   * `TEAM_START_GOVERNANCE_*` family) gates the v3 envelope-consistency leg —
   * the leg that exists ONLY once a document this build runs is in play. A
   * document this build will not run has no envelope to reconcile, so there is
   * nothing to acknowledge and no warning record to sign. The two refusals stay
   * two names, two planes, and two operator actions.
   *
   * Nothing is written here: `boundBlueprintFor` caches only on success, so a
   * refusal leaves no durable trace and every re-entry re-runs the same check.
   */
  const requireBoundBlueprintStartable = (entrance: string, teamSessionId: string): void => {
    if (resolveBoundBlueprint === undefined) {
      // Factory/test world: the anchor stands in for the bound document (the
      // single-blueprint factory contract), so the anchor's own refusal IS the
      // start refusal. Read it explicitly — handing `blueprint` along unread
      // would let a refused anchor start a Team in a factory world.
      requireAnchor()
      return
    }
    boundBlueprintFor(teamSessionId)
  }

  /** The gated Root-Agent start (see `seams.startRootAgent`). */
  const gatedCreateRootAgent: TeamAgentBindings['createRootAgent'] =
    live.createRootAgent === undefined
      ? undefined
      : (rootSessionId: string): Promise<void> => {
          requireBoundBlueprintStartable('team.create', rootSessionId)
          const start = live.createRootAgent
          if (start === undefined) {
            throw new TeamPluginError(
              TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CREATE_FAILED,
              `the live glue's createRootAgent disappeared between the gated wrapper and the call for root "${String(rootSessionId)}"`,
            )
          }
          // ISSUE #825 (round 136): every wire `team.create` fresh/cold start
          // reaches THIS port; the authored Officer is admitted here (the
          // durable bind already landed, so the activation can resolve the
          // TeamSession row). The preflight in `bindFresh` already refused the
          // structurally-unadmittable Blueprints with zero durable effect.
          return start(rootSessionId).then(() => ensureReviewOfficer(rootSessionId, { strict: true }))
        }

  // --- A03b the bound blueprint snapshot ref (T12-B1/B6) --------------------------------
  // Every fresh-root binding of THIS row binds the same immutable identity:
  // the real create boot (T12-B1) and the handoff target creation (T12-B6)
  // both go through this single ref — no per-path re-derivation.
  // A4-PR7 Task 7.2 — a FUNCTION, not a value. Deriving the ref is three
  // parses of the anchor's identity, and this row sits in the construction path
  // of every root: as a value it re-introduced the very construction-time
  // failure Task 7.2 removes. Every call site below is a start (or the fixture
  // registry seed), which is where a version refusal belongs.
  const boundSnapshot = (): BlueprintSnapshotRef =>
    createBlueprintSnapshotRef({
      blueprintId: parseBlueprintId(String(requireAnchor().blueprintId)),
      revision: parseBlueprintRevision(String(requireAnchor().revision)),
      contentHash: parseBlueprintContentHash(String(requireAnchor().contentHash)),
    })

  // --- A07 leader identity -------------------------------------------------------------
  const leaderIdentity: MemberIdentity = leaderMemberIdentityOf(rootSid as TeamSessionId)

  // --- the fresh-read fact thunks (the config carries the boot-world facts) -----------
  // pre-alpha3 W3-A (review fix F1, guide §2.3) — the LIVE environment feed
  // switch (the #42 consumer switch of B's W2-A provider): with the
  // requirement-facts authority present (the production host entry world)
  // the Team scope's facts resolve FRESH from the live provider on every
  // read (the provider's 3-state → 2-state projection IS the engine feed:
  // reachable→true, unreachable→false, unknown+seed→the bootstrap seed,
  // unknown+no-seed→omitted — the engine's documented "absence = unprobed"
  // fail-closed sentinel). The row `config.environmentFacts` stays the
  // BOOTSTRAP SEED (the host wired it to the provider's `seedFacts` port) —
  // NEVER the runtime truth (guide §2.5: static available:true + live
  // unreachable → the required BLOCK). Without the authority (factory
  // worlds) the legacy static row feed stands, byte-for-byte.
  const environmentFacts: () => Promise<readonly EnvironmentFact[]> =
    requirementFacts === undefined
      ? async () =>
          config.environmentFacts.map((fact) => ({
            domain: fact.domain as EnvironmentFact['domain'],
            subject: fact.subject,
            available: fact.available,
            generation: fact.generation,
          }))
      : async () =>
          (
            await requirementFacts.provider.resolveFacts({
              requirements: scopeRequirementInputsOf(blueprint).team,
              scope: { kind: 'team' },
            })
          ).environmentFacts

  // pre-alpha3 W3-A (review fix F1, guide §2.3) — the per-TEMPLATE scope
  // facts feed (the template boundary: supply + fresh readiness +
  // materialization — a COLD member is `not-applicable`, never a blocker; a
  // resident member's failed MCP mount blocks that template's work).
  // Per-scope feeds only: the team scope's and a template scope's
  // (domain, subject) pairs may collide, and the engine keys its probes by
  // (domain, subject) — unioning the feeds would conflate the scopes.
  // Absent without the authority (factory worlds): the gate evaluates every
  // scope against the single team-scope array (the legacy behavior).
  const templateEnvironmentFacts:
    | ((templateId: string) => Promise<readonly EnvironmentFact[]>)
    | undefined =
    requirementFacts === undefined
      ? undefined
      : (templateId: string): Promise<readonly EnvironmentFact[]> => {
          const templateInputs = scopeRequirementInputsOf(blueprint).templates
          const requirements = templateInputs[templateId] ?? []
          return requirementFacts.provider
            .resolveFacts({
              requirements,
              // Blocker-1: the template scope carries its role identity
              // (the bound blueprint knows its leader template id — the
              // leader IS the root: the root mounts config.rootPresetId).
              scope: { kind: 'template', templateId, role: requirementFactScopeRoleOf(blueprint.leader.templateId, templateId) },
            })
            .then((resolution) => resolution.environmentFacts)
        }
  // pre-alpha3 W3-A (review fix F1, guide §2.3) + PF-1 fix (2026-09-30,
  // adjudicated product defect) — the SINGLE dynamic per-blueprint live
  // facts source. The W3-A thunks above resolve the live provider against
  // the BOOT blueprint's requirements — correct for the boot root's OWN
  // consumption (the prober / authority / activation below), but the same
  // boot-scoped feed was ALSO shared with every consumer that evaluates an
  // ARBITRARY blueprint's requirements: the remote surface's `intent.probe`
  // (the requested blueprint), the per-root compatibility prober (each
  // created root's bound blueprint), and the new-work / initial-work
  // admission gates (each request's bound blueprint). On a multi-blueprint
  // host (boot blueprint ≠ the probed/bound blueprint) the feed was
  // mis-scoped — the engine's "missing = unprobed" fail-closed then turned
  // a CONFIGURED + HEALTHY live server into a spurious FATAL, breaking the
  // frozen INV-9.4 two-worlds identity (s6-remote.ts: the probe is a
  // FAITHFUL PREDICTOR of the post-creation admission gate — the SAME
  // world). These sources resolve the provider against the passed
  // blueprint's own scope, so every such consumer evaluates its blueprint
  // against its own feed (one seam — no per-consumer patches).
  //
  // Factory worlds (no authority): the legacy static row feed stands
  // byte-identically (the static facts are not blueprint-scoped — the
  // blueprint argument is ignored, exactly as pre-W2-A); the per-template
  // feed is ABSENT (the legacy single-array gate), matching the thunks
  // above.
  const environmentFactsForBlueprint = (
    target: TeamBlueprint,
  ): Promise<readonly EnvironmentFact[]> =>
    requirementFacts === undefined
      ? Promise.resolve(
          config.environmentFacts.map((fact) => ({
            domain: fact.domain as EnvironmentFact['domain'],
            subject: fact.subject,
            available: fact.available,
            generation: fact.generation,
          })),
        )
      : requirementFacts.provider
          .resolveFacts({
            requirements: scopeRequirementInputsOf(target).team,
            scope: { kind: 'team' },
          })
          .then((resolution) => resolution.environmentFacts)

  const templateEnvironmentFactsForBlueprint:
    | ((
        target: TeamBlueprint,
        templateId: string,
        context?: TemplateFeedContext,
      ) => Promise<readonly EnvironmentFact[]>)
    | undefined =
    requirementFacts === undefined
      ? undefined
      : (
          target: TeamBlueprint,
          templateId: string,
          context?: TemplateFeedContext,
        ): Promise<readonly EnvironmentFact[]> => {
          const requirements =
            scopeRequirementInputsOf(target).templates[templateId] ?? []
          return requirementFacts.provider
            .resolveFacts({
              requirements,
              // Blocker-1: the template scope carries its role identity
              // (the bound blueprint knows its leader template id — the
              // leader IS the root: the root mounts config.rootPresetId).
              // Finding F (scoped identity): the feed context's OWNING
              // root + target instance (the orthogonal coordinates — the
              // host port lists the owning root's instances and reads the
              // target's own boundary; absent = the legacy template-only
              // scope, byte-identical).
              scope: {
                kind: 'template',
                templateId,
                role: requirementFactScopeRoleOf(target.leader.templateId, templateId),
                ...(context?.instanceId !== undefined ? { instanceId: context.instanceId } : {}),
                ...(context?.rootSessionId !== undefined ? { rootSessionId: context.rootSessionId } : {}),
              },
            })
            .then((resolution) => resolution.environmentFacts)
        }

  // D-3 (2026-09-30, adjudicated product semantics — fail-closed PENDING)
  // — the FULL-resolution per-blueprint seams (the atomic facts + 3-state
  // observations pair of ONE `resolveFacts` call). The D-1 facts seams
  // above drop the observations; the DECISION consumers (the router /
  // admit requirement gates, the activation provider's step 6, the
  // creation preflight, the remote probe) need the 3-state truth of the
  // SAME call whose facts the verdict reads, to apply the PENDING rule
  // (a REQUIRED requirement whose live observation is `unknown` blocks
  // with the typed PENDING outcome — never a seed-filled PASS; plan §C.3
  // 禁止 false OPEN + E.3 + E.11 negative #10). Factory worlds: the
  // static row feed with EMPTY observations — no live probe ⇒ no pending
  // materialization ⇒ the PENDING rule stays off (byte-identical).
  const environmentFactsReadForBlueprint = (
    target: TeamBlueprint,
  ): Promise<RequirementFactsResolution> =>
    requirementFacts === undefined
      ? Promise.resolve({
          observations: [],
          environmentFacts: config.environmentFacts.map((fact) => ({
            domain: fact.domain as EnvironmentFact['domain'],
            subject: fact.subject,
            available: fact.available,
            generation: fact.generation,
          })),
          resolvedAt: now(),
        })
      : requirementFacts.provider.resolveFacts({
          requirements: scopeRequirementInputsOf(target).team,
          scope: { kind: 'team' },
        })

  const templateEnvironmentFactsReadForBlueprint:
    | ((
        target: TeamBlueprint,
        templateId: string,
        context?: TemplateFeedContext,
      ) => Promise<RequirementFactsResolution>)
    | undefined =
    requirementFacts === undefined
      ? undefined
      : (
          target: TeamBlueprint,
          templateId: string,
          context?: TemplateFeedContext,
        ): Promise<RequirementFactsResolution> => {
          const requirements =
            scopeRequirementInputsOf(target).templates[templateId] ?? []
          return requirementFacts.provider.resolveFacts({
            requirements,
            // Blocker-1: the template scope carries its role identity
            // (the bound blueprint knows its leader template id — the
            // leader IS the root: the root mounts config.rootPresetId).
            // Finding F (scoped identity): the feed context's OWNING
            // root + target instance (the atomic pair the decision and
            // the bookkeeping read — same seam, same coordinates;
            // absent = the legacy template-only scope, byte-identical).
            scope: {
              kind: 'template',
              templateId,
              role: requirementFactScopeRoleOf(target.leader.templateId, templateId),
              ...(context?.instanceId !== undefined ? { instanceId: context.instanceId } : {}),
              ...(context?.rootSessionId !== undefined ? { rootSessionId: context.rootSessionId } : {}),
            },
          })
        }

  const externalPolicyFacts = async (): Promise<ExternalPolicyFacts> =>
    config.externalPolicyFacts as unknown as ExternalPolicyFacts

  // --- A14 + A15 compatibility prober / authority / work gate --------------------------
  // A4-PR7 Task 7.2 — MEMOIZED, not built inline. `createCompatibilityAuthority`
  // fingerprints the bound Blueprint's requirements AT CONSTRUCTION
  // (`compatibility/authority.ts:268`), so with the anchor refused it would throw
  // here and take the host down with it — the exact failure A1-20(c) forbids. A
  // probe cannot happen before a start, every start is gated (below), and the
  // first read of either seam is where the typed refusal now surfaces.
  let proberRef: ReturnType<typeof createCompatibilityProber> | undefined
  let authorityRef: ReturnType<typeof createCompatibilityAuthority> | undefined
  const prober = (): ReturnType<typeof createCompatibilityProber> =>
    (proberRef ??= createCompatibilityProber({
      repositories: repos,
      rootSessionId: rootSid,
      blueprint: requireAnchor(),
      environmentFacts,
      now,
    }))
  const authority = (): ReturnType<typeof createCompatibilityAuthority> =>
    (authorityRef ??= createCompatibilityAuthority({
      repositories: repos,
      rootSessionId: rootSid,
      blueprint: requireAnchor(),
      environmentFacts,
      now,
    }))
  const compatibility = {
    get prober() {
      return prober()
    },
    get authority() {
      return authority()
    },
    enforceGate: enforceCompatibilityGate,
  }

  // --- ISSUE #823 (round 132): durable boot-failure / deny-degradation facts ------------------
  //
  // The pre-fix failed boot left the durable rows exactly as a successful boot would (fatal=0,
  // status OPEN) and wrote nothing that said "this row never became live". Two consequences the
  // repair closes here:
  //
  //  · a failed boot is DURABLE and TYPED (`boot failed: <code> <detail>` as a complete:true
  //    FATAL requirement on the compatibility row) — the open path can recognise it, and every
  //    reader sees the real state instead of a healthy-looking row;
  //  · a create-boot that never produced a usable identity ROLLS BACK the rows this attempt
  //    minted (nothing is left half-created; the next open resolves to `create` and retries the
  //    anchor deterministically) — for an EXISTING row the failure is recorded, never hidden.
  //
  // The marker is a synthetic requirement (`boot-runtime`) inside the frozen `outcomes`
  // lossless-JSON shape: no schema change, no new field on the storage record, and the existing
  // `blockingRequirementIdsOf` sees it as the FATAL it is.
  const BOOT_FAILURE_REQUIREMENT_ID = 'boot-runtime'
  const BOOT_FAILURE_CODE_FALLBACK = 'BOOT_FAILED'

  const annotateCompatibility = async (
    mutate: (row: import('../../../../storage/schema/compatibility.js').CompatibilityStateRecord) =>
      import('../../../../storage/schema/compatibility.js').CompatibilityStateRecord | undefined,
  ): Promise<void> => {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const row = await repos.compatibility.get(rootSid)
      if (row === undefined) return
      const next = mutate(row)
      if (next === undefined || canonicalJsonStringify(next) === canonicalJsonStringify(row)) return
      try {
        await repos.compatibility.replaceIfGeneration(next, row.generation)
        return
      } catch (error) {
        if (isLostStateRace(error) && attempt < 2) continue
        throw error
      }
    }
  }

  const recordBootFailure = async (failure: { code: string, detail: string }): Promise<void> => {
    const detail = `boot failed: ${failure.code} ${failure.detail}`
    await annotateCompatibility((row) => {
      const outcomes = row.outcomes as unknown as Record<string, unknown>
      const previous = Array.isArray(outcomes['requirements']) ? outcomes['requirements'] : []
      const requirements = previous.filter(
        (entry) => (entry as Record<string, unknown>)['requirementId'] !== BOOT_FAILURE_REQUIREMENT_ID,
      )
      const requirement = {
        requirementId: BOOT_FAILURE_REQUIREMENT_ID,
        type: 'teamStructure',
        subjects: ['boot-runtime'],
        complete: true,
        outcome: REQUIREMENT_OUTCOMES.FATAL,
        reasonCode: COMPATIBILITY_REASON_CODES.STRUCTURAL_CAPABILITY_MISSING,
        detail,
        unavailableSubjects: ['boot-runtime'],
      }
      const counts = (outcomes['counts'] as Record<string, unknown> | undefined) ?? {}
      const remainingFatal = Number(counts['fatal'] ?? 0) + 1
      return {
        ...row,
        status: COMPATIBILITY_STATUS.BLOCKED_FATAL,
        outcomes: {
          ...outcomes,
          counts: { ...counts, fatal: remainingFatal },
          requirements: [...requirements, requirement],
          bootFailure: { code: failure.code, detail: failure.detail, at: now() },
        } as unknown as RemoteSafeRecord,
        computedAt: now(),
      }
    })
  }

  const clearBootFailure = async (): Promise<void> => {
    await annotateCompatibility((row) => {
      const outcomes = row.outcomes as unknown as Record<string, unknown>
      if (outcomes['bootFailure'] === undefined) return undefined
      const previous = Array.isArray(outcomes['requirements']) ? outcomes['requirements'] : []
      const requirements = previous.filter(
        (entry) => (entry as Record<string, unknown>)['requirementId'] !== BOOT_FAILURE_REQUIREMENT_ID,
      )
      if (requirements.length === previous.length) return undefined
      const counts = { ...((outcomes['counts'] as Record<string, unknown> | undefined) ?? {}) }
      counts['fatal'] = Math.max(0, Number(counts['fatal'] ?? 0) - 1)
      const fatal = Number(counts['fatal'] ?? 0)
      const unacked = Number(counts['unackedWarning'] ?? 0)
      const status = fatal > 0
        ? COMPATIBILITY_STATUS.BLOCKED_FATAL
        : unacked > 0
          ? COMPATIBILITY_STATUS.BLOCKED_WARNING
          : row.status === COMPATIBILITY_STATUS.DEGRADED_ACKNOWLEDGED
            ? COMPATIBILITY_STATUS.DEGRADED_ACKNOWLEDGED
            : COMPATIBILITY_STATUS.OPEN
      const nextOutcomes: Record<string, unknown> = { ...outcomes, counts, requirements }
      delete nextOutcomes['bootFailure']
      return { ...row, status, outcomes: nextOutcomes as unknown as RemoteSafeRecord, computedAt: now() }
    })
  }

  const recordToolDenyDegradations = async (): Promise<void> => {
    if (!Array.isArray(denyDegradationRef) || denyDegradationRef.length === 0) return
    const recorded = denyDegradationRef.splice(0)
    // Tie the warning to the revision this boot actually bound. The open path
    // uses it (across a process restart) to recognise a known-bad bound
    // revision and reconcile a CHANGED anchor instead of reusing it forever.
    let boundRevision = ''
    try {
      boundRevision = String(boundSnapshot().revision)
    } catch {
      boundRevision = ''
    }
    const warnings = recorded.flatMap((entry) => {
      const raw = entry as Record<string, unknown>
      const dropped = Array.isArray(raw['dropped']) ? raw['dropped'] : []
      return dropped.map((drop) => {
        const item = drop as Record<string, unknown>
        return {
          code: String(item['code'] ?? 'TOOL_DENY_UNKNOWN_NAME'),
          name: String(item['name'] ?? ''),
          reason: String(item['reason'] ?? ''),
          templateId: String(item['templateId'] ?? ''),
          sessionId: String(raw['sessionId'] ?? ''),
          blueprintRevision: boundRevision,
          detail: String(item['detail'] ?? ''),
        }
      })
    })
    if (warnings.length === 0) return
    await annotateCompatibility((row) => {
      const outcomes = row.outcomes as Record<string, unknown>
      const previous = Array.isArray(outcomes['bootWarnings']) ? outcomes['bootWarnings'] : []
      const nextWarnings = [...previous]
      for (const warning of warnings) {
        if (!nextWarnings.some((existing) => canonicalJsonStringify(existing) === canonicalJsonStringify(warning))) {
          nextWarnings.push(warning)
        }
      }
      if (nextWarnings.length === previous.length) return undefined
      return {
        ...row,
        // A degraded deny does NOT block new work: the row is usable and the
        // operator is told, exactly the "non-silent compatibility WARNING"
        // contract without re-introducing the BLOCKED_WARNING work gate.
        outcomes: { ...outcomes, bootWarnings: nextWarnings } as unknown as RemoteSafeRecord,
        computedAt: now(),
      }
    })
  }

  // --- ISSUE #825 (round 136): the CONFIG fact for an unreachable hold plane -----
  // Provisioning the Officer is not the same thing as being able to ROUTE to it.
  // The Alpha.6 review plane only exists when the HOST opts in
  // (`alpha6ReviewRouting: true`); the stock trial installer deliberately does
  // not. Without this recorded fact, "the Team has an Officer and the ask was
  // held" is indistinguishable from "there is no review plane here at all" —
  // exactly the ambiguity #825 asks us to remove. It is a non-blocking
  // compatibility WARNING (the Team stays usable; the row must not be flipped
  // to BLOCKED_WARNING), naming the bound revision it was observed on.
  const REVIEW_ROUTING_INACTIVE_CODE = 'REVIEW_ROUTING_INACTIVE'
  const recordReviewRoutingInactive = async (): Promise<void> => {
    // Only a Team whose Blueprint OPTS INTO review routing has anything to
    // report here. A structural refusal is already loud at creation; this
    // function reports the CONFIG-only case and therefore swallows a plan
    // refusal (nothing to say about a team that could never exist).
    let plan: ReviewOfficerPlan | null
    let boundRevision = ''
    try {
      plan = reviewOfficerPlanOf(boundBlueprintFor(rootSid))
      boundRevision = String(boundSnapshot().revision)
    } catch {
      return
    }
    if (plan === null) return
    if (alpha6Wiring.mode === 'alpha6') return
    const warning = {
      code: REVIEW_ROUTING_INACTIVE_CODE,
      name: 'review-routing',
      reason: 'host-opt-in-absent',
      templateId: plan.officerTemplateId,
      sessionId: '',
      blueprintRevision: boundRevision,
      detail:
        `the bound Blueprint routes ordinary asks to Officer template '${plan.officerTemplateId}', but this HOST `
        + 'did not opt into Alpha.6 review routing, so no Officer wake plane exists. The Officer is provisioned; '
        + 'an ordinary ask is held and notified to the Leader through the ordinary (non-routed) path.',
    }
    await annotateCompatibility((row) => {
      const outcomes = row.outcomes as Record<string, unknown>
      const previous = Array.isArray(outcomes['bootWarnings']) ? outcomes['bootWarnings'] : []
      const nextWarnings = [...previous]
      const already = nextWarnings.some((existing) => {
        const item = existing as Record<string, unknown>
        return item['code'] === warning.code
          && item['reason'] === warning.reason
          && item['templateId'] === warning.templateId
          && item['blueprintRevision'] === warning.blueprintRevision
      })
      if (already) return undefined
      nextWarnings.push(warning)
      return {
        ...row,
        outcomes: { ...outcomes, bootWarnings: nextWarnings } as unknown as RemoteSafeRecord,
        computedAt: now(),
      }
    })
  }

  // --- ISSUE #825 (round 136): a HELD review is DURABLE and VISIBLE ---------------
  // The control service's notification call is fire-and-forget/liveness: a
  // throwing notifier is reported to the diagnostic sink and otherwise
  // swallowed. That was the silent-death half of #825 — the durable request
  // existed, routing had refused to name a reviewer, and nobody was told.
  // `recordReviewHold` writes ONE durable fact (`review-held`, categorized as a
  // `control` ledger fact) and delivers a Leader NOTICE through the SAME
  // root-input seam the leader-approval liveness hint uses. It writes NO
  // decision, consumes nothing and grants nothing: a hold stays a hold.
  const recordReviewHold = async (input: {
    readonly request: ControlRequestRecord
    readonly holdReason: ReviewHoldReason
    readonly reason: string
    readonly currentLegId?: string
  }): Promise<void> => {
    const request = input.request
    const createdAt = now()
    const sequence = await repos.ledger.allocateSequence()
    await repos.ledger.put({
      schemaVersion: TEAM_DOMAIN_SCHEMA_VERSION,
      sequence,
      rootSessionId: request.rootSessionId,
      factType: 'review-held',
      payload: {
        holdCode: input.holdReason,
        reason: input.reason,
        requestId: request.requestId,
        kind: request.kind,
        ...(request.approvalCaseId !== undefined ? { approvalCaseId: request.approvalCaseId } : {}),
        ...(request.legOrdinal !== undefined ? { legOrdinal: request.legOrdinal } : {}),
        ...(input.currentLegId !== undefined ? { currentLegId: input.currentLegId } : {}),
        ...(request.toolName !== undefined ? { toolName: request.toolName } : {}),
        ...(request.targetInstanceId !== undefined ? { targetInstanceId: request.targetInstanceId } : {}),
        createdAt,
      },
      createdAt,
    })
    if (live.deliverRootControlNotification === undefined) return
    try {
      await live.deliverRootControlNotification({
        rootSessionId: request.rootSessionId,
        requestId: request.requestId,
        reviewStatusOnly: true,
        text: renderLeaderReviewHoldNotice({
          request,
          holdReason: input.holdReason,
          reason: input.reason,
          ...(input.currentLegId !== undefined ? { currentLegId: input.currentLegId } : {}),
        }),
      })
    } catch (error) {
      // The durable fact above is the record; a liveness miss must not rewrite
      // it. The notifier still throws its typed hold refusal (the control
      // service's sink sees both).
      console.error(
        `[dsh-agent-team] review hold notice delivery failed for request '${request.requestId}': ${error instanceof Error ? error.message : String(error)}`,
      )
    }
  }

  const bootFailureOf = (error: unknown): { code: string, detail: string } => {
    const raw = error as { code?: unknown, message?: unknown } | null
    const code = typeof raw?.code === 'string' && raw.code !== '' ? raw.code : BOOT_FAILURE_CODE_FALLBACK
    const detail = error instanceof Error ? error.message : String(error)
    return { code, detail }
  }

  /**
   * ISSUE #838 (round 173) — the upstream session-persistence refusal for a
   * Session identity with no durable log (`session "<id>" not found`).
   *
   * Detected by the STABLE `name` the backend sets on the error, exactly like
   * upstream's own `hasErrorName` checks. This package must not import the
   * upstream persistence package (CORE PATCH BUDGET = 0; public seams only),
   * so the class instance is intentionally not what is matched.
   */
  const isSessionLogMissing = (error: unknown): boolean =>
    error instanceof Error && error.name === 'SessionPersistenceNotFoundError'

  // --- A11 + A12 + A13 the three overlay slots ------------------------------------------
  // pre-alpha3 W3-A (review fix F1, guide §2.3): the preset seam is the
  // TYPED substrate authority — NEVER a silent hardcode. Three sources, in
  // order:
  //
  //   1. `config.presetSubstrate` — the SCRIPTED test-world port (the T12-M2
  //      worlds script the observed persona three-state; byte-for-byte the
  //      legacy behavior).
  //   2. the production host's LIVE substrate plan (pre-alpha3 W2-A,
  //      review fix F14: `requirementFacts.resolveSubstratePlan` — the row
  //      preset ids + the production persona observer over the DSH public
  //      `agentPresets` seam; a settled plan is memoized by the host, an
  //      unresolved one re-probes — the shipped-state GUESS is gone from
  //      the production path: the production observer observes, and a
  //      failure stays `unresolved`, never a kind). The sync seam cannot
  //      express a PENDING observation, so the production bind settles the
  //      plan in the rootBinding `bindFresh` wrapper (below) BEFORE any
  //      overlay slot applies — `getSubstrate` then reads the settled
  //      entry. A plan FAILURE or a settled `unresolved` root observation
  //      still fails closed (typed throw — the bind never starts work on a
  //      guessed persona).
  //   3. the FACTORY world (no host authority, no scripted port): the
  //      legacy shipped-state observation (the deployment default's
  //      composable persona — the TYPED, NAMED `shippedStatePersonaObserver`,
  //      computed synchronously — the shipped-state adapter is a pure
  //      deployment-knowledge observation with no probe to await; byte-for-
  //      byte the pre-W3-A factory behavior). NOT the production path: the
  //      production host entry ALWAYS passes the `requirementFacts`
  //      authority (source 2).
  // ONE plan promise for this root (captured at construction): the
  // production host memoizes it once settled, and the rootBinding
  // `bindFresh` wrapper (below) awaits the SAME promise before the bind —
  // one observer round-trip per boot, shared with the glue's production
  // persona slot. Absent for factory worlds (the legacy shipped-state
  // observation needs no probe) and scripted test worlds (the port is the
  // authority there).
  const productionSubstratePlan: Promise<RuntimeSubstratePlan> | undefined =
    config.presetSubstrate === undefined && requirementFacts !== undefined
      ? requirementFacts.resolveSubstratePlan()
      : undefined
  let settledSubstratePlan: RuntimeSubstratePlan | undefined
  let substratePlanFailure: unknown
  let substratePlanFailed = false
  if (productionSubstratePlan !== undefined) {
    // Both settle handlers are attached here so a rejection is handled
    // exactly once (no unhandled rejection); the bindFresh wrapper's await
    // handles the same rejection on its own chain.
    void productionSubstratePlan.then(
      (plan) => {
        settledSubstratePlan = plan
      },
      (error: unknown) => {
        substratePlanFailure = error
        substratePlanFailed = true
      },
    )
  }
  const factorySubstratePresetId =
    config.rootPresetId ?? SHIPPED_STATE_DEPLOYMENT_DEFAULT_PRESET_ID
  const presetSeam: AgentPresetSeam = {
    getSubstrate: () => {
      if (config.presetSubstrate !== undefined) {
        return {
          presetId: config.presetSubstrate.presetId,
          personaKind: config.presetSubstrate.personaKind,
        }
      }
      if (requirementFacts !== undefined) {
        if (substratePlanFailed) {
          // The resolver's typed failure (e.g. MALFORMED_DTO — no root
          // preset authority) propagates verbatim: fail closed, never a
          // guessed persona (guide §2.3).
          throw substratePlanFailure
        }
        if (settledSubstratePlan === undefined) {
          throw new TeamPluginError(
            TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CONFIG_INVALID,
            `the runtime substrate plan has not settled — the sync preset seam cannot express a pending observation (fail closed; the production bind settles the plan in the bindFresh wrapper before any overlay slot applies)`,
          )
        }
        // The bind-time persona slot reads the ROOT entry (Architecture
        // §13.1: members inherit the root's bind substrate — the resolver
        // doc; the MEMBER observation serves the requirement authority).
        const rootEntry = settledSubstratePlan.root
        if (rootEntry.persona.kind === 'unresolved') {
          throw new TeamPluginError(
            TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CONFIG_INVALID,
            `the mounted root preset '${rootEntry.presetId}' has an UNRESOLVED persona observation (source: ${rootEntry.persona.source}) — the preset seam cannot express the failure (fail closed); ${rootEntry.persona.reason ?? 'no observation reason recorded'}`,
          )
        }
        return { presetId: rootEntry.presetId, personaKind: rootEntry.persona.kind }
      }
      // Source 3 — the factory-world legacy shipped-state observation
      // (synchronous; byte-for-byte the pre-W3-A factory behavior: the
      // old sync resolver produced the same preset id + observed kind for
      // every world without the host authority). The shipped-state adapter
      // never produces `unresolved` (its kind is the deployment-knowledge
      // `standard`); the guard below keeps the sync seam's closed
      // `PresetPersonaKind` surface honest (typed fail-closed, never a
      // guess) in case a future adapter change ever does.
      const shippedKind = shippedStatePersonaObserver(factorySubstratePresetId).kind
      if (shippedKind === 'unresolved') {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CONFIG_INVALID,
          `the factory-world shipped-state observation is UNRESOLVED — the preset seam cannot express the failure (fail closed)`,
        )
      }
      return {
        presetId: factorySubstratePresetId,
        personaKind: shippedKind,
      }
    },
  }
  // A2 (RC2 repair, plan §5.2): the persona source — the BOUND blueprint
  // snapshot is the persona authority for every bound Team. With the
  // injected resolver (the production host ALWAYS passes its existing
  // glue resolver) the persona resolves PER OWNING TEAM ROOT through the
  // live authority — the bound snapshot is resolved ONCE per root and
  // cached (immutable for the root's lifetime, invariant 10; parsing is
  // pure). A resolver failure PROPAGATES out of the slot's apply (the
  // binder wraps it as BINDER_OVERLAY_FAILED): fail closed, NEVER a
  // silent row-anchor fallback (plan §5.3 — "bound snapshot unavailable /
  // inconsistent" is a different failure than "templateId missing").
  // Without a resolver (factory worlds) the LEGACY row-anchor closure is
  // the explicit factory fixture authority — the pre-repair behavior,
  // unchanged.
  const anchorPersonaSource: TeamBlueprintPersonaSource = {
    getLeaderPersona: () => blueprint.leader.persona,
    getMemberPersona: (_rootSessionId, templateId) => {
      const template = blueprint.members.find(
        (member) => String(member.templateId) === String(templateId),
      )
      if (template === undefined) {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CONFIG_INVALID,
          `no blueprint member template with templateId "${String(templateId)}"`,
        )
      }
      return template.persona
    },
  }
  // The resolver-backed per-root cache (A2): one resolved bound snapshot
  // per owning root (the bound snapshot is immutable for the root's
  // lifetime — invariant 10 — so the cached source stays authoritative
  // for the process; one binding per boot).
  const boundPersonaSources = new Map<string, TeamBlueprintPersonaSource>()
  const boundPersonaSourceFor = (rootSessionId: string): TeamBlueprintPersonaSource => {
    const key = String(rootSessionId)
    const cached = boundPersonaSources.get(key)
    if (cached !== undefined) return cached
    // The shared per-root bound resolver (guide §4.7.1): the resolver-backed
    // source is selected ONLY when a resolver is injected, so
    // `boundBlueprintFor` here always resolves through the injected
    // authority (never the row-anchor fallback) — the fail-closed ruling is
    // unchanged (a resolver fault propagates; it is wrapped as
    // BINDER_OVERLAY_FAILED at the binder boundary).
    const bound = boundBlueprintFor(key)
    const source: TeamBlueprintPersonaSource = {
      getLeaderPersona: () => bound.leader.persona,
      getMemberPersona: (_owner, templateId) => {
        const template = bound.members.find(
          (member) => String(member.templateId) === String(templateId),
        )
        if (template === undefined) {
          throw new TeamPluginError(
            TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CONFIG_INVALID,
            `no blueprint member template with templateId "${String(templateId)}"`,
          )
        }
        return template.persona
      },
    }
    boundPersonaSources.set(key, source)
    return source
  }
  const personaSource: TeamBlueprintPersonaSource =
    resolveBoundBlueprint === undefined
      ? anchorPersonaSource
      : {
          getLeaderPersona: (rootSessionId: string) =>
            boundPersonaSourceFor(rootSessionId).getLeaderPersona(rootSessionId),
          getMemberPersona: (rootSessionId: string, templateId: string) =>
            boundPersonaSourceFor(rootSessionId).getMemberPersona(rootSessionId, templateId),
        }
  // The scoped-prompt installation surface: the S5A boot world has no DSH
  // public prompt binding (the real one lands with the T5/T6 public seam);
  // installations are recorded (observable, write-free) — never silently
  // dropped.
  const promptInstallations = new Map<string, ScopedPersonaIdentity>()
  const promptSurface: ScopedPersonaPromptSurface = {
    installScopedPersona: (sessionId, identity) => {
      promptInstallations.set(sessionId, identity)
    },
  }
  const persona = createPersonaOverlaySlot({ presetSeam, personaSource, promptSurface })

  // The model selection ratchet seeded from the row's static model (the
  // harness-injected static model; ephemeral-safe: the ratchet state
  // survives for the process, restarts re-seed from the row config).
  let currentModel: ModelSelection | undefined = {
    provider: config.staticModel.provider,
    model: config.staticModel.model,
  }
  const modelSource: ModelSelectionSource = {
    current: () => currentModel,
    select: (next: ModelSelection) => {
      currentModel = next
    },
  }
  const model = new TeamModelOverlaySlot(new TeamModelSelectionAdapter(modelSource))

  // The capability facets: the boot world carries no G2-proven facet
  // seams — every facet is honestly unavailable (the slot resolves
  // fail-closed and records the reason); the source sets come from the
  // row config (absent = empty).
  const unavailableFacetSeam: CapabilityFacetSeam = {
    available: false,
    install: () => {
      // No G2 facet seam in the boot world (honest fail-closed).
    },
  }
  const emptyFacetSources: CapabilityFacetSources = {
    available: [],
    teamResolved: [],
    externalHard: [],
  }
  const facetConfig = {} as Record<string, CapabilityFacetConfig>
  for (const facet of CAPABILITY_FACETS) {
    const sources = config.capabilityFacets?.[facet] ?? emptyFacetSources
    facetConfig[facet] = {
      seam: unavailableFacetSeam,
      sources: {
        available: sources.available,
        teamResolved: sources.teamResolved,
        externalHard: sources.externalHard,
      },
    }
  }
  const capability = createCapabilityOverlaySlot({
    config: { facets: facetConfig } as CapabilityOverlayConfig,
  })

  const slots: Record<OverlaySlotName, OverlaySlot> = { persona, model, capability }

  // --- A10 the binder (real slots, default admitting guard) -----------------------------
  // The compatibility authority is the work gate (P8-S4A single authority);
  // the binder's admission guard stays the default admitting guard.
  const binder = new TeamAgentBinder({
    surface: live.surface,
    teamDomain: readHandle,
    slots,
  })

  // --- A05 + A06 root binding (fresh + cold) ---------------------------------------------
  const rootBindingPorts = {
    teamDomain: readHandle,
    writes: rootWritePort,
    blueprintCatalog: catalog,
    surface: live.surface,
    slots,
    now,
  }
  // pre-alpha3 W3-B (review fix F6, guide §6) — the CREATION preflight
  // authority: the server-side enforcement of "Team + Leader + ALL
  // MemberTemplate requirements" BEFORE the durable Team bind. It runs on
  // the production path ONLY (the `requirementFacts` authority present;
  // factory worlds keep the legacy no-preflight behavior, byte-for-byte).
  //
  // The evaluation is the CREATION-TIME form (guide §6.2): the bound
  // snapshot ref is resolved to the full blueprint from the catalog, EVERY
  // declared scope (the Team scope + every v2 template scope — Leader
  // included; NO instance of the template is needed) is evaluated on a
  // FRESH live-facts read (the W3-A provider, per-scope feeds — the team
  // scope's and a template scope's (domain, subject) pairs may collide),
  // the durable consents + template availability are read under the
  // (pre-bind, client-minted) rootSessionId (the read is legal without a
  // TeamSession row), and the PR-E `startupPreflight` classifies.
  //
  // A non-`proceed` outcome throws the TYPED COMPATIBILITY_BLOCKED BEFORE
  // the registry freeze and before any durable write: zero durable effect
  // (no TeamSession record, no binding row, no leader mint, no fact row).
  // The human resolves through the F7 writers (the root-level
  // `requirementAuthority` services) and re-drives the creation — the
  // idempotent re-drive re-runs this preflight on fresh facts.
  const enforceCreationPreflight = (input: FreshRootBindingInput): Promise<void> => {
    if (requirementFacts === undefined) return Promise.resolve()
    const authority = requirementFacts
    return (async () => {
      // 1. Resolve the bound snapshot to the full blueprint (a create may
      //    name a DIFFERENT saved-source blueprint than the row's bound
      //    one — the preflight evaluates the snapshot the CREATE binds).
      let bound: TeamBlueprint
      try {
        bound = catalog.resolve(input.blueprint.blueprintId, input.blueprint.revision)
      } catch (error) {
        throw new TeamRuntimeError(
          TEAM_RUNTIME_ERROR_CODES.COMPATIBILITY_BLOCKED,
          `TeamRuntime: the creation preflight cannot resolve the bound blueprint '${input.blueprint.blueprintId}' revision '${input.blueprint.revision}' from the catalog — the creation fails closed (zero durable effect)`,
          {
            source: 'creation-preflight',
            reason: 'blueprint-unresolvable',
            blueprintId: input.blueprint.blueprintId,
            revision: input.blueprint.revision,
            cause: error instanceof Error ? error.message : String(error),
          },
        )
      }
      if (bound.contentHash !== input.blueprint.contentHash) {
        throw new TeamRuntimeError(
          TEAM_RUNTIME_ERROR_CODES.COMPATIBILITY_BLOCKED,
          `TeamRuntime: the creation preflight found a content-hash mismatch for blueprint '${input.blueprint.blueprintId}' revision '${input.blueprint.revision}' (the bound snapshot is immutable, invariant 10) — the creation fails closed (zero durable effect)`,
          {
            source: 'creation-preflight',
            reason: 'blueprint-hash-mismatch',
            boundContentHash: input.blueprint.contentHash,
            resolvedContentHash: bound.contentHash,
          },
        )
      }
      // 2. FRESH per-scope feeds for THIS blueprint (the row-scoped feeds
      //    are keyed on the row's bound blueprint — they cannot serve a
      //    create naming a different one).
      const preflightTeamFacts = (): Promise<readonly EnvironmentFact[]> =>
        authority.provider
          .resolveFacts({ requirements: scopeRequirementInputsOf(bound).team, scope: { kind: 'team' } })
          .then((resolution) => resolution.environmentFacts)
      const preflightTemplateFacts = (templateId: string): Promise<readonly EnvironmentFact[]> => {
        const templateInputs = scopeRequirementInputsOf(bound).templates
        return authority.provider
          .resolveFacts({
            requirements: templateInputs[templateId] ?? [],
            // Blocker-1: the template scope carries its role identity
            // (the bound blueprint knows its leader template id — the
            // leader IS the root: the root mounts config.rootPresetId).
            // Finding F residual-2 (external ruling): the CREATION's own
            // root (the future root this preflight serves) — the pre-fix
            // boot-root fallback conflated a multi-root host's creation
            // with the boot root's materialization (ADR 334-347:
            // affected scopes only). Pre-bind, the future root carries no
            // member rows: the conservative read resolves to the
            // not-applicable/seed truth of ITS OWN root, never the boot
            // root's.
            scope: {
              kind: 'template',
              templateId,
              role: requirementFactScopeRoleOf(bound.leader.templateId, templateId),
              rootSessionId: input.rootSessionId,
            },
          })
          .then((resolution) => resolution.environmentFacts)
      }
      // 3. The durable consents + availability under the (future) root
      //    session id (a pre-bind read is legal — no TeamSession row is
      //    required; the pre-bind defaults are: no consents, all available).
      const durable = readRequirementFacts(repos, input.rootSessionId)
      // 4. Classify (the PR-E pure classifier, unchanged) + the D-3
      //    (2026-09-30) PENDING overlay — the full-resolution read ports
      //    (the atomic observations + feed pair; the SAME per-create
      //    blueprint scoping as the facts thunks above): a REQUIRED
      //    capability whose live observation is UNKNOWN is the typed
      //    `pending` outcome — never a seed-filled PASS (plan §C.3 禁止
      //    false OPEN + E.3).
      const result = await runCreationPreflight({
        blueprint: bound,
        environmentFacts: preflightTeamFacts,
        templateEnvironmentFacts: preflightTemplateFacts,
        environmentFactsRead: () => environmentFactsReadForBlueprint(bound),
        ...(templateEnvironmentFactsReadForBlueprint !== undefined
          ? {
              // Finding F residual-2 (external ruling): the CREATION's own
              // root as the read seam's feed context (the preflight
              // classifier passes no gate context of its own — the
              // default stands; a future context-bearing classifier wins
              // over the default). Pre-fix the wrapper dropped the
              // context: the full-resolution read resolved under the BOOT
              // root — the cross-root false OPEN on the creation path.
              templateEnvironmentFactsRead: (templateId: string, context?: TemplateFeedContext) =>
                templateEnvironmentFactsReadForBlueprint(
                  bound,
                  templateId,
                  context ?? { rootSessionId: input.rootSessionId },
                ),
            }
          : {}),
        consents: durable.consents,
        availability: durable.availability,
      })
      if (result.outcome === PREFLIGHT_OUTCOMES.proceed) return
      // 5. The TYPED block (zero durable effect; the details carry the
      //    human's resolution path — the F7 writers' inputs).
      const resolutionHint =
        result.outcome === PREFLIGHT_OUTCOMES.fatal
          ? 'a Team-level required requirement is down — it cannot be bypassed by disabling a template; repair the environment and re-drive the creation'
          : result.outcome === PREFLIGHT_OUTCOMES.fixOrDisable
            ? 'a required template requirement is down — repair + recheck, or disable the template (requirementAuthority.setTemplateAvailability with available: false), then re-drive the creation'
            : result.outcome === PREFLIGHT_OUTCOMES.pending
              ? 'a required capability is not yet observed (materialization pending) — re-drive the creation at the next boundary (or run the compatibility reprobe); the block is recheckable, not a deadlock'
              : 'an optional requirement is down and not consented — grant the consent (requirementAuthority.grantDegradationConsent), then re-drive the creation'
      throw new TeamRuntimeError(
        TEAM_RUNTIME_ERROR_CODES.COMPATIBILITY_BLOCKED,
        `TeamRuntime: the creation preflight of "${input.rootSessionId}" is '${result.outcome}' — the durable Team bind is refused (zero durable effect; ${resolutionHint})`,
        {
          rootSessionId: input.rootSessionId,
          source: 'creation-preflight',
          outcome: result.outcome,
          blockedScopes: blockedScopeKeysOf(result),
          consentRequiredRequirementIds: [...result.consentRequiredRequirementIds],
          fixOrDisableRequirementIds: [...result.fixOrDisableRequirementIds],
          fatalRequirementIds: [...result.fatalRequirementIds],
          // D-3 (2026-09-30) — the typed PENDING details (the closed
          // typed-code family: the wire code stays COMPATIBILITY_BLOCKED;
          // the category rides the details — see PENDING_BLOCK).
          ...(result.outcome === PREFLIGHT_OUTCOMES.pending
            ? {
                status: PENDING_BLOCK.status,
                gateReason: PENDING_BLOCK.gateReason,
                recheck: PENDING_BLOCK.recheck,
                pendingRequirementIds: [...(result.pendingRequirementIds ?? [])],
              }
            : {}),
        },
      )
    })()
  }

  const rootBinding = {
    bindFresh: (input: FreshRootBindingInput): Promise<RootBindingResult> => {
      // pre-alpha3 W3-A (review fix F1, guide §2.3): settle the production
      // LIVE substrate plan BEFORE the bind — the sync preset seam reads
      // the settled entry when the binder applies the overlay slots (it
      // cannot express a pending observation). The plan promise is the
      // SAME one the seam captured at construction (one observer
      // round-trip, host-memoized once settled); a plan FAILURE propagates
      // BEFORE the registry freeze and before any durable write (zero
      // durable effect, fail closed — no bind on a guessed persona).
      // Factory worlds (no authority) have no plan to settle.
      const settleSubstratePlan: Promise<unknown> =
        productionSubstratePlan === undefined ? Promise.resolve() : productionSubstratePlan
      // BP6 (issue #2 blueprint-loading, plan §10): the freeze barrier at
      // the SINGLE choke point every fresh TeamSession mint of this root
      // shares (the real create boot, team.create v1/v2, the shared
      // create-and-start primitive). The registry freeze runs BEFORE the
      // durable write (the plan's write order); the barrier is idempotent
      // (a same-hash re-freeze is a no-op). Factory worlds without an
      // injected authority keep the legacy no-freeze behavior.
      // pre-alpha3 W3-B (review fix F6, guide §6): the creation preflight
      // runs AFTER the plan settle and BEFORE the freeze — a non-proceed
      // outcome refuses the bind with ZERO durable effect (the freeze and
      // the bind writes never run); the factory branch has no preflight.
      // ISSUE #825 (round 136): the authored Officer PREFLIGHT. A FRESH mint
      // evaluates the pure plan BEFORE any durable write: a Blueprint that
      // declares an Officer this runtime cannot admit (quota) refuses HERE,
      // with zero durable effect. The ADMISSION itself needs the durable
      // TeamSession row, so it runs in the create/start path AFTER the bind
      // (`ensureReviewOfficer`), where a failure is loud and either rolled back
      // (fresh first boot) or the documented refused-create residue.
      if (repos.teamSessions.get(String(input.rootSessionId)) === undefined) {
        reviewOfficerPlanOf(resolveFreshBlueprint(input.blueprint))
      }
      if (blueprintAuthority === undefined) {
        return settleSubstratePlan.then(() => bindFreshTeamRoot(rootBindingPorts, input))
      }
      return settleSubstratePlan
        .then(() => enforceCreationPreflight(input))
        .then(() => blueprintAuthority.freezeSnapshot(input.blueprint))
        .then(() => bindFreshTeamRoot(rootBindingPorts, input))
    },
    rehydrateCold: (input: ColdRootBindingInput): Promise<RootBindingResult> =>
      rehydrateColdTeamRoot(rootBindingPorts, input),
  }

  // --- A08 + A09 member residency (fresh + cold) ------------------------------------------
  const memberResidencyPorts = {
    teamDomain: readHandle,
    writes: memberWritePort,
    sessionDurability: live.sessionDurability,
    surface: live.surface,
    residency: live.residency,
    slots,
    now,
  }
  const memberResidency = {
    createFresh: (spec: MemberCreateSpec): Promise<FreshMemberResult> =>
      createFreshMember(memberResidencyPorts, spec),
    rehydrateCold: (input: MemberIdentityInput): Promise<ColdMemberResult> =>
      rehydrateColdMember(memberResidencyPorts, input),
  }

  // pre-alpha3 PR-B (plan §B.2): the production PolicyReader — the bound-
  // snapshot static authority (the bound blueprint's envelope / the
  // durable member template policy / the external hard facts). Constructed
  // HERE (before the activation provider, the router, the projection read
  // ports and the remote surface) so EVERY canonical-read consumer — the
  // activation step 8, the router's inspect-config, the R2-2/R2-3
  // projection views, the governance write-time checks, and the live
  // request boundary (through the glue) — consumes the SAME reader
  // instance (one static layer, one source).
  const policyReader: PolicyReader = {
    // model-preference routing fix (guide §4.7.2): the blueprint envelope
    // reads the OWNING root's bound snapshot through the shared per-root
    // resolver (the pre-fix closure read the bootstrap row anchor for
    // every root — a dynamic Team root's own envelope was never read).
    readBlueprintEnvelope: (teamSessionId) => {
      const bound = boundBlueprintFor(teamSessionId)
      const values = capabilityValuesOf(bound.capabilityPolicy)
      return values === undefined ? {} : { values }
    },
    // alpha.1 (plan §10.3): the bound blueprint snapshot + the DURABLE
    // member-instance templateId -> the template's static TemplatePolicy
    // (the production `readTemplatePolicy` is no longer the unconditional
    // empty placeholder — DoD #3). A LEGACY template (no `capabilities`
    // field) keeps the original honest-empty reader for the CAPABILITY
    // cells (never a synthesized empty TemplatePolicy — the resolver's
    // fail-closed must stay untouched, plan §10.3), and an identity the
    // domain cannot resolve to a row also reads empty (honest: no template
    // authority there).
    // model-preference routing fix (guide §4.7.3): capabilities absence
    // != template policy completely absent — a legacy template (no
    // `capabilities`) that declares `modelPreference` still carries a
    // legal static template MODEL (the shared
    // `initialTemplateModelGrantOf` derivation, the SAME one the live
    // consumption / step-8 / inspect-config use). The per-root bound
    // snapshot is read through `boundBlueprintFor` (no bootstrap-anchor
    // closure).
    readTemplatePolicy: (teamSessionId, member) => {
      const bound = boundBlueprintFor(teamSessionId)
      const template = staticTemplateOf(bound, teamSessionId, member.instanceId, repos.memberInstances)
      if (template === undefined) return {}
      const capValues = selectiveToTemplatePolicyValues(staticCapabilitiesOf(bound, template))
      const modelValue = initialTemplateModelGrantOf(template, {
        provider: config.staticModel.provider,
        model: config.staticModel.model,
      })
      // pre-alpha3 PR-B (the canonical read plane became the PRODUCTION
      // static layer): the domain mapper emits an explicit empty allow
      // (`allow(items: [])` — the documented "deny everything" value,
      // P1 hardening §6) verbatim, but the frozen P3-T4 resolver rejects
      // an empty-allow entry as malformed ("use kind:'deny' for no
      // items"). The production reader normalizes the empty-allow cells
      // to `deny` so the SAME deny-everything semantic reaches the
      // resolver in its closed vocabulary (the mapper's contract and the
      // t1-capability-schema E1-E3 assertions are untouched).
      const normalizedValues =
        capValues === undefined
          ? undefined
          : (Object.fromEntries(
              Object.entries(capValues).map(([name, entry]) => [
                name,
                entry !== undefined && entry.kind === 'allow' && entry.items.length === 0
                  ? ({ kind: 'deny' } as const)
                  : entry,
              ]),
            ) as TemplatePolicy['values'])
      const values = {
        ...(normalizedValues ?? {}),
        ...(modelValue !== undefined ? { model: modelValue } : {}),
      }
      return Object.keys(values).length === 0 ? {} : { values }
    },
    readExternalFacts: () => config.externalPolicyFacts as unknown as ExternalPolicyFacts,
  }

  // --- A16 the activation provider (the ONLY creation path) --------------------------------
  const provider = createActivationProvider({
    teamDomain: domain,
    blueprintCatalog: catalog,
    environmentFacts,
    // D-1 (2026-09-30, adjudicated product defect — the PF-1 family
    // extended to the activation provider): step 6's team / target-template
    // scopes evaluate the TARGET root's bound blueprint against the
    // TARGET-scoped live feeds (the SAME per-blueprint seam the router
    // gate / admit gate / remote probe / per-root prober consume). Pre-fix
    // the boot-scoped thunk above was handed to the provider, so a
    // multi-blueprint host evaluated the target's requirements against a
    // feed scoped to the BOOT blueprint (empty for a zero-requirement
    // boot anchor → every required requirement unobserved → spurious
    // FATAL + corrupted durable aggregates). D-3 (2026-09-30): the
    // full-resolution (facts + observations) variants carry the 3-state
    // truth for the fail-closed PENDING rule. Backward-compatible option
    // (deviations (b)/(c)): absent in factory worlds → the legacy
    // no-argument thunk stands byte-identically.
    ...(requirementFacts !== undefined
      ? {
          environmentFactsForBlueprint,
          ...(templateEnvironmentFactsForBlueprint !== undefined
            ? { templateEnvironmentFactsForBlueprint }
            : {}),
          environmentFactsReadForBlueprint,
          ...(templateEnvironmentFactsReadForBlueprint !== undefined
            ? { templateEnvironmentFactsReadForBlueprint }
            : {}),
        }
      : {}),
    externalPolicyFacts,
    staticModel: {
      provider: config.staticModel.provider,
      model: config.staticModel.model,
    },
    // pre-alpha3 PR-B (plan §B.2): the canonical step-8 input — the
    // production PolicyReader + the durable PolicyState transitions
    // (the committed state participates in the creation-frozen policy).
    policy: policyReader,
    policyStateTransitions: (rootSessionId) =>
      listDurablePolicyStateTransitions(repos, rootSessionId),
    childSessionFactory: live.childFactory,
    sessionDurability: live.sessionDurability,
    surface: live.surface,
    slots,
    now,
  })

  // --- P8-S5B the shared team operation coordinator (CR-8: ONE seam) -------
  // Every team-MUTATING operation the production row runs serializes on this
  // one per-team chain:
  //   - the router facade's critical section (new-work admissions hold the
  //     chain across the compatibility gate AND the effect — closes the R5
  //     window: two concurrent consultations can never interleave their
  //     inline re-probes);
  //   - the activity ledger's guarded commit (strictly sequential with the
  //     facade critical section — release, then re-acquire, never nested);
  //   - the lifecycle service's locked surface (standalone-use fence; the
  //     production row itself runs the UNLOCKED cores under the router's
  //     chain — the service's lock is deliberately not a second seam).
  // The activation provider deliberately keeps its PRIVATE map: sharing
  // this chain would DEADLOCK the router-mediated flow (the router effect
  // holds the chain across callProvider; the provider's steps 7–15 would
  // queue behind the router's own pending tail). That deadlock is itself
  // the proof every production provider write already sits inside this
  // chain's critical section — provably subsumed (no production caller
  // reaches the provider directly: the facade is the sole creation path,
  // invariant 26). The provider's private map remains for direct-
  // construction test worlds (e.g. the frozen p6t1 parallel suite).
  const coordination = createTeamOperationCoordinator()

  // --- S1-H2 (repair 20260927) — the per-root compatibility prober factory -------------------
  // The remote compatibility.* methods must address the TeamSession they
  // were sent to, NOT silently serve the BOOT root's prober (the
  // cross-team state leak: team B's compatibility.get returned team A's
  // durable state). Each host-owned root gets a lazily-created prober
  // bound to ITS OWN durable generation line and ITS OWN bound blueprint
  // snapshot (boundBlueprintFor — never the boot row's static blueprint
  // when a per-root resolver is installed). The factory is consumed ONLY
  // by the remote surface (s6-remote): the boot `prober` above keeps its
  // original host-internal uses (the admission gate, the activation
  // boot-time state, the initial-work gate) UNCHANGED.
  //
  // Concurrency: the factory's current/probe/acknowledge are serialized
  // on the addressed root's SHARED coordination chain (withTeamLock) —
  // the same chain every other team-mutating remote path holds. The
  // remote compatibility.* handlers call the factory AFTER their
  // assertBoundRoot and WITHOUT already holding that chain, so no
  // re-entrant acquisition occurs (the chain is non-reentrant: a second
  // acquisition from inside a held section deadlocks — the admission
  // call chain that already holds the team lock therefore keeps the RAW
  // boot prober / raw prober methods, never this wrapper).
  const compatibilityByRoot = new Map<string, S6RemoteCompatibilityOperations>()
  const compatibilityFor = (teamSessionId: string): S6RemoteCompatibilityOperations => {
    const key = String(teamSessionId)
    const cached = compatibilityByRoot.get(key)
    if (cached !== undefined) return cached
    const raw = createCompatibilityProber({
      repositories: repos,
      rootSessionId: key,
      blueprint: boundBlueprintFor(key),
      // PF-1 fix (2026-09-30) — per-root BLUEPRINT-scoped live feed (item 2
      // of the adjudicated design): this prober addresses the addressed
      // root's OWN bound blueprint, so its fresh-facts read must resolve
      // against THAT blueprint's team scope — never the boot-scoped thunk
      // (which on a multi-blueprint host evaluates this root's requirements
      // against the boot blueprint's feed → spurious FATAL).
      environmentFacts: () => environmentFactsForBlueprint(boundBlueprintFor(key)),
      now,
    })
    const scoped: S6RemoteCompatibilityOperations = {
      current: () => withTeamLock(coordination.chains, key, () => raw.current()),
      probe: (trigger) => withTeamLock(coordination.chains, key, () => raw.probe(trigger)),
      acknowledge: (input) => withTeamLock(coordination.chains, key, () => raw.acknowledge(input)),
    }
    compatibilityByRoot.set(key, scoped)
    return scoped
  }

  // --- TCM vNext §15.8 (G1) — the Root initial-work closure ----------------------------------
  // The ONE Root initial-work authority for this production root: the plan
  // §15.8 closure — `withTeamLock` on the root's SHARED coordination
  // chains (the same chain the router mediates; no second lock), then the
  // existing single compatibility gate INSIDE the lock, then the two-fact
  // scanner + the live Root input seam. Both Root initial-work paths run
  // through it: the v1 `team.create`'s `initialWork` (TCM vNext §15.4:
  // the v1 create's initial work re-routes through the SAME strategy —
  // never the generic Member follow-up) and the v2-only
  // `team.admitInitialWork` command (§15.6). Absent when the live glue
  // carries no `deliverRootWork` port (factory worlds without the input
  // seam): the remote surfaces then fail both paths closed with the
  // typed TEAM_CREATE_ROOT_WORK_UNAVAILABLE.
  const glueDeliverRootWork = live.deliverRootWork
  // R139 / ISSUE #824 — the ACCEPTANCE-BOUNDARY port: when the live glue
  // exposes it, the strategy serves the governed `team.admitInitialWork`
  // at inbox acceptance (round-83 delivery law) and runs the turn-wait +
  // materialization as a drained, fault-fact-writing detached tail.
  const glueDeliverRootWorkAccepted = live.deliverRootWorkAccepted
  const rootWorkDelivery =
    glueDeliverRootWork === undefined
      ? undefined
      : {
          deliverRootWork: (input: {
            readonly rootSessionId: string
            readonly requestToken: string
            readonly prompt: string
            readonly attachedContext?: string
          }): Promise<void> => glueDeliverRootWork(input),
          ...(glueDeliverRootWorkAccepted !== undefined
            ? {
                // The strategy's abort channel is declared structurally (it is
                // compiled in programs without the DOM/Node `AbortSignal`); the
                // live glue expects the real signal, which is exactly what the
                // drain passes — this adapter states that fact once.
                deliverRootWorkAccepted: async (input: {
                  readonly rootSessionId: string
                  readonly requestToken: string
                  readonly prompt: string
                  readonly attachedContext?: string
                }) => {
                  const accepted = await glueDeliverRootWorkAccepted(input)
                  return {
                    settle: (signal?: RootWorkAbortChannel) =>
                      accepted.settle(signal as AbortSignal | undefined),
                  }
                },
              }
            : {}),
        }
  // One detached-tail registry per production row: accepts the post-
  // acceptance tails, drains (aborts + awaits) them at close, and writes a
  // durable delivery-fault fact for any tail that never settled.
  const rootWorkTails = createRootWorkDetachedTails({
    repositories: repos,
    now,
    // A failed fault-fact write is a broken durable authority, not something
    // to swallow: report it on the same console channel the rest of this row
    // uses for its own durable-authority failures.
    onFaultWriteFailure: (message) => {
      console.error(message)
    },
  })
  const admitRootInitialWork =
    rootWorkDelivery === undefined
      ? undefined
      : createAdmitRootInitialWork({
          teamLocks: coordination.chains,
          repositories: repos,
          environmentFacts,
          // pre-alpha3 W3-A (review fix F1, guide §2.3): the per-template
          // scope feed (absent in factory worlds — the legacy single-array
          // gate).
          ...(templateEnvironmentFacts !== undefined ? { templateEnvironmentFacts } : {}),
          // PF-1 fix (2026-09-30) — per-target BLUEPRINT scoping (the same
          // seam as the router gate / remote probe / per-root prober): the
          // Phase A gate resolves the live feed against the TARGET root's
          // bound blueprint (INV-9.4 two-worlds identity).
          ...(requirementFacts !== undefined ? { environmentFactsForBlueprint } : {}),
          ...(templateEnvironmentFactsForBlueprint !== undefined
            ? { templateEnvironmentFactsForBlueprint }
            : {}),
          // D-3 (2026-09-30) — the full-resolution read ports (the
          // atomic observations + feed pair): the Phase A gate consumes
          // them (the PENDING rule is live); factory worlds (no
          // requirementFacts) keep the legacy facts-only ports,
          // byte-identical.
          ...(requirementFacts !== undefined ? { environmentFactsReadForBlueprint } : {}),
          ...(templateEnvironmentFactsReadForBlueprint !== undefined
            ? { templateEnvironmentFactsReadForBlueprint }
            : {}),
          now,
          deliverRootWork: rootWorkDelivery,
          detachedTails: rootWorkTails,
        })

  // --- A20 + A21 the lifecycle service + commit port ---------------------------------------
  const lifecycleCommit: LifecycleCommitPort = {
    // The repository put returns the committed record; the commit port's
    // contract is void (the caller re-reads the row for the new state).
    commitTransition: async (args) => {
      await repos.memberInstances.commitTransition(args)
    },
  }
  // --- Alpha.6: the REVIEWER's durable activity (CREATED -> RUNNING -> SETTLED) ----------------
  // A review-only Officer never receives `team_delegate` work, so nothing in the work chain ever
  // committed its §29 edges and its durable row stayed CREATED even after it had adjudicated real
  // asks. §29 has NO CREATED->ARCHIVED edge and ARCHIVE is legal only from quiescent SETTLED, so
  // such an Officer could never be archived — i.e. never replaced, which is exactly the Alpha.6
  // "Officer death -> Leader relaunches it" row. The review turn IS the reviewer's admitted work,
  // so the two wake-turn boundaries commit ADMIT_WORK / SETTLE through the same CAS port the work
  // chain uses; the lane module owns the discipline (no new fact type or action name, FSM-legal
  // edges only, never fails the turn).
  const reviewerActivityPorts: ReviewerActivityPorts = {
    readMember: (activityRootSessionId, activityInstanceId) => {
      const row = repos.memberInstances.get(activityRootSessionId, activityInstanceId)
      // The Leader row carries no lifecycle; absent/unknown rows are 'no-member-row'.
      if (row === undefined || row.lifecycle === undefined || row.lifecycle === null) return undefined
      return { lifecycle: String(row.lifecycle), activityVersion: row.activityVersion }
    },
    commitTransition: (args) => lifecycleCommit.commitTransition(args as never),
  }
  const settleReviewerActivity = (targetSessionId: string, operation: ReviewerActivityOperation): void => {
    const coordinator = alpha6WakeBySession.get(targetSessionId)
    if (coordinator === undefined) return
    // Fire-and-forget by contract: a turn boundary must never wait on durable I/O.
    void commitReviewerActivity(reviewerActivityPorts, {
      rootSessionId: coordinator.state.key.rootSessionId,
      instanceId: coordinator.state.key.reviewerInstanceId,
      operation,
    })
  }

  const lifecyclePorts: LifecyclePorts = {
    teamDomain: domain,
    commit: lifecycleCommit,
    // The per-member ADMISSION CLOSE (row 6, 2026-11-05): the in-process half
    // of the archive/dispose boundary. The old wiring was a no-op, which left
    // the drop→commit window open — the durable row still reads SETTLED while
    // the quiesce has already dropped residency, so a dispatch could cold-
    // resume the member and the handle survived the commit. `live` now keeps a
    // process-local close that `ensureLiveAgent` / `executeTool` consult; the
    // procedure reopens it on every exit (quiesce.ts), the durable lifecycle
    // being the authority after the commit.
    admission: {
      closeNewWork: async (target) => {
        live.closeAdmission(target)
      },
      reopenNewWork: async (target) => {
        live.reopenAdmission(target)
      },
    },
    activity: {
      interrupt: (target) => live.interrupt(target),
    },
    descendants: {
      drainDescendants: (childSessionId) => live.drainDescendants(childSessionId),
    },
    residency: live.residency,
    // The durable evidence port (the UI-direct lifecycle surface): the
    // s6-remote archive/restore/dispose commands commit through this
    // locked service — WITHOUT the `member-lifecycle-changed` fact the
    // member-row transition would never advance the team generation
    // (the generation advances only on a ledger-fact append or the
    // compatibility state replace), and the post-op projection pull
    // would return the pre-op generation: the client's frozen pull
    // verdict would classify the fresh data as a `duplicate` and drop
    // the updated frame (the S7 die of the attempt-31 vertical, bug #9).
    // The router effect and the work-chain settlement commit their own
    // facts through the UNLOCKED cores — no double append on either
    // surface.
    evidence: {
      commitLifecycleChanged: async (args) => {
        return commitDurableFact(repos, args.rootSessionId, now, 'member-lifecycle-changed', {
          action:
            args.operation === 'archive'
              ? ACTION_NAMES.ARCHIVE_MEMBER
              : args.operation === 'restore'
                ? ACTION_NAMES.RESTORE_MEMBER
                : ACTION_NAMES.DISPOSE_MEMBER,
          caller: { kind: 'human', humanId: args.rootSessionId },
          instanceId: args.instanceId,
          from: args.from,
          to: args.to,
          steps: [...args.steps],
          at: now(),
        })
      },
    },
  }
  const lifecycleService = createLifecycleService(lifecyclePorts, coordination.chains)

  // --- A17 + A18 + A19 the TeamRuntime facade (the P8-S3 work chain) -----------------------
  const workActivity = createWorkActivityWriter({ teamDomain: domain, now })
  // Work-completion wake-up (plan §18): the async work-completion
  // notification port — a DETACHED (`execution: 'async'`) work unit that
  // reaches its durable terminal settlement wakes the Leader through the
  // glue's SEPARATE wake-up primitive (`deliverRootWorkCompletionNotification` —
  // idle → followup / running → steer; acceptance boundary only), NOT
  // through the C1/root-input path (which awaits the turn). At-most-once
  // best-effort wake attempt (no redelivery): the durable settlement fact
  // + `team_collect` stay the authority and the recovery path; a delivery
  // failure (including the live bindings' close having started) is a
  // liveness failure only (the router's completion observer swallows it).
  // Wake provenance = the `[team-work-settled requestToken=...]` leading
  // envelope (a later Team runtime event may activate the Leader after a
  // user Stop — the envelope identifies the activation source). A glue
  // bundle without the port simply does not wake (factory/unit worlds —
  // same contract as the C1 `deliverRootControlNotification` wiring
  // below).
  const workCompletionNotifier =
    live.deliverRootWorkCompletionNotification !== undefined
      ? createWorkCompletionNotifier({
          deliver: {
            deliver: async (args) => {
              // Current production: the target set is exactly
              // `[{ kind: 'leader' }]` and the delivery port's `target`
              // field is the leader — the glue takes the root session id
              // + the pre-rendered text (the token-leading text carries
              // the work-unit identity).
              await live.deliverRootWorkCompletionNotification!({
                rootSessionId: args.rootSessionId,
                text: args.text,
              })
            },
          },
        })
      : undefined
  const runtime = createTeamRuntime({
    teamDomain: domain,
    activationProvider: provider,
    blueprintCatalog: catalog,
    environmentFacts,
    // pre-alpha3 W3-A (review fix F1, guide §2.3): the per-template scope
    // feed (absent in factory worlds — the legacy single-array gate).
    ...(templateEnvironmentFacts !== undefined ? { templateEnvironmentFacts } : {}),
    // PF-1 fix (2026-09-30) — per-request BLUEPRINT scoping (the same seam
    // as the router gate / remote probe / per-root prober): the new-work
    // admission gate resolves the live feed against the REQUEST's bound
    // blueprint's team requirements (the frozen INV-9.4 two-worlds
    // identity — probe == gate == the same world).
    ...(requirementFacts !== undefined ? { environmentFactsForBlueprint } : {}),
    ...(templateEnvironmentFactsForBlueprint !== undefined
      ? { templateEnvironmentFactsForBlueprint }
      : {}),
    // D-3 (2026-09-30) — the full-resolution read ports (the atomic
    // observations + feed pair): the router gate consumes them (the
    // PENDING rule is live); factory worlds (no requirementFacts) keep
    // the legacy facts-only ports, byte-identical.
    ...(requirementFacts !== undefined ? { environmentFactsReadForBlueprint } : {}),
    ...(templateEnvironmentFactsReadForBlueprint !== undefined
      ? { templateEnvironmentFactsReadForBlueprint }
      : {}),
    externalPolicyFacts,
    staticModel: {
      provider: config.staticModel.provider,
      model: config.staticModel.model,
    },
    // pre-alpha3 PR-B (plan §B.2): the canonical inspect-config input —
    // the SAME production PolicyReader + the durable PolicyState
    // transitions (the committed state participates — the inspection
    // reports what the next request will actually run).
    policy: policyReader,
    policyStateTransitions: (rootSessionId) =>
      listDurablePolicyStateTransitions(repos, rootSessionId),
    now,
    lifecycleCommit,
    lifecyclePorts,
    teamLocks: coordination.chains,
    workDelivery: live.workDelivery,
    workActivity,
    // issue #871: the read-only liveness peek the `work-status` read uses so a
    // wedged member is not reported as a healthy `running`.
    workLiveness: live.workLiveness,
    ...(workCompletionNotifier !== undefined ? { workCompletionNotification: workCompletionNotifier } : {}),
    // pre-alpha3 PR-E (plan §E.9): the Control service LAZY REF (the SAME
    // ref object the glue's setup callback reads — the service is created
    // below and its `current` is filled then; the router's recovery
    // dispatch reads `current` at dispatch time: ABSENT = no recovery
    // coupling, the typed block stands).
    controlServiceRef,
  })
  // ISSUE #825 (round 136): bind the late-bound facade the Officer
  // provisioning seam calls. The ref is declared before the fresh-bind
  // wrapper; construction is synchronous, so no request can observe it empty.
  runtimeRef.current = runtime

  // --- A25 the control service --------------------------------------------------------------
  // C1 (leader-approval reachability): the optional Leader liveness
  // notification port — a newly-created durable `leader-approval` request
  // becomes a model-visible input turn on the Leader root through the
  // SHARED root-input seam (`live.deliverRootControlNotification`, the
  // same path the delegate work uses — NO MessagingCoordinator, no new
  // durable channel). Non-authority: the durable row +
  // `team_resolve_control` stay the authority; the service fires the
  // notifier fire-and-forget AFTER the per-team lock is released, so a
  // delivery failure is a liveness failure only (it never blocks the
  // request path and never changes the outcome — the pending-list tool +
  // the GUI remain the recovery paths). A glue bundle without the port
  // simply does not notify (factory/unit worlds; discovery stays
  // functional through `team_list_pending_control`).
  // A6 ROOT WIRING (candidate round, explicit opt-in, DEFAULT OFF) — the two
  // trusted review-facts ports (`reviewCallFactsForAssignedOfficer` /
  // `currentReviewerForTransfer`) assembled over the LIVE durable member
  // repository and the NON-LOCKING `ControlService.readControlState`.
  //
  // The opt-in is `config.alpha6ReviewRouting === true`; absent/false does
  // NOT even invoke the thunk below, so no Alpha.6 parse happens, no member
  // row is read and the object handed to `createControlService` is the
  // Alpha.5 object verbatim (byte-identical behavior).
  //
  // `controlRef` is late-bound: the ports are created BEFORE the service
  // exists, and their `readControlState` closure reads this binding at
  // query time (the same lazy-ref pattern as `controlServiceRef`). Control
  // operations only run after construction, so the binding is always filled.
  const controlRef: { current?: ControlService } = {}
  const alpha6Wiring = createAlpha6RootWiring(config.alpha6ReviewRouting === true, () => ({
    // The SAME bound source the router/wiring consumes; parsed once more by
    // the composition's ONE v5 parser (`parseAlpha6Routing`) — no second
    // parser is introduced here.
    blueprintSource: config.blueprintSource,
    blueprintSourceForRoot: (rootSessionId) => {
      if (rootSessionId === rootSid) return config.blueprintSource
      const session = repos.teamSessions.get(rootSessionId)
      if (session === undefined) return null
      const row = repos.blueprintRegistry.get(
        session.blueprint.blueprintId,
        session.blueprint.revision,
      )
      if (row === undefined || row.contentHash !== session.blueprint.contentHash) return null
      return row.source
    },
    rootSessionId: rootSid,
    leaderTemplateId: blueprint.leader.templateId,
    // The SAME durable overlay the Alpha.5 authority plane reads. Dropping it
    // made every frozen leg generation > 0 unresolvable by the Officer.
    ...(permissionOverlay === undefined ? {} : { permissionOverlay }),
    // The LIVE member view: production creates members AFTER the control
    // service exists, so a snapshot would be empty/stale. The composition
    // re-resolves the unique RUNNING Officer on every query.
    members: {
      get: (rootSessionId, instanceId) => repos.memberInstances.get(rootSessionId, instanceId),
      list: (rootSessionId) => repos.memberInstances.list(rootSessionId),
    },
    control: {
      readControlState: (rootSessionId) => {
        // Unreachable after construction (the closure is only invoked by
        // control operations); throwing keeps the fail-closed direction.
        const current = controlRef.current
        if (current === undefined) {
          throw new Error('Alpha.6 control port read before the ControlService was constructed')
        }
        return current.readControlState(rootSessionId)
      },
    },
  }))
  // Fail closed: an explicit opt-in that cannot compose must NOT silently
  // fall back to the Leader path. Refusing here fails the root construction
  // (the Team does not boot) with a typed plugin error.
  // C6 (round 55): an opted-in Alpha.6 router on a CENTRE-CONFIGURED row is
  // refused here as well as in the config rule, and the refusal is recorded
  // before the throw. Two independent gates exist on purpose: the config rule
  // stops the row at validation, and this stops a caller that built the root
  // directly (the test/fixture shape) from running a second review authority.
  // ROUND 68: the config rule's own refusal is no longer silent — the HOST
  // ENTRY records it through this same constructor (`row-refusal-entry.ts`)
  // before the row gate throws, so the two paths leave identical durable shapes
  // in the same ledger/settlement files.
  // ROUND 84: the same coherence rule now has a POSITIVE answer. A root whose
  // row carries all three pieces (an authored v5 policy the composition above
  // already parsed, the durable centre this very point is built from, and the
  // absolute wake-intent directory checked just below) is admitted; a root that
  // reached here with a piece missing is refused through the SAME rule and
  // recorded through the SAME point. No new gate, no second authority: a
  // direct-root caller is held to exactly the configuration the row validator
  // enforces.
  if (alpha6Wiring.mode === 'alpha6') {
    const alpha6Refusal = alpha6EnablementRefusal({
      alpha6ReviewRouting: true,
      centreStatePath: config.centreStatePath,
      alpha6WakeIntentPath: config.alpha6WakeIntentPath,
      blueprintSource: config.blueprintSource,
    })
    if (alpha6Refusal !== undefined) {
      const detail = `${alpha6Refusal.piece} — ${alpha6Refusal.reason}`
      // The SETTLEMENT reason carries only the typed piece code: the record's reason field is bounded
      // (512 chars, `execution-settlement`), and a refusal that cannot be RECORDED is not a refusal.
      // The full explanation still reaches the caller in the thrown error below.
      refuseHostSurfaceBefore(hostSurfaceRefusalPoint('alpha6'), {
        subject: 'alpha6.review-routing',
        owner: rootSid,
        locator: rootSid,
        detail: `${alpha6Refusal.piece} (direct root)`,
      })
      throw new TeamPluginError(
        'TEAM_PLUGIN_CONFIG_INVALID',
        `${HOST_SURFACE_REFUSALS.alpha6.code}: ${detail}. ${HOST_SURFACE_REFUSALS.alpha6.missing}`,
        { rootSessionId: rootSid, reason: 'alpha6-review-routing-incoherent', code: alpha6Refusal.piece },
      )
    }
  }
  if (alpha6Wiring.mode === 'refused') {
    throw new TeamPluginError(
      'TEAM_PLUGIN_CONFIG_INVALID',
      `alpha6ReviewRouting is enabled but the Alpha.6 composition refused (${alpha6Wiring.refused}); ` +
        'the Team refuses to boot rather than fall back to the Leader path',
      { rootSessionId: rootSid, reason: 'alpha6-review-routing-refused', refused: alpha6Wiring.refused },
    )
  }
  // Alpha.6 needs a REAL wake seam. An opted-in Team without it would either
  // notify nobody or fall back to the Leader — both are wrong; refuse to boot.
  if (alpha6Wiring.mode === 'alpha6' && live.deliverReviewWake === undefined) {
    throw new TeamPluginError(
      'TEAM_PLUGIN_CONFIG_INVALID',
      'alpha6ReviewRouting is enabled but this Host exposes no live wake seam; ' +
        'the Team refuses to boot rather than silently notify the Leader',
      { rootSessionId: rootSid, reason: 'alpha6-wake-seam-missing' },
    )
  }
  // An opted-in Team MUST have the durable intent store: without it a crash
  // between "decided to deliver" and "Inbox accepted" is unrecoverable and the
  // single-flight latch silently degrades to in-memory. A missing path is a
  // configuration refusal, never a quiet memory-only mode.
  if (alpha6Wiring.mode === 'alpha6'
    && (typeof config.alpha6WakeIntentPath !== 'string'
      || config.alpha6WakeIntentPath.length === 0
      || !isAbsolute(config.alpha6WakeIntentPath))) {
    throw new TeamPluginError(
      'TEAM_PLUGIN_CONFIG_INVALID',
      'alpha6ReviewRouting is enabled but no ABSOLUTE non-empty durable wake-intent path is configured; ' +
        'the Team refuses to boot without crash-safe single-flight state',
      { rootSessionId: rootSid, reason: 'alpha6-wake-intent-path-missing' },
    )
  }
  if (alpha6Wiring.mode === 'alpha6' && live.reviewWakeInbox === undefined) {
    throw new TeamPluginError(
      'TEAM_PLUGIN_CONFIG_INVALID',
      'alpha6ReviewRouting is enabled but live.reviewWakeInbox is absent; ' +
        'a Team without native Inbox recovery must not boot as durable',
      { rootSessionId: rootSid, reason: 'alpha6-review-wake-inbox-missing' },
    )
  }
  if (alpha6Wiring.mode === 'alpha6' && config.alpha6WaitTimeoutMs !== undefined
    && (typeof config.alpha6WaitTimeoutMs !== 'number'
      || !Number.isFinite(config.alpha6WaitTimeoutMs)
      || config.alpha6WaitTimeoutMs <= 0)) {
    throw new TeamPluginError(
      'TEAM_PLUGIN_CONFIG_INVALID',
      'alpha6WaitTimeoutMs must be a finite positive number when present',
      { rootSessionId: rootSid, reason: 'alpha6-wait-timeout-invalid' },
    )
  }
  // --- TRIAL ROUND 141: ONE LIVE OFFICER, OR NONE (the creation guard) ---------
  // Alpha.6 routing requires EXACTLY ONE live Officer: `assigned-officer-facts`
  // refuses a query when zero or SEVERAL live instances match the Officer
  // template (`holdCode: officer-ambiguous`), and that refusal is correct — a
  // reviewer chosen by "which row came first" would be a fabricated authority.
  // But the refusal alone leaves an unrecoverable Team: a SECOND Officer
  // minted by an explicit `team_create_member` starts life CREATED, and the
  // frozen §29 FSM has NO CREATED -> ARCHIVED edge, so the duplicate can never
  // be archived away through the product, while its mere existence holds every
  // approval route forever (round-141 evidence: `inst-1dt5ld006rt6`).
  //
  // The fix is an admission-time refusal, not a new lifecycle edge: the
  // request never reaches the ActivationProvider, nothing is written, and the
  // Leader gets a typed, actionable refusal. The legal replacement procedure
  // stays exactly what the Blueprint implies — archive the incumbent Officer
  // (SETTLED -> ARCHIVED), THEN create the replacement (that is the C4/C5
  // sequence the live trial ran).
  //
  // Scope: only the Officer template of an Alpha.6-enabled root is guarded; a
  // plain worker/reviewer duplicate is a quota question, not an authority one.
  const performGuardedAction: typeof runtime.performAction = async (request) => {
    if (
      alpha6Wiring.mode === 'alpha6' &&
      request.action === 'create-member' &&
      request.delegationTemplateId === alpha6Wiring.officerTemplateId
    ) {
      const requestRoot = String(request.rootSessionId)
      const liveOfficers = liveOfficersOf(repos.memberInstances.list(requestRoot), {
        rootSessionId: requestRoot,
        officerTemplateId: alpha6Wiring.officerTemplateId,
      })
      const incumbent = liveOfficers[0]
      if (incumbent !== undefined) {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE,
          `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: review routing: this Team already has a live Officer '${String(incumbent.instanceId)}' (lifecycle ${String(incumbent.lifecycle)}); α6 requires EXACTLY ONE live Officer, so a second one would make every approval route ` +
            "refuse with 'officer-ambiguous' and could never be archived (a CREATED member has no ARCHIVED edge). Archive the incumbent first, then create the replacement.",
          {
            reason: REVIEW_OFFICER_ALREADY_LIVE_REASON,
            rootSessionId: requestRoot,
            officerTemplateId: alpha6Wiring.officerTemplateId,
            liveInstanceId: String(incumbent.instanceId),
            liveInstanceLifecycle: String(incumbent.lifecycle),
            liveCount: liveOfficers.length,
          },
        )
      }
    }
    return runtime.performAction(request)
  }
  // The SAME facade, with the one creation guard in front: every entrance
  // that can mint a member (the Leader tools, the remote/UI ports, the
  // production root's own callers) sees it, and no other behavior changes.
  const guardedRuntime = { ...runtime, performAction: performGuardedAction }

  const alpha6WakeIntents =
    alpha6Wiring.mode === 'alpha6'
      ? createFileWakeIntentDirectory(config.alpha6WakeIntentPath as string)
      : undefined
  const alpha6WakeCoordinators = new Map<string, LatchCoordinator>()
  const alpha6WakeBySession = new Map<string, LatchCoordinator>()
  /**
   * Process-local serialization for ONE latch. Boot recovery (after readiness)
   * and a concurrent readiness-gated dispatch otherwise interleave at every
   * await (recovery probe, store.clear), which can clobber a queued latch or
   * delete the row of a message that was just delivered. Cross-process is
   * excluded by the single-writer contract.
   */
  const alpha6WakeLocks = new Map<string, Promise<void>>()
  const withAlpha6WakeLock = async <T>(mapKey: string, fn: () => Promise<T>): Promise<T> => {
    const prior = alpha6WakeLocks.get(mapKey) ?? Promise.resolve()
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const tail = prior.then(() => gate)
    alpha6WakeLocks.set(mapKey, tail)
    await prior
    try {
      return await fn()
    } finally {
      release()
      // Prune an idle latch key: if no later waiter replaced the tail, the map
      // must not retain one settled promise per latch for the process lifetime.
      if (alpha6WakeLocks.get(mapKey) === tail) alpha6WakeLocks.delete(mapKey)
    }
  }
  const alpha6DispatchWake =
    alpha6Wiring.mode === 'alpha6' && live.deliverReviewWake !== undefined
      ? async (input: {
          readonly rootSessionId: string
          readonly reviewerInstanceId: string
          readonly targetSessionId: string
          readonly currentLegIds: readonly string[]
        }): Promise<void> => {
          const requestRoot = input.rootSessionId
          const wake: PlannedWake = {
            reviewerInstanceId: input.reviewerInstanceId,
            targetSessionId: input.targetSessionId,
            templateId: alpha6Wiring.officerTemplateId,
            routeRole: 'officer',
            currentLegIds: input.currentLegIds,
          }
          const key = latchKeyFor(wake, requestRoot, config.generation)
          const mapKey = `${key.rootSessionId}\u0000${key.reviewerInstanceId}\u0000${String(key.sessionGeneration)}`
          return withAlpha6WakeLock(mapKey, async () => {
          let coordinator = alpha6WakeCoordinators.get(mapKey)
          if (coordinator === undefined) {
            coordinator = createLatchCoordinator(key)
            // A durable Sticky Stop outranks this plan even when the earlier
            // wake row is gone: adopt the marker into the new coordinator so a
            // post-restart WorkChanged can never re-queue a stopped reviewer.
            if (await alpha6WakeIntents?.isStopped(key) === true) {
              coordinator.dispatch({ type: 'recover', persistedWake: null, stopped: true })
            }
            alpha6WakeCoordinators.set(mapKey, coordinator)
          }
          alpha6WakeBySession.set(input.targetSessionId, coordinator)
          const baseIntent = alpha6WakeIntents?.forKey(key)
          const intent = baseIntent === undefined
            ? undefined
            : {
                ...baseIntent,
                persistQueued: (row: Parameters<typeof baseIntent.persistQueued>[0]) =>
                  baseIntent.persistQueued({ ...row, ownerRootSessionId: rootSid }),
              }
          const result = await dispatchLatch({
            plan: { wakes: [wake], humanLegIds: [], held: [] },
            rootSessionId: requestRoot,
            sessionGeneration: config.generation,
            coordinators: [coordinator],
            ...(intent === undefined ? {} : { intent }),
            ...(live.reviewWakeInbox === undefined
              ? {}
              : { inbox: live.reviewWakeInbox(input.targetSessionId) }),
            deliver: async (delivery, targetSessionId) => {
              if (live.deliverReviewWake === undefined) {
                throw new Error('Alpha.6 wake seam disappeared after boot')
              }
              await live.deliverReviewWake({
                rootSessionId: requestRoot,
                targetSessionId,
                wakeId: delivery.wakeId,
                text: delivery.text,
                // ROUND 84: the latch knows the routed reviewer (it is the latch's subject) and the
                // legs it carries; the delivery fact records both instead of only a session id.
                recipientInstanceId: input.reviewerInstanceId,
                requestId: input.currentLegIds.join(','),
              })
            },
          })
          if (result.failures.length > 0) {
            throw new Error(
              `Alpha.6 wake dispatch failed: ${result.failures.map((failure) => failure.message).join('; ')}`,
            )
          }
          })
        }
      : undefined
  const alpha6ReviewWakeTurnStart =
    alpha6Wiring.mode === 'alpha6'
      ? (targetSessionId: string): void => {
          const coordinator = alpha6WakeBySession.get(targetSessionId)
          if (coordinator === undefined || coordinator.state.status !== 'queued') return
          // The review turn is this reviewer's admitted work: CREATED/SETTLED -> RUNNING (§29).
          settleReviewerActivity(targetSessionId, 'ADMIT_WORK')
          claimLatch(coordinator)
        }
      : undefined
  const alpha6ReviewWakeTurnEnd =
    alpha6Wiring.mode === 'alpha6'
      ? async (targetSessionId: string): Promise<void> => {
          const coordinator = alpha6WakeBySession.get(targetSessionId)
          // A resumed latch is idle and waiting for the explicit user turn to
          // finish before its post-turn rescan may deliver the still-pending
          // work. Stop outranks the rescan; a queued wake still owns its row.
          if (coordinator === undefined || coordinator.state.stopped) return
          if (coordinator.state.status === 'queued') return
          const releasedWakeId = coordinator.state.status === 'running' ? coordinator.state.wakeId : null
          const requestRoot = coordinator.state.key.rootSessionId
          // The review turn's work has settled: RUNNING -> SETTLED (§29), committed BEFORE the
          // post-turn rescan on purpose. If the rescan delivers a follow-up wake, that wake's own
          // turn start commits SETTLED -> RUNNING again, so the row can never be left SETTLED by
          // this call while a freshly delivered review is actually in flight.
          settleReviewerActivity(targetSessionId, 'SETTLE')
          const readAndRelease = async (): Promise<void> => {
            // The FRESH authoritative read answering the post-turn rescan: the
            // same facts port and the same reviewer resolution as the notifier.
            const current = controlRef.current
            const requests = current === undefined ? [] : (await current.readControlState(requestRoot)).requests
            const reviewerInstanceId = coordinator.state.key.reviewerInstanceId
            const fresh = await collectAlpha6DelegableLegs({
              rootSessionId: requestRoot,
              reviewerInstanceId,
              readRequests: async () => requests,
              reviewFacts: alpha6Wiring.ports.reviewCallFactsForAssignedOfficer,
              resolveCurrentReviewer: alpha6Wiring.ports.currentReviewerForTransfer,
              // The SAME recipient truth as the notifier: the turn-end rescan
              // must not re-deliver a Leader/held leg to the Officer.
              ...(alpha6Router === undefined ? {} : { route: alpha6Router.route }),
            })
            const freshWake: PlannedWake = {
              reviewerInstanceId,
              targetSessionId,
              templateId: alpha6Wiring.officerTemplateId,
              routeRole: 'officer',
              currentLegIds: fresh.map((entry) => entry.requestId),
            }
            const work =
              fresh.length === 0
                ? ({ kind: 'no-ready-work' } as const)
                : ({ kind: 'ready', fingerprint: latchFingerprint(freshWake) } as const)
            const intent = alpha6WakeIntents?.forKey(coordinator.state.key)
            const result = await releaseLatch(coordinator, work, {
              requestIds: fresh.map((entry) => entry.requestId),
              ...(intent === undefined ? {} : { intent }),
              ...(live.reviewWakeInbox === undefined
                ? {}
                : { inbox: live.reviewWakeInbox(targetSessionId) }),
              deliver: async (delivery) => {
                if (live.deliverReviewWake === undefined) {
                  throw new Error('Alpha.6 wake seam disappeared after boot')
                }
                await live.deliverReviewWake({
                  rootSessionId: requestRoot,
                  targetSessionId,
                  wakeId: delivery.wakeId,
                  text: renderLatchWake(delivery),
                  // ROUND 84: this is the post-turn rescan for the SAME latch, so the recipient is the
                  // coordinator's own latch key holder and the legs are the rescan's ids.
                  recipientInstanceId: reviewerInstanceId,
                  requestId: fresh.map((entry) => entry.requestId).join(','),
                })
              },
            })
            if (result.failures.length > 0) {
              throw new Error(
                `Alpha.6 wake release failed: ${result.failures.map((failure) => failure.message).join('; ')}`,
              )
            }
          }
          // One retry is deliberate: the failing step is usually the FRESH
          // control read, and a transient fault must not discard the post-turn
          // rescan (turn-end clears `dirty`, so nothing else would re-read).
          let lastError: unknown
          for (let attempt = 0; attempt < 2; attempt += 1) {
            try {
              await readAndRelease()
              return
            } catch (error) {
              lastError = error
              if (coordinator.state.stopped) break
            }
          }
          // The retry also failed. The single-flight latch must not stay
          // `running` (later plans only poll and no turn can end again), so
          // release it and drop the consumed message's intent row so boot
          // recovery does not adopt a wake whose turn already ended.
          if (coordinator.state.status === 'running') coordinator.dispatch({ type: 'turn-end' })
          if (releasedWakeId !== null && alpha6WakeIntents !== undefined) {
            try {
              await alpha6WakeIntents.forKey(coordinator.state.key).clear(releasedWakeId)
            } catch { /* the release above is still the liveness fix */ }
          }
          params.onNotificationFailure?.({
            requestId: releasedWakeId ?? 'alpha6-review-wake',
            kind: 'review-wake-turn-end',
            error: lastError,
          })
        }
      : undefined
  /**
   * A TRUSTED user Stop, mapped onto the latch's Sticky Stop. Only the Host's
   * `turn/end` with `reason.kind === 'aborted' && reason.reason.kind ===
   * 'user'` calls this; ordinary tool aborts, timeouts and internal cancels do
   * not. The marker is written BEFORE the reducer so a restart between the two
   * cannot lose the Stop; an unclaimed queued wake is withdrawn and its intent
   * row cleared, never replayed.
   *
   * KNOWN LIMIT (measured, P1-2): the marker is LATCH-SCOPED, not session-
   * scoped. It is written only when a wake coordinator already exists for the
   * session (`alpha6WakeBySession`, populated by a wake dispatch or by boot
   * recovery of an intent/stopped row). A human Stop issued between asks — or
   * after a restart, before the next ask — finds no coordinator, writes NO
   * marker and returns false, so the next review wake may activate the
   * reviewer. PD-40 tracks the session-scoped marker as a design decision
   * (crash semantics), deliberately not attempted in 0.1.6.
   */
  const alpha6WakeUserStop =
    alpha6Wiring.mode === 'alpha6' && alpha6WakeIntents !== undefined
      ? async (targetSessionId: string): Promise<boolean> => {
          const coordinator = alpha6WakeBySession.get(targetSessionId)
          if (coordinator === undefined) return false
          const key = coordinator.state.key
          await alpha6WakeIntents.markStopped(key, targetSessionId, rootSid)
          const transition = coordinator.dispatch({ type: 'stop' })
          if (transition.outcome !== 'applied') return true
          for (const effect of transition.effects) {
            if (effect.kind !== 'withdraw-wake') continue
            const inbox = live.reviewWakeInbox?.(targetSessionId)
            try {
              await inbox?.remove?.(effect.wakeId)
              await alpha6WakeIntents.forKey(key).clear(effect.wakeId)
            } catch {
              // An unreadable Inbox keeps the durable row; recovery re-checks
              // the marker and refuses to adopt the wake.
            }
          }
          return true
        }
      : undefined
  /**
   * An EXPLICIT new user interaction with the stopped reviewer Session. This
   * is the only production resume: WorkChanged never calls it. The marker is
   * cleared FIRST so a crash after the in-memory resume cannot resurrect the
   * Stop on the next boot.
   */
  const alpha6WakeUserResume =
    alpha6Wiring.mode === 'alpha6' && alpha6WakeIntents !== undefined
      ? async (targetSessionId: string): Promise<boolean> => {
          let coordinator = alpha6WakeBySession.get(targetSessionId)
          if (coordinator === undefined) {
            // The Stop cleared the intent row, so a fresh boot has no
            // coordinator to find. Rebuild it from the durable marker itself;
            // this grants nothing and delivers nothing until resume clears it.
            const stoppedMarkers = await alpha6WakeIntents.listStopped()
            const marker = stoppedMarkers
              .find((entry) => entry.targetSessionId === targetSessionId)
            if (marker === undefined) return false
            coordinator = createLatchCoordinator(marker.key)
            coordinator.dispatch({ type: 'recover', persistedWake: null, stopped: true })
            const mapKey = `${marker.key.rootSessionId}\u0000${marker.key.reviewerInstanceId}\u0000${String(marker.key.sessionGeneration)}`
            alpha6WakeCoordinators.set(mapKey, coordinator)
            alpha6WakeBySession.set(targetSessionId, coordinator)
          }
          const key = coordinator.state.key
          await alpha6WakeIntents.clearStopped(key)
          const transition = coordinator.dispatch({ type: 'resume' })
          if (transition.outcome !== 'applied') {
            // Only a real applied resume re-plans. A coordinator that was not
            // stopped (an ordinary human chat on a live latch) must NOT
            // fabricate a "ready" scan or deliver a spurious wake.
            if (coordinator.state.stopped) await alpha6WakeIntents.markStopped(key, targetSessionId, rootSid)
            return !coordinator.state.stopped
          }
          // Re-plan the ACTUAL pending work (never an empty synthetic scan):
          // read the durable ledger through the same collect + route path the
          // boot rebuild uses, and deliver only when a real leg exists.
          if (alpha6DispatchWake !== undefined && alpha6Router !== undefined && controlRef.current !== undefined) {
            const current = controlRef.current
            const requests = (await current.readControlState(key.rootSessionId)).requests
            const fresh = await collectAlpha6DelegableLegs({
              rootSessionId: key.rootSessionId,
              reviewerInstanceId: key.reviewerInstanceId,
              readRequests: async () => requests,
              reviewFacts: alpha6Wiring.ports.reviewCallFactsForAssignedOfficer,
              resolveCurrentReviewer: alpha6Wiring.ports.currentReviewerForTransfer,
              route: alpha6Router.route,
            })
            if (fresh.length > 0) {
              await alpha6DispatchWake({
                rootSessionId: key.rootSessionId,
                reviewerInstanceId: key.reviewerInstanceId,
                targetSessionId,
                currentLegIds: fresh.map((entry) => entry.requestId),
              })
            }
          }
          return true
        }
      : undefined
  const alpha6RecoverWakeLatches =
    alpha6Wiring.mode === 'alpha6' &&
    alpha6WakeIntents !== undefined &&
    live.reviewWakeInbox !== undefined
      ? async (): Promise<void> => {
          // Scheme A settlement: a PA invocation whose process died before the
          // result became durable is closed by a NON-AUTHORIZING abandon fact.
          // The durable decision is NEVER rewritten (an allow stays allow);
          // the abandon only removes it from actionable pending. An unconsumed
          // allow means the body never started; a consumed allow means the
          // body may have started — its outcome is unknown and is NOT replayed.
          const control = controlRef.current
          if (control !== undefined && control.abandonControlRequest !== undefined) {
            const roots = new Set<string>([rootSid])
            // The PA rows live under the Team root, which is not necessarily
            // the mount root and may have no wake-intent row left. Enumerate
            // this HOME's durable Team roots; only dead PA invocations (allow
            // with no consumption, or consumed with no result) are settled.
            for (const team of repos.teamSessions.list()) roots.add(team.rootSessionId)
            for (const row of await alpha6WakeIntents.list()) roots.add(row.key.rootSessionId)
            for (const root of roots) {
              let state
              try {
                state = await control.readControlState(root)
              } catch {
                continue
              }
              for (const request of state.requests) {
                const row = request as unknown as {
                  requestId: string
                  correlation?: string
                  actionName?: string
                  ownerRootSessionId?: string
                  targetInstanceId?: string
                  reviewPayload?: unknown
                }
                // Strict OWNER: only a row this boot root created may be
                // settled. An absent owner (legacy/pre-change row) is
                // unowned, never ours to close — fail closed.
                if (row.ownerRootSessionId !== rootSid) continue
                // WHICH rows this recovery owns (see `isExecutionAskLane`): the
                // three tool-execution ask lanes only, never a Goal hand-off.
                if (!isExecutionAskLane(row)) continue
                const decision = [...state.decisions].reverse().find((entry) => entry.requestId === row.requestId)
                if (decision === undefined || decision.decision !== 'allow') continue
                if (state.abandonments.some((entry) => entry.requestId === row.requestId)) continue
                const consumed = state.consumptions.some((entry) => entry.requestId === row.requestId)
                const result = state.executionResults.find((entry) => entry.requestId === row.requestId)
                // A durable succeeded/failed result means the invocation
                // COMPLETED; it is not a dead call and must never be flipped
                // to abandoned by a later boot.
                if (result !== undefined && result.outcome !== 'unknown') continue
                if (consumed && result === undefined) {
                  const callId = settlementCallIdOf(row)
                  if (typeof callId === 'string' && callId.length > 0 && control.recordExecutionResult !== undefined) {
                    try {
                      await control.recordExecutionResult({
                        rootSessionId: root,
                        callId,
                        ...(row.targetInstanceId === undefined ? {} : { instanceId: row.targetInstanceId }),
                        outcome: 'unknown',
                      })
                    } catch (error: unknown) {
                      console.error(`[a6-settlement] result-unknown failed root=${root} request=${row.requestId} error=${error instanceof Error ? error.message : String(error)}`)
                    }
                  }
                }
                try {
                  await control.abandonControlRequest({
                    rootSessionId: root,
                    caller: { kind: 'instance', instanceId: LEADER_INSTANCE_ID },
                    requestId: row.requestId,
                    reason: consumed ? 'execution-outcome-unknown' : 'invocation-abandoned',
                  })
                } catch (error: unknown) {
                  console.error(`[a6-settlement] failed root=${root} request=${row.requestId} consumed=${String(consumed)} error=${error instanceof Error ? error.message : String(error)}`)
                  params.onNotificationFailure?.({
                    requestId: row.requestId,
                    kind: 'invocation-settlement-failed',
                    error,
                  })
                }
              }
            }
          }
          // A durable Sticky Stop may exist with NO intent row (the wake was
          // already withdrawn). Register its latch as stopped so an explicit
          // resume can find it; this grants nothing and delivers nothing.
          for (const marker of await alpha6WakeIntents.listStopped()) {
            // Owner guard: a marker from another mount instance is never ours
            // to register/clear. Legacy markers fall back to strict own-root.
            const markerOwned = marker.ownerRootSessionId === undefined
              ? marker.key.rootSessionId === rootSid
              : marker.ownerRootSessionId === rootSid
            if (!markerOwned) continue
            if (marker.key.sessionGeneration !== config.generation) continue
            const targetSessionId = marker.targetSessionId
            if (targetSessionId === undefined) continue
            const mapKey = `${marker.key.rootSessionId}\u0000${marker.key.reviewerInstanceId}\u0000${String(marker.key.sessionGeneration)}`
            if (alpha6WakeCoordinators.has(mapKey)) continue
            const coordinator = createLatchCoordinator(marker.key)
            coordinator.dispatch({ type: 'recover', persistedWake: null, stopped: true })
            alpha6WakeCoordinators.set(mapKey, coordinator)
            alpha6WakeBySession.set(targetSessionId, coordinator)
          }
          // ONE row per latch: adopt each independently; a row whose native
          // Inbox message is gone is discarded by the recovery protocol.
          for (const intent of await alpha6WakeIntents.list()) {
            // A shared intent path may carry another Team's rows. Never adopt
            // or clear a row whose Team is not live in THIS process; the row's
            // own root is the Team root, which is not necessarily the boot
            // root this plugin instance was mounted under.
            // Owner guard: a row written by another mount instance (or an
            // older world) is never adopted/cleared here. Legacy rows without
            // an owner keep the strict own-root fallback.
            const intentOwned = intent.ownerRootSessionId === undefined
              ? intent.key.rootSessionId === rootSid
              : intent.ownerRootSessionId === rootSid
            if (!intentOwned) continue
            if (intent.key.sessionGeneration !== config.generation) {
              // A generation bump invalidates the old latch identity. Withdraw
              // its native message (when the member is still bound) and clear
              // the row; keep it if the Inbox cannot confirm the withdrawal.
              const staleMember = await repos.memberInstances.get(intent.key.rootSessionId, intent.key.reviewerInstanceId)
              const staleSessionId = staleMember?.childSessionId
              let removable = true
              if (typeof staleSessionId === 'string' && staleSessionId.length > 0) {
                const inbox = live.reviewWakeInbox?.(staleSessionId)
                if (inbox?.remove === undefined) {
                  removable = false
                } else {
                  try {
                    const removed = await inbox.remove(intent.wakeId)
                    if (removed === false) {
                      // The message was not withdrawn. Clear only when the
                      // Inbox positively says it is already absent; an
                      // unreadable probe keeps the row for a later boot.
                      removable = (await inbox.has(intent.wakeId)) === false
                    }
                  } catch {
                    removable = false
                  }
                }
              }
              if (removable) {
                try {
                  await alpha6WakeIntents.forKey(intent.key).clear(intent.wakeId)
                } catch (error: unknown) {
                  params.onNotificationFailure?.({
                    requestId: intent.wakeId,
                    kind: 'review-wake-stale-generation',
                    error,
                  })
                }
              }
              continue
            }
            const member = await repos.memberInstances.get(intent.key.rootSessionId, intent.key.reviewerInstanceId)
            const targetSessionId = member?.childSessionId
            if (typeof targetSessionId !== 'string' || targetSessionId.length === 0) {
              // No child session means no native Inbox can ever hold this
              // latch. Clearing the stale row is the only terminal answer;
              // leaving it would be re-read (and skipped) on every boot.
              try {
                await alpha6WakeIntents.forKey(intent.key).clear(intent.wakeId)
              } catch (error: unknown) {
                params.onNotificationFailure?.({
                  requestId: intent.wakeId,
                  kind: 'review-wake-orphan-intent',
                  error,
                })
              }
              continue
            }
            const mapKey = `${intent.key.rootSessionId}\u0000${intent.key.reviewerInstanceId}\u0000${String(intent.key.sessionGeneration)}`
            let rebuild = false
            await withAlpha6WakeLock(mapKey, async () => {
              // A concurrent readiness-gated dispatch may already own this
              // latch. Its coordinator is authoritative; never recover over it.
              if (alpha6WakeCoordinators.has(mapKey) || alpha6WakeBySession.has(targetSessionId)) return
              const coordinator = createLatchCoordinator(intent.key)
              // Register BEFORE the first await: recovery now runs after
              // readiness. The lock is what makes the registration + probe +
              // clear atomic against a concurrent dispatch (which takes the
              // same lock), so the probe cannot resolve onto a latch the
              // dispatch already moved.
              alpha6WakeCoordinators.set(mapKey, coordinator)
              alpha6WakeBySession.set(targetSessionId, coordinator)
              const recovered = await recoverLatch(
                coordinator,
                alpha6WakeIntents.forKey(intent.key),
                live.reviewWakeInbox?.(targetSessionId) ?? { has: () => false },
                await alpha6WakeIntents.isStopped(intent.key),
              )
              // Only a row the protocol actually discarded may be rebuilt. An
              // unreadable Inbox, a concurrent state change, a refusal or a
              // sticky Stop must keep the registered coordinator and row.
              if (recovered.reason !== 'absent' && recovered.reason !== 'mismatch') return
              if (alpha6WakeCoordinators.get(mapKey) === coordinator) alpha6WakeCoordinators.delete(mapKey)
              if (alpha6WakeBySession.get(targetSessionId) === coordinator) alpha6WakeBySession.delete(targetSessionId)
              // Native Inbox truth beats availability: row `accepted` but the
              // native message is gone means a crashed turn already claimed it.
              // Rebuilding would deliver a second wake; discard the stale row
              // instead (the durable Control request remains the work).
              if (recovered.reason === 'absent' && intent.status === 'accepted') {
                // The old native message was claimed by a dead turn. Clear the
                // stale intent, then rebuild ONCE from the durable ledger: the
                // still-actionable pending work gets exactly one NEW wake.
                await alpha6WakeIntents.forKey(intent.key).clear(intent.wakeId)
              }
              rebuild = true
            })
            if (!rebuild) continue
            // Windows (b)/(d): the native message is gone (claimed and consumed
            // by a crashed turn, or never delivered). Rebuild the wake from the
            // durable ledger in THIS boot; dispatch re-converges with any
            // concurrent notification through the same map + in-flight guard.
            // A sticky Stop outranks re-waking.
            let rebuiltWork = false
            if (!alpha6WakeCoordinators.has(mapKey) && alpha6DispatchWake !== undefined && alpha6Router !== undefined && controlRef.current !== undefined) {
              const current = controlRef.current
              const requests = (await current.readControlState(intent.key.rootSessionId)).requests
              const fresh = await collectAlpha6DelegableLegs({
                rootSessionId: intent.key.rootSessionId,
                reviewerInstanceId: intent.key.reviewerInstanceId,
                readRequests: async () => requests,
                reviewFacts: alpha6Wiring.ports.reviewCallFactsForAssignedOfficer,
                resolveCurrentReviewer: alpha6Wiring.ports.currentReviewerForTransfer,
                ...(alpha6Router === undefined ? {} : { route: alpha6Router.route }),
              })
              if (fresh.length > 0) {
                await alpha6DispatchWake({
                  rootSessionId: intent.key.rootSessionId,
                  reviewerInstanceId: intent.key.reviewerInstanceId,
                  targetSessionId,
                  currentLegIds: fresh.map((entry) => entry.requestId),
                })
                rebuiltWork = true
              }
            }
            if (!rebuiltWork) {
              // No fresh work and no live coordinator: drop the stale absent
              // row, but only after the Inbox positively confirms the message
              // is gone. Unreadable keeps it for the next boot; a concurrent
              // dispatch that delivered meanwhile is seen as a registered
              // coordinator and keeps its fresh row.
              await withAlpha6WakeLock(mapKey, async () => {
                if (alpha6WakeCoordinators.has(mapKey) || alpha6WakeBySession.has(targetSessionId)) return
                const inbox = live.reviewWakeInbox?.(targetSessionId)
                if (inbox === undefined) return
                await pruneAbsentReviewWakeRow({
                  store: alpha6WakeIntents.forKey(intent.key),
                  wakeId: intent.wakeId,
                  inbox,
                })
              })
            }
          }
        }
      : undefined
  const alpha6Router =
    alpha6Wiring.mode === 'alpha6'
      ? createAlpha6RootRouter({
          rootSessionId: rootSid,
          routing: alpha6Wiring.routing,
          leaderTemplateId: blueprint.leader.templateId,
          routingForRoot: alpha6Wiring.routingForRoot,
          control: {
            readControlState: async (rootSessionId) => {
              const current = controlRef.current
              if (current === undefined) throw new Error('Alpha.6 router read before the ControlService was constructed')
              return current.readControlState(rootSessionId)
            },
          },
          members: { list: (rootSessionId) => repos.memberInstances.list(rootSessionId) },
          fixedLeaderOrHumanCategory: ({ kind, rootSessionId, routing }) =>
            createAlpha6CategoryLookup()({
              rootSessionId: rootSessionId ?? rootSid,
              leg: { kind } as never,
              routing: routing ?? alpha6Wiring.routing,
            }),
        })
      : undefined
  const alpha6LeaderNotify =
    live.deliverRootControlNotification === undefined
      ? undefined
      : createLeaderControlNotifier({ deliver: live.deliverRootControlNotification })
  const alpha6RequestNotification =
    alpha6Wiring.mode === 'alpha6' && live.deliverReviewWake !== undefined
      ? createAlpha6RootControlNotifier({
          rootSessionId: rootSid,
          resolveCurrentReviewer: alpha6Wiring.ports.currentReviewerForTransfer,
          memberSession: async (requestRoot, instanceId) => repos.memberInstances.get(requestRoot, instanceId),
          deliver: (requestRoot, wake) =>
            live.deliverReviewWake === undefined
              ? Promise.reject(new Error('Alpha.6 wake seam disappeared after boot'))
              : live.deliverReviewWake({ rootSessionId: requestRoot, ...wake }),
          // Read the durable pending set lazily (the service exists after this
          // closure is built); the SAME trusted facts port filters every leg.
          readRequests: async (requestRoot) => {
            const current = controlRef.current
            if (current === undefined) return []
            return (await current.readControlState(requestRoot)).requests
          },
          reviewFacts: alpha6Wiring.ports.reviewCallFactsForAssignedOfficer,
          ...(alpha6Router === undefined ? {} : { route: alpha6Router.route }),
          // ISSUE #825 (round 136): a hold is never silent — durable fact +
          // Leader NOTICE before the notifier's typed refusal throws.
          onHold: (input) => recordReviewHold(input),
          ...(alpha6LeaderNotify === undefined
            ? {}
            : { notifyLeader: (request) => alpha6LeaderNotify.notifyLeaderRequest(request) }),
          ...(alpha6DispatchWake === undefined ? {} : { dispatchWake: alpha6DispatchWake }),
        })
      : undefined
  // A6-PR2c transfer events are the wake plane's only signal that a CASE'S
  // CURRENT LEG moved. Without this consumer the durable transfer is written
  // but its successor is never woken — the old reviewer's latch is correctly
  // retired, so the pending leg is left with no recipient at all. Re-read the
  // moved leg, then run it through the SAME trusted notifier/route used at
  // creation; the transfer route picks the Leader, never the former reviewer.
  // `human-current-leg` is re-read too, but its native-human route is a
  // deliberate no-op: human delivery is out of band via team.resolveControl,
  // and this consumer does not claim a Host human wake.
  const alpha6ReviewEventSink =
    alpha6RequestNotification !== undefined
      ? (event: ControlReviewEvent): void => {
          // ISSUE #861 (round 200): the TERMINAL side of the hold notice. A
          // hold is a one-shot transcript message; the decision that settles
          // the request wrote only a ledger row, so the Leader kept reading an
          // "ON HOLD" notice with no terminal counterpart. This branch closes
          // that loop WITHOUT touching the authority: the decision row is
          // already durable when the event fires, and this only tells the root
          // session about it. It is deliberately reachable when the request was
          // NOT held (no `review-held` fact) — then there is nothing to close.
          if (event.kind === 'decision-recorded') {
            void (async () => {
              if (live.deliverRootControlNotification === undefined) return
              const held = repos.ledger.list().some((entry) =>
                String(entry.factType) === 'review-held'
                && entry.rootSessionId === event.rootSessionId
                && entry.payload['requestId'] === event.requestId,
              )
              if (!held) return
              const current = controlRef.current
              if (current === undefined) return
              const state = await current.readControlState(event.rootSessionId)
              const record = state.requests.find((row) => row.requestId === event.requestId)
              if (record === undefined) return
              await live.deliverRootControlNotification({
                rootSessionId: event.rootSessionId,
                requestId: event.requestId,
                reviewStatusOnly: true,
                text: renderLeaderReviewHoldResolvedNotice({ request: record, decision: event.decision }),
              })
            })().catch((error: unknown) => {
              params.onNotificationFailure?.({
                requestId: event.requestId,
                kind: 'review-event-decision-recorded',
                error,
              })
            })
            return
          }
          if (event.kind !== 'current-leg-transferred' && event.kind !== 'human-current-leg') return
          void (async () => {
            const current = controlRef.current
            if (current === undefined) return
            const state = await current.readControlState(event.rootSessionId)
            const record = state.requests.find((row) => row.requestId === event.currentLegRequestId)
            if (record === undefined) return
            if (event.kind === 'current-leg-transferred' && live.deliverRootControlNotification !== undefined) {
              // ROUND 149 — a transfer must NOT reuse the creation-time notice.
              // `renderLeaderApprovalNotification` projects the REQUEST record,
              // which is identical before and after a transfer (its
              // `reviewAuthority` is the case's authority FLOOR, written at
              // creation), so re-notifying with it told the Leader nothing
              // about the handoff. Measured: the Leader left the handed-back
              // leg alone for 8 m 52 s. The transfer fact is the authority and
              // carries the actor/cause/reason, so render THOSE.
              await live.deliverRootControlNotification({
                rootSessionId: event.rootSessionId,
                requestId: event.currentLegRequestId,
                text: renderLeaderTransferNotification(record, event.transfer),
              })
              return
            }
            await alpha6RequestNotification.notifyLeaderRequest(record)
          })().catch((error: unknown) => {
            params.onNotificationFailure?.({
              requestId: event.currentLegRequestId,
              kind: `review-event-${event.kind}`,
              error,
            })
          })
        }
      : undefined
  const control = createControlService({
    ...(alpha6Wiring.mode === 'alpha6'
      ? { a6AbandonUndeterminedAllow: true, mountRootSessionId: rootSid }
      : {}),
    teamDomain: domain,
    blueprintCatalog: catalog,
    externalPolicyFacts,
    now,
    // ONLY the alpha6 mode contributes ports; `legacy` contributes nothing.
    ...(alpha6Wiring.mode === 'alpha6' ? alpha6Wiring.ports : {}),
    ...(alpha6ReviewEventSink === undefined ? {} : { reviewEvents: alpha6ReviewEventSink }),
    ...(params.onNotificationFailure !== undefined
      ? { onNotificationFailure: params.onNotificationFailure }
      : {}),
    ...(alpha6RequestNotification !== undefined
      ? { requestNotification: alpha6RequestNotification }
      : live.deliverRootControlNotification !== undefined
        ? {
            requestNotification: createLeaderControlNotifier({
              deliver: live.deliverRootControlNotification,
            }),
          }
        : {}),
    // A4-PR7 Task 7.0 (ADR A1-14): the recheck port, present exactly when this
    // process has an authority-ceiling reader at all. Without it the guard
    // cannot confirm a v3 operation approval and refuses with
    // `authority-undetermined` — the fail-closed direction, never a default
    // "covered" (see `ControlAuthorityRecheckPort`'s contract).
    ...(permissionAuthorityCeiling === undefined
      ? {}
      : {
          authorityRevalidation: createControlAuthorityRevalidation({
            // The reader is the ONE operation-side authority adapter over the
            // injected authority-ceiling port (the same adapter the permission
            // plane used to carry); Control rechecks the persisted authority
            // point through it at consumption, with zero consumption on a
            // refusal.
            operationApprovalFacts: createOperationApprovalFactsReader({
              ceiling: async (teamSessionId, memberInstanceId, actor) =>
                permissionAuthorityCeiling(teamSessionId, memberInstanceId, actor),
            }),
          }),
        }),
  })
  // Fill the late-bound Alpha.6 control reader immediately — the ports above
  // captured the binding, not this service value.
  controlRef.current = control
  // A6 (alpha.2 plan §11): publish the fully-constructed control service to
  // the shared ref the glue's setup callback reads LAZILY (the teamToolsRef
  // pattern — filled during construction, the entry calls boot() only after,
  // so every agentSetup sees a constructed service; a permissions template
  // with an unfilled ref fails closed at setup time).
  controlServiceRef.current = control

  // --- A24 the messaging coordinator ----------------------------------------------------------
  const messaging = createMessagingCoordinator({
    teamRuntime: runtime,
    teamDomain: domain,
    sessionInput: live.sessionInput,
    now,
  })

  // --- A26 the activity ledger ------------------------------------------------------------------
  const activity = createActivityLedger({
    teamDomain: domain,
    runtime,
    now,
    teamLocks: coordination.chains,
  })

  // --- A27 the fork reconciliation ----------------------------------------------------------------
  const forkPort = createTeamDomainForkPort(repos)

  // BQ-18 (P8-S7-R4 W3): the read-only fork reconciliation state. Every
  // read goes through the TeamDomain SYNC repository getters (zero
  // writes; the write path stays the unchanged `reconcile` above). The
  // exact state vocabulary (plan BQ-18): ordinary / root-fork-reconciled /
  // root-fork-recovering / member-fork-ordinary / integrity-conflict.
  const forkDescribe = (parentSessionId: string, childSessionId: string): ForkDescribeState => {
    const childBinding = repos.sessionBindings.get(childSessionId)
    const childRecord = repos.teamSessions.get(childSessionId)
    const parentBinding = repos.sessionBindings.get(parentSessionId)

    // Integrity conflicts FIRST — a corrupted durable state must never be
    // reported as an ordinary state:
    if (childBinding !== undefined && childBinding.kind === 'team-root' && childRecord === undefined) {
      return {
        parentSessionId,
        childSessionId,
        state: 'integrity-conflict',
        details: { conflict: 'binding-without-record' },
      }
    }
    if (childRecord !== undefined) {
      if (parentBinding !== undefined && parentBinding.kind === 'team-root') {
        const parentRecord = repos.teamSessions.get(parentSessionId)
        if (parentRecord === undefined) {
          return {
            parentSessionId,
            childSessionId,
            state: 'integrity-conflict',
            details: { conflict: 'parent-binding-without-record' },
          }
        }
        // BQ-04/Q02: a root fork must pin the SAME immutable Blueprint
        // snapshot as the parent (invariant 10).
        if (!sameSnapshotRef(childRecord.blueprint, parentRecord.blueprint)) {
          return {
            parentSessionId,
            childSessionId,
            state: 'integrity-conflict',
            details: {
              conflict: 'blueprint-mismatch',
              parent: {
                blueprintId: parentRecord.blueprint.blueprintId,
                revision: parentRecord.blueprint.revision,
                contentHash: parentRecord.blueprint.contentHash,
              },
              child: {
                blueprintId: childRecord.blueprint.blueprintId,
                revision: childRecord.blueprint.revision,
                contentHash: childRecord.blueprint.contentHash,
              },
            },
          }
        }
      }
      if (childBinding !== undefined && childBinding.kind === 'team-root') {
        const memberCount = repos.memberInstances.list(childSessionId).length
        if (memberCount > 0) {
          return {
            parentSessionId,
            childSessionId,
            state: 'integrity-conflict',
            details: { conflict: 'reconciled-child-carries-members', memberCount },
          }
        }
        // Fully settled: the record AND the binding exist, memberless
        // (durableWrites 2/2 of the reconciler).
        return {
          parentSessionId,
          childSessionId,
          state: 'root-fork-reconciled',
          details: { memberCount: 0, durableWrites: 2 },
        }
      }
      // Record present WITHOUT the binding: the reconciler's crash window
      // (durableWrites 1/2 — record written, binding still pending).
      return {
        parentSessionId,
        childSessionId,
        state: 'root-fork-recovering',
        details: { phase: 'record-only', durableWrites: 1 },
      }
    }
    if (parentBinding !== undefined && parentBinding.kind === 'team-root') {
      // The parent is a team root and the child carries nothing yet: the
      // fork sidecar has not been reconciled (the lazy pending operation).
      return {
        parentSessionId,
        childSessionId,
        state: 'root-fork-recovering',
        details: { phase: 'not-reconciled' },
      }
    }
    if (childBinding !== undefined && childBinding.kind === 'team-member') {
      // A forked member child stays an unbound ordinary session (BQ-01:
      // zero Team-state writes) — the binding row records where it came
      // from, nothing more.
      return {
        parentSessionId,
        childSessionId,
        state: 'member-fork-ordinary',
        details: {
          rootSessionId: childBinding.rootSessionId,
          instanceId: childBinding.instanceId,
        },
      }
    }
    return { parentSessionId, childSessionId, state: 'ordinary', details: {} }
  }

  const fork = {
    reconcile: (input: ForkReconciliationInput): Promise<ForkReconciliationResult> =>
      reconcileForkSidecar(input, { teamDomain: forkPort, now }),
    /** BQ-18 — the read-only fork reconciliation state (P8-S7-R4 W3). */
    describe: (input: ForkDescribeInput): ForkDescribeState =>
      forkDescribe(input.parentSessionId, input.childSessionId),
  }

  // --- A28 the handoff service (production wiring — P8-S7-R4) ---------------------------------------
  // The DSH public `sessionQuery` service is resolved LAZILY (at handoff
  // use time, never at construction time): the registration order at root
  // construction is never assumed, and a handoff is user-triggered — by
  // the time one runs, the service is registered. Absence at use time
  // fails closed (the S5A boot world and every test world without the
  // service keep the documented fail-closed behavior).
  const resolveSessionQuery = (): SessionQueryPort | undefined => {
    const accessor = getSessionQuery
    if (accessor === undefined) return undefined
    const candidate = accessor()
    if (typeof candidate !== 'object' || candidate === null) return undefined
    const maybe = candidate as { readSurface?: unknown }
    if (typeof maybe.readSurface !== 'function') return undefined
    return candidate as SessionQueryPort
  }
  const requireSessionQuery = (): SessionQueryPort => {
    const query = resolveSessionQuery()
    if (query === undefined) {
      throw new TeamPluginError(
        'TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE',
        'the DSH public "sessionQuery" service is not registered in this process (the boot/test world does not perform handoffs)',
      )
    }
    return query
  }

  // --- T12-B6 — the ONE formal create-and-start primitive (plan §7-B4) ----
  // BOTH the production `create` boot phase and the handoff target
  // creation run through this single primitive: the canonical fresh-root
  // binding (durable TeamSession + team-root binding + honest-v2 Leader
  // mint) and, ONLY for a with-context handoff, the target Root Agent
  // start plus the frozen-context acceptance through the real Agent
  // input/context seam. The boot create passes no initialContext (the
  // live layer's one-shot `boot()` owns the boot-time root agent); the
  // handoff passes the frozen HandoffContext (at-least-once delivery,
  // deduped by contextToken in the target). There is NO second Team
  // runtime for the handoff: the target is a plain fresh-bound team
  // root of THIS row's domain.
  /**
   * T12-B6 — the with-context fail-closed preflight: a handoff carrying
   * a frozen context requires the live glue to provide BOTH the target
   * Root Agent creation and the context delivery seam. Runs BEFORE any
   * durable mutation (a failed preflight leaves no partial team).
   */
  const requireHandoffAgentPorts = (): {
    readonly start: (rootSessionId: string) => Promise<void>
    readonly deliver: (input: {
      readonly rootSessionId: string
      readonly contextToken: string
      readonly text: string
    }) => Promise<void>
  } => {
    const start = live.createRootAgent
    const deliver = live.deliverRootContext
    if (start === undefined || deliver === undefined) {
      throw new TeamPluginError(
        TEAM_PLUGIN_ERROR_CODES.TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE,
        'a handoff with a frozen context requires the live glue to create the target Root Agent and accept the context through the real Agent input/context seam (the createRootAgent / deliverRootContext ports); this glue does not provide them — failing closed before any durable effect',
      )
    }
    return { start, deliver }
  }

  /**
   * A4-PR6 review round 1 (BLOCKER 1) — the gate for the NON-WIRE start
   * entrances this file owns: the handoff target start (the with-handoff
   * operation ALWAYS carries the frozen context, so it reaches
   * `createAndStartTeam` and calls the target Root Agent start — the
   * SAME `live.createRootAgent` entry the gated wire path uses) and the
   * production boot (create and resume). Before this closure those
   * entrances started Teams WITHOUT consulting the governance gate.
   * Same service port the wire sites use (`params.governanceWarning`,
   * assembled by host.ts), same per-entry method (`checkStart` for a
   * create, `checkEnsureRootLive` for the resume), same
   * `governanceStartRefusal` mapping — the arms are wire-identical to
   * the `team.create` refusals (shared mapper, no drift). An absent port
   * is the disclosed-ungated world (test/simulator roots; the production
   * host always supplies it). The closure runs EXACTLY ONCE per start
   * entrance: `runGate` mints a durable observation on every
   * non-consistent pass, so a second consultation per operation would
   * inflate observation counts (the law the 6.A suites pin).
   */
  const startGovernanceGate = async (
    method: string,
    teamSessionId: string,
    entry: 'create' | 'resume',
  ): Promise<void> => {
    const service = params.governanceWarning
    if (service === undefined) return
    const outcome: GovernanceStartOutcome =
      entry === 'create'
        ? await service.checkStart(teamSessionId)
        : await service.checkEnsureRootLive(teamSessionId)
    if (outcome.status === 'open') return
    throw governanceStartRefusal(method, outcome)
  }

  /**
   * T12-B6 (plan §7-B4) — the ONE formal team-create-and-start entry:
   * the canonical fresh-root binding, then THE governance start gate
   * (A4-PR6 review round 1; the follow-up run moved it from before the
   * mint to AFTER it — the governance documents resolve through the
   * addressed team's TeamSession row + bound snapshot, so a pre-mint
   * gate could only ever read `unreadable`; the wire lane already
   * pinned post-bind, pre-start), then — only when `initialContext` is
   * present — the target Root Agent start (create-or-ensure, idempotent
   * per rootSessionId) and the frozen-context acceptance through the
   * real Agent input/context seam (at-least-once, the contextToken is
   * the explicit request identity the target dedupes on). A with-context
   * handoff is COMPLETE only after both succeeded. A refused start
   * leaves the minted binding NOT LIVE — the same durable residue the
   * refused wire `team.create` leaves (W1/W3 pin both) — and starts
   * nothing; every re-drive re-runs the SAME gate.
   */
  const createAndStartTeam = async (input: {
    readonly rootSessionId: FreshRootBindingInput['rootSessionId']
    readonly blueprint: FreshRootBindingInput['blueprint']
    readonly generation: number
    readonly defaultWorkspace?: string
    readonly initialContext?: HandoffContext
    /** Which entrance opened this start (typed-refusal `method` prefix). */
    readonly gateMethod: string
    /**
     * ISSUE #825 (round 136) — whether this entrance owns the Officer
     * provisioning. The production BOOT create passes `false`: it admits the
     * Officer AFTER `live.boot()` so an admission failure is inside the
     * fresh-first-boot rollback boundary. The handoff entrances keep the
     * default (`true`).
     */
    readonly provisionOfficer?: boolean
  }): Promise<TeamCreationOutcome> => {
    // Fail closed BEFORE the Root Agent start: the gate runs on the
    // DURABLE state of the addressed team (post-bind — the governance
    // documents resolve through the TeamSession row + its bound
    // snapshot, so a gate placed before the mint could only ever read
    // `unreadable`; review round 1 fix-1 follow-up aligned this entry
    // with the wire law the s6 lane pins: post durable bind, pre root
    // start). A refusal therefore leaves the minted binding NOT LIVE —
    // the same durable residue a refused wire `team.create` leaves —
    // and starts nothing; a retry re-drives the SAME gate.
    const context = input.initialContext
    const ports = context !== undefined ? requireHandoffAgentPorts() : undefined
    const result = await rootBinding.bindFresh({
      rootSessionId: input.rootSessionId,
      blueprint: input.blueprint,
      generation: input.generation,
      ...(input.defaultWorkspace !== undefined
        ? { defaultWorkspace: input.defaultWorkspace }
        : {}),
    })
    const rootSessionId = result.durable?.teamSession.rootSessionId
    if (rootSessionId === undefined) {
      throw new TeamPluginError(
        TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_CREATE_FAILED,
        `the fresh binding of root "${String(input.rootSessionId)}" reported no durable state`,
      )
    }
    // A4-PR7 Task 7.2 — the VERSION gate first, THEN the governance gate. The
    // order is the law, not a style choice: the governance leg reads the Team's
    // v3 authority documents, and on a bound document this build will not run
    // they do not exist — the leg would report a document fault as a governance
    // fault and hand the operator an acknowledgement to sign for a migration.
    // Post-fresh-root-commit (the row exists, so the bound document is the row's)
    // and pre-`ports.start`/pre-`live.boot`: a refusal leaves the row NOT LIVE
    // with zero agent creation, and the next entry re-runs this same check.
    requireBoundBlueprintStartable(input.gateMethod, rootSessionId)
    await startGovernanceGate(input.gateMethod, rootSessionId, 'create')
    if (context !== undefined && ports !== undefined) {
      await ports.start(rootSessionId)
      await ports.deliver({
        rootSessionId,
        contextToken: context.contextToken,
        text: handoffContextText(context),
      })
    }
    // ISSUE #825 (round 136): a handoff-created Team is a CREATION — the
    // authored Officer is admitted here (strict: a Team whose declared
    // reviewer cannot be admitted must not be reported as created). The boot
    // entrance defers to its post-`live.boot()` admission (rollback boundary).
    if (input.provisionOfficer !== false) {
      await ensureReviewOfficer(rootSessionId, { strict: true })
    }
    return { teamSessionId: rootSessionId, rootSessionId }
  }

  // The handoff team creation (W1/BQ-16; T12-B6 re-routed through the
  // shared create-and-start primitive above): it reuses the SAME
  // fresh-root binding path the `team.create` entry drives — mint the
  // new root B DETERMINISTICALLY from the stable intentToken, pre-put
  // the TeamSession record with the handoff source provenance attached
  // (with-handoff only), then run the standard fresh binding (record
  // match-check, binding row, leader mint). The idempotency contract
  // (re-drive with the same intentToken) lands on `bindFreshTeamRoot`'s
  // existing-record branch — no re-put, no duplicate.
  const createHandoffTeam = async (intent: HandoffTeamIntent): Promise<TeamCreationOutcome> => {
    // The v1 CLOSED remote params carry no blueprint field on
    // handoff.create: the new team pins THIS row's bound blueprint
    // (single-blueprint row; the `staged` record stays opaque here).
    const snapshot = boundSnapshot()
    const minted = parseRootSessionId(
      `session-handoff-${sha256Hex(canonicalJsonStringify({ intentToken: intent.intentToken })).slice(0, 40)}`,
    )
    const context = intent.context
    // T12-B6 — the with-context fail-closed preflight BEFORE the
    // pre-put (no partial durable record when the glue cannot start the
    // target agent); the shared primitive re-checks after the pre-put.
    if (context !== undefined) {
      requireHandoffAgentPorts()
    }
    // pre-alpha3 W3-B (review fix F6, guide §6): the creation preflight
    // BEFORE the pre-freeze — the handoff mints its TeamSession record
    // DIRECTLY (the pre-put below), so a non-proceed outcome must refuse
    // BEFORE that durable row exists (zero durable effect: no record, no
    // binding, no leader, no fact). The bound blueprint is THIS row's
    // (single-blueprint row — `snapshot` above). Production path only
    // (the helper is a no-op without the requirement-facts authority).
    await enforceCreationPreflight({
      rootSessionId: minted,
      blueprint: snapshot,
      generation: 1,
    })
    // BP6 (issue #2 blueprint-loading, plan §10): the pre-freeze BEFORE
    // the pre-put — the handoff mints its TeamSession record DIRECTLY
    // (the pre-put below), so the barrier lands here, not only in the
    // bindFresh wrapper the shared primitive reuses (which re-runs the
    // freeze idempotently — same hash, no second row).
    if (blueprintAuthority !== undefined) {
      await blueprintAuthority.freezeSnapshot(snapshot)
    }
    const existing = repos.teamSessions.get(minted)
    if (existing === undefined) {
      await repos.teamSessions.put({
        rootSessionId: minted,
        blueprint: snapshot,
        // With-handoff: the stable per-operation capture stamp keeps a
        // re-drive put identical-bytes (the idempotency contract);
        // without-handoff uses the root clock (a re-drive then hits the
        // existing-record branch and never re-puts).
        createdAt: intent.handoff !== undefined ? intent.handoff.capturedAt : now(),
        generation: 1,
        // P9-S8 (F1-lite v2) — this pre-put IS the durable record identity:
        // `bindFreshTeamRoot`'s existing-record branch matches blueprint +
        // generation only and keeps the row as-is, so the workspace
        // inheritance the create-and-start primitive forwards to the binding
        // lands on THIS row. Without it the created team's projection fold
        // cannot resolve the leader's effective workspace (member row carries
        // no workspace AND the team carries no defaultWorkspace) and fails
        // closed (service-level ProjectionError → remote untyped-error).
        ...(config.defaultWorkspace !== undefined
          ? { defaultWorkspace: config.defaultWorkspace }
          : {}),
        ...(intent.handoff !== undefined
          ? { handoffSourceSessionId: parseSessionId(intent.handoff.sourceSessionId) }
          : {}),
      })
    } else if (
      !sameSnapshotRef(existing.blueprint, snapshot) ||
      existing.generation !== 1
    ) {
      // A pre-existing record that is not THIS creation's record: a stable
      // identity collision, not a re-drive.
      throw new TeamPluginError(
        TEAM_PLUGIN_ERROR_CODES.TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE,
        `handoff intent "${intent.intentToken}" mints root "${String(minted)}", which already carries an incompatible TeamSession record (stable identity collision — not a re-drive)`,
      )
    }
    // T12-B6 — the shared formal primitive: the standard fresh binding,
    // then (with-context only) the target Root Agent start + the
    // frozen-context acceptance through the real Agent input/context
    // seam (at-least-once, deduped by contextToken in the target).
    // A4-PR6 review round 1 (BLOCKER 1): the primitive now gates the
    // start FIRST — this entrance (`handoff.create`) was the review's
    // bypass: the with-handoff operation always carries the context, so
    // it always reaches the target start port.
    return createAndStartTeam({
      rootSessionId: minted,
      blueprint: snapshot,
      generation: 1,
      gateMethod: 'handoff.create',
      // P9-S8 — the created team inherits the host default workspace (the
      // boot create passes it too; without it the created team's projection
      // fold cannot resolve the leader's effective workspace and fails
      // closed).
      ...(config.defaultWorkspace !== undefined
        ? { defaultWorkspace: config.defaultWorkspace }
        : {}),
      initialContext: context,
    })
  }

  const handoff = createHandoffService({
    sourceSurface: {
      // Stage 1: the EXACTLY-ONE canonical surface freeze through the DSH
      // public session-read authority (./handoff-surface.js).
      readCanonicalSurface: (sourceSessionId) =>
        readCanonicalSourceSurface(requireSessionQuery(), sourceSessionId),
    },
    summarizer: {
      // Stage 2: the one-shot NON-MODEL deterministic digest (pure — the
      // same frozen surface always yields the same summary).
      summarize: (surface) => Promise.resolve(summarizeSourceSurface(surface)),
    },
    teamCreation: {
      // Stage 4: the new Root B through the existing fresh-root binding
      // (the team.create creation entry's binding) with the handoff as the
      // new team's source provenance.
      createTeam: (intent) => createHandoffTeam(intent),
    },
    clock: now,
  })

  // BQ-17 (P8-S7-R4 W2): the handoff state/provenance read surface — the
  // service's in-memory operation view (source Session provenance,
  // snapshot/summary status, failure choices/state, created Team identity)
  // joined with the durable provenance of the created team (the
  // `handoffSourceSessionId` record field — TeamDomain is the sole durable
  // authority, invariant 41).
  const handoffRead = {
    describe(input: HandoffDescribeInput): HandoffDescribeState {
      const view: HandoffOperationView = handoff.describeOperation(
        input.sourceSessionId,
        input.requestToken,
      )
      const createdTeamId = view.team === null ? undefined : view.team.rootSessionId
      const record =
        createdTeamId === undefined ? undefined : repos.teamSessions.get(createdTeamId)
      const createdTeam =
        view.team === null || record === undefined
          ? undefined
          : {
              teamSessionId: view.team.teamSessionId,
              rootSessionId: view.team.rootSessionId,
              ...(record.handoffSourceSessionId !== undefined
                ? { handoffSourceSessionId: record.handoffSourceSessionId }
                : {}),
            }
      return {
        sourceSessionId: view.sourceSessionId,
        requestToken: view.requestToken,
        known: view.known,
        snapshotStatus: view.snapshotStatus,
        state: view.state,
        ...(createdTeam !== undefined ? { createdTeam } : {}),
      }
    },
  }

  // --- A29 the legacy read-only session reader -----------------------------------------------------
  // The production ENTRY loads the frozen reader's emitted JS by computed
  // URL (packages/legacy is compiled separately — noCheck — because its
  // pre-existing type errors must never surface in this program); the root
  // consumes that function through this injected port typed by the frozen
  // surface snapshot (./legacy-surface.js).
  const legacy = {
    inspect: legacyInspect,
  }

  // --- A22 + A23 the mutation service + the governance override admission -------------------------
  // The production PolicyReader (the bound-snapshot static authority) is
  // constructed ABOVE the activation provider (the A16 section) so the
  // provider / router / projection / glue all consume the SAME reader
  // instance (pre-alpha3 PR-B: the canonical read plane's static layer).
  const defaultOverrideStore: OverrideStorePort = {
    list: (rootSessionId) =>
      Promise.resolve(repos.overrides.list(rootSessionId) as readonly OverrideRecordView[]),
    put: (record) => repos.overrides.put(record),
  }
  // Named so the A31 remote PolicyState port can read the durable
  // transition rows (policyState.get) from the same store the authority
  // writes (policyState.set flows through the governance authority only).
  // R2-1 + pre-alpha3 PR-A: the transitions lane of that store is
  // DURABLE — the `ledger` fact rows of the OPENED TeamDomain (the
  // existing storage authority the mutation plane already uses for its
  // durable homes); every other lane keeps the S5A documented ephemeral
  // wiring. The COMMIT is owned by the governance mutation authority
  // (commit-before-ack — it writes the durable row before the ack and
  // only then appends to this cache); the production `boot()` preloads
  // the durable rows into the cache before the live flow (module:
  // ./durable-mutation-store.js).
  const durableMutation = createDurableMutationStore(
    createEphemeralMutationStore(),
    repos,
    rootSid,
    now,
  )
  const mutationStore = durableMutation.store
  // --- pre-alpha3 PR4 the permission lane of the ONE governance authority --
  // The deps of `mutatePermission` (PR3): the PR1 persistence-only overlay
  // port + the runtime containment predicate. Constructed BEFORE the
  // governance service because the service takes them at construction; the
  // durable append stays inside the service (ADR §2), and the plane below is
  // built AFTER it (its write entries need the service).
  // ROUND 7 (parent BLOCK-1): ONE leader-aware lifecycle reader feeds BOTH
  // positions of the SAME lifecycle law — the mutation lane's caller-side
  // pre-check and the governance service's IN-SECTION revalidation (the
  // post-await position inside the serialized chain). Not two gates.
  const permissionLifecycleReader = createMemberLifecycleReader(
    repos.memberInstances,
    repos.teamSessions,
  )
  const permissionGovernanceLane =
    permissionOverlay === undefined
      ? undefined
      : createPermissionGovernanceLane({
          overlay: permissionOverlay,
          targetGuard: (teamSessionId, memberInstanceId) =>
            assertPermissionMutationTarget(
              permissionLifecycleReader,
              teamSessionId,
              memberInstanceId,
              'mutate the permission overlay of',
            ),
          // A4-PR5 (review item 6): the SAME owner's decider — the guard's
          // refusals are exactly the lifecycle law's typed errors; anything
          // else thrown from the guard stack is a FAULT and the governance
          // service must propagate it, never reinterpret it as stale.
          isLifecycleRefusal: (error: unknown) => error instanceof PermissionLifecycleError,
          ...(fsContainsKeys === undefined ? {} : { fsContainsKeys }),
          // Round 3 (BLOCK-1) / round 4 (addressed-team + X1 ceiling): the
          // fact readers pass through VERBATIM — this factory neither
          // synthesizes nor withholds them (absent = the kernel's distinct
          // UNKNOWN / zero-envelope / no-ceiling postures).
          ...(permissionStaticLayers === undefined ? {} : { staticLayers: permissionStaticLayers }),
          ...(permissionEnvelope === undefined ? {} : { permissionEnvelope }),
          ...(permissionAuthorityCeiling === undefined ? {} : { authorityCeiling: permissionAuthorityCeiling }),
        })

  // A4-PR5: the durable proposal lane. The store rides `repos.ledger`
  // (proposals are ledger rows — one durable store, one durability order
  // with every other team fact); the approval port is the LATE-BOUND
  // adapter over the shared `controlServiceRef` — the same ref pattern
  // `boot()` uses for every control consumer — so construction order never
  // matters, and a boot whose ref stays empty leaves the approval lane
  // UNWIRED: every rise answers PR2's typed refusal byte-identically (the
  // service probes `wired()` per call, not once).
  const governanceProposals = createGovernanceProposalStore({
    ledger: repos.ledger as never,
    now,
  })
  // The ref cast states the structural fact: the FULL control service
  // implements the narrow 3-method approval port (the port is exactly the
  // slice the mutation lane may call — request/lookup/read, no decision
  // entrance: a mutation surface that could DECIDE approvals would be a
  // second authority path, refused by construction).
  const permissionApprovalPort = lateBoundPermissionMutationApprovalPort(
    controlServiceRef as unknown as { current: PermissionMutationApprovalPort | undefined },
  )

  const mutation = {
    // R2-1: the durable-backed store is exposed on the root surface (an
    // additive read-side seam): the remote policyState surface, the
    // projection read-port dep, and the C1 three-way-agreement verification
    // all read the transitions lane through this single authoritative
    // cache (the process-local lanes keep their documented ephemeral
    // semantics — see ./durable-mutation-store.js).
    store: mutationStore,
    // pre-alpha3 PR-A (ADR-03): the SINGLE production governance mutation
    // authority — the one write path for the durable `overrides` + the
    // PolicyState transitions, serialized on the shared per-team chain,
    // committed durably BEFORE the ack. The old forked surfaces (the
    // remote-side admission glue + direct reset delete + the production
    // MutationService instance) are demoted: `persistGovernanceOverride`
    // is a persistence primitive, `MutationService` stays a pure kernel
    // of the P7-T2 test worlds — neither is a production authority.
    governance: createGovernanceMutationService({
      // The shared per-team operation chain (P8-S5B coordinator — the
      // ONE per-team serialization seam the production root already uses
      // for every team-mutating operation).
      chain: coordination,
      // The durable `overrides` repository (the team_domain store).
      overrides: defaultOverrideStore,
      // pre-alpha3 PR-B (plan §B.2): the transition read seam — the READ
      // is the durable ledger rows in commit order (the production
      // decision read no longer consumes the process-local cache); the
      // APPEND mirrors into the durable-mutation-store's process-local
      // lane (commit-before-ack is unchanged: the durable row is written
      // first, the mirror second).
      transitions: {
        listTransitions: (rootSessionId) =>
          listDurablePolicyStateTransitions(repos, rootSessionId as TeamSessionId),
        appendTransition: (rootSessionId, transition) =>
          mutationStore.appendTransition(rootSessionId as TeamSessionId, transition),
      },
      // The durable transition commit (commit-before-ack). The row is
      // stamped with the ADDRESSED root the governance service targets
      // (the port threads it through) — NOT this production root's own
      // `rootSid`: the durable read (listDurablePolicyStateTransitions) is
      // root-keyed to the addressed TeamSession, so stamping the row root
      // would make the committed state invisible to the addressed team and
      // leak it to this root (the C3 host-smoke finding — the override
      // lane already stamps its addressed root, service.ts:266/283).
      transitionCommit: {
        commit: (rootSessionId, transition) =>
          writePolicyStateTransitionRow(
            repos.ledger,
            rootSessionId,
            transition,
            now,
          ),
      },
      // The static policy facts (the bound blueprint envelope / template
      // policy / the external hard facts — the same reader the resolution
      // side reads).
      policy: policyReader,
      // The registered member roster (the leader envelope intersection
      // reads the durable member-instances rows). The LEADER row is
      // excluded: the frozen P7-T2 envelope semantics intersect over the
      // registered MEMBERS ("no member registered -> skip"), and the
      // leader is a distinct instance, never a member (excluding it keeps
      // a leader-only team on the documented skip path).
      registeredMembers: (root) =>
        Promise.resolve(
          repos.memberInstances
            .list(root)
            .filter((row) => row.instanceId !== LEADER_INSTANCE_ID)
            .map((row) => createMemberIdentity(row.rootSessionId, row.instanceId)),
        ),
      // The bound blueprint's closed PolicyState set (default + the
      // declared states, declaration order) — read per addressed root
      // through the per-root bound-snapshot resolver (the production
      // three-case contract of bound-blueprint.ts: a row WITH a bound
      // ref NEVER consults the row anchor — an unresolvable / hash-
      // inconsistent ref fails typed inside this dep; a no-ref
      // pre-repair legacy row IS the row anchor by definition — the
      // documented legacy binding, not a fallback to a different
      // blueprint).
      policyStates: (root) => [
        DEFAULT_POLICY_STATE_ID,
        ...boundBlueprintFor(root).policyStates.map((state) => state.id),
      ],
      now,
      // pre-alpha3 PR4: the permission-mutation lane of this SAME authority
      // (ADR §1/§2 — there is no second writer of the overlay; absent the
      // port the lane is absent and the method refuses typed).
      ...(permissionGovernanceLane === undefined
        ? {}
        : { permissionLane: permissionGovernanceLane }),
      // A4-PR5: the durable proposal store + the approval port (both inert
      // while the permission lane above is absent — the service's own
      // probe requires lane + ceiling reader + store + port together;
      // either half missing is PR2's typed refusal, byte-identical).
      proposals: governanceProposals,
      approval: permissionApprovalPort,
    }),
    resolveDurableModelSelection,
    resolveDurableMcpFacet,
  }

  // --- alpha.3 PR5 the post-COMMIT permission-change notification emitter --
  // Emission at the GOVERNANCE-MUTATION completion point: the decoration
  // below is the ONLY view of `mutation.governance` downstream consumers
  // receive (the lifecycle plane, the remote port and the tools adapter
  // all read the property after this point), so every path that commits a
  // permission overlay snapshot — entry grant/revoke via the plane, the
  // remote `override.mutatePermission`, the tool adapter, a rule change at
  // restore time — emits EXACTLY ONE notification per `{ changed: true }`
  // result, AFTER the service's own commit-before-ack. This is AWARENESS,
  // never an authorization source (ADR §9): its only inputs are the
  // committed snapshot and the glue's READ-ONLY receipt surface, and no
  // outcome, ordering or timing of a notification feeds an ack, a
  // decision, or any read path (the emitter is fire-and-forget —
  // `detachPermissionNotice` — so a slow, faulting or never-settling
  // delivery cannot delay, reorder or alter a committed ack). Delivery
  // semantics are the binding module's, pinned by its specs: the SYNCHRONOUS
  // receipt gate (closing / exact owned live handle / lifecycle /
  // `status === 'running'`), PUBLIC `Agent.inject` ONLY (never a wake;
  // plugin-owned producer source `plugin:dsh-agent-team`, never human
  // attribution), at most one attempt, drops terminal, host durable-inbox
  // parking used AS-IS. A root assembled WITHOUT the glue receipt seam
  // (a factory/test root) or without the overlay port gets NO emitter:
  // zero delivery, behavior identical to the pre-splice tree.
  const permissionNoticeSource = live.permissionNoticeReceipt
  const permissionNoticeEmitter =
    permissionOverlay === undefined || permissionNoticeSource === undefined
      ? undefined
      : (() => {
          const binding = createPermissionDeliveryBinding({
            closing: () => permissionNoticeSource.closing(),
            liveHandle: (identity) => permissionNoticeSource.liveHandle(identity),
            // The SAME shared lifecycle facts the governance lane's
            // caller-side pre-check reads (one lifecycle law), re-read at
            // RECEIPT — and only to suppress delivery to a member whose
            // lifecycle left the active set (ARCHIVED / DISPOSED / unknown
            // never receive; CREATED / RUNNING / SETTLED stay delivery-
            // eligible). Delivery-eligible does NOT mean deliverable: the
            // injection itself happens ONLY when the ACTUAL live agent
            // status is running — an IDLE target DROPS at the receipt gate
            // and is never parked, queued or woken (parking exists only
            // for an inject the running host ACCEPTED into its inbox).
            // This is a delivery
            // gate, never a decision input: a refusal here refuses a
            // NOTIFICATION, never a mutation.
            lifecycleActive: (identity) => {
              const state = permissionLifecycleReader.readLifecycle(
                identity.teamSessionId,
                identity.memberInstanceId,
              )
              return state === 'CREATED' || state === 'RUNNING' || state === 'SETTLED'
            },
          })
          const notifier = createPermissionChangeNotifier({
            authority: {
              latest: async (identity) => await permissionOverlay.latest(identity),
            },
            liveness: {
              // The ADVISORY park-prevention hint only (an async read
              // ahead of the synchronous gate): it labels outcomes and
              // never wakes, queues or decides.
              async status(identity) {
                const handle = permissionNoticeSource.liveHandle(identity)
                if (handle === undefined) return 'unknown'
                return handle.agent.status === 'running' ? 'active' : 'idle'
              },
            },
            deliver: createPermissionDeliveryAdapter(binding),
          })
          return (snapshot: PermissionOverlaySnapshot): void => {
            detachPermissionNotice(() => notifier.notifyPermissionCommit(snapshot))
          }
        })()
  // alpha.3 PR5 (ROOT BLOCK-1): the production permission overlay READ
  // projection — the append-NARROWED seam over the SAME shared durable
  // overlay port (the writer stays the governance lane; this surface has
  // no `append` member even by type). It feeds ONLY the remote
  // `override.getPermission` read below; it is never consulted by the
  // decision plane, the pre-execute gate, kernel authorize, the delivery
  // gate or any wake path (ADR §9 — a read that never authorizes).
  const permissionReadProjection =
    permissionOverlay === undefined
      ? undefined
      : createPermissionReadProjection({
          overlay: {
            latest: async (identity) => await permissionOverlay.latest(identity),
            history: async (identity) => await permissionOverlay.history(identity),
          },
        })
  if (permissionOverlay !== undefined) {
    const governanceAuthority = mutation.governance
    mutation.governance = Object.freeze({
      ...governanceAuthority,
      async mutatePermission(args: Parameters<typeof governanceAuthority.mutatePermission>[0]) {
        const result = await governanceAuthority.mutatePermission(args)
        if (result.changed) {
          await rotateMemberTerminals(permissionOverlay, result.snapshot.identity)
          if (permissionNoticeEmitter !== undefined) permissionNoticeEmitter(result.snapshot)
        }
        return result
      },
    })
  }

  // --- pre-alpha3 PR4 the permission LIFECYCLE planes (plan PR4) ----------
  // The write entries (grant / revoke / restore) ride `mutation.governance`
  // and the EXISTING lifecycle service; the decision plane reads the same
  // overlay authority behind the ADR §8 gate. `restore` threads the ONE
  // lifecycle path (ARCHIVED -> SETTLED, one durable commit, zero live
  // contact) — the lane performs no transition of its own and writes no
  // permission snapshot for a pure restore (a genuine rule change at restore
  // time is an ordinary PermissionMutation).
  const permissionPlane: TeamPermissionPlane | undefined =
    permissionOverlay === undefined
      ? undefined
      : createTeamPermissionLanes({
          governance: mutation.governance,
          overlay: permissionOverlay,
          // Round 3 (BLOCK-4): the reader is LEADER-AWARE over the durable
          // TeamSession row (the control service's authority semantics — the
          // v2 Leader has NO member row in a real boot); member reads are
          // byte-identical to the pre-PR4 member-rows-only reader.
          members: permissionLifecycleReader,
          lifecycle: {
            restore: (target) =>
              lifecycleService.restoreMember({
                rootSessionId: target.rootSessionId,
                instanceId: target.instanceId,
              }),
          },
        })
  if (permissionPlaneRef !== undefined) {
    // pre-alpha3 PR4: publish the assembled permission plane on the SAME ref
    // the live glue reads per install. The operation-side authority reader is
    // NOT carried on the plane any more; the control service builds its own
    // reader over the injected authority-ceiling port at construction.
    permissionPlaneRef.current = permissionPlane
    // PR358-B: the CALL-LEVEL tuple read rides the SAME plane object the
    // glue reads per call — the ONE authority (createPermissionAuthorityFacts
    // currentBinding source), published lazily like everything else here.
    if (permissionPlaneRef.current !== undefined && permissionAuthorityFactsForRef !== undefined) {
      permissionPlaneRef.current = Object.freeze({
        ...permissionPlaneRef.current,
        currentCallFacts: permissionAuthorityFactsForRef.currentCallFacts as TeamPermissionPlane['currentCallFacts'],
      })
    }
  }

  // ROUND 7 (parent BLOCK-1/2/3): the ONE entry-side permission surface.
  // Every production entry (the Leader tools AND the remote router) reaches
  // the durable overlay ONLY through these closures — the lifecycle gate
  // rides the shared mutation lane (caller pre-check) + the governance
  // service's in-section revalidation (wired above), the addressed-root
  // context flows per-call (never a boot-row capture), and exec scope is
  // expressed ONLY as a closed structured intent canonicalized to the EXACT
  // fingerprint here. Entries never check-then-call the governance service
  // directly; a root without the durable overlay store has NO permission
  // mutation surface at all (typed refusal, zero write).
  const permissionEntryUnwired = (what: string): Error => {
    const error = new Error(
      `permission mutation is unwired on this root (${what}) — zero write`,
    )
    ;(error as Error & { code?: string }).code = 'PERMISSION_MUTATION_NOT_CONFIGURED'
    return error
  }
  /** Route one entry-level mutation through the SHARED lifecycle mutation
   *  lane (kind dispatch; the lane strips `kind` and asserts the target
   *  before the service; the service revalidates in-section). */
  const permissionLaneMutate = async (
    mutationArgs: Record<string, unknown>,
  ): Promise<Record<string, unknown>> => {
    const plane = permissionPlane
    if (plane === undefined) throw permissionEntryUnwired('no durable permission-overlay store')
    const kind = mutationArgs['kind']
    const { kind: _kind, ...laneArgs } = mutationArgs
    const result =
      kind === 'grant_instance'
        ? await plane.mutation.grantInstance(laneArgs as never)
        : kind === 'revoke_permission'
          ? await plane.mutation.revoke(laneArgs as never)
          : (() => {
              const error = new Error(
                `unsupported permission mutation kind at the entry: ${JSON.stringify(kind)}`,
              )
              ;(error as Error & { code?: string }).code = 'PERMISSION_MUTATION_MALFORMED'
              throw error
            })()
    return (result ?? {}) as Record<string, unknown>
  }
  /** The addressed-team TARGET-member effective workspace (durable member
   *  row, else the durable TeamSession default — the FIX-3 doctrine; NO
   *  durable row → refusal, never the acting/boot row's tail). */
  const permissionEffectiveWorkspace = (teamSessionId: string, memberInstanceId: string): string => {
    const workspace =
      (repos.memberInstances.get(teamSessionId as never, memberInstanceId as never)?.workspace as string | undefined) ??
      (repos.teamSessions.get(teamSessionId as never)?.defaultWorkspace as string | undefined)
    if (typeof workspace !== 'string' || workspace.length === 0) {
      throw new Error(
        'permission rule canonicalization: the addressed team/member has no durable effective workspace — refusing, zero write',
      )
    }
    return workspace
  }
  /** ROUND 7 (parent item 3): canonicalize a CLOSED structured exec intent
   *  into the EXACT execution fingerprint the pre-execute plane computes —
   *  the SAME `canonicalizeShellOperation` (operation-permission) the live
   *  adapter runs, with the workdir resolved at the TARGET member's durable
   *  effective workspace (the same basis the live member's session cwd is
   *  seeded from). The GMS-internal key stays the exact `sha256:` value. */
  const permissionExecCanonicalize = async (
    teamSessionId: string,
    memberInstanceId: string,
    intent: TeamPermissionExecIntent,
  ): Promise<string> => {
    if (permissionCanonicalize === undefined) {
      throw new Error(
        'permission exec-intent canonicalization is unwired (no fs provider seam on this root) — refusing, zero write',
      )
    }
    const workspace = permissionEffectiveWorkspace(teamSessionId, memberInstanceId)
    const { tool, ...execArgs } = intent
    const operation = await canonicalizeShellOperation(
      tool,
      execArgs,
      async (pathInput: string) => {
        const key = await permissionCanonicalize(pathInput, workspace)
        return { key, display: pathInput, handle: { targetKey: key } }
      },
    )
    return operation.fingerprint
  }

  // --- A30 the projection service (durable source + the S6 overlay seam) ---------------------------
  const seams = {
    projectionLiveOverlay: createProjectionLiveOverlaySeam(),
    remoteHandlerRegistration: createRemoteHandlerRegistrationSeam(),
    serverPrincipalDerivation: createServerPrincipalDerivationSeam(),
    remoteQueryCommandCompletion: createRemoteQueryCommandCompletionSeam(),
  }

  // A31 read-port resolvers (the v1 source-gap closure, plan §20.1): the
  // template rows resolve from the bound blueprint CATALOG (the TeamDomain
  // has no template table — the immutable snapshot IS the template truth;
  // displayName falls back to the template id, contextPolicy falls back to
  // the domain default when the snapshot token is absent or malformed).
  // R2-1: the PolicyState id no longer returns the constant default — the
  // projection reads the DURABLE transition rows of the same store the
  // mutation service writes (preloaded into the in-memory cache at boot),
  // evaluated at the maximum step horizon: the production step clock is
  // pinned to 0 (documented in S5A), and the remote policyState.read
  // surface uses the same horizon, so projection and remote agree that
  // an explicitly admitted transition is the active state.
  const readPortDeps: TeamDomainReadPortDeps = {
    templates: (row) => {
      const resolved = catalog.resolve(row.blueprint.blueprintId, row.blueprint.revision)
      const templateOf = (
        kind: 'leader' | 'member',
        template: BlueprintTemplate,
        instanceQuota: number | undefined,
      ): DurableTemplateRow => ({
        kind,
        templateId: template.templateId,
        displayName: template.displayName ?? template.templateId,
        ...(template.description !== undefined ? { description: template.description } : {}),
        contextPolicy:
          template.contextPolicy !== undefined && isContextPolicy(template.contextPolicy)
            ? template.contextPolicy
            : DEFAULT_CONTEXT_POLICY,
        ...(instanceQuota !== undefined ? { instanceQuota } : {}),
      })
      return [
        templateOf('leader', resolved.leader, undefined),
        ...resolved.members.map((member) =>
          templateOf('member', member, resolved.quotas?.members?.maxInstances),
        ),
      ]
    },
    // pre-alpha3 PR-B (plan §B.2): the committed PolicyState of the root —
    // the LAST durable transition in commit order (the production step
    // clock is retired as a decision source; the legacy step fields keep
    // parse/display only).
    policyState: (rootSessionId) =>
      committedPolicyState(
        listDurablePolicyStateTransitions(repos, rootSessionId as TeamSessionId),
      ).state.stateId,
    // R2-2 (P8-S7-R2): the BQ-08 resolved effective-config view (F01-F08,
    // G01, G02, G05, G06, G09, H04, H12, L11). pre-alpha3 PR-B: the ONE
    // canonical read (`readEffectivePolicy` inside the view) over the
    // durable PolicyState transition rows (the ledger — the same rows the
    // governance authority commits), the durable governance `overrides`,
    // and the bound policy reader: the committed state + the slot winners
    // + the static layers — the SAME read the live request boundary runs.
    // The process-local applied-record state is not durable, so
    // record-backed winning values are reported conservatively as pending
    // (appliedRecordIds empty). A resolver failure degrades the lane to
    // the closed default, never the row (fail closed).
    effectiveConfig: (rootSessionId, member): EffectiveConfigDtoV2 | null => {
      try {
        return createEffectiveConfigView({
          teamSessionId: rootSessionId,
          instanceId: member.instanceId,
          lifecycle: member.lifecycle,
          memberWorkspace: member.workspace,
          teamDefaultWorkspace: repos.teamSessions.get(rootSessionId)?.defaultWorkspace,
          staticModel: {
            provider: config.staticModel.provider,
            model: config.staticModel.model,
          },
          transitions: listDurablePolicyStateTransitions(repos, rootSessionId as TeamSessionId),
          overrides: repos.overrides.list(rootSessionId),
          policyReader,
        })
      } catch {
        return null
      }
    },
    // R2-3 (P8-S7-R2): the BQ-11 per-member model state view (D09/H06/H09/
    // H10/H12). pre-alpha3 PR-B: the committed/applied horizon (the
    // production step clock is retired as a decision source): the SAME
    // canonical read as the live request boundary — `current` is the
    // COMMITTED model (the durable last transition in commit order + the
    // governance slot winners + the static layers), and
    // `pendingNextBoundary` is present when a durable fact may not yet be
    // applied by this process (a committed transition or a record-backed
    // winner). A resolver failure drops the `modelState` key
    // (DURATIONAL-optional — absent, never undefined), never the row.
    modelState: (rootSessionId, instanceId): MemberModelStateDto | undefined => {
      try {
        return createModelStateView({
          teamSessionId: rootSessionId,
          instanceId,
          staticModel: {
            provider: config.staticModel.provider,
            model: config.staticModel.model,
          },
          transitions: listDurablePolicyStateTransitions(repos, rootSessionId as TeamSessionId),
          overrides: repos.overrides.list(rootSessionId),
          policyReader,
        })
      } catch {
        return undefined
      }
    },
  }
  // R2-2 (P8-S7-R2): the production projection is stamped v2 — the
  // effective-config lane of the v2 member row is a closed field set of the
  // v1 row (the v2 entry is a structural superset of the v1 entry,
  // validated per schema version by the pipeline).
  const projection: ProjectionService = createProjectionService(
    createTeamDomainReadPort(domain, readPortDeps),
    createFailClosedOverlayProxy(seams.projectionLiveOverlay),
    { clock: now, schemaVersion: 2 },
  )

  /** P9-S8 — durable ownership of a TeamSession root: the host owns the
   *  root when a TeamSession record exists for it (the boot root gets its
   *  record at boot; teams created after boot through the public remote
   *  creation faces — `team.create` / `handoff.create` — get theirs in the
   *  binding). The remote bound-root guard and the principal claim checks
   *  accept the bound root AND any owned root; a malformed id is NOT owned
   *  (fail-closed). */
  function ownsTeamSessionRoot(teamSessionId: string): boolean {
    try {
      return repos.teamSessions.get(teamSessionId) !== undefined
    } catch {
      return false
    }
  }

  // --- A32 + A30 the principal derivation + the live overlay (installed once) ----------------------
  seams.serverPrincipalDerivation.install(
    createServerPrincipalDerivation({
      rootSessionId: rootSid,
      repositories: repos,
      isOwnedRoot: ownsTeamSessionRoot,
      leaderInstanceId: LEADER_INSTANCE_ID,
    }),
  )
  // The live-residency overlay is captured (the v6 live-token closure —
  // team-view-sync-complete — reads the SAME installed instance: the
  // residency facts and the token's pair source must be one object).
  // Team-scoped (PR #35 second follow-up P0-1): `snapshot(teamSessionId)`
  // reads exactly one team's durable member rows + live children — no
  // host-wide merge (instance ids are within-team identities).
  const liveOverlay = createLiveResidencyOverlay({
    repositories: repos,
    live,
    now,
  })
  seams.projectionLiveOverlay.install(liveOverlay)

  // --- ISSUE #826 (round 137): boot revival of NON-ANCHOR durable Team roots ----------------------
  //
  // THE DEFECT this block exists for: the profile row names exactly ONE anchor
  // Team root, and the boot only re-materialised that anchor (plus the anchor's
  // member children). A second durable `team-root` binding — minted through
  // `handoff.create`/`team.create` — was known to the DURABLE domain but unknown
  // to the live layer after a restart. The GUI then opened that session through
  // the ordinary activation path, the fence admitted a plain Session Agent over
  // the durable Team identity, and the previously-requested 15 `team_*` tools
  // disappeared: 15 upstream `tool-removal` blocks and `UNKNOWN_TOOL` on the
  // first `team_list_members`. The durable Team root was silently DEMOTED.
  //
  // THE RULE (owner decision, round 137) — after every successful boot each
  // durable `team-root` is EITHER live with its bound Leader tool surface OR
  // COLD with a typed reason. There is no third, silent state. This block
  // enumerates the durable roots (the anchor included, skipped) and revives each
  // one IN-PROCESS through the EXISTING public live port `live.ensureLiveAgent`
  // (the same glue entry `team.ensureRootLive` uses — the round-83 wire refusal
  // is NOT reopened; this is plugin-local). Property by property:
  //
  //  - SEQUENTIAL + DETERMINISTIC: candidate order is (TeamSession `createdAt`
  //    DESCENDING — newest first — then session id byte order ASCENDING as the
  //    tie-break), never the repository's map order, so two boots of the same
  //    home revive in the same order.
  //  - DOCUMENTED CAP (`BOOT_ROOT_REVIVE_CAP`): at most this many actual revive
  //    attempts per boot. A root beyond the cap is recorded COLD with
  //    `revive-cap-exceeded` — a deterministic typed outcome, NEVER a silent
  //    skip. The cap is ONLY a boot-latency bound (each revive is an agent
  //    resume), so it must starve the LEAST useful roots: the selection is
  //    deliberately MOST-RECENT-FIRST. #826 exists so that after a restart you
  //    get back the team you were just using; an oldest-first cap systematically
  //    drops exactly that newest root while reviving ancient ones (issue #867).
  //    Eight does bind: measured on a real home carrying 12 durable roots, the
  //    same 8 OLDEST roots revived on every boot and the newest were dropped.
  //    The roots beyond the cap are therefore the OLDEST ones, which is the
  //    intended direction.
  //  - GENERATION CHECK: `config.generation` is this row's generation FLOOR (the
  //    generation a mint starts on), NOT an equality pin. A Team's durable
  //    `generation` ADVANCES past it with every durable fact append — the
  //    anchor's own resume boot proves it (a resumed anchor lives on a durable
  //    generation far above the row's, and it is never refused). A durable root
  //    BELOW the floor comes from an OLDER generation line than this host row,
  //    so reviving it would let the glue stamp bookkeeping the row's line cannot
  //    account for (a stale write): such a root is recorded COLD with
  //    `stale-generation` and NOT revived — fail closed. (Round-137 live leg:
  //    the STOCK trial install's handoff root sits at generation 3 under a
  //    generation-1 row, exactly like its anchor — an equality check demoted a
  //    perfectly healthy root, which is the #826 symptom in a new costume.)
  //  - PER-ROOT try/catch: one root's failure (unreadable row, version gate,
  //    governance gate, glue start failure) can NEVER fail the boot; the anchor
  //    booted already and keeps running. The failing root becomes COLD carrying
  //    the underlying typed cause.
  //  - ZERO durable WRITES: this block creates no TeamSession/binding/member
  //    row and re-delivers NO handoff context. `requireBoundBlueprintStartable`
  //    only reads the bound document (the version gate is a resolution), and
  //    `startGovernanceGate` is the SAME gate `team.ensureRootLive` /
  //    `boot.resume` run — on the consistent path it writes nothing (an
  //    inconsistent outcome is the gate's OWN durable observation + typed
  //    refusal, never a revive write).
  //
  // The recorded COLD state is PROCESS-LOCAL boot accounting (no durable row).
  // It is consumed twice:
  //   1. `team.prepareOrdinaryOpen` refuses to arm the ordinary permit for a
  //      COLD root (the open RESPONSE carries the typed code + cause), so the
  //      demotion cannot ride the ordinary-mode path;
  //   2. `team.listRoots` rows carry the additive `live`/`cold` fields, so the
  //      Team surface shows the same typed fact instead of a healthy-looking
  //      durable root.
  //
  // The live layer's own `hasLive` (the fast-path map the glue exposes) is the
  // ONLY liveness authority here: no second registry, no guessed state.
  const BOOT_ROOT_REVIVE_CAP = 8
  /** The typed cold state of ONE durable team root the boot could not revive. */
  const coldTeamRoots = new Map<string, S6ColdRootState>()
  /**
   * ISSUE #838 (round 173) — the ANCHOR's own boot-time cold fact.
   *
   * The #826 revive pass enumerates non-anchor roots only (the anchor booted
   * already), so a missing Session log for the ANCHOR's live residency has no
   * entry there. It must not be promoted to a host-boot failure either: the
   * durable Team identity is intact and only this ONE root's live Leader
   * surface is unreachable. The anchor is therefore recorded here with the
   * SAME typed `S6ColdRootState` the non-anchor roots use, consumed by
   * `rootColdStateOf` (`team.listRoots` + `team.prepareOrdinaryOpen`), and
   * the boot still resolves. No durable row is written and no replacement
   * agent is fabricated.
   */
  let anchorColdState: S6ColdRootState | undefined
  /**
   * Set when the durable `team-root` ENUMERATION itself failed. A failed
   * enumeration cannot prove any non-anchor root's liveness, so the ordinary
   * open path refuses every durable team root the live layer does not report
   * live (fail closed, never a silent demotion because a read broke).
   */
  let coldEnumerationFailure: S6ColdRootState | undefined
  const coldReviveUnavailableCode =
    S6_REMOTE_ERROR_CODES.TEAM_ROOT_COLD_REVIVE_UNAVAILABLE

  /**
   * The `team.prepareOrdinaryOpen` cold-state read (see the s6 option of the
   * same name). A live root is NEVER cold — liveness is read from the glue,
   * not inferred from the absence of a record.
   */
  const rootColdStateOf = (sessionId: string): S6ColdRootState | undefined => {
    // ISSUE #838 (round 173): the anchor's single cold fact. A LIVE root is
    // never cold — liveness stays the glue's answer, never the absence of a
    // record (the #826 law, applied to the anchor too).
    if (sessionId === rootSid && anchorColdState !== undefined) {
      return live.hasLive(sessionId) ? undefined : anchorColdState
    }
    const recorded = coldTeamRoots.get(sessionId)
    if (recorded !== undefined) return recorded
    if (coldEnumerationFailure === undefined) return undefined
    if (live.hasLive(sessionId)) return undefined
    try {
      return repos.sessionBindings.get(sessionId)?.kind === 'team-root'
        ? coldEnumerationFailure
        : undefined
    } catch {
      // An unreadable binding cannot prove the session is NOT a durable team
      // root: fail closed with the enumeration failure.
      return coldEnumerationFailure
    }
  }

  /**
   * Enumerate the durable `team-root` bindings (minus the anchor) and revive
   * each IN-PROCESS. NEVER throws: every failure is recorded as that root's
   * typed COLD state, and the boot continues.
   */
  const reviveDurableTeamRoots = async (): Promise<void> => {
    coldTeamRoots.clear()
    coldEnumerationFailure = undefined
    let bindings: readonly { readonly sessionId: string }[]
    try {
      bindings = repos.sessionBindings.listByKind('team-root')
    } catch (error) {
      const failure = bootFailureOf(error)
      coldEnumerationFailure = {
        code: coldReviveUnavailableCode,
        cause: failure.code,
        message: `the durable team-root enumeration failed: ${failure.detail}`,
      }
      console.error(
        `[dsh-agent-team] ISSUE #826: the durable team-root enumeration FAILED (${failure.code}: ${failure.detail}) — ` +
          'every non-live durable Team root is treated as COLD; the ordinary-open permit stays refused until a later boot re-reads the registry',
      )
      return
    }
    // Deterministic order: durable TeamSession createdAt DESCENDING (newest
    // first), then session id byte order ascending. A root whose TeamSession
    // row is unreadable sorts last (empty stamp) and is recorded COLD below —
    // it is never revived. Beyond the cap this leaves the OLDEST roots to be
    // recorded `revive-cap-exceeded` (issue #867: never the newest).
    const candidates: { sessionId: string; generation: number | undefined; createdAt: string }[] = []
    for (const binding of bindings) {
      if (binding.sessionId === rootSid) continue
      let generation: number | undefined
      let createdAt = ''
      try {
        const row = repos.teamSessions.get(binding.sessionId)
        generation = row?.generation
        if (typeof row?.createdAt === 'string') createdAt = row.createdAt
      } catch {
        generation = undefined
      }
      candidates.push({ sessionId: binding.sessionId, generation, createdAt })
    }
    // Newest first (issue #867): the cap must drop the OLDEST roots, never the
    // newest. Pure comparator on the candidate rows only — no repository or map
    // order leaks in, so two boots of the same home select the same roots.
    candidates.sort((left, right) => {
      if (left.createdAt !== right.createdAt) return left.createdAt < right.createdAt ? 1 : -1
      return left.sessionId < right.sessionId ? -1 : left.sessionId > right.sessionId ? 1 : 0
    })
    let attempts = 0
    for (const candidate of candidates) {
      const sessionId = candidate.sessionId
      // The anchor booted already; a live root (e.g. a host pre-warmed one)
      // needs no revive and is NOT cold.
      if (live.hasLive(sessionId)) continue
      if (candidate.generation === undefined) {
        coldTeamRoots.set(sessionId, {
          code: coldReviveUnavailableCode,
          cause: 'no-durable-team-session',
          message:
            'the durable team-root binding has no readable TeamSession record — the durable Team identity is inconsistent, so it was not revived',
        })
        continue
      }
      if (candidate.generation < config.generation) {
        coldTeamRoots.set(sessionId, {
          code: coldReviveUnavailableCode,
          cause: 'stale-generation',
          message:
            `the durable TeamSession generation '${String(candidate.generation)}' is BELOW this host row's ` +
            `generation floor '${String(config.generation)}' — the root belongs to an older generation line, so reviving it ` +
            'would stamp bookkeeping with a stale generation; it was not revived',
        })
        continue
      }
      if (attempts >= BOOT_ROOT_REVIVE_CAP) {
        coldTeamRoots.set(sessionId, {
          code: coldReviveUnavailableCode,
          cause: 'revive-cap-exceeded',
          message:
            `the boot revive cap (${String(BOOT_ROOT_REVIVE_CAP)} roots) was reached before this durable Team root — ` +
            'it was not attempted (a deterministic typed outcome, never a silent skip)',
        })
        continue
      }
      attempts += 1
      try {
        // The SAME version + governance gates `team.ensureRootLive` runs: a root
        // that may not START may not be brought back to life by the boot either.
        requireBoundBlueprintStartable('boot.revive', sessionId)
        await startGovernanceGate('boot.revive', sessionId, 'resume')
        await live.ensureLiveAgent(sessionId)
        if (!live.hasLive(sessionId)) {
          throw new Error(
            'the live glue returned from ensureLiveAgent without a live agent for this session',
          )
        }
        console.info(
          `[dsh-agent-team] ISSUE #826: revived durable Team root '${sessionId}' in-process (live Leader + team tool surface)`,
        )
      } catch (error) {
        const failure = bootFailureOf(error)
        coldTeamRoots.set(sessionId, {
          code: coldReviveUnavailableCode,
          cause: failure.code,
          message: failure.detail,
        })
        console.error(
          `[dsh-agent-team] ISSUE #826: durable Team root '${sessionId}' is COLD (${failure.code}: ${failure.detail}) — ` +
            'the boot continues, the Leader tool surface is NOT mounted, and the ordinary-open path refuses this root',
        )
      }
    }
  }

  // --- A31 + A33 + A34 the remote surfaces (built once, installed once) -----------------------------
  // ROUND 74 (owner ruling `docs/reviews/20261122-1536.txt` §3) — the S6 plane is BUILT on a
  // centre-configured row again, as a governed MANAGEMENT control plane.
  //
  // Why the blanket refusal is gone: the plane is the product's only runtime `team.create` entrance,
  // and creation is a TeamDomain/principal question (the existing `s6-principal.ts` derivation and the
  // existing `createAndStartTeam()` path), NOT an admission axis. Refusing the whole surface made
  // governance and runtime creation mutually exclusive (ESCALATION-centre-row-creation-entrance.md).
  //
  // What has NOT changed: the plane is not a second agent-tool execution authority. Every endpoint is
  // classified by its ACTUAL effect in the ONE closed table (`s6-command-classification.ts`), and the
  // dispatcher refuses any command whose effect is agent execution — dispatching a native tool,
  // executing a shell, starting an executor without a delivery, or waiting on another agent's turn —
  // BEFORE the envelope/params/handler, because such a command has no member Binding the UTE centre
  // could admit it on. The refusal is recorded through the SAME host-surface refusal point as every
  // other host-surface refusal (invocation-authority fact first, then a settlement closed
  // REFUSED/not-started), and it is a typed wire code from the existing vocabulary
  // (ADMISSION_REMOTE_UNAVAILABLE).
  //
  // ROUND 83 — the plane may DELIVER work; it may never EXECUTE a tool. The member commands were
  // real product operations the round-74 refusal kept safe but not delivered, so they are now
  // `work-delivery`: each hands over into the Member's OWN governed path and returns a durable
  // delivery acknowledgement (creation through the ONE activation authority; `member.send` through
  // the messaging coordinator's inbox acceptance; `member.followup` through the work facade's
  // `execution: 'async'` receipt, whose Phase B/C run detached inside the Team runtime). The plane
  // has no tool/provider port at all, so "delivery" cannot widen into "execution": the Member's own
  // loop runs and the centre admits every call under THAT Member's Binding.
  //
  // On a row that never configured the centre the point is `undefined`, no command hook is passed,
  // and the plane keeps its pre-round behaviour byte-for-byte (every command served, as before).
  const remoteCommandRefusal = hostSurfaceRefusalPoint('remote')
  const remoteSurfaces = createS6RemoteSurfaces({
    ...(remoteCommandRefusal === undefined
      ? {}
      : {
          refuseExecutionCommand: (method: string) => {
            const recorded = remoteCommandRefusal.refuse({
              subject: `remote.command:${method}`,
              owner: rootSid,
              locator: rootSid,
              // Kept SHORT: the refusal reason is a settlement input capped at 512 characters, and
              // the fixed reason already carries the argument. This names the command and the law.
              detail: `${method} is agent-execution not work-delivery`,
            })
            return recorded.admission
          },
        }),
    rootSessionId: rootSid,
    isOwnedRoot: ownsTeamSessionRoot,
    ...(config.defaultWorkspace !== undefined
      ? { defaultWorkspace: config.defaultWorkspace }
      : {}),
    // T1.4-B — the row-config environment facts: the SAME injected source
    // the post-creation admission gate consumes (the prober / authority /
    // activation / runtime wiring above all read over `config.environmentFacts`
    // through the live provider). The intent.probe port merges it with the
    // caller's persona fact, so the pre-creation probe and the gate
    // evaluate the same world (INV-9.4 — the T1.4 two-worlds mismatch
    // closed: the UI probe no longer sees client persona facts only, and
    // a required MCP present in the row facts now passes the pre-create
    // probe exactly as it passes the gate).
    // PF-1 fix (2026-09-30) — the surface consumes the PER-BLUEPRINT live
    // facts source (item 1 of the adjudicated design): `intent.probe`
    // resolves the feed against the REQUESTED blueprint's team
    // requirements, so on a multi-blueprint host the probe evaluates the
    // SAME world the post-creation admission gate consumes (pre-fix this
    // was the boot-scoped thunk — a zero-requirement boot anchor left the
    // feed empty and a configured + healthy live server probed as a
    // spurious FATAL).
    ...(requirementFacts !== undefined
      ? { environmentFacts: environmentFactsForBlueprint }
      : { environmentFacts }),
    // D-3 (2026-09-30) — the PER-BLUEPRINT FULL-RESOLUTION read port:
    // `intent.probe` drops the SEED-FILLED facts of every REQUIRED
    // requirement whose live observation is still `unknown` — the probe's
    // BLOCKED_FATAL then faithfully (STRICTER) predicts the post-creation
    // gate's typed PENDING block (INV-9.4: complete the observation, not
    // weaken the verdict; plan §C.3 禁止 false OPEN). Factory worlds: no
    // port — the PENDING rule stays off (byte-identical).
    ...(requirementFacts !== undefined
      ? { environmentFactsRead: environmentFactsReadForBlueprint }
      : {}),
    repositories: repos,
    catalog,
    // A4-PR7 Ruling 1 — the migration half of the `catalog.list` payload. Wiring
    // this is load-bearing: unhook it and every revision on the wire answers
    // `unreadable`, which is loud by construction (see the option's contract).
    catalogMigrationStates,
    blueprint,
    leaderInstanceId: LEADER_INSTANCE_ID,
    projection,
    // Trial round 141: the guarded facade — a second live Officer is refused
    // at admission (see `performGuardedAction`), never minted.
    runtime: guardedRuntime,
    lifecycle: lifecycleService,
    // pre-alpha3 PR-A (ADR-03): the SINGLE governance mutation authority
    // (durable overrides + PolicyState transitions) — the remote surface
    // routes override.set / override.reset / policyState.set through it
    // (serialized on the shared chain, committed before the ack).
    governance: mutation.governance,
    // PR4 ROUND 5 (FIX-2b): the human/operator permission grant/revoke lane
    // (remote method `override.mutatePermission`, v7-only) — the SAME
    // governance service the Leader tool and the in-process entries reach
    // (ONE authority; the caller-derived authority rides the ActionCaller),
    // sharing the ONE server-side canonicalizer seam.
    permission: {
      mutatePermission: permissionLaneMutate,
      canonicalizeExecIntent: permissionExecCanonicalize,
      ...(permissionReadProjection === undefined
        ? {}
        : {
            getPermission: async (teamSessionId: string, memberInstanceId: string) => {
              // The READ mirror of the write side's tri-state (mutation
              // lane §8): NO durable MemberInstance row (Leader-aware — the
              // Leader position answers live iff the TeamSession row
              // exists; the SAME shared lifecycle reader) is a TYPED
              // `PERMISSION_LIFECYCLE_INSTANCE_UNKNOWN` refusal — never an
              // empty view masquerading as zero authority. DISPOSED /
              // ARCHIVED rows KEEP their row: the overlay HISTORY stays
              // audit-visible (ADR §2/§8 — lifecycle gates EXECUTION, never
              // the durable audit read; a DISPOSED member's live-effective
              // authority is separately never-effective in the decision
              // plane, which never consults this surface at all).
              const state = permissionLifecycleReader.readLifecycle(teamSessionId, memberInstanceId)
              if (state === undefined) {
                throw new PermissionLifecycleError(
                  PERMISSION_LIFECYCLE_ERROR_CODES.INSTANCE_UNKNOWN,
                  `override.getPermission: no durable MemberInstance row for ${JSON.stringify(memberInstanceId)} in TeamSession ${JSON.stringify(teamSessionId)} (zero read)`,
                  { teamSessionId, memberInstanceId },
                )
              }
              const identity = { teamSessionId, memberInstanceId }
              const authority = await permissionReadProjection.readAuthority(identity)
              const history = await permissionReadProjection.readHistoryAudit(identity)
              return { authority, history }
            },
          }),
    },
    ...(permissionCanonicalize === undefined
      ? {}
      : { permissionCanonicalize }),
    // pre-alpha3 PR-B (plan §B.2): the remote PolicyState read surface
    // reads the DURABLE transition rows (the ledger) directly — the
    // commit-order read the committed-state derivation consumes (the
    // process-local cache is no longer the read source of any production
    // decision).
    mutationTransitions: (teamSessionId) =>
      listDurablePolicyStateTransitions(repos, teamSessionId as TeamSessionId),
    overrideRecords: (teamSessionId) =>
      repos.overrides.list(teamSessionId) as unknown as readonly RemoteSafeRecord[],
    rootBinding,
    // S1-H2 (repair 20260927): the remote compatibility.* methods are
    // addressed per root — the factory returns (lazily, once per root)
    // the prober owning that root's generation line + blueprint, locked
    // on that root's shared coordination chain. The BOOT prober (the
    // `prober` const above) keeps its host-internal uses only.
    compatibilityFor,
    handoff,
    // A28 (P8-S7-R4): the handoff prepare producer — the EXACTLY-ONE
    // canonical surface freeze through the DSH public sessionQuery
    // service + the one-shot NON-MODEL deterministic digest (remote-safe
    // `summary` payload for `handoff.prepare`).
    handoffPrepare: (sourceSessionId) =>
      readCanonicalSourceSurface(requireSessionQuery(), sourceSessionId).then((surface) =>
        summarizeSourceSurface(surface) as unknown as RemoteSafeRecord,
      ),
    legacyInspect,
    legacyHome: params.legacyHome,
    principal: seams.serverPrincipalDerivation.current(),
    // BP-G (issue #2 blueprint-loading, plan §12.2): the host's in-process
    // boot readiness — the mounted dispatcher gates the non-catalog
    // methods on it (the mount happens BEFORE the live boot is awaited).
    ...(params.remoteReadiness !== undefined
      ? { readiness: params.remoteReadiness }
      : {}),
    ...(params.remoteReadinessFailure !== undefined
      ? { readinessFailure: params.remoteReadinessFailure }
      : {}),
    ...(params.remoteReadinessRetry !== undefined
      ? { readinessRetry: params.remoteReadinessRetry }
      : {}),
    // R173 (issue #838): the boot-settled signal — the gate waits (bounded)
    // while `starting` so boot-window creates are served, not refused.
    ...(params.remoteReadinessWait !== undefined
      ? { readinessWait: params.remoteReadinessWait }
      : {}),
    ...(params.denyableToolSurface !== undefined
      ? { denyableToolSurface: params.denyableToolSurface }
      : {}),
    ...(params.ensureDenyableToolSurface !== undefined
      ? { ensureDenyableToolSurface: params.ensureDenyableToolSurface }
      : {}),
    // T12-V16: remote member.send routes through the P6-T3 messaging
    // coordinator (facade admission + live delivery + confirmation),
    // closing the admission-only silence window pinned by run #13.
    messaging,
    // D-3: the root (leader) agent start behind team.create — the SAME
    // glue port the with-context handoff uses (create-or-ensure; a fresh
    // root is created by the host, NO native root). Absent (a glue-less
    // world) → team.create fails closed with a typed error.
    // A4-PR7 Task 7.2 — gated, and gated HERE rather than only on the wire: this
    // port is the Root-Agent start of EVERY `team.create` path, so the version
    // refusal cannot be avoided by reaching the glue through the surface that
    // forgot to ask. `undefined` stays `undefined` (a glue-less world fails
    // closed with its own typed error, unchanged).
    startRootAgent: gatedCreateRootAgent,
    // D2 (Team D1-D6 repair v2, remote contract v3) — the Team-mode live
    // ensure behind the v3-only team.ensureRootLive: the live glue's
    // ensureLiveAgent (A3 Q2 — live-first: the upstream agent registry
    // resolves a live agent and reuses it, so a second agent under one
    // root is structurally impossible; a root without a durable session
    // artifact fails closed typed). The glue's typed surface is ALREADY
    // exported (TeamAgentBindings.ensureLiveAgent) — NO glue change. The
    // await wrapper adapts the glue's `Promise<unknown>` result surface to
    // the port's `Promise<void>` contract: the S6 handler never consumes the
    // return value — it only needs the success/failure distinction (the
    // success envelope is built by the handler itself).
    ensureRootLive: async (rootSessionId) => {
      // A4-PR7 Task 7.2 — `team.ensureRootLive` brings the Root Agent to life
      // WITHOUT booting anything else, so it is a start entrance in its own
      // right: an unmigrated Team must not become live through it. Enforced on
      // the port (not only on the wire) for the same reason as `startRootAgent`.
      requireBoundBlueprintStartable('team.ensureRootLive', rootSessionId)
      await live.ensureLiveAgent(rootSessionId)
    },
    // A4-PR6 §6.A — the ONE governance-warning port (host-assembled). The
    // s6 start gate (two `team.create` sites + `team.ensureRootLive`) and
    // the runtime boundary observation consume it; a world without the
    // authority facts omits the port and the gate stays disclosed-ungated.
    ...(params.governanceWarning === undefined
      ? {}
      : { governanceWarning: params.governanceWarning }),
    // C1 (restart-recovery, guide §10.2) + supplement round §2.4 — the
    // D3 ordinary-mode one-shot activation permit behind the host-side
    // team.prepareOrdinaryOpen: the live glue's allowOrdinaryActivationOnce
    // (the fence's permitOrdinaryOnce passthrough — the ONE process-local
    // permit fact: no Team ensure, no TeamDomain mutation, no governance,
    // no tools, no persistence). CONDITIONAL EXPOSURE (supplement P1-6
    // contract fix — the pre-round literal `live.
    // allowOrdinaryActivationOnce?.(sid)` was a FAKE SUCCESS: the port
    // existed, the wire call returned `permitted: true`, and a world
    // without the armer armed nothing yet reported success). The port is
    // exposed ONLY when the armer is genuinely present; a world without
    // the fence omits the port, and the S6 preflight
    // (requirePrepareOrdinaryOpenPort) then fails closed with the typed
    // TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE. In the production
    // host the fence ALWAYS exists (host.ts registers it at the top of
    // apply()), so the port is always present there.
    ...(typeof live.allowOrdinaryActivationOnce === 'function'
      ? {
          prepareOrdinaryOpen: (rootSessionId: string) => {
            live.allowOrdinaryActivationOnce!(rootSessionId)
          },
        }
      : {}),
    // ISSUE #826 (round 137) — the PROCESS-LOCAL cold accounting of the
    // boot revive loop above. `team.prepareOrdinaryOpen` refuses a COLD
    // root typed before arming (the ordinary permit would demote the
    // durable Team root to a plain Session Agent); a live/never-classified
    // root keeps the pre-#826 behaviour. Not a durable read, not a
    // repository access — a Map lookup plus the glue's liveness answer.
    rootColdState: (sessionId: string) => rootColdStateOf(sessionId),
    // F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the
    // durable control-service closure behind the v4-only
    // team.resolveControl: the EXISTING A25 control service (built
    // above — always present in production; NO new service, NO
    // authority change: CONTROL_RESOLVER_ROLES + the durable
    // exactly-once decision semantics stay the only resolver
    // authority). The `caller` argument is HOST-DERIVED (the T12-B4
    // trusted principal seam stamps the human operator of the
    // addressed root — the v4 wire carries no caller/role fields,
    // adjudication U3). The service's closed CONTROL_* rejections
    // pass through the dispatcher unchanged (invariant 4b).
    resolveControl: async ({ rootSessionId, caller, requestId, decision, note }) => {
      const record = await control.resolveControl({
        rootSessionId,
        caller,
        requestId,
        decision,
        ...(note !== undefined ? { note } : {}),
      })
      return record as unknown as RemoteSafeRecord
    },
    // A4-PR6 §6.B (contract v8) — the intervention plane's production
    // wiring. The CONTROL source is the SAME A25 control service (read
    // slice: listOpenApprovalCases — never a second case store); the
    // escalate arm is the SAME service's escalateApprovalLeg (the ONE
    // authoritative upward-recusal entry); the facts reader walks the
    // ceiling through the FROZEN planner over the SAME permission-plane
    // ceiling-context port the governance mutation lane reads. The
    // administration read folds the durable overlay snapshot + the team's
    // envelope-consistency warnings into a RICH record the s6 port STRIPS
    // to the closed wire fields (the strip is the remote package's law,
    // imported, not mirrored).
    interventionControl: control,
    // A4-PR7 W1 (contract v9) — the corrupt-leg VISIBILITY read. The ONE
    // control service's `listControlState()` is the sole reader: this
    // closure reads its ALREADY-BUILT `corruptLegs` echo (the strict
    // reader's refusal list) and re-judges nothing (RULING 5-B visibility
    // first — never a second strict reader, never a gate). An unknown
    // root makes `listControlState` throw TEAM_RUNTIME_TEAM_SESSION_NOT_FOUND,
    // which the s6 port passes through UNMAPPED (invariant 4b, fail closed).
    corruptControlLegs: (rootSessionId) =>
      control.listControlState(rootSessionId).then((state) => state.corruptLegs),
    interventionEscalate: async ({ rootSessionId, caller, requestId, reason }) => {
      const result = await control.escalateApprovalLeg({
        rootSessionId,
        caller,
        requestId,
        ...(reason !== undefined ? { reason } : {}),
      })
      return result as unknown as RemoteSafeRecord
    },
    ...(permissionAuthorityCeiling === undefined
      ? {}
      : {
          // The caller-relative required-authority facts reader behind the
          // projection's legality law (A1-7 freshness through the FROZEN
          // planner — a kernel consumer on the audited rank law, a3p3
          // per-name row amended in the same commit). The freshness law at
          // DECISION time is owned by the control/service entries (PR2
          // apply path, guard consumption); what THIS reader walks, fresh,
          // is the case's own FINGERPRINT scope against the CURRENT ceiling
          // documents: a narrowing added after case creation that touches
          // this exact ask identity RAISES the required rung here, which is
          // what pulls `allow` off the offered actions before the operator
          // clicks. Honest absence (audit F6): no ceiling context, no
          // durable fingerprint, a faulted read, or a malformed ask answer
          // `undefined` — the projection then publishes no requiredAuthority
          // and no actions, never a substitute rung.
          requiredAuthorityFacts: async (teamSessionId, callerRef, input) => {
            const fingerprint = input.mutationProposalFingerprint ?? input.operationFingerprint
            if (fingerprint === undefined) return undefined
            const instanceId =
              input.subject.kind === 'instance' ? input.subject.instanceId : LEADER_INSTANCE_ID
            const context = await permissionAuthorityCeiling(teamSessionId, instanceId, 'human')
            if (context === undefined) return undefined
            let plan
            try {
              plan = planPermissionMutationApproval({
                beneficiaryAuthority: input.beneficiaryAuthority,
                documents: context.documents,
                regions: [
                  {
                    operationClass: input.actionName,
                    matcher: { kind: 'fingerprint', resource: fingerprint },
                    risenEffect: input.requestedEffect,
                  },
                ],
              })
            } catch {
              // The mapped document fault AND the ladder-defect throw both
              // mean "no facts readable for this scope" — never a stand-in.
              return undefined
            }
            if (plan.status === 'unavailable') return undefined
            // The LIVE FLOOR: the walk can only RAISE the leg's own rung (a
            // fresh narrowing never lowers what the case already requires).
            const required =
              plan.status === 'required' &&
              authorityRank(plan.requiredAuthority) > authorityRank(input.reviewAuthority)
                ? plan.requiredAuthority
                : input.reviewAuthority
            let alreadyActed = false
            try {
              const read = await control.readApprovalCaseState({
                rootSessionId: teamSessionId,
                approvalCaseId: input.approvalCaseId,
              })
              if (read.kind !== 'case') return undefined
              alreadyActed = read.state.reviewedBy.some(
                (ref) => ref.kind === 'human' && ref.humanId === callerRef,
              )
            } catch {
              return undefined
            }
            return {
              requiredAuthority: required,
              reviewerAtOrAboveRequiredAuthority:
                authorityRank(input.reviewAuthority) >= authorityRank(required),
              // The frozen walk ENDS at a rung whose decided ceiling reaches
              // the risen effect — `required` is that answer; `undetermined`
              // rides its own fact, never folded in here.
              desiredEffectWithinGrantCeiling: plan.status === 'required',
              ceilingUndetermined: plan.status === 'undetermined',
              principalAlreadyActed: alreadyActed,
              // Alpha.4 ships no Human Admin resolver (ADR A1-3): a top-rung
              // leg has no resolver to act, and the projection says so (A1-12).
              resolverExists: input.reviewAuthority !== 'human-admin',
            }
          },
        }),
    permissionAdministration: async ({ rootSessionId, memberInstanceId }) => {
      // The team-level administration read addresses the Leader instance
      // (the canonical team position); an explicit memberInstanceId
      // addresses that instance's overlay. Absent overlay = the
      // blueprint default is what governs — a positive answer, not a gap.
      const instanceId = memberInstanceId ?? LEADER_INSTANCE_ID
      const snapshot =
        permissionOverlay === undefined
          ? undefined
          : await permissionOverlay.latest({ teamSessionId: rootSessionId, memberInstanceId: instanceId })
      const warnings =
        params.governanceWarning === undefined
          ? []
          : await params.governanceWarning.listWarnings(rootSessionId)
      return {
        teamSessionId: rootSessionId,
        memberInstanceId: instanceId,
        source: snapshot === undefined ? 'blueprint-default' : 'overlay',
        generation: snapshot?.metadata.generation ?? null,
        effective: snapshot?.state ?? { rules: [] },
        diagnostics: warnings.map((warning) => ({
          code: 'envelope-consistency',
          kind: warning.kind,
          verdict: warning.verdict,
          fingerprint: warning.fingerprint,
          acknowledged: warning.acknowledged,
        })),
      } as unknown as RemoteSafeRecord
    },
    // D1 (Team D1-D6 repair v2, remote contract v3) — the read-only
    // durable root ownership list behind the v3-only team.listRoots: the
    // D1 pure ownership-index module over the ALREADY-INJECTED
    // repositories (NO repository writes, NO agent effects). A corrupt or
    // inconsistent row fails closed typed (the index's
    // TEAM_OWNERSHIP_INDEX_* codes + the storage layer's typed row
    // errors — closed backing vocabulary, invariant 4b).
    // ISSUE #826 (round 137) — each row additionally carries the boot's
    // PROCESS-LOCAL liveness accounting: the additive optional `live`
    // (a live Team agent exists for the root — the glue's own `hasLive`)
    // and `cold` (the typed revive failure the ordinary-open path also
    // refuses on). The durable fields stay byte-for-byte the frozen v3
    // shape; these two are additive and never invented — they come from
    // the same `live` bindings the boot drove.
    listRoots: () =>
      Promise.resolve(
        buildTeamRootOwnershipIndex(repos).map((row) => {
          const wire = toTeamRootWireRow(row)
          const cold = rootColdStateOf(row.rootSessionId)
          return {
            ...wire,
            live: live.hasLive(row.rootSessionId),
            ...(cold === undefined ? {} : { cold }),
          }
        }),
      ),
    // team-view-sync-complete (remote contract v6) — the durable
    // session-affiliation resolver behind the v6-only team.getReadState:
    // the pure team-read-state module over the ALREADY-INJECTED
    // repositories (NO repository writes, NO agent effects). The
    // durable TeamDomain rows are the SOLE authority: a `none` answer
    // rests only on a positively confirmed no-affiliation, and every
    // storage/integrity failure fails closed typed (the resolver's
    // TEAM_READ_STATE_* codes + the storage layer's typed row errors —
    // closed backing codes, invariant 4b) — NEVER a silent `none`.
    readState: (sessionId) => resolveSessionReadState({ repositories: repos }, rootSid, sessionId),
    // team-view-sync-complete (remote contract v6) — the semantic-live-
    // state token closure behind the v6 projection's liveToken cell:
    // the pure live-token module over the team's durable member rows +
    // the installed live-residency overlay (the deterministic opaque
    // string over the sorted {instanceId, residency} pairs — NO clock
    // facts enter the token, frozen decisions 3 + 7). A storage failure
    // in the member row list propagates typed (invariant 4b): a v6 frame
    // without its token cell is impossible.
    liveToken: (teamSessionId) =>
      computeTeamLiveToken(repos.memberInstances.list(teamSessionId), liveOverlay.snapshot(teamSessionId as TeamSessionId)),
    // TCM vNext §15.5 (M2) — the narrow workspace attach port (the host
    // entry's closure over the hard-injected public workspaceRegistry):
    // the v2 team.create resolves the requested workspace through it
    // before any durable effect and attaches the materialized root
    // session after the bind + start (plan §2.2 order). Absent (a
    // world without the host entry) → a v2 create carrying `workspace`
    // fails closed with the typed TEAM_CREATE_WORKSPACE_NOT_FOUND.
    ...(workspaceAttach !== undefined ? { workspaceAttach } : {}),
    // TCM vNext §15.8 (G1) — the Root initial-work closure (shared
    // coordination chains + the single compatibility gate + the two-fact
    // scanner): the ONE authority both Root initial-work paths call (the
    // v1 create's initialWork + the v2 team.admitInitialWork). Absent
    // (a glue without the deliverRootWork port) → both paths fail closed
    // with the typed TEAM_CREATE_ROOT_WORK_UNAVAILABLE.
    ...(admitRootInitialWork !== undefined ? { admitRootInitialWork } : {}),
    now,
  })
  if (remoteSurfaces !== undefined) {
    seams.remoteQueryCommandCompletion.install(remoteSurfaces.completion)
    seams.remoteHandlerRegistration.install(remoteSurfaces.registration)
  }

  // --- A04 the intent surface (the remote method catalog) --------------------------------------------
  const intent = { catalog: REMOTE_METHOD_CATALOG }

  // --- the Team tool set (the glue registers them on the agent setup; C1 added the pending-list tool; the archive-member round added team_archive_member; PR4 ROUND 5 adds team_grant_permission + team_revoke_permission) ----
  const shellTaskHub = createShellTaskHub()
  const tools = createTeamTools({
    // Trial round 141: the guarded facade (single-live-Officer admission).
    teamRuntime: guardedRuntime,
    // ONE-SHOT PER-CALL SHELL TASKS (2026-12-11): the hub the realm installs
    // attach their compiled lanes to. An empty hub refuses every run typed
    // (`SHELL_TASK_HUB_UNBOUND`) rather than defaulting to any Member's shell.
    shellTask: shellTaskHub,
    controlService: control,
    messaging,
    activity,
    resolveCaller: live.resolveCaller,
    // PR4 ROUND 5 (FIX-2a): the permission grant/revoke entries over the
    // ONE governance mutation authority. Server-side everything: the
    // authority rides the CALLER identity the host already resolved (the
    // tool's Leader gate), rule PATHS canonicalize at the TARGET member's
    // durable effective workspace through the injected provider, and the
    // mutation itself is the same service every other entry uses.
    permission: {
      mutatePermission: permissionLaneMutate,
      // ROUND 7 (parent BLOCK-2): the TEAM context is the per-call ADDRESSED
      // ctx.rootSessionId the tool passes through this seam — never the boot
      // row's capture. Canonicalization and the mutation below share ONE
      // trusted addressed context per call.
      async canonicalizeFile(teamSessionId: string, targetInstanceId: string, path: string): Promise<string> {
        if (permissionCanonicalize === undefined) {
          throw new Error(
            'team_grant_permission: file-rule canonicalization is unwired (no fs provider seam on this root) — refusing, zero write',
          )
        }
        return permissionCanonicalize(path, permissionEffectiveWorkspace(teamSessionId, targetInstanceId))
      },
      canonicalizeExecIntent: permissionExecCanonicalize,
    },
  })
  teamToolsRef.current = tools

  // --- boot (create phase: fixture seed OR real fresh-root create + live
  // --- boot; resume phase: durable-identity load (T12-B2) + live boot) ---------------
  /**
   * The frozen deterministic SEED world (T12-B1: fixture-mode ONLY).
   *
   * Reachable only through the explicit `fixtureWorld` opt-in or the
   * documented legacy-compatibility trigger (non-empty `seedMembers` —
   * the old dev harness / legacy tests, plan §7-B1 "保留 helper 供旧
   * test/harness 使用"). The normal shipped create NEVER calls this.
   *
   * The deterministic seed puts of the frozen scenario contract (the
   * exact rows the previous harness seeded, moved INTO the production
   * root so the harness stays a pure consumer): the team root row, the
   * team-root binding, the leader member row (inst-leader — seeded
   * structurally from the frozen constants; its child session IS the
   * root session, matching the P6-T6-era seed the frozen W1 state
   * check asserts), and the row-config seed member pairs. Each put is
   * idempotent (skipped when the row already exists).
   */
  async function seedBootWorld(): Promise<void> {
    const teamSessions = repos.teamSessions
    const sessionBindings = repos.sessionBindings
    const memberInstances = repos.memberInstances
    if (teamSessions.get(rootSid) === undefined) {
      // BP6 writer audit (issue #2 blueprint-loading, plan §10,
      // category 3): the fixture boot seed explicitly seeds the registry
      // for the row anchor BEFORE its durable TeamSession put, so a
      // fixture world with an injected authority keeps the fresh-
      // TeamSession invariant (a fork child of a boot-world parent then
      // inherits an already-frozen snapshot). Factory worlds without an
      // authority skip the seeding (the legacy behavior).
      if (blueprintAuthority !== undefined) {
        await blueprintAuthority.freezeSnapshot(boundSnapshot())
      }
      const input = {
        rootSessionId: rootSid,
        blueprint: createBlueprintSnapshotRef({
          blueprintId: parseBlueprintId(String(blueprint.blueprintId)),
          revision: parseBlueprintRevision(String(blueprint.revision)),
          contentHash: parseBlueprintContentHash(String(blueprint.contentHash)),
        }),
        createdAt: new Date(0).toISOString(),
        generation: config.generation,
        ...(config.defaultWorkspace !== undefined
          ? { defaultWorkspace: config.defaultWorkspace }
          : {}),
      } as TeamSessionRecordInput
      await teamSessions.put(input)
    }
    if (sessionBindings.get(rootSid) === undefined) {
      await sessionBindings.put({
        kind: 'team-root',
        schemaVersion: 1,
        sessionId: rootSid,
      })
    }
    if (memberInstances.get(rootSid, LEADER_INSTANCE_ID) === undefined) {
      const leaderInput = {
        rootSessionId: rootSid,
        instanceId: LEADER_INSTANCE_ID,
        templateId: 'leader',
        label: 'leader',
        childSessionId: rootSid,
        ...(config.defaultWorkspace !== undefined
          ? { workspace: config.defaultWorkspace }
          : {}),
        lifecycle: 'RUNNING',
        createdAt: new Date(0).toISOString(),
        activityVersion: 1,
      } as MemberInstanceRecordInput
      await memberInstances.put(leaderInput)
    }
    for (const seed of config.seedMembers) {
      if (memberInstances.get(rootSid, seed.instanceId) !== undefined) continue
      const input = {
        rootSessionId: rootSid,
        instanceId: seed.instanceId,
        templateId: seed.templateId,
        label: seed.label,
        childSessionId: seed.childSessionId,
        ...(config.defaultWorkspace !== undefined
          ? { workspace: config.defaultWorkspace }
          : {}),
        lifecycle: 'RUNNING',
        createdAt: new Date(0).toISOString(),
        activityVersion: 1,
      } as MemberInstanceRecordInput
      await memberInstances.put(input)
    }
  }

  // --- T12-B1 — the fixture-world trigger (plan §7-B1) -------------------------------
  // The frozen deterministic seed world is reachable ONLY through:
  //   1. explicit opt-in — `fixtureWorld: true` (the plan's "test fixture
  //      mode": the preferred, explicit separation), or
  //   2. the documented legacy-compatibility trigger — a NON-EMPTY
  //      `seedMembers` (plan §7-B1 "保留 helper 供旧 test/harness 使用":
  //      the old dev harness and the legacy test worlds keep their
  //      seeded scenario rows).
  // The normal SHIPPED create sets neither (no flag, empty seedMembers)
  // and therefore NEVER reaches seedBootWorld: it runs the real
  // production create below.
  const fixtureWorld = config.fixtureWorld === true || config.seedMembers.length > 0

  let bootPromise: Promise<void> | undefined
  const boot = (): Promise<void> => {
    if (bootPromise !== undefined) return bootPromise
    // ISSUE #823 (round 132): a FAILED boot is retryable (the host's bounded
    // re-boot path re-enters here). A SUCCESSFUL boot keeps its resolved
    // promise (idempotent) and an in-flight boot is still deduped.
    const attempt = bootOnce()
    bootPromise = attempt.catch((error) => {
      bootPromise = undefined
      throw error
    })
    return bootPromise
  }
  const bootOnce = async (): Promise<void> => {
    // ISSUE #838 (round 173): the anchor-cold fact is per ATTEMPT, like the
    // #826 revive records cleared below — a retry must not inherit it.
    anchorColdState = undefined
    // The durable state THIS attempt found: the rollback boundary for a
    // create-boot that never produced a usable identity.
    const preexisting = {
      teamSession: repos.teamSessions.get(rootSid) !== undefined,
      binding: repos.sessionBindings.get(rootSid) !== undefined,
      members: new Set(repos.memberInstances.list(rootSid).map((row) => row.instanceId)),
      compatibility: (await repos.compatibility.get(rootSid)) !== undefined,
    }
    let liveBootStarted = false
    try {
    if (productionSubstratePlan !== undefined) {
      // pre-alpha3 W3-A (F1): the sync preset seam (`getSubstrate`) cannot
      // express a PENDING observation — it answers from the settled plan, or
      // fails closed. The plan is therefore settled BEFORE any boot effect,
      // so the root is only "ready" (the host awaits `boot()` before
      // resolving `teamRoot.ready`) once `getSubstrate` can answer. This is
      // what the post-commit member binds (`bindFreshMember`, which do NOT
      // go through the `bindFresh` wrapper's settle) rely on: a RESUME boot
      // re-binds members after ready, and the plan must already be settled.
      // A typed plan failure (e.g. the resolver's MALFORMED_DTO — no root
      // preset authority) rejects the boot: fail closed, never a guessed
      // persona. The `bindFresh` wrapper's settle of the SAME promise is
      // then a no-op (idempotent).
      await productionSubstratePlan
    }
    if (config.bootPhase === 'create') {
      if (fixtureWorld) {
        // The legacy/test fixture world (unchanged frozen contract).
        await seedBootWorld()
      } else {
        // T12-B1 — the REAL production create (plan §7-B1 target flow):
        // the shared create-and-start primitive (T12-B6) mints the
        // durable Team identity — TeamSession record + team-root binding
        // + Leader instance (honest v2 shape) — from the row's bound
        // blueprint and generation, with the row clock as createdAt.
        // Idempotent on re-run (existing-record verification branch):
        // re-booting a create over an already-created root re-verifies,
        // it never re-mints. ZERO fabricated members: nothing beyond the
        // canonical leader is seeded. No initialContext here: the real
        // Root Agent is created by live.boot() below (the live layer's
        // one-shot create phase creates the root agent for rootSid; an
        // empty seedMembers creates no member children) — the
        // target-agent ports stay untouched by the boot create.
        await createAndStartTeam({
          rootSessionId: parseRootSessionId(rootSid),
          blueprint: boundSnapshot(),
          generation: config.generation,
          // ISSUE #825 (round 136): the boot create admits the Officer AFTER
          // `live.boot()`, inside the fresh-first-boot rollback boundary.
          provisionOfficer: false,
          // A4-PR6 review round 1 (BLOCKER 1): the production boot
          // create is a real start entrance too — the gate runs before
          // the durable mint (disclosed in the PR body: a
          // warning-gated row now refuses to BOOT, not merely to
          // start-on-demand; fail closed is the point).
          gateMethod: 'boot.create',
          ...(config.defaultWorkspace !== undefined
            ? { defaultWorkspace: config.defaultWorkspace }
            : {}),
        })
      }
    } else {
      // T12-B2 — the REAL production resume (plan §7-B2 target flow):
      // LOAD the existing durable Team identity — the TeamSession
      // record, the team-root binding, the member residency (the Leader
      // row at minimum) — and fail closed when any of it is missing.
      // A resume NEVER re-mints: by construction this branch writes
      // nothing (the mint paths are the create branches only), and the
      // acceptance after create -> restart -> resume is the same
      // RootSessionId, the same MemberInstance, the same deterministic
      // child SessionIds, and no duplicate Team/member rows. The live
      // layer then reconciles the real Agents below (root resume + the
      // bound children, through the agents service only).
      if (repos.teamSessions.get(rootSid) === undefined) {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_RESUME_STATE_MISSING,
          `the resume of root "${rootSid}" found no durable TeamSession record — a resume loads the existing Team identity, it never mints one (the create boots it)`,
        )
      }
      const binding = repos.sessionBindings.get(rootSid)
      if (binding === undefined || binding.kind !== 'team-root') {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_RESUME_STATE_MISSING,
          `the resume of root "${rootSid}" found no durable team-root binding — a resume loads the existing Team identity, it never mints one`,
        )
      }
      if (repos.memberInstances.get(rootSid, LEADER_INSTANCE_ID) === undefined) {
        throw new TeamPluginError(
          TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_RESUME_STATE_MISSING,
          `the resume of root "${rootSid}" found no durable Leader member row — a resume loads the existing member residency, it never mints one`,
        )
      }
      // A4-PR6 review round 1 (BLOCKER 1): the resume entrance re-enters
      // the SAME gate `team.ensureRootLive` uses (the `checkEnsureRootLive`
      // entry) BEFORE the live layer resumes the Root Agent below — a
      // durable Team whose authority document faults or whose governance
      // warning stands unacknowledged must NOT become live through the
      // boot. The resume phase writes nothing; a refusal leaves the
      // durable state exactly as found.
      // A4-PR7 Task 7.2 — the named placement: between the row read above and
      // the FIRST durable write of the resume phase (`prober().probe`, below).
      // `boundSnapshot` could not serve here — it is derived from the anchor, and
      // a resumed Team is bound to its ROW — so this entrance asks the resolver
      // explicitly, which is also what makes the refusal the right one for a
      // migrated Team on a stale-anchor host (allowed) and an unmigrated Team on
      // a v3 host (refused). Zero compatibility/prober writes before it.
      requireBoundBlueprintStartable('boot.resume', rootSid)
      await startGovernanceGate('boot.resume', rootSid, 'resume')
    }
    // Boot-time initial compatibility state (wiring decision (x)): the
    // frozen runtime's new-work gate (admission/gate.ts) and activation
    // step 6 (activation/provider.ts) each create their OWN compatibility
    // authority per consultation; each authority owns its prober, and each
    // prober owns its promise-chain lock (compatibility/probe.ts — the
    // "one durable writer per prober" pattern). Concurrent first-work
    // consultations (E1) therefore run concurrent inline re-probes — and THAT
    // was where the corruption lived: until A4-PR7 `compat-atomic` each
    // re-probe replaced the state with a NON-ATOMIC delete + put, so a
    // post-probe re-read could land in another probe's delete -> put gap,
    // observe no state at all, and fail closed with no-state-after-reprobe
    // (invariant 50's fail-closed reading) — while the same gap could swallow
    // the state permanently under a crash. That window is closed at the seam
    // now: one state transition is ONE generation-checked write inside the
    // domain write chain, no probe deletes, and a consultation whose probe
    // loses the check converges on the winner's row (`compat-atomic/FINDINGS.md`).
    // THIS BOOT PROBE STAYS, for the reason that still holds: it establishes
    // the initial generation once, before any consultation races for it, so the
    // first-work consultations find a fresh durable state and skip the inline
    // re-probe entirely — one probe per team at boot instead of one per
    // concurrent consultation whose surplus writes would then be discarded by
    // convergence. It is no longer a workaround for a durability hole, and it
    // never closes the race for callers that boot past it (the seam does that).
    // Idempotent: an existing state row (the resume boots, same home) is left
    // untouched.
    if ((await repos.compatibility.get(rootSid)) === undefined) {
      await prober().probe(PROBE_TRIGGERS.STALE_GENERATION_BEFORE_NEW_WORK)
    }
    // Boot-phase durable content (T12-B1 / T12-B2): the FIXTURE create
    // seeds the frozen scenario rows (teamSessions row + team-root
    // binding + leader + seed member rows, no child `team-member`
    // bindings); the REAL create runs the canonical fresh-root binding
    // (TeamSession + team-root binding + Leader mint — no fabricated
    // members); the RESUME phase writes nothing new — it LOADS the
    // existing durable Team identity (TeamSession + team-root binding +
    // Leader member row, fail-closed when any is missing — T12-B2: a
    // resume never re-mints) and then re-establishes the live residency
    // through the agents service only (resume of the root + the bound
    // children; create of the root happens in the create phase only).
    // The cold rehydration nodes (A06 / A09) remain assembled and
    // reachable on the root surface (T1-proven against a consistent
    // fresh world) but are DORMANT in the boot flow: driving them at
    // resume would require durable state the boot flow does not own.
    // R2-1: restore the durable PolicyState transitions of this root
    // (admitted by a previous process) into the in-memory mutation cache
    // BEFORE the live flow — the projection and the remote surface must
    // already report the durable state on the first read of a resumed
    // root (the durable ledger is the source of truth; module docs:
    // ./durable-mutation-store.js). No-op on a fresh world (empty
    // ledger lane).
    await durableMutation.preload()
      // ISSUE #823 (round 132): only a failure AT OR AFTER the live boot is a
      // runtime BOOT failure. A governance/admission gate refusal happens
      // BEFORE this line and is a typed CONTRACT outcome: the existing laws
      // pin that the minted row/binding stays (NOT-LIVE, zero agent effect)
      // and that a refused resume writes NOTHING. Bookkeeping those as boot
      // failures would erase/mutate exactly the durable evidence those laws
      // assert, so the rollback/marker boundary is this flag.
      liveBootStarted = true
      // ISSUE #838 (round 173) — the durable `team-root` row's Session log is
      // gone: the live resume of THIS root's residency cannot happen, but the
      // durable Team identity is intact and every other operation (including
      // `team.create`) is unaffected. That is a PER-ROOT condition, exactly
      // like the #826 non-anchor revives: record the anchor TYPED COLD and
      // keep the runtime booted. Any OTHER boot error stays fatal (the
      // negative arm pins it) — the fatality is narrowed, never removed.
      // Only a RESUME has a durable identity to go cold; a CREATE boot that
      // sees a missing log is a genuine anomaly and stays fatal (its rollback
      // boundary then still applies).
      try {
        await live.boot()
      } catch (error) {
        if (config.bootPhase !== 'resume' || !isSessionLogMissing(error)) throw error
        const detail = error instanceof Error ? error.message : String(error)
        anchorColdState = {
          code: coldReviveUnavailableCode,
          cause: 'session-persistence-not-found',
          message:
            `the anchor Team root's Session log is missing (${detail}) — the durable Team identity is intact, ` +
            'but its live Leader residency cannot be resumed; this root is COLD and the runtime keeps booting',
        }
        console.error(
          `[dsh-agent-team] ISSUE #838: the anchor Team root '${rootSid}' is COLD ` +
            `(session-persistence-not-found: ${detail}) — the boot CONTINUES (a missing Session log is a per-root ` +
            'condition, never a host-boot failure); the anchor has no live Leader tool surface and the ordinary-open ' +
            'path refuses this root; team.create and every other durable Team root stay available',
        )
      }
      // ISSUE #825 (round 136): the CREATE boot admits the Blueprint's authored
      // Officer as part of creation (not lazily on the first ask). A failure
      // here is INSIDE the `liveBootStarted` boundary, so a first-boot failure
      // rolls back the rows this attempt minted — never an Officer-less Team.
      // A resume writes nothing new: the durable identity (including the
      // Officer row minted at create) is loaded, not re-minted.
      if (config.bootPhase === 'create') {
        await ensureReviewOfficer(rootSid, { strict: true })
      }
      // ISSUE #825: record WHY a hold could not be routed even though the
      // Officer exists (the host opt-in is absent) — the durable config fact
      // that makes "no review plane" distinguishable from "Officer refused".
      if (config.bootPhase === 'create') {
        await recordReviewRoutingInactive()
      }
      // ISSUE #823 (round 132): the degrade-first deny application records its
      // dropped names on the durable compatibility state (non-silent, and it
      // does NOT flip the row to BLOCKED_WARNING — the row must stay usable).
      await recordToolDenyDegradations()
      // A successful (re-)boot clears the synthetic boot-failure marker; the
      // other outcomes (and their status) are preserved.
      await clearBootFailure()
      // ISSUE #826 (round 137) — the anchor's boot attempt has resolved from
      // here on (ISSUE #838: a missing anchor Session log resolved it as a
      // COLD anchor, with its own record, rather than a boot failure), so
      // the boot now reconciles the OTHER durable Team roots: each one is
      // either revived in-process (live Leader + team tool surface) or recorded
      // COLD with its typed reason. The call can never throw (per-root
      // try/catch + a guarded enumeration), so no non-anchor root can fail the
      // anchor's boot; it runs on BOTH phases because a restart is exactly a
      // `resume` boot that must find the roots the domain already knows. It
      // performs ZERO durable writes and re-delivers NO handoff context.
      try {
        await reviveDurableTeamRoots()
      } catch (error) {
        // Unreachable by construction; if it ever happens the anchor boot must
        // still succeed, with every non-anchor root left unproven (the ordinary
        // open path then fails closed through `coldEnumerationFailure`).
        const failure = bootFailureOf(error)
        coldEnumerationFailure = {
          code: coldReviveUnavailableCode,
          cause: failure.code,
          message: `the durable team-root revive pass failed: ${failure.detail}`,
        }
        console.error(
          `[dsh-agent-team] ISSUE #826: the durable team-root revive pass failed (${failure.code}: ${failure.detail}) — ` +
            'the anchor stays booted; every non-live durable Team root is treated as COLD',
        )
      }
    } catch (error) {
      const failure = bootFailureOf(error)
      try {
        if (!liveBootStarted) {
          // Pre-live refusal: the failed attempt wrote nothing outside the
          // documented admission contract; nothing to roll back or mark.
        } else if (config.bootPhase === 'create' && !preexisting.teamSession) {
          // ROLLBACK (no dirty durable write on a failed first boot): delete
          // ONLY the rows this attempt minted. The next open resolves to
          // `create` again — and the live boot's create branch ADOPTS the
          // root/seed SESSION LOG this attempt may have already persisted
          // (`ensureMaterialized` runs before the admission refusals, and the
          // session log is NOT ours to delete): it resumes a durable session
          // instead of re-creating it, so the retry cannot die on upstream
          // SessionAlreadyExistsError. See agent-bindings.mjs `boot()`
          // (issue #858) — this rollback is exactly why that adopt branch
          // exists, not an optional convenience.
          for (const member of repos.memberInstances.list(rootSid)) {
            if (!preexisting.members.has(member.instanceId)) {
              repos.memberInstances.delete(rootSid, member.instanceId)
            }
          }
          if (!preexisting.binding) repos.sessionBindings.delete(rootSid)
          if (!preexisting.compatibility) repos.compatibility.delete(rootSid)
          repos.teamSessions.delete(rootSid)
        } else {
          // An EXISTING row cannot be rolled back without destroying durable
          // Team identity: record the typed failure instead. The open path
          // recognises it (and reconciles a changed anchor), and a bounded
          // re-boot clears it on success.
          await recordBootFailure(failure)
        }
      } catch (secondary) {
        console.error(
          `[dsh-agent-team] boot-failure bookkeeping failed for ${rootSid}: ${secondary instanceof Error ? secondary.message : String(secondary)}`,
        )
      }
      throw error
    }
  }

  // --- close ------------------------------------------------------------------------------------------
  let closeStarted = false
  const close = async (): Promise<void> => {
    if (closeStarted) return
    closeStarted = true
    // pre-alpha3 PR-A: there are no scheduled durable writes to flush —
    // the governance mutation authority commits every durable fact row
    // BEFORE its ack (commit-before-ack), so nothing is pending here.
    await live.close()
    // R139 / ISSUE #824 — accepted Root work runs a detached settlement
    // tail; close must not leave it unawaited (aborts + records a durable
    // delivery-fault fact for anything that never ran).
    await rootWorkTails.drain()
    await domain.close()
  }

  // --- pre-alpha3 W3-B (review fix F7, guide §6) — the production requirement-fact writers ----------
  // The durable human decisions of the creation preflight as ROOT-LEVEL
  // services (the frozen remote contract v1–v6 gains NO method — the UI
  // flow consumes the typed preflight result and re-drives the creation).
  // Both writers resolve the NAMED bound snapshot from the catalog (an
  // explicit revision — no "latest"), validate fail-closed against the
  // bound blueprint (a typed refusal leaves ZERO writes), and write ONE
  // fact row commit-before-ack over the frozen `compatibility` category
  // (a write failure propagates; the ack never precedes the durable
  // write). Production path only (the `requirementFacts` authority
  // present — the writers evaluate on the LIVE feeds; factory worlds have
  // no live source, so the surface stays absent).
  let requirementAuthority: TeamProductionRoot['requirementAuthority']
  if (requirementFacts !== undefined) {
    const authority = requirementFacts
    const resolveNamedSnapshot = (blueprintId: string, revision: string): TeamBlueprint =>
      catalog.resolve(blueprintId, revision)
    const freshTeamFacts =
      (bound: TeamBlueprint): (() => Promise<readonly EnvironmentFact[]>) =>
      () =>
        authority.provider
          .resolveFacts({ requirements: scopeRequirementInputsOf(bound).team, scope: { kind: 'team' } })
          .then((resolution) => resolution.environmentFacts)
    const freshTemplateFacts =
      (bound: TeamBlueprint): ((templateId: string) => Promise<readonly EnvironmentFact[]>) =>
      (templateId) => {
        const templateInputs = scopeRequirementInputsOf(bound).templates
        return authority.provider
          .resolveFacts({
            requirements: templateInputs[templateId] ?? [],
            // Blocker-1: the template scope carries its role identity
            // (the bound blueprint knows its leader template id — the
            // leader IS the root: the root mounts config.rootPresetId).
            scope: { kind: 'template', templateId, role: requirementFactScopeRoleOf(bound.leader.templateId, templateId) },
          })
          .then((resolution) => resolution.environmentFacts)
      }
    // pre-alpha3 W3-B (review fix F7, guide §6): the requirement-fact
    // write port with the PRE-TEAM variant selected per input — the
    // refuse→consent→re-drive workflow writes the durable fact BEFORE
    // the TeamSession record is minted (no stamp to advance: the
    // record lands with the fresh generation and the next post-bind
    // fact catches the stamp up, the documented v1 lag model); once the
    // record EXISTS the stamped `put` applies (the S1-A push stamp).
    const factLedgerFor = (rootSessionId: string): RequirementFactLedger => ({
      allocateSequence: () => repos.ledger.allocateSequence(),
      put: (entry) =>
        repos.teamSessions.get(rootSessionId) === undefined
          ? repos.ledger.putPreTeam(entry)
          : repos.ledger.put(entry),
    })
    requirementAuthority = {
      grantDegradationConsent: (input) =>
        (async () => {
          const bound = resolveNamedSnapshot(input.blueprintId, input.revision)
          return grantDegradationConsent({
            ledger: factLedgerFor(input.rootSessionId),
            blueprint: bound,
            rootSessionId: input.rootSessionId,
            requirementId: input.requirementId,
            generation: input.generation,
            consentedBy: input.consentedBy,
            // Finding J (2026-10-01): the consent scope (explicit or
            // derived by the writer; the stamp keys the durable fact).
            ...(input.scopeKey !== undefined ? { scopeKey: input.scopeKey } : {}),
            environmentFacts: freshTeamFacts(bound),
            templateEnvironmentFacts: freshTemplateFacts(bound),
            now,
          })
        })(),
      setTemplateAvailability: (input) =>
        (async () => {
          const bound = resolveNamedSnapshot(input.blueprintId, input.revision)
          return setTemplateAvailabilityFact({
            ledger: factLedgerFor(input.rootSessionId),
            blueprint: bound,
            rootSessionId: input.rootSessionId,
            templateId: input.templateId,
            available: input.available,
            now,
          })
        })(),
    }
  }

  return {
    config,
    domain,
    storageSeam,
    catalog,
    blueprint,
    policyReader,
    leaderIdentity,
    intent,
    compatibility,
    rootBinding,
    memberResidency,
    binder,
    slots: { persona, model, capability },
    provider,
    runtime: guardedRuntime,
    lifecycle: { service: lifecycleService, commit: lifecycleCommit },
    mutation,
    // pre-alpha3 PR4 — the assembled permission plane (undefined when the
    // overlay port was not injected; see TeamProductionRoot.permissionPlane).
    permissionPlane,
    // ROUND 7 (R-B wiring requirement): the ROOT-ASSEMBLED remote dispatcher
    // (the same ports/principal basis the mounted registration uses) so the
    // production-entry regressions exercise the real router → real root
    // closures, not a hand-built options object.
    ...(remoteSurfaces === undefined ? {} : { remoteDispatcher: remoteSurfaces.dispatcher }),
    messaging,
    control,
    ...(alpha6ReviewWakeTurnStart === undefined ? {} : { alpha6TurnLatchStart: alpha6ReviewWakeTurnStart }),
    ...(alpha6ReviewWakeTurnEnd === undefined ? {} : { alpha6TurnLatchEnd: alpha6ReviewWakeTurnEnd }),
    ...(alpha6RecoverWakeLatches === undefined
      ? {}
      : { alpha6RecoverWakeLatches }),
    ...(alpha6WakeUserStop === undefined ? {} : { alpha6WakeUserStop }),
    ...(alpha6WakeUserResume === undefined ? {} : { alpha6WakeUserResume }),
    activity,
    fork,
    handoff,
    handoffRead,
    legacy,
    workspaceAttach,
    projection,
    seams,
    live,
    tools,
    boot,
    close,
    // ISSUE #823 (round 132): the durable boot-failure fact is written by the
    // root itself (above); this additive read lets the host's bounded retry
    // and the open-path reconciliation ask the SAME authoritative row instead
    // of keeping a second in-memory explanation.
    readBootFailure: async () => {
      const row = await repos.compatibility.get(rootSid)
      const outcomes = row?.outcomes as Record<string, unknown> | undefined
      const marker = outcomes?.['bootFailure'] as Record<string, unknown> | undefined
      if (marker === undefined) return undefined
      return { code: String(marker['code'] ?? ''), detail: String(marker['detail'] ?? '') }
    },
    // pre-alpha3 W2-A (review fix F1, guide §2.3): the runtime
    // requirement-facts authority (the #40 live environment source) —
    // present only in the production host entry world (the additive-
    // optional param; factory worlds carry none, the surface stays absent).
    requirementFacts,
    // pre-alpha3 W3-B (review fix F7, guide §6): the production
    // requirement-fact writers (the durable consent grant + the template
    // disable/enable) — present only in the production host entry world.
    ...(requirementAuthority !== undefined ? { requirementAuthority } : {}),
  }
}

