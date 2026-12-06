/**
 * P8-S5A — production plugin composition types.
 *
 * This module defines:
 *
 * - {@link TeamPluginConfig} — the JSON-safe row `config:` of the shipped
 *   production plugin (the only input channel: the Cordis row carries plain
 *   JSON; the production root derives every factory from it — no service
 *   payload smuggling);
 * - the plugin-level stable error codes ({@link TEAM_PLUGIN_ERROR_CODES});
 * - the typed S6 installation seams (the A30–A34 slots: named, typed,
 *   fail-closed, install-once — plan §19.1 "如果 Projection/Remote 尚由
 *   S6 完成，则 production root 中提供明确 installation seam");
 * - {@link TeamProductionRoot} — the complete assembled surface of the
 *   production root (A01–A29, plan §19.1 assembly list).
 *
 * Pure module: types + constants only — no I/O, no `node:` builtins, no
 * live references.
 * @module @dsh-agent-team/runtime/plugin/types
 */
// --- plugin-level error codes ------------------------------------------------------
/**
 * The stable plugin-level error codes (the `code` property of the thrown
 * {@link TeamPluginError}). Every failure path of the production entry is
 * fail-closed with one of these (or a domain-module code propagating).
 */
export const TEAM_PLUGIN_ERROR_CODES = {
    /** The row config is missing a required field or has the wrong type. */
    TEAM_PLUGIN_CONFIG_INVALID: 'TEAM_PLUGIN_CONFIG_INVALID',
    /** A required public service is absent from the ctx (not injected). */
    TEAM_PLUGIN_SERVICE_MISSING: 'TEAM_PLUGIN_SERVICE_MISSING',
    /** The glue module URL is missing/unloadable or its export is malformed. */
    TEAM_PLUGIN_GLUE_UNAVAILABLE: 'TEAM_PLUGIN_GLUE_UNAVAILABLE',
    /** An S6 seam was installed twice (install-once violated). */
    TEAM_PLUGIN_SEAM_ALREADY_INSTALLED: 'TEAM_PLUGIN_SEAM_ALREADY_INSTALLED',
    /** An unknown seam name was requested. */
    TEAM_PLUGIN_SEAM_UNKNOWN: 'TEAM_PLUGIN_SEAM_UNKNOWN',
    /** A facade field was read before `ready` settled (await `ready` first). */
    TEAM_PLUGIN_NOT_READY: 'TEAM_PLUGIN_NOT_READY',
    /**
     * T12-B1 — the real production create (the canonical fresh-root binding
     * of the `create` boot phase) failed in a way that leaves the durable
     * Team identity unproven. Fail-closed: the boot rejects; nothing is
     * reported as created.
     */
    TEAM_PLUGIN_CREATE_FAILED: 'TEAM_PLUGIN_CREATE_FAILED',
    /**
     * T12-B2 — the production resume (`resume` boot phase) could not LOAD
     * the existing durable Team identity (the TeamSession record, the
     * team-root binding, or the Leader member row) for the configured
     * root. Fail-closed: a resume loads the existing Team identity — it
     * never re-mints one; the loud failure replaces the silent pass-through.
     */
    TEAM_PLUGIN_RESUME_STATE_MISSING: 'TEAM_PLUGIN_RESUME_STATE_MISSING',
    /**
     * T12-B6 — the handoff target team cannot be created-and-started
     * through the live glue: either a with-context handoff ran on a glue
     * that lacks the target-agent ports (`createRootAgent` /
     * `deliverRootContext`), or the deterministic target root already
     * carries an incompatible durable record (stable identity collision,
     * not a re-drive). Fail-closed: the preflight runs before any
     * durable mutation, so nothing is reported as created.
     */
    TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE: 'TEAM_HANDOFF_TEAM_CREATION_UNAVAILABLE',
    /**
     * M2 — the requested workspace path resolved to no registered
     * workspace: the directory does not resolve, or it exists but no
     * workspace owns it (and an id named at attach time is no longer
     * registered). Fail-closed: the v2 create never degrades to creating
     * a workspace for an unknown path (that is the workspace-management
     * surface, not the team).
     */
    TEAM_PLUGIN_WORKSPACE_NOT_FOUND: 'TEAM_PLUGIN_WORKSPACE_NOT_FOUND',
    /**
      * M2 — attaching an already-materialized session to a resolved
     * workspace rejected (the upstream attach validation failed: cwd
     * mismatch, unknown session, missing or invalid header cwd, or a
     * storage fault on the registry write chain).
     */
    TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED: 'TEAM_PLUGIN_WORKSPACE_ATTACH_FAILED',
    /**
     * pre-alpha3 PR4 (round 3, BLOCK-5) — the DURABLE permission authority of
     * this row's TeamDomain could not be brought up: the overlay store does
     * not answer its first read-only probe at boot. The production entry
     * treats the durable permission authority as MANDATORY: a row whose
     * bound templates declare `capabilities.permissions` must never boot into
     * a warn-only, mutation-refusing-but-execution-running half-state (the
     * fail-open this code closes). The bootstrap FAILS typed; the loud
     * pre-flight names every permissions-bearing template. (The authority
     * itself is always-on for every row — this is a startup FAILURE code, not
     * a configuration flag.)
     */
    TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE: 'TEAM_PLUGIN_PERMISSION_AUTHORITY_UNAVAILABLE',
    /**
     * BP3 (issue #2 blueprint-loading) — the configured `blueprintDir`
     * exists but the directory scan failed with an I/O error other than
     * ENOENT (EACCES/ENOTDIR/...): the saved-source catalog is fail-closed
     * (a missing directory is the documented "disabled" state; a broken one
     * is not silently disabled).
     */
    TEAM_BLUEPRINT_DIR_UNREADABLE: 'TEAM_BLUEPRINT_DIR_UNREADABLE',
    /**
     * BP3 — one saved source file could not be read (ENOENT/EACCES/EISDIR at
     * read time: the file vanished between the scan and the read, or a
     * directory carries a `.yaml` name).
     */
    TEAM_BLUEPRINT_FILE_UNREADABLE: 'TEAM_BLUEPRINT_FILE_UNREADABLE',
    /**
     * ISSUE #839 (issue #2 blueprint-loading, plan BP4) — the requested
     * `(blueprintId[, revision])` names no identity in the LIVE catalog (the
     * frozen rows ∪ the saved sources ∪ the bootstrap anchor). The request is
     * WELL-FORMED and the thing it names does not (or no longer) exist: the
     * operator's next action is to pick another id / refresh the list, not to
     * look for a broken request. Distinct from the domain catalog's shared
     * `MALFORMED_DTO` `blueprint-not-found` wording, which the runtime
     * authority translates here so the wire carries the distinction. NOT an
     * I/O code and NOT a parse code: no file was read and no document was
     * judged (the bright line vs `TEAM_BLUEPRINT_SOURCE_INVALID`).
     */
    TEAM_BLUEPRINT_NOT_FOUND: 'TEAM_BLUEPRINT_NOT_FOUND',
    /**
     * ISSUE #839 (issue #2 blueprint-loading, plan BP4) — the authority FOUND
     * the source (a readable saved file on disk, or a frozen
     * `blueprint_registry` row) and could READ it, but its bytes do not
     * strong-parse into a `TeamBlueprint` (YAML syntax error, schema
     * violation, unknown field). The operator's next action is to REPAIR THE
     * DOCUMENT, which is why this must not surface as a malformed request.
     * `details` preserves the original domain `TeamContractError` code
     * (`domainCode`) and `details`, plus `sourceName`, so no diagnostic
     * information is lost in the translation.
     *
     * THE BRIGHT LINE: strictly a CONTENT failure. A file that cannot be read
     * at all keeps `TEAM_BLUEPRINT_FILE_UNREADABLE`, a directory scan failure
     * keeps `TEAM_BLUEPRINT_DIR_UNREADABLE`; neither is widened by this code.
     * It deliberately replaces the old `MALFORMED_DTO` for stored-document
     * parse failures, so the wire no longer blames the request for a broken
     * file.
     */
    TEAM_BLUEPRINT_SOURCE_INVALID: 'TEAM_BLUEPRINT_SOURCE_INVALID',
    /**
     * BP3 — two SAVED sources (two files in the blueprintDir) declare the
     * same `(blueprintId, revision)` pair (plan §7.3: fail loud duplicate).
     * SHADOW, not duplicate: a frozen registry row or the pinned bootstrap
     * anchor carrying the same identity WINS over the disk file (the
     * registry-wins rule extended to the row's pinned source — the RED-1
     * contract).
     */
    TEAM_BLUEPRINT_REVISION_DUPLICATE: 'TEAM_BLUEPRINT_REVISION_DUPLICATE',
    /**
     * BP4 — the requested snapshot ref does not match the current content
     * of the (frozen or mutable) source for that identity: the
     * `ref.contentHash` disagrees with the freshly strong-parsed hash (the
     * TOCTOU fence — the file changed between the earlier resolve and this
     * access; the caller must re-resolve).
     */
    TEAM_BLUEPRINT_SNAPSHOT_MISMATCH: 'TEAM_BLUEPRINT_SNAPSHOT_MISMATCH',
    /**
     * BP4 — `freezeSnapshot` was asked to freeze an identity that is ALREADY
     * frozen from different content (the registry row's contentHash differs
     * from the requested one). A frozen revision is immutable: publish a NEW
     * revision instead (plan §6.2 crash rule — the stored row stays).
     */
    TEAM_BLUEPRINT_REVISION_FROZEN: 'TEAM_BLUEPRINT_REVISION_FROZEN',
    /**
     * ISSUE #823 (round 132) — a `capabilities.builtinToolDeny` name is not in
     * the profile's REAL denyable surface (the global tools ∪ the agent's
     * inherited preset tools). Authoring-time refusal (intent.probe /
     * validate-save) and the boot-time drop record both carry this code, with
     * the name and its reason (`preset/agent-scope tool: not denyable here` or
     * `not loaded in this profile`). No hardcoded allowlist: the surface is read
     * from the live tool service.
     */
    TEAM_PLUGIN_TOOL_DENY_UNKNOWN_NAME: 'TOOL_DENY_UNKNOWN_NAME',
    /**
     * ISSUE #823 (round 132) — no readable denyable tool surface was available,
     * so a non-empty `builtinToolDeny` could not be validated. Refused, never
     * passed.
     */
    TEAM_PLUGIN_TOOL_DENY_SURFACE_UNAVAILABLE: 'TOOL_DENY_SURFACE_UNAVAILABLE',
    /**
     * ISSUE #825 (round 136) — a v5 Blueprint with `reviewRouting.enabled:
     * true` declares a dedicated Officer, but the RUNTIME cannot admit that
     * Officer for this Team. Creation fails LOUDLY BEFORE any durable write
     * (the fresh-mint preflight): a Team whose authored review routing can
     * never have a reviewer must not be silently created and then drop its
     * first ordinary ask. `details.reason` is the typed refusal
     * (`officer-quota-team-max-instances`, `officer-quota-team-max-concurrent`,
     * `officer-quota-member-max-instances`, `officer-quota-member-max-concurrent`,
     * `officer-template-missing`, `officer-template-unknown`,
     * `officer-template-is-leader`, `activation-provider-absent`).
     */
    TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE: 'TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE',
    /**
     * ISSUE #825 (round 136) — the Officer admission itself failed after the
     * durable Team bind (activation/compatibility/quota/provider fault). The
     * Team is NOT left silently Officer-less: the error is typed, boot's
     * fresh-first-boot rollback removes the rows it minted, and a wire
     * create keeps the documented refused-create residue (the same contract
     * as a refused `team.create` start). `details.reason` carries the
     * activation/domain code.
     */
    TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED: 'TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED',
    /**
     * TRIAL ROUND 141 — a `create-member` asked to mint a SECOND live instance
     * of the Blueprint's declared Officer template. The Alpha.6 routing law
     * requires EXACTLY ONE live Officer (zero or multiple is a refusal, never a
     * choice: `officer-ambiguous`), so a second Officer poisons every approval
     * route for the rest of the Team's life — and it cannot even be cleaned up
     * through the product, because a CREATED member has no ARCHIVED edge (the
     * frozen §29 FSM). The request is therefore refused BEFORE any activation:
     * the Leader must archive the incumbent Officer first, then create the
     * replacement (that is the documented replacement procedure). `details`
     * carries `reason: 'review-officer-already-live'`, the template id, the
     * incumbent instance id and the count of live instances.
     */
    TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: 'TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE',
};
/** The plugin-level error carrier (stable `code` + message + detail). */
export class TeamPluginError extends Error {
    code;
    detail;
    constructor(code, message, detail) {
        super(message);
        this.name = 'TeamPluginError';
        this.code = code;
        if (detail !== undefined)
            this.detail = detail;
    }
}
/** True when `value` is a {@link TeamPluginError} carrier. */
export function isTeamPluginError(value) {
    return value instanceof TeamPluginError;
}
//# sourceMappingURL=types.js.map