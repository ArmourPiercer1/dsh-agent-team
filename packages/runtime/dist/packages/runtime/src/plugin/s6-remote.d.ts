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
import { type RemoteLedgerEntryValue } from '../../../remote/src/contracts/types.js';
import type { RemoteSafeRecord } from '../../../remote/src/contracts/remote-safe.js';
import type { ControlCorruptLegRecord } from '../../control/types.js';
import type { HostSurfaceDenial } from './vnext/host-surface-refusal.mjs';
import type { RemoteDispatcher } from '../../../remote/src/handlers/dispatch.js';
import type { TeamRootWireRow } from '../team-ownership-index.js';
import type { BlueprintVersionState } from './blueprint-authority.js';
import { TeamPluginError } from './types.js';
import type { RemoteHandlerRegistration, RemoteQueryCommandCompletion, ServerPrincipalDerivation, WorkspaceAttachPort } from './types.js';
import type { ServerPrincipalContext } from './s6-principal.js';
import type { SessionReadStateDurableValue } from './team-read-state.js';
import type { TeamDomainRepositories } from '../../../storage/repositories/index.js';
import type { ActionCaller, TeamRuntime, TeamRuntimeActionOutcome } from '../../admission/index.js';
import type { AdmitRootInitialWork } from '../../action-router/index.js';
import type { LifecycleService } from '../../lifecycle/index.js';
import type { MessagingCoordinator, SendTeamMessageOutcome, SendTeamMessageRequest } from '../../messaging/index.js';
import type { PolicyStateTransitionRecord } from '../../mutation/index.js';
import type { GovernanceMutationService } from '../../governance/index.js';
import type { CompatibilityProber } from '../../compatibility/index.js';
/**
 * The remote-facing subset of the per-TeamSession compatibility prober.
 * The compatibility.* remote methods operate on the ADDRESS-RESOLVED
 * TeamSession (never the boot root's prober), so the production root
 * supplies a per-root factory: one lazily-created prober per addressed
 * root, serialized on that root's shared coordination chain. The FULL
 * `CompatibilityProber` (incl. the new-work gate) stays host-internal —
 * the remote surface never admits work.
 */
export type S6RemoteCompatibilityOperations = Pick<CompatibilityProber, 'current' | 'probe' | 'acknowledge'>;
import type { EnvironmentFact } from '../../../domain/compatibility/src/index.js';
import type { RequirementFactsResolution } from '../../requirement-facts/index.js';
import type { BlueprintCatalog, TeamBlueprint } from '../../../domain/blueprint/src/index.js';
import type { ColdRootBindingInput, FreshRootBindingInput, RootBindingResult } from '../../root-binding/index.js';
import type { HandoffService } from '../../handoff/index.js';
import type { LegacyHomePort, LegacyInspectFn } from './legacy-surface.js';
import type { ProjectionService } from '../../projection/index.js';
import type { GovernanceWarningService, GovernanceStartOutcome } from '../../governance-warning/index.js';
import type { InterventionControlSource, RequiredAuthorityFacts, RequiredAuthorityReaderInput } from '../../intervention/index.js';
/**
 * ROUND 83 — the EXISTING host-surface wire code, reused (NO new wire code) for the work-delivery
 * seam's fail-closed absence. A row that does not wire the delivery port (`messaging` for
 * `member.send`, `admission` for `member.create` / `member.followup`) cannot deliver work, and it
 * must say so TYPED before the handler body — never crash out of a handler into `internal-error`.
 * The wire semantics stay "this S6 command is not available through this row's management plane";
 * the `details.reason` names the missing seam.
 */
