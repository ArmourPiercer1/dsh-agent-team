/** The mutation service and live rows share the same repository instance.
 * Stop accepting work synchronously on commit, before the advisory notice. */
interface Identity {
    readonly teamSessionId: string;
    readonly memberInstanceId: string;
}
type Rotate = () => Promise<void>;
export declare function observeTerminalPermissions(store: object, id: Identity, rotate: Rotate): () => void;
export declare function rotateMemberTerminals(store: object, id: Identity): Promise<void>;
export {};
//# sourceMappingURL=pty-lifecycle.d.ts.map