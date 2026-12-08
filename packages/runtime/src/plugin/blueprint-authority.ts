/**
 * BlueprintAuthority — the live per-host authority over every Blueprint
 * identity the runtime can see (issue #2 blueprint-loading parallel
 * repair, plan BP4).
 *
 * The authority is the single owner of the LIVE union:
 *
 *   1. the FROZEN registry rows (TeamDomain `blueprint_registry` store —
 *      immutable, authoritative for their `(blueprintId, revision)`);
 *   2. the SAVED sources of the `blueprintDir` (the stateless filesystem
 *      index, plan BP3 — mutable, rescan-per-request);
 *   3. the INLINE bootstrap anchor (`config.blueprintSource` — the
 *      bootstrap/compatibility source, required, parsed once at
 *      construction; mutable in the catalog sense but constant per host).
 *
 * Every method call observes the CURRENT state (no install-lifetime
 * snapshot, no cache): a saved source added after boot is listed on the
 * next call; a deleted mutable source disappears (a frozen revision never
 * does — the registry row keeps it resolvable after deletion, plan §7.3).
 *
 * Resolve precedence (plan §8, frozen):
 *
 *   registry contains id@rev
 *       => strong-parse the registry row's stored SOURCE TEXT
 *       => the parsed contentHash MUST equal the row's contentHash
 *          (row integrity — a tampered row fails loudly)
 *       => return the frozen Blueprint
 *   else
 *       => read the CURRENT mutable source (bootstrap anchor or the single
 *          saved file with that identity — fresh read, never cached)
 *       => strong `parseBlueprint()`
 *       => return
 *
 * `freezeSnapshot(ref)` (the BP6 barrier's port):
 *
 *   registry row exists + same contentHash  => idempotent success (no-op)
 *   registry row exists + different hash    => fail loud
 *       `TEAM_BLUEPRINT_REVISION_FROZEN` (a frozen revision is immutable —
 *       publish a NEW revision)
 *   registry row absent
 *       => RE-RESOLVE the current mutable source NOW (fresh read + strong
 *          parse) — the TOCTOU fence (plan §8): if the file changed between
 *          the `team.create` resolve and this freeze, the freshly parsed
 *          hash disagrees with `ref.contentHash` and the freeze fails loud
 *          `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH` instead of freezing other
 *          content
 *       => append the registry row with the exact source text that was
 *          parsed (the registry, not the disk, is the authority of a
 *          frozen revision — a later deletion of the file cannot orphan a
 *          bound TeamSession)
 *
 * Identity-level scanning only (plan §7.4): listing NEVER strong-parses
 * saved sources (one logically broken saved Blueprint must not take down
 * the catalog — it is listed by identity and fails only when RESOLVED);
 * a saved file whose IDENTITY itself is unusable (broken YAML, missing id)
 * carries no identity and is absent from the listing, like any
 * non-Blueprint file. SHADOW precedence (plan §7.3 registry-wins, extended
 * to the pinned anchor — the RED-1 contract): a saved file carrying the
 * same identity as a frozen registry row OR the bootstrap anchor is
 * shadowed (listed once, under the shadowing source — a saved copy of the
 * anchor is NOT a duplicate); only two plain SAVED sources with the same
 * `(blueprintId, revision)` fail loud `TEAM_BLUEPRINT_REVISION_DUPLICATE`.
 *
 * Strong-parse failures are translated into the plugin vocabulary
 * `TEAM_BLUEPRINT_SOURCE_INVALID` (issue #839): the source was FOUND and READ,
 * its DOCUMENT is broken — the operator repairs the file, not the request. The
 * original domain code and details ride under `detail` (`domainCode`, plus the
 * parser's own keys and `sourceName`). A requested identity the catalog does
 * not carry is `TEAM_BLUEPRINT_NOT_FOUND`; a genuinely unreadable file keeps
 * `TEAM_BLUEPRINT_FILE_UNREADABLE`. I/O, duplicate, integrity and fence
 * failures are `TeamPluginError` with the closed `TEAM_BLUEPRINT_*` codes.
 *
 * @module @dsh-agent-team/runtime/src/plugin/blueprint-authority
 */

import {
  BLUEPRINT_VERSION_REFUSAL_CODES,
  declaredBlueprintSchemaVersion,
  inspectBlueprintSource,
  RETIRED_BLUEPRINT_DOCUMENT_VERSIONS,
  SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS,
  compareBlueprintRevisions,
  parseBlueprint,
  toBlueprintSnapshotRef,
} from '../../../domain/blueprint/src/index.js'
import type { TeamBlueprint } from '../../../domain/blueprint/src/index.js'
import {
  parseBlueprintId,
  parseBlueprintRevision,
  TeamContractError,
} from '../../../contracts/src/index.js'
import type { BlueprintSnapshotRef } from '../../../contracts/src/index.js'

import { TeamPluginError } from './types.js'
import type { BlueprintSourceIndex } from './blueprint-source-index.js'

/**
 * The registry seam the authority crosses (structural): the production
 * implementation is the storage `BlueprintRegistryRepository` (plan BP2);
 * tests may substitute an in-memory row store. The row view carries the
 * stored SOURCE TEXT (the runtime authority of a frozen revision, not just
 * the hash).
 *
 * THE ROW STAMP IS DELIBERATELY ABSENT. A `BlueprintRegistryRecord` also carries
 * `schemaVersion`, and that number is the TeamDomain **L3 row stamp**
 * (`TEAM_DOMAIN_SCHEMA_VERSION`, stamped at
 * `packages/storage/schema/blueprint-registry.ts:106` and validated at `:133` as
 * "the TeamDomain schema version that shaped the row") — it says which storage
 * shape wrote the row, and nothing whatever about the Blueprint document inside
 * it. Carrying it into this view under the name `schemaVersion` is what made
 * finding F1 possible: the listing read it as the document version, so every
 * frozen row reported the domain stamp (2) as its Blueprint version, and after
 * the v3-only cutover every frozen row would be advertised as a retired
 * document. Two versions need two names, so the row's version of the story stops
 * at the storage boundary: **the document version is read from the stored
 * document** ({@link documentVersionOfStoredSource}), and a row that cannot
 * answer that question reports no number rather than the wrong one.
 */
