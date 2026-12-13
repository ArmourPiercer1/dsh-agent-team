/**
 * a5p4-lane-hygiene — the lane keeps the shared files untouched:
 *
 *  (1) PURITY: `phases/contract-stub/fd-inheritance/network/realm-evidence`
 *      are node-free and import nothing outside the lane; only
 *      `probe-abi/provider` touch `node:*` (spawn + scratch I/O), and they too
 *      import nothing outside the lane (the local contract stub is the
 *      boundary to the frozen PR0 vocabulary, per INTERFACES-v1 "本地 contract
 *      stub" — the structural conformance below is what pins the mirror).
 *  (2) CONFORMANCE: the lane's closed sets are deep-equal to the frozen PR0
 *      sets (imported HERE, in a test file — outside the production consumer
 *      allow-list by the auditor's own walk).
 *  (3) TYPECHECK: the lane typechecks ITSELF, in-process, via
 *      ts.createProgram. (Since the G-d integration wiring round the shared
 *      runtime tsconfig DOES include `sandbox-provider` — the compile-face
 *      entry — but the self-check stays: it pins the lane's own strictness
 *      independent of the shared surface, and it predates the wiring.)
 *  (4) NAMED MOUNTS (restated 2026-10-18; it WAS "(4) DORMANT: no production
 *      file outside the lane references the lane"): the lane is no longer
 *      dark — the production assembly rows that need a confined child mount it
 *      through its PUBLIC FACE, by name, one pinned edge each. The restatement
 *      changed the shape of the claim, NOT its teeth: every reference must be
 *      one of the named mounts below, each with exactly ONE import line pinned
 *      character-for-character and pointing at the public face only (a deep
 *      import is a violation), and ANY file that references the lane without
 *      being named here is a red — including a new file, a renamed file, or a
 *      named file that grows a second edge. What is still NOT allowed and is
 *      separately pinned below: live-registry wiring, the hard-profile
 *      enablement constant flipping to true, and a mount reaching past
 *      `sandbox-provider/index.js` into the lane's internals.
 *      Names and provenance (one line each, no blanket exemption):
 *        - `tools/process-family/src/confined-shell-executor.mjs` — the
 *          governed shell row's executor (U6 PR3 moved the mount here with
 *          the shell mechanics; CI-07 named provider).
 *        - `tools/process-family/src/pwsh-confined.mjs` — the U7-F governed
 *          pwsh row's confined backend (same public-face edge, own factory
 *          call; the family's second row under the one reviewed provider).
 *        - `tools/search-family/src/{search-backend,glob-backend}.mjs`
 *          — the anchored rg rows (U6 PR5 moved the mounts HERE with the
 *          search mechanics; U7-G6b retired the third, `search-mechanics`'
 *          archived CANDIDATE-A glob factory; confined rg walks, evidence
 *          `dev/agent-workflow/evidence/alpha5/glob-backend/` +
 *          `dev/agent-workflow/evidence/alpha5/srgp/`). The center glue file
 *          (`runtime/src/plugin/live/plane-effect-backends.mjs`) stopped
 *          referencing the provider lane when PR5 moved its last provider-
 *          consuming row — the ledger entry retires WITH the code.
 *
 * @module packages/runtime/test/a5p4-lane-hygiene.test
 */