export declare const S6_WORK_DELIVERY_SEAM_CODE = "ADMISSION_REMOTE_UNAVAILABLE";
/** The stable error codes the S6 remote surfaces throw (CR-4/CR-12 boundary). */
export declare const S6_REMOTE_ERROR_CODES: {
    /** A34 — the ledger-page tracker rejected the page (the 20.5/20.6 boundary). */
    readonly LEDGER_PAGE_REJECTED: "TEAM_REMOTE_LEDGER_PAGE_REJECTED";
    /** A31 — no durable compatibility state to read (fail-closed). */
    readonly COMPATIBILITY_STATE_ABSENT: "TEAM_REMOTE_COMPATIBILITY_STATE_ABSENT";
    /** A31 — the durable compatibility state is structurally malformed. */
    readonly COMPATIBILITY_STATE_MALFORMED: "TEAM_REMOTE_COMPATIBILITY_STATE_MALFORMED";
    /** A31 — the requested PolicyState is outside the bound blueprint's closed set. */
    readonly POLICY_STATE_UNKNOWN: "TEAM_REMOTE_POLICY_STATE_UNKNOWN";
    /** A31 — a catalog revision is not a safe integer (host bug, fail-closed). */
    readonly CATALOG_REVISION_MALFORMED: "TEAM_REMOTE_CATALOG_REVISION_MALFORMED";
    /** A31 — a durable ledger entry is structurally malformed (fail-closed). */
    readonly LEDGER_ENTRY_MALFORMED: "TEAM_REMOTE_LEDGER_ENTRY_MALFORMED";
    /** A31 — handoff.prepare: the production root exposes no source-session read surface. */
    readonly HANDOFF_PREPARE_UNAVAILABLE: "TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE";
    /** A31 — legacy.inspect: no legacy home port is bound to this root. */
    readonly LEGACY_HOME_UNAVAILABLE: "TEAM_REMOTE_LEGACY_HOME_UNAVAILABLE";
    /** A31 — an instance-scoped override request carries no target instance. */
    readonly OVERRIDE_TARGET_REQUIRED: "TEAM_REMOTE_OVERRIDE_TARGET_REQUIRED";
    /** A31 — team.create names a blueprint snapshot the bound TeamSession does not carry. */
    readonly TEAM_CREATE_BLUEPRINT_MISMATCH: "TEAM_REMOTE_TEAM_CREATE_BLUEPRINT_MISMATCH";
    /** D-3 — team.create: the live glue exposes no root-agent start port (a
     *  created team must own a live leader; failing closed). */
    readonly TEAM_CREATE_ROOT_START_UNAVAILABLE: "TEAM_REMOTE_TEAM_CREATE_ROOT_START_UNAVAILABLE";
    /** D-3 — team.create: starting the root (leader) agent of the created or
     *  retained root failed (the durable bind is preserved; the retry
     *  re-drives the start on the cold path). */
    readonly TEAM_CREATE_ROOT_START_FAILED: "TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED";
    /** TCM vNext §15.5 — v2 team.create: no registered workspace for the
     *  requested path (typed at the workspace port BEFORE any durable
     *  effect; the upstream reason rides in the message). The closed wire
     *  code the M1 backing vocabulary established for this condition. */
    readonly TEAM_CREATE_WORKSPACE_NOT_FOUND: "TEAM_CREATE_WORKSPACE_NOT_FOUND";
    /** TCM vNext §15.6 — v2 team.create cold retry: the durable
     *  `defaultWorkspace` differs from the requested canonical workspace
     *  path (zero writes). */
    readonly TEAM_CREATE_WORKSPACE_MISMATCH: "TEAM_CREATE_WORKSPACE_MISMATCH";
    /** TCM vNext §15.6 — v2 team.create: the public `Workspace.attachSession`
     *  rejected AFTER the durable bind (the bind is preserved — the typed
     *  retryable failure; the retry re-drives the attach, idempotent
     *  upstream). */
    readonly TEAM_CREATE_WORKSPACE_ATTACH_FAILED: "TEAM_CREATE_WORKSPACE_ATTACH_FAILED";
    /** TCM vNext §15.8 — the Root initial-work paths (the v1 create's
     *  `initialWork` + the v2 `team.admitInitialWork`): the production root
     *  exposes no Root initial-work authority (glue without the
     *  `deliverRootWork` port) — fail-closed BEFORE any durable effect. */
    readonly TEAM_CREATE_ROOT_WORK_UNAVAILABLE: "TEAM_CREATE_ROOT_WORK_UNAVAILABLE";
    /** TCM vNext §15.6 — the Root initial work: same token, different
     *  canonical payload (the strategy's typed ROOT_WORK_PAYLOAD_MISMATCH,
     *  zero writes; mapped onto the M1 closed wire vocabulary). */
    readonly TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH: "TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH";
    /** TCM vNext §15.6 — the Root initial work: a delivery fault (the
     *  durable admission is retained, no terminal fact; the same-token
     *  retry recovers. The strategy's WORK_DELIVERY_FAILED mapped onto the
     *  M1 closed wire vocabulary). */
    readonly TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED: "TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED";
    /** D1 (Team D1-D6 repair v2, remote contract v3) — team.listRoots:
     *  the host wiring exposes no listRoots port (the TeamDomain
     *  repositories are not reachable from this root) — fail-closed
     *  BEFORE any read; never a silent empty list. */
    readonly TEAM_ROOTS_UNAVAILABLE: "TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE";
    /** D1 (Team D1-D6 repair v2, remote contract v3) — team.ensureRootLive:
     *  the v3 method is reserved; the production host handler is wired by
     *  D2 (over the live glue's `ensureLiveAgent`, A3 Q2). Until then the
     *  method fails closed typed — NEVER a silent success. */
    readonly TEAM_ROOT_LIVE_NOT_IMPLEMENTED: "TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED";
    /** D2-RESERVED (A3 Q2) — the ensureRootLive glue port is absent. */
    readonly TEAM_ROOT_LIVE_PORT_UNAVAILABLE: "TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE";
    /** D2-RESERVED (A3 Q2) — the root has no durable session artifact. */
    readonly TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT: "TEAM_REMOTE_TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT";
    /** D2-RESERVED (A3 Q2) — the session is already live OUTSIDE the Team glue. */
    readonly TEAM_ROOT_LIVE_OUTSIDE_TEAM: "TEAM_REMOTE_TEAM_ROOT_LIVE_OUTSIDE_TEAM";
    /** D2-RESERVED (A3 Q2) — the glue start failed for another reason. */
    readonly TEAM_ROOT_LIVE_START_FAILED: "TEAM_REMOTE_TEAM_ROOT_LIVE_START_FAILED";
    /** A4-PR6 (plan §6.A) — the Team start gate found an UNACKNOWLEDGED
     *  governance warning for the bound v3 documents: the durable root row
     *  EXISTS and stays NOT LIVE (the Leader does not start; zero agent
     *  creation). Acknowledgement re-enters the SAME gate through
     *  `team.ensureRootLive` — the wire error is the pointer, the warning
     *  itself is discovered through `intervention.list` (the wire-level 6.A
     *  test owns that ride; the message must never be the only carrier). */
    readonly TEAM_START_GOVERNANCE_WARNING: "TEAM_REMOTE_TEAM_START_GOVERNANCE_WARNING";
    /** A4-PR6 — the start-gate authority-document read FAILED CLOSED
     *  (unreadable or corrupt): start is blocked and the condition is NOT
     *  acknowledgeable (plan:602). */
    readonly TEAM_START_GOVERNANCE_CORRUPT: "TEAM_REMOTE_TEAM_START_GOVERNANCE_CORRUPT";
    /** A4-PR6 — reserved arm (PR7 7.2 replaces the v1/v2 bridge with this
     *  refusal): NO acknowledgement clears it, in PR6 or after (plan:594).
     *  Unreachable through the PR6 bridge; the code exists so the wire
     *  vocabulary is complete before the flip. */
    readonly TEAM_START_MIGRATION_REQUIRED: "TEAM_REMOTE_TEAM_START_MIGRATION_REQUIRED";
    /** F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) —
     *  team.resolveControl: the host wiring exposes no control-service
     *  closure (the durable control plane is not reachable from this
     *  root) — fail-closed BEFORE any decision; NEVER a silent success
     *  (never a default decision, never a no-op). */
    readonly TEAM_RESOLVE_CONTROL_UNAVAILABLE: "TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE";
    /** C1 (restart-recovery, guide §10.2/§12) — team.prepareOrdinaryOpen:
     *  the host wiring exposes no ordinary-open permit armer (no
     *  activation fence) — fail-closed BEFORE arming anything; NEVER a
     *  silent success (a `permitted: true` response must always have
     *  armed the one-shot permit). Host-side vocabulary: the wire
     *  exposure of the method is Commit 3 (the frozen Remote catalog). */
    readonly TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE: "TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE";
    /** ISSUE #826 (round 137) — team.prepareOrdinaryOpen against a durable
     *  Team root that the boot could NOT bring back to life (a typed COLD
     *  root): the ordinary-mode permit is NOT armed. The demotion of a
     *  durable Team root to a plain Session Agent would remove the Leader
     *  tool surface silently, so it is refused typed BEFORE any arming —
     *  the refusal carries the boot's COLD cause. An explicit demotion, if
     *  ever offered, must be its own user-visible act; it can never ride
     *  the ordinary-open path. Nothing is written here (a refusal leaves
     *  the durable rows exactly as found). */
    readonly TEAM_ROOT_COLD_REVIVE_UNAVAILABLE: "TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE";
    /** team-view-sync-complete (remote contract v6) — team.getReadState:
     *  the host wiring exposes no read-state closure (the durable
     *  session-affiliation resolver is not reachable from this root) —
     *  fail-closed BEFORE any read; NEVER a silent `none` (a `none` answer
     *  must always rest on a positively confirmed no-affiliation). */
    readonly TEAM_READ_STATE_PORT_UNAVAILABLE: "TEAM_REMOTE_TEAM_READ_STATE_PORT_UNAVAILABLE";
    /** team-view-sync-complete (remote contract v6) — the v6 projection
     *  freshness pair: the host wiring exposes no live-token closure (the
     *  semantic-live-state token cannot be computed) — fail-closed. PR #35
     *  second follow-up P0-2: the v6 PROJECTION no longer calls this port
     *  (its token is computed from the same snapshot's projection members),
     *  so the port serves the LIGHTWEIGHT `team.getReadState` probe only —
     *  a team relation whose token cannot be computed fails the read
     *  typed, never with a null token. */
    readonly TEAM_LIVE_TOKEN_PORT_UNAVAILABLE: "TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE";
};
export type S6RemoteErrorCode = (typeof S6_REMOTE_ERROR_CODES)[keyof typeof S6_REMOTE_ERROR_CODES];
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
    readonly code: string;
    readonly cause: string;
    readonly message: string;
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
export declare function governanceStartRefusal(method: string, outcome: Exclude<GovernanceStartOutcome, {
    status: 'open';
}>): TeamPluginError;
/**
 * The admission request the `member.create` / `member.send` /
 * `member.followup` handlers build (the structural mirror of the frozen
 * `RemoteAdmissionRequest`). `callerClaim` is the CLIENT'S claim: it is
 * input to the server-side principal derivation (A32) and NEVER authority —
 * the port acts on the derived caller only (plan §20.3, CR-4).
 */