export interface BlueprintRegistryRecordView {
  readonly blueprintId: string
  readonly revision: string
  readonly contentHash: string
  /** The immutable source text the row was frozen from. */
  readonly source: string
  readonly frozenAt: string
}

export interface BlueprintRegistryPort {
  get(blueprintId: string, revision: string): BlueprintRegistryRecordView | undefined
  list(): readonly BlueprintRegistryRecordView[]
  freeze(input: {
    readonly blueprintId: string
    readonly revision: string
    readonly contentHash: string
    readonly source: string
    readonly frozenAt: string
  }): Promise<BlueprintRegistryRecordView>
}

/** Where one current identity comes from (the listing never needs more). */
export type BlueprintIdentityOrigin = 'frozen' | 'bootstrap' | 'saved'

/**
 * One current identity (plan §8 `listIdentities`). For frozen and
 * bootstrap identities the `contentHash` is known (the registry row / the
 * strong-parsed anchor); for a MUTABLE saved source it is unknown until a
 * strong parse (plan §7.4 — the listing must not strong-parse the whole
 * catalog).
 */
export interface BlueprintIdentity {
  readonly blueprintId: string
  readonly revision: string
  readonly contentHash?: string
  readonly origin: BlueprintIdentityOrigin
  /** The saved file name (present for `origin: 'saved'` only). */
  readonly sourceFile?: string
  /**
   * The DOCUMENT version this identity's document declares — read out of the
   * document itself, and from nothing else: the inspector for a saved source or
   * a frozen row's stored text, the strong parse for the bootstrap anchor. A
   * storage row's L3 stamp is NOT an answer to this question and is not reachable
   * from {@link BlueprintRegistryRecordView} (see the note there — that
   * conflation is finding F1).
   *
   * ABSENT means UNKNOWABLE, not default: the only way to have no number here is
   * a document whose frontmatter cannot be read at all (a corrupt frozen row).
   * Such an identity is still listed — the row is durable and a bound Team must
   * not lose its entry — but the surface says "unknown" instead of inventing a
   * number an operator could act on, and its `migrationState` is `unreadable`,
   * never `current`.
   */
  readonly schemaVersion?: number
  /**
   * Whether this document's version runs here, is owed a migration, or cannot be
   * read at all — see {@link BlueprintVersionState}. LISTED here whatever it says
   * (a readable identity is listable, and the migration backlog is only a backlog
   * while it is visible); refused at `resolve()` by the same value, under the
   * matching one of A1-21's two names.
   *
   * `schemaVersion` beside it is not a second answer to the same question: the
   * state is WHICH situation this is, the version is the number the operator
   * types into the migration. A document with no readable identity at all is not
   * listable (the inspector's `rejected`) and so never carries either field; a
   * document whose identity is known but whose version cannot be read is listed
   * with the state and WITHOUT the number, because an unknown version and version
   * 2 are different facts and only one of them can be acted on.
   */
  readonly migrationState: BlueprintVersionState
}

/**
 * The narrow live authority (plan §8). Every call queries the current
 * state; `freezeSnapshot` is the durable append (the only write path).
 */
export interface BlueprintAuthority {
  /**
   * The current union of identities (frozen registry rows + saved source
   * identities + the bootstrap anchor), sorted by blueprintId then the
   * catalog revision order. A saved file duplicating a frozen row or the
   * bootstrap anchor is shadowed (listed under the shadowing source); two
   * saved files with the same identity fail loud.
   * @throws `TEAM_BLUEPRINT_REVISION_DUPLICATE` for two saved sources
   *   with the same `(blueprintId, revision)`; `TEAM_BLUEPRINT_DIR_UNREADABLE`
   *   when the configured directory scan fails.
   */
  listIdentities(): readonly BlueprintIdentity[]
  /**
   * Resolve one exact `(blueprintId, revision)` — registry precedence,
   * then the current mutable source.
   * @param blueprintId - the id (grammar-validated).
   * @param revision - the revision; OMIT for the latest under the catalog
   *   order (the live `resolveLatest`).
   * @throws `TEAM_BLUEPRINT_NOT_FOUND` when the catalog carries no such
   *   identity (issue #839 — a well-formed request naming a thing that does
   *   not exist); `TEAM_BLUEPRINT_SOURCE_INVALID` for a found-and-readable
   *   source whose document does not strong-parse (the original domain code
   *   and details under `detail`); `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH` for a
   *   registry-row integrity break; `TEAM_BLUEPRINT_FILE_UNREADABLE` for a
   *   vanished file (I/O, never widened by the content code).
   */
  resolve(blueprintId: string, revision?: string): TeamBlueprint
  /**
   * Resolve and VERIFY a snapshot ref: the freshly parsed contentHash must
   * equal `ref.contentHash` (the read-path TOCTOU guard).
   * @throws `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH` with both hashes on a
   *   mismatch; otherwise as {@link resolve}.
   */
  resolveSnapshot(ref: BlueprintSnapshotRef): TeamBlueprint
  /**
   * The freeze barrier's port (plan §8 freezeSnapshot): idempotent for an
   * already-frozen same-hash identity; loud for a different-hash frozen
   * identity; re-resolves the current mutable source (TOCTOU fence) and
   * appends the registry row with the exact parsed source text otherwise.
   * @throws `TEAM_BLUEPRINT_REVISION_FROZEN` / `TEAM_BLUEPRINT_SNAPSHOT_MISMATCH`
   *   (both hashes in `detail`); the registry's own typed error when the
   *   append races another freeze landing between the pre-read and the
   *   durable put.
   */
  freezeSnapshot(ref: BlueprintSnapshotRef): Promise<void>
}

