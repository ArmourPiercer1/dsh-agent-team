#!/usr/bin/env node
/**
 * trial-profile-preflight.mjs — prove the TRIAL profile layer composes every
 * ancestor-scope service the shipped Member preset injects.
 *
 * WHY THIS EXISTS (issue #827, measured stock install 2026-12-04).
 * `docs/trial/install-trial-profile.sh` wrote a governed Team row whose
 * `memberPresetId` is `a5sf-governed-member`. That preset carries a
 * `@deepseek-ai/dsh-tool-bash-persistent` row, whose module injects
 * `["tools", "terminals"]`. `tools` is provided by the host's base bundle at
 * the profile root; `terminals` is NOT — the stock host only composes
 * `@deepseek-ai/dsh-terminal` INSIDE the `minimal`/`standard` preset group
 * (`isolate.terminals`), never on the ancestor scope the preset registry
 * resolves from. The registry therefore refused to bind the preset and every
 * `team_delegate` died with
 *   `ACTIVATION_CHILD_SESSION_CREATION_FAILED … waiting for terminals`
 * BEFORE any Member existed. The install itself had exited 0: the profile
 * looked configured and the server booted.
 *
 * WHAT THIS IS. Install-time, script-testable invariant (not a host-runtime
 * check): read the generated profile layer + the installed bundle's preset
 * declarations, resolve each preset row's real `inject` declaration from the
 * HOST's own packages, and require an ancestor-scope provider for every
 * injected service that the stock base composition does not already provide.
 * EVERY preset the installed bundle ships is graded, not just the ones the
 * team row selects: a preset that cannot compose is a shipped defect whether or
 * not this profile uses it today, so the install must not PASS with a broken
 * roster. The check runs BEFORE the generated layer replaces the live one, so a
 * broken installation fails at install time, naming the missing service and the
 * row that needs it.
 *
 * ANCESTOR SCOPE, precisely: the root patch list of the generated profile layer
 * plus the root patch list of the installed bundle (top-level rows and entries
 * under a top-level `insert:`). Rows nested inside a `cordis:group`'s
 * `config:` list are NOT ancestor scope — they run on their own isolated
 * scope — so they never satisfy a preset requirement here.
 *
 * `BASE_SERVICES` is the measured union of `inject` declarations on the root
 * rows of the stock 0.2.0-rc.2 `web` composition (see the colocated test
 * `scripts/trial-profile-preflight.test.mjs`, which re-derives the governed
 * preset's injects from the real host modules and refuses a stale table). It
 * is deliberately a closed set: a preset row that starts injecting a service
 * outside `BASE_SERVICES` and `DEPLOYMENT_PROVIDERS` makes this preflight FAIL
 * (fail-closed) until someone measures whether the deployment or the base
 * bundle owns it — it is never silently treated as base-provided.
 *
 * ALPHA.6. Round 138 (issues #825/#829) made the SHIPPED generated layer opt
 * in: it writes `alpha6ReviewRouting: true` plus an absolute
 * `alpha6WakeIntentPath`, and the blueprint carries an authored v5
 * `reviewRouting` block, so a Worker `ask` becomes a durable case + a routed
 * wake. This preflight REPORTS which state the layer is in (the machine line's
 * `alpha6` field). An ABSENT opt-in is still a supported Alpha.5 path and stays
 * a loud warning rather than a FAIL — but then the profile must not be read as
 * Officer-approval-enabled. See `docs/TRIAL-GUIDE.md` §5.
 *
 * USAGE
 *   node scripts/trial-profile-preflight.mjs \
 *     --profile <DSH_HOME>/profiles/web/cordis.patch.yml \
 *     --bundle  <DSH_HOME>/profiles/web/node_modules/dsh-agent-team \
 *     [--host-root <checkout-with-node_modules>]
 *
 * EXIT CODES
 *   0 PASS (possibly with an ALPHA6 warning)
 *   1 FAIL — a preset-injected service has no ancestor provider (or a preset
 *     row/module could not be resolved: an unprovable profile is a failure)
 *   2 usage / unreadable input (not a verdict about the profile)
 *
 * OUTPUT
 *   Human lines on stderr; exactly one machine line on stdout:
 *   DSH-TRIAL-PREFLIGHT {"schema":"trial-profile-preflight/1","verdict":"PASS"|"FAIL",…}
 *
 * @module scripts/trial-profile-preflight
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { parseDocument } from 'yaml'

export const SCHEMA = 'trial-profile-preflight/1'
export const PRESET_ROW_NAME = '@deepseek-ai/dsh-agent-preset'
export const TEAM_ROW_NAME = 'dsh-agent-team/host'
export const TEAM_ROW_ID = 'dsh-agent-team'

/**
 * Services the stock `web` composition already resolves on the ancestor scope
 * (measured on 0.2.0-rc.2 by importing every top-level row of
 * `dsh --profile web --dump-config` and collecting `inject`). Each one has a
 * provider in `@deepseek-ai/dsh-base` / `@deepseek-ai/dsh-web-app`; the trial
 * layer must not have to duplicate them.
 */
