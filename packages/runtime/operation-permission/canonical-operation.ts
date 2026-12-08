/**
 * A2 (alpha.2, plan §7) — canonical operation + exact fingerprint.
 *
 * The CORE SECURITY BOUNDARY of alpha.2: turns one concrete tool call
 * (the pre-execute payload — tool name + losslessly-parsed, deep-frozen
 * arguments) into a {@link CanonicalOperation}:
 *
 * - the PRIMARY RESOURCE identity — for the file tools, the opaque
 *   canonical key of the target file from the INJECTED
 *   {@link PathTargetResolver} (the A5 adapter wraps the upstream public
 *   `ctx.fs.resolve(path, { cwd: sessionCwd, signal })` seam, plan §7.2);
 *   for the shell class (`bash` / `pwsh` — A2C-1), the tool itself
 *   (`{ kind: 'tool', key: <exact tool name> }` — tool-level only,
 *   plan §4/§5.2: `resource.kind = 'tool'`, `resource.key = exact tool
 *   name`, so `bash authority != pwsh authority`);
 * - the FINGERPRINT — `'sha256:' + sha256(canonicalJson(securityProjection))`
 *   over the per-tool security projection (plan §7.3/§7.4): deterministic,
 *   covering every security-relevant field, no timestamp, no random id,
 *   NO display string.
 *
 * What this module IS (and deliberately is NOT):
 *
 * - It IS pure: no `node:` imports, no upstream `@deepseek-ai/*` imports,
 *   no `process.cwd()`, no tool-execution internals — the resolver is
 *   injected per call, so the same module serves every backend and every
 *   session cwd, and unit tests use a deterministic fake resolver;
 * - it IS fail-closed (plan §7.5): any canonicalization failure throws a
 *   typed {@link OperationPermissionError} (`OPERATION_CANONICALIZATION_FAILED`
 *   + the closed `details.reason`) — it never resolves to a pass-through;
 * - it is NOT the resolver: it does not match policy rules (A3), does not
 *   scope allows (A4), and does not listen to `tools/pre-execute` (A5);
 * - it is NOT a path parser: it never interprets, normalizes, or
 *   case-folds the raw `file_path` — the resolver seam owns all path
 *   semantics, including every Windows concern (plan §7.6);
 * - it is NOT an argument validator for NON-security fields: unknown
 *   extra argument keys are ignored (the upstream tool schema is the
 *   authority at execution), while security-relevant fields are
 *   canonicalized with the TOOL'S OWN defaults and rejected fail-closed
 *   where the tool itself would reject the value (see the per-tool
 *   projections below).
 *
 * Per-tool security projections (plan §7.3; the fingerprint input —
 * `canonicalJson` = the contracts package' deterministic key-sorted
 * `canonicalJsonStringify`):
 *
 * - `read`          `{ tool, resourceKey, offset, limit }`
 *     A2C-5 (alpha.2 plan §8) — CONSERVATIVE window identity:
 *     `offset` = the tool's own defaulting (`parseReadArgs`): omitted
 *     → 1 (one-based; the pinned-upstream fixed default — recon
 *     confirmed on `a66e470204`), explicit N → N; `limit` = the
 *     EXPLICIT value only: omitted → **null** (the caller gave no
 *     limit — the projection carries the ABSENCE, never a substituted
 *     number), explicit N → N. Pre-A2C-5 the omission was canonicalized
 *     to the deployment constant 2000, so `read(file)` and
 *     `read(file, limit: 2000)` minted ONE fingerprint and a durable
 *     one-shot allow for one identity silently covered the other
 *     (the §8.1 pseudo-equivalence — the fingerprint's effect-identity
 *     was wrong for any deployment whose live `readLimit` cap is not
 *     2000). Post-A2C-5 the two calls mint DISTINCT fingerprints; even
 *     a deployment that happens to default to 2000 only loses a
 *     conservative reuse, never gains an authorization (plan §8.2).
 *     The upstream `readLimit` config default (2000 — `READ_LIMIT` in
 *     pinned `tool-fs` `read.ts`, configurable per deployment) is NOT
 *     read here: the fingerprint must stay deployment-independent
 *     (no live cap dependency, plan §8.3).
 *     A present-but-invalid offset/limit (not a positive integer — the
 *     tool would reject it) fails closed: there is no effective window.
 * - `read_image`    `{ tool, resourceKey }`
 * - `write`         `{ tool, resourceKey, contentHash }` — the content
 *     is HASHED (`'sha256:' + hex`), never persisted in the projection
 *     (plan §7.3). An empty `content` is legitimate (the tool writes an
 *     empty file) and is a distinct fingerprint from any other content.
 * - `edit`          `{ tool, resourceKey, oldHash, newHash, replaceAll }`
 *     — `old_string`/`new_string` hashed, `replace_all` defaulted to
 *     `false` (the tool's own default, `parseEditArgs`); the tool's own
 *     rejections are mirrored fail-closed (empty `old_string`,
 *     `old_string === new_string` — a guaranteed no-op the tool refuses).
 * - `lsp`           `{ tool, resourceKey, operation, line, character }`
 *     — only the fields that change the LSP operation's meaning
 *     (plan §7.3): the closed `operation` enum (the upstream
 *     `tool-lsp` four) and the RAW one-based model coordinates (the
 *     tool's one-based→zero-based conversion is bijective, so the model
 *     coordinates fully determine the operation). Missing/non-positive-
 *     integer coordinates and unknown operations fail closed (the tool
 *     would reject them).
 * - the shell class — `bash` / `pwsh` (A2C-1: the pinned-upstream
 *   standard preset exposes `bash` on POSIX and `pwsh` on Windows, and
 *   `tool-pwsh`'s execution arguments are isomorphic to `tool-bash`'s,
 *   so BOTH canonicalize through the SAME
 *   {@link canonicalizeShellOperation} — the authority core carries ONE
 *   shell-class logic, never two drifting copies, plan §5.5)
 *   `{ tool, commandHash, workdir, runInBackground,
 *     timeoutMs, sandboxPermissions }` — the RESOURCE stays tool-level
 *   (plan §4/§5.2/§7.1: `{ kind: 'tool', key: <tool name> }` — the
 *   EXACT tool name, so the same command canonicalizes to DIFFERENT
 *   fingerprints for `bash` and `pwsh`: `bash authority != pwsh
 *   authority`), but the FINGERPRINT binds the command AND the
 *   execution effect (H2 P1-2 + H5 P1-B rulings, plan §7.4 "covering
 *   every security-relevant field"):
 *   - `tool` = the exact tool name (`'bash'` or `'pwsh'`) — the
 *     authority separator between the two shell tools;
 *   - `commandHash` = `'sha256:' + hex(sha256(command))` over the RAW
 *     command string — NO shell parsing, no normalization (the command
 *     is the security-relevant field for the shell class, so a durable
 *     approval is verifiable as "which shell payload was approved";
 *     before H2 the command was deliberately excluded and EVERY shell
 *     command shared one constant fingerprint — P1-2);
 *   - `workdir` = the CANONICAL KEY of `args.workdir ?? '.'` from the
 *     injected resolver (H5 — the resolver is consulted EXACTLY ONCE
 *     — for the workdir authority key; the resource stays tool-level,
 *     plan §3.2). The input is normalized with the tool's own
 *     defaulting: omitted ⇒ `'.'` (the session cwd), an
 *     empty/whitespace-only string ⇒ `'.'` (upstream
 *     `resolvePath(cwd, '')` = cwd — an empty-string workdir is
 *     EFFECTIVELY the session cwd), a non-string ⇒ fail closed
 *     (`<tool>-workdir-not-a-string`). The seam's cwd basis IS the
 *     session cwd (lazily read per call), so omitted ≡ explicit
 *     session-cwd and symlinked workdirs bind their REAL identity
 *     (the backend's realpath — the ideal property: same effective
 *     workdir ⇒ same key ⇒ same fingerprint);
 *   - `runInBackground` = `args.run_in_background ?? false` (detached
 *     `jobs.start` job vs foreground `ctx.shell.run` — a different
 *     execution effect; present-but-non-boolean fails closed:
 *     `<tool>-run-in-background-not-boolean`);
 *   - `timeoutMs` = `args.timeoutMs ?? null` — the EXPLICIT value
 *     only (NEVER a deployment default or the executor cap, plan
 *     §4.4); present-but-not-(finite number > 0) fails closed
 *     (`<tool>-timeout-ms-invalid` — mirrors the upstream
 *     `validateBashArgs` / `validatePwshArgs` check);
 *   - `sandboxPermissions` = `args.sandbox_permissions ?? null` — the
 *     requested mode string only (present-but-non-string fails closed:
 *     `<tool>-sandbox-permissions-not-a-string`); mode LEGALITY is the
 *     upstream authority at execution — the Team layer does not mint
 *     authority for a value upstream would reject (such a call never
 *     executes), and the `justification` pairing stays upstream's.
 *   `description`/`justification` are EXCLUDED from the projection
 *   (display/explanation metadata — the upstream's validation domain,
 *   plan §4.2/§4.5). A missing/non-string/whitespace-only command
 *   fails closed with the closed `<tool>-command-*` reasons (the
 *   upstream `tool-bash` `validateBashArgs` and `tool-pwsh`
 *   `validatePwshArgs` reject all three before executing — the reasons
 *   are per-tool-mirrored: `bash-*` / `pwsh-*`). WHY the effect-field
 *   validation is required (not defense-in-depth): the upstream
 *   materialization is lossless-JSON-only and the `tools/pre-execute`
 *   waterfall runs BEFORE any parameter-schema validation (the
 *   validators run INSIDE `execute`) — malformed effect-field types DO
 *   reach this module.
 *
 * Windows emphasis (plan §7.6): separator normalization, case semantics,
 * relative-vs-absolute, `..` traversal, and symlink/junction identity are
 * ALL owned by the resolver seam (the upstream backend's
 * `resolve()`/realpath behavior is the contract — see the real-backend
 * test). This module defines none of them itself.
 *
 * @module @dsh-agent-team/runtime/operation-permission/canonical-operation
 */

