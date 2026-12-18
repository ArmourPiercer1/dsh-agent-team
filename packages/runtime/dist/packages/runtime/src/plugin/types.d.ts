/**
 * P8-S5A — production plugin composition types.
 *
 * This module defines:
 *
 * - {@link TeamPluginConfig} — the JSON-safe row `config:` of the shipped
 *   production plugin (the only input channel: the Cordis row carries plain
 *   JSON; the production root derives every factory from it — no service
 *   payload smuggling);
 * - the plugin-level stable error codes ({@link TEAM_PLUGIN_ERROR_CODES});
 * - the typed S6 installation seams (the A30–A34 slots: named, typed,
 *   fail-closed, install-once — plan §19.1 "如果 Projection/Remote 尚由
 *   S6 完成，则 production root 中提供明确 installation seam");
 * - {@link TeamProductionRoot} — the complete assembled surface of the
 *   production root (A01–A29, plan §19.1 assembly list).
 *
 * Pure module: types + constants only — no I/O, no `node:` builtins, no
 * live references.
 * @module @dsh-agent-team/runtime/plugin/types
 */
import type { ConnectionLike, RemoteRegistration } from '../../../remote/src/handlers/register.js';
import type { RemoteMethodSpec } from '../../../remote/src/contracts/catalog.js';
import type { RemoteRequest } from '../../../remote/src/contracts/request.js';
import type { MemberIdentity } from '../../../contracts/src/index.js';
import type { BlueprintCatalog, TeamBlueprint } from '../../../domain/blueprint/src/index.js';
import type { StorageDomainSeam } from '../../../storage/schema/index.js';
import type { TeamDomain } from '../../../storage/repositories/index.js';
import type { ActionCaller, LifecycleCommitPort, TeamRuntime } from '../../admission/index.js';
import type { ActivationProvider } from '../../activation/index.js';
import type { LifecycleService } from '../../lifecycle/index.js';
import type { OverlaySlot, TeamAgentBinder } from '../../agent-setup/binder/index.js';
import type { MutationStore, PolicyReader } from '../../mutation/index.js';
import type { GovernanceMutationService } from '../../governance/index.js';
import type { A5sfProductRealmDeclaration } from '../../team-services/src/product-assembly.js';
import type { DurableModelSelection, DurableModelSelectionArgs, resolveDurableModelSelection } from '../../agent-setup/model/index.js';
import type { DurableMcpFacet, DurableMcpFacetArgs, resolveDurableMcpFacet } from '../../agent-setup/capability/index.js';
import type { ActivityLedger } from '../../activity/index.js';
import type { ControlService } from '../../control/index.js';
import type { MessagingCoordinator } from '../../messaging/index.js';
import type { ForkReconciliationInput, ForkReconciliationResult } from '../../fork-reconciliation/index.js';
import type { HandoffService } from '../../handoff/index.js';
import type { LegacyHomePort, LegacyTeamInspection } from './legacy-surface.js';
import type { LiveResidencyOverlayPort, ProjectionService } from '../../projection/index.js';
import type { ColdRootBindingInput, FreshRootBindingInput, RootBindingResult } from '../../root-binding/index.js';
import type { ColdMemberResult, FreshMemberResult, MemberCreateSpec, MemberIdentityInput } from '../../member-residency/index.js';
import type { TeamToolSet } from '../../../tools/src/index.js';
import type { ForkDescribeInput, ForkDescribeState, HandoffDescribeInput, HandoffDescribeState } from './vnext/root.js';
/** The static model selection of the boot world (the injected static model). */
export interface TeamPluginStaticModel {
    /** Registered provider route. */
    readonly provider: string;
    /** Provider-owned model id. */
    readonly model: string;
}
/** One seeded member row of the boot world (the frozen scenario contract). */
export interface TeamPluginSeedMember {
    /** The member's stable instance id (unique within the TeamSession). */
    readonly instanceId: string;
    /** The static template id. */
    readonly templateId: string;
    /** The human-facing label. */
    readonly label: string;
    /** The durable child DSH session id (the leader's IS the root session). */
    readonly childSessionId: string;
}
/** One environment fact of the boot world (JSON-safe form of the domain fact). */
export interface TeamPluginEnvironmentFact {
    /** The requirement domain (e.g. `tool`, `skill`). */
    readonly domain: string;
    /** The requirement subject. */
    readonly subject: string;
    /** Whether the capability is available. */
    readonly available: boolean;
    /** The probe generation. */
    readonly generation: number;
}
/** The external hard policy facts of the boot world (JSON-safe). */
export interface TeamPluginExternalPolicyFacts {
    /** The external hard restriction map (capability -> restriction). */
    readonly hard: Record<string, unknown>;
    /** The capability-existence facts (capability -> existence). */
    readonly capabilityExists: Record<string, unknown>;
}
/** One facet source triple of the capability overlay (JSON-safe). */
export interface TeamPluginCapabilityFacetSources {
    /** The capability-existence probe items. */
    readonly available: readonly string[];
    /** The Team-domain policy resolution items. */
    readonly teamResolved: readonly string[];
    /** The external hard ceiling items. */
    readonly externalHard: readonly string[];
}
/**
 * One Team-managed skill definition the row publishes to the
 * TeamSkillCatalog (alpha.1, plan §8.2: the row config is the narrowest
 * production input point for skill content — no persistent skill DB, no
 * Remote CRUD). Plain lossless JSON.
 */
export interface TeamSkillDefinitionConfig {
    /** The stable skill id (the key the catalog and the policy items use). */
    readonly name: string;
    /** One-line human description. */
    readonly description: string;
    /** The full skill content (the prompt/instructions payload). */
    readonly content: string;
    /** Optional provider hint (the package that contributes it). */
    readonly provider?: string;
}
/**
 * One MCP server supply entry of the boot world (multi-mcp C1, the
 * canonical 0..N `mcpServers` input of the row config). The `name` is
 * the server identity (C2: unique within `mcpServers` — the same
 * identity the policy vocabulary (capabilities.mcp, durable mcp cell)
 * and the MCP tool namespaces key on); `port: null` means the server is
 * NOT mounted (the durable policy may still allow it — plan §6.8).
 */
export interface TeamPluginMcpServer {
    /** The stable server name (the identity; unique within `mcpServers`). */
    readonly name: string;
    /** The mini-MCP port the host serves it on (`null` = not mounted). */
    readonly port: number | null;
    /**
     * Optional per-server tool-call timeout for the member MCP face, in
     * milliseconds. Absent = the plugin default (`15_000`, the SHIPPED
     * value — not the upstream mcp-client default of `60_000`); the mount
     * uses it verbatim, so a long-running benchmark face is configurable
     * per server instead of being capped by a hardcoded constant
     * (issue #860). Validated as an integer in `1..2_147_483_647`.
     */
    readonly toolCallTimeoutMs?: number;
    /** Host-only reference. The runtime never copies the token into a blueprint. */
    readonly auth?: {
        readonly scheme: 'bearer';
        readonly tokenFile: string;
    };
}
/**
 * The complete JSON-safe row `config:` of the production plugin.
 *
 * Every field is plain lossless JSON (the row `config` is the only input
 * channel — plan §19.2: the harness may "mount production plugin, inject
 * static model, expose test observability" and nothing else).
 */
