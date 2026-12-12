/**
 * Alpha.5 P1-05 — install the per-Member Service realm.
 *
 * ONE root Context (the Host), N isolated `fs` scopes (one per Member). The
 * isolated scope is `root.isolate('fs', label)`: below it, reads and writes of
 * `ctx.fs` resolve against that Member's confined Provider, while the root's
 * provider and every other Member keep their own. The same tool name registered
 * in two Member scopes therefore resolves its OWN provider at call time — the
 * property that makes per-Member I/O governance real instead of cosmetic.
 *
 * INSTALL IS ALL-OR-NOTHING. Every Member's policy is validated and the live
 * Provider's managed surface is inspected BEFORE the first scope is created; a
 * refusal (uncompiled policy, duplicate identity, missing/incompatible
 * Provider, a mount that throws) disposes anything already mounted and rejects
 * with a typed {@link TeamServiceInstallError}. A partially installed realm
 * would run some tools against the host Provider, which is exactly the failure
 * mode this gate exists to prevent, so the Team refuses as a whole.
 *
 * NOT IN THIS MODULE: policy compilation (P1-02), invocation binding (P1-04),
 * web/subprocess providers (P1-06/P2), and any approval logic.
 *
 * @module @dsh-agent-team/runtime/team-services/install
 */
import type { Context } from '@deepseek-ai/cordis';
import type { CompileResult, EffectiveIoPolicy, MemberPolicy, TrustedMemberIdentity } from '../../member-io-policy/src/types.js';
import { type ApprovedAskProviderAuthority, type FsProviderConstructor, type FsProviderSurface } from './fs.js';
import { createConfinedSubprocessClass, type ConfinedProcessProvider, type SubprocessProviderConstructor } from './subprocess.js';
import { type ConfinedWebProvider, type WebProviderConstructor } from './web.js';
import { type ShellTaskApprove } from './shell-task.js';
import type { ShellTaskHub } from './shell-task-hub.js';
import type { AskApprovalAuthority } from '../../member-io-policy/src/approval-takeover.js';
import { type GuardConsultObserver } from './guard-observability.js';
import { type MemberIoInstallation, type RealmServiceFaces } from './types.js';
/** One Member to install: identity + its compiled policy (or the refusal). */
export interface MemberServiceSpec {
    readonly identity: TrustedMemberIdentity;
    readonly policy: CompileResult<MemberPolicy>;
    /** Provider config (e.g. the session workspace cwd). Never policy. */
    readonly config?: Record<string, unknown>;
}
export interface InstallMemberIoProvidersInput {
    readonly root: Context;
    readonly members: readonly MemberServiceSpec[];
    /**
     * Explicit base Provider class. Omitted = sample the LIVE provider mounted at
     * the root (`Object.getPrototypeOf(root.get('fs')).constructor`), which is
     * how a real Host installs `fs-local` / `fs-sandbox` semantics.
     */
    readonly providerClass?: FsProviderConstructor;
    /**
     * P2 seam (additive, default-preserving): observe every consultation of the
     * Member-ceiling guard this install builds. Omitted = the exact original
     * guard object and confined class are used, with no wrapper and no extra
     * call of any kind. Supplied = each consultation is reported exactly once,
     * BEFORE the Provider delegates, and a report failure REFUSES the call
     * (`GUARD_OBSERVATION_FAILED`) instead of letting an unrecorded decision
     * become an effect. Never a second policy evaluation — see
     * `guard-observability.ts`.
     */
    readonly onGuardConsult?: GuardConsultObserver;
    /**
     * R3 PRODUCTION WIRING (owner ruling 20261124-0151 §2, round 95). The
     * invocation binder's read-only epoch surface. Supplied by the production
     * mount that shares the SAME binder the centre spends grants through, so a
     * receipt minted at grant consumption can be proven live at the Provider's
     * `ask` branch. Omitted = the pre-R3 fail-closed state: every `ask` refuses
     * `IO_ASK_REQUIRES_APPROVAL`/`IO_ASK_RECEIPT_REFUSED`, never an ambient
     * allow. This is NOT an allow source: the receipt still has to cover THIS
     * execution, Member, tool, bounds, canonical path and bytes, and `deny` still
     * wins before any receipt is consulted.
     */
    readonly approvedAskAuthority?: ApprovedAskProviderAuthority;
    /**
     * BL-16 (additive, default-preserving): mount a CONFINED `subprocess`
     * Provider on the SAME isolated Member scope, so a routed native module that
     * injects `subprocess` (the pinned `grep`/`glob` module does) executes on the
     * Member's lane instead of the inherited host service. Omitted = nothing is
     * mounted and the inherited service is untouched (the historical behavior).
     */
    readonly subprocess?: ConfinedSubprocessRealmSpec;
    /**
     * BL-18 (2026-11-05): mount a CONFINED `web` face on the SAME isolated Member
     * scope, so a routed native module that injects `web` (the pinned `tool-web`
     * row `web_fetch`/`web_search`) executes on the Member's compiled network
     * lane instead of the inherited host `ctx.web`. Omitted = nothing is mounted
     * and a `web`-consuming module is refused at composition time (default-
     * preserving: today's product tree declares none).
     */
    readonly web?: ConfinedWebRealmSpec;
    /**
     * PD-13 (2026-11-11): mount a CONFINED `terminals` face on the SAME isolated
     * Member scope, so a routed native shell module that injects `terminals`
     * (the pinned persistent-`bash` row does) is served by a face that admits
     * each command's file reads against the compiled lane — instead of the
     * inherited, legacy-generation host PTY service, which has no read axis at
     * all. Omitted = nothing is mounted and a `terminals`-consuming module stays
     * refused at composition time (default-preserving: no product composition
     * declares one yet).
     */
    readonly terminal?: TerminalRealmSpec;
    /**
     * ONE-SHOT PER-CALL SHELL TASKS (2026-12-11, additive and default-preserving).
     *
     * The compiled-lane `ask → allow` adapter (see
     * `member-io-policy/approval-takeover.ts`) the per-Member shell-task registry
     * consumes. Omitted = the registry is still constructed and exposed, but
     * every task run is the typed `SHELL_TASK_APPROVAL_UNWIRED`: the registry
     * never auto-approves, and this install never compiles a second lane.
     *
     * The registry's OWNER (the live runtime Agent a task PTY spawns as) does not
     * exist at install time; the composition that owns the Agent calls
     * `shellTasks.bindOwner(agent)` before the first run.
     */
    readonly shellTaskApprove?: ShellTaskApprove;
    /**
     * ONE-SHOT PER-CALL SHELL TASKS (2026-12-11, additive and default-preserving).
     *
     * The per-member ADDRESS BOOK the model-visible team tool talks to. This
     * install ATTACHES the Member's entry — the compiled lane the PTY runs on,
     * the registry above, and the approval authority — and detaches it on
     * dispose. Omitted = the task registry is still exposed on the scope for a
     * direct embedder, but no team tool can address it.
     *
     * WHY THE INSTALL ATTACHES IT: the lane is THIS install's compiled fact
     * (`input.subprocess?.effective ?? policy`). Deriving it a second time in the
     * glue would be a second policy source.
     */
    readonly shellTaskHost?: ShellTaskHub;
    /**
     * The EXISTING approval authority (the Control guard) the hub's runs consult
     * exactly once. Omitted = a run is the typed `SHELL_TASK_APPROVAL_UNWIRED`;
     * nothing here approves anything.
     */
    readonly shellTaskAuthority?: AskApprovalAuthority;
}
/**
 * The confined `terminals` face of ONE Member realm (PD-13).
 *
 * The face executes every command as a CONFINED CHILD of the realm's confined
 * `subprocess` face (a PTY cannot ride the Landlock profile), so the effective
 * lane, the shell class and the process provider are the subprocess face's own
 * — this spec only names the admitted program and the face's bounded output.
 * It can never introduce a second policy source.
 */