import { canonicalJsonStringify, toRemoteSafeDetail } from '../../contracts/src/index.js'
import type { RemoteSafeJsonValue, RemoteSafeRecord } from '../../contracts/src/index.js'
import { sha256Hex } from '../../domain/blueprint/src/index.js'
import { canonicalizationFailed } from './errors.js'
import type { CanonicalizationFailureReason } from './errors.js'
import {
  FILE_PERMISSION_TOOL_VALUES,
  PERMISSION_TOOL_VALUES,
  SHELL_PERMISSION_TOOL_VALUES,
} from './types.js'
import type {
  CanonicalOperation,
  FilePermissionTool,
  PermissionTool,
  PermissionToolClass,
  PathTargetResolver,
  ToolLevelPermissionTool,
} from './types.js'

/**
 * The `read` window identity constants (A2C-5, plan §8.2):
 * - `READ_OFFSET_DEFAULT = 1` — the pinned-upstream FIXED one-based
 *   default (`parseReadArgs`: `offset === undefined ? 1`); an omitted
 *   offset canonicalizes to 1 (the tool's own effective window start);
 * - `READ_LIMIT_DEFAULT = 2000` — the upstream `tool-fs` `readLimit`
 *   CONFIG DEFAULT (`READ_LIMIT` in pinned `tool-fs` `read.ts`,
 *   configurable per deployment). Since A2C-5 it is DOCUMENTATION ONLY
 *   for this module: an omitted `limit` canonicalizes to the null
 *   identity (the caller gave no limit — see the module header's read
 *   projection entry), and this constant is never substituted into the
 *   projection (the fingerprint must not depend on a deployment
 *   constant or a live cap, plan §8.2/§8.3). It stays exported (the
 *   A2 public surface + the a2 suite reference the upstream default).
 */
export const READ_OFFSET_DEFAULT = 1
export const READ_LIMIT_DEFAULT = 2000

/**
 * The closed `lsp` operation enum — the upstream `tool-lsp` tool's four
 * operations (mirrored verbatim; the tool's schema enum is the
 * authority).
 */
export const LSP_OPERATION_VALUES: readonly string[] = [
  'goToDefinition',
  'findReferences',
  'goToImplementation',
  'hover',
]

/** The fixed `bash` tool-level resource key/display (plan §4/§7.1). */
export const BASH_TOOL_RESOURCE_KEY = 'bash'