export const BASE_SERVICES = new Set([
  'agents',
  'clientModules',
  'commands',
  'compaction',
  'connection',
  'credentials',
  'deepseekLlmApiExtensions',
  'fs',
  'goals',
  'jobs',
  'llm',
  'loader',
  'sandboxPolicy',
  'sessionController',
  'sessionPersistence',
  'sessionProjections',
  'sessionQuery',
  'sessionTitle',
  'sessions',
  'shell',
  'shellEnv',
  'skills',
  'storage',
  'subagents',
  'subprocess',
  'systemPrompt',
  'tokenMeter',
  'tools',
  'typert',
  'typertGateway',
  // `userQuestions` is provided by the HOST's own base bundle on both supported
  // hosts: `packages/bundle/base/cordis.patch.yml` root row `user-questions`
  // (`@deepseek-ai/dsh-user-questions`) in 0.2.0-rc.2 and 0.2.2-rc.5. It was absent
  // from this table until round 171, when grading EVERY shipped preset (R167) made
  // `tool-ask-user`'s inject look unowned and refused a correct install.
  'userQuestions',
  'web',
  'webServer',
  'workflowEngine',
  'workspaceChanges',
  'workspaceFiles',
])

/**
 * Services the host does NOT provide at ancestor scope, mapped to the package
 * the deployment must compose at the profile root. `terminals` is the only one
 * the shipped presets need today; the table is closed on purpose.
 */
export const DEPLOYMENT_PROVIDERS = new Map([
  ['terminals', { package: '@deepseek-ai/dsh-terminal' }],
])

const DEFAULT_REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..')

function readPatchFile (file) {
  const doc = parseDocument(readFileSync(file, 'utf8'), {
    customTags: [{ tag: '!!js', resolve: (value) => value }],
  })
  if (doc.errors.length > 0) {
    throw new Error(`${file}: YAML parse failed: ${doc.errors[0].message}`)
  }
  const value = doc.toJS()
  if (!Array.isArray(value)) {
    throw new Error(`${file}: a patch layer must be a YAML sequence of patch rows`)
  }
  return value
}

/** Root-scope rows only: top-level rows plus entries under a top-level `insert:`. */
function rootRows (patches) {
  const rows = []
  const visit = (row) => {
    if (row === null || typeof row !== 'object') return
    if (Array.isArray(row.insert)) {
      for (const inserted of row.insert) visit(inserted)
      return
    }
    if (typeof row.id === 'string' || typeof row.name === 'string') rows.push(row)
  }
  for (const patch of patches) visit(patch)
  return rows
}

/** Every plugin row under a preset, including rows inside `cordis:group` scopes. */
export function presetRows (presetRow) {
  const rows = []
  const visit = (row) => {
    if (row === null || typeof row !== 'object') return
    if (typeof row.name === 'string') rows.push(row)
    if (Array.isArray(row.config)) {
      for (const child of row.config) visit(child)
    }
  }
  const plugins = presetRow?.config?.plugins
  if (Array.isArray(plugins)) for (const row of plugins) visit(row)
  return rows
}

/**
 * The `ctx` a preset row's `!!js` guard sees when the HOST composes it. Only the
 * members a guard may legitimately read are provided, and `pluginPackages` is
 * answered by THIS host (`hostRoot`): `packageOf(name)` returns a value only when
 * the package actually resolves from the host being verified against.
 *
 * Round 171 (install-refusal finding): the shipped Team presets carry
 *   `disabled: !!js ctx.get('pluginPackages')?.packageOf('<pkg>', baseUrl) === undefined`
 * on host-optional rows (R167). Preflight evaluated that expression with no
 * `ctx` binding, every guard threw, and `disabledValue` failed CLOSED to
 * "active" — so an rc.2 install refused the whole profile with
 * "cannot resolve preset row module @deepseek-ai/dsh-tool-schedule" even though
 * the shipped preset would have skipped the row on that host. A guard is not a
 * defect; it has to be evaluated against the same host the runtime will use.
 */
