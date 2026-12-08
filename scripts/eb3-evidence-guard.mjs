#!/usr/bin/env node
/**
 * eb3-evidence-guard.mjs — refuse raw machine captures and oversized blobs that a PR ADDS
 * under the tracked evidence root.
 *
 * THE DEFECT THIS CLOSES, three layers deep (measured 2026-10-27):
 *
 *   1. SHARED DIRECTORY. The census leg (scripts/ci-pr-gate.mjs) wrote raw vitest JSON
 *      captures `census-<stamp>-<pid>-<n>.json` (~3.8 MB each) into the SAME tracked
 *      directory as its comparison sidecars `census-comparison-<stamp>-<pid>.json` (~2 KB,
 *      legitimate cited evidence). That directory cannot be blanket-ignored: 437 tracked
 *      files live under evidence `scratch/` paths.
 *   2. NAME SIMILARITY. `census-…json` next to `census-comparison-…json`: a `git add` of the
 *      directory, or of `census-*`, takes both.
 *   3. PROSE-ONLY RULE. UNTRACKED-SCRATCH.md said "not to be committed". PR #396 untracked
 *      nine captures (32 MB); three open lanes then re-committed 6–8 each.
 *
 * The census leg now writes captures to a gitignored location (layer 1, at the source).
 * This file is the machine backstop for layers 2 and 3: a PR that ADDS such a file fails CI.
 *
 * RULES, over files ADDED (git diff --diff-filter=A) since the base, under the evidence root:
 *
 *   EVIDENCE_RAW_CAPTURE      basename matches the raw-capture grammar
 *                             `census-<8 digits>T<6 digits>Z-<pid>-<n>.json` or `resample-*.json`.
 *                             No exemption: the allowlist exempts SIZE, never this name.
 *   EVIDENCE_OVERSIZED        blob larger than BOUND_BYTES and not named, with a reason, in
 *                             dev/ci/evidence-large-allowlist.json.
 *   EVIDENCE_ALLOWLIST_INVALID the allowlist is unreadable, has the wrong schema, or has an
 *                             entry without a non-empty `reason` (an unexplained exemption is
 *                             not a reviewed one).
 *
 * THE BOUND (1 MiB), from measurement at origin/master 0ea67bee8: of 1561 tracked evidence
 * blobs exactly ONE exceeds 1 MiB (RELOCATED-MANIFEST.tsv, 4.2 MB) and the next largest are
 * the golden-vector pairs at 750 KB; of 21921 historical additions under the evidence root,
 * 81 exceeded 1 MiB and 60 of those were NOT census captures (mock captures, api transcripts,
 * whole-suite JSON reports) — all re-derivable machine output of the same kind. The guard
 * grades ADDED files only, so the existing large files need no exemption; an edit to
 * RELOCATED-MANIFEST.tsv is a modification, not an addition.
 *
 * WHAT IT DOES NOT DO. It does not grade modifications, renames or files outside the evidence
 * root, and it does not judge whether a small file is worth committing.
 *
 * THE VERBATIM-RUN-ARTIFACT RULE AND ITS GRANDFATHER (round 127, owner instruction). Committed
 * evidence keeps conclusions, indexes, digests and text gate logs; bulk MACHINE OUTPUT is
 * re-derivable and belongs in the gitignored `.artifacts/` (or is referenced by digest). A file
 * ADDED after this rule took effect whose basename is a raw provider/event transcript
 * (`*.jsonl`, `*.ndjson`), a provider call snapshot (`model-calls*.json`), a raw suite report
 * (`*.vitest.json`, `vitest-*.json`) or a census capture/resample is refused with
 * `EVIDENCE_VERBATIM_ARTIFACT`. It is not a size exemption: the allowlist cannot launder it.
 *
 * THE RULE IS NOT RETROACTIVE. Everything committed at or before the newest commit before
 * `GRANDFATHER_BEFORE` (2026-11-27T00:00:00Z) is GRANDFATHERED — including the A1 cut's 10,253
 * evidence additions and the six reviewed >1 MiB entries. Measured at this round: the cutoff
 * commit is 8c5fcb505 (2026-11-26T04:20Z session clock), so the A1 cut's bulk additions keep
 * their committed history untouched (nothing is deleted or rewritten); only artefacts added by
 * later commits are graded by the new name rule. The cutoff commit is DISCOVERED
 * (`git rev-list -1 --before=… HEAD`), never hardcoded, so a fresh/foreign tree with no such
 * commit grades every addition (fail-closed, not "nothing to check").
 *
 * THE NAMED RATIFICATION (`dev/ci/evidence-verbatim-grandfather.json`, 2026-12-08). The time
 * boundary above stays where it is. What moves is nothing: a verbatim artifact added AFTER the
 * cutoff is refused unless this file names that exact path, with its byte size and a reason, as
 * a consequence of one recorded ruling — the owner's decision to promote the trial line
 * `vnext/a1-cut` to `master`. That ruling makes the 61 trial-round transcripts it imports part of
 * `master`'s history; deleting or rewriting committed evidence to turn a leg green is forbidden
 * by docs/TEST_METHODS.md:101, so they are ratified BY NAME and by nothing else. The list is
 * deliberately not a pattern, not an extension, and not a size exemption: every path it does not
 * name is graded exactly as before, and the size allowlist above the bound still cannot exempt a
 * verbatim name. A malformed list — no schema, an entry without a reason, a byte size that is not
 * a positive integer — is `EVIDENCE_GRANDFATHER_INVALID`, the same fail-closed posture as the
 * size allowlist: an unexplained ratification is not a reviewed one.
 *
 *   node scripts/eb3-evidence-guard.mjs [--new-since <ref>] [--json]
 *     --new-since  base to diff against (`git diff --diff-filter=A <ref>...HEAD`), the same
 *                  base rule as `eb3-run-manifest.mjs --new-since`. Default: origin/master.
 *
 * Exported for scripts/eb3-ci-negative-controls.mjs (C15–C19, C26–C28):
 *   guardAddedEvidence({ root, since }), isRawCaptureName(basename), isVerbatimArtifactName(basename),
 *   BOUND_BYTES, GRANDFATHER_BEFORE, loadVerbatimGrandfather(root), VERBATIM_GRANDFATHER_REL
 *
 * Exit: 0 no findings | 1 findings | 2 could not grade.
 *
 * @module scripts/eb3-evidence-guard
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
export const EVIDENCE_ROOT = 'dev/agent-workflow/evidence/'
export const ALLOWLIST_REL = 'dev/ci/evidence-large-allowlist.json'
export const ALLOWLIST_SCHEMA = 'evidence-large-allowlist/1'
export const BOUND_BYTES = 1024 * 1024
export const VERBATIM_GRANDFATHER_REL = 'dev/ci/evidence-verbatim-grandfather.json'
export const VERBATIM_GRANDFATHER_SCHEMA = 'evidence-verbatim-grandfather/1'

/** Everything committed at or before the newest commit before this instant is grandfathered. */
export const GRANDFATHER_BEFORE = '2026-11-27T00:00:00Z'

