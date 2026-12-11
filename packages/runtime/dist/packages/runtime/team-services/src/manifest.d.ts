/**
 * Alpha.5 P1-06 — provider replacement manifest and composition algebra.
 *
 * A Team composition may replace a host Provider ONLY through the shipped
 * `disable + insert` patch shape (the `team-spill-local` precedent): the base
 * row is disabled in place, the Team row is inserted under its own id, and the
 * composed tree must contain EXACTLY ONE active provider for that service.
 * Anything else — a missing base row, a duplicate insert, an id that matches no
 * row, a Team row that is still active next to its base — is a refused
 * composition, not a warning: a half-controlled Team is the failure mode this
 * module exists to prevent.
 *
 * SHIPPING IS SEPARATE. The rows below are declared but NOT shipped: the
 * manifest is inert until the Native Integrator lands the real plugin modules
 * and the bundle patch in a separately reviewed change. `assertDormant` pins
 * that the currently shipped `cordis.patch.yml` contains none of them, so this
 * lane cannot silently change a normal Host.
 *
 * @module @dsh-agent-team/runtime/team-services/manifest
 */
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader';
/** The services this round manages (web/subprocess providers arrive later). */
export declare const TEAM_MANAGED_SERVICES: readonly ["fs", "web", "process"];
export type TeamManagedService = (typeof TEAM_MANAGED_SERVICES)[number];
/**
 * One replacement row: the base provider id, the Team row it is replaced by,
 * and the plugin module the Team row mounts. `shipped: false` means the row is
 * declared for the composition algebra and the delivery plan but is NOT in the
 * bundle yet.
 */
export interface TeamServiceRow {
    readonly service: TeamManagedService;
    readonly baseRowId: string;
    readonly teamRowId: string;
    readonly teamPlugin: string;
    readonly shipped: boolean;
}
export declare const TEAM_SERVICE_ROWS: readonly TeamServiceRow[];
/** Closed composition-refusal vocabulary. */
export declare const COMPOSITION_REFUSAL_CODES: readonly ["BASE_ROW_MISSING", "BASE_ROW_NOT_DISABLED", "TEAM_ROW_MISSING", "TEAM_ROW_DUPLICATE", "TEAM_ROW_ACTIVE_WITH_BASE", "PATCH_UNMATCHED", "TEAM_ROW_SHIPPED_EARLY"];
export type CompositionRefusalCode = (typeof COMPOSITION_REFUSAL_CODES)[number];
export interface CompositionRefusal {
    readonly ok: false;
    readonly code: CompositionRefusalCode;
    readonly detail: string;
    readonly service: TeamManagedService | null;
}
export interface CompositionAccepted {
    readonly ok: true;
    readonly value: {
        readonly entries: EntryOptions[];
        readonly replaced: readonly TeamManagedService[];
    };
}
export type CompositionResult = CompositionAccepted | CompositionRefusal;
/** Collect every row of a composed tree, including group children. */
export declare function collectRows(entries: readonly EntryOptions[]): EntryOptions[];
/**
 * Apply the `disable + insert` replacement for ONE row set over an already
 * composed tree. Returns the new tree and pins the post-conditions:
 *  - the base row existed and is now disabled,
 *  - exactly one Team row exists, active, with the declared plugin,
 *  - no unmatched patch warning was produced.
 */
export declare function replaceProvider(entries: readonly EntryOptions[], row: TeamServiceRow): CompositionResult;
/**
 * Apply every declared replacement to a composed tree. All-or-nothing: the
 * first refusal returns without exposing a partially composed tree.
 */
export declare function planProviderReplacement(entries: readonly EntryOptions[], rows?: readonly TeamServiceRow[]): CompositionResult;
/**
 * Dormancy guard: the shipped bundle patch must NOT contain any declared Team
 * row while `shipped === false`. A Team row that appears in the shipped bundle
 * before its delivery review is refused (the lane cannot silently change a
 * normal Host composition).
 */
export declare function assertDormant(shippedPatchRows: readonly EntryOptions[]): CompositionResult;
//# sourceMappingURL=manifest.d.ts.map