export interface TeamPluginConfig {
    /**
     * The boot phase: `create` seeds the durable world (strict: an already
     * stamped domain is a loud failure — harness/boot-world semantics);
     * `resume` reopens an existing stamped world (strict load-only: a resume
     * never creates — plan §7-B2, T12-B2 W4); `create-or-open` adopts a
     * stamped domain or initializes a fresh one (the production bundle's
     * restart-safe phase — remote-mount-race fix, root cause B).
     */
    readonly bootPhase: 'create' | 'resume' | 'create-or-open';
    /** The root DSH session id of the Team (invariant 9). */
    readonly rootSessionId: string;
    /** The Team Blueprint source (the YAML document, parsed by the domain). */
    readonly blueprintSource: string;
    /**
     * The directory of SAVED Blueprint sources (plan BP3, additive): the
     * filesystem catalog the live authority scans on every request.
     * Path semantics (documented, no row-location guessing): absolute →
     * as-is; relative → against the host `process.cwd()`; ABSENT → the
     * filesystem catalog is disabled (the behavior degrades to the legacy
     * "inline bootstrap Blueprint only" — the hardening branch's live kits
     * need no config change). `blueprintSource` stays REQUIRED: it is the
     * bootstrap/compatibility anchor, no longer the user's daily authoring
     * surface (new/edited Blueprints live in this directory, never in the
     * host row).
     */
    readonly blueprintDir?: string;
    /**
     * Alpha.6 trusted-review-facts ports — EXPLICIT OPT-IN, DEFAULT `false`
     * (absent and `false` are the same state). When `true`, the production
     * root wires the two trusted Control ports
     * (`reviewCallFactsForAssignedOfficer` / `currentReviewerForTransfer`)
     * assembled by `createAlpha6RootWiring` over the LIVE durable member view
     * and the non-locking `ControlService.readControlState`. When absent or
     * `false`, the object handed to `createControlService` is byte-identical
     * to the Alpha.5 wiring (no Alpha.6 parse, no member read, no ports).
     *
     * This flag does NOT swap the control notifier and does NOT deliver review
     * wake — the direct Officer notifier stays off the production root path
     * until Control WorkChanged → Router → Coordinator → Inbox is the declared
     * main path. It only arms the facts ports.
     *
     * Fail-closed: with `true`, a non-v5 source / disabled `reviewRouting` /
     * missing Officer template is REFUSED at root construction (the Team
     * refuses to boot) — never a silent fall back to the Leader path.
     */
    readonly alpha6ReviewRouting?: boolean;
    /**
     * Alpha.6 (opt-in only) — the durable DIRECTORY holding one wake-intent
     * row per latch (two reviewers never overwrite each other). Required for
     * full recovery; when absent the latch still works in-process but a restart
     * cannot reconcile a queued wake.
     */
    readonly alpha6WakeIntentPath?: string;
    /**
     * Alpha.6 (opt-in only) — the bounded approval wait for an A6 PA leg, in
     * milliseconds. When unset the production wiring uses 600000 (10 minutes);
     * the wait is still abortable by the caller's signal and a timeout never
     * decides, mints or consumes. The durable request keeps its original
     * meaning and can be resolved later; this invocation simply stops waiting.
     */
    readonly alpha6WaitTimeoutMs?: number;
    /** The durable TeamSession `generation` (positive integer). */
    readonly generation: number;
    /** The effective default workspace (TeamSession record field). */
    readonly defaultWorkspace?: string;
    /** The seeded member rows of the boot world (deterministic puts). */
    readonly seedMembers: readonly TeamPluginSeedMember[];
    /** The static model selection injected by the harness (row-level). */
    readonly staticModel: TeamPluginStaticModel;
    /** The denied model selection of the world (null when none). */
    readonly deniedSelection: Record<string, unknown> | null;
    /**
     * Alpha.5 P2 WIRING (this round, optional): the JSONL path the sandbox-first
     * guard-consult evidence sink appends to. It comes from the RUN/evidence
     * configuration the operator boots with — the glue never derives, invents
     * or hardcodes it. Enablement law (CORRECTED 2026-11-05): the realm is
     * enabled by THIS key (evidence round) OR by the product declaration
     * `a5sfMemberPolicies`; with a declaration this key is only an optional
     * observation sink. The old law ("this key AND the `teamA5sfRealm` service")
     * made an evidence file path the only switch that turned enforcement on —
     * exactly the product/evidence split the external review named, and the
     * reason `a5sfMemberPolicies` exists. With NEITHER key the legacy path is
     * byte-for-byte: no provider call, no realm mount, no sink, no file write. A
     * present non-blank string that points outside the runner's evidence
     * directory is the operator's call — this entry does not sandbox the path, it
     * only transports. The file's parent directory must already exist; a write
     * failure fails the guarded call closed.
     */
    readonly a5sfEvidencePath?: string;
    /**
     * C-DIRECTORY (2026-11-21): where the CENTRE keeps this team's durable records.
     *
     * The centre writes three things that must outlive the process: the invocation-authority facts
     * (one JSONL per member instance), the execution facts (same file, different record kind), and the
     * product `ExecutionSettlementStore` records (one file per execution). They are not evidence and
     * not telemetry: `recoverUnsettled` reads them back after a crash, and an UNKNOWN there is the
     * difference between "nobody looked" and "nothing happened".
     *
     * LAW. When a row compiles Member realms, the centre is part of the enforcement, not an option:
     * a governed world without this directory REFUSES the bind rather than running members whose
     * controlled calls would be unrecorded. With no compiled realm there is nothing for the centre to
     * record, and the key stays absent with the legacy path byte-for-byte unchanged.
     */
    readonly centreStatePath?: string;
    /**
     * PRODUCT ASSEMBLY (2026-11-05; policy-source fix 2026-11-05, optional and
     * ADDITIVE): the PRODUCT-VISIBLE declaration that gives the Members it names
     * their compiled a5sf realm (confined `fs` Provider, the two-axis lane, and —
     * through `a5sfNativeToolModules` — the native tool shadow).
     *
     * WHY THIS KEY EXISTS: before it, the only enablement the product row
     * understood was `a5sfEvidencePath` (an evidence SINK) plus a `teamA5sfRealm`
     * service that no product code provided, so a World composed from the
     * acceptance preset alone gave no agent a confined face — measured by the
     * search live round. This key is the declaration that fixes that: a Member
     * whose TEMPLATE is declared here is managed even with no evidence path, and
     * the declaration is compiled by the ONE two-axis compiler and mounted by the
     * ONE install/mount seam the evidence rows use.
     *
     * SHAPE: the closed `A5sfProductRealmDeclaration`
     * (`team-services/src/product-assembly.ts`): `{ schema, teamId,
     * blueprintRevision, authority: { revision, admitted }, members: [{ templateId,
     * instanceGeneration, ceiling: <v4 memberIoCeilings[].io>, toolRestrictions?:
     * <v4 toolBindings[] entries> }] }`. `authority` is the composition's
     * REFERENCE to the Alpha.4 effective authority — this lane never evaluates an
     * approval; call-time admission stays Alpha.4's.
     *
     * DECLARATION IS THE EXCEPTION, DERIVATION IS THE PRODUCT PATH. This key is
     * only for a per-deployment NARROWING (or for per-Member tool restrictions);
     * a Team that just wants the blueprint's own ceilings should OMIT it and set
     * `a5sfMemberAuthority` instead, which derives the same declaration from
     * `config.blueprintSource` with no second editable statement.
     *
     * SEMANTICS:
     *   - a TEMPLATE absent from `members` is UNMANAGED: `compiledFor` answers
     *     `undefined`, no realm is mounted, no fact is written, the tool surface
     *     is unchanged;
     *   - `a5sfEvidencePath` becomes an OPTIONAL observation sink for the managed
     *     Members; the declaration, not the path, is what enables enforcement;
     *   - a declaration that asks for a face this realm does not own
     *     (`executionBoundary: confined-subprocess` -> `SUBPROCESS_UNCONFINED_REALM`,
     *     `delegated-remote` or a `network: deny` lane -> `NETWORK_UNCONFINED_REALM`)
     *     REFUSES at row assembly rather than mounting a narrower answer; a
     *     malformed declaration — including a `toolRestrictions` entry the shipped
     *     v4 `toolBindings` grammar refuses, or an `authorization: deny` the realm
     *     cannot honour (review B3/B4) — refuses with `REALM_DECLARATION_INVALID`;
     *   - `config.blueprintSource` is REQUIRED: it must resolve to the declared
     *     team AND revision and declare a `memberIoCeilings` family, otherwise the
     *     row refuses `MEMBER_POLICY_WITHOUT_BLUEPRINT` instead of assembling
     *     permission facts no blueprint saw;
     *   - the declared ceilings are checked against the ceiling DERIVED from that
     *     SAME blueprint: wider ⇒ `REALM_DECLARATION_EXCEEDS_BLUEPRINT`; strictly
     *     narrower is accepted as the typed residual
     *     `declaration-narrows-bound-blueprint`; equal needs no residual.
     */
    readonly a5sfMemberPolicies?: A5sfProductRealmDeclaration;
    /**
     * DERIVED PRODUCT PATH (2026-11-05, optional): the Alpha.4 authority
     * REFERENCE for Member ceilings read from `config.blueprintSource`.
     *
     * Set this key and OMIT `a5sfMemberPolicies`: every template in the
     * blueprint's `memberIoCeilings` family (except the blueprint's own leader)
     * gets its ceiling derived from that family, so the product config carries no
     * copy of the permission facts. Shape `{ revision, admitted }`, same reference
     * semantics as the declaration's `authority` (consumed verbatim; never an
     * approval).
     *
     * Supplying it TOGETHER with `a5sfMemberPolicies` is allowed: the declaration
     * is reconciled against the derived ceilings and the two authority references
     * must agree, or the row refuses `REALM_DECLARATION_INVALID`. A row with
     * neither this key nor `a5sfMemberPolicies` (and no evidence path) is the
     * byte-identical legacy path.
     */
    readonly a5sfMemberAuthority?: Readonly<{
        revision: string;
        admitted: boolean;
    }>;
    /**
     * NEUTRAL ENABLEMENT KEY OF THE GOVERNED MEMBER REALM (2026-11-11,
     * owner-ruled governed preset; optional and ADDITIVE).
     *
     * Set it to `true` to make the COMPOSITION'S `teamA5sfRealm` provider this
     * row's ONLY compiled-realm source. The row config then carries NO policy: no
     * declaration, no authority reference and no machine path, so the
     * machine-agnostic shipped layer can carry the key and the row cannot fork the
     * compiler (it has nothing to fork WITH).
     *
     * WHY IT EXISTS (measured `a5sf-face-decl-impact` §6.3): the only enablement
     * that did not set `memberPolicies` was `a5sfEvidencePath` — an evidence FILE
     * PATH that the shipped layer forbids. `a5sfMemberPolicies` and
     * `a5sfMemberAuthority` both set `memberPolicies`, and a row carrying a
     * declaration AND a provided service is the "two compiled-realm sources" fork
     * the mount refuses.
     *
     * SEMANTICS:
     *   - the provider must be present; a governed row with no provider REFUSES at
     *     mount (`governed row that compiles nothing and has no provider would
     *     leave the Member with NO realm`) rather than silently mounting nothing;
     *   - a template the provider does not manage still answers `undefined` (that
     *     Member is UNMANAGED — no realm, unchanged surface);
     *   - combining this key with `a5sfMemberPolicies` or `a5sfMemberAuthority`
     *     REFUSES with `REALM_DECLARATION_INVALID` (two compiled-realm sources);
     *   - `a5sfEvidencePath` may ride along as the OPTIONAL observation sink, as
     *     it does for a declaration.
     *
     * The provider behind the key is the shipped governed provider, built by the
     * Host from the Team's REAL bound blueprint, the live Alpha.4 authority and
     * the actual Member identity/generation; the policy lanes are compiled by the
     * ONE product compiler. The value is `true` or absent — `false` is refused so a
     * half-written opt-out cannot look like a clean default.
     */
    readonly a5sfGovernedRealm?: boolean;
    /**
     * ROUTE C (this round, optional): the NATIVE tool modules to re-mount INSIDE
     * each Member's isolated `fs` scope, so the model-visible native
     * `read`/`write`/`edit` rows (registered by the Agent preset under its own
     * ANCESTOR scope, resolving the BASE provider) are SHADOWED for this agent by
     * a registration whose body resolves the confined provider.
     *
     * Each entry is a module specifier string the HOST can import (`file:` URL,
     * absolute path, or a bare specifier resolvable from the plugin), or
     * `{ url, config? }` to forward the same plugin config the preset used
     * (config parity is the row composition's responsibility). The row
     * composition names the module, exactly as it names `a5sfRealmProvider`: the
     * glue never guesses a host install path.
     *
     * ABSENT/EMPTY = the pre-route-C mount byte-for-byte. PRESENT = the mount is
     * SURFACE-NEUTRAL or it is refused: the agent's model-visible tool set is
     * compared before/after, and a name that appears (a denied tool re-enabled)
     * or disappears disposes the realm and raises. A re-mount is only legal for
     * exactly one Member ceiling per agent scope (see `mountA5sfRealm`).
     */
    readonly a5sfNativeToolModules?: readonly (string | {
        readonly url: string;
        readonly config?: Record<string, unknown>;
        /**
         * OPT-IN (2026-11-03 review): the tools this entry is expected to SHADOW.
         * Declares, never authorizes: the attach is refused with
         * `A5SF_EXPECTED_TOOLS_UNSHADOWED` unless every declared name is forwarded
         * by the settle boundary. Absent = pre-declaration behaviour.
         */
        readonly expectedTools?: readonly string[];
        /**
         * OPT-OUT of the empty-frontier refusal: accepts that a CONFIGURED module
         * (`config` present) may forward nothing. See the README: the empty
         * frontier is exactly the state in which the preset plane's definition
         * serves the name unguarded, so pass this only when the composition knows
         * the two planes agree.
         */
        readonly allowEmpty?: boolean;
    })[];
    /**
     * The same declaration for STRING entries: `{ "<module specifier>": [...] }`.
     * Same semantics as `a5sfNativeToolModules[].expectedTools`; a specifier that
     * no entry names is a configuration fault.
     */
    readonly a5sfExpectedTools?: Readonly<Record<string, readonly string[]>>;
    /**
     * BL-18 LIVE-HALF UNBLOCK (2026-11-06, optional and ADDITIVE): the CONFINED
     * `web` face, carried by the row config as a module specifier whose factory
     * answers the SAME `{ effective, provider }` object the compiled provider
     * answer can carry as `web`.
     *
     * WHY THIS KEY EXISTS: `evidence/a5sf-web/README.md` §8 marked five of eight
     * live steps `BLOCKED` because the realm row forwarded `compiled.subprocess`
     * but not `compiled.web`, and no row config key carried a confined web
     * provider — so no product-shaped composition could hang a deny-lane
     * measurement on anything. This key (plus `compiled.web`, the exact mirror of
     * the `subprocess` block) is that unblock.
     *
     * SHAPE: a module specifier string, or `{ url, config? }` — the same forms
     * `a5sfNativeToolModules` accepts, for the same reason (the row composition
     * names a module the host can load; the glue never guesses a transport path).
     * The module exports `createConfinedWebFace({ member, members, config })` (or
     * a default function) answering `{ effective, provider }` with
     * `effective.network.access` (`'allow' | 'deny'`) and `provider.fetch`
     * (optional `provider.search`, `probe`, plus the optional
     * `realmId`/`memberScope`/`providerClass` the install spec accepts).
     *
     * THE DECISION IS NOT RECOMPUTED: the factory is an ordinary composition
     * caller of the ONE compiler (`compileEffectiveIo`, P1-02), and the mounted
     * face consults that compiled `effective.network.access` plus BL-17's
     * imported `probeNetworkDenial`. The row only imports, calls and validates.
     *
     * FAIL CLOSED: a configured key whose factory answers no mountable face
     * refuses at composition time with the typed `NETWORK_UNCONFINED_REALM`
     * (never a silently unmounted tool that falls back to the inherited host
     * `ctx.web`). A compiled answer that ALSO carries `web` is a fork and refuses
     * `REALM_DECLARATION_INVALID`; a lone configured key with no a5sf realm
     * enablement is a configuration fault.
     *
     * ABSENT = the pre-unblock row byte-for-byte: no face is mounted and a
     * `web`-consuming native module is still refused typed at composition time.
     */
    readonly a5sfWebFace?: string | {
        readonly url: string;
        readonly config?: Record<string, unknown>;
    };
    /**
     * PD-26 (2026-11-14): the governed Member's DECLARED skill catalog, so the
     * route-C `skill` shadow can load a `SKILL.md` body through the realm's
     * CONFINED `fs` face instead of the base provider PD-23 measured.
     *
     * Shape: `{ name, description, path }[]` — `name` is a valid skill name,
     * `path` is the declared `SKILL.md` host path. The declaration is DATA, not
     * policy: each body read is admitted by the Member's compiled lane, so an
     * entry outside the lane is a typed `IO_READ_DENIED` with one deny fact and
     * zero bytes. A malformed entry refuses at row assembly. ABSENT = no shadow
     * is appended and the preset's `tool-skill` placeholder answers "unknown"
     * (fail closed, no read at all).
     */
    readonly a5sfSkillCatalog?: readonly {
        readonly name: string;
        readonly description: string;
        readonly path: string;
    }[];
    /**
     * The MCP server of the world (null port = not mounted). LEGACY 0|1
     * form — multi-mcp C7: still accepted during this alpha; the canonical
     * 0..N input is `mcpServers` (below), and new documents and tests use
     * `mcpServers`.
     */
    readonly mcpServer: TeamPluginMcpServer | null;
    /**
     * The MCP servers of the world — the canonical 0..N input (multi-mcp
     * C1). Each `name` is the server identity (C2: unique within the row);
     * `port: null` on an entry = that server is not mounted. Absent = no
     * MCP servers (`[]` is legal and means the same). Legacy `mcpServer`
     * (above) remains accepted during this alpha; new documents and tests
     * use `mcpServers` (C7).
     */
    readonly mcpServers?: readonly TeamPluginMcpServer[];
    /** The boot-world environment facts (compatibility input). */
    readonly environmentFacts: readonly TeamPluginEnvironmentFact[];
    /** The boot-world external hard policy facts. */
    readonly externalPolicyFacts: TeamPluginExternalPolicyFacts;
    /**
     * The capability facet source sets of the boot world (keyed by facet
     * name). Absent = every facet resolves from empty sets (the boot world
     * carries no G2-proven facet seams; honest empty, fail-closed).
     */
    readonly capabilityFacets?: Record<string, TeamPluginCapabilityFacetSources>;
    /**
     * The file URL of the live-agent glue module (`agent-bindings.mjs`, plain
     * JavaScript — tsc does not emit .mjs; the built production entry loads
     * it by URL, keeping the dist tree pure TypeScript output). Optional:
     * when absent, the entry derives the URL from its OWN module location
     * (`defaultGlueUrl` — the co-located dist mirror emitted by
     * place-dist-glue.mjs, or the source original under the unit-test
     * layout). An explicit value always wins.
     */
    readonly glueUrl?: string;
    /**
     * The file URL of the REAL storage-domain seam module (`seam.mjs` over
     * the DSH public `storageDomain` service). Required in host mode when the
     * `teamStorageSeam` service is NOT provided directly (test mode, the seam
     * object itself) — unless derivable: when absent, the entry derives it
     * per module layout (`defaultSeamUrlCandidates`, first existing wins,
     * fail-closed). An explicit value always wins.
     */
    readonly seamUrl?: string;
    /**
     * T12-M2 (optional additive): the AgentPreset substrate facts the persona
     * resolver evaluates — the effective-persona three-state of the preset
     * composing the team agents. The SCRIPTED test-world port: a production
     * host never sets it.
     *
     * pre-alpha3 W3-A (review fix F1, guide §2.3): ABSENT = the TYPED,
     * OBSERVING path (never a guess):
     *
     * - the PRODUCTION host entry world (the `requirementFacts` authority
     *   present) — the live RuntimeSubstratePlan from the host's
     *   `resolveSubstratePlan` (pre-alpha3 W2-A: the row preset ids + the
     *   production persona observer over the DSH public `agentPresets`
     *   seam; a settled plan is memoized, an unresolved one re-probes; the
     *   bind-time slot reads the ROOT entry, an `unresolved` root
     *   observation fails the bind closed);
     * - a FACTORY world (no host authority) — the legacy shipped-state
     *   observation (`shippedStatePersonaObserver`: the deployment default's
     *   composable `standard` persona, source `none` — a pure
     *   deployment-knowledge observation for worlds with no live seam).
     *
     * A `complete` substrate is a structural FATAL inside the resolver (no
     * downgrade, no Continue Anyway).
     */
    readonly presetSubstrate?: {
        readonly presetId: string;
        readonly personaKind: 'absent' | 'standard' | 'complete';
    };
    /**
     * Remote-mount-race fix (root cause A): the maximum time (milliseconds)
     * the production entry waits for the `connection` public service to
     * appear after the mount step before it explicitly SKIPs the remote
     * mount (the service is provided by the web profile's client-connection
     * row on an independent fiber — a startup race can make the one-shot
     * read at the mount step see nothing on a slow boot). `0` selects the
     * pre-fix IMMEDIATE decision (absent at the mount step → skip at once,
     * no wait) for test worlds that want the legacy observable semantics.
     * Absent = the production default (30000). Non-negative integer.
     */
    readonly remoteMountWaitMs?: number;
    /**
     * D1 (v2) — the AgentPreset id the MEMBER agents mount for their ordinary
     * base tools (the file/shell substrate) IN ADDITION to the ten team tools:
     * the public `agentPresets.mount(agentCtx, id?)` seam, called inside the
     * shared agent setup on the member bind paths (fresh-member / cold-member).
     * `undefined` (the default) means mount with the DEPLOYMENT DEFAULT preset
     * — the glue passes NO id to the service, which resolves its own
     * `defaultId` (the web bundle: `standard`). The service is an additive
     * optional glue dep: a composition without it fails closed on the member
     * path with the typed `member-base-tools-unavailable` (a member must never
     * silently run without its base tools).
     */
    readonly memberPresetId?: string;
    /**
     * D1 (v3) — the AgentPreset id the ROOT (leader) agent mounts for its
     * ordinary base tools, the exact mirror of `memberPresetId` for the root
     * bind paths (fresh-root / cold-root): a plugin-created root (team.create
     * / the p6t6 worlds) otherwise carries ONLY the ten team tools and every
     * leader file op dies with `unknown tool` — the leader file lanes of plan
     * §12.1/§12.3 (allow read executes; ask write → user-approval) are
     * unreachable (the V1 live matrix's verification finding, ruled a
     * product fix citing D1 v2 + plan §13-L4/§12.3). An agent that ALREADY
     * joined a preset (the production host-session root, composed by the web
     * setup) keeps its existing composition: the guard probes the optional
     * `agentPresets.composedPreset` and skips the mount with an observation
     * (the roster's mount is the one bind and refuses a second).
     * `undefined` (the default) = the DEPLOYMENT DEFAULT preset (the glue
     * passes no id). A composition without the service fails closed on the
     * root path with the typed `root-base-tools-unavailable` at the FIRST
     * setup (zero partial state — no member is created before the root
     * fails).
     */
    readonly rootPresetId?: string;
    /**
     * T12-B1 — explicit TEST FIXTURE mode (plan §7-B1 "test fixture mode"):
     * when `true`, the `create` boot phase seeds the frozen deterministic
     * scenario world (`seedBootWorld`: frozen TeamSession/root binding/leader/
     * seed member rows) instead of running the REAL production create
     * (the canonical fresh-root binding — durable TeamSession + root binding
     * + Leader mint, no fabricated members).
     *
     * The normal shipped create MUST NOT set this: it is unreachable from
     * the production path by construction. Additionally, a NON-EMPTY
     * `seedMembers` remains the documented legacy-compatibility trigger for
     * the old dev harness / legacy tests (plan §7-B1 "保留 helper 供旧
     * test/harness 使用"); the shipped row passes an empty `seedMembers`
     * and no fixture flag, so its create is the real one.
     */
    readonly fixtureWorld?: boolean;
    /**
     * alpha.1 (plan §8.2) — the Team-managed skill definitions the row
     * publishes to the TeamSkillCatalog: the NARROWEST production input
     * point (the row config itself — no persistent skill DB, no Remote
     * CRUD, no marketplace). A Blueprint template's `capabilities.skills`
     * allow-list selects which of these materialize per teammate (the
     * agent-scoped registration); an absent list = the empty catalog (no
     * Team-managed skills materialize, the legacy behavior).
     */
    readonly teamSkills?: readonly TeamSkillDefinitionConfig[];
}
/**
 * The stable plugin-level error codes (the `code` property of the thrown
 * {@link TeamPluginError}). Every failure path of the production entry is
 * fail-closed with one of these (or a domain-module code propagating).
 */
