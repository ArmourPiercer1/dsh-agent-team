/**
 * BL-16 — the REALM integration of the confined `subprocess` face.
 *
 * WHAT THIS SUITE IS: the discriminating pair over the PRODUCT seam. The
 * pinned `@deepseek-ai/dsh-tool-fs-search` module injects `subprocess` (NOT
 * `fs`), so the Member realm confinement measured for `read`/`write`/`edit`
 * never covered `grep`/`glob`: they ran on the inherited host service
 * (`SEARCH-0`/`SEARCH-3` in `evidence/a5sf-fs-tools/`). This suite mounts the
 * confined `subprocess` face on the SAME isolated scope route C re-mounts the
 * native modules into, then calls the REAL `grep` tool through the real tool
 * runtime against real fixture files and a REAL ripgrep binary.
 *
 * ARMS
 *   R0  BEFORE the attach the preset definition runs on the INHERITED service:
 *       the tripwire base service THROWS, and the tool surfaces the failure —
 *       the measurement that the shadow (not the base) decides afterwards.
 *   R1  IN-LANE: `grep` finds the needle, exits 0, one `allow` fact.
 *   R2  OUT-OF-LANE: `grep` naming an outside path is refused BEFORE the
 *       provider is called (spawn counter unchanged), exactly one `deny` fact
 *       (`decidedBy: IO_READ_DENIED`), and the outside secret never appears.
 *       The negative control against "filter after the fact" is the COUNTER,
 *       not the text: no process ran, so no bytes were read.
 *   R3  NO-MATCH FIDELITY: an in-lane `grep` with no hit is NOT an error —
 *       exit code 1 survives the handle adaptation (a flattened exit code would
 *       turn every empty search into a failure).
 *   R4  INVALID PATTERN: `rg` exit 2 is reported as a search failure, not as a
 *       clean "no matches", and the pattern never becomes a shell string.
 *   R5  KERNEL LAYER: with a target the admission NAMES as in-lane, a read the
 *       argv never names is refused by the OS profile (this is the layer the
 *       admission cannot provide; asserted by the absence of the secret).
 *   R6  LIVE ROW 1 (2026-11-05): an in-lane `grep` inside a REAL git-worktree
 *       layout returns the match through the REAL tool. The confined rg used to
 *       walk above the search root, try to read the lane-denied `.git` FILE and
 *       exit 2. The face now adds `--no-ignore-parent --no-ignore-vcs` and the
 *       ONE allow fact carries the disclosure.
 *   R6m MUTATION: stripping those flags at the provider boundary reproduces
 *       the live tool error verbatim (`…/.git: Permission denied`, exit 2).
 *   R7  A lane that INCLUDES the worktree root keeps ordinary `.gitignore`
 *       semantics (no flags, no disclosure; the ignored file stays hidden).
 *   R7m MUTATION: forcing the flags onto that lane makes the ignored file
 *       appear — the reason the change is conditional, not global.
 *
 * HOST REQUIREMENT: R1–R7 need the Landlock launcher's `content-read` leg
 * ENFORCED. When the host cannot enforce it the arms are SKIPPED, never
 * reported green (the `a5sf-os-runner.test.ts` precedent).
 *
 * Host-free: in-process Cordis roots, no boot, no port, no DSH_HOME.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { Context, Service } from '@deepseek-ai/cordis'
import { bindScopeParent, createScope } from '@deepseek-ai/dsh-scope'
import ToolRuntime, { type ToolDefinition } from '@deepseek-ai/dsh-tools'
import * as searchModule from '@deepseek-ai/dsh-tool-fs-search'
import { compileEffectiveIo } from '../member-io-policy/src/index.js'
import type { EffectiveIoPolicy, MemberPolicy, PathRuleSet } from '../member-io-policy/src/index.js'
import type { TrustedMemberIdentity } from '../member-io-policy/src/types.js'
import { createConfinedProcessProvider } from '../sandbox-provider/index.js'
import { compileExecutionProfile } from '../team-sandbox/src/profile.js'
import { readGuardConsultFile } from '../team-services/src/guard-observability.js'
import {
  SEARCH_IGNORE_DISCOVERY_FLAGS,
  SEARCH_IGNORE_DISCOVERY_NOTES,
  confinedSpawnAllowPaths,
} from '../team-services/src/subprocess.js'
import type { ConfinedProcessProvider, ConfinedStreamProcess } from '../team-services/src/subprocess.js'
import type { SpawnRequest } from '../sandbox-provider/provider.js'
import { testHostMode, usesRootRegistry } from '../../../tests/next-host/host-select.mjs'
import { dispatchGovernedToolCall, mountHostToolExecutor, type HostToolExecutorRecord } from '../src/plugin/vnext/tool-executor-mount.mjs'
import { installAdmissionPoint } from '../src/plugin/vnext/admission-port.mjs'
import { currentToolName, currentToolPolicy } from '../team-services/src/tool-execution.js'
import { createInvocationBinder } from '../member-io-policy/src/invocation.js'
import { createMemberFsGuard } from '../team-services/src/fs.js'
import { createConfinedSubprocessClass } from '../team-services/src/subprocess.js'
import { bindingFromCompiledMember, installMemberCentre } from '../src/plugin/vnext/centre-install.mjs'
import { executeToolDispatch, hostSystemPromptPlugin, provideWorkingDirectoryDouble } from '../../../tests/world-factory/lib/a5sf-fs-contract-world.mjs'

const HOST_MODE = testHostMode()

const REPO = realpathSync(join(__dirname, '../../..'))
/** The selected host's prompt, composed over its own session-projection registry where alpha.3 requires it. */
const HOST_SYSTEM_PROMPT = await hostSystemPromptPlugin(REPO, HOST_MODE)
const LAUNCHER = join(REPO, 'packages/runtime/sandbox-provider/launcher/landlock-prelauncher.py')
const LAUNCHER_SHA = createHash('sha256').update(readFileSync(LAUNCHER)).digest('hex')

interface RowModule {
  mountMemberA5sfRealm(input: Record<string, unknown>): Promise<{ dispose(): Promise<void>; mountNativeToolModules?: unknown }>
  attachA5sfNativeToolModules(realm: unknown, root: unknown, config: unknown, agentKey: unknown): Promise<unknown[]>
  a5sfRealmConfigOf(config: Record<string, unknown>): unknown
  hostToolExecutorOfRealm(realm: unknown): HostToolExecutorRecord | undefined
}

interface SearchToolResult {
  readonly isError: boolean
  readonly text: string
}

const IDENTITY: TrustedMemberIdentity = Object.freeze({
  teamId: 'team-bl16',
  memberInstanceId: 'member-bl16',
  templateId: 'worker',
  instanceGeneration: 1,
})

/**
 * The base `fs` Provider the realm needs to shadow. It is a REAL Service over
 * `node:fs` (the `a5sf-service-install`/`fs-arms` double): the realm install
 * requires the closed Provider capability set, and an empty stub would prove
 * nothing about the mount. The `grep`/`glob` lane never calls it — it is here
 * because a Member realm always installs `fs` FIRST.
 */
class BaseFs extends Service {
  constructor(ctx: Context, config: Record<string, unknown> = {}) {
    super(ctx, 'fs')
    this.config = config
  }

  readonly config: Record<string, unknown>

