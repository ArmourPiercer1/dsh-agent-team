/**
 * team-preset-tools.mjs — the ONE home for "which host preset rows a shipped Team preset does NOT carry".
 *
 * WHY A REMOVAL AND NOT A POLICY
 * ------------------------------
 * A Team preset is the set of tool rows a governed Member is composed with. Two classes of host row
 * cannot be in that set without handing the Member a path the TeamSession centre does not mediate:
 *
 *   - SIDE_CHANNEL: the row exposes tools that spawn or message agents OUTSIDE the TeamSession
 *     (`subagent`, `subagent_fork`, `send_message`, `interrupt_agent`, `workflow`). A Member that
 *     owns one of those is a second, unrecorded delegation path beside `team_delegate`; the centre
 *     never sees the child, its budget, or its result. `builtinToolDeny` can refuse the NAME at
 *     admission, but "the name is refused" is a second barrier, not a reason to ship the row.
 *   - HOST_MUTATION: the row mutates the HOST installation (`plugin add/remove/enable`, marketplace
 *     installs). Those writes land outside every Team lane and outside the Member's declared
 *     workspace, and no lane can admit or deny them.
 *
 * `workflow-ptc` is a THIRD case: PTC is not supported by product ruling (owner ruling
 * `docs/reviews/20261124-0151.txt` §PTC, 2026-11-24; see `ptc-product-ruling.mjs`). It is not
 * "unused" — the capability does not exist in this generation, so a preset must not declare a row
 * that can only fail.
 *
 * A row is NOT removed merely because one supported host lacks it. The plugin supports two host
 * releases (`0.2.0-rc.2 || 0.2.2-rc.5`) whose bases compose different rows, and a row shipped to a
 * host that has no such plugin never gets a fiber — the preset registry then reports the WHOLE preset
 * broken ("never started"). Deleting the row would fix that by silently taking the tool away from the
 * newer host, where it works. Instead the shipped row carries a Loader-level AVAILABILITY GUARD
 * ({@link hostAvailabilityGuard}): `disabled: !!js` evaluates, at mount time, whether the row's plugin
 * package actually resolves; where it does not, the row is skipped (registry: not broken), and where
 * it does, the row mounts enabled. So one shipped preset serves both hosts, with the newer host
 * keeping every tool. The fact of which rows need a guard — and which host lacks them — is measured
 * and pinned in `team-preset-bases.json` (`hostGuards`), never asserted by hand.
 *
 * NOTHING is removed for "we don't use it". Every entry below names the unmediated path (or the
 * product ruling) that forces the removal. If a reviewer cannot see the side channel or the host
 * write in the entry, the entry is wrong.
 *
 * WHY DERIVATION AND NOT TWO HAND-WRITTEN LISTS
 * ---------------------------------------------
 * The shipped presets live in `cordis.patch.yml`; the rule lives here; the host base rows live in
 * `team-preset-bases.json`. `scripts/gen-team-presets.mjs` composes the three and `--check` fails on
 * any drift, so a hand edit of the generated block (or a re-pin of the bases without re-running the
 * generator) is a red gate, not a silent divergence.
 *
 * @module packages/runtime/src/plugin/vnext/team-preset-tools
 */

/**
 * Closed reason vocabulary. `detail` is the single sentence a reviewer reads in
 * `docs/TEAM-PRESETS.md`; the per-row `why` is the row-specific instance.
 */
export const REASON_CODES = Object.freeze({
  SIDE_CHANNEL: Object.freeze({
    summary: 'spawns, messages or forks agents outside the TeamSession centre',
    detail:
      'The row exposes a delegation/agent-control tool this plugin does not mediate. A Member holding it can start or steer work that the TeamSession never records; `team_delegate` and the centre ledger are then not the only path, which is the whole point of governing the Member.',
  }),
  HOST_MUTATION: Object.freeze({
    summary: 'mutates the host installation, not the workspace',
    detail:
      'The row writes the HOST profile (install/enable/remove plugin, marketplace install). Those writes are outside the Member workspace and outside every Team lane, so no lane can admit, deny or record them.',
  }),
  PTC_UNSUPPORTED: Object.freeze({
    summary: 'PTC is unsupported by product ruling',
    detail:
      'Owner ruling `docs/reviews/20261124-0151.txt` §PTC (2026-11-24) closes PTC/`run_code` for this generation. A preset must not declare a row whose only reachable outcome is failure.',
  }),
  HOST_INSPECTION_SIDE_CHANNEL: Object.freeze({
    summary: 'reads host runtime state through a lane this plugin does not govern',
    detail:
      'The row injects the host `cordisInspect` service and exposes read-only host inspection (`cordis_inspect_list` / `cordis_inspect_query`) to the Member. It is not lane-governed by this plugin: no Team lane admits, denies or records these calls, and they disclose live host service/event/slot state that the centre does not enumerate. Removing the row is the removal of an unmediated host-visibility channel, not a claim that inspection is dangerous in general.',
  }),
})

