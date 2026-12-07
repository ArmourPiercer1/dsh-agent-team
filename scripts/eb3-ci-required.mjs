#!/usr/bin/env node
/**
 * eb3-ci-required.mjs — EB3-B/C: the layered-CI shape checker.
 *
 * WHAT IT ENFORCES. `dev/ci/eb3-ci-manifest.json` is the one declaration of the
 * CI layers (ci-fast / ci-integration / ci-security / ci-product / ci-census) and of the
 * synthetic merge-tree summary job that is the single Required context. This
 * file grades the workflow YAML against it, and every rule exists because a
 * job can be PRESENT and still not gate anything:
 *
 *   CI_REQUIRED_JOB_ABSENT      declared layer/summary job not found in its workflow
 *   CI_JOB_UNDECLARED           a workflow job nobody declared (the next tidy-up deletes it unseen)
 *   CI_LAYER_NOT_TRIGGERED      a layer workflow is not reachable on an event the manifest demands
 *   CI_LAYER_PATH_FILTERED      a trigger carries paths/paths-ignore — a PR outside the filter
 *                               never runs the layer, and "never ran" must not read as green
 *   CI_LAYER_SKIPPABLE          a layer job carries a job-level `if:` (a skipped job reports
 *                               `skipped`, which a needs-graph does not treat as failure)
 *   CI_LAYER_CONTINUE_ON_ERROR  job- or step-level continue-on-error: a red step reported green
 *   CI_LAYER_CANCELLABLE        cancel-in-progress true where the manifest forbids it —
 *                               `cancelled` is neither green nor red
 *   CI_LAYER_LEG_MISSING        no step EXECUTES the leg's declared invocation (echo, name:, comment,
 *                               quoted string do not count — see "leg invocation" below)
 *   CI_LAYER_LEG_WEAKENED       the invocation runs but with a required flag missing, a forbidden
 *                               flag present (e.g. --allow-refused census), `|| true`, an
 *                               un-pipefailed pipe, or a conditional step
 *   CI_LAYER_LEG_ARGUMENT_MISSING (TINF round 2, C9 naming) the step executes a declared `check[]`
 *                               token-set with a required token ABSENT (e.g. `--full` dropped); this
 *                               is distinct from an undeclared EXTRA token, which keeps its own code
 *   CI_LAYER_LEG_EXTRA_ARGUMENT (TINF trust-closeout, F-01) the step executes MORE argv tokens than
 *                               the leg declares — `--json`, `--list`, a second `--leg`, an env
 *                               assignment, anything. The old reader graded a PREFIX, so appending
 *                               `--json` to a manifest cmd kept this gate green while the step
 *                               printed a plan and ran nothing. The whole trailing argv must now be
 *                               exactly the leg's `check[]` grammar (and for a dispatch leg it must
 *                               be exactly empty after its declared cmd).
 *   CI_LAYER_LEG_NO_SUITES      (TINF M6) a `scripts/dispatch-tests.mjs` leg declares neither
 *                               suites[] nor areas[] — the dispatcher's argv would be empty, and
 *                               `node --test` with no argv runs the whole repository
 *   CI_LAYER_LEG_SUITE_INVALID  a dispatched leg declares a blank suite
 *   CI_SUITE_AREA_ABSENT        a dispatched leg's `areas[]` names a directory that is not there
 *   CI_LAYER_LEG_DISPATCH_SHAPE a dispatched leg's cmd lacks `--run` (it would print an argv and
 *                               run nothing) or ENDS with a token shared by every dispatch leg
 *                               (`--run`), which makes the allowlisted line reader unable to tell
 *                               one leg's step from another's
 *   CI_LAYER_LEG_DISPATCH_ID    the leg's `dispatch_id` disagrees with the `--leg` value in its cmd
 *   CI_HOST_DEPENDENT_SUITE_IN_HOST_FREE_LAYER   a hostFree layer lists a suite that resolves
 *                               the pinned host checkout (checkSuiteLists)
 *   CI_LAYER_LEG_ENV_MISSING    (B3, 2026-11-16) a leg declares `env` and the step that executes
 *                               it does not carry the SAME value — the declaration-grades-the-step
 *                               law that `cmd`/`check[]` already had, extended to env
 *   CI_HOST_REFUSAL_UNGUARDED   (B3, 2026-11-16; generalised 2026-11-18) a `hostFree` layer's leg
 *                               lists a suite that can turn an ABSENT pinned host into a declared
 *                               NOT_RUN (its source names one of `HOST_REFUSAL_MARKERS`), and the leg
 *                               neither sets THAT marker to `1` nor declares a reviewed exception
 *                               naming that exact suite. Without it the leg stays green with
 *                               `verdict=NOT_RUN, skipped=15` when the host is gone — measured on the
 *                               deferred B4 set. It is the static half of the hidden-host control, so
 *                               the trap cannot recur silently in a lane that will never provision
 *                               the host.
 *   CI_HOST_REFUSAL_WAIVER_UNSCOPED / _INVALID / _UNKNOWN_SUITE   (2026-11-18) the exception is
 *                               per-suite and must be earned: `hostRefusal: {mode, suites[], why}`.
 *                               The old leg-wide string spelling is refused (an exception that
 *                               covers suites nobody named is a waiver of the whole leg), a suite
 *                               named by the waiver must actually be in the leg, and a suite added
 *                               to the excepted leg without its own entry is a finding again.
 *   CI_SUMMARY_NOT_ALWAYS       the summary job lacks `if: always()` — when a layer fails a
 *                               summary without always() is SKIPPED, and skipped is not red
 *   CI_SUMMARY_NEEDS_INCOMPLETE the summary does not call + need every layer — that layer can
 *                               fail while the summary stays green
 *   CI_SUMMARY_NOT_GRADING      the summary does not hand `toJSON(needs)` to the grader, so
 *                               it cannot tell success from skipped/cancelled/failure
 *   CI_WORKFLOW_UNPARSEABLE     a workflow file the parser rejects (never a skipped file)
 *   CI_DECLARED_JOB_ABSENT      a job the manifest declares as known-non-required has vanished
 *   CI_PRODUCT_LEGS_INCOMPLETE  a layer declares `productLegs`, and that set is not exactly the
 *                               gate's LEG_ORDER minus the census (a leg silently dropped from the
 *                               host-free layer, or a leg listed twice)
 *   CI_PRODUCT_LEGS_DRIFT       the layer workflow's `--only` list differs from the declared
 *                               `productLegs` — YAML and manifest disagree about which legs run
 *   CI_PRODUCT_LEGS_UNREADABLE  scripts/ci-pr-gate.mjs's LEG_ORDER could not be read, so the
 *                               completeness claim cannot be graded (closed, not skipped)
 *
 * Each rule is a predicate over the PARSED workflow (`yaml`, a root dependency),
 * not over line regexes — a reformatting must not change the verdict, and a
 * quoted `if: "false"` must not escape a line regex. Rules about what a step DOES
 * read the parsed `run:` script as commands (commandsOf), never as text: the R1
 * review of PR #395 proved the first leg rule — a substring search — was satisfied
 * by `echo docs:sync --check`.
 *
 * Exported for scripts/eb3-ci-negative-controls.mjs (C1):
 *   checkRequiredJobs({ files, manifest? }) → { findings }
 *   REQUIRED_JOBS, MANIFEST_REL, loadManifest(), workflowFiles()
 *
 *   node scripts/eb3-ci-required.mjs [--json]
 *
 * Exit: 0 no findings | 1 findings | 2 could not grade (manifest/IO error).
 *
 * @module scripts/eb3-ci-required
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse as parseYaml } from 'yaml'
import { loadManifest, MANIFEST_REL } from './eb3-ci-manifest.mjs'
import { checkVersionGateBinding } from './version-gate-head-binding.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(HERE, '..')
// ONE loader: the Required summary grades with scripts/eb3-ci-manifest.mjs (dependency
// free, because it must not need `pnpm install` to state a verdict), and this file
// re-exports it so the shape rules and the grader cannot read two different manifests.
export { loadManifest, MANIFEST_REL }

/** `on:` normalised to { eventName: config|null }. A YAML 1.1 reader turns a
 *  bare `on` key into boolean true; `yaml` (1.2 core) keeps "on". Both are read,
 *  so a parser swap cannot silently empty the trigger set. */
function triggersOf(doc) {
  const raw = doc?.on ?? doc?.true ?? null
  if (raw === null || raw === undefined) return {}
  if (typeof raw === 'string') return { [raw]: null }
  if (Array.isArray(raw)) return Object.fromEntries(raw.map((e) => [e, null]))
  return raw
}


// ───────────────────────────────── leg invocation — an ALLOWLIST (R1 blocker, R2 F-2)
//
// HISTORY, because the rule has failed twice and the reasons are the specification.
//  R1: the first rule was a substring search (`echo docs:sync --check` satisfied it).
//  R2 F-2: the second rule parsed commands but was a DENYLIST of known evasions, and
//      claimed "a construct it does not understand never SATISFIES a leg". The R2
//      reviewer falsified that claim with three invented shapes:
//        if false; then node …; fi      node … &      node … || exit 0
//      A denylist enumerates what is wrong and passes the rest; a new shape is green.
//
// THE RULE NOW: a leg is satisfied ONLY by a shape this reader POSITIVELY RECOGNISES.
// Everything else — including every construct it has never seen — is LEG_UNPROVEN,
// with the construct named. False reds over false greens: a real workflow line that
// fails this rule is rewritten into the allowed shape; the rule is not widened.
//
// THE ALLOWED SHAPE (all must hold):
//  STEP   `run:` is a string; no `if:` or exactly always()/success(); no
//         `continue-on-error`; `shell:` unset or exactly `bash`; no `working-directory`;
//         no step `env.PATH`. (Unset shell on ubuntu = `bash -e {0}`; `bash` = `bash
//         --noprofile --norc -eo pipefail {0}` — both errexit, both measured in hosted
//         logs of this PR.)
//  SCRIPT read line by line after joining `\`-continuations and dropping blank and
//         whole-line `#` lines. EVERY line BEFORE the leg's line must itself be in the
//         allowed PRELUDE set (below); the reader does not reason about a line it does
//         not recognise, it stops. Lines AFTER the leg line are not read for safety
//         except: no `trap` anywhere in the script (an EXIT trap after can rewrite the
//         status).
//  LINE   the leg line is ONE simple command: optional leading `NAME=value` words, then
//         argv. Its tokens contain NO shell metacharacter outside quotes:
//         ; & | < > ( ) { } ` $( !  — with exactly ONE exception: a TRAILING pipeline
//         `<leg> 2>&1 | tee <file>` / `| tee -a <file>` when the script set pipefail
//         before it (the census line). The leg's argv must start with the leg's cmd and
//         carry its required flags and none of its forbidden ones.
//  ASSIGNMENTS: a leading `NAME=value` on the leg line, and a prelude assignment line,
//         are allowed only for NAME in LEG_ASSIGNMENT_ALLOWLIST (D12) — one law for both.
//  PRELUDE lines the reader accepts before a leg line:
//           set -e / -eu / -euo pipefail / -eo pipefail / -o pipefail / -o errexit /
//               -o nounset (any combination of those letters/options, never `+`)
//           mkdir -p <words without metacharacters>
//           a NAME=value assignment whose NAME is in LEG_ASSIGNMENT_ALLOWLIST
//           echo <quoted or plain words without metacharacters, may end `>> "$GITHUB_*"`>
//           a previous leg-shaped simple command (node/pnpm … without metacharacters)
//         Nothing else. A `cd`, `source`, `trap`, function definition, alias, `PATH=`
//         reassignment, `set +…`, `shopt`, or any compound construct before the leg
//         makes the leg UNPROVEN.
//
// The reader is deliberately small. It is not a shell; it is a recogniser for the
// handful of shapes these workflows need, and its silence means "not proven".

/** Is a step/job `if:` an un-falsifiable always()? Accepts `always()` and
 *  `always() && <terms with no negation and no `false`>`; rejects anything else,
 *  including `always() && false`, which contains the word and never runs. */
export function isAlwaysCondition(cond) {
  const text = String(cond ?? '').trim().replace(/^\$\{\{/, '').replace(/\}\}$/, '').trim()
  if (text === '') return false
  const parts = text.split('&&').map((x) => x.trim())
  if (!parts.includes('always()')) return false
  return !parts.some((x) => /^!/.test(x) || /\bfalse\b/.test(x) || /\bnull\b/.test(x))
}