export interface CreateBlueprintAuthorityOptions {
  /**
   * The INLINE bootstrap anchor source (required, the strong parse runs at
   * construction — a broken anchor fails host construction loud, exactly
   * like today's root does).
   */
  readonly bootstrapSource: string
  /** The stateless saved-source index (plan BP3; disabled when no dir). */
  readonly sourceIndex: BlueprintSourceIndex
  /** The durable registry seam (the TeamDomain `blueprint_registry` row). */
  readonly registry: BlueprintRegistryPort
  /** The `frozenAt` clock (injectable for deterministic tests). */
  readonly now?: () => string
}

const identityKey = (blueprintId: string, revision: string): string => `${blueprintId}@${revision}`

/**
 * Strong-parse with the static catalog's source-name annotation, translated
 * into the PLUGIN vocabulary (issue #839).
 *
 * The authority FOUND and READ this source (a saved file, a frozen registry
 * row, or the anchored bootstrap text); only its CONTENT failed to become a
 * `TeamBlueprint`. That is a different operator action from "your request
 * named a blueprint that does not exist", so the domain parser's
 * `MALFORMED_DTO` must not be the wire answer: the failure becomes
 * `TEAM_BLUEPRINT_SOURCE_INVALID`, which is a closed, path-free plugin code.
 * The original domain code and its details are preserved under `domainCode`
 * and the same detail keys, so nothing diagnostic is lost.
 *
 * ONLY a `TeamContractError` from `parseBlueprint` is translated; any other
 * throw (a programming error, a non-Error) propagates untouched.
 */
function parseNamedSource(text: string, name: string): TeamBlueprint {
  try {
    return parseBlueprint(text)
  } catch (error) {
    if (error instanceof TeamContractError) {
      throw new TeamPluginError(
        'TEAM_BLUEPRINT_SOURCE_INVALID',
        `${error.message} (source: ${name})`,
        {
          ...(error.details ?? {}),
          domainCode: error.code,
          sourceName: name,
        },
      )
    }
    throw error
  }
}

/**
 * The state of the INLINE bootstrap anchor, classified WITHOUT throwing
 * (A4-PR7 Task 7.2, ADR A1-20(c): "an operator who cannot boot cannot migrate
 * anything").
 *
 * THE ONE BRIGHT LINE: **a document this build cannot run because of its VERSION
 * never kills the host; a document that is not a document at all still does.** A
 * retired anchor is the operator's backlog — the host must come up, show the
 * anchor as `migration-required`, and refuse by name every Team bound to it. A
 * YAML-syntax anchor is a misconfigured plugin row: no migration exists for it,
 * the fail-closed construction throw stays, and silently booting such a host
 * would leave every anchor consumer holding a value nobody parsed.
 */
export type BlueprintAnchorState =
  | { readonly status: 'runnable'; readonly blueprint: TeamBlueprint }
  | {
      readonly status: 'refused'
      /** The typed refusal every start path on this anchor owes (A1-21). */
      readonly code: string
      /** The operator-facing headline (names the fault and the action). */
      readonly headline: string
      /** A DEFINED-and-retired anchor: the operator's migration backlog. */
      readonly migrationState: 'migration-required'
      /** The version the migration starts FROM — always readable on this arm. */
      readonly schemaVersion: number
      /**
       * The anchor's own identity. The inspector read it BEFORE it judged the
       * version (Task 7.1's ordering), which is exactly why a document this build
       * will not run can still be LISTED — and why this arm, and only this arm,
       * has something to list.
       */
      readonly identity: { readonly blueprintId: string; readonly revision: string }
    }
  | {
      readonly status: 'refused'
      readonly code: string
      readonly headline: string
      /**
       * A version this product never defined. NO identity and NO version field
       * here, and that is the point: the inspector hands out no identity for a
       * version it cannot name, so there is nothing to list and no migration to
       * advertise. These two refusals were ONE refused shape with optional
       * `identity?`/`schemaVersion?`, which is how a renderer came to print
       * "listed in the catalog with migrationRequired=false" for the arm with
       * nothing to list — the fields were absent, the sentence was not. Making the
       * pair exist only on the arm that has them is what keeps that sentence from
       * being writable again.
       */
      readonly migrationState: 'unreadable'
    }

/**
 * Classify the inline bootstrap anchor without throwing on a version refusal.
 *
 * The strong parse is attempted only when the identity-level inspection says the
 * version is runnable; every other failure — bad YAML, a missing id, a
 * semantically broken document — propagates exactly as it does today, because
 * those are configuration faults and not migration states.
 */
