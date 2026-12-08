/**
 * context-root.mjs — the ONE way the product reads "the application's root
 * Context" from any Cordis context, across the pinned host generations.
 *
 * WHY THIS EXISTS (round 129, measured on 0.2.3-alpha.3). Cordis changed HOW the
 * root context is exposed:
 *
 *   rc.2 / rc.5 (`@deepseek-ai/cordis` as shipped by 0.2.0-rc.2 and 0.2.2-rc.5)
 *        `ctx.root` is a plain property every child context carries.
 *
 *   alpha.3
 *        `ctx.root` is GONE: the root is reachable only through the documented
 *        symbol key `Context.root` (`Symbol.for('cordis.root')`, so one shared
 *        symbol across copies). Reading `ctx.root` there throws the Reflect
 *        service's `cannot get property "root" without inject` — measured in
 *        `mountNativeToolModules` on the alpha host.
 *
 * The read is a PUBLIC CAPABILITY PROBE, not a version check and not a
 * try/catch fallback: `Symbol.for('cordis.root')` is present on alpha.3 and
 * absent on the two earlier hosts, so ONE probe answers which accessor the
 * loaded host actually exposes. Neither accessor is emulated: on the earlier
 * hosts the symbol simply does not exist, and on alpha.3 the symbol IS the
 * host's public root accessor.
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/context-root
 */

/**
 * The globally-registered Cordis root-context symbol (`Context.root` on the
 * hosts that expose it). `Symbol.for` — not a private copy — so the key is the
 * SAME one the host's own contexts are keyed by.
 */
export const CORDIS_ROOT_SYMBOL = Symbol.for('cordis.root')

/**
 * The root Context of the application, in whichever public form the loaded
 * host exposes it.
 *
 * @param {object} ctx - any Cordis context (root or child).
 * @returns {object} the root context (or the input, for a non-context).
 */
export function rootContextOf(ctx) {
  if (ctx === null || typeof ctx !== 'object') return ctx
  // alpha.3: the symbol key. Absent on the earlier hosts, where the probe is a
  // no-op READ (a symbol read never triggers the service-refusal path).
  const viaSymbol = ctx[CORDIS_ROOT_SYMBOL]
  if (viaSymbol !== undefined) return viaSymbol
  // rc.2 / rc.5: the plain property.
  return ctx.root
}
