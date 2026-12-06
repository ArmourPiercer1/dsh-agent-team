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

import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

/**
 * The durable Team domain — the UNIT name. The physical unit is ALWAYS this
 * one (`storages/team_domain` / `storages/team_domain.json`); the
 * `details.store` carried by the error is the LOGICAL table inside it, so
 * naming the unit after the table would send the operator to a path that
 * does not exist.
 */
export const TEAM_DOMAIN_UNIT = 'team_domain'

/** Which terminal bootstrap state this remedy answers. */
export type StoreStampKind = 'partial-create' | 'content-without-stamp' | 'anchor-conflict'

/** One recognised, actionable bootstrap failure. */
export interface BootStoreDiagnosis {
  /** The logical store (table) whose schema stamp is missing. */
  readonly store: string
  /** The physical unit name (`team_domain`; always the same file/dir). */
  readonly unit: string
  /** `partial-create` = may be safe to delete (both cases are named); `content-without-stamp` = never delete; `anchor-conflict` = restore the unit or use a fresh home. */
  readonly kind: StoreStampKind
  /** The occupied anchor session id (`anchor-conflict` only). */
  readonly sessionId?: string
  /** The resolved nominal `storages/` root the remedy names. */
  readonly storagesRoot: string
  /** The unit paths the operator may have to remove, current layout first. */
  readonly unitPaths: readonly string[]
  /** The one-line remedy (already human-readable; no codenames). */
  readonly remedy: string
}

/** Options are injectable so the unit tests never depend on the real home. */
export interface BootRemedyOptions {
  /** Environment mapping used to read `DSH_HOME` (defaults to `process.env`). */
  readonly env?: Record<string, string | undefined>
  /** Explicit harness home (highest precedence; test seam). */
  readonly home?: string
  /** Home directory used when neither override is present (test seam). */
  readonly homedir?: string
}

/** Depth bound for the cause walk (a chain deeper than this is not ours). */
const MAX_CAUSE_DEPTH = 8

/**
 * Read a plain record from an unknown value.
 * @param value - the candidate.
 * @returns the record, or `undefined` when the value is not a plain object.
 */
function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  return value as Record<string, unknown>
}

/**
 * Expand a leading `~` against the resolved home (mirrors the upstream
 * `expandHomePath` for the two prefixes a user can realistically type).
 * @param path - the configured home spelling.
 * @param homeDir - the operator's home directory.
 * @returns the expanded path.
 */
function expandHome(path: string, homeDir: string): string {
  if (path === '~') return homeDir
  if (path.startsWith('~/') || path.startsWith('~\\')) return join(homeDir, path.slice(2))
  return path
}

/**
 * Resolve the nominal `storages/` root: an explicit home, then a non-blank
 * `$DSH_HOME`, then `~/.dsh` (a blank override never means the cwd).
 * @param options - the injected environment/home seam.
 * @returns the absolute nominal storages root.
 */
function resolveStoragesRoot(options: BootRemedyOptions): string {
  const homeDir = options.homedir ?? homedir()
  // The runtime tsconfig pins a minimal `process` shim (`{ cwd() }`); the
  // env mapping is read through this narrow structural cast instead of
  // widening that shim (a host-wide type change is out of scope here).
  const env =
    options.env ?? (process as unknown as { env?: Record<string, string | undefined> }).env ?? {}
  const fromEnv = env['DSH_HOME']
  const configured = options.home ?? (fromEnv !== undefined && fromEnv.trim().length > 0 ? fromEnv : undefined)
  const home = configured === undefined ? join(homeDir, '.dsh') : expandHome(configured, homeDir)
  return join(home, 'storages')
}

/**
 * Classify one error object: the storage stamp diagnosis, or the anchor
 * session that already exists.
 * @param value - the candidate error object.
 * @returns the diagnosis parts, or `undefined` when the shape is not ours.
 */