export function classifyBlueprintAnchor(source: string): BlueprintAnchorState {
  const inspection = inspectBlueprintSource(source)
  if (inspection.status === 'migration-required') {
    const { identity } = inspection
    return {
      status: 'refused',
      code: BLUEPRINT_VERSION_REFUSAL_CODES.MIGRATION_REQUIRED,
      headline:
        `the bootstrap Blueprint ${identity.blueprintId}@${identity.revision} is a schema v${identity.schemaVersion} ` +
        `document; this build runs [${SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.join(', ')}]. The host boots and the catalog ` +
        `lists it with migrationState=migration-required; no Team bound to it can start until it is migrated`,
      schemaVersion: identity.schemaVersion,
      migrationState: 'migration-required',
      identity: { blueprintId: identity.blueprintId, revision: identity.revision },
    }
  }
  if (
    inspection.status === 'rejected' &&
    inspection.diagnostics.some((d) => d.reason === 'schemaVersion-unsupported')
  ) {
    // A version this build does not run and never defined (or a version field
    // that is not a positive integer). Degraded like a migration — because the
    // operator still needs a booting host to fix it — but NOT listed: there is
    // no migration to advertise, and the start refusal says which it is.
    return {
      status: 'refused',
      code: BLUEPRINT_VERSION_REFUSAL_CODES.SCHEMA_VERSION_UNSUPPORTED,
      headline:
        `the bootstrap Blueprint declares a schema version this build does not run; this build runs ` +
        `[${SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.join(', ')}]. The host boots degraded; no Team bound to it can start`,
      migrationState: 'unreadable',
    }
  }
  return { status: 'runnable', blueprint: parseNamedSourceOrThrow(source) }
}

/** The strong parse, unchanged, for every non-version outcome. */
function parseNamedSourceOrThrow(source: string): TeamBlueprint {
  return parseBlueprint(source)
}

/**
 * What THIS build says about a Blueprint document's declared version (A4-PR7
 * Ruling 1, ADR A1-21). Three values, because "this build will not run it" is TWO
 * different facts with two different operator actions:
 *
 *  - `current` — the version is in `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS`: the
 *    document runs, and nothing is owed to it;
 *  - `migration-required` — the version is in `RETIRED_BLUEPRINT_DOCUMENT_VERSIONS`:
 *    this product DEFINED that version, no longer runs it, and the document is the
 *    operator's to migrate. Listed, and refused at `resolve()` with
 *    `BLUEPRINT_MIGRATION_REQUIRED`;
 *  - `unreadable` — the version is in NEITHER set, so this build cannot tell the
 *    operator anything about that document's migration state, AND no migration is
 *    owed: there is nothing to run for a shape nobody defined. Listed (its identity
 *    is still readable) and refused at `resolve()` with
 *    `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`.
 *
 * WHY ONE VALUE AND NOT A BOOLEAN. The deleted `migrationRequired: boolean` had to
 * make `false` mean both "current" and "cannot read that version", so a row on a
 * version nobody defined was advertised as CURRENT while `resolve()` refused it —
 * one component, one identity, two answers, and the surface an operator reads was
 * the wrong one. That is the absent-vs-unavailable fold this phase keeps meeting,
 * one layer up each time.
 *
 * The classification reads the DOMAIN's two derived sets and nothing else, never a
 * local `version < 3`: a threshold would be a second authority on which versions
 * exist, and it would start lying the day a version 4 is defined on the other side
 * of the package boundary.
 */
export type BlueprintVersionState = 'current' | 'migration-required' | 'unreadable'

/**
 * Classify one declared version against the domain's two derived sets: the whole
 * question, in one place, with no comparison operator in it.
 */
export function blueprintVersionStateOf(schemaVersion: number): BlueprintVersionState {
  if (SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.includes(schemaVersion)) return 'current'
  if (RETIRED_BLUEPRINT_DOCUMENT_VERSIONS.includes(schemaVersion)) return 'migration-required'
  return 'unreadable'
}

/**
 * What one stored blueprint document says about its OWN version, and what this
 * build therefore owes it. `schemaVersion` is present exactly when the document
 * declared one; `migrationState: 'unreadable'` without a number is the one arm
 * where the question has no answer, and it is the only arm with no number to
 * report.
 */
export type BlueprintDocumentVersion =
  | {
      readonly schemaVersion: number
      readonly migrationState: BlueprintVersionState
    }
  | { readonly schemaVersion?: undefined; readonly migrationState: 'unreadable' }

/**
 * THE ONE SOURCE OF THE DOCUMENT VERSION FOR TEXT THAT IS NOT BEING
 * STRONG-PARSED: read the declared version out of the document, then ask the
 * domain what it makes of that number.
 *
 * This is what a frozen registry row's version question is answered with. The row
 * is the durable authority for its bytes — it stores the immutable source text —
 * so the row can state its document's version exactly the way a saved source can:
 * by being read. What it may not do is answer with the L3 stamp on its own header
 * (`TEAM_DOMAIN_SCHEMA_VERSION`), which describes the storage shape and is `2`
 * whether the document inside is v1, v2, v3, or unreadable — that is finding F1,
 * and after the v3-only cutover it would make a host report its OWN frozen anchor
 * as a retired document and refuse it at the start boundary.
 *
 * `declaredBlueprintSchemaVersion` never throws for content (it is the identity
 * read), so a corrupt stored source costs one classified `unreadable` and takes
 * nothing down with it.
 */
function documentVersionOfStoredSource(source: string): BlueprintDocumentVersion {
  const declared = declaredBlueprintSchemaVersion(source)
  if (declared === undefined) return { migrationState: 'unreadable' }
  return { schemaVersion: declared, migrationState: blueprintVersionStateOf(declared) }
}

