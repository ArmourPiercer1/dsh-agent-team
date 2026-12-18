/**
 * T2 — Built-in tool deny adapter.
 *
 * Apply a deny list to the agent's built-in tool surface through the
 * public `agentCtx.tools.restrict({ deny: [...] })` seam and a dispatch guard on registry hosts. The
 * adapter does NOT modify global registries, re-register built-in tools,
 * or access private registry internals.
 *
 * Design principles:
 * - Empty deny → identity / no-op (zero calls to restrict()).
 * - Duplicates → deduplicated before the call.
 * - Returns a disposer for cleanup on agent close.
 *
 * @module @dsh-agent-team/tools/builtin-deny
 */

export interface ToolRestrictionDisposer {
  dispose(): void
}

/**
 * Apply a built-in tool deny list to one agent context.
 *
 * @param agentCtx - the agent-scoped context with a `tools.restrict()`
 *   method (the public restriction seam).
 * @param deniedNames - the deny list (may contain duplicates; deduped).
 * @returns a disposer. Call `dispose()` when the agent closes to unwind
 *   the restriction scope. For an empty deny list the returned disposer
 *   is a no-op.
 */
export function applyBuiltInToolDeny(
  agentCtx: { tools: {
    restrict: (opts: { deny: string[] }) => () => void
    include?: unknown
    guard?: (check: (exec: { name: string }) => string | undefined) => () => void
  } },
  deniedNames: readonly string[],
): ToolRestrictionDisposer {
  // Deduplicate while preserving first-seen order
  const uniqueDenied = [...new Set(deniedNames)]

  // Empty deny → no-op (zero calls to restrict)
  if (uniqueDenied.length === 0) {
    return { dispose: () => {} }
  }

  // P0-2 (hardening §4): the public seam is `restrict(filter): () => void` —
  // the RETURNED function is the exact disposer that lifts this restriction.
  // CAPTURE it (the previous adapter modeled the seam as returning void and
  // returned a no-op disposer, so the restriction was never explicitly
  // unwound). dispose() invokes the captured upstream disposer EXACTLY ONCE
  // (idempotent); a double dispose is a no-op. If the live close already
  // best-effort-catches disposer exceptions, the adapter does not re-swallow.
  const lift = agentCtx.tools.restrict({ deny: uniqueDenied })
  // An agent's own registrations are outside inherited restrictions.
  // Guard the same names at dispatch, including later registrations.
  let unguard: (() => void) | undefined
  try {
    if (typeof agentCtx.tools.include === 'function') {
      if (typeof agentCtx.tools.guard !== 'function') {
        throw new Error('builtinToolDeny requires a scoped dispatch guard for registry tools')
      }
      unguard = agentCtx.tools.guard(exec =>
        uniqueDenied.includes(exec.name) ? 'builtinToolDeny: ' + exec.name : undefined)
    }
  } catch (error) {
    lift()
    throw error
  }
  let disposed = false

  return {
    dispose(): void {
      if (disposed) return
      disposed = true
      try { lift() } finally { unguard?.() }
    },
  }
}