const RAW_CAPTURE = /^census-\d{8}T\d{6}Z-\d+-\d+\.json$/
const RESAMPLE = /^resample-.*\.json$/
/** Bulk machine output: provider/event streams, provider snapshots, raw suite reports. */
const VERBATIM_ARTIFACT = [
  /\.jsonl$/u,
  /\.ndjson$/u,
  /^model-calls.*\.json$/u,
  /\.vitest\.json$/u,
  /^vitest-.*\.json$/u,
]

/** True for a raw census capture or resample basename; false for a comparison sidecar. */
export function isRawCaptureName(basename) {
  return RAW_CAPTURE.test(basename) || RESAMPLE.test(basename)
}

/** True for a basename that is verbatim bulk run output (including the raw-capture names). */
export function isVerbatimArtifactName(basename) {
  return isRawCaptureName(basename) || VERBATIM_ARTIFACT.some((re) => re.test(basename))
}

/**
 * The newest commit at or before {@link GRANDFATHER_BEFORE} reachable from HEAD, or `null`
 * when the history has none (then every addition is graded — fail-closed).
 */
export function grandfatherCutoff(root = ROOT) {
  try {
    const out = execFileSync('git', ['-C', root, 'rev-list', '-1', `--before=${GRANDFATHER_BEFORE}`, 'HEAD'], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }).trim()
    return out === '' ? null : out
  } catch {
    return null
  }
}