export declare const TEAM_PLUGIN_ERROR_CODES: {
    /** The row config is missing a required field or has the wrong type. */
    readonly TEAM_PLUGIN_CONFIG_INVALID: "TEAM_PLUGIN_CONFIG_INVALID";
    /** A required public service is absent from the ctx (not injected). */
    readonly TEAM_PLUGIN_SERVICE_MISSING: "TEAM_PLUGIN_SERVICE_MISSING";
    /** The glue module URL is missing/unloadable or its export is malformed. */
    readonly TEAM_PLUGIN_GLUE_UNAVAILABLE: "TEAM_PLUGIN_GLUE_UNAVAILABLE";
    /** An S6 seam was installed twice (install-once violated). */
    readonly TEAM_PLUGIN_SEAM_ALREADY_INSTALLED: "TEAM_PLUGIN_SEAM_ALREADY_INSTALLED";
    /** An unknown seam name was requested. */
    readonly TEAM_PLUGIN_SEAM_UNKNOWN: "TEAM_PLUGIN_SEAM_UNKNOWN";
    /** A facade field was read before `ready` settled (await `ready` first). */
    readonly TEAM_PLUGIN_NOT_READY: "TEAM_PLUGIN_NOT_READY";
    /**
     * T12-B1 — the real production create (the canonical fresh-root binding
     * of the `create` boot phase) failed in a way that leaves the durable
     * Team identity unproven. Fail-closed: the boot rejects; nothing is
     * reported as created.
     */
    readonly TEAM_PLUGIN_CREATE_FAILED: "TEAM_PLUGIN_CREATE_FAILED";
    /**
     * T12-B2 — the production resume (`resume` boot phase) could not LOAD
     * the existing durable Team identity (the TeamSession record, the
     * team-root binding, or the Leader member row) for the configured
     * root. Fail-closed: a resume loads the existing Team identity — it
     * never re-mints one; the loud failure replaces the silent pass-through.
     */
    readonly TEAM_PLUGIN_RESUME_STATE_MISSING: "TEAM_PLUGIN_RESUME_STATE_MISSING";
    /**
     * T12-B6 — the handoff target team cannot be created-and-started
     * through the live glue: either a with-context handoff ran on a glue
     * that lacks the target-agent ports (`createRootAgent` /
     * `deliverRootContext`), or the deterministic target root already
     * carries an incompatible durable record (stable identity collision,
     * not a re-drive). Fail-closed: the preflight runs before any
     * durable mutation, so nothing is reported as created.
     */
    readonly TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE: "TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE";
    /**
     * M2 — the requested workspace path resolved to no registered
     * workspace: the directory does not resolve, or it exists but no
     * workspace owns it (and an id named at attach time is no longer
     * registered). Fail-closed: the v2 create never degrades to creating
     * a workspace for an unknown path (that is the workspace-management
     * surface, not the team).
     */
    readonly TEAM_PLUGIN_WORKSPACE_NOT_FOUND: "TEAM_PLUGIN_WORKSPACE_NOT_FOUND";
    /**
      * M2 — attaching an already-materialized session to a resolved
     * workspace rejected (the upstream attach validation failed: cwd
     * mismatch, unknown session, missing or invalid header cwd, or a
     * storage fault on the registry write chain).
     */
    readonly TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED: "TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED";
    /**
     * pre-alpha3 PR4 (round 3, BLOCK-5) — the DURABLE permission authority of
     * this row's TeamDomain could not be brought up: the overlay store does
     * not answer its first read-only probe at boot. The production entry
     * treats the durable permission authority as MANDATORY: a row whose
     * bound templates declare `capabilities.permissions` must never boot into
     * a warn-only, mutation-refusing-but-execution-running half-state (the
     * fail-open this code closes). The bootstrap FAILS typed; the loud
     * pre-flight names every permissions-bearing template. (The authority
     * itself is always-on for every row — this is a startup FAILURE code, not
     * a configuration flag.)
     */
    readonly TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE: "TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE";
    /**
     * BP3 (issue #2 blueprint-loading) — the configured `blueprintDir`
     * exists but the directory scan failed with an I/O error other than
     * ENOENT (EACCES/ENOTDIR/...): the saved-source catalog is fail-closed
     * (a missing directory is the documented "disabled" state; a broken one
     * is not silently disabled).
     */
    readonly TEAM_BLUEPRINT_DIR_UNREADABLE: "TEAM_BLUEPRINT_DIR_UNREADABLE";
    /**
     * BP3 — one saved source file could not be read (ENOENT/EACCES/EISDIR at
     * read time: the file vanished between the scan and the read, or a
     * directory carries a `.yaml` name).
     */
    readonly TEAM_BLUEPRINT_FILE_UNREADABLE: "TEAM_BLUEPRINT_FILE_UNREADABLE";
    /**
     * ISSUE #839 (issue #2 blueprint-loading, plan BP4) — the requested
     * `(blueprintId[, revision])` names no identity in the LIVE catalog (the
     * frozen rows ∪ the saved sources ∪ the bootstrap anchor). The request is
     * WELL-FORMED and the thing it names does not (or no longer) exist: the
     * operator's next action is to pick another id / refresh the list, not to
     * look for a broken request. Distinct from the domain catalog's shared
     * `MALFORMED_DTO` `blueprint-not-found` wording, which the runtime
     * authority translates here so the wire carries the distinction. NOT an
     * I/O code and NOT a parse code: no file was read and no document was
     * judged (the bright line vs `TEAM_BLUEPRINT_SOURCE_INVALID`).
     */
    readonly TEAM_BLUEPRINT_NOT_FOUND: "TEAM_BLUEPRINT_NOT_FOUND";
    /**
     * ISSUE #839 (issue #2 blueprint-loading, plan BP4) — the authority FOUND
     * the source (a readable saved file on disk, or a frozen
     * `blueprint_registry` row) and could READ it, but its bytes do not
     * strong-parse into a `TeamBlueprint` (YAML syntax error, schema
     * violation, unknown field). The operator's next action is to REPAIR THE
     * DOCUMENT, which is why this must not surface as a malformed request.
     * `details` preserves the original domain `TeamContractError` code
     * (`domainCode`) and `details`, plus `sourceName`, so no diagnostic
     * information is lost in the translation.
     *
     * THE BRIGHT LINE: strictly a CONTENT failure. A file that cannot be read
     * at all keeps `TEAM_BLUEPRINT_FILE_UNREADABLE`, a directory scan failure
     * keeps `TEAM_BLUEPRINT_DIR_UNREADABLE`; neither is widened by this code.
     * It deliberately replaces the old `MALFORMED_DTO` for stored-document
     * parse failures, so the wire no longer blames the request for a broken
     * file.
     */
    readonly TEAM_BLUEPRINT_SOURCE_INVALID: "TEAM_BLUEPRINT_SOURCE_INVALID";
    /**
     * BP3 — two SAVED sources (two files in the blueprintDir) declare the
     * same `(blueprintId, revision)` pair (plan §7.3: fail loud duplicate).
     * SHADOW, not duplicate: a frozen registry row or the pinned bootstrap
     * anchor carrying the same identity WINS over the disk file (the
     * registry-wins rule extended to the row's pinned source — the RED-1
     * contract).
     */
    readonly TEAM_BLUEPRINT_REVISION_DUPLICATE: "TEAM_BLUEPRINT_REVISION_DUPLICATE";
    /**
     * BP4 — the requested snapshot ref does not match the current content
     * of the (frozen or mutable) source for that identity: the
     * `ref.contentHash` disagrees with the freshly strong-parsed hash (the
     * TOCTOU fence — the file changed between the earlier resolve and this
     * access; the caller must re-resolve).
     */
    readonly TEAM_BLUEPRINT_SNAPSHOT_MISMATCH: "TEAM_BLUEPRINT_SNAPSHOT_MISMATCH";
    /**
     * BP4 — `freezeSnapshot` was asked to freeze an identity that is ALREADY
     * frozen from different content (the registry row's contentHash differs
     * from the requested one). A frozen revision is immutable: publish a NEW
     * revision instead (plan §6.2 crash rule — the stored row stays).
     */
    readonly TEAM_BLUEPRINT_REVISION_FROZEN: "TEAM_BLUEPRINT_REVISION_FROZEN";
    /**
     * ISSUE #823 (round 132) — a `capabilities.builtinToolDeny` name is not in
     * the profile's REAL denyable surface (the global tools ∪ the agent's
     * inherited preset tools). Authoring-time refusal (intent.probe /
     * validate-save) and the boot-time drop record both carry this code, with
     * the name and its reason (`preset/agent-scope tool: not denyable here` or
     * `not loaded in this profile`). No hardcoded allowlist: the surface is read
     * from the live tool service.
     */
    readonly TEAM_PLUGIN_TOOL_DENY_UNKNOWN_NAME: "TOOL_DENY_UNKNOWN_NAME";
    /**
     * ISSUE #823 (round 132) — no readable denyable tool surface was available,
     * so a non-empty `builtinToolDeny` could not be validated. Refused, never
     * passed.
     */
    readonly TEAM_PLUGIN_TOOL_DENY_SURFACE_UNAVAILABLE: "TOOL_DENY_SURFACE_UNAVAILABLE";
    /**
     * ISSUE #825 (round 136) — a v5 Blueprint with `reviewRouting.enabled:
     * true` declares a dedicated Officer, but the RUNTIME cannot admit that
     * Officer for this Team. Creation fails LOUDLY BEFORE any durable write
     * (the fresh-mint preflight): a Team whose authored review routing can
     * never have a reviewer must not be silently created and then drop its
     * first ordinary ask. `details.reason` is the typed refusal
     * (`officer-quota-team-max-instances`, `officer-quota-team-max-concurrent`,
     * `officer-quota-member-max-instances`, `officer-quota-member-max-concurrent`,
     * `officer-template-missing`, `officer-template-unknown`,
     * `officer-template-is-leader`, `activation-provider-absent`).
     */
    readonly TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE: "TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE";
    /**
     * ISSUE #825 (round 136) — the Officer admission itself failed after the
     * durable Team bind (activation/compatibility/quota/provider fault). The
     * Team is NOT left silently Officer-less: the error is typed, boot's
     * fresh-first-boot rollback removes the rows it minted, and a wire
     * create keeps the documented refused-create residue (the same contract
     * as a refused `team.create` start). `details.reason` carries the
     * activation/domain code.
     */
    readonly TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED: "TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED";
    /**
     * TRIAL ROUND 141 — a `create-member` asked to mint a SECOND live instance
     * of the Blueprint's declared Officer template. The Alpha.6 routing law
     * requires EXACTLY ONE live Officer (zero or multiple is a refusal, never a
     * choice: `officer-ambiguous`), so a second Officer poisons every approval
     * route for the rest of the Team's life — and it cannot even be cleaned up
     * through the product, because a CREATED member has no ARCHIVED edge (the
     * frozen §29 FSM). The request is therefore refused BEFORE any activation:
     * the Leader must archive the incumbent Officer first, then create the
     * replacement (that is the documented replacement procedure). `details`
     * carries `reason: 'review-officer-already-live'`, the template id, the
     * incumbent instance id and the count of live instances.
     */
    readonly TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: "TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE";
};
export type TeamPluginErrorCode = (typeof TEAM_PLUGIN_ERROR_CODES)[keyof typeof TEAM_PLUGIN_ERROR_CODES];
/** The plugin-level error carrier (stable `code` + message + detail). */
export declare class TeamPluginError extends Error {
    readonly code: string;
    readonly detail?: Readonly<Record<string, unknown>>;
    constructor(code: string, message: string, detail?: Readonly<Record<string, unknown>>);
}
/** True when `value` is a {@link TeamPluginError} carrier. */
export declare function isTeamPluginError(value: unknown): value is TeamPluginError;
/**
 * The narrow structural projection of the upstream public `Workspace`
 * entity the team consumes (CORE PATCH BUDGET = 0: the team repo never
 * imports the upstream workspace package — the web profile's workspace
 * row provides the `workspaceRegistry` service, and this projection keeps
 * the TS side closed).
 */
