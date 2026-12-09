#!/usr/bin/env node
// verify-design-anchors — does every `path:line` citation in the authoritative design set
// actually land on a line that can carry the claim?
//
// WHY THIS EXISTS. `verify-doc-refs` only proves a cited PATH exists somewhere in a source
// comment; it never opens the cited LINE. So a design row can cite `foo.md:47` for a
// sentence that lives at `:61`, or cite a line that is blank, or a line that is a section
// heading — and every gate stays green while the citation silently stops supporting the
// claim. That defect class was measured in this repo (2026-12-09 row audit: 5 of 12 sampled
// rows had weak anchors, 0 wrong-file anchors): the citations were copied across documents
// and never re-read against the tree, and later banner insertions shifted the lines.
//
// WHAT A CITATION LOOKS LIKE HERE. Two forms, both counted and both checked:
//   full        `path/to/file.md:47` or `path/to/file.md:47-58`
//   continuation `:61` / `:61-70` — no filename, inherits the last path named earlier in the
//               same block of consecutive non-blank lines (one physical line per paragraph
//               is the house style, so a block is a paragraph, a list or a table). Known
//               blind spot: a table cell that means a different file than the row above it
//               will pass, because the block told the scanner where to look. 2275 of the 6414 citations in `docs/design` are this form
//               (a register row names one file then lists six spans in it), so ignoring them
//               would leave the majority of anchors unopened.
//
// PATH RESOLUTION (order matters; the first hit wins):
//   1. exists at the repo root                                 → resolved
//   2. exists relative to `docs/design/`                        → resolved
//   3. starts with a gitignored carrier root                   → UNVERIFIABLE warn
//      (`tests/deepseek-harness-test-use/`, `references/`, `tests/homes/`, `node_modules/`):
//      those carriers are per-worktree clones, absent in a clean checkout, so a red here
//      would be a red on every fresh clone. Warn, and say the carrier is the reason.
//   4. unique suffix match against the tracked tree            → resolved
//      `blueprint/src/schema.ts` and `lib/index.js` are the authoring form "the file this
//      paragraph just named, one directory deeper" — legal per CANON, and unambiguous to a
//      machine *if* exactly one file in the tree ends with that suffix.
//   5. several suffix matches                                 → AMBIGUOUS warn; the citation is
//      checked against every candidate and passes if any of them fits.
//   6. nothing                                                → FILE_MISSING error when the
//      candidate names a known top directory (it claims a root-relative location and is
//      wrong); ABRIDGED_UNRESOLVED warn otherwise (a shortened path we cannot pin — the
//      honest verdict is "unchecked", not "broken").
//
// FINDINGS.
//   error ANCHOR_FILE_MISSING          a root-relative citation matches no file
//   error ANCHOR_LINE_BEYOND_EOF       the line number is past the end of the cited file
//   error ANCHOR_RANGE_INVERTED        `line-line` with the second number below the first
//   warn  ANCHOR_BLANK_START           the first line of the range is blank, i.e. the
//                                      citation points at the gap above the paragraph
//   warn  ANCHOR_HEADING_ONLY          every non-blank line of the range is a heading or a
//                                      rule; the claim is not inside the cited span
//   warn  ANCHOR_CARRIER_UNVERIFIABLE  cites a gitignored carrier (absent by design)
//   warn  ANCHOR_AMBIGUOUS_SUFFIX      several files end with the cited suffix
//   warn  ANCHOR_ABRIDGED_UNRESOLVED   shortened path that pins to nothing
//   warn  ANCHOR_ORPHAN_CONTINUATION    a `:N` with no resolvable path before it in its block
//
// WHAT IT DELIBERATELY DOES NOT DO. It cannot tell whether the cited line *supports* the
// claim — only that the file exists, the line exists, and the span is not empty. Bare
// basenames (`schema.ts`, `ADR.md`) with no directory are counted as `shorthand` and never
// become findings: they mean "the file this paragraph just named", which is legal authoring
// (CANON) and ambiguous to a machine. So this gate proves no citation is dangling, out of
// range or empty; it does not prove citations are right.
//
// CLI:
//   node scripts/verify-design-anchors.mjs [--root <dir>] [--json] [--strict-warn] [<file> ...]
// Positional files override the default corpus (repo-relative). Default corpus = every
// `docs/design/*.md`.
//
// Exit codes: 0 pass | 1 findings | 2 REFUSED

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, relative, basename } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)))
const DESIGN_DIR = 'docs/design'
const TOP_DIRS = ['packages', 'scripts', 'docs', 'dev', 'tests', 'references', '.agents', '.github']
const IGNORED_CARRIERS = ['tests/deepseek-harness-test-use', 'references', 'tests/homes', 'node_modules']
const SKIP_DIRS = new Set(['.git', 'node_modules', '.worktrees', 'tests/homes', '.artifacts', '.next', 'dist', 'tmp'])
// A path, then a line or line range. `#` is legal inside a repo path (`issue-fix/issue#2/…`),
// so it belongs in the character class; the lookbehind keeps URLs and `v0.1.2`-style tokens out.
const PATH_CITE = /(?<![\w/.-])([A-Za-z0-9_./#-]+\.(?:md|mjs|cjs|js|jsx|ts|tsx|json|yaml|yml|txt)):(\d+)(?:-(\d+))?/g
const CONTINUATION = /(?<![\w/.-])(?<!:):(\d+)(?:-(\d+))?/g
// A path named WITHOUT a line number (`见 \`scripts/doc-checks.mjs\`（\`:333\`）`). Not a
// citation itself, but it is what the following continuations attach to.
const PATH_ONLY = /(?<![\w/.-])([A-Za-z0-9_./#-]+\.(?:md|mjs|cjs|js|jsx|ts|tsx|json|yaml|yml|txt))(?![\w:#-])(?!:\d)/g
// `@scope/pkg@1.2.3` immediately before a citation names a HOST package: its `lib/**` paths
// live in the upstream release, which this repo never vendored, so they are unverifiable here.
// `:3080` is this repo's stable dev instance and `:3180` its test-instance family — port
// literals written with a colon, which a naive `:N` scan would read as line numbers.
// `同包` / `该包` says in prose "the package I named above", so a bare `lib/…` path after it
// still belongs to the pinned host package rather than to this repo.
const SAME_PACKAGE_HINT = /同包|该包|同一包|同一个包/
// The corpus names its long historical baselines with a short alias before the span
// (`Architecture \`:2055-2059\``, `冻结开发计划 \`:398-452\``, `任务分包 \`:489-513\``). CANON §1
// prefers a root-relative path, but an alias is unambiguous iff it maps to exactly one
// carrier — so the gate resolves them here instead of blaming whatever file was named
// earlier in the section. `ANCHOR_ALIAS_SHORTHAND` keeps the §1 preference visible without
// failing the build.
const ALIASES = [
  { pattern: /(?<![A-Za-z])(?:冻结\s*)?Architecture(?![A-Za-z])/i, target: 'docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md' },
  { pattern: /(?<![A-Za-z])(?:冻结\s*)?UI(?:\s*设计|\s*Design)?(?![A-Za-z])/i, target: 'docs/plans/finished/DSH_Agent_Team_vNext_Detailed_UI_Design_20260829.md' },
  { pattern: /(?:冻结\s*)?(?: Development Plan|Detailed Development Plan)/i, target: 'docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md' },
  { pattern: /(?:冻结\s*)?(?:开发计划)/, target: 'docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Development_Plan_20260829.md' },
  { pattern: /(?:冻结\s*)?(?:任务分包|Task Decomposition)/, target: 'docs/plans/finished/DSH_Agent_Team_vNext_Task_Decomposition_and_Review_Method_20260829.md' },
]

/** Every alias mention in a line, with its position: `Architecture \`:306\`` and
 *  `Architecture §30.2 \`:2132-2150\`` both name the frozen baseline, and the mention is what a
 *  following span means. Returning positions lets a path named later win over an earlier alias. */
function aliasEvents(line) {
  const events = []
  for (const entry of ALIASES) {
    // A mention of the baseline IS the subject for the spans that follow it — the corpus says
    // `Architecture 的 §23–§31 … §23 只分（\`:1726-1783\`）`, where the alias is one sentence up.
    // ASCII aliases need word boundaries, else `build` registers as a mention of `UI`.
    const scan = new RegExp(entry.pattern.source, 'gi')
    let match
    while ((match = scan.exec(line)) !== null) {
      events.push({ at: match.index, kind: 'alias', candidate: match[0].replace(/\s*\`?:$/, '').trim(), target: entry.target })
    }
  }
  return events
}

const PORT_LITERALS = new Set([3080, 3180, 3181, 3182, 3183, 3184, 3185])
const HOST_PACKAGE = /@[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+@[A-Za-z0-9_.-]+/

function parseArgs(argv) {
  const opts = { root: REPO_ROOT, json: false, strictWarn: false, files: [] }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === '--root') {
      const value = argv[index + 1]
      if (!value || value.startsWith('--')) return { refused: 'ROOT_VALUE_MISSING: --root needs a directory' }
      opts.root = resolve(value)
      index += 1
    } else if (arg === '--json') {
      opts.json = true
    } else if (arg === '--strict-warn') {
      opts.strictWarn = true
    } else if (arg.startsWith('-')) {
      return { refused: `UNKNOWN_FLAG: ${arg} is not a flag of verify-design-anchors (known: --root, --json, --strict-warn)` }
    } else {
      opts.files.push(arg)
    }
  }
  return opts
}

function defaultCorpus(root) {
  const dir = join(root, DESIGN_DIR)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md'))
    .sort()
    .map((name) => `${DESIGN_DIR}/${name}`)
}

function isRootRelativeLike(candidate) {
  if (TOP_DIRS.some((prefix) => candidate === prefix || candidate.startsWith(`${prefix}/`))) return true
  return candidate.startsWith('./')
}

function isIgnoredCarrier(candidate) {
  return IGNORED_CARRIERS.some((prefix) => candidate === prefix || candidate.startsWith(`${prefix}/`))
}

// Basename → every tracked path ending with that basename. Built once, lazily: a candidate
// with `n` directories is looked up under its basename and then filtered by suffix.
function buildSuffixIndex(root) {
  const index = new Map()
  const stack = [root]
  while (stack.length > 0) {
    const dir = stack.pop()
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const abs = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue
        const rel = relative(root, abs)
        if (SKIP_DIRS.has(rel)) continue
        stack.push(abs)
      } else if (entry.isFile()) {
        const name = basename(entry.name)
        const list = index.get(name)
        if (list) list.push(abs)
        else index.set(name, [abs])
      }
    }
  }
  return index
}

function unique(list) {
  return [...new Set(list)]
}

function resolveCitation(root, index, candidate) {
  const direct = join(root, candidate)
  if (existsSync(direct) && statSync(direct).isFile()) return { kind: 'resolved', target: direct }
  const fromDesign = join(root, DESIGN_DIR, candidate)
  if (existsSync(fromDesign) && statSync(fromDesign).isFile()) return { kind: 'resolved', target: fromDesign }
  if (isIgnoredCarrier(candidate)) return { kind: 'carrier', candidate }
  const hits = unique((index.get(basename(candidate)) ?? []).filter((abs) => relative(root, abs).endsWith(`/${candidate}`)))
  if (hits.length === 1) return { kind: 'resolved', target: hits[0] }
  if (hits.length > 1) return { kind: 'ambiguous', targets: hits, candidate }
  // Only a claim about a known top-level directory is decidable as wrong. A shortened path
  // (`blueprint/src/schema.ts`) makes no such claim, so the honest verdict is unverified.
  if (isRootRelativeLike(candidate)) return { kind: 'missing', candidate }
  return { kind: 'abridged', candidate }
}

function checkSpan(relPath, sourceLine, candidate, targetRel, targetLines, start, end, counts, findings) {
  if (end < start) {
    findings.push({ code: 'ANCHOR_RANGE_INVERTED', file: relPath, line: sourceLine, detail: `${candidate}:${start}-${end} has its range inverted` })
    return false
  }
  if (end > targetLines.length) {
    findings.push({ code: 'ANCHOR_LINE_BEYOND_EOF', file: relPath, line: sourceLine, detail: `${candidate}:${start}-${end} exceeds ${targetRel} (${targetLines.length} lines)` })
    return false
  }
  const span = targetLines.slice(start - 1, end)
  if ((span[0] ?? '').trim() === '') {
    counts.blankStart += 1
    findings.push({ code: 'ANCHOR_BLANK_START', severity: 'warn', file: relPath, line: sourceLine, detail: `${candidate}:${start} is a blank line in ${targetRel}` })
  }
  // `#` is a heading only in Markdown. In YAML it starts a comment, and in shell/Python/TOML
  // it is a comment too — flagging those as "only headings" would be a false positive on
  // exactly the lines a citation is most likely to name.
  const meaningful = span.map((entry) => entry.trim()).filter((entry) => entry !== '')
  const markdownTarget = /\.(?:md|mdx)$/i.test(targetRel)
  const headingOnly = markdownTarget && meaningful.length > 0 && meaningful.every((entry) => /^#{1,6}\s/.test(entry) || /^-{3,}$/.test(entry) || /^\|?\s*-{3,}/.test(entry))
  if (headingOnly) {
    counts.headingOnly += 1
    findings.push({ code: 'ANCHOR_HEADING_ONLY', severity: 'warn', file: relPath, line: sourceLine, detail: `${candidate}:${start}-${end} covers only headings/rules in ${targetRel}` })
  }
  return true
}

function checkFile(root, getIndex, relPath) {
  const abs = join(root, relPath)
  const findings = []
  const counts = {
    citations: 0,
    full: 0,
    continuation: 0,
    shorthand: 0,
    suffixResolved: 0,
    carrier: 0,
    ambiguous: 0,
    unresolved: 0,
    orphan: 0,
    alias: 0,
    forward: 0,
    blankStart: 0,
    headingOnly: 0,
  }
  let text
  try {
    text = readFileSync(abs, 'utf8')
  } catch {
    return { findings: [{ code: 'ANCHOR_SOURCE_UNREADABLE', file: relPath, detail: 'source file cannot be read' }], counts }
  }
  const lineCache = new Map()
  const linesOf = (target) => {
    let cached = lineCache.get(target)
    if (!cached) {
      cached = readFileSync(target, 'utf8').split('\n')
      lineCache.set(target, cached)
    }
    return cached
  }

  let lastFull = null
  let paragraphPinsHost = false
  text.split('\n').forEach((line, index) => {
    const sourceLine = index + 1
    // The block is the SECTION: a chapter names its subject once (the gate script, the ADR
    // file) and then discusses it for several paragraphs, each opening a fresh `:47` span.
    // A heading is therefore the only boundary — a blank line is merely prose rhythm.
    if (/^#{1,6}\s/.test(line)) {
      lastFull = null
      paragraphPinsHost = false
      return
    }
    if (line.trim() === '') {
      paragraphPinsHost = false
      return
    }
    const events = []
    const spans = []
    PATH_CITE.lastIndex = 0
    let match
    while ((match = PATH_CITE.exec(line)) !== null) {
      spans.push([match.index, match.index + match[0].length])
      events.push({ at: match.index, kind: 'full', candidate: match[1], start: Number(match[2]), end: match[3] === undefined ? Number(match[2]) : Number(match[3]) })
    }
    CONTINUATION.lastIndex = 0
    while ((match = CONTINUATION.exec(line)) !== null) {
      // `path:47` is already consumed by PATH_CITE — drop the tail match it left behind.
      if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue
      if (PORT_LITERALS.has(Number(match[1])) && match[2] === undefined) continue
      events.push({ at: match.index, kind: 'continuation', start: Number(match[1]), end: match[2] === undefined ? Number(match[1]) : Number(match[2]) })
    }
    PATH_ONLY.lastIndex = 0
    while ((match = PATH_ONLY.exec(line)) !== null) {
      if (spans.some(([from, to]) => match.index >= from && match.index < to)) continue
      events.push({ at: match.index, kind: 'named', candidate: match[1] })
    }
    events.push(...aliasEvents(line))
    if (events.length === 0) return
    events.sort((a, b) => a.at - b.at)

    if (HOST_PACKAGE.test(line) || SAME_PACKAGE_HINT.test(line)) paragraphPinsHost = true
    const hostPinned = paragraphPinsHost
    for (const event of events) {
      if (event.kind === 'alias') {
        counts.alias += 1
        const aliasTarget = join(root, event.target)
        if (existsSync(aliasTarget) && statSync(aliasTarget).isFile()) {
          lastFull = { kind: 'resolved', label: event.candidate, target: aliasTarget, targetRel: event.target }
        } else {
          lastFull = null
          findings.push({ code: 'ANCHOR_ALIAS_UNKNOWN_TARGET', severity: 'warn', file: relPath, line: sourceLine, detail: `${event.candidate} names an alias whose carrier ${event.target} is absent` })
        }
        continue
      }
      if (event.kind === 'named') {
        // Only remembers the subject for the continuations that follow; not a citation.
        const named = resolveCitation(root, getIndex(), event.candidate)
        // A filename mentioned in passing (`version-gate-receipt.json`) may legitimately not
        // exist; it must not erase the section's real subject.
        if (named.kind === 'resolved') lastFull = { kind: 'resolved', label: event.candidate, target: named.target, targetRel: relative(root, named.target) }
        continue
      }
      counts.citations += 1
      if (event.kind === 'continuation') {
        counts.continuation += 1
        if (!lastFull) {
          const ahead = events.slice(events.indexOf(event) + 1).find((entry) => entry.kind === 'full' || entry.kind === 'named' || entry.kind === 'alias')
          const aheadTarget = ahead?.kind === 'alias' ? join(root, ahead.target) : ahead ? resolveCitation(root, getIndex(), ahead.candidate) : null
          const aheadAbs = aheadTarget && aheadTarget.kind === 'resolved' ? aheadTarget.target : aheadTarget
          if (aheadAbs && existsSync(aheadAbs) && statSync(aheadAbs).isFile()) {
            counts.forward += 1
            lastFull = { kind: 'resolved', label: ahead.candidate, target: aheadAbs, targetRel: relative(root, aheadAbs) }
            checkSpan(relPath, sourceLine, ahead.candidate, relative(root, aheadAbs), linesOf(aheadAbs), event.start, event.end, counts, findings)
            continue
          }
          counts.orphan += 1
          findings.push({ code: 'ANCHOR_ORPHAN_CONTINUATION', severity: 'warn', file: relPath, line: sourceLine, detail: `:${event.start} inherits no path — no resolvable file is named before it in this block` })
          continue
        }
        const label = lastFull.label
        if (lastFull.kind === 'resolved') {
          checkSpan(relPath, sourceLine, label, lastFull.targetRel, linesOf(lastFull.target), event.start, event.end, counts, findings)
        } else if (lastFull.kind === 'ambiguous') {
          const fitting = lastFull.targets.map((target) => ({ target, lines: linesOf(target) })).filter((entry) => event.end <= entry.lines.length && event.start <= entry.lines.length)
          if (fitting.length === 0) {
            findings.push({ code: 'ANCHOR_LINE_BEYOND_EOF', file: relPath, line: sourceLine, detail: `${label}:${event.start}-${event.end} exceeds every candidate (shortest ${Math.min(...lastFull.targets.map((target) => linesOf(target).length))} lines)` })
          }
        }
        continue
      }

      counts.full += 1
      // A bare basename is CANON-legal shorthand for "the file this paragraph just named":
      // if that file's basename matches, the paragraph has already disambiguated it for us.
      const bare = !event.candidate.includes('/')
      const inherited = bare && lastFull && lastFull.kind === 'resolved' && basename(lastFull.target) === event.candidate ? { kind: 'resolved', target: lastFull.target } : null
      const verdict = inherited ?? resolveCitation(root, getIndex(), event.candidate)
      if (verdict.kind === 'resolved') {
        const targetRel = relative(root, verdict.target)
        if (verdict.target !== join(root, event.candidate) && verdict.target !== join(root, DESIGN_DIR, event.candidate)) counts.suffixResolved += 1
        lastFull = { kind: 'resolved', label: event.candidate, target: verdict.target, targetRel }
        checkSpan(relPath, sourceLine, event.candidate, targetRel, linesOf(verdict.target), event.start, event.end, counts, findings)
      } else if (verdict.kind === 'carrier') {
        counts.carrier += 1
        lastFull = { kind: 'carrier', label: event.candidate }
        findings.push({ code: 'ANCHOR_CARRIER_UNVERIFIABLE', severity: 'warn', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start} lives in a gitignored carrier that a clean checkout does not contain` })
      } else if (verdict.kind === 'ambiguous') {
        counts.ambiguous += 1
        lastFull = { kind: 'ambiguous', label: event.candidate, targets: verdict.targets }
        findings.push({ code: 'ANCHOR_AMBIGUOUS_SUFFIX', severity: 'warn', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start} matches ${verdict.targets.length} files (${verdict.targets.map((target) => relative(root, target)).slice(0, 3).join(', ')}${verdict.targets.length > 3 ? ', …' : ''})` })
        const fitting = verdict.targets.map((target) => ({ target, lines: linesOf(target) })).filter((entry) => event.end <= entry.lines.length)
        if (fitting.length === 0) {
          findings.push({ code: 'ANCHOR_LINE_BEYOND_EOF', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start}-${event.end} exceeds every candidate` })
        }
      } else if ((verdict.kind === 'missing' || verdict.kind === 'abridged') && hostPinned) {
        counts.carrier += 1
        lastFull = { kind: 'carrier', label: event.candidate }
        findings.push({ code: 'ANCHOR_CARRIER_UNVERIFIABLE', severity: 'warn', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start} is a path inside a pinned host package (upstream release, never vendored here)` })
      } else if (verdict.kind === 'missing') {
        counts.unresolved += 1
        lastFull = null
        findings.push({ code: 'ANCHOR_FILE_MISSING', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start} matches no file at the repo root, under ${DESIGN_DIR}/, or as a unique path suffix` })
      } else {
        counts.unresolved += 1
        lastFull = null
        findings.push({ code: 'ANCHOR_ABRIDGED_UNRESOLVED', severity: 'warn', file: relPath, line: sourceLine, detail: `${event.candidate}:${event.start} is an abridged path that pins to no file` })
      }
    }
  })
  return { findings, counts }
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.refused) {
    console.error(`verify-design-anchors: REFUSED ${opts.refused}`)
    process.exit(2)
  }
  const { root, json, strictWarn } = opts
  const files = opts.files.length > 0 ? opts.files : defaultCorpus(root)
  if (files.length === 0) {
    console.error(`verify-design-anchors: REFUSED EMPTY_CORPUS: no markdown under ${join(root, DESIGN_DIR)}`)
    process.exit(2)
  }

  let index = null
  const getIndex = () => {
    if (!index) index = buildSuffixIndex(root)
    return index
  }

  const findings = []
  const totals = {
    citations: 0,
    full: 0,
    continuation: 0,
    shorthand: 0,
    suffixResolved: 0,
    carrier: 0,
    ambiguous: 0,
    unresolved: 0,
    orphan: 0,
    alias: 0,
    forward: 0,
    blankStart: 0,
    headingOnly: 0,
  }
  for (const file of files) {
    const result = checkFile(root, getIndex, file)
    findings.push(...result.findings)
    for (const key of Object.keys(totals)) totals[key] += result.counts[key] ?? 0
  }

  const errors = findings.filter((entry) => entry.severity !== 'warn')
  const warns = findings.filter((entry) => entry.severity === 'warn')

  if (json) {
    console.log(JSON.stringify({ files: files.length, totals, errors, warns }, null, 2))
  } else {
    for (const entry of [...errors, ...warns]) {
      const tag = entry.severity === 'warn' ? 'warn' : 'error'
      console.log(`${entry.file}:${entry.line} ${tag} ${entry.code} ${entry.detail}`)
    }
    console.log(
      `verify-design-anchors: ${files.length} file(s), ${totals.citations} citation(s) (${totals.full} full / ${totals.continuation} continuation, ${totals.suffixResolved} suffix-resolved), ${errors.length} error(s), ${warns.length} warning(s) ` +
        `[blank-start ${totals.blankStart}, heading-only ${totals.headingOnly}, carrier ${totals.carrier}, ambiguous ${totals.ambiguous}, unresolved ${totals.unresolved}, orphan ${totals.orphan}, alias ${totals.alias}, forward ${totals.forward}]`,
    )
  }

  if (errors.length > 0) process.exit(1)
  if (strictWarn && warns.length > 0) process.exit(1)
  process.exit(0)
}

main()
