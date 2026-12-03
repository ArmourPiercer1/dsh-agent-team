/**
 * host-resolution-consistency.test.mjs — ONE selection authority, TWO adapters,
 * measured against each other.
 *
 * THE RULING THIS PINS (owner, 2026-11-25 review 20261125-2258). Node's ESM
 * resolve hook and Vite's resolver are different module systems; giving Vite an
 * adapter is not a second selection authority. But the two adapters must agree,
 * case by case, on:
 *
 *   1. the package specifier → subpath mapping chosen by the host's own
 *      `exports` (including `package.json` and an exported subpath);
 *   2. containment — the resolved file lives inside the selected host root;
 *   3. refusal — an unexported subpath and an unknown selector both refuse,
 *      typed, and NEVER fall back to the repo's rc.2 install;
 *   4. the per-selector host generation: `legacy` ⇒ 0.2.0-rc.2,
 *      `next` ⇒ 0.2.2-rc.5, `alpha` ⇒ 0.2.3-alpha.3, on BOTH paths;
 *   5. the client population's source-preference path resolves into the SAME
 *      selected tree (no rc.2 source base under an rc.5 selector);
 *   6. the module actually loaded from the shared answer is inside the tree.
 *
 * HOW. Both measurements are the REAL adapter entry points, not a copy of
 * their rules: the Node side calls `resolve()` exported by
 * `scripts/run-tests-hooks.mjs` with a Team test file as the importer, and the
 * Vite side calls a real Vite server's `pluginContainer.resolveId()` with the
 * SAME plugin `vitest.config.ts` installs. Nothing here re-implements the
 * mapping; a divergence is a red.
 *
 * ENVIRONMENT. This suite needs a repo install (rc.2) AND the provisioned rc.5
 * tree, so it runs in the census lane after the repo build (leg `ute-vnext-a1`).
 * It sets `TEAM_TEST_HOST` only inside a try/finally around the Node hook call:
 * the hook consults the selector per call, and both modes are measured in one
 * process by construction, so no run-level env switch is needed.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createViteServer } from 'vitest/node'

import { resolve as nodeHostResolve } from '../../scripts/run-tests-hooks.mjs'
import { createHostVitePlugin } from './host-vite-adapter.mjs'
import {
  HostSelectionError, createHostResolver, selectedHostPin, selectedHostResolveRoot, selectedHostTree, testHostMode,
} from './host-select.mjs'
import { ALPHA_HOST, DSH_BASELINE_VERSION, NEXT_HOST } from '../paths.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const TEAM_IMPORTER = join(REPO_ROOT, 'packages/runtime/test/vnext-fs-slice.test.mjs')
const MODES = ['legacy', 'next', 'alpha']

/**
 * The version each selector MUST resolve to. Read from `tests/paths.mjs` (the
 * one pin authority) — the suite does not restate a generation's version, so a
 * pin move is one edit in one file and a stale expectation cannot survive it.
 */
const EXPECTED_VERSION = Object.freeze({
  legacy: DSH_BASELINE_VERSION,
  next: NEXT_HOST.version,
  alpha: ALPHA_HOST.version,
})

const real = (file) => realpathSync(file)
const teamRequire = createRequire(join(REPO_ROOT, 'packages/runtime/package.json'))
/** The runner's default (unredirected) resolution — the host's own `exports`. */
const defaultResolve = (spec) => teamRequire.resolve(spec)
const inside = (file, root) => {
  const target = real(file)
  const base = real(root)
  return target === base || target.startsWith(`${base}${sep}`)
}
const readVersion = (packageJsonPath) => JSON.parse(readFileSync(packageJsonPath, 'utf8')).version

