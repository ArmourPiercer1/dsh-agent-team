/**
 * Alpha.5 P1-02/P1-03 — locator algebra for the two-axis policy.
 *
 * WHAT THIS MODULE DECIDES: whether one authored locator lies inside another
 * (subtree containment), and how two path rule sets intersect. It is PURE:
 * no filesystem, no provider, no clock, no normalization of the STORED
 * strings — matching canonicalizes into a comparison key and throws that key
 * away.
 *
 * WHY CONTAINMENT IS NEEDED EVEN IN P1-02: the plan's own example is a Member
 * ceiling `/work/a` narrowed by a tool lane `/work/a/docs`. Exact string
 * equality would erase that intersection (both sides "restricted" but with
 * different strings), i.e. it would silently DENY a legal call; and the
 * inverse mistake — a prefix match without a boundary — would let
 * `/work/a` cover `/work/ab`, silently widening a ceiling. Both are pinned.
 *
 * P1-03 OWNS THE REST: exact-vs-subtree authoring semantics are settled HERE
 * (an `allow` locator is a subtree root; `..` never folds; `/work/a` never
 * covers `/work/ab`), together with the "native write/edit requires read"
 * check. The controlled Provider's own path RESOLUTION / file identity
 * (symlinks, hardlink aliases) and the "unknown Provider capability => refuse"
 * law live in `provider-capabilities.ts`; this module deliberately does NOT
 * touch the filesystem, so it cannot decide aliases — it only decides segment
 * containment over authored strings (and over a Provider-resolved string, when
 * the caller passes one back in).
 *
 * @module @dsh-agent-team/domain/blueprint/path-rules
 */

export interface PathRuleSet {
  readonly mode: 'all' | 'restricted'
  readonly allow: readonly string[]
  readonly ask: readonly string[]
  readonly deny: readonly string[]
}

/** One comparison key: the path segments, plus whether it is absolute. */
export interface LocatorKey {
  readonly absolute: boolean
  readonly segments: readonly string[]
}

/**
 * Canonicalize ONE authored locator into a comparison key.
 *
 * - separators `/` and `\` both separate segments (a Windows-authored locator
 *   must not become one giant segment);
 * - empty segments collapse (`/work//a` ≡ `/work/a`), and a trailing separator
 *   is dropped (`/work/a/` ≡ `/work/a`) FOR COMPARISON ONLY;
 * - `.` segments are dropped (`./out` ≡ `out`);
 * - `..` cannot occur (the v4 grammar refuses it at authoring time); if one
 *   appears here anyway, the key keeps it as a literal segment rather than
 *   folding it — folding would be a normalization the schema phase forbids.
 */
export function toLocatorKey(locator: string): LocatorKey {
  const absolute = locator.startsWith('/') || locator.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(locator)
  const segments = locator
    .split(/[/\\]+/)
    .filter((segment) => segment !== '' && segment !== '.')
  return Object.freeze({ absolute, segments: Object.freeze(segments) })
}

/**
 * `parent` covers `child` iff every parent segment is a leading segment of the
 * child, with an ABSOLUTE/relative agreement and a real segment boundary:
 * `/work/a` covers `/work/a`, `/work/a/f`, `/work/a/`, but NOT `/work/ab`.
 * `/` (no segments) covers every absolute locator; a bare relative root covers
 * every relative locator.
 */
export function coversLocator(parent: string, child: string): boolean {
  return keyCovers(toLocatorKey(parent), toLocatorKey(child))
}

export function keyCovers(parent: LocatorKey, child: LocatorKey): boolean {
  if (parent.absolute !== child.absolute) return false
  if (parent.segments.length === 0) return true
  if (parent.segments.length > child.segments.length) return false
  return parent.segments.every((segment, index) => child.segments[index] === segment)
}

/**
 * Do two authored locators denote the same location? Equality is decided on the
 * COMPARISON KEY only, so `/work/a/`, `/work/a/.` and `/work/a` are equivalent
 * while `/work/a/../b` is NOT `/work/b` (`..` is never folded) and an absolute
 * locator is never equivalent to a relative one.
 */
export function locatorsEquivalent(left: string, right: string): boolean {
  const leftKey = toLocatorKey(left)
  const rightKey = toLocatorKey(right)
  return leftKey.absolute === rightKey.absolute &&
    leftKey.segments.length === rightKey.segments.length &&
    leftKey.segments.every((segment, index) => rightKey.segments[index] === segment)
}