function diagnoseOne(
  value: unknown,
):
  | { store: string; kind: Exclude<StoreStampKind, 'anchor-conflict'>; rows?: number }
  | { kind: 'anchor-conflict'; sessionId: string }
  | undefined {
  const record = asRecord(value)
  if (record === undefined) return undefined
  if (record['name'] === 'SessionAlreadyExistsError') {
    const sessionId = record['sessionId']
    if (typeof sessionId !== 'string' || sessionId === '') return undefined
    return { kind: 'anchor-conflict', sessionId }
  }
  if (record['code'] !== 'SCHEMA_STAMP_MISSING') return undefined
  const details = asRecord(record['details'])
  const storeValue = details?.['store']
  const store = typeof storeValue === 'string' && storeValue !== '' ? storeValue : TEAM_DOMAIN_UNIT
  const rowsValue = details?.['rows']
  const rows = typeof rowsValue === 'number' && Number.isFinite(rowsValue) ? rowsValue : undefined
  const kind: StoreStampKind =
    details?.['problem'] === 'rows-without-stamp' || (rows !== undefined && rows > 0)
      ? 'content-without-stamp'
      : 'partial-create'
  return rows === undefined ? { store, kind } : { store, kind, rows }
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
export function diagnoseBootStoreFailure(
  error: unknown,
  options: BootRemedyOptions = {},
): BootStoreDiagnosis | undefined {
  const seen = new Set<unknown>()
  let current: unknown = error
  for (let depth = 0; depth < MAX_CAUSE_DEPTH && current !== undefined && current !== null; depth += 1) {
    if (seen.has(current)) break
    seen.add(current)
    const diagnosed = diagnoseOne(current)
    if (diagnosed !== undefined) {
      const storagesRoot = resolveStoragesRoot(options)
      // The unit is the domain, never the missing table: the repair is one
      // unit-wide file operation (which removes the partial stamp set).
      const unitPaths = [
        join(storagesRoot, TEAM_DOMAIN_UNIT),
        join(storagesRoot, `${TEAM_DOMAIN_UNIT}.json`),
      ]
      const [unitDir, legacyFile] = unitPaths as [string, string]
      if (diagnosed.kind === 'anchor-conflict') {
        // The unit is gone but the home's session store still holds the
        // anchor: the plugin refuses to shadow an existing durable session,
        // and repeating the start changes nothing. Name the two ways out.
        const sessionsRoot = join(dirname(storagesRoot), 'sessions')
        const remedy =
          `the Team data unit '${TEAM_DOMAIN_UNIT}' for this home is missing or empty, but the anchor session '${diagnosed.sessionId}' still exists under ${sessionsRoot}, so the host cannot recreate it. Restore the unit from your copy or backup, or start with a fresh empty DSH_HOME. Do not delete the session store to work around this — it holds every conversation in this home.`
        return {
          store: diagnosed.sessionId,
          unit: TEAM_DOMAIN_UNIT,
          kind: diagnosed.kind,
          sessionId: diagnosed.sessionId,
          storagesRoot,
          unitPaths,
          remedy,
        }
      }
      const remedy =
        diagnosed.kind === 'partial-create'
          ? `the Team data unit '${TEAM_DOMAIN_UNIT}' is only partially initialized: the schema stamp for '${diagnosed.store}' is missing, so the host refuses to adopt it. If this home has never run a Team (the usual cause: an interrupted first start), delete ${unitDir} (and ${legacyFile}, if it exists) and start the host again — the unit is created empty and stamped on the next start. If a Team DID run in this home before, the unit can hold real rows: do not delete it — move it aside, keep a copy, and restore a backup if you have one.`
          : `the Team data unit '${TEAM_DOMAIN_UNIT}' contains ${diagnosed.rows === undefined ? 'existing rows' : `${String(diagnosed.rows)} row(s)`} in '${diagnosed.store}' but no schema stamp for it, so the host treats the unit as corruption and refuses to open it. Do NOT delete it: that loses the rows and leaves the anchor session behind, which makes the next start fail too. Move ${unitDir} aside (keep a copy), restore a backup if you have one, then start the host again.`
      return {
        store: diagnosed.store,
        unit: TEAM_DOMAIN_UNIT,
        kind: diagnosed.kind,
        storagesRoot,
        unitPaths,
        remedy,
      }
    }
    current = asRecord(current)?.['cause']
  }
  return undefined
}