/**
 * A2C-1 — the closed shell-class tool-level resource keys
 * (`plan §5.2: resource.kind = 'tool'`, `resource.key = exact tool
 * name`): `{ bash: 'bash', pwsh: 'pwsh' }`. The tool name IS the
 * authority key, so `bash authority != pwsh authority` holds by
 * construction (two different keys, two different fingerprint
 * projections). Derived from the single
 * {@link SHELL_PERMISSION_TOOL_VALUES} list so the class cannot drift.
 */
export const SHELL_TOOL_RESOURCE_KEYS: Readonly<Record<ToolLevelPermissionTool, string>> = {
  bash: 'bash',
  pwsh: 'pwsh',
}

/** One canonicalization input: the pre-execute tool call + the injected seam. */
export interface CanonicalizeOperationInput {
  /** The tool name from the pre-execute payload (`exec.name`). */
  readonly name: string
  /**
   * The losslessly-parsed, deep-frozen arguments exactly as the tool
   * schema defines them (`exec.arguments` — e.g. `{ file_path, offset,
   * limit }` for `read`; the `command` string for `bash`).
   */
  readonly arguments: unknown
  /**
   * The injected path-resolution seam (plan §7.2) — the A5 adapter's
   * wrapper over `ctx.fs.resolve(path, { cwd: sessionCwd, signal })`.
   * Consulted for the file tools' primary resource, and — H5 — for the
   * `bash` workdir authority key (EXACTLY ONCE per bash operation, over
   * `args.workdir ?? '.'`; the resource stays tool-level, plan §3.2).
   * Never consulted for an unsupported tool.
   */
  readonly resolveTarget: PathTargetResolver
}

// ---------------------------------------------------------------------------
// Classification (plan §7.5: before any parameter resolution)
// ---------------------------------------------------------------------------

/**
 * Classify one tool name against the closed permission vocabulary
 * (plan §7.5). Pure and synchronous — the A5 adapter calls this FIRST
 * so an unsupported tool reaches `next()` WITHOUT entering the
 * parameter resolver.
 *
 * @param name - the tool name from the pre-execute payload.
 * @returns the closed three-way class (file / tool-level / unsupported).
 *   The tool-level class is the shell class (A2C-1: `bash` / `pwsh` —
 *   the single {@link SHELL_PERMISSION_TOOL_VALUES} membership is the
 *   only classification site for it).
 */
export function classifyPermissionTool(name: string): PermissionToolClass {
  if ((FILE_PERMISSION_TOOL_VALUES as readonly string[]).includes(name)) {
    return { kind: 'file', tool: name as FilePermissionTool }
  }
  if ((SHELL_PERMISSION_TOOL_VALUES as readonly string[]).includes(name)) {
    return { kind: 'tool-level', tool: name as ToolLevelPermissionTool }
  }
  return { kind: 'unsupported' }
}

/**
 * Whether the tool name is inside the closed permission vocabulary
 * (either class). Convenience predicate over {@link classifyPermissionTool}.
 * @param name - the tool name.
 * @returns true for the seven closed permission tools, false otherwise.
 */
export function isPermissionToolName(name: string): boolean {
  return (PERMISSION_TOOL_VALUES as readonly string[]).includes(name)
}

// ---------------------------------------------------------------------------
// Argument extraction (fail-closed on the security-relevant fields)
// ---------------------------------------------------------------------------

/** The arguments must be a plain object (the tool's JSON parameter record). */
function asArgumentRecord(tool: string, arguments_: unknown, reasonMissing: CanonicalizationFailureReason): Record<string, unknown> {
  if (typeof arguments_ !== 'object' || arguments_ === null || Array.isArray(arguments_)) {
    throw canonicalizationFailed(tool, reasonMissing, {
      valueType: toRemoteSafeDetail(typeof arguments_),
    })
  }
  return arguments_ as Record<string, unknown>
}

/**
 * Extract + validate the primary `file_path` of a file tool. Mirrors the
 * upstream tools' own checks (a missing/non-string/blank path is
 * rejected by every file tool before execution) — fail-closed here, so
 * a path the tool would never resolve is never authorized.
 */
function extractFilePath(tool: string, args: Record<string, unknown>): string {
  const value = args['file_path']
  if (value === undefined) {
    throw canonicalizationFailed(tool, 'file-path-missing')
  }
  if (typeof value !== 'string') {
    throw canonicalizationFailed(tool, 'file-path-not-a-string', {
      valueType: toRemoteSafeDetail(typeof value),
    })
  }
  if (value.trim().length === 0) {
    throw canonicalizationFailed(tool, 'file-path-empty')
  }
  return value
}

/** Positive-integer check (the upstream tools' `oneBased`/`parsePositiveInteger`). */
function isPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 1
}

/**
 * The `read` window identity MOVED (U6 PR2) to the FS family's pure
 * normalizer — `packages/tools/fs-family/src/read-normalizer.ts`
 * (`normalizeReadProjection`): the A2C-5 conservative identity (omitted
 * `offset` → 1; omitted `limit` → **null**, never the deployment constant;
 * present-but-invalid fails closed with the same closed reasons). The
 * `case 'read'` arm above calls it and computes the fingerprint from the
 * returned projection; the golden-vector gate pins the whole corpus
 * byte-identical against the pre-move recording.
 */

/** The `write` content (required string; an EMPTY string is legitimate). */
function extractWriteContent(tool: string, args: Record<string, unknown>): string {
  const value = args['content']
  if (value === undefined) {
    throw canonicalizationFailed(tool, 'write-content-missing')
  }
  if (typeof value !== 'string') {
    throw canonicalizationFailed(tool, 'write-content-not-a-string', {
      valueType: toRemoteSafeDetail(typeof value),
    })
  }
  return value
}