export interface S6RemoteAdmissionRequest {
    readonly rootSessionId: string;
    readonly action: 'create-member' | 'send-message' | 'follow-up';
    /** The client's caller claim (derivation input only). */
    readonly callerClaim: unknown;
    readonly requestToken: string;
    readonly targetInstanceId?: string;
    readonly delegationTemplateId?: string;
    readonly delegationInstanceId?: string;
    readonly body?: string;
    readonly subject?: string;
    readonly payload?: RemoteSafeRecord;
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
    readonly tool: 'bash' | 'pwsh';
    readonly command: string;
    readonly workdir?: string;
    readonly run_in_background?: boolean;
    readonly timeoutMs?: number;
    readonly sandbox_permissions?: string;
}
export interface S6RemotePermissionMutateRequest {
    readonly teamSessionId: string;
    readonly memberInstanceId: string;
    /** The client's actor claim (derivation input only — the port authority
     *  comes from the derived ActionCaller, never from this field). */
    readonly actorClaim: unknown;
    readonly kind: 'grant_instance' | 'revoke_permission';
    readonly mutationId: string;
    /** ROUND 7: REQUIRED provenance (the wire contract requires it; the
     *  governance kernel always did). */
    readonly reason: string;
    readonly rules: readonly {
        readonly operationClass: string;
        readonly matcher: {
            readonly kind: 'exact' | 'subtree';
            readonly value: string;
        } | {
            readonly kind: 'exec';
            readonly intent: S6RemotePermissionExecIntent;
        };
        readonly effect: 'allow' | 'ask' | 'deny';
    }[];
}
export interface S6RemoteOverrideSetRequest {
    readonly teamSessionId: string;
    readonly capability: string;
    readonly value: RemoteSafeRecord;
    /** The client's actor claim (derivation input only). */
    readonly actorClaim: unknown;
    readonly scope?: 'team' | 'instance';
    readonly targetInstanceId?: string;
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
    readonly expectedGeneration?: number;
}
/** The `override.reset` request (the structural mirror of the frozen shape). */
export interface S6RemoteOverrideResetRequest {
    readonly teamSessionId: string;
    readonly capability: string;
    /** The client's actor claim (derivation input only). */
    readonly actorClaim: unknown;
    readonly scope?: 'team' | 'instance';
    readonly targetInstanceId?: string;
    /**
     * pre-alpha3 W1 fix-A (F10) — the client-supplied slot-generation
     * guard (remote contract v7, optional): ABSENT is legacy-compatible
     * (no conflict check); PRESENT is the optimistic guard — the
     * Governance service compares it against the current slot winner
     * INSIDE the shared chain and answers the typed
     * `OVERRIDE_GENERATION_CONFLICT` with zero write on mismatch. A
     * plain (server-parsed) value — NEVER a client claim of authority.
     */
    readonly expectedGeneration?: number;
}
/** The `policyState.set` request (the structural mirror of the frozen shape). */
export interface S6RemotePolicyStateSwitchRequest {
    readonly teamSessionId: string;
    readonly target: RemoteSafeRecord;
    /** The client's actor claim (derivation input only). */
    readonly actorClaim: unknown;
}
/**
 * The migration state of ONE catalog identity, as `catalog.list` carries it
 * (A4-PR7 Ruling 1). The producer is the Blueprint authority's own listing, so the
 * value on the wire is the value `resolve()` refuses on — one carrier seen twice,
 * never two carriers that can disagree.
 */