export interface ConfinedTerminalRealmSpec {
    /** Discriminator; the product path selects `'pty'` instead. */
    readonly mode?: 'confined';
    /** The admitted shell program (absolute; the subprocess face's shell class must cover it). */
    readonly program: string;
    /** Bounded stdout/stderr collection per command (default 256 KiB). */
    readonly maxOutputBytes?: number;
    /** Grace before the confined child is terminated (default 5 s). */
    readonly graceMs?: number;
    /** Optional MOTD the session snapshots carry. */
    readonly motd?: string;
}
/**
 * The GOVERNED PERSISTENT-PTY `terminals` face of ONE Member realm
 * (NATIVE-BASH-PRESERVATION, 2026-11-11).
 *
 * This face keeps the pinned host PTY semantics (one live shell per Member,
 * `cd`/`export` survive a call) and replaces only the EXECUTION BACKEND's
 * policy: the pinned `terminal-bash` backend resolves
 * `sandboxPolicy.resolve({session})` per spawn, and this face hands it the
 * Member's ceiling. It is the ONLY terminal face a routed native
 * `tool-bash-persistent` may ride; a Member never gets the inherited host PTY.
 *
 * `memberSessionId` is the EXACT agent session this face is bound to. Absent
 * means the composition never bound one, and every spawn is refused (fail
 * closed) — a prefix or fuzzy match is never used.
 */