export interface WorkspaceLike {
    /** The stable workspace record id (a generated uuid, never the path). */
    readonly id: string;
    /** The canonical directory path (the registry's `fs.realpath` form). */
    readonly path: string;
    /**
     * Prepend a session to this workspace's account. Upstream contract: an
     * already-accounted id resolves WITHOUT writing (idempotent); a new id
     * must be materialized (its stored header cwd resolves to an existing
     * directory equal to `path`), or the attach rejects.
     */
    attachSession(sessionId: string): Promise<void>;
}
/**
 * The narrow structural projection of the upstream public
 * `workspaceRegistry` service the team consumes: path resolution plus the
 * synchronous registry-order listing (the id→entity lookup the attach
 * seam owns — the projection deliberately exposes no other surface).
 */
export interface WorkspaceRegistryLike {
    /** The registered workspaces in durable registry order. */
    list(): readonly WorkspaceLike[];
    /**
     * Resolve a registered workspace by directory path (any spelling).
     * Upstream contract: `undefined` for an existing directory no
     * workspace owns; rejects when the path does not resolve.
     */
    resolveByPath(path: string): Promise<WorkspaceLike | undefined>;
}
/** The resolution of one directory path to a registered workspace. */
export interface WorkspacePathResolution {
    /** The workspace's stable record id. */
    readonly workspaceId: string;
    /** The workspace's CANONICAL directory path (verbatim from the registry). */
    readonly path: string;
}
/**
 * M2 — the narrow INTERNAL workspace attach port: the closure the host
 * entry builds over the public `workspaceRegistry` service and passes to
 * the production root (plan §M2 items 2/4/6). Other modules never see
 * the upstream registry — they resolve a registered workspace by path
 * and attach an already-materialized session, and nothing else.
 *
 * The v2 create sequence consumes this (plan §15.6): create →
 * materialize the root session → `attachSession`. Attach idempotency is
 * delegated to the upstream `Workspace.attachSession` contract (an
 * already-accounted id resolves without writing) — the port never caches
 * or dedupes itself.
 */
