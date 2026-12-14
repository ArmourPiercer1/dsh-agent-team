/**
 * host-select.mjs — WHICH pinned DSH host a harness grades against.
 *
 * The repo carries four pristine, pinned hosts (generations):
 *
 *   legacy  `tests/deepseek-harness-test-use` — 0.2.0-rc.2 @ 639ed01539, and the
 *           `node_modules/@deepseek-ai/*` links the repo itself installs (rc.2)
 *   next    `tests/deepseek-harness-next`      — 0.2.2-rc.5 @ 9c2670d3bc
 *   alpha   `tests/deepseek-harness-alpha`     — 0.2.3-alpha.3 @ 841f76d3c5
 *   rc31    `tests/deepseek-harness-rc31`      — 0.3.0-rc.1 @ bb6cdc3826
 *
 * A harness that says "on the real host" without saying WHICH host is the
 * substitution this whole lane exists to prevent. `TEAM_TEST_HOST=next` selects
 * the second one, `TEAM_TEST_HOST=alpha` the third, and `TEAM_TEST_HOST=rc31` the fourth. Unset (or `legacy`) keeps
 * every existing caller on rc.2 byte-for-byte, so the selector is inert unless a
 * lane opts in.
 *
 * WHAT SELECTION MEANS, precisely:
 *   - the host TREE (which `LocalFileSystem`, `dsh-tool-fs`, `Context` … come from);
 *   - every BARE `@deepseek-ai/*` import made by TEAM product code, which would
 *     otherwise resolve from the repo's rc.2 `node_modules` and silently mix two
 *     hosts in one world (`scripts/run-tests-hooks.mjs` consults this module);
 *   - the dispatch SHAPE (`tools.execute` batch on rc.5 and alpha.3), because
 *     both later generations changed the public call shape and a legacy-shaped
 *     call is not accepted there.
 *
 * FAIL-LOUD: an unknown value is refused (a typo must not silently select
 * legacy), and a pinned resolution that escapes the tree throws from
 * `resolveInsideTree` — never a fallback to rc.2.
 *
 * @module tests/next-host/host-select
 */
