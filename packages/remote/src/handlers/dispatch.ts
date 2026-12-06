/**
 * The throw-proof dispatcher of the Remote contract v1 (design note §6).
 *
 * The dispatcher is the single entry point the seam invokes per request:
 * `(endpoint, payload) => Promise<RemoteResponse>`. It enforces the seven
 * dispatcher invariants (design note §6, all unit-tested):
 *
 * 1. unknown endpoint → `unknown-method` error result (never a throw) —
 *    checked BEFORE the envelope, so an unknown endpoint always reports
 *    `unknown-method` even with a garbage payload;
 * 2. envelope parse failure → `malformed-request` /
 *    `contract-version-unsupported`;
 * 3. version-aware param validation failure → `method-version-unsupported`
 *    (a v1 request to a v2-only method — TCM vNext §15.3, the catalog is a
 *    versioned union), `malformed-params` (with `field` in details) or the
 *    mirrored frozen P3 ID codes (deviation D-1/D-3); the request version
 *    is passed to BOTH the param parser and the category handler, so every
 *    request is served against the closed schema of its own version;
 * 4. typed domain error whose string `code` is a member of the CLOSED
 *    backing vocabulary ({@link REMOTE_BACKING_ERROR_CODE_SET}) →
 *    pass-through code + message, source identity under `details.cause`
 *    (never the raw exception); an `Error` with an out-of-vocabulary `code`
 *    (a Node `ENOENT`, a synthetic code, …) is NOT a typed domain error and
 *    degrades to invariant 5 (T12-H4);
 * 5. untyped throw from a port → `internal-error`, generic message, no
 *    leak;
 * 6. the success value passes a lossless-JSON check before the reply is
 *    built (otherwise `internal-error`);
 * 7. the returned promise never rejects — the outermost try/catch turns
 *    every failure path into an error result, so the seam never sees a
 *    handler throw (the P2-T6 500 class, designed out).
 *
 * Pure module: no I/O, no node: builtins, no runtime environment
 * assumptions.
 * @module @dsh-agent-team/remote/handlers/dispatch
 */

import {
  REMOTE_CATEGORIES,
  isRemoteMethod,
  remoteCategoryOf,
  type RemoteCategory,
} from '../contracts/catalog.js'
import {
  REMOTE_CONTRACT_ERROR_CODES,
  isRemoteContractError,
  remoteContractError,
} from '../contracts/errors.js'
import { parseRemoteMethodParams, type RemoteMethodParams } from '../contracts/params.js'
import { parseRemoteRequest } from '../contracts/request.js'
import {
  buildRemoteError,
  buildRemoteSuccess,
  type RemoteErrorResult,
  type RemoteProvenanceContext,
  type RemoteResponse,
} from '../contracts/response.js'
import { REMOTE_CONTRACT_VERSION } from '../contracts/version.js'
import { createRemoteCatalogHandler } from './catalog.js'
import { createRemoteCompatibilityHandler } from './compatibility.js'
import { createRemoteHandoffHandler } from './handoff.js'
import { createRemoteIntentHandler } from './intent.js'
import { createRemoteInterventionHandler } from './intervention.js'
import { createRemoteLegacyHandler } from './legacy.js'
import { createRemoteMemberHandler } from './member.js'
import { createRemoteOverrideHandler } from './override.js'
import { createRemotePolicyStateHandler } from './policy-state.js'
import { createRemoteTeamHandler } from './team.js'
import type {
  RemoteHandlerDeps,
  RemoteHandlerOutcome,
  RemoteInterventionPort,
} from './ports.js'

/** One request of the public seam: endpoint + raw payload. */
export type RemoteDispatcher = (endpoint: string, payload: unknown) => Promise<RemoteResponse>

/**
 * One category handler as wired by the dispatcher. The third argument is
 * the request's contract version (TCM vNext §15.3: the dispatcher — the
 * dispatch TRANSPORT ADAPTER, pre-alpha3 PR-F plan §F.3 — passes
 * `request.version` through to the parser AND the handlers; a handler
 * that has no version-specific behavior simply ignores it, and the team
 * handler translates it to the SEMANTIC create flavor / projection shape
 * via the contracts semantic adapter rather than branching on the
 * literal).
 */
type CategoryHandler = (
  method: string,
  params: RemoteMethodParams,
  version: number,
) => RemoteHandlerOutcome

/** Wire the ports into the category handlers (v8: the twenty-first optional
 *  intervention seam joins the ten categories). */
function buildCategoryHandlers(deps: RemoteHandlerDeps): Readonly<Record<RemoteCategory, CategoryHandler>> {
  return {
    [REMOTE_CATEGORIES.CATALOG]: createRemoteCatalogHandler(deps.catalog),
    [REMOTE_CATEGORIES.INTENT]: createRemoteIntentHandler(deps.intent),
    [REMOTE_CATEGORIES.TEAM]: createRemoteTeamHandler({
      teamCreateEmbeddedWork: deps.teamCreateEmbeddedWork,
      teamCreateWorkspace: deps.teamCreateWorkspace,
      teamAdmitInitialWork: deps.teamAdmitInitialWork,
      teamRoots: deps.teamRoots,
      teamEnsureRootLive: deps.teamEnsureRootLive,
      teamResolveControl: deps.teamResolveControl,
      teamPrepareOrdinaryOpen: deps.teamPrepareOrdinaryOpen,
      teamReadState: deps.teamReadState,
      liveToken: deps.liveToken,
      projection: deps.projection,
      ledger: deps.ledger,
      // A4-PR7 W1 (contract v9): the optional corrupt-leg visibility
      // seam. ABSENT (a pre-v9 surface) makes the team handler answer the
      // v9-only method with the typed `internal-error` / `port-unwired`
      // refusal — never a partial success, never a v1–v8 side effect.
      teamControlCorruption: deps.teamControlCorruption,
    }),
    [REMOTE_CATEGORIES.MEMBER]: createRemoteMemberHandler({
      admission: deps.admission,
      lifecycle: deps.lifecycle,
    }),
    [REMOTE_CATEGORIES.OVERRIDE]: createRemoteOverrideHandler(deps.override, deps.intervention),
    [REMOTE_CATEGORIES.POLICY_STATE]: createRemotePolicyStateHandler(deps.policyState),
    [REMOTE_CATEGORIES.COMPATIBILITY]: createRemoteCompatibilityHandler(deps.compatibility),
    [REMOTE_CATEGORIES.HANDOFF]: createRemoteHandoffHandler(deps.handoff),
    [REMOTE_CATEGORIES.LEGACY]: createRemoteLegacyHandler(deps.legacy),
    // A4-PR6 §6.B (contract v8): the intervention plane. An UNWIRED seam
    // (pre-v8 surfaces) answers the v8-only methods with the typed
    // `internal-error` / `port-unwired` refusal — never a partial success,
    // never a v1-v7 side effect (those methods route elsewhere).
    [REMOTE_CATEGORIES.INTERVENTION]: createRemoteInterventionHandler(
      deps.intervention ?? unwiredInterventionPort(),
    ),
  }
}