/**
 * The version refusal a resolve/start path owes a document it can name but will
 * not run (ADR A1-21). Two arms, two typed names, because the two operator
 * actions are not the same task:
 *
 *  - a version this product DEFINED and retired → `BLUEPRINT_MIGRATION_REQUIRED`
 *    (the document is the operator's; run the migration);
 *  - a version it never defined → `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED` (there
 *    is no migration for a shape nobody knows).
 *
 * The order is the contract, not an optimisation. The identity's own
 * `migrationState` is asked FIRST: that state is what this same build just
 * advertised on `listIdentities()` and on the Remote catalog, so a resolve that
 * answered "unsupported" (or "not found") for an identity its own catalog calls a
 * migration would contradict the surface the operator was told to trust — and the
 * state is also the only arm that can know (a saved source is classified by the
 * inspector, which consults the version sets; a frozen row by those sets
 * directly). Only when the state is not `migration-required` does the version
 * itself decide: supported → no refusal, and anything else is `unreadable`: a
 * version neither runnable nor retired, i.e. one this product never defined.
 *
 * A supported version returns `undefined`: this function only ever names a
 * refusal, and "no refusal" is not a third answer.
 */
function versionRefusalOf(
  identity: BlueprintIdentity,
): { readonly code: string; readonly headline: string } | undefined {
  const supported = SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.join(', ')
  if (identity.migrationState === 'migration-required') {
    return {
      code: BLUEPRINT_VERSION_REFUSAL_CODES.MIGRATION_REQUIRED,
      headline:
        `Blueprint ${identity.blueprintId}@${identity.revision} is ${documentPhrase(identity)}; ` +
        `this build runs [${supported}]. It is listed in the catalog with migrationState=migration-required — ` +
        `migrate it (the v3 document requires a teamHardEnvelope authority document) and it will start`,
    }
  }
  if (
    identity.schemaVersion !== undefined &&
    SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS.includes(identity.schemaVersion)
  ) {
    return undefined
  }
  return {
    code: BLUEPRINT_VERSION_REFUSAL_CODES.SCHEMA_VERSION_UNSUPPORTED,
    headline:
      `Blueprint ${identity.blueprintId}@${identity.revision} declares ${versionPhrase(identity)}, ` +
      `a version this build never defined; this build runs [${supported}]`,
  }
}

/**
 * The version half of a refusal sentence, spelled from what is ACTUALLY KNOWN.
 * An absent `schemaVersion` means the document itself could not be read, and the
 * refusal has to say that rather than print `schema vundefined`: an operator
 * reads a number off a refusal and types it into a migration, and there is no
 * migration for a document whose version nobody can read.
 */
function versionPhrase(identity: BlueprintIdentity): string {
  return identity.schemaVersion === undefined
    ? 'a version this build cannot read from the document'
    : `schema v${String(identity.schemaVersion)}`
}

/** The same fact as a noun phrase, for the sentence that names the document. */
function documentPhrase(identity: BlueprintIdentity): string {
  return identity.schemaVersion === undefined
    ? 'a document whose version this build cannot read'
    : `a schema v${String(identity.schemaVersion)} document`
}

/**
 * Create the live authority over the frozen registry, the saved sources
 * and the bootstrap anchor.
 * @throws `TeamContractError` (the strong parser's own) when the bootstrap
 *   anchor source does not strong-parse (host construction is fail-closed).
 */
