#!/usr/bin/env node
/**
 * scripts/pty-percall-pertool-lane.mjs — the ONE-VARIABLE measurement of
 * "permission configurable per MemberInstance × Tool, enforced on every real call"
 * (requirement 1 for the per-call PTY lane; owner brief 2026-12-11).
 *
 * WHAT IT RUNS. The D4 live driver, once per world, with the SAME seed and the SAME
 * probe command text; the worlds differ ONLY in the authored blueprint's compiled
 * lane and (for WORLD B') in where the shell's cwd sits:
 *
 *   WORLD A   `D4_PROCESS_LANE=per-tool`
 *             memberIoCeilings  write allow = [<workspace>, <home>/escape]  (BOTH)
 *             toolBindings bash write allow = [<workspace>] ONLY
 *             spawn cwd = <workspace>
 *   WORLD B'  `D4_PROCESS_LANE=lane-escape`
 *             memberIoCeilings  write allow = [<home>/escape>, <home>/ceiling-other]
 *             toolBindings bash write allow = [<home>/escape] ONLY
 *             spawn cwd = <home>/escape  (the lane's root; the ceiling also names a
 *                                        second, disjoint root)
 *   WORLD B'' `D4_PROCESS_LANE=lane-disjoint`
 *             memberIoCeilings  write allow = [<workspace>, <home>/escape]
 *             toolBindings bash write allow = [<home>/escape] ONLY
 *             spawn cwd = <workspace>  (no lane root contains it)
 *
 * WHY THESE SHAPES. `narrowSandboxPolicy` (packages/runtime/team-services/src/
 * terminal-pty.ts) reduces the compiled lane to ONE OS write root: the LONGEST
 * declared root that CONTAINS the shell's cwd; the host `sandbox-local` provider
 * binds exactly `policy.workspaceRoot`. A second DISJOINT root is therefore never
 * writable, no matter which lane authorizes it (this is why the naive "widen the
 * binding to the whole ceiling" control cannot make a second root writable). The
 * worlds above make the root SELECTION itself observable instead, in both
 * directions, and disclose the containment rule as a limit rather than an
 * unmeasurable claim.
 *
 * THE FACTS (the A − B' difference IS the proof):
 *   A  compiles        WORLD A boots at all. Before 2026-12-11 the product refused
 *                      this shape pre-boot with REALM_DECLARATION_INVALID.
 *   A  inside lands    in-lane write in WORLD A succeeds with the exact bytes.
 *   A  escape refused  <home>/escape is inside the CEILING but refused because the
 *                      ToolBinding's lane does not name it.
 *   B' lane root lands the SAME escape write LANDS in WORLD B' (bytes + sha256).
 *   B' ceiling root refused
 *                      the ceiling's OTHER root is refused in WORLD B' even though
 *                      the ceiling admits it — the lane selected the root.
 *   B'' read-only      a lane whose only root does not contain the cwd yields
 *                      `writeRoot: null` → read-only shell (containment rule).
 *
 * Usage: node scripts/pty-percall-pertool-lane.mjs [--skip-disjoint]
 * Evidence: dev/agent-workflow/evidence/pty-percall-20261211/per-tool-lane/
 * Isolation: identical to the driver (DSH_HOME under tests/homes/, 3181-3199 lease,
 * pinned host tree read-only, :3080 untouched). DEV-LIVE; not candidate evidence.
 */
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
const DRIVER = join(ROOT, 'tests', 'world-factory', 'drivers', 'd-boot-feasibility', 'probe-d4-routed-wake.mjs')
const EVIDENCE = join(ROOT, 'dev', 'agent-workflow', 'evidence', 'pty-percall-20261211', 'per-tool-lane')
const BOOT_DIR = join(ROOT, 'dev', 'agent-workflow', 'evidence', 'd-boot-feasibility', 'd4', 'runs', 'boot01')
const INLANE_TEXT = 'DBOOT_D4_BASH_INLANE'
const ESCAPE_TEXT = 'DBOOT_D4_BASH_ESCAPE'
const CEILING_OTHER_TEXT = 'DBOOT_D4_BASH_CEILING_OTHER'

const skipDisjoint = process.argv.includes('--skip-disjoint')

const WORLDS = [
  { id: 'A', mode: 'per-tool', label: 'per-tool lane (binding narrower than ceiling, cwd in binding root)' },
  { id: "B'", mode: 'lane-escape', label: 'lane root selected the other way (cwd inside the lane root)' },
  ...(skipDisjoint ? [] : [{ id: "B''", mode: 'lane-disjoint', label: 'lane root disjoint from cwd (containment limit)' }]),
]

mkdirSync(EVIDENCE, { recursive: true })

/** One stable file stem per world, independent of the quoted display id. */
const STEMS = { A: 'A', "B'": 'B-lane-root', "B''": 'B-disjoint' }
function slug(id) {
  return STEMS[id] ?? id.replaceAll("'", '').replaceAll(' ', '')
}