export interface GovernedPtyTerminalRealmSpec {
    /** Discriminator against {@link ConfinedTerminalRealmSpec}. */
    readonly mode: 'pty';
    /** The absolute shell program the PTY runs (never a PATH name). */
    readonly program: string;
    /** The ONE agent session this face serves; absent = refuse every spawn. */
    readonly memberSessionId?: string;
    /** Registry type the PTY backend is registered under. */
    readonly backendType?: string;
    /** Optional pinned-backend config passthrough (rows/cols/timeouts). */
    readonly backendConfig?: Readonly<Record<string, unknown>>;
    /** Reads the CURRENT policy revision at a call boundary (default: install revision). */
    readonly revisionNow?: () => string;
    /** ROUND 99 — the compiled process disposition for the PTY shell (see the face). */
    readonly processAuthority?: {
        readonly authorization: 'allow' | 'ask' | 'deny';
        readonly executionBoundary: string;
    };
}
/** Any terminal face a Member realm may mount. */
export type TerminalRealmSpec = ConfinedTerminalRealmSpec | GovernedPtyTerminalRealmSpec;
/**
 * The confined `subprocess` face of ONE Member realm.
 *
 * `effective` is the compiled `EffectiveIo` the ceiling-routed tools enforce —
 * for `grep`/`glob` that is `ceiling ∩ tool restriction`, produced by the ONE
 * compiler (`compileEffectiveIo`); this lane never re-derives an intersection.
 * `provider` is P1-07's OS-confined process provider, created by the
 * composition that owns the launcher pin (the realm must not guess an assembly).
 */
export interface ConfinedSubprocessRealmSpec {
    readonly sandboxBackend?: 'landlock' | 'bwrap';
    readonly toolPolicies?: import('./tool-execution.js').ToolPolicies;
    readonly effective: EffectiveIoPolicy;
    readonly provider: ConfinedProcessProvider;
    readonly realmId?: string;
    readonly bindingId?: string;
    readonly memberScope?: string;
    readonly env?: Readonly<Record<string, string>>;
    readonly runtimeAllowPaths?: Parameters<typeof createConfinedSubprocessClass>[1]['runtimeAllowPaths'];
    /** Explicit base class; omitted = sample the live `subprocess` service. */
    readonly providerClass?: SubprocessProviderConstructor;
    /**
     * BL-17 — the COMPOSITION's declared shell class for this realm, forwarded
     * verbatim to the confined face's admission. Omitted = no shell program is
     * admitted (the BL-16 refusal). The Member cannot supply or widen it: the
     * field is part of the install spec the composition builds, next to the
     * launcher pin and the process provider.
     */
    readonly shellClass?: Parameters<typeof createConfinedSubprocessClass>[1]['shellClass'];
    /** ROUND 99 — the compiled process disposition for a declared shell spawn (see the face). */
    readonly processAuthority?: Parameters<typeof createConfinedSubprocessClass>[1]['processAuthority'];
}
/** The mounted confined `subprocess` service (structural, provider-private). */
export interface ConfinedSubprocessSurface {
    spawn(spec: unknown): unknown;
    spawnTerminal?(spec: unknown): Promise<unknown>;
}
export type { ConfinedWebProvider, ConfinedWebSurface, WebProviderConstructor } from './web.js';
export type { ConfinedTerminalOperation, ConfinedTerminalProcessSurface, ConfinedTerminalSendOutcome, ConfinedTerminalSnapshot, ConfinedTerminalSurface, } from './terminal.js';
/**
 * The confined `web` face of ONE Member realm (BL-18).
 *
 * `effective` is the SAME compiled `EffectiveIo` the `fs` face guards with — the
 * network decision is `effective.network.access`, already produced by
 * `compileEffectiveIo` (ceiling ∩ tool restriction); this lane never re-derives
 * an intersection. `provider` is the composition-owned web transport (the ONE
 * place a real socket lives), injected next to the launcher pin exactly like the
 * confined process provider, so a Member can never supply or widen it.
 */