/** Does the lane allow this location (subtree-aware)? */
export function laneCoversAllow(lane: PathRuleSet, locator: string): boolean {
  const key = toLocatorKey(locator)
  if (lane.mode === 'all') return !laneCoversDeny(lane, locator)
  return lane.allow.some((allowed) => keyCovers(toLocatorKey(allowed), key))
}

/** Does the lane deny this location (subtree-aware)? */
export function laneCoversDeny(lane: PathRuleSet, locator: string): boolean {
  const key = toLocatorKey(locator)
  return lane.deny.some((denied) => keyCovers(toLocatorKey(denied), key))
}

/**
 * Does the lane `ask` for this location (subtree-aware)?
 *
 * `ask` is a DECLARED disposition — precedence `deny > ask > allow` — never a
 * grant, so this predicate is what lets the admission plane SEE it. It is
 * deliberately separate from {@link locatorWithinRuleSet}: that predicate
 * answers "is this inside an allow subtree", which is ALSO true for a locator
 * an `ask` covers (the compiler keeps an ask only where the intersection still
 * allows that location). Reading only the allow/deny halves
 * (A5-DUAL-PLANE-01) silently promoted such a locator to `allow`, i.e. it
 * auto-approved a call whose declared disposition is "requires approval".
 *
 * PURE, like the rest of this module: authored-string containment only; the
 * resolved (symlink/hardlink) identity is re-tested by
 * `provider-capabilities.ts` on the canonical path.
 */
export function laneCoversAsk(lane: PathRuleSet, locator: string): boolean {
  const key = toLocatorKey(locator)
  return lane.ask.some((asked) => keyCovers(toLocatorKey(asked), key))
}

/** The closed per-lane disposition vocabulary for one authored locator. */
export type LaneLocatorDisposition = 'allow' | 'ask' | 'deny'

/**
 * Decide ONE authored locator against ONE lane.
 *
 * Precedence is strict and fail-closed: an explicit (subtree) deny wins, then
 * `ask` (never promoted to allow), then an `all` lane or a covering allow
 * locator. A locator covered by no allow locator is `deny` — absence of an
 * allow is never permission. This is still a PURE authored-string decision;
 * symlink/hardlink identity is resolved by `provider-capabilities.ts`.
 */
export function matchLocator(lane: PathRuleSet, locator: string): LaneLocatorDisposition {
  if (laneCoversDeny(lane, locator)) return 'deny'
  const key = toLocatorKey(locator)
  if (lane.ask.some((asked) => keyCovers(toLocatorKey(asked), key))) return 'ask'
  if (lane.mode === 'all') return 'allow'
  return lane.allow.some((allowed) => keyCovers(toLocatorKey(allowed), key)) ? 'allow' : 'deny'
}

/**
 * Intersect two ALLOW locator lists. A subtree union intersects by keeping the
 * NARROWER locator of each related pair, dropping unrelated pairs entirely:
 * `/work/a` ∩ `/work/a/docs` → `/work/a/docs`; `/work/a` ∩ `/work/c` → nothing.
 * A locator belonging to two disjoint subtrees is never synthesized.
 */
export function intersectAllowLocators(left: readonly string[], right: readonly string[]): readonly string[] {
  const out: string[] = []
  for (const leftLocator of left) {
    const leftKey = toLocatorKey(leftLocator)
    for (const rightLocator of right) {
      const rightKey = toLocatorKey(rightLocator)
      if (keyCovers(leftKey, rightKey)) {
        if (!out.includes(rightLocator)) out.push(rightLocator)
      } else if (keyCovers(rightKey, leftKey)) {
        if (!out.includes(leftLocator)) out.push(leftLocator)
      }
    }
  }
  return Object.freeze(out)
}

function unionLocators(...lists: readonly (readonly string[])[]): readonly string[] {
  const out: string[] = []
  for (const list of lists) {
    for (const locator of list) if (!out.includes(locator)) out.push(locator)
  }
  return Object.freeze(out)
}

