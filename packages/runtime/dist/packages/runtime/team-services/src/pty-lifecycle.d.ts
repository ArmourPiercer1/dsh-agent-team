import type { Context } from '@deepseek-ai/cordis';
import type { Agent } from '@deepseek-ai/dsh-agent';
/** The mutation service and live rows share the same repository instance.
 * Stop accepting work synchronously on commit, before the advisory notice. */
interface Identity {
    readonly teamSessionId: string;
    readonly memberInstanceId: string;
}
type Rotate = () => Promise<void>;
export declare function observeTerminalPermissions(store: object, id: Identity, rotate: Rotate): () => void;
export declare function rotateMemberTerminals(store: object, id: Identity): Promise<void>;
/** Setup runs before publication. The host awaits this event with the exact
 * Agent already in its registry, and rejects activation if startup fails. */
export declare function startTerminalOnCreation(ctx: Context, owner: Agent, start: () => Promise<void>): () => void;
export {};
//# sourceMappingURL=pty-lifecycle.d.ts.map