/** The typed refusal of an unwired v8 seam (see `buildCategoryHandlers`). */
function unwiredInterventionPort(): RemoteInterventionPort {
  const refuse = (): never => {
    throw remoteContractError(
      'internal-error',
      'the v8 intervention seam is unwired on this surface — zero read, zero verb',
      { reason: 'port-unwired' },
    )
  }
  return { list: refuse, get: refuse, act: refuse, permissionAdministration: refuse }
}

/**
 * The CLOSED backing-service error-code vocabulary invariant 4b may pass
 * through (T12-H4).
 *
 * Invariant 4 originally passed through ANY thrown `Error` carrying its own
 * non-empty string `code`. That was a leak: a plain `Error` — a Node
 * filesystem failure with `code: 'ENOENT'` and a path in the message, a
 * hand-rolled error with an ad-hoc code — rode its code AND its raw message
 * onto the wire. Invariant 4b now accepts only the explicitly-enumerated
 * closed codes below: the stable string-code vocabularies of the backing
 * services a remote handler port can run into.
 *
 * This package is pure (no runtime/domain/storage dependency), so the values
 * are literals rather than imported class constants — the closed set is
 * visible in exactly ONE place, at the wire boundary:
 *
 * - runtime/admission `TEAM_RUNTIME_ERROR_CODES` (the unified runtime facade);
 * - runtime/compatibility `COMPATIBILITY_ERROR_CODES`;
 * - runtime/lifecycle `LIFECYCLE_RUNTIME_ERROR_CODES`;
 * - runtime/mutation `MUTATION_ERROR_CODES`;
 * - runtime/handoff `HANDOFF_ERROR_CODES`;
 * - domain/member `MEMBER_DOMAIN_ERROR_CODES`;
 * - domain/lifecycle `LIFECYCLE_DOMAIN_ERROR_CODES`;
 * - storage/schema `TEAM_DOMAIN_ERROR_CODES` (the TeamDomain sidecar layer);
 * - contracts v1 `TEAM_CONTRACT_ERROR_CODES` (the frozen identity/DTO rules);
 * - the S6 plugin's remote-facing codes (s6-principal `S6_PRINCIPAL_ERROR_CODES`
 *   + s6-remote `S6_REMOTE_ERROR_CODES`), which the production dispatcher
 *   raises inside its handlers;
 * - the TCM vNext §15.6 team-create v2 codes (M2 workspace attach + M3 Root
 *   initial-work strategy), raised by the v2 team.create /
 *   team.admitInitialWork ports of both dispatchers.
 *
 * Maintenance rule: when a backing module introduces a NEW closed code that
 * must reach a remote caller, add its literal here and re-verify the
 * dispatcher tests. Generic platform codes (ENOENT, ECONNRESET, …) and every
 * ad-hoc code stay OUT on purpose: they carry filesystem paths and host
 * internals that must not reach an external browser.
 */
