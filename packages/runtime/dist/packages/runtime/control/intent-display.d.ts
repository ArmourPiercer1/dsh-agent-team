/**
 * The NON-AUTHORITATIVE human-intent DISPLAY copy of a durable control row
 * (issue #847 option A; issue #870 lifts the same copy onto the GUI plane).
 *
 * #847 ruled that a reviewer must be able to read WHAT is being asked
 * without being able to derive authority from it, so the admission side
 * writes `reviewPayload.intent` next to the authoritative
 * `operationFingerprint` / `authorityScope`. The intent is a display copy in
 * the strictest sense: matching, consumption and every decision read the
 * fingerprint only, and deleting the intent changes no outcome.
 *
 * This module is the ONE place that knows the intent's shape, because two
 * display planes need the same bytes (the model-visible Leader notification
 * line and the GUI intervention card). Two interpretations of the same
 * record would drift; one function cannot.
 *
 * Totality: every entry point returns `undefined` instead of throwing. A
 * display copy that can fail an approval read would be worse than no copy at
 * all, so unexpected shapes are simply not displayed.
 *
 * @module @dsh-agent-team/runtime/control
 */
/** One displayed intent leaf: a scalar the renderer can print directly. */
export type HumanIntentLeaf = string | number | boolean;
/**
 * The structured, non-authoritative display copy of a review payload's
 * `intent` — scalar leaves only, canonical order, bounded strings.
 *
 * @param reviewPayload - the durable row's `reviewPayload` (any shape).
 * @returns the leaves, or `undefined` when the row carries no usable intent
 *   (legacy rows, team-tool rows without a payload, malformed shapes).
 */
export declare function humanIntentLeaves(reviewPayload: unknown): Readonly<Record<string, HumanIntentLeaf>> | undefined;
/**
 * The model-visible one-line form of the intent copy (`bash printf …`),
 * used by the Leader control notification. Byte-stable per record.
 *
 * @param reviewPayload - the durable row's `reviewPayload`.
 * @param max - the display bound of the whole line body.
 * @returns the line body, or `undefined` when there is no intent.
 */
export declare function humanIntentText(reviewPayload: unknown, max?: number): string | undefined;
//# sourceMappingURL=intent-display.d.ts.map