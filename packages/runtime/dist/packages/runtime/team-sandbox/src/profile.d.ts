/** Compile effective IO once and translate its path constraints for the selected backend. */
import { type SandboxBackend } from '../../../domain/blueprint/src/index.js';
import type { AllowPathEntry } from '../../sandbox-provider/index.js';
import type { EffectiveIoPolicy, MemberPolicy } from '../../member-io-policy/src/types.js';
/** The policy shapes this compiler accepts (member ceiling or effective policy). */
export type ProfilePolicy = MemberPolicy | EffectiveIoPolicy;
export declare const PROFILE_REFUSAL_CODES: readonly ["PATH_LANE_UNRESTRICTED", "PATH_LANE_UNSUPPORTED", "PATH_NESTED_DENY_UNEXPRESSIBLE", "NETWORK_DENY_UNEXPRESSIBLE", "NO_NAMED_SUBTREE"];
export type ProfileRefusalCode = (typeof PROFILE_REFUSAL_CODES)[number];
export interface ProfileRefusal {
    readonly ok: false;
    readonly code: ProfileRefusalCode;
    readonly detail: string;
}
export interface ExecutionProfile {
    readonly sandbox: {
        readonly sandboxBackend: SandboxBackend;
        readonly mask: readonly string[];
        readonly readOnly: readonly string[];
        readonly requireLandlock: boolean;
    };
    /** The kernel rules, one entry per named subtree. */
    readonly allowPaths: readonly AllowPathEntry[];
    /** `deny` must be enforced by the backend or the spawn is refused. */
    readonly networkProfile: 'deny' | undefined;
    readonly readPaths: readonly string[];
    readonly writeOnlyPaths: readonly string[];
    /** Read+write subtrees (the intersection, listed once). */
    readonly readWritePaths: readonly string[];
}
export type ProfileResult = {
    readonly ok: true;
    readonly value: ExecutionProfile;
} | ProfileRefusal;
/**
 * Compile one execution profile. `read` and `write` are compiled independently:
 * a write-only subtree is a real, first-class outcome (it is exactly what a
 * Member with `write: allow` and no matching `read: allow` gets), not a bug.
 */
export declare function compileExecutionProfile(policy: ProfilePolicy): ProfileResult;
type Rules = Pick<EffectiveIoPolicy, 'read' | 'write' | 'network'>;
export declare function compileSandboxPolicy(policy: Rules, backend?: SandboxBackend): ProfileResult;
export {};
//# sourceMappingURL=profile.d.ts.map