  processPath(target: { hostPath: string }): string { return target.hostPath }
  contains(parent: { hostPath: string }, child: { hostPath: string }): boolean {
    return String(this.processPath(child)).startsWith(String(this.processPath(parent)))
  }
  async resolve(path: string): Promise<{ hostPath: string; displayPath: string }> { return { hostPath: path, displayPath: path } }
  async readText(target: { hostPath: string }): Promise<string> { return readFileSync(this.processPath(target), 'utf8') }
  async streamText(target: { hostPath: string }): Promise<AsyncIterable<string>> {
    const text = await this.readText(target)
    return (async function* stream(): AsyncGenerator<string> { yield text })()
  }
  async readBytes(target: { hostPath: string }): Promise<Uint8Array> { return readFileSync(this.processPath(target)) }
  async readByteRange(target: { hostPath: string }): Promise<Uint8Array> { return readFileSync(this.processPath(target)) }
  async listDir(): Promise<unknown[]> { return [] }
  async stat(target: { hostPath: string }): Promise<Record<string, unknown>> {
    return { type: 'file', size: readFileSync(this.processPath(target)).length, mtimeMs: 0, mode: 0o644 }
  }
  async lstat(target: { hostPath: string }): Promise<Record<string, unknown>> { return this.stat(target) }
  async watch(): Promise<() => void> { return () => undefined }
  async writeText(target: { hostPath: string }, content: unknown): Promise<Record<string, unknown>> {
    const path = this.processPath(target)
    writeFileSync(path, String(content))
    return { path, displayPath: path, version: 'v1' }
  }
  async editText(target: { hostPath: string }, edit: Record<string, unknown>): Promise<Record<string, unknown>> {
    const path = this.processPath(target)
    writeFileSync(path, String(edit.newString))
    return { path, displayPath: path, version: 'v2' }
  }
}

/** The tripwire base service: any call that reaches it is a CONFINEMENT FAILURE. */
class BaseSubprocess extends Service {
  constructor(ctx: Context, config: Record<string, unknown> = {}) {
    super(ctx, 'subprocess')
    this.config = config
  }

  readonly config: Record<string, unknown>

  static calls = 0

  spawn(): never {
    BaseSubprocess.calls += 1
    throw new Error('BL16_TRIPWIRE: the INHERITED subprocess service ran under a managed Member call')
  }

  async spawnTerminal(): Promise<never> {
    BaseSubprocess.calls += 1
    throw new Error('BL16_TRIPWIRE: the INHERITED subprocess service ran under a managed Member call')
  }
}

function lane(allow: readonly string[], mode: 'restricted' | 'all' = 'restricted'): PathRuleSet {
  if (mode === 'all') return Object.freeze({ mode: 'all', allow: Object.freeze([]), ask: Object.freeze([]), deny: Object.freeze([]) })
  return Object.freeze({ mode, allow: Object.freeze([...allow]), ask: Object.freeze([]), deny: Object.freeze([]) })
}

function ceiling(read: PathRuleSet, write: PathRuleSet): MemberPolicy {
  return Object.freeze({
    memberIdentity: IDENTITY.memberInstanceId,
    templateId: IDENTITY.templateId,
    instanceGeneration: IDENTITY.instanceGeneration,
    revision: 'rev-bl16',
    read,
    write,
    network: Object.freeze({ access: 'allow' as const }),
  })
}

/** THE ONE COMPILER: effective = ceiling ∩ restriction (never re-derived). */
function effectiveOf(read: PathRuleSet, write: PathRuleSet, restrictionRead: PathRuleSet): EffectiveIoPolicy {
  const compiled = compileEffectiveIo(ceiling(read, write), {
    bindingIdentity: 'dsh.search/grep',
    read: restrictionRead,
    write: lane([], 'all'),
    network: 'allow',
  }, {
    memberIdentity: IDENTITY.memberInstanceId,
    callId: 'call-bl16-realm',
    policyRevision: 'rev-bl16',
    toolBindingIdentity: 'dsh.search/grep',
    approvedOnce: false,
  })
  if (!compiled.ok) throw new Error(`compileEffectiveIo refused: ${JSON.stringify(compiled)}`)
  return compiled.value
}

// ---------------------------------------------------------------------------
// The world
// ---------------------------------------------------------------------------

const worlds: string[] = []
let world = ''
let inside = ''
let outside = ''
/** A git-worktree-shaped temp tree (`.git` FILE) used by R6/R7. */
let worktree = ''
let worktreeInside = ''
let row: RowModule

beforeAll(async () => {
  world = await realpathSync(await (async () => {
    mkdirSync(join(tmpdir(), 'a5sf-bl16-realm'), { recursive: true })
    return mkdtempSync(join(tmpdir(), 'a5sf-bl16-realm', 'w-'))
  })())
  worlds.push(world)
  inside = join(world, 'inside')
  outside = join(world, 'outside')
  mkdirSync(inside, { recursive: true })
  mkdirSync(outside, { recursive: true })
  writeFileSync(join(inside, 'needle.txt'), 'INSIDE-NEEDLE\n', 'utf8')
  writeFileSync(join(inside, 'quiet.txt'), 'nothing to see here\n', 'utf8')

  // The live row-1 shape: a worktree whose `.git` FILE is an ancestor of the
  // search root. R6's lane admits only the search root, so the confined rg
  // cannot read `.git`; R7's lane includes the worktree root.
  const gitdir = join(world, 'main-gitdir', '.git', 'worktrees', 'wt1')
  mkdirSync(gitdir, { recursive: true })
  worktree = join(world, 'repo-wt')
  worktreeInside = join(worktree, 'lane', 'inside')
  mkdirSync(worktreeInside, { recursive: true })
  writeFileSync(join(worktree, '.git'), `gitdir: ${gitdir}\n`, 'utf8')
  writeFileSync(join(worktree, '.gitignore'), 'ignored.md\n', 'utf8')
  writeFileSync(join(worktreeInside, 'needle.txt'), 'WT-NEEDLE\n', 'utf8')
  writeFileSync(join(worktreeInside, 'ignored.md'), 'WT-NEEDLE ignored-but-present\n', 'utf8')

  writeFileSync(join(outside, 'secret.txt'), 'OUTSIDE-SECRET-MUST-NOT-LEAK\n', 'utf8')
  row = await import(pathToFileURL(join(REPO, 'packages', 'runtime', 'src', 'plugin', 'live', 'a5sf-realm-row.mjs')).href) as unknown as RowModule
})

afterAll(async () => {
  for (const dir of worlds) rmSync(dir, { recursive: true, force: true })
})

interface WorldHandles {
  readonly root: Context
  readonly agentKey: unknown
  readonly agentCtx: Context
  readonly realm: { dispose(): Promise<void> }
  readonly sinkPath: string
  readonly spawns: { count: number }
  readonly requests: SpawnRequest[]
}

/** A counting shim over the REAL OS provider (the negative control's counter),
 *  recording the exact argv it was asked to run. */
function countingProvider(inner: ConfinedProcessProvider): { provider: ConfinedProcessProvider; spawns: { count: number }; requests: SpawnRequest[] } {
  const spawns = { count: 0 }
  const requests: SpawnRequest[] = []
  const provider: ConfinedProcessProvider = {
    async spawnStreaming(request, streaming) {
      spawns.count += 1
      requests.push(request)
      return inner.spawnStreaming(request, streaming)
    },
  }
  return { provider, spawns, requests }
}