function guardEnvironment (hostReq) {
  const availability = new Map()
  const provides = (name) => {
    if (availability.has(name)) return availability.get(name)
    let ok = false
    try {
      hostReq.resolve(name)
      ok = true
    } catch {
      ok = false
    }
    availability.set(name, ok)
    return ok
  }
  const ctx = {
    get: (key) => (key === 'pluginPackages'
      ? { packageOf: (name) => (typeof name === 'string' && provides(name) ? name : undefined) }
      : undefined),
  }
  return { ctx, baseUrl: 'file:///profile/cordis.patch.yml' }
}

function disabledValue (row, guard = {}) {
  const value = row.disabled
  if (value === undefined || value === null) return false
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    // `!!js <expression>` — the host evaluates it when composing; do the same
    // so a win32-only row does not demand a service on linux (and vice versa),
    // and so an availability guard is decided by the host's real package set.
    try {
      return Boolean(new Function('process', 'ctx', 'baseUrl', `return (${value})`)(process, guard.ctx, guard.baseUrl))
    } catch {
      return false // unknown expression: assume active (fail closed)
    }
  }
  return false
}

function selectedPresetIds (teamRow) {
  const ids = new Set()
  const config = teamRow?.config ?? {}
  for (const key of ['memberPresetId', 'rootPresetId', 'leaderPresetId']) {
    if (typeof config[key] === 'string' && config[key].length > 0) ids.add(config[key])
  }
  if (Array.isArray(config.seedMembers)) {
    for (const member of config.seedMembers) {
      if (member && typeof member.presetId === 'string') ids.add(member.presetId)
    }
  }
  return [...ids]
}

function findTeamRow (profileRows) {
  return profileRows.find(
    (row) => row.name === TEAM_ROW_NAME || row.id === TEAM_ROW_ID,
  )
}

/** Resolve host packages from the HOST's own `@deepseek-ai/dsh` installation. */
export function hostRequire (hostRoot) {
  // In a source checkout the CLI is a workspace, not a root dependency.
  // Resolving from the root can silently pick the enclosing Team install.
  hostRoot = resolve(hostRoot)
  const cli = join(hostRoot, 'apps', 'cli', 'package.json')
  if (existsSync(cli) && JSON.parse(readFileSync(cli, 'utf8')).name === '@deepseek-ai/dsh') {
    return createRequire(cli)
  }
  const rootReq = createRequire(join(hostRoot, 'package.json'))
  let dshPackage
  try {
    dshPackage = rootReq.resolve('@deepseek-ai/dsh/package.json')
  } catch {
    const pnpm = join(hostRoot, 'node_modules', '.pnpm')
    if (existsSync(pnpm)) {
      for (const dir of readdirSync(pnpm)) {
        if (!dir.startsWith('@deepseek-ai+dsh@')) continue
        const candidate = join(pnpm, dir, 'node_modules', '@deepseek-ai', 'dsh', 'package.json')
        if (existsSync(candidate)) { dshPackage = candidate; break }
      }
    }
  }
  if (dshPackage === undefined) {
    throw new Error(
      `cannot find '@deepseek-ai/dsh' under ${hostRoot}; pass --host-root <checkout with node_modules installed>`,
    )
  }
  return createRequire(dshPackage)
}

export async function moduleInject (requireFromHost, packageName) {
  const entry = requireFromHost.resolve(packageName)
  const mod = await import(pathToFileURL(entry).href)
  const inject = mod.inject ?? mod.default?.inject
  return Array.isArray(inject) ? inject : []
}

/**
 * Grade one trial profile. Returns the machine verdict object; never throws for
 * a verdict, only for usage/IO.
 */