import { existsSync, realpathSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import { verifyNextHostTree, resolveInsideTree } from './host-next-lib.mjs'
import {
  CLIENT_COMMIT_HASH, DSH_BASELINE_VERSION, HOST_PORT_BANDS, PINNED_HOSTS, TEST_USE_BASELINE_SHA, findTestRepoRoot, testUseTree,
} from '../paths.mjs'

/** DSH switched from per-scope executors to a root registry in 0.2.3 alpha. */
export function usesRootRegistry(mode) {
  return mode === 'alpha' || mode === 'rc31'
}

/** The one environment variable that selects a host. */
export const TEST_HOST_ENV = 'TEAM_TEST_HOST'

/**
 * The named refusal of the host selector. Every refusal path throws THIS type
 * with a machine-greppable `code`, so "which host" can never fail as a generic
 * assertion or (worse) silently fall back to the legacy install:
 *
 *   HOST_SELECTOR_UNKNOWN · HOST_MODULE_UNRESOLVED · HOST_RESOLUTION_ESCAPED
 *
 * The two resolution ADAPTERS (Node's ESM resolve hook and the Vite resolver
 * plugin) do not define their own failures: they call `createHostResolver()`
 * below and let this type travel.
 */
export class HostSelectionError extends Error {
  constructor(code, detail) {
    super(`host selection: ${code}: ${detail}`)
    this.name = 'HostSelectionError'
    this.code = code
  }
}

/**
 * The selected host generation.
 *
 * Four generations, ONE selector: `legacy` (0.2.0-rc.2, the repo install),
 * `next` (0.2.2-rc.5, `tests/deepseek-harness-next`), `alpha`
 * (0.2.3-alpha.3, `tests/deepseek-harness-alpha`), and `rc31` (0.3.0-rc.1). The names are the
 * `TEAM_TEST_HOST` values; `alpha` is the third generation, not a replacement
 * for either earlier one.
 *
 * @param {NodeJS.ProcessEnv} [env] - injectable for tests.
 * @returns {'legacy'|'next'|'alpha'|'rc31'}
 */
export function testHostMode(env = process.env) {
  const value = env[TEST_HOST_ENV]
  if (value === undefined || value === '' || value === 'legacy') return 'legacy'
  if (Object.hasOwn(PINNED_HOSTS, value)) return value
  throw new HostSelectionError('HOST_SELECTOR_UNKNOWN', `${TEST_HOST_ENV}=${JSON.stringify(value)} is not a host generation; use legacy, ${Object.keys(PINNED_HOSTS).join(', ')}`)
}

/**
 * The pin object of a PINNED (non-legacy) generation. One authority: the pin
 * values live in `tests/paths.mjs`; this only names which pin a mode uses.
 * @param {'next'|'alpha'|'rc31'} mode
 * @returns {(typeof PINNED_HOSTS)[keyof typeof PINNED_HOSTS]}
 */
function pinnedHostOf(mode) {
  if (Object.hasOwn(PINNED_HOSTS, mode)) return PINNED_HOSTS[mode]
  throw new HostSelectionError('HOST_SELECTOR_UNKNOWN', String(mode))
}

/**
 * Verify the selected PINNED generation's tree (HEAD + declared version +
 * build), returning its identity. Same verifier for every pinned generation.
 * @param {string} repoRoot
 * @param {'next'|'alpha'|'rc31'} mode
 * @returns {{tree: string, head: string, version: string}}
 */
function assertPinnedTree(repoRoot, mode) {
  const pin = pinnedHostOf(mode)
  return verifyNextHostTree(join(resolve(repoRoot), pin.treeRel), pin)
}

/**
 * The bare-import resolver for the selected host.
 * @param {string} spec - bare package specifier.
 * @param {string} repoRoot - the Team checkout the harness lives in.
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * @returns {string} absolute entry file path.
 */
export function resolveSelectedHostModule(spec, repoRoot, mode = testHostMode()) {
  if (mode !== 'legacy') {
    const { tree } = assertPinnedTree(repoRoot, mode)
    return resolveInsideTree(spec, tree)
  }
  // The legacy host is the repo's OWN install. Anchor at packages/runtime, the
  // package that declares these dependencies: a worktree's root `node_modules`
  // can be a partial install (dangling links), while the per-package resolution
  // path is what every existing caller already used.
  const runtimeAnchor = join(resolve(repoRoot), 'packages', 'runtime', 'package.json')
  try {
    return createRequire(runtimeAnchor).resolve(spec)
  } catch (error) {
    if (error?.code !== 'MODULE_NOT_FOUND') throw error
    return createRequire(join(resolve(repoRoot), 'package.json')).resolve(spec)
  }
}

/**
 * The host tree a harness reads modules and the provider class from.
 * @param {string} repoRoot - the Team checkout the harness lives in.
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * @returns {string} absolute tree path (a symlink in a worktree, by design).
 */
export function selectedHostTree(repoRoot, mode = testHostMode()) {
  return mode === 'legacy' ? testUseTree(findTestRepoRoot(repoRoot) ?? repoRoot) : assertPinnedTree(repoRoot, mode).tree
}

/**
 * The PIN the selected host is graded against, in one shape for every
 * generation. It is read from `tests/paths.mjs` (the pin authority) — never
 * re-typed by a caller — and for a pinned generation it is the VERIFIED tree
 * identity, so a drifted checkout refuses here instead of being graded as the
 * pin.
 *
 * `legacy` is the default, so a caller that does not opt in gets the same
 * 0.2.0-rc.2 pin it always had.
 *
 * @param {string} repoRoot - the Team checkout the harness lives in.
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * `clientCommitHash` is the DSH_CLIENT_COMMIT_HASH the launcher passes to skip
 * the in-build git spawn; it must be the SELECTED host's revision or the client
 * bundle is stamped with another generation's rev.
 *
 * @returns {{host: 'legacy'|'next'|'alpha'|'rc31', version: string, sha: string, clientCommitHash: string, tag: string|null, tree: string}}
 */
export function selectedHostPin(repoRoot, mode = testHostMode()) {
  if (mode !== 'legacy') {
    const pin = pinnedHostOf(mode)
    const { tree, head, version } = assertPinnedTree(repoRoot, mode)
    return { host: mode, version, sha: head, clientCommitHash: pin.shortSha, tag: pin.tag, tree }
  }
  return {
    host: 'legacy',
    version: DSH_BASELINE_VERSION,
    sha: TEST_USE_BASELINE_SHA,
    clientCommitHash: CLIENT_COMMIT_HASH,
    tag: null,
    tree: testUseTree(findTestRepoRoot(repoRoot) ?? repoRoot),
  }
}

/**
 * The host-instance port bands the selected generation may lease.
 *
 * RULING (UTE-Prep, 2026-11-16; extended round 129): the bands are partitioned
 * BY GENERATION — legacy 3181-3199, the rc.5 host 13000-13049, the alpha host
 * 13100-13149. A boot of a pinned tree on another generation's port would
 * violate the partition even though nothing asserts it, so the band follows the
 * same selector as the tree and the pin. Legacy is the default and returns the
 * exact array it always did.
 *
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * @returns {ReadonlyArray<readonly [number, number]>}
 */
export function selectedHostPortBands(mode = testHostMode()) {
  return mode === 'legacy' ? HOST_PORT_BANDS : pinnedHostOf(mode).portBands
}

/**
 * The DSH_HOME basename suffix for the selected generation. The pinned-host
 * lane protocol is `tests/homes/<world>-<generation>` (docs/TEST_METHODS.md
 * §11.4) so a pinned host's home can never share a directory with another
 * generation's.
 *
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * @returns {string}
 */
export function selectedHostHomeSuffix(mode = testHostMode()) {
  return mode === 'legacy' ? '' : pinnedHostOf(mode).homeSuffix
}

// ---------------------------------------------------------------------------
// SHARED RESOLUTION — ONE selection authority, TWO resolution adapters.
//
// The Node ESM resolve hook (`scripts/run-tests-hooks.mjs`) and the Vite
// resolver plugin (`tests/next-host/host-vite-adapter.mjs`) are different
// module systems, not two authorities. Everything that decides WHICH host a
// bare `@deepseek-ai/*` import belongs to lives in this file:
//
//   - the host pin/tree (`testHostMode`, `selectedHostTree`, `selectedHostPin`);
//   - the package-specifier grammar (`parseHostSpecifier`);
//   - the install/tree a resolved file must stay inside
//     (`selectedHostResolveRoot` + `isInsideSelectedHost`);
//   - the refusal vocabulary (`HostSelectionError`);
//   - the source-preference mapping the client Vite population has always had
//     (`sourceEntryForBuiltModule`: the built target the host's OWN `exports`
//     map chose, re-pointed at its sibling TypeScript source — never a
//     hand-written package->path table).
//
// A second rc.2/rc.5 path table anywhere is a contract violation. If an
// adapter needs a rule this file does not expose, the rule goes HERE.
// ---------------------------------------------------------------------------

/**
 * The root a resolved host module must stay INSIDE.
 *
 * `next` is the pinned pristine tree. `legacy` is the Team checkout's own
 * install (`node_modules/`): that install IS the rc.2 host the repo links (see
 * the module docstring), while `tests/deepseek-harness-test-use` is the
 * pristine SOURCE reference, not a second installed copy the Node lane uses.
 *
 * @param {string} repoRoot - the Team checkout.
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation.
 * @returns {string} realpath of the containment root.
 */
export function selectedHostResolveRoot(repoRoot, mode = testHostMode()) {
  const root = resolve(repoRoot)
  if (mode !== 'legacy') return realpathSync(assertPinnedTree(root, mode).tree)
  return realpathSync(join(root, 'node_modules'))
}

/** True when `file` is the root itself or below it (realpath-compared). */
function isInsideReal(file, root) {
  return file === root || file.startsWith(`${root}${sep}`)
}

/** Resolve an importer path/URL to a realpath; virtual or absent importers are "outside". */
function realPathOf(value) {
  if (typeof value !== 'string' || value === '') return null
  let path = value
  if (path.startsWith('file:')) {
    try {
      path = fileURLToPath(path)
    } catch {
      return null
    }
  }
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/**
 * Is `file` inside the SELECTED host's resolution root? Both adapters use this
 * for the "a host package's own imports are not Team imports" rule, so the
 * containment decision cannot drift between Node and Vite.
 */
export function isInsideSelectedHost(file, repoRoot, mode = testHostMode()) {
  const real = realPathOf(file)
  if (real === null) return false
  return isInsideReal(real, selectedHostResolveRoot(repoRoot, mode))
}

const HOST_SPECIFIER = /^(@deepseek-ai\/[\w.-]+)((?:\/.*)?)$/u

/**
 * Parse a bare `@deepseek-ai/*` specifier into its package name + subpath.
 * Returns null for anything that is not a bare host specifier (relative,
 * absolute, other scopes, Vite query/loader suffixes), so an adapter never
 * needs its own grammar.
 *
 * @param {string} spec
 * @returns {{packageName: string, subpath: string|null}|null}
 */
export function parseHostSpecifier(spec) {
  if (typeof spec !== 'string' || spec.includes('?') || spec.includes('\0')) return null
  const match = HOST_SPECIFIER.exec(spec)
  if (match === null) return null
  return { packageName: match[1], subpath: match[2] === '' ? null : match[2] }
}

/**
 * The TypeScript source a host built entry corresponds to, under the SAME
 * host tree. This is the client Vite population's long-standing need (a built
 * dynamic client entry is registered on the browser shell's module loader and
 * cannot execute as a plain module), expressed as a mechanical re-point of the
 * file the host's OWN `exports` map already chose:
 *
 *   <pkg>/lib/index.js        -> <pkg>/src/index.ts
 *   <pkg>/lib/client.js       -> <pkg>/src/client/index.ts
 *   <pkg>/src/client/bind.ts  -> itself
 *
 * There is no package name in this function. A package that ships no source
 * simply keeps its built file.
 *
 * @param {string} built realpath of the built entry, inside `tree`
 * @param {string} tree realpath of the selected pristine tree
 * @returns {string|undefined} realpath of the source file, or undefined
 */
export function sourceEntryForBuiltModule(built, tree) {
  const rel = relative(tree, built)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) return undefined
  let stem
  const lib = /^(.*\/)?lib\/(.+)$/u.exec(rel)
  if (lib !== null) stem = `${lib[1] ?? ''}src/${lib[2]}`
  else if (rel.startsWith('src/') || rel.includes('/src/')) stem = rel
  else return undefined
  const absolute = join(tree, stem)
  const withoutExtension = absolute.replace(/\.(?:js|mjs|cjs)$/u, '')
  for (const candidate of [
    absolute,
    `${withoutExtension}.ts`,
    `${withoutExtension}.tsx`,
    join(withoutExtension, 'index.ts'),
    join(withoutExtension, 'index.tsx'),
  ]) {
    try {
      if (existsSync(candidate) && statSync(candidate).isFile()) return realpathSync(candidate)
    } catch { /* unreadable candidate: keep probing */ }
  }
  return undefined
}

/** A source entry, as opposed to a built (or host-side plain) `.js` module. */
const SOURCE_EXTENSION = /\.(?:ts|tsx|mts|cts)$/u

/**
 * The SOURCE of a client package's declared browser entry (`<pkg>/client`),
 * when the package publishes one inside the selected pinned tree.
 *
 * `null`-shaped absence is a DECLINE, not a fallback: the package's root entry
 * is then the only public entry it declares, and the caller keeps it.
 *
 * @param {string} packageName - the bare package name being resolved.
 * @param {string} tree - the selected pinned host tree (realpath).
 * @returns {string|undefined} realpath of the source file inside `tree`.
 */
function browserSourceEntry(packageName, tree) {
  let browserBuilt
  try {
    browserBuilt = realpathSync(resolveInsideTree(`${packageName}/client`, tree))
  } catch {
    // No `./client` subpath in this package's exports map: nothing declared.
    return undefined
  }
  if (!isInsideReal(browserBuilt, tree)) return undefined
  return sourceEntryForBuiltModule(browserBuilt, tree)
}

/**
 * Create the ONE resolver both adapters call.
 *
 * `resolveForImporter(spec, importerPath)` is the Node/Vite built path:
 *   - null when the specifier is not a bare host specifier, or when the
 *     importer is ALREADY inside the selected host (a host package resolving
 *     its own dependencies must not be redirected);
 *   - `{file, parsed}` otherwise, with `file` guaranteed inside the selected
 *     root.
 *
 * `resolveSourceForImporter(spec)` is the client Vite population's source
 * path: same tree, same package grammar, same containment, but the built
 * target is re-pointed at its sibling source when one exists. It deliberately
 * does NOT decline host-internal importers: inside the source graph every
 * `@deepseek-ai/*` module must come from that one source tree (otherwise a
 * source file would load the built browser bundle of its own package).
 *
 * REFUSAL IS TYPED AND MODE-SHAPED. Under `next`, an unresolvable or escaping
 * specifier throws (`HOST_MODULE_UNRESOLVED` / `HOST_RESOLUTION_ESCAPED`):
 * declining would let the runner's default resolution answer with the repo's
 * rc.2 install, the exact false green this lane exists to prevent. Under
 * `legacy` a miss returns null, because the runner's default resolution IS the
 * selected host there and returns the same rc.2 install.
 *
 * @param {string} repoRoot - the Team checkout the harness lives in.
 * @param {'legacy'|'next'|'alpha'|'rc31'} [mode] - selected generation (validated eagerly).
 */
export function createHostResolver(repoRoot, mode = testHostMode()) {
  const root = resolve(repoRoot)
  const resolveRoot = selectedHostResolveRoot(root, mode)
  // THE SELECTED HOST TREE IS NOT REQUIRED FOR LEGACY RESOLUTION (round 124,
  // 2026-11-26). A hosted checkout has no `tests/deepseek-harness-test-use`
  // (gitignored), and the legacy containment root is the REPO INSTALL
  // (`node_modules`), not that pristine source tree — which is only used to
  // decline host-internal importers and to re-point the client source path.
  // Realpathing it eagerly made every vitest config load on such a checkout die
  // with ENOENT before a single test ran (measured: hosted run 45727883993,
  // ci-security ci-product). A missing legacy tree is therefore "nothing to
  // decline"; a MISSING NEXT tree still refuses (that generation IS its tree),
  // and any non-absence failure still refuses.
  let hostTree = null
  try {
    hostTree = realpathSync(selectedHostTree(root, mode))
  } catch (error) {
    if (!(mode === 'legacy' && error?.code === 'ENOENT')) throw error
  }
  // ALL pinned generations, so an importer that is already part of any pinned
  // host resolves its own dependencies through that generation's anchored walk
  // (the rc.5 subject rows load rc.5 files by absolute path inside a
  // legacy-selected process; the alpha rows do the same with alpha files).
  const pinnedTrees = hostTree === null ? [] : [hostTree]
  for (const generation of ['legacy', ...Object.keys(PINNED_HOSTS)]) {
    if (generation === mode) continue
    try {
      pinnedTrees.push(realpathSync(selectedHostTree(root, generation)))
    } catch (error) {
      // The other generation is NOT PROVISIONED in this environment: there is
      // nothing to decline, and its absence must not fail a single-host run.
      // Any other failure (drift, dirty checkout, not built) still refuses.
      if (error?.code !== 'TREE_MISSING' && error?.code !== 'ENOENT') throw error
    }
  }
  const insidePinnedTree = (file) => pinnedTrees.some((tree) => isInsideReal(file, tree))
  const builtCache = new Map()
  const sourceCache = new Map()

  const resolveBuilt = (spec) => {
    if (builtCache.has(spec)) return builtCache.get(spec)
    let file
    try {
      file = resolveSelectedHostModule(spec, root, mode)
    } catch (error) {
      // Legacy only: a specifier the repo install cannot resolve (missing, or
      // an `exports` subpath it does not publish) is declined so the runner's
      // default resolution answers. That IS the selected host (rc.2), and it is
      // also what lets an rc.5 module loaded by absolute path resolve its own
      // subpaths from the rc.5 tree. A containment violation is NOT a miss —
      // it is thrown below.
      if (mode === 'legacy' && !(error instanceof HostSelectionError)) {
        builtCache.set(spec, null)
        return null
      }
      throw error
    }
    const real = realpathSync(file)
    if (!isInsideReal(real, resolveRoot)) {
      throw new HostSelectionError('HOST_RESOLUTION_ESCAPED', `${spec} resolved OUTSIDE the selected ${mode} host root (${resolveRoot}): ${real} — an out-of-tree hit would grade another host`)
    }
    builtCache.set(spec, real)
    return real
  }

  return {
    mode,
    repoRoot: root,
    /** The containment root for built resolution (install for legacy, tree for next). */
    resolveRoot,
    /** The pristine host tree (used by the source path). */
    hostTree,
    /** Whether the runner's default resolution is itself the selected host. */
    defaultResolutionIsSelectedHost: mode === 'legacy',
    isHostInternal: (importerPath) => {
      const real = realPathOf(importerPath)
      if (real === null) return false
      // Inside the selected install/tree, OR inside EITHER pinned host tree: a
      // module that is already part of a host generation must resolve its own
      // dependencies through that generation's anchored walk. This is what
      // keeps an rc.5 module (imported by absolute path in the rc.5 subject
      // rows) from resolving its `@deepseek-ai/*` imports out of the rc.2
      // install.
      return isInsideReal(real, resolveRoot) || insidePinnedTree(real)
    },
    resolveForImporter: (spec, importerPath) => {
      const parsed = parseHostSpecifier(spec)
      if (parsed === null) return null
      if (importerPath !== undefined && importerPath !== null) {
        const importer = realPathOf(importerPath)
        if (importer !== null && (isInsideReal(importer, resolveRoot) || insidePinnedTree(importer))) return null
      }
      const file = resolveBuilt(spec)
      if (file === null) return null // legacy only: the default (rc.2) resolution is the same host
      return { file, parsed }
    },
    /**
     * ONE MODULE INSTANCE PER PINNED TREE (round 121) — the Vite adapter's
     * host-internal answer.
     *
     * `resolveForImporter` DECLINES a host-internal importer on purpose (the
     * host answers for its own dependencies). Under Vite that default answer
     * keeps the per-package `node_modules/@deepseek-ai/<pkg>` SYMLINK path when
     * `resolve.preserveSymlinks: true` (the Windows-sandbox requirement in
     * `vitest.config.ts`), while THIS resolver answers realpaths — so ONE file
     * loaded as TWO modules. Measured on rc.5 (round 121, probe deleted after
     * use): the host held one `@deepseek-ai/dsh-scope` copy for its own
     * `systemPrompt` layers and a second for the test's `createScope`, so
     * `scopeOf(ctx)` (a `Symbol("dsh.scope")` tag) did not match across the
     * split and a SCOPED `systemPrompt.section()` from a host module landed in
     * the GLOBAL layer — colliding with a legitimate second managed mount
     * ("prompt section \"tool:glob\" is already registered"). rc.2 never split
     * because its default answer and this resolver name the same install.
     *
     * This answers the SAME realpath a Team importer gets, but ONLY when the
     * specifier resolves INSIDE THE IMPORTER'S OWN pinned tree (then it is the
     * same code and the same package version: this unifies instances and
     * nothing else). Every other case still declines, so a cross-generation
     * subject row and the host's vendor installs are untouched, and a
     * containment violation is never swallowed.
     *
     * @param {string} spec - bare specifier.
     * @param {string} importerPath - the importing HOST file.
     * @returns {string|null} the realpath to use, or null to decline.
     */
    resolveHostInternalRealpath: (spec, importerPath) => {
      const parsed = parseHostSpecifier(spec)
      if (parsed === null) return null
      if (importerPath === undefined || importerPath === null) return null
      const importer = realPathOf(importerPath)
      if (importer === null) return null
      const ownTree = pinnedTrees.find((tree) => isInsideReal(importer, tree))
      if (ownTree === undefined) return null
      let own = null
      try {
        own = resolveBuilt(spec)
      } catch (error) {
        if (error instanceof HostSelectionError && error.code === 'HOST_RESOLUTION_ESCAPED') throw error
        own = null
      }
      if (own === null || !isInsideReal(own, ownTree)) return null
      return own
    },
    resolveSourceForImporter: (spec) => {
      const parsed = parseHostSpecifier(spec)
      if (parsed === null) return null
      // The legacy source path needs the pristine tree; a hosted checkout that
      // does not carry it has no source entries to re-point, which is a
      // DECLINE (the client population's built/vendor resolution still
      // answers), never a config-load failure (round 124).
      if (hostTree === null) return null
      if (sourceCache.has(spec)) return sourceCache.get(spec)
      let built
      try {
        built = realpathSync(resolveInsideTree(spec, hostTree))
      } catch (error) {
        if (mode === 'legacy') {
          sourceCache.set(spec, null)
          return null
        }
        throw new HostSelectionError('HOST_MODULE_UNRESOLVED', `${spec} does not resolve inside the selected next host tree ${hostTree}: ${String(error?.message ?? error)}`)
      }
      if (!isInsideReal(built, hostTree)) {
        throw new HostSelectionError('HOST_RESOLUTION_ESCAPED', `${spec} resolved OUTSIDE the selected next host tree (${hostTree}): ${built}`)
      }
      let file = sourceEntryForBuiltModule(built, hostTree) ?? built
      // A browser-facing client package may keep its ROOT entry host-side and
      // publish its components under a `/client` subpath (alpha.3's
      // ui-primitives is the measured case: root `src/index.js` is an empty
      // plugin body, `./client` is the component module). The client Vite
      // population loads this source graph rather than the browser module
      // table, so a root that re-points to a plain `.js` host entry must take
      // the package's OWN declared `./client` entry instead. The rule is the
      // host's public `exports` map, not a generation switch: a package that
      // declares no `./client` (rc.2/rc.5 ui-primitives) keeps its root answer.
      if (!SOURCE_EXTENSION.exec(file)) {
        const browser = browserSourceEntry(parsed.packageName, hostTree)
        if (browser !== undefined) file = browser
      }
      const result = { file, built, parsed }
      sourceCache.set(spec, result)
      return result
    },
  }
}