async function worldWith(
  effective: EffectiveIoPolicy,
  realmId: string,
  mutateArgv?: (argv: string[]) => string[],
): Promise<WorldHandles> {
  const root = new Context()
  await root.plugin(HOST_SYSTEM_PROMPT as Parameters<typeof root.plugin>[0], {})
  await root.plugin(ToolRuntime)
  // ROUND 121 / B3 host parity (rc.5): the pinned `dsh-tool-fs-search` statically
  // injects `workingDirectory` on rc.5 (it did not on rc.2). Cordis DEFERS a
  // plugin whose static inject is unmet, so without this the preset plane AND the
  // managed attach would register nothing — the round-118 `forwarded []`. The
  // LABELLED DOUBLE answers only "which directory is this session in?" and is
  // mounted ONLY on rc.5, where the inject exists (the same double, from the same
  // helper, that four other rc.5-adapted suites mount). rc.2 has no such service
  // and must not grow one.
  if (HOST_MODE !== 'legacy') provideWorkingDirectoryDouble(root, inside)
  await root.plugin(BaseFs, {})
  await root.plugin(BaseSubprocess, {})
  const sinkPath = join(world, `consult-${realmId}.jsonl`)
  // The preset plane: the REAL pinned search module, on the standing scope.
  const standingKey = {}
  const standing = createScope(root, standingKey)
  await standing.ctx.plugin(searchModule as never, { sampleOverCapGlobResults: false } as never)
  const agentKey = { session: { header: {} } }
  const agent = createScope(root, agentKey)
  bindScopeParent(agentKey, standingKey)

  const osProvider = createConfinedProcessProvider({
    realmId,
    trustRoot: `sha256:${LAUNCHER_SHA.slice(0, 16)}#${LAUNCHER}`,
    scratchRoot: join(world, `scratch-${realmId}`),
    assembly: { launcherPath: LAUNCHER, launcherSha256: LAUNCHER_SHA, minAbiVersion: 3 },
  }) as unknown as ConfinedProcessProvider
  const counted = countingProvider(osProvider)
  // MUTATION INSTRUMENTATION ONLY (R6/R6m/R7m): edit the argv at the provider
  // boundary. It decides nothing about the lane; the shipped face already made
  // its choice before this wrapper exists.
  const provider: ConfinedProcessProvider = mutateArgv === undefined
    ? counted.provider
    : {
        async spawnStreaming(request, streaming) {
          return counted.provider.spawnStreaming({ ...request, argv: mutateArgv([...request.argv]) }, streaming)
        },
      }

  const realm = await row.mountMemberA5sfRealm({
    root: agent.ctx,
    a5sfConfig: row.a5sfRealmConfigOf({ a5sfEvidencePath: sinkPath }),
    provider: () => ({
      compiledFor: () => ({
        members: [{ identity: IDENTITY, policy: { ok: true, value: ceiling(lane([inside]), lane([inside])) } }],
        providerClass: BaseFs,
        subprocess: {
          effective,
          provider,
          realmId,
          memberScope: IDENTITY.memberInstanceId,
          bindingId: 'dsh.search/grep',
        },
      }),
    }),
    member: {
      sessionId: 'session-bl16-realm',
      instanceId: IDENTITY.memberInstanceId,
      teamRootSessionId: 'team-root-bl16',
      templateId: IDENTITY.templateId,
    },
  })
  return { root, agentKey, agentCtx: agent.ctx, realm, sinkPath, spawns: counted.spawns, requests: counted.requests }
}

async function attach(w: WorldHandles): Promise<unknown[]> {
  return row.attachA5sfNativeToolModules(w.realm, w.agentCtx, row.a5sfRealmConfigOf({
    a5sfEvidencePath: w.sinkPath,
    a5sfNativeToolModules: [{
      url: '@deepseek-ai/dsh-tool-fs-search',
      expectedTools: ['grep', 'glob'],
      config: { sampleOverCapGlobResults: false },
    }],
  }), w.agentKey)
}

async function call(w: WorldHandles, name: string, args: Record<string, unknown>): Promise<SearchToolResult> {
  // THE SERVICE'S SHAPE, not a host flag: the helper probes the LIVE tools
  // object (`setExecutor` ⇒ the rc.5 per-scope EXECUTOR batch; `modeFor`/
  // `defaultMode` ⇒ the rc.2 single call; neither ⇒ typed refusal), so this arm
  // never calls the other generation's shape and round 123's removal of the
  // version-keyed input changed no assertion.
  const settled = await executeToolDispatch(
    w.root.get('tools') as unknown as object,
    {
      signal: new AbortController().signal,
      callId: `bl16-${name}-${Math.random().toString(16).slice(2)}`,
      agent: w.agentKey,
      name,
      arguments: args,
    },
  )
  const text = Array.isArray(settled.content) ? settled.content.map((part) => (part?.type === 'text' ? part.text ?? '' : '')).join('') : ''
  return { isError: settled.isError === true, text }
}

interface FactLike {
  realm?: string
  memberIdentity?: string
  toolBindingIdentity?: string | null
  method?: string
  decision?: string
  decidedBy?: string
  locator?: string
  annotations?: readonly string[]
}

/** Read the sink through the PRODUCT reader (schema-checked), not a JSON.parse. */
async function factsOf(path: string): Promise<FactLike[]> {
  if (!existsSync(path)) return []
  return (await readGuardConsultFile(path)) as unknown as FactLike[]
}

/** The rejection of a promise, or a failure if it resolved (the refusal arms). */
async function caught(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected the call to be refused, but it settled')
}

/** Is this host's Landlock `content-read` leg enforced? R6m/R7m need it. */
async function kernelEnforced(realmId: string): Promise<boolean> {
  const provider = createConfinedProcessProvider({
    realmId: `probe-${realmId}`,
    trustRoot: `sha256:${LAUNCHER_SHA.slice(0, 16)}#${LAUNCHER}`,
    scratchRoot: join(world, `scratch-probe-${realmId}`),
    assembly: { launcherPath: LAUNCHER, launcherSha256: LAUNCHER_SHA, minAbiVersion: 3 },
  }) as unknown as { probe(): Promise<{ ok: boolean; value?: { dimension: string; level: string }[] }> }
  const probe = await provider.probe()
  return probe.ok === true
    && probe.value?.some((entry) => entry.dimension === 'content-read' && entry.level === 'enforced') === true
}

// ---------------------------------------------------------------------------

