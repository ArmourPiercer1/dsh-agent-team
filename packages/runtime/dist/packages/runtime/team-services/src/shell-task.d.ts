/**
 * Per-call shell tasks — the registry half of the one-shot PTY approval lane.
 *
 * WHAT THIS IS. A framework-free registry that turns ONE approved tool payload
 * (`{ toolName: 'bash', payload, scope, reason }`) into ONE task domain on the
 * governed PTY face. It owns the task records; it owns no approval state. The
 * approval is consumed by the injected `approve` function (the already-compiled
 * lane's `ask → allow` adapter), and the approved lane — never a default — is
 * what the task domain is spawned on.
 *
 * GUARANTEES THIS MODULE IMPLEMENTS:
 *  1. ONE-SHOT: `run` calls the injected approval exactly once per task. The
 *     durable allow lives in the existing Control authority; a replay is the
 *     authority's refusal (`APPROVAL_ALREADY_CONSUMED`), never an implicit
 *     re-approval here.
 *  2. PTY ADVANCED FEATURES SURVIVE: the task is an ordinary command sent to a
 *     real PTY session (`startSend`), so background processes, `cd`, exports
 *     and the rest of the pinned terminal semantics still work. Completion is
 *     the command's own END marker (`taskMarkers`), never the PTY's idle guess,
 *     so a long silent command stays visible AND killable.
 *  3. ISOLATION: the task gets its OWN PTY session (`spawnTaskDomain`), never
 *     the member's resident shell. A long background task therefore cannot
 *     disturb the member's later PTY calls.
 *  4. VISIBILITY/STOP: `list`, `read` and `kill` address only this registry's
 *     own task sessions.
 *
 * DEFAULT ASYNC: `run` returns as soon as the PTY accepted the command. The
 * record stays `running` until the command's own END marker reports its exit
 * status, the PTY session exits, or the caller kills it; `read` returns the
 * current output snapshot. A shell that merely goes QUIET is never treated as a
 * finished command — see `taskMarkers()` for the live measurement behind it.
 *
 * @module @dsh-agent-team/runtime/team-services/shell-task
 */
