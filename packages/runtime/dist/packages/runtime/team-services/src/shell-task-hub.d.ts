/**
 * The shell-task HUB — the per-member address book the team tool talks to.
 *
 * WHY IT EXISTS. A shell-task registry belongs to ONE Member realm and is
 * created where that realm is mounted (`installMemberIoProviders`), while the
 * model-visible team tool set is created ONCE, on the shared host root. The two
 * never meet at construction time, and the tool must never guess a lane: the
 * lane, the approval authority and the registry are the realm's own compiled
 * facts. The hub is the single meeting point — the realm attaches its entry,
 * the tool addresses it by MEMBER INSTANCE ID.
 *
 * LAW (unchanged by this module):
 *  - the lane is the compiled `EffectiveIo` of the process-class binding the
 *    Member's PTY runs on — the hub never derives, widens or re-compiles one;
 *  - the approval authority is the existing Control guard, consulted exactly
 *    once per run through the registry (`ask → allow`, one-shot);
 *  - a Member with no attached entry is refused typed, never defaulted to any
 *    other Member's lane.
 *
 * @module @dsh-agent-team/runtime/team-services/shell-task-hub
 */
import type { AskApprovalAuthority } from '../../member-io-policy/src/approval-takeover.js';
import type { EffectiveIoPolicy } from '../../member-io-policy/src/types.js';
import type { ShellTaskRecord, ShellTaskRegistry, ShellTaskRunResult, ShellTaskScope } from './shell-task.js';
/** Closed refusal vocabulary of the hub itself (the registry's codes pass through). */
export declare const SHELL_TASK_HUB_REFUSAL_CODES: readonly ["SHELL_TASK_HUB_UNBOUND"];
export type ShellTaskHubRefusalCode = (typeof SHELL_TASK_HUB_REFUSAL_CODES)[number];
/** The realm-side facts ONE Member contributes to the hub. */
export interface ShellTaskHubEntryInput {
    /** The Member instance the entry serves (`EffectiveIo.memberIdentity`). */
    readonly memberIdentity: string;
    /** The compiled lane of the process-class binding that PTY runs on. */
    readonly lane: EffectiveIoPolicy;
    /** The Member's own task registry (created by the realm install). */
    readonly registry: ShellTaskRegistry;
    /**
     * The existing approval authority (the Control guard). ABSENT = every run of
     * this Member is refused `SHELL_TASK_APPROVAL_UNWIRED`; the hub never
     * approves by itself.
     */
    readonly authority?: AskApprovalAuthority;
}
/** One run request, addressed by the tool layer. */
export interface ShellTaskHubRunInput {
    readonly memberInstanceId: string;
    readonly toolName: string;
    readonly payload: unknown;
    readonly scope: ShellTaskScope;
    readonly reason: string;
    /** The TeamSession root the operation belongs to (the Control scope's root). */
    readonly rootSessionId: string;
    /** The correlation of the durable allow this run consumes (one-shot). */
    readonly correlation: string;
    /** The logical operation name of the approval scope (default `shell-task`). */
    readonly actionName?: string;
    /**
     * The EXACT approval scope the durable control request recorded for this
     * correlation (resolved by the caller — the tool layer reads the request
     * row; the hub never guesses it). A `ControlOperationScope` is matched by
     * its full identity, so a scope the hub synthesizes from defaults
     * (`shell-task` / `bash`) can never name a request a Member filed under its
     * OWN `actionName`: the durable row is the only source of truth for the
     * three fields below, and the hub uses them verbatim when present.
     */
    readonly approvalScope?: {
        readonly actionName: string;
        readonly toolName?: string;
        readonly operationFingerprint?: string;
    };
}
export interface ShellTaskHubReadResult {
    readonly text: string;
    readonly truncated: boolean;
    readonly status: ShellTaskRecord['status'];
    readonly taskId: string;
}
export interface ShellTaskHub {
    /** Attach ONE Member's facts; the returned function detaches that entry. */
    attach(input: ShellTaskHubEntryInput): () => void;
    run(input: ShellTaskHubRunInput): Promise<ShellTaskRunResult>;
    list(memberInstanceId: string): Promise<readonly ShellTaskRecord[]>;
    read(memberInstanceId: string, taskId: string, opts?: {
        readonly offset?: number;
        readonly count?: number;
    }): Promise<ShellTaskHubReadResult>;
    kill(memberInstanceId: string, taskId: string, reason?: string): Promise<boolean>;
    /**
     * Bind the live runtime Agent the task PTY spawns as, on ONE Member's
     * registry. The host assembles the registry at install time but the Agent
     * object only exists afterwards, so the bind is a separate, idempotent step:
     * the LAST bind for an attached Member wins (session resume). An unbound
     * Member is a typed throw, never a silent no-op.
     */
    bindOwner(memberInstanceId: string, owner: unknown): void;
    /** The Member instances currently attached (diagnostics/tests). */
    members(): readonly string[];
}
/**
 * Create the hub. Framework-free: the entries are attached by the realm install
 * and read by the tool layer, so a unit test can drive it with a fake registry.
 */
export declare function createShellTaskHub(): ShellTaskHub;
//# sourceMappingURL=shell-task-hub.d.ts.map