export interface WorkspaceAttachPort {
    /**
     * Resolve a registered workspace by directory path (any spelling) and
     * return its canonical path.
     * @param path - The directory to resolve, in any spelling.
     * @returns the resolution (workspace id + canonical path).
     * @throws {TeamPluginError} TEAM_PLUGIN_WORKSPACE_NOT_FOUND when the
     *   path does not resolve (missing directory) or no workspace is
     *   registered for it.
     */
    resolvePath(path: string): Promise<WorkspacePathResolution>;
    /**
     * Attach an ALREADY MATERIALIZED session to the registered workspace
     * (the attach is what makes the session belong to the workspace — it
     * runs only after the session's materialization, never instead of it).
     * @param workspaceId - The workspace id from one {@link resolvePath}.
     * @param sessionId - The materialized session to account.
     * @throws {TeamPluginError} TEAM_PLUGIN_WORKSPACE_NOT_FOUND when no
     *   workspace with that id is registered (deleted between resolve and
     *   attach); TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED when the upstream
     *   attach rejects (cwd mismatch, unknown session, storage fault).
     */
    attachSession(workspaceId: string, sessionId: string): Promise<void>;
}
/**
 * One named, typed, fail-closed, install-once S6 installation seam.
 *
 * Before `install(impl)` the seam is NOT installed: every use through
 * `current()` throws the seam's stable not-installed code (never a silent
 * no-op, never a partial activation). `install` accepts EXACTLY ONE
 * implementation (a second install throws
 * {@link TEAM_PLUGIN_ERROR_CODES.TEAM_PLUGIN_SEAM_ALREADY_INSTALLED}).
 * S5 implements NONE of the S6 semantics behind these slots — the slots
 * only (plan §19.1).
 */
export interface InstallSeam<T> {
    /** The seam's stable name (diagnostics). */
    readonly name: string;
    /** `true` after exactly one successful install. */
    readonly installed: boolean;
    /**
     * Install the S6 implementation (ONCE).
     * @throws {TeamPluginError} TEAM_PLUGIN_SEAM_ALREADY_INSTALLED on the
     *   second install.
     */
    install(impl: T): void;
    /**
     * The installed implementation.
     * @throws {TeamPluginError} the seam's stable not-installed code before
     *   install.
     */
    current(): T;
}
/**
 * A31 — the S6 remote-handler registration seam. The installed
 * implementation is the registration function S6 wires onto the public
 * connection seam (the Remote contract v1 dispatcher, plan §20).
 */
export type RemoteHandlerRegistration = (connection: ConnectionLike) => RemoteRegistration;
/**
 * A32 — the S6 server-side principal derivation seam. The installed
 * implementation derives the team calling authority from one parsed
 * remote request (the remote principal boundary, plan §20.3: the external
 * browser request cannot self-claim caller identity).
 */
export type ServerPrincipalDerivation = (input: {
    /** The remote method name (the dotted endpoint). */
    readonly method: string;
    /** The parsed request envelope (version + closed params). */
    readonly request: RemoteRequest;
}) => Promise<ActionCaller> | ActionCaller;
/**
 * A34 — the S6 remote query/command completion seam. The installed
 * implementation completes the remote query/command methods (ledger
 * pagination and the query completions, plan §20) and returns the
 * lossless-JSON response value.
 */
export type RemoteQueryCommandCompletion = (input: {
    /** The remote method name (the dotted endpoint). */
    readonly method: string;
    /** The parsed request envelope (version + closed params). */
    readonly request: RemoteRequest;
}) => Promise<unknown>;
/**
 * pre-alpha3 W2-A (review fix F1, guide §2.3) — the runtime
 * requirement-facts authority surface (the #40 live environment source for
 * the RequirementAuthority).
 *
 * The production host entry assembles ONE authority per row (the live
 * provider + the 3-state readiness probe + the production substrate plan +
 * the persona observer) and exposes it on the production root. The #42
 * consumer switching (W3-A) reads it from the root: the gate's BLOCK/OPEN
 * decision consumes the 3-state `observations` of `resolveFacts`, and the
 * 2-state `environmentFacts` feed keeps the compatibility engine's
 * fingerprint/ack machinery. Factory worlds (the root assembled directly,
 * no host entry) carry no authority — the surface stays absent.
 */
export interface RequirementFactsAuthority {
    /** The live requirement-facts provider (the ONE live environment source). */
    readonly provider: import('../../requirement-facts/index.js').RuntimeRequirementFactsProvider;
    /** The 3-state capability readiness probe (fresh probe per call, fail-soft). */
    readonly readiness: import('../../readiness/index.js').CapabilityReadinessProvider;
    /**
     * The live runtime substrate plan (the production resolver: the row
     * preset ids + the production persona observer — resolved fresh per call;
     * a settled plan is memoized by the host, an unresolved one re-probes).
     */
    readonly resolveSubstratePlan: () => Promise<import('../../agent-setup/preset/index.js').RuntimeSubstratePlan>;
    /**
     * The production persona observer (the DSH public `agentPresets` seam —
     * the effective-composition read, fail-closed typed `unresolved`, never
     * a `standard` guess).
     */
    readonly observePersonaKind: (presetId: string) => Promise<import('../../agent-setup/preset/index.js').PersonaKindObservation>;
}
/**
 * The complete assembled production root (plan §19.1, A01–A29 + the four
 * S6 seams A30/A31/A32/A34 + the live-agent glue bundle + the tools).
 *
 * This is the SINGLE assembly point of the shipped production plugin:
 * every node is constructed here (or by its canonical factory with the
 * root-owned ports) and exposed for T1 reachability proofs, the harness
 * observability routes, and the S6 seam installs.
 */
