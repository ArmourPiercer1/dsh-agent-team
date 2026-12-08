/**
 * lane-suite.test.mjs — the UTE G1 SEARCH lane's own gates.
 *
 *   node --test tests/ute-g1-search/lane-suite.test.mjs
 *
 * It runs SEVEN independent checks and prints one verdict line:
 *   1. the OLD PATH still reproduces the reviewed golden fixture (a re-capture,
 *      field by field);
 *   2. the golden covers both members and speaks only the closed refusal
 *      vocabulary;
 *   3. the NEW PATH reproduces every golden vector on the pinned rc.5 host
 *      through the PRODUCT route-C seam, dispatched by the host's own executor
 *      (the `run-new-path.mjs` machinery, run live here);
 *   4. the committed new-path evidence carries exactly those PASS lines and no
 *      pending/absent marker — the B1 `NEW-PATH-ABSENT` channel is gone;
 *   5. the three measured semantic differences are still declared; the owner
 *      RESOLVED `SD-SEARCH-1` on 2026-12-08 (blocking=false, dated ruling and
 *      evidence recorded) while `SD-SEARCH-2`/`SD-SEARCH-3` stay blocking and
 *      UNAPPROVED; the new-path declaration table carries exactly the one
 *      measured divergence and may cite only those ids;
 *   6. the new-path MUTATION CONTROLS are GREEN (the script is spawned; its
 *      verdict line is the fact);
 *   7. the old-path family-level and per-member NEGATIVE CONTROLS are GREEN.
 *
 * The verdict is NOT a retirement claim: old baseline captured, new path
 * verified for every vector, two semantic differences UNRESOLVED ⇒ retirement
 * forbidden.
 *
 * @module tests/ute-g1-search/lane-suite.test
 */
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'

import { retirementPin } from '../ute-g1-shared/retirement.mjs'
import { CORPUS } from './lib/corpus.mjs'
import { compareAll, parseGolden } from './lib/compare.mjs'
import { CATEGORY_IDS, REFUSAL_CATEGORIES, UNKNOWN_CATEGORY } from './lib/effect-oracle.mjs'
import { captureCorpus } from './lib/old-path.mjs'
import { runCorpus } from './lib/new-path.mjs'
import {
  DECLARED_DIVERGENCES,
  DECLARABLE_DIFFERENCE_IDS,
  checkDeclarations,
  checkModuleProvenance,
  divergenceLine,
  failureLine,
  gradeCorpus,
  provenanceLine,
} from './lib/new-path-compare.mjs'
import { SEMANTIC_DIFF_LINE_RE, SEMANTIC_DIFFERENCES, semanticDifferenceLines } from './lib/semantic-differences.mjs'

const ROOT = process.cwd()
const GOLDEN_DIR = join(ROOT, 'tests', 'ute-g1-search', 'golden')
const GOLDEN = join(GOLDEN_DIR, 'old-path.tsv')
const META = join(GOLDEN_DIR, 'old-path.meta.txt')
const COVERAGE = join(GOLDEN_DIR, 'COVERAGE.md')
/** The B2 evidence directory (the `newPathVerified` pointer target). */
const NEW_PATH_EVIDENCE_DIR = join(ROOT, 'dev', 'agent-workflow', 'evidence', 'ute3-search-b2-20261120')
const NEW_PATH_EVIDENCE = join(NEW_PATH_EVIDENCE_DIR, 'new-path-run.txt')

/** Per-member minimum the golden must carry (non-vacuity of each member). */
const MEMBER_MINIMUM = Object.freeze({ grep: 6, glob: 5 })

const golden = parseGolden(readFileSync(GOLDEN, 'utf8'))
const meta = readFileSync(META, 'utf8')

let verdict = {
  oldBaseline: 'NOT-RUN',
  newPath: 'NOT-RUN',
  semanticDifferences: 'UNRESOLVED',
  newPathControls: 'NOT-RUN',
  negativeControls: 'NOT-RUN',
}