export async function runPreflight (options) {
  const hostRoot = options.hostRoot ?? DEFAULT_REPO
  const profileFile = resolve(options.profile)
  const bundleRoot = resolve(options.bundle)
  const bundlePatch = join(bundleRoot, 'cordis.patch.yml')
  if (!existsSync(profileFile)) throw new Error(`profile layer not found: ${profileFile}`)
  if (!existsSync(bundlePatch)) throw new Error(`bundle patch not found: ${bundlePatch}`)

  const profileRows = rootRows(readPatchFile(profileFile))
  const bundleRows = rootRows(readPatchFile(bundlePatch))
  const teamRow = findTeamRow(profileRows)
  const warnings = []
  const missing = []
  const checked = []

  if (teamRow === undefined) {
    return {
      schema: SCHEMA,
      verdict: 'FAIL',
      profile: profileFile,
      bundle: bundlePatch,
      error: `no '${TEAM_ROW_NAME}' / '${TEAM_ROW_ID}' row in the generated profile layer`,
      missing,
      warnings,
    }
  }

  const config = teamRow.config ?? {}
  const optedIn = config.alpha6ReviewRouting === true
  const wakePath = config.alpha6WakeIntentPath
  const wakePathAbsolute = typeof wakePath === 'string' && wakePath.length > 0 && isAbsolute(wakePath)
  const alpha6 = optedIn && wakePathAbsolute
    ? { optedIn: true, wakeIntentPath: wakePath }
    : {
        optedIn: false,
        reason: !optedIn
          ? 'alpha6ReviewRouting is absent/false'
          : 'alpha6WakeIntentPath is absent or not absolute',
      }
  if (!alpha6.optedIn) {
    warnings.push({
      code: 'ALPHA6_OPT_IN_ABSENT',
      detail: `Alpha.6 review routing is DISABLED (${alpha6.reason}). The blueprint's reviewRouting block is a declaration only; Officer approvals are NOT available in this trial. See docs/TRIAL-GUIDE.md §5.`,
    })
  }

  const presets = new Map()
  for (const row of bundleRows) {
    if (row.name !== PRESET_ROW_NAME) continue
    const id = row?.config?.id
    if (typeof id === 'string') presets.set(id, row)
  }
  // A profile may also declare a preset itself; the composed declaration wins
  // last, matching the host's last-write-wins patch semantics.
  for (const row of profileRows) {
    if (row.name !== PRESET_ROW_NAME) continue
    const id = row?.config?.id
    if (typeof id === 'string') presets.set(id, row)
  }

  const ids = selectedPresetIds(teamRow)
  if (ids.length === 0) {
    return {
      schema: SCHEMA,
      verdict: 'FAIL',
      profile: profileFile,
      bundle: bundlePatch,
      error: 'the team row names no Member/Leader preset (memberPresetId/rootPresetId/leaderPresetId/seedMembers[].presetId)',
      missing,
      warnings,
    }
  }

  // EVERY preset the installed bundle ships is graded, not only the ones this
  // profile currently selects. A preset that cannot compose is a shipped
  // defect: a later `memberPresetId` edit (or the client's preset picker) would
  // surface it after boot. The install must not PASS with a broken roster.
  const shipped = [...presets.keys()].sort()
  const missingSelected = ids.filter((id) => !presets.has(id))
  if (missingSelected.length > 0) {
    return {
      schema: SCHEMA,
      verdict: 'FAIL',
      profile: profileFile,
      bundle: bundlePatch,
      error: `selected preset '${missingSelected[0]}' is not declared by the installed bundle (${bundlePatch})`,
      missing,
      warnings,
    }
  }

  const hostReq = hostRequire(hostRoot)
  const ancestorNames = new Set(
    [...profileRows, ...bundleRows]
      .map((row) => row.name)
      .filter((name) => typeof name === 'string'),
  )

  const guard = guardEnvironment(hostReq)
  // The public base layer provides workingDirectory on newer hosts only.
  const baseRows = rootRows(readPatchFile(hostReq.resolve('@deepseek-ai/dsh-base/cordis.patch.yml')))
  const hasWorkingDirectory = baseRows.some(row =>
    row.name === '@deepseek-ai/dsh-working-directory' && !disabledValue(row, guard),
  )
  for (const id of shipped) {
    const preset = presets.get(id)
    for (const row of presetRows(preset)) {
      if (typeof row.name !== 'string' || row.name === 'cordis:group') continue
      if (disabledValue(row, guard)) continue
      let inject
      try {
        inject = await moduleInject(hostReq, row.name)
      } catch (error) {
        missing.push({
          service: null,
          preset: id,
          row: { id: row.id ?? null, name: row.name },
          provider: null,
          reason: `cannot resolve/inspect preset row module: ${error && error.message ? error.message : String(error)}`,
        })
        continue
      }
      for (const service of new Set(inject)) {
        const base = BASE_SERVICES.has(service) || (service === 'workingDirectory' && hasWorkingDirectory)
        const provider = DEPLOYMENT_PROVIDERS.get(service)
        const provided = provider !== undefined && ancestorNames.has(provider.package)
        const entry = {
          service,
          preset: id,
          row: { id: row.id ?? null, name: row.name },
          provider: base ? null : (provider?.package ?? null),
          satisfiedBy: base ? 'base' : (provided ? 'ancestor-row' : null),
        }
        checked.push(entry)
        if (!base && !provided) missing.push(entry)
      }
    }
  }

  const verdict = missing.length === 0 ? 'PASS' : 'FAIL'
  return {
    schema: SCHEMA,
    verdict,
    profile: profileFile,
    bundle: bundlePatch,
    hostRoot,
    presets: shipped,
    selectedPresets: ids,
    alpha6,
    checkedRows: checked.length,
    services: [...new Set(checked.map((entry) => entry.service))].sort(),
    missing,
    warnings,
  }
}