describe('BL-16 realm wiring — the routed grep/glob resolve the CONFINED subprocess', () => {
  it('R0/R1: the preset definition reaches the INHERITED service; the shadow reaches the confined one', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-r01')
    try {
      // CONTROL — before the attach, the preset body resolves the inherited
      // service, whose tripwire throws. The tool reports the failure and ZERO
      // facts exist (the unconfined path consults no guard).
      const beforeCalls = BaseSubprocess.calls
      const before = await call(w, 'grep', { pattern: 'INSIDE-NEEDLE', path: inside })
      // The preset definition reached the INHERITED service: its tripwire threw
      // and the tool reported a launch failure. ZERO guard facts exist.
      expect(before.isError).toBe(true)
      expect(before.text).toContain('could not start its search command')
      expect(BaseSubprocess.calls).toBe(beforeCalls + 1)
      expect(await factsOf(w.sinkPath)).toHaveLength(0)

      await attach(w)
      const afterCalls = BaseSubprocess.calls
      const after = await call(w, 'grep', { pattern: 'INSIDE-NEEDLE', path: inside })
      expect(after.isError).toBe(false)
      expect(after.text).toContain('INSIDE-NEEDLE')
      // The shadow decided: the inherited service was NEVER reached again.
      expect(BaseSubprocess.calls).toBe(afterCalls)
      const facts = await factsOf(w.sinkPath)
      expect(facts).toHaveLength(1)
      expect(facts[0]).toMatchObject({
        realm: 'member',
        toolBindingIdentity: null,
        method: 'spawn',
        locator: inside,
        decision: 'allow',
        decidedBy: 'ALLOW',
        memberIdentity: IDENTITY.memberInstanceId,
      })
      expect(w.spawns.count).toBeGreaterThan(0)
    } finally {
      await w.realm.dispose()
    }
  }, 30_000)

  it('R2: an out-of-lane grep is refused BEFORE the provider is called, with one typed fact and no secret', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-r2')
    try {
      await attach(w)
      const before = w.spawns.count
      const outcome = await call(w, 'grep', { pattern: 'OUTSIDE-SECRET', path: outside })
      // THE NEGATIVE CONTROL, measured: no process was ever asked for, so no
      // byte of the outside tree could have been read and filtered later.
      expect(w.spawns.count).toBe(before)
      expect(outcome.isError).toBe(true)
      expect(outcome.text).not.toContain('OUTSIDE-SECRET-MUST-NOT-LEAK')
      const facts = await factsOf(w.sinkPath)
      expect(facts).toHaveLength(1)
      expect(facts[0]).toMatchObject({
        realm: 'member',
        method: 'spawn',
        locator: outside,
        decision: 'deny',
        decidedBy: 'IO_READ_DENIED',
      })
    } finally {
      await w.realm.dispose()
    }
  }, 30_000)

  it('R3: an in-lane search with no match is NOT an error — exit code 1 survives the handle adaptation', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-r3')
    try {
      await attach(w)
      const outcome = await call(w, 'grep', { pattern: 'NO-SUCH-NEEDLE-ANYWHERE', path: inside })
      expect(outcome.isError).toBe(false)
      expect(outcome.text.toLowerCase()).toContain('no matches')
    } finally {
      await w.realm.dispose()
    }
  }, 30_000)

  it('R4: an invalid pattern is a failure (rg exit 2) carrying the REAL rg stderr', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-r4')
    try {
      await attach(w)
      const outcome = await call(w, 'grep', { pattern: '([unclosed', path: inside })
      expect(outcome.isError).toBe(true)
      expect(outcome.text.toLowerCase()).not.toContain('no matches')
      // The face did not swallow rg's own diagnostic while making the
      // invocation lane-safe: the module prefixes the real stderr.
      expect(outcome.text).toContain('regex parse error')
    } finally {
      await w.realm.dispose()
    }
  }, 30_000)

  it('G1/G2: glob rides the SAME confined face — in-lane lists, out-of-lane is refused with a fact', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-g12')
    try {
      await attach(w)
      const insideGlob = await call(w, 'glob', { pattern: '*.txt', path: inside })
      expect(insideGlob.isError).toBe(false)
      expect(insideGlob.text).toContain('needle.txt')

      const before = w.spawns.count
      const outsideGlob = await call(w, 'glob', { pattern: '*.txt', path: outside })
      expect(w.spawns.count).toBe(before)
      expect(outsideGlob.isError).toBe(true)
      expect(outsideGlob.text).not.toContain('secret.txt')
      const facts = await factsOf(w.sinkPath)
      const denial = facts.filter((fact) => fact.decision === 'deny')
      expect(denial).toHaveLength(1)
      expect(denial[0]).toMatchObject({ method: 'spawn', locator: outside, decidedBy: 'IO_READ_DENIED' })
    } finally {
      await w.realm.dispose()
    }
  }, 30_000)

  it('R5: a shell body is refused at ADMISSION (0 spawns, one fact), and the KERNEL allowance is measured directly', async () => {
    // (a) The general-face hole: `sh -c 'cat /etc/passwd'` used to reach the
    // kernel with NO fact. Round 2 closes it at admission: shell/interpreter
    // argv is not statically attributable, so no process exists.
    const effective = effectiveOf(lane([inside]), lane([inside]), lane([inside]))
    const osProvider = createConfinedProcessProvider({
      realmId: 'realm-bl16-r5',
      trustRoot: `sha256:${LAUNCHER_SHA.slice(0, 16)}#${LAUNCHER}`,
      scratchRoot: join(world, 'scratch-r5'),
      assembly: { launcherPath: LAUNCHER, launcherSha256: LAUNCHER_SHA, minAbiVersion: 3 },
    }) as unknown as ConfinedProcessProvider
    // BL-18 widened `ConfinedProcessProvider` with the OPTIONAL probe member, so
    // the provider's own (narrower) probe signature is read through ONE local
    // structural view instead of an intersection that the widened type rejects.
    const probeOf = osProvider as unknown as {
      probe(): Promise<{ ok: boolean; value?: readonly { dimension: string; level: string }[] }>
    }
    const { provider, spawns } = countingProvider(osProvider)
    const probe = await probeOf.probe()
    const dimension = probe.value?.find((row) => row.dimension === 'content-read')
    const enforced = probe.ok === true && dimension?.level === 'enforced'
    if (!enforced) {
      // NEVER green without the kernel: say so in the skip reason.
      expect.soft(enforced, `Landlock content-read is not enforced on this host: ${JSON.stringify(probe)}`).toBe(true)
      return
    }
    const { createConfinedSubprocessClass } = await import('../team-services/src/subprocess.js')
    const facts: { method: string; locator: string; decision: string; decidedBy: string }[] = []
    const Confined = createConfinedSubprocessClass(BaseSubprocess as never, {
      effective,
      provider,
      realmId: 'realm-bl16-r5',
      bindingId: 'dsh.search/grep',
      memberScope: IDENTITY.memberInstanceId,
      onGuardConsult: (fact) => {
        facts.push({ method: fact.method, locator: fact.locator, decision: fact.decision, decidedBy: fact.decidedBy })
      },
    })
    const root = new Context()
    const service = new (Confined as unknown as new (ctx: Context) => {
      spawn(spec: unknown): { done: Promise<{ exitCode: number | null; signal: string | null }>; collected: { stdout?: { readFrom(n: number): { text: string } } } }
    })(root)
    const handle = service.spawn({
      argv: ['/bin/sh', '-c', `cat /etc/passwd; cat ${outside}/secret.txt; cat ${inside}/needle.txt`],
      cwd: inside,
      stdio: { stdin: 'ignore', stdout: { maxBytes: 1 << 20 }, stderr: { maxBytes: 1 << 16 } },
      graceMs: 5000,
    })
    await expect(handle.done).rejects.toThrow(/statically attributed|shell/i)
    expect(spawns.count).toBe(0)
    expect(facts).toHaveLength(1)
    expect(facts[0]).toMatchObject({ method: 'spawn', locator: '/bin/sh', decision: 'deny', decidedBy: 'IO_READ_DENIED' })
    expect(handle.collected.stdout?.readFrom(0).text ?? '').toBe('')

    // (b) Layer 2 alone (same request builder): the kernel DOES serve /etc
    // (the launcher's runtime_base) and DOES refuse the out-of-lane sibling.
    const profile = compileExecutionProfile(effective)
    expect(profile.ok).toBe(true)
    if (!profile.ok) return
    const spawned = await osProvider.spawnStreaming({
      grantFingerprint: 'bl16-realm-kernel',
      realmId: 'realm-bl16-r5',
      bindingId: 'dsh.search/grep',
      memberScope: IDENTITY.memberInstanceId,
      argv: ['/bin/sh', '-c', `head -c 24 /etc/passwd; echo SEP; cat ${outside}/secret.txt 2>&1; echo RC=$?; cat ${inside}/needle.txt`],
      cwd: inside,
      env: [],
      allowPaths: confinedSpawnAllowPaths(profile.value.allowPaths, '/bin/sh'),
      exitPassthrough: true,
    }, { graceMs: 5000 })
    expect(spawned.ok).toBe(true)
    if (!spawned.ok) return
    const text = await drainRealm(spawned.value)
    expect(text).toContain('root:x:0:0')
    expect(text).toContain('INSIDE-NEEDLE')
    expect(text).not.toContain('OUTSIDE-SECRET-MUST-NOT-LEAK')
    expect(text).toMatch(/Permission denied|EACCES/)
    // the secret is still on the host: the refusal is the launcher's, not a
    // deletion, and the harness never held the bytes.
    expect(readFileSync(join(outside, 'secret.txt'), 'utf8')).toContain('OUTSIDE-SECRET-MUST-NOT-LEAK')
  }, 60_000)

  it('R6: live row 1 through the REAL grep tool — an in-lane worktree search returns the match (one allow fact, disclosure recorded)', async (ctx) => {
    if (!await kernelEnforced('r6')) {
      ctx.skip('Landlock content-read is not enforced on this host')
      return
    }
    const effective = effectiveOf(lane([worktreeInside]), lane([worktreeInside]), lane([worktreeInside]))
    const w = await worldWith(effective, 'realm-bl16-r6')
    try {
      await attach(w)
      const before = w.spawns.count
      const outcome = await call(w, 'grep', { pattern: 'WT-NEEDLE', path: worktreeInside })
      expect(outcome.isError, `the routed grep must not fail on a worktree search; tool text: ${outcome.text}`).toBe(false)
      expect(outcome.text).toContain('WT-NEEDLE')
      expect(w.spawns.count).toBe(before + 1)
      const request = w.requests.at(-1)
      expect(request?.argv).toContain('--no-ignore-parent')
      expect(request?.argv).toContain('--no-ignore-vcs')
      const facts = await factsOf(w.sinkPath)
      expect(facts).toHaveLength(1)
      expect(facts[0]).toMatchObject({
        realm: 'member',
        method: 'spawn',
        locator: worktreeInside,
        decision: 'allow',
        decidedBy: 'ALLOW',
      })
      // The tool result is not the only place the operator can learn what
      // happened: the SAME allow fact says the discovery was disabled.
      expect(facts[0]?.annotations).toEqual(SEARCH_IGNORE_DISCOVERY_NOTES)
    } finally {
      await w.realm.dispose()
    }
  }, 60_000)

  it('R6m: removing the ignore flags exposes the worktree permission error on every host', async (ctx) => {
    if (!await kernelEnforced('r6m')) {
      ctx.skip('Landlock content-read is not enforced on this host')
      return
    }
    const effective = effectiveOf(lane([worktreeInside]), lane([worktreeInside]), lane([worktreeInside]))
    const w = await worldWith(effective, 'realm-bl16-r6m', (argv) => argv.filter(
      (token) => token !== '--no-ignore-parent' && token !== '--no-ignore-vcs',
    ))
    try {
      await attach(w)
      const outcome = await call(w, 'grep', { pattern: 'WT-NEEDLE', path: worktreeInside })
      expect(outcome.text).toContain(`${worktree}/.git: Permission denied (os error 13)`)
      if (HOST_MODE === 'rc31') {
        // 0.3 preserves successful matches and surfaces rg's partial failure inline.
        expect(outcome.isError).toBe(false)
        expect(outcome.text).toContain('WT-NEEDLE')
        expect(outcome.text).toContain('Incomplete result: ripgrep reported an error')
      } else {
        expect(outcome.isError).toBe(true)
        expect(outcome.text).toContain('exit 2')
      }
    } finally {
      await w.realm.dispose()
    }
  }, 60_000)

  it('R7: a lane that includes the worktree root keeps ordinary .gitignore semantics (no silent global change)', async (ctx) => {
    if (!await kernelEnforced('r7')) {
      ctx.skip('Landlock content-read is not enforced on this host')
      return
    }
    const effective = effectiveOf(lane([worktree]), lane([worktree]), lane([worktree]))
    const w = await worldWith(effective, 'realm-bl16-r7')
    try {
      await attach(w)
      const outcome = await call(w, 'grep', { pattern: 'WT-NEEDLE', path: worktreeInside })
      expect(outcome.isError).toBe(false)
      expect(outcome.text).toContain('WT-NEEDLE')
      expect(outcome.text).not.toContain('ignored-but-present')
      const request = w.requests.at(-1)
      expect(request?.argv).not.toContain('--no-ignore-vcs')
      expect(request?.argv).not.toContain('--no-ignore-parent')
      const facts = await factsOf(w.sinkPath)
      expect(facts).toHaveLength(1)
      expect(facts[0]?.annotations).toBeUndefined()
    } finally {
      await w.realm.dispose()
    }
  }, 60_000)

  it('R7m: MUTATION — forcing the flags onto that lane loses .gitignore semantics (why the change is conditional)', async (ctx) => {
    if (!await kernelEnforced('r7m')) {
      ctx.skip('Landlock content-read is not enforced on this host')
      return
    }
    const effective = effectiveOf(lane([worktree]), lane([worktree]), lane([worktree]))
    const w = await worldWith(effective, 'realm-bl16-r7m', (argv) => {
      const at = argv.indexOf('--')
      return [...argv.slice(0, at), ...SEARCH_IGNORE_DISCOVERY_FLAGS, ...argv.slice(at)]
    })
    try {
      await attach(w)
      const outcome = await call(w, 'grep', { pattern: 'WT-NEEDLE', path: worktreeInside })
      expect(outcome.isError).toBe(false)
      expect(outcome.text).toContain('ignored-but-present')
    } finally {
      await w.realm.dispose()
    }
  }, 60_000)

  // R8 — THE LIVE ROW 2 (2026-12-05, trial R141), re-pointed by the owner
  // ruling of 2026-12-08 (「按语义修正：我们的 seam 在调用方省略 path 时补默认工作区」).
  // The `grep` tool omits the path operand entirely when the model names no
  // path (`buildGrepCommand` has no trailing `--`), and ripgrep then decides
  // between "search stdin" and "search the workdir" by looking at fd 0: a
  // readable, non-tty, non-regular stdin means SEARCH STDIN. R141 found the
  // realm handing every payload the launcher's own pipe, so `stdin: 'ignore'`
  // (the pinned tool's declaration, read back at `assertStdio`) became an EMPTY
  // PIPE instead of `/dev/null` and the confined `grep` reported "No matches
  // found" for a workdir that does contain the needle.
  //
  // The RULE is now owned by the seam, not by the child's fd 0:
  // {@link defaultedSearchRootArgv} appends `-- <resolved cwd>` for an admitted
  // `rg` invocation that named no root, so the search reads the very workspace
  // admission already vetted and never depends on what fd 0 happens to be.
  // This arm therefore asserts the DOCUMENTED DEFAULT is present in the argv
  // (and it is the session workspace), which the old arm forbade. The stdin
  // mapping itself is pinned separately by `(ii-STDIN)` in
  // a5sf-confined-subprocess.test.ts.
  it('R8: DEFAULT-PATH grep — the seam supplies the session workspace as the root operand, so the call finds the match', async (ctx) => {
    if (!await kernelEnforced('r8')) {
      ctx.skip('Landlock content-read is not enforced on this host')
      return
    }
    const effective = effectiveOf(lane([inside]), lane([inside]), lane([inside]))
    const w = await worldWith(effective, 'realm-bl16-r8')
    try {
      await attach(w)
      // The pinned tool derives its workdir from the agent session header
      // (`exec.agent?.session.header.cwd`), and this arm is the one that names
      // no operand — so the header is the search root, exactly as a Member
      // session rooted at the workspace has it.
      ;(w.agentKey as { session: { header: { cwd?: string } } }).session.header.cwd = inside
      const outcome = await call(w, 'grep', { pattern: 'INSIDE-NEEDLE' })
      expect(outcome.isError, `the default-path grep must not fail; tool text: ${outcome.text}`).toBe(false)
      const request = w.requests.at(-1)
      const argv = request?.argv ?? []
      expect(request?.argv).toBeDefined()
      const separator = argv.indexOf('--')
      // Exactly one `--`, as the SECOND-TO-LAST token: the appended operand is
      // a single root and it cannot be read as a flag or widen the admitted
      // flag shape.
      expect(separator).toBe(argv.length - 2)
      expect(argv[separator + 1]).toBe(inside)
      expect(argv.slice(0, separator).filter((token) => token === '--')).toHaveLength(0)
      expect(outcome.text).toContain('needle.txt')
      expect(outcome.text).toContain('INSIDE-NEEDLE')
    } finally {
      await w.realm.dispose()
    }
  }, 60_000)
})

