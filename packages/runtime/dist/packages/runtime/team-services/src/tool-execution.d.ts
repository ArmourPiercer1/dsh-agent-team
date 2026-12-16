import type { EffectiveIoPolicy, InvocationBinder, MemberPolicy, PathRuleSet } from '../../member-io-policy/src/types.js';
/** Immutable compiler output mounted on one Member's shared providers. */
export interface ToolPolicies {
    readonly instanceGeneration: number;
    readonly ceiling: MemberPolicy;
    readonly perTool: Readonly<Record<string, EffectiveIoPolicy>>;
}
interface Lanes {
    readonly read: PathRuleSet;
    readonly write: PathRuleSet;
    readonly network: string;
}
interface Binding extends Lanes {
    readonly artifactReader?: {
        verify(locator: string): Promise<boolean>;
    };
    readonly owner: string;
    readonly instanceId?: string;
    readonly agentId: string;
    readonly sessionId: string;
    readonly templateId: string;
    readonly instanceGeneration: number;
    readonly policyGeneration: string;
    readonly perTool?: Readonly<Record<string, Lanes & {
        readonly toolBindingIdentity: string;
    }>>;
}
interface Execution {
    readonly artifactLocator?: string;
    readonly name: string;
    readonly binding: Binding;
    readonly lanes: Lanes;
    readonly toolBindingIdentity: string;
    readonly callId: string;
    readonly canUseIo: boolean;
    readonly declared: boolean;
    readonly live: () => boolean;
}
/**
 * Mint a non-approving invocation at admission. The grant/receipt for an ask
 * has its own single-use lifecycle. It is never cached in the tool policy.
 */
export declare function bindToolExecution(binder: InvocationBinder, binding: Binding, name: string, callId: string, canUseIo: boolean, resolve: () => Binding | undefined, artifactLocator?: string): Execution | undefined;
/** Even an unbound nested dispatch must shadow an outer invocation. */
export declare function runWithToolExecution<T>(execution: Execution | undefined, body: () => Promise<T>): Promise<T>;
/** The exact path and the read invocation are inseparable. No subprocess inherits a grant. */
export declare function verifyArtifactRead(method: string, path: string): Promise<boolean>;
export declare function currentToolName(policies?: ToolPolicies): string | undefined;
export declare function currentToolPolicy({ ceiling, instanceGeneration, perTool }: ToolPolicies, mounted?: {
    readonly memberIdentity: string;
    readonly instanceGeneration?: number;
    readonly revision?: string;
    readonly policyRevision?: string;
}): EffectiveIoPolicy;
export {};
//# sourceMappingURL=tool-execution.d.ts.map