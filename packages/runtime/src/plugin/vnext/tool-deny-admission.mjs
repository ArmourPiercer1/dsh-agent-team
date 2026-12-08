/**
 * tool-deny-admission.mjs — the ONE decision "may this blueprint's
 * `capabilities.builtinToolDeny` names be applied by THIS runtime?".
 *
 * WHY THIS EXISTS (issue #823, round 132). `builtinToolDeny` was admitted by
 * the blueprint grammar as an exact `string[]` and then handed verbatim to
 * the host's public `tools.restrict({ deny })`. On the pinned rc.2/rc.5 hosts
 * that call REJECTS any name outside `globals ∪ ancestorScope.restrictableNames`
 * (`tools.restrict() names unknown global tool(s) "…"`), and the rejection sat
 * inside the live agent setup — so a single stale name (a tool that is not
 * loaded in this profile, or one registered in the agent's OWN scope and
 * therefore not restrictable) killed the whole row's boot. The row stayed
 * `failed`, every non-catalog remote method refused, and the only recovery was
 * a brand-new `rootSessionId`.
 *
 * The fix has two halves, and this module owns the shared vocabulary:
 *
 *   AUTHORING — a blueprint whose deny names are not in the REAL denyable
 *   surface of this profile is refused, typed, BEFORE any boot
 *   ({@link assessBuiltinToolDeny}). No hardcoded allowlist: the caller passes
 *   the surface it read from the live tool service. A surface this runtime
 *   cannot read refuses with `TOOL_DENY_SURFACE_UNAVAILABLE` — never a pass.
 *
 *   BOOT — a name that is unknown at application time is DROPPED with a
 *   non-silent warning instead of rejecting the row's boot
 *   ({@link partitionBuiltinToolDeny}). The row becomes usable; the warning is
 *   recorded on the durable compatibility state by the root.
 *
 * The module is PURE (no host imports, no I/O): the surface reader lives in
 * `tool-deny-surface.mjs`, and both the runtime and the authoring CLI can use
 * this vocabulary.
 *
 * @module @dsh-agent-team/runtime/src/plugin/vnext/tool-deny-admission
 */

/**
 * The typed refusal codes of this lane. They are stable wire/diagnostic
 * vocabulary (the value is carried in `details.code`, in a FATAL compatibility
 * detail, and in the `boot failed: <code>` readiness body).
 */
export const TOOL_DENY_REFUSAL_CODES = Object.freeze({
  /** A deny name exists but is not in the denyable surface observed here. */
  UNKNOWN_NAME: 'TOOL_DENY_UNKNOWN_NAME',
  /** The runtime cannot read a denyable tool surface at all. */
  SURFACE_UNAVAILABLE: 'TOOL_DENY_SURFACE_UNAVAILABLE',
})

/**
 * The two honest reasons a name can be outside the denyable surface. They are
 * part of the refusal/drop detail, never a substitute for the name.
 */
export const TOOL_DENY_REASONS = Object.freeze({
  /** Visible in the agent's own scope: `tools.restrict()` masks inherited tools only. */
  SCOPE_TOOL: 'preset/agent-scope tool: not denyable here',
  /** Not present in this profile's loaded tool surface at all. */
  NOT_LOADED: 'not loaded in this profile',
})

/** One refusal/drop record. */
/**
 * @typedef {object} ToolDenyNameRefusal
 * @property {string} name the denied tool name as authored (verbatim).
 * @property {string} templateId the blueprint template that declared it.
 * @property {string} code one of {@link TOOL_DENY_REFUSAL_CODES}.
 * @property {string} reason one of {@link TOOL_DENY_REASONS} (or the surface-unavailable detail).
 * @property {string} detail the operator-facing one-line explanation.
 */

/**
 * @typedef {object} DenyableToolSurface
 * @property {ReadonlySet<string>} denyable the names this runtime's
 *   `tools.restrict({deny})` accepts: the global tools ∪ the agent scope's
 *   ancestor (`preset`) registry's visible names.
 * @property {ReadonlySet<string>} scopeOnly names visible on the agent but NOT
 *   in the denyable set (the agent's own-scope registrations). They are the
 *   `SCOPE_TOOL` reason.
 * @property {boolean} complete false when the observation covers the global
 *   surface only (no agent/preset scope has been observed yet): preset/agent
 *   scope names cannot be classified, so an authoring check refuses the whole
 *   surface as unavailable rather than guessing.
 * @property {'declared'} [source] round 169: the observation came from a preset
 *   STANDING scope read before any agent bound (the declared surface).
 * @property {Readonly<Record<string, DenyableToolSurface>>} [roles] round 169:
 *   the per-role declared surfaces. The leader mounts `rootPresetId`, members
 *   mount `memberPresetId`; each template's deny names are classified against
 *   ITS OWN role's surface. Collapsing the two into one union would manufacture
 *   a false PASS whenever the presets differ.
 */