/** The Node adapter's answer for one specifier, under one explicit selector. */
async function nodePath(spec, mode, onDecline) {
  const previous = process.env.TEAM_TEST_HOST
  process.env.TEAM_TEST_HOST = mode
  try {
    const answer = await nodeHostResolve(spec, { parentURL: pathToFileURL(TEAM_IMPORTER).href }, () => {
      if (onDecline !== undefined) return onDecline(spec)
      throw new Error(`the Node adapter declined ${spec}; the shared resolver must answer for a Team importer`)
    })
    return fileURLToPath(answer.url)
  } finally {
    if (previous === undefined) delete process.env.TEAM_TEST_HOST
    else process.env.TEAM_TEST_HOST = previous
  }
}

/** The Vite adapter's answer, through a REAL Vite server running the same plugin the configs install. */
async function withVite(mode, body) {
  const server = await createViteServer({
    configFile: false,
    root: REPO_ROOT,
    logLevel: 'silent',
    resolve: { preserveSymlinks: true },
    server: { middlewareMode: true, watch: null },
    plugins: [createHostVitePlugin({ repoRoot: REPO_ROOT, mode })],
  })
  try {
    return await body(server)
  } finally {
    await server.close()
  }
}

async function vitePath(server, spec) {
  const answer = await server.pluginContainer.resolveId(spec, TEAM_IMPORTER)
  assert.ok(answer !== null && answer !== undefined, `the Vite adapter must resolve ${spec}`)
  return fileURLToPath(answer.id.startsWith('file:') ? answer.id : pathToFileURL(answer.id).href)
}