/** Is the value a verdict step WRITES to $GITHUB_OUTPUT derived from job.status?
 *
 *  The first version accepted any `${{ … job.status … }}` anywhere in the script, and
 *  C11-c proved that wrong: delete the `case`, write a constant, and a surviving
 *  `echo "… status=${{ job.status }}"` LOG line still satisfied it. The rule traces the
 *  written value instead: the line `echo "verdict=<X>" >> "$GITHUB_OUTPUT"` must write
 *  either `${{ … job.status … }}` directly, or `$V` for a variable V whose EVERY
 *  assignment sits inside a `case "${{ job.status }}" in … esac`. A comment, a log line
 *  mentioning job.status, or an assignment outside the case does not qualify. */
export function computesFromJobStatus(script) {
  const lines = String(script ?? '').split(/\r?\n/).filter((l) => !/^\s*#/.test(l))
  const writeMatch = lines.map((l) => /echo\s+["']?verdict=([^"'\s>]+)["']?\s*>>\s*["']?\$GITHUB_OUTPUT/.exec(l)).find(Boolean)
  if (writeMatch === undefined) return false
  const val = writeMatch[1]
  if (/^\$\{\{[^}]*job\.status[^}]*\}\}$/.test(val)) return true
  const mv = /^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/.exec(val)
  if (mv === null) return false
  const v = mv[1]
  let inCase = false
  let assignedInCase = false
  for (const l of lines) {
    if (/^\s*case\s+["']?\$\{\{\s*job\.status\s*\}\}["']?\s+in\b/.test(l)) { inCase = true; continue }
    if (inCase && /^\s*esac\b/.test(l)) { inCase = false; continue }
    if (new RegExp('(?:^|[\\s;)])' + v + '=').test(l)) {
      if (!inCase) return false
      assignedInCase = true
    }
  }
  return assignedInCase
}

/** Logical lines of a run: script — continuations joined, blank and whole-line `#`
 *  comment lines dropped. Inline `# …` is NOT stripped: a line carrying one is simply
 *  not in the allowed set (the reader does not guess where a comment starts). */
export function logicalLines(script) {
  return String(script ?? '').replace(/\\\r?\n/g, ' ').split(/\r?\n/)
    .map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))
}

/** Tokenise ONE simple command, or return null if it contains anything outside the
 *  allowed vocabulary: an unquoted shell metacharacter, a command substitution (even
 *  inside double quotes), backticks, or an unterminated quote. */
export function simpleCommand(line) {
  const toks = []
  let cur = ''
  let had = false
  let q = null
  for (let i = 0; i < line.length; i += 1) {
    const c = line[i]
    if (q === "'") { if (c === "'") q = null; else cur += c; continue }
    if (q === '"') {
      if (c === '"') { q = null; continue }
      if (c === '`' || (c === '$' && line[i + 1] === '(')) return null
      if (c === '\\' && i + 1 < line.length) { cur += line[i + 1]; i += 1; continue }
      cur += c
      continue
    }
    if (c === "'" || c === '"') { q = c; had = true; continue }
    if (/\s/.test(c)) { if (had || cur !== '') { toks.push(cur); cur = ''; had = false } continue }
    if (';&|<>(){}`!#\\'.includes(c)) return null
    if (c === '$' && line[i + 1] === '(') return null
    cur += c
    had = true
  }
  if (q !== null) return null
  if (had || cur !== '') toks.push(cur)
  return toks.length === 0 ? null : toks
}

const ASSIGN = /^[A-Za-z_][A-Za-z0-9_]*=/

/** THE ONE ASSIGNMENT LAW (D12, found by main-agent verification at 6c1aeda17).
 *
 *  A `NAME=value` before a leg — as an inline prefix on the leg line OR as a prelude
 *  line — is allowed ONLY when NAME is on this list: names that cannot change WHICH
 *  program runs, what it loads, or how its status is reported. The first allowlist
 *  reader skipped every inline prefix unchecked, and NODE_OPTIONS=--require=<preload>
 *  was demonstrated to turn `process.exit(3)` into status 0; the prelude path had a
 *  six-name DENYLIST. Both now share this list, and anything not on it is UNPROVEN.
 *
 *  Kept deliberately small: locale/colour/timezone/CI-flag only. No real leg line uses
 *  a prefix today (the only prefixed command in these workflows is the HOST build in
 *  a layer id, which is not a leg). A name is added here only with a reason it cannot
 *  affect execution or status. */
export const LEG_ASSIGNMENT_ALLOWLIST = Object.freeze(['CI', 'FORCE_COLOR', 'NO_COLOR', 'TZ', 'LANG', 'LC_ALL'])

/** null if every token is an allowlisted assignment, else the first refused NAME. */
function refusedAssignment(tokens) {
  for (const tok of tokens) {
    const name = /^([A-Za-z_][A-Za-z0-9_]*)=/.exec(tok)?.[1]
    if (name === undefined) return null
    if (!LEG_ASSIGNMENT_ALLOWLIST.includes(name)) return name
  }
  return null
}
const SET_OPT = /^set$/
/** Is this logical line in the PRELUDE allowlist? Returns a reason string if NOT. */
function preludeRefusal(line) {
  const argv = simpleCommand(line)
  // echo … >> "$GITHUB_OUTPUT" / "$GITHUB_ENV": the only redirection the prelude accepts.
  if (argv === null) {
    const m = /^(echo\s+.*?)\s*>>\s*"?\$(GITHUB_OUTPUT|GITHUB_ENV|GITHUB_STEP_SUMMARY)"?$/.exec(line)
    if (m !== null && simpleCommand(m[1])?.[0] === 'echo') return null
    return `a line the reader does not recognise precedes the leg: \`${line.slice(0, 80)}\``
  }
  if (SET_OPT.test(argv[0])) {
    for (const a of argv.slice(1)) {
      if (a.startsWith('+')) return `\`${line}\` turns a shell safety option OFF before the leg`
      if (/^-[euo]+$/.test(a) || ['pipefail', 'errexit', 'nounset'].includes(a)) continue
      return `\`${line}\` sets an option the reader does not recognise (${a})`
    }
    return null
  }
  if (argv.every((t) => ASSIGN.test(t))) {
    // Same law as an inline prefix on the leg line: one allowlist, not a denylist.
    const bad = refusedAssignment(argv)
    if (bad !== null) return `\`${line.slice(0, 80)}\` assigns ${bad}, which is not on the leg assignment allowlist (${LEG_ASSIGNMENT_ALLOWLIST.join(', ')}) — it may change what runs or how its status is reported`
    return null
  }
  // A prefixed prelude COMMAND carries its prefixes into that command only; the prefix
  // names are still graded, so a refused name cannot ride in on a harmless-looking head.
  const pfx = refusedAssignment(argv)
  if (pfx !== null) return `\`${line.slice(0, 80)}\` prefixes ${pfx}, which is not on the leg assignment allowlist`
  const head = argv.find((t) => !ASSIGN.test(t))
  if (head === 'mkdir' || head === 'echo' || head === 'node' || head === 'pnpm') return null
  return `\`${argv[0]}\` before the leg is outside the reader's allowlist (cd/source/trap/functions/alias/shopt and every compound construct are)`
}

/**
 * Is this `check[]` entry a one-token VALUE SLOT? `<value>` matches exactly one trailing token that
 * does not itself look like an option (`-…`). Slots exist because a real invocation passes dynamic
 * values (`--new-since "$CI_BASE"`, `--store-dir "$DSH_CI_STORE_DIR"`); before slots the reader had to
 * treat every value as an allowed token, which is the prefix hole again. A slot never matches an
 * option, so a step cannot smuggle `--json` into a value position.
 */
export function isValueSlot(token) {
  return typeof token === 'string' && /^<[^<>]+>$/.test(token)
}

/**
 * THE WHOLE TRAILING ARGV LAW (TINF trust-closeout, F-01).
 *
 * `check[]` used to mean "every one of these tokens appears somewhere after cmd", so `--json`,
 * `--list`, a second `--leg` or an env assignment all passed. It is now the ONLY permitted trailing
 * SEQUENCE, matched token-for-token and end-to-end. No check[] means no trailing tokens at all.
 *
 * @returns {{extra: string[], missing: string[]}} extra = tokens the step carries but the leg does
 *   not declare (CI_LAYER_LEG_EXTRA_ARGUMENT); missing = declared tokens the step does not carry.
 */
export function checkTrailing(rest, check) {
  const allowed = Array.isArray(check) ? check : []
  const extra = []
  const missing = []
  let j = 0
  for (let i = 0; i < allowed.length; i += 1) {
    if (j >= rest.length) { missing.push(...allowed.slice(i)); break }
    const want = allowed[i]
    const got = rest[j]
    if (isValueSlot(want)) {
      if (got.startsWith('-')) { missing.push(want); extra.push(got) }
      j += 1
      continue
    }
    if (got !== want) {
      // Align by SEARCHING for the declared token before calling the rest extra. Otherwise a single
      // missing flag (`--full` removed) would cascade into a dozen false "extra" tokens and be
      // misnamed CI_LAYER_LEG_EXTRA_ARGUMENT. Tokens skipped on the way are genuinely extra.
      const at = rest.indexOf(want, j)
      if (at === -1) { missing.push(want); continue }
      extra.push(...rest.slice(j, at))
      j = at + 1
      continue
    }
    j += 1
  }
  if (j < rest.length) extra.push(...rest.slice(j))
  return { extra, missing }
}

/** The dispatcher's own argv[0..1]; every dispatch leg must declare EXACTLY this + `--run --leg <id>`. */
export const DISPATCHER_CMD = Object.freeze(['node', 'scripts/dispatch-tests.mjs'])

/** Positive recognition of the leg on ONE logical line. Returns { argv } or { why }. */
function legLine(line, leg, pipefailSet) {
  let body = line
  // The single allowed pipeline: `<leg> [2>&1] | tee [-a] <file>`, leg FIRST, and only
  // with pipefail already set (so the leg's status is the pipeline's status).
  const tee = /^(.*?)\s*(?:2>&1\s*)?\|\s*tee\s+(?:-a\s+)?("[^"$`]*(?:\$[A-Za-z_][A-Za-z0-9_]*[^"$`]*)*"|[^\s;&|<>()`$]+)\s*$/.exec(line)
  if (tee !== null) {
    if (!pipefailSet) return { why: 'the leg is piped into tee without `set -o pipefail` before it — its exit code never reaches the step' }
    body = tee[1]
  }
  const argv = simpleCommand(body)
  if (argv === null) return { why: `the leg line is not a single simple command (it contains an operator, redirection, substitution or grouping): \`${line.slice(0, 90)}\`` }
  let i = 0
  while (i < argv.length && ASSIGN.test(argv[i])) i += 1
  const cmd = argv.slice(i)
  if (!leg.cmd.every((w, k) => cmd[k] === w)) return null // not this leg's line
  // The leg's own inline prefixes: graded by the one allowlist (D12). This is the path
  // that was skipped unchecked; NODE_OPTIONS=--require=… was proven to flip exit 3 to 0.
  const bad = refusedAssignment(argv.slice(0, i))
  if (bad !== null) return { why: `the leg line prefixes ${bad}=…, which is not on the leg assignment allowlist (${LEG_ASSIGNMENT_ALLOWLIST.join(', ')}) — it may change what runs or how its status is reported` }
  return { argv: cmd }
}

/**
 * Grade one leg against one job. null = satisfied by an allowlisted shape. Otherwise
 * { code, why } — CI_LAYER_LEG_MISSING (nothing that even looks like the leg),
 * CI_LAYER_LEG_WEAKENED (the leg runs with a missing/forbidden flag), or
 * CI_LAYER_LEG_UNPROVEN (a leg-looking command in a shape the reader cannot prove gates
 * the step — the construct is named).
 */