/**
 * THE RULE — ordered rows removed from every shipped Team preset.
 *
 * `group` is the enclosing `cordis:group` row id (the generator drops the group once every one of its
 * children is gone; a group row is never left behind holding nothing). `rowId` is the child row that
 * carries the tools.
 */
export const UNSUPPORTED_TOOL_ROWS = Object.freeze([
  Object.freeze({
    rowId: 'tool-subagent-control',
    group: 'delegation',
    reason: 'SIDE_CHANNEL',
    tools: Object.freeze(['interrupt_agent', 'list_agents', 'send_message']),
    why: '`send_message` and `interrupt_agent` reach an agent the TeamSession did not create; `list_agents` enumerates that other tree. The centre records none of the three.',
  }),
  Object.freeze({
    rowId: 'tool-subagent',
    group: 'delegation',
    reason: 'SIDE_CHANNEL',
    tools: Object.freeze(['subagent']),
    why: '`subagent` spawns a child agent (its own provider/session) that the TeamSession never enumerates: no team row, no delegation record, no budget, no archive.',
  }),
  Object.freeze({
    rowId: 'tool-subagent-fork',
    group: 'delegation',
    reason: 'SIDE_CHANNEL',
    tools: Object.freeze(['subagent_fork']),
    why: '`subagent_fork` copies the conversation into a child agent that the centre never sees — a fork of the Member turn outside the TeamSession record.',
  }),
  Object.freeze({
    rowId: 'workflow-ptc',
    group: 'delegation',
    reason: 'PTC_UNSUPPORTED',
    tools: Object.freeze(['run_code']),
    why: 'PTC/`run_code` is closed for this generation by owner ruling (2026-11-24). The row is removed rather than shipped as a guaranteed typed refusal.',
  }),
  Object.freeze({
    rowId: 'tool-workflow',
    group: 'delegation',
    reason: 'SIDE_CHANNEL',
    tools: Object.freeze(['workflow']),
    why: '`workflow` fans work out to subagents from inside a script; none of those children or their results pass through the TeamSession centre.',
  }),
  Object.freeze({
    rowId: 'tool-plugin-manager',
    reason: 'HOST_MUTATION',
    tools: Object.freeze(['plugin_add', 'plugin_remove', 'plugin_enable', 'plugin_list']),
    why: 'install/remove/enable write the HOST profile — a durable host mutation a Member workspace lane cannot see or undo.',
  }),
  Object.freeze({
    rowId: 'tool-plugin-market',
    reason: 'HOST_MUTATION',
    tools: Object.freeze(['market_search', 'market_install']),
    why: 'marketplace install performs the same host-profile write from a remote catalog; the catalog choice is not a Team decision.',
  }),
  Object.freeze({
    rowId: 'tool-cordis',
    reason: 'HOST_INSPECTION_SIDE_CHANNEL',
    tools: Object.freeze(['cordis_inspect_list', 'cordis_inspect_query']),
    why: 'read-only host inspection is not lane-governed here: the tools disclose live host service/event/composition state to the Member with no admission, denial or ledger row from the centre.',
  }),
])

/**
 * The work surface the shipped Team presets carry: every base row that survives the removal rule.
 *
 * Some of these rows are not composed by EVERY supported host (`time-context`, `tool-schedule`,
 * `tool-office` are declared by the `0.2.2-rc.5` bases only). They are not removed and they are not
 * special-cased by hand: `team-preset-bases.json` `hostGuards` records which rows the body-source
 * host declares and the older host lacks, and the generator attaches the generic
 * {@link hostAvailabilityGuard} to each one. Listed once so a reviewer can check the boundary (docs
 * table cites it).
 */
export const RETAINED_ROWS = Object.freeze([
  'persona',
  'agent-instructions',
  'tool-bash',
  'tool-pwsh',
  'tool-fs',
  'tool-fs-search',
  'tool-jobs',
  'skill-filesystem',
  'tool-skill',
  'command-goal',
  'tool-goal',
  'planning',
  'compaction',
  'tool-ask-user',
  'tool-todo',
  'tool-web',
  'present',
  'time-context',
  'tool-schedule',
  'tool-office',
])

