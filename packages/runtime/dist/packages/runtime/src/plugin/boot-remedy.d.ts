/**
 * bootstrap-failure remedy — turn the ONE recoverable Team-store diagnosis
 * into an actionable console line (issue #838 follow-up: a poisoned home
 * today prints only the raw diagnosis, so the operator has no way to see
 * that the fix is a file operation).
 *
 * The one diagnosis this module answers is `SCHEMA_STAMP_MISSING` from the
 * `team_domain` store (packages/storage/repositories/team-domain.ts): an
 * interrupted FIRST start leaves a partially stamped unit, and every later
 * start refuses it (`openTeamDomain` / `createOrOpenTeamDomainDetailed`
 * never repair). The state is terminal until the operator removes the
 * unused unit — deleting it is safe ONLY when it was a partial create
 * (`problem` absent / `rows` zero). A table that holds rows without a
 * stamp is corruption, not a fresh store, and the remedy says so instead of
 * advising deletion.
 *
 * The module bounds itself to the public error vocabulary: it walks the
 * `code`/`details`/`cause` chain and never matches message text, so a
 * localised or reworded message can neither hide nor trigger a remedy.
 *
 * Where the unit lives: the shipped JSON backend keeps one unit per domain
 * under the DSH home's `storages/` root — the per-record layout is the
 * directory `<root>/team_domain/`, and the pre-per-record layout is the
 * single file `<root>/team_domain.json` (both are named so the operator
 * does not have to know which one the world uses). The home is resolved
 * with the upstream precedence this plugin can see offline: `$DSH_HOME`
 * when set and non-blank, otherwise `~/.dsh`.
 *
 * Pure module: no I/O, no upstream imports — only `node:path` / `node:os`
 * for the nominal path spelling.
 * @module @dsh-agent-team/runtime/plugin/boot-remedy
 */
/**
 * The durable Team domain — the UNIT name. The physical unit is ALWAYS this
 * one (`storages/team_domain` / `storages/team_domain.json`); the
 * `details.store` carried by the error is the LOGICAL table inside it, so
 * naming the unit after the table would send the operator to a path that
 * does not exist.
 */
export declare const TEAM_DOMAIN_UNIT = "team_domain";
/** How the unit reached the missing-stamp state (the remedy differs). */
export type StoreStampKind = 'partial-create' | 'content-without-stamp';
/** One recognised, actionable bootstrap failure. */
export interface BootStoreDiagnosis {
    /** The logical store (table) whose schema stamp is missing. */
    readonly store: string;
    /** The physical unit name (`team_domain`; always the same file/dir). */
    readonly unit: string;
    /** `partial-create` = safe to delete; `content-without-stamp` = never delete. */
    readonly kind: StoreStampKind;
    /** The resolved nominal `storages/` root the remedy names. */
    readonly storagesRoot: string;
    /** The unit paths the operator may have to remove, current layout first. */
    readonly unitPaths: readonly string[];
    /** The one-line remedy (already human-readable; no codenames). */
    readonly remedy: string;
}
/** Options are injectable so the unit tests never depend on the real home. */
export interface BootRemedyOptions {
    /** Environment mapping used to read `DSH_HOME` (defaults to `process.env`). */
    readonly env?: Record<string, string | undefined>;
    /** Explicit harness home (highest precedence; test seam). */
    readonly home?: string;
    /** Home directory used when neither override is present (test seam). */
    readonly homedir?: string;
}
/**
 * Diagnose a bootstrap rejection and, when it is the recoverable Team-store
 * diagnosis, build the actionable remedy.
 *
 * The walk follows `cause` (an outer wrapper never hides the durable
 * diagnosis) and stops at the first `SCHEMA_STAMP_MISSING`.
 * @param error - the rejected value (`ready` rejection / thrown error).
 * @param options - the injected environment/home seam.
 * @returns the diagnosis, or `undefined` when this failure has no remedy.
 */
export declare function diagnoseBootStoreFailure(error: unknown, options?: BootRemedyOptions): BootStoreDiagnosis | undefined;
//# sourceMappingURL=boot-remedy.d.ts.map