export function gradeLeg(job, leg) {
  const steps = Array.isArray(job?.steps) ? job.steps : []
  const unproven = []
  const weakened = []
  const extraArgs = []
  const missingArgs = []
  // A cmd token can be a value SLOT (`<value>`, see checkTrailing); a slot never appears literally in
  // a workflow, so the prefilter keys on the program/script token instead (cmd[1], else cmd[0]).
  const markers = [leg.cmd[1], leg.cmd[0]].filter((t) => typeof t === 'string' && t !== '')
  const mentions = (s) => typeof s?.run === 'string' && markers.some((m) => s.run.includes(m))
  for (const step of steps) {
    if (!mentions(step)) continue
    const stepWhy = stepRefusal(step)
    const lines = logicalLines(step.run)
    let pipefail = false
    let blocked = null
    const scriptWide = /(^|\n)\s*trap\b/.test(step.run) ? 'a `trap` in the script can rewrite the exit status' : null
    for (const line of lines) {
      const hit = legLine(line, leg, pipefail)
      if (hit !== null) {
        const why = stepWhy ?? blocked ?? scriptWide ?? hit.why ?? null
        if (why !== null) { unproven.push(`${String(step.name ?? 'unnamed step')}: ${why}`); break }
        const rest = hit.argv.slice(leg.cmd.length)
        // THE WHOLE TRAILING ARGV. `check[]` is not a "these tokens must be present" subset any more:
        // it is the ONLY permitted trailing sequence, matched token-for-token (a `<value>` entry is a
        // one-token slot). For a dispatch leg the permitted trailing set is exactly empty — the cmd
        // already carries `--run --leg <id>`, so any extra token is a mode the step may not add.
        const trailing = checkTrailing(rest, leg.check)
        if (trailing.extra.length > 0) {
          extraArgs.push(`${String(step.name ?? 'unnamed step')}: unexpected argv token(s) ${trailing.extra.map((t) => JSON.stringify(t)).join(', ')} after \`${leg.cmd.join(' ')}\` (allowed trailing set: ${leg.check === undefined || leg.check.length === 0 ? 'empty' : JSON.stringify(leg.check)})`)
          break
        }
        // Another leg with the same cmd can share this step's line (`--check-transcript` is the
        // clearest case): it matches cmd but declares NONE of this leg's check[] and carries its own
        // flags. That is not this leg running without argv; skip it instead of reporting every token
        // as missing. A genuine dropped token still has at least one declared token matched (c2).
        const declared = new Set(Array.isArray(leg.check) ? leg.check : [])
        const matchedDeclared = rest.some((t) => declared.has(t))
        if (!matchedDeclared && rest.length > 0) continue
        const problems = []
        if (trailing.missing.length > 0) {
          // A declared `check[]` token that is ABSENT is a different defect from an undeclared token:
          // dropping `--full` (c2) must not be reported as "extra argument". Keep the two names.
          missingArgs.push(`${String(step.name ?? 'unnamed step')}: missing declared argv token(s) ${trailing.missing.map((t) => JSON.stringify(t)).join(', ')} after \`${leg.cmd.join(' ')}\` (declared: ${JSON.stringify(leg.check ?? [])})`)
          break
        }
        for (const f of leg.forbid ?? []) {
          const at = rest.indexOf(f)
          if (at === -1) continue
          const vals = leg.forbidValues?.[f]
          if (vals === undefined) { problems.push(`carries forbidden ${f}`); continue }
          const v = String(rest[at + 1] ?? '').split(',').map((x) => x.trim())
          if (vals.some((x) => v.includes(x))) problems.push(`carries forbidden ${f} ${rest[at + 1]}`)
        }
        if (problems.length === 0) return null
        weakened.push(`${String(step.name ?? 'unnamed step')}: ${problems.join(', ')}`)
        break
      }
      // Not the leg line: it must be an allowed prelude line, or nothing after it counts.
      if (blocked === null) {
        const r = preludeRefusal(line)
        if (r !== null) blocked = r
        else {
          const a = simpleCommand(line)
          if (a?.[0] === 'set' && a.slice(1).some((x) => /^-[a-z]*o$/.test(x) || x === '-o') && a.includes('pipefail')) pipefail = true
          if (a?.[0] === 'set' && a.slice(1).some((x) => /^-[eu]*o[eu]*$/.test(x)) && a.includes('pipefail')) pipefail = true
        }
      }
    }
    // A leg-mentioning step where no line was recognised as the leg: the leg is buried
    // inside some construct the reader does not prove (if/case/loop/function/$(…)/-c).
    if (unproven.length === 0 && weakened.length === 0) {
      unproven.push(`${String(step.name ?? 'unnamed step')}: \`${leg.cmd.join(' ')}\` appears only inside a construct the reader does not prove (if/case/loop/function/substitution/\`-c\` string/heredoc/operator)`)
    }
  }
  if (missingArgs.length > 0) return { code: 'CI_LAYER_LEG_ARGUMENT_MISSING', why: `\`${leg.cmd.join(' ')}\` runs without argv it declares — ${missingArgs.join(' ;; ')}` }
  if (extraArgs.length > 0) return { code: 'CI_LAYER_LEG_EXTRA_ARGUMENT', why: `\`${leg.cmd.join(' ')}\` runs with tokens it does not declare — ${extraArgs.join(' ;; ')}` }
  if (weakened.length > 0) return { code: 'CI_LAYER_LEG_WEAKENED', why: `\`${leg.cmd.join(' ')}\` runs but weakened — ${weakened.join(' ;; ')}` }
  if (unproven.length > 0) return { code: 'CI_LAYER_LEG_UNPROVEN', why: `\`${leg.cmd.join(' ')}\` is not PROVEN to gate its step — ${unproven.join(' ;; ')}` }
  return { code: 'CI_LAYER_LEG_MISSING', why: `no step executes \`${leg.cmd.join(' ')}\`` }
}

/** Does this leg hand its file set to `scripts/dispatch-tests.mjs`? */
export function isDispatchLeg(leg) {
  const cmd = Array.isArray(leg?.cmd) ? leg.cmd : []
  return cmd[0] === 'node' && cmd[1] === 'scripts/dispatch-tests.mjs' && cmd.includes('--leg')
}

/** Grade one declared leg against its job, plus the M6 dispatch-population laws. */
/**
 * WHOLE-ARGV LAW, the other direction (#775 dividend).
 *
 * A step that DECLARES its command (`env.M7A_STEP_ARGV`, recorded in the step's evidence so a
 * node:test child can report the argv it actually ran under) must declare the leg the manifest
 * grades. The manifest and the declaration are two copies of one command; a one-sided edit would
 * otherwise desync silently — the manifest would keep grading a command nobody runs, or the record
 * would name a command the gate never saw.
 */
export function checkStepArgvDeclaration(job, leg) {
  const check = Array.isArray(leg.check) ? leg.check : []
  if (check.length === 0) return null
  // A `<value>` slot cannot be compared textually; those legs are out of scope for this rule.
  if (check.some((token) => String(token).startsWith('<'))) return null
  const whole = [...(leg.cmd ?? []), ...check].join(' ')
  const step = (job?.steps ?? []).find((s) => typeof s?.run === 'string' && check.every((token) => s.run.includes(token)))
  const declared = typeof step?.env?.M7A_STEP_ARGV === 'string' ? step.env.M7A_STEP_ARGV.trim() : ''
  if (declared === '') return null
  if (declared === whole) return null
  return {
    code: 'CI_LAYER_STEP_ARGV_DESYNC',
    why: `the step declares M7A_STEP_ARGV=${JSON.stringify(declared)} but the manifest leg is ${JSON.stringify(whole)} — one command, two copies, and they disagree`,
  }
}