/**
 * The Loader-level availability guard for one host plugin package.
 *
 * The expression is evaluated by `@deepseek-ai/cordis-plugin-loader` when the config tree is read
 * (`!!js` → `interpolate(ctx, …)`), i.e. BEFORE the row would mount. `pluginPackages` is the public
 * profile-resolution service (`@deepseek-ai/dsh-app-boot` `PluginPackages`), installed by the CLI
 * before any preset entry mounts; `packageOf(name, parentURL)` resolves the specifier the same way
 * the Loader will, from the profile's own `baseUrl`. When the package is absent the row is
 * `disabled`, which the preset registry skips instead of reporting the preset broken. When the
 * service itself is absent (a bare embedder booting without the CLI) the optional chain yields
 * `undefined` and the row stays skipped — the safe direction, since such a boot cannot resolve the
 * plugin either.
 *
 * @param {string} packageName - the host plugin package the row needs (e.g. `@deepseek-ai/dsh-tool-office`).
 * @returns {string} the guard source, WITHOUT the `!!js ` tag (the YAML dialect adds it).
 */
export function hostAvailabilityGuard(packageName) {
  if (typeof packageName !== 'string' || packageName === '') {
    throw new Error('hostAvailabilityGuard needs a plugin package name')
  }
  return `ctx.get('pluginPackages')?.packageOf(${JSON.stringify(packageName)}, baseUrl) === undefined`
}

/**
 * Turn a host `disabled` value plus a guard into one expression.
 *
 * A host `disabled` reaches the pin as a `{ $js }` node (a Loader-tagged expression) or as a plain
 * boolean — never as pre-tagged text, because a quoted `"!!js …"` STRING would be truthy to the
 * Loader and disable the row unconditionally. The merged value is therefore `{ $js }` too.
 */
function mergeDisabled(existing, guard) {
  if (existing === true) return true // already never mounts: the guard cannot widen it
  if (existing === undefined || existing === null || existing === false) return { $js: guard }
  const source =
    typeof existing === 'string'
      ? existing.replace(/^!!js\s+/, '')
      : typeof existing?.$js === 'string'
        ? existing.$js
        : String(existing)
  return { $js: `(${source}) || (${guard})` }
}

/**
 * Return a COPY of a preset row with the availability guards applied to the named rows.
 *
 * Pure: the pinned base is never mutated (the generator re-derives from it for `--check`). A row that
 * already carries a host `disabled` expression keeps it — the guard is OR-ed onto it, so the host
 * condition still wins where it disables, and the guard only adds the "this host does not have the
 * plugin" case. A row whose host value is already `true` stays `true`.
 *
 * @param {object} presetRow - the derived preset row (as returned by {@link deriveTeamPresetRow}).
 * @param {Array<{ rowId: string, package: string }>} guards - `team-preset-bases.json` `hostGuards[base]`.
 * @returns {object} the guarded preset row (a new object; nested rows are copied on the guarded path).
 */
export function applyHostGuards(presetRow, guards) {
  if (!presetRow || typeof presetRow !== 'object') throw new Error('applyHostGuards needs a preset row')
  const byId = new Map()
  for (const entry of guards ?? []) {
    if (!entry || typeof entry.rowId !== 'string' || typeof entry.package !== 'string') {
      throw new Error('applyHostGuards received a malformed guard entry (rowId + package required)')
    }
    byId.set(entry.rowId, hostAvailabilityGuard(entry.package))
  }
  const apply = (rows) =>
    rows.map((row) => {
      if (!row || typeof row !== 'object') return row
      const guard = byId.get(row.id)
      const next = Array.isArray(row.config) ? { ...row, config: apply(row.config) } : { ...row }
      if (guard !== undefined) next.disabled = mergeDisabled(row.disabled, guard)
      return next
    })
  const plugins = Array.isArray(presetRow?.config?.plugins) ? presetRow.config.plugins : null
  if (!plugins) throw new Error('applyHostGuards needs a preset row with config.plugins')
  return { ...presetRow, config: { ...presetRow.config, plugins: apply(plugins) } }
}

/** The prefix every shipped Team preset's persona carries, AHEAD of the host base prefix verbatim. */
export const TEAM_PERSONA_PREFIX =
  'You are a TEAM MEMBER in a governed DSH Agent Team. Work reaches you only through the TeamSession centre: report through the Team tools, keep every artifact inside the session workspace, and do not look for another way to start, message or fork agents.'

/** The suffix every shipped Team preset's persona carries, AFTER the host base prefix verbatim. */
export const TEAM_PERSONA_SUFFIX =
  'Team presets ship without the host delegation and plugin-manager tool rows; if you believe such a tool is needed, ask the Leader instead of reaching for a side channel.'

