#!/usr/bin/env node
/**
 * verify-zero-core — the executable form of the host-seam rules (AGENTS.md 红线).
 *
 * This scanner was written for the slogan `CORE PATCH BUDGET = 0`. That slogan was
 * RETIRED on 2026-12-09 because it was provably false as written: the shipped
 * bundle layer replaces an upstream row (`cordis.patch.yml:49-50` disables the base
 * `spill-local` row), and the Alpha.5 ADR (§D6) had already allowed minimal forks of
 * five host plugins. What the tree actually enforces — and what this file now grades
 * — is three GRADABLE rules:
 *
 *   R1  the host tree is never written. Clone / install / build / diagnostic runs
 *       only READ the host; Team artefacts land in THIS repository, in the
 *       `DSH_HOME` profile layer, and in runtime composition.
 *       Machine form: C1a, C1b, C2, C3, C5.
 *   R2  only the public surface — and every shipped package carries a C4
 *       assertion. Capabilities reach the host through `package.json#exports`
 *       entries only: no private subpath, no host-internal file.
 *       Machine form: C4a–C4c, PLUS `--require-coverage` (a shipped package that
 *       nobody grades is a finding, not an unstated assumption).
 *   R3  a forked upstream plugin is replaced WHOLE and registered. `--forks` grades
 *       `dev/engineering/forked-upstream-plugins.yaml`: every upstream row the
 *       bundle layer disables, and every service the runtime shadows on an isolated
 *       scope, needs a register row; a `mode: B` row needs a non-empty exit
 *       condition. An unregistered replacement is a finding.
 *
 * `CORE_SEAM_BLOCKER` survives as the LABEL for a path that needs an upstream source
 * patch (docs/ROUTER_RULES.md §5, docs/design/10-constraints.md §2.3–2.4). A blocked
 * seam is not a licence to fork: R3 governs forks, and a fork that cannot name an
 * exit condition is not a disposition — it is debt with the invoice lost.
 *
 * Scans a DSH host tree (pristine upstream checkout or the downstream
 * forward-replay host) for any trace of the Team rewriting upstream source,
 * and — when plugin directories are supplied — for plugin code reaching into
 * upstream-private paths:
 *
 *   C1  patch-package traces
 *       C1a any project package.json lifecycle script (preinstall/install/
 *           postinstall/prepare) referencing the `patch-package` tool;
 *       C1b any `patches/` directory whose `*.patch` files (patch-package
 *           naming `<name>@<version>.patch`) target a package that belongs to
 *           the host tree itself (the host's own workspace packages). Patches
 *           targeting third-party dependencies are upstream's own legitimate
 *           practice (pristine upstream ships `patches/node-pty@…` for
 *           pnpm) and are reported as INFO, never as findings.
 *   C2  pnpm.patchedDependencies
 *       `pnpm.patchedDependencies` in any project package.json, or
 *       top-level `patchedDependencies:` in pnpm-workspace.yaml, with an
 *       entry key `name@version` whose `name` is one of the host tree's own
 *       packages. Third-party-only entries are INFO.
 *   C3  file-writing lifecycle scripts
 *       any project package.json preinstall/install/postinstall/prepare
 *       script string containing an in-tree modification marker (`pnpm
 *       patch`, `git apply`/`git am`, in-place `sed`/`perl`, the `patch`
 *       command, or inline Node fs write APIs). Plain `node scripts/x.mjs`
 *       wrappers (upstream's lefthook installer, spawn-helper ensure) carry
 *       no marker and are not flagged.
 *   C4  private source imports (only with --plugin)
 *       C4a a relative import whose resolved target escapes the plugin root —
 *           or, when `--plugin-base <dir>` is given, escapes THAT base (so an
 *           in-repo package may import its siblings while a path out of the
 *           repository is still a finding);
 *       C4b a bare import of a host-tree package whose subpath is not in
 *           that package's `exports` map (the public-surface whitelist,
 *           built by reading every non-node_modules package.json of the
 *           host tree before scanning);
 *       C4c a bare `@deepseek-ai/*` import that no host-tree package
 *           provides (unresolved upstream scope).
 *   C5  git snapshot consistency (files captured by the operator at the
 *       pwsh layer, because this script never spawns child processes):
 *       --status-before/--status-after (git status --porcelain) and
 *       --diff-before/--diff-after (git diff) must each exist and be empty.
 *
 * Public-seam note: this scanner reads the host tree strictly read-only and
 * uses no upstream API at all — it is file-system archaeology over manifests
 * and source text, so it runs under plain Node in the spawn-restricted
 * sandbox (no child_process, no external dependencies, ESM).
 *
 * R2 coverage (only with --require-coverage <dir>): every immediate subdirectory
 * of <dir> that carries a package.json is a SHIPPED PACKAGE and must be covered by
 * at least one `--plugin` (equal or nested). A package nobody grades is
 * `SEAM_C4_UNCOVERED` — the difference between "no private import was found" and
 * "nobody looked" is the whole point of the rule.
 *
 * R3 register (only with --forks <file>): grades
 * `dev/engineering/forked-upstream-plugins.yaml` against the assembly and the
 * runtime. The reader is a purpose-built line scanner, NOT a YAML library, and it
 * FAILS CLOSED (a shape it does not recognise is a finding, never a quiet skip) —
 * the same choice as the ci-pr-gate graph reader. Codes:
 *   FORK_REGISTER_UNPARSEABLE   a header/shape/key it cannot read
 *   FORK_REGISTER_INCOMPLETE    a row missing a required field, a `mode: B` row
 *                               with no exit condition, an unknown mode/fork_kind
 *   FORK_REGISTER_MISSING       an upstream row the bundle layer disables, or a
 *                               service the runtime shadows on an isolated scope,
 *                               with no register row
 *   FORK_REGISTER_UNUSED        a row whose team_module does not exist
 *
 * Usage:
 *   node scripts/verify-zero-core.mjs --host <hostTreeDir>
 *       [--plugin <dir>]...           repeatable; enables C4 for each dir
 *       [--plugin-base <dir>]         C4a escape base (default: each plugin dir)
 *       [--require-coverage <dir>]    every `<dir>/{pkg}/package.json` needs a
 *                                     --plugin (R2 coverage)
 *       [--forks <registerFile>]      grade the R3 register (see above)
 *       [--bundle <cordis.patch.yml>] assembly the register is graded against
 *                                     (default: <repo>/cordis.patch.yml, where
 *                                     <repo> is two levels above the register —
 *                                     i.e. `<repo>/dev/engineering/<file>`)
 *       [--runtime-install <file>]    runtime shadow source (default: that same
 *                                     repo's packages/runtime/team-services/src/
 *                                     install.ts)
 *       [--status-before <file>] [--status-after <file>]
 *       [--diff-before <file>] [--diff-after <file>]
 *       [--exclude <name>]...         repeatable; directory basenames to
 *                                     skip while walking (e.g. the fixture
 *                                     tree when scanning the repo itself)
 *       [--selftest]                  host-free negative controls: build
 *                                     synthetic fixture trees under mkdtemp() and
 *                                     assert every finding code can fire
 *       [--json]                      print a machine-readable summary
 *
 * Exit codes: 0 = no findings; 1 = findings reported; 2 = usage/internal
 * error. Every finding is printed on its own line, prefixed `FINDING <code>`
 * with its file location; informational observations are prefixed `INFO`.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import process from 'node:process'

const ALWAYS_SKIP = new Set(['node_modules', '.git', '.pnpm-store'])
const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'])
const LIFECYCLE_SCRIPTS = ['preinstall', 'install', 'postinstall', 'prepare']

/** C3 markers: in-tree modification mechanisms (string-level, documented). */
const WRITE_MARKERS = [
  { code: 'pnpm-patch', re: /\bpnpm\s+patch\b/i, label: 'invokes `pnpm patch`' },
  { code: 'git-apply', re: /\bgit\s+(apply|am)\b/i, label: 'applies a git patch' },
  { code: 'sed-inplace', re: /\bsed\s+(-{1,2}\w*i)/i, label: 'in-place `sed` rewrite' },
  { code: 'perl-inplace', re: /\bperl\s+(-{1,2}\w*i)/i, label: 'in-place `perl` rewrite' },
  { code: 'patch-command', re: /\bpatch\s+-\w+/i, label: 'applies a `patch` file' },
  {
    code: 'node-fs-write',
    re: /\b(writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream|copyFileSync|cpSync|mkdirSync|mkdir|rmSync|unlinkSync|renameSync|rename)\b/,
    label: 'inline Node fs write API',
  },
]