// ---------------------------------------------------------------------------
// ROUND 121 — THE FOUR CONTROLS on the host-shape seam (the round-118 defect).
//
// The suites above prove the ROUTED FACE decides. These arms prove the thing
// that was missing: the governed Member scope can DISPATCH at all on rc.5, the
// executor it dispatches through is the host's own (identified, not asserted by
// faith), and mounting it did NOT create a second path around admission.
//
//   C1a POSITIVE  a governed member-scope call reaches the MOUNTED executor
//                 (identity + plugin name + one admission fact saying allow)
//   C1b NEGATIVE  the SAME completed arms work on rc.2 with the registry
//                 dispatch shape (the executor record is the rc.2 marker)
//   C2  NEGATIVE  executor deliberately NOT mounted => the call is REFUSED
//                 with the product's NAMED code (rc.5); on rc.2 the arm shows
//                 the registry still dispatches (no capability was invented)
//   C3  NEGATIVE  a DENIED lane is still denied with the executor mounted
//                 (the mount is not an admission bypass)
// ---------------------------------------------------------------------------
interface CentreFactLike {
  callId?: string
  toolName?: string
  axis?: string
  locator?: string
  decision?: string
}

/** Install the REAL centre on the Member's agent context, recording its facts. */
function installCentreOn(w: WorldHandles): { facts: CentreFactLike[]; centre: { dispose(): void } } {
  const facts: CentreFactLike[] = []
  const centre = installMemberCentre({
    ctx: w.agentCtx,
    binding: bindingFromCompiledMember({
      member: {
        identity: IDENTITY,
        policy: { ok: true, value: ceiling(lane([inside]), lane([inside])) },
      },
      agentId: IDENTITY.memberInstanceId,
      sessionId: 'session-bl16-centre',
      workspaceRoot: inside,
      owner: 'team-root-bl16',
    }),
    recordAdmission: (fact) => { facts.push(fact as CentreFactLike) },
    recordExecution: () => undefined,
  })
  return { facts, centre }
}

