import type { Readable } from 'node:stream';
import { ptyNamespace } from '../../sandbox-provider/index.js';
import type { PtyCeilingLane, PtySandboxExecutionPolicy } from './terminal-pty.js';
export { ptyNamespace };
/** No shell interpolation. The trusted namespace init receives only the scope
 * for this launch and passes a sealed policy descriptor to the OS adapter. */
export declare function preparePtyCommand(argv: readonly string[], cwd: string, policy: PtyCeilingLane, backend: 'landlock' | 'bwrap', deployment: PtySandboxExecutionPolicy, stopSocket?: string, helper?: 'unshare' | 'bwrap'): string[];
/**
 * A deployment may already create the PID namespace. Keep its entire mount
 * profile, asking bwrap to make our supervisor PID 1 instead of inserting a
 * second reaper. The supervisor independently rejects any other PID.
 */
export declare function reuseHostPidNamespace(wrapped: readonly string[], confined: readonly string[], helper: 'unshare' | 'bwrap'): string[] | undefined;
/**
 * Close the namespace before DSH starts its graceful per-process termination.
 * A TERM sent to a foreground child alone can advance a shell command list.
 * This socket is connected by trusted init before launching the shell, never
 * inherited by the payload and also closes if the host exits unexpectedly.
 */
export declare function createTerminalStopChannel(): Promise<{
    name: string;
    connected: () => boolean;
    stop(): Promise<void>;
}>;
/** Observe only the handshake. Return a fixed diagnostic, never terminal text. */
export declare function observePtyStartup(output: Readable): () => string;
/** Detach even for an arbitrary AbortSignal.reason. Preserve host cancellation. */
export declare function finishPtyStartup(launch: {
    diagnostic?: () => string;
    helper?: string;
    exitCode?: number | null;
}, error?: unknown, connected?: boolean): void;
//# sourceMappingURL=pty-launch.d.ts.map