/** The `edit` strings + replaceAll (the tool's own validation, mirrored). */
function extractEditFields(tool: string, args: Record<string, unknown>): {
  oldString: string
  newString: string
  replaceAll: boolean
} {
  const oldString = args['old_string']
  const newString = args['new_string']
  if (oldString === undefined) {
    throw canonicalizationFailed(tool, 'edit-old-string-missing')
  }
  if (newString === undefined) {
    throw canonicalizationFailed(tool, 'edit-new-string-missing')
  }
  if (typeof oldString !== 'string' || typeof newString !== 'string') {
    throw canonicalizationFailed(tool, 'edit-string-not-a-string', {
      oldType: toRemoteSafeDetail(typeof oldString),
      newType: toRemoteSafeDetail(typeof newString),
    })
  }
  if (oldString.length === 0) {
    throw canonicalizationFailed(tool, 'edit-old-string-empty')
  }
  if (oldString === newString) {
    throw canonicalizationFailed(tool, 'edit-old-equals-new')
  }
  const replaceAll = args['replace_all']
  if (replaceAll !== undefined && typeof replaceAll !== 'boolean') {
    throw canonicalizationFailed(tool, 'edit-replace-all-not-boolean', {
      value: toRemoteSafeDetail(replaceAll),
    })
  }
  return { oldString, newString, replaceAll: replaceAll ?? false }
}

/**
 * The shell-class command + effect extraction MOVED (U6 PR3) to the PROCESS
 * family's pure normalizer — `packages/tools/process-family/src/
 * bash-normalizer.ts` (`normalizeShellProjection`): the opaque command
 * (required string, non-blank; hashed by the authority, never parsed here),
 * the workdir input normalization (omitted/blank → '.'), the explicit-only
 * `timeoutMs`, the boolean `run_in_background`, the requested-mode-string
 * `sandbox_permissions` — every closed `<tool>-…` reason and detail shape
 * carried verbatim. The `canonicalizeShellOperation` arm above calls it and
 * computes the fingerprint from the returned fields; the golden-vector gate
 * (`u6-pr3-shell-golden-vectors.test.ts`) pins the whole corpus
 * byte-identical against the pre-move recording.
 */

/** The `lsp` operation + raw one-based coordinates (the tool's validation, mirrored). */
function extractLspFields(tool: string, args: Record<string, unknown>): {
  operation: string
  line: number
  character: number
} {
  const operation = args['operation']
  if (operation === undefined) {
    throw canonicalizationFailed(tool, 'lsp-operation-missing')
  }
  if (typeof operation !== 'string' || !(LSP_OPERATION_VALUES as readonly string[]).includes(operation)) {
    throw canonicalizationFailed(tool, 'lsp-operation-unknown', {
      value: toRemoteSafeDetail(operation),
    })
  }
  const line = args['line']
  const character = args['character']
  if (!isPositiveInteger(line)) {
    throw canonicalizationFailed(tool, 'lsp-line-invalid', {
      value: toRemoteSafeDetail(line),
    })
  }
  if (!isPositiveInteger(character)) {
    throw canonicalizationFailed(tool, 'lsp-character-invalid', {
      value: toRemoteSafeDetail(character),
    })
  }
  return { operation, line, character }
}

// ---------------------------------------------------------------------------
// Fingerprint (plan §7.4)
// ---------------------------------------------------------------------------

/** One security-relevant string, hashed into the projection (never the raw value). */
function hashString(value: string): string {
  return `sha256:${sha256Hex(value)}`
}

/**
 * The fingerprint: `'sha256:' + sha256(canonicalJson(securityProjection))`
 * (plan §7.4). The projection is a deterministic, key-sorted,
 * lossless-JSON object built by the per-tool projectors (module header)
 * — no timestamp, no random id, no display string.
 */
function buildFingerprint(projection: Record<string, unknown>): string {
  return `sha256:${sha256Hex(canonicalJsonStringify(projection))}`
}

// ---------------------------------------------------------------------------
// The canonicalization entrypoint
// ---------------------------------------------------------------------------

/**
 * Canonicalize one tool call into its {@link CanonicalOperation}
 * (plan §7.1/§7.3/§7.4/§7.5).
 *
 * @param input - the tool name, the parsed (deep-frozen) arguments, and
 *   the injected path-resolution seam (plan §7.2).
 * @returns the canonical operation (opaque resource key + display +
 *   exact fingerprint).
 * @throws {@link OperationPermissionError} —
 *   `OPERATION_CANONICALIZATION_FAILED` with the closed `details.reason`
 *   — on ANY canonicalization failure (unsupported tool, malformed
 *   security-relevant argument, unresolvable resource, malformed
 *   resolver result). The A5 adapter maps it to a `deny` — it must
 *   NEVER become a pass-through (plan §7.5).
 */