export interface TeamProductionRoot {
    /** The validated row config (the root's input channel). */
    readonly config: TeamPluginConfig;
    /** A02 — the open TeamDomain (durable authority, invariant 41). */
    readonly domain: TeamDomain;
    /** The storage seam the domain was opened through (diagnostics). */
    readonly storageSeam: StorageDomainSeam;
    /** A03 — the immutable blueprint catalog. */
    readonly catalog: BlueprintCatalog;
    /** The bound Team Blueprint (parsed from `config.blueprintSource`). */
    readonly blueprint: TeamBlueprint;
    /**
     * pre-alpha3 PR4 — the assembled permission plane (mutation write
     * entries + decision read plane), `undefined` when this root was assembled
     * WITHOUT the durable overlay port (test/legacy assemblers; the production
     * host entry always provides it — a store that cannot open FAILS the boot,
     * `TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE`).
     */
    readonly permissionPlane?: import('./permission-plane.js').TeamPermissionPlane;
    /**
     * ROUND 7 (R-B wiring requirement): the ROOT-ASSEMBLED throw-proof remote
     * dispatcher (the same ports/principal basis the mounted registration
     * carries) — the production-entry regressions drive the real router with
     * the real root closures through it.
     */
    readonly remoteDispatcher?: ReturnType<typeof import('./s6-remote.js').createS6RemoteDispatcher>;
    /**
     * pre-alpha3 PR-B (plan §B.2) — the production PolicyReader (the bound-
     * snapshot static authority: the blueprint envelope / the durable
     * member template policy / the external hard facts). The SAME instance
     * the activation step 8, the router inspect-config, the projection
     * views, and the governance write-time checks consume; exposed so the
     * host can hand it to the live request boundary (the agent-bindings
     * glue) through its lazy ref.
     */
    readonly policyReader: PolicyReader;
    /** A07 — the leader actor identity (contracts, invariant 14). */
    readonly leaderIdentity: MemberIdentity;
    /** A04 — the TeamIntent/preflight catalog (the remote method catalog). */
    readonly intent: {
        readonly catalog: Readonly<Record<string, RemoteMethodSpec>>;
    };
    /**
     * A14 + A15 — the compatibility prober/authority (the SINGLE
     * compatibility authority, P8-S4A) and the new-work admission gate.
     */
    readonly compatibility: {
        readonly prober: CompatibilityProberLike;
        readonly authority: CompatibilityAuthorityLike;
        readonly enforceGate: CompatibilityGateLike;
    };
    /** A05 + A06 — the Team root binding (fresh + cold entry points). */
    readonly rootBinding: {
        readonly bindFresh: (input: FreshRootBindingInput) => Promise<RootBindingResult>;
        readonly rehydrateCold: (input: ColdRootBindingInput) => Promise<RootBindingResult>;
    };
    /** A08 + A09 — the member residency (fresh + cold entry points). */
    readonly memberResidency: {
        readonly createFresh: (spec: MemberCreateSpec) => Promise<FreshMemberResult>;
        readonly rehydrateCold: (input: MemberIdentityInput) => Promise<ColdMemberResult>;
    };
    /** A10 — the TeamAgentBinder (the three overlay slots installed; the
     *  default admitting guard — the compatibility authority is the work
     *  gate, P8-S4A single authority). */
    readonly binder: TeamAgentBinder;
    /** A11 + A12 + A13 — the three overlay slots (persona/model/capability). */
    readonly slots: {
        readonly persona: OverlaySlot;
        readonly model: OverlaySlot;
        readonly capability: OverlaySlot;
    };
    /** A16 — the ActivationProvider (the ONLY creation path, invariant 26). */
    readonly provider: ActivationProvider;
    /** A17 + A18 + A19 — the TeamRuntime action facade (work
     *  delivery/settlement through the P8-S3 work chain). */
    readonly runtime: TeamRuntime;
    /** A20 + A21 — the lifecycle service + the durable CAS commit port. */
    readonly lifecycle: {
        readonly service: LifecycleService;
        readonly commit: LifecycleCommitPort;
    };
    /** A22 + A23 — the governance mutation authority (pre-alpha3 PR-A,
     *  ADR-03: the SINGLE production write authority for the durable
     *  governance `overrides` + the PolicyState transitions) + the
     *  durable-backed transition read cache + the durable consumption
     *  resolvers (the live-Agent boundary bridge). The old forked
     *  surfaces (the production `MutationService` instance + the remote-
     *  side `admitGovernanceOverride` glue) are demoted — see the
     *  governance module doc. */
    readonly mutation: {
        /** The durable-backed transition read cache (boot preload + the
         *  live commits; the projection read-port, the remote policyState
         *  surface, and the C1 three-way-agreement verification read the
         *  transitions lane through this single authoritative cache). */
        readonly store: MutationStore;
        /** The production governance mutation authority (override.set /
         *  override.reset / policyState.set flow through it only). */
        readonly governance: GovernanceMutationService;
        readonly resolveDurableModelSelection: typeof resolveDurableModelSelection;
        readonly resolveDurableMcpFacet: typeof resolveDurableMcpFacet;
    };
    /** A24 — the messaging coordinator. */
    readonly messaging: MessagingCoordinator;
    /** A25 — the durable control-plane service. */
    readonly control: ControlService;
    /**
     * Alpha.6 (opt-in only) — the Host's REAL turn boundary for a review
     * recipient's latch. `start` is called from `agent/inbox/claimed` when the
     * claimed message carries the review-wake marker; `end` is called from the
     * `agent/status` idle transition and answers the post-turn rescan with the
     * SAME trusted facts read. Absent when `alpha6ReviewRouting` is off.
     */
    readonly alpha6TurnLatchStart?: (targetSessionId: string) => void;
    readonly alpha6TurnLatchEnd?: (targetSessionId: string) => Promise<void>;
    /**
     * Alpha.6 — boot-time adoption of a persisted queued latch. It adopts ONLY
     * when the native Inbox still holds the wake message; otherwise the stale
     * row is discarded and a later plan may deliver again.
     */
    readonly alpha6RecoverWakeLatches?: () => Promise<void>;
    /**
     * Alpha.6 — a trusted user Stop for the reviewer's latch (durable marker +
     * in-memory Sticky Stop). Ordinal tool aborts and timeouts never call it.
     */
    readonly alpha6WakeUserStop?: (targetSessionId: string) => Promise<boolean>;
    /** Alpha.6 — an explicit new user interaction clears the Stop. */
    readonly alpha6WakeUserResume?: (targetSessionId: string) => Promise<boolean>;
    /** A26 — the activity ledger (guarded progress writes + durable reads). */
    readonly activity: ActivityLedger;
    /** A27 — the fork reconciliation (sidecar recognition + child team). */
    readonly fork: {
        readonly reconcile: (input: ForkReconciliationInput) => Promise<ForkReconciliationResult>;
        /** BQ-18 (P8-S7-R4 W3) — the read-only fork reconciliation state. */
        readonly describe: (input: ForkDescribeInput) => ForkDescribeState;
    };
    /** A28 — the handoff service. */
    readonly handoff: HandoffService;
    /** BQ-17 (P8-S7-R4 W2) — the handoff state/provenance read surface. */
    readonly handoffRead: {
        readonly describe: (input: HandoffDescribeInput) => HandoffDescribeState;
    };
    /** A29 — the legacy read-only session reader. */
    readonly legacy: {
        readonly inspect: (port: LegacyHomePort, request: unknown) => LegacyTeamInspection;
    };
    /**
     * M2 — the narrow workspace attach port (the host entry's closure over
     * the hard-injected public `workspaceRegistry` service; plan §15.5).
     * Present in every host-entry world (the entry fails closed at
     * bootstrap when the service is absent or malformed); absent when the
     * root is assembled directly without the host entry (factory worlds).
     */
    readonly workspaceAttach?: WorkspaceAttachPort;
    /** A30 — the projection service (durable source + the S6 live-residency
     *  overlay seam as the overlay port: fail-closed until S6 installs). */
    readonly projection: ProjectionService;
    /** The four S6 installation seams (A30 overlay / A31 handlers /
     *  A32 principal / A34 completion). */
    readonly seams: {
        readonly projectionLiveOverlay: InstallSeam<LiveResidencyOverlayPort>;
        readonly remoteHandlerRegistration: InstallSeam<RemoteHandlerRegistration>;
        readonly serverPrincipalDerivation: InstallSeam<ServerPrincipalDerivation>;
        readonly remoteQueryCommandCompletion: InstallSeam<RemoteQueryCommandCompletion>;
    };
    /** The live-agent glue bundle (the DSH public agent-service binding —
     *  plain-JS module loaded by URL; the ONLY DSH-facing side of the root). */
    readonly live: TeamAgentBindings;
    /** The ten Team tools (registered on the agent setup by the glue). */
    readonly tools: TeamToolSet;
    /**
     * The boot sequence (idempotent; a second call is a no-op). Create
     * phase: the deterministic seed puts (the frozen scenario contract) +
     * the live-agent boot. Resume phase: the live-agent boot + the cold
     * rehydration of the root and every durable member (write-free).
     * Called by the production entry after the tool stack is filled into
     * the glue (the setup callback registers the tools inside
     * create/resume).
     */
    boot(): Promise<void>;
    /**
     * ISSUE #823 (round 132) — the durable boot-failure marker, when the last
     * boot of this root failed against an EXISTING durable identity. Additive
     * read (the marker lives in the compatibility record's frozen outcomes
     * shape); `undefined` when the last boot succeeded or a failed create was
     * rolled back.
     */
    readBootFailure?(): Promise<{
        readonly code: string;
        readonly detail: string;
    } | undefined>;
    /** Close the root (the glue bundle + the TeamDomain). Idempotent. */
    close(): Promise<void>;
    /**
     * pre-alpha3 W2-A (review fix F1, guide §2.3) — the runtime
     * requirement-facts authority (the #40 live environment source: the live
     * provider + the 3-state readiness probe + the production substrate plan
     * + the persona observer). PRESENT in the production host entry world;
     * ABSENT when the root is assembled directly (factory worlds — the
     * additive-optional pattern, cf. `workspaceAttach`).
     */
    readonly requirementFacts?: RequirementFactsAuthority;
    /**
     * pre-alpha3 W3-B (review fix F7, guide §6) — the PRODUCTION
     * requirement-fact writers: the durable human decisions of the creation
     * preflight (the DegradationConsent grant + the template
     * disable/enable), commit-before-ack over the frozen `compatibility`
     * ledger category. ROOT-LEVEL services only — the frozen remote
     * contract v1–v6 gains NO method (the UI flow consumes the typed
     * preflight result and re-drives the creation). Present only in the
     * production host entry world (the `requirementFacts` authority —
     * factory worlds carry none, the surface stays absent).
     */
    readonly requirementAuthority?: {
        /** Durably grant ONE degradation consent: validated against a FRESH
         *   evaluation (required-target / satisfied-target / undeclared-
         *   target = typed refusal, zero writes), then the
         *   `optional-requirement-accepted` fact is written BEFORE the ack.
         *   The blueprint identity names the bound snapshot the consent is
         *   given against (an explicit revision — no "latest"). */
        readonly grantDegradationConsent: (input: {
            readonly rootSessionId: string;
            readonly blueprintId: string;
            readonly revision: string;
            readonly requirementId: string;
            readonly generation: number;
            readonly consentedBy: string;
            /** Finding J (2026-10-01, ADR-12) — the scope the consent is granted
             *   FOR (`team` / `template:<id>`). ABSENT → derived (the requirement
             *   must be unmet in exactly ONE scope; unmet in several = the typed
             *   `DUPLICATE_REQUIREMENT_SCOPE` refusal — the grant must name it). */
            readonly scopeKey?: string;
        }) => Promise<import('../../requirements/index.js').OptionalRequirementAccepted>;
        /** Durably set ONE template's availability (the `fixOrDisable`
         *   resolution): validated against the bound blueprint's template
         *   set (unknown template = typed refusal, zero writes), then the
         *   `template-availability-set` fact is written BEFORE the ack. A
         *   repeated set appends a new row (latest-wins read; re-runs
         *   converge). */
        readonly setTemplateAvailability: (input: {
            readonly rootSessionId: string;
            readonly blueprintId: string;
            readonly revision: string;
            readonly templateId: string;
            readonly available: boolean;
        }) => Promise<import('../../requirements/index.js').TemplateAvailabilitySet>;
    };
}
/** The compatibility prober instance (the P3-T5 engine driver, P8-S4A). */
export type CompatibilityProberLike = ReturnType<typeof import('../../compatibility/index.js').createCompatibilityProber>;
/** The compatibility authority instance (the SINGLE authority, P8-S4A). */
export type CompatibilityAuthorityLike = ReturnType<typeof import('../../compatibility/index.js').createCompatibilityAuthority>;
/** The new-work compatibility gate (invariant 50, A15). */
export type CompatibilityGateLike = typeof import('../../admission/index.js').enforceCompatibilityGate;
/** The durable model-cell consumption result (A23, re-exported convenience). */
export type DurableModelSelectionLike = DurableModelSelection;
/** The durable model-cell consumption args (A23, re-exported convenience). */
export type DurableModelSelectionArgsLike = DurableModelSelectionArgs;
/** The durable MCP-facet consumption result (A23, re-exported convenience). */
export type DurableMcpFacetLike = DurableMcpFacet;
/** The durable MCP-facet consumption args (A23, re-exported convenience). */
export type DurableMcpFacetArgsLike = DurableMcpFacetArgs;
/**
 * The live-agent glue bundle (the plain-JS `agent-bindings.mjs` export).
 *
 * This is the ONLY side of the production root that touches the DSH agent
 * service (create/resume/followup/cancel/dispose + the durability barrier).
 * It is loaded by file URL (the tsc build cannot emit .mjs) and typed here
 * structurally so the TS side stays closed. The port members mirror the
 * runtime port interfaces exactly (the glue structurally satisfies them,
 * so the root passes them to the node factories without casts).
 */