export function createBlueprintAuthority(options: CreateBlueprintAuthorityOptions): BlueprintAuthority {
  const now = options.now ?? (() => new Date().toISOString())
  const sourceIndex = options.sourceIndex
  const registry = options.registry

  // The bootstrap anchor: the one strong parse at construction (the inline
  // source is constant per host — today's root already parses it once per
  // construction).
  //
  // A4-PR7 Task 7.2 (A1-20(c)): that parse is now CONDITIONALLY non-fatal. A
  // VERSION refusal degrades the host instead of killing it — the catalog still
  // shows the anchor (as `migration-required`, when it has an identity), and
  // every Team bound to it is refused by name at start. Any other failure is a
  // configuration fault and still throws here, exactly as before;
  // `classifyBlueprintAnchor` owns that line and nothing here re-derives it.
  const anchor = classifyBlueprintAnchor(options.bootstrapSource)
  const bootstrap: TeamBlueprint | undefined =
    anchor.status === 'runnable' ? anchor.blueprint : undefined
  const bootstrapRef =
    bootstrap === undefined ? undefined : toBlueprintSnapshotRef(bootstrap)

  /**
   * R175 (issue #841 residual) — the saved sources whose IDENTITY could not be
   * read at all, reported at most once per (file name, closed reason).
   *
   * Plan §7.4 keeps these out of the catalog: no identity means there is
   * nothing to list, and that boundary is deliberate (it is why `{{{` is not a
   * row). But the boundary was SILENT: the inspector's own diagnostics were
   * computed and then thrown away, so an operator whose file vanished from the
   * catalog had no surface anywhere — not the list, not a log line, not the
   * boot output — to learn that the file was skipped rather than accepted.
   * A warning is not a listing (the catalog result shape and its protocol
   * version are untouched); it is the ONE place the skipped file can name
   * itself, and the key is content-independent by design: the same broken file
   * read on every `catalog.list` must not flood the log.
   */
  const reportedUnidentifiableSources = new Set<string>()
  const reportUnidentifiableSource = (
    name: string,
    diagnostics: readonly { readonly reason: string; readonly message: string }[],
  ): void => {
    const first = diagnostics[0]
    const reason = first?.reason ?? 'unidentified'
    const key = `${name}\u0000${reason}`
    if (reportedUnidentifiableSources.has(key)) return
    reportedUnidentifiableSources.add(key)
    console.warn(
      `[dsh-agent-team] blueprint source '${name}' is NOT listed in the catalog: ` +
        `its identity cannot be read (${reason}: ${first?.message ?? 'no diagnostic'}) — ` +
        'plan §7.4 keeps identity-less sources out of the list; fix or delete the file. ' +
        'This warning is printed once per file and reason.',
    )
  }

  /**
   * The current identity union (fresh scan). Frozen rows first (they win
   * over any disk file of the same identity), then the bootstrap anchor,
   * then the saved files in the index's stable name order.
   */
  const scanIdentities = (): ReadonlyMap<string, BlueprintIdentity> => {
    const map = new Map<string, BlueprintIdentity>()

    for (const row of registry.list()) {
      // THE ROW IS THE AUTHORITY FOR ITS BYTES, NOT FOR A VERSION NUMBER. The
      // identity and the content hash come off the row (that is what a durable
      // registry row knows); the version comes out of the document the row
      // stores, exactly as it does for a saved source, because a row stamped by
      // the storage L3 discipline would otherwise answer the operator's question
      // "which version is this Blueprint?" with the storage shape's number — and
      // the freeze-shadowing below means that answer would then REPLACE the true
      // one the same Blueprint gave while it was still a saved file (finding F1,
      // measured live: the same v3 document listed 3 from disk and 2 once frozen).
      const version = documentVersionOfStoredSource(row.source)
      map.set(identityKey(row.blueprintId, row.revision), {
        blueprintId: row.blueprintId,
        revision: row.revision,
        contentHash: row.contentHash,
        origin: 'frozen',
        ...(version.schemaVersion === undefined ? {} : { schemaVersion: version.schemaVersion }),
        migrationState: version.migrationState,
      })
    }

    // The anchor arm. Runnable → the parsed identity, unchanged. Refused and
    // RETIRED → STILL listed, from the identity the inspector read before it
    // judged the version: this is the line that makes "the migration surface
    // still sees it" true for the host's own document, and without it the
    // operator's own Blueprint is the one entry the catalog cannot show. Refused
    // and UNIDENTIFIED (a version nobody defined) → not listed, because there is
    // no migration to advertise; the typed start refusal carries that instead.
    if (bootstrap !== undefined) {
      const bKey = identityKey(bootstrap.blueprintId, bootstrap.revision)
      if (!map.has(bKey)) {
        map.set(bKey, {
          blueprintId: bootstrap.blueprintId,
          revision: bootstrap.revision,
          ...(bootstrapRef !== undefined ? { contentHash: bootstrapRef.contentHash } : {}),
          origin: 'bootstrap',
          schemaVersion: bootstrap.schemaVersion,
          migrationState: blueprintVersionStateOf(bootstrap.schemaVersion),
        })
      }
    } else if (anchor.status === 'refused' && anchor.migrationState === 'migration-required') {
      const bKey = identityKey(anchor.identity.blueprintId, anchor.identity.revision)
      if (!map.has(bKey)) {
        map.set(bKey, {
          blueprintId: anchor.identity.blueprintId,
          revision: anchor.identity.revision,
          origin: 'bootstrap',
          schemaVersion: anchor.schemaVersion,
          migrationState: anchor.migrationState,
        })
      }
    }

    for (const name of sourceIndex.listSourceFiles()) {
      const inspection = sourceIndex.inspectSource(name)
      // ONLY `rejected` is dropped (plan §7.4: no identity → nothing to list).
      // `migration-required` is KEPT, and keeping it is Task 7.1's whole point:
      // before this line the two states were one `rejected`, so a Blueprint the
      // operator still has to migrate disappeared from `listIdentities` and from
      // the v8 catalog — the removal made the cutover look finished and left the
      // affected Team with no discoverable cause.
      //
      // R175 (issue #841 residual): the drop stays, but it is no longer SILENT —
      // the inspector's own closed diagnostics name the file and the reason in
      // the host log, once per (file, reason). A silently skipped file is the
      // user-visible half of "the catalog does not show my blueprint", and plan
      // §7.4 governs LISTING, not whether the operator may learn why.
      if (inspection.status === 'rejected') {
        reportUnidentifiableSource(name, inspection.diagnostics)
        continue
      }
      const { blueprintId, revision, schemaVersion } = inspection.identity
      const key = identityKey(blueprintId, revision)
      const existing = map.get(key)
      if (existing !== undefined) {
        // SHADOW, not a duplicate: the frozen registry row AND the pinned
        // bootstrap anchor (the row's pinned source) both WIN over a disk
        // file of the same identity (plan §7.3 registry-wins, extended to
        // the anchor — the RED-1 contract: a saved copy of the anchor is
        // listed once, under the anchor). Only two plain SAVED sources
        // with the same identity are the loud duplicate.
        if (existing.origin === 'frozen' || existing.origin === 'bootstrap') continue
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_REVISION_DUPLICATE',
          `two mutable Blueprint sources declare the same (blueprintId, revision): ${key} (existing saved source '${existing.sourceFile}', incoming saved source '${name}') — delete or re-revision one of them`,
          {
            blueprintId,
            revision,
            reason: 'duplicate-mutable-source',
            existing: existing.sourceFile,
            incoming: name,
          },
        )
      }
      map.set(key, {
        blueprintId,
        revision,
        origin: 'saved',
        sourceFile: name,
        schemaVersion,
        // The STATUS is the classification, not the version: `ok` on a
        // supported version and `migration-required` on a retired one are read
        // from the same identity shape, and re-deriving it from
        // `RETIRED_BLUEPRINT_DOCUMENT_VERSIONS` here would put a second copy of
        // the rule where the inspector already answered. `rejected` never reaches
        // this line (the `continue` above drops it), so these two statuses are the
        // whole domain at this point — and the third state, `unreadable`, has no
        // listing to be wrong on, because an unreadable identity is never a row.
        migrationState: inspection.status === 'ok' ? 'current' : 'migration-required',
      })
    }

    return map
  }

  /** The latest revision of an id under the catalog order, or undefined. */
  const latestRevisionOf = (blueprintId: string): string | undefined => {
    const revisions: string[] = []
    for (const identity of scanIdentities().values()) {
      if (identity.blueprintId === blueprintId) revisions.push(identity.revision)
    }
    if (revisions.length === 0) return undefined
    revisions.sort(compareBlueprintRevisions)
    return revisions[revisions.length - 1]
  }

  const resolveExact = (rawId: string, rawRevision: string): TeamBlueprint => {
    const blueprintId = parseBlueprintId(rawId)
    const revision = parseBlueprintRevision(rawRevision)
    const key = identityKey(blueprintId, revision)
    const identity = scanIdentities().get(key)
    if (identity === undefined) {
      // Issue #839: the request is well-formed (both parts already passed the
      // grammar fences) and the catalog simply has no such identity. The
      // plugin vocabulary names that condition, so the wire no longer reports
      // it as a malformed DTO. Message text is the static catalog's established
      // wording, preserved verbatim for callers that assert on it.
      throw new TeamPluginError(
        'TEAM_BLUEPRINT_NOT_FOUND',
        `blueprint not found in catalog: ${blueprintId}`,
        { blueprintId, reason: 'blueprint-not-found' },
      )
    }
    // The version gate runs BEFORE any source is read or strong-parsed, and
    // before the origin branches: a retired document is refused the same way
    // whether it came off disk, out of the registry, or from the pinned anchor.
    // `parseBlueprint` would refuse it too (the same switch governs its set), but
    // with the domain's generic "this document cannot be read" diagnosis —
    // exactly the wording A1-21 forbids here, because the document reads
    // perfectly well and what it needs is a migration. Refusing on the IDENTITY
    // also means no retired source text is ever parsed, hashed, or handed to a
    // snapshot ref on the way to saying no.
    const refusal = versionRefusalOf(identity)
    if (refusal !== undefined) {
      throw new TeamPluginError(refusal.code, refusal.headline, {
        blueprintId,
        revision,
        // Absent, not `undefined`, when the document could not be read: a detail
        // bag an operator or a log reader inspects must not distinguish "no
        // version" from "version undefined" by the presence of a key.
        ...(identity.schemaVersion === undefined ? {} : { schemaVersion: identity.schemaVersion }),
        origin: identity.origin,
        migrationState: identity.migrationState,
        supportedVersions: [...SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS],
        ...(identity.sourceFile !== undefined ? { sourceFile: identity.sourceFile } : {}),
      })
    }
    if (identity.origin === 'frozen') {
      // Fresh row read (never a stale listing), then strong-parse the
      // stored source text; the hash MUST match the row (integrity).
      const row = registry.get(blueprintId, revision)
      if (row === undefined) {
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
          `frozen registry row vanished between scan and resolve: ${key}`,
          { blueprintId, revision, reason: 'registry-row-vanished' },
        )
      }
      const blueprint = parseNamedSource(row.source, `blueprint_registry:${key}`)
      if (blueprint.contentHash !== row.contentHash) {
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
          `frozen registry row integrity broken for ${key}: stored contentHash ${row.contentHash} does not match the stored source text's hash ${blueprint.contentHash}`,
          {
            blueprintId,
            revision,
            reason: 'registry-row-integrity',
            expectedContentHash: row.contentHash,
            foundContentHash: blueprint.contentHash,
          },
        )
      }
      return blueprint
    }
    if (identity.origin === 'bootstrap') {
      if (bootstrap === undefined) {
        // Unreachable by construction: an anchor this build cannot parse is
        // listed ONLY when it is retired, and the version gate above refuses
        // that identity before this arm is ever reached. It is written out
        // anyway because the function's contract is total — a degraded anchor
        // answers with its own typed name, never with `undefined` wearing a
        // `TeamBlueprint`.
        const fallback = versionRefusalOf(identity)
        throw new TeamPluginError(
          fallback?.code ?? BLUEPRINT_VERSION_REFUSAL_CODES.MIGRATION_REQUIRED,
          fallback?.headline ??
            `the bootstrap anchor cannot be resolved: this build cannot parse it and no migration applies`,
          {
            blueprintId,
            revision,
            origin: 'bootstrap',
            reason: 'bootstrap-anchor-refused',
            ...(anchor.status === 'refused' ? { code: anchor.code } : {}),
          },
        )
      }
      return bootstrap
    }
    const sourceFile = identity.sourceFile
    if (sourceFile === undefined) {
      throw new TeamPluginError(
        'TEAM_BLUEPRINT_FILE_UNREADABLE',
        `saved source identity lost its file name: ${key}`,
        { blueprintId, revision, reason: 'saved-identity-missing-file' },
      )
    }
    return parseNamedSource(sourceIndex.readSource(sourceFile), sourceFile)
  }

  const authority: BlueprintAuthority = {
    listIdentities: () => {
      const ids: BlueprintIdentity[] = []
      for (const identity of scanIdentities().values()) ids.push(identity)
      ids.sort((a, b) => {
        if (a.blueprintId !== b.blueprintId) return a.blueprintId < b.blueprintId ? -1 : 1
        return compareBlueprintRevisions(a.revision, b.revision)
      })
      return Object.freeze(ids)
    },

    resolve: (rawId, rawRevision?) => {
      const blueprintId = parseBlueprintId(rawId)
      if (rawRevision === undefined) {
        const latest = latestRevisionOf(blueprintId)
        if (latest === undefined) {
          // Same translation as `resolveExact` (issue #839): a well-formed id
          // with no revisions at all is a NOT-FOUND identity, not a malformed
          // DTO.
          throw new TeamPluginError(
            'TEAM_BLUEPRINT_NOT_FOUND',
            `blueprint not found in catalog: ${blueprintId}`,
            { blueprintId, reason: 'blueprint-not-found' },
          )
        }
        return resolveExact(blueprintId, latest)
      }
      return resolveExact(blueprintId, rawRevision)
    },

    resolveSnapshot: (ref) => {
      const blueprint = resolveExact(ref.blueprintId, ref.revision)
      if (blueprint.contentHash !== ref.contentHash) {
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
          `snapshot ref content mismatch for ${identityKey(ref.blueprintId, ref.revision)}: the ref carries ${ref.contentHash} but the current content parses to ${blueprint.contentHash} — re-resolve before using the ref`,
          {
            blueprintId: ref.blueprintId,
            revision: ref.revision,
            reason: 'snapshot-content-mismatch',
            expectedContentHash: ref.contentHash,
            foundContentHash: blueprint.contentHash,
          },
        )
      }
      return blueprint
    },

    freezeSnapshot: async (ref) => {
      const blueprintId = ref.blueprintId
      const revision = ref.revision
      const key = identityKey(blueprintId, revision)

      // A4-PR7 Task 7.2 — the same refusal in front of the same durable write.
      // A frozen row is the registry's promise that this content is a PUBLISHED
      // revision; freezing a document this build will not run would launder an
      // unmigrated Blueprint into "already migrated" — the exact lie the
      // migration surface of Task 7.1 exists to prevent. Read from the identity
      // scan (no strong parse), and read BEFORE the idempotency short-circuit
      // below, so a re-drive of an old freeze attempt cannot slip past on a
      // same-hash match either.
      const frozen = registry.get(blueprintId, revision)
      const listedNow = scanIdentities().get(key)
      if (listedNow !== undefined && listedNow.origin !== 'frozen') {
        const refusal = versionRefusalOf(listedNow)
        if (refusal !== undefined) {
          throw new TeamPluginError(refusal.code, refusal.headline, {
            blueprintId,
            revision,
            ...(listedNow.schemaVersion === undefined ? {} : { schemaVersion: listedNow.schemaVersion }),
            migrationState: listedNow.migrationState,
            reason: 'freeze-version-refused',
          })
        }
      } else if (frozen !== undefined) {
        // The same law as the listing, on the same bytes: the version a frozen row
        // is judged by is the version its stored document declares
        // (`documentVersionOfStoredSource`), never the L3 stamp on the row. A gate
        // that read the stamp would let the storage shape decide whether a
        // document can be published — and after the v3-only cutover it would
        // refuse every frozen revision on a stamp that says `2` while the document
        // inside says `3`.
        const version = documentVersionOfStoredSource(frozen.source)
        const refusal = versionRefusalOf({
          blueprintId,
          revision,
          origin: 'frozen',
          ...(version.schemaVersion === undefined ? {} : { schemaVersion: version.schemaVersion }),
          migrationState: version.migrationState,
        })
        if (refusal !== undefined) {
          throw new TeamPluginError(refusal.code, refusal.headline, {
            blueprintId,
            revision,
            ...(version.schemaVersion === undefined ? {} : { schemaVersion: version.schemaVersion }),
            migrationState: version.migrationState,
            reason: 'freeze-version-refused',
          })
        }
      }

      const existing = registry.get(blueprintId, revision)
      if (existing !== undefined) {
        if (existing.contentHash === ref.contentHash) return // idempotent
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_REVISION_FROZEN',
          `cannot freeze ${key} from different content: the revision is already frozen with contentHash ${existing.contentHash} (requested ${ref.contentHash}) — publish a NEW revision instead`,
          {
            blueprintId,
            revision,
            reason: 'blueprint-revision-frozen',
            expectedContentHash: ref.contentHash,
            foundContentHash: existing.contentHash,
          },
        )
      }

      // TOCTOU fence (plan §8): re-resolve the CURRENT mutable source NOW
      // (fresh read + strong parse). A file rewritten between the
      // team.create resolve and this freeze parses to a different hash and
      // the freeze fails — it never freezes other content.
      const identity = scanIdentities().get(key)
      if (identity === undefined || identity.origin === 'frozen') {
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
          `cannot freeze ${key}: no mutable source carries that identity`,
          { blueprintId, revision, reason: 'freeze-source-missing' },
        )
      }
      let sourceText: string
      let sourceName: string
      if (identity.origin === 'bootstrap') {
        sourceText = options.bootstrapSource
        sourceName = 'bootstrap anchor'
      } else {
        const sourceFile = identity.sourceFile
        if (sourceFile === undefined) {
          throw new TeamPluginError(
            'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
            `cannot freeze ${key}: the saved source identity lost its file name`,
            { blueprintId, revision, reason: 'freeze-source-missing-file' },
          )
        }
        sourceText = sourceIndex.readSource(sourceFile)
        sourceName = sourceFile
      }
      const blueprint = parseNamedSource(sourceText, sourceName)
      if (blueprint.contentHash !== ref.contentHash) {
        throw new TeamPluginError(
          'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
          `cannot freeze ${key}: the current source content parses to ${blueprint.contentHash} but the requested snapshot carries ${ref.contentHash} — the source changed after the snapshot was taken`,
          {
            blueprintId,
            revision,
            reason: 'freeze-source-changed',
            expectedContentHash: ref.contentHash,
            foundContentHash: blueprint.contentHash,
          },
        )
      }

      await registry.freeze({
        blueprintId,
        revision,
        contentHash: ref.contentHash,
        source: sourceText,
        frozenAt: now(),
      })
    },
  }
  return Object.freeze(authority)
}