/**
 * The `capabilities.builtinToolDeny` entries of one blueprint, with the
 * declaring template id and the role.
 *
 * @param {object} blueprint a parsed TeamBlueprint.
 * @returns {readonly {templateId: string, role: 'leader'|'member', name: string}[]}
 */
export function builtinToolDenyEntries(blueprint) {
  const out = []
  const templates = [
    ...(blueprint?.leader ? [['leader', blueprint.leader]] : []),
    ...(Array.isArray(blueprint?.members)
      ? blueprint.members.map((member) => ['member', member])
      : []),
  ]
  for (const [role, template] of templates) {
    const deny = template?.capabilities?.builtinToolDeny
    if (!Array.isArray(deny)) continue
    for (const name of deny) {
      if (typeof name === 'string' && name.length > 0) {
        out.push({ templateId: String(template.templateId ?? ''), role, name })
      }
    }
  }
  return out
}

/**
 * The surface ONE template role's deny names are classified against.
 *
 * Legacy/observed observations carry no `roles` map: their single flat surface
 * is the answer for every role (byte-identical pre-round-169 behavior). A
 * declared observation carries a role map, and a role the map does not hold is
 * UNOBSERVABLE (`null`) — never the union of the other roles.
 *
 * @param {DenyableToolSurface|null|undefined} surface
 * @param {'leader'|'member'} role
 * @returns {DenyableToolSurface|null}
 */
function surfaceOfRole(surface, role) {
  if (surface === null || surface === undefined) return null
  const roles = surface.roles
  if (roles === undefined || roles === null) return surface
  const roleSurface = roles[role]
  return roleSurface === undefined || roleSurface === null ? null : roleSurface
}

/**
 * One unavailable-surface refusal row (the SAME typed class the pre-round-169
 * whole-surface refusal used; only the scope of the statement narrows to the
 * role that truly could not be observed).
 */
function surfaceUnavailableRefusal(name, templateId, role) {
  const reason = role === undefined
    ? 'no complete denyable tool surface has been observed in this runtime'
    : `no complete denyable tool surface has been observed for the ${role} role in this runtime`
  return {
    name,
    templateId,
    code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
    reason,
    detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: ${reason}; cannot validate '${name}' (refusing rather than passing an unchecked deny name)`,
  }
}

/**
 * Classify ONE name against an observed surface.
 *
 * @param {string} name
 * @param {DenyableToolSurface|null|undefined} surface
 * @returns {{code: string, reason: string, detail: string}|null} `null` when
 *   the name IS denyable here.
 */
export function classifyToolDenyName(name, surface) {
  if (surface === null || surface === undefined) {
    return {
      code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
      reason: 'this runtime exposes no readable tool surface; the name cannot be validated',
      detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: this runtime exposes no readable denyable tool surface, so '${name}' cannot be validated (refusing rather than passing an unchecked deny name)`,
    }
  }
  if (surface.denyable instanceof Set ? surface.denyable.has(name) : false) return null
  if (surface.scopeOnly instanceof Set && surface.scopeOnly.has(name)) {
    return {
      code: TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME,
      reason: TOOL_DENY_REASONS.SCOPE_TOOL,
      detail: `${TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME}: '${name}' is registered in an agent's own scope, not in the inherited (global ∪ preset) surface tools.restrict() can mask — ${TOOL_DENY_REASONS.SCOPE_TOOL}`,
    }
  }
  return {
    code: TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME,
    reason: TOOL_DENY_REASONS.NOT_LOADED,
    detail: `${TOOL_DENY_REFUSAL_CODES.UNKNOWN_NAME}: '${name}' is not in the denyable tool surface of this profile — ${TOOL_DENY_REASONS.NOT_LOADED}`,
  }
}

