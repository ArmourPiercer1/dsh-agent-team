/**
 * Alpha.5 P1-05 — Service-realm vocabulary for per-Member I/O Providers.
 *
 * A Member's I/O policy is only real if the PROVIDER that serves its tools is
 * that Member's provider. This module names the closed vocabulary of the
 * install/denial receipts shared by `fs.ts` and `install.ts`; it holds no I/O.
 *
 * Two separate concerns, deliberately not merged:
 *  - `TEAM_IO_DENIAL_CODES` — the per-call refusal an installed Provider raises
 *    when the compiled policy does not cover the target. Raised INSIDE the
 *    provider method, so the native tool sees a typed failure and never a
 *    silent success.
 *  - `TEAM_SERVICE_INSTALL_CODES` — the install-time refusal: the whole Member
 *    service realm is not installed (and the Team refuses) rather than a
 *    partially-installed scope that would run tools against the host provider.
 *
 * @module @dsh-agent-team/runtime/team-services/types
 */
import { HarnessError } from '@deepseek-ai/dsh-llm';
import type { Context } from '@deepseek-ai/cordis';
import type { TrustedMemberIdentity } from '../../member-io-policy/src/types.js';
import type { FsProviderSurface } from './fs.js';
import type { ConfinedSubprocessSurface, ConfinedTerminalSurface, ConfinedWebSurface } from './install.js';
import type { ShellTaskRegistry } from './shell-task.js';
/** Closed per-call denial vocabulary of an installed Provider. */
export declare const TEAM_IO_DENIAL_CODES: readonly ["IO_READ_DENIED", "IO_WRITE_DENIED", "IO_WRITE_REQUIRES_READ", "IO_POLICY_UNSUPPORTED", "IO_ASK_REQUIRES_APPROVAL", "IO_ASK_RECEIPT_REFUSED", "NETWORK_UNCONFINED_REALM", "NETWORK_PROOF_FACE_MISMATCH", "WEB_DESTINATION_FORBIDDEN", "WEB_REQUEST_MALFORMED", "WEB_PROVIDER_UNAVAILABLE"];
export type TeamIoDenialCode = (typeof TEAM_IO_DENIAL_CODES)[number];
/** Closed install-time refusal vocabulary. */
export declare const TEAM_SERVICE_INSTALL_CODES: readonly ["MEMBER_POLICY_UNAVAILABLE", "MEMBER_POLICY_STALE", "MEMBER_IDENTITY_INVALID", "MEMBER_DUPLICATE", "PROVIDER_UNAVAILABLE", "PROVIDER_INCOMPATIBLE", "SERVICE_ALREADY_INSTALLED", "SERVICE_MOUNT_FAILED", "SUBPROCESS_UNCONFINED_REALM", "TERMINALS_LEGACY_PTY_REFUSED", "TERMINALS_UNCONFINED_REALM", "TERMINALS_DOUBLE_TERMINAL_REFUSED", "TERMINALS_OWNER_UNBOUND", "NETWORK_UNCONFINED_REALM", "REALM_DECLARATION_INVALID", "REALM_DECLARATION_EXCEEDS_BLUEPRINT", "MEMBER_POLICY_WITHOUT_BLUEPRINT", "MEMBER_ASK_UNENFORCEABLE"];
export type TeamServiceInstallCode = (typeof TEAM_SERVICE_INSTALL_CODES)[number];
/**
 * The per-call denial raised by an installed Provider method. Carries the
 * closed code, the member identity and the method so the tool layer and the
 * audit trail never depend on message text.
 */