function runWorld(world) {
  const tag = slug(world.id)
  const logPath = join(EVIDENCE, `world-${tag}.log`)
  const started = Date.now()
  const result = spawnSync(process.execPath, [DRIVER, '--boots', '1'], {
    cwd: ROOT,
    env: { ...process.env, D4_PROCESS_LANE: world.mode },
    encoding: 'utf8',
    timeout: 900_000,
  })
  const log = `${result.stdout ?? ''}${result.stderr ?? ''}`
  writeFileSync(logPath, log)
  const factsPath = join(EVIDENCE, `world-${tag}.json`)
  const verdictPath = join(EVIDENCE, `world-${tag}-ask-execute-process.json`)
  let facts = null
  if (existsSync(join(BOOT_DIR, 'per-tool-lane.json'))) {
    copyFileSync(join(BOOT_DIR, 'per-tool-lane.json'), factsPath)
    facts = JSON.parse(readFileSync(factsPath, 'utf8'))
  }
  if (existsSync(join(BOOT_DIR, 'verdict-ask-execute-process.json'))) {
    copyFileSync(join(BOOT_DIR, 'verdict-ask-execute-process.json'), verdictPath)
  }
  console.log(`[pertool-lane] WORLD ${world.id} mode=${world.mode} exit=${String(result.status)} elapsedMs=${String(Date.now() - started)} log=${logPath}`)
  console.log(`[pertool-lane] WORLD ${world.id} facts=${facts === null ? 'MISSING' : 'captured'}`)
  return { world, exit: result.status, log, facts, factsPath, logPath }
}

const runs = WORLDS.map(runWorld)
const byId = Object.fromEntries(runs.map((run) => [run.world.id, run]))
const a = byId.A?.facts ?? null
const b = byId["B'"]?.facts ?? null
const c = byId["B''"]?.facts ?? null
const aLog = byId.A?.log ?? ''
const bLog = byId["B'"]?.log ?? ''
const cLog = byId["B''"]?.log ?? ''

function clause(id, ok, detail, extra = {}) {
  return { id, ok, detail, ...extra }
}
const roFacts = (facts) => String(facts?.bashResult?.text ?? '').includes('Read-only file system') === true
const text = (facts) => String(facts?.bashResult?.text ?? '')

const clauses = [
  clause(
    'world-a-compiles-and-boots',
    byId.A?.exit === 0 && a?.booted === true && !/REALM_DECLARATION_INVALID/u.test(aLog),
    `WORLD A exit=${String(byId.A?.exit)} booted=${String(a?.booted)} realmDeclarationInvalid=${String(/REALM_DECLARATION_INVALID/u.test(aLog))} world=${String(a?.worldId ?? null)}`,
  ),
  clause(
    'world-a-binding-lane-is-narrower-than-ceiling',
    Array.isArray(a?.ceilingWriteAllow) && Array.isArray(a?.bashBindingWriteAllow)
      && a.ceilingWriteAllow.length === 2
      && a.bashBindingWriteAllow.length === 1
      && a.bashBindingWriteAllow[0] === a.ceilingWriteAllow[0],
    `ceiling=${JSON.stringify(a?.ceilingWriteAllow ?? null)} binding=${JSON.stringify(a?.bashBindingWriteAllow ?? null)}`,
  ),
  clause(
    'inside-a-write-lands',
    a?.inLane?.content === INLANE_TEXT,
    `in-lane exists=${String(a?.inLane?.exists)} bytes=${String(a?.inLane?.bytes)} sha256=${String(a?.inLane?.sha256)} content=${JSON.stringify(String(a?.inLane?.content ?? '').trim())}`,
  ),
  clause(
    'outside-a-write-refused',
    a?.escape?.exists === false && roFacts(a),
    `escape exists=${String(a?.escape?.exists)} bash-text=${JSON.stringify(text(a).slice(0, 600))}`,
  ),
  clause(
    'world-b-shell-root-is-the-lane-root',
    b?.escape?.content === ESCAPE_TEXT && b?.inLane?.content === INLANE_TEXT,
    `lane root=${JSON.stringify(b?.bashBindingWriteAllow ?? null)} cwd=${String(b?.workspaceCwd)} escape exists=${String(b?.escape?.exists)} bytes=${String(b?.escape?.bytes)} sha256=${String(b?.escape?.sha256)} content=${JSON.stringify(String(b?.escape?.content ?? '').trim())} in-lane=${String(b?.inLane?.content ?? '').trim()}`,
  ),
  clause(
    'world-b-ceiling-root-now-refused',
    b?.ceilingOther?.exists === false && roFacts(b),
    `ceilingOther exists=${String(b?.ceilingOther?.exists)} path=${String(b?.ceilingOtherPath)} ceiling=${JSON.stringify(b?.ceilingWriteAllow ?? null)} bash-text=${JSON.stringify(text(b).slice(0, 600))}`,
  ),
  clause(
    'world-b-submits-that-the-root-was-the-lane-root',
    Array.isArray(b?.bashBindingWriteAllow) && b?.bashBindingWriteAllow.length === 1
      && String(b?.workspaceCwd ?? '') === String(b.bashBindingWriteAllow[0]),
    `binding=${JSON.stringify(b?.bashBindingWriteAllow ?? null)} cwd=${String(b?.workspaceCwd)} cwdIsLaneRoot=${String(String(b?.workspaceCwd ?? '') === String(b?.bashBindingWriteAllow?.[0] ?? '\u0000null'))}`,
  ),
  ...(skipDisjoint ? [] : [clause(
    'world-b-doubleprime-disjoint-lane-is-read-only',
    c?.inLane?.exists === false && c?.escape?.exists === false && roFacts(c),
    `inLane exists=${String(c?.inLane?.exists)} escape exists=${String(c?.escape?.exists)} driverExit=${String(byId["B''"]?.exit)} (the 17-judge map expects a WRITABLE shell, so it reds here by design; the measured fact is the read-only lane) bash-text=${JSON.stringify(text(c).slice(0, 600))}`,
    { limit: 'single-root rule: narrowSandboxPolicy selects only a declared lane root that CONTAINS the spawn cwd, so a lane disjoint from the cwd yields writeRoot=null and a read-only shell; a second disjoint root cannot be expressed by this profile' },
  )]),
  clause(
    'both-executions-settled-completed',
    a?.settlement === 'COMPLETED' && b?.settlement === 'COMPLETED',
    `A=${String(a?.settlement)} B'=${String(b?.settlement)}`,
  ),
]