for (const mode of MODES) {
  test(`[${mode}] Node and Vite agree on the package mapping, the subpath and containment`, async () => {
    const pin = selectedHostPin(REPO_ROOT, mode)
    const root = selectedHostResolveRoot(REPO_ROOT, mode)
    // THE EXPORTED SUBPATH IS READ FROM THE SELECTED HOST'S OWN `exports` MAP,
    // not named by this suite (round 129): alpha.3 dropped the
    // `./presentation` subpath while rc.2/rc.5 publish it, and neither the
    // product nor this assertion may depend on a subpath a generation does not
    // export. The rule under test is "whatever the host exports resolves
    // identically on both adapters, inside the tree", which is mode-agnostic.
    const manifestPath = await nodePath('@deepseek-ai/dsh-tools/package.json', mode)
    const hostExports = Object.keys(JSON.parse(readFileSync(manifestPath, 'utf8')).exports ?? {})
    const exportedSubpaths = hostExports
      .filter((key) => key.startsWith('./') && key !== './package.json' && !key.includes('*'))
      .map((key) => `@deepseek-ai/dsh-tools/${key.slice(2)}`)
    assert.ok(exportedSubpaths.length > 0, `[${mode}] the host must export at least one subpath for this arm to measure`)
    await withVite(mode, async (server) => {
      for (const spec of ['@deepseek-ai/dsh-tools', ...exportedSubpaths, '@deepseek-ai/dsh-tools/package.json']) {
        const viaNode = await nodePath(spec, mode)
        const viaVite = await vitePath(server, spec)
        assert.equal(real(viaVite), real(viaNode), `[${mode}] ${spec}: the two adapters must resolve the SAME file`)
        assert.ok(inside(viaNode, root), `[${mode}] ${spec}: ${viaNode} escaped the selected host root ${root}`)
        assert.ok(inside(viaVite, root), `[${mode}] ${spec}: ${viaVite} escaped the selected host root ${root}`)
      }
      // The measured host GENERATION, not the environment's claim.
      const packageJson = await vitePath(server, '@deepseek-ai/dsh-tools/package.json')
      const measured = readVersion(packageJson)
      assert.equal(measured, pin.version, `[${mode}] the resolved host version must be the pin`)
      assert.equal(measured, EXPECTED_VERSION[mode], `[${mode}] generation`)
      // THE NODE PATH'S OWN VERSION, measured through the same adapter: both
      // resolution paths must report the generation the selector named, so a
      // green run can never be quoted as coverage of a host it did not load.
      const viaNodePackageJson = await nodePath('@deepseek-ai/dsh-tools/package.json', mode)
      assert.equal(readVersion(viaNodePackageJson), EXPECTED_VERSION[mode], `[${mode}] the Node path must resolve the same generation Vite did`)
    })
  })

  test(`[${mode}] the module the shared answer loads is inside the selected host tree`, async () => {
    const root = selectedHostResolveRoot(REPO_ROOT, mode)
    const entry = await nodePath('@deepseek-ai/dsh-scope', mode)
    assert.ok(inside(entry, root), `[${mode}] the loaded entry must be inside ${root}: ${entry}`)
    const loaded = await import(pathToFileURL(entry).href)
    assert.ok(Object.keys(loaded).length > 0, `[${mode}] the entry must actually evaluate`)
    // Same file through Vite, then evaluate the Vite-resolved URL too: the
    // "actually loaded" claim is about the adapter's answer, not a path guess.
    await withVite(mode, async (server) => {
      const viaVite = await vitePath(server, '@deepseek-ai/dsh-scope')
      assert.equal(real(viaVite), real(entry), `[${mode}] Vite must load the same file as Node`)
      assert.ok(inside(viaVite, root), `[${mode}] Vite loaded ${viaVite}, outside ${root}`)
      const viteLoaded = await import(pathToFileURL(viaVite).href)
      assert.ok(Object.keys(viteLoaded).length > 0, `[${mode}] the Vite-resolved entry must evaluate`)
    })
  })

  test(`[${mode}] an unexported subpath refuses on both paths (no source fallback, no rc.2 fallback)`, async () => {
    await withVite(mode, async (server) => {
      // Under `legacy` the adapter declines a miss and the runner's own
      // resolution answers — which must STILL refuse the unexported subpath.
      // Under `next` the adapter refuses typed. Either way: no source fallback.
      const viaNode = nodePath('@deepseek-ai/dsh-tools/not-an-exported-subpath', mode, defaultResolve)
      const viaVite = vitePath(server, '@deepseek-ai/dsh-tools/not-an-exported-subpath')
      const isExportsRefusal = (error) =>
        error?.code === 'ERR_PACKAGE_PATH_NOT_EXPORTED' ||
        error instanceof HostSelectionError ||
        error?.name === 'NextHostMissingError' ||
        /not exported|not defined by "exports"/iu.test(String(error?.message ?? error))
      await assert.rejects(viaNode, isExportsRefusal, `[${mode}] Node must refuse the unexported subpath`)
      await assert.rejects(viaVite, isExportsRefusal, `[${mode}] Vite must refuse the unexported subpath`)
    })
  })

  test(`[${mode}] the client source-preference path resolves into the SAME selected tree`, () => {
    const resolver = createHostResolver(REPO_ROOT, mode)
    const tree = real(selectedHostTree(REPO_ROOT, mode))
    for (const spec of ['@deepseek-ai/dsh-tools', '@deepseek-ai/dsh-client-ui-renderer/client']) {
      const answer = resolver.resolveSourceForImporter(spec)
      assert.ok(answer !== null, `[${mode}] ${spec} must resolve through the source path`)
      assert.ok(answer.file.endsWith('.ts') || answer.file.endsWith('.tsx'), `[${mode}] ${spec}: expected a TypeScript source, got ${answer.file}`)
      assert.ok(inside(answer.file, tree), `[${mode}] ${spec}: source ${answer.file} escaped ${tree}`)
    }
    assert.ok(resolver.hostTree === tree || real(resolver.hostTree) === tree)
  })

  test(`[${mode}] a host-internal importer: the resolver declines, the Vite adapter unifies ONE realpath`, async () => {
    const resolver = createHostResolver(REPO_ROOT, mode)
    // A REAL file inside the host root (the entry just resolved) is the importer.
    const internal = (await resolver.resolveForImporter('@deepseek-ai/dsh-scope', undefined))?.file
    assert.ok(typeof internal === 'string' && inside(internal, resolver.resolveRoot))
    // THE RESOLVER'S CONTRACT IS UNCHANGED: a host-internal importer is declined
    // so the host answers for its own dependencies.
    assert.equal(resolver.resolveForImporter('@deepseek-ai/dsh-tools', internal), null)
    // THE VITE ADAPTER (round 121) — ONE MODULE INSTANCE PER PINNED TREE. Under
    // `resolve.preserveSymlinks: true` the host's own default answer keeps the
    // per-package `node_modules/@deepseek-ai/<pkg>` SYMLINK path while this
    // resolver names realpaths, so ONE file was loaded as TWO modules
    // (measured: two `@deepseek-ai/dsh-scope` copies, a scoped
    // `systemPrompt.section()` from a host module landing in the GLOBAL layer,
    // and a legitimate second managed mount refusing on the name collision).
    // When the specifier resolves INSIDE the importer's own pinned tree the
    // adapter must answer the SAME realpath a TEAM importer gets.
    const plugin = createHostVitePlugin({ repoRoot: REPO_ROOT, mode })
    const teamAnswer = resolver.resolveForImporter('@deepseek-ai/dsh-tools', TEAM_IMPORTER)
    const sameTree = resolver.resolveHostInternalRealpath('@deepseek-ai/dsh-tools', internal)
    assert.equal(
      plugin.resolveId('@deepseek-ai/dsh-tools', internal),
      sameTree === null ? undefined : sameTree,
      `[${mode}] the adapter must answer exactly the unification answer`,
    )
    if (sameTree !== null) {
      assert.equal(real(sameTree), real(teamAnswer.file), `[${mode}] a host-internal import must name the SAME file a Team importer gets`)
      assert.ok(inside(sameTree, resolver.resolveRoot), `[${mode}] the unified file escaped the selected host root`)
    }
    // EVERYTHING ELSE STILL DECLINES: a Team (non-host) importer has no
    // host-internal answer at all, so nothing outside a pinned tree is ever
    // redirected by this rule.
    assert.equal(resolver.resolveHostInternalRealpath('@deepseek-ai/dsh-tools', TEAM_IMPORTER), null)
  })
}

