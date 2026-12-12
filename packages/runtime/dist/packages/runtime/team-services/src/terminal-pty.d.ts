import { type ToolPolicies } from './tool-execution.js';
import type { Context } from '@deepseek-ai/cordis';
import type { PathRuleSet } from '../../member-io-policy/src/types.js';
/** The closed refusal vocabulary of THIS face (never a bare `Error`). */
export declare const PTY_FACE_REFUSAL_CODES: readonly ["PTY_OWNER_UNBOUND", "PTY_OWNER_MISMATCH", "PTY_CEILING_UNAVAILABLE", "PTY_CEILING_STALE", "PTY_POLICY_STALE", "PTY_WRITE_ROOT_UNAVAILABLE", "ENFORCEMENT_UNAVAILABLE", "PTY_BACKEND_UNAVAILABLE", "PTY_PROCESS_DENIED", "PTY_PROCESS_RECEIPT_REFUSED"];
export type PtyFaceRefusalCode = (typeof PTY_FACE_REFUSAL_CODES)[number];
/** The typed refusal this face raises. Carries the code a consumer compares. */
export declare class PtyFaceRefusal extends Error {
    readonly code: PtyFaceRefusalCode;
    constructor(code: PtyFaceRefusalCode, detail: string);
}
/**
 * STRUCTURAL MIRRORS of the pinned host's sandbox types.
 *
 * `team-services` does NOT depend on `@deepseek-ai/dsh-sandbox` /
 * `@deepseek-ai/dsh-sandbox-policy`: they are host packages the consumer
 * supplies at runtime, and they are not in this package's install graph (a
 * `import type` from them resolves in a developer worktree that happens to have
 * the host linked, and fails in a clean install — the CI `TS2307` this
 * replaced). The convention in this package is a structural subset with the
 * narrowest shape the face actually touches (`PtyBaseSubprocessSurface` below,
 * `sandboxPolicy as never` in `install.ts`): a policy VALUE crosses the boundary,
 * never a host type, so a mirror loses nothing and stays honest about the
 * contract. Keep these in sync with the pinned `SandboxExecutionPolicy` /
 * `SandboxPolicyRequest` (`0.2.0-rc.2 @ 639ed01539`); a wider host policy is
 * still assignable to them.
 */