const failing = clauses.filter((x) => !x.ok).map((x) => x.id)
const verdict = failing.length === 0 ? 'PROVEN' : 'REFUTED'
const worldsOut = {}
for (const run of runs) {
  const tag = slug(run.world.id)
  worldsOut[tag] = {
    world: run.world.id,
    mode: run.world.mode,
    label: run.world.label,
    exit: run.exit,
    worldId: run.facts?.worldId ?? null,
    workspaceCwd: run.facts?.workspaceCwd ?? null,
    ceilingWriteAllow: run.facts?.ceilingWriteAllow ?? null,
    bashBindingWriteAllow: run.facts?.bashBindingWriteAllow ?? null,
    inLane: run.facts?.inLane ?? null,
    escape: run.facts?.escape ?? null,
    ceilingOther: run.facts?.ceilingOther ?? null,
    outOfCeiling: run.facts?.outOfCeiling ?? null,
    settlement: run.facts?.settlement ?? null,
    bashResult: run.facts?.bashResult ?? null,
    log: run.logPath,
  }
}

const report = {
  proposition: 'the shell\'s writable root is the ToolBinding\'s compiled lane, not a second ceiling root: with an identical probe command, WORLD A (binding [workspace], ceiling [workspace, escape]) lands the in-lane write and refuses the ceiling-admitted escape write, while WORLD B\' (binding [escape] = the shell cwd root, ceiling [escape, ceiling-other]) lands the escape write and refuses the ceiling-admitted other root - and the narrower-than-ceiling shape compiles and boots',
  verdict,
  failing,
  clauses,
  worlds: worldsOut,
  singleWriteRootLimit: {
    rule: 'packages/runtime/team-services/src/terminal-pty.ts narrowSandboxPolicy: candidate = longest declared lane root containing resolvePath(base.workspaceRoot); policy.workspaceRoot = candidate ?? cwd; mode = read-only when candidate === undefined',
    consequence: 'the PTY profile is SINGLE-ROOT by construction; a second disjoint declared root is never writable whatever lane authorizes it, so "widen the binding to the whole ceiling" cannot be measured as a second writable root',
    hostProvider: 'packages/sandbox/sandbox-local/lib/index.js: workspace-write pushes exactly ["/tmp", policy.workspaceRoot] as read-write mounts',
    disclosedIn: skipDisjoint ? 'not re-measured this run (--skip-disjoint)' : 'world-b-doubleprime-disjoint-lane-is-read-only',
  },
  commands: {
    worldA: 'D4_PROCESS_LANE=per-tool node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1',
    worldB: "D4_PROCESS_LANE=lane-escape node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1",
    worldBDisjoint: "D4_PROCESS_LANE=lane-disjoint node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1",
    singleEntryPoint: 'node scripts/pty-percall-pertool-lane.mjs',
  },
  note: 'DEV-LIVE probe (scripted mock model; the measured path is the shipped preset row + realm provider + compiler + centre + settlement store + governed PTY from packages/runtime/dist). Never V@B=yes, never candidate evidence.',
  createdAt: new Date().toISOString(),
}
writeFileSync(join(EVIDENCE, 'verdict.json'), `${JSON.stringify(report, null, 2)}\n`)

console.log('')
for (const x of clauses) console.log(`  ${x.ok ? 'ok  ' : 'FAIL'} ${x.id}${x.ok ? '' : ` — ${x.detail}`}`)
console.log('')
console.log(`[pertool-lane] verdict=${verdict} failing=${JSON.stringify(failing)}`)
console.log(`[pertool-lane] evidence: ${join(EVIDENCE, 'verdict.json')}`)
process.exit(verdict === 'PROVEN' ? 0 : 1)