function checkDeclaredLeg(job, leg, where, add) {
      const miss = gradeLeg(job, leg)
      if (miss !== null) add(miss.code, `${where.prefix}: leg "${leg.id}" — ${miss.why} (${where.workflow}#${where.job})`, { layer: where.layer, leg: leg.id })
      // TINF M6: a dispatched leg carries the population the old `check[]` file list used to carry.
      // The workflow no longer names a suite, so these three checks are what stands between a leg and
      // "it runs nothing" / "it runs the whole repository" / "it runs a path that does not exist".
      if (isDispatchLeg(leg)) {
        const cmd = leg.cmd
        // F-01: the manifest cmd is a COMPLETE invocation, not a prefix. Only
        // [node, scripts/dispatch-tests.mjs, --run, --leg, <id>] is executable; appending `--json`
        // (or `--list`, a second `--leg`, an env assignment …) to the manifest used to leave this
        // gate green because every check was a prefix check.
        if (cmd.includes('--run') && cmd.includes('--leg')) {
          const idAt = cmd.indexOf('--leg')
          const canonical = [...DISPATCHER_CMD, '--run', '--leg', cmd[idAt + 1]]
          const extraTokens = []
          if (cmd.length > canonical.length) extraTokens.push(...cmd.slice(canonical.length))
          for (let k = 0; k < Math.min(cmd.length, canonical.length); k += 1) {
            if (cmd[k] !== canonical[k] && !extraTokens.includes(cmd[k])) extraTokens.push(cmd[k])
          }
          if (Array.isArray(leg.check) && leg.check.length > 0) extraTokens.push(...leg.check.map((t) => `check:${t}`))
          if (extraTokens.length > 0) {
            add('CI_LAYER_LEG_EXTRA_ARGUMENT', `${where.prefix}: leg "${leg.id}" declares tokens a dispatch invocation may not carry (${extraTokens.map((t) => JSON.stringify(t)).join(', ')}) — the only executable form is ${JSON.stringify(canonical)}; expectation is declared by suites[]/areas[], not by extra argv`, { layer: where.layer, leg: leg.id })
          }
        }
        if (!cmd.includes('--run')) {
          add('CI_LAYER_LEG_DISPATCH_SHAPE', `${where.prefix}: leg "${leg.id}" dispatches without \`--run\` — the step would print an argv and gate nothing`, { layer: where.layer, leg: leg.id })
        } else if (cmd[cmd.length - 1] === '--run') {
          add('CI_LAYER_LEG_DISPATCH_SHAPE', `${where.prefix}: leg "${leg.id}" ends with \`--run\`; every dispatch leg would share that last token and the line reader could not attribute a step to one leg`, { layer: where.layer, leg: leg.id })
        }
        const legIdArg = cmd[cmd.indexOf('--leg') + 1]
        if (typeof leg.dispatch_id === 'string' && leg.dispatch_id !== legIdArg) {
          add('CI_LAYER_LEG_DISPATCH_ID', `${where.prefix}: leg "${leg.id}" declares dispatch_id=${leg.dispatch_id} but its cmd runs --leg ${String(legIdArg)}`, { layer: where.layer, leg: leg.id })
        }
        const suites = Array.isArray(leg.suites) ? leg.suites : []
        const areas = Array.isArray(leg.areas) ? leg.areas : []
        if (suites.length === 0 && areas.length === 0) {
          add('CI_LAYER_LEG_NO_SUITES', `${where.prefix}: leg "${leg.id}" dispatches but declares no suites[]/areas[] — an empty argv would make \`node --test\` run the whole repository`, { layer: where.layer, leg: leg.id })
        }
        for (const s of suites) {
          if (typeof s !== 'string' || s.trim() === '') add('CI_LAYER_LEG_SUITE_INVALID', `${where.prefix}: leg "${leg.id}" declares a blank suite`, { layer: where.layer, leg: leg.id })
          else if (!existsSync(join(ROOT, s.replace(/^\.\//, '')))) add('CI_SUITE_ABSENT', `${where.prefix}: leg "${leg.id}" declares ${s}, which does not exist`, { layer: where.layer, leg: leg.id })
        }
        for (const a of areas) {
          const rel = String(a).replace(/^\.\//, '').replace(/\/+$/, '')
          if (!existsSync(join(ROOT, rel))) add('CI_SUITE_AREA_ABSENT', `${where.prefix}: leg "${leg.id}" declares area ${a}, which does not exist`, { layer: where.layer, leg: leg.id })
        }
      }
}

/** Step-level conditions under which no leg in the step is proven. */
function stepRefusal(step) {
  if ('if' in step && !/^\s*(?:\$\{\{\s*)?(?:always\(\)|success\(\))(?:\s*\}\})?\s*$/.test(String(step.if))) return `step if: ${JSON.stringify(step.if)} (only unconditional, always() or success() is proven to run)`
  if (step['continue-on-error'] !== undefined && step['continue-on-error'] !== false) return `step continue-on-error=${JSON.stringify(step['continue-on-error'])}`
  if (step.shell !== undefined && step.shell !== 'bash') return `step shell: ${JSON.stringify(step.shell)} (only unset or exactly \`bash\` is proven errexit)`
  if (step['working-directory'] !== undefined) return `step working-directory: ${JSON.stringify(step['working-directory'])} moves the relative script path`
  if (step.env !== undefined && Object.keys(step.env ?? {}).some((k) => ['PATH', 'BASH_ENV', 'ENV', 'NODE_OPTIONS'].includes(k))) return 'step env reassigns PATH/BASH_ENV/ENV/NODE_OPTIONS — what `node` resolves to is not proven'
  return null
}

/** Retained for the binding/grading rules: the simple commands of a script, by the
 *  same allowlist (non-simple lines are omitted, not guessed at). */
export function commandsOf(script) {
  return logicalLines(script).map((l) => simpleCommand(l)).filter((a) => a !== null)
    .map((argv) => { let i = 0; while (i < argv.length && ASSIGN.test(argv[i])) i += 1; return { argv: argv.slice(i), swallowed: false, piped: false } })
    .filter((c) => c.argv.length > 0)
}

// ─────────────────────────────── host-dependent suites in a host-free layer (hosted #1 red)
/** Spellings that make a suite resolve the PINNED HOST checkout (tests/paths.mjs). */
export const HOST_DEPENDENCE_MARKERS = Object.freeze([
  'findTestRepoRoot',
  'TEST_USE_REL',
  'TEST_USE_BASELINE_SHA',
  'deepseek-harness-test-use',
])

/** Read a suite list file: one path per line, `#` comments and blanks ignored. */
export function readSuiteList(text) {
  return String(text).split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'))
}

// ─────────────────── the deployed half of the hidden-host control (B3, 2026-11-16)
/**
 * THE REAL HOST-REFUSAL VOCABULARY (2026-11-18; the predicate used to be ONE literal, then one
 * suffix).
 *
 * A suite is HOST-DEPENDENT in two distinct ways, and a `hostFree` leg can honestly be blind to
 * neither:
 *
 *   requireHost  `*_REQUIRE_PINNED_HOST` — "an absent pinned host is a RED, not a NOT_RUN".
 *                The leg must carry `env.<marker>="1"`, otherwise the suite exits 0 while
 *                running nothing (`A5SF-PTY-CONTRACT-HOST-REFUSED … skipped=15 verdict=NOT_RUN`).
 *   hostTree     `*_HOST_TREE` — "which tree is the pinned host". A suite that reads one silently
 *                falls back to `tests/deepseek-harness-test-use` when it is unset, so no env value
 *                makes it host-free: it belongs in a host-dependent leg, or it is a declared
 *                exception. `A5SF_PD31_HOST_TREE` is the planted case in control C10g.
 *
 * The two lists are DERIVED from the repo, not remembered — over the paths the legs actually
 * collect, every `*.test.mjs` under `tests/` AND under `scripts/` (the `tinf-instruments` leg collects
 * four `scripts/` suites, so deriving under `tests/` alone missed a marker planted in one):
 *
 *   git grep -hoE 'process\.env\.[A-Z][A-Z0-9_]+' -- 'tests/*.test.mjs' 'scripts/*.test.mjs'
 *   /REQUIRE_PINNED_HOST$/  => A5SF_REQUIRE_PINNED_HOST, M7A_REQUIRE_PINNED_HOST
 *   /HOST_TREE$/            => A5SF_PD24_HOST_TREE, A5SF_PD25_HOST_TREE, A5SF_PD31_HOST_TREE,
 *                              M7A_HOST_TREE
 *
 * `deriveHostRefusalSwitches()` performs exactly that classification, and the controls refuse a
 * divergence in either direction (`CI_HOST_REFUSAL_MARKER_UNLISTED` / `_STALE`), so these lists
 * cannot silently fall behind the repo they grade. SCOPE, stated honestly: a suite that reaches a
 * switch only through a `lib/` module is not caught here unless the suite names it too (today all
 * of them do); `areas[]` legs are still not expanded (see `checkHostRefusalGuard`).
 */
export const HOST_REFUSAL_REQUIRE_MARKERS = Object.freeze([
  'A5SF_REQUIRE_PINNED_HOST',
  'M7A_REQUIRE_PINNED_HOST',
  // M7-B1 (2026-11-18): the observation window's own require-host switch. It is a
  // REQUIRE_PINNED_HOST spelling read through process.env, so the derived-marker guard
  // (C10e) reds until it is listed here — which is the guard doing its job: a new
  // refusal-capable suite may not arrive with a marker the guard has never seen.
  'M7B1_REQUIRE_PINNED_HOST',
])

export const HOST_REFUSAL_HOST_TREE_SWITCHES = Object.freeze([
  'A5SF_PD24_HOST_TREE',
  'A5SF_PD25_HOST_TREE',
  'A5SF_PD31_HOST_TREE',
  'M7A_HOST_TREE',
  // M7-B1's tree override, so the refusal path can be graded against an EMPTY/broken tree
  // (the suite resolves the pinned tree itself, hence the HOST_TREE role, not REQUIRE).
  'M7B1_HOST_TREE',
  // 2026-12-08: `tests/world-factory/team-presets.test.mjs` resolves the pinned tree ITSELF
  // (its own switch, falling back to nextHostTree(REPO) when unset) — the exact HOST_TREE role.
  // It arrived in a commit that ran neither this guard nor C10e, so the switch was consulted on
  // a collected path while this list did not know it: CI_HOST_REFUSAL_MARKER_UNLISTED red the
  // whole negative-control set at HEAD. The suite rides a host-REQUIRED leg in ci-census (not
  // hostFree), so listing it here adds a fact, not an exemption.
  'R133_PRESET_HOST_TREE',
  // 2026-12-08: the same suite's two DIRECT overrides, one per supported host tree (`a` = rc.2,
  // `b` = rc.5, which is also the body source). They were invisible to the derivation below until
  // it learned the `_HOST_<LETTER>` spelling, so of the suite's three switches only the fallback
  // was guarded — a "derived, not remembered" list that remembered one of the file's three
  // switches is the exact shape this guard exists to prevent. NOTE the deliberate asymmetry: the two names are
  // spelled HERE (they must be, to be listed) and nowhere else in this file, so this comment does
  // not restate them. Listing them adds the fact, not an exemption: they are read on a collected
  // path, and the suite rides a host-REQUIRED leg in ci-census.
  'R167_PRESET_HOST_A',
  'R167_PRESET_HOST_B',
])

/** Every switch the guard knows, both roles (require-host first). */
export const HOST_REFUSAL_SWITCHES = Object.freeze([
  ...HOST_REFUSAL_REQUIRE_MARKERS,
  ...HOST_REFUSAL_HOST_TREE_SWITCHES,
])

/** The require-host half — still the name controls C10c/C10d/C10e exercise. */
export const HOST_REFUSAL_MARKERS = HOST_REFUSAL_REQUIRE_MARKERS

/** The a5sf spelling on its own — the marker the B3 control (C10c) exercises. */
export const HOST_REFUSAL_MARKER = HOST_REFUSAL_REQUIRE_MARKERS[0]

/**
 * Classify the env switches a set of suite sources consults.
 *
 * The rule is the one the two lists are frozen from: a `process.env.NAME` read is a refusal
 * switch when NAME ends in `REQUIRE_PINNED_HOST` (absence must be a red) or in `HOST_TREE` (the
 * suite resolves the pinned tree itself). Both are read through `process.env`, never a constant,
 * so a spelling that appears in a suite source is what the guard must know.
 *
 * @param {Iterable<{path?: string, text: string}>} files
 * @returns {{requireHost: string[], hostTree: string[], all: string[]}}
 */
export function deriveHostRefusalSwitches(files) {
  const requireHost = new Set()
  const hostTree = new Set()
  for (const file of files ?? []) {
    const text = typeof file === 'string' ? file : file?.text
    if (typeof text !== 'string') continue
    for (const match of text.matchAll(/process\.env\.([A-Z][A-Z0-9_]+)/g)) {
      const name = match[1]
      if (/REQUIRE_PINNED_HOST$/.test(name)) requireHost.add(name)
      // A host-tree switch is named `…HOST_TREE`, or `…HOST_<LETTER>` when one suite pins more
      // than one tree (two direct overrides, listed with their suite's fallback). Both spellings
      // are the same role, so both are derived; a suffix rule that knew only `…HOST_TREE` left two
      // of a real suite's three switches ungraded.
      else if (/HOST_TREE$/.test(name) || /_HOST_[A-Z]$/.test(name)) hostTree.add(name)
    }
  }
  return {
    requireHost: [...requireHost].sort(),
    hostTree: [...hostTree].sort(),
    all: [...new Set([...requireHost, ...hostTree])].sort(),
  }
}

/** The reviewed exception spelling: a lane that provisions no host declares its NOT_RUN. */
export const HOST_REFUSAL_DECLARED = 'declared-not-run'

/**
 * THE EXCEPTION IS PER-SUITE, AND IT MUST BE EARNED (2026-11-18).
 *
 * The first spelling was `hostRefusal: 'declared-not-run'` on the LEG. It was scoped to nothing:
 * once the leg carried it, ANY suite added to that leg — including one that can genuinely turn an
 * absent host into a green `verdict=NOT_RUN` — inherited the waiver, and only `test-catalog`
 * (a different gate) noticed the file had been collected. An exception that does not name what it
 * covers is a waiver of the whole leg.
 *
 * The declared shape is therefore:
 *
 *   "hostRefusal": {
 *     "mode":   "declared-not-run",
 *     "suites": ["tests/world-factory/<the one suite>"],
 *     "why":    "<why THIS suite's absence is a declared NOT_RUN rather than a red>"
 *   }
 *
 * and every part of it is graded:
 *   CI_HOST_REFUSAL_WAIVER_UNSCOPED   the legacy string form (a waiver of the whole leg)
 *   CI_HOST_REFUSAL_WAIVER_INVALID    not an object / wrong `mode` / empty `suites[]` / no `why`
 *   CI_HOST_REFUSAL_WAIVER_UNKNOWN_SUITE  names a suite the leg does not list (a waiver that
 *                                     drifted off its subject cannot be reviewed)
 *
 * @returns {{suites: Set<string>, problems: object[]}}
 */
export function hostRefusalWaiver(leg) {
  const problems = []
  const owner = { layer: leg?.__layerId, leg: leg?.id }
  const push = (code, detail) => problems.push({ code, detail, ...(owner.leg === undefined ? {} : { leg: owner.leg }) })
  const raw = leg?.hostRefusal
  if (raw === undefined) return { suites: new Set(), problems }
  if (typeof raw === 'string') {
    push(
      'CI_HOST_REFUSAL_WAIVER_UNSCOPED',
      `leg "${String(leg?.id)}" declares the legacy leg-wide hostRefusal ${JSON.stringify(raw)}. An exception that names no suite covers every suite added to the leg, so a refusal-capable suite can inherit it silently. Spell it as hostRefusal {"mode": "${HOST_REFUSAL_DECLARED}", "suites": [<exact paths>], "why": <reason>} (${MANIFEST_REL})`,
    )
    return { suites: new Set(), problems }
  }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    push('CI_HOST_REFUSAL_WAIVER_INVALID', `leg "${String(leg?.id)}" hostRefusal must be an object {mode, suites[], why}, got ${JSON.stringify(raw)} (${MANIFEST_REL})`)
    return { suites: new Set(), problems }
  }
  if (raw.mode !== HOST_REFUSAL_DECLARED) {
    push('CI_HOST_REFUSAL_WAIVER_INVALID', `leg "${String(leg?.id)}" hostRefusal.mode=${JSON.stringify(raw.mode)} — the only reviewed exception is ${JSON.stringify(HOST_REFUSAL_DECLARED)} (${MANIFEST_REL})`)
    return { suites: new Set(), problems }
  }
  const why = typeof raw.why === 'string' ? raw.why.trim() : ''
  if (why === '') {
    push('CI_HOST_REFUSAL_WAIVER_INVALID', `leg "${String(leg?.id)}" hostRefusal names no reason (hostRefusal.why is empty) — an unexplained exception is the waiver this rule exists to refuse (${MANIFEST_REL})`)
  }
  const listed = Array.isArray(raw.suites) ? raw.suites : []
  if (listed.length === 0) {
    push('CI_HOST_REFUSAL_WAIVER_INVALID', `leg "${String(leg?.id)}" hostRefusal.suites is empty — a waiver with no subject is the leg-wide waiver again (${MANIFEST_REL})`)
    return { suites: new Set(), problems }
  }
  const inLeg = new Set((Array.isArray(leg?.suites) ? leg.suites : []).map(String))
  const suites = new Set()
  for (const s of listed) {
    if (typeof s !== 'string' || s.trim() === '') {
      push('CI_HOST_REFUSAL_WAIVER_INVALID', `leg "${String(leg?.id)}" hostRefusal.suites carries a blank entry (${JSON.stringify(s)}) (${MANIFEST_REL})`)
      continue
    }
    if (!inLeg.has(s)) {
      push('CI_HOST_REFUSAL_WAIVER_UNKNOWN_SUITE', `leg "${String(leg?.id)}" hostRefusal names ${s}, which the leg does not list — the waiver has drifted off its subject (${MANIFEST_REL})`)
      continue
    }
    suites.add(s)
  }
  return { suites, problems }
}

/**
 * A `hostFree` layer's leg must not be able to pass on an ABSENT pinned host. Two ways to
 * satisfy the law, and a finding when a leg takes neither — PER SUITE, since 2026-11-18:
 *
 *   1. `env.<marker> === '1'` for every marker the suite names — absence is a red (the leg says
 *      so, and `checkStepEnvDeclaration` proves the step carries it);
 *   2. a `hostRefusal` waiver that NAMES this exact suite — a reviewed exception for a lane that
 *      deliberately provisions no host (today exactly one: the FS-face layer-B leg, whose suite
 *      reports `A5SF-FS-CONTRACT-HOST-REFUSED` with `pass 0` and 9 skips).
 *
 * The measured defect this closes: `a5sf-pty-contract` on a genuinely absent tree exits 0
 * with `A5SF-PTY-CONTRACT-HOST-REFUSED … skipped=15 cases=15 verdict=NOT_RUN`. A leg that
 * lists such a suite without either declaration stays green while running nothing, and no
 * other rule in this file sees it (`checkSuiteLists` only reads `suiteList` files, and
 * `ci-integration` has none).
 *
 * SCOPE, stated honestly: explicit `suites[]` only. An `areas[]` leg's population is
 * discovered from git at dispatch time; this rule does not expand areas (it is pure over
 * the manifest, with no git read), so an area leg that later swallows a refusal-capable
 * suite is not caught here. `scripts/dispatch-tests.mjs` still refuses untracked/empty
 * declarations, and the catalog still grades collection.
 *
 * @param {object} p
 * @param {string} [p.root]
 * @param {object} [p.manifest]
 * @param {Record<string,string>} [p.override]  path → text, for controls (no disk writes)
 */
export function checkHostRefusalGuard({ root = ROOT, manifest = loadManifest(root), override = {} } = {}) {
  const findings = []
  const read = (rel) => (rel in override ? override[rel] : existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : null)
  for (const layer of manifest.layers ?? []) {
    if (layer.hostFree !== true) continue
    for (const leg of layer.legs ?? []) {
      const waiver = hostRefusalWaiver({ ...leg, __layerId: layer.id })
      findings.push(...waiver.problems.map((p) => ({ ...p, layer: layer.id })))
      for (const suite of Array.isArray(leg.suites) ? leg.suites : []) {
        const text = read(String(suite))
        if (text === null) continue // a nonexistent suite is CI_SUITE_ABSENT / DISPATCH_SUITE_UNTRACKED elsewhere
        // EVERY require-host marker the suite names must be set to '1' on this leg: one flag does
        // not buy another (a suite that can refuse under either spelling is only guarded when all
        // are). A `*_HOST_TREE` read is different in kind: no env value makes such a suite
        // host-free, so it is a finding unless it is the declared exception.
        const namedRequire = HOST_REFUSAL_REQUIRE_MARKERS.filter((m) => text.includes(m))
        const namedTree = HOST_REFUSAL_HOST_TREE_SWITCHES.filter((m) => text.includes(m))
        if (namedRequire.length === 0 && namedTree.length === 0) continue
        const unguarded = namedRequire.filter((m) => leg.env?.[m] !== '1')
        if (unguarded.length === 0 && namedTree.length === 0) continue
        // The exception must NAME this suite. Being listed in the leg is not a declaration.
        if (waiver.suites.has(String(suite))) continue
        const reasons = []
        if (unguarded.length > 0) {
          reasons.push(
            `it can turn an ABSENT pinned host into \`verdict=NOT_RUN\` with skips (it consults ${unguarded.join(', ')}); ` +
              'set env.<that marker>="1" on the leg (and on its step) so absence is a red',
          )
        }
        if (namedTree.length > 0) {
          reasons.push(
            `it resolves the pinned host TREE itself (it reads ${namedTree.join(', ')} and silently falls back to ` +
              'tests/deepseek-harness-test-use when unset), so no env value makes it host-free: move it to a ' +
              'host-dependent leg',
          )
        }
        findings.push({
          code: 'CI_HOST_REFUSAL_UNGUARDED',
          detail:
            `layer ${layer.id} is hostFree but leg "${String(leg.id)}" lists ${suite}, which is host-dependent: ` +
            `${reasons.join('; and ')}. Or name THIS suite in hostRefusal {mode: "${HOST_REFUSAL_DECLARED}", ` +
            `suites: ["${suite}"], why: <reason>} if this lane deliberately provisions no host (${MANIFEST_REL})`,
          layer: layer.id,
          leg: leg.id,
          path: suite,
          markers: [...unguarded, ...namedTree],
          switches: { requireHost: unguarded, hostTree: namedTree },
        })
      }
    }
  }
  return { findings }
}

/**
 * The declaration-grades-the-step law, extended to `env`. `cmd`/`check[]` already had it
 * (`CI_LAYER_LEG_MISSING` answers "does a step EXECUTE this invocation?"); without this rule
 * a leg could declare `env.A5SF_REQUIRE_PINNED_HOST=1` and the step that runs it could omit
 * it, restoring the silent-skip trap while the manifest still looked guarded.
 *
 * @returns {{code: string, why: string}|null}
 */
export function checkStepEnvDeclaration(job, leg) {
  const declared = leg?.env
  if (declared === undefined || declared === null) return null
  if (typeof declared !== 'object' || Array.isArray(declared)) return { code: 'CI_LAYER_LEG_ENV_MISSING', why: 'leg.env must be an object of NAME -> value' }
  const names = Object.keys(declared)
  if (names.length === 0) return null
  const cmd = Array.isArray(leg.cmd) ? leg.cmd : []
  if (cmd.length === 0) return null
  const step = (job?.steps ?? []).find((s) => typeof s?.run === 'string' && s.run.includes(cmd.join(' ')))
  if (step === undefined) return null // CI_LAYER_LEG_MISSING names the absent step; do not double-report
  const missing = names.filter((k) => String(step?.env?.[k] ?? '') !== String(declared[k]))
  if (missing.length === 0) return null
  return {
    code: 'CI_LAYER_LEG_ENV_MISSING',
    why:
      `the manifest leg declares env ${JSON.stringify(declared)} but the step that executes \`${cmd.join(' ')}\` ` +
      `sets ${JSON.stringify(step?.env ?? {})} — one invocation, two copies, and they disagree (missing/mismatched: ${missing.join(', ')})`,
  }
}

/**
 * Every layer that declares a `suiteList` is graded: each listed suite must exist, and
 * a `hostFree` layer may list no suite that names a host-dependence marker (comments
 * included, on purpose: a suite whose only mention is a comment costs one rename to
 * clear, and a false negative here costs a red hosted run nobody can reproduce
 * locally — the exact incident this rule was written from).
 *
 * @param {object} p
 * @param {string} [p.root]
 * @param {object} [p.manifest]
 * @param {Record<string,string>} [p.override]  path → text, for controls (no disk writes)
 */
export function checkSuiteLists({ root = ROOT, manifest = loadManifest(root), override = {} } = {}) {
  const findings = []
  const read = (rel) => (rel in override ? override[rel] : existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : null)
  for (const layer of manifest.layers) {
    if (typeof layer.suiteList !== 'string') continue
    const listText = read(layer.suiteList)
    if (listText === null) {
      findings.push({ code: 'CI_SUITE_LIST_ABSENT', detail: `layer ${layer.id}: suite list ${layer.suiteList} is absent` })
      continue
    }
    const suites = readSuiteList(listText)
    if (suites.length === 0) findings.push({ code: 'CI_SUITE_LIST_EMPTY', detail: `layer ${layer.id}: ${layer.suiteList} lists no suite` })
    for (const s of suites) {
      const text = read(s)
      if (text === null) { findings.push({ code: 'CI_SUITE_ABSENT', detail: `layer ${layer.id}: listed suite ${s} does not exist` }); continue }
      if (layer.hostFree !== true) continue
      const hits = HOST_DEPENDENCE_MARKERS.filter((m) => text.includes(m))
      if (hits.length > 0) {
        findings.push({
          code: 'CI_HOST_DEPENDENT_SUITE_IN_HOST_FREE_LAYER',
          detail: `layer ${layer.id} is declared hostFree but lists ${s}, which resolves the pinned host (${hits.join(', ')}) — on a hosted runner it cannot run; move it to a layer that provisions the host and record the move in ${MANIFEST_REL}`,
        })
      }
    }
  }
  // Every suite a manifest MOVES out of a host-free list must land somewhere real.
  for (const mv of manifest.movedSuites ?? []) {
    const dest = manifest.layers.find((l) => l.id === mv.to)
    if (dest === undefined) findings.push({ code: 'CI_SUITE_MOVE_DANGLING', detail: `${mv.suite} moved to unknown layer ${String(mv.to)}` })
    else if (dest.hostFree !== false) findings.push({ code: 'CI_SUITE_MOVE_DANGLING', detail: `${mv.suite} moved to ${mv.to}, which does not provision the host` })
    if (read(mv.suite) === null) findings.push({ code: 'CI_SUITE_ABSENT', detail: `moved suite ${mv.suite} does not exist` })
  }
  return { findings }
}

/**
 * THE VERSION GATE'S CLASSIFICATION IS ASSERTED, NOT TOLERATED (owner ruling 2026-11-25).
 *
 * `candidate-acceptance` is a VERSION gate: required at the FROZEN candidate SHA of a
 * version, never a per-PR required context. The manifest says so (`classification`,
 * `requiredPerPR: false`, `requiredAtFrozenCandidateSha: true`); this function makes that
 * sentence a mechanical fact in BOTH directions:
 *
 *   * the classification must be PRESENT and EXACT on every declared entry for the
 *     workflow, and the stable `version-gate` job must stay declared
 *     (CI_VERSION_GATE_CLASSIFICATION_MISSING / CI_VERSION_GATE_CONTEXT_MISSING);
 *   * the workflow may NOT appear in `layers[]`, may NOT be called by the Required
 *     aggregate, and may NOT be `workflow_call`-able — i.e. it may not be PROMOTED to a
 *     required layer (CI_VERSION_GATE_PROMOTED_TO_REQUIRED);
 *   * the version-path triggers and the optional `head` input must stay declared
 *     (CI_VERSION_GATE_TRIGGER_MISSING);
 *   * the freeze mechanics must stay in the workflow — the verifier and the receipt
 *     (CI_VERSION_GATE_FREEZE_MECHANICS_MISSING);
 *   * the PR path must stay label-gated, so removing the gate cannot silently turn the
 *     84-minute run into an every-PR run (CI_VERSION_GATE_PR_PATH_UNGATED).
 *
 * WHY NOT JUST `knownNonRequired`. Before this rule the manifest only said "declared";
 * a future edit could drop the classification (leaving a bare non-required entry) or add
 * the workflow to a layer (making it a merge gate) and every existing check would pass.
 */
export const VERSION_GATE_WORKFLOW = '.github/workflows/candidate-acceptance.yml'
export const VERSION_GATE_CLASSIFICATION = 'version gate: required at a frozen candidate SHA, never a per-PR required context'
export const VERSION_GATE_JOB = 'version-gate'
export const VERSION_GATE_PR_LABEL = 'candidate-acceptance'

/**
 * @param {object} p
 * @param {Map<string,object>} p.docs  workflow path → parsed YAML
 * @param {object} [p.manifest]       defaults to the tracked manifest
 * @returns {{findings: Array<{code: string, detail: string}>}}
 */
export function checkVersionGateClassification({ docs, manifest = loadManifest() }) {
  const findings = []
  const add = (code, detail) => findings.push({ code, detail })
  const declared = (manifest.knownNonRequired ?? []).filter((k) => k.workflow === VERSION_GATE_WORKFLOW)
  if (declared.length === 0) {
    add('CI_VERSION_GATE_CLASSIFICATION_MISSING', `${VERSION_GATE_WORKFLOW} has no knownNonRequired entry; the version-gate classification (required at a frozen candidate SHA, never a per-PR required context) must stay declared in ${MANIFEST_REL}`)
    return { findings }
  }
  for (const entry of declared) {
    const where = `${VERSION_GATE_WORKFLOW}#${String(entry.job)}`
    if (entry.classification !== VERSION_GATE_CLASSIFICATION) {
      add('CI_VERSION_GATE_CLASSIFICATION_MISSING', `${where}: classification=${JSON.stringify(entry.classification ?? null)}; the version-gate classification must read exactly ${JSON.stringify(VERSION_GATE_CLASSIFICATION)} — a bare non-required entry is not the same fact`)
    }
    if (entry.requiredPerPR !== false) {
      add('CI_VERSION_GATE_CLASSIFICATION_MISSING', `${where}: requiredPerPR=${JSON.stringify(entry.requiredPerPR ?? null)} — the version gate is NEVER a per-PR required context, so this must be false`)
    }
    if (entry.requiredAtFrozenCandidateSha !== true) {
      add('CI_VERSION_GATE_CLASSIFICATION_MISSING', `${where}: requiredAtFrozenCandidateSha=${JSON.stringify(entry.requiredAtFrozenCandidateSha ?? null)} — this must be true, or the version gate stops being the gate a version must pass`)
    }
  }
  if (!declared.some((entry) => entry.job === VERSION_GATE_JOB)) {
    add('CI_VERSION_GATE_CONTEXT_MISSING', `${VERSION_GATE_WORKFLOW} declares no "${VERSION_GATE_JOB}" job entry — the stable required context (the one a branch/tag protection rule can require) is gone; the SHA-bearing grading job cannot be required by name`)
  }

  // ── promotion: nothing may make it a required layer or a callable of the Required summary.
  for (const layer of manifest.layers ?? []) {
    if (layer.workflow === VERSION_GATE_WORKFLOW || layer.job === 'candidate-acceptance' || layer.job === VERSION_GATE_JOB) {
      add('CI_VERSION_GATE_PROMOTED_TO_REQUIRED', `layer ${layer.id} names ${VERSION_GATE_WORKFLOW}#${String(layer.job)} — the version gate must never enter ci-required's layer set (an every-PR 84 min dual-host run is a 10x slowdown of the daily loop)`)
    }
    for (const leg of layer.legs ?? []) {
      const cmd = Array.isArray(leg.cmd) ? leg.cmd.join(' ') : ''
      if (/scripts\/(candidate-acceptance-gate|version-gate-verify|version-gate-receipt)\.mjs/u.test(cmd)) {
        add('CI_VERSION_GATE_PROMOTED_TO_REQUIRED', `layer ${layer.id} leg "${String(leg.id)}" invokes \`${cmd}\` — the version gate's scripts may not be a Required layer leg`)
      }
    }
  }
  const agg = manifest.aggregate ?? {}
  const aggDoc = docs?.get(agg.workflow)
  if (aggDoc !== undefined) {
    const aggText = JSON.stringify(aggDoc)
    if (aggText.includes(`./${VERSION_GATE_WORKFLOW}`)) {
      add('CI_VERSION_GATE_PROMOTED_TO_REQUIRED', `${agg.workflow} calls ./${VERSION_GATE_WORKFLOW} — a required summary that needs the version gate makes it a per-PR context`)
    }
    for (const jobId of agg.jobs ?? []) {
      if (jobId === 'candidate-acceptance' || jobId === VERSION_GATE_JOB) {
        add('CI_VERSION_GATE_PROMOTED_TO_REQUIRED', `${agg.workflow}#${jobId} is declared as an aggregate job — the version gate may not be part of the Required summary`)
      }
    }
  }
  const doc = docs?.get(VERSION_GATE_WORKFLOW)
  if (doc === undefined) {
    add('CI_VERSION_GATE_CLASSIFICATION_MISSING', `${VERSION_GATE_WORKFLOW} is unreadable/absent, so its classification cannot be checked`)
    return { findings }
  }
  const on = doc.on ?? doc[true] ?? {}
  if ('workflow_call' in on) {
    add('CI_VERSION_GATE_PROMOTED_TO_REQUIRED', `${VERSION_GATE_WORKFLOW} is workflow_call-able — that is exactly how a reusable layer becomes a Required context`)
  }
  // ── the version path must stay declared.
  if (!('push' in on)) {
    add('CI_VERSION_GATE_TRIGGER_MISSING', `${VERSION_GATE_WORKFLOW} has no push trigger — a released tag/branch would run no version gate`)
  } else {
    const push = on.push ?? {}
    const tags = Array.isArray(push?.tags) ? push.tags : []
    const branches = Array.isArray(push?.branches) ? push.branches : []
    if (tags.length === 0 && branches.length === 0) {
      add('CI_VERSION_GATE_TRIGGER_MISSING', `${VERSION_GATE_WORKFLOW} push trigger names neither tags nor branches — the version path is unreachable`)
    }
  }
  const dispatch = on.workflow_dispatch
  if (dispatch === undefined) {
    add('CI_VERSION_GATE_TRIGGER_MISSING', `${VERSION_GATE_WORKFLOW} has no workflow_dispatch — a frozen SHA that is not the tip of a release ref could not be graded`)
  } else if (dispatch === null || typeof dispatch !== 'object' || dispatch.inputs?.head === undefined) {
    add('CI_VERSION_GATE_TRIGGER_MISSING', `${VERSION_GATE_WORKFLOW} workflow_dispatch declares no optional "head" input — grading a frozen SHA without moving a ref must stay possible`)
  }
  // ── the freeze mechanics must stay visible in the workflow.
  const text = JSON.stringify(doc)
  for (const token of ['scripts/version-gate-verify.mjs', 'version-gate-receipt.json']) {
    if (!text.includes(token)) {
      add('CI_VERSION_GATE_FREEZE_MECHANICS_MISSING', `${VERSION_GATE_WORKFLOW} no longer mentions ${token} — the receipt/verifier pair IS the freeze rule; removing it leaves the gate with no machine-visible artefact`)
    }
  }
  // ── the PR path must stay label-gated.
  const grading = doc.jobs?.['candidate-acceptance']
  const gradingIf = String(grading?.if ?? '')
  if (!gradingIf.includes(`contains(github.event.pull_request.labels.*.name, '${VERSION_GATE_PR_LABEL}')`)) {
    add('CI_VERSION_GATE_PR_PATH_UNGATED', `${VERSION_GATE_WORKFLOW}#candidate-acceptance if=${JSON.stringify(grading?.if ?? null)} no longer tests for the "${VERSION_GATE_PR_LABEL}" label — the PR path would become an every-PR 84 min run instead of an explicit opt-in`)
  }

  // ── the graded head is BOUND to the triggering commit (round 127), and the stable context depends
  //    on the grading job's SUCCESS. Before this, a dispatch at commit A could grade commit B, and the
  //    stable `version-gate` job (which only verifies a downloaded receipt) could report green over a
  //    failed grading job. Both are shape facts, so both are asserted here, not left to prose.
  findings.push(...checkVersionGateBinding(doc))
  if (!stableJobNeeds(doc).includes('candidate-acceptance')) {
    add('CI_VERSION_GATE_NEEDS_MISSING', `${VERSION_GATE_WORKFLOW}#${VERSION_GATE_JOB} needs=${JSON.stringify(doc.jobs?.[VERSION_GATE_JOB]?.needs ?? null)} — it must depend on the grading job "candidate-acceptance", or it can pass over a run whose candidate was never graded`)
  }
  if (!text.includes('needs.candidate-acceptance.result') || !text.includes('GRADING_NOT_SUCCESS')) {
    add('CI_VERSION_GATE_GRADING_SUCCESS_UNGUARDED', `${VERSION_GATE_WORKFLOW}#${VERSION_GATE_JOB} carries no explicit needs.candidate-acceptance.result guard — with \`always()\` a failed/cancelled grading job would leave the stable context to verify a stale receipt and report green (failure must never be skipped-green)`)
  }
  return { findings }
}

/** Normalise a job's `needs` (string or list) to a list of job ids. */
function stableJobNeeds (doc) {
  const needs = doc?.jobs?.[VERSION_GATE_JOB]?.needs
  if (Array.isArray(needs)) return needs.map((n) => String(n))
  if (typeof needs === 'string' && needs !== '') return [needs]
  return []
}

/**
 * @param {object} p
 * @param {Map<string,string>} p.files  repo-relative path → workflow YAML text
 * @param {object} [p.manifest]          defaults to the tracked manifest
 */
export function checkRequiredJobs({ files, manifest = loadManifest() }) {
  const findings = []
  const add = (code, detail, extra = {}) => findings.push({ code, detail, ...extra })

  const docs = new Map()
  for (const [path, text] of files) {
    if (!/^\.github\/workflows\/[^/]+\.ya?ml$/.test(path)) continue
    try {
      docs.set(path, parseYaml(text) ?? {})
    } catch (e) {
      add('CI_WORKFLOW_UNPARSEABLE', `${path}: ${String(e?.message ?? e).split('\n')[0]}`, { path })
    }
  }
  const jobAt = (workflow, job) => docs.get(workflow)?.jobs?.[job] ?? null

  // ── every declared layer
  for (const layer of manifest.layers) {
    const job = jobAt(layer.workflow, layer.job)
    if (job === null) {
      add('CI_REQUIRED_JOB_ABSENT', `layer ${layer.id}: job "${layer.job}" not found in ${layer.workflow}`, { layer: layer.id, job: layer.job })
      continue
    }
    const doc = docs.get(layer.workflow)
    const on = triggersOf(doc)
    // A layer is reachable for an event either directly or as a reusable workflow
    // the summary calls (workflow_call); `mustRunOn` names the event the layer must
    // be graded under, and the summary rules below prove the call happens.
    for (const ev of layer.mustRunOn ?? []) {
      if (!(ev in on) && !('workflow_call' in on)) {
        add('CI_LAYER_NOT_TRIGGERED', `layer ${layer.id}: ${layer.workflow} neither triggers on ${ev} nor is callable (workflow_call)`, { layer: layer.id })
      }
    }
    for (const [ev, cfg] of Object.entries(on)) {
      if (cfg && typeof cfg === 'object' && ('paths' in cfg || 'paths-ignore' in cfg)) {
        add('CI_LAYER_PATH_FILTERED', `layer ${layer.id}: ${ev} trigger carries a paths filter — a PR outside it never runs this layer`, { layer: layer.id })
      }
    }
    if ('if' in job) {
      add('CI_LAYER_SKIPPABLE', `layer ${layer.id}: job-level if: ${JSON.stringify(job.if)} — a skipped layer reports "skipped"`, { layer: layer.id })
    }
    if (job['continue-on-error'] !== undefined && job['continue-on-error'] !== false) {
      add('CI_LAYER_CONTINUE_ON_ERROR', `layer ${layer.id}: job continue-on-error=${JSON.stringify(job['continue-on-error'])}`, { layer: layer.id })
    }
    for (const [i, step] of (job.steps ?? []).entries()) {
      if (step?.['continue-on-error'] !== undefined && step['continue-on-error'] !== false) {
        add('CI_LAYER_CONTINUE_ON_ERROR', `layer ${layer.id}: step ${String(i)} (${String(step.name ?? step.uses ?? 'unnamed')}) continue-on-error=${JSON.stringify(step['continue-on-error'])}`, { layer: layer.id })
      }
    }
    const cancel = doc?.concurrency?.['cancel-in-progress'] ?? job?.concurrency?.['cancel-in-progress'] ?? false
    if (cancel !== false && layer.cancelInProgress === false) {
      add('CI_LAYER_CANCELLABLE', `layer ${layer.id}: cancel-in-progress=${JSON.stringify(cancel)}`, { layer: layer.id })
    }
    if (!Array.isArray(layer.legs) || layer.legs.length === 0) {
      add('CI_LAYER_LEG_MISSING', `layer ${layer.id}: the manifest declares no legs — a layer with nothing to invoke gates nothing`, { layer: layer.id })
    }
    for (const leg of layer.legs ?? []) {
      checkDeclaredLeg(job, leg, { prefix: `layer ${layer.id}`, layer: layer.id, workflow: layer.workflow, job: layer.job }, add)
      const argvDrift = checkStepArgvDeclaration(job, leg)
      if (argvDrift !== null) add(argvDrift.code, `layer ${layer.id}: leg "${leg.id}" — ${argvDrift.why}`, { layer: layer.id, leg: leg.id })
      // B3: a declared `env` is a claim about the step that executes this leg, and it is
      // graded the same way `cmd`/`check[]` is — otherwise the guard is prose.
      const envDrift = checkStepEnvDeclaration(job, leg)
      if (envDrift !== null) add(envDrift.code, `layer ${layer.id}: leg "${leg.id}" — ${envDrift.why}`, { layer: layer.id, leg: leg.id })
    }
    // The merge-tree binding is a leg too: a layer that never compares its checkout to
    // the synthetic tree may be grading a different tree than the one reported.
    // Graded by the SAME allowlist as every other leg, plus: its argument must be the
    // caller's merge_tree input and the step must pass the event in.
    const bindLeg = { id: 'merge-tree-binding', cmd: ['node', 'scripts/eb3-merge-tree.mjs'], check: ['--assert-tree', '<value>'] }
    const bindMiss = gradeLeg(job, bindLeg)
    const bindStep = (job.steps ?? []).find((s) => typeof s?.run === 'string' && s.run.includes('--assert-tree'))
    const bindArg = bindStep !== undefined && /--assert-tree\s+"\$\{\{\s*inputs\.merge_tree\s*\}\}"/.test(bindStep.run)
    const bindEvent = /^\$\{\{\s*github\.event_name\s*\}\}$/.test(String(bindStep?.env?.EB3_EVENT ?? '').trim())
    if (bindMiss !== null) add(bindMiss.code, `layer ${layer.id}: leg "${bindLeg.id}" — ${bindMiss.why}`, { layer: layer.id, leg: bindLeg.id })
    else if (!bindArg || !bindEvent) add('CI_LAYER_LEG_WEAKENED', `layer ${layer.id}: leg "${bindLeg.id}" — must assert "\${{ inputs.merge_tree }}" with EB3_EVENT=\${{ github.event_name }}`, { layer: layer.id, leg: bindLeg.id })
    // THE OUTPUT CONTRACT. The summary grader reads outputs.verdict; a layer that never
    // writes one would be graded `verdict-missing` and red forever, which is correct but
    // unhelpful to whoever has to fix it. Stating the rule here names the defect at its
    // source instead. The token must be derived from ${{ job.status }} so it cannot
    // report PASS for a job GitHub itself calls a failure, while still being able to say
    // something finer than `success`/`failure`.
    // THE REUSABLE-WORKFLOW BOUNDARY. `jobs.<id>.outputs` is NOT visible to a caller of a
    // reusable workflow; only `on.workflow_call.outputs` is. The rule below graded the job
    // output alone and passed four layers whose outputs never crossed the boundary — the
    // hosted aggregate then reported verdict-missing for all of them while every layer job
    // was green (run 40346069026). Grading the boundary is a separate rule because it is a
    // separate mechanism.
    const wc = (doc.on ?? doc[true])?.workflow_call
    const boundary = wc?.outputs?.verdict
    if (boundary === undefined) {
      add('CI_WORKFLOW_CALL_OUTPUT_MISSING', `layer ${layer.id}: ${layer.workflow} declares no on.workflow_call.outputs.verdict, so its verdict cannot reach the Required summary (a job-level outputs: does not cross a reusable-workflow boundary)`, { layer: layer.id })
    } else {
      const want = `jobs.${layer.job}.outputs.verdict`
      if (!String(boundary.value ?? '').includes(want)) {
        add('CI_WORKFLOW_CALL_OUTPUT_MISSING', `layer ${layer.id}: on.workflow_call.outputs.verdict must read \${{ ${want} }}; it reads ${JSON.stringify(boundary.value ?? null)}`, { layer: layer.id })
      }
    }
    if (!('outputs' in job) || !('verdict' in (job.outputs ?? {}))) {
      add('CI_LAYER_VERDICT_OUTPUT_MISSING', `layer ${layer.id}: ${layer.workflow}#${layer.job} declares no outputs.verdict — the Required summary cannot grade it`, { layer: layer.id })
    } else {
      // The value must be BOUND to something a step computed from job.status — either
      // inline `job.status` or a `steps.<id>.outputs.*` produced by an `if: always()`
      // step that reads it. An unbound literal (`verdict: PASS`) is the failure this
      // rule exists for: it reports PASS for a job GitHub calls a failure.
      const v = String(job.outputs.verdict)
      const bound = v.includes('job.status') || /steps\.([A-Za-z0-9_-]+)\.outputs\./.test(v)
      if (!bound) {
        add('CI_LAYER_VERDICT_OUTPUT_UNBOUND', `layer ${layer.id}: outputs.verdict=${JSON.stringify(v)} is not bound to job.status, so it can report PASS for a job GitHub calls a failure`, { layer: layer.id })
        continue
      }
      const stepId = /steps\.([A-Za-z0-9_-]+)\.outputs\./.exec(v)?.[1]
      if (stepId !== undefined) {
        const step = (job.steps ?? []).find((s) => s?.id === stepId)
        if (step === undefined) {
          add('CI_LAYER_VERDICT_OUTPUT_UNBOUND', `layer ${layer.id}: outputs.verdict reads steps.${stepId}.* but no step carries that id`, { layer: layer.id })
        } else if (!isAlwaysCondition(step.if)) {
          add('CI_LAYER_VERDICT_OUTPUT_UNBOUND', `layer ${layer.id}: the step producing the verdict (${stepId}) if=${JSON.stringify(step.if ?? null)} is not un-falsifiable always() — on a failed layer it never runs, the output is empty, and the summary cannot distinguish that from a green one`, { layer: layer.id })
        } else if (!computesFromJobStatus(step.run)) {
          // Mentioning `${ { job.status } }` in a shell comment or a string, then writing a
          // constant, is the evasion this closes: the value must be read as an EXPRESSION
          // (a `case`/`if` on it, or a `${{ … job.status … }}` feeding the value).
          add('CI_LAYER_VERDICT_OUTPUT_UNBOUND', `layer ${layer.id}: the verdict step (${stepId}) does not COMPUTE its value from job.status (a comment or a string mentioning it does not count)`, { layer: layer.id })
        }
      }
    }
  }

  // ── the summary (synthetic merge tree) job — the one Required context
  const agg = manifest.aggregate
  const aggDoc = docs.get(agg.workflow)
  const summary = jobAt(agg.workflow, agg.job)
  if (summary === null) {
    add('CI_REQUIRED_JOB_ABSENT', `summary: job "${agg.job}" not found in ${agg.workflow}`, { layer: 'aggregate', job: agg.job })
  } else {
    const on = triggersOf(aggDoc)
    if (!('pull_request' in on)) add('CI_LAYER_NOT_TRIGGERED', `summary: ${agg.workflow} does not trigger on pull_request`, { layer: 'aggregate' })
    for (const [ev, cfg] of Object.entries(on)) {
      if (cfg && typeof cfg === 'object' && ('paths' in cfg || 'paths-ignore' in cfg)) {
        add('CI_LAYER_PATH_FILTERED', `summary: ${ev} trigger carries a paths filter — the Required context would be ABSENT on PRs outside it`, { layer: 'aggregate' })
      }
    }
    const aggCancel = aggDoc?.concurrency?.['cancel-in-progress'] ?? false
    if (aggCancel !== false) add('CI_LAYER_CANCELLABLE', `summary: ${agg.workflow} cancel-in-progress=${JSON.stringify(aggCancel)}`, { layer: 'aggregate' })
    // `always()` must be the WHOLE condition (allowing `${{ }}` and `always() && success()`
    // style conjunctions only of things that cannot be false). `always() && false` contains
    // the word and never runs — the R1 review's shape, and my own C11-a.
    const ifText = String(summary.if ?? '').trim().replace(/^\$\{\{/, '').replace(/\}\}$/, '').trim()
    const ifParts = ifText.split('&&').map((x) => x.trim())
    if (!ifParts.includes('always()') || ifParts.some((x) => /^!/.test(x) || /\bfalse\b/.test(x))) {
      add('CI_SUMMARY_NOT_ALWAYS', `summary: ${agg.job} if=${JSON.stringify(summary.if ?? null)} — the condition must BE always() (or always() && <unfalsifiable>); a failed layer would SKIP the summary`, { layer: 'aggregate' })
    }
    if (summary['continue-on-error'] !== undefined && summary['continue-on-error'] !== false) {
      add('CI_LAYER_CONTINUE_ON_ERROR', `summary: continue-on-error=${JSON.stringify(summary['continue-on-error'])}`, { layer: 'aggregate' })
    }
    const needs = Array.isArray(summary.needs) ? summary.needs : summary.needs ? [summary.needs] : []
    // `synthesize` must be in needs too: a merge CONFLICT happens there, and a summary
    // that does not need it would be skipped-on-failure-free of that outcome.
    for (const g of agg.gradedNeeds ?? []) {
      if (!needs.includes(g)) add('CI_SUMMARY_NEEDS_INCOMPLETE', `summary: ${agg.job}.needs omits graded need "${g}" declared in ${MANIFEST_REL}`, { layer: 'aggregate' })
    }
    if (!(agg.gradedNeeds ?? []).includes('synthesize')) {
      add('CI_SUMMARY_NEEDS_INCOMPLETE', `summary: ${MANIFEST_REL} aggregate.gradedNeeds omits "synthesize" — the synthetic merge tree would be ungraded`, { layer: 'aggregate' })
    }
    if (!needs.includes('synthesize')) {
      add('CI_SUMMARY_NEEDS_INCOMPLETE', `summary: ${agg.job}.needs omits "synthesize" — a merge conflict would not reach the Required verdict`, { layer: 'aggregate' })
    }
    // Layers are separate workflow FILES; one check context can only see them if the
    // summary workflow CALLS each as a reusable workflow and `needs` that caller.
    const aggJobs = aggDoc?.jobs ?? {}
    for (const layer of manifest.layers) {
      const caller = Object.entries(aggJobs).find(([, j]) => typeof j?.uses === 'string' && j.uses.replace(/@.*$/, '') === `./${layer.workflow}`)
      if (caller === undefined) {
        add('CI_SUMMARY_NEEDS_INCOMPLETE', `summary: ${agg.workflow} has no job calling ./${layer.workflow} — layer ${layer.id} is invisible to the Required context`, { layer: layer.id })
        continue
      }
      // THE DEFERRED TIER is the one sanctioned caller `if:`: only on the declared
      // deferral layer, only the exact declared text. Its safety rests on the Required
      // summary still needing this caller (graded below), so a skip grades red there.
      const dfr = manifest.deferral
      const sanctioned = dfr !== undefined && dfr.layer === layer.id && String(caller[1].if ?? '').trim() === String(dfr.callerIf ?? '').trim()
      if ('if' in caller[1] && !sanctioned) {
        add('CI_LAYER_SKIPPABLE', `summary: caller "${caller[0]}" of layer ${layer.id} carries if: ${JSON.stringify(caller[1].if)}`, { layer: layer.id })
      }
      if (!needs.includes(caller[0])) {
        add('CI_SUMMARY_NEEDS_INCOMPLETE', `summary: ${agg.job}.needs omits "${caller[0]}" (layer ${layer.id}) — that layer can fail while the summary stays green`, { layer: layer.id })
      }
    }
    // Same invocation law as the layers (this was a substring rule too — R1 finding 4):
    // a step must EXECUTE `node scripts/eb3-merge-tree.mjs --grade-needs`, unweakened,
    // and that step's env must bind EB3_NEEDS_JSON to toJSON(needs) exactly.
    // The grader leg is graded by the SAME allowlist, and must take "$EB3_NEEDS_JSON"
    // as the --grade-needs VALUE (check list: the flag, then the variable as its own
    // token), with that env bound exactly to toJSON(needs).
    const gradeLegSpec = { cmd: ['node', 'scripts/eb3-merge-tree.mjs'], check: ['--grade-needs', '$EB3_NEEDS_JSON'] }
    const gradeStep = (summary.steps ?? []).find((s) => typeof s?.run === 'string' && gradeLeg({ steps: [s] }, gradeLegSpec) === null)
    const needsBound = gradeStep !== undefined
      && /^\$\{\{\s*toJSON\(\s*needs\s*\)\s*\}\}$/.test(String(gradeStep.env?.EB3_NEEDS_JSON ?? '').trim())
    // The synthesize job must EXECUTE the merge-tree script (same invocation law).
    const synth = aggDoc?.jobs?.synthesize
    const synthMiss = synth === undefined ? { code: 'CI_SUMMARY_NOT_SYNTHESIZING', why: 'no synthesize job' }
      : gradeLeg(synth, { cmd: ['node', 'scripts/eb3-merge-tree.mjs'], check: ['--synthesize', '--from-merge-ref', '--github-output'] })
    if (synthMiss !== null) {
      add(synthMiss.code === 'CI_LAYER_LEG_WEAKENED' ? 'CI_SUMMARY_NOT_SYNTHESIZING' : 'CI_SUMMARY_NOT_SYNTHESIZING', `summary: synthesize job — ${synthMiss.why}`, { layer: 'aggregate' })
    }
    if (!needsBound) {
      add('CI_SUMMARY_NOT_GRADING', `summary: no step executes \`node scripts/eb3-merge-tree.mjs --grade-needs "$EB3_NEEDS_JSON"\` with EB3_NEEDS_JSON=\${{ toJSON(needs) }} unweakened — it cannot tell success from skipped/cancelled`, { layer: 'aggregate' })
    }
  }

  // ── every job the manifest DECLARES (required or not) must still exist.
  // knownNonRequired entries are declarations too: a declared informational job that
  // silently vanishes (census-runtime deleted, say) is drift in the CI's own description
  // of itself, and the C2 baseline showed the existing gate saw nothing when it happened.
  for (const k of manifest.knownNonRequired ?? []) {
    const job = jobAt(k.workflow, k.job)
    if (job === null) {
      add('CI_DECLARED_JOB_ABSENT', `declared non-required job ${k.workflow}#${k.job} is gone — remove it from ${MANIFEST_REL} in the same change if that is intended, so the removal is a reviewed line`, { job: k.job })
      continue
    }
    // A declared job may carry dispatch legs of its own (M6: pr-gate.yml#settlement, the third
    // Required context). Its Required-ness is the declaration above; its POPULATION is graded by
    // exactly the same laws as a layer leg, because "which suite runs" is a different question
    // from "does a red here block the merge", and both deserve an answer.
    for (const leg of k.legs ?? []) {
      checkDeclaredLeg(job, leg, { prefix: `job ${k.workflow}#${k.job}`, layer: `${k.workflow}#${k.job}`, workflow: k.workflow, job: k.job }, add)
    }
  }

  // ── every workflow job must be declared somewhere
  const declared = new Set([
    ...manifest.layers.map((l) => `${l.workflow}#${l.job}`),
    ...[agg.job, ...(agg.jobs ?? [])].map((j) => `${agg.workflow}#${j}`),
    ...(manifest.knownNonRequired ?? []).map((k) => `${k.workflow}#${k.job}`),
  ])
  const layerFiles = new Set(manifest.layers.map((l) => `./${l.workflow}`))
  for (const [path, doc] of docs) {
    for (const [jobId, job] of Object.entries(doc?.jobs ?? {})) {
      if (declared.has(`${path}#${jobId}`)) continue
      if (path === agg.workflow && typeof job?.uses === 'string' && layerFiles.has(job.uses.replace(/@.*$/, ''))) continue
      add('CI_JOB_UNDECLARED', `${path}#${jobId} is not declared in ${MANIFEST_REL} — its Required status would be invisible`, { job: jobId })
    }
  }

  for (const f of checkVersionGateClassification({ docs, manifest }).findings) findings.push(f)

  checkProductLegs({ docs, manifest, add })
  return { findings }
}


/**
 * The gate's leg list, read from `scripts/ci-pr-gate.mjs` as static source.
 *
 * WHY NOT `import { LEG_ORDER }`. The Required summary job checks out the manifest and this
 * script and runs with NO `pnpm install` (deliberately: a broken lockfile upstream must not
 * make the verdict unreadable). `ci-pr-gate.mjs` pulls in the gate's whole dependency graph at
 * module load, so importing it here would turn a lockfile incident into "the Required context
 * cannot grade". Parsing the const literal keeps this checker dependency-free and still pins
 * the two lists to each other — a leg renamed in the gate but not here is a finding, not a
 * silent divergence.
 */
export function readGateLegOrder(root = ROOT) {
  let src
  try { src = readFileSync(join(root, 'scripts', 'ci-pr-gate.mjs'), 'utf8') } catch { return null }
  const m = /const LEG_ORDER = \[([\s\S]*?)\]/.exec(src)
  if (m === null) return null
  const legs = [...m[1].matchAll(/'([^']+)'|"([^"]+)"/g)].map((x) => x[1] ?? x[2])
  return legs.length === 0 ? null : legs
}

/**
 * CI_PRODUCT_LEGS_INCOMPLETE / CI_PRODUCT_LEGS_DRIFT. A layer that runs `--only <subset>` is
 * claiming "the gate minus this named subset". That claim is only true while the declared
 * subset is exactly LEG_ORDER minus the legs handled elsewhere, and while the YAML's literal
 * list equals the manifest's. Both are static facts; neither needs a runner.
 */
function checkProductLegs({ docs, manifest, add, root = ROOT }) {
  const gate = readGateLegOrder(root)
  for (const layer of manifest.layers) {
    const declared = layer.productLegs
    if (declared === undefined) continue
    if (gate === null) {
      add('CI_PRODUCT_LEGS_UNREADABLE', `layer ${layer.id} declares productLegs but scripts/ci-pr-gate.mjs has no readable LEG_ORDER`, { layer: layer.id })
      continue
    }
    const expected = gate.filter((l) => l !== 'census')
    const missing = expected.filter((l) => !declared.includes(l))
    const extra = declared.filter((l) => !gate.includes(l) || l === 'census')
    if (missing.length > 0 || extra.length > 0 || new Set(declared).size !== declared.length) {
      add('CI_PRODUCT_LEGS_INCOMPLETE', `layer ${layer.id}: productLegs must be exactly LEG_ORDER minus census` +
        `${missing.length > 0 ? `; missing ${missing.join(',')}` : ''}${extra.length > 0 ? `; unexpected ${extra.join(',')}` : ''}`, { layer: layer.id })
    }
    const doc = docs.get(layer.workflow)
    if (doc === undefined) continue
    const job = (doc.jobs ?? {})[layer.job]
    const wants = declared.join(',')
    // The gate invocation is a PIPELINE (`… | tee …`), so it is not a simple command; the
    // leg grader proves the pipeline executes the gate and cannot swallow its status, and
    // this rule only needs the literal list it passes. Reading the literal keeps the check
    // static, which is the point.
    const seen = []
    for (const step of job?.steps ?? []) {
      if (typeof step?.run !== 'string' || !step.run.includes('ci-pr-gate.mjs')) continue
      for (const m of step.run.matchAll(/--only\s+([A-Za-z0-9_,-]+)/g)) seen.push(m[1])
    }
    if (seen.length === 0) {
      add('CI_PRODUCT_LEGS_DRIFT', `layer ${layer.id}: no step passes \`--only\` to ci-pr-gate.mjs, but the manifest declares productLegs`, { layer: layer.id })
      continue
    }
    for (const value of seen) {
      if (String(value) !== wants) {
        add('CI_PRODUCT_LEGS_DRIFT', `layer ${layer.id}: \`--only ${String(value)}\` differs from the manifest's productLegs (${wants})`, { layer: layer.id })
      }
    }
  }
}

/**
 * CI_DEFERRAL_CONFLICT: a head that is DEFERRED (draft, or carrying the deferral label) and has a
 * `ci-required` success. A deferred run skips ci-census, so ci-required must be red on it; a
 * success next to either deferral source means the deferral gate was bypassed — the census went
 * unmeasured while the Required context said green.
 *
 * BOTH deferral sources are graded, because since 2026-11-03 there are two: a DRAFT PR is the L1
 * tier, and `ci-defer-full` is the label lever for a ready PR. A checker that only knew the label
 * would pass exactly the case the tier model creates most often.
 *
 * Guarded: it only grades when the inputs are readable (env EB3_PR_LABELS_JSON = JSON array of
 * label names, EB3_PR_DRAFT = "true"/"false", EB3_CI_REQUIRED_CONCLUSION = the ci-required
 * check-run conclusion on the same head). Absent inputs are a no-op (checked:false).
 */
export function checkDeferralConflict({ labels, requiredConclusion, draft, label = 'ci-defer-full' } = {}) {
  if (!Array.isArray(labels) || typeof requiredConclusion !== 'string') return { findings: [], checked: false }
  if (requiredConclusion !== 'success') return { findings: [], checked: true }
  if (labels.includes(label)) {
    return { checked: true, findings: [{ code: 'CI_DEFERRAL_CONFLICT', detail: `the PR carries ${label} AND ci-required is success on the same head — a deferred run must not satisfy branch protection` }] }
  }
  if (draft === true) {
    return { checked: true, findings: [{ code: 'CI_DEFERRAL_CONFLICT', detail: 'the PR is a DRAFT AND ci-required is success on the same head — a draft run skips ci-census and must not satisfy branch protection' }] }
  }
  return { findings: [], checked: true }
}

export const REQUIRED_JOBS = (() => {
  const m = loadManifest()
  return [...m.layers, { ...m.aggregate, id: 'aggregate' }]
})()

/** `.github/workflows/*.yml` of a root as a path→text map. */
export function workflowFiles(root = ROOT) {
  const dir = join(root, '.github/workflows')
  const map = new Map()
  for (const f of readdirSync(dir).sort()) {
    if (!/\.ya?ml$/.test(f)) continue
    map.set(`.github/workflows/${f}`, readFileSync(join(dir, f), 'utf8'))
  }
  return map
}

const invokedDirectly = process.argv[1] !== undefined && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))
if (invokedDirectly) {
  const json = process.argv.includes('--json')
  let out
  try {
    const files = workflowFiles(ROOT)
    const wf = checkRequiredJobs({ files })
    const sl = checkSuiteLists({ root: ROOT })
    const hg = checkHostRefusalGuard({ root: ROOT })
    const rawLabels = process.env['EB3_PR_LABELS_JSON']
    const conclusion = process.env['EB3_CI_REQUIRED_CONCLUSION']
    const rawDraft = process.env['EB3_PR_DRAFT']
    let dc = { findings: [] }
    if (rawLabels !== undefined && conclusion !== undefined) {
      try {
        dc = checkDeferralConflict({ labels: JSON.parse(rawLabels), requiredConclusion: conclusion, draft: rawDraft === undefined ? undefined : rawDraft === 'true' })
      } catch (e) {
        dc = { findings: [{ code: 'CI_DEFERRAL_CONFLICT_UNREADABLE', detail: `EB3_PR_LABELS_JSON is set but unreadable: ${String(e?.message ?? e).slice(0, 80)}` }] }
      }
    }
    out = { files: files.size, findings: [...wf.findings, ...sl.findings, ...hg.findings, ...dc.findings] }
  } catch (e) {
    console.error(`EB3-CI-REQUIRED refused could-not-grade: ${String(e?.message ?? e)}`)
    process.exit(2)
  }
  if (json) console.log(JSON.stringify(out, null, 2))
  else {
    for (const f of out.findings) console.log(`  ${f.code} ${f.detail}`)
    console.log(`EB3-CI-REQUIRED ${out.findings.length === 0 ? 'pass' : 'fail'} workflows=${String(out.files)} findings=${String(out.findings.length)}`)
  }
  process.exit(out.findings.length === 0 ? 0 : 1)
}