function loadAllowlist(root) {
  const abs = join(root, ALLOWLIST_REL)
  if (!existsSync(abs)) return { paths: new Map(), findings: [] }
  const findings = []
  let doc
  try { doc = JSON.parse(readFileSync(abs, 'utf8')) } catch (e) {
    return { paths: new Map(), findings: [{ code: 'EVIDENCE_ALLOWLIST_INVALID', path: ALLOWLIST_REL, detail: `does not parse: ${String(e?.message ?? e)}` }] }
  }
  if (doc?.schema !== ALLOWLIST_SCHEMA || !Array.isArray(doc.entries)) {
    return { paths: new Map(), findings: [{ code: 'EVIDENCE_ALLOWLIST_INVALID', path: ALLOWLIST_REL, detail: `schema must be ${ALLOWLIST_SCHEMA} with an entries array` }] }
  }
  const paths = new Map()
  for (const e of doc.entries) {
    if (typeof e?.path !== 'string' || e.path === '' || typeof e.reason !== 'string' || e.reason.trim() === '') {
      findings.push({ code: 'EVIDENCE_ALLOWLIST_INVALID', path: ALLOWLIST_REL, detail: `entry ${JSON.stringify(e)} needs a non-empty path AND reason — an unexplained exemption is not a reviewed one` })
      continue
    }
    paths.set(e.path, e.reason)
  }
  return { paths, findings }
}

/**
 * The NAMED ratification list for the verbatim-artifact rule (see the module header). Returns a
 * Map of path -> reason plus any findings that make the list unusable. A missing file is not a
 * finding (nothing is ratified); a present but malformed one is, because "the list exists and I
 * could not read it" must never read as "nothing was ratified, carry on".
 *
 * @param {string} root repository root
 */
export function loadVerbatimGrandfather(root = ROOT) {
  const abs = join(root, VERBATIM_GRANDFATHER_REL)
  if (!existsSync(abs)) return { paths: new Map(), findings: [] }
  const findings = []
  let doc
  try { doc = JSON.parse(readFileSync(abs, 'utf8')) } catch (e) {
    return { paths: new Map(), findings: [{ code: 'EVIDENCE_GRANDFATHER_INVALID', path: VERBATIM_GRANDFATHER_REL, detail: `does not parse: ${String(e?.message ?? e)}` }] }
  }
  if (doc?.schema !== VERBATIM_GRANDFATHER_SCHEMA || !Array.isArray(doc.entries)) {
    return { paths: new Map(), findings: [{ code: 'EVIDENCE_GRANDFATHER_INVALID', path: VERBATIM_GRANDFATHER_REL, detail: `schema must be ${VERBATIM_GRANDFATHER_SCHEMA} with an entries array` }] }
  }
  const paths = new Map()
  for (const e of doc.entries) {
    if (typeof e?.path !== 'string' || !e.path.startsWith(EVIDENCE_ROOT)) {
      findings.push({ code: 'EVIDENCE_GRANDFATHER_INVALID', path: VERBATIM_GRANDFATHER_REL, detail: `entry ${JSON.stringify(e)} must name a path under ${EVIDENCE_ROOT} — the verbatim rule grades nothing else` })
      continue
    }
    if (!Number.isInteger(e?.bytes) || e.bytes <= 0) {
      findings.push({ code: 'EVIDENCE_GRANDFATHER_INVALID', path: VERBATIM_GRANDFATHER_REL, detail: `entry ${e.path} needs its committed size as a positive integer — a ratification without the measured bytes is not a reviewed one` })
      continue
    }
    if (typeof e?.reason !== 'string' || e.reason.trim() === '') {
      findings.push({ code: 'EVIDENCE_GRANDFATHER_INVALID', path: VERBATIM_GRANDFATHER_REL, detail: `entry ${e.path} needs a non-empty reason — an unexplained ratification is not a reviewed one` })
      continue
    }
    paths.set(e.path, e.reason)
  }
  return { paths, findings }
}

/**
 * @param {string} p.root   repository root
 * @param {string} p.since  base ref; the added set is `git diff --diff-filter=A <since>...HEAD`
 */