/** Human-readable lines; the machine line stays on stdout. */
export function describe (result) {
  const lines = []
  if (result.verdict === 'PASS') {
    lines.push(`TRIAL-PROFILE-PREFLIGHT: PASS (${result.checkedRows} row/service pairs, shipped presets: ${result.presets.join(', ')}; selected: ${(result.selectedPresets ?? result.presets).join(', ')})`)
  } else if (result.error !== undefined) {
    lines.push(`TRIAL-PROFILE-PREFLIGHT: FAIL — ${result.error}`)
  } else {
    lines.push(`TRIAL-PROFILE-PREFLIGHT: FAIL (${result.missing.length} missing ancestor provider(s))`)
    for (const item of result.missing) {
      if (item.service === null) {
        lines.push(`  - preset '${item.preset}' row ${item.row.id ?? '?'} (${item.row.name}): ${item.reason}`)
        continue
      }
      const provider = item.provider === null ? 'no known provider package' : `provider '${item.provider}'`
      lines.push(
        `  - MISSING_ANCESTOR_PROVIDER service '${item.service}' required by preset '${item.preset}' row '${item.row.id ?? '?'}' (${item.row.name}) has NO ancestor-scope provider; ${provider}.`,
      )
      if (item.provider !== null) {
        lines.push('    add to the profile layer (root scope, before the team row):')
        lines.push('      - insert:')
        lines.push(`          - id: ${item.service === 'terminals' ? 'terminal' : item.service}`)
        lines.push(`            name: '${item.provider}'`)
      }
    }
  }
  if (result.alpha6 !== undefined) {
    lines.push(result.alpha6.optedIn
      ? `ALPHA6: opted in — wake-intent directory ${result.alpha6.wakeIntentPath}`
      : `ALPHA6: NOT opted in (${result.alpha6.reason})`)
  }
  for (const warning of result.warnings) {
    lines.push(`WARNING ${warning.code}: ${warning.detail}`)
  }
  return lines.join('\n')
}

function parseArgs (argv) {
  const opts = { profile: null, bundle: null, hostRoot: null, pretty: false }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--profile') opts.profile = argv[(i += 1)]
    else if (arg === '--bundle') opts.bundle = argv[(i += 1)]
    else if (arg === '--host-root') opts.hostRoot = argv[(i += 1)]
    else if (arg === '--pretty') opts.pretty = true
    else throw new Error(`unknown argument: ${arg}`)
  }
  if (opts.profile === null || opts.bundle === null) {
    throw new Error('USAGE: node scripts/trial-profile-preflight.mjs --profile <cordis.patch.yml> --bundle <installed dsh-agent-team dir> [--host-root <checkout>]')
  }
  return opts
}

async function main () {
  let result
  try {
    const opts = parseArgs(process.argv.slice(2))
    result = await runPreflight(opts)
  } catch (error) {
    const usage = {
      schema: SCHEMA,
      verdict: 'ERROR',
      error: error && error.message ? error.message : String(error),
    }
    process.stderr.write(`TRIAL-PROFILE-PREFLIGHT: ERROR — ${usage.error}\n`)
    process.stdout.write(`DSH-TRIAL-PREFLIGHT ${JSON.stringify(usage)}\n`)
    process.exitCode = 2
    return
  }
  process.stderr.write(`${describe(result)}\n`)
  process.stdout.write(`DSH-TRIAL-PREFLIGHT ${JSON.stringify(result)}\n`)
  process.exitCode = result.verdict === 'PASS' ? 0 : 1
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