test('a hosted checkout WITHOUT the pristine legacy tree still resolves legacy modules from the repo install', () => {
  // MEASURED 2026-11-26 (round 124): a hosted runner has no
  // `tests/deepseek-harness-test-use` (gitignored), so the eager
  // `realpathSync(selectedHostTree(...))` in `createHostResolver` killed every
  // vitest config load with ENOENT (hosted run 45727883993: ci-security,
  // ci-product). Legacy resolution's containment root is the repo install
  // (`node_modules`); the pristine tree is only a source reference.
  const root = mkdtempSync(join(tmpdir(), 'team-host-resolver-no-legacy-tree-'))
  try {
    mkdirSync(join(root, 'packages', 'runtime'), { recursive: true })
    writeFileSync(join(root, 'package.json'), '{"name":"hosted-checkout-fixture","private":true}\n')
    symlinkSync(join(REPO_ROOT, 'node_modules'), join(root, 'node_modules'), 'dir')
    const resolver = createHostResolver(root, 'legacy')
    assert.equal(resolver.hostTree, null, 'a missing legacy source tree is "nothing to decline", not a failure')
    assert.equal(real(resolver.resolveRoot), real(join(REPO_ROOT, 'node_modules')))
    const answer = resolver.resolveForImporter('@deepseek-ai/dsh-tools', TEAM_IMPORTER)
    assert.ok(answer !== null, 'the repo install must still answer under the legacy selector')
    assert.ok(inside(answer.file, resolver.resolveRoot), `${answer.file} escaped the legacy install root`)
    assert.equal(resolver.resolveSourceForImporter('@deepseek-ai/dsh-tools'), null, 'the source path has no tree to re-point and must DECLINE, not throw')
    assert.throws(
      () => createHostResolver(root, 'next'),
      (error) => error?.code === 'TREE_MISSING',
      'the NEXT tree is the selected host itself: its absence must still refuse',
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('an unknown selector is a TYPED refusal on both adapters, never a silent rc.2 fallback', async () => {
  assert.throws(
    () => testHostMode({ TEAM_TEST_HOST: 'rc2' }),
    (error) => error instanceof HostSelectionError && error.code === 'HOST_SELECTOR_UNKNOWN',
  )
  const previous = process.env.TEAM_TEST_HOST
  process.env.TEAM_TEST_HOST = 'rc2-typo'
  try {
    assert.throws(
      () => createHostVitePlugin({ repoRoot: REPO_ROOT }),
      (error) => error instanceof HostSelectionError && error.code === 'HOST_SELECTOR_UNKNOWN',
      'the Vite adapter must refuse at config load, not resolve the repo install',
    )
    await assert.rejects(
      nodeHostResolve('@deepseek-ai/dsh-tools', { parentURL: pathToFileURL(TEAM_IMPORTER).href }, () => {
        throw new Error('a bogus selector must never reach the default resolver')
      }),
      (error) => error instanceof HostSelectionError && error.code === 'HOST_SELECTOR_UNKNOWN',
      'the Node adapter must refuse, not fall back to rc.2',
    )
  } finally {
    if (previous === undefined) delete process.env.TEAM_TEST_HOST
    else process.env.TEAM_TEST_HOST = previous
  }
})

test('every selector pins its OWN host generation and tree (no matrix is green by one host)', () => {
  const pins = Object.fromEntries(MODES.map((mode) => [mode, selectedHostPin(REPO_ROOT, mode)]))
  for (const mode of MODES) assert.equal(pins[mode].version, EXPECTED_VERSION[mode], `[${mode}] pin version`)
  const trees = MODES.map((mode) => real(pins[mode].tree))
  assert.equal(new Set(trees).size, MODES.length, `every generation must be a distinct tree: ${JSON.stringify(trees)}`)
  const versions = MODES.map((mode) => pins[mode].version)
  assert.equal(new Set(versions).size, MODES.length, `every generation must be a distinct version: ${JSON.stringify(versions)}`)
  // The client commit hash travels with the pin, so a client bundle is never
  // stamped with another generation's revision.
  assert.equal(new Set(MODES.map((mode) => pins[mode].clientCommitHash)).size, MODES.length)
})

test('the resolved-version guard reports alpha.3 for TEAM_TEST_HOST=alpha on BOTH resolution paths', async () => {
  // `host-version-guard.mjs` (a vitest setupFile) imports the bare
  // `@deepseek-ai/dsh-tools/package.json` through the Vite adapter and compares
  // it with `selectedHostPin()`; the Node adapter is the other path. Both must
  // report the alpha pin when the environment names alpha — this is the guard's
  // own measurement, not a re-statement of it.
  const previous = process.env.TEAM_TEST_HOST
  process.env.TEAM_TEST_HOST = 'alpha'
  try {
    assert.equal(testHostMode(), 'alpha')
    const pin = selectedHostPin(REPO_ROOT, 'alpha')
    assert.equal(pin.version, ALPHA_HOST.version)
    assert.equal(pin.host, 'alpha')
    const viaNode = await nodePath('@deepseek-ai/dsh-tools/package.json', 'alpha')
    assert.equal(readVersion(viaNode), ALPHA_HOST.version, 'the Node path must load alpha.3')
    await withVite('alpha', async (server) => {
      const viaVite = await vitePath(server, '@deepseek-ai/dsh-tools/package.json')
      assert.equal(readVersion(viaVite), ALPHA_HOST.version, 'the Vite path must load alpha.3')
      assert.equal(real(viaVite), real(viaNode), 'both paths must name the same file')
    })
  } finally {
    if (previous === undefined) delete process.env.TEAM_TEST_HOST
    else process.env.TEAM_TEST_HOST = previous
  }
})
