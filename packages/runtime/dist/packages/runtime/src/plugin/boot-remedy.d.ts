/**
 * bootstrap-failure remedy — turn the ONE recoverable Team-store diagnosis
 * into an actionable console line (issue #838 follow-up: a poisoned home
 * today prints only the raw diagnosis, so the operator has no way to see
 * that the fix is a file operation).
 *
 * Two terminal bootstrap failures get a remedy:
 *
 *  1. `SCHEMA_STAMP_MISSING` from the `team_domain` store
 *     (packages/storage/repositories/team-domain.ts): an interrupted FIRST
 *     start leaves a partially stamped unit, and every later start refuses it
 *     (`openTeamDomain` / `createOrOpenTeamDomainDetailed` never repair). A
 *     table that holds rows without a stamp is corruption, not a fresh store,
 *     and that remedy says "do not delete". For a missing BASELINE stamp the
 *     error cannot tell a first-start interruption (no data) from a damaged
 *     home that already held a working Team (real rows), so the remedy names
 *     BOTH cases instead of guessing — the measured round-179 run showed that
 *     guessing "it holds no Team data yet" can send an operator to delete
 *     real rows.
 *  2. `SessionAlreadyExistsError` for the Team anchor session: the unit was
 *     removed (as a remedy or by hand) while the home's session store still
 *     holds the anchor, so the plugin cannot recreate it. Measured in the same
 *     run: following the delete advice in a home that had already booted once
 *     dead-ends here, with no console hint at all.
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
/** Which terminal bootstrap state this remedy answers. */
export type StoreStampKind = 'partial-create' | 'content-without-stamp' | 'anchor-conflict';
/** One recognised, actionable bootstrap failure. */
export interface BootStoreDiagnosis {
    /** The logical store (table) whose schema stamp is missing. */
    readonly store: string;
    /** The physical unit name (`team_domain`; always the same file/dir). */
    readonly unit: string;
    /** `partial-create` = may be safe to delete (both cases are named); `content-without-stamp` = never delete; `anchor-conflict` = restore the unit or use a fresh home. */
    readonly kind: StoreStampKind;
    /** The occupied anchor session id (`anchor-conflict` only). */
    readonly sessionId?: string;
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