export type PtySandboxMode = 'read-only' | 'workspace-write' | 'danger-full-access';
export interface PtySandboxExecutionPolicy {
    readonly mode: PtySandboxMode;
    readonly workspaceRoot: string;
    readonly sessionId?: string;
}
export interface PtySandboxPolicyRequest {
    readonly session?: {
        readonly id?: string;
    };
}
/** The sandbox-policy service surface this face needs (a structural subset). */
export interface PtySandboxPolicyService {
    resolve(request: PtySandboxPolicyRequest): PtySandboxExecutionPolicy;
    readonly defaultMode: PtySandboxMode;
    readonly workspaceRoot: string;
}
/** The base subprocess surface the pinned PTY backend allocates the PTY on. */
export interface PtyBaseSubprocessSurface {
    spawnTerminal(spec: {
        readonly argv: readonly string[];
        readonly cwd: string;
        readonly env: Record<string, string>;
        readonly rows: number;
        readonly cols: number;
        readonly terminalType: string;
        readonly graceMs: number;
        readonly signal?: AbortSignal;
    }): Promise<unknown>;
}
/** The actual bash binding, including its independently restricted network. */
export interface ApprovedTarget {
    readonly path: string;
    readonly kind: 'file' | 'directory';
    readonly dev: string;
    readonly ino: string;
    readonly access: 'read' | 'write';
}
export interface PtyCeilingLane {
    readonly approvedTarget?: ApprovedTarget;
    readonly network?: {
        readonly access: 'allow' | 'deny';
    };
    readonly memberIdentity: string;
    readonly read: PathRuleSet;
    readonly write: PathRuleSet;
}
/** What the install hands the face. Everything policy-shaped is COMPILED input. */
export interface GovernedPtyTerminalFaceOptions {
    readonly sandboxBackend?: 'landlock' | 'bwrap';
    readonly toolPolicies?: ToolPolicies;
    readonly effective: PtyCeilingLane;
    /** The MemberInstance id this PTY is bound to (audit identity). */
    readonly memberIdentity: string;
    /**
     * The EXACT agent session id this face serves. Child sessions, resumed
     * sessions and a sibling Member's session are all a mismatch, not a prefix
     * match. `undefined` means the composition never bound one → every spawn is
     * refused (fail closed).
     */
    readonly memberSessionId: string | undefined;
    /** The policy revision this face was installed for. */
    readonly policyRevision: string;
    /**
     * Reads the CURRENT revision at a call boundary. Omitted = the install
     * revision is treated as current for the face's lifetime (the realm is
     * rebuilt on every rebind, so that is the same fact).
     */
    readonly revisionNow?: () => string;
    /** The absolute shell program the PTY runs (never a PATH name). */
    readonly program: string;
    /** Registry type this face registers the PTY backend under. */
    readonly backendType: string;
    /** The deployment's sandbox policy service (the host's own). */
    readonly sandboxPolicy: PtySandboxPolicyService;
    /** The BASE subprocess service (a PTY cannot ride the confined child face). */
    readonly baseSubprocess: PtyBaseSubprocessSurface;
    /** Base `sandbox` provider lookup; `undefined` = no enforcement available. */
    readonly sandboxProvider?: () => {
        confine(argv: readonly string[], policy: PtySandboxExecutionPolicy, signal?: AbortSignal): Promise<{
            argv: readonly string[];
        }>;
    } | undefined;
    /** Extra pinned-backend config (rows/cols/timeouts); never policy. */
    readonly backendConfig?: Record<string, unknown>;
    /**
     * ROUND 99 — the COMPILED process disposition for the shell tool this face serves, taken from
     * the SAME `toolBindings[]` entry the Centre admits the call on. `deny` refuses every spawn here
     * (defence in depth: `deny` wins before any receipt), `ask` requires an approved-ask receipt that
     * covers THIS execution, `allow` is the pre-round behaviour. Omitted = no declaration reached this
     * face (the Centre refuses the call anyway); the face does not invent one.
     *
     * THE RECEIPT ADDS NO CAPABILITY. `preparePtyCommand` compiles the OS profile from the
     * Member's three lanes exactly as before; this field selects whether a receipt must be verified,
     * and nothing else.
     */
    readonly processAuthority?: {
        readonly authorization: 'allow' | 'ask' | 'deny';
        readonly executionBoundary: string;
    };
    /**
     * The SAME invocation binder the Centre spends one-shot grants through. Supplied only when the
     * ask path is wired; omitted means a process `ask` cannot prove liveness and is refused.
     */
    readonly approvedAskAuthority?: {
        readonly binder?: {
            currentEpoch(): number;
            currentMemberEpoch(memberIdentity: string): number;
        };
    };
}
/**
 * Legacy display summary of the writable root containing cwd. The full OS
 * policy (including read-only and write-only files) comes from preparePtyCommand.
 * @param base - the deployment's resolved policy for this session.
 * @param effective - the Member's compiled lane.
 * @returns a conservative single-root summary.
 */
export declare function narrowSandboxPolicy(base: PtySandboxExecutionPolicy, effective: PtyCeilingLane): {
    policy: PtySandboxExecutionPolicy;
    writeRoot: string | null;
    reason: 'ceiling-root' | 'no-writable-root' | 'unrestricted-ceiling';
};
/**
 * Create the governed persistent-PTY `terminals` face for ONE Member.
 *
 * The returned plugin provides `terminals` on the Context it is mounted on and
 * is the ONLY `terminals` a routed native shell module in that scope resolves.
 * It never falls back to an inherited service: every refusal below is raised
 * before the raw service is asked to do anything.
 *
 * @param options - the compiled ceiling, the bound identities and the pinned seams.
 * @returns the Cordis plugin object the realm mounts on its isolated scope.
 */
export declare function createGovernedPtyTerminalFace(options: GovernedPtyTerminalFaceOptions): {
    readonly name: string;
    apply(ctx: Context): void;
};
//# sourceMappingURL=terminal-pty.d.ts.map