export interface S6CatalogMigrationState {
    readonly blueprintId: string;
    /** The revision in the identity's OWN spelling (the catalog's revision string). */
    readonly revision: string;
    /**
     * The DOCUMENT version the identity's own document declares — absent when the
     * document could not be read at all. Absent is not zero, not `1`, and not the
     * storage row's L3 stamp: the wire omits the field rather than ship a number an
     * operator would read as a version and act on (finding F1: a frozen row's
     * `2` was the storage shape's number, not the Blueprint's).
     */
    readonly schemaVersion?: number;
    readonly migrationState: BlueprintVersionState;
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
    readonly broken?: string;
}
/** Port 1/12 — blueprint catalog discovery (`catalog.*`). */
export interface S6RemoteCatalogPort {
    /**
     * Every blueprint the catalog knows: its revisions AND each revision's migration
     * state, i.e. `{ blueprintId, revisions: number[], revisionStates: […] }`.
     */
    list(): Promise<readonly RemoteSafeRecord[]>;
    get(blueprintId: string, blueprintRevision?: number): Promise<RemoteSafeRecord>;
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
    probe(blueprintId: string, blueprintRevision: number | undefined, environmentFacts: readonly RemoteSafeRecord[]): Promise<RemoteSafeRecord>;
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
    create(rootSessionId: string, blueprintId: string, blueprintRevision?: number, initialWork?: RemoteSafeRecord): Promise<RemoteSafeRecord>;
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
    create(rootSessionId: string, blueprintId: string, blueprintRevision: number | undefined, workspace: string | undefined): Promise<RemoteSafeRecord>;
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
    admit(rootSessionId: string, requestToken: string, prompt: string, attachedContext: string | undefined): Promise<RemoteSafeRecord>;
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
    listRoots(): Promise<readonly TeamRootWireRow[]>;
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
    ensureRootLive(teamSessionId: string): Promise<RemoteSafeRecord>;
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
    prepareOrdinaryOpen(teamSessionId: string): Promise<RemoteSafeRecord>;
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
    resolveControl(teamSessionId: string, requestId: string, decision: 'allow' | 'deny', note: string | undefined, caller: ActionCaller): Promise<RemoteSafeRecord>;
}
/** Port 4/12 — the whole-projection observation (`team.getProjection`). */
export interface S6RemoteProjectionPort {
    project(teamSessionId: string): Promise<RemoteSafeRecord>;
}
/** Port 5/12 — the durable ledger behind the D-5 slicer (`team.getLedgerPage`). */
export interface S6RemoteLedgerPort {
    listEntries(teamSessionId: string): Promise<readonly RemoteLedgerEntryValue[]>;
    countEntries(teamSessionId: string): Promise<number>;
}
/** Port 6/12 — member admission over the TeamRuntime facade (`member.*`). */
export interface S6RemoteAdmissionPort {
    performAction(request: S6RemoteAdmissionRequest, caller: ActionCaller): Promise<TeamRuntimeActionOutcome>;
}
/** Port 7/12 — member lifecycle over the LifecycleService (`member.*`). */
export interface S6RemoteLifecyclePort {
    archive(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>;
    restore(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>;
    dispose(teamSessionId: string, instanceId: string): Promise<RemoteSafeRecord>;
}
/** Port 8/12 — governance overrides over the mutation admission (`override.*`). */
export interface S6RemoteOverridePort {
    get(teamSessionId: string, capability: string, scope?: 'team' | 'instance', targetInstanceId?: string): Promise<RemoteSafeRecord | null>;
    set(request: S6RemoteOverrideSetRequest, caller: ActionCaller): Promise<RemoteSafeRecord>;
    reset(request: S6RemoteOverrideResetRequest, caller: ActionCaller): Promise<{
        readonly removed: boolean;
    }>;
    /** PR4 ROUND 5 (FIX-2b): the permission grant/revoke lane (v7-only
     *  `override.mutatePermission`); authority from the host-derived caller,
     *  file rules canonicalized server-side at the TARGET member basis. */
    mutatePermission(request: S6RemotePermissionMutateRequest, caller: ActionCaller): Promise<RemoteSafeRecord>;
    /** alpha.3 PR5 (ROOT BLOCK-1): the permission overlay READ pair (v7-only
     *  `override.getPermission`) — the current authority + audit history for
     *  one exact (team, member) pair through the root-assembled append-
     *  narrowed read projection. Wire-seam access gate (operator / Leader /
     *  member-self); pure read, never an authorization input. */
    getPermission(request: {
        readonly teamSessionId: string;
        readonly memberInstanceId: string;
    }, caller: ActionCaller): Promise<RemoteSafeRecord>;
}
/** Port 9/12 — the TeamSession PolicyState over the mutation service (`policyState.*`). */
export interface S6RemotePolicyStatePort {
    read(teamSessionId: string): Promise<RemoteSafeRecord>;
    switchState(request: S6RemotePolicyStateSwitchRequest, caller: ActionCaller): Promise<RemoteSafeRecord>;
}
/** Port 10/12 — the durable compatibility state over the prober (`compatibility.*`). */
export interface S6RemoteCompatibilityPort {
    current(teamSessionId: string): Promise<RemoteSafeRecord>;
    acknowledge(teamSessionId: string, requirementId: string, caller: ActionCaller, note?: string): Promise<RemoteSafeRecord>;
    probe(teamSessionId: string, trigger: string): Promise<RemoteSafeRecord>;
}
/** Port 11/12 — start-a-team-from-here over the handoff service (`handoff.*`). */
export interface S6RemoteHandoffPort {
    prepareSource(sourceSessionId: string): Promise<RemoteSafeRecord>;
    start(sourceSessionId: string, requestToken: string, staged?: RemoteSafeRecord): Promise<RemoteSafeRecord>;
}
/** Port 12/12 — the read-only legacy inspection (`legacy.inspect`). */
export interface S6RemoteLegacyPort {
    inspect(dshHome: string, workspaceCwd?: string, projectDir?: string): Promise<RemoteSafeRecord>;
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
        readonly teamSessionId: string;
        readonly caller: ActionCaller;
    }): Promise<readonly RemoteSafeRecord[]>;
    get(request: {
        readonly teamSessionId: string;
        readonly caller: ActionCaller;
        readonly interventionId: string;
    }): Promise<RemoteSafeRecord>;
    act(request: {
        readonly teamSessionId: string;
        readonly caller: ActionCaller;
        readonly interventionId: string;
        readonly action: string;
        readonly note?: string;
    }): Promise<{
        readonly outcome: string;
    }>;
    permissionAdministration(request: {
        readonly teamSessionId: string;
        readonly memberInstanceId?: string;
    }): Promise<RemoteSafeRecord>;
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
        readonly teamSessionId: string;
    }): Promise<{
        readonly corruptLegs: readonly ControlCorruptLegRecord[];
    }>;
}
export interface S6RemotePorts {
    readonly catalog: S6RemoteCatalogPort;
    readonly intent: S6RemoteIntentPort;
    readonly teamCreateEmbeddedWork: S6RemoteTeamCreateEmbeddedWorkPort;
    /** TCM vNext §15.6 (G1) — the v2 workspace-aware `team.create` port. */
    readonly teamCreateWorkspace: S6RemoteTeamCreateWorkspacePort;
    /** TCM vNext §15.6 (G1) — the v2-only `team.admitInitialWork` port. */
    readonly teamAdmitInitialWork: S6RemoteTeamAdmitInitialWorkPort;
    /** D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
     *  `team.listRoots` port (the durable root ownership list). */
    readonly teamRoots: S6RemoteTeamRootsPort;
    /** D1 (Team D1-D6 repair v2, remote contract v3) — the v3-only
     *  `team.ensureRootLive` port (D1: fails closed typed; D2: the live
     *  glue's Team-mode ensure). */
    readonly teamEnsureRootLive: S6RemoteTeamEnsureRootLivePort;
    /** C1 (restart-recovery, guide §10.2) — the host-side
     *  `team.prepareOrdinaryOpen` port (the D3 ordinary-mode one-shot
     *  activation permit; host-side only until Commit 3 extends the
     *  frozen Remote catalog). */
    readonly teamPrepareOrdinaryOpen: S6RemoteTeamPrepareOrdinaryOpenPort;
    /** F9 (F3/F11/F9/T1.4 repair round r1, remote contract v4) — the v4-only
     *  `team.resolveControl` port (the human control-resolution command). */
    readonly teamResolveControl: S6RemoteTeamResolveControlPort;
    readonly projection: S6RemoteProjectionPort;
    readonly ledger: S6RemoteLedgerPort;
    readonly admission: S6RemoteAdmissionPort;
    readonly lifecycle: S6RemoteLifecyclePort;
    readonly override: S6RemoteOverridePort;
    readonly policyState: S6RemotePolicyStatePort;
    readonly compatibility: S6RemoteCompatibilityPort;
    readonly handoff: S6RemoteHandoffPort;
    readonly legacy: S6RemoteLegacyPort;
    /** A4-PR6 §6.B (contract v8): the governance read/verb seam. */
    readonly intervention: S6RemoteInterventionPort;
    /** T12-V16 — the P6-T3 messaging coordinator behind `member.send`:
     *  facade admission + LIVE delivery at admission time (the window-latch
     *  fix; t12v-finding-360s-first-turn.md). The bound-root guard lives in
     *  the port (fail-closed FOREIGN_TEAM on a foreign teamSessionId). */
    readonly messaging: S6RemoteMessagingPort;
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
    readonly teamReadState: S6RemoteReadStatePort;
    /** team-view-sync-complete (remote contract v6) — the semantic-live-
     *  state token port serving the LIGHTWEIGHT `team.getReadState` probe
     *  (PR #35 second follow-up P0-2: the v6 PROJECTION no longer calls
     *  this port — its token is computed from the same snapshot's
     *  projection members, so the probe stays projection-free). A
     *  deterministic opaque string over the sorted
     *  `{instanceId, residency}` pairs — no clock facts, frozen decisions
     *  3 + 7. */
    readonly liveToken: S6RemoteLiveTokenPort;
    /** A4-PR7 W1 (remote contract v9) — the v9-only
     *  `team.listCorruptControlLegs` port: the corrupt-leg VISIBILITY read
     *  over the control service's `listControlState().corruptLegs`
     *  (bound-root guarded; unwired host → the typed `internal-error`
     *  refusal, NEVER a silently empty report — an empty list must mean
     *  "the strict reader refused nothing", not "nobody was listening"). */
    readonly teamControlCorruption: S6RemoteCorruptControlLegsPort;
}
/** The P6-T3 messaging coordinator port (T12-V16). */
export interface S6RemoteMessagingPort {
    sendTeamMessage(request: SendTeamMessageRequest): Promise<SendTeamMessageOutcome>;
}
/** The v6 read-state port (team-view-sync-complete). */
export interface S6RemoteReadStatePort {
    /** Resolve one session's durable read-state (the closed value; `null`
     *  cells typed). Throws typed on any storage/integrity failure
     *  (fail-closed pass-through, invariant 4b). */
    readState(sessionId: string): Promise<SessionReadStateDurableValue>;
}
/** The v6 live-token port (team-view-sync-complete). */
export interface S6RemoteLiveTokenPort {
    /** Compute one team's deterministic live token (a non-empty opaque
     *  string) for the LIGHTWEIGHT `team.getReadState` probe (the v6
     *  projection computes its own token from the same snapshot's
     *  projection members — PR #35 second follow-up P0-2). Throws typed
     *  on any storage failure (fail-closed: a team relation's read-state
     *  without its token cell is impossible). */
    token(teamSessionId: string): Promise<string>;
}
/** The root-binding surface the `team.create` port drives. */
export interface S6RootBindingPort {
    bindFresh(input: FreshRootBindingInput): Promise<RootBindingResult>;
    rehydrateCold(input: ColdRootBindingInput): Promise<RootBindingResult>;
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
export type RemoteReadiness = 'starting' | 'ready' | 'failed';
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
    readonly denyable: ReadonlySet<string>;
    readonly scopeOnly: ReadonlySet<string>;
    readonly complete: boolean;
    /** Round 169: provenance of a declared (pre-agent) preset standing-scope observation. */
    readonly source?: 'declared';
    /** Round 169: per-role declared surfaces (`leader` / `member`). */
    readonly roles?: Readonly<Record<string, DenyableToolSurfaceObservation>>;
}
/** ISSUE #823 (round 132) — the typed cause attached to a failed readiness. */
export interface RemoteReadinessFailure {
    readonly code: string;
    readonly detail: string;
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
export declare const REMOTE_READINESS_INDEPENDENT_METHODS: ReadonlySet<string>;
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
export declare const REMOTE_READINESS_BOOT_WAIT_MS = 10000;
export interface S6RemoteOptions {
    /** The bound root session id (this host's boot root TeamSession). */
    readonly rootSessionId: string;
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
    readonly isOwnedRoot?: (teamSessionId: string) => boolean;
    /**
     * P9-S8 — the host default workspace (the row config): a team created
     * through this remote inherits it on its fresh bind (the team's
     * `defaultWorkspace` — inherited by its members; the projection fold
     * resolves the effective workspace against it). Absent: the created
     * team carries no default workspace.
     */
    readonly defaultWorkspace?: string;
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
    readonly environmentFacts?: (blueprint: TeamBlueprint) => Promise<readonly EnvironmentFact[]>;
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
    readonly environmentFactsRead?: (blueprint: TeamBlueprint) => Promise<RequirementFactsResolution>;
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
    readonly workspaceAttach?: WorkspaceAttachPort;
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
    readonly admitRootInitialWork?: AdmitRootInitialWork;
    /** The open TeamDomain repositories (the durable rows). */
    readonly repositories: TeamDomainRepositories;
    /** The host blueprint catalog (the single bound blueprint). */
    readonly catalog: BlueprintCatalog;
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
    readonly catalogMigrationStates?: () => readonly S6CatalogMigrationState[];
    /** The bound blueprint (policy-state closed set, template quota). */
    readonly blueprint: TeamBlueprint;
    /** The bound leader's instance id (the leader authority). */
    readonly leaderInstanceId: string;
    /** The projection service (durable source + the S6 overlay). */
    readonly projection: ProjectionService;
    /** The TeamRuntime action facade (the ONLY admission authority). */
    readonly runtime: TeamRuntime;
    /** The lifecycle service (the ONLY lifecycle authority). */
    readonly lifecycle: LifecycleService;
    /**
     * pre-alpha3 PR-A (ADR-03) — the SINGLE governance mutation authority
     * (durable `overrides` + the PolicyState transitions): override.set /
     * override.reset / policyState.set route through it — serialized on
     * the shared per-team chain, the write-time envelope + external hard
     * checks applied, the durable write committed BEFORE the ack. The
     * forked remote-side paths (direct slot scan + admission glue + direct
     * reset delete) are gone.
     */
    readonly governance: GovernanceMutationService;
    /**
     * PR4 ROUND 5 (FIX-2b): the permission mutation lane behind
     * `override.mutatePermission` — root wires it to the SAME governance
     * service the Leader tool + the in-process entries use (ONE authority).
     * Absent = the method refuses typed (zero write).
     */
    readonly permission?: {
        readonly mutatePermission: (mutationArgs: Record<string, unknown>) => Promise<Record<string, unknown>>;
        /** alpha.3 PR5 (ROOT BLOCK-1): the permission overlay READ seam — the
         *  root-assembled, append-NARROWED read projection over the SAME shared
         *  durable overlay port (current authority + audit history for one
         *  exact (team, member) pair). Purely read: never consulted by
         *  execution/authorization (ADR §9), and the projection type has no
         *  append member — the seam cannot write even by accident. Absent =
         *  the method refuses typed (zero read, zero write). */
        readonly getPermission?: (teamSessionId: string, memberInstanceId: string) => Promise<Record<string, unknown>>;
        /** ROUND 7 (parent item 3): canonicalize a CLOSED structured exec intent
         *  into the EXACT execution fingerprint (the same canonicalizer the
         *  pre-execute plane uses). Absent = exec-intent rules refuse typed. */
        readonly canonicalizeExecIntent?: (teamSessionId: string, targetInstanceId: string, intent: S6RemotePermissionExecIntent) => Promise<string>;
    };
    /** PR4 ROUND 5 (FIX-2b): the server-side fs canonicalizer (the same seam
     *  the authority facts + the grant tool share). Absent = file rules
     *  refuse typed. (ROUND 7: there is no longer any client-supplied
     *  fingerprint passthrough — exec scope canonicalizes through
     *  permission.canonicalizeExecIntent.) */
    readonly permissionCanonicalize?: (path: string, cwd: string) => Promise<string>;
    /** The mutation store's transition rows (the durable PolicyState read). */
    readonly mutationTransitions: (teamSessionId: string) => readonly PolicyStateTransitionRecord[];
    /** The override record identity source (the durable `overrides` rows). */
    readonly overrideRecords: (rootSessionId: string) => readonly RemoteSafeRecord[];
    /** The root binding (fresh + cold). */
    readonly rootBinding: S6RootBindingPort;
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
    readonly compatibilityFor: (teamSessionId: string) => S6RemoteCompatibilityOperations;
    /** The handoff service (the ONLY handoff authority). */
    readonly handoff: HandoffService;
    /**
     * The handoff prepare source producer (P8-S7-R4 A28 un-wiring): the
     * EXACTLY-ONE canonical surface freeze + the one-shot NON-MODEL
     * deterministic digest, returned as the remote-safe `summary` payload.
     * ABSENT → `handoff.prepare` fails closed exactly as before (the S5A
     * boot world and test worlds without the DSH session read service).
     */
    readonly handoffPrepare?: (sourceSessionId: string) => Promise<RemoteSafeRecord>;
    /** The frozen legacy reader's operational entry. */
    readonly legacyInspect: LegacyInspectFn;
    /** The legacy home port (ABSENT in the boot world: fail-closed). */
    readonly legacyHome: LegacyHomePort | undefined;
    /** The installed A32 principal derivation (the seam's `current()`). */
    readonly principal: ServerPrincipalDerivation;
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
    readonly refuseExecutionCommand?: (method: string) => HostSurfaceDenial;
    /**
     * The P6-T3 messaging coordinator (the live send path: facade admission
     * + the durable intent fact, LIVE delivery of the attributed input, the
     * confirmation fact). The `member.send` remote method routes through it
     * (T12-V16: the pre-fix admission-only facade call left every relay
     * intent undelivered until a `recoverPendingDeliveries` scan happened to
     * run — the T12 window latch of runs #5-#13).
     */
    readonly messaging: MessagingCoordinator;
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
    readonly startRootAgent?: (rootSessionId: string) => Promise<void>;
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
    readonly ensureRootLive?: (rootSessionId: string) => Promise<void>;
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
    readonly governanceWarning?: GovernanceWarningService;
    /**
     * A4-PR6 (plan §6.B) — the open-approval-case slice the v8 intervention
     * projection reads (the structural `InterventionControlSource` the lane
     * was designed around; satisfied by the durable ControlService). Absent →
     * `intervention.list` projects warnings only (a root without the control
     * plane is a test world).
     */
    readonly interventionControl?: InterventionControlSource;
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
    readonly corruptControlLegs?: (rootSessionId: string) => Promise<readonly ControlCorruptLegRecord[]>;
    /**
     * A4-PR6 — the fresh required-authority facts reader behind the
     * projection's legality law (the lane-B reader-callback ruling at the
     * wire: root.ts assembles it from the ONE ceiling-context port; this
     * module never evaluates authority itself). The caller ref rides because
     * `principalAlreadyActed` is caller-relative (spec 24.5).
     */
    readonly requiredAuthorityFacts?: (teamSessionId: string, callerRef: string, input: RequiredAuthorityReaderInput) => Promise<RequiredAuthorityFacts | undefined>;
    /**
     * A4-PR6 §6.B — the escalate arm of `intervention.act`: the control
     * service's `escalateApprovalLeg` (the ONE authoritative entry for
     * "this leg recuses upward"; the wire never re-implements ladder
     * arithmetic — A1-2). Absent: `escalate` fails closed with the typed
     * `internal-error` (reason `port-unwired`), never a silent leg push.
     */
    readonly interventionEscalate?: (args: {
        readonly rootSessionId: string;
        readonly caller: ActionCaller;
        readonly requestId: string;
        readonly reason?: string;
    }) => Promise<RemoteSafeRecord>;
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
        readonly rootSessionId: string;
        readonly memberInstanceId?: string;
    }) => Promise<RemoteSafeRecord>;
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
    readonly prepareOrdinaryOpen?: (rootSessionId: string) => Promise<void> | void;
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
    readonly rootColdState?: (rootSessionId: string) => S6ColdRootState | undefined;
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
        readonly rootSessionId: string;
        readonly caller: ActionCaller;
        readonly requestId: string;
        readonly decision: 'allow' | 'deny';
        readonly note?: string;
    }) => Promise<RemoteSafeRecord>;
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
    readonly listRoots?: () => Promise<readonly TeamRootWireRow[]>;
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
    readonly readState?: (sessionId: string) => SessionReadStateDurableValue | Promise<SessionReadStateDurableValue>;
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
    readonly liveToken?: (teamSessionId: string) => string | Promise<string>;
    /** The deterministic clock (ISO-8601). */
    readonly now: () => string;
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
    readonly readiness?: () => RemoteReadiness;
    /**
     * ISSUE #823 (round 132) — the typed cause of a failed boot. Present only
     * after `readiness()` answered `failed`; the gate renders
     * `boot failed: <code> <detail>` so every refused method carries the real
     * cause instead of the pre-fix generic "not ready" sentence.
     */
    readonly readinessFailure?: () => RemoteReadinessFailure | undefined;
    /**
     * ISSUE #823 (round 132) — the host's bounded re-boot entry, called once by
     * the readiness gate at the next non-catalog method while `failed`. If it
     * does not reach `ready`, the gate still refuses (BP-G unchanged: a call is
     * served only on a real `ready`).
     */
    readonly readinessRetry?: () => Promise<void>;
    /**
     * R173 (issue #838) — the host's boot-settled signal: it resolves when the
     * live boot settles (readiness becomes `ready` OR `failed`). The readiness
     * gate awaits it, bounded by
     * {@link REMOTE_READINESS_BOOT_WAIT_MS}, ONLY while the state is `starting`;
     * it is never called for `ready`/`failed`. ABSENT → the pre-R173 immediate
     * refusal (legacy behavior, byte-for-byte), which is what factory/test
     * worlds without a production boot keep.
     */
    readonly readinessWait?: () => Promise<void>;
    /**
     * R173 — the wait bound override (tests drive a deterministic tiny bound;
     * the production host uses the default). Must be a positive finite number.
     */
    readonly readinessWaitTimeoutMs?: number;
    /**
     * ISSUE #823 (round 132) — the authoring-time denyable tool surface.
     * `intent.probe` refuses a blueprint whose `builtinToolDeny` names are not
     * denyable here with a FATAL compatibility result (the existing GUI path);
     * absent/null/`complete:false` refuses a non-empty deny with
     * `TOOL_DENY_SURFACE_UNAVAILABLE` — never a silent pass.
     */
    readonly denyableToolSurface?: () => DenyableToolSurfaceObservation | null;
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
    readonly ensureDenyableToolSurface?: (blueprint: TeamBlueprint) => Promise<DenyableToolSurfaceObservation | null>;
}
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
export declare function mergeProbeEnvironmentFacts(hostFacts: readonly EnvironmentFact[], callerFacts: readonly EnvironmentFact[]): readonly EnvironmentFact[];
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
export declare function createS6RemotePorts(options: S6RemoteOptions): S6RemotePorts;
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
export declare function createS6RemoteDispatcher(ports: S6RemotePorts, principal: ServerPrincipalDerivation, principalContext?: ServerPrincipalContext, refuseExecutionCommand?: (method: string) => HostSurfaceDenial): RemoteDispatcher;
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
export declare function createS6RemoteRegistration(ports: S6RemotePorts, principal: ServerPrincipalDerivation, principalContext?: ServerPrincipalContext, readiness?: () => RemoteReadiness, refuseExecutionCommand?: (method: string) => HostSurfaceDenial, readinessFailure?: () => RemoteReadinessFailure | undefined, readinessRetry?: () => Promise<void>, readinessWait?: () => Promise<void>, readinessWaitTimeoutMs?: number): RemoteHandlerRegistration;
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
export declare function createS6RemoteQueryCommandCompletion(ports: S6RemotePorts, options: Pick<S6RemoteOptions, 'rootSessionId' | 'isOwnedRoot'>, dispatcher: RemoteDispatcher): RemoteQueryCommandCompletion;
/** The S6 remote surfaces the production root installs into the seams. */
export interface S6RemoteSurfaces {
    /** A31 — the registration the `remoteHandlerRegistration` seam installs. */
    readonly registration: RemoteHandlerRegistration;
    /** A34 — the completion the `remoteQueryCommandCompletion` seam installs. */
    readonly completion: RemoteQueryCommandCompletion;
    /**
     * ROUND 7: the throw-proof dispatcher over the SAME ports/principal basis
     * the A31 registration mounts — exposed so the production-entry
     * regressions drive the ROOT-ASSEMBLED router end to end instead of
     * hand-rebuilding the options object.
     */
    readonly dispatcher: ReturnType<typeof createS6RemoteDispatcher>;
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
export declare function createS6RemoteSurfaces(options: S6RemoteOptions): S6RemoteSurfaces;
//# sourceMappingURL=s6-remote.d.ts.map