/** Specifier extractors, run per line so line numbers are exact. */
const SPECIFIER_PATTERNS = [
  /\bfrom\s+(['"])([^'"]+)\1/g,
  /\bimport\s+(['"])([^'"]+)\1/g,
  /\bimport\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
  /\brequire\s*\(\s*(['"])([^'"]+)\1\s*\)/g,
]

function failUsage(message) {
  console.error(`verify-zero-core: ${message}`)
  console.error('Run with --help for usage.')
  process.exit(2)
}

function parseArgs(argv) {
  const args = {
    host: undefined,
    plugins: [],
    pluginBase: undefined,
    requireCoverage: undefined,
    forks: undefined,
    bundle: undefined,
    runtimeInstall: undefined,
    selftest: false,
    snapshots: {},
    excludes: new Set(),
    json: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    const next = () => {
      i += 1
      if (i >= argv.length) failUsage(`missing value for ${a}`)
      return argv[i]
    }
    switch (a) {
      case '--host': args.host = next(); break
      case '--plugin': args.plugins.push(next()); break
      case '--plugin-base': args.pluginBase = next(); break
      case '--require-coverage': args.requireCoverage = next(); break
      case '--forks': args.forks = next(); break
      case '--bundle': args.bundle = next(); break
      case '--runtime-install': args.runtimeInstall = next(); break
      case '--selftest': args.selftest = true; break
      case '--status-before': args.snapshots['status-before'] = next(); break
      case '--status-after': args.snapshots['status-after'] = next(); break
      case '--diff-before': args.snapshots['diff-before'] = next(); break
      case '--diff-after': args.snapshots['diff-after'] = next(); break
      case '--exclude': args.excludes.add(next()); break
      case '--json': args.json = true; break
      case '--help': case '-h':
        console.log('Usage: node scripts/verify-zero-core.mjs --host <hostTreeDir> [--plugin <dir>]... '
          + '[--plugin-base <dir>] [--require-coverage <dir>] [--forks <registerFile>] '
          + '[--bundle <cordis.patch.yml>] [--runtime-install <file>] '
          + '[--status-before <file>] [--status-after <file>] [--diff-before <file>] [--diff-after <file>] '
          + '[--exclude <name>]... [--selftest] [--json]')
        console.log('Exit codes: 0 = no findings; 1 = findings; 2 = usage error.')
        process.exit(0)
        break
      default: failUsage(`unknown argument: ${a}`)
    }
  }
  if (!args.selftest && args.host === undefined) failUsage('--host <hostTreeDir> is required (except with --selftest)')
  return args
}

/** Recursively yield file paths and directory paths under `root`. */
function* walk(root, skipNames) {
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue // unreadable directory: skip, do not fail the scan
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && (entry.name === '.git' || entry.name === '.pnpm-store')) continue
      if (ALWAYS_SKIP.has(entry.name) || skipNames.has(entry.name)) continue
      const full = join(dir, entry.name)
      let st
      try {
        st = statSync(full)
      } catch {
        continue
      }
      if (st.isDirectory()) {
        yield { path: full, isDir: true, name: entry.name }
        stack.push(full)
      } else if (st.isFile()) {
        yield { path: full, isDir: false, name: entry.name }
      }
    }
  }
}

/**
 * Collect every non-ignored package.json of the host tree plus the set of
 * directories named `patches`. Returns { packages, patchDirs }.
 */
function scanHostTree(root, skipNames) {
  const packages = []
  const patchDirs = []
  for (const item of walk(root, skipNames)) {
    if (item.isDir) {
      if (item.name === 'patches') patchDirs.push(item.path)
      continue
    }
    if (item.name !== 'package.json') continue
    let parsed
    try {
      parsed = JSON.parse(readFileSync(item.path, 'utf8'))
    } catch (error) {
      console.error(`WARN unparseable package.json skipped: ${item.path} (${error instanceof Error ? error.message : String(error)})`)
      continue
    }
    if (typeof parsed.name !== 'string') continue
    packages.push({ path: item.path, dir: dirname(item.path), name: parsed.name, raw: parsed })
  }
  return { packages, patchDirs }
}

/** True when `child` is `parent` or nested inside it. */
function isInside(child, parent) {
  const rel = relative(parent, child)
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/** Parse a patch-package file name into its target package name, if any. */
function patchFileNameToPackage(fileName) {
  const base = fileName.replace(/\.patch$/i, '')
  if (!base) return undefined
  const at = base.lastIndexOf('@')
  const name = (at > 0 ? base.slice(0, at) : base).replace(/\+/g, '/')
  return name
}

/** Check one `name@version` key against the host's own package names. */
function checkPatchKey(key, ownNames, where, findings, infos) {
  const at = key.lastIndexOf('@')
  const name = at > 0 ? key.slice(0, at) : key
  if (ownNames.has(name)) {
    findings.push({
      code: 'patchedDependencies-own',
      where,
      detail: `key "${key}" targets host-owned package "${name}" — upstream source rewrite via pnpm patch`,
    })
  } else {
    infos.push(`third-party patched dependency "${name}" at ${where} (upstream's own dependency patching; not a Team rewrite)`)
  }
}

function checkPackageLifecycle(pkg, findings) {
  const scripts = pkg.raw.scripts
  if (scripts === undefined || typeof scripts !== 'object') return
  for (const key of LIFECYCLE_SCRIPTS) {
    const script = scripts[key]
    if (typeof script !== 'string' || script.trim() === '') continue
    if (script.includes('patch-package')) {
      findings.push({
        code: 'patch-package-lifecycle',
        where: `${pkg.path} [${key}]`,
        detail: `lifecycle script references the patch-package tool: "${script}"`,
      })
      continue // C1 owns this mechanism; C3 markers do not double-report it
    }
    for (const marker of WRITE_MARKERS) {
      if (marker.re.test(script)) {
        findings.push({
          code: 'writing-lifecycle-script',
          where: `${pkg.path} [${key}]`,
          detail: `lifecycle script ${marker.label}: "${script}"`,
        })
        break // one marker is enough to name the finding
      }
    }
  }
}

/**
 * Build the public-surface whitelist: every host-tree package name mapped to
 * its `exports` surface. A package without `exports` exposes every file
 * (legacy resolution) — recorded as `unrestricted`.
 */
function buildPublicSurface(packages) {
  const surface = new Map()
  for (const pkg of packages) {
    const exports = pkg.raw.exports
    let form
    let entries
    if (exports === undefined) {
      form = 'unrestricted'
      entries = new Set()
    } else if (typeof exports === 'string') {
      form = 'root-only'
      entries = new Set([''])
    } else if (Array.isArray(exports)) {
      form = 'invalid'
      entries = new Set()
    } else {
      form = 'map'
      entries = new Set(Object.keys(exports))
    }
    surface.set(pkg.name, { dir: pkg.dir, form, entries, exports })
  }
  return surface
}

/** Whether a subpath is admitted by a package's exports surface. */
function exportsAdmits(surfaceEntry, subpath) {
  const { form, entries } = surfaceEntry
  if (form === 'unrestricted') return true
  if (subpath === '') return form === 'root-only' || entries.has('.')
  if (form === 'root-only') return false
  const norm = subpath.startsWith('./') ? subpath : `.${subpath.startsWith('/') ? subpath : `/${subpath}`}`
  if (entries.has(norm)) return true
  for (const key of entries) {
    if (!key.includes('*')) continue
    const pattern = `^${key.split('*').map(escapeRegExp).join('.*')}$`
    if (new RegExp(pattern).test(norm)) return true
  }
  return false
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Extract import/export/require specifiers with their line numbers. */
/**
 * A module specifier is a restricted string. The extractors are regexes over raw
 * source lines, so they also match text that only LOOKS like an import — a
 * documentation string such as `must import "@deepseek-ai/…"`. Such a literal is
 * not a specifier (the ellipsis is not resolvable, no module id contains it), and
 * grading it as an import made the scanner report a finding the compiler cannot
 * produce. Rejecting it is a precision fix, never a weakening: every specifier that
 * survives this filter is one the ESM/CJS loader would also accept as a module id.
 */
const PLAUSIBLE_SPECIFIER = /^[A-Za-z0-9@._/-]+$/

function extractSpecifiers(source) {
  const out = []
  const lines = source.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]
    for (const pattern of SPECIFIER_PATTERNS) {
      pattern.lastIndex = 0
      let match
      while ((match = pattern.exec(line)) !== null) {
        const spec = match[2]
        if (spec.includes('${')) continue // dynamic template: not statically verifiable
        if (!PLAUSIBLE_SPECIFIER.test(spec)) continue // prose that looks like an import
        out.push({ line: i + 1, spec })
      }
    }
  }
  return out
}

/** The designated pristine test-runtime checkout (`TEST_METHODS.md` §2/§5). */
const TEST_USE_DIR_NAME = 'deepseek-harness-test-use'

/** True when an absolute target path lives inside that checkout. */
function isInsideTestRuntime(target) {
  return resolve(target).includes(`${sep}${TEST_USE_DIR_NAME}${sep}`)
}

/** True when `file` is test code (a `test`/`tests`/`__tests__` segment or a *.test.* name). */
function isTestFile(file) {
  const parts = resolve(file).split(sep)
  if (parts.some(part => part === 'test' || part === 'tests' || part === '__tests__')) return true
  return /\.(test|spec)\.[cm]?[jt]sx?$/.test(file)
}

function checkPluginImports(pluginRoot, hostRoot, surface, findings, escapeBase, infos = []) {
  const pluginAbs = resolve(pluginRoot)
  const files = []
  for (const item of walk(pluginAbs, new Set())) {
    if (!item.isDir && SOURCE_EXTENSIONS.has(`.${item.name.slice(item.name.lastIndexOf('.') + 1)}`)) {
      files.push(item.path)
    }
  }
  for (const file of files) {
    let source
    try {
      source = readFileSync(file, 'utf8')
    } catch {
      continue
    }
    for (const { line, spec } of extractSpecifiers(source)) {
      if (spec.startsWith('node:') || spec.startsWith('cordis:') || spec.startsWith('#')) continue
      const where = `${file}:${line}`
      if (spec.startsWith('.') || spec.startsWith('/')) {
        const target = resolve(dirname(file), spec)
        // Two bounds, both real: the plugin root is what a third-party plugin may
        // not leave; `--plugin-base` (when given) is the wider tree an IN-REPO
        // package legitimately shares with its siblings. A target must stay inside
        // the base to be admissible, and it must also stay inside the plugin root
        // when no base is declared.
        const bound = escapeBase ?? pluginAbs
        if (!isInside(target, pluginAbs) && !isInside(target, bound)) {
          // One sanctioned shape is carved out, and ONLY this shape: a package's
          // own test file driving the designated pristine test runtime
          // (`tests/deepseek-harness-test-use`, the read-only upstream checkout
          // that TEST_METHODS.md names as the only allowed test runtime). That is
          // test infrastructure, not a product seam — the spike it serves is
          // explicitly evidence-only. The carve-out needs BOTH conditions (test
          // file AND target inside the checkout), it is reported as INFO rather
          // than dropped, and product code reaches no such exemption: an import of
          // the same checkout from `src/` is still a finding.
          if (isTestFile(file) && isInsideTestRuntime(target)) {
            infos.push(`C4a-exempt: ${where} imports the designated pristine test runtime by relative path (${spec}); test infrastructure per TEST_METHODS.md, not a product seam`)
            continue
          }
          const detailBits = [`import "${spec}" escapes ${bound === pluginAbs ? `plugin root ${pluginAbs}` : `both plugin root ${pluginAbs} and declared base ${bound}`} (resolves to ${target})`]
          if (hostRoot !== undefined && isInside(target, hostRoot)) detailBits.push('enters the host tree')
          findings.push({ code: 'private-relative-escape', where, detail: detailBits.join('; ') })
        }
        continue
      }
      if (!spec.includes('/')) {
        // Unscoped bare specifier: only host-owned or upstream-scoped names matter.
        if (spec.startsWith('@deepseek-ai/')) {
          findings.push({ code: 'unresolved-upstream-scope', where, detail: `import "${spec}" names no host-tree package` })
        }
        continue
      }
      let best = undefined
      for (const name of surface.keys()) {
        if (spec === name || spec.startsWith(`${name}/`)) {
          if (best === undefined || name.length > best.length) best = name
        }
      }
      if (best === undefined) {
        if (spec.startsWith('@deepseek-ai/')) {
          findings.push({ code: 'unresolved-upstream-scope', where, detail: `import "${spec}" names no host-tree package` })
        }
        continue // third-party package: public by construction
      }
      const subpath = spec.slice(best.length)
      const entry = surface.get(best)
      if (!exportsAdmits(entry, subpath)) {
        const allowed = [...entry.entries].slice(0, 12).map(k => (k === '' ? '.' : k)).join(', ')
        findings.push({
          code: 'private-subpath',
          where,
          detail: `import "${spec}": subpath "${subpath || '.'}" not in exports surface of host package "${best}" (public: ${allowed || '∅'})`,
        })
      }
    }
  }
}

function checkSnapshot(label, filePath, findings) {
  if (!existsSync(filePath)) {
    findings.push({ code: 'git-snapshot-missing', where: filePath, detail: `--${label} file does not exist; byte-clean cannot be proven` })
    return
  }
  const content = readFileSync(filePath, 'utf8').trim()
  if (content !== '') {
    const head = content.split('\n').filter(l => l.trim() !== '').slice(0, 5)
    findings.push({
      code: `dirty-git-${label}`,
      where: filePath,
      detail: `git snapshot for --${label} is non-empty (first lines: ${head.join(' | ')}${content.split('\n').length > 5 ? ' …' : ''})`,
    })
  }
}

// ─────────────────────────────────────────────────────────────── R2 coverage ──

/**
 * R2: every shipped package carries a C4 assertion.
 *
 * A "shipped package" is an immediate subdirectory of the coverage root that has a
 * package.json. Coverage is POSITIONAL: the package directory must be equal to or
 * inside one of the `--plugin` roots, i.e. a C4 run must actually have walked it.
 * The package list is derived from the tree rather than from a manifest on purpose —
 * a NEW package is then uncovered by default (red) instead of silently ungraded,
 * which is the exact failure mode ("nobody looked") this rule exists to forbid.
 */
function checkCoverage(coverageRoot, pluginRoots, findings) {
  const root = resolve(coverageRoot)
  let entries
  try {
    entries = readdirSync(root, { withFileTypes: true })
  } catch (error) {
    findings.push({ code: 'SEAM_C4_UNCOVERED', where: root, detail: `coverage root is unreadable (${String(error?.code ?? error)}); shipped-package coverage cannot be graded` })
    return 0
  }
  const shipped = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const dir = join(root, entry.name)
    if (existsSync(join(dir, 'package.json'))) shipped.push(dir)
  }
  if (shipped.length === 0) {
    findings.push({ code: 'SEAM_C4_UNCOVERED', where: root, detail: 'no shipped package (immediate subdirectory with a package.json) found; an empty coverage population is never a pass' })
    return 0
  }
  for (const dir of shipped) {
    if (pluginRoots.some(pluginRoot => isInside(dir, pluginRoot))) continue
    findings.push({
      code: 'SEAM_C4_UNCOVERED',
      where: dir,
      detail: `shipped package has no C4 run — pass \`--plugin <dir>\` for it (R2: every shipped package carries a C4 assertion)`,
    })
  }
  return shipped.length
}

// ─────────────────────────────────────────────────────────────── R3 register ──

const REGISTER_SCHEMA = 'dsh-seam-register/1'
const REGISTER_MODES = new Set(['A', 'A2', 'B'])
const REGISTER_FORK_KINDS = new Set(['none', 'bundle-disable-insert', 'runtime-scope-shadow', 'source-copy'])
const REGISTER_ROW_KEYS = new Set([
  'plugin', 'mode', 'fork_kind', 'bundle_row', 'shadow_service',
  'team_module', 'assembly', 'upstream_pin', 'exit_condition', 'evidence',
])
const REGISTER_REQUIRED = ['plugin', 'mode', 'fork_kind', 'team_module', 'assembly', 'upstream_pin', 'exit_condition']

/**
 * Parse `dev/engineering/forked-upstream-plugins.yaml`.
 *
 * A purpose-built line scanner, NOT a YAML library: the file's shape is stated in
 * its own header, and anything outside that shape is an ERROR rather than a quiet
 * skip (same choice and same reason as the ci-pr-gate graph reader — a check that
 * silently grades nothing is worse than no check). Recognised:
 *
 *   key: value                top level: schema, updated, rows
 *   rows:                     opens the row block
 *     - plugin: ...           a row (indent 2), fields at indent 4
 *       assembly: >           folded block scalar
 *       exit_condition: |     literal block scalar
 *       evidence:             list of strings, one per deeper `- ` line
 */
function parseSeamRegister(text) {
  const lines = text.split('\n')
  const rows = []
  let schema = null
  let row = null
  let inRows = false
  let n = 0

  const scalar = (raw) => {
    const t = raw.trim()
    if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) return t.slice(1, -1)
    return t
  }

  /** Lines strictly deeper than `limit` (blank lines skipped), for block scalars. */
  const collectDeeper = (from, limit) => {
    const out = []
    let k = from
    for (; k < lines.length; k += 1) {
      const line = lines[k].replace(/\s+$/, '')
      if (line.trim() === '') continue
      if (line.length - line.trimStart().length <= limit) break
      out.push(line.trim())
    }
    return { out, next: k }
  }

  const applyField = (target, key, rawValue, lineIndex, indent) => {
    if (!REGISTER_ROW_KEYS.has(key)) return { error: `line ${lineIndex + 1}: unknown row key "${key}"` }
    const value = rawValue.trim()
    if (value === '' && key === 'evidence') {
      target.evidence = []
      return { next: lineIndex + 1 }
    }
    if (value === '>' || value === '|') {
      const { out, next } = collectDeeper(lineIndex + 1, indent)
      if (out.length === 0) return { error: `line ${lineIndex + 1}: field "${key}" opens a block scalar with no content` }
      target[key] = out.join(value === '|' ? '\n' : ' ')
      return { next }
    }
    if (value === '') return { error: `line ${lineIndex + 1}: field "${key}" needs a value or a block scalar` }
    target[key] = scalar(value)
    return { next: lineIndex + 1 }
  }

  while (n < lines.length) {
    const line = lines[n].replace(/\s+$/, '')
    if (line.trim() === '' || line.trimStart().startsWith('#')) { n += 1; continue }
    const indent = line.length - line.trimStart().length
    const body = line.trimStart()

    if (indent === 0) {
      const m = /^([a-z_]+):[ ]*(.*)$/.exec(body)
      if (m === null) return { error: `line ${n + 1}: a top-level line must be "key: value", got ${JSON.stringify(body)}` }
      const [, key, value] = m
      if (key === 'schema') { schema = scalar(value); n += 1; continue }
      if (key === 'updated') { n += 1; continue }
      if (key === 'rows' && value.trim() === '') { inRows = true; n += 1; continue }
      return { error: `line ${n + 1}: unknown or malformed top-level key "${key}"` }
    }

    if (!inRows) return { error: `line ${n + 1}: indented content before the "rows:" block` }

    if (indent === 2 && body.startsWith('- ')) {
      if (row !== null) rows.push(row)
      row = { evidence: [] }
      const m = /^([a-z_]+):[ ]*(.*)$/.exec(body.slice(2))
      if (m === null) return { error: `line ${n + 1}: a row must start with "key: value", got ${JSON.stringify(body.slice(2))}` }
      const result = applyField(row, m[1], m[2], n, 2)
      if (result.error !== undefined) return result
      n = result.next
      continue
    }

    if (indent === 4 && row !== null && !body.startsWith('- ')) {
      const m = /^([a-z_]+):[ ]*(.*)$/.exec(body)
      if (m === null) return { error: `line ${n + 1}: a row field must be "key: value", got ${JSON.stringify(body)}` }
      const result = applyField(row, m[1], m[2], n, 4)
      if (result.error !== undefined) return result
      n = result.next
      continue
    }

    if (body.startsWith('- ') && row !== null) {
      if (!Array.isArray(row.evidence)) return { error: `line ${n + 1}: list item outside an "evidence:" list` }
      row.evidence.push(scalar(body.slice(2)))
      n += 1
      continue
    }

    return { error: `line ${n + 1}: unrecognised shape at indent ${indent}: ${JSON.stringify(body)}` }
  }
  if (row !== null) rows.push(row)
  if (!inRows) return { error: 'no "rows:" block: the register graded nothing' }
  if (schema !== REGISTER_SCHEMA) return { error: `schema must be "${REGISTER_SCHEMA}", got ${JSON.stringify(schema)}` }
  if (rows.length === 0) return { error: '"rows:" lists no row: an empty register is not a clean register' }
  return { schema, rows }
}

/** Top-level rows of an assembly file (`cordis.patch.yml`) that CLOSE an upstream row. */
function disabledBundleRows(text) {
  const ids = []
  let current = null
  let sawRow = false
  for (const raw of text.split('\n')) {
    const line = raw.replace(/\s+$/, '')
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    if (/^- /.test(line)) {
      sawRow = true
      const m = /^- id:\s*(.+?)\s*$/.exec(line)
      current = m === null ? null : m[1].replace(/^['"]|['"]$/g, '')
      continue
    }
    if (/^\s{2}disabled:\s*true\s*$/.test(line) && current !== null) ids.push(current)
  }
  return { ids, sawRow }
}

/**
 * Services a runtime shadows: `<ctx>.isolate('<service>'` sites.
 *
 * The receiver is any expression (`root`, `isolated`, `withWeb`, …) because Cordis
 * isolates ONE service per call, so a runtime that shadows four services nests the
 * calls instead of repeating `root.isolate` four times. Matching only the literal
 * `root.` receiver would have graded exactly one of the four shadows and reported
 * the other three as stale rows — the shape assumption, not the tree, would have
 * been wrong.
 */
function shadowedServices(text) {
  const services = []
  for (const m of text.matchAll(/\b[A-Za-z_$][\w$]*\.isolate\(\s*(['"])([^'"]+)\1/g)) {
    if (!services.includes(m[2])) services.push(m[2])
  }
  return services
}

/**
 * R3: a forked — i.e. replaced — upstream plugin must be replaced WHOLE and
 * registered. Two replacement sites are gradable today because both are
 * machine-readable declarations:
 *   (i)  an upstream row the bundle layer closes (`- id: X` + `disabled: true`)
 *        must be answered by a register row whose `bundle_row` is X;
 *   (ii) a service the runtime shadows on an isolated scope
 *        (`<ctx>.isolate('X')` in the install source) must be answered by a row
 *        whose `shadow_service` is X.
 * A `mode: B` row (the wholesale replacement) must also state an exit condition:
 * without one the fork is permanent by default, which is how a temporary measure
 * becomes architecture.
 */
function checkForkRegister({ registerFile, bundleFile, runtimeInstallFile }, findings, infos) {
  const registerAbs = resolve(registerFile)
  let registerText
  try {
    registerText = readFileSync(registerAbs, 'utf8')
  } catch (error) {
    findings.push({ code: 'FORK_REGISTER_UNPARSEABLE', where: registerAbs, detail: `register is unreadable (${String(error?.code ?? error)}); R3 cannot be graded` })
    return
  }
  const parsed = parseSeamRegister(registerText)
  if (parsed.error !== undefined) {
    findings.push({ code: 'FORK_REGISTER_UNPARSEABLE', where: registerAbs, detail: parsed.error })
    return
  }
  const rows = parsed.rows
  const repoRoot = resolve(dirname(registerAbs), '..', '..')

  for (const [index, row] of rows.entries()) {
    const name = row.plugin ?? `row ${index + 1}`
    for (const field of REGISTER_REQUIRED) {
      if (typeof row[field] !== 'string' || row[field].trim() === '') {
        findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: `required field "${field}" is missing or empty` })
      }
    }
    if (row.mode !== undefined && !REGISTER_MODES.has(row.mode)) {
      findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: `mode "${row.mode}" is not one of ${[...REGISTER_MODES].join('/')}` })
    }
    if (row.fork_kind !== undefined && !REGISTER_FORK_KINDS.has(row.fork_kind)) {
      findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: `fork_kind "${row.fork_kind}" is not one of ${[...REGISTER_FORK_KINDS].join('/')}` })
    }
    if (row.mode === 'B' && row.fork_kind === 'none') {
      findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: 'mode B declares fork_kind "none": a wholesale replacement is a fork — name its kind (bundle-disable-insert / runtime-scope-shadow / source-copy)' })
    }
    if (row.mode === 'B' && typeof row.exit_condition === 'string' && /^(none|n\/a|tbd|-)?$/i.test(row.exit_condition.trim())) {
      findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: 'mode B row has no exit condition: a fork without one is permanent by default' })
    }
    if (row.mode !== undefined && row.mode !== 'B' && row.fork_kind !== undefined && row.fork_kind !== 'none') {
      findings.push({ code: 'FORK_REGISTER_INCOMPLETE', where: `${registerAbs}#${name}`, detail: `mode ${row.mode} declares fork_kind "${row.fork_kind}": only mode B (whole replacement) is a fork; a public-surface pin or an in-scope shadow needs the mode that describes it` })
    }
    if (typeof row.team_module === 'string' && row.team_module.trim() !== '' && row.team_module.trim() !== 'none') {
      const target = resolve(repoRoot, row.team_module.trim())
      if (!existsSync(target)) {
        findings.push({ code: 'FORK_REGISTER_UNUSED', where: `${registerAbs}#${name}`, detail: `team_module "${row.team_module}" does not exist under ${repoRoot}` })
      }
    }
  }

  const bundleAbs = bundleFile !== undefined ? resolve(bundleFile) : join(repoRoot, 'cordis.patch.yml')
  let bundleText
  try {
    bundleText = readFileSync(bundleAbs, 'utf8')
  } catch (error) {
    findings.push({ code: 'FORK_REGISTER_UNPARSEABLE', where: bundleAbs, detail: `assembly is unreadable (${String(error?.code ?? error)}); the register cannot be graded against it` })
    bundleText = null
  }
  let closedIds = []
  if (bundleText !== null) {
    const { ids, sawRow } = disabledBundleRows(bundleText)
    closedIds = ids
    if (!sawRow) {
      findings.push({ code: 'FORK_REGISTER_UNPARSEABLE', where: bundleAbs, detail: 'assembly has no top-level "- " row: the reader\'s shape assumption broke, and a shape that grades nothing is never a pass' })
    } else if (ids.length === 0) {
      infos.push(`${bundleAbs}: no upstream row is closed by the bundle layer (nothing for R3(i) to grade here)`)
    }
    for (const id of ids) {
      if (!rows.some(row => row.bundle_row === id)) {
        findings.push({ code: 'FORK_REGISTER_MISSING', where: `${bundleAbs}#${id}`, detail: `the bundle layer disables upstream row "${id}" and no register row answers it (add \`bundle_row: ${id}\` to the replacement's row in ${registerAbs})` })
      }
    }
  }
  for (const row of rows) {
    if (typeof row.bundle_row === 'string' && row.bundle_row.trim() !== '' && row.bundle_row.trim() !== 'none'
      && bundleText !== null && !closedIds.includes(row.bundle_row.trim())) {
      findings.push({ code: 'FORK_REGISTER_UNUSED', where: `${registerAbs}#${row.plugin}`, detail: `bundle_row "${row.bundle_row}" is not a row the bundle layer disables in ${bundleAbs}` })
    }
  }

  const installAbs = runtimeInstallFile !== undefined
    ? resolve(runtimeInstallFile)
    : join(repoRoot, 'packages/runtime/team-services/src/install.ts')
  let installText = null
  try {
    installText = readFileSync(installAbs, 'utf8')
  } catch {
    infos.push(`${installAbs}: runtime install source absent; R3(ii) (per-Member service shadows) was not graded in this run`)
  }
  let services = []
  if (installText !== null) {
    services = shadowedServices(installText)
    for (const service of services) {
      if (!rows.some(row => row.shadow_service === service)) {
        findings.push({ code: 'FORK_REGISTER_MISSING', where: `${installAbs}#isolate(${service})`, detail: `the runtime shadows the upstream "${service}" service on an isolated scope and no register row answers it (add \`shadow_service: ${service}\`)` })
      }
    }
    for (const row of rows) {
      const service = typeof row.shadow_service === 'string' ? row.shadow_service.trim() : ''
      if (service !== '' && service !== 'none' && !services.includes(service)) {
        findings.push({ code: 'FORK_REGISTER_UNUSED', where: `${registerAbs}#${row.plugin}`, detail: `shadow_service "${service}" is not an .isolate() site in ${installAbs}` })
      }
    }
  }
  if (rows.length === 0) {
    infos.push(`${registerAbs}: the register has no row — R3 graded nothing here, and this is the shape of a quiet pass unless the assembly also replaces nothing`)
  } else {
    const modeB = rows.filter(row => row.mode === 'B').length
    infos.push(`${registerAbs}: ${rows.length} row(s) graded — mode B ${modeB}, other mode ${rows.length - modeB}; assembly-closed upstream rows ${closedIds.length}, shadowed services ${services.length}`)
  }
}