/**
 * The one two-axis path intersection:
 *   effective = memberCeiling ∩ toolRestriction
 * where a tool `all` lane is expressed by the caller as the Member lane itself
 * (`no-additional-narrowing` is resolved in `compile.ts`, which owns that
 * vocabulary). Both inputs are rule sets here.
 *
 * Disposition law (conservative, never widens):
 *  - mode is `all` only when BOTH lanes are `all`;
 *  - an `all` side is the IDENTITY of the intersection: it contributes no
 *    narrowing, so the other side's allow list is the effective allow list
 *    (treating `all` as `allow: []` would turn every "no Member narrowing"
 *    declaration into deny-everything);
 *  - otherwise allow keeps the narrower related subtree of each pair;
 *  - deny is the UNION (a deny on either axis survives);
 *  - `ask` is the STRICTER disposition: an ask survives if BOTH lanes PERMIT
 *    that location — "permit" is the lane's own disposition not being `deny`,
 *    so a lane that ASKS for a location permits it subject to approval, and a
 *    location that is only in the other lane's allow list is still permitted.
 *    The ask is never promoted to allow. Any surviving ask that is denied on
 *    either axis is dropped (deny wins).
 *
 * WHY "BOTH PERMIT" AND NOT "THE INTERSECTION'S ALLOW COVERS IT" (G11): a v4
 * lane may be authored as a PURE ask — `{allow: [], ask: [p]}` — which the
 * grammar accepts and `matchLocator` reads as `ask` for `p` and `deny`
 * everywhere else. Requiring the intersection's ALLOW list to cover `p`
 * dropped that ask (the intersection of an empty allow with anything is
 * empty), so `{allow: [], ask: [p]} ∩ {allow: [p]}` compiled to deny-all.
 * That is not a narrowing, it is a LOSS of the authored disposition: the call
 * that should have been asked was refused as out-of-lane. The corrected rule
 * preserves the ask and widens nothing — the result is `{allow: [], ask: [p]}`,
 * so every other locator is still denied and `p` still requires approval.
 */
export function intersectPathRuleSets(member: PathRuleSet, tool: PathRuleSet): PathRuleSet {
  const allow =
    member.mode === 'all' && tool.mode === 'all'
      ? Object.freeze([])
      : member.mode === 'all'
        ? Object.freeze([...tool.allow])
        : tool.mode === 'all'
          ? Object.freeze([...member.allow])
          : intersectAllowLocators(member.allow, tool.allow)
  const deny = unionLocators(member.deny, tool.deny)
  const mode: 'all' | 'restricted' = member.mode === 'all' && tool.mode === 'all' ? 'all' : 'restricted'
  // A parent ask still applies when the opposite operand grants only a
  // descendant. Clip the pending scope to that grant before checking denials.
  function pendingWithin(asking: PathRuleSet, other: PathRuleSet): readonly string[] {
    if (other.mode === 'all') return asking.ask
    const permitted = [...other.allow, ...other.ask]
    return asking.ask.flatMap((path) =>
      permitted.some((root) => coversLocator(root, path))
        ? [path]
        : permitted.filter((root) => coversLocator(path, root)))
  }
  const ask = unionLocators(pendingWithin(member, tool), pendingWithin(tool, member))
    .filter((path) => !laneCoversDeny(member, path) && !laneCoversDeny(tool, path))
  return Object.freeze({
    mode,
    allow,
    ask: Object.freeze(ask),
    deny,
  })
}

/**
 * Normalize ONE authored (or already-projected) v4 lane into a frozen
 * `PathRuleSet`: `mode: 'all'` iff the lane says so, and the three locator
 * lists keep only string entries in authored order. There is ONE normalizer on
 * purpose — the compiler and the product-declaration reconciliation read lanes
 * through this function, so one authored lane can never acquire two meanings.
 */
export function toPathRuleSet(lane: unknown): PathRuleSet {
  const record: Readonly<Record<string, unknown>> =
    typeof lane === 'object' && lane !== null && !Array.isArray(lane)
      ? (lane as Readonly<Record<string, unknown>>)
      : Object.freeze({})
  const list = (key: string): readonly string[] => Object.freeze(
    Array.isArray(record[key]) ? (record[key] as unknown[]).filter((item): item is string => typeof item === 'string') : [],
  )
  return Object.freeze({
    mode: record['mode'] === 'all' ? 'all' : 'restricted',
    allow: list('allow'),
    ask: list('ask'),
    deny: list('deny'),
  })
}
