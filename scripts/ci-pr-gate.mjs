#!/usr/bin/env node
/**
 * ci-pr-gate.mjs — the A4-PR7 §7.6 merge gate as ONE command, with ONE verdict token.
 *
 * WHY THIS FILE EXISTS. `.github/workflows/` held only `characterization.yml`, and that one
 * triggers on `workflow_dispatch` only: since 2026-09-17 nothing in this repository has run
 * automatically. Every gate leg Alpha.4 built — typecheck, the lint identity diff, artifact
 * freshness, the blueprint fence, the nine-root census, the `graph.yaml` parse — was a command
 * in a plan document that executed if the coordinating agent remembered to execute it. Three
 * measured consequences of that, all in this repository's own history:
 *
 *   1. a test branch carrying 27 TypeScript errors was "ready to merge" because `pnpm build`
 *      and `vitest` do not typecheck;
 *   2. an unparsable `dev/agent-workflow/graph.yaml` reached `master` TWICE, the second time
 *      through a merged PR (#195), because the parse assertion ran in a different shell
 *      statement from the commit and a shell does not carry a failure across a newline;
 *   3. `dev/agent-workflow/hooks/pre-commit` enforces that same parse only on machines where
 *      someone copied it into `.git/hooks/` — on the server it enforces nothing.
 *
 * So this file has two jobs. It makes the gate runnable as one command, and — more important —
 * it makes the gate's ANSWER machine-readable, so "did the gate run?" is never again a question
 * about somebody's discipline. `.github/workflows/pr-gate.yml` calls this same file with
 * `--full`; there is no second list of checks to drift.
 *
 * ── THE VERDICT CHANNEL ────────────────────────────────────────────────────────────────────
 *
 *   DSH-CI-LEG leg=<name> verdict=<pass|fail|skip|refused> seconds=<n> detail=<one line>
 *   DSH-CI-VERDICT <pass|fail> pass=<n> fail=<n> skip=<n> skipped=<comma-list|none> legs=<n>
 *                     refused=<n> refusedlegs=<comma-list|none>
 *
 * `skip` and `refused` say different things and the channel keeps them apart. A `skip` is a
 * choice made before the run (`--skip`, or the census being opt-in by default). A `refused` is
 * the instrument discovering that THIS checkout cannot be graded at all, and it must name the
 * missing prerequisite. The word exists because of a measured harm: on a GitHub-hosted runner
 * (run 37794562230) the census ran 57 legs that resolve the gitignored pristine host checkout,
 * every one failed for want of it, and the gate reported 57 NEW REDS against a tree that was
 * fine. A red that blames the product for the runner is worse than no red: it trains the reader
 * to ignore reds. So the census now refuses before spawning vitest, and a refusal is legal only
 * when the invocation declared it (`--allow-refused <leg>`) — the re-grader re-checks the token
 * against the leg lines, so a refusal cannot be silent in either direction.
 *
 * Two rules, both load-bearing, both pinned by `--self-test` and demonstrated by a transcript:
 *
 *   - **A missing `DSH-CI-VERDICT` line means `fail`, never `not-run`.** A run that died, was
 *     killed, or crashed mid-leg produces no token, and "we don't know" graded as acceptable is
 *     exactly how `check-artifacts-committed.mjs` once printed `OK … match the fresh build` over
 *     a surface no build had produced in days. Check a transcript with
 *     `node scripts/ci-pr-gate.mjs --check-transcript <file>`.
 *   - **A skip is named, never silent.** The default run skips the (expensive) census and prints
 *     `verdict=skip` for it with the reason and the flag that enables it. Under `--full` — which
 *     is what CI runs — any skip is a failure, so CI can never be green because a leg abstained.
 *     This is the `pnpm smoke:composition` lesson from §7.5: it exited 0 while its client leg
 *     printed a named SKIP, and the plan amendment there forbids asserting that exit code.
 *
 * ── WHAT THE LEGS MEASURE, AND WHAT THEY MAY NEVER MEASURE ─────────────────────────────────
 *
 * `pnpm lint` is red at `master` by ruling (128 errors / 32 warnings concentrated in test code,
 * §7.6 and the Baseline Verification Discipline). So the lint leg treats the **identity diff**
 * against `dev/agent-workflow/evidence/a4-lint-baseline/lint-identities-0237d487.txt` as the
 * authority and the exit code as evidence only. The same discipline governs the census: the
 * root suite has 22 disclosed failing identities, so its exit code says nothing and the
 * **identity set** against `dev/agent-workflow/evidence/a4-pr7/population-baseline/nine-root-2b1099d7.md`
 * is the verdict (pointer restated 2026-10-18 at 2b1099d7 — the GLUE-2 same-tree capture, MERGE-TREE
 * caliber: the CI grades the merge-ref; the 319a60d7, 067225df and 2162f6a7 documents stay unedited
 * as history, their tolerance sections byte-identical across every restatement). Neither leg may "fix" a standing condition: this script never writes a
 * baseline, and a lane that wants one re-recorded has to do it in the open (the coordinator
 * duty in the plan's Baseline Verification Discipline), not from inside a gate.
 *
 * The census leg compares identity SETS and never counts, because the baseline file says so in
 * its own words ("Compare IDENTITY SETS, never totals, and always name your roots") and because
 * its totals have moved three times (500/6262 → 502/6277 → 505/6288) while the 22-identity
 * failing set did not. Counts are printed as context, and two count-derived things are treated
 * as verdicts:
 *
 *   - **ESCALATION**: a titled red that disappears while its file starts reporting a collection
 *     error. That is a leg that stopped being measurable, not a leg that got fixed, and it is
 *     `fail` even though the red count went down.
 *   - a **disclosed load family** — and which families exist is read out of the baseline
 *     document's prose by `parseLoadFamilies`, never out of this file. A new red inside one is
 *     dismissed only by the re-sampling the baseline demands (at least three re-samples, rate
 *     published on the leg line), and a red that survives them is `fail`. The first draft of this
 *     script hardcoded `p6t1-parallel.test.ts` instead, which is the author keeping an exemption
 *     list; the same hour it was measured, a `--full` run went red on a DIFFERENT load-sensitive
 *     leg — `a3p3-governance-lane-hygiene.test.ts`, which normally takes 4.1–4.6 s against
 *     vitest's default 5000 ms and took 6.9 s on one capture of four, failing as
 *     `Error: Test timed out in 5000ms` — and the hardcoded version had no way to know it. That
 *     red stayed red, which is the correct outcome: an undisclosed family buys nothing, and its
 *     owner either discloses it in the baseline or fixes the leg. If a future baseline stops
 *     naming a family, that family stops being excused; a gate cannot inherit an excuse its own
 *     reference withdrew.
 *
 * Exit code mirrors the token: 0 pass, 1 fail. Nothing else is exit 0.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { availableParallelism, tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

// TINF M3 — harness-level timing, SHADOW ONLY. `createTimer` writes tinf-timing.tsv when (and only
// when) the run already has a transcript dir; it cannot throw, it cannot change a verdict, an exit
// code, a token or the order of anything. See scripts/tinf-timing.mjs for the schema and for the
// one honest deviation (census roots are DERIVED from the vitest report — the nine roots run
// concurrently in ONE vitest process, so there is no root loop to wrap).
import { createTimer, rowsFromVitestReport } from './tinf-timing.mjs'

// TINF M4 — the census invocation itself, extracted so `scripts/census-plan.mjs` can put the SAME
// command on a plan task instead of copying these strings. `censusVitestArgv()` reproduces the argv
// this leg used to spell inline, character for character (argument order included): the plan and the
// gate cannot disagree about what a census capture is. It is used for BOTH gate invocations — the
// full capture and the single-file load-family re-sample — because a re-sample that carried a
// different worker ceiling would be a second performance configuration masquerading as a retry.
// (`--reporter=default` therefore also appears on a re-sample; that only widens its transcript, it
// changes no assertion and no verdict.)
import { CENSUS_MAX_WORKERS, censusVitestArgv } from './census-invocation.mjs'

// TINF M5 — the CUTOVER. `--census-execution plan` replaces the census leg's INTERNAL execution with
// plan → execute tasks → aggregate → the SAME `DSH-CI-VERDICT` token. The M4 tools are consumed, not
// re-implemented: the plan is `census-plan.mjs`, the verdict is `census-aggregate.mjs`, the task
// results/shards are `census-execution.mjs`, and the build identity is `census-build-stamp.mjs`
// (M5's one new producer — a real plan and real shards could not PASS without it, by M4's own
// disclosure). Required contexts, job names, the capture count, the pinned host and the census
// population are unchanged; `legacy` stays the default in this PR, so merging it changes NOTHING
// until `census-runtime.yml` passes `--census-execution plan`, and rolling back is that same line.
import {
  buildPlan,
  checkPopulationBaseline,
  deriveRoots,
  gitTreeSha,
  hostSha,
  readPopulationBaseline,
  verifyPlan,
} from './census-plan.mjs'
import { resolveBuildStamp } from './census-build-stamp.mjs'
import {
  aggregateArtifacts,
  buildShardArtifacts,
  digestFile,
  readReplay,
  readReport,
  renderPlanTokens,
  resolveDryRunCapture,
  resultsFromReplay,
  resultsFromReport,
  stampedReportPath,
  writeEvidenceArtifact,
  writeShardArtifacts,
  exitTolerance,
} from './census-execution.mjs'

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

/** The only three reference documents this gate reads. Named here so a retarget is a diff. */
const BASELINES = {
  lint: 'dev/agent-workflow/evidence/a4-lint-baseline/lint-identities-0237d487.txt',
  census: 'dev/agent-workflow/evidence/a4-pr7/population-baseline/nine-root-u7-1-old-reds.md',
  fence: 'dev/agent-workflow/evidence/a4-pr7/ci-gate/blueprint-fence-baseline-606a0be7.txt',
}

const GRAPH_YAML = 'dev/agent-workflow/graph.yaml'

/**
 * Order is normative and it is cheap-first: a tree with a broken `graph.yaml` or a broken
 * typecheck must not pay five minutes of scratch builds to find out.
 */
const LEG_ORDER = [
  'graph-parse',
  'kit-home-guard',
  'state-freshness',
  'temporary-markers',
  'append-only-log',
  'install',
  'eb3-governance',
  'blueprint-fence',
  'typecheck',
  'lint-identities',
  'artifacts-at-head',
  'census',
]

/**
 * The one leg that is opt-in by default, with the reason a reader can check. The brief that
 * commissioned this file said the census costs ~9 minutes; measured on this machine it is the
 * root `vitest run` at 97–105 s wall (`dev/agent-workflow/evidence/a4-pr7/ci-gate/`), which is
 * why CI runs it under `--full` anyway. It stays behind a flag locally because it is still the
 * heaviest leg here and because a coordinator mid-merge wants a sub-minute default.
 */
const OPTIONAL_BY_DEFAULT = new Set(['census'])

// ─────────────────────────────────────────────────────────────────────────── run + verdict ──

/** Emit one leg line. `detail` is flattened: a verdict channel nobody can grep is decoration. */
function legLine(fields) {
  const flat = (v) => String(v).replace(/\s+/g, ' ').trim().slice(0, 400)
  return `DSH-CI-LEG ${Object.entries(fields).map(([k, v]) => `${k}=${flat(v)}`).join(' ')}`
}

export function finalToken(verdict, counts) {
  return (
    `DSH-CI-VERDICT ${verdict} pass=${String(counts.pass)} fail=${String(counts.fail)} ` +
    `skip=${String(counts.skip)} skipped=${counts.skipped.length > 0 ? counts.skipped.join(',') : 'none'} ` +
    `legs=${String(counts.legs)} ` +
    `refused=${String(counts.refused ?? 0)} ` +
    `refusedlegs=${(counts.refusedList ?? []).length > 0 ? counts.refusedList.join(',') : 'none'}`
  )
}

/**
 * A leg may end `refused` only if the invocation declared that leg. Anything else becomes a
 * fail that states how to make it legal, because an undeclared `cannot measure here` is
 * indistinguishable at 3 a.m. from a silent skip. Pure by design: the policy is the part worth
 * pinning, and it must be drivable without a checkout.
 */
/**
 * A `#` line between two backslash-continued command lines is not a comment: bash joins the escaped
 * newline first, so the `#` opens a comment that eats the rest of the logical line — every flag
 * after it and usually the rest of the pipeline. The runner still echoes the whole script in its log,
 * so the run LOOKS like it passed those flags; measured on run 37801019804, which cost a hosted run
 * and the transcripts nobody could download. Returns 1-based line numbers of offending comments.
 */
/**
 * The recovery pointer, graded instead of trusted. Round 44's review found `current_phase` asserting
 * `master = 606a0be7 (PR #65-#196 all merged)` four rounds after that stopped being true, with nothing
 * failing — because a revision embedded in prose has no grammar to violate. This is that grammar. It
 * reads the fields by a stated shape rather than a YAML library on purpose, and FAILS CLOSED when a
 * field is absent, so reformatting the document cannot quietly turn the check vacuous.
 *
 * Round records may be written as `s7_roundNN_records` or, when one record covers two rounds, as
 * `s7_roundNN_MM_records` (the file really contains `s7_round19_20_records`). Both spellings fill the
 * rounds they name; a hole in the result is a dropped record, which looks exactly like a skipped one.
 *
 * @param graphText - raw dev/agent-workflow/graph.yaml.
 * @param logText - raw dev/agent-workflow/SESSION_ROUTER_LOG.md.
 * @param isAncestor - (sha) => boolean, whether that revision is reachable from HEAD.
 */
import { loadCandidateAuthority } from './authority-candidate-source.mjs'
import { dualReadReport } from './authority-dual-read.mjs'
import { loadPointerAuthority, pointerExists, twoCurrentFindings, EXPECTED_BASELINE_REF, POINTER_REL } from './current-authority.mjs'
import { checkAppendOnlyLog } from './check-append-only-log.mjs'

// Set once by main() from BOTH CLI flags together (or not at all); the state-freshness
// leg reads it. No pointer file, no scan — the operator names the candidate.
let AUTHORITY_CANDIDATE = null

/**
 * The ONE core grading a set of current-contract VALUES: Q2 targets/grammar, Q4 git reality,
 * Q1 wording from the caller-supplied statement, Group C backlog membership against the REAL
 * graph, full Q5/Q5a matrix law, Q6 carriers versus ONE expectedBaselineRef, Q7 drift.
 * Extracted VERBATIM from checkCurrentContract (2026-10-25 §7.4 reader candidate); the legacy
 * wrapper and checkSnapshotCurrentContract share it — no second regex set, no second
 * semantics. graphText is the real graph in every mode; ready/blocked/state_convergence are
 * never defaulted to empty. expectedBaselineRef is FIXED per entry point (legacy:
 * graph.yaml#current_contract; snapshot: dev/engineering/current-authority.json) — choosing
 * old/new per invocation is not offered.
 */