export const REMOTE_BACKING_ERROR_CODES = [
  // runtime/admission — TEAM_RUNTIME_* (P6-T2 unified runtime facade)
  'TEAM_RUNTIME_REQUEST_MALFORMED',
  'TEAM_RUNTIME_ACTION_UNKNOWN',
  'TEAM_RUNTIME_ACTION_ADDRESSING_REJECTED',
  'TEAM_RUNTIME_INSTANCE_NOT_FOUND',
  'TEAM_RUNTIME_TEAM_SESSION_NOT_FOUND',
  'TEAM_RUNTIME_TEAM_ROOT_BINDING_MISSING',
  'TEAM_RUNTIME_BLUEPRINT_UNRESOLVED',
  'TEAM_RUNTIME_BLUEPRINT_HASH_MISMATCH',
  'TEAM_RUNTIME_CALLER_NOT_FOUND',
  'TEAM_RUNTIME_CALLER_ROLE_STALE',
  'TEAM_RUNTIME_CALLER_AUTHORITY_DENIED',
  'TEAM_RUNTIME_ENVELOPE_OUT_OF_BOUNDS',
  'TEAM_RUNTIME_COMPATIBILITY_BLOCKED',
  'TEAM_RUNTIME_WORK_STATE_REJECTED',
  'TEAM_RUNTIME_QUOTA_EXCEEDED_TEAM_INSTANCES',
  'TEAM_RUNTIME_QUOTA_EXCEEDED_TEAM_CONCURRENT',
  'TEAM_RUNTIME_QUOTA_EXCEEDED_TEMPLATE_INSTANCES',
  'TEAM_RUNTIME_QUOTA_EXCEEDED_TEMPLATE_CONCURRENT',
  'TEAM_RUNTIME_DELEGATION_TARGET_UNRESOLVED',
  'TEAM_RUNTIME_LIFECYCLE_TRANSITION_REJECTED',
  'TEAM_RUNTIME_LIFECYCLE_COMMIT_UNAVAILABLE',
  'TEAM_RUNTIME_LIFECYCLE_NOT_QUIESCENT',
  'TEAM_RUNTIME_LIFECYCLE_LIVE_EFFECT_FAILED',
  'TEAM_RUNTIME_POLICY_RESOLUTION_FAILED',
  'TEAM_RUNTIME_DURABLE_WRITE_FAILED',
  // Round 190 (measured on v0.3.0-trial.45): a same-token replay of a
  // terminally FAILED activation operation degraded to DURABLE_WRITE_FAILED
  // even though no durable write is attempted. The runtime now emits this
  // closed code for the terminal journal replay, and the remote boundary
  // must pass it through with its details intact.
  'TEAM_RUNTIME_OPERATION_FAILED',
  'TEAM_RUNTIME_WORK_DELIVERY_FAILED',
  // runtime/compatibility — COMPATIBILITY_* (P7-T1)
  'COMPATIBILITY_NEW_WORK_BLOCKED',
  'COMPATIBILITY_FATAL_NOT_ACKNOWLEDGABLE',
  'COMPATIBILITY_ACK_TARGET_NOT_WARNING',
  'COMPATIBILITY_WORK_UNKNOWN',
  'COMPATIBILITY_WORK_ALREADY_SETTLED',
  'COMPATIBILITY_UNBRIDGEABLE_REQUIREMENT',
  // runtime/lifecycle — LIFECYCLE_* (the runtime lifecycle service)
  'LIFECYCLE_INVALID_INPUT',
  'LIFECYCLE_MEMBER_NOT_FOUND',
  'LIFECYCLE_LEADER_NOT_OPERABLE',
  'LIFECYCLE_ILLEGAL_STATE',
  'LIFECYCLE_NOT_QUIESCENT',
  'LIFECYCLE_LIVE_EFFECT_FAILED',
  'LIFECYCLE_DURABLE_STATE_FAILED',
  // runtime/mutation — the mutation service codes (pre-alpha3 PR-A: the
  // governance mutation authority reuses this vocabulary — the envelope
  // rejection codes (frozen-domain strings) and the service-level
  // POLICY_STATE_UNKNOWN join the closed wire vocabulary; pre-alpha3 W1a
  // review round 2: the service-level POLICY_STATE_SNAPSHOT_MISMATCH
  // (the bound-Blueprint content-hash mismatch, mapped from the raw
  // authority TEAM_BLUEPRINT_SNAPSHOT_MISMATCH at the governance service
  // boundary — the raw code is deliberately NOT a wire code) joins it)
  'MALFORMED_MUTATION_INPUT',
  'EXTERNAL_HARD_REJECTED',
  'UNAUTHORIZED_TRANSITION',
  'IMMUTABLE_CREATION_FIELD',
  'UNKNOWN_INSTANCE',
  'OVERRIDE_IDENTITY_CONFLICT',
  'OVERRIDE_GENERATION_CONFLICT',
  // PR4 ROUND 7 (parent RPC-wiring requirement): the permission-lane typed
  // refusments must reach the caller as THEIR codes, not degrade to
  // internal-error (invariant 4b pass-through for the v7
  // override.mutatePermission surface — the governance kernel codes and the
  // lifecycle mutation-lane codes, verbatim as the services throw them).
  'PERMISSION_MUTATION_MALFORMED',
  'PERMISSION_ENVELOPE_MALFORMED',
  'PERMISSION_MUTATION_UNAUTHORIZED_ACTOR',
  'PERMISSION_ENVELOPE_EXPANSION_DENIED',
  'PERMISSION_EFFECT_CONTEXT_UNAVAILABLE',
  // A4-PR7 (7-4 fail-closed lane): THE CEILING'S OWN VERDICT MUST REACH THE
  // OPERATOR AS ITSELF. The v3 gate throws this code whenever a DECIDED rise
  // lacks authority and the approval lane cannot absorb it — an unwired approval
  // seam, a nameless human caller, or an ask whose plan is not `required`, all
  // live production shapes. It was NOT a member, so invariant 4b dropped it into
  // invariant 5 and the operator read `internal-error` / `reason: untyped-error`:
  // the one answer that was NOT a crash was reported as one, while
  // `team_grant_permission`'s own description had been promising this code by
  // name since A4-PR2. Measured before the join — a real ceiling refusal through
  // the real throw-proof dispatcher returned `internal-error`
  // (`test/a4p7-ceiling-refusal-wire.test.ts`, leg W1). This is the ONLY ceiling
  // code joining: the approval-PENDING outcome stays out by A4-PR5's law (it
  // rides `{changed:false, reason:'mutation-proposal-pending'}` on the closed
  // projection, never a code), and this lane's new fail-closed refusal needs no
  // new member at all because it rides the CONTEXT code above — a refusal to
  // read the ceiling is told apart, on the wire, from a verdict of the ceiling.
  'PERMISSION_AUTHORITY_CEILING_INSUFFICIENT',
  'PERMISSION_OVERLAY_GENERATION_CONFLICT',
  'PERMISSION_MUTATION_NOT_CONFIGURED',
  'PERMISSION_LIFECYCLE_INSTANCE_UNKNOWN',
  'PERMISSION_LIFECYCLE_TARGET_TERMINAL',
  'UNAUTHORIZED_MUTATION',
  'MEMBER_SELF_ESCALATION',
  'LEADER_OUT_OF_ENVELOPE',
  'POLICY_STATE_UNKNOWN',
  'POLICY_STATE_SNAPSHOT_MISMATCH',
  // runtime/handoff — HANDOFF_* (the handoff service)
  'HANDOFF_REQUEST_MALFORMED',
  'HANDOFF_SOURCE_SURFACE_UNAVAILABLE',
  'HANDOFF_SUMMARIZATION_FAILED',
  'HANDOFF_TEAM_CREATION_FAILED',
  'HANDOFF_SOURCE_HISTORY_ACCESS_DENIED',
  'HANDOFF_OPERATION_UNKNOWN',
  'HANDOFF_OPERATION_NOT_DECIDABLE',
  'HANDOFF_OPERATION_ALREADY_FINALIZED',
  // domain/member — MEMBER_DOMAIN_* (the member domain rules)
  'CONTEXT_POLICY_UNKNOWN',
  'DELEGATION_TARGET_INVALID',
  'DELEGATION_TARGET_AMBIGUOUS',
  'DELEGATION_TARGET_DISPOSED',
  'INSTANCE_ID_RESERVED',
  'WORKSPACE_MUTATION_FORBIDDEN',
  // domain/lifecycle — the lifecycle domain rules
  'LIFECYCLE_TERMINAL_STATE',
  'LIFECYCLE_ILLEGAL_TRANSITION',
  // storage/schema — TEAM_DOMAIN_* (the TeamDomain sidecar layer)
  'TEAM_DOMAIN_EXISTS',
  'SCHEMA_STAMP_MISSING',
  'SCHEMA_STAMP_MISMATCH',
  'SCHEMA_VERSION_MISMATCH',
  'RECORD_INVALID',
  'RECORD_DUPLICATE',
  'NOT_OPEN',
  'SEAM_FAILURE',
  // contracts v1 — the frozen identity/DTO rules (TEAM_CONTRACT_ERROR_CODES)
  'INVALID_SESSION_ID',
  'INVALID_ROOT_SESSION_ID',
  'INVALID_CHILD_SESSION_ID',
  'INVALID_INSTANCE_ID',
  'INVALID_TEMPLATE_ID',
  'INVALID_BLUEPRINT_ID',
  'INVALID_BLUEPRINT_REVISION',
  'INVALID_BLUEPRINT_CONTENT_HASH',
  'IDENTITY_SCOPE_MISMATCH',
  'DUPLICATE_INSTANCE_ID',
  'DUPLICATE_TEAM_SESSION',
  'SESSION_ALREADY_BOUND',
  'MEMBER_NOT_FOUND',
  'LEGACY_MEMBER_ID_REJECTED',
  'LEGACY_TEAM_SESSION_EVENT_REJECTED',
  'SCHEMA_VERSION_UNSUPPORTED',
  'MALFORMED_DTO',
  'REMOTE_VALUE_NOT_JSON',
  'TEAM_PERSONA_COMPLETE_PRESET_CONFLICT',
  // s6-principal — S6_PRINCIPAL_ERROR_CODES (A32 spoof rejections)
  'TEAM_REMOTE_FOREIGN_TEAM',
  'TEAM_REMOTE_PRINCIPAL_INVALID',
  // ROUND 74 (owner ruling `docs/reviews/20261122-1536.txt` §3) — the
  // host-surface refusal vocabulary's REMOTE code. A governed (centre-configured)
  // row serves the S6 plane as a CONTROL PLANE only; a command whose actual
  // effect is agent execution (dispatch a native tool / shell / agent I/O) is
  // refused with this EXISTING code (the product's own host-surface refusal
  // vocabulary — no new policy code is invented). It reaches the wire because
  // the production dispatcher raises it as a typed `TeamPluginError`, and
  // invariant 4b only passes an enumerated backing code.
  'ADMISSION_REMOTE_UNAVAILABLE',
  // s6-remote — S6_REMOTE_ERROR_CODES (A31 remote-facing codes)
  'TEAM_REMOTE_LEDGER_PAGE_REJECTED',
  'TEAM_REMOTE_COMPATIBILITY_STATE_ABSENT',
  'TEAM_REMOTE_COMPATIBILITY_STATE_MALFORMED',
  'TEAM_REMOTE_POLICY_STATE_UNKNOWN',
  'TEAM_REMOTE_CATALOG_REVISION_MALFORMED',
  'TEAM_REMOTE_LEDGER_ENTRY_MALFORMED',
  'TEAM_HANDOFF_SOURCE_SURFACE_UNAVAILABLE',
  'TEAM_REMOTE_LEGACY_HOME_UNAVAILABLE',
  'TEAM_REMOTE_OVERRIDE_TARGET_REQUIRED',
  'TEAM_REMOTE_TEAM_CREATE_BLUEPRINT_MISMATCH',
  // s6-remote — S6_REMOTE_ERROR_CODES (D-3 root-agent start, team.create)
  'TEAM_REMOTE_TEAM_CREATE_ROOT_START_UNAVAILABLE',
  'TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED',
  // s6-remote — TCM vNext §15.6 team-create v2 surface (M2 workspace attach /
  // M3 Root initial-work strategy; the codes are typed at the ports and
  // must reach the client through both dispatchers unchanged)
  'TEAM_CREATE_WORKSPACE_NOT_FOUND',
  'TEAM_CREATE_WORKSPACE_MISMATCH',
  'TEAM_CREATE_WORKSPACE_ATTACH_FAILED',
  'TEAM_CREATE_REQUEST_PAYLOAD_MISMATCH',
  'TEAM_CREATE_ROOT_WORK_UNAVAILABLE',
  'TEAM_CREATE_ROOT_WORK_PAYLOAD_MISMATCH',
  'TEAM_CREATE_ROOT_WORK_DELIVERY_FAILED',
  // s6-remote — TCM vNext §15.6/G1: the M3 Root initial-work strategy's
  // closed runtime codes that the S6 ports pass through UNMAPPED (the
  // plan §15.8 scanner raises them directly on the team category).
  'TEAM_RUNTIME_REQUEST_MALFORMED',
  'TEAM_RUNTIME_COMPATIBILITY_BLOCKED',
  'TEAM_RUNTIME_INITIAL_WORK_ALREADY_ADMITTED',
  'TEAM_RUNTIME_DURABLE_WRITE_FAILED',
  // s6-remote — Team D1-D6 repair v2 D1 (remote contract v3,
  // user-approved at G1): the v3-only team.listRoots / team.ensureRootLive
  // wire vocabulary. D1 emits TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE (the
  // listRoots port is absent from the host wiring) and
  // TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED (the ensureRootLive host
  // handler is not wired yet — D2); the TEAM_REMOTE_TEAM_ROOT_LIVE_* codes
  // below are RESERVED for the D2 handler (the A3 Q2 typed failure
  // vocabulary: port absent / no durable session artifact / already live
  // outside the Team glue / other glue start failure) so D2 needs no
  // further closed-set change.
  'TEAM_REMOTE_TEAM_ROOTS_UNAVAILABLE',
  'TEAM_REMOTE_TEAM_ROOT_LIVE_NOT_IMPLEMENTED',
  'TEAM_REMOTE_TEAM_ROOT_LIVE_PORT_UNAVAILABLE',
  'TEAM_REMOTE_TEAM_ROOT_LIVE_NO_DURABLE_ARTIFACT',
  'TEAM_REMOTE_TEAM_ROOT_LIVE_OUTSIDE_TEAM',
  'TEAM_REMOTE_TEAM_ROOT_LIVE_START_FAILED',
  // A4-PR6 §6.A (remote contract v8 — a contract change, reason recorded
  // in the PR body): the Team-start governance gate's typed refusals. The
  // gate lives at the runtime start sites (team.create v1/v2 and
  // team.ensureRootLive), so these codes can ride EVERY contract version
  // the gate protects; v8 adds the discovery + acknowledgement surface
  // (`intervention.list` / `intervention.act`) that makes the warning arm
  // operable. `TEAM_REMOTE_TEAM_START_MIGRATION_REQUIRED` is the closed
  // PR7 arm (unreachable through the PR6 bridge, pinned).
  // A4-PR6 §6.B (contract v8): the intervention lane's own typed refusal —
  // an act/get against an intervention id the server does not currently
  // project. Closed v8 addition; the act authority refusals REUSE the
  // frozen CONTROL_* codes (the authority law lives in the control plane —
  // this lane routes to it, it does not re-decide), and the governance-
  // start gate codes below ride EVERY contract version (plan ruling: the
  // gate protects all versions; v8 only adds the operable surface).
  'INTERVENTION_NOT_FOUND',
  'TEAM_REMOTE_TEAM_START_GOVERNANCE_WARNING',
  'TEAM_REMOTE_TEAM_START_GOVERNANCE_CORRUPT',
  'TEAM_REMOTE_TEAM_START_MIGRATION_REQUIRED',
  // runtime/team-ownership-index — Team D1-D6 repair v2 D1: the durable
  // ownership-index integrity failures (a root whose binding rows are
  // inconsistent; raised by the D1 pure index module and surfaced by
  // team.listRoots). A corrupt (undecodable) row is NOT re-coded here:
  // the storage layer's RECORD_INVALID / MALFORMED_DTO vocabulary already
  // covers it and passes through unchanged.
  'TEAM_OWNERSHIP_INDEX_ROOT_BINDING_MISMATCH',
  'TEAM_OWNERSHIP_INDEX_MEMBER_BINDING_MISMATCH',
  'TEAM_OWNERSHIP_INDEX_MEMBER_BINDING_CONFLICT',
  // F3/F11/F9/T1.4 repair round r1 F9 (remote contract v4): the
  // team.resolveControl wire vocabulary. The S6 port emits
  // TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE (the control service
  // closure is absent from the host wiring — fail closed, never a silent
  // success); the CONTROL_* codes are the runtime/control service's
  // closed vocabulary (resolveControl's reachable codes: malformed
  // input / request-time staleness / decision lookup-and-state /
  // resolver role closure / resolve-time staleness / external hard
  // policy) — the durable exactly-once semantics (CONTROL_REQUEST_DECIDED
  // on a second resolution) ride these codes. The guard-only codes
  // (CONTROL_GUARD_MALFORMED / CONTROL_GUARD_AMBIGUOUS) are NOT reachable
  // from resolveControl and stay out of the set.
  'TEAM_REMOTE_TEAM_RESOLVE_CONTROL_UNAVAILABLE',
  'CONTROL_REQUEST_MALFORMED',
  'CONTROL_TARGET_STALE',
  'CONTROL_REQUEST_NOT_FOUND',
  'CONTROL_REQUEST_DECIDED',
  'CONTROL_RESOLVER_NOT_AUTHORIZED',
  'CONTROL_REQUEST_STALE',
  'CONTROL_EXTERNAL_POLICY_DENIED',
  // C1 (restart-0.1.7-rc.1 recovery, remote contract v5 — guide §10.2):
  // the v5-only team.prepareOrdinaryOpen wire vocabulary. The S6 port
  // emits TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE (the one-shot
  // ordinary-open permit port is absent from the host wiring — fail
  // closed, never a silent success; the armed-permit contract of guide
  // §10.2 is host-side and typed, so the code must reach remote callers
  // unmapped). TEAM_REMOTE_FOREIGN_TEAM (above, s6-principal) is the
  // other reachable typed failure of the same port (a root outside the
  // caller's team — assertBoundRoot).
  'TEAM_REMOTE_TEAM_ORDINARY_OPEN_PORT_UNAVAILABLE',
  // ISSUE #826 (round 137): the same v5 team.prepareOrdinaryOpen port
  // additionally refuses a durable Team root the boot could NOT revive
  // (typed COLD — the reviving host wires the process-local cold state).
  // Arming the ordinary permit would demote the durable Team root to a
  // plain Session Agent and silently remove the Leader tool surface, so
  // the wire carries the boot's typed cause instead. Host-side
  // vocabulary, same lane as the port-unavailable code above.
  'TEAM_REMOTE_TEAM_ROOT_COLD_REVIVE_UNAVAILABLE',
  // team-view-sync-complete (remote contract v6): the v6 surface wire
  // vocabulary. The S6 ports emit TEAM_REMOTE_TEAM_READ_STATE_PORT_
  // UNAVAILABLE (the read-state closure is absent from the host wiring —
  // fail closed; the closure's own storage/integrity failures ride the
  // storage-layer RECORD_INVALID / SEAM_FAILURE / NOT_OPEN codes above)
  // and TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE (the live-token
  // closure is absent — fail closed: a v6 projection frame must ALWAYS
  // carry its liveToken cell, and a host that cannot compute one must
  // not serve a v6 frame without it).
  'TEAM_REMOTE_TEAM_READ_STATE_PORT_UNAVAILABLE',
  'TEAM_REMOTE_TEAM_LIVE_TOKEN_PORT_UNAVAILABLE',
  // team-view-sync-complete (remote contract v6) — the v6 read-state
  // resolver's integrity failures (runtime/team-read-state, fail closed):
  // a claimed team-root/team-member affiliation whose team_sessions row
  // is missing (TEAM_READ_STATE_TEAM_ROW_ABSENT) and a claimed
  // team-member affiliation whose member_instances row is missing
  // (TEAM_READ_STATE_MEMBER_ROW_ABSENT). A corrupted (undecodable) row is
  // NOT re-coded here: the storage layer's RECORD_INVALID vocabulary
  // already covers it and passes through unchanged.
  'TEAM_READ_STATE_TEAM_ROW_ABSENT',
  'TEAM_READ_STATE_MEMBER_ROW_ABSENT',
   // PR #35 follow-up (P2) — the no-binding ownership scan found MORE
   // than one durable member row claiming the same child session
   // (ambiguous ownership: failing closed, never a first-wins).
   'TEAM_READ_STATE_OWNERSHIP_CONFLICT',
   // pre-alpha3 PR-D (D.4) — the additive close fact
   // `control-request-abandoned` terminal mark. The control service emits a
   // typed CONTROL_REQUEST_ABANDONED when a decision/resolve/late-allow lands
   // on an already-abandoned request; the remote boundary must pass that typed
   // code through UNMAPPED (the durable zero-effect semantics are intact either
   // way, but a remote caller must not see it downgrade to internal-error —
   // surfaced by the pre-alpha3 PR-E E.12 real-host gate, scenario S10
   // late-allow-after-abandon).
   'CONTROL_REQUEST_ABANDONED',
    // Finding F (final-input verdict, PR #50) — runtime/messaging
    // MESSAGING_* (the P6-T3 coordinator surface): the `member.send` remote
    // method routes the FULL coordinator path (facade admission + durable
    // intent fact + live attributed-input delivery + confirmation fact), so
    // the coordinator's typed surface errors reach this boundary and must
    // pass through with their closed code + lossless details (the
    // MessagingError shape: `code` + `details`). The FIVE OPERATIONAL codes
    // are admitted; MESSAGING_INTERNAL (the internal invariant violation —
    // a programming error) is deliberately NOT in the vocabulary and keeps
    // degrading to internal-error (invariant 5: no leak of internals).
    'MESSAGING_REQUEST_MALFORMED',
    'MESSAGING_SELF_SEND_REJECTED',
    'MESSAGING_TARGET_NOT_LIVE',
    'MESSAGING_DELIVERY_FAILED',
    'MESSAGING_LEDGER_WRITE_FAILED',
    // ISSUE #838/#839 — the ACTIVATION / TEAM_PLUGIN / GOVERNED families were
    // missing, so every refusal from the member-activation seam (including the
    // Officer admission that `team.create` performs) degraded to
    // `internal-error` / "internal error in remote handler": the operator saw a
    // crash where the product had a typed reason. Each code below is a CLOSED
    // code the activation provider or the plugin's own officer provisioning
    // throws (packages/runtime/activation/errors.ts and the plugin's
    // TEAM_PLUGIN_*/GOVERNED_* set); none of them is an internal-invariant
    // violation, and none carries a host path. `ACTIVATION_OPERATION_FAILED` is
    // the generic wrapper whose `details.detail` names the real cause, which is
    // why the passthrough must keep details intact (invariant 4b already does).
    'ACTIVATION_BARRIER_REJECTED',
    'ACTIVATION_BINDER_FAILED',
    'ACTIVATION_BLUEPRINT_HASH_MISMATCH',
    'ACTIVATION_BLUEPRINT_UNRESOLVED',
    'ACTIVATION_CALLER_AUTHORITY_DENIED',
    'ACTIVATION_CHILD_SESSION_CONFLICT',
    'ACTIVATION_CHILD_SESSION_CREATION_FAILED',
    'ACTIVATION_COMPATIBILITY_BLOCKED_FATAL',
    'ACTIVATION_COMPATIBILITY_BLOCKED_WARNING',
    'ACTIVATION_DELEGATION_TARGET_UNRESOLVED',
    'ACTIVATION_IDEMPOTENCY_CONFLICT',
    'ACTIVATION_INSTANCE_ID_CONFLICT',
    'ACTIVATION_INVALID_GROUP_ID_FIELD',
    'ACTIVATION_INVALID_LABEL_FIELD',
    'ACTIVATION_INVALID_WORKSPACE_FIELD',
    'ACTIVATION_LEADER_INSTANCE_ID_RESERVED',
    'ACTIVATION_OPERATION_FAILED',
    'ACTIVATION_OVERLAY_BOUNDS_VIOLATION',
    'ACTIVATION_POLICY_RESOLUTION_FAILED',
    'ACTIVATION_QUOTA_MEMBER_MAX_CONCURRENT',
    'ACTIVATION_QUOTA_MEMBER_MAX_INSTANCES',
    'ACTIVATION_QUOTA_TEAM_MAX_CONCURRENT',
    'ACTIVATION_QUOTA_TEAM_MAX_INSTANCES',
    'ACTIVATION_REQUEST_ABORTED',
    'ACTIVATION_REQUEST_MALFORMED',
    'ACTIVATION_SOURCE_NOT_ADMITTED',
    'ACTIVATION_TEAM_SESSION_NOT_FOUND',
    'ACTIVATION_TEMPLATE_CONTEXT_POLICY_UNKNOWN',
    'ACTIVATION_TEMPLATE_NOT_FOUND',
    'GOVERNED_NATIVE_MODULE_AMBIGUOUS',
    'GOVERNED_NATIVE_MODULE_EMPTY',
    'GOVERNED_NATIVE_MODULE_INVALID',
    'GOVERNED_NATIVE_MODULE_UNRESOLVED',
    'GOVERNED_NATIVE_OBSERVATION_INVALID',
    'GOVERNED_NATIVE_PRESET_UNAVAILABLE',
    'GOVERNED_NATIVE_SURFACE_CHANGED',
    'GOVERNED_NATIVE_SURFACE_CONFLICT',
    // ISSUE #839 ROUND 173 — the rest of the closed `TEAM_PLUGIN_ERROR_CODES`
    // vocabulary (packages/runtime/src/plugin/types.ts). The round-172 join
    // above admitted only the `TEAM_PLUGIN_`-prefixed values, but dispatch
    // matches by VALUE, not by key: the saved-source authority (thrown through
    // `catalog.list`/`catalog.get`), the handoff target preflight, and the
    // builtinToolDeny lane all throw values whose KEY carries the
    // TEAM_PLUGIN_ prefix while the VALUE does not, so those refusals still
    // degraded to `internal-error`. Each value below is enumerated from that
    // one source constant; none is an internal-invariant violation.
    //
    // DISCLOSURE: the two saved-source READ refusals
    // (`TEAM_BLUEPRINT_DIR_UNREADABLE` / `TEAM_BLUEPRINT_FILE_UNREADABLE`)
    // are typed refusals whose message embeds the underlying fs error text,
    // which can name the operator's configured `blueprintDir`. That is the
    // authority's own deliberate diagnostic (its `details` carry the `name`/
    // `code`, lossless-checked), not an internal invariant leak — but it does
    // mean these two messages are not path-free. A wire that must stay
    // path-free needs a message scrub at the authority, not a re-add of the
    // omit that produced #839.
    //
    // ISSUE #839 follow-up — two DISTINCT blueprint-path refusals used to
    // collapse into one outer `MALFORMED_DTO`. `TEAM_BLUEPRINT_NOT_FOUND` (a
    // well-formed request names no identity in the live catalog) and
    // `TEAM_BLUEPRINT_SOURCE_INVALID` (the authority FOUND and READ the source,
    // but its bytes do not strong-parse) are closed, stable, path-free
    // refusals that each name the operator's next action — pick another id /
    // refresh the list vs repair the document — so both belong on the wire.
    // `TEAM_BLUEPRINT_SOURCE_INVALID` deliberately REPLACES the old
    // `MALFORMED_DTO` for stored-document parse failures, so the wire no
    // longer blames the request for a broken file. Neither widens the strict
    // I/O codes above (`TEAM_BLUEPRINT_FILE_UNREADABLE` /
    // `TEAM_BLUEPRINT_DIR_UNREADABLE` keep their read-failure meaning).
    //
    // The ONE member of that constant deliberately NOT here:
    // `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH`. The governance service boundary maps
    // it to `POLICY_STATE_SNAPSHOT_MISMATCH` (see the `mutations` note above),
    // which is the wire code for that condition; admitting the raw authority
    // code would put two wire codes on one condition. That decision is pinned
    // by `packages/remote/test/r173-remote-plugin-activation-codes.test.ts`.
    //
    // ISSUE #839 FOLLOW-UP (round 182) — the VERSION refusals. The Blueprint
    // authority refuses a document this build will not run with one of
    // `BLUEPRINT_VERSION_REFUSAL_CODES` (packages/domain/blueprint/src/schema.ts:
    // `BLUEPRINT_MIGRATION_REQUIRED` for a version this product DEFINED and
    // retired, `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` for one it never defined).
    // Those are DOMAIN constants, not members of `TEAM_PLUGIN_ERROR_CODES`, which
    // is precisely why two rounds of hand joins walked past them: `catalog.get`
    // and `team.create` on a retired blueprint answered `internal-error` /
    // "internal error in remote handler" with NO details at all — a total loss of
    // the one sentence that names the operator's next action. The machine check
    // in `r173-remote-plugin-activation-codes-drift.test.ts` now enumerates that
    // domain constant too, so a third vocabulary cannot be missed the same way.
    // Both messages are path-free (the headline names id@revision, the version and
    // the supported set); `details.sourceFile`, when present, is a file NAME, the
    // same disclosure class the two saved-source read refusals below already carry.
    'BLUEPRINT_MIGRATION_REQUIRED',
    'BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED',
    'TEAM_BLUEPRINT_DIR_UNREADABLE',
    'TEAM_BLUEPRINT_FILE_UNREADABLE',
    'TEAM_BLUEPRINT_NOT_FOUND',
    'TEAM_BLUEPRINT_REVISION_DUPLICATE',
    'TEAM_BLUEPRINT_REVISION_FROZEN',
    'TEAM_BLUEPRINT_SOURCE_INVALID',
    'TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE',
    'TEAM_PLUGIN_CONFIG_INVALID',
    'TEAM_PLUGIN_CREATE_FAILED',
    'TEAM_PLUGIN_GLUE_UNAVAILABLE',
    'TEAM_PLUGIN_NOT_READY',
    'TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE',
    'TEAM_PLUGIN_RESUME_STATE_MISSING',
    'TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE',
    'TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED',
    'TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE',
    'TEAM_PLUGIN_SEAM_ALREADY_INSTALLED',
    'TEAM_PLUGIN_SEAM_UNKNOWN',
    'TEAM_PLUGIN_SERVICE_MISSING',
    'TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED',
    'TEAM_PLUGIN_WORKSPACE_NOT_FOUND',
    // ISSUE #839 ROUND 173 — the builtinToolDeny lane (issue #823, plugin
    // `TOOL_DENY_REFUSAL_CODES`): authoring (`intent.probe`) and boot record
    // these as the refusal identity. They are closed stable values of the
    // plugin vocabulary, so a throw that carries one as `code` must reach the
    // caller as itself rather than as a crash.
    'TOOL_DENY_SURFACE_UNAVAILABLE',
    'TOOL_DENY_UNKNOWN_NAME',
] as const