export declare class TeamIoDenial extends HarnessError {
    readonly code: TeamIoDenialCode;
    readonly memberIdentity: string;
    readonly method: string;
    readonly target: string;
    constructor(code: TeamIoDenialCode, message: string, fields: {
        readonly memberIdentity: string;
        readonly method: string;
        readonly target: string;
    });
}
/** The install-time refusal. `reveal` is a JSON-ish path for diagnostics. */
export declare class TeamServiceInstallError extends Error {
    readonly code: TeamServiceInstallCode;
    readonly reveal: string;
    readonly detail: string;
    constructor(code: TeamServiceInstallCode, detail: string, reveal?: string);
}
/**
 * BL-17 (2026-11-04) — the confined SERVICE FACES a realm ACTUALLY owns.
 *
 * REQUIRED on every installed realm, and stated as a total answer rather than
 * an optional field: `subprocess: null` is an EXPLICIT "this realm confines no
 * process", while "the realm did not say" is not expressible. The mount seam
 * (`mountNativeToolModules`) refuses a `subprocess`-consuming module on a
 * realm whose answer is `null`, instead of letting it resolve the inherited
 * base service. A future binding-scoped process lane becomes supported by
 * installing the face on that realm and reporting it here — not by widening
 * the mount seam.
 */
export interface RealmServiceFaces {
    /** Every installed realm shadows `fs` with a confined Provider. */
    readonly fs: 'confined';
    /** The confined process face mounted on this realm's isolated scope, or null. */
    readonly subprocess: ConfinedSubprocessSurface | null;
    /**
     * BL-18: the confined `web` face mounted on this realm's isolated scope, or
     * `null` — an EXPLICIT answer, never an omission. `mountNativeToolModules`
     * refuses a `web`-consuming native module (the pinned `tool-web` declares
     * `inject: ["tools","web","systemPrompt"]`) on a realm whose answer is
     * `null`, instead of letting the module resolve the inherited host
     * `ctx.web` and fetch with zero guard facts.
     */
    readonly web: ConfinedWebSurface | null;
    /**
     * PD-13 (2026-11-11): the confined `terminals` face mounted on this realm's
     * isolated scope, or `null` — an EXPLICIT answer, never an omission.
     *
     * `null` means this Member's realm does NOT confine a terminal: the mount
     * seam then refuses a `terminals`-consuming native module
     * (`TERMINALS_LEGACY_PTY_REFUSED`) rather than letting it resolve the
     * inherited, legacy-generation host PTY service. Non-null means a routed
     * shell module mounted in this realm's scope speaks to the face installed
     * here, whose per-command reads are admitted against the compiled lane.
     */
    readonly terminals: ConfinedTerminalSurface | null;
}
/**
 * One Member's installed realm: the isolated Context that carries the
 * confined Provider, the Provider itself, and the audit receipt of WHICH
 * policy revision the Provider serves. `dispose` removes the Provider from the
 * isolated scope and is idempotent.
 */
export interface MemberServiceInstallation {
    readonly identity: TrustedMemberIdentity;
    readonly serviceIdentity: Readonly<{
        /** Team the realm belongs to. */
        readonly teamId: string;
        readonly memberInstanceId: string;
        /** The compiled policy revision this Provider enforces. */
        readonly policyRevision: string;
        /** Monotonic instance generation the policy was compiled for. */
        readonly instanceGeneration: number;
    }>;
    readonly ctx: Context;
    readonly fs: FsProviderSurface;
    /**
     * BL-16/BL-17: which confined faces this realm owns. `subprocess` is the
     * confined process face when the realm supplier declared one, `null`
     * otherwise (the base service is never reached through a managed mount).
     */
    readonly faces: RealmServiceFaces;
    /**
     * ONE-SHOT PER-CALL SHELL TASKS (2026-12-11): the per-Member task registry
     * riding this realm's governed PTY face, or `null` when the realm mounted no
     * governed PTY. Non-null = `run` accepts ONE approved `bash` payload per
     * call and executes it on a dedicated task session; approvals are the
     * injected compiled-lane adapter, and an absent adapter is the typed
     * `SHELL_TASK_APPROVAL_UNWIRED`, never an ambient allow.
     *
     * The owner (live runtime Agent) is bound by the composing lane through
     * `bindOwner`; install time has no Agent to pass.
     */
    readonly shellTasks: ShellTaskRegistry | null;
    readonly dispose: () => Promise<void>;
}
export interface MemberIoInstallation {
    readonly members: readonly MemberServiceInstallation[];
    /** Removes EVERY installed Member realm, in reverse install order. */
    readonly dispose: () => Promise<void>;
}
//# sourceMappingURL=types.d.ts.map