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
import type { RemoteSafeRecord } from '../../contracts/src/index.js';
import type { CanonicalOperation, PermissionToolClass, PathTargetResolver, ToolLevelPermissionTool } from './types.js';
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
export declare const READ_OFFSET_DEFAULT = 1;
export declare const READ_LIMIT_DEFAULT = 2000;
/**
 * The closed `lsp` operation enum — the upstream `tool-lsp` tool's four
 * operations (mirrored verbatim; the tool's schema enum is the
 * authority).
 */
export declare const LSP_OPERATION_VALUES: readonly string[];
/** The fixed `bash` tool-level resource key/display (plan §4/§7.1). */
export declare const BASH_TOOL_RESOURCE_KEY = "bash";
/**
 * A2C-1 — the closed shell-class tool-level resource keys
 * (`plan §5.2: resource.kind = 'tool'`, `resource.key = exact tool
 * name`): `{ bash: 'bash', pwsh: 'pwsh' }`. The tool name IS the
 * authority key, so `bash authority != pwsh authority` holds by
 * construction (two different keys, two different fingerprint
 * projections). Derived from the single
 * {@link SHELL_PERMISSION_TOOL_VALUES} list so the class cannot drift.
 */
export declare const SHELL_TOOL_RESOURCE_KEYS: Readonly<Record<ToolLevelPermissionTool, string>>;
/** One canonicalization input: the pre-execute tool call + the injected seam. */
export interface CanonicalizeOperationInput {
    /** The tool name from the pre-execute payload (`exec.name`). */
    readonly name: string;
    /**
     * The losslessly-parsed, deep-frozen arguments exactly as the tool
     * schema defines them (`exec.arguments` — e.g. `{ file_path, offset,
     * limit }` for `read`; the `command` string for `bash`).
     */
    readonly arguments: unknown;
    /**
     * The injected path-resolution seam (plan §7.2) — the A5 adapter's
     * wrapper over `ctx.fs.resolve(path, { cwd: sessionCwd, signal })`.
     * Consulted for the file tools' primary resource, and — H5 — for the
     * `bash` workdir authority key (EXACTLY ONCE per bash operation, over
     * `args.workdir ?? '.'`; the resource stays tool-level, plan §3.2).
     * Never consulted for an unsupported tool.
     */
    readonly resolveTarget: PathTargetResolver;
}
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
export declare function classifyPermissionTool(name: string): PermissionToolClass;
/**
 * Whether the tool name is inside the closed permission vocabulary
 * (either class). Convenience predicate over {@link classifyPermissionTool}.
 * @param name - the tool name.
 * @returns true for the seven closed permission tools, false otherwise.
 */
export declare function isPermissionToolName(name: string): boolean;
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
export declare function canonicalizeOperation(input: CanonicalizeOperationInput): Promise<CanonicalOperation>;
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
export declare function canonicalizeShellOperation(tool: ToolLevelPermissionTool, arguments_: unknown, resolveTarget: PathTargetResolver): Promise<CanonicalOperation>;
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
export declare const HUMAN_INTENT_LIMITS: Readonly<{
    /** Per-string cap (UTF-16 code units). */
    stringCap: 4096;
    /** Whole-intent serialization cap (UTF-8 bytes). */
    totalCap: number;
    /** Prefix kept when the whole intent must be shrunk. */
    overflowPreview: 1024;
}>;
/** One human-intent projection input (display only; see the type doc above). */
export interface HumanIntentInput {
    /** The executing tool name (`exec.name`). */
    readonly toolName: string;
    /** The losslessly-parsed call arguments (`exec.arguments`). */
    readonly arguments?: unknown;
    /**
     * The canonical resource key when the caller has one (the case path's
     * `operation.resource.key`). The plain path has no canonical operation,
     * so it may pass the call's own `file_path` text instead — both are a
     * display aid, never authority.
     */
    readonly resourceKey?: unknown;
    /**
     * The canonical workdir DISPLAY when the caller has one (the case
     * path's `operation.workdirDisplay`). Never the opaque workdir key.
     */
    readonly workdir?: unknown;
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
export declare function buildHumanIntent(input: HumanIntentInput): RemoteSafeRecord | undefined;
//# sourceMappingURL=canonical-operation.d.ts.map