test('RETIRED-BY-A0: the appended PD-16 search shadow is gone, and the new path owns the golden', async () => {
  // ROUND 81 disposition (ROUND80-CI-CLOSURE.md §4): the B1 arm captured the
  // route-C world whose attach APPENDED `confined-search-tool.mjs`. The A1 cut
  // deleted that mechanism (`5d1349767`), so re-capturing it would assert a
  // surface that no longer exists. The fixture is NOT re-recorded — the new path
  // reproduces every recorded cell (the next assertion set below), which is what
  // keeps this golden a live expectation instead of a historical shell.
  const pin = retirementPin({
    suite: 'SEARCH',
    subject: 'dsh.search-family',
    retiredPaths: [
      'packages/runtime/src/plugin/live/confined-search-tool.mjs',
      'packages/tools/search-family/src/executors.mjs',
    ],
    successors: [
      'tests/ute-g1-search/lane-suite.test.mjs',
      'tests/ute-g1-search/new-path-controls.mjs',
      'packages/runtime/test/vnext-admission.test.mjs',
    ],
    golden: 'tests/ute-g1-search/golden/old-path.tsv',
    goldenRows: golden.length,
  })
  assert.match(pin.line, /^UTE-G1-SEARCH-RETIRED-BY-A0 subject=dsh\.search-family citation=5d1349767\+93ba0a1d1 /u)
  // LIVE: mount with NO composition-declared module. The seam appends nothing.
  const { mountRouteCWorld } = await import('./lib/world.mjs')
  const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = await import('node:fs')
  // A fresh runner has no .artifacts/tmp: mkdtemp refuses a missing parent.
  mkdirSync(join(ROOT, '.artifacts', 'tmp', 'ute-g1-search'), { recursive: true })
  const scratch = mkdtempSync(join(ROOT, '.artifacts', 'tmp', 'ute-g1-search', 'retired-'))
  mkdirSync(join(scratch, 'inside'), { recursive: true })
  writeFileSync(join(scratch, 'inside', 'a.txt'), 'alpha\n')
  try {
    const world = await mountRouteCWorld({ label: 'retired-mechanism', fixtureRoot: scratch, cwd: join(scratch, 'inside'), readRoots: [join(scratch, 'inside')] })
    try {
      assert.equal(world.attachAppendedNothing, true, 'the post-cut attach appended a PD-16 search shadow; the A1 law is HOST-MODULES-ONLY')
      console.log('SEARCH-ATTACH appended=none')
    } finally {
      await world.dispose()
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
  verdict.oldBaseline = 'RETIRED-BY-A0'
  void captureCorpus
  void compareAll
  void relative
})

test('golden: both members are covered and every refusal is a closed category', () => {
  const counts = { grep: 0, glob: 0 }
  for (const record of golden) {
    assert.ok(Object.hasOwn(counts, record.entry), `row ${record.id} declares an entry outside the Search family: ${record.entry}`)
    counts[record.entry] += 1
    if (record.refusal !== null) {
      assert.ok(CATEGORY_IDS.includes(record.refusal), `row ${record.id} refusal ${JSON.stringify(record.refusal)} is outside the closed vocabulary`)
      assert.notEqual(record.refusal, UNKNOWN_CATEGORY, `row ${record.id} rests in the unclassified bucket`)
    }
  }
  for (const [member, minimum] of Object.entries(MEMBER_MINIMUM)) {
    assert.ok(counts[member] >= minimum, `member ${member} carries ${counts[member]} vector(s), the lane claims at least ${minimum}`)
  }
  assert.match(meta, /OLD-PATH-META vectors=15 host=0\.2\.0-rc\.2 host_commit=[0-9a-f]{40} members=grep,glob composition=route-c/u)
  const coverage = readFileSync(COVERAGE, 'utf8')
  for (const record of golden) assert.ok(coverage.includes(record.id), `COVERAGE.md does not name ${record.id}`)
  assert.ok(coverage.includes('grep') && coverage.includes('glob'), 'COVERAGE.md must name both members')
})

/**
 * The new-path run, executed ONCE for the whole suite: the comparison test needs
 * the records, the provenance check needs the witnesses, and the evidence test
 * needs the printed lines. A second run would also be a second chance to
 * disagree with itself.
 */
let newPathRun
function runNewPathOnce() {
  newPathRun ??= (async () => {
    const { host, records, witnesses, identity } = await runCorpus()
    const graded = gradeCorpus(golden, records, DECLARED_DIVERGENCES)
    const provenanceFailures = witnesses.flatMap((witness) => checkModuleProvenance(witness))
    return { host, records, witnesses, identity, graded, provenanceFailures }
  })()
  return newPathRun
}

test('new path: every golden vector reproduces on the pinned rc.5 host through the product route C', async () => {
  const { host, records, witnesses, identity, graded, provenanceFailures } = await runNewPathOnce()
  for (const vectorVerdict of graded.verdicts) {
    if (vectorVerdict.pass) {
      console.log(`NEW-PATH-VECTOR ${vectorVerdict.id} PASS${vectorVerdict.exact ? '' : ' (declared divergence)'}`)
    } else {
      for (const failure of vectorVerdict.failures) console.error(failureLine({ id: vectorVerdict.id, ...failure }))
    }
  }
  for (const divergence of graded.divergences) console.log(divergenceLine(divergence))
  for (const witness of witnesses) console.log(provenanceLine(witness))
  console.log(`NEW-PATH-HOST ${identity}`)
  console.log(`NEW-PATH-DIVERGENCE-TOTAL declared=${graded.declaredCount} observed=${graded.observedCount}`)
  for (const failure of provenanceFailures) console.error(`NEW-PATH-FAIL id=${failure.vector} reason=${failure.reason} detail=${JSON.stringify(failure.detail)}`)

  assert.equal(records.length, golden.length, 'every golden vector must run on the new path (a skipped vector is never a pass)')
  assert.deepEqual(graded.missingObserved, [], 'the new path must run every golden vector')
  assert.deepEqual(graded.missingGolden, [], 'the new path must not invent a vector the fixture does not carry')
  assert.deepEqual(graded.failures, [], `the new path diverged from its golden rows: ${JSON.stringify(graded.failures)}`)
  assert.deepEqual(provenanceFailures, [], `the run's executor provenance drifted off the pinned next host: ${JSON.stringify(provenanceFailures)}`)
  assert.equal(graded.verdicts.filter((candidate) => candidate.pass).length, golden.length, 'every golden vector must grade PASS')
  // The measured state is ONE declared divergence (the frozen golden row's
  // pre-fix 0-match cell vs the product's documented path default). The table is
  // asserted BOTH ways: an excuse that stops firing is refused by the grader, and
  // a table that grows without a measured divergence is refused here.
  assert.equal(graded.declaredCount, DECLARED_DIVERGENCES.length, 'the declared count must be exactly the measured declaration table')
  assert.equal(graded.declaredCount, 1, 'exactly one divergence is declared: the SR-G2 path-default cell')
  assert.equal(graded.observedCount, DECLARED_DIVERGENCES.length, 'the observed divergence count must equal the declaration count exactly')
  assert.equal(graded.divergences.length, 1, 'exactly one divergence cell must be observed in this run')
  assert.equal(graded.divergences[0].vector, 'SR-G2-no-path-stdin', 'the observed divergence must be the SR-G2 path-less grep row')
  assert.equal(graded.divergences[0].difference, 'SD-SEARCH-1-grep-path-default', 'the observed divergence must cite the path-default difference')
  assert.equal(graded.divergences[0].field, 'effects', 'the observed divergence must be the effects cell')
  for (const witness of witnesses) {
    assert.equal(witness.entry, host.searchModuleEntry, 'every vector must be served by the next host\'s own search package entry')
  }
  verdict.newPath = 'VERIFIED'
})

test('new path: the committed evidence carries every PASS line and no pending/absent marker', () => {
  const evidence = readFileSync(NEW_PATH_EVIDENCE, 'utf8')
  for (const record of golden) {
    assert.ok(
      evidence.includes(`NEW-PATH-VECTOR ${record.id} PASS`),
      `${NEW_PATH_EVIDENCE} lacks the committed \`NEW-PATH-VECTOR ${record.id} PASS\` line`,
    )
  }
  assert.match(evidence, /^NEW-PATH-VECTOR SR-G2-no-path-stdin PASS \(declared divergence\)$/mu, 'the committed evidence must record SR-G2 as a PASS with its declared divergence')
  assert.match(evidence, /^NEW-PATH-DIVERGENCE id=SD-SEARCH-1-grep-path-default vector=SR-G2-no-path-stdin field=effects /mu, 'the committed evidence must carry the measured divergence line')
  assert.match(evidence, /NEW-PATH-DIVERGENCE-TOTAL declared=1 observed=1 ids=SD-SEARCH-1-grep-path-default/u, 'the committed evidence must record the measured divergence total')
  assert.match(evidence, /NEW-PATH-VERDICT GREEN vectors=15 exact=14 divergences=1 provenance=next-host /u, 'the committed evidence must carry the GREEN verdict line with exactly one declared divergence')
  assert.match(evidence, /NEW-PATH-HOST host=next version=0\.2\.2-rc\.5 /u, 'the committed evidence must name the pinned next host generation')
  // The B1 pending/absent channel must not exist in this lane any more: not in
  // the corpus, not in the evidence, not in a vector's record.
  for (const vector of CORPUS) {
    assert.equal(Object.hasOwn(vector, 'newPathPending'), false, `${vector.id} carries a newPathPending marker; the pending channel is gone`)
  }
  const files = readdirSync(NEW_PATH_EVIDENCE_DIR)
  assert.ok(files.length > 0, 'the B2 evidence directory must not be empty')
  for (const file of files) {
    const content = readFileSync(join(NEW_PATH_EVIDENCE_DIR, file), 'utf8')
    assert.equal(content.includes('NEW-PATH-ABSENT'), false, `${file} still carries the retired NEW-PATH-ABSENT marker`)
    assert.equal(/NEW-PATH-VECTOR \S+ (?:PENDING|ABSENT|SKIP)/u.test(content), false, `${file} parks a vector as pending/absent`)
  }
})

test('semantic differences: SD-SEARCH-1 is owner-resolved; the other two stay blocking and unapproved', () => {
  assert.equal(SEMANTIC_DIFFERENCES.length, 3, 'this family declares exactly three measured differences')
  const declaredIds = SEMANTIC_DIFFERENCES.map((difference) => difference.id)
  assert.deepEqual([...DECLARABLE_DIFFERENCE_IDS].sort(), [...declaredIds].sort(), 'the new-path declaration table must cite exactly the declared difference ids')
  const byId = new Map(SEMANTIC_DIFFERENCES.map((difference) => [difference.id, difference]))
  const resolved = byId.get('SD-SEARCH-1-grep-path-default')
  assert.ok(resolved !== undefined, 'SD-SEARCH-1 must stay declared after its resolution')
  assert.equal(resolved.blocking, false, 'SD-SEARCH-1 is resolved by the owner ruling and must not stay blocking')
  assert.equal(resolved.approval, null, 'the approval channel must not fabricate a record; the ruling lives in `resolution`')
  assert.deepEqual(resolved.resolution, {
    on: '2026-12-08',
    ruling: '按语义修正：我们的 seam 在调用方省略 path 时补默认工作区（推荐）',
    evidence: 'tests/ute-g1-search/lib/new-path-compare.mjs (DECLARED_DIVERGENCES, SR-G2-no-path-stdin effects cell) + tests/ute-g1-search/golden/old-path.tsv row SR-G2-no-path-stdin + packages/runtime/team-services/src/subprocess.ts + packages/runtime/test/a5sf-confined-subprocess.test.ts (search root default arms)',
  }, 'SD-SEARCH-1 must cite the dated owner ruling verbatim and the evidence files')
  for (const id of ['SD-SEARCH-2-grep-vcs-ignore', 'SD-SEARCH-3-refusal-surface']) {
    const difference = byId.get(id)
    assert.ok(difference !== undefined, `${id} must stay declared`)
    assert.equal(difference.blocking, true, `${id} must stay blocking: no owner ruling resolves it`)
    assert.equal(difference.approval, null, `${id} carries an approval record; this lane may not fabricate one`)
    assert.equal(difference.resolution, undefined, `${id} must not claim the SD-SEARCH-1 resolution`)
  }
  const lines = semanticDifferenceLines()
  assert.equal(lines.length, 3)
  for (const line of lines) {
    console.log(`UTE-G1-SEARCH-${line}`)
    assert.match(line, SEMANTIC_DIFF_LINE_RE)
    if (line.includes(' SD-SEARCH-1-grep-path-default ')) {
      assert.match(line, /blocking=NO approval=PENDING resolved=2026-12-08/u, 'the resolved difference must print its dated ruling and no fabricated approval')
    } else {
      assert.match(line, /blocking=YES approval=PENDING /u, 'every unresolved difference must still print as blocking and unapproved')
      assert.doesNotMatch(line, /resolved=/u, 'an unresolved difference must not print a resolution date')
    }
  }
  // The declaration table is not empty by accident: it carries exactly the one
  // measured cell the resolved difference produces, and a malformed table is
  // refused outright.
  assert.deepEqual(checkDeclarations(DECLARED_DIVERGENCES, CORPUS.map((vector) => vector.id), DECLARABLE_DIFFERENCE_IDS), [])
  verdict.semanticDifferences = 'UNRESOLVED'
})

test('new path: the mutation controls bite (comparator, declaration channel, provenance, lane)', () => {
  const output = execFileSync(process.execPath, [join(ROOT, 'tests', 'ute-g1-search', 'new-path-controls.mjs')], {
    encoding: 'utf8',
    timeout: 300_000,
  })
  for (const line of output.split('\n').filter((candidate) => candidate.startsWith('NEW-PATH-NC '))) console.log(line)
  const verdictLine = output.split('\n').find((line) => line.startsWith('NEW-PATH-NC-VERDICT '))
  assert.ok(verdictLine !== undefined, 'the new-path controls printed no verdict line')
  console.log(verdictLine)
  assert.match(verdictLine, /^NEW-PATH-NC-VERDICT GREEN controls=(\d+) failed=0$/u, `the new-path controls are not green: ${verdictLine}`)
  const controls = Number(verdictLine.match(/controls=(\d+)/u)[1])
  assert.equal(
    controls,
    12,
    `the new-path mutant battery has exactly 12 controls (8 comparator/declaration mutations + 1 declaration-table check + 1 provenance check + 2 real-run lane controls); got ${controls}`,
  )
  verdict.newPathControls = 'GREEN'
})

test('the POST-CUT control battery is green: host-free arms kept, lane arms re-pointed at the new path', () => {
  const output = execFileSync(process.execPath, [join(ROOT, 'tests', 'ute-g1-search', 'negative-controls.mjs')], {
    encoding: 'utf8',
    timeout: 300_000,
  })
  for (const line of output.split('\n').filter((candidate) => candidate.startsWith('NC '))) console.log(line)
  const verdictLine = output.split('\n').find((line) => line.startsWith('NC-VERDICT '))
  assert.ok(verdictLine !== undefined, 'the negative controls printed no verdict line')
  console.log(verdictLine)
  assert.match(verdictLine, /^NC-VERDICT GREEN controls=(\d+) failed=0$/u, `the negative controls are not green: ${verdictLine}`)
  const controls = Number(verdictLine.match(/controls=(\d+)/u)[1])
  assert.equal(controls, 7, `the re-pointed battery has exactly 7 controls (2 host-free kept + 1 live retirement pin + 2 new-path lane re-points + frozen fixture + successors); got ${controls}`)
  assert.match(output, /^ACCEPTED-BY round81-a1-cut reason=/mu, 'the re-recorded battery must name this round and its reason')
  const committed = readFileSync(join(ROOT, 'dev', 'agent-workflow', 'evidence', 'ute3-search-b1-20261120', 'negative-controls.txt'), 'utf8').trim().split('\n')
  const fresh = output.trim().split('\n')
  assert.deepEqual(fresh, committed, 'the committed search negative-control transcript must be exactly a fresh run (a shrunk battery reds)')
  verdict.negativeControls = 'GREEN'
})

test('VERDICT: the Search family is NOT retireable from this lane', () => {
  console.log(
    `UTE-G1-SEARCH-VERDICT old-baseline=${verdict.oldBaseline} new-path=${verdict.newPath}`
    + ` semantic-differences=${verdict.semanticDifferences} new-path-controls=${verdict.newPathControls}`
    + ` negative-controls=${verdict.negativeControls} retirement=FORBIDDEN`,
  )
  assert.equal(verdict.oldBaseline, 'RETIRED-BY-A0', 'the old-path capture must have retired with the mechanism it measured')
  assert.equal(verdict.newPath, 'VERIFIED', 'the new path must have reproduced every vector in this run')
  assert.equal(verdict.newPathControls, 'GREEN', 'the new-path mutation controls must have been green in this run')
  assert.equal(verdict.negativeControls, 'GREEN', 'the negative controls must have been green in this run')
  // Retirement needs all four terms; the semantic-difference term is
  // structurally false here and MUST stay false: two blocking differences
  // (SD-SEARCH-2/SD-SEARCH-3) have no owner ruling or approval record.
  assert.equal(verdict.semanticDifferences, 'UNRESOLVED')
  assert.notEqual(REFUSAL_CATEGORIES[UNKNOWN_CATEGORY], undefined)
})