/** Dispatch through the PRODUCT seam: it names the executor or refuses typed. */
async function governedCall(w: WorldHandles, callId: string, path: string): Promise<SearchToolResult> {
  const settled = await dispatchGovernedToolCall(w.root.get('tools') as object, {
    callId,
    name: 'grep',
    arguments: { pattern: 'INSIDE-NEEDLE', path },
    agent: w.agentKey,
    signal: new AbortController().signal,
  })
  const text = Array.isArray(settled.content) ? settled.content.map((part) => (part?.type === 'text' ? part.text ?? '' : '')).join('') : ''
  return { isError: settled.isError === true, text }
}

describe('BL-16 round-121 controls — dispatch reaches the host executor, admission still decides', () => {
  it('C1a: a governed member call reaches the MOUNTED host executor, and the centre records the allow', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-c1a')
    const { facts, centre } = installCentreOn(w)
    try {
      await attach(w)
      // WHAT THE ROW DID. The record is the row's own answer, not a guess:
      // on rc.5 it mounted the host plugin package's executor; on rc.2 the
      // registry dispatches and the row mounted nothing.
      const record = row.hostToolExecutorOfRealm(w.realm)
      expect(record).toBeDefined()
      if (HOST_MODE !== 'legacy') {
        // The SHAPE is the selected host's public dispatch contract: rc.5 mounts an EXECUTOR,
        // alpha.3 mounts a root REGISTRY (one row, one capability probe, no version branch).
        expect(record).toMatchObject(usesRootRegistry(HOST_MODE)
          ? { shape: 'registry-root-mount', mounted: true, name: 'native-tool-registry' }
          : { shape: 'executor-mount', mounted: true, name: 'native-tool-executor' })
        // ...and the HOST resolves that very selection for the Member's scope.
        const tools = w.root.get('tools') as unknown as {
          selectExecutor?(scope: unknown): { constructor?: { name?: string } }
          getAll?(scope: unknown): readonly { name?: string }[]
        }
        if (usesRootRegistry(HOST_MODE)) {
          expect(tools.getAll?.(w.agentKey).map((entry) => entry.name)).toContain('grep')
        } else {
          expect(tools.selectExecutor?.(w.agentKey)?.constructor?.name).toBe('NativeToolExecutor')
        }
      } else {
        expect(record).toMatchObject({ shape: 'registry-dispatch', mounted: false })
      }
      const before = w.spawns.count
      const outcome = await governedCall(w, 'bl16-c1a-grep', inside)
      expect(outcome.isError).toBe(false)
      expect(outcome.text).toContain('INSIDE-NEEDLE')
      expect(w.spawns.count).toBe(before + 1)
      // ADMISSION STILL HAPPENED, on the path the executor ran: the centre's
      // own fact exists for THIS call and says allow. A mount that bypassed
      // admission would leave this empty while the tool still ran.
      expect(facts).toHaveLength(1)
      expect(facts[0]).toMatchObject({ callId: 'bl16-c1a-grep', toolName: 'grep', decision: 'allow', locator: inside })
    } finally {
      centre.dispose()
      await w.realm.dispose()
    }
  }, 30_000)

  it('C2: with NO executor mounted the call is REFUSED by name (rc.5); rc.2 keeps dispatching', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-c2')
    const { facts, centre } = installCentreOn(w)
    try {
      await attach(w)
      const record = row.hostToolExecutorOfRealm(w.realm)
      if (HOST_MODE !== 'legacy') {
        // DELIBERATELY UNMOUNT: the row mounted the host plugin, so its own
        // disposer removes it. This is the "composition forgot the mount"
        // state, made reachable on purpose.
        expect(typeof record?.dispose).toBe('function')
        await record?.dispose?.()
        const before = w.spawns.count
        const refused = await caught(governedCall(w, 'bl16-c2-grep', inside))
        // THE NAMED REFUSAL, not a generic failure and not a silent no-op.
        expect(refused).toMatchObject({ code: 'A5SF_TOOL_EXECUTOR_UNAVAILABLE' })
        expect(String((refused as { message?: string }).message)).toContain('A5SF_TOOL_EXECUTOR_UNAVAILABLE')
        // Nothing ran and nothing was admitted: a refusal BEFORE dispatch.
        expect(w.spawns.count).toBe(before)
        expect(facts).toHaveLength(0)
      } else {
        // rc.2 ARM, UNCHANGED: there is no executor service to forget, the
        // registry dispatches, and the record carries no disposer. The call
        // succeeds exactly as before this round.
        expect(record).toMatchObject({ shape: 'registry-dispatch', mounted: false })
        expect(record?.dispose).toBeUndefined()
        const before = w.spawns.count
        const outcome = await governedCall(w, 'bl16-c2-grep', inside)
        expect(outcome.isError).toBe(false)
        expect(w.spawns.count).toBe(before + 1)
        expect(facts).toHaveLength(1)
        expect(facts[0]).toMatchObject({ decision: 'allow' })
      }
    } finally {
      centre.dispose()
      await w.realm.dispose()
    }
  }, 30_000)

  it('C3: a DENIED lane is still denied with the executor mounted (no admission bypass)', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-c3')
    const { facts, centre } = installCentreOn(w)
    try {
      await attach(w)
      // The executor IS mounted (the C1a positive state), and the call targets
      // a path the binding's read lane does not admit.
      expect(row.hostToolExecutorOfRealm(w.realm)?.mounted).toBe(HOST_MODE !== 'legacy')
      const before = w.spawns.count
      const outcome = await governedCall(w, 'bl16-c3-grep', outside)
      expect(outcome.isError).toBe(true)
      expect(outcome.text).not.toContain('OUTSIDE-SECRET-MUST-NOT-LEAK')
      // The body never ran: the mount added a dispatch mechanism, not a way
      // around the guard the centre installs on the same scope.
      expect(w.spawns.count).toBe(before)
      const centreFact = facts.find((fact) => fact.callId === 'bl16-c3-grep')
      expect(centreFact).toBeDefined()
      expect(centreFact).toMatchObject({ toolName: 'grep', decision: 'deny', locator: outside })
      // ORDERING, measured: the centre's pre-execute runs FIRST, so the call
      // never reached the realm's spawn-time guard at all — the realm sink has
      // NO allow for it (and no spawn happened). Two authorities, neither
      // skipped: the outer one refused, the inner one was never asked.
      const realmFacts = await factsOf(w.sinkPath)
      expect(realmFacts.filter((fact) => fact.locator === outside && fact.decision === 'allow')).toHaveLength(0)
    } finally {
      centre.dispose()
      await w.realm.dispose()
    }
  }, 30_000)

  it('C5 (round 122): a BATCH handed to the one-call seam is REFUSED by name on this host — never coerced', async () => {
    const w = await worldWith(effectiveOf(lane([inside]), lane([inside]), lane([inside])), 'realm-bl16-c5')
    const { facts, centre } = installCentreOn(w)
    try {
      await attach(w)
      // The executor state is whatever this host offers (mounted on rc.5, the
      // registry on rc.2). Either way the SEAM's entry takes ONE call, and the
      // rc.5 batch is a caller error: coercing it into the host's one-call shape
      // would look up a tool named `undefined` on rc.2 and schedule nothing on
      // rc.5. The refusal must therefore be the same typed code on BOTH hosts,
      // BEFORE the host pipeline is entered.
      const before = w.spawns.count
      const refused = await caught(dispatchGovernedToolCall(w.root.get('tools') as object, {
        calls: [{ type: 'tool-call', id: 'bl16-c5-batch', name: 'grep', arguments: '{"pattern":"INSIDE-NEEDLE"}' }],
      } as never))
      expect(refused).toMatchObject({ code: 'A5SF_TOOL_DISPATCH_SHAPE_UNSUPPORTED' })
      // The refusal NAMES the shape it expected, so a future caller learns the
      // contract from the failure instead of guessing.
      expect(String((refused as { message?: string }).message)).toContain('SINGLE-CALL')
      // Nothing was dispatched and nothing was admitted: the gate is upstream
      // of the host pipeline on this host.
      expect(w.spawns.count).toBe(before)
      expect(facts).toHaveLength(0)
      const realmFacts = await factsOf(w.sinkPath)
      // The realm's own sink saw NOTHING for this call (it has no call-id
      // field: the absence is asserted as "no fact at all after the baseline").
      expect(realmFacts).toHaveLength(0)
    } finally {
      centre.dispose()
      await w.realm.dispose()
    }
  }, 30_000)
})