export async function canonicalizeOperation(
  input: CanonicalizeOperationInput,
): Promise<CanonicalOperation> {
  const { name, arguments: rawArguments, resolveTarget } = input
  const class_ = classifyPermissionTool(name)

  if (class_.kind === 'unsupported') {
    throw canonicalizationFailed(name, 'tool-unsupported', {
      knownTools: toRemoteSafeDetail([...PERMISSION_TOOL_VALUES]),
    })
  }

  // Tool-level (the shell class — A2C-1: `bash` / `pwsh`): the RESOURCE
  // is the tool itself (plan §4/§5.2/§7.1 — stays tool-level, with the
  // EXACT tool name as key: `bash authority != pwsh authority`), and
  // the FINGERPRINT Binds the command AND the execution effect (H2 P1-2
  // + H5 P1-B rulings): the command IS the security-relevant field for
  // the shell class, so the projection carries its hash (the write
  // `contentHash` pattern) — a durable approval is verifiable as "which
  // shell payload was approved"; H5 extends the binding to the four
  // effect fields (workdir / detached / explicit timeout / requested
  // sandbox mode). NO shell parsing: the raw command, hashed verbatim
  // (the adapter's display preview is separate and never
  // authoritative). The projection's `tool` field carries the exact
  // tool name, so the same command + effects canonicalize to DIFFERENT
  // fingerprints for `bash` and `pwsh`.
  //
  // The resolver is consulted EXACTLY ONCE — for the workdir authority
  // key (the resource stays tool-level; plan §3.2): the effect fields
  // fail closed BEFORE the resolver call (zero backend round-trips),
  // then the normalized workdir input (`args.workdir ?? '.'`) resolves
  // through the existing validated seam wrapper. The seam's cwd basis
  // IS the session cwd (lazily read per call — the same basis the
  // operation and the rules use), and the backend's realpath identity
  // makes omitted-workdir ('.') ≡ explicit-workdir-equal-to-session-cwd
  // (plan B2) hold naturally, and symlinked/junctioned workdirs bind
  // their REAL identity.
  //
  // A2C-1 — the shell class has ONE canonicalizer
  // ({@link canonicalizeShellOperation}): the authority core must never
  // carry two drifting bash/pwsh logics (plan §5.5).
  if (class_.kind === 'tool-level') {
    return canonicalizeShellOperation(class_.tool, rawArguments, resolveTarget)
  }

  const tool = class_.tool
  const args = asArgumentRecord(tool, rawArguments, 'file-path-missing')
  const filePath = extractFilePath(tool, args)

  // Validate the tool's security-relevant fields BEFORE the resolver
  // call (the resolver is the only I/O): a malformed value fails
  // closed with zero backend round-trips.
  let projection: Record<string, unknown>
  switch (tool) {
    case 'read': {
      // U6 PR2 (center-interface change, disclosed in the PR body): the read
      // PROJECTION is now the FS family's pure normalizer
      // (`packages/tools/fs-family/src/read-normalizer.ts` — the moved
      // `effectiveReadWindow` law verbatim, A2C-5 conservative identity);
      // the authority computes the FINGERPRINT from the returned projection
      // exactly as before, and path authority stays with the injected
      // resolver seam below. The golden-vector gate
      // (`u6-pr2-read-golden-vectors.test.ts`) pins the whole 877-vector
      // corpus byte-identical against master's output recorded BEFORE the
      // move — durable grants/rules keyed by this fingerprint survive.
      const projected = normalizeReadProjection(tool, args)
      if (projected.ok !== true) {
        throw canonicalizationFailed(tool, projected.reason, {
          value: toRemoteSafeDetail(projected.value),
        })
      }
      projection = projected.projection
      break
    }
    case 'read_image': {
      projection = { tool: 'read_image', resourceKey: '' }
      break
    }
    case 'write': {
      const content = extractWriteContent(tool, args)
      projection = { tool: 'write', resourceKey: '', contentHash: hashString(content) }
      break
    }
    case 'edit': {
      const { oldString, newString, replaceAll } = extractEditFields(tool, args)
      projection = {
        tool: 'edit',
        resourceKey: '',
        oldHash: hashString(oldString),
        newHash: hashString(newString),
        replaceAll,
      }
      break
    }
    case 'lsp': {
      const { operation: lspOperation, line, character } = extractLspFields(tool, args)
      projection = {
        tool: 'lsp',
        resourceKey: '',
        operation: lspOperation,
        line,
        character,
      }
      break
    }
  }

  const target = await resolveResource(tool, filePath, resolveTarget)
  projection['resourceKey'] = target.key
  return operation(tool, target, buildFingerprint(projection))
}

/**
 * A2C-1 — canonicalize ONE shell-class tool call (`bash` / `pwsh`) into
 * its {@link CanonicalOperation} (plan §5.2/§5.4/§5.5). The SINGLE
 * shell-class canonicalizer: both shell tools are isomorphic (the
 * pinned-upstream `tool-pwsh` arguments mirror `tool-bash`
 * field-for-field), so the authority core carries ONE shell-class logic
 * — never two drifting copies — and the two tools are separated ONLY
 * by their exact tool name (the resource key + the projection's `tool`
 * field, plan §5.2: `bash authority != pwsh authority`).
 *
 * The per-field projection and fail-closed reasons are documented in
 * the module header (the shell-class entry): the resolver is consulted
 * EXACTLY ONCE (the workdir authority key), the effect fields fail
 * closed BEFORE the resolver call, and every malformed shape fails
 * closed with the per-tool-mirrored closed `<tool>-...` reasons.
 *
 * @param tool - the exact shell-class tool name (`'bash'` | `'pwsh'`).
 * @param arguments_ - the losslessly-parsed, deep-frozen arguments.
 * @param resolveTarget - the injected path-resolution seam (plan §7.2).
 * @returns the canonical operation (`{ kind: 'tool', key: <tool name> }`
 *   resource + the shell-class effect fingerprint + the presentation-
 *   only workdir display).
 * @throws {@link OperationPermissionError} —
 *   `OPERATION_CANONICALIZATION_FAILED` with the closed `details.reason`
 *   — on ANY canonicalization failure.
 */
export async function canonicalizeShellOperation(
  tool: ToolLevelPermissionTool,
  arguments_: unknown,
  resolveTarget: PathTargetResolver,
): Promise<CanonicalOperation> {
  const args = asArgumentRecord(tool, arguments_, `${tool}-command-missing`)
  // U6 PR3 (center-interface change, disclosed in the PR body): the shell
  // projection is the PROCESS family's pure normalizer — the moved
  // `extractShellCommand` + `extractShellEffects` law verbatim (closed
  // reasons AND detail shapes). The authority keeps the record gate above,
  // the resolver call below, and the FINGERPRINT here: the kernel-side
  // fingerprint over the returned projection, computed exactly as before.
  const projected = normalizeShellProjection(tool, args)
  if (projected.ok !== true) {
    throw projected.details === undefined
      ? canonicalizationFailed(tool, projected.reason)
      : canonicalizationFailed(tool, projected.reason, {
          [projected.details.key]: toRemoteSafeDetail(projected.details.raw),
        })
  }
  const fields = projected.fields
  const workdirTarget = await resolveResource(tool, fields.workdirInput, resolveTarget)
  const resourceKey = SHELL_TOOL_RESOURCE_KEYS[tool]
  return {
    tool,
    resource: { kind: 'tool', key: resourceKey, display: resourceKey },
    fingerprint: buildFingerprint({
      tool,
      commandHash: hashString(fields.command),
      workdir: workdirTarget.key,
      runInBackground: fields.runInBackground,
      timeoutMs: fields.timeoutMs,
      sandboxPermissions: fields.sandboxPermissions,
    }),
    // H5 (A2C-1: the shell class) — the presentation-only workdir
    // display (the approval summary's `cwd=` token). NEVER part of the
    // fingerprint/scope/authority — the fingerprint carries the opaque
    // workdir KEY.
    workdirDisplay: workdirTarget.display,
  }
}

// ---------------------------------------------------------------------------
// R847 — the HUMAN-READABLE INTENT projection (display only)
// ---------------------------------------------------------------------------