export interface TeamAgentBindings {
    /** The child-session factory (A16 step 13, the one external effect). */
    readonly childFactory: import('../../activation/index.js').ChildSessionFactoryPort;
    /** The child-Session durability barrier (invariant 46). */
    readonly sessionDurability: import('../../member-residency/index.js').SessionDurabilityPort;
    /** The public Agent setup surface (the binder's only agent contact). */
    readonly surface: import('../../agent-setup/binder/index.js').TeamAgentSetupSurface;
    /** The session input port (A24's ONLY channel to target sessions). */
    readonly sessionInput: import('../../messaging/index.js').SessionInputPort;
    /** The work-delivery port (A18, the P8-S3 R1/R6 sole delivery path). */
    readonly workDelivery: import('../../admission/index.js').WorkDeliveryPort;
    /**
     * issue #871 (facet 1): the READ-ONLY live peek behind the `team_collect`
     * liveness fields — the latest child-session activity time / kind and the
     * latest standing LLM failure. Optional: a glue without a live map (or a
     * world whose agents double has no `ownEvents`) simply reports no liveness,
     * and the durable read stands alone. It NEVER creates or resumes an Agent.
     */
    readonly workLiveness?: import('../../admission/index.js').WorkLivenessPort;
    /**
     * issue #871 (facet 3): the structured receipts of the relay inputs a
     * residency DROP discarded (empty for a session that dropped nothing). The
     * drop itself delivers the notice to the team root; this accessor is the
     * synchronous observability read the tests and the root can consult.
     */
    readonly discardedRelayInputs?: (sessionId: string) => readonly unknown[];
    /** The lifecycle interrupt live effect (§20.3 step 2). */
    readonly interrupt: (target: import('../../lifecycle/index.js').LifecycleTarget) => Promise<void>;
    /** The descendant drain live effect (§20.3 step 3). */
    readonly drainDescendants: (childSessionId: string) => Promise<import('../../lifecycle/index.js').DescendantDrainReport>;
    /** The ephemeral residency surface (lifecycle release + evict). */
    readonly residency: import('../../member-residency/index.js').ResidencyPort;
    /**
     * The per-member ADMISSION CLOSE live effect (DevPlan §20.3 step 1; row 6,
     * 2026-11-05): mark the member's child session as closed for NEW WORK for
     * the in-process duration of an Archive/Dispose procedure. The glue's
     * `ensureLiveAgent` / `executeTool` refuse while it is closed — that is what
     * closes the drop→commit window (the durable row still reads SETTLED there,
     * so the durable gate cannot refuse). `reopenAdmission` is its counterpart
     * and runs on every procedure exit. Both are SYNCHRONOUS and idempotent;
     * `false` = no durable member row to key on (nothing closed).
     */
    readonly closeAdmission: (target: import('../../lifecycle/index.js').LifecycleTarget) => boolean;
    /** Reopen new-work admission for one member (see {@link closeAdmission}). */
    readonly reopenAdmission: (target: import('../../lifecycle/index.js').LifecycleTarget) => boolean;
    /** Resolve the calling authority + its OWNING team root from the
     *  calling session id (tools; P0 caller-root binding — the tool layer
     *  enforces owning-root == requested root before any downstream
     *  effect). */
    readonly resolveCaller: (sessionId: string) => Promise<{
        readonly caller: ActionCaller;
        readonly rootSessionId: string;
    }>;
    /** T12-M2: the REAL scoped-prompt persona surface — the agent-scoped
     *  'deployment:persona' system-prompt section installs and restores. */
    readonly personaSurface: LivePersonaSurface;
    /** Create/resume the root agent (+ the seeded member agents) ONCE, after
     *  the tool stack exists (the setup callback registers the tools inside
     *  create/resume). A second call is a no-op. */
    boot(): Promise<void>;
    /** The live session ids (health observability). */
    readonly listLiveSessions: () => readonly string[];
    /** Whether one session has a live residency (health/drop observability). */
    readonly hasLive: (sessionId: string) => boolean;
    /** Whether one session has a resume in flight (the resuming marker,
     *  P8-S7 R2-5: written at the production resume points, cleared when
     *  the resume settles; ephemeral by design). */
    readonly isResuming: (sessionId: string) => boolean;
    /**
     * alpha.3 PR5 (final splice): the SYNCHRONOUS permission-notice RECEIPT
     * POINT — the closing fact + the CURRENT owned live-handle read for one
     * EXACT (team, member) pair. READ-ONLY: it cannot create / resume /
     * materialize / adopt an Agent (the root's awareness emitter binds it
     * into `createPermissionDeliveryBinding`; a cold or absent member reads
     * `undefined` and stays cold — awareness never wakes). OPTIONAL: a glue
     * that predates this seam leaves it undefined, and the root assembles
     * with NO notification emission (fail-closed: zero delivery).
     */
    readonly permissionNoticeReceipt?: import('../../permission-notification/index.js').PermissionNoticeReceiptSource;
    /** Create-or-resume the live agent of one session (the route helper). */
    readonly ensureLiveAgent: (sessionId: string) => Promise<unknown>;
    /**
     * T12-B6 — create-or-ensure the live Root Agent of a team whose
     * durable identity already exists (the handoff target's create path;
     * the boot-time create/resume stays owned by `boot()`). The contract
     * is IDEMPOTENT per rootSessionId: the at-least-once re-drive must
     * not mint a second agent for the same root. OPTIONAL — a glue that
     * cannot start a target agent on demand leaves it undefined, and a
     * with-context handoff then fails closed (the root's preflight,
     * `TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE`).
     */
    readonly createRootAgent?: (rootSessionId: string) => Promise<void>;
    /**
     * T12-B6 — accept the frozen handoff context into the target Root
     * Agent through the REAL Agent input/context seam. AT-LEAST-ONCE: a
     * re-drive may deliver again, and the implementation MUST dedupe by
     * `contextToken` (the explicit request identity carried in every
     * delivery) — a duplicate delivery of one contextToken must not leave
     * two context entries in the target. The `text` payload is
     * deterministic (the token leads, followed by the canonical
     * lossless-JSON context), so a re-drive delivers identical bytes.
     * OPTIONAL — same contract as `createRootAgent`.
     */
    readonly deliverRootContext?: (input: {
        readonly rootSessionId: string;
        readonly contextToken: string;
        readonly text: string;
    }) => Promise<void>;
    /**
     * TCM-M3 — accept ONE creation-time Root initial work into the Root
     * Agent through the REAL Agent input seam (the same private input path
     * as `deliverRootContext`): the model-visible text is token-leading —
     * `[team-root-work requestToken=<token>]` — so the model can dedupe the
     * at-least-once redelivery, followed by the exact prompt and (when
     * present and non-empty) the `[attached-context]` block. AT-LEAST-ONCE:
     * replay/retry is owned by the Root initial-work strategy's durable
     * side (the `team-work-admitted` / `team-root-work-delivered` facts);
     * the glue submits and propagates rejections only (a rejection maps to
     * WORK_DELIVERY_FAILED with the durable admission retained). OPTIONAL —
     * same contract as `createRootAgent` / `deliverRootContext`: a glue
     * without this port fails closed on the Root initial work path.
     */
    readonly deliverRootWork?: (input: {
        readonly rootSessionId: string;
        readonly requestToken: string;
        readonly prompt: string;
        readonly attachedContext?: string;
    }) => Promise<void>;
    /**
     * R139 / ISSUE #824 — the ACCEPTANCE-BOUNDARY sibling of
     * `deliverRootWork`: submit the SAME token-leading model-visible work
     * input through the SAME request-boundary reconciliation and the SAME
     * final-input verdict, then `idle ? followup : steer` and return at the
     * inbox ACCEPTANCE (NO `whenIdle`, NO `ensureMaterialized` — the round-83
     * delivery law). The returned `settle` continuation is the post-
     * acceptance tail (await the turn + materialize the durable log); the
     * strategy runs it DETACHED, drains it at close, and records a durable
     * delivery-fault fact when it never completes. OPTIONAL — a glue without
     * this port keeps the awaiting `deliverRootWork` path (factory worlds).
     */
    readonly deliverRootWorkAccepted?: (input: {
        readonly rootSessionId: string;
        readonly requestToken: string;
        readonly prompt: string;
        readonly attachedContext?: string;
    }) => Promise<{
        readonly settle: (signal?: AbortSignal) => Promise<void>;
    }>;
    /**
     * C1 (leader-approval reachability) — deliver ONE control-plane
     * liveness notification to the Root (Leader) Agent: a REAL model-visible
     * input turn on the same root-input path the delegate work uses.
     * NON-AUTHORITY: the glue writes no TeamDomain state and the
     * notification cannot approve/deny/alter the durable request (the row +
     * `team_resolve_control` stay the authority). At-least-once: the text
     * is token-leading and deterministic per request, so a redelivery is
     * recognizable. OPTIONAL — the same contract as `deliverRootWork`: a
     * glue without this port simply does not notify (discovery stays
     * functional through the pending-list tool + the GUI).
     */
    readonly deliverRootControlNotification?: (input: {
        /** A hold or its resolution informs the Leader without asking for a decision. */
        readonly reviewStatusOnly?: boolean;
        readonly rootSessionId: string;
        readonly requestId: string;
        readonly text: string;
    }) => Promise<void>;
    /**
     * Work-completion wake-up — deliver ONE best-effort async work-completion
     * notification to the Root (Leader) Agent as a NEW model-visible input
     * turn (the DSH Agent semantics: `status === 'idle'` → followup,
     * otherwise steer at the next step boundary). Success boundary = the
     * followup/steer ACCEPTANCE only (no whenIdle, no materialize as a
     * success condition). NON-AUTHORITY: the glue writes no TeamDomain state
     * and carries no result — the durable settlement fact + `team_collect`
     * stay the authority. At-MOST-once best-effort wake ATTEMPT (the
     * notifier performs no redelivery — not a delivery guarantee): the text
     * is token-leading and deterministic per work unit (future-dedup
     * friendly); a delivery failure is a liveness failure only (the router's
     * completion observer swallows it). Wake provenance: the leading
     * `[team-work-settled requestToken=<token>]` envelope is the
     * model-visible activation source (the frozen Alpha contract alongside
     * `[team-control requestId=<id>]` for approvals and `[team-relay...]`
     * for member relay); a later Team runtime event may activate the Leader
     * after a user Stop — the leading envelope identifies the activation
     * source. The glue also refuses once the live bindings' close has
     * started (no resume/wake behind the close). OPTIONAL — same contract as
     * `deliverRootControlNotification`: a glue without this port simply does
     * not wake (the `team_collect` read-back stays the recovery path).
     */
    readonly deliverRootWorkCompletionNotification?: (input: {
        readonly rootSessionId: string;
        readonly text: string;
    }) => Promise<void>;
    /**
     * Alpha.6 review-wake delivery: DELIVER the routed review wake into the
     * TARGET session (the Officer's child session).
     *
     * ROUND 84: this is no longer a bespoke message write. The production glue
     * routes it through the SAME governed delivery mechanism round 83 built for
     * `member.send` — a durable delivery intent fact, the P6-T3
     * `SessionInputPort` (requirement verdict + machine attribution + inbox
     * acceptance), and a confirmation fact — so the wake is durable, correlated
     * and reconcilable. NON-AUTHORITY: the durable control row remains the
     * authority and the wake executes no tool; the Officer's own turn then calls
     * its own tools, admitted by the centre under the OFFICER's binding.
     * OPTIONAL at the type level, but an explicitly Alpha.6 root REFUSES to boot
     * without it — never a silent Leader fallback.
     */
    readonly deliverReviewWake?: (input: {
        readonly rootSessionId: string;
        readonly targetSessionId: string;
        readonly wakeId: string;
        readonly text: string;
        /**
         * The routed reviewer instance and the durable request the wake is about.
         * The production notifier always passes them (so the delivery fact names
         * exactly who was routed for which leg); a caller that omits them is still
         * valid — the glue resolves the instance from the durable Member row bound
         * to `targetSessionId` and never invents a recipient.
         */
        readonly recipientInstanceId?: string;
        readonly requestId?: string;
        readonly requesterInstanceId?: string;
    }) => Promise<void>;
    /**
     * A56-SEMANTICS — the input-provenance arbiter. `true` when the claimed
     * message was delivered by the Team as MACHINE origin. Alpha.6's Sticky Stop
     * may only be cleared by an explicit HUMAN interaction, and `source.kind`
     * alone cannot decide that: a work delivery must carry the human
     * `kind: 'user'` attribution to keep upstream `create_goal` authority
     * (authority.ts `hasDirectHumanInput`), yet it is still a machine input. The
     * production glue answers from its delivery ledger plus the frozen
     * `[team-...]` provenance envelopes. OPTIONAL: a host without the live glue
     * has no Team deliveries, so the source-kind law is then the whole law.
     */
    readonly isTeamMachineInput?: (sessionId: string, message: {
        readonly id?: unknown;
        readonly source?: {
            readonly kind?: unknown;
        };
        readonly content?: readonly {
            readonly type?: string;
            readonly text?: unknown;
        }[];
    }) => boolean;
    /**
     * Alpha.6 — the native-Inbox probe for one recipient session (live pending
     * messages only). Recovery uses it to adopt a queued intent ONLY when the
     * wake message still exists.
     */
    readonly reviewWakeInbox?: (targetSessionId: string) => {
        readonly has: (wakeId: string) => boolean | Promise<boolean>;
        readonly remove?: (wakeId: string) => void | boolean | Promise<void | boolean>;
    };
    /** The P8-S4B request boundary (re-apply the durable truth). */
    readonly prepareAgentForRequest: (sessionId: string) => Promise<void>;
    /** Execute one tool on the live agent's ctx (the /__p6t6/tool route). */
    readonly executeTool: (sessionId: string, args: {
        readonly name: string;
        readonly args: Record<string, unknown>;
        readonly callId?: string;
        readonly signal?: unknown;
    }) => Promise<unknown>;
    /** The consumption state of one session (the /__p6t6/state route; sync). */
    readonly getConsumptionState: (sessionId: string) => unknown;
    /** One session's consumption view (the /__p6t6/state route; pure, sync). */
    readonly resolveConsumptionViews: (sessionId: string) => unknown;
    /** The accumulated observation notes (diagnostics; route-visible). */
    readonly observations: readonly string[];
    /**
     * OWNER RULING 20261124-0151 §Realmless (round 98) — the per-member governance REPORT.
     *
     * `mode: 'governed'` means the row configured the centre and this member mounted the confined
     * provider; `uteProtected` then says whether the admission point actually stands behind its calls.
     * `mode: 'ungoverned'` means the row never asked: DSH's own permission model applies, and
     * `uteProtected` is `false` — an ungoverned member must never be reported as UTE-protected.
     * `undefined` means this session is not a bound UTE member (for example the root session), never
     * that governance was inferred.
     *
     * OPTIONAL so a glue that predates this round (the stub glue, a factory world) still satisfies the
     * type; a caller must treat absence as "not reported", never as "governed".
     */
    readonly admissionModeOf?: (sessionId: string) => {
        readonly mode: 'governed' | 'ungoverned';
        readonly uteProtected: boolean;
    } | undefined;
    /** Drop one live residency (the residency/drop route). */
    readonly dropResidency: (sessionId: string) => Promise<{
        readonly dropped: boolean;
        readonly disposeError?: string;
        /**
         * issue #871 (additive): the relay inputs that were still QUEUED in this
         * residency's inbox when it was dropped, each with `outcome: 'canceled'`
         * and the queue's `removedCount` — the structured receipt the sender used
         * to never get. Absent when nothing was queued behind an open turn.
         */
        readonly discardedInputs?: readonly {
            readonly requestToken: string;
            readonly recipientInstanceId: string;
            readonly deliveryMode: string;
            readonly senderRef?: string;
            readonly senderSessionId?: string;
            readonly inboxTarget: string;
            readonly start: number;
            readonly removedCount: number;
            readonly outcome: 'canceled';
            readonly queuedAt?: string;
        }[];
        /** issue #871 (additive): `discardedInputs.length` (convenience). */
        readonly discardedCount?: number;
    }>;
    /** The governance authority of the calling session (operator/member). */
    readonly governanceAuthority: (asSessionId: string) => {
        readonly kind: 'operator';
    } | {
        readonly kind: 'member';
        readonly instanceId: string;
    } | undefined;
    /**
     * C1 (restart-recovery, guide §10.1) — arm the one-shot ordinary
     * activation permit for one team root: process-local, single-use,
     * TTL-bounded, consumed at the awaited `agent/created` (NEVER at this
     * call). The production root's S6 `prepareOrdinaryOpen` handler arms
     * it, then lets the stock SessionController open the session in
     * ordinary mode (the button does NOT run the Team ensure). OPTIONAL —
     * a world without the activation fence leaves it undefined, and the
     * S6 handler fails closed with the typed port-unavailable code.
     */
    readonly allowOrdinaryActivationOnce?: (rootSessionId: string) => void;
    /**
     * F15 (MCP live-loss zero-core, plan §5/§6/§7) — the public
     * OPERATIONAL WITNESS: classify one MCP server's capability on ONE
     * live session through its PUBLIC tool surface (the boundary
     * pull-probe authority — `tools/change` is never a classifier; no
     * transport liveness is faked). A confirmed loss (fiber present +
     * previously tool-bearing + the server-qualified surface now absent
     * + the server still policy-targeted) retires that session's
     * exhausted fiber EXACTLY ONCE (the retirement is idempotent — no
     * double dispose / double telemetry / attempt advance) and reports
     * `unreachable` + `confirmedLoss` with the plugin-owned reason code
     * `MCP_PUBLIC_TOOL_SURFACE_WITHDRAWN`. Plugin-initiated removals
     * (policy deny / residency drop / row teardown) and zero-tool
     * servers degrade to `unknown` (no telemetry, no retirement — never
     * a fabricated `unreachable`). Absent session → `unknown`.
     * OPTIONAL — a pre-F15 glue leaves it undefined and the production
     * readiness probe port keeps the legacy fiber-presence
     * classification.
     */
    readonly observeMcpOperationalWitness?: (sessionId: string, serverName: string) => Promise<{
        readonly verdict: 'unknown' | 'reachable' | 'unreachable';
        readonly reason?: string;
        readonly confirmedLoss?: boolean;
    }>;
    /** Close the glue (dispose every live agent handle; idempotent). */
    close(): Promise<void>;
}
/**
 * T12-M3: the structural seam for the DSH subagents service
 * (SubagentRuntime) that the live glue consumes as the OPTIONAL dep
 * `deps.subagents`. Only the two methods the recursive drain
 * (agent-bindings.mjs `drainDescendants`) invokes are required. The upstream
 * PUBLIC service renamed the drain method between the two supported host
 * generations (0.2.2-rc.5 `drainDescendants`; 0.2.0-rc.2
 * `drainContinuableDescendants`), with the same signature and the same
 * aggregate-after-settle contract, so the seam accepts EITHER name:
 *
 *   - `drainDescendants` / `drainContinuableDescendants` — closes admission
 *     below the exact live parent agents, stops their visible descendant
 *     Activations, and awaits them; it REJECTS with an aggregate AFTER ALL
 *     BRANCHES SETTLE when any failed (a drain failure, reported as
 *     `quiescent: false`);
 *   - `listDescendants` — the complete descendant tree below one session id
 *     (the honest drained count).
 *
 * Absent or structurally unusable, the drain fails closed with the typed
 * `recursive-drain-unavailable` error (the archive/dispose procedure
 * refuses). The production host (host.ts) does not pass it yet: the
 * integrator must add `subagents: ctx.get('subagents')` to the glue deps
 * (additive; the glue reads `deps.subagents` defensively).
 */