export function checkContractValues({ phaseId, activePlan, backlogPath, matrixPath, baseline, collected, graphText, phaseStatement, readFile, fileExists, revExists, baselineCurrent, driftProvider, expectedBaselineRef }) {
  const findings = []
  const info = {}
  const g = String(graphText)
  // Q2 — fields, targets, grammar; active plan must be an ACTIVE plan, not a memo.
  if (!phaseId || !/^alpha\d+-[a-z0-9][a-z0-9-]*$/.test(phaseId)) findings.push(`Q2: current_contract.phase_id must be a canonical id (alpha<N>-<kebab-name>); got ${String(phaseId)}`)
  for (const [k, v] of [['active_plan', activePlan], ['backlog', backlogPath], ['matrix', matrixPath]]) {
    if (!v) findings.push(`Q2: current_contract.${k} missing`)
    else if (!fileExists(v)) findings.push(`Q2: current_contract.${k} target does not exist: ${v}`)
  }
  if (activePlan && !activePlan.startsWith('docs/plans/active/')) findings.push(`Q2: active_plan must live under docs/plans/active/ (got ${activePlan})`)
  if (!collected || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(collected)) findings.push('Q2: baseline_collected must be an ISO8601Z timestamp')

  // Q4 — grammar + git reality. Equality with HEAD is legal; required equality or inequality are both bugs.
  if (!baseline || !/^[0-9a-f]{40}$/.test(baseline)) findings.push('Q4: current_contract.baseline must be exactly 40 hex chars')
  else if (!revExists(baseline)) findings.push(`Q4: baseline ${baseline} does not resolve to a commit object — FAIL, an unresolvable anchor is never green`)
  else if (!baselineCurrent(baseline)) findings.push(`Q4: baseline ${baseline} is neither HEAD nor an ancestor of HEAD — the pointer names a revision this tree cannot produce`)

  // Q1 — active wording must agree with the contract; retired wording is a stale pointer.
  const statement = phaseStatement
  if (statement === null) findings.push('Q1: current_phase missing')
  else {
    if (/ALPHA\.?4|A4-PR7/i.test(statement)) findings.push('Q1: current_phase still names the Alpha.4 phase — an old active pointer dressed as current')
    const pm = /^alpha(\d+)/i.exec(phaseId ?? '')
    if (pm && !new RegExp(`ALPHA\\.?${pm[1]}`, 'i').test(statement)) findings.push(`Q1: current_phase wording disagrees with phase_id ${phaseId}`)
  }
  const conv = /^state_convergence:\s*"?([^\n]*?)"?\s*$/m.exec(g)
  if (conv && !/^HISTORICAL/i.test(conv[1])) findings.push('Q1: state_convergence still asserts current authority — mark it HISTORICAL (per-round truth lives in the log)')

  // GROUP C — ready/blocked are ID REFERENCES into the backlog, not free text and not phantoms.
  const backlogText = backlogPath ? readFile(backlogPath) : null
  const knownIds = new Set()
  if (backlogText !== null) for (const m of String(backlogText).matchAll(/\bB[LR]-\d+\b/g)) knownIds.add(m[0])
  for (const [what, m] of [['ready', /^ready:\s*\[([^\]]*)\]/m.exec(g)], ['blocked', /^blocked:\s*\[([^\]]*)\]/m.exec(g)]]) {
    if (!m) continue
    for (const item of m[1].split(',').map((s) => s.trim()).filter(Boolean)) {
      if (!/^B[LR]-\d+$/.test(item)) { findings.push(`Q1: ${what} item "${item}" is not a backlog ID (B[LR]-NN) — retired phase blockers must not survive as current instructions`); continue }
      if (backlogText === null) { findings.push(`Q1: ${what} references ${item} but the backlog is unreadable; membership cannot be graded`); continue }
      if (!knownIds.has(item)) findings.push(`Q1: ${what} references ${item}, which does not exist in the backlog — a phantom ID is an instruction to nothing`)
    }
  }

  // Q5 — matrix row contract. GROUP D: cited in-repo evidence must EXIST; tested SHAs are
  // what-was-tested, not where-the-proof-lives, so they never satisfy the evidence channel.
  const ENUM = ['DONE', 'LIVE-CONFIRMED', 'ENFORCE-PARTIAL', 'PROBE-GATED', 'WIRED', 'WIRED-NOT-ACCEPTED', 'BOUNDED-DEFER', 'DEFERRED', 'UNSUPPORTED', 'NOT_IMPLEMENTED', 'NOT_WIRED', 'NOT_IMPLEMENTED/NOT_WIRED', 'NOT_VERIFIED', 'BLOCKED-FOR-RELEASE', 'NEEDS_REVALIDATION']
  const CLAIM = new Set(['DONE', 'LIVE-CONFIRMED', 'ENFORCE-PARTIAL', 'BLOCKED-FOR-RELEASE'])
  // tested-SHA duty is owed by POSITIVE verification claims (a row asserting it was verified,
  // or any row asserting V@B=yes). A BLOCKED-FOR-RELEASE row DISCLOSES a blocker: its proof
  // channel is the evidence path / external disclosure — which every claim level owes. This
  // scoping is semantics, not a dodge: counterexample ④ (path must EXIST) applies everywhere.
  const POSITIVE_CLAIM = new Set(['DONE', 'LIVE-CONFIRMED', 'ENFORCE-PARTIAL'])
  const matrixText = matrixPath ? readFile(matrixPath) : null
  const claimedRows = []
  const mainIds = new Set()
  let rowCount = 0
  if (matrixText === null) findings.push('Q5: matrix file unreadable; row contract cannot be graded')
  else {
    // Region law (phase review, appendix round 2 — PRODUCTION FALLBACK BANNED): the 9-cell
    // main-matrix law binds ONLY the region between boundary markers, and those markers are
    // MANDATORY — each of the four appears EXACTLY ONCE, begin before end. Deleting or
    // duplicating a marker does not skip the checks, it grades red. There is no whole-file
    // fallback path: fixtures carry the very same anchors as the production document (one
    // contract, no second door). Regions are found by anchors, IDs by content, counts by
    // neither being hardcoded.
    const MAIN_B = '<!-- q5:main-begin -->'
    const MAIN_E = '<!-- q5:main-end -->'
    const AP_B = '<!-- q5:appendix-begin -->'
    const AP_E = '<!-- q5:appendix-end -->'
    const mdoc = String(matrixText)
    const regionsOk = [MAIN_B, MAIN_E, AP_B, AP_E].every((mk) => {
      const n = mdoc.split(mk).length - 1
      if (n !== 1) findings.push(`Q5: boundary marker ${mk} must appear exactly once (found ${n}); region checks are mandatory — deleting markers does not skip them`)
      return n === 1
    })
    const mb = mdoc.indexOf(MAIN_B)
    const me = mdoc.indexOf(MAIN_E)
    const ab = mdoc.indexOf(AP_B)
    const ae = mdoc.indexOf(AP_E)
    let anchorsOrdered = regionsOk
    if (regionsOk && mb > me) { findings.push('Q5: main-matrix markers out of order (begin after end)'); anchorsOrdered = false }
    if (regionsOk && ab > ae) { findings.push('Q5: appendix markers out of order (begin after end)'); anchorsOrdered = false }
    const mainText = anchorsOrdered ? mdoc.slice(mb + MAIN_B.length, me) : ''
    if (anchorsOrdered) for (const line of mainText.split('\n')) {
      if (!line.startsWith('| ') || line.startsWith('|---') || line.includes('①行ID')) continue
      const cells = line.split('|').slice(1, -1).map((c) => c.trim())
      if (cells.length !== 9) { findings.push(`Q5: matrix row "${cells[0] ?? '?'}" has ${String(cells.length)} cells, expected 9 (①-⑧ + V@B)`); continue }
      rowCount += 1
      const rowId = cells[0].replace(/\*/g, '')
      // Stable IDs are the parenthesised tokens of ① ("read (M-01)", "grep (M-06 native)");
      // whitespace inside the token is spelling noise and normalises away on BOTH sides.
      for (const idm of rowId.matchAll(/\((M-[^)]+|NEG-\d+)\)/g)) mainIds.add(idm[1].replace(/\s+/g, ''))
      const lvl = cells[7].replace(/\*/g, '').split(/[（(]/)[0].trim()
      const vab = cells[8].replace(/\*/g, '').toLowerCase()
      if (!ENUM.includes(lvl)) findings.push(`Q5: row ${rowId} acceptance level "${lvl}" is outside the closed enum`)
      if (vab !== 'yes' && vab !== 'no') findings.push(`Q5: row ${rowId} V@B must be yes|no, got "${cells[8]}"`)
      if (lvl === 'NEEDS_REVALIDATION' && vab === 'yes') findings.push(`Q7: row ${rowId} sets NEEDS_REVALIDATION while still claiming V@B=yes — the revalidation flag says the claim expired; both cannot stand (flip V@B to no)`)
      if (!cells[5]) { findings.push(`Q5: row ${rowId} has an empty ⑥ verification column`); continue }
      const segM = /证据=([^；;]+)/.exec(cells[5])
      const seg = segM ? segM[1].replace(/`/g, '').trim() : null
      const external = seg !== null && /^(external\/untracked|external):/.test(seg)
      const missing = []
      let pathTokens = 0
      if (seg !== null && !external) {
        for (const m of seg.matchAll(/[\w][\w./-]*/g)) {
          const tok = m[0].replace(/[）)、，,。]+$/, '')
          if (/^[0-9a-f]{7,40}$/i.test(tok)) continue
          if (!tok.includes('/') && !tok.includes('.')) continue
          pathTokens += 1
          const bare = tok.replace(/\/+$/, '')
          if (!(fileExists(bare) || fileExists('dev/agent-workflow/' + bare))) missing.push(tok)
        }
      }
      if (missing.length > 0) findings.push(`Q5: row ${rowId} cites evidence path(s) ${missing.join(', ')} that do not resolve in-repo (existence is checked; tested SHAs and prose are not paths)`)
      const evidencedPath = pathTokens > 0 && missing.length === 0
      if (CLAIM.has(lvl) || vab === 'yes') {
        if ((POSITIVE_CLAIM.has(lvl) || vab === 'yes') && !/[0-9a-f]{7,40}\b/.test(cells[5])) findings.push(`Q5: row ${rowId} claims verification (${lvl}${vab === 'yes' ? ', V@B=yes' : ''}) but ⑥ carries no tested SHA`)
        if (!(external || evidencedPath)) findings.push(`Q5: row ${rowId} claims verification (${lvl}${vab === 'yes' ? ', V@B=yes' : ''}) without an existing evidence path or an explicit external:/external/untracked: disclosure (a bare tested SHA is not evidence)`)
      }
      if (vab === 'yes') claimedRows.push(rowId)
    }
    if (anchorsOrdered && rowCount === 0) findings.push('Q5: matrix holds no data rows; an empty matrix is not a filled one')

    // Appendix minimal contract (phase review, round 2 hardened): region NON-EMPTY; names unique (per name+side-tag,
    // same-name-different-implementation entries stay legal), non-empty, and EVERY cited
    // main-matrix stable ID must exist — a dangling mapping is a fiction. Scope statement,
    // as ruled: shared-field citation guarantees each name's status attribution; the static
    // catalog's integrity is audited against the fixed pin (this contract); dynamic instance
    // enumeration is NOT attempted here and its gap sentence stays in the document — Q5a
    // does not, and must not, claim the live Host's full tool set.
    if (anchorsOrdered) {
      const apText = mdoc.slice(ab + AP_B.length, ae)
      const seen = new Set()
      let apEntries = 0
      for (const line of apText.split('\n')) {
        const m = /^- \*\*([^*]*)\*\*(.*)$/.exec(line)
        if (!m) continue
        apEntries += 1
        const name = m[1].trim()
        if (!name) { findings.push('Q5a: appendix entry carries an empty static tool name'); continue }
        const tagM = /\[([^\]]*)\]/.exec(m[2])
        const key = name + '\u0000' + (tagM ? tagM[1].trim() : '')
        if (seen.has(key)) findings.push(`Q5a: appendix entry ${name} is duplicated under the same side-tag`)
        seen.add(key)
        const refs = [...m[2].matchAll(/\((M-[^)]+|NEG-\d+)\)/g)]
        for (const ref of refs) {
          const refId = ref[1].replace(/\s+/g, '')
          if (!mainIds.has(refId)) findings.push(`Q5a: appendix entry ${name} cites ${refId} — no main-matrix row carries that stable ID (dangling mapping)`)
        }
        // Round-2 hardening: a mapping is never optional. An entry either cites at least one
        // main-matrix stable ID (all citations must resolve) or registers its gap explicitly
        // (UNKNOWN / 主表无行). Silence is red — this closes the un-mapped-entry false green.
        if (refs.length === 0 && !/UNKNOWN|主表无行/.test(line)) findings.push(`Q5a: appendix entry ${name} declares no mapping — cite a main-matrix stable ID or register the gap explicitly (UNKNOWN / 主表无行)`)
      }
      if (apEntries === 0) findings.push('Q5a: appendix region is empty — a document with an appendix boundary must register at least one static name')
    }
  }
  info.matrix_rows = rowCount
  info.claimed_rows = claimedRows.length

  // Q6 / GROUP B — identity compared by VALUE in every carrier, and the active plan BODY is
  // read: the first Alpha digit on a current-phase line must agree with phase_id, because a
  // document that merely CONTAINS the ref line passed while declaring itself Alpha.4.
  const REF_CANON = expectedBaselineRef
  const pm = /^alpha(\d+)/i.exec(phaseId ?? '')
  for (const [name, path] of [['AGENTS.md', 'AGENTS.md'], ['active_plan', activePlan], ['backlog', backlogPath], ['matrix', matrixPath]]) {
    const text = path ? readFile(path) : null
    if (text === null) { findings.push(`Q6: ${name} unreadable; reference discipline cannot be graded`); continue }
    const rv = /phase-baseline-ref:\s*([^\s>）;]+)/.exec(text)
    if (!rv) findings.push(`Q6: ${name} lacks the phase-baseline-ref reference line`)
    else if (rv[1] !== REF_CANON) findings.push(`Q6: ${name} phase-baseline-ref targets ${rv[1]}, not ${REF_CANON} — the sole current authority is the contract block`)
    const ident = /phase-identity:\s*([^\s>）;]+)/.exec(text)
    if (phaseId) {
      if (!ident) findings.push(`Q6: ${name} lacks the phase-identity value line (compared by value against phase_id)`)
      else if (ident[1] !== phaseId) findings.push(`Q6: ${name} declares phase-identity ${ident[1]} while the contract says ${phaseId}`)
    }
    if (/^[^\n]*\bbaseline:\s*[0-9a-f]{40}/mi.test(text)) findings.push(`Q6: ${name} re-declares a baseline authority field with a 40-hex copy — reference current_contract instead (tested SHAs are unaffected)`)
    if (pm) for (const line of String(text).split('\n')) {
      if (!line.includes('当前阶段')) continue
      const dm = /Alpha\.?(\d+)/i.exec(line)
      if (dm && dm[1] !== pm[1]) { findings.push(`Q6: ${name} body declares 当前阶段 Alpha.${dm[1]} while phase_id says alpha${pm[1]} — active identity mismatch (a historical pointer dressed as current)`); break }
    }
  }

  // Q7 — conservative source drift. Unknown is FAIL; drifted product surface voids current claims.
  if (baseline && /^[0-9a-f]{40}$/.test(baseline) && revExists(baseline)) {
    const drift = driftProvider(baseline)
    if (drift === null) findings.push('Q7: the baseline..HEAD product-drift comparison failed to run; FAIL — an unknown drift set is never treated as empty')
    else {
      info.drift_paths = drift.length
      if (drift.length > 0 && claimedRows.length > 0) {
        findings.push(`Q7: product surface moved since baseline (${String(drift.length)} path(s)) while rows still claim current verification: ${claimedRows.join(', ')} — mark NEEDS_REVALIDATION (which then REQUIRES V@B=no) or re-verify against HEAD`)
      }
    }
  }


  return { findings, info }
}

/**
 * §7.4 CI reader candidate entry (isolated, source-only): the SAME core graded from an
 * EXPLICIT versioned snapshot — path + expected digest, both required; validation reuses
 * loadCandidateAuthority (frozen schema + F0 digest; reject codes unchanged) and the
 * digest-bound snapshot also supplies the phase statement. Bad input FAILS with named
 * SNAPSHOT_* and CANDIDATE_* findings: never a skip, never the legacy path, never a
 * graph-serialized fake. The six values come from the snapshot (info.contract carries all
 * six; nothing is reverse-derived). ready/blocked/state_convergence grade against the REAL
 * graphText passed by the caller — absent graph FAILS. Default entry points untouched.
 */
export function checkSnapshotCurrentContract({ snapshotPath, expectedDigest, graphText, readFile, fileExists, revExists, baselineCurrent, driftProvider, root }) {
  const c = loadCandidateAuthority({ file: snapshotPath, expectedDigest })
  if (!c.ok) return { findings: [`SNAPSHOT_CANDIDATE_REFUSED: ${c.refused}${c.detail ? ` (${c.detail})` : ''} — a bad candidate is a failure, never a skip and never a fallback to the legacy source`], info: {}, refused: c.refused }
  if (c.current_phase_statement === undefined || c.current_phase_statement === null || String(c.current_phase_statement) === '') {
    return { findings: ['SNAPSHOT_Q1: the digest-bound snapshot carries no current_phase_statement — this entry refuses; wording is never borrowed from or synthesized from the graph (the frozen schema keeps the field optional; the CI entry is stricter by design)'], info: {}, refused: 'SNAPSHOT_PHASE_STATEMENT_MISSING' }
  }
  if (typeof graphText !== 'string' || graphText === '') {
    return { findings: ['SNAPSHOT_GRAPH: ready/blocked/state_convergence are graded against the real graph; it is absent — FAIL, never defaulted to empty (a swallowed BL-999 is the failure this line exists for)'], info: {}, refused: 'SNAPSHOT_GRAPH_ABSENT' }
  }
  // The candidate entry ALSO dual-reads: the six snapshot values are compared against the
  // real legacy source read from `root` (same diagnostics as docs:probe/sync — one report,
  // never a second classifier). Divergence is red here: a candidate that disagrees with the
  // old current must turn the whole CI red, it is never silently preferred or ignored.
  const dual = []
  if (typeof root === 'string' && root !== '') {
    const dr = dualReadReport(snapshotPath, root)
    if (dr.io) dual.push(`DUAL_READ_IO: ${dr.io}`)
    else for (const v of dr.verdicts) if (v.red) dual.push(`DUAL_READ_${v.code}: ${v.detail}`)
  }
  const core = checkContractValues({ phaseId: c.six.phase_id, activePlan: c.six.active_plan, backlogPath: c.six.backlog, matrixPath: c.six.matrix, baseline: c.six.baseline, collected: c.six.baseline_collected, graphText, phaseStatement: String(c.current_phase_statement), readFile, fileExists, revExists, baselineCurrent, driftProvider, expectedBaselineRef: 'dev/engineering/current-authority.json' })
  if (dual.length) return { findings: [...dual], info: {}, refused: 'SNAPSHOT_VS_LEGACY_DIVERGENT' }
  const info = { ...core.info, contract: { phase_id: c.six.phase_id, active_plan: c.six.active_plan, backlog: c.six.backlog, matrix: c.six.matrix, baseline: c.six.baseline, baseline_collected: c.six.baseline_collected } }
  return { findings: core.findings, info }
}

/**
 * U2 POINTER entry (the post-switch DEFAULT): the six values come from the snapshot the
 * live pointer resolves to — scripts/current-authority.mjs verifies pointer shape, then
 * the snapshot's frozen schema, recorded digest, F0-canonical digest and statement
 * semantics, with the pointer's own `content_digest` as the expected digest. There is no
 * fallback: a missing pointer (status ABSENT), or any INVALID status — digest mismatch,
 * schema refusal, symlink, wrong version — FAILS with a named finding, and neither
 * graph.yaml nor the derived mirror is ever consulted for a value.
 *
 * The two-current guard rides here because this is the reader the switch leaves alive:
 * if a `current_contract:` block reappears in graph.yaml while the pointer exists, the
 * tree has two places claiming the six values — TWO_CURRENT_AUTHORITY, RED, by name
 * (scripts/current-authority.mjs twoCurrentFindings; the same list every docs gate shares).
 *
 * Same core, same Q1–Q8 semantics as the legacy wrapper; only the SOURCE of the six
 * values and of the Q1 statement differs. ready/blocked/state_convergence still grade
 * against the REAL graphText (that block never moved), and Q6's expected phase-baseline-ref
 * is now the pointer file itself — the carriers cite `dev/engineering/current-authority.json`.
 */
export function checkPointerCurrentContract({ root, graphText, readFile, fileExists, revExists, baselineCurrent, driftProvider }) {
  const a = loadPointerAuthority(root)
  if (!a.ok) {
    return {
      findings: [`AUTHORITY_POINTER_${a.status}: ${a.refused}${a.detail ? ` (${a.detail})` : ''} — after the U2 switch ${POINTER_REL} is the only source of the six current values; it is never re-derived from graph.yaml or the derived mirror`],
      info: {}, refused: a.refused,
    }
  }
  const two = twoCurrentFindings(root, typeof graphText === 'string' && graphText !== '' ? graphText : undefined)
  if (two.length > 0) return { findings: two, info: {}, refused: 'TWO_CURRENT_AUTHORITY' }
  if (a.current_phase_statement === null || a.current_phase_statement === undefined || String(a.current_phase_statement) === '') {
    return { findings: ['POINTER_Q1: the pointer-resolved snapshot carries no current_phase_statement — wording is never borrowed from the graph (same rule as the candidate entry, and after the switch the graph no longer carries one at all)'], info: {}, refused: 'POINTER_PHASE_STATEMENT_MISSING' }
  }
  if (typeof graphText !== 'string' || graphText === '') {
    return { findings: ['POINTER_GRAPH: ready/blocked/state_convergence are graded against the real graph; it is absent — FAIL, never defaulted to empty'], info: {}, refused: 'POINTER_GRAPH_ABSENT' }
  }
  const core = checkContractValues({ phaseId: a.six.phase_id, activePlan: a.six.active_plan, backlogPath: a.six.backlog, matrixPath: a.six.matrix, baseline: a.six.baseline, collected: a.six.baseline_collected, graphText, phaseStatement: String(a.current_phase_statement), readFile, fileExists, revExists, baselineCurrent, driftProvider, expectedBaselineRef: EXPECTED_BASELINE_REF })
  const info = { ...core.info, contract: { phase_id: a.six.phase_id, active_plan: a.six.active_plan, backlog: a.six.backlog, matrix: a.six.matrix, baseline: a.six.baseline, baseline_collected: a.six.baseline_collected }, authority_source: { kind: 'pointer', pointer: POINTER_REL, snapshot: a.snapshot_file, snapshot_version: a.snapshot_version, content_digest: a.content_digest } }
  return { findings: core.findings, info }
}

export function checkStatePointers({ graphText, logText, isAncestor }) {
  const findings = []
  const info = {}
  const g = String(graphText)
  const phase = /^current_phase:\s*(.*)$/m.exec(g)
  if (!phase) findings.push('current_phase is absent; recovery state cannot be missing and green')
  else {
    // The rule that keeps this fix from rotting: the field naming the phase may not name a revision.
    // Anything mutable belongs in state_pointers, where it is graded.
    if (/\bmaster\s*=\s*[0-9a-f]{7,40}/i.test(phase[1])) {
      findings.push('current_phase embeds a master revision; that claim goes stale silently — move it to state_pointers.master_sha')
    }
    if (/\bPR\s+#\d+/.test(phase[1])) {
      findings.push('current_phase enumerates PR numbers; a PR census in prose is stale the moment a PR merges — state_pointers only')
    }
  }
  const hasSp = /^state_pointers:\s*$/m.test(g)
  if (!hasSp) findings.push('state_pointers block is absent (added round 44); recovery would be reading prose again')
  const roundM = hasSp ? /^ {2}round:\s*(\d+)\s*$/m.exec(g) : null
  const shaM = hasSp ? /^ {2}master_sha:\s*([0-9a-f]{7,40})\s*$/m.exec(g) : null
  if (!roundM) findings.push('state_pointers.round missing or not an integer at the pinned indentation')
  if (!shaM) findings.push('state_pointers.master_sha missing or not a 7-40 hex revision at the pinned indentation')

  const rounds = new Set()
  for (const m of g.matchAll(/s7_round(\d+)(?:_(\d+))?_records/g)) {
    const a = Number(m[1])
    const b = m[2] === undefined ? a : Number(m[2])
    for (let r = Math.min(a, b); r <= Math.max(a, b); r += 1) rounds.add(r)
  }
  const uniq = [...rounds].sort((x, y) => x - y)
  if (uniq.length === 0) findings.push('no s7_roundNN_records node found; the graph holds no round records')
  const newest = uniq.length > 0 ? uniq[uniq.length - 1] : -1
  const gaps = []
  for (let k = 1; k < uniq.length; k += 1) for (let r = uniq[k - 1] + 1; r < uniq[k]; r += 1) gaps.push(r)
  if (gaps.length > 0) findings.push(`round records have gaps at ${gaps.join(',')}; a missing number is a dropped record, not a skipped one`)

  const logRounds = [...String(logText).matchAll(/^## \d{4}-\d{2}-\d{2} round (\d+)/gm)].map((m) => Number(m[1]))
  const lastLog = logRounds.length > 0 ? logRounds[logRounds.length - 1] : -1
  info.graph_newest_round = newest
  info.log_last_round = lastLog
  if (roundM) {
    const declared = Number(roundM[1])
    info.declared_round = declared
    if (newest >= 0 && declared !== newest) findings.push(`state_pointers.round ${declared} disagrees with newest round record (s7_round${newest}_records)`)
    if (lastLog >= 0 && declared !== lastLog) {
      findings.push(`state_pointers.round ${declared} disagrees with last SESSION_ROUTER_LOG heading "round ${lastLog}" (log and graph were not updated in the same round)`)
    }
  } else if (newest >= 0) findings.push(`cannot check the pointer: newest record is s7_round${newest}_records and round is unparseable`)
  if (shaM) {
    const sha = shaM[1]
    info.declared_sha = sha
    if (!isAncestor(sha)) findings.push(`state_pointers.master_sha ${sha} is not reachable from HEAD: the pointer names a revision this tree cannot produce`)
  }
  // recovery_read is prose a HUMAN follows at recovery time, and prose rots: it carried
  // `s7_round44_records` and was two rounds stale when an external reviewer pointed at it. Naming a
  // round here is the same silent-staleness defect that moved master_sha into a graded field, so it is
  // refused the same way: point at the NEWEST s7_round*_records key, never a pinned one.
  const rec = /^ {2}recovery_read:\s*(.*)$/m.exec(g)
  if (!rec) findings.push('state_pointers.recovery_read missing; the recovery path is not declared')
  else {
    const named = /s7_round(\d+)_records/.exec(rec[1])
    if (named) findings.push(`state_pointers.recovery_read pins s7_round${named[1]}_records: a recovery pointer with a round number in it is stale the moment a round lands — point at the newest s7_round*_records instead`)
  }
  return { findings, info }
}

/**
 * Current-contract check — the Alpha.5 docs-realignment pointer checks, folded into the
 * `state-freshness` leg (no new leg by root ruling). THE DIVISION OF LABOUR IS THE POINT:
 * `checkStatePointers` above keeps its Alpha.4 s7-round historical-integrity job and its
 * fixtures are LEGACY-ONLY (Alpha4 historical shape, not the production path); this function
 * grades the top-level `current_contract` block, which is the ONLY current-phase authority.
 * The production path never falls back: a graph without current_contract FAILS here even if
 * the legacy block is pristine — "delete the current fields" must not reopen the old door.
 *
 * Batch-3 hardening (root review of 2026-10-22, after six hand-built bad graphs graded green):
 *  - GROUP A: phase_id is format-whitelisted, and EVERY current field (not just baseline)
 *    must appear exactly once inside the contract block — a second active_plan aimed at the
 *    old phase is the exact shape this check exists to catch.
 *  - GROUP B: identity is compared by VALUE — the phase-baseline-ref target and a
 *    phase-identity line must equal the contract, in AGENTS, active plan, backlog and matrix;
 *    the active plan BODY is read (first Alpha digit on any current-phase line must agree),
 *    because "contains the substring" passed a document that declared itself Alpha.4.
 *  - GROUP C: ready/blocked IDs must exist in the backlog; a phantom BL-999 is an
 *    instruction to nothing.
 *  - GROUP D: an in-repo evidence path cited in a matrix row must exist; external material
 *    only passes via an explicit `external:`/`external/untracked:` marker; a bare tested
 *    SHA is NEVER evidence (it is what was tested, not where the proof lives).
 *  - NEEDS_REVALIDATION means "the claim expired": the row must ALSO carry V@B=no —
 *    flipping the level while leaving V@B=yes is a contradiction, graded red.
 * Grammar rules kept: baseline may EQUAL HEAD (neither equality nor inequality is required);
 * a failed drift comparison is FAIL; the Q7 drift path set is deliberately CONSERVATIVE
 * (all of packages + scripts, including this CI file itself) — disclosed, not refined away.
 *
 * @param graphText - raw dev/agent-workflow/graph.yaml.
 * @param readFile - (relPath) => string | null (null when absent/unreadable).
 * @param fileExists - (relPath) => boolean (true for directories too — existence, not type).
 * @param revExists - (sha) => boolean, whether the object resolves to a commit.
 * @param baselineCurrent - (sha) => boolean, true when sha is HEAD or an ancestor of HEAD.
 * @param driftProvider - (sha) => string[] | null, product-surface changed paths baseline..HEAD; null = comparison failed.
 */
export function checkCurrentContract({ graphText, readFile, fileExists, revExists, baselineCurrent, driftProvider }) {
  const findings = []
  const info = {}
  const g = String(graphText)

  // Q8 — the no-fallback rule, checked first because everything else depends on the block.
  if (!/^current_contract:[ \t]*$/m.test(g)) {
    findings.push('Q8: current_contract block is absent — the production path fails; it never falls back to the Alpha.4 legacy state_pointers shape')
    return { findings, info }
  }
  // Scope every field lookup to the current_contract BLOCK, not the whole graph: the Alpha.4
  // history sections legitimately carry nested `baseline:` keys of their own (measured: two at
  // L120/L262), and a check that scanned all two-space keys would grade history as a live
  // duplicate. A guard narrower than the real state space is a false alarm, not a check.
  const ccStart = g.search(/^current_contract:[ \t]*$/m)
  const ccTail = g.slice(g.indexOf('\n', ccStart) + 1)
  const nextTop = ccTail.match(/^(?!\s*#)[^\s#]/m)
  const ccBlock = nextTop ? ccTail.slice(0, nextTop.index) : ccTail
  const field = (name) => {
    const m = new RegExp('^ {2}' + name + ':\\s*(.+?)\\s*$', 'm').exec(ccBlock)
    if (!m) return null
    const v = m[1].trim()
    return v.startsWith('"') ? v.replace(/^"(.*)"$/, '$1') : v.replace(/\s+#.*$/, '').trim()
  }
  const phaseId = field('phase_id')
  const activePlan = field('active_plan')
  const backlogPath = field('backlog')
  const matrixPath = field('matrix')
  const baseline = field('baseline')
  const collected = field('baseline_collected')
  info.contract = { phase_id: phaseId, active_plan: activePlan, baseline, baseline_collected: collected }

  // Q3 / GROUP A — one and only one set of active declarations: EVERY current field, not a
  // baseline-only count (a duplicated active_plan aimed at Alpha.4 used to pass unnoticed).
  const count = (re, text) => (String(text).match(re) ?? []).length
  if (count(/^current_phase:/gm, g) !== 1) findings.push('Q3: expected exactly one top-level `current_phase:`')
  if (count(/^current_contract:/gm, g) !== 1) findings.push('Q3: expected exactly one top-level `current_contract:`')
  for (const name of ['phase_id', 'active_plan', 'backlog', 'matrix', 'baseline', 'baseline_collected']) {
    const c = count(new RegExp('^ {2}' + name + ':', 'gm'), ccBlock)
    if (c !== 1) findings.push(`Q3: current_contract.${name} must appear exactly once inside the block (found ${String(c)}; two active claims for one pointer)`)
  }

  const phaseM = /^current_phase:\s*(.*)$/m.exec(g)
  const core = checkContractValues({ phaseId, activePlan, backlogPath, matrixPath, baseline, collected, graphText: g, phaseStatement: phaseM ? phaseM[1] : null, readFile, fileExists, revExists, baselineCurrent, driftProvider, expectedBaselineRef: 'dev/agent-workflow/graph.yaml#current_contract' })
  findings.push(...core.findings)
  Object.assign(info, core.info)
  return { findings, info }
}

export function findContinuationComments(script) {
  const lines = String(script).split('\n')
  const bad = []
  for (let i = 1; i < lines.length; i += 1) {
    if (!/\\\s*$/.test(lines[i - 1] ?? '')) continue
    if (/^\s*#/.test(lines[i])) bad.push(i + 1)
  }
  return bad
}

export function applyRefusalPolicy(name, result, allowRefused) {
  if (result.verdict !== 'refused') return result
  if (Array.isArray(allowRefused) && allowRefused.includes(name)) return result
  return {
    ...result,
    verdict: 'fail',
    detail:
      `(undeclared refusal — the instrument could not grade this checkout; if that is intended, ` +
      `declare it: --allow-refused ${name}) ${String(result.detail)}`,
  }
}

function runCommand(command, args, opts = {}) {
  const started = Date.now()
  const r = spawnSync(command, args, {
    cwd: opts.cwd ?? REPO_ROOT,
    encoding: 'utf8',
    env: opts.env ?? process.env,
    input: opts.input,
    maxBuffer: 256 * 1024 * 1024,
  })
  return {
    command,
    args,
    seconds: Number(((Date.now() - started) / 1000).toFixed(1)),
    code: r.status,
    signal: r.signal,
    error: r.error ? String(r.error.message ?? r.error) : null,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
  }
}

/** Tail for the console; the full capture goes to the transcript file when one is requested. */
function tail(text, n = 12) {
  const lines = String(text).split('\n').filter((l) => l.trim().length > 0)
  return lines.slice(Math.max(0, lines.length - n)).join(' | ')
}

// ── BOUNDED failure transcription (2026-10-18, second draft) ─────────────────
// The first draft of this echoed the WHOLE captured stdout of a failed command.
// On a real census that is 210-215 KB per capture. Measured facts from census 330
// (CI artifact, re-run locally to the same shape): the graded file `census-run.txt`
// stopped at 65,953 bytes — one 64 KiB write boundary, mid capture-1 — it never
// contained a DSH-CI-LEG line and never a VERDICT, while the per-capture files
// `census-transcripts/<label>.txt` were written IN FULL and the run went on to
// produce them. So the proven mechanism is: AN UNBOUNDED BURST ON THE
// TRANSCRIPTION CHANNEL TRUNCATED THE FILE A READER GRADES.
// The hypothesis first recorded in this comment — "the pipe write EPIPE'd on a
// stream with no 'error' handler and the gate process died between its captures
// and its verdict" — is REFUTED by those same artifacts: a dead process neither
// finishes the later capture file nor keeps grading, and the verdict was never
// attempted in that file at all. It stays here as investigation history, not as
// a conclusion (evidence §9). Teeth: the census's red IDENTITY SETS were already
// computed and are untouched by any of this.
//
// So: on a failed command the gate echoes back only the lines a reader is
// actually looking for — a leg's own forensic scene (`a5lsp2 FORENSIC`) or a
// measured-kernel fact (`a5glb L3 MEASURED`) — under hard bounds (lines, bytes
// per line, total bytes), then a pointer to the complete capture, which was
// always in `census-transcripts/<label>.txt` inside the uploaded artifact
// `census-runtime-transcripts-<run>`. A green run still writes nothing.
//
// The `| ` prefix is load-bearing, not cosmetic: `checkTranscript` re-grades
// this very file through the anchors `^DSH-CI-LEG` / `^DSH-CI-VERDICT` and
// counts them, so an echoed line must never be able to start a token. Both
// directions are pinned in `--self-test`.
export const ECHO_MARK = '| '
/** Only these lines of a failed command's output are worth the transcript. */
export const ECHO_PATTERN = /FORENSIC|MEASURED/
/** Hard bounds. All three must hold; `--self-test` proves they do. */
export const ECHO_LINE_LIMIT = 200
export const ECHO_LINE_CAP = 300
export const ECHO_BYTE_CAP = 24_000

/**
 * The on-disk name for one captured command. A leg label may name the script it ran
 * (`eb3-governance:scripts/eb3-ci-required.mjs`); that is a good CONSOLE label and a fatal FILE
 * name — the colon-plus-slash made the whole leg throw `ENOENT` the first time it ran under CI,
 * because `--transcript-dir` is passed by CI and by nothing else, so the writer had never run.
 * The pointer printed by `failureEchoLines` and the writer in `capture` both use THIS function:
 * a transcript that names a file nobody wrote is the same class of defect one layer down.
 */
export function transcriptFileName(label) {
  return String(label).replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 60)
}

/** Where one capture's transcript goes. THE writer's path, exported so the control can call it. */
export function transcriptPath(dir, label) {
  return join(dir, `${transcriptFileName(label)}.txt`)
}

/**
 * Capture one finished command: its console line, the bounded failure lines when it failed, and —
 * only when a transcript directory was asked for — the full text at `transcriptPath(dir, label)`.
 * Returns the path written, or null.
 *
 * Exported for ONE reason: `--self-test` must be able to drive the WRITER with a label that carries
 * a path separator against a real directory. The first hosted run of the `eb3-governance` leg died
 * with `ENOENT` on a file named after its label, and no local run could see it because
 * `--transcript-dir` is passed by CI and by nothing else — an arm that only inspects the helper
 * would have stayed green through that. `echo` is injectable so the arm stays silent.
 */
export function captureCommand(label, r, options = {}) {
  const { transcriptDir = null, echo = writeEchoLine, out = process.stdout } = options
  const text = [
    `$ ${r.command} ${r.args.join(' ')}`,
    `# exit=${String(r.code)} signal=${String(r.signal)} error=${String(r.error ?? 'none')} seconds=${String(r.seconds)}`,
    '--- stdout ---',
    r.stdout,
    '--- stderr ---',
    r.stderr,
  ].join('\n')
  out.write(`  [${label}] exit=${String(r.code)} ${tail(r.stdout + r.stderr, 3)}\n`)
  // A FAILED command contributes its bounded key lines to this transcript (see
  // failureEchoLines for the whole reasoning: the unbounded version of this
  // block is what destroyed the 2d3e9c76 census). Green commands write nothing.
  for (const line of failureEchoLines(label, r, transcriptDir !== null)) {
    if (!echo(line)) break
  }
  if (transcriptDir === null) return null
  const written = transcriptPath(transcriptDir, label)
  writeFileSync(written, `${text}\n`)
  return written
}

/**
 * The lines a failed capture contributes to the gate's own transcript. PURE on
 * purpose — no I/O — so the bounds above are provable by `--self-test` without
 * a pipe to flood. Returns [] for anything that did not fail.
 */
export function failureEchoLines(label, r, transcriptsEnabled) {
  const failed = r.code !== 0 || (r.error !== null && r.error !== undefined)
  if (!failed) return []
  const pointer = transcriptsEnabled
    ? `${ECHO_MARK}full capture: census-transcripts/${transcriptFileName(label)}.txt (artifact census-runtime-transcripts-<run>)`
    : `${ECHO_MARK}full capture: transcripts not enabled; rerun with --transcript-dir for the complete capture`
  const note = (dropped) => `${ECHO_MARK}echo capped: ${String(dropped)} matched line(s) not echoed (line/byte caps)`
  const all = `${String(r.stdout)}\n${String(r.stderr)}`.split('\n').filter((l) => ECHO_PATTERN.test(l))
  // When there are more matches than the bound, keep BOTH ends: a flood in the
  // middle must not be able to hide the scene printed just before the failure,
  // and the first one is what usually names the leg that broke.
  const head = Math.ceil(ECHO_LINE_LIMIT / 2)
  const tailN = Math.floor(ECHO_LINE_LIMIT / 2)
  const hits = all.length <= ECHO_LINE_LIMIT
    ? all
    : [...all.slice(0, head), ...all.slice(all.length - tailN)]
  const out = []
  let used = pointer.length + note(Math.max(all.length, 1)).length + 2
  for (const hit of hits) {
    const line = hit.length > ECHO_LINE_CAP ? `${hit.slice(0, ECHO_LINE_CAP)}…[line capped]` : hit
    const cost = line.length + ECHO_MARK.length + 1
    if (used + cost > ECHO_BYTE_CAP) break
    used += cost
    out.push(`${ECHO_MARK}${line}`)
  }
  const dropped = all.length - out.length
  if (dropped > 0) out.push(note(dropped))
  out.push(pointer)
  return out
}

/**
 * One echo line, written synchronously to fd 1. This is hardening, not the
 * diagnosis: what broke the 2d3e9c76 census was the SIZE of the burst (an
 * unbounded write truncating the very file CI grades — evidence §9), and the
 * bound in failureEchoLines is the fix. Synchronous per-line writes simply mean
 * that if a reader does disappear, it surfaces here at the transcription call
 * instead of as an async 'error' event on a stream nobody is listening to. Only
 * EPIPE/EOF are swallowed — a reader that hung up on a transcription line must
 * not be able to take the verdict down with it. Anything else rethrows, loudly.
 * Returns false once the reader is gone, so the caller stops echoing.
 */
export function writeEchoLine(line) {
  const buf = Buffer.from(`${line}\n`, 'utf8')
  let off = 0
  while (off < buf.length) {
    let n
    try {
      n = writeSync(1, buf, off)
    } catch (err) {
      const code = String(err?.code ?? '')
      if (code === 'EPIPE' || code === 'EOF') return false
      throw err
    }
    if (n <= 0) return false
    off += n
  }
  return true
}

/**
 * Last-resort guard for the gate's OTHER writes: a reader that disappears
 * mid-run may not crash the process before it states its verdict. EPIPE/EOF
 * only — any other stream error still propagates — and losing a write is never
 * silent in CI: the workflow re-grades the transcript by the missing-token rule
 * (.github/workflows/census-runtime.yml:311-316 — `if: always()` and
 * `set -euo pipefail` wrapping `--check-transcript`, whose exit code is the
 * `--check-transcript` branch below, `return checked.verdict === 'pass' ? 0 : 1`
 * (at :1305-1309 as this comment lands; the anchor is that return, the line number
 * drifts with any future comment edit), and a non-zero step makes the whole job
 * non-zero — census 330's red job is that guarantee WORKING, not a gap in it), so
 * a transcript whose verdict got lost fails as `missing-token` rather than passing
 * quietly. Grading itself happens before any of these writes.
 */
export function guardStdout(stream) {
  stream.on('error', (err) => {
    const code = String(err?.code ?? '')
    if (code === 'EPIPE' || code === 'EOF') return
    throw err
  })
  return stream
}

// ──────────────────────────────────────────────────────────────────────────── baselines ──────

/** Read a `#`-commentable, one-identity-per-line baseline file. */
function readLineBaseline(path) {
  const abs = resolve(REPO_ROOT, path)
  if (!existsSync(abs)) throw new Error(`baseline file missing: ${path}`)
  return readFileSync(abs, 'utf8')
    .split('\n')
    .map((l) => l.replace(/\r$/, ''))
    .filter((l) => l.trim().length > 0 && !l.startsWith('#'))
    .sort()
}

/**
 * Parse the published nine-root baseline (`…/population-baseline/nine-root-2b1099d7.md`, the
 * pointer of record since 2026-10-18; tolerance section byte-identical to its 319a60d7 and
 * 2162f6a7 predecessors) into
 * `scripts/fail-set.mjs` identity grammar. It parses the COMMITTED document rather than reading
 * a second machine copy because a second copy is a second source of truth, and this file's own
 * subject is what happens to gates whose sources of truth drift.
 *
 * The document's shape (verified against it, and against the closure lane's derived
 * `baseline-2162f6a7.ids.txt`, which this parser reproduces byte-for-byte):
 *   `## titled reds (file > full name), sorted:` then one `<file> > <full name>` per line,
 *   `## collection-error files …:` then one `<file>` per line.
 * An empty parse is a REFUSAL, never a clean baseline: a parser that silently returns the empty
 * set would turn a renamed section heading into "nothing is failing, merge it".
 */
/**
 * Which load families does the baseline document itself name?
 *
 * Tolerance has to come from the document, not from this script: an exemption list maintained by
 * the gate's author is the thing the gate is arguing against (see the header), and it went wrong
 * in the first hour here — the first draft named only `p6t1-parallel.test.ts` and a full run then
 * went red on a second load-sensitive leg the document never mentions.
 *
 * The prose is everything OUTSIDE the two identity sections. That distinction carries weight: an
 * identity listed in the debt section is disclosed DEBT, not an excusable family, so reading the
 * identity list as a family list would excuse every baseline red at once.
 */
export function parseLoadFamilies(md) {
  const families = new Set()
  let section = null
  for (const raw of String(md).split('\n')) {
    const line = raw.trim()
    // The RETIREMENT section is an identity list too (one `<file> > <name>` line per discharged
    // red): reading it as prose would turn every file whose debt was just REPAIRED into a load
    // family and grant it the re-sample excuse — the opposite of what retiring it means.
    if (/^##\s+titled reds/.test(line) || /^##\s+collection-error files/.test(line) || /^##\s+retirement\b/i.test(line)) {
      section = 'identity'
      continue
    }
    if (/^##\s/.test(line)) section = null
    if (section === 'identity') continue
    // `packages/runtime/test/x.test.ts` written out, or the short form the baseline actually uses
    // ("the p6t1-parallel family"), which is matched as a stem and then substring-matched against
    // ids — so a family moves file and still stays disclosed.
    for (const m of line.matchAll(/(?:packages|dev|tests)\/[^\s`'(),]+\.test\.ts/g)) families.add(m[0])
    for (const m of line.matchAll(/\b([a-z][a-z0-9]*(?:-[a-z0-9]+)+)\s+(?:load\s+)?(?:flake\s+)?family\b/gi)) families.add(m[1])
  }
  return [...families].sort()
}

export function parsePopulationBaseline(md, { readPredecessor = readSiblingBaseline } = {}) {
  const lines = md.split('\n').map((l) => l.replace(/\r$/, ''))
  const titled = []
  const collection = []
  let section = null
  let sawTitledHeader = false
  let sawCollectionHeader = false
  // The RETIRED-TO-EMPTY sentinel. Why it exists at all: the emptiness guard below refuses a
  // baseline with no identity, because "no identity" was indistinguishable from "the sections were
  // renamed away". That refusal is right, and it is also why a tree that REPAIRED every tolerated
  // red could not be expressed — the same state-space problem the collection-error zero had, one
  // step further along. The sentinel is the document stating the zero ON PURPOSE, and it is bound
  // to the retirement it rests on: the count it declares must equal the identities the retirement
  // table lists, and that table's identity set must equal the PREDECESSOR baseline's titled set.
  // A zero with no sentinel still refuses; a sentinel over a non-empty list still refuses; a
  // retirement table that does not equal its predecessor still refuses.
  let sentinel = null
  const retirements = []
  let sectionIsRetirement = false
  for (const raw of lines) {
    const line = raw.trim()
    if (/^##\s+titled reds/.test(line)) {
      section = 'titled'
      sawTitledHeader = true
      continue
    }
    if (/^##\s+collection-error files/.test(line)) {
      section = 'collection'
      sawCollectionHeader = true
      sectionIsRetirement = false
      continue
    }
    if (/^##\s+retirement\b/i.test(line)) {
      section = null
      sectionIsRetirement = true
      continue
    }
    // Any OTHER level-2 heading closes the identity sections. Without this the baseline's own
    // `## PUBLISHED CORRECTION (…)` prose would be read as identity lines: that document ends
    // with three paragraphs about a load flake, and a parser that kept consuming would throw on
    // them (right answer, wrong reason) the moment someone writes a path-shaped word there.
    if (/^##\s/.test(line)) {
      section = null
      sectionIsRetirement = false
      continue
    }
    // A single `#` line is a comment INSIDE a section (the baseline annotates its own totals
    // that way), so it must not end the section. The sentinel is one of those comment lines: it
    // lives in the titled-reds section because that is the set it reduces.
    if (line.startsWith('#')) {
      const m = /^#\s*RETIRED-TO-EMPTY:\s*(\d+)\s+titled reds?\s+retired\s+against\s+predecessor\s+(\S+)\s*$/.exec(line)
      if (m !== null) {
        if (sentinel !== null) {
          throw new Error(`population baseline: more than one RETIRED-TO-EMPTY sentinel (${JSON.stringify(sentinel)}, ${JSON.stringify({ count: Number(m[1]), predecessor: m[2] })}) — one retirement claim per document`)
        }
        sentinel = { count: Number(m[1]), predecessor: m[2] }
      }
      continue
    }
    if (line === '') continue
    if (sectionIsRetirement) {
      // The retirement table is prose PLUS one machine line per retired identity, in the SAME
      // `<file> > <full name>` grammar the identity sections use — so the binding check below is a
      // set comparison between two things a machine parses, never a count read off prose.
      const cut = line.indexOf(' > ')
      if (cut > 0) {
        const file = line.slice(0, cut)
        const name = line.slice(cut + 3)
        if (!file.includes('/') || !file.endsWith('.test.ts') || name === '') {
          throw new Error(`population baseline: unparseable retirement line: ${line}`)
        }
        retirements.push(`TEST ${file}::${name}`)
      }
      continue
    }
    if (section === 'titled') {
      const cut = line.indexOf(' > ')
      const file = cut > 0 ? line.slice(0, cut) : ''
      const name = cut > 0 ? line.slice(cut + 3) : ''
      // A malformed line must not be skipped quietly: skipping it is how an identity escapes
      // the baseline and reappears as a NEW red on someone else's run.
      if (!file.includes('/') || !file.endsWith('.test.ts') || name === '') {
        throw new Error(`population baseline: unparseable titled-red line: ${line}`)
      }
      titled.push(`TEST ${file}::${name}`)
    }
    else if (section === 'collection') {
      if (!line.includes('/') || !line.endsWith('.test.ts')) {
        throw new Error(`population baseline: unparseable collection-error line: ${line}`)
      }
      collection.push(`FILE ${line}::COLLECTION-OR-UNHANDLED`)
    }
  }
  // Emptiness is the ABSENCE OF IDENTITY SECTIONS, or of every identity -- it is NOT "one of the
  // two kinds happens to be empty". This read `titled.length === 0 || collection.length === 0`, so a
  // tree that had REPAIRED every collection-error file could not be expressed: reality moved past the
  // guard's state space and the guard fired on good news (measured 2026-10-08, right after PR #205
  // closed the last three, when the restated baseline parsed 10 titled / 0 collection and REFUSED).
  // A guard that cannot say "there is nothing of kind B left" is no safer than no guard at all -- it
  // only trains people to distrust a RED. The hazard this guard was written against (a renamed
  // section heading silently reading as an empty debt list) is refused explicitly below.
  if (!sawTitledHeader || !sawCollectionHeader) {
    throw new Error(
      `population baseline: identity sections not found (titled-reds header ` +
        `${sawTitledHeader ? 'seen' : 'MISSING'}, collection-error header ` +
        `${sawCollectionHeader ? 'seen' : 'MISSING'}) — a renamed heading would otherwise be read as ` +
        `an empty debt list and merged`,
    )
  }
  if (titled.length === 0 && collection.length === 0) {
    // ZERO IS EXPRESSIBLE ONLY AS A DECLARED RETIREMENT. The sentinel says the document means it;
    // the count and the predecessor say which debt it claims to have discharged. Every one of the
    // three must agree with the document's own retirement table, so an emptied baseline cannot be
    // produced by deleting nine lines and adding one.
    if (sentinel === null) {
      throw new Error(
        `population baseline: parsed 0 titled reds and 0 collection files with NO RETIRED-TO-EMPTY ` +
          `sentinel — a baseline with no identity at all is a changed document shape, not an empty ` +
          `debt list, and this leg refuses rather than pass. To retire every tolerated identity, ` +
          `state it: "# RETIRED-TO-EMPTY: <n> titled reds retired against predecessor <id>" plus a ` +
          `retirement section listing the <n> identities`,
      )
    }
    if (retirements.length === 0) {
      throw new Error(
        `population baseline: the RETIRED-TO-EMPTY sentinel claims ${String(sentinel.count)} retired ` +
          `titled red(s) but the document lists no retirement section — the count is unbacked`,
      )
    }
    const retired = [...new Set(retirements)].sort()
    if (retired.length !== sentinel.count) {
      throw new Error(
        `population baseline: the RETIRED-TO-EMPTY sentinel claims ${String(sentinel.count)} retired ` +
          `titled red(s) but the retirement table lists ${String(retired.length)} distinct identit(ies) ` +
          `— the count and the table disagree`,
      )
    }
    // BOUND TO THE PREDECESSOR. The sentinel's count is a claim the document makes about itself;
    // this is the claim against the baseline it names. The retirement table must EQUAL the
    // predecessor's tolerated set: fewer is a silent deletion (the failure the identity diff exists
    // to catch, moved into the baseline), more is invented debt. The predecessor must itself be a
    // non-empty baseline — a chain of emptied documents vouching for each other proves nothing.
    let predecessorMd
    try {
      predecessorMd = readPredecessor(sentinel.predecessor)
    }
    catch (error) {
      throw new Error(
        `population baseline: the RETIRED-TO-EMPTY sentinel names predecessor ${sentinel.predecessor}, ` +
          `which cannot be read (${error instanceof Error ? error.message : String(error)}) — a retirement ` +
          `against a baseline nobody can open is unbacked`,
      )
    }
    const before = parsePopulationBaseline(predecessorMd, { readPredecessor: () => {
      throw new Error('a predecessor may not itself be an emptied baseline')
    } }).ids
    const missing = before.filter((id) => !retired.includes(id))
    const invented = retired.filter((id) => !before.includes(id))
    if (missing.length > 0 || invented.length > 0) {
      throw new Error(
        `population baseline: the retirement table does not equal the tolerated set of predecessor ` +
          `${sentinel.predecessor}: ${String(missing.length)} tolerated identit(ies) NOT accounted for` +
          `${missing.length > 0 ? ` (${missing.slice(0, 3).join(' ;; ')})` : ''}, ${String(invented.length)} ` +
          `listed identit(ies) never tolerated${invented.length > 0 ? ` (${invented.slice(0, 3).join(' ;; ')})` : ''} ` +
          `— an emptied baseline must name the whole set it discharged, line by line`,
      )
    }
    return {
      ids: [],
      titledCount: 0,
      collectionCount: 0,
      retiredToEmpty: { count: sentinel.count, predecessor: sentinel.predecessor, ids: retired },
      declaredTotals: lastDeclaredTotals(md),
      loadFamilies: parseLoadFamilies(md),
      flakyFamilyDisclosed: parseLoadFamilies(md).length > 0,
    }
  }
  if (sentinel !== null) {
    throw new Error(
      `population baseline: a RETIRED-TO-EMPTY sentinel is present while ${String(titled.length + collection.length)} ` +
        `identit(ies) are still tolerated — an emptying claim stays in the document only while the ` +
        `tolerance is actually empty; remove the stale sentinel or finish the retirement`,
    )
  }
  return {
    ids: [...new Set([...titled, ...collection])].sort(),
    titledCount: new Set(titled).size,
    collectionCount: new Set(collection).size,
    // The tolerance's authority is the document's own prose (see the header). No prose, no excuse.
    loadFamilies: parseLoadFamilies(md),
    flakyFamilyDisclosed: parseLoadFamilies(md).length > 0,
    // The document states its totals three times as it moved (500/6262 in the header, 502/6277
    // re-confirmed, 505/6285 after PR #191). The LAST one in document order is the current
    // disclosure, and it is CONTEXT ONLY: the totals it names are the ones the corpus had, and a
    // census whose file/leg counts differ from it is not a different result. Parsed so the leg
    // can SAY "counts moved, set did not" instead of a reader having to notice it.
    declaredTotals: lastDeclaredTotals(md),
  }
}

/**
 * The default predecessor reader: a baseline id names its sibling document in the population
 * baseline directory (`nine-root-<id>.md`), the same naming every restatement in the lineage uses.
 */
function readSiblingBaseline(id) {
  if (!/^[0-9a-z][0-9a-z-]*$/.test(String(id))) throw new Error(`not a baseline id: ${String(id)}`)
  return readFileSync(resolve(REPO_ROOT, 'dev/agent-workflow/evidence/a4-pr7/population-baseline', `nine-root-${String(id)}.md`), 'utf8')
}

/** `502 files / 6277 legs`, `505 files / 6285 legs`, `files 500 | registered legs 6262`. */
function lastDeclaredTotals(md) {
  const patterns = [
    /(\d+)\s+files?\s*\/\s*(\d+)\s+(?:registered\s+)?legs?/g,
    /files\s+(\d+)\s*\|\s*registered legs\s+(\d+)/g,
  ]
  // Highest character offset across BOTH shapes, not "the last match of the last pattern": the
  // document states its oldest total (500/6262) on its third line and its newest (505/6285) in
  // its closing paragraph, and the two use different spellings. Picking by pattern order returns
  // the oldest figure and then reports the newest corpus as if it had moved.
  let found = null
  for (const re of patterns) {
    for (const m of md.matchAll(re)) {
      const at = m.index ?? 0
      if (found === null || at > found.at) found = { files: Number(m[1]), legs: Number(m[2]), at }
    }
  }
  return found === null ? null : { files: found.files, legs: found.legs }
}

// ─────────────────────────────────────────────────────────────────── census comparison (pure) ──

/**
 * Compare a captured census against the published baseline. Pure: it takes identity arrays, so
 * `--self-test` and a re-grade of a stored vitest JSON (`--census-json`) reach the same code a
 * live run does. Returns classes, not a boolean, because the classes are what a reader needs:
 * `NEW` and `ESCALATION` are different sentences even though both are `fail`.
 */
export function compareCensus(baselineIds, currentIds, totals = {}) {
  const baseline = [...new Set(baselineIds)].sort()
  const current = [...new Set(currentIds)].sort()
  const baseSet = new Set(baseline)
  const curSet = new Set(current)
  const added = current.filter((id) => !baseSet.has(id))
  const resolved = baseline.filter((id) => !curSet.has(id))

  // ESCALATION: for a file whose titled reds all vanished, a new collection-error identity on
  // that same file means the leg stopped being reported at all. The baseline says it directly:
  // "a red that resolves into one of these is an ESCALATION, not a fix".
  const filesOf = (ids) => {
    const m = new Map()
    for (const id of ids) {
      const file = id.split('::')[0].replace(/^(TEST|FILE)\s+/, '')
      if (!m.has(file)) m.set(file, [])
      m.get(file).push(id)
    }
    return m
  }
  const baseByFile = filesOf(baseline)
  const escalations = []
  for (const id of added) {
    if (!id.startsWith('FILE ')) continue
    const file = id.split('::')[0].slice('FILE '.length)
    const baseTitled = (baseByFile.get(file) ?? []).filter((x) => x.startsWith('TEST '))
    const stillTitled = baseTitled.filter((x) => curSet.has(x))
    if (baseTitled.length > 0 && stillTitled.length === 0) {
      escalations.push(`${file}: ${String(baseTitled.length)} titled red(s) vanished and the file ` +
        `now reports a collection error — a leg that disappeared into an uncollectable file is an ` +
        `escalation, not a decrease`)
    }
  }
  const newReds = added.filter((id) => id.startsWith('TEST '))
  const newCollections = added.filter(
    (id) => id.startsWith('FILE ') && !escalations.some((e) => id.includes(e.split(':')[0])),
  )
  const setIdentical = added.length === 0 && resolved.length === 0
  const countsMoved = totals.moved === true
  return {
    verdict: added.length > 0 ? 'fail' : 'pass',
    setIdentical,
    countsMoved,
    added,
    newReds,
    newCollections,
    escalations,
    resolved,
    baseline,
    current,
    totals,
  }
}

/**
 * The sentence about counts, and it has to know whether the set moved before it opens its mouth.
 *
 * The first draft printed "COUNTS MOVED, SET DID NOT" whenever the counts differed from the
 * baseline document's own figures — and RED control D, which makes a red vanish into a collection
 * error, caught it saying exactly that on a run whose identity set HAD changed while naming an
 * escalation in the same line. A verdict channel that contradicts itself two clauses later is worse
 * than one that says nothing, because the reader has to guess which clause to believe.
 */
/**
 * A filename-safe UTC stamp for evidence files, e.g. `20261008T132031Z`.
 *
 * Evidence named after `process.pid` alone is evidence waiting to be overwritten: every tool call in
 * this environment runs in its own PID namespace, so pids are REUSED across runs, and a census run
 * started later can land on the pid of an earlier one and replace its comparison sidecar. That is not
 * hypothetical — two sidecars from this lane's own runs collided that way. The stamp makes each run's
 * artifacts addressable for as long as the directory lives.
 */
export function evidenceStamp(iso) {
  return String(iso).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace(/\+.*$/, 'Z')
}

/**
 * WHERE THE CENSUS WRITES, split by what may be committed.
 *
 * The comparison sidecar (~2 KB, cited by path on the leg line) stays in the tracked
 * `CENSUS_SIDECAR_REL`. The raw vitest captures (~3.8 MB each) and the load-family
 * re-samples go to the gitignored `CENSUS_CAPTURE_REL`. They used to share the sidecar's
 * directory, under names one `git add census-*` away from the sidecars: PR #396 untracked
 * nine of them (32 MB) and three lanes re-committed 6–8 each within a day, with a prose
 * rule (scratch/UNTRACKED-SCRATCH.md) as the only safeguard. The basenames are unchanged,
 * so `scripts/eb3-evidence-guard.mjs` still recognises one that is copied back by hand.
 */
export const CENSUS_SIDECAR_REL = 'dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch'
export const CENSUS_CAPTURE_REL = '.artifacts/census'

export function censusCapturePath(root, stamp, pid, n) {
  return join(root, CENSUS_CAPTURE_REL, `census-${stamp}-${String(pid)}-${String(n)}.json`)
}

export function censusResamplePath(root, pid, file, k) {
  return join(root, CENSUS_CAPTURE_REL, `resample-${String(pid)}-${file.replace(/[^a-zA-Z0-9]/g, '_')}-${String(k)}.json`)
}

export function countsSentence(totals, setIdentical) {
  if (totals === null || !totals.moved || totals.declared == null) return ''
  const counts = `${String(totals.captured)} vs the baseline document's own ${String(totals.declared.files)} / ${String(totals.declared.legs)}`
  return setIdentical
    ? `COUNTS MOVED, SET DID NOT — ${counts}; the counts are context and the identity set is the verdict`
    : `COUNTS ALSO MOVED (${counts}) — and the identity set moved too, so the set, not the counts, is what this verdict is drawn from`
}

// ────────────────────────────────────────────────────────────────────────── fence comparison ──

/**
 * Parse the blueprint fence's report into the gate's own vocabulary. The rules are the ones
 * `packages/testkit/test/a4p7-merge-gate.test.ts` already enforces inside the suite, applied
 * here to the CLI run so the outer entry point is not lazier than the inner one: no `RESULT`
 * line is a refusal, `RESULT not-run` is a refusal, a verdict line that contradicts its own
 * counts is a failure, and a clean claim over a zero-file universe is a refusal.
 */
export function classifyFenceReport(stdout) {
  const text = String(stdout)
  const lines = text.split('\n')
  const results = lines.filter((l) => l.startsWith('RESULT '))
  // Counts and universe are parsed FIRST and carried into every return, including the refusals:
  // a reader of a failed leg needs to see what the fence actually reported, and a test that wants
  // to distinguish "parsed 3 dirty files and disagreed" from "parsed nothing and defaulted" can
  // only do that if both are visible. The `m` flag is load-bearing — without it `^RESULT dirty(`
  // can only match at offset 0, and every real report begins with `scanned-in-scope:`, so the
  // counts would silently parse as null and the contradiction check below would fire on its own
  // -1 default: a right answer for the wrong reason, which is the failure class this file exists
  // to remove.
  const count = (name) => {
    const m = new RegExp(`^RESULT ${name}\\((\\d+) files?, (\\d+) sites?\\)`, 'm').exec(text)
    return m === null ? null : { files: Number(m[1]), sites: Number(m[2]) }
  }
  const seen = {
    scanned: Number(/scanned-in-scope: (\d+) tracked files/.exec(text)?.[1] ?? '0'),
    dirty: count('dirty'),
    unknown: count('unknown'),
  }
  if (results.length === 0) {
    return { ...seen, verdict: 'fail', reason: 'the fence printed no RESULT line at all; silence is not a clean tree' }
  }
  const notRun = results.find((l) => l.startsWith('RESULT not-run'))
  if (notRun !== undefined) {
    return { ...seen, verdict: 'fail', reason: `the fence refused: ${notRun}` }
  }
  if (seen.scanned === 0) {
    return { ...seen, verdict: 'fail', reason: 'the fence reported a zero-file universe; a verdict with no stated universe cannot be reviewed' }
  }
  const verdictLine = results.find((l) => l.includes('verdict')) ?? ''
  const claimsClean = /verdict:\s*clean/.test(verdictLine)
  if (claimsClean && ((seen.dirty?.files ?? -1) !== 0 || (seen.unknown?.files ?? -1) !== 0)) {
    return {
      ...seen,
      verdict: 'fail',
      reason: `the fence says clean while reporting dirty(${String(seen.dirty?.files)}) / unknown(${String(seen.unknown?.files)}): ${verdictLine}`,
    }
  }
  const identities = lines.filter((l) => /^(OFFENDING|UNKNOWN)\s/.test(l)).sort()
  const enumerated = identities.length
  if (!claimsClean && enumerated < Math.max(seen.dirty?.files ?? 0, 0)) {
    return {
      ...seen,
      verdict: 'fail',
      reason: `the fence reported ${String(seen.dirty?.files)} dirty file(s) but enumerated ${String(enumerated)} — a verdict without the offending set by path cannot be reviewed`,
    }
  }
  return {
    ...seen,
    verdict: 'ran',
    identities,
    claimsClean,
    verdictLine,
  }
}

// ───────────────────────────────────────────────────────────────────── transcript checker ─────

/**
 * Grade a captured transcript by the rule the whole file exists for: **no token ⇒ fail.**
 * Also refuses a transcript that ends mid-leg: a leg that started and never printed its verdict
 * is a killed run, and a killed run is not a pass with less evidence attached.
 */
export function checkTranscript(text) {
  const s = String(text)
  const legs = [...s.matchAll(/^DSH-CI-LEG leg=(\S+) verdict=(\S+)/gm)].map((m) => ({
    leg: m[1],
    verdict: m[2],
  }))
  const finals = [...s.matchAll(/^DSH-CI-VERDICT (pass|fail)\b(.*)$/gm)]
  if (finals.length === 0) {
    return {
      verdict: 'fail',
      klass: 'missing-token',
      reason: `no DSH-CI-VERDICT token in the transcript (${String(legs.length)} leg line(s) seen) — a missing verdict is a failure, never "not run"`,
      legs,
    }
  }
  if (finals.length > 1) {
    return { verdict: 'fail', klass: 'duplicate-token', reason: `${String(finals.length)} DSH-CI-VERDICT lines; a run states one verdict`, legs }
  }
  const claimed = /legs=(\d+)/.exec(finals[0][2] ?? '')
  if (claimed !== null && Number(claimed[1]) !== legs.length) {
    return {
      verdict: 'fail',
      klass: 'truncated',
      reason: `the verdict claims ${claimed[1]} leg(s) but the transcript carries ${String(legs.length)} — the run stopped mid-leg`,
      legs,
    }
  }
  // Refusals must match in BOTH directions. A leg that refused without being declared is a
  // hidden skip; a token declaring a refusal that never refused is a token that lies. A
  // transcript from before this word existed carries neither field and is graded as before.
  const refusedLegs = legs.filter((l) => l.verdict === 'refused').map((l) => l.leg)
  const refusedClaim = /refusedlegs=(\S+)/.exec(finals[0][2] ?? '')
  const declaredRefused = refusedClaim !== null && refusedClaim[1] !== 'none' ? refusedClaim[1].split(',') : []
  const undeclared = refusedLegs.filter((l) => !declaredRefused.includes(l))
  if (undeclared.length > 0) {
    return {
      verdict: 'fail',
      klass: 'undeclared-refusal',
      reason: `leg(s) ${undeclared.join(',')} report refused while the token declares refusedlegs=${declaredRefused.join(',') || 'none'} — a refusal has to be written into the invocation, not discovered afterwards`,
      legs,
    }
  }
  const phantom = declaredRefused.filter((l) => !refusedLegs.includes(l))
  if (phantom.length > 0) {
    return {
      verdict: 'fail',
      klass: 'token-legs-disagree',
      reason: `the token declares refusedlegs=${declaredRefused.join(',')} but no leg line refused for ${phantom.join(',')} — a declared refusal that did not refuse is a token that lies`,
      legs,
    }
  }
  const fails = legs.filter((l) => l.verdict === 'fail').map((l) => l.leg)
  const finalVerdict = finals[0][1]
  if (finalVerdict === 'fail' && fails.length === 0) {
    return { verdict: 'fail', klass: 'token-legs-disagree', reason: 'the final verdict is fail but no leg line says fail — the token and its legs disagree', legs }
  }
  if (finalVerdict === 'pass' && fails.length > 0) {
    return { verdict: 'fail', klass: 'token-legs-disagree', reason: `the final verdict is pass while leg(s) ${fails.join(',')} report fail`, legs }
  }
  // A transcript of a RED run is graded `fail` with exit 1 — CI must fail when the gate failed —
  // but it gets its own class, because "the gate refused this tree" and "the transcript cannot be
  // trusted" are different sentences and a reader who conflates them will either ignore red runs or
  // chase phantom instrument faults.
  if (finalVerdict === 'fail') {
    return { verdict: 'fail', klass: 'red-run', reason: `the gate ran and refused: ${fails.join(',')} reported fail`, legs }
  }
  return { verdict: finalVerdict, klass: 'ok', reason: `${String(legs.length)} leg(s), final token ${finalVerdict}`, legs }
}

// ───────────────────────────────────────────────────────────────────────────────── legs ───────

/**
 * Every leg returns `{verdict, detail}` with verdict ∈ pass|fail|skip. A leg NEVER throws to
 * signal a problem: an uncaught throw would end the run before the final token, and per the
 * first rule that is a fail with extra steps — which is still correct, but by accident rather
 * than by design. Throwing is reserved for "this gate cannot grade anything" (a missing
 * baseline file), which the harness turns into `fail` with the reason.
 */
/**
 * R-STATE-HOME-1 (USER-RULING-20261031 §2 via
 * `docs/plans/memo/unified-baseline-alpha5-20261025/state-home/PRODUCTION-HOME-DESIGN.md` (c)):
 * the production default is the DEFAULT (ABSENT `testHomeGuard` = production
 * arm), so the ONLY thing keeping a test World on the shipped guard-ON home
 * law is the explicit `testHomeGuard: true` set at the same row-config choke
 * point that sets `agentStateEnabled: true`. A kit row that forgets the flag
 * silently moves its World onto the production arm — where homes that MUST be
 * refused for tests (the operator's live `~/.dsh` included) are accepted,
 * i.e. the TEST_METHODS red line, quietly. Pure-static shape check, no
 * parse, no spawn: a file under `tests/world-factory/` that carries a plane
 * config (`teamToolPlane`) and TRUE-sets `agentStateEnabled` must TRUE-set
 * `testHomeGuard` in the same file (`: true` or `= true`; `=== true`
 * comparisons never count as a set). Violations name `file:line` so the fix
 * is one edit. `files` is a list of `{rel, text}`; exported pure for tests
 * and evidence demos.
 */
export function checkKitHomeGuard(files) {
  const LAW = 'sets agentStateEnabled true but the file never true-sets testHomeGuard — a test World must ride the guard-ON home law (PRODUCTION-HOME-DESIGN (c)); fix: set testHomeGuard: true beside the enablement'
  const violations = []
  for (const { rel, text } of files) {
    if (!text.includes('teamToolPlane')) continue
    const enable = text.match(/^.*\bagentStateEnabled\s*[:=](?!=)\s*true\b.*$/m)
    if (enable === null) continue
    if (/\btestHomeGuard\s*[:=](?!=)\s*true\b/.test(text)) continue
    const line = text.slice(0, enable.index).split('\n').length
    violations.push(`${rel}:${String(line)} ${LAW}`)
  }
  return violations
}

// ──────────────────────────────────────── TINF M5: the PLAN-DRIVEN census execution ──────────────

/**
 * The census leg's plan mode: build the plan from the collection authority, verify it, produce the
 * real build identity, execute every planned task (one capture at a time), write per-task results
 * with identity + evidence, aggregate, and emit the SAME `DSH-CI-LEG` / `DSH-CI-VERDICT` channel the
 * transcript re-grade step parses.
 *
 * WHAT IT DOES NOT DO, ON PURPOSE.
 *   - It does not spawn one vitest process per task: the census invocation has no file filter, so a
 *     per-task spawn would run the WHOLE population 22 times. One invocation per capture is what the
 *     legacy path did; the plan decides the TASK SET which is graded from those invocations.
 *   - It does not fall back to legacy. Every refusal is a RED census whose detail starts with the
 *     named code, because a silent fallback makes "the plan ran" unmeasurable — the exact failure
 *     this milestone exists to remove.
 *   - It does not grade a suite: the M4 aggregator does, and this function only reports its verdict.
 *
 * `ctx` dependencies (all produced by main()): censusCaptures, censusShards, censusDryRun,
 * censusBuildStamp, censusTestTimeout, timing, capture, transcriptDir, stamp.
 */
export function censusPlanLeg(ctx) {
  // `repoRoot` is an injection point for the host-free tests (a tmp tree that must REFUSE);
  // production never passes it, so the census always grades the checkout it lives in.
  const root = ctx.repoRoot ?? REPO_ROOT
  const dryRun = ctx.censusDryRun ?? null
  const shardCount = ctx.censusShards ?? 1
  const workDir = ctx.transcriptDir ?? resolve(root, CENSUS_CAPTURE_REL)
  // Where the shards + evidence artifacts go. They live BESIDE THE TRANSCRIPT when one is given
  // (`--transcript-dir`, which CI always passes), so the evidence chain travels with the uploaded
  // transcript and the checkout stays untouched; only a run with no transcript dir falls back to the
  // gitignored artifact directory. `ctx.shardDir` is a test seam (never set in production).
  const shardDir =
    ctx.shardDir ?? (ctx.transcriptDir ? resolve(ctx.transcriptDir, 'plan') : resolve(root, CENSUS_CAPTURE_REL, 'plan'))
  let plan = null
  let buildDigest = null
  const captureLines = []

  const refusePlan = (code, detail) => {
    const flat = String(detail).replace(/\s+/g, ' ').trim()
    process.stdout.write(`DSH-CENSUS-REFUSED code=${code} detail=${flat.slice(0, 400)}\n`)
    process.stdout.write(
      `DSH-CENSUS-SUMMARY verdict=REFUSED codes=${code} expected=${String(plan?.tasks?.length ?? 0)} observed=0` +
        `${plan === null ? '' : ` plan=${String(plan.identity.plan_digest)}`}\n`,
    )
    return { verdict: 'fail', detail: `REFUSED ${code}: ${flat}` }
  }

  // 1. The plan, derived from the collection authority. No hardcoded roots, no captured count.
  const built = ctx.timing.time('census-plan', 'repo', () => {
    const roots = deriveRoots({ cwd: root })
    if (!roots.ok) return { ok: false, code: roots.code, detail: roots.detail }
    // The identity is the CHECKOUT's tree, always. `EB3_MERGE_TREE` (when a caller exports it) is a
    // claim about which tree this run is supposed to be grading; it is compared against the real
    // tree, never substituted for it. The first draft used it as the identity AND as the comparison
    // value, so `PLAN_MERGE_TREE_MISMATCH` could never fire — a guard that could not fail.
    const mergeTree = gitTreeSha(root)
    const claimedTree = process.env.EB3_MERGE_TREE ?? null
    return { ok: true, roots, mergeTree, claimedTree }
  })
  if (!built.ok) return refusePlan(built.code, built.detail)
  if (built.claimedTree !== null && built.claimedTree !== built.mergeTree) {
    return refusePlan(
      'PLAN_MERGE_TREE_MISMATCH',
      `EB3_MERGE_TREE claims ${built.claimedTree} but this checkout's tree is ${built.mergeTree} — grading one tree under another tree's name is the mixed-tree failure TINF-13 names`,
    )
  }

  // 2. The build identity. A real digest of real bytes, or a named refusal — never a placeholder.
  const explicitStamp = ctx.censusBuildStamp ?? null
  const stampOut = join(workDir, 'product-build.json')
  mkdirSync(workDir, { recursive: true })
  const stamp = resolveBuildStamp({
    cwd: root,
    merge_tree: built.mergeTree,
    catalog_digest: built.roots.catalog_digest,
    stampPath: explicitStamp,
    outPath: explicitStamp === null ? stampOut : null,
  })
  if (!stamp.ok) return refusePlan(stamp.code, stamp.detail)
  buildDigest = stamp.stamp.digest
  process.stdout.write(
    `DSH-CENSUS-BUILD digest=${buildDigest} mode=${stamp.mode} files=${String(stamp.stamp.artifact_count)} ` +
      `bytes=${String(stamp.stamp.artifact_bytes)} built_at=${stamp.stamp.built_at} ` +
      `merge_tree=${stamp.stamp.merge_tree}${stamp.path === null ? '' : ` path=${stamp.path}`}\n`,
  )

  // 3. The plan, now carrying the build identity, and verified against a FRESH derivation.
  try {
    plan = buildPlan({
      roots: built.roots.roots,
      captures: ctx.censusCaptures,
      identity: {
        merge_tree_sha: built.mergeTree,
        host_sha: hostSha(),
        catalog_digest: built.roots.catalog_digest,
        build_digest: buildDigest,
      },
      testTimeout: ctx.censusTestTimeout,
      timings: null,
      rootsDropped: built.roots.roots_dropped ?? [],
    })
  } catch (e) {
    return refusePlan(e.code ?? 'PLAN_BUILD_FAILED', String(e && e.message ? e.message : e))
  }
  // The second, INDEPENDENT comparison: the claim against the plan's RECORDED identity. A plan whose
  // identity block was tampered with (or built from a different tree) fails here even if step 1
  // passed, because this reads the plan object rather than the checkout.
  if (built.claimedTree !== null && plan.identity.merge_tree_sha !== built.claimedTree) {
    return refusePlan(
      'PLAN_MERGE_TREE_MISMATCH',
      `the plan records merge_tree=${String(plan.identity.merge_tree_sha)} but EB3_MERGE_TREE claims ${built.claimedTree}`,
    )
  }
  const verified = ctx.timing.time('census-plan-verify', 'repo', () => verifyPlan(plan, { cwd: root }))
  if (!verified.ok) {
    return refusePlan(
      verified.codes[0] ?? 'PLAN_VERIFY_FAILED',
      `${verified.codes.join(',')}: ${verified.detail.join(' ;; ')}`,
    )
  }
  process.stdout.write(
    `DSH-CENSUS-PLAN verify=ok tasks=${String(plan.tasks.length)} roots=${String(plan.roots.length)} ` +
      `captures=${String(plan.captures)} plan=${String(plan.identity.plan_digest)} ` +
      `catalog=${String(plan.identity.catalog_digest)} build=${String(buildDigest)} ` +
      `merge_tree=${String(plan.identity.merge_tree_sha)} host=${String(plan.identity.host_sha)} ` +
      `est_unknown=${String(plan.timings.unknown_roots.length)}\n`,
  )
  // 3b. THE POPULATION BASELINE (F-02). The plan's per-root file lists are derived from the checkout;
  // the committed baseline is the reviewed statement of what that population used to be. A config
  // edit that drops a root/file (or swaps a file at an equal count) is POPULATION_SHRANK here, and
  // updating the baseline in the same PR is the visible review act. Growth is allowed.
  const baseline = readPopulationBaseline({ cwd: root })
  if (!baseline.ok) return refusePlan(baseline.code, baseline.detail)
  const population = checkPopulationBaseline({ roots: plan.roots, baseline: baseline.baseline, catalogDigest: plan.identity.catalog_digest })
  if (!population.ok) return refusePlan(population.code, population.detail)
  process.stdout.write(
    `DSH-CENSUS-POPULATION baseline=ok roots=${String(population.roots)} files=${String(population.file_count)} ` +
      `baseline_files=${String(baseline.baseline.file_count)} ` +
      `growth=${population.grew ? 'POPULATION_GREW' : 'none'} added=${String(population.added.length)}\n`,
  )
  if (population.grew) {
    process.stdout.write(`DSH-CENSUS-POPULATION-GREW added=${population.added.slice(0, 20).map((p) => JSON.stringify(p)).join(',')}${population.added.length > 20 ? ` (+${String(population.added.length - 20)} more)` : ''}\n`)
  }

  mkdirSync(shardDir, { recursive: true })

  // 4. Execute every planned task, one capture at a time. Root-level parallelism lives INSIDE the
  //    vitest process (M4 measured it); no per-root process sharding is invented here.
  const results = []
  // The real process facts (F-04). One shard artifact exists per shard, not per capture, so a
  // multi-capture inconsistency is collapsed to the first non-zero capture; production shard count
  // is 1, and the per-result `exit_code` keeps every capture's own value auditable.
  const processFacts = { exitCode: dryRun === null ? 0 : null, exitSignal: null, tolerance: null }
  for (let capture = 1; capture <= plan.captures; capture += 1) {
    const tasks = plan.tasks.filter((t) => t.capture === capture)
    if (tasks.length === 0) {
      // A plan with a capture that owns no task is not a plan this leg can execute; the aggregator
      // would refuse it later, but refusing BEFORE a spawn is the cheaper, clearer failure.
      return refusePlan('PLAN_CAPTURE_UNKNOWN', `capture ${String(capture)} owns no planned task`)
    }
    let derived
    let captureExit = null
    let reportRef = `recorded:${String(capture)}`
    // The bytes this capture's evidence artifact digests: the report the runner wrote (live) or the
    // recording that was replayed (dry run).
    let sourcePath = null
    if (dryRun !== null) {
      // OFFLINE DRY RUN: replay recorded bytes through the SAME derivation and the SAME aggregator.
      const resolved = resolveDryRunCapture(dryRun, capture)
      if (!resolved.ok) return refusePlan(resolved.code, resolved.detail)
      if (resolved.kind === 'replay') {
        const recording = readReplay(resolved.file)
        if (!recording.ok) return refusePlan(recording.code, recording.detail)
        derived = resultsFromReplay({ plan, capture, replay: recording.json, replayRef: resolved.file })
        sourcePath = resolved.file
      } else {
        const recording = readReport(resolved.file)
        if (!recording.ok) return refusePlan(recording.code, recording.detail)
        derived = resultsFromReport({ plan, capture, report: recording.json, reportRef: resolved.file, exitCode: null, mode: 'replay' })
        sourcePath = resolved.file
      }
    } else {
      if (capture === 1) {
        // The suite's own fault-injection scratch; stale state changes what the testkit lane sees.
        rmSync(resolve(root, 'packages/testkit/test/.tmp-fault'), { recursive: true, force: true })
      }
      // The command is the PLAN's command: `censusVitestArgv` is the same function the legacy leg
      // calls, so the first task of a capture carries exactly the invocation the census executes.
      // ONE field is rewritten — the JSON report path. The plan's path is deterministic
      // (`taskReportPath`), so a vitest crash before writing would leave the PREVIOUS run's report at
      // the graded path; the run-stamped path (plus the unlink below) makes "no report" a named
      // refusal instead of a stale PASS. Everything that decides WHAT runs comes from the plan.
      const jsonArg = tasks[0].runner.argv.find((a) => a.startsWith('--outputFile.json='))
      if (jsonArg === undefined) {
        return refusePlan('PLAN_RUNNER_NO_REPORT', `${tasks[0].task_id}: the plan's runner argv carries no --outputFile.json`)
      }
      const jsonPath = stampedReportPath({ stamp: ctx.stamp, pid: process.pid, capture })
      const argv = tasks[0].runner.argv.map((a) => (a.startsWith('--outputFile.json=') ? `--outputFile.json=${jsonPath}` : a))
      reportRef = jsonPath
      mkdirSync(resolve(root, dirname(jsonPath)), { recursive: true })
      rmSync(resolve(root, jsonPath), { force: true })
      // `ctx.runCommand` is a seam for the host-free tests (they inject a runner that writes a
      // report); production never sets it, so the census always spawns the real command.
      const spawn = ctx.runCommand ?? runCommand
      // `nine-roots` is the documented label for a capture row (tinf-timing.mjs header): the
      // invocation covers the whole population, which is exactly what the plan's task set grades.
      const run = ctx.timing.time('census-capture', 'nine-roots', () => spawn('pnpm', argv), { attempt: capture })
      ctx.capture(`census-capture-${String(capture)}`, run)
      if (run.error !== null) return refusePlan('CENSUS_SPAWN_FAILED', `vitest could not be spawned: ${run.error}`)
      captureExit = typeof run.code === 'number' ? run.code : null
      const reportAbs = resolve(root, jsonPath)
      if (!existsSync(reportAbs)) {
        return refusePlan(
          'CENSUS_REPORT_MISSING',
          `vitest exited ${String(run.code)} and wrote no JSON report to ${jsonPath}; a census with no report cannot be graded: ${tail(run.stdout + run.stderr, 10)}`,
        )
      }
      let report
      try {
        report = JSON.parse(readFileSync(reportAbs, 'utf8'))
      } catch (e) {
        return refusePlan('CENSUS_REPORT_UNREADABLE', `${jsonPath}: ${String(e && e.message ? e.message : e)}`)
      }
      // The SAME M3 census-root rows the legacy path records, so the first plan-mode run is
      // comparable with every published per-root window.
      try {
        for (const r of rowsFromVitestReport(report, { attempt: capture })) {
          ctx.timing.record({ phase: 'census-root', root: r.root, attempt: capture, startedAt: r.startedAt, durationMs: r.durationMs, status: r.status })
        }
      } catch (e) {
        ctx.timing.warn(`CENSUS_ROOT_DERIVATION_FAILED capture=${String(capture)}: ${String(e && e.message ? e.message : e)}`)
      }
      derived = resultsFromReport({ plan, capture, report, reportRef: jsonPath, exitCode: captureExit })
      sourcePath = resolve(root, jsonPath)
    }
    if (!derived.ok) return refusePlan(derived.code, derived.detail)
    // F-04: the PROCESS and the REPORT must agree. A non-zero exit beside an all-PASS derivation is
    // the exact "green numbers, red process" shape this refuses; a non-zero exit beside a genuinely
    // failing report is already red and proceeds to the aggregator (which also grades the exit).
    if (captureExit !== null && captureExit !== 0) {
      const tolerance = exitTolerance({ code: captureExit, signal: null })
      const allPass = derived.results.every((r) => r.state === 'PASS')
      if (!tolerance.tolerated && allPass) {
        return refusePlan(
          'CENSUS_EXIT_NONZERO',
          `capture ${String(capture)} exited ${String(captureExit)} but every planned task derived PASS from the ` +
            `${reportRef} it wrote — a green report from a non-zero process is not a green census ` +
            '(no tolerance is declared in scripts/census-exit-policy.mjs)',
        )
      }
      if (tolerance.tolerated) {
        processFacts.tolerance = {
          code: captureExit,
          signal: null,
          owner: tolerance.entry.owner,
          reason: tolerance.entry.reason,
          expires: tolerance.entry.expires,
        }
        process.stdout.write(
          `DSH-CENSUS-CAPTURE-EXIT capture=${String(capture)} code=${String(captureExit)} tolerated=ok ` +
            `owner=${JSON.stringify(tolerance.entry.owner)} expires=${tolerance.entry.expires}\n`,
        )
      }
      if (processFacts.exitCode === 0) {
        processFacts.exitCode = captureExit
        processFacts.exitSignal = null
      }
    }
    // EVIDENCE ARTIFACT: written next to the shards, and every result is re-anchored to it, so the
    // aggregator can OPEN what it grades (see verifyEvidenceRefs). The source report/recording is
    // named and digested inside the artifact, so the chain report → artifact → shard is walkable.
    // WHAT IT IS NOT (M6): independent verification. This process derived these numbers and wrote
    // this file; the reference now carries the FILE's sha256, so a directory, an escaping symlink, a
    // replaced artifact or a mismatched digest is a named refusal — but the chain still attests this
    // run to itself, and no wording may present it as an independent witness.
    let anchored
    try {
      anchored = writeEvidenceArtifact(shardDir, {
        capture,
        source: reportRef,
        sourceDigest: sourcePath === null ? null : digestFile(sourcePath),
        results: derived.results,
      })
    } catch (e) {
      return refusePlan('CENSUS_EVIDENCE_UNWRITABLE', `${shardDir}: ${String(e && e.message ? e.message : e)}`)
    }
    derived = { ok: true, results: anchored.results }
    // Record the runner's own derivation so a cheap leg can replay it without a host. The recording
    // is an OUTPUT of the path under test, not a hand-written fixture. `merge_tree` is recorded so a
    // replay can prove it is this tree's census (DRYRUN_IDENTITY_MISMATCH otherwise).
    const recording = {
      schema: 'census-replay/1',
      plan_digest: plan.identity.plan_digest,
      merge_tree: plan.identity.merge_tree_sha,
      capture,
      identity: { ...plan.identity },
      results: derived.results,
    }
    try {
      writeFileSync(join(workDir, `census-replay-${String(capture)}.json`), `${JSON.stringify(recording, null, 2)}\n`)
    } catch (e) {
      ctx.timing.warn(`CENSUS_RECORDING_UNWRITABLE capture=${String(capture)}: ${String(e && e.message ? e.message : e)}`)
    }
    results.push(...derived.results)
    const byState = (state) => derived.results.filter((r) => r.state === state).length
    // `skipped` is printed because "0 failed" and "0 ran" must not read the same: a conditional skip
    // is NOT a failure (legacy semantics, see census-execution.mjs), but it is also not a test that
    // proved anything, so the count travels with the verdict.
    const skippedTotal = derived.results.reduce((n, r) => n + (Number.isFinite(r.skipped) ? r.skipped : 0), 0)
    const assertionsTotal = derived.results.reduce((n, r) => n + (Number.isFinite(r.assertions) ? r.assertions : 0), 0)
    const executedTotal = derived.results.reduce((n, r) => n + (Number.isFinite(r.assertions_executed) ? r.assertions_executed : 0), 0)
    const line =
      `DSH-CENSUS-CAPTURE capture=${String(capture)} mode=${dryRun === null ? 'live' : 'dry-run'} ` +
      `order=capture-major tasks=${String(tasks.length)} passed=${String(byState('PASS'))} ` +
      `failed=${String(byState('FAIL'))} incomplete=${String(byState('INCOMPLETE'))} ` +
      `assertions_executed=${String(executedTotal)} assertions_total=${String(assertionsTotal)} skipped_total=${String(skippedTotal)} ` +
      `evidence=${anchored.name} report=${reportRef}`
    captureLines.push(line)
    process.stdout.write(`${line}\n`)
  }

  // 5. Shards (an artifact LAYOUT, see census-execution.mjs) and the M4 aggregate verdict.
  const artifactSet = buildShardArtifacts({
    plan,
    results,
    shards: shardCount,
    exitCode: processFacts.exitCode,
    exitSignal: processFacts.exitSignal,
    exitToleranceEntry: processFacts.tolerance,
    execution: {
      mode: dryRun === null ? 'live' : 'dry-run',
      order: 'capture-major',
      invocations: plan.captures,
      shared_invocation: true,
      note: 'one vitest invocation per capture (the census argv has no file filter); one terminal result per planned (root, capture) task. No independent Worlds, no extra processes.',
    },
  })
  if (!artifactSet.ok) return refusePlan(artifactSet.code, artifactSet.detail)
  let shardFiles
  try {
    shardFiles = writeShardArtifacts(shardDir, artifactSet.artifacts)
  } catch (e) {
    return refusePlan('CENSUS_SHARD_UNWRITABLE', `${shardDir}: ${String(e && e.message ? e.message : e)}`)
  }
  const aggregated = ctx.timing.time('census-aggregate', 'repo', () => aggregateArtifacts({ plan, files: shardFiles }))
  if (aggregated.refused) {
    const lines = renderPlanTokens({
      plan,
      buildDigest,
      captureLines,
      shardCount,
      shardLayout: 'contiguous-artifact',
      refusal: { code: aggregated.codes.join(','), detail: aggregated.detail.join(' ;; ') },
    })
    process.stdout.write(`${lines.join('\n')}\n`)
    return { verdict: 'fail', detail: `REFUSED ${aggregated.codes.join(',')}: ${aggregated.detail.join(' ;; ')}` }
  }
  const lines = renderPlanTokens({
    plan,
    buildDigest,
    captureLines,
    shardCount: shardFiles.length,
    shardLayout: 'contiguous-artifact',
    summary: aggregated.summary,
    verdict: aggregated.summary.census_verdict,
  })
  // The per-capture lines were already printed live; print the rest (plan/summary are cheap and
  // duplicating the capture lines here would double-count them for a reader).
  process.stdout.write(`${lines.filter((l) => !l.startsWith('DSH-CENSUS-CAPTURE')).join('\n')}\n`)
  const counts = aggregated.summary.counts
  return {
    verdict: aggregated.ok ? 'pass' : 'fail',
    detail:
      `plan-mode census — tasks=${String(plan.tasks.length)} roots=${String(plan.roots.length)} ` +
      `captures=${String(plan.captures)} plan=${String(plan.identity.plan_digest)} build=${String(buildDigest)} ` +
      `shards=${String(shardFiles.length)} aggregate=${String(aggregated.summary.census_verdict)} ` +
      `expected=${String(counts.expected)} observed=${String(counts.observed)} ` +
      `codes=${aggregated.summary.codes.length === 0 ? 'none' : aggregated.summary.codes.join(',')}` +
      `${aggregated.summary.detail.length === 0 ? '' : ` — ${aggregated.summary.detail.join(' ;; ')}`}`,
  }
}

// ──────────────────────────────────────────────────────────────────── marker census grading ──

/**
 * Grade the temporary-marker census's own token. One job: the leg may not be lazier than the
 * instrument. `verdict=pass` is necessary and NOT sufficient — a token that says pass while
 * carrying `new=3` is a token contradicting itself, and the third state (`stale`) is the one a
 * reader is most likely to wave through: a vanished occurrence means the committed baseline no
 * longer describes the tree, so the census has stopped measuring.
 *
 * Pure, so `--self-test` can pin every arm without a checkout. The exit code must agree with the
 * token in both directions; a run that printed a green token and exited non-zero compared
 * nothing this gate can stand behind.
 */
export function classifyMarkerCensusRun({ stdout = '', stderr = '', code = 0 } = {}) {
  const out = `${String(stdout)}\n${String(stderr)}`
  const line = out.split('\n').find((l) => l.includes('DSH-MARKERS-VERDICT'))
  if (line === undefined) {
    return { verdict: 'fail', reason: `no DSH-MARKERS-VERDICT line (exit ${String(code)}); a census that states no token measured nothing` }
  }
  const field = (k) => new RegExp(`\\b${k}=(\\S+)`).exec(line)?.[1] ?? null
  const seen = {
    line: line.trim(),
    verdict: field('verdict'),
    markers: field('markers'),
    files: field('files'),
    occurrences: field('occurrences'),
    new: field('new'),
    stale: field('stale'),
    violations: field('violations'),
    waiver: field('growth_waivers'),
  }
  if (seen.verdict !== 'pass') {
    const growth = /BASELINE_GROWTH/.test(out)
      ? ' — the baseline refuses growth: remove the new occurrence, or justify the exception in the committing turn with --allow-growth="<reason>"'
      : ''
    return { ...seen, verdict: 'fail', reason: `marker verdict=${String(seen.verdict)} new=${String(seen.new)} stale=${String(seen.stale)} violations=${String(seen.violations)}${growth}` }
  }
  // Every graded count must be PRESENT. A `verdict=pass` that omits `new`/`stale`/`violations`
  // (or the totals) is a claim with no measurement behind it, and skipping an absent field is how
  // a token with no counts at all passes a check written for the counts.
  const absent = ['markers', 'files', 'occurrences', 'new', 'stale', 'violations'].filter((k) => seen[k] === null)
  if (absent.length > 0) {
    return { ...seen, verdict: 'fail', reason: `verdict=pass but the token omits ${absent.join(', ')} — a verdict with no measurement behind it cannot be graded` }
  }
  for (const k of ['new', 'stale', 'violations']) {
    if (seen[k] !== '0') {
      return { ...seen, verdict: 'fail', reason: `verdict=pass but ${k}=${seen[k]} — the token contradicts itself, so neither half can be trusted` }
    }
  }
  // `code` may be a number, a numeric string, or null for a child that was killed before it could
  // exit. `Number(null) === 0`, so the null case needs naming: a signal-killed census produced no
  // verdict, whatever its truncated stdout ended with.
  if (code === null || code === undefined || Number(code) !== 0) {
    return { ...seen, verdict: 'fail', reason: `verdict=pass but the instrument exited ${code === null || code === undefined ? 'without a status (killed by a signal)' : String(code)}; the token and the code disagree` }
  }
  return {
    ...seen,
    verdict: 'pass',
    reason: `committed census: ${String(seen.occurrences)} occurrence(s) over ${String(seen.files)} file(s), ${String(seen.markers)} families, 0 new, 0 stale`,
  }
}

/**
 * THE CI-INTEGRATION GOVERNANCE POPULATION, declared here so the local gate can run it, and
 * graded against the layer's own workflow so the declaration cannot drift.
 *
 * WHY THIS EXISTS (measured 2026-12-07): `.github/workflows/ci-integration.yml` is the layer that
 * decides whether the tree obeys its own laws, and the local gate ran NONE of it. Three required
 * reds sat on a pushed branch for days — 8 unbooked fixture MCP names, an unlisted host-tree
 * switch, and an A0 attestation that had gone stale — while `node scripts/ci-pr-gate.mjs --full`
 * was green. The lesson is not "read CI logs more carefully"; it is that a local gate whose
 * population is a strict subset of the remote one cannot be trusted as a pre-push test, and the
 * gap must be a named, checked thing rather than a hope.
 *
 * `covered` are the scripts this leg runs, each with the verdict token the instrument owns; a
 * script that exits 0 while printing no token is a FAIL, because "it did not crash" is not a
 * verdict. `excluded` are the scripts that cannot be graded honestly outside CI, each with the
 * reason a reviewer can check.
 */
export const CI_INTEGRATION_GOVERNANCE = Object.freeze({
  workflow: '.github/workflows/ci-integration.yml',
  covered: Object.freeze([
    { script: 'scripts/eb3-ci-required.mjs', args: [], token: 'EB3-CI-REQUIRED' },
    { script: 'scripts/eb3-trusted-sources.mjs', args: [], token: 'EB3-TRUSTED-SOURCES' },
    { script: 'scripts/eb3-family-definitions.mjs', args: [], token: 'EB3-FAMILY-DEFINITIONS' },
    { script: 'scripts/eb3-family-boundaries.mjs', args: [], token: 'EB3-FAMILY-BOUNDARIES' },
    // This instrument states its counts, not the word `pass`: `met=6 unmet=0 findings=0` IS the
    // verdict, so the predicate is the fields that would have to lie for it to be green. The floor
    // is the vacuity guard: `contracts=0 met=0 unmet=0 findings=0` satisfies the predicate while
    // grading nothing, so a zero-sized population is a fail in its own right.
    { script: 'scripts/contract-tiers.mjs', args: ['--check'], token: 'DSH-CONTRACT-TIERS', passRe: ' unmet=0 findings=0', floorRe: ' contracts=[1-9]' },
    { script: 'scripts/ute-cut-closure.mjs', args: ['--check'], token: 'UTE-CUT-CLOSURE' },
    { script: 'scripts/ute-p0-assets.mjs', args: ['--check'], token: 'UTE-P0-ASSETS' },
    { script: 'scripts/eb3-tool-acceptance.mjs', args: [], token: 'EB3-TOOL-ACCEPTANCE' },
    // `refused=N findings=N` is the verdict here (the script exits 2 on a refusal, and this leg
    // never trusts the exit code alone). `--max-uncollected` / `--max-excluded` are RATCHETS: the
    // arg-equality clause in ciIntegrationCoverage refuses a declaration that lags a tightened one.
    { script: 'scripts/test-catalog.mjs', args: ['--max-uncollected', '41', '--max-excluded', '7'], token: 'DSH-TEST-CATALOG', passRe: ' refused=0 findings=0', floorRe: ' tests=[1-9]' },
    // No token of its own: it prints `N/N control(s) behaved as required`, and this leg grades the
    // quotient AND a floor on N (see MIN_NEGATIVE_CONTROLS) — otherwise a deletion keeps 37/37 green.
    { script: 'scripts/eb3-ci-negative-controls.mjs', args: [], token: null },
  ]),
  excluded: Object.freeze([
    {
      script: 'scripts/eb3-run-manifest.mjs',
      why: 'PR-relative: grades records CHANGED since a base, so its answer is a function of the base the lane picks (ci-integration passes the synthetic merge\'s first parent). It has no default base — the script grades the record history unless told otherwise — so a local run either cannot pick the lane\'s base or picks one that answers a different question with the same green face.',
    },
    {
      script: 'scripts/eb3-evidence-guard.mjs',
      why: 'PR-relative for the same reason: it grades files ADDED since a base. Locally there is no PR base, and on a long-lived integration branch the "PR" is the whole branch — so a local green would mean "the branch history never added a raw transcript", which is not what the layer asks.',
    },
    {
      script: 'scripts/eb3-merge-tree.mjs',
      why: 'needs the SYNTHETIC MERGE TREE the CI job builds from the PR base and head (`--assert-tree "${{ inputs.merge_tree }}"`). A pre-push run on one working tree has no such object; the closest local analogue is a different artifact with the same token, so claiming it here would grade nothing.',
    },
    {
      script: 'scripts/eb3-security-run.mjs',
      why: 'it EXECUTES the test population (the 15 vitest capability suites listed in tests/checks/eb3-ute-migrated-suites.txt) — the test axis, not a governance law. Those suites are collected by their own declared leg and executed by the census/test tiers; running them inside the gate would make every pre-push run pay the suite cost.',
    },
    {
      script: 'scripts/ci-pr-gate.mjs',
      why: 'SELF-RECURSION: ci-integration runs `ci-pr-gate.mjs --only graph-parse --only state-freshness`, a cheap pre-flight ahead of the layers that PR-relative guards need. Those two laws ARE run locally — by this gate, as its own `graph-parse` and `state-freshness` legs — so the population it executes here strictly contains the CI pre-flight. Invoking the gate from inside the gate would answer the same question a second time and nest a verdict inside a verdict.',
    },
    {
      script: 'scripts/dispatch-tests.mjs',
      why: 'the test axis, not a governance law: each `--leg` population is collected by its own declared leg (dev/ci/eb3-ci-manifest.json suites[]/areas[]) and run by the census/test tiers.',
    },
  ]),
})

/**
 * The `run:` payloads a workflow executes, with the scalar style of each, so a reader can treat a
 * `|` block as one command per line and a `>` block as one folded command.
 *
 * Handles the shapes GitHub accepts for `run:` — inline, fully quoted inline, `|`, `|-`, `|+`, `>`,
 * `>-`, `>+`, the explicit-indent variants, a bare `run:` with the command on the following lines,
 * and `run :` with a space before the colon — because the first version of the parser recognized
 * only `|` and read one physical line at a time. That was a fail-OPEN shape: `run: >-` and `run: |+`
 * invoke in CI while contributing nothing to the coverage population, so the law "the local
 * population cannot silently fall behind" held only for the spelling it was written against.
 *
 * A `run` key outside a `steps:` item is data (`env.run`, `matrix.include[].run`), not a command, and
 * reading it as one both invents an invocation and can hide a STALE for the script it merely
 * mentions. Every payload this function returns is graded: one it cannot attribute is UNPARSED_RUN,
 * never a silent skip. The reserve is a `run:` spelling outside the enumeration above, which is why
 * the enumeration is pinned by self-test rather than asserted in this comment.
 *
 * @returns {{line: number, style: 'inline'|'|'|'>', text: string}[]} `line` is 1-based in the YAML.
 */
export function workflowRunPayloads(text) {
  const lines = String(text ?? '').split('\n')
  const payloads = []
  let block = null
  // Indentation of the enclosing `steps:` key, or -1 when we are not inside a step list.
  let stepsIndent = -1
  const flush = () => {
    if (block === null) return
    const text = block.lines.join(block.style === '>' ? ' ' : '\n').trim()
    if (text !== '') payloads.push({ line: block.line, style: block.style, text })
    block = null
  }
  for (let n = 0; n < lines.length; n += 1) {
    const line = lines[n]
    const indent = line.length - line.trimStart().length
    if (block !== null) {
      if (line.trim() === '') { block.lines.push(''); continue }
      if (indent > block.indent) { block.lines.push(line.slice(block.indent).trim()); continue }
      flush()
    }
    // Only a `steps:` at or above the currently-open list may (re)open it: a nested key that merely
    // happens to be called `steps` (`with.steps`) would otherwise widen the range and blind every
    // step after it — and it would do so silently, because the declaration would just read STALE.
    const stepsKey = /^(\s*)steps\s*:/.exec(line)
    if (stepsKey !== null && (stepsIndent < 0 || stepsKey[1].length <= stepsIndent)) { stepsIndent = stepsKey[1].length; continue }
    // A blank line or a comment carries no indentation of its own, so it neither opens nor closes
    // the step list — resetting on one would hide every step after the first comment in the file.
    if (line.trim() === '' || line.trimStart().startsWith('#')) continue
    // A sequence item may sit at its parent key's own indentation (`steps:` then `- run:` at the
    // same column), which is legal YAML and common; only a NON-dash line at that column closes it.
    if (stepsIndent >= 0 && (indent < stepsIndent || (indent === stepsIndent && !line.trimStart().startsWith('-')))) stepsIndent = -1
    if (stepsIndent < 0) continue
    // `run :` (space before the colon) is valid YAML, and a bare `run:` is valid GitHub: the
    // command sits on the following, deeper-indented lines. Both were silently dropped before.
    const single = /^(\s*)(?:-\s*)?run\s*:\s*(.*)$/.exec(line)
    if (single === null) continue
    // A block scalar's body is indented past the KEY, not past the `- ` of a sequence item: using
    // the line's indent would pull the step's own later keys (`name:`, `env:`) into the payload.
    const keyIndent = line.indexOf('run', single[1].length)
    const value = single[2].trim()
    // The header is an indicator, an optional chomping/indent pair in EITHER order, then an
    // optional comment: `|`, `|-`, `|+2`, `|2-`, `> # setup`. A shape outside this set would be
    // stored as a one-line payload whose body is never read — a silent skip, so the set is wide.
    const scalar = /^([|>])([-+]?\d*|\d*[-+]?)(?:\s+#.*)?$/.exec(value)
    if (scalar !== null) { block = { line: n + 1, indent: keyIndent, style: scalar[1], lines: [] }; continue }
    if (value === '') { block = { line: n + 1, indent: keyIndent, style: '|', lines: [] }; continue }
    // A fully quoted inline scalar is ONE shell word only because of the quotes YAML added.
    const unquoted = /^(['"])([\s\S]*)\1$/.exec(value)
    payloads.push({ line: n + 1, style: 'inline', text: unquoted === null ? value : unquoted[2] })
  }
  flush()
  return payloads
}

const SHELL_KEYWORDS = new Set(['if', 'elif', 'then', 'else', 'do', 'done', 'exec', 'command', 'time', '!', '{', '(', '}'])
/** Commands that only DISPLAY or SEARCH their arguments, so a `scripts/` word in them is prose. */
const PRINTER_COMMANDS = new Set(['echo', 'printf', 'cat', 'grep', 'rg', 'test', '[', 'true', 'false', ':'])
/** `node` flags that consume the NEXT word, so the script path is not mistaken for a flag's value. */
const NODE_VALUE_FLAGS = new Set([
  '-r', '--require', '--import', '--loader', '--experimental-loader', '--conditions', '-C', '--input-type',
  '--title', '--env-file', '--icu-data-dir', '--openssl-config', '--diagnostic-dir', '--report-dir',
  '--report-filename', '--report-signal', '--stack-trace-limit', '--heapsnapshot-signal', '--inspect-port',
  '--debug-port', '--watch-path', '--disable-warning', '--experimental-default-type', '--test-name-pattern',
  '--test-concurrency', '--max-old-space-size',
])
/** A `scripts/…mjs` path, optionally written with a leading `./` or an absolute prefix. */
const SCRIPT_TOKEN = /(?:^|\/)scripts\/[\w./-]+\.mjs$/

/** Drop a trailing shell comment (` # …`, unquoted), which is prose even inside a `run: |` block. */
function stripShellComment(command) {
  let quote = null
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]
    if (quote !== null) {
      if (ch === quote && command[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (ch === '#' && (i === 0 || /\s/.test(command[i - 1]))) return command.slice(0, i)
  }
  return command
}

/** Split a payload into simple commands at newlines and at `&&`, `||`, `;`, `|`, `&` (quotes respected). */
function splitSimpleCommands(text) {
  const out = []
  let current = ''
  let quote = null
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]
    if (quote !== null) {
      current += ch
      if (ch === quote && text[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; current += ch; continue }
    if ((ch === '&' || ch === '|') && (text[i + 1] === ch || ch === '|')) {
      out.push(current)
      current = ''
      if (text[i + 1] === ch && ch === '&') i += 1
      continue
    }
    if (ch === ';' || ch === '&' || ch === '\n') { out.push(current); current = ''; continue }
    current += ch
  }
  out.push(current)
  return out
    .map((c) => stripShellComment(c).replace(/\\+$/, '').trim())
    .filter((c) => c !== '')
}

/** Join backslash continuations so a wrapped command is one command, not a command plus a stray `\`. */
function joinContinuations(text) {
  return String(text ?? '').replace(/\\\r?\n[ \t]*/g, ' ')
}

/** Shell-ish word split: quotes are removed and the whitespace they protected is kept. */
function shellWords(command) {
  const words = []
  let current = ''
  let quote = null
  let have = false
  for (let i = 0; i < command.length; i += 1) {
    const ch = command[i]
    if (quote !== null) {
      if (ch === quote) { quote = null; continue }
      current += ch
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; have = true; continue }
    if (/\s/.test(ch)) {
      if (have) { words.push(current); current = ''; have = false }
      continue
    }
    current += ch
    have = true
  }
  if (have) words.push(current)
  return words
}

/**
 * Classify one simple command.
 *
 * `invocation` = a `node` command word (behind `exec`/`env`/keywords/assignments) naming a
 * `scripts/*.mjs`; `prose` = a printer; `unparsed` = a command that MENTIONS such a script but
 * whose shape this parser does not understand. `unparsed` is returned deliberately instead of
 * being dropped: a wrapper nobody modelled (`bash -c 'node scripts/x.mjs'`, `npx …`) must be a red
 * someone looks at, never a silent hole in the population.
 */
function interpretSimpleCommand(words) {
  let i = 0
  for (;;) {
    while (i < words.length && (SHELL_KEYWORDS.has(words[i]) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(words[i]))) i += 1
    if (['env', 'exec', 'command', 'time', 'sudo', 'nohup'].includes(words[i])) { i += 1; continue }
    break
  }
  // A quoted wrapper (`bash -c 'node scripts/x.mjs'`) keeps the whole line in one word, so the
  // mention test looks at the joined text as well: a script it cannot attribute is UNPARSED.
  const mentionsScript = /scripts\/[\w./-]+\.mjs/.test(words.slice(i).join(' '))
  const head = (words[i] ?? '').replace(/^[({]+/, '')
  if (head === 'node' || head === 'nodejs' || /\/node$/.test(head)) {
    // Walk PAST `node`'s own flags to the script word, so a value-taking flag cannot have its
    // value mistaken for the script (`node -r scripts/preload.mjs scripts/real.mjs`).
    let j = i + 1
    let scriptAt = -1
    while (j < words.length) {
      const word = words[j]
      if (word === '--') { j += 1; continue }
      if (word.startsWith('-')) { j += NODE_VALUE_FLAGS.has(word) ? 2 : 1; continue }
      if (SCRIPT_TOKEN.test(word)) scriptAt = j
      break
    }
    // A `node` command that MENTIONS a script but names none is not a silence either: `node -e
    // "import('./scripts/x.mjs')"` runs the law in a form this parser cannot read, so it is graded.
    if (scriptAt === -1) return mentionsScript ? { kind: 'unparsed', text: words.join(' ') } : { kind: 'other' }
    // `./scripts/x.mjs` and `/abs/scripts/x.mjs` are the same script as `scripts/x.mjs`; comparing
    // the written word would turn a legitimate spelling into a permanent UNGRADED + STALE pair.
    const normalized = words[scriptAt].slice(words[scriptAt].indexOf('scripts/')).replace(/\/\.\//g, '/')
    return { kind: 'invocation', script: normalized, argv: words.slice(scriptAt + 1) }
  }
  if (PRINTER_COMMANDS.has(head)) return { kind: 'prose' }
  if (mentionsScript) return { kind: 'unparsed', text: words.join(' ') }
  return { kind: 'other' }
}

/**
 * Every `node scripts/*.mjs` a workflow RUNS, read out of `run:` payloads only.
 *
 * The two narrowings from the first version stand, and both are about not grading prose:
 *   - only a `run:` payload counts. A comment or a step `name:` that mentions a script is prose,
 *     and treating prose as an invocation makes the drift check fire on documentation edits.
 *   - the command word must be `node`. `run: echo node scripts/x.mjs` prints the text, it does not
 *     run the script, so a step that merely echoes a command would otherwise be graded as coverage
 *     of it.
 *
 * What changed after review: `node`'s own flags are skipped (`node --enable-source-maps x.mjs`),
 * several commands in one payload are split (`a && node x.mjs`), and every block-scalar style is
 * read. Each of those spellings invoked a script the first parser could not see — which is the
 * coverage law failing open for exactly the edit it exists to catch.
 */
export function commandLinesInvokedByWorkflow(text) {
  const commands = []
  for (const payload of workflowRunPayloads(text)) {
    for (const simple of splitSimpleCommands(joinContinuations(payload.text))) {
      const r = interpretSimpleCommand(shellWords(simple))
      if (r.kind === 'invocation') commands.push({ script: r.script, argv: r.argv, line: payload.line })
    }
  }
  return commands
}

/** Script mentions this parser refused to interpret — graded as a red, never skipped. */
export function unparsedScriptMentionsByWorkflow(text) {
  const out = []
  for (const payload of workflowRunPayloads(text)) {
    for (const simple of splitSimpleCommands(joinContinuations(payload.text))) {
      const r = interpretSimpleCommand(shellWords(simple))
      if (r.kind === 'unparsed') out.push({ text: r.text, line: payload.line })
    }
  }
  return out
}

/** Just the script paths, sorted and de-duplicated. */
export function scriptsInvokedByWorkflow(text) {
  return [...new Set(commandLinesInvokedByWorkflow(text).map((c) => c.script))].sort()
}

/**
 * Positional argv equality, with a `$`-bearing argument as a WILDCARD — not as a licence to skip
 * the whole comparison.
 *
 * The first version abandoned the comparison for every argument when any one of them carried a
 * `$`: `--max-uncollected 36 $EXTRA` against a declared ceiling of 41 was green, so one unrelated
 * variable argument switched off the ratchet check. A wildcard is the same idea applied where it
 * is actually true: that position cannot be compared, its neighbours still can, and an extra
 * argument the declaration does not know is only tolerated when it is itself a `$` reference.
 */
function argvMatches(declared, seen) {
  for (let i = 0; i < declared.length; i += 1) {
    const s = seen[i]
    if (s === undefined) return false
    if (/\$/.test(s)) continue
    if (s !== declared[i]) return false
  }
  for (let i = declared.length; i < seen.length; i += 1) {
    if (!/\$/.test(seen[i])) return false
  }
  return true
}

/**
 * The control count `scripts/eb3-ci-negative-controls.mjs` must still reach. The script prints its
 * own quotient, so `37/37` is green after a control is deleted; pinning the denominator is what
 * makes "the control set shrank" a red. Raise this DELIBERATELY, in the commit that adds controls.
 */
export const MIN_NEGATIVE_CONTROLS = 38

/**
 * Grade one instrument's verdict line against its declaration. Returns `null` when the line is a
 * verdict this leg accepts, else the reason. Pure and exported so `--self-test` can pin the
 * vacuity arm (`tests=0 refused=0 findings=0` satisfies a "no findings" predicate while grading
 * nothing) without spawning anything.
 */
export function gradeInstrumentLine(step, line) {
  if (line === undefined) return `no "${step.token} " line`
  if (step.floorRe !== undefined && !new RegExp(step.floorRe).test(line)) {
    return `the population is empty (${line.trim()}), and an empty population satisfies every "no findings" predicate while grading nothing`
  }
  const predicate = step.passRe ?? ' pass '
  if (!line.includes(predicate)) return `no "${step.token}${predicate.trimEnd()}" line`
  return null
}

/** Grade the negative-control quotient, denominator included. See MIN_NEGATIVE_CONTROLS. */
export function gradeControlQuotient(text) {
  const m = /(\d+)\/(\d+) control\(s\) behaved as required/.exec(String(text ?? ''))
  if (m === null || m[1] !== m[2] || Number(m[1]) === 0) return 'no controls verdict; a control set that reports nothing has proven nothing'
  if (Number(m[2]) < MIN_NEGATIVE_CONTROLS) {
    return `${m[1]}/${m[2]} controls but the gate requires at least ${String(MIN_NEGATIVE_CONTROLS)} — a shrunken control set keeps a perfect quotient, so the denominator is graded too`
  }
  return null
}

/**
 * The coverage law: every governance script ci-integration invokes is either run by this leg
 * (`covered`) or named as impossible-to-grade-locally (`excluded`); every claim in this leg's own
 * declaration still appears in the workflow; no `scripts/` mention is silently skipped; and where a
 * covered script is invoked with literal arguments, the arguments must MATCH.
 *
 * The argument clause is the one that keeps the gate as strict as the layer. A ratchet argument
 * (`test-catalog --max-uncollected 41`) is a ceiling, so a declaration that lags a lowered ceiling
 * would let the pre-push gate pass something CI refuses — the same asymmetry, in miniature, that
 * this whole leg exists to remove. Comparison is positional; only a `$`-bearing POSITION is a
 * wildcard (see argvMatches).
 */
export function ciIntegrationCoverage ({ workflowText, declaration = CI_INTEGRATION_GOVERNANCE } = {}) {
  const findings = []
  const commands = commandLinesInvokedByWorkflow(workflowText)
  const invoked = [...new Set(commands.map((c) => c.script))].sort()
  const covered = new Map(declaration.covered.map((c) => [c.script, c]))
  const excluded = new Map(declaration.excluded.map((e) => [e.script, e]))
  for (const mention of unparsedScriptMentionsByWorkflow(workflowText)) {
    findings.push({
      code: 'CI_LAYER_COVERAGE_UNPARSED_RUN',
      detail: `${declaration.workflow}:${String(mention.line)} mentions a scripts/*.mjs inside \`${mention.text}\`, which this leg cannot read as an invocation — an unreadable payload is graded, never skipped, because a silent skip is how a population falls behind`,
    })
  }
  for (const script of invoked) {
    if (!covered.has(script) && !excluded.has(script)) {
      findings.push({
        code: 'CI_LAYER_COVERAGE_UNGRADED',
        detail: `${script} runs in ${declaration.workflow} but this leg neither runs it nor records why it cannot — a governance law that only CI sees is a law the pre-push gate walks around`,
      })
    }
  }
  for (const script of [...covered.keys(), ...excluded.keys()]) {
    if (!invoked.includes(script)) {
      findings.push({
        code: 'CI_LAYER_COVERAGE_STALE',
        detail: `${script} is declared here but ${declaration.workflow} no longer invokes it — a coverage claim for a step that is gone reads as covered while nothing runs it`,
      })
    }
  }
  for (const decl of declaration.covered) {
    const seen = commands.filter((c) => c.script === decl.script)
    if (seen.length === 0) continue
    const drifted = seen.filter((c) => !argvMatches(decl.args ?? [], c.argv))
    if (drifted.length === 0) continue
    findings.push({
      code: 'CI_LAYER_COVERAGE_ARGS_DRIFT',
      detail: `${decl.script} is invoked by ${declaration.workflow} as \`${drifted[0].argv.join(' ')}\` but this leg runs \`${(decl.args ?? []).join(' ')}\` — a ceiling the layer tightened and the local gate still honours loosely is a green here and a red there`,
    })
  }
  return { findings, invoked, covered: [...covered.keys()], excluded: [...excluded.keys()] }
}

export const LEGS = {
  // Takes no ctx: this leg runs one parser over one file, and writing `ctx` to satisfy the
  // harness signature would imply it uses the run context when it does not.
  'graph-parse'() {
    const abs = resolve(REPO_ROOT, GRAPH_YAML)
    if (!existsSync(abs)) {
      return { verdict: 'fail', detail: `${GRAPH_YAML} is absent; orchestration state cannot be unreadable and green` }
    }
    // Same parser as the installed pre-commit hook (dev/agent-workflow/hooks/pre-commit), so the
    // local guard and this gate cannot disagree about what "parses" means. Fail-closed on the
    // parser being missing: python3/PyYAML absent is a FAIL, not a skip — a check that skips
    // because its tool is unavailable is the exact shape of the #195 incident.
    const py = [
      'import sys, yaml',
      'try:',
      '    doc = yaml.safe_load(sys.stdin.read())',
      'except Exception as e:',
      '    print("PARSE-ERROR " + type(e).__name__ + ": " + str(e).replace("\\n", " | "))',
      '    sys.exit(1)',
      'if not isinstance(doc, dict) or len(doc) == 0:',
      '    print("SHAPE-ERROR top-level " + type(doc).__name__ + " is not a non-empty mapping")',
      '    sys.exit(3)',
      'print("OK mapping-keys " + str(len(doc)))',
    ].join('\n')
    const r = runCommand('python3', ['-c', py], { input: readFileSync(abs, 'utf8') })
    if (r.error !== null) {
      return {
        verdict: 'fail',
        detail: `YAML parser unavailable (${r.error}); refusing to call unreadable authority state green. ` +
          `Install python3 with PyYAML (the guard in dev/agent-workflow/hooks/pre-commit uses the same one).`,
      }
    }
    const out = `${r.stdout}${r.stderr}`.trim()
    if (r.code === 0) return { verdict: 'pass', detail: `${GRAPH_YAML} parses: ${out.split('\n').pop()}` }
    if (r.code === 1) return { verdict: 'fail', detail: `${GRAPH_YAML} does not parse — ${tail(out, 3)}` }
    if (r.code === 3) return { verdict: 'fail', detail: `${GRAPH_YAML} parsed but is not a non-empty mapping — ${tail(out, 3)}` }
    return { verdict: 'fail', detail: `${GRAPH_YAML} leg could not run (exit ${String(r.code)}, signal ${String(r.signal)}): ${tail(out, 3)}` }
  },

  'kit-home-guard'() {
    const ROOT_REL = 'tests/world-factory'
    const abs = resolve(REPO_ROOT, ROOT_REL)
    if (!existsSync(abs)) {
      return { verdict: 'fail', detail: `${ROOT_REL} is absent; the kit home-guard law cannot be graded on a missing tree` }
    }
    const files = []
    const walk = (dir, relDir) => {
      const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))
      for (const entry of entries) {
        if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue
        const absPath = join(dir, entry.name)
        const relPath = `${relDir}/${entry.name}`
        if (entry.isDirectory()) { walk(absPath, relPath); continue }
        if (entry.isFile() && entry.name.endsWith('.mjs')) files.push({ rel: relPath, text: readFileSync(absPath, 'utf8') })
      }
    }
    walk(abs, ROOT_REL)
    const violations = checkKitHomeGuard(files)
    if (violations.length > 0) {
      return { verdict: 'fail', detail: `${String(violations.length)} kit row-config violation(s): ${violations.join(' ;; ')}` }
    }
    return { verdict: 'pass', detail: `${String(files.length)} kit .mjs file(s) scanned; every teamToolPlane config that true-sets agentStateEnabled also true-sets testHomeGuard (design (c) choke-point law)` }
  },

  // Append-only guard for the execution log. Reads the base revision through git, so it
  // can only answer where history is present (pr-gate checks out with fetch-depth 0); a
  // run without a usable base is REFUSED, never green — an append-only claim with no base
  // is the exact shape of the two truncations this leg exists to catch.
  'append-only-log'() {
    const r = checkAppendOnlyLog({ cwd: REPO_ROOT })
    if (r.verdict === 'pass') {
      return { verdict: 'pass', detail: `log preserved: base ${String(r.base).slice(0, 9)} is a byte prefix; ${r.lines} line(s), ${r.added} appended, ${r.removed} removed` }
    }
    if (r.verdict === 'refused') return { verdict: 'refused', refuseReason: 'append-only-base-unknown', detail: r.detail }
    return { verdict: 'fail', detail: `${r.detail} (base ${String(r.base).slice(0, 9)}, head ${r.lines} line(s), ${r.removed} removed)` }
  },
  'state-freshness'() {
    const gp = resolve(REPO_ROOT, GRAPH_YAML)
    const lp = resolve(REPO_ROOT, 'dev/agent-workflow/SESSION_ROUTER_LOG.md')
    for (const [what, abs] of [['graph', gp], ['log', lp]]) {
      if (!existsSync(abs)) return { verdict: 'fail', detail: `${what} state file is absent (${abs}); recovery state cannot be missing and green` }
    }
    const head = runCommand('git', ['rev-parse', 'HEAD'], { cwd: REPO_ROOT })
    if (head.code !== 0) {
      return { verdict: 'refused', refuseReason: 'git-unavailable', detail: 'REFUSED: state freshness is graded against git and git did not run' }
    }
    const isAncestor = (sha) => runCommand('git', ['merge-base', '--is-ancestor', sha, 'HEAD'], { cwd: REPO_ROOT }).code === 0
    const graphText = readFileSync(gp, 'utf8')
    const { findings, info } = checkStatePointers({ graphText, logText: readFileSync(lp, 'utf8'), isAncestor })
    if (findings.length > 0) return { verdict: 'fail', detail: findings.join(' ; ') }
    const lagM = runCommand('git', ['rev-list', '--count', `${String(info.declared_sha)}..HEAD`], { cwd: REPO_ROOT })
    const lag = lagM.code === 0 ? `lag ${lagM.stdout.trim()} commits` : 'lag unknown'
    // Folded-in current-contract grading (2026-10-22 docs realignment, root ruling: extend this
    // leg, do not add one). The legacy check above keeps its Alpha.4 s7-round job; the
    // production path additionally REQUIRES the top-level current_contract block (Q8: no
    // fallback — a graph that satisfies only the legacy shape is not current) and grades Q1-Q7
    // against it. Drift paths = product surface: packages, scripts, tests/paths.mjs,
    // package.json, pnpm-lock.yaml; a failed comparison is a fail, never an empty diff.
    const ccProviders = {
      graphText,
      readFile: (rel) => { try { return readFileSync(resolve(REPO_ROOT, rel), 'utf8') } catch { return null } },
      fileExists: (rel) => existsSync(resolve(REPO_ROOT, rel)),
      revExists: (sha) => runCommand('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: REPO_ROOT }).code === 0,
      baselineCurrent: (sha) => sha === head.stdout.trim() || isAncestor(sha),
      driftProvider: (sha) => {
        // DELIBERATELY CONSERVATIVE path set (disclosed, not refined away, per root ruling
        // 2026-10-22): ALL of packages + scripts — including this CI file and its own fixtures
        // — plus tests/paths.mjs, package.json, the lockfile. A too-wide set over-flags drift
        // (annoyance); a too-narrow one voids claims silently (the failure mode). Rename/add/
        // delete all surface via --name-only.
        const r = runCommand('git', ['diff', '--name-only', sha, 'HEAD', '--', 'packages', 'scripts', 'tests/paths.mjs', 'package.json', 'pnpm-lock.yaml'], { cwd: REPO_ROOT })
        return r.code === 0 ? r.stdout.split('\n').map((s) => s.trim()).filter(Boolean) : null
      },
    }
    // §7.4 reader candidate: the explicit candidate replaces ONLY the source of the six
    // values; providers, drift law and the leg's fail-closed posture are unchanged.
    // U2 (G2 switchover) SOURCE LAW, one entry, no selection logic beyond it:
    //   explicit candidate flag  → the named snapshot (controlled-migration override, last);
    //   pointer file present     → the POINTER is the current (post-switch default);
    //   pointer file absent      → the legacy graph block (pre-switch, and the state a
    //                              `git revert` of the switch commit set restores).
    // A PRESENT-but-invalid pointer never reaches the legacy path — the pointer entry
    // fails with its named AUTHORITY_POINTER_* finding, and graph.yaml is not a fallback.
    const cc = AUTHORITY_CANDIDATE
      ? checkSnapshotCurrentContract({ ...ccProviders, root: REPO_ROOT, snapshotPath: AUTHORITY_CANDIDATE.file, expectedDigest: AUTHORITY_CANDIDATE.expectedDigest })
      : pointerExists(REPO_ROOT)
        ? checkPointerCurrentContract({ ...ccProviders, root: REPO_ROOT })
        : checkCurrentContract(ccProviders)
    if (cc.findings.length > 0) return { verdict: 'fail', detail: cc.findings.join(' ; ') }
    return {
      verdict: 'pass',
      detail: `pointer agrees both ways (round ${String(info.declared_round)} = newest record = last log heading), records contiguous, ` +
        `${String(info.declared_sha)} reachable (${lag}); current contract ok (phase_id ${String(cc.info.contract.phase_id)}, ` +
        `baseline ${String(cc.info.contract.baseline).slice(0, 12)}…, matrix rows ${String(cc.info.matrix_rows)} claimed ${String(cc.info.claimed_rows)}, drift ${String(cc.info.drift_paths)} path(s))`,
    }
  },

  /**
   * The temporary-marker census (docs/CONVENTIONS.md §1). It is a merge-gate leg and not merely a
   * local convenience because the first thing the rule caught was the lead's own prose: a law that
   * only `pnpm ci:local` enforces is a law the merge path walks around. The instrument owns the
   * judgement; this leg only refuses to read a missing or self-contradicting token as a pass —
   * `MARKER_STALE_BASELINE` counts, `new=`/`stale=`/`violations=` must all be zero, and the exit
   * code must agree with the token. Growth is a design defect (`BASELINE_GROWTH`), never a number
   * to tolerate.
   */
  'temporary-markers'(ctx) {
    const r = runCommand(process.execPath, ['scripts/check-temporary-markers.mjs'])
    ctx.capture('temporary-markers', r)
    if (r.error !== null) return { verdict: 'fail', detail: `check-temporary-markers could not be spawned: ${r.error}` }
    const graded = classifyMarkerCensusRun({ stdout: r.stdout, stderr: r.stderr, code: r.code })
    if (graded.verdict !== 'pass') return { verdict: 'fail', detail: `${graded.reason}: ${tail(`${String(r.stdout ?? '')}\n${String(r.stderr ?? '')}`, 8)}` }
    return { verdict: 'pass', detail: `${graded.line} (${graded.reason})` }
  },

  install(ctx) {
    const args = ['install', '--frozen-lockfile']
    if (ctx.storeDir !== null) args.push(`--store-dir=${ctx.storeDir}`)
    const r = runCommand('pnpm', args)
    if (r.error !== null) return { verdict: 'fail', detail: `pnpm could not be spawned: ${r.error}` }
    if (r.code !== 0) {
      return { verdict: 'fail', detail: `\`pnpm ${args.join(' ')}\` exited ${String(r.code)}${r.signal === null ? '' : ` on signal ${String(r.signal)}`}: ${tail(r.stdout + r.stderr)}` }
    }
    return { verdict: 'pass', detail: `pnpm ${args.join(' ')} ok${ctx.storeDir !== null ? ' (store-dir workaround in force)' : ''}` }
  },

  /**
   * THE CI-INTEGRATION GOVERNANCE SCRIPTS, RUN LOCALLY. See CI_INTEGRATION_GOVERNANCE for why this
   * leg exists (the local gate ran none of this layer, and three required reds hid behind that).
   * It gates twice, in this order: the POPULATION first (a deletion from this leg's own list or an
   * unrecorded addition in ci-integration is a red before any script runs), then the SCRIPTS, each
   * against its own verdict token — an exit 0 with no token is a fail, because not crashing is not
   * a verdict.
   *
   * Placement is after `install`: eb3-family-definitions parses with acorn and the negative
   * controls spawn the checkers, so both need the installed tree.
   */
  'eb3-governance'(ctx) {
    const wfAbs = resolve(REPO_ROOT, CI_INTEGRATION_GOVERNANCE.workflow)
    if (!existsSync(wfAbs)) {
      return { verdict: 'fail', detail: `${CI_INTEGRATION_GOVERNANCE.workflow} is absent; the coverage law cannot be graded, and a missing population is never a pass` }
    }
    let wfText
    try {
      wfText = readFileSync(wfAbs, 'utf8')
    } catch (error) {
      return { verdict: 'fail', detail: `${CI_INTEGRATION_GOVERNANCE.workflow} exists but could not be read (${String(error?.code ?? error)}) — an unreadable population is never a pass` }
    }
    const coverage = ciIntegrationCoverage({ workflowText: wfText })
    if (coverage.findings.length > 0) {
      return { verdict: 'fail', detail: coverage.findings.map((f) => `${f.code} ${f.detail}`).join(' ; ') }
    }
    const seen = []
    for (const step of CI_INTEGRATION_GOVERNANCE.covered) {
      const r = runCommand(process.execPath, [step.script, ...step.args])
      ctx.capture(`eb3-governance:${step.script}`, r)
      if (r.error !== null) return { verdict: 'fail', detail: `${step.script} could not be spawned: ${r.error}` }
      if (r.code !== 0) {
        return { verdict: 'fail', detail: `${step.script}${step.args.length > 0 ? ` ${step.args.join(' ')}` : ''} exited ${String(r.code)}: ${tail(`${String(r.stdout ?? '')}\n${String(r.stderr ?? '')}`, 8)}` }
      }
      if (step.token === null) {
        const controls = gradeControlQuotient(r.stdout)
        if (controls !== null) return { verdict: 'fail', detail: `${step.script} exited 0: ${controls} (tail: ${tail(String(r.stdout ?? ''), 3)})` }
        seen.push(`controls ${/(\d+)\/(\d+) control/.exec(String(r.stdout ?? ''))?.slice(1).join('/') ?? '?'}`)
        continue
      }
      const line = String(r.stdout ?? '').split('\n').find((l) => l.startsWith(`${step.token} `))
      // An instrument states its verdict in its own vocabulary. `pass` is the common one; the two
      // that report a refusal count instead declare their own predicate (`passRe`), because
      // "no word pass and exit 0" is exactly the shape this leg exists to refuse.
      const ungraded = gradeInstrumentLine(step, line)
      if (ungraded !== null) {
        return { verdict: 'fail', detail: `${step.script} exited 0 without a gradable verdict: ${ungraded} (tail: ${tail(String(r.stdout ?? ''), 3)})` }
      }
      // The full line stays in the capture; the leg's own detail names the token that passed.
      seen.push(`${step.token} ok`)
    }
    return {
      verdict: 'pass',
      detail: `${String(coverage.invoked.length)} script(s) invoked by ${CI_INTEGRATION_GOVERNANCE.workflow} are all accounted for ` +
        `(${String(coverage.covered.length)} run here, ${String(coverage.excluded.length)} named with the reason they are not); ` + seen.join('; '),
    }
  },

  'blueprint-fence'(ctx) {
    const baseline = readLineBaseline(ctx.baselines.fence)
    const r = runCommand(process.execPath, ['scripts/verify-blueprint-version-clean.mjs'])
    ctx.capture('blueprint-fence', r)
    if (r.error !== null) return { verdict: 'fail', detail: `the fence could not be spawned: ${r.error}` }
    const c = classifyFenceReport(r.stdout)
    if (c.verdict === 'fail') return { verdict: 'fail', detail: c.reason }
    const current = [...new Set(c.identities)].sort()
    const fresh = current.filter((l) => !baseline.includes(l))
    const gone = baseline.filter((l) => !current.includes(l))
    const counts = `dirty ${String(c.dirty?.files ?? '?')} files/${String(c.dirty?.sites ?? '?')} sites, unknown ${String(c.unknown?.files ?? '?')} files, universe ${String(c.scanned)} tracked files, baseline ${String(baseline.length)} identities`
    if (fresh.length > 0) {
      return {
        verdict: 'fail',
        detail: `${String(fresh.length)} NEW offending path(s) vs ${ctx.baselines.fence} — ${fresh.slice(0, 5).join(' ;; ')}${fresh.length > 5 ? ` (+${String(fresh.length - 5)} more)` : ''}`,
        data: { fresh },
      }
    }
    return {
      verdict: 'pass',
      detail: `no new offending path (${counts})${gone.length > 0 ? `; ${String(gone.length)} baseline identity/ies RESOLVED — re-record the fence baseline in the open, not from here` : ''}`,
    }
  },

  typecheck(ctx) {
    const r = runCommand('pnpm', ['typecheck'])
    ctx.capture('typecheck', r)
    if (r.error !== null) return { verdict: 'fail', detail: `pnpm could not be spawned: ${r.error}` }
    if (r.signal !== null) return { verdict: 'fail', detail: `pnpm typecheck killed by ${String(r.signal)} — no typecheck, no pass` }
    if (r.code !== 0) return { verdict: 'fail', detail: `pnpm typecheck exited ${String(r.code)}: ${tail(r.stdout + r.stderr, 20)}` }
    return { verdict: 'pass', detail: 'pnpm typecheck clean (all packages, tests included — tsc is the only leg that sees a bad .test.ts)' }
  },

  'lint-identities'(ctx) {
    const r = runCommand(process.execPath, ['scripts/lint-identities.mjs', '--diff', ctx.baselines.lint])
    ctx.capture('lint-identities', r)
    if (r.error !== null) return { verdict: 'fail', detail: `lint-identities could not be spawned: ${r.error}` }
    const out = `${r.stdout}\n${r.stderr}`
    if (r.code === 2) {
      return { verdict: 'fail', detail: `lint-identities NOT RUN (exit 2) — an ESLint run that produced no parseable JSON has no opinion about identity diffs: ${tail(out, 8)}` }
    }
    if (r.code === 1) {
      const fresh = (r.stderr ?? '').split('\n').filter((l) => /^\s{2}\S/.test(l))
      return { verdict: 'fail', detail: `${String(fresh.length)} NEW lint identities vs ${ctx.baselines.lint}: ${fresh.slice(0, 5).map((l) => l.trim()).join(' ;; ')}` }
    }
    if (r.code !== 0) return { verdict: 'fail', detail: `lint-identities exited ${String(r.code)} (only 0 = "no new identity" is a pass): ${tail(out, 8)}` }
    const summary = (r.stdout ?? '').split('\n').find((l) => l.startsWith('baseline ')) ?? ''
    // The standing condition is disclosed, not asserted clean: `pnpm lint` is red at master by
    // ruling, and this leg's whole point is that red is not the same question as "new".
    return { verdict: 'pass', detail: `identity diff clean (${summary}) — exit code of \`pnpm lint\` is NOT the authority here; the identity set is` }
  },

  'artifacts-at-head'(ctx) {
    const args = ['scripts/check-artifacts-at-head.mjs']
    // Space-separated, not `--store-dir=…`: that instrument's own parser throws
    // `unknown argument: --store-dir=…` and dies BEFORE emitting any DSH-ARTIFACT-VERDICT line, so
    // the equal-sign form is not a style choice here. The first real run of this leg made exactly
    // that mistake, and the leg refused rather than going green on it — which is the fail-closed
    // rule earning its keep on the author's own bug.
    if (ctx.storeDir !== null) args.push('--store-dir', ctx.storeDir)
    const r = runCommand(process.execPath, args)
    ctx.capture('artifacts-at-head', r)
    if (r.error !== null) return { verdict: 'fail', detail: `check-artifacts-at-head could not be spawned: ${r.error}` }
    const out = `${r.stdout}\n${r.stderr}`
    const line = out.split('\n').find((l) => l.includes('DSH-ARTIFACT-VERDICT') && l.includes('script=check-artifacts-at-head'))
    if (line === undefined) {
      return { verdict: 'fail', detail: `no DSH-ARTIFACT-VERDICT line with script=check-artifacts-at-head (exit ${String(r.code)}): ${tail(out, 8)}` }
    }
    const field = (k) => new RegExp(`\\b${k}=(\\S+)`).exec(line)?.[1] ?? null
    const verdict = field('verdict')
    const drift = field('drift')
    if (verdict !== 'ok') {
      return { verdict: 'fail', detail: `committed install surface verdict=${verdict} reason=${String(field('reason'))}: ${tail(out, 8)}` }
    }
    if (drift !== null && drift !== '0') {
      return { verdict: 'fail', detail: `verdict=ok but drift=${drift} — the token contradicts itself, so neither can be trusted` }
    }
    if (r.code !== 0) {
      return { verdict: 'fail', detail: `verdict=ok but the instrument exited ${String(r.code)}; the token and the code disagree: ${tail(out, 6)}` }
    }
    return { verdict: 'pass', detail: `HEAD carries its own build (${line.trim()})` }
  },

  census(ctx) {
    // TINF M5 — the execution-mode switch. `legacy` (the default in this PR) is the shipped body
    // below, byte for byte; `plan` is the cutover above. A plan/aggregate refusal inside plan mode
    // returns `fail` with the code in its detail and NEVER re-enters the legacy body: a silent
    // fallback would make "the plan ran" unmeasurable, which is the failure this milestone removes.
    if (ctx.censusExecution === 'plan') return censusPlanLeg(ctx)
    // PREFLIGHT. The reason this exists is measured, not assumed: on a runner without the
    // gitignored pristine host checkout the census produced 57 failures wearing the product's
    // name — 38 file-level, whose error text is literally `no repo root with
    // tests/deepseek-harness-test-use`, and 19 named-leg assertions I then reproduced LOCALLY,
    // string for string, by hiding that one directory (same AssertionError in t2-blueprint-hash,
    // same MessagingError in p6t3-restart). Those legs resolve that checkout to spawn a host, so
    // on such a runner they are ungradeable, and running them anyway is not diligence — it is a
    // false accusation. Re-grading a stored report needs no checkout, hence the guard.
    if (ctx.censusJson === null && !existsSync(join(REPO_ROOT, 'tests', 'deepseek-harness-test-use'))) {
      return {
        verdict: 'refused',
        refuseReason: 'missing-test-use-checkout',
        detail:
          'REFUSED before spawning vitest: tests/deepseek-harness-test-use (the pristine test host, ' +
          'gitignored, pinned by tests/paths.mjs) is absent from this checkout, and census legs that ' +
          'resolve it cannot be graded here. Measured consequence of running anyway: 38 file-level + 19 ' +
          'named-leg failures, all reproducible by hiding that directory (evidence/a4-pr7/ci-gate/' +
          'FINDINGS.md, hosted run 37794562230). Provision it per docs/TEST_METHODS.md §2 to make the ' +
          'leg meaningful, or declare the refusal (--allow-refused census) so this checkout says out ' +
          'loud that the population was not measured here.',
      }
    }
    const baseline = parsePopulationBaseline(readFileSync(resolve(REPO_ROOT, ctx.baselines.census), 'utf8'))
    const reports = []
    if (ctx.censusJson !== null) {
      // Re-grade a stored report instead of re-running the suite: the same comparison code, no
      // ~100 s vitest. Used to re-check a published census and to show the escalation class on a
      // real report whose bytes are otherwise expensive to reproduce.
      const abs = resolve(process.cwd(), ctx.censusJson)
      if (!existsSync(abs)) return { verdict: 'fail', detail: `--census-json points at nothing: ${ctx.censusJson}` }
      reports.push({ jsonPath: abs, ids: ctx.idsFromReport(abs, 'census-json'), ...ctx.shapeFromReport(abs), gradedFromStoredReport: true })
    }
    for (let i = 1; ctx.censusJson === null && i <= ctx.censusCaptures; i += 1) {
      const jsonPath = censusCapturePath(REPO_ROOT, ctx.stamp, process.pid, i)
      if (i === 1) {
        // The suite's own fault-injection scratch; left over from an earlier run it changes what
        // the testkit lane sees, so every published census clears it first.
        rmSync(resolve(REPO_ROOT, 'packages/testkit/test/.tmp-fault'), { recursive: true, force: true })
      }
      // Only when an operator said so, and the value then appears on the leg line. A census that
      // passed under a raised clock and one that passed under the suite's default are different
      // claims, and the transcript has to distinguish them by itself.
      const run = ctx.timing.time('census-capture', 'nine-roots', () => runCommand('pnpm',
        censusVitestArgv({ jsonPath, testTimeout: ctx.censusTestTimeout })), { attempt: i })
      ctx.capture(`census-capture-${String(i)}`, run)
      if (run.error !== null) {
        return { verdict: 'fail', detail: `vitest could not be spawned: ${run.error}` }
      }
      if (!existsSync(jsonPath)) {
        // Exit 1 is EXPECTED (22 disclosed reds); the absence of the report is the real failure.
        return { verdict: 'fail', detail: `vitest exited ${String(run.code)} and wrote no JSON report to ${jsonPath}; a census with no report cannot be diffed: ${tail(run.stdout + run.stderr, 10)}` }
      }
      // TINF M3: the nine-root split the Actions step API cannot see. DERIVED from this capture's
      // report (max(end)-min(start) per root), because the nine roots run CONCURRENTLY inside this
      // one vitest process — there is no per-root loop to wrap. Best-effort: a report we cannot
      // read costs a row, never the leg.
      try {
        const report = JSON.parse(readFileSync(jsonPath, 'utf8'))
        for (const r of rowsFromVitestReport(report, { attempt: i })) {
          ctx.timing.record({
            phase: 'census-root',
            root: r.root,
            attempt: i,
            startedAt: r.startedAt,
            durationMs: r.durationMs,
            status: r.status,
          })
        }
      } catch (e) {
        ctx.timing.warn(`CENSUS_ROOT_DERIVATION_FAILED capture=${String(i)}: ${String(e && e.message ? e.message : e)}`)
      }
      reports.push({ jsonPath, ids: ctx.idsFromReport(jsonPath, `census-ids-${String(i)}`), ...ctx.shapeFromReport(jsonPath) })
    }

    const first = reports[0]
    // TWO CAPTURES ARE GRADED AS THE UNION OF WHAT THEY SAW, not as capture 1 with capture 2 as a
    // footnote. A red that appears once has happened: the baseline's own load-discipline note says
    // the COUNT moves with load and the identity SET is what must be defended, so the conservative
    // direction is union, and a family red seen once faces the re-sample protocol below instead of
    // disappearing because a second process finished differently.
    const currentIds = [...new Set(reports.flatMap((r) => r.ids))].sort()
    const declared = baseline.declaredTotals
    const totals = {
      files: first.files,
      legs: first.legs,
      declared,
      // "The count moved but the set did not" is a sentence this gate must be able to say out
      // loud, because a leg that VANISHES (into a collection error) also lowers a count. So the
      // note is printed whenever the counts differ from the baseline document's own figures, and
      // the escalation rule above is what decides whether a lower count is good news.
      moved: declared !== null && reports.some((r) => r.files !== declared.files || r.legs !== declared.legs),
      capturesAgree: reports.length < 2
        ? 'single capture'
        : reports.every((r) => r.ids.join('\n') === currentIds.join('\n'))
          ? `${String(reports.length)} captures, identical identity sets`
          : `${String(reports.length)} captures, identity sets DIFFER — graded as the union, so a red seen once is a red`,
      captured: reports.map((r) => `${String(r.files)}f/${String(r.legs)}l`).join(', '),
      totalsNote: `captured ${reports.map((r) => `${String(r.files)}f/${String(r.legs)}l`).join(', ')}` +
        (declared === null
          ? ' (baseline declares no totals; counts are context here)'
          : ` vs baseline-declared ${String(declared.files)} / ${String(declared.legs)}`),
    }
    let cmp = compareCensus(baseline.ids, currentIds, totals)

    // The disclosed load family, handled the way the baseline file demands: re-sample, publish
    // the rate, and let a red that survives be a red.
    let flakeNote = ''
    if (cmp.added.length > 0 && baseline.loadFamilies.length > 0) {
      const familyOf = (id) => baseline.loadFamilies.find((f) => id.includes(f))
      const fileOf = (id) => id.slice(id.indexOf(' ') + 1, id.indexOf('::'))
      const inFamily = cmp.added.filter((id) => familyOf(id) !== undefined)
      const outside = cmp.added.filter((id) => familyOf(id) === undefined)
      if (inFamily.length > 0 && outside.length > 0) {
        flakeNote = ` || NO TOLERANCE FOR THE OTHERS: ${String(inFamily.length)} new red(s) fall in a disclosed family ` +
          `(${baseline.loadFamilies.join(', ')}) and ${String(outside.length)} do not — the re-sample protocol covers only the family, ` +
          'so the leg fails on the undisclosed ones regardless of how the family re-samples.'
      }
      else if (inFamily.length > 0) {
        // The baseline's own words: "a family red is dismissed only by ≥3 re-samples whose rate you
        // publish". Every disclosed file that contributed a red is re-sampled — not one nominated
        // by this script — and one non-green re-sample anywhere keeps the red.
        const files = [...new Set(inFamily.map(fileOf))]
        const rates = []
        let allGreen = true
        for (const file of files) {
          let green = 0
          for (let k = 1; k <= ctx.resample; k += 1) {
            rmSync(resolve(REPO_ROOT, 'packages/testkit/test/.tmp-fault'), { recursive: true, force: true })
            const rp = censusResamplePath(REPO_ROOT, process.pid, file, k)
            const run = runCommand('pnpm', censusVitestArgv({ jsonPath: rp, testTimeout: ctx.censusTestTimeout, file }))
            ctx.capture(`census-resample-${file.replace(/[^a-zA-Z0-9]/g, '_')}-${String(k)}`, run)
            if (run.error !== null || !existsSync(rp)) continue
            if (ctx.idsFromReport(rp, `resample-ids-${file.replace(/[^a-zA-Z0-9]/g, '_')}-${String(k)}`).length === 0) green += 1
          }
          rates.push(`${file} ${String(green)}/${String(ctx.resample)} green`)
          if (green !== ctx.resample) allGreen = false
        }
        flakeNote = ` || LOAD FAMILY: every new red is inside a family the BASELINE discloses ` +
          `(${baseline.loadFamilies.join(', ')}); re-samples — ${rates.join('; ')}. ` +
          'The baseline\'s rule is that a family red is dismissed only by ≥3 re-samples whose rate you publish, and this is that rate. ' +
          'Its own published solo rate is ~2/8, so even 3/3 green is a sample and not a property: the family stays disclosed debt, ' +
          'never a known-green one.'
        if (allGreen) {
          cmp = compareCensus(baseline.ids, currentIds.filter((id) => familyOf(id) === undefined), totals)
        }
      }
    }
    else if (cmp.added.length > 0) {
      flakeNote = ' || NO DISCLOSED FAMILY: the baseline names no load family, so nothing here is excusable and no re-sample was run.'
    }

    const parts = [
      `roots: nine (packages/*/test) via the root vitest config; baseline ${ctx.baselines.census} = ${String(baseline.titledCount)} titled reds + ${String(baseline.collectionCount)} collection files; ${cmp.totals.totalsNote}; ${cmp.totals.capturesAgree}`,
    ]
    // The clock is part of the claim. One walk leg in this suite takes 4.1–5.3 s and the suite sets
    // no testTimeout, so under the 5000 ms default its verdict is a race with the scheduler
    // (measured in DIAGNOSTIC-G: 5270 ms, PASSED, once the budget was raised — the assertion never
    // changed). Silence about the budget would let a pass under 20 s be read as a pass, full stop.
    parts.push(ctx.censusTestTimeout === null
      ? 'clock: the suite\'s own testTimeout (set nowhere, so vitest\'s 5000 ms default)'
      : `clock: --testTimeout=${String(ctx.censusTestTimeout)} ms, an operator override above the 5000 ms default`)
    if (reports.length > 0 && reports.every((r) => r.gradedFromStoredReport === true)) {
      parts.push('UNRERUN: graded from a stored vitest report (--census-json); no suite executed here, ' +
        `so this leg vouches for the comparison, not for the tree under test: ${reports[0].jsonPath}`)
    }
    // Named before anything cites it — the first version declared it after the `parts.push` that
    // referenced it and the leg died in the temporal dead zone, which is a two-line way of being a
    // broken instrument. It still produced a verdict, because of the `finally` guard.
    const sidecar = `census-comparison-${ctx.stamp}-${String(process.pid)}.json`
    const countsNote = countsSentence(cmp.totals, cmp.setIdentical)
    if (countsNote !== '') parts.push(countsNote)
    if (cmp.escalations.length > 0) parts.push(`ESCALATION (a lower red count is NOT a fix here): ${cmp.escalations.join(' // ')}`)
    if (cmp.newReds.length > 0) parts.push(`NEW RED(S) ${String(cmp.newReds.length)}: ${cmp.newReds.slice(0, 4).join(' ;; ')}${cmp.newReds.length > 4 ? ` (+${String(cmp.newReds.length - 4)} more)` : ''}`)
    if (cmp.newCollections.length > 0) parts.push(`NEW COLLECTION-ERROR FILE(S) ${String(cmp.newCollections.length)}: ${cmp.newCollections.join(' ;; ')}`)
    if (cmp.resolved.length > 0) parts.push(`resolved ${String(cmp.resolved.length)} (allowed: the stage may remove baseline debt, never add any)`)
    if (cmp.setIdentical) parts.push('identity set IDENTICAL to the published baseline')
    // Cite the sidecar by name: a transcript that says "there is a JSON somewhere in scratch/" is a
    // transcript a reader cannot check three runs later.
    parts.push(`comparison written to ${CENSUS_SIDECAR_REL}/${sidecar}`)

    ctx.writeJson(sidecar, {
      head: git(['rev-parse', 'HEAD']),
      baseline: ctx.baselines.census,
      baselineIds: baseline.ids,
      reports: reports.map((r) => ({ jsonPath: r.jsonPath, files: r.files, legs: r.legs, ids: r.ids })),
      comparison: { ...cmp, baseline: undefined, current: undefined },
    })

    return {
      verdict: cmp.verdict,
      detail: `${parts.join(' — ')}${flakeNote}`,
      data: { reports, comparison: cmp },
    }
  },
}

// ─────────────────────────────────────────────────────────────────────────────────── CLI ───────

function parseArgs(argv) {
  const opts = {
    full: false,
    only: null,
    skip: [],
    census: false,
    censusCaptures: 1,
    censusJson: null,
    // The wall-clock budget the census runs under. `null` means "whatever the suite's own config
    // says", and the suite sets none, so today that is vitest's 5000 ms default — which measurement
    // says is a coin flip for one walk leg on a loaded box (evidence/a4-pr7/ci-gate/transcripts/
    // DIAGNOSTIC-G-timeout-not-assertion.txt: the leg takes 4.1–4.6 s and crossed the budget on 3
    // captures of 8, while the same tree at a 20 s budget yields exactly the published 22
    // identities). This is an OPERATOR knob, not a tolerance: it moves the instrument's clock,
    // never the identity set it reports, and the value in force is printed on the census leg line
    // so a pass reads as "passed under a 20 s budget" instead of "passed".
    censusTestTimeout: null,
    // TINF M5 — the census EXECUTION MODE. `legacy` is the default in this PR so merging this
    // change moves nothing; `plan` is the cutover (plan → execute → aggregate → same token). The
    // three knobs below are plan-mode only and are REFUSED with `legacy` rather than silently
    // ignored: a flag that does nothing is a claim the operator cannot check.
    censusExecution: 'legacy',
    censusShards: 1,
    censusDryRun: null,
    censusBuildStamp: null,
    resample: 3,
    // Legs whose `refused` verdict this invocation accepts. Declaring a refusal in the command
    // line is the whole design: the exemption is reviewable in the diff of the workflow, not
    // inferred from a green run.
    allowRefused: [],
    storeDir: process.env.DSH_CI_STORE_DIR ?? null,
    transcriptDir: null,
    baselines: { ...BASELINES },
    selfTest: false,
    checkTranscript: null,
    listLegs: false,
    help: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a === '--help' || a === '-h') opts.help = true
    else if (a === '--full') opts.full = true
    else if (a === '--census') opts.census = true
    else if (a === '--census-captures') opts.censusCaptures = Number(argv[(i += 1)])
    else if (a === '--census-json') opts.censusJson = argv[(i += 1)]
    else if (a === '--census-test-timeout') opts.censusTestTimeout = Number(argv[(i += 1)])
    else if (a === '--census-execution') opts.censusExecution = String(argv[(i += 1)])
    else if (a === '--census-shards') opts.censusShards = Number(argv[(i += 1)])
    else if (a === '--census-dry-run') opts.censusDryRun = argv[(i += 1)]
    else if (a === '--census-build-stamp') opts.censusBuildStamp = argv[(i += 1)]
    else if (a === '--resample') opts.resample = Number(argv[(i += 1)])
    else if (a === '--allow-refused') opts.allowRefused.push(...String(argv[(i += 1)]).split(',').map((x) => x.trim()).filter(Boolean))
    else if (a === '--only') {
      // Repeated --only ACCUMULATES, like --skip beside it. It used to overwrite, so
      // `--only graph-parse --only state-freshness` silently ran ONE leg and printed legs=1 — a
      // verification that looks like it covered two things and covered one. Measured the hard way
      // while adding the state-freshness leg, which is why the fix is here and not a comment.
      const names = String(argv[(i += 1)]).split(',').map((s) => s.trim()).filter(Boolean)
      opts.only = [...(opts.only ?? []), ...names]
    }
    else if (a === '--skip') opts.skip.push(...String(argv[(i += 1)]).split(',').map((s) => s.trim()).filter(Boolean))
    else if (a === '--store-dir') opts.storeDir = argv[(i += 1)]
    else if (a === '--transcript-dir') opts.transcriptDir = argv[(i += 1)]
    else if (a === '--baseline-census') opts.baselines.census = argv[(i += 1)]
    else if (a === '--baseline-fence') opts.baselines.fence = argv[(i += 1)]
    else if (a === '--baseline-lint') opts.baselines.lint = argv[(i += 1)]
    else if (a === '--self-test') opts.selfTest = true
    else if (a === '--check-transcript') opts.checkTranscript = argv[(i += 1)]
    else if (a === '--list-legs') opts.listLegs = true
    else if (a === '--authority-candidate') opts.authorityCandidate = argv[(i += 1)]
    else if (a === '--authority-expected-digest') opts.authorityExpectedDigest = argv[(i += 1)]
    else throw new Error(`unknown argument: ${String(a)}`)
  }
  if (opts.censusTestTimeout !== null && !(Number.isFinite(opts.censusTestTimeout) && opts.censusTestTimeout >= 1000)) {
    throw new Error(`--census-test-timeout wants a whole number of ms >= 1000, got ${String(opts.censusTestTimeout)}`)
  }
  if (!Number.isInteger(opts.censusCaptures) || opts.censusCaptures < 1) throw new Error('--census-captures must be a positive integer')
  if (opts.censusExecution !== 'legacy' && opts.censusExecution !== 'plan') {
    throw new Error(`--census-execution must be legacy or plan, got ${String(opts.censusExecution)}`)
  }
  if (!Number.isInteger(opts.censusShards) || opts.censusShards < 1) throw new Error('--census-shards must be a positive integer')
  // The plan-only knobs are REFUSED with legacy, not ignored: an operator who passed them and got
  // the legacy path would believe a plan ran when none did.
  if (opts.censusExecution === 'legacy') {
    const planOnly = []
    if (opts.censusShards !== 1) planOnly.push('--census-shards')
    if (opts.censusDryRun !== null) planOnly.push('--census-dry-run')
    if (opts.censusBuildStamp !== null) planOnly.push('--census-build-stamp')
    if (planOnly.length > 0) {
      throw new Error(`${planOnly.join(', ')} only affect the plan path; pass --census-execution plan`)
    }
  }
  if (opts.censusDryRun !== null && opts.censusExecution !== 'plan') {
    throw new Error('--census-dry-run implies --census-execution plan')
  }
  if (opts.censusDryRun !== null && opts.censusJson !== null) {
    throw new Error('--census-dry-run replays recorded captures; it cannot be combined with --census-json')
  }
  if (opts.censusExecution === 'plan' && opts.censusJson !== null) {
    throw new Error('--census-json is the legacy re-grade path; plan mode builds and grades a current plan')
  }
  if (!Number.isInteger(opts.resample) || opts.resample < 3) throw new Error('--resample must be an integer ≥3 (the published baseline rule)')
  const unknown = [...(opts.only ?? []), ...opts.skip].filter((n) => !LEG_ORDER.includes(n))
  if (unknown.length > 0) throw new Error(`unknown leg name(s): ${unknown.join(', ')} (known: ${LEG_ORDER.join(', ')})`)
  return opts
}

/** Reduce a vitest JSON report to fail-set identities by CALLING the existing tool. */
function idsFromReport(jsonPath, label) {
  const r = runCommand(process.execPath, ['scripts/fail-set.mjs', 'capture', jsonPath])
  if (r.code !== 0) throw new Error(`${label}: scripts/fail-set.mjs capture exited ${String(r.code)}: ${tail(r.stdout + r.stderr, 5)}`)
  return [...new Set(r.stdout.split('\n').filter((l) => /^(TEST|FILE)\s/.test(l)))].sort()
}

/** Files and registered legs, for context lines only. */
function shapeFromReport(jsonPath) {
  const report = JSON.parse(readFileSync(jsonPath, 'utf8'))
  const files = Array.isArray(report?.testResults) ? report.testResults : []
  let legs = 0
  for (const f of files) legs += Array.isArray(f?.assertionResults) ? f.assertionResults.length : 0
  return { files: files.length, legs }
}

function main(argv) {
  // Hardening, not the diagnosis (see evidence §9: the 2d3e9c76 census died of an
  // unbounded burst truncating the graded file, not of a stream error): a reader
  // that hangs up on the transcript must not be able to take the gate down before
  // it states its verdict. EPIPE/EOF only; every other stream error still
  // propagates. Losing a write is never silent — the workflow re-grades the
  // transcript by the missing-token rule (census-runtime.yml:311-316 ⇒ this file's
  // --check-transcript return, :1305-1309), which is job-failing. See guardStdout.
  guardStdout(process.stdout)
  guardStdout(process.stderr)
  const opts = parseArgs(argv)
  // §7.4 reader-candidate flags: both-or-neither, refused BEFORE any leg runs — a
  // half-given pair never reaches the default path as a silent legacy run. Presence,
  // not truthiness: empty values are "given" and fail closed downstream.
  {
    const hasFile = Object.hasOwn(opts, 'authorityCandidate')
    const hasDigest = Object.hasOwn(opts, 'authorityExpectedDigest')
    if (hasFile !== hasDigest) {
      process.stdout.write('REFUSED AUTHORITY_CANDIDATE_ARGS_INCOMPLETE: --authority-candidate and --authority-expected-digest must be given together (explicit selection is never half-given; with NEITHER flag the default is the live pointer when it exists, else the legacy graph block)\n')
      return 2
    }
    if (hasFile) AUTHORITY_CANDIDATE = { file: opts.authorityCandidate, expectedDigest: opts.authorityExpectedDigest }
  }

  if (opts.help) {
    process.stdout.write([
      'usage: node scripts/ci-pr-gate.mjs [options]',
      '',
      '  (no flags)            required legs; the census prints a named SKIP (it is the heaviest leg)',
      '  --full                every leg, and ANY skip is a failure (this is what CI runs)',
      '  --census              include the nine-root census (~100 s here; see evidence/a4-pr7/ci-gate)',
      '  --census-captures N   capture the census N times (plan A1.2.1 wants 2 before a NEW baseline)',
      '  --census-json FILE    grade a stored vitest JSON report instead of re-running the suite',
      '  --census-test-timeout MS',
      "                        run the suite with --testTimeout=MS; the suite sets none, so the",
      '                        default is vitest\'s 5000 ms. The value in force is printed on the',
      '                        census leg line: a pass states the clock it passed under.',
      '  --census-execution legacy|plan',
      '                        how the census leg executes: `legacy` (default) is the shipped body;',
      '                        `plan` builds the M4 plan, verifies it, runs every planned task,',
      '                        aggregates, and prints the SAME DSH-CI-VERDICT token. A plan or',
      '                        aggregate refusal is a RED census with a named code — never a',
      '                        fallback to legacy.',
      '  --census-shards N     (plan only) split the results into N census-shard artifacts — an',
      '                        ARTIFACT LAYOUT, not independent Worlds/processes (default 1)',
      '  --census-dry-run DIR  (plan only) replay recorded captures from DIR (census-replay-N.json',
      '                        written by a live plan run, or census-capture-N.json vitest reports)',
      '                        without a host: the whole plan→results→aggregate path, offline',
      '  --census-build-stamp F',
      '                        (plan only) use/verify a recorded build stamp instead of computing',
      '                        one from the real install surfaces; an absent file is a RED census',
      '  --resample N          load-family re-samples (>=3, the published baseline rule)',
      '  --only a,b,c          run a subset (RED controls, review re-runs)',
      '  --skip a,b            skip a leg, named on the token channel',
      '  --store-dir PATH      pnpm store for install + artifacts-at-head (this repo needs it sandboxed)',
      '  --transcript-dir DIR  write one full capture per leg',
      '  --check-transcript F  grade a transcript by the missing-token rule (no token => fail)',
      '  --self-test           pin the verdict algebra in milliseconds',
      '  --list-legs           leg names and whether each is required',
      '',
      'verdict channel: DSH-CI-LEG leg=… verdict=pass|fail|skip …  then exactly one',
      '                 DSH-CI-VERDICT pass|fail … ; a missing DSH-CI-VERDICT means FAIL.',
      '',
    ].join('\n'))
    return 0
  }

  if (opts.listLegs) {
    for (const name of LEG_ORDER) {
      process.stdout.write(`${name}\t${OPTIONAL_BY_DEFAULT.has(name) && !opts.full ? 'opt-in (SKIP by default)' : 'required'}\n`)
    }
    return 0
  }

  if (opts.checkTranscript !== null) {
    const abs = resolve(process.cwd(), opts.checkTranscript)
    const checked = checkTranscript(readFileSync(abs, 'utf8'))
    process.stdout.write(`DSH-CI-TRANSCRIPT-CHECK ${checked.verdict} class=${String(checked.klass ?? 'unknown')} :: ${checked.reason}\n`)
    return checked.verdict === 'pass' ? 0 : 1
  }

  if (opts.selfTest) return selfTest()

  const scratchDir = resolve(REPO_ROOT, CENSUS_SIDECAR_REL)
  mkdirSync(scratchDir, { recursive: true })
  // Only the LEGACY capture writes under CENSUS_CAPTURE_REL. The plan path writes beside its
  // transcript (or, with no transcript dir, creates its own directory when it needs it), so it must
  // not pre-create a checkout directory it never uses — that is exactly the cross-run coupling
  // finding 1 was about.
  if (opts.censusExecution !== 'plan') mkdirSync(resolve(REPO_ROOT, CENSUS_CAPTURE_REL), { recursive: true })
  const transcriptDir = opts.transcriptDir === null ? null : resolve(process.cwd(), opts.transcriptDir)
  if (transcriptDir !== null) mkdirSync(transcriptDir, { recursive: true })

  // ── TINF M3 shadow timing ──────────────────────────────────────────────────────────────────
  // The file goes NEXT TO the transcripts (the artifact the workflow already uploads), and only
  // when a transcript dir was asked for: a default local run writes nothing, so its behaviour and
  // its output are byte-identical to before this milestone. `identity` carries the product merge
  // tree and (when the workflow exported it) the pinned host commit — the two identities the memo
  // wants a timing row to be attributable to.
  const runStamp = evidenceStamp(new Date().toISOString())
  const timingIdentity = (() => {
    const parts = []
    try {
      const tree = git(['rev-parse', 'HEAD^{tree}'])
      if (tree !== null) parts.push(`product_merge_tree=${tree}`)
      const head = git(['rev-parse', 'HEAD'])
      if (head !== null) parts.push(`head=${head}`)
    } catch { /* a timing identity is best-effort by construction; it never gates anything */ }
    if (process.env.TEST_USE_SHA) parts.push(`host_commit=${process.env.TEST_USE_SHA}`)
    return parts.join(';')
  })()
  const timing = createTimer({ dir: transcriptDir, runId: `${runStamp}-${String(process.pid)}`, identity: timingIdentity })

  const ctx = {
    storeDir: opts.storeDir,
    baselines: opts.baselines,
    stamp: runStamp,
    timing,
    censusCaptures: opts.censusCaptures,
    censusTestTimeout: opts.censusTestTimeout,
    censusJson: opts.censusJson,
    // TINF M5: the execution mode and its plan-only knobs. `legacy` is the default, so every
    // existing invocation (pr-gate.yml, census-runtime.yml before its one-line switch, --self-test)
    // keeps executing the body it executed before this file changed.
    censusExecution: opts.censusExecution,
    censusShards: opts.censusShards,
    censusDryRun: opts.censusDryRun,
    censusBuildStamp: opts.censusBuildStamp,
    transcriptDir,
    resample: opts.resample,
    scratchDir,
    capture(label, r) {
      captureCommand(label, r, { transcriptDir })
    },
    /** Structured evidence for a leg whose verdict is a SET, not a boolean. */
    writeJson(name, obj) {
      writeFileSync(join(scratchDir, name), `${JSON.stringify(obj, null, 2)}\n`)
    },
    idsFromReport,
    shapeFromReport,
  }

  const wanted = opts.only ?? LEG_ORDER
  // ONE object holds every number the final token states. On the first draft the skip NAMES lived
  // in a sibling array while the token builder read `counts.skipped`, so the run died with a
  // TypeError between the last leg line and the token — i.e. it produced exactly the tokenless
  // output that this gate is defined to treat as a failure. That crash is reproduced on demand in
  // evidence/a4-pr7/ci-gate/transcripts/RED-CONTROL-E-tokenless-run.txt.
  // A verdict channel that can crash on its own bookkeeping is not a channel.
  const counts = { pass: 0, fail: 0, skip: 0, legs: 0, skipped: [], refused: 0, refusedList: [] }
  const started = Date.now()
  process.stdout.write(
    `DSH-CI-RUN head=${String(git(['rev-parse', '--short', 'HEAD']) ?? 'unknown')} mode=${opts.full ? 'full' : 'default'} ` +
      `node=${process.version} cwd=${REPO_ROOT} store-dir=${String(ctx.storeDir ?? 'default')} ` +
      `allow-refused=${(opts.allowRefused ?? []).length > 0 ? opts.allowRefused.join(',') : 'none'} ` +
      `available_parallelism=${String(availableParallelism())} workers=${String(CENSUS_MAX_WORKERS)}\n`,
  )

  // The token is printed from a `finally` and guarded by a flag: a throw anywhere in the loop —
  // including one in this file's own bookkeeping, which happened for real on the first draft —
  // still states a verdict. "No token" is a rule for OTHER people's transcripts; this process
  // never gets to be the one that relies on it.
  let tokenPrinted = false
  const printToken = (verdict, extra = '') => {
    const secs = Number(((Date.now() - started) / 1000).toFixed(1))
    process.stdout.write(`${finalToken(verdict, counts)} seconds=${String(secs)}${extra}\n`)
    tokenPrinted = true
  }
  try {
      for (const name of LEG_ORDER) {
        if (!wanted.includes(name)) {
          continue
        }
        if (opts.skip.includes(name)) {
          counts.skip += 1
          counts.legs += 1
          counts.skipped.push(name)
          process.stdout.write(`${legLine({ leg: name, verdict: 'skip', seconds: 0, detail: `skipped by explicit --skip ${name}` })}\n`)
          continue
        }
        if (!opts.full && !opts.census && opts.censusJson === null && OPTIONAL_BY_DEFAULT.has(name) && opts.only === null) {
          counts.skip += 1
          counts.legs += 1
          counts.skipped.push(name)
          process.stdout.write(
            `${legLine({
              leg: name,
              verdict: 'skip',
              seconds: 0,
              detail: 'NOT RUN — heaviest leg, opt-in. Enable with --census (or --full, which is what CI runs). A named skip is a disclosure, never a silence.',
            })}\n`,
          )
          continue
        }
        counts.legs += 1
        const legStarted = Date.now()
        let result
        try {
          // Shadow timing: sync legs stay sync (tinf-timing's time() passes a non-thenable return
          // through untouched), the throw is re-thrown into this same catch, and nothing reads the
          // recorded row. A recording failure becomes a warning string, never an exception.
          result = timing.time('leg', name, () => LEGS[name](ctx))
        } catch (e) {
          // A leg that could not be graded is a fail, stated as one, with the cause. The gate still
          // reaches its final token — the run never ends in silence.
          result = { verdict: 'fail', detail: `leg threw: ${String(e && e.message ? e.message : e)}` }
        }
        if (result.verdict === 'skip' && opts.full) {
          // A leg that abstains in a full run has abstained from the merge gate.
          result = { verdict: 'fail', detail: `(under --full a skip is a failure) ${result.detail}` }
        }
        const outcome = applyRefusalPolicy(name, result, opts.allowRefused)
        const seconds = Number(((Date.now() - legStarted) / 1000).toFixed(1))
        counts[outcome.verdict] += 1
        if (outcome.verdict === 'refused') {
          counts.refusedList.push(name)
          // A separate machine token: an operator who greps for refusals must not have to parse
          // prose, and a dashboard that counts `verdict=pass` must not quietly absorb this leg.
          process.stdout.write(
            `DSH-CI-REFUSED leg=${name} declared=yes reason=${String(outcome.refuseReason ?? 'unspecified')}\n`,
          )
        }
        process.stdout.write(
          `${legLine({ leg: name, verdict: outcome.verdict, seconds, detail: outcome.detail })}\n`,
        )
        // The token line stays greppable by truncating; the whole sentence goes on the next line,
        // because the census detail is the finding itself and a reviewer must be able to read it.
        if (String(outcome.detail).length > 400) {
          process.stdout.write(`  detail[${name}]: ${String(outcome.detail).replace(/\s+/g, ' ').trim()}\n`)
        }
      }

    const failBySkip = opts.full && counts.skip > 0
    // Flush BEFORE the token so the token stays the last thing a reader sees. Silent on success;
    // a recording failure is a named warning line (never a verdict, never an exit code).
    const flushed = timing.flush()
    if (flushed.warnings.length > 0) {
      process.stdout.write(`  [tinf-timing] WARN ${flushed.warnings.join(' ;; ')} (timing is shadow: no verdict is affected)\n`)
    } else if (flushed.path !== null) {
      process.stdout.write(`  [tinf-timing] ${String(flushed.rows)} row(s) -> ${String(flushed.path)}\n`)
    }
    printToken(counts.fail > 0 || failBySkip ? 'fail' : 'pass')
  }
  finally {
    if (!tokenPrinted) {
      printToken('fail', " harness=aborted detail=a leg threw past the per-leg catch; a run that never stated a verdict is a failure")
    }
    // Idempotent and exception-free by construction: the aborted path also gets its rows on disk.
    try { timing.flush() } catch { /* a clock may never take the gate down */ }
  }

  return counts.fail > 0 || (opts.full && counts.skip > 0) ? 1 : 0
}

function git(args) {
  const r = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : null
}

// ───────────────────────────────────────────────────────────────────────────────── self-test ──

/**
 * Pinned verdict algebra, on synthetic inputs, in milliseconds. These are the cases a live run
 * cannot show you cheaply: the escalation (a red vanishing into a collection error), the
 * "counts moved but the set did not" case, and the missing-token rule. `--self-test` is the
 * leg-level guarantee that the ALGEBRA still bites between the expensive live controls.
 */
function selfTest() {
  const fails = []
  let ran = 0
  const ok = (cond, what) => {
    ran += 1
    if (!cond) fails.push(what)
  }

  const md = [
    '# POPULATION BASELINE',
    '## titled reds (file > full name), sorted:',
    'packages/a/test/x.test.ts > Suite the one that fails',
    'packages/a/test/y.test.ts > Suite two',
    '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
    'packages/b/test/broken.test.ts',
    '## PUBLISHED CORRECTION (round 38) — the p6t1-parallel family note above was too comfortable',
    'packages/slow/test/slow.test.ts',
  ].join('\n')
  const base = parsePopulationBaseline(md)
  ok(base.ids.length === 3, 'baseline parses to 3 identities')
  ok(base.titledCount === 2 && base.collectionCount === 1, 'baseline splits titled vs collection')
  ok(base.flakyFamilyDisclosed === true, 'baseline tolerance authority detected from its prose')
  // The tolerance is READ FROM THE DOCUMENT. This is the pin against the first draft's defect,
  // which hardcoded one family: the day a second load-sensitive leg went red, a hardcoded list had
  // no way to know, and the only fix available to the author would have been to edit the gate —
  // i.e. to write one's own exemption.
  ok(base.loadFamilies.includes('p6t1-parallel'), 'a family named in prose ("the … family") is recognised')
  ok(base.loadFamilies.includes('packages/slow/test/slow.test.ts'), 'a path named in prose is recognised as a family file too')
  ok(!base.loadFamilies.includes('packages/a/test/x.test.ts'),
    'the IDENTITY LIST is not a family list — reading the debt section as a disclosure would excuse every baseline red at once')
  ok(parseLoadFamilies('# nothing\n## titled reds\npackages/a/test/x.test.ts > y\n## collection-error files:\npackages/b/test/broken.test.ts\n').length === 0,
    'a baseline that names no family excuses nothing (no prose, no tolerance, no re-sample)')
  ok(parseLoadFamilies(readFileSync(resolve(REPO_ROOT, BASELINES.census), 'utf8')).includes('p6t1-parallel'),
    `the family in force today is read from the committed baseline (${BASELINES.census}), not from a constant here`)

  // The LIVE reference, asserted against the LIVE document (the fixtures above prove grammar only).
  // The census leg grades against this file, so retargeting it has to break an assertion here — that
  // is the whole point of pinning it: nobody can widen or narrow what the gate excuses in prose.
  // loadFamilies is pinned too, because every word of that document outside its identity sections is
  // mined for family names, so a sentence added for the reader's benefit can silently grant an
  // exemption to a whole file. Re-derive all of these by running the capture command recorded in the
  // baseline document itself; never by editing this line to match what the last run printed.
  {
    const live = parsePopulationBaseline(readFileSync(resolve(REPO_ROOT, BASELINES.census), 'utf8'))
    ok(
      live.declaredTotals !== null
        && live.declaredTotals.files === 626 && live.declaredTotals.legs === 7936
        && live.ids.length === 0 && live.titledCount === 0 && live.collectionCount === 0
        && live.retiredToEmpty !== undefined
        && live.retiredToEmpty.count === 9 && live.retiredToEmpty.predecessor === '2b1099d7'
        && live.retiredToEmpty.ids.length === 9
        && live.loadFamilies.length === 1 && live.loadFamilies[0] === 'p6t1-parallel',
      'the COMMITTED baseline parses to the corpus and tolerance it declares: 626/7936, 0 tolerated ids (9 RETIRED-TO-EMPTY against predecessor 2b1099d7, bound to that document\'s set by the parser), 0 collection files, 1 disclosed load family (p6t1-parallel; the second predecessor family was a prose artefact of the now-retired p6t6 red — U7-1/EB2-C restatement at 27a818456: two captures, nine roots, --testTimeout=90000, identical empty sets; the nine retired by TEST-side observer repair with planted-wrong-value mutation controls, product source untouched)',
    )
    // The predecessor the pointer names must itself still parse to exactly the set that was retired:
    // a retirement bound to a document that has since been edited would be bound to nothing.
    const pred = parsePopulationBaseline(readFileSync(resolve(REPO_ROOT, 'dev/agent-workflow/evidence/a4-pr7/population-baseline/nine-root-2b1099d7.md'), 'utf8'))
    ok(
      pred.ids.length === 9 && JSON.stringify(pred.ids) === JSON.stringify(live.retiredToEmpty?.ids ?? []),
      'the predecessor 2b1099d7 still parses to the exact nine identities the live baseline retires (history unedited, binding live)',
    )
  }

  let threw = false
  try {
    parsePopulationBaseline('# nothing here\n')
  }
  catch {
    threw = true
  }
  ok(threw, 'a baseline that parses to nothing REFUSES instead of passing')

  // Zero of a KIND is a legal state; zero of EVERYTHING is a changed document. Both are pinned,
  // because the first one is the case the old guard got wrong and the second is the case it got right.
  const zeroCollection = parsePopulationBaseline([
    '## titled reds (file > full name), sorted:',
    'packages/a/test/x.test.ts > Suite the one that fails',
    '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
    '# NONE — every collection error in this corpus has been repaired.',
  ].join('\n'))
  ok(
    zeroCollection.ids.length === 1 && zeroCollection.collectionCount === 0,
    'ZERO collection files parses — repairing every collection error is expressible, not a refusal',
  )

  // RETIRED-TO-EMPTY: an emptied baseline is expressible ONLY as a claimed, named, per-identity
  // retirement bound to its predecessor. Each control below is one way of faking that claim, and
  // each must REFUSE. The predecessor is injected (the parser takes a reader) so the controls do not
  // depend on any committed file.
  {
    const PRED = [
      '## titled reds (file > full name), sorted:',
      'packages/a/test/x.test.ts > Suite the one that fails',
      'packages/a/test/y.test.ts > Suite two',
      '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
      '# NONE',
    ].join('\n')
    const reader = (id) => {
      if (id === 'predx') return PRED
      throw new Error(`no such baseline ${String(id)}`)
    }
    const emptied = (sentinel, retired) => [
      '## titled reds (file > full name), sorted:',
      ...(sentinel === null ? [] : [sentinel]),
      '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
      '# NONE',
      ...(retired === null ? [] : ['## RETIREMENT — the retired identities', ...retired]),
      '## some prose',
      'prose that names packages/zzz/test/prose-only.test.ts in passing',
    ].join('\n')
    const both = ['packages/a/test/x.test.ts > Suite the one that fails', 'packages/a/test/y.test.ts > Suite two']
    const refuses = (md, why) => {
      let threwHere = false
      let msg = ''
      try {
        parsePopulationBaseline(md, { readPredecessor: reader })
      }
      catch (e) {
        threwHere = true
        msg = e instanceof Error ? e.message : String(e)
      }
      ok(threwHere, `RETIRED-TO-EMPTY negative control REFUSES: ${why}${threwHere ? '' : ' (it parsed!)'}`)
      return msg
    }

    // positive: the honest emptying parses, and only to the empty set.
    const good = parsePopulationBaseline(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', both), { readPredecessor: reader })
    ok(good.ids.length === 0 && good.retiredToEmpty?.count === 2 && good.retiredToEmpty?.predecessor === 'predx',
      'RETIRED-TO-EMPTY positive control: a sentinel + a retirement table equal to the predecessor set parses to ZERO tolerated ids')
    ok(!good.loadFamilies.some((f) => f.includes('packages/a/test/')),
      'a RETIRED identity is never mined as a load family (retiring a red must not grant its file a re-sample excuse)')

    // (1) an empty section with NO sentinel still refuses — the original hazard — and it refuses
    //     FOR THAT REASON (the message is asserted: a refusal that came from a later null
    //     dereference would pass a bare "it threw" check while proving nothing; measured, the
    //     first draft of this control did exactly that).
    const noSentinelMsg = refuses(emptied(null, null), 'empty sections WITHOUT the sentinel (and no retirement table)')
    ok(/NO RETIRED-TO-EMPTY sentinel/.test(noSentinelMsg), `the no-sentinel refusal names its reason (got: ${noSentinelMsg.slice(0, 120)})`)
    const noSentinelTableMsg = refuses(emptied(null, both), 'empty sections WITHOUT the sentinel, even with a retirement table present')
    ok(/NO RETIRED-TO-EMPTY sentinel/.test(noSentinelTableMsg), `a retirement table without the sentinel is refused for the missing sentinel (got: ${noSentinelTableMsg.slice(0, 120)})`)
    // (2) a renamed header still refuses, sentinel or not (covered again below for the no-sentinel case).
    refuses(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', both).replace('## titled reds', '## titled red'),
      'a renamed titled-reds header, even with a sentinel present')
    // (3) a sentinel over a NON-empty tolerated list refuses — a stale emptying claim.
    refuses([
      '## titled reds (file > full name), sorted:',
      '# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx',
      'packages/a/test/x.test.ts > Suite the one that fails',
      '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
      '# NONE',
    ].join('\n'), 'a sentinel while an identity is still tolerated')
    // (4) THE BINDING: a retirement table that does not EQUAL the predecessor's set refuses —
    //     fewer (silent deletion), more (invented debt), and a same-size swap.
    refuses(emptied('# RETIRED-TO-EMPTY: 1 titled reds retired against predecessor predx', [both[0]]),
      'a retirement table SMALLER than the predecessor set (count agrees with the table, but one tolerated red is unaccounted for)')
    refuses(emptied('# RETIRED-TO-EMPTY: 3 titled reds retired against predecessor predx', [...both, 'packages/a/test/z.test.ts > Never tolerated']),
      'a retirement table LARGER than the predecessor set (invented debt)')
    refuses(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', [both[0], 'packages/a/test/z.test.ts > Never tolerated']),
      'a same-size retirement table with one identity SWAPPED')
    // (5) the declared count must equal the table.
    refuses(emptied('# RETIRED-TO-EMPTY: 3 titled reds retired against predecessor predx', both),
      'a sentinel count that disagrees with the retirement table')
    // (6) a sentinel with no retirement section at all.
    refuses(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', null),
      'a sentinel with no retirement section (unbacked count)')
    // (7) a predecessor nobody can open, and a predecessor that is itself an emptied document.
    refuses(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor nosuch', both),
      'a sentinel naming a predecessor that cannot be read')
    const chainReader = (id) => (id === 'predx'
      ? emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predy', both)
      : PRED)
    let threwChain = false
    try {
      parsePopulationBaseline(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', both), { readPredecessor: chainReader })
    }
    catch {
      threwChain = true
    }
    ok(threwChain, 'RETIRED-TO-EMPTY negative control REFUSES: a predecessor that is itself an emptied baseline (emptied documents may not vouch for each other)')
    // (8) two sentinels refuse.
    refuses(emptied('# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx\n# RETIRED-TO-EMPTY: 2 titled reds retired against predecessor predx', both),
      'two RETIRED-TO-EMPTY sentinels in one document')
  }

  let threwRenamed = false
  try {
    parsePopulationBaseline('## titled red (renamed by mistake)\npackages/a/test/x.test.ts > S a red\n')
  }
  catch {
    threwRenamed = true
  }
  ok(
    threwRenamed,
    'a renamed identity-section header still REFUSES — the hazard the emptiness guard exists for',
  )

  // 1. counts moved, set identical → pass, and the move is stated.
  const moved = compareCensus(base.ids, [...base.ids].reverse(), { files: 999, legs: 12345, moved: true })
  ok(moved.verdict === 'pass' && moved.setIdentical, 'counts moved with an identical set ⇒ pass (identity sets, never totals)')

  // 1b. the baseline's OWN totals, newest-first across both spellings it uses.
  const withTotals = parsePopulationBaseline([
    '# POPULATION BASELINE',
    '# files 500 | registered legs 6262 | titled reds 19',
    '## titled reds (file > full name), sorted:',
    'packages/a/test/x.test.ts > Suite the one that fails',
    '## collection-error files (a red that resolves into one of these is an ESCALATION, not a fix):',
    'packages/b/test/broken.test.ts',
    '# RE-CONFIRMED: 502 files / 6277 registered legs / 19 titled reds',
    '## PUBLISHED CORRECTION (2026-10-08, round 38)',
    'Totals also move with merges: **505 files / 6285 legs / 19 titled reds by identity**.',
  ].join('\n'))
  // Left at 505/6285 ON PURPOSE: this is a GRAMMAR fixture, its numbers are its own, and what it
  // proves is that the newest occurrence wins across both spellings. On 2026-10-08, in the first
  // minute of retargeting the reference, this coordinator edited these numbers to the live corpus's
  // 507/6354 because a leg printed a different pair -- which does not update a pin, it deletes a
  // test. The live corpus is asserted against the live document further down, where it belongs.
  ok(
    withTotals.declaredTotals !== null && withTotals.declaredTotals.files === 505 && withTotals.declaredTotals.legs === 6285,
    'the NEWEST declared totals win across both spellings (505/6285, not the 500/6262 header)',
  )
  ok(
    withTotals.titledCount === 1 && withTotals.collectionCount === 1,
    'prose under a later level-2 heading is not read as an identity line',
  )

  // 2. a red vanishes into a collection error ⇒ ESCALATION, not a decrease.
  const escalated = compareCensus(base.ids, [
    'TEST packages/a/test/y.test.ts > Suite two',
    'FILE packages/b/test/broken.test.ts::COLLECTION-OR-UNHANDLED',
    'FILE packages/a/test/x.test.ts::COLLECTION-OR-UNHANDLED',
  ], {})
  ok(escalated.verdict === 'fail', 'a red that resolves into a collection error fails the leg')
  ok(escalated.escalations.some((e) => e.includes('packages/a/test/x.test.ts')), 'the escalation names the file')
  ok(escalated.resolved.includes('TEST packages/a/test/x.test.ts::Suite the one that fails'), 'the vanished red is also visible as "resolved" — the count went DOWN and it is still a fail')

  // 3. a genuinely new red ⇒ fail naming it.
  const newer = compareCensus(base.ids, [...base.ids, 'TEST packages/c/test/new.test.ts > A brand new failure'], {})
  ok(newer.verdict === 'fail' && newer.newReds.length === 1, 'a new red leg identity fails the census leg')

  // 4. debt removed ⇒ pass (the stage may remove baseline failures, never add any).
  const better = compareCensus(base.ids, base.ids.filter((id) => !id.endsWith('Suite two')), {})
  ok(better.verdict === 'pass' && better.resolved.length === 1, 'removing baseline debt passes')

  // 4b2. evidence filenames must survive pid reuse.
  ok(evidenceStamp('2026-10-08T13:20:31.412Z') === '20261008T132031Z', 'the stamp is filename-safe UTC seconds')
  ok(evidenceStamp('2026-10-08T13:20:31+02:00') === '20261008T132031Z', 'an offset stamp still lands filename-safe')
  ok(evidenceStamp('2026-10-08T13:20:31.412Z') !== evidenceStamp('2026-10-08T13:20:32.001Z'),
    'two runs one second apart get different artifact names — pids are reused across tool calls here, ' +
    'and two of this lane\'s own comparison sidecars overwrote each other before this existed')

  // 4c. the counts sentence must not contradict the set it is reporting on.
  const movedTotals = { moved: true, captured: '502f/6277l', declared: { files: 505, legs: 6285 } }
  ok(countsSentence(movedTotals, true).includes('COUNTS MOVED, SET DID NOT'),
    'counts moved over an unchanged set is stated as exactly that')
  ok(!countsSentence(movedTotals, false).includes('SET DID NOT'),
    'the same counts over a CHANGED set must not claim the set stood still — RED control D caught ' +
    'the first draft doing precisely that while naming an escalation in the same line')
  ok(countsSentence({ moved: false, captured: '505f/6288l', declared: { files: 505, legs: 6285 } }, true) === '',
    'no note when the counts match the document')

  // 5. the missing-token rule, in both directions.
  ok(checkTranscript('DSH-CI-LEG leg=typecheck verdict=pass seconds=1 detail=x\n').verdict === 'fail', 'no final token ⇒ fail, never not-run')
  ok(checkTranscript('DSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1\nDSH-CI-LEG leg=typecheck verdict=pass seconds=1\n').verdict === 'pass', 'a complete passing transcript passes')
  ok(checkTranscript('DSH-CI-LEG leg=a verdict=pass\nDSH-CI-LEG leg=b verdict=pass\nDSH-CI-VERDICT pass pass=2 fail=0 skip=0 skipped=none legs=2\n').verdict === 'pass', 'two-leg pass parses')
  ok(checkTranscript('DSH-CI-VERDICT pass pass=3 fail=0 skip=0 skipped=none legs=3\nDSH-CI-LEG leg=a verdict=pass\n').verdict === 'fail', 'a transcript that lost a leg line fails (the run stopped mid-leg)')
  ok(checkTranscript('DSH-CI-LEG leg=a verdict=fail\nDSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1\n').verdict === 'fail', 'a pass token over a failing leg fails the check')
  // 5b. the transcript echo of a failed command: bounded, and unable to forge a token.
  // The 2d3e9c76 census died of the unbounded version of this (a 210 KB write to a
  // pipe whose reader had gone), so the bound is the tooth and it is pinned here.
  const flood = {
    code: 1, signal: null, error: null, seconds: 120,
    stdout: `${'noise line that nobody asked for\n'.repeat(4000)}a5lsp2 FORENSIC world=w leg=cleanup (a)\n${'  a5lsp2 FORENSIC pid row\n'.repeat(5000)}a5glb L3 MEASURED confine scope: content={bytes=none}\n`,
    stderr: 'x'.repeat(200_000),
  }
  const echoed = failureEchoLines('census-capture-2', flood, true)
  ok(echoed.length > 0 && echoed[echoed.length - 1].startsWith(`${ECHO_MARK}full capture: census-transcripts/census-capture-2.txt`),
    'a failed capture always ends its echo with the pointer to the full capture in the artifact')
  ok(echoed.every((l) => l.startsWith(ECHO_MARK)),
    'every echoed line carries the | prefix: an echoed line can never satisfy the ^DSH-CI- token anchors')
  ok(echoed.reduce((n, l) => n + l.length + 1, 0) <= ECHO_BYTE_CAP && echoed.length <= ECHO_LINE_LIMIT + 2,
    `the echo is bounded by construction (${ECHO_LINE_LIMIT} lines / ${ECHO_LINE_CAP} chars / ${ECHO_BYTE_CAP} bytes), so a 420 KB capture cannot flood the transcript again`)
  ok(echoed.some((l) => l.includes('a5lsp2 FORENSIC')) && echoed.some((l) => l.includes('L3 MEASURED')),
    'the bound still carries what a reader came for: the forensic scene and the measured-kernel line')
  ok(echoed.some((l) => l.includes('echo capped')),
    'when matches were dropped the echo says how many, instead of silently looking complete')
  ok(echoed.filter((l) => l.includes('FORENSIC pid row')).length < 5000 && echoed.some((l) => l.includes('FORENSIC pid row')),
    'a mid-stream flood is SAMPLED, not truncated from one end: the kept rows still show the scene shape')
  ok(failureEchoLines('census-capture-1', { ...flood, code: 0, error: null, stdout: 'a5lsp2 FORENSIC x\n' }, true).length === 0,
    'a GREEN capture still writes nothing: the normal census stays as quiet as it was before this feature')
  const planted = `DSH-CI-LEG leg=census verdict=fail seconds=1 detail=red\n${echoed.map((l) => `${l.replace('| ', '| ')}\n`).join('')}| DSH-CI-VERDICT pass pass=99 fail=0 skip=0 skipped=none legs=99\nDSH-CI-VERDICT fail pass=0 fail=1 skip=0 skipped=none legs=1 refused=0 refusedlegs=none\n`
  ok(checkTranscript(planted).klass === 'red-run' && checkTranscript(planted).legs.length === 1,
    'an echoed line that SAYS DSH-CI-VERDICT is not counted by the anchors: one leg line, one token, graded red-run (the anti-forgery half)')
  ok(checkTranscript(`${planted}DSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1\n`).klass === 'duplicate-token',
    'and the anchor still bites: a real second token in the same transcript is a duplicate-token failure')
  // …and the classes keep the two kinds of red apart: a gate that refused a tree is working, and a
  // transcript that cannot be graded is a broken instrument. Both exit 1; only one is a fault.
  ok(checkTranscript('DSH-CI-LEG leg=census verdict=fail\nDSH-CI-VERDICT fail pass=0 fail=1 skip=0 skipped=none legs=1\n').klass === 'red-run',
    'a faithful transcript of a RED run is classed red-run, not an instrument fault')
  ok(checkTranscript('nothing at all\n').klass === 'missing-token', 'silence is classed missing-token')
  ok(checkTranscript('DSH-CI-LEG leg=a verdict=pass\nDSH-CI-VERDICT pass pass=2 fail=0 skip=0 skipped=none legs=2\n').klass === 'truncated',
    'a lost leg line is classed truncated')
  ok(checkTranscript('DSH-CI-LEG leg=a verdict=pass\nDSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1\n').klass === 'ok',
    'a complete green transcript is classed ok')

  // 6. the fence classifier: silence and refusal are never clean.
  ok(classifyFenceReport('anything at all').verdict === 'fail', 'fence with no RESULT line is a failure')
  ok(classifyFenceReport('RESULT not-run :: cwd is not the repository toplevel').verdict === 'fail', 'fence refusal is a failure')
  const contradicting = classifyFenceReport('scanned-in-scope: 42 tracked files\nRESULT verdict: clean (dirty 0, unadjudicated unknown 0)\nRESULT dirty(3 files, 4 sites)')
  ok(contradicting.verdict === 'fail', 'a clean verdict contradicting its own counts is a failure')
  ok(contradicting.dirty?.files === 3 && contradicting.dirty?.sites === 4, 'the RESULT counts are PARSED, not defaulted — a fail that fires because the parse returned null is a right answer for the wrong reason')
  const cleanFence = classifyFenceReport([
    'scanned-in-scope: 42 tracked files',
    'RESULT dirty(0 files, 0 sites)',
    'RESULT unknown(0 files, 0 sites)',
    'RESULT verdict: clean (dirty 0, unadjudicated unknown 0)',
  ].join('\n'))
  ok(cleanFence.verdict === 'ran' && cleanFence.identities.length === 0, 'a clean fence at the toplevel is a run with an empty identity set')
  ok(cleanFence.scanned === 42 && cleanFence.dirty?.files === 0 && cleanFence.unknown?.files === 0, 'the clean case parses its universe and its counts (not just its verdict word)')

  // Refusal vocabulary: declared, undeclared, and lying in either direction.
  ok(
    applyRefusalPolicy('census', { verdict: 'refused', detail: 'x' }, ['census']).verdict === 'refused',
    'a refusal the invocation declared stays a refusal (and does not become a pass)',
  )
  const undeclaredRefusal = applyRefusalPolicy('census', { verdict: 'refused', detail: 'x' }, [])
  ok(
    undeclaredRefusal.verdict === 'fail' && undeclaredRefusal.detail.includes('--allow-refused census'),
    'an undeclared refusal is a fail that names the way out',
  )
  const refusalToken = finalToken('pass', {
    pass: 6,
    fail: 0,
    skip: 0,
    legs: 7,
    skipped: [],
    refused: 1,
    refusedList: ['census'],
  })
  ok(
    refusalToken.includes('refused=1') && refusalToken.includes('refusedlegs=census'),
    'the token states its refusals instead of hiding one inside pass=6 legs=7',
  )
  ok(
    finalToken('pass', { pass: 7, fail: 0, skip: 0, legs: 7, skipped: [] }).includes('refused=0 refusedlegs=none'),
    'a run with no refusal still states that field; absence is not a legacy transcript in disguise',
  )
  const trRefusedDeclared = checkTranscript(
    'DSH-CI-LEG leg=a verdict=pass\nDSH-CI-LEG leg=census verdict=refused\n' +
      'DSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=2 refused=1 refusedlegs=census',
  )
  ok(
    trRefusedDeclared.verdict === 'pass' && trRefusedDeclared.klass === 'ok',
    'a declared refusal re-grades as a pass that says what it did not measure',
  )
  const trRefusedHidden = checkTranscript(
    'DSH-CI-LEG leg=a verdict=pass\nDSH-CI-LEG leg=census verdict=refused\n' +
      'DSH-CI-VERDICT pass pass=2 fail=0 skip=0 skipped=none legs=2 refused=0 refusedlegs=none',
  )
  ok(
    trRefusedHidden.verdict === 'fail' && trRefusedHidden.klass === 'undeclared-refusal',
    'a pass token carrying an undeclared refusal is refused by the re-grader — the same rule the run applies, from the outside',
  )
  const trRefusedPhantom = checkTranscript(
    'DSH-CI-LEG leg=a verdict=pass\nDSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1 refused=1 refusedlegs=census',
  )
  ok(
    trRefusedPhantom.verdict === 'fail' && trRefusedPhantom.klass === 'token-legs-disagree',
    'a declared refusal with no refusing leg is a token that lies',
  )

  ok(
    findContinuationComments('node gate.mjs --full \\\n  --a 1 \\\n  # why\n  --b 2 \\\n  | tee log').join(',') === '3',
    'a comment inside a backslash continuation is found, because it silently deletes every flag after it',
  )
  ok(
    findContinuationComments('# why\nnode gate.mjs --full \\\n  --a 1 \\\n  --b 2\n').length === 0,
    'a comment above the command is not an offence — the detector must not push comments into scripts',
  )
  ok(findContinuationComments('set -o pipefail\nmkdir -p x\nnode a.mjs --b\n').length === 0, 'a plain multi-line script reports nothing')

  const spGood = {
    graphText: 'current_phase: "PHASE — EXECUTION"\nstate_pointers:\n  round: 7\n  master_sha: abc1234\n  recovery_read: "read the newest s7_round*_records"\ns7_round6_records: x\ns7_round7_records: y',
    logText: '## 2026-10-07 round 6\nbody\n## 2026-10-08 round 7\nbody',
    isAncestor: () => true,
  }
  ok(checkStatePointers(spGood).findings.length === 0, 'a coherent pointer passes: round = newest record = last log heading, sha reachable')
  ok(
    checkStatePointers({
      ...spGood,
      graphText: spGood.graphText.replace(
        '  recovery_read: "read the newest s7_round*_records"\n',
        '  recovery_read: "then read s7_round44_records"\n',
      ),
    }).findings.some((f) => f.includes('recovery_read pins s7_round44_records')),
    'a recovery_read that PINS a round is refused -- the real one carried s7_round44_records two rounds past its expiry',
  )
  ok(
    checkStatePointers({ ...spGood, logText: '## 2026-10-08 round 6\nbody' }).findings.some((f) => f.includes('last SESSION_ROUTER_LOG heading')),
    'a graph updated without the log (or the reverse) fails — the recovery pair must move together',
  )
  ok(
    checkStatePointers({
      ...spGood,
      graphText: spGood.graphText.replace('current_phase: "PHASE — EXECUTION"', 'current_phase: "EXECUTION master = abc1234 (PR #65-#196 merged)"'),
    }).findings.some((f) => f.includes('embeds a master revision')),
    'the exact stale string this check was written for is illegal in current_phase, so the fix cannot rot back',
  )
  ok(
    checkStatePointers({ ...spGood, graphText: spGood.graphText.replace('  master_sha: abc1234\n', '') }).findings.some((f) => f.includes('master_sha missing')),
    'an absent graded field FAILS rather than passes — reformatting must not make the check vacuous',
  )
  ok(
    checkStatePointers({ ...spGood, isAncestor: () => false }).findings.some((f) => f.includes('not reachable from HEAD')),
    'a pointer naming an unreachable revision fails: it may lag, it may not invent',
  )
  ok(
    checkStatePointers({ ...spGood, graphText: spGood.graphText.replace('s7_round6_records: x', 's7_round5_records: x') }).findings.some((f) => f.includes('gaps at 6')),
    'a hole in the round numbering is reported, because a dropped record looks exactly like a skipped one',
  )
  ok(
    checkStatePointers({ ...spGood, graphText: spGood.graphText.replace('s7_round6_records: x\n', '').replace('s7_round7_records: y', 's7_round6_7_records: y') }).findings.length === 0,
    'one combined record node covering two rounds fills both — the real s7_round19_20_records node, which the first version of this leg wrongly called a gap',
  )

  // 5d. the ci-integration coverage law (2026-12-08). The local gate ran none of that layer and
  // three required reds hid behind it, so the population is now a CHECKED declaration: every
  // governance script the workflow invokes is either run here or named as PR-relative, and a
  // claim for a step that disappeared is red too. These arms pin both halves and the parser's
  // refusal to mistake a comment for an invocation.
  const WF = '.github/workflows/ci-integration.yml'
  const wfText = readFileSync(resolve(REPO_ROOT, WF), 'utf8')
  const liveCoverage = ciIntegrationCoverage({ workflowText: wfText })
  ok(liveCoverage.findings.length === 0,
    `the committed ci-integration steps are all accounted for by this leg's declaration (invoked ${String(liveCoverage.invoked.length)})`)
  ok(liveCoverage.covered.length === 10 && liveCoverage.excluded.length === 6,
    'the declaration runs ten of the layer\'s sixteen governance scripts and names exactly six exclusions, each for a reason a reviewer can check')
  ok(liveCoverage.invoked.includes('scripts/eb3-evidence-guard.mjs') && !liveCoverage.covered.includes('scripts/eb3-evidence-guard.mjs'),
    'the PR-relative evidence guard is invoked by the layer and explicitly NOT claimed as run here')
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - name: x',
    '        run: node scripts/one.mjs --flag',
    '        # a comment mentioning node scripts/commented-out.mjs is not an invocation',
    '      - name: y',
    '        run: |',
    '          set -euo pipefail',
    '          node scripts/two.mjs --new-since "$BASE"',
    '      - name: z',
    '        run: echo node scripts/three.mjs',
  ].join('\n')).join(',') === 'scripts/one.mjs,scripts/two.mjs',
    'only `run:` payloads count, a `run: |` block is read to its dedent, and an `echo node …` payload is not an invocation')
  ok(ciIntegrationCoverage({ workflowText: 'jobs:\n  a:\n    steps:\n      - run: node scripts/brand-new-law.mjs\n' }).findings[0]?.code === 'CI_LAYER_COVERAGE_UNGRADED',
    'a governance script in ci-integration that this leg neither runs nor names is UNGRADED, so the local population cannot silently fall behind again')
  const stale = ciIntegrationCoverage({
    workflowText: 'jobs:\n  a:\n    steps:\n      - run: node scripts/eb3-ci-required.mjs\n',
  }).findings.filter((f) => f.code === 'CI_LAYER_COVERAGE_STALE')
  ok(stale.length === CI_INTEGRATION_GOVERNANCE.covered.length + CI_INTEGRATION_GOVERNANCE.excluded.length - 1,
    'every declaration for a step the workflow no longer invokes is STALE, so coverage cannot be claimed for a deleted step')
  const drifted = ciIntegrationCoverage({
    workflowText: 'jobs:\n  a:\n    steps:\n      - run: node scripts/test-catalog.mjs --max-uncollected 40 --max-excluded 7\n',
    declaration: {
      workflow: 'W',
      covered: [{ script: 'scripts/test-catalog.mjs', args: ['--max-uncollected', '41', '--max-excluded', '7'], token: 'DSH-TEST-CATALOG' }],
      excluded: [],
    },
  }).findings
  ok(drifted.length === 1 && drifted[0].code === 'CI_LAYER_COVERAGE_ARGS_DRIFT',
    'a ratchet the layer tightened past this leg\'s copy is ARGS_DRIFT: the gate may not honour a looser ceiling than the one CI enforces')

  // 5d-ii. The parser arms below exist because the FIRST version of this leg was fail-open at one
  // syntax level down: it anchored on a leading `node` and read one physical line, so a flag, a
  // `&&` chain, or a `>`/`|-` block scalar invoked a script it never saw. Each spelling is pinned
  // here, and an unattributable payload is pinned to be a RED rather than nothing.
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - run: node --enable-source-maps scripts/flags.mjs --a',
    '      - run: node scripts/chain-a.mjs && node scripts/chain-b.mjs',
    '      - run: >-',
    '          node scripts/folded.mjs',
    '          --b 2',
    '      - run: |',
    '          node scripts/block.mjs --c 3  # trailing shell comment',
  ].join('\n')).join(',') === 'scripts/block.mjs,scripts/chain-a.mjs,scripts/chain-b.mjs,scripts/flags.mjs,scripts/folded.mjs',
    'node flags, `&&` chains, folded (`>`) and literal (`|`) block scalars, and a trailing shell comment are all read as invocations — every one of them was invisible to the first parser')
  ok(
    ciIntegrationCoverage({ workflowText: 'jobs:\n  a:\n    steps:\n      - run: bash -c \'node scripts/wrapped.mjs\'\n' })
      .findings.some((f) => f.code === 'CI_LAYER_COVERAGE_UNPARSED_RUN'),
    'a payload this parser cannot attribute is UNPARSED_RUN, not silence: an unknown wrapper is a red someone looks at, never a hole in the population',
  )
  ok(scriptsInvokedByWorkflow('jobs:\n  a:\n    steps:\n      - run: node -r scripts/preload.mjs scripts/real.mjs --z\n').join(',') === 'scripts/real.mjs',
    "a value-taking flag's argument is not mistaken for the script — `-r scripts/preload.mjs` preloads, it does not grade")
  const wildcardCodes = (argText) => ciIntegrationCoverage({
    workflowText: `jobs:\n  a:\n    steps:\n      - run: node scripts/test-catalog.mjs ${argText}\n`,
    declaration: { workflow: 'W', covered: [{ script: 'scripts/test-catalog.mjs', args: ['--max-uncollected', '41', '--max-excluded', '7'], token: 'T' }], excluded: [] },
  }).findings.map((f) => f.code)
  ok(wildcardCodes('--max-uncollected 36 --max-excluded 7 $EXTRA').includes('CI_LAYER_COVERAGE_ARGS_DRIFT'),
    'one $-bearing argument does not switch the ratchet comparison off: the literal ceiling beside it is still graded')
  ok(wildcardCodes('--max-uncollected $N --max-excluded 7').length === 0,
    'a $-bearing POSITION is the wildcard, and only that position — the comparison is not abandoned for the whole invocation')
  ok(gradeInstrumentLine({ token: 'DSH-TEST-CATALOG', passRe: ' refused=0 findings=0', floorRe: ' tests=[1-9]' }, 'DSH-TEST-CATALOG tests=0 refused=0 findings=0') !== null,
    'an empty population is refused even though it satisfies the "no findings" predicate — a floor is what separates "graded everything" from "graded nothing"')
  ok(gradeInstrumentLine({ token: 'DSH-TEST-CATALOG', passRe: ' refused=0 findings=0', floorRe: ' tests=[1-9]' }, 'DSH-TEST-CATALOG tests=817 refused=0 findings=0') === null,
    'the floor passes on the real shape of the line, so the guard is not permanently red')
  ok(gradeControlQuotient('37/37 control(s) behaved as required') !== null && gradeControlQuotient('38/38 control(s) behaved as required') === null,
    'the negative-control DENOMINATOR is graded: a deleted control keeps a perfect quotient, so 37/37 must not read as green')
  // 5d-iv. The first hosted run of this leg died with ENOENT on
  // `gate-transcripts/eb3-governance:scripts/eb3-ci-required.mjs.txt`: the console label, which
  // carries the script name, was used as a FILE name, and only CI passes `--transcript-dir`, so
  // every local run of this leg was green. The label is not the defect — using it as a path is.
  // The arm grades the WRITER's path function, not the helper: a revert to the raw label at the
  // call site would leave the helper intact, and an arm that only probes the helper would stay green
  // while the next hosted run died with the same ENOENT.
  const printedLabels = [
    'eb3-governance', 'census-capture-1', 'census-resample-a_b-1',
    ...LEG_ORDER,
    ...CI_INTEGRATION_GOVERNANCE.covered.map((c) => `eb3-governance:${c.script}`),
  ]
  const unsafePath = (l) => {
    const written = transcriptPath('/transcripts', l)
    return !written.startsWith('/transcripts/') || /[/\\:]/.test(written.slice('/transcripts/'.length))
  }
  // …and then the WRITER itself, into a real directory, because a helper can be perfect while its
  // only caller passes something else. This is the assertion that fails if `captureCommand` goes
  // back to writing `${label}.txt`.
  const captureDir = mkdtempSync(join(tmpdir(), 'dsh-capture-'))
  const quiet = { transcriptDir: captureDir, echo: () => true, out: { write: () => {} } }
  const okCommand = { command: 'node', args: ['scripts/x.mjs'], code: 0, signal: null, error: null, seconds: 0.1, stdout: 'measured', stderr: '' }
  const written = captureCommand('eb3-governance:scripts/eb3-ci-required.mjs', okCommand, quiet)
  const capturedNames = readdirSync(captureDir)
  ok(transcriptPath('/transcripts', 'eb3-governance:scripts/eb3-ci-required.mjs') === '/transcripts/eb3-governance_scripts_eb3-ci-required.mjs.txt'
    && printedLabels.every((l) => !unsafePath(l))
    && !unsafePath('a/b:c\\d'.repeat(20))
    && written === join(captureDir, 'eb3-governance_scripts_eb3-ci-required.mjs.txt')
    && existsSync(written) && capturedNames.length === 1 && readFileSync(written, 'utf8').includes('--- stdout ---'),
    'the command capture this gate actually writes keeps its file inside the transcript directory whatever the label says, and writes it — the hosted run lost a whole leg to exactly that, because no local run ever passes a transcript directory')
  // 5d-iii. The reviewer's second pass found the same silent-skip class in two more YAML/shell
  // shapes. They are pinned rather than documented, because the comment that claimed completeness
  // is exactly what made the hole a blocker.
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - run : node scripts/space-colon.mjs',
    '      - run:',
    '          node scripts/bare-key.mjs --check',
    '      - run: "node scripts/quoted-scalar.mjs --q"',
  ].join('\n')).join(',') === 'scripts/bare-key.mjs,scripts/quoted-scalar.mjs,scripts/space-colon.mjs',
    '`run :`, a bare `run:` whose command is on the next lines, and a fully quoted inline scalar are all invocations — each was silently dropped before')
  ok(scriptsInvokedByWorkflow('jobs:\n  a:\n    steps:\n      - run: node ./scripts/./prefixed.mjs --x\n').join(',') === 'scripts/prefixed.mjs',
    'a `./scripts/…`, `./scripts/./…` or absolute spelling is canonicalized to `scripts/…`, so a legitimate prefix cannot read as UNGRADED plus STALE')
  ok(commandLinesInvokedByWorkflow('jobs:\n  a:\n    steps:\n      - run: |\n          node scripts/wrapped.mjs \\\n            --h 1\n')[0]?.argv.join(' ') === '--h 1',
    'a backslash continuation is joined, so a wrapped command does not become a command whose argv ends in a stray backslash')
  ok(unparsedScriptMentionsByWorkflow('jobs:\n  a:\n    steps:\n      - run: node -e "import(\'./scripts/inline.mjs\')"\n').length === 1,
    '`node -e "import(…)"` mentions a script and names none, so it is UNPARSED_RUN instead of a dropped command')
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - run:',
    '          node scripts/key-after.mjs --check',
    '        name: pretty',
    '        env:',
    '          LAW: value',
  ].join('\n')).join(',') === 'scripts/key-after.mjs',
    "a step's own `name:`/`env:` keys after a bare `run:` body are not payload text — the body ends at the KEY column, not at the `- ` of the sequence item")
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - run: | # setup',
    '          node scripts/commented-header.mjs --d',
    '      - run: |2-',
    '          node scripts/indent-chomp.mjs --e',
  ].join('\n')).join(',') === 'scripts/commented-header.mjs,scripts/indent-chomp.mjs',
    'a block header with a trailing comment or the reversed chomping/indent order (`|2-`) still reads its body — each was a silent skip one plausible hand edit away')
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    env:',
    '      run: node scripts/env-value.mjs',
    '    steps:',
    '      - run: node scripts/real-step.mjs',
  ].join('\n')).join(',') === 'scripts/real-step.mjs',
    'a mapping key merely NAMED `run` outside a `steps:` item is DATA, not an invocation: reading it invents a command and can hide a STALE for the script it only mentions')
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '    - run: node scripts/parent-indent-a.mjs',
    '    - run: node scripts/parent-indent-b.mjs',
  ].join('\n')).join(',') === 'scripts/parent-indent-a.mjs,scripts/parent-indent-b.mjs',
    'a step list written at its parent key\'s indentation (`steps:` then `- run:` at the same column) is legal YAML and common, so it must read — the dash at that column keeps the list open')
  ok(scriptsInvokedByWorkflow([
    'jobs:',
    '  a:',
    '    steps:',
    '      - uses: x/y@v1',
    '        with:',
    '          steps: 3',
    '      - run: node scripts/after-nested-key.mjs',
  ].join('\n')).join(',') === 'scripts/after-nested-key.mjs',
    'a nested key that merely happens to be called `steps` cannot widen the open list: the step after it is still read, instead of the whole population collapsing into a misleading STALE')

  // 6. the exit-code and broken-reader contract, exercised with REAL spawns.
  //
  // Why this exists: the 2d3e9c76 census lost its verdict because an unbounded
  // burst truncated the very file CI grades (`census-run.txt` stopped at 65,953 B,
  // mid-echo, with zero DSH-CI-LEG lines). Grading was already correct by then;
  // the ARTIFACT was the casualty. So these assertions do not test who is right
  // about pipes — they pin three things the gate must never lose: (a) a bounded
  // transcription burst is small enough that even a reader which stops at the
  // 64 KiB boundary still received the verdict, (b) the unbounded shape still
  // loses it (the negative control: if this ever passes, the flood is back), and
  // (c) exit codes: a red census exits non-zero WITH a verdict on stdout, a green
  // one exits 0, and a truncated transcript grades as missing-token.
  const GATE = fileURLToPath(import.meta.url)
  const tmp = mkdtempSync(join(tmpdir(), 'dsh-ci-selftest-'))
  const scratch = resolve(REPO_ROOT, CENSUS_SIDECAR_REL)
  const childScript = (flood) => `
    import { writeSync } from 'node:fs'
    import { failureEchoLines, writeEchoLine, guardStdout } from ${JSON.stringify(GATE)}
    guardStdout(process.stdout)
    const worst = { code: 1, signal: null, error: null, seconds: 1, stderr: '',
      stdout: Array.from({ length: 5000 }, (_, i) => \`a5lsp2 FORENSIC row \${String(i)} \${'x'.repeat(400)}\`).join('\\n') }
    ${flood
      ? "writeSync(1, Buffer.from('y'.repeat(400_000), 'utf8'))"
      : "for (const line of failureEchoLines('census-capture-1', worst, true)) { if (!writeEchoLine(line)) break }"}
    writeEchoLine('DSH-CI-VERDICT pass pass=1 fail=0 skip=0 skipped=none legs=1 refused=0 refusedlegs=none')
  `
  const runPipeline = (name, flood) => {
    const script = join(tmp, `${name}.mjs`)
    writeFileSync(script, childScript(flood))
    // The CI shape: a burst-limited reader (the runner's pipe + tee), not a file.
    const r = spawnSync('bash', ['-c',
      `node ${JSON.stringify(script)} 2> ${JSON.stringify(join(tmp, `${name}.err`))} | head -c 65536 > ${JSON.stringify(join(tmp, `${name}.out`))} ; echo "child=\${PIPESTATUS[0]}"`,
    ], { cwd: tmp, encoding: 'utf8', timeout: 120_000 })
    return {
      child: /child=(\S+)/.exec(r.stdout ?? '')?.[1] ?? 'unknown',
      out: readFileSync(join(tmp, `${name}.out`), 'utf8'),
      err: readFileSync(join(tmp, `${name}.err`), 'utf8'),
    }
  }
  const pipeBudget = 65_536
  ok(2 * ECHO_BYTE_CAP + 8 * 1024 < pipeBudget,
    `by construction two bounded captures (${String(2 * ECHO_BYTE_CAP)} B) plus the gate's own lines still fit the ${String(pipeBudget)} B pipe budget — an unbounded burst is not reachable from this code path`)
  const boundedPipe = runPipeline('bounded', false)
  ok(boundedPipe.out.includes('DSH-CI-VERDICT'),
    'a BOUNDED failure echo leaves the verdict inside a 64 KiB-limited reader: the graded transcript keeps its token')
  ok(boundedPipe.child === '0' && !/EPIPE/.test(boundedPipe.err),
    `and the writing side survives it (child exit=${boundedPipe.child}, no uncaught EPIPE) — the guard swallows a dead reader, never a verdict`)
  const floodPipe = runPipeline('flood', true)
  ok(floodPipe.out.length >= 60_000 && !floodPipe.out.includes('DSH-CI-VERDICT'),
    'NEGATIVE CONTROL: the unbounded shape (one 400 KB burst) still cuts the verdict out of the same reader — if this ever passes, the flood is back')
  ok(checkTranscript(floodPipe.out).klass === 'missing-token',
    'and the CI grader calls that shape exactly what it is: missing-token, not a red run')
  ok(floodPipe.child !== 'null',
    'the writer is not killed by a signal either — in CI the process kept running while the GRADED FILE stopped, which is why the token is the thing to defend')

  // (c) exit codes, against the real gate with stored census reports (no vitest spawn).
  const baselineIds = parsePopulationBaseline(readFileSync(resolve(REPO_ROOT, BASELINES.census), 'utf8')).ids
  const reportOf = (ids) => {
    const byFile = new Map()
    for (const id of ids) {
      const body = id.replace(/^TEST /, '')
      const file = body.slice(0, body.indexOf('::'))
      if (!byFile.has(file)) byFile.set(file, [])
      byFile.get(file).push(body.slice(body.indexOf('::') + 2))
    }
    return JSON.stringify({
      testResults: [...byFile.entries()].map(([file, names]) => ({
        name: join(REPO_ROOT, file),
        status: 'failed',
        assertionResults: names.map((n) => ({ fullName: n, title: n, ancestorTitles: [], status: 'failed' })),
      })),
    })
  }
  const before = new Set(readdirSync(scratch))
  const gateRun = (file, ids) => {
    const path = join(tmp, file)
    writeFileSync(path, reportOf(ids))
    const r = spawnSync(process.execPath, [GATE, '--only', 'census', '--census-json', path], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 120_000 })
    return { code: r.status, out: `${r.stdout}${r.stderr}` }
  }
  const redRun = gateRun('red.json', [...baselineIds, 'TEST packages/runtime/test/selftest-synthetic.test.ts::a synthetic red written by --self-test for the exit-code contract'])
  ok(redRun.code === 1 && /^DSH-CI-VERDICT fail/m.test(redRun.out) && redRun.out.includes('selftest-synthetic.test.ts'),
    `a RED census exits 1 and states its verdict on stdout, naming the red it saw (exit=${String(redRun.code)})`)
  const greenRun = gateRun('green.json', baselineIds)
  ok(greenRun.code === 0 && /^DSH-CI-VERDICT pass/m.test(greenRun.out),
    `the same gate over a report that IS the baseline exits 0 with a pass verdict (exit=${String(greenRun.code)})`)
  const cutPoint = redRun.out.indexOf('DSH-CI-VERDICT')
  ok(cutPoint > 0 && checkTranscript(redRun.out.slice(0, cutPoint)).klass === 'missing-token',
    'and a transcript cut short before its token — the exact CI 330 shape, faithful head and all — never passes: it grades missing-token')
  for (const f of readdirSync(scratch)) if (!before.has(f)) rmSync(join(scratch, f), { force: true })
  rmSync(tmp, { recursive: true, force: true })

  // (d) the marker-census leg's token grading, pinned on the text the instrument prints. The
  // census leg above grades identity sets; this one grades a COUNT-based census, so its failure
  // modes are different and each arm below is one that would otherwise be waved through.
  const markerToken = (fields) => `DSH-MARKERS-VERDICT ${fields}`
  const greenMarkers = markerToken('verdict=pass markers=8 files=903 occurrences=17005 baseline_files=903 new=0 stale=0 violations=0 wall=1.2s')
  ok(classifyMarkerCensusRun({ stdout: greenMarkers, code: 0 }).verdict === 'pass',
    'the committed census token passes, and the leg reads its counts from the token rather than from a sentence about it')
  ok(classifyMarkerCensusRun({ stdout: '', stderr: 'OK: every temporary-marker occurrence is accounted for by the committed baseline.', code: 0 }).verdict === 'fail',
    'NEGATIVE CONTROL: the instrument\'s prose line without its token is not a pass — the same wrong-stream/wrong-channel lesson as the artifact legs')
  ok(classifyMarkerCensusRun({ stdout: markerToken('verdict=pass markers=8 files=903 occurrences=17005 baseline_files=903 new=3 stale=0 violations=0 wall=1.2s'), code: 0 }).verdict === 'fail',
    'verdict=pass with new=3 is a token contradicting itself and is graded fail, never "pass with a note"')
  ok(classifyMarkerCensusRun({ stdout: markerToken('verdict=pass markers=8 files=903 occurrences=17005 baseline_files=903 new=0 stale=23 violations=0 wall=1.2s'), code: 0 }).verdict === 'fail',
    'and stale>0 fails too: a vanished occurrence means the committed baseline stopped describing the tree, so the census is no longer measuring')
  ok(classifyMarkerCensusRun({ stdout: markerToken('verdict=pass markers=8 files=1 occurrences=1 baseline_files=1 new=0 stale=0 violations=0 wall=0.1s'), code: 1 }).verdict === 'fail',
    'a green token on a non-zero exit disagrees with itself in the other direction; neither half is believed')
  ok(classifyMarkerCensusRun({ stdout: markerToken('verdict=pass'), code: 0 }).verdict === 'fail',
    'a verdict=pass with NO counts fails: skipping an absent field is how a token that measured nothing passes a check written for the measurements')
  ok(classifyMarkerCensusRun({ stdout: greenMarkers, code: null }).verdict === 'fail',
    'a green token from a child that never exited (killed by a signal) fails — `Number(null) === 0` would otherwise read a dead process as a clean exit')
  const growthRun = classifyMarkerCensusRun({ stdout: markerToken('verdict=fail markers=8 files=903 occurrences=17009 baseline_files=903 new=4 stale=0 violations=4 wall=1.2s'), stderr: 'BASELINE_GROWTH: refusing to write a baseline that grew (4 new occurrence(s))', code: 1 })
  ok(growthRun.verdict === 'fail' && /allow-growth=/.test(growthRun.reason),
    'the growth refusal is quoted with the only legal escape (a dated --allow-growth reason), so the red run tells its reader what to do')
  // The LIVE reference: the committed baseline must still parse to a token this leg would pass,
  // and the assertion below re-derives it from the real instrument rather than trusting a constant.
  {
    const live = spawnSync(process.execPath, ['scripts/check-temporary-markers.mjs'], { cwd: REPO_ROOT, encoding: 'utf8', timeout: 60_000 })
    const liveOut = `${live.stdout ?? ''}${live.stderr ?? ''}`
    ok(liveOut.includes('DSH-MARKERS-VERDICT') && classifyMarkerCensusRun({ stdout: liveOut, code: live.status }).verdict === 'pass',
      'the committed marker baseline still passes its own census when re-run here (the gate leg and the instrument cannot disagree about a tree that is green)')
  }

  for (const f of fails) process.stdout.write(`SELFTEST FAIL: ${f}\n`)
  process.stdout.write(
    fails.length === 0
      ? `DSH-CI-SELFTEST pass ${String(ran)} assertions (verdict algebra: identity sets, escalation, missing-token, fence refusal)\n`
      : `DSH-CI-SELFTEST fail ${String(fails.length)} of ${String(ran)}\n`,
  )
  return fails.length === 0 ? 0 : 1
}

// Only run when this file is the program, not when it is imported.
//
// This file exports its verdict algebra exactly so that other code can read it — `--self-test`, the
// tokenless-crash reproduction in evidence/, and anything else that wants to ask "what would this
// transcript score" without executing anything. The first draft ended in a bare
// `process.exit(main(process.argv.slice(2)))`, and an evidence script that imported the module for
// one pure function silently ran a seven-leg gate as a side effect of the import (which, among other
// things, raced the gate run already in flight and overwrote its leg captures — caught by doing it).
const invokedDirectly = process.argv[1] !== undefined
  && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) process.exit(main(process.argv.slice(2)))