import { describe, expect, it } from 'vitest'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { basename, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { ASSURANCE_DIMENSIONS, ASSURANCE_LEVELS, GOVERNANCE_ERROR_CODES, LEASE_STATUSES } from '../../domain/tool-governance/src/index.js'
import { PROVIDER_ASSURANCE_DIMENSIONS, PROVIDER_ASSURANCE_LEVELS, PROVIDER_ERROR_CODES } from '../sandbox-provider/contract-stub.js'
import { LEASE_STATUS_MIRROR } from '../sandbox-provider/phases.js'
import { HARD_PROFILE_ENABLED } from '../sandbox-provider/realm-evidence.js'

/** Print the live named-mount set so a census capture records what was seen. */
function reportNamedMounts(live: string[]): void {
  ;(globalThis as { process?: { stdout?: { write(v: string): void } } }).process?.stdout?.write(
    `a5p4 law(4) live named provider mounts on this tree: ${live.join(' , ')}\n`,
  )
}

const LANE_DIR = resolve(fileURLToPath(import.meta.url).slice(0, -'/a5p4-lane-hygiene.test.ts'.length), '../sandbox-provider')
const PACKAGES_DIR = resolve(LANE_DIR, '../..')

/** The frozen §5 vocabulary mirrors are the frozen sets themselves. */
describe('a5p4 stub conformance to the frozen PR0 sets', () => {
  it('error codes, assurance levels and dimensions match element-for-element', () => {
    expect([...PROVIDER_ERROR_CODES]).toEqual([...GOVERNANCE_ERROR_CODES])
    expect([...PROVIDER_ASSURANCE_LEVELS]).toEqual([...ASSURANCE_LEVELS])
    expect([...PROVIDER_ASSURANCE_DIMENSIONS]).toEqual([...ASSURANCE_DIMENSIONS])
  })
  it('the lease status mirror matches the frozen lease law', () => {
    expect([...LEASE_STATUS_MIRROR]).toEqual([...LEASE_STATUSES])
  })
})

describe('a5p4 lane purity and dormancy', () => {
  function laneSources(dir: string, into: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) {
        if (entry !== 'launcher') laneSources(full, into)
        continue
      }
      if (entry.endsWith('.ts') && !entry.endsWith('.d.ts')) into.push(full)
    }
    return into
  }
  const sources = laneSources(LANE_DIR)
  /** Comment stripper with the auditor's over-stripping direction (a prose
   *  quote can stop counting as an edge; an edge can never be erased). */
  const codeOnly = (src: string): string => src.replace(/^\s*\/\/.*$/gm, ' ').replace(/^\s*\/\*[\s\S]*?\*\//gm, ' ')
  const PURE = ['phases.ts', 'contract-stub.ts', 'fd-inheritance.ts', 'network.ts', 'realm-evidence.ts']
  const IMPURE_OK = ['probe-abi.ts', 'provider.ts']

  it('the lane has the expected production files', () => {
    const names = sources.map((s) => basename(s)).sort()
    for (const n of [...PURE, ...IMPURE_OK, 'index.ts']) expect(names, n).toContain(n)
  })

  it('pure files import nothing outside the lane and carry no node: specifier', () => {
    for (const file of sources.filter((f) => PURE.includes(basename(f)))) {
      const src = codeOnly(readFileSync(file, 'utf8'))
      expect(src, relative(PACKAGES_DIR, file)).not.toMatch(/from\s+['"]node:/)
      expect(src, relative(PACKAGES_DIR, file)).not.toMatch(/from\s+['"]\.\.(?:\/|\\)/)
      expect(src, relative(PACKAGES_DIR, file)).not.toMatch(/from\s+['"]@/)
    }
  })

  it('the I/O files import ONLY within the lane (no frozen-lane import, no bare specifiers)', () => {
    for (const file of sources) {
      const src = codeOnly(readFileSync(file, 'utf8'))
      for (const m of src.matchAll(/from\s+['"]([^'"]+)['"]/g)) {
        const spec = m[1] ?? ''
        const ok = spec.startsWith('./') || spec.startsWith('node:')
        expect(ok, `${relative(PACKAGES_DIR, file)} -> ${spec}`).toBe(true)
      }
    }
  })

  it('self-typechecks with strict settings (in-process; the shared tsconfig stays untouched)', () => {
    const program = ts.createProgram(sources, {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      noUncheckedIndexedAccess: true,
      exactOptionalPropertyTypes: true,
      skipLibCheck: true,
      noEmit: true,
      types: ['node'],
      typeRoots: [resolve(PACKAGES_DIR, 'runtime/node_modules/@types'), resolve(PACKAGES_DIR, '../node_modules/@types')],
    })
    const diagnostics = ts.getPreEmitDiagnostics(program)
    const text = diagnostics.map((d) => ts.flattenDiagnosticMessageText(d.messageText, ' ')).join('\n')
    expect(text).toBe('')
  })

  /**
   * The named-mount face of law (4). A LIST OF FILES, each with the ONE edge it
   * is allowed to carry, is the whole exemption — there is no wildcard, no
   * directory rule and no "in production" carve-out. `subset` semantics: every
   * offender must appear here, so an unnamed consumer breaks the leg the same
   * way it always did; a named mount that is simply absent from this checkout is
   * reported, not required (each lane books its own row on its own branch).
   */
  const NAMED_PROVIDER_MOUNTS: readonly { readonly file: string; readonly lane: string; readonly edge: string; readonly kind?: 'requirement' | 'types-only' | 'serializer' }[] = [
    {
      file: 'runtime/team-services/src/pty-launch.ts',
      kind: 'serializer',
      lane: 'PTY launch policy serialization for the native terminal owner',
      edge: "import { ptyNamespace, ptyNamespacePrefix, sandboxPayload } from '../../sandbox-provider/index.js'",
    },
    {
      // U6 PR5 (the real family move): the anchored rg glob row, mounted by
      // the SEARCH family lane since the mechanics moved (a5glb was the
      // center booking; the SAME edge retargets one level, path-only).
      file: 'tools/search-family/src/glob-backend.mjs',
      lane: 'a5glb (u6-pr3 moved: search-family lane) — anchored confined-rg glob row',
      edge: "import { createConfinedProcessProvider } from '../../../runtime/sandbox-provider/index.js'",
    },
    {
      // A5-SRGP (PR5 原生等价层, search row): the confined-rg SEARCH backend builds
      // its own provider for the anchored walk — allowPaths are the system dirs the
      // packaged binary needs plus the governed root READ-ONLY (readFile/readDir,
      // never write), and the walk rides the child's cwd at the anchor. Evidence:
      // dev/agent-workflow/evidence/alpha5/srgp/README.md. U6 PR5: same row,
      // same edge shape, now under the search-family lane.
      file: 'tools/search-family/src/search-backend.mjs',
      lane: 'a5srgp (u6-pr5 moved: search-family lane) — anchored confined-rg search row',
      edge: "import { createConfinedProcessProvider } from '../../../runtime/sandbox-provider/index.js'",
    },
    {
      // GOVERNED-PRESET (owner ruling 2026-11-11): the opt-in governed Member
      // realm (Team-level explicit memberPresetId) compiles its realm from the
      // real bound blueprint + Alpha.4 authority and mounts the confined
      // provider through the public face only.
      file: 'runtime/src/plugin/live/a5sf-governed-realm.mjs',
      lane: 'a5sfgovpreset — opt-in governed Member realm (product assembly)',
      edge: "import { createConfinedProcessProvider } from '../../../sandbox-provider/index.js'",
    },
    // U7-G6b: `tools/search-family/src/search-mechanics.mjs` is UNBOOKED —
    // its only provider mount was the ARCHIVED CANDIDATE-A glob factory,
    // RETIRED (a second, unrepaired copy of the walker law; the census-load
    // flake). The TWO-body search row's confined body reaches the provider
    // through `search-backend.mjs` (booked above), so the file now names the
    // lane nowhere and the walk below holds it to that.
    {
      // U6 PR5 CI-07: the search family's row descriptor DECLARES its
      // provider requirement (row metadata names the reviewed provider the
      // rg walks drive, the launcher pin rides the bound digests). A
      // REQUIREMENT DECLARATION, not a mount (the bash-contribution pattern).
      file: 'tools/search-family/src/search-contribution.mjs',
      kind: 'requirement',
      lane: 'u6-pr5 — search family row PROVIDER REQUIREMENT (row metadata names the reviewed provider; pairing is the plane\'s Gate 0c)',
      edge: "provider: 'packages/runtime/sandbox-provider',",
    },
    {
      // U6 PR3 (ARC-B part 2): the governed shell row's Family descriptor
      // DECLARES its provider requirement — the row metadata names the one
      // reviewed provider the trusted plane assembly pairs it with (Gate 0c).
      // This is a REQUIREMENT DECLARATION, not a mount: the file imports
      // nothing from the lane and calls no factory. The mount — the pinned
      // public-face import edge — is the executor entry booked below.
      file: 'tools/process-family/src/bash-contribution.mjs',
      kind: 'requirement',
      lane: 'u6-pr3 — process family row PROVIDER REQUIREMENT (row metadata names the reviewed provider; pairing is the plane\'s Gate 0c)',
      edge: "provider: 'packages/runtime/sandbox-provider',",
    },
    {
      // U6 PR3 CI-07: the process-family lane drives the NAMED reviewed
      // provider ITSELF (the design forbids a center bridge) — a true mount
      // with the public-face import edge and its own factory call site.
      file: 'tools/process-family/src/confined-shell-executor.mjs',
      lane: 'u6-pr3 — confined shell executor (CI-07: the lane drives the named provider, no bridge)',
      edge: "import { createConfinedProcessProvider } from '../../../runtime/sandbox-provider/index.js'",
    },
    {
      // Alpha.5 sandbox-first P1-07 (PR #532): the Team runner is the ONE
      // managed execution entry point; it consumes the confined provider's
      // PUBLIC-FACE TYPES and receives the provider INSTANCE (the caller owns
      // construction), so it never calls the factory itself. Booked as a
      // reviewed types-only edge: exactly one public-face import, no deep path,
      // no factory call — the dormancy claim this leg guards is unchanged.
      file: 'runtime/team-sandbox/src/runner.ts',
      lane: 'p1-07 — Team execution runner (types-only; provider instance injected)',
      edge: "import type { createConfinedProcessProvider, ProviderLease, ProviderResult, RunOutput, SpawnReceipt, SpawnRequest } from '../../sandbox-provider/index.js'",
      kind: 'types-only',
    },
    {
      // P1-07: the policy → ruleset compiler consumes the frozen
      // `AllowPathEntry` shape only (it produces rules; it starts nothing).
      file: 'runtime/team-sandbox/src/profile.ts',
      lane: 'p1-07 — execution profile compiler (types-only; produces rule entries)',
      edge: "import type { AllowPathEntry } from '../../sandbox-provider/index.js'",
      kind: 'types-only',
    },
    {
      // P1-07: the native-compatible SubprocessHandle adapter consumes the
      // streaming handle types only; the process is owned by the runner.
      file: 'runtime/team-sandbox/src/subprocess.ts',
      lane: 'p1-07 — SubprocessHandle adapter (types-only; no process creation)',
      edge: "import type { ProviderLease, ProviderResult, StreamingOptions, StreamingSpawnHandle } from '../../sandbox-provider/index.js'",
      kind: 'types-only',
    },
    {
      // Alpha.5 sandbox-first BL-16 (P2-03): the Member realm's confined
      // `subprocess` face consumes the provider's PUBLIC-FACE TYPES and
      // receives the provider INSTANCE from the composition (the realm never
      // builds a launcher: that pin belongs to the caller). Booked as a
      // reviewed types-only edge — the process is created by the injected
      // provider, and the guard/decision layer above it is not this lane's.
      file: 'runtime/team-services/src/subprocess.ts',
      lane: 'bl-16 — Member realm confined subprocess face (types-only; provider instance injected)',
      edge: "import type { AllowPathEntry, PayloadExitRecord, ProviderResult, SpawnRequest, StreamingOptions } from '../../sandbox-provider/index.js'",
      kind: 'types-only',
    },
    {
      // Alpha.5 sandbox-first BL-18 (P2-05): the Member realm's confined `web`
      // face names the network-dimension capability row ONLY as a type — it
      // consumes `ProviderResult` because the ONE capability probe it calls
      // (BL-17's `probeNetworkDenial`, imported from `./subprocess.js`) speaks
      // that shape. It imports no factory, builds no provider and starts no
      // process: the web face receives its provider INSTANCE from the
      // composition, exactly like the subprocess face above. Booked as a
      // reviewed types-only edge (exactly one public-face import, no deep path,
      // no factory call) — the census caught this file as an UNBOOKED
      // production reference, which is the ledger working, not a false alarm.
      file: 'runtime/team-services/src/web.ts',
      lane: 'bl-18 — Member realm confined web face (types-only; provider instance injected)',
      edge: "import type { ProviderResult } from '../../sandbox-provider/index.js'",
      kind: 'types-only',
    },
    {
      // U7-F (the governed pwsh shell-class row): the pwsh confined backend
      // builds its provider for the SAME Landlock law as the bash row —
      // a true mount (public-face import, own factory call site); the
      // allowPaths are the launcher's core rx dirs plus the per-call
      // anchored workspace grant (zero new write lanes).
      file: 'tools/process-family/src/pwsh-confined.mjs',
      lane: 'u7-f — confined pwsh backend (same confined-provider law as the bash row; no bridge)',
      edge: "import { createConfinedProcessProvider } from '../../../runtime/sandbox-provider/index.js'",
    },
  ]

  it('NAMED MOUNTS ONLY: every production reference to the lane is a booked row with one pinned public-face edge', () => {
    const offenders: string[] = []
    const walk = (dir: string): void => {
      let entries: string[]
      try {
        entries = readdirSync(dir)
      } catch {
        return // a tree another suite owns vanished under us — not an offender
      }
      for (const entry of entries) {
        if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('dist.') || entry.startsWith('.tmp-')) continue
        const full = join(dir, entry)
        const relativePath = relative(PACKAGES_DIR, full).split(sep).join('/')
        let isDir = false
        try {
          isDir = statSync(full).isDirectory()
        } catch {
          continue // transient (fault-injection scratch dirs from sibling suites)
        }
        if (isDir) {
          if (relativePath !== 'runtime/sandbox-provider') walk(full)
          continue
        }
        if (!/\.(ts|mjs)$/.test(entry) || entry.endsWith('.d.ts') || /\.test\.ts$/.test(entry) || entry.endsWith('.test.mjs')) continue
        if (relativePath.startsWith('runtime/test/')) continue
        let body = ''
        try {
          body = readFileSync(full, 'utf8')
        } catch {
          continue // vanished between stat and read — transient again
        }
        if (/(sandbox-provider|createConfinedProcessProvider)/.test(body)) offenders.push(relativePath)
      }
    }
    walk(PACKAGES_DIR)
    const named = new Map(NAMED_PROVIDER_MOUNTS.map((m) => [m.file, m]))
    const unnamed = offenders.filter((o) => !named.has(o)).sort()
    // THE TEETH, unchanged: a reference with no booked name is a red, exactly as
    // when the list was empty.
    expect(unnamed, `unnamed production consumers of the confined provider lane: ${unnamed.join(', ')}`).toEqual([])
    // Each booked name, on the tree that carries it, is pinned to ONE edge at
    // the public face — the shape of the mount is part of the booking.
    for (const mount of NAMED_PROVIDER_MOUNTS) {
      const path = resolve(PACKAGES_DIR, mount.file)
      if (!existsSync(path)) continue // that lane has not mounted on THIS tree (reported below)
      const body = readFileSync(path, 'utf8')
      if (mount.kind === 'types-only' || mount.kind === 'serializer') {
        // A non-factory consumer carries the SAME single public-face import
        // edge as a mount (no deep path), and is FORBIDDEN to create a
        // process: no factory call site, no `spawn(` call of its own.
        const lines = body.split('\n').map((l) => l.trim())
        expect(lines.filter((l) => /sandbox-provider/.test(l) && /^import\b/.test(l)), `${mount.file}: a non-factory edge is exactly the pinned public-face import (${mount.lane})`).toEqual([mount.edge])
        expect(lines.filter((l) => /from\s+'[^']*sandbox-provider\/[^']+'/.test(l) && !/sandbox-provider\/index\.js'/.test(l)), `${mount.file}: only the PUBLIC FACE may be imported (${mount.lane})`).toEqual([])
        expect(lines.filter((l) => /createConfinedProcessProvider\s*\(/.test(l) && !/^import\b/.test(l)), `${mount.file}: a non-factory edge must not build a provider (${mount.lane})`).toEqual([])
        if (mount.kind === 'serializer') {
          expect(body.match(/\bsandboxPayload\s*\(/g)).toHaveLength(1)
          expect(body).not.toMatch(/node:child_process|\bspawn(?:Sync|Terminal)?\s*\(/)
        }
        continue
      }
      if (mount.kind === 'requirement') {
        // A requirement/doc name: the pinned declaration line appears
        // EXACTLY once, and the file carries NO import edge and NO factory
        // call into the lane — the mount itself stays elsewhere (the plane).
        const lines = body.split('\n').map((l) => l.trim())
        expect(lines.filter((l) => l === mount.edge), `${mount.file}: the pinned requirement/doc line appears exactly once (${mount.lane})`).toHaveLength(1)
        expect(lines.filter((l) => /sandbox-provider/.test(l) && /^import\b/.test(l)), `${mount.file}: a requirement name must not import the lane (${mount.lane})`).toEqual([])
        expect(lines.filter((l) => /createConfinedProcessProvider\s*\(/.test(l) && !/^import\b/.test(l)), `${mount.file}: a requirement name must not call the factory (${mount.lane})`).toEqual([])
        continue
      }
      const edges = body.split('\n').map((l) => l.trim()).filter((l) => /sandbox-provider/.test(l) && /^import\b/.test(l))
      expect(edges, `${mount.file}: a mount carries exactly one pinned import edge (${mount.lane})`).toEqual([mount.edge])
      const deep = body.split('\n').map((l) => l.trim()).filter((l) => /from\s+'[^']*sandbox-provider\/[^']+'/.test(l) && !/sandbox-provider\/index\.js'/.test(l))
      expect(deep, `${mount.file}: only the PUBLIC FACE may be imported — no deep path into the lane`).toEqual([])
      // Call sites, counted on their own: the pinned edge names the symbol
      // without calling it, so the import line never enters this count.
      // A call site is `createConfinedProcessProvider(` — the pinned import line
      // names the symbol without a paren, so it never counts here.
      const calls = body.split('\n').filter((l) => /createConfinedProcessProvider\s*\(/.test(l) && !/^import\b/.test(l.trim())).length
      expect(calls, `${mount.file}: the booked row must actually mount the factory`).toBeGreaterThanOrEqual(1)
    }
    // What the leg SAW, in the open — the identity of the live set is the claim.
    const live = offenders.slice().sort()
    expect(live.length).toBeGreaterThanOrEqual(1)
    reportNamedMounts(live)  })

  it('hard-profile enablement is compiled OFF and no source turns it on', () => {
    expect(HARD_PROFILE_ENABLED).toBe(false)
    for (const file of sources) {
      expect(readFileSync(file, 'utf8')).not.toMatch(/HARD_PROFILE_ENABLED\s*=\s*true/)
    }
  })
})