export interface ConfinedWebRealmSpec {
    readonly effective: EffectiveIoPolicy;
    readonly provider: ConfinedWebProvider;
    readonly realmId?: string;
    readonly memberScope?: string;
    /** Explicit base class; omitted = sample the live `web` service. */
    readonly providerClass?: WebProviderConstructor;
}
/**
 * Install one confined Provider per Member into its own isolated `fs` scope.
 * Resolves only when every Member is installed; rejects (typed) otherwise.
 */
export declare function installMemberIoProviders(input: InstallMemberIoProvidersInput): Promise<MemberIoInstallation>;
/** One (Member × tool binding) realm: the effective policy, not the ceiling. */
export interface ToolBindingRealmSpec {
    readonly identity: TrustedMemberIdentity;
    readonly toolBindingIdentity: string;
    /** The compiled `EffectiveIo` for this binding (P1-02 intersection). */
    readonly effective: EffectiveIoPolicy;
    readonly config?: Record<string, unknown>;
}
export interface ToolBindingRealm {
    readonly identity: TrustedMemberIdentity;
    readonly toolBindingIdentity: string;
    readonly policyRevision: string;
    readonly ctx: Context;
    readonly fs: FsProviderSurface;
    /**
     * BL-17 (2026-11-04): the confined faces this BINDING realm owns.
     *
     * Today `installToolBindingRealm` isolates `fs` only, so `subprocess` is
     * `null` — an EXPLICIT answer, not an omission. `mountNativeToolModules`
     * refuses a `subprocess`-consuming module targeted at this realm instead of
     * letting it resolve the inherited base service. A future binding-scoped
     * process lane must mount its confined `subprocess` provider on THIS realm's
     * isolated scope and report it here; until then, refusal is the contract.
     */
    readonly faces: RealmServiceFaces;
    dispose(): Promise<void>;
}
/**
 * Mount a confined Provider for ONE tool binding under its OWN isolate. The
 * Member realm (above) enforces the ceiling; this realm enforces the narrower
 * per-binding intersection. Installing only the Member realm would leave
 * `EffectiveIo` decorative at runtime, which is exactly the defect G1 review
 * found.
 */
export declare function installToolBindingRealm(input: {
    readonly root: Context;
    readonly spec: ToolBindingRealmSpec;
    readonly providerClass?: FsProviderConstructor;
    /**
     * P2 seam (additive, default-preserving): observe every consultation of THIS
     * binding's guard. Same contract as {@link InstallMemberIoProvidersInput.onGuardConsult}:
     * omitted = the original guard object, supplied = one report per
     * consultation before delegation, and a report failure refuses the call.
     */
    readonly onGuardConsult?: GuardConsultObserver;
    /** Same R3 wiring as {@link InstallMemberIoProvidersInput.approvedAskAuthority}. */
    readonly approvedAskAuthority?: ApprovedAskProviderAuthority;
}): Promise<ToolBindingRealm>;
//# sourceMappingURL=install.d.ts.map