/** The closed set form of {@link REMOTE_BACKING_ERROR_CODES} (O(1) lookup). */
export const REMOTE_BACKING_ERROR_CODE_SET = new Set(REMOTE_BACKING_ERROR_CODES) as ReadonlySet<string>

/**
 * Invariant 4b gate (T12-H4): is `code` a member of the closed
 * backing-service vocabulary? Anything else degrades to `internal-error`.
 */
export function isRemoteBackingErrorCode(code: unknown): code is string {
  return typeof code === 'string' && REMOTE_BACKING_ERROR_CODE_SET.has(code)
}

/**
 * Map any failure value to a typed error result (invariants 4/5).
 * @param error - the thrown value (boundary error, typed domain error, or
 *   anything else).
 * @param ctx - the per-request provenance context (method/endpoint/version/
 *   token echo as far as parsing got).
 */
function toRemoteErrorResult(error: unknown, ctx: RemoteProvenanceContext): RemoteErrorResult {
  // Invariant 4a: the remote layer's own typed errors keep their code —
  // boundary codes and the mirrored frozen P3 ID codes (deviations D-1/D-3).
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
  // the closed backing vocabulary passes through with code + message; the
  // source identity rides under details.cause (never its stack, never a live
  // object — lossless-checked under cause.details). An `Error` with an
  // out-of-vocabulary `code` (a Node ENOENT with a path in the message, a
  // synthetic code, …) is NOT a typed domain error — invariant 5 below maps
  // it to internal-error with a generic message and no leak.
  if (error instanceof Error) {
    const typed = error as Error & {
      readonly code?: unknown
      readonly details?: unknown
      readonly detail?: unknown
    }
    if (isRemoteBackingErrorCode(typed.code)) {
      // ISSUE #839 ROUND 182 (found by the .41 trial, six worlds, probes F/F2):
      // the plugin's own carrier names this bag `detail` (singular —
      // `TeamPluginError.detail`, `packages/runtime/src/plugin/types.ts`), while
      // every other typed throw in the tree names it `details`. Reading only
      // `details` therefore dropped the machine-readable half of EVERY plugin
      // refusal on the wire: the operator got the right code and sentence but an
      // empty `details.cause.details`, so `domainCode`, `sourceName`, the
      // parser's JSON path and `sourceFile` never arrived. Both spellings are
      // accepted here (the wire field stays `cause.details`): the carrier is a
      // lossless JSON-safe bag either way, and pretending the two spellings are
      // one vocabulary is what made the bag invisible.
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
 * Create the throw-proof dispatcher for one deps object.
 * @param deps - the fourteen backing ports (injected; no global state).
 * @returns the seam entry point: `(endpoint, payload) => Promise<RemoteResponse>`.
 */
export function createRemoteDispatcher(deps: RemoteHandlerDeps): RemoteDispatcher {
  const handlers = buildCategoryHandlers(deps)
  return (endpoint: string, payload: unknown): Promise<RemoteResponse> => {
    let ctx: RemoteProvenanceContext = {
      method: endpoint,
      endpoint,
      contractVersion: REMOTE_CONTRACT_VERSION,
      requestToken: null,
    }
    let response: RemoteResponse
    try {
      // Invariant 1: unknown endpoint (checked before the envelope — the
      // versioned-union catalog is the endpoint membership set).
      if (!isRemoteMethod(endpoint)) {
        throw remoteContractError(
          REMOTE_CONTRACT_ERROR_CODES.UNKNOWN_METHOD,
          `endpoint '${endpoint}' is not a method of the closed Remote contract catalog`,
          { reason: 'unknown-endpoint' },
        )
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
      // Invariants 4/5: the category handler (the backing port call) — the
      // request version rides along for the version-aware handlers.
      const outcome = handlers[remoteCategoryOf(endpoint)](endpoint, parsed.params, request.version)
      // Invariant 6: lossless check + provenance on the success value.
      response = buildRemoteSuccess(outcome.data, {
        ...ctx,
        projectionGeneration: outcome.projectionGeneration ?? null,
        effectSequence: outcome.effectSequence ?? null,
      })
    } catch (error) {
      response = toRemoteErrorResult(error, ctx)
    }
    // Invariant 7: the promise never rejects.
    return Promise.resolve(response)
  }
}