// ─────────────────────────────────────────────────────────────────── selftest ──

/**
 * Negative controls for this scanner. Every finding code must be PROVABLY able to
 * fire: a check nobody has seen go red is a check whose shape may have rotted into
 * a quiet pass. Everything is built under one `mkdtemp()` directory and removed
 * again; the host tree of the caller is never touched, no child process is spawned,
 * and no fixture is read from the repository (a fixture in-tree would be scanned by
 * the very rules it exercises).
 */
function runSelftest() {
  const root = mkdtempSync(join(tmpdir(), 'zero-core-selftest-'))
  const lines = []
  const summary = { cases: 0, passed: 0, failed: 0, pass: false }
  const write = (rel, content) => {
    const abs = join(root, rel)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, content, 'utf8')
    return abs
  }
  const record = (name, expected, forbid, findings) => {
    summary.cases += 1
    const codes = new Set(findings.map(f => f.code))
    const missing = expected.filter(code => !codes.has(code))
    const leaked = forbid.filter(code => codes.has(code))
    if (missing.length === 0 && leaked.length === 0) {
      summary.passed += 1
      lines.push(`SELFTEST pass ${name}${expected.length > 0 ? ` (${expected.join(',')})` : ' (no finding)'}`)
    } else {
      summary.failed += 1
      lines.push(`SELFTEST FAIL ${name}${missing.length > 0 ? ` missing=${missing.join(',')}` : ''}${leaked.length > 0 ? ` unexpected=${leaked.join(',')}` : ''} got=${[...codes].join(',') || 'none'}`)
      for (const finding of findings.slice(0, 6)) lines.push(`  · ${finding.code} @ ${finding.where} — ${finding.detail}`)
    }
  }

  try {
    // ── host fixture: C1a / C1b / C2 / C3 + the public-surface whitelist ──────
    const host = join(root, 'host')
    write('host/packages/app/package.json', JSON.stringify({ name: '@deepseek-ai/dsh-app', exports: { '.': './index.js', './pub': './pub.js' } }))
    write('host/packages/app/index.js', 'export const app = 1\n')
    write('host/packages/patched/package.json', JSON.stringify({
      name: '@deepseek-ai/dsh-patched',
      scripts: { postinstall: 'patch-package' },
    }))
    write('host/packages/writer/package.json', JSON.stringify({
      name: '@deepseek-ai/dsh-writer',
      scripts: { prepare: 'git apply ../../team.patch' },
    }))
    write('host/patches/@deepseek-ai+dsh-app@1.0.0.patch', '')
    write('host/pnpm-workspace.yaml', 'patchedDependencies:\n  "@deepseek-ai/dsh-app@1.0.0": patches/x.patch\n')
    let findings = []
    let infos = []
    const { packages, patchDirs } = scanHostTree(host, new Set())
    const ownNames = new Set(packages.map(p => p.name))
    for (const pkg of packages) {
      checkPackageLifecycle(pkg, findings)
      const patched = pkg.raw.pnpm?.patchedDependencies
      if (patched !== undefined) for (const key of Object.keys(patched)) checkPatchKey(key, ownNames, pkg.path, findings, infos)
    }
    for (const dir of patchDirs) {
      for (const file of readdirSync(dir).filter(f => f.endsWith('.patch'))) {
        const name = patchFileNameToPackage(file)
        if (name !== undefined && ownNames.has(name)) findings.push({ code: 'patch-own-source', where: join(dir, file), detail: 'fixture' })
      }
    }
    for (const line of readFileSync(join(host, 'pnpm-workspace.yaml'), 'utf8').split('\n')) {
      const m = /^\s{2,}([^:\s][^:]*):/.exec(line)
      if (m !== null) checkPatchKey(m[1].trim().replace(/^['"]|['"]$/g, ''), ownNames, 'pnpm-workspace.yaml', findings, [])
    }
    record('R1 lifecycle/patches/pnpm-patched', ['patch-package-lifecycle', 'writing-lifecycle-script', 'patch-own-source', 'patchedDependencies-own'], [], findings)

    // ── C4a/C4b/C4c + the two precision negative controls ────────────────────
    const repo = join(root, 'repo')
    write('repo/packages/a/package.json', JSON.stringify({ name: '@dsh-agent-team/a' }))
    write('repo/packages/b/package.json', JSON.stringify({ name: '@dsh-agent-team/b' }))
    write('repo/packages/b/index.js', 'export const b = 1\n')
    write('repo/packages/a/src/sibling.js', "import { b } from '../../b/index.js'\nexport const ok = b\n")
    write('repo/packages/a/src/escapes.js', "import { app } from '../../../../host/packages/app/index.js'\nexport const x = app\n")
    write('repo/packages/a/src/private.js', "export { q } from '@deepseek-ai/dsh-app/internal/secret.js'\n")
    write('repo/packages/a/src/unresolved.js', "export { r } from '@deepseek-ai/dsh-absent'\n")
    write('repo/packages/a/src/prose.js', "export const msg = 'a plugin must import \"@deepseek-ai/…\" through exports'\n")
    findings = []
    checkPluginImports(join(repo, 'packages/a'), host, buildPublicSurface(packages), findings, repo)
    record('R2 C4a escape + C4b private subpath + C4c unresolved', ['private-relative-escape', 'private-subpath', 'unresolved-upstream-scope'], [], findings)
    record('R2 in-repo sibling import and prose literal stay clean',
      [], ['private-relative-escape', 'private-subpath', 'unresolved-upstream-scope'],
      findings.filter(f => f.where.includes('sibling.js') || f.where.includes('prose.js')))
    findings = []
    checkPluginImports(join(repo, 'packages/a'), host, buildPublicSurface(packages), findings, undefined)
    record('R2 without --plugin-base the plugin root is still the bound', ['private-relative-escape'], [], findings.filter(f => f.where.includes('sibling.js')))

    // ── R2 carve-out: the designated test runtime, from test code only ───────
    write('deepseek-harness-test-use/packages/x/index.js', 'export const x = 1\n')
    write('repo/packages/a/test/spike.test.ts', "import { x } from '../../../../../deepseek-harness-test-use/packages/x/index.js'\nexport const y = x\n")
    write('repo/packages/a/src/direct.ts', "import { x } from '../../../../../deepseek-harness-test-use/packages/x/index.js'\nexport const z = x\n")
    findings = []
    infos = []
    checkPluginImports(join(repo, 'packages/a'), host, buildPublicSurface(packages), findings, repo, infos)
    const exempt = infos.filter(line => line.startsWith('C4a-exempt:'))
    const spikeFlagged = findings.some(f => f.where.includes('spike.test.ts'))
    if (exempt.length === 1 && !spikeFlagged) {
      summary.passed += 1
      lines.push('SELFTEST pass R2 test-file test-runtime import is exempt and still visible (1 INFO, 0 findings)')
    } else {
      summary.failed += 1
      lines.push(`SELFTEST FAIL R2 test-file test-runtime carve-out (exempt=${exempt.length} spikeFlagged=${spikeFlagged})`)
    }
    summary.cases += 1
    record('R2 the carve-out does not cover product code', ['private-relative-escape'], [], findings.filter(f => f.where.includes('direct.ts')))
    if (findings.some(f => f.where.includes('spike.test.ts')) || !findings.some(f => f.where.includes('direct.ts'))) {
      summary.cases += 1
      summary.failed += 1
      lines.push('SELFTEST FAIL R2 carve-out breadth (a test file escaped it, or product code used it)')
    }

    // ── R2 coverage ──────────────────────────────────────────────────────────
    findings = []
    const covered = checkCoverage(join(repo, 'packages'), [join(repo, 'packages/a')], findings)
    record('R2 coverage reports the ungraded package', ['SEAM_C4_UNCOVERED'], [], findings)
    const uncoveredCount = findings.length
    findings = []
    const coveredBoth = checkCoverage(join(repo, 'packages'), [join(repo, 'packages/a'), join(repo, 'packages/b')], findings)
    record('R2 coverage is clean when every package is named', [], ['SEAM_C4_UNCOVERED'], findings)
    if (covered !== coveredBoth || uncoveredCount !== 1) {
      summary.failed += 1
      lines.push(`SELFTEST FAIL R2 coverage population accounting (covered=${covered}/${coveredBoth} uncovered=${uncoveredCount})`)
    } else {
      summary.cases += 1
      summary.passed += 1
      lines.push('SELFTEST pass R2 coverage population accounting (2 shipped, 1 uncovered)')
    }

    // ── C5 ───────────────────────────────────────────────────────────────────
    findings = []
    checkSnapshot('status-before', join(root, 'absent.txt'), findings)
    write('dirty.txt', ' M packages/a/src/sibling.js\n')
    checkSnapshot('status-before', join(root, 'dirty.txt'), findings)
    record('R1 C5 snapshot', ['git-snapshot-missing', 'dirty-git-status-before'], [], findings)

    // ── R3 register ──────────────────────────────────────────────────────────
    const bundle = write('repo/cordis.patch.yml', [
      '# fixture assembly',
      '- id: spill-local',
      '  disabled: true',
      '- insert:',
      '    - id: "team-spill-local"',
      '      name: "dsh-agent-team/spill-local"',
      '',
    ].join('\n'))
    const install = write('repo/install.ts', "root.isolate('fs', label)\nconst nested = isolated.isolate('subprocess', label)\n")
    const goodRow = (extra = '') => [
      '  - plugin: "@deepseek-ai/dsh-spill-local"',
      '    mode: B',
      '    fork_kind: bundle-disable-insert',
      '    bundle_row: spill-local',
      '    shadow_service: none',
      '    team_module: packages/a/package.json',
      '    assembly: >',
      '      fixture assembly text',
      '    upstream_pin: "0.2.0-rc.2"',
      '    exit_condition: >',
      '      retire when the fixture stops needing it',
      '    evidence:',
      '      - "fixture evidence"',
      extra,
    ].join('\n')
    const shadowRow = [
      '  - plugin: "@deepseek-ai/dsh-fs-sandbox"',
      '    mode: A2',
      '    fork_kind: none',
      '    bundle_row: none',
      '    shadow_service: fs',
      '    team_module: packages/a/package.json',
      '    assembly: >',
      '      fixture shadow text',
      '    upstream_pin: "0.2.0-rc.2"',
      '    exit_condition: >',
      '      no fork exists; this row records the future-fork trigger',
      '    evidence:',
      '      - "fixture evidence"',
      '',
    ].join('\n')
    const header = 'schema: dsh-seam-register/1\nupdated: 2026-12-09\nrows:\n'
    const grade = (name, registerText, expected, forbid) => {
      const file = write(`repo/dev/engineering/register-${name}.yaml`, registerText)
      findings = []
      infos = []
      checkForkRegister({ registerFile: file, bundleFile: bundle, runtimeInstallFile: install }, findings, infos)
      record(`R3 ${name}`, expected, forbid, findings)
    }
    const nestedRow = shadowRow
      .replace('@deepseek-ai/dsh-fs-sandbox', '@deepseek-ai/dsh-subprocess-local')
      .replace('shadow_service: fs', 'shadow_service: subprocess')
    grade('clean', `${header}${goodRow()}${shadowRow}${nestedRow}`, [], ['FORK_REGISTER_MISSING', 'FORK_REGISTER_INCOMPLETE', 'FORK_REGISTER_UNUSED'])
    grade('nested-receiver-shadow-unanswered', `${header}${goodRow()}${shadowRow}`, ['FORK_REGISTER_MISSING'], [])
    grade('clean', `${header}${goodRow()}${shadowRow}${nestedRow}`, [], ['FORK_REGISTER_UNPARSEABLE'])
    grade('unregistered-bundle-row', `${header}${shadowRow}`, ['FORK_REGISTER_MISSING'], [])
    grade('unregistered-shadow', `${header}${goodRow()}`, ['FORK_REGISTER_MISSING'], [])
    grade('mode-b-without-exit', `${header}${goodRow().replace('retire when the fixture stops needing it', 'none')}${shadowRow}${nestedRow}`, ['FORK_REGISTER_INCOMPLETE'], [])
    grade('unknown-key', `${header}${goodRow('    not_a_field: 1')}${shadowRow}${nestedRow}`, ['FORK_REGISTER_UNPARSEABLE'], [])
    grade('missing-module', `${header}${goodRow().replace('packages/a/package.json', 'packages/absent/package.json')}${shadowRow}${nestedRow}`, ['FORK_REGISTER_UNUSED'], [])
    grade('phantom-bundle-row', `${header}${goodRow().replace('bundle_row: spill-local', 'bundle_row: no-such-row')}${shadowRow}${nestedRow}`, ['FORK_REGISTER_UNUSED'], [])
    grade('bad-schema', `schema: something-else/9\nrows:\n${goodRow()}${shadowRow}${nestedRow}`, ['FORK_REGISTER_UNPARSEABLE'], [])
    grade('empty-rows', 'schema: dsh-seam-register/1\nrows:\n', ['FORK_REGISTER_UNPARSEABLE'], [])
  } finally {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      /* best effort: the OS temp dir is not a deliverable */
    }
  }

  summary.pass = summary.failed === 0 && summary.cases > 0
  lines.push(`SELFTEST ${summary.pass ? 'PASS' : 'FAIL'} cases=${summary.cases} passed=${summary.passed} failed=${summary.failed}`)
  return { lines, summary }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.selftest) {
    const result = runSelftest()
    for (const line of result.lines) (args.json ? console.error : console.log)(line)
    if (args.json) console.log(JSON.stringify({ tool: 'verify-zero-core', mode: 'selftest', ...result.summary }, null, 2))
    process.exit(result.summary.pass ? 0 : 1)
  }

  const hostRoot = resolve(args.host)
  if (!existsSync(hostRoot) || !statSync(hostRoot).isDirectory()) failUsage(`--host is not a directory: ${hostRoot}`)
  const pluginRoots = args.plugins.map(p => {
    const abs = resolve(p)
    if (!existsSync(abs) || !statSync(abs).isDirectory()) failUsage(`--plugin is not a directory: ${abs}`)
    return abs
  })
  let pluginBase
  if (args.pluginBase !== undefined) {
    pluginBase = resolve(args.pluginBase)
    if (!existsSync(pluginBase) || !statSync(pluginBase).isDirectory()) failUsage(`--plugin-base is not a directory: ${pluginBase}`)
  }

  const findings = []
  const infos = []
  const { packages, patchDirs } = scanHostTree(hostRoot, args.excludes)
  const ownNames = new Set(packages.map(p => p.name))
  const surface = buildPublicSurface(packages)

  for (const pkg of packages) {
    checkPackageLifecycle(pkg, findings)
    const patched = pkg.raw.pnpm?.patchedDependencies
    if (patched !== undefined && typeof patched === 'object' && !Array.isArray(patched)) {
      for (const key of Object.keys(patched)) checkPatchKey(key, ownNames, `${pkg.path} [pnpm.patchedDependencies]`, findings, infos)
    }
  }

  for (const yamlPath of walk(hostRoot, args.excludes)) {
    if (!yamlPath.isDir && yamlPath.name === 'pnpm-workspace.yaml') {
      const lines = readFileSync(yamlPath.path, 'utf8').split('\n')
      let inBlock = false
      for (const line of lines) {
        if (/^patchedDependencies:\s*(#.*)?$/.test(line)) { inBlock = true; continue }
        if (inBlock) {
          const m = line.match(/^\s{2,}([^:\s][^:]*):\s*(.*)$/)
          if (m === null) { inBlock = /^\S/.test(line) ? false : inBlock; continue }
          checkPatchKey(m[1].trim().replace(/^['"]|['"]$/g, ''), ownNames, `${yamlPath.path} [patchedDependencies]`, findings, infos)
        }
      }
    }
  }

  for (const dir of patchDirs) {
    let patchFiles
    try {
      patchFiles = readdirSync(dir).filter(f => f.toLowerCase().endsWith('.patch'))
    } catch {
      continue
    }
    for (const file of patchFiles) {
      const name = patchFileNameToPackage(file)
      const where = join(dir, file)
      if (name !== undefined && ownNames.has(name)) {
        findings.push({
          code: 'patch-own-source',
          where,
          detail: `patch-package file targets host-owned package "${name}" — upstream source rewrite`,
        })
      } else if (name !== undefined) {
        infos.push(`third-party patch file ${where} (upstream's own dependency patching; not a Team rewrite)`)
      }
    }
  }

  for (const pluginRoot of pluginRoots) {
    checkPluginImports(pluginRoot, hostRoot, surface, findings, pluginBase, infos)
  }

  let shippedPackages = 0
  if (args.requireCoverage !== undefined) {
    shippedPackages = checkCoverage(args.requireCoverage, pluginRoots, findings)
  }

  if (args.forks !== undefined) {
    checkForkRegister({
      registerFile: args.forks,
      bundleFile: args.bundle,
      runtimeInstallFile: args.runtimeInstall,
    }, findings, infos)
  }

  for (const [label, filePath] of Object.entries(args.snapshots)) {
    checkSnapshot(label, filePath, findings)
  }

  const out = args.json ? console.error : console.log
  out(`verify-zero-core: host=${hostRoot}`)
  for (const pluginRoot of pluginRoots) out(`verify-zero-core: plugin=${pluginRoot}`)
  if (pluginBase !== undefined) out(`verify-zero-core: plugin-base=${pluginBase}`)
  if (args.requireCoverage !== undefined) out(`verify-zero-core: coverage=${resolve(args.requireCoverage)} shipped-packages=${shippedPackages}`)
  if (args.forks !== undefined) out(`verify-zero-core: forks=${resolve(args.forks)}`)
  for (const info of infos) out(`INFO ${info}`)
  for (const finding of findings) out(`FINDING ${finding.code} @ ${finding.where} — ${finding.detail}`)

  if (args.json) {
    console.log(JSON.stringify({
      tool: 'verify-zero-core',
      host: hostRoot,
      plugins: pluginRoots,
      pluginBase: pluginBase ?? null,
      coverage: args.requireCoverage === undefined ? null : { root: resolve(args.requireCoverage), shippedPackages },
      forks: args.forks === undefined ? null : resolve(args.forks),
      hostPackages: packages.length,
      findings,
      infoCount: infos.length,
      pass: findings.length === 0,
    }, null, 2))
  }

  if (findings.length === 0) {
    out('RESULT: PASS verify-zero-core (0 findings)')
    process.exit(0)
  }
  out(`RESULT: FAIL verify-zero-core (${findings.length} findings)`)
  process.exit(1)
}

main()
