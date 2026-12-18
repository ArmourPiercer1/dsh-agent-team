import type { PathRuleSet } from './path-rules.js';
import type { V4RwLane } from './blueprint-v4.js';
export declare const SANDBOX_BACKENDS: readonly ["landlock", "bwrap"];
export type SandboxBackend = (typeof SANDBOX_BACKENDS)[number];
export type SandboxPathCheck = {
    readonly ok: true;
    readonly mask: readonly string[];
    readonly readOnly: readonly string[];
    readonly requireLandlock: boolean;
} | {
    readonly ok: false;
    readonly runtimeConflict?: true;
    readonly detail: string;
    readonly axis: 'read' | 'write';
    readonly locator: string;
};
/** Missing declarations retain the original backend, independently of host capabilities. */
export declare function resolveSandboxBackend(blueprint: {
    readonly sandboxBackend?: SandboxBackend;
}): SandboxBackend;
/**
 * Inspect a single effective process policy. Pending asks withhold access until
 * the caller supplies a separately approved policy. Filesystem identity and
 * mount feasibility are checked again at launch.
 */
export declare function checkSandboxPaths(lanes: {
    readonly read: PathRuleSet | V4RwLane;
    readonly write: PathRuleSet | V4RwLane;
}, backend: SandboxBackend): SandboxPathCheck;
//# sourceMappingURL=sandbox-paths.d.ts.map