/**
 * Issue #847 — the honest counterpart of the SECURITY projection.
 *
 * The fingerprint deliberately stores `commandHash` (and content hashes)
 * instead of the command/content, so a durable approval row carried
 * nothing a human reviewer could actually check: the approving Leader or
 * Officer was asked to allow a `sha256:…` it could not read. This
 * function projects the SAME canonicalized call into a BOUNDED,
 * lossless-JSON, human-readable `intent` object that rides the durable
 * row's `reviewPayload` (as `reviewPayload.intent`) purely for display.
 *
 * NON-AUTHORITATIVE BY CONSTRUCTION: nothing here is read by the
 * canonicalizer, the fingerprint, the authority scope, the router or the
 * consumption-point re-check. The durable row remains the authority and
 * authorization still matches on the fingerprint/scope; deleting,
 * truncating or rewriting the `intent` changes no decision. It is an aid
 * for the reviewer ("which command, which file, how big"), never an
 * input to policy.
 *
 * SHAPE (the fields the canonical operation/argument record actually
 * carries — the canonical operation itself does NOT retain the command or
 * content, so this reads the SAME parsed arguments the canonicalizer
 * validated):
 * - shell class (`bash` / `pwsh`): `{ operationClass: <tool>, command,
 *   workdir?, runInBackground?, timeoutMs?, sandboxPermissions? }` — the
 *   REAL command text is the point of the fix; absent effects are
 *   OMITTED, never defaulted;
 * - file class (`read`, `read_image`, `write`, `edit`, `lsp`):
 *   `{ operationClass: 'file', tool, resourceKey?, contentHash?,
 *   byteLength?, oldStringHash?, newStringHash? }` — whole file contents
 *   are NEVER copied; a content hash + byte length + resource key is what
 *   a reviewer needs to say "which file, how big".
 *
 * BOUNDS: each string is capped at {@link HUMAN_INTENT_LIMITS.stringCap}
 * (4 KiB) and the whole serialization at
 * {@link HUMAN_INTENT_LIMITS.totalCap} (16 KiB); overflow is replaced by
 * an explicit `truncated: true` plus a prefix. The function is TOTAL —
 * a malformed argument record, an unsupported tool or any internal fault
 * answers `undefined`, because a bad display projection must never fail
 * an approval.
 */
export const HUMAN_INTENT_LIMITS = Object.freeze({
  /** Per-string cap (UTF-16 code units). */
  stringCap: 4096,
  /** Whole-intent serialization cap (UTF-8 bytes). */
  totalCap: 16 * 1024,
  /** Prefix kept when the whole intent must be shrunk. */
  overflowPreview: 1024,
})

/** One human-intent projection input (display only; see the type doc above). */
export interface HumanIntentInput {
  /** The executing tool name (`exec.name`). */
  readonly toolName: string
  /** The losslessly-parsed call arguments (`exec.arguments`). */
  readonly arguments?: unknown
  /**
   * The canonical resource key when the caller has one (the case path's
   * `operation.resource.key`). The plain path has no canonical operation,
   * so it may pass the call's own `file_path` text instead — both are a
   * display aid, never authority.
   */
  readonly resourceKey?: unknown
  /**
   * The canonical workdir DISPLAY when the caller has one (the case
   * path's `operation.workdirDisplay`). Never the opaque workdir key.
   */
  readonly workdir?: unknown
}

/** A plain argument record, or an empty one (never throws). */
function humanIntentArguments (raw: unknown): Record<string, unknown> {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {}
}

/** UTF-8 byte length of a string (no Buffer dependency — the module stays pure). */
function utf8ByteLength (value: string): number {
  return new TextEncoder().encode(value).length
}

/** UTF-8 byte length of the canonical JSON serialization of one value. */
function intentBytes (value: RemoteSafeJsonValue): number {
  return utf8ByteLength(canonicalJsonStringify(value))
}

/** Shell-class intent: the REAL command plus the explicit effects only. */
function shellHumanIntent (
  tool: ToolLevelPermissionTool,
  args: Record<string, unknown>,
  workdirHint: unknown,
): Record<string, RemoteSafeJsonValue> {
  const intent: Record<string, RemoteSafeJsonValue> = { operationClass: tool }
  const command = args['command']
  if (typeof command === 'string') intent['command'] = command
  const hint = typeof workdirHint === 'string' && workdirHint !== '' ? workdirHint : undefined
  const rawWorkdir = typeof args['workdir'] === 'string' && args['workdir'].trim() !== '' ? args['workdir'] : undefined
  const workdir = hint ?? rawWorkdir
  if (workdir !== undefined) intent['workdir'] = workdir
  const runInBackground = args['run_in_background']
  if (typeof runInBackground === 'boolean') intent['runInBackground'] = runInBackground
  const timeoutMs = args['timeoutMs']
  if (typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0) intent['timeoutMs'] = timeoutMs
  const sandboxPermissions = args['sandbox_permissions']
  if (typeof sandboxPermissions === 'string') intent['sandboxPermissions'] = sandboxPermissions
  return intent
}

/** File-class intent: the resource identity + content HASHES, never contents. */
function fileHumanIntent (
  tool: FilePermissionTool,
  args: Record<string, unknown>,
  resourceKeyHint: unknown,
): Record<string, RemoteSafeJsonValue> {
  const intent: Record<string, RemoteSafeJsonValue> = { operationClass: 'file', tool }
  const hint = typeof resourceKeyHint === 'string' && resourceKeyHint !== '' ? resourceKeyHint : undefined
  const rawPath = typeof args['file_path'] === 'string' && args['file_path'] !== '' ? args['file_path'] : undefined
  const resourceKey = hint ?? rawPath
  if (resourceKey !== undefined) intent['resourceKey'] = resourceKey
  if (tool === 'write') {
    const content = args['content']
    if (typeof content === 'string') {
      intent['contentHash'] = `sha256:${sha256Hex(content)}`
      intent['byteLength'] = utf8ByteLength(content)
    }
  }
  if (tool === 'edit') {
    const oldString = args['old_string']
    if (typeof oldString === 'string') intent['oldStringHash'] = `sha256:${sha256Hex(oldString)}`
    const newString = args['new_string']
    if (typeof newString === 'string') intent['newStringHash'] = `sha256:${sha256Hex(newString)}`
  }
  return intent
}

