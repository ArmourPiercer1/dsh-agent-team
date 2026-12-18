import type { PathRuleSet } from './types.js';
export { coversLocator, intersectAllowLocators, intersectPathRuleSets, keyCovers, laneCoversAllow, laneCoversAsk, laneCoversDeny, locatorsEquivalent, matchLocator, toLocatorKey, toPathRuleSet, } from '../../../domain/blueprint/src/path-rules.js';
export type { LaneLocatorDisposition, LocatorKey } from '../../../domain/blueprint/src/path-rules.js';
/**
 * Is `inner` a NARROWING of `outer` — i.e. does `inner` permit no location that
 * `outer` does not permit? Pure authored-string containment over the same
 * `coversLocator` relation the matcher uses (subtree-aware, `..` never folded),
 * fail-closed in the same precedence order as `matchLocator`:
 *
 *  - every `allow` locator of `inner` that `inner` itself does not deny must be
 *    (a) covered by an `allow` locator of `outer` (or by `outer.mode === 'all'`)
 *    and (b) NOT denied by `outer` — an outer deny would make `inner` wider
 *    exactly there;
 *  - an `inner` `all` lane permits everything outside its own deny list, so
 *    `outer` must also be `all` AND must deny nothing `inner` permits
 *    (`all` ⊄ `restricted`: a finite allow list is never the complement of a
 *    deny list);
 *  - `inner.deny` only narrows, so it needs no check; `ask` is never a
 *    permission (`matchLocator` never promotes it), and the intersection drops
 *    an ask that either side denies, so it needs no check either.
 *
 * This predicate only ANSWERS a question: it never rewrites, intersects or
 * widens a lane.
 */
export declare function laneWithinLane(inner: PathRuleSet, outer: PathRuleSet): boolean;
/**
 * Is `locator` inside a compiled rule set? The matcher P1-03 will extend with
 * Provider-resolved identity; this is the authored-string answer used by the
 * compiler's own tests and by denial diagnostics.
 */
export declare function locatorWithinRuleSet(lane: PathRuleSet, locator: string): boolean;
/** Closed refusal vocabulary for the native write/edit read prerequisite. */
export declare const WRITE_REQUIRES_READ_REFUSAL_CODES: readonly ["WRITE_TARGET_NOT_WRITABLE", "WRITE_REQUIRES_READ"];
export type WriteRequiresReadRefusalCode = (typeof WRITE_REQUIRES_READ_REFUSAL_CODES)[number];
export interface WriteRequiresReadAccepted {
    readonly ok: true;
    readonly value: {
        readonly locator: string;
        readonly read: PathRuleSet;
        readonly write: PathRuleSet;
    };
}
export interface WriteRequiresReadRefused {
    readonly ok: false;
    readonly code: WriteRequiresReadRefusalCode;
    readonly detail: string;
}
export type WriteRequiresReadResult = WriteRequiresReadAccepted | WriteRequiresReadRefused;
/**
 * Native `write`/`edit` must READ the target before rewriting it (the upstream
 * implementation reads for diff/atomic replace). That read is a REAL read under
 * the caller's read axis: `write: allow` alone is not enough, and an `ask` on
 * the read axis is not a read either. This is fail-closed in both directions —
 * a target outside the write axis is refused first, then a target outside the
 * read axis is refused with its own typed code. The two axes are never merged.
 */
export declare function checkWriteRequiresRead(read: PathRuleSet, write: PathRuleSet, locator: string): WriteRequiresReadResult;
//# sourceMappingURL=path-rules.d.ts.map