/**
 * The AUTHORING decision for one parsed blueprint.
 *
 * @param {object} blueprint
 * @param {DenyableToolSurface|null|undefined} surface the observation read
 *   from the live service; `null`/absent means this runtime cannot answer.
 * @returns {{ok: boolean, code: string|null, refusals: readonly ToolDenyNameRefusal[], detail: string|null}}
 */
export function assessBuiltinToolDeny(blueprint, surface) {
  const entries = builtinToolDenyEntries(blueprint)
  if (entries.length === 0) {
    return { ok: true, code: null, refusals: [], detail: null }
  }
  if (surface === null || surface === undefined) {
    const names = [...new Set(entries.map((entry) => entry.name))]
    return {
      ok: false,
      code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
      refusals: entries.map((entry) => ({
        name: entry.name,
        templateId: entry.templateId,
        code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
        reason: 'no complete denyable tool surface has been observed in this runtime',
        detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: no complete denyable tool surface has been observed in this runtime; cannot validate ${names.map((name) => `'${name}'`).join(', ')}`,
      })),
      detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: no complete denyable tool surface has been observed in this runtime; cannot validate builtinToolDeny [${names.join(', ')}] (refusing rather than passing)`,
    }
  }
  // Round 169: a DECLARED observation classifies each template against its own
  // role's surface. A flat (agent-observed) surface keeps the pre-round-169
  // whole-surface completeness gate byte-for-byte.
  const roleAware = surface.roles !== undefined && surface.roles !== null
  if (!roleAware && surface.complete !== true) {
    const names = [...new Set(entries.map((entry) => entry.name))]
    return {
      ok: false,
      code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
      refusals: entries.map((entry) => ({
        name: entry.name,
        templateId: entry.templateId,
        code: TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE,
        reason: 'no complete denyable tool surface has been observed in this runtime',
        detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: no complete denyable tool surface has been observed in this runtime; cannot validate ${names.map((name) => `'${name}'`).join(', ')}`,
      })),
      detail: `${TOOL_DENY_REFUSAL_CODES.SURFACE_UNAVAILABLE}: no complete denyable tool surface has been observed in this runtime; cannot validate builtinToolDeny [${names.join(', ')}] (refusing rather than passing)`,
    }
  }
  const refusals = []
  for (const entry of entries) {
    if (roleAware) {
      const roleSurface = surfaceOfRole(surface, entry.role)
      if (roleSurface === null || roleSurface.complete !== true) {
        refusals.push(surfaceUnavailableRefusal(entry.name, entry.templateId, entry.role))
        continue
      }
      const refusal = classifyToolDenyName(entry.name, roleSurface)
      if (refusal !== null) {
        refusals.push({
          name: entry.name,
          templateId: entry.templateId,
          code: refusal.code,
          reason: refusal.reason,
          detail: refusal.detail,
        })
      }
      continue
    }
    const refusal = classifyToolDenyName(entry.name, surface)
    if (refusal !== null) {
      refusals.push({
        name: entry.name,
        templateId: entry.templateId,
        code: refusal.code,
        reason: refusal.reason,
        detail: refusal.detail,
      })
    }
  }
  if (refusals.length === 0) return { ok: true, code: null, refusals: [], detail: null }
  return {
    ok: false,
    code: refusals[0].code,
    refusals,
    detail: `${refusals[0].code}: ${refusals.map((entry) => `${entry.name} (${entry.reason})`).join('; ')}`,
  }
}

/**
 * The BOOT partition: the names to hand to `tools.restrict({deny})`, and the
 * names this runtime must DROP with a warning. Never throws.
 *
 * @param {readonly string[]|undefined} denyNames
 * @param {DenyableToolSurface|null|undefined} surface
 * @returns {{accepted: readonly string[], dropped: readonly ToolDenyNameRefusal[]}}
 */
export function partitionBuiltinToolDeny(denyNames, surface) {
  if (!Array.isArray(denyNames) || denyNames.length === 0) {
    return { accepted: [], dropped: [] }
  }
  const accepted = []
  const dropped = []
  const seen = new Set()
  for (const name of denyNames) {
    if (typeof name !== 'string' || name.length === 0 || seen.has(name)) continue
    seen.add(name)
    const refusal = classifyToolDenyName(name, surface)
    if (refusal === null) {
      accepted.push(name)
    } else {
      dropped.push({ name, templateId: '', code: refusal.code, reason: refusal.reason, detail: refusal.detail })
    }
  }
  return { accepted, dropped }
}