/** Drain every stream of a raw provider handle, then report the exit. */
async function drainRealm(handle: ConfinedStreamProcess): Promise<string> {
  const chunks: Buffer[] = []
  const consume = async (stream: Readable): Promise<void> => {
    for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer))
  }
  await Promise.all([consume(handle.stdout), consume(handle.stderr), handle.exited])
  return Buffer.concat(chunks).toString('utf8')
}

describe('per-tool authority across the native search and file services', () => {
  const workspace = resolve(__dirname, '..')
  const docs = resolve(workspace, 'src')
  const common = resolve(workspace, 'test')
  const read = (...allow: string[]): PathRuleSet => ({ mode: 'restricted', allow, ask: [], deny: [] })
  const identity = { teamId: 'team', memberInstanceId: 'worker', templateId: 'role', instanceGeneration: 1 }
  const ceiling: MemberPolicy = {
    memberIdentity: identity.memberInstanceId, templateId: identity.templateId, instanceGeneration: 1,
    revision: 'rev1', read: read(workspace), write: read(workspace), network: { access: 'allow' },
  }
  const tool = (name: string, root: string): EffectiveIoPolicy => ({
    memberIdentity: ceiling.memberIdentity, toolBindingIdentity: 'native/' + name,
    policyRevision: ceiling.revision, invocationId: 'static', read: read(root), write: read(), network: ceiling.network,
  })
  const perTool = {
    grep: tool('grep', workspace), glob: tool('glob', common), bash: tool('bash', common),
    write: { ...tool('write', workspace), write: { ...read(common), ask: [docs] } },
  }
  const policies = { instanceGeneration: 1, ceiling, perTool }
  type Dispatch = { callId: string; name: string; arguments: Record<string, string> }
  type Listener = (exec: Dispatch, next: () => Promise<unknown>) => Promise<unknown>

  function fixture() {
    const binder = createInvocationBinder()
    const binding = bindingFromCompiledMember({
      agentId: 'worker', sessionId: 'session', owner: 'team', instanceId: 'worker', member: { identity, policy: ceiling },
      bindings: Object.entries(perTool).map(([toolName, effective]) => ({
        toolName, effective, toolBindingIdentity: effective.toolBindingIdentity, authorization: 'allow',
        execution: { implementationOrigin: 'dsh-native', executionBoundary: 'confined-subprocess' },
      })),
      executors: { 'confined-subprocess': 'ready' },
    })
    const state = { binding }
    let guard!: (exec: unknown) => unknown
    const hooks = new Map<string, Listener>()
    const dispose = installAdmissionPoint({
      ctx: {
        get() { return { guard(fn: typeof guard) { guard = fn; return () => {} } } },
        on(event, fn) { hooks.set(event, fn as Listener); return () => hooks.delete(event) },
      },
      approvals: { async request() { return { ok: true, approval: { approvalId: 'one-shot' } } } },
      resolveBinding: () => state.binding, record() {}, grants: { binder, memberOf: () => identity },
    })
    async function admit(exec: Dispatch) {
      expect(await hooks.get('tools/pre-execute')!(exec, async () => ({ kind: 'allow' }))).toEqual({ kind: 'allow' })
      expect(guard(exec)).toBeUndefined()
      expect(guard(exec)).toBeUndefined()
    }
    const execute = hooks.get('tools/execute')!
    let sequence = 0
    async function run(name: string, next: () => Promise<unknown>) {
      const exec = { callId: 'call-' + ++sequence, name, arguments: { path: common } }
      await admit(exec)
      return execute(exec, next)
    }
    const fs = createMemberFsGuard(ceiling, undefined, { binder }, policies)
    return { run, execute, admit, fs, binder, dispose, state }
  }

  it('checks indirect FS reads on the admitted tool and restores the outer scope after nested and concurrent calls', async () => {
    const { run, fs } = fixture()
    const denied = async () => {
      await expect(fs('readText', docs)).rejects.toMatchObject({ code: 'IO_READ_DENIED' })
      await fs('readText', common)
    }
    await Promise.all([
      run('grep', async () => {
        await fs('readText', docs)
        await run('glob', denied)
        await fs('readText', docs)
      }),
      run('glob', denied),
      run('bash', denied),
      run('read', () => fs('readText', docs)),
    ])
  })

  it('refuses missing, substituted, replayed, detached and expired executions', async () => {
    const { fs, admit, execute } = fixture()
    const readDocs = () => fs('readText', docs)
    const invalid = { code: 'IO_POLICY_UNSUPPORTED' }
    await expect(readDocs()).rejects.toMatchObject(invalid)
    const exec = { callId: 'real', name: 'grep', arguments: { path: docs } }
    await admit(exec)
    await expect(execute({ ...exec }, readDocs)).rejects.toMatchObject(invalid)
    let later!: Promise<void>
    await execute(exec, async () => {
      await readDocs()
      later = new Promise<void>(resolve => setTimeout(resolve, 0)).then(readDocs)
    })
    await expect(later).rejects.toMatchObject(invalid)
    await expect(execute(exec, readDocs)).rejects.toMatchObject(invalid)
  })

  it.each(['member', 'policy', 'generation', 'revoke', 'dispose'])('rechecks %s before the next operation', async change => {
    const { fs, run, state, binder, dispose } = fixture()
    await run('grep', async () => {
      await fs('readText', docs)
      if (change === 'member') state.binding = { ...state.binding, instanceId: 'other' }
      if (change === 'policy') state.binding = { ...state.binding, policyGeneration: 'rev2' }
      if (change === 'generation') state.binding = { ...state.binding, instanceGeneration: 2 }
      if (change === 'revoke') binder.revoke('worker')
      if (change === 'dispose') dispose()
      await expect(fs('readText', docs)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
    })
  })

  it('applies the caller’s OS profile to the same rg argv and refuses glob before any provider call', async () => {
    const { run } = fixture()
    const requests: SpawnRequest[] = []
    const ProcessService = createConfinedSubprocessClass(class {}, {
      effective: perTool.bash, toolPolicies: policies, bindingId: 'native/bash', sandboxBackend: 'bwrap',
      provider: { async spawnStreaming(request) { requests.push(request); throw new Error('provider boundary') } },
    })
    const child = new ProcessService({}) as { spawn(spec: unknown): { done: Promise<unknown> } }
    const search = () => child.spawn({
      argv: [resolve(workspace, '..', 'rg'), '--no-config', '--json', '--regexp=marker', '--', docs],
      cwd: workspace, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }, graceMs: 50,
    }).done
    await run('glob', () => expect(search()).rejects.toMatchObject({ code: 'IO_READ_DENIED' }))
    expect(requests).toHaveLength(0)
    await run('grep', () => expect(search()).rejects.toThrow('provider boundary'))
    expect(requests).toHaveLength(1)
    expect(requests[0]).toMatchObject({ bindingId: 'native/grep', sandboxBackend: 'bwrap' })
    expect(requests[0]?.allowPaths?.map(item => item.path)).toContain(workspace)
  })

  it('allows the approved write once and never lends the receipt to a nested ordinary write', async () => {
    const { fs, run, admit, execute } = fixture()
    const file = resolve(docs, 'approved.txt')
    const exec = { callId: 'approved', name: 'write', arguments: { file_path: file, content: 'one' } }
    const write = () => fs('writeText', file, undefined, { content: 'one' })
    await admit(exec)
    await execute(exec, async () => {
      await run('write', () => expect(write()).rejects.toMatchObject({ code: 'IO_ASK_RECEIPT_REFUSED' }))
      await write()
      await expect(write()).rejects.toMatchObject({ code: 'IO_ASK_RECEIPT_REFUSED' })
    })
  })

  it('carries independent tool bindings through the public host execution waterfall', async () => {
    const root = new Context()
    const prompt = HOST_SYSTEM_PROMPT
    await root.plugin(prompt as Parameters<typeof root.plugin>[0], {})
    await root.plugin(ToolRuntime)
    const tools = root.get('tools') as object
    const executor = await mountHostToolExecutor({ scope: root, tools })
    const agent = { session: { header: {} } }
    const { ctx } = createScope(root, agent)
    const { state, fs } = fixture()
    const dispose = installAdmissionPoint({
      ctx: ctx as never, resolveBinding: () => state.binding, record() {},
    })
    try {
      const results = new Map<string, string>()
      const scoped = ctx.get('tools') as { register(definition: ToolDefinition): void }
      for (const name of ['grep', 'glob']) {
        scoped.register({
          name, description: 'Probe the provider within the host dispatch',
          parameters: { type: 'object', properties: { path: { type: 'string' } }, required: ['path'] },
          output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value as string }] },
          async execute() {
            await fs('readText', common)
            const selected = currentToolPolicy(policies)
            results.set(selected.invocationId, selected.toolBindingIdentity)
            await fs('readText', docs)
            return 'ok'
          },
        })
      }
      const [allowed, refused] = await Promise.all(['grep', 'glob'].map(name => dispatchGovernedToolCall(tools, {
        callId: 'host-' + name, name, arguments: { path: common }, agent, signal: new AbortController().signal,
      })))
      expect(results).toEqual(new Map([['host-grep', 'native/grep'], ['host-glob', 'native/glob']]))
      expect(allowed?.isError).toBe(false)
      expect(refused?.isError).toBe(true)
    } finally {
      dispose()
      await executor.dispose?.()
    }
  })

  it('tracks team_shell_ask only as the caller of the isolated task and never as an I/O grant', async () => {
    const { run, fs } = fixture()
    await run('team_shell_ask', async () => {
      expect(currentToolName(policies)).toBe('team_shell_ask')
      expect(currentToolName({ ...policies, instanceGeneration: 2 })).toBeUndefined()
      await expect(fs('readText', common)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
      expect(() => currentToolPolicy(policies)).toThrowError(expect.objectContaining({ code: 'IO_POLICY_UNSUPPORTED' }))
    })
    expect(currentToolName()).toBeUndefined()
  })

  it('never mounts one member’s tool map as the authority for another member’s services', async () => {
    const { run } = fixture()
    const other = { ...ceiling, memberIdentity: 'other' }
    const fs = createMemberFsGuard(other, undefined, undefined, policies)
    const ProcessService = createConfinedSubprocessClass(class {}, {
      effective: { ...perTool.bash, memberIdentity: 'other' }, toolPolicies: policies,
      provider: { async spawnStreaming() { throw new Error('wrong member reached the provider') } },
    })
    const child = new ProcessService({}) as { spawn(spec: unknown): { done: Promise<unknown> } }
    await run('grep', async () => {
      await expect(fs('readText', common)).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
      await expect((async () => child.spawn({
        argv: [resolve(workspace, '..', 'rg'), '--no-config', '--json', '--regexp=marker', '--', common],
        cwd: workspace, stdio: { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' }, graceMs: 50,
      }).done)()).rejects.toMatchObject({ code: 'IO_POLICY_UNSUPPORTED' })
    })
  })
})
