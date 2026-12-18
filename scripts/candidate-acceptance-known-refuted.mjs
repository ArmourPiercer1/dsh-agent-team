/**
 * candidate-acceptance-known-refuted.mjs — THE enumeration of judges that may pass
 * a candidate/version gate while being REFUTED.
 *
 * ONE DECLARATION, TWO READERS. The gate (`scripts/candidate-acceptance-gate.mjs`)
 * grades its judge population against this map, and the version-gate verifier
 * (`scripts/version-gate-verify.mjs`) refuses a receipt whose known-refuted set is
 * not EXACTLY these ids. Keeping one module is why the verifier cannot drift into
 * accepting a set the gate would have failed, and why adding an exemption is a
 * visible edit to one reviewed file (2026-11-25 version-gate round).
 *
 * IT IS A LITERAL id → citation MAP. Nothing is matched by prefix, suffix or
 * pattern: a new REFUTED judge does NOT inherit an exemption, and removing an entry
 * makes both the gate and the verifier RED until the enumeration is deliberately
 * edited in review.
 *
 * The 2026-11-24 exception in dev/agent-workflow/evidence/ute-a1/SCOPE-subprocess-ask.md
 * was superseded by the 2026-12-12
 * per-call approval decision (docs/design/27-execution-plane.md §3.5).
 * PR #908 run 49095273279 recorded PROVEN on both hosts. A regression must
 * fail the gate, including a receipt that still declares the old exception.
 *
 * @type {Readonly<Record<string, Readonly<{citation: string, review: string, reason: string}>>>}
 */
export const KNOWN_REFUTED = Object.freeze({})

/** The closed id set the version gate may accept. Derived, never re-typed. */
export const KNOWN_REFUTED_IDS = Object.freeze(Object.keys(KNOWN_REFUTED).sort())
