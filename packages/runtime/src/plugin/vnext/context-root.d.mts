/**
 * context-root.d.mts — the declaration half of `context-root.mjs`.
 *
 * The implementation is plain `.mjs`; the TypeScript product glue (mount.ts)
 * reaches it through this file so `tsc` sees the exported entry point without a
 * repo-wide `allowJs` change (same shape as `admission-port.d.mts` beside it).
 */

/** The globally-registered Cordis root-context symbol (`Context.root`). */
export declare const CORDIS_ROOT_SYMBOL: symbol

/**
 * The root Context of the application, in the loaded host's public form.
 * The parameter's own type is preserved (the input IS a Context in every call
 * site), so the caller keeps the host's `Context` members after the read.
 */
export declare function rootContextOf<T extends object>(ctx: T): T