export interface SubagentsDrainPort {
    /**
     * 0.2.2-rc.5 public name: drain every instance below the exact live parent
     * agents.
     */
    drainDescendants?(parents: readonly unknown[]): Promise<void>;
    /**
     * 0.2.0-rc.2 public name for the same operation (the seam accepts either).
     */
    drainContinuableDescendants?(parents: readonly unknown[]): Promise<void>;
    /** Enumerate the complete descendant tree below one session id. */
    listDescendants(rootSessionId: string): Promise<readonly unknown[]>;
}
/**
 * T12-M2: the REAL scoped-prompt persona surface the live glue exposes
 * (the last layer the reused persona resolver installs onto — the real DSH
 * Agent prompt surface):
 *
 *   - `installScopedPersona` — registers one composed identity (the
 *     resolver's ScopedPersonaIdentity: `personaText` + provenance) as an
 *     AGENT-SCOPED 'deployment:persona' system-prompt section on the
 *     session's live agent ctx; an install that runs before the session's
 *     agent setup captured its ctx is queued and flushed by the setup — the
 *     install still precedes any work on the session; repeated installs for
 *     the same session converge to exactly one scoped section (re-install
 *     disposes the previous scoped entry first);
 *   - `restoreScopedPersona` — disposes EXACTLY that agent-scoped entry for
 *     the session: the global prompt layer (the harness:identity + the
 *     global deployment:persona sections the DSH service registered) is
 *     never touched; idempotent (a second restore is a no-op).
 *
 * The resolver itself stays READ-ONLY (agent-setup/persona): it evaluates
 * the preset substrate (a complete preset is a structural FATAL
 * TeamPersonaOverlayError BEFORE any install) and composes the scoped
 * identity from the blueprint persona fields; this surface is where the
 * composed identity becomes a real DSH Agent prompt effect.
 */
export interface LivePersonaSurface {
    /** Register one composed identity as the agent-scoped persona section. */
    installScopedPersona(sessionId: string, identity: unknown): void;
    /** Dispose exactly the agent-scoped persona section for the session. */
    restoreScopedPersona(sessionId: string): void;
}
//# sourceMappingURL=types.d.ts.map