import type { ControlOperationScope } from '../../control/types.js';
import type { ApprovalTakeoverResult, AskApprovalAuthority } from '../../member-io-policy/src/approval-takeover.js';
import type { EffectiveIoPolicy, PathRuleSet } from '../../member-io-policy/src/types.js';
import type { ApprovedTarget, PtySandboxMode } from './terminal-pty.js';
/** Closed refusal vocabulary of the shell-task registry. */
export declare const SHELL_TASK_REFUSAL_CODES: readonly ["SHELL_TASK_TOOL_UNSUPPORTED", "SHELL_TASK_PAYLOAD_INVALID", "SHELL_TASK_APPROVAL_UNWIRED", "SHELL_TASK_APPROVAL_REFUSED", "SHELL_TASK_APPROVAL_FAILED", "SHELL_TASK_LANE_MISMATCH", "SHELL_TASK_LOCATOR_UNBOUND", "SHELL_TASK_LOCATOR_NOT_A_ROOT", "SHELL_TASK_WRITE_ROOT_UNAVAILABLE", "SHELL_TASK_OWNER_UNBOUND", "SHELL_TASK_SPAWN_REFUSED", "SHELL_TASK_SEND_REFUSED", "SHELL_TASK_UNKNOWN", "SHELL_TASK_DISPOSED"];
export type ShellTaskRefusalCode = (typeof SHELL_TASK_REFUSAL_CODES)[number];
/** The typed refusal every registry operation raises (never a bare `Error`). */
export declare class ShellTaskRefusal extends Error {
    readonly code: ShellTaskRefusalCode;
    constructor(code: ShellTaskRefusalCode, detail: string);
}
/** One terminal send operation, structurally narrowed from the pinned PTY service. */
export interface ShellTaskSendOperation {
    readonly done: Promise<{
        readonly waitReason?: string;
        readonly sessionStatus: {
            readonly kind: 'running';
        } | {
            readonly kind: 'exited';
            readonly exitCode: number | null;
        };
    }>;
    cancel?(): boolean;
}
/** The governed-PTY subset this registry drives (the face's own surface). */
export interface ShellTaskTerminalSurface {
    taskPolicy?(): {
        readonly generation: number;
        readonly effective: Pick<EffectiveIoPolicy, 'read' | 'write'>;
    };
    spawnTaskDomain(owner: unknown, request: {
        readonly type: string;
        readonly cwd: string;
        readonly name?: string;
        readonly generation?: number;
        readonly writeTarget?: string;
        readonly approvedTarget?: ApprovedTarget;
    }, lane: {
        readonly read: PathRuleSet;
        readonly write: PathRuleSet;
        readonly memberIdentity: string;
    }): Promise<{
        readonly sessionId: string;
        readonly writeRoot: string | null;
        readonly mode: PtySandboxMode;
    }>;
    startSend(owner: unknown, sessionId: string, request: {
        readonly text: string;
        readonly submit: boolean;
    }): ShellTaskSendOperation;
    read(owner: unknown, sessionId: string, request?: {
        readonly offset?: number;
        readonly count?: number;
    }): {
        readonly text: string;
        readonly truncated: boolean;
    };
    kill(owner: unknown, sessionId: string, reason?: string): Promise<boolean>;
    /** Optional: the face prefers its task-scoped close when it has one. */
    killTask?(owner: unknown, sessionId: string, reason?: string): Promise<boolean>;
    isTaskSession?(id: string): boolean;
    /** Optional: deliver a POSIX signal to the session's foreground process group. */
    signal?(owner: unknown, sessionId: string, signal: string): Promise<{
        readonly delivered: boolean;
    }>;
}
export interface ShellTaskScope {
    readonly locator: string;
    readonly access: 'read' | 'write';
}
export interface ShellTaskRecord {
    readonly taskId: string;
    readonly memberIdentity: string;
    readonly toolName: 'bash';
    readonly sessionId: string;
    readonly status: 'running' | 'completed' | 'failed' | 'killed';
    readonly startedAt: number;
    readonly endedAt?: number;
    readonly exitStatus?: number | null;
    readonly reason: string;
    readonly scope: ShellTaskScope;
    readonly cleanupError?: string;
    readonly lastOutput?: string;
}
export interface ShellTaskRunRequest {
    readonly toolName: string;
    readonly payload: unknown;
    readonly scope: ShellTaskScope;
    readonly reason: string;
    /**
     * The ALREADY-COMPILED lane this call starts from (`approvedOnce: false`).
     * The approved lane always comes back from `approve`; this value is only the
     * pre-approval input.
     */
    readonly lane: EffectiveIoPolicy;
    readonly controlScope: ControlOperationScope;
    readonly authority: AskApprovalAuthority;
    /** Accepted for symmetry with the tool payload; completion is always async. */
    readonly async?: boolean;
}
/** Accepted: the PTY accepted the command; the task is still running. */
export interface ShellTaskRunAccepted {
    readonly ok: true;
    readonly taskId: string;
    readonly sessionId: string;
    readonly status: 'running';
    readonly cwd: string;
    readonly writeRoot: string | null;
    readonly mode: PtySandboxMode;
}
/** Refused: nothing was spawned; `code` is the closed refusal token. */
export interface ShellTaskRunRefused {
    readonly ok: false;
    readonly code: string;
    readonly detail: string;
}
export type ShellTaskRunResult = ShellTaskRunAccepted | ShellTaskRunRefused;
/** The closed payload shape this slice runs. */
export interface ShellTaskPayload {
    readonly command: string;
    readonly run_in_background?: boolean;
    readonly timeoutMs?: number;
    readonly workdir?: string;
}
/** Injected approval adapter: piece 1's compiled-lane `ask → allow` resolver. */
export type ShellTaskApprove = (input: {
    readonly lane: EffectiveIoPolicy;
    readonly access: 'read' | 'write';
    readonly locator: string;
    readonly scope: ControlOperationScope;
    readonly authority: AskApprovalAuthority;
}) => Promise<ApprovalTakeoverResult>;
export interface ShellTaskRegistryOptions {
    readonly memberIdentity: string;
    readonly memberSessionId: string;
    readonly policyRevision: string;
    readonly revisionNow?: () => string;
    readonly terminals: ShellTaskTerminalSurface;
    /**
     * The runtime Agent the task PTYs are spawned as. May be absent at
     * construction time (the realm is installed before an Agent exists); call
     * {@link ShellTaskRegistry.bindOwner} with the live Agent before `run`.
     */
    readonly owner?: unknown;
    /**
     * The already-compiled-lane approval adapter. Omitted = every `run` is
     * refused `SHELL_TASK_APPROVAL_UNWIRED`; the registry NEVER auto-approves.
     */
    readonly approve?: ShellTaskApprove;
    /** Backend type the governed PTY face registered (default: the face's own). */
    readonly backendType?: string;
}
export interface ShellTaskRegistry {
    run(request: ShellTaskRunRequest): Promise<ShellTaskRunResult>;
    list(): readonly ShellTaskRecord[];
    read(taskId: string, opts?: {
        readonly offset?: number;
        readonly count?: number;
    }): {
        readonly text: string;
        readonly truncated: boolean;
        readonly status: ShellTaskRecord['status'];
        readonly taskId: string;
    };
    kill(taskId: string, reason?: string): Promise<boolean>;
    disposeAll(): Promise<void>;
    /** Bind the live runtime Agent after the realm (and registry) exists. */
    bindOwner(owner: unknown): void;
    /** The task sessions this registry opened, in spawn order. */
    taskSessions(): readonly string[];
}
/**
 * Create the per-member shell-task registry. Framework-free: the governed PTY
 * face is injected as a structural subset, so a unit test needs no live host.
 */
export declare function createShellTaskRegistry(options: ShellTaskRegistryOptions): ShellTaskRegistry;
//# sourceMappingURL=shell-task.d.ts.map