/**
 * The two presets this package ships. `order` is deliberately above the host's own (`standard` 1,
 * `cordis` 4) and near the sandbox-first governed Member (50): these are TEAM presets, and their ids
 * (`team-*`) make them explicit rather than silently shadowing a host default.
 */
export const TEAM_PRESET_SPECS = Object.freeze([
  Object.freeze({
    presetId: 'team-standard',
    rowId: 'preset-team-standard',
    base: 'standard',
    order: 60,
    summary: 'the host `standard` capability set, minus the rows a governed Member cannot hold',
    intendedRoles: Object.freeze(['implementer', 'reviewer', 'tester']),
  }),
  Object.freeze({
    presetId: 'team-cordis',
    rowId: 'preset-team-cordis',
    base: 'cordis',
    order: 61,
    summary: 'the host `cordis` capability set (plugin-authoring skills), minus the same rows',
    intendedRoles: Object.freeze(['plugin-author', 'composition-reviewer']),
  }),
])

/** Marker lines the generator owns inside `cordis.patch.yml`. Anything between them is generated. */
export const GENERATED_BLOCK_BEGIN = '# >>> GENERATED: shipped Team presets (scripts/gen-team-presets.mjs) — do not edit by hand'
export const GENERATED_BLOCK_END = '# <<< GENERATED: shipped Team presets'

/**
 * Derive one preset's plugin rows from a pinned host base.
 *
 * @param {{ order?: number, plugins: object[] }} base - pinned base (`team-preset-bases.json` `bases[id]`).
 * @param {{ presetId: string }} spec - the entry from {@link TEAM_PRESET_SPECS}.
 * @returns {{ plugins: object[], removed: object[], addedPersona: object }}
 */
export function deriveTeamPresetPlugins(base, spec) {
  const source = Array.isArray(base?.plugins) ? base.plugins : null
  if (!source) throw new Error(`base for ${spec.presetId} has no plugins list`)
  // Preset rows nest one level (a `cordis:group` row's children live in its `config` list), so the
  // "does this base carry the row" test must look inside groups as well as at the top level.
  const baseIds = new Set()
  const collectIds = (rows) => {
    for (const row of rows) {
      if (!row || typeof row !== 'object') continue
      if (typeof row.id === 'string') baseIds.add(row.id)
      if (Array.isArray(row.config)) collectIds(row.config)
    }
  }
  collectIds(source)
  const removed = []
  const dropIds = new Set()
  for (const entry of UNSUPPORTED_TOOL_ROWS) {
    if (!baseIds.has(entry.rowId)) continue // not every base carries every row (tool-cordis: cordis only)
    dropIds.add(entry.rowId)
    removed.push(entry)
  }
  // A group whose children are ALL removed must go too; a group left holding nothing is a
  // composition row that mounts nothing and reads as an intentional empty scope.
  const groupsToDrop = new Set()
  for (const row of source) {
    if (!row || row.name !== 'cordis:group' || !Array.isArray(row.config)) continue
    const childIds = row.config.map((child) => child?.id)
    if (childIds.length > 0 && childIds.every((childId) => dropIds.has(childId))) groupsToDrop.add(row.id)
  }
  const plugins = []
  for (const row of source) {
    if (dropIds.has(row.id) || groupsToDrop.has(row.id)) continue
    plugins.push(row)
  }
  // The persona is the one row we MODIFY: the base prefix stays byte-verbatim and the Team role is a
  // prefix + suffix around it, so updating the host base never means editing Team wording.
  const persona = plugins.find((row) => row?.id === 'persona')
  if (!persona) throw new Error(`base for ${spec.presetId} has no persona row`)
  const basePrefix = persona.config?.prefix
  if (typeof basePrefix !== 'string' || basePrefix === '') {
    throw new Error(`base persona for ${spec.presetId} has no string prefix to preserve`)
  }
  const nextPersona = {
    ...persona,
    config: {
      ...persona.config,
      prefix: `${TEAM_PERSONA_PREFIX}\n\n${basePrefix}`,
      suffix: TEAM_PERSONA_SUFFIX,
    },
  }
  plugins[plugins.indexOf(persona)] = nextPersona
  return { plugins, removed, addedPersona: nextPersona }
}

/** The full declaration a shipped preset row carries (`@deepseek-ai/dsh-agent-preset` config.…). */
export function deriveTeamPresetRow(base, spec) {
  const { plugins, removed, addedPersona } = deriveTeamPresetPlugins(base, spec)
  return {
    row: {
      id: spec.rowId,
      name: '@deepseek-ai/dsh-agent-preset',
      config: {
        id: spec.presetId,
        order: spec.order,
        plugins,
      },
    },
    removed,
    addedPersona,
  }
}