/**
 * Bound one raw intent to the display limits: per-string cap first, then
 * the whole-serialization cap (shrinking every string, then keeping only
 * the class + one bounded prefix). Every overflow sets `truncated: true`.
 */
function boundHumanIntent (raw: Record<string, RemoteSafeJsonValue>): RemoteSafeRecord {
  let truncated = false
  const capped: Record<string, RemoteSafeJsonValue> = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string' && value.length > HUMAN_INTENT_LIMITS.stringCap) {
      capped[key] = value.slice(0, HUMAN_INTENT_LIMITS.stringCap)
      truncated = true
    } else {
      capped[key] = value
    }
  }
  if (truncated) capped['truncated'] = true
  if (intentBytes(capped) <= HUMAN_INTENT_LIMITS.totalCap) return capped

  const shrunk: Record<string, RemoteSafeJsonValue> = {}
  for (const [key, value] of Object.entries(capped)) {
    shrunk[key] = typeof value === 'string'
      ? value.slice(0, HUMAN_INTENT_LIMITS.overflowPreview)
      : value
  }
  shrunk['truncated'] = true
  if (intentBytes(shrunk) <= HUMAN_INTENT_LIMITS.totalCap) return shrunk

  // The pathological case (many near-cap strings whose JSON escaping grows
  // them past the whole-intent budget): keep the class and ONE bounded
  // prefix of the longest string. Still lossless JSON, still explicit.
  let longestKey: string | undefined
  let longestLength = -1
  for (const [key, value] of Object.entries(capped)) {
    if (typeof value === 'string' && value.length > longestLength) {
      longestKey = key
      longestLength = value.length
    }
  }
  const fallback: Record<string, RemoteSafeJsonValue> = { truncated: true }
  const operationClass = capped['operationClass']
  if (operationClass !== undefined) fallback['operationClass'] = operationClass
  if (longestKey !== undefined) {
    fallback[longestKey] = (capped[longestKey] as string).slice(0, HUMAN_INTENT_LIMITS.overflowPreview)
  }
  return fallback
}

/**
 * Project ONE call into the bounded, human-readable `intent` object
 * (display only — see {@link HUMAN_INTENT_LIMITS} and the R847 doc above).
 *
 * TOTAL: never throws. An unsupported tool (a centre/host/MCP tool with
 * no canonical operation identity) or any internal fault answers
 * `undefined`, which callers must treat as "no display copy", never as a
 * reason to fail the approval.
 *
 * @param input - the tool name, its parsed arguments, and (optionally) the
 *   canonical resource key / workdir display the caller already holds.
 * @returns the bounded lossless-JSON intent, or `undefined`.
 */
export function buildHumanIntent (input: HumanIntentInput): RemoteSafeRecord | undefined {
  try {
    const name = typeof input?.toolName === 'string' ? input.toolName : ''
    const classified = classifyPermissionTool(name)
    if (classified.kind === 'unsupported') return undefined
    const args = humanIntentArguments(input.arguments)
    const raw = classified.kind === 'tool-level'
      ? shellHumanIntent(classified.tool, args, input.workdir)
      : fileHumanIntent(classified.tool, args, input.resourceKey)
    return boundHumanIntent(raw)
  } catch {
    return undefined
  }
}

/**
 * Resolve the primary file resource through the injected seam, failing
 * closed on every seam violation (plan §7.5): a rejection, a non-plain
 * result, a non-string/empty key, or a non-string display. The key is
 * passed through OPAQUE — never parsed, normalized, or transformed.
 */
async function resolveResource(
  tool: string,
  filePath: string,
  resolveTarget: PathTargetResolver,
): Promise<{ key: string; display: string }> {
  let result: unknown
  try {
    result = await resolveTarget(filePath)
  } catch (error: unknown) {
    throw canonicalizationFailed(tool, 'resolver-threw', {
      resolverError: error instanceof Error ? error.message : toRemoteSafeDetail(error),
    })
  }
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw canonicalizationFailed(tool, 'resolver-result-malformed', {
      valueType: toRemoteSafeDetail(typeof result),
    })
  }
  const { key, display } = result as { key?: unknown; display?: unknown }
  if (typeof key !== 'string' || key.length === 0) {
    throw canonicalizationFailed(tool, 'resolver-key-empty', {
      key: toRemoteSafeDetail(key),
    })
  }
  if (typeof display !== 'string') {
    throw canonicalizationFailed(tool, 'resolver-result-malformed', {
      display: toRemoteSafeDetail(display),
    })
  }
  return { key, display }
}

/** Assemble the canonical operation (file resource class). */
function operation(
  tool: PermissionTool,
  target: { key: string; display: string },
  fingerprint: string,
): CanonicalOperation {
  return {
    tool,
    resource: { kind: 'file', key: target.key, display: target.display },
    fingerprint,
  }
}

// --- the moved PURE normalizers (fs read / shell class) --------------------
// U6 PR2/PR3 laws, moved in-file when the family packages retired.

/** The closed failure reasons of this normalizer — the two read-window
 *  reasons of the authority's closed canonicalization vocabulary. */
type ReadProjectionFailureReason = 'read-offset-invalid' | 'read-limit-invalid'

type ReadProjectionResult =
  | { readonly ok: true; readonly projection: Record<string, unknown> }
  | { readonly ok: false; readonly reason: ReadProjectionFailureReason; readonly value: unknown }

/** Positive-integer check — verbatim mirror of the authority's (the upstream
 *  tools' `oneBased`/`parsePositiveInteger`). */
function readProjectionPositiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && Number.isInteger(value) && value >= 1
}

/**
 * Project one `read` call's window arguments into the security projection.
 * `resourceKey` is left EMPTY: the authority fills it from the injected
 * resolver seam (path semantics are never the Family's), exactly as master's
 * `case 'read'` did (`projection['resourceKey'] = target.key` after the
 * switch).
 *
 * @param tool - the exact tool name (carried into the projection verbatim;
 *   the type pins this normalizer to 'read' — every other tool's projection
 *   law stays the authority's own).
 * @param args - the losslessly-parsed arguments record.
 * @returns the projection, or the closed failure (reason + raw value).
 */