export function guardAddedEvidence({ root = ROOT, since }) {
  const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
  const added = git('diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', `${since}...HEAD`, '--', EVIDENCE_ROOT)
    .split('\0').filter((p) => p.length > 0)
  // Sizes from the committed blobs at HEAD, not the disk: what the PR adds is what is graded.
  const sizes = new Map()
  if (added.length > 0) {
    const out = execFileSync('git', ['-C', root, 'cat-file', '--batch-check=%(objectsize)'], {
      input: added.map((p) => `HEAD:${p}`).join('\n') + '\n', encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    }).trim().split('\n')
    added.forEach((p, i) => sizes.set(p, Number(out[i])))
  }
  const allow = loadAllowlist(root)
  // RATIFIED: paths this guard's verbatim rule must not refuse, because one recorded ruling put
  // them in this tree's history before the rule reached CI (#887, 2026-12-08). By exact path only.
  const ratified = loadVerbatimGrandfather(root)
  // GRANDFATHER: additions from commits at or before the cutoff are not graded by the NEW
  // name rule (their history is not rewritten and no file is deleted). Everything else —
  // including every addition on a tree with no pre-cutoff commit — is.
  const cutoff = grandfatherCutoff(root)
  const postRule = cutoff === null
    ? null
    : new Set(git('diff', '--no-renames', '--diff-filter=A', '--name-only', '-z', `${cutoff}...HEAD`, '--', EVIDENCE_ROOT)
      .split('\0').filter((p) => p.length > 0))
  const isPostRule = (p) => postRule === null || postRule.has(p)
  const findings = [...allow.findings, ...ratified.findings]
  const ratifiedPaths = []
  for (const p of added) {
    const size = sizes.get(p)
    const base = p.split('/').pop()
    if (isRawCaptureName(base)) {
      findings.push({ code: 'EVIDENCE_RAW_CAPTURE', path: p, size, detail: `${p} (${String(size)} B) is a raw census capture/resample — machine output whose derived facts belong in the comparison sidecar; the census leg writes these to .artifacts/census/ (gitignored)` })
      continue
    }
    if (isPostRule(p) && isVerbatimArtifactName(base)) {
      // A ratified path is not refused — and not folded into silence: it is reported by name in
      // the verdict line, so a reader can see what the list bought and check it against the ruling.
      if (ratified.paths.has(p)) {
        ratifiedPaths.push(p)
        continue
      }
      findings.push({ code: 'EVIDENCE_VERBATIM_ARTIFACT', path: p, size, detail: `${p} (${String(size)} B) is verbatim bulk run output (${base}); commit the conclusion/index/digest instead, keep the bulk under the gitignored .artifacts/, or cite it by digest — neither the size allowlist nor ${VERBATIM_GRANDFATHER_REL} exempts a name this file does not list` })
      continue
    }
    if (Number.isFinite(size) && size > BOUND_BYTES && !allow.paths.has(p)) {
      findings.push({ code: 'EVIDENCE_OVERSIZED', path: p, size, detail: `${p} is ${String(size)} B > ${String(BOUND_BYTES)} B — commit the derived numbers instead, or list it with a reason in ${ALLOWLIST_REL}` })
    }
  }
  return {
    added,
    boundBytes: BOUND_BYTES,
    grandfatheredBefore: GRANDFATHER_BEFORE,
    grandfatherCommit: cutoff,
    postRule: postRule === null ? null : [...postRule].length,
    verbatimRefused: findings.filter((f) => f.code === 'EVIDENCE_VERBATIM_ARTIFACT').map((f) => f.path),
    verbatimRatified: ratifiedPaths,
    exempted: added.filter((p) => allow.paths.has(p) && (sizes.get(p) ?? 0) > BOUND_BYTES),
    findings,
  }
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) {
  const argv = process.argv.slice(2)
  const i = argv.indexOf('--new-since')
  const since = i > -1 ? argv[i + 1] : 'origin/master'
  let out
  try {
    if (typeof since !== 'string' || since === '') throw new Error('--new-since needs a ref')
    out = guardAddedEvidence({ root: ROOT, since })
  } catch (e) {
    console.error(`EB3-EVIDENCE-GUARD refused could-not-grade: ${String(e?.message ?? e).split('\n')[0]}`)
    process.exit(2)
  }
  if (argv.includes('--json')) console.log(JSON.stringify(out, null, 2))
  else {
    for (const f of out.findings) console.log(`  ${f.code} ${f.detail}`)
    if (out.exempted.length > 0) console.log(`  EXEMPTED (size only, by ${ALLOWLIST_REL}): ${out.exempted.join(', ')}`)
    console.log(`  GRANDFATHER verbatim-artifact rule applies after ${out.grandfatheredBefore} (cutoff ${out.grandfatherCommit ?? 'none: every addition graded'}); post-rule additions=${out.postRule === null ? 'all' : String(out.postRule)}`)
    if (out.verbatimRatified.length > 0) console.log(`  RATIFIED by name (${VERBATIM_GRANDFATHER_REL}, one recorded ruling — not a rule change): ${String(out.verbatimRatified.length)} path(s)`)
    console.log(`EB3-EVIDENCE-GUARD ${out.findings.length === 0 ? 'pass' : 'fail'} added=${String(out.added.length)} bound=${String(BOUND_BYTES)} exempted=${String(out.exempted.length)} verbatim=${String(out.verbatimRefused.length)} ratified=${String(out.verbatimRatified.length)} findings=${String(out.findings.length)} base=${since}`)
    console.log('LIMIT grades files ADDED under the evidence root only; a green here says no raw capture, no unexempted post-rule verbatim artifact and no unexempted file over the bound was added, not that every added file is worth keeping')
  }
  process.exit(out.findings.length === 0 ? 0 : 1)
}