function normalizeReadProjection(
  tool: 'read',
  args: Record<string, unknown>,
): ReadProjectionResult {
  const offset = args['offset']
  const limit = args['limit']
  if (offset !== undefined && !readProjectionPositiveInteger(offset)) {
    return { ok: false, reason: 'read-offset-invalid', value: offset }
  }
  if (limit !== undefined && !readProjectionPositiveInteger(limit)) {
    return { ok: false, reason: 'read-limit-invalid', value: limit }
  }
  return {
    ok: true,
    projection: {
      tool,
      resourceKey: '',
      offset: offset ?? READ_OFFSET_DEFAULT,
      // A2C-5: the omission is an IDENTITY — null, never a deployment constant.
      limit: limit ?? null,
    },
  }
}

/** The closed failure surface. `details` is ABSENT exactly where master's
 *  `canonicalizationFailed(tool, reason)` carried no extra details
 *  (`${tool}-command-missing`, `${tool}-command-empty`); where master did,
 *  `details.key` is `'valueType'` for the `typeof value` reports and
 *  `'value'` for the value-itself reports, and `details.raw` is the RAW
 *  value the authority passes through `toRemoteSafeDetail`. The split is
 *  carried so the error DETAILS stay byte-identical, not just the reason.
 *  (The record gate — arguments not a plain object — stays the AUTHORITY'S
 *  own `asArgumentRecord`, shared across every tool class; it answers the
 *  same `${tool}-command-missing` reason with its own `valueType` detail.) */
type ShellProjectionFailure = {
  readonly ok: false
  readonly reason:
    | 'bash-command-missing' | 'pwsh-command-missing'
    | 'bash-command-not-a-string' | 'pwsh-command-not-a-string'
    | 'bash-command-empty' | 'pwsh-command-empty'
    | 'bash-workdir-not-a-string' | 'pwsh-workdir-not-a-string'
    | 'bash-run-in-background-not-boolean' | 'pwsh-run-in-background-not-boolean'
    | 'bash-timeout-ms-invalid' | 'pwsh-timeout-ms-invalid'
    | 'bash-sandbox-permissions-not-a-string' | 'pwsh-sandbox-permissions-not-a-string'
  readonly details?: { readonly key: 'value' | 'valueType'; readonly raw: unknown }
}

/** The shell-class security fields, pre-hash. `command` rides VERBATIM
 *  (the authority hashes it into `commandHash`); `workdirInput` is the
 *  resolver INPUT (the authority resolves it; identity is the resolver's). */
type ShellProjectionFields = {
  readonly command: string
  readonly workdirInput: string
  readonly runInBackground: boolean
  readonly timeoutMs: number | null
  readonly sandboxPermissions: string | null
}

type ShellProjectionResult =
  | { readonly ok: true; readonly fields: ShellProjectionFields }
  | ShellProjectionFailure

/**
 * Project one shell-class argument record into its security fields.
 * Mirrors master's extraction ORDER exactly (command, then the effect fields
 * in workdir / run_in_background / timeoutMs / sandbox_permissions order —
 * a call with two malformed fields refuses on the FIRST one, and the golden
 * corpus pins which reason wins where).
 *
 * @param tool - the exact shell-class tool name (`'bash'` | `'pwsh'`); the
 *   closed reason strings carry it verbatim (A2C-1: ONE canonicalizer for
 *   the class, the tool name the only separator).
 * @param args - the losslessly-parsed arguments record (the authority has
 *   already established it is a plain object).
 */
function normalizeShellProjection(
  tool: 'bash' | 'pwsh',
  args: Record<string, unknown>,
): ShellProjectionResult {
  // ── command (the class's security-relevant field) ───────────────────────
  const command = args['command']
  if (command === undefined) {
    return { ok: false, reason: `${tool}-command-missing` }
  }
  if (typeof command !== 'string') {
    return { ok: false, reason: `${tool}-command-not-a-string`, details: { key: 'valueType', raw: typeof command } }
  }
  if (command.trim().length === 0) {
    return { ok: false, reason: `${tool}-command-empty` }
  }

  // ── workdir — the input normalization (the tool's own defaulting); a
  //    non-string fails closed BEFORE the resolver call. ───────────────────
  const workdir = args['workdir']
  let workdirInput: string
  if (workdir === undefined) {
    workdirInput = '.'
  } else if (typeof workdir === 'string') {
    workdirInput = workdir.trim().length === 0 ? '.' : workdir
  } else {
    return { ok: false, reason: `${tool}-workdir-not-a-string`, details: { key: 'valueType', raw: typeof workdir } }
  }

  // ── run_in_background — omitted ⇒ false (foreground: the tool's own
  //    background gate is `args.run_in_background === true`); present but
  //    not a boolean ⇒ fail closed (the tool would reject it). ─────────────
  const runInBackground = args['run_in_background']
  if (runInBackground !== undefined && typeof runInBackground !== 'boolean') {
    return { ok: false, reason: `${tool}-run-in-background-not-boolean`, details: { key: 'value', raw: runInBackground } }
  }

  // ── timeoutMs — the EXPLICIT value only (plan §4.4: never a deployment
  //    default or the executor cap is substituted into the fingerprint);
  //    present ⇒ finite number > 0 (mirrors the upstream `validateBashArgs`
  //    L61–63 @ a66e470204). ───────────────────────────────────────────────
  const timeoutMs = args['timeoutMs']
  if (
    timeoutMs !== undefined &&
    !(typeof timeoutMs === 'number' && Number.isFinite(timeoutMs) && timeoutMs > 0)
  ) {
    return { ok: false, reason: `${tool}-timeout-ms-invalid`, details: { key: 'value', raw: timeoutMs } }
  }

  // ── sandbox_permissions — the requested mode string only; any string
  //    (including '') is its own value — mode legality is the upstream
  //    authority at execution (the Team layer does not mint authority for
  //    anything that will never execute). ─────────────────────────────────
  const sandboxPermissions = args['sandbox_permissions']
  if (sandboxPermissions !== undefined && typeof sandboxPermissions !== 'string') {
    return { ok: false, reason: `${tool}-sandbox-permissions-not-a-string`, details: { key: 'valueType', raw: typeof sandboxPermissions } }
  }

  return {
    ok: true,
    fields: {
      command,
      workdirInput,
      runInBackground: runInBackground ?? false,
      timeoutMs: timeoutMs ?? null,
      sandboxPermissions: sandboxPermissions ?? null,
    },
  }
}
