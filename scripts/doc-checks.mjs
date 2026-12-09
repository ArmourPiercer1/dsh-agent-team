#!/usr/bin/env node
// Shared document-consistency checks (Engineering Baseline EB1-E / EB1-F, v0).
//
// Library only: importing this module has no side effects, and every function
// takes an explicit root so a negative-control scenario can point it at a
// scratch fixture. Used by scripts/docs-probe.mjs, scripts/docs-sync.mjs and
// scripts/doc-consistency-controls.mjs.
//
// Design commitments that the controls prove:
//   * a rule that cannot fail is not delivered — see the scenario table in
//     scripts/doc-consistency-controls.mjs;
//   * Ideas and Proposals never require runtime evidence (no false red);
//   * a claim about current behaviour requires an artifact that exists;
//   * an unresolvable base is REFUSED, never treated as "nothing to check".

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, relative, dirname, resolve, sep } from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkContractsFieldAgreement } from './contracts-field-agreement.mjs';

/** Memoized "is this a real commit here" probe, so a doc full of SHAs costs one
 *  git call per distinct object. Unknown/absent objects return false. */
export function makeCommitExists(root) {
  const memo = new Map();
  return (sha) => {
    if (!memo.has(sha)) {
      let ok = false;
      try {
        ok = execFileSync('git', ['-C', root, 'cat-file', '-t', sha], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() === 'commit';
      } catch {
        ok = false;
      }
      memo.set(sha, ok);
    }
    return memo.get(sha);
  };
}

/** Documents whose statements describe current behaviour. Historical logs and
 *  finished plans are deliberately excluded: they are preserved text. */
export const CURRENT_STATE_DIRS = ['docs/contracts', '.agents/notes', 'dev/engineering'];
export const CURRENT_STATE_FILES = [
  'AGENTS.md',
  'README.md',
  'docs/STATUS.md',
  'docs/glossary.md',
  'docs/terminology.md',
  'docs/BRANCHING.md',
];
/** Exempt from evidence requirements: they may describe the future by design. */
export const PROPOSAL_PREFIXES = ['docs/ideas/', '.agents/notes/proposed/'];

/** Append-only logs, archived plans and captured evidence are PRESERVED TEXT.
 *  Rewriting or retro-flagging them is not a document check's job; the plan is
 *  explicit that historical records stay as written. */
export const HISTORICAL_PREFIXES = [
  'dev/agent-workflow/SESSION_ROUTER_LOG.md',
  'dev/agent-workflow/evidence/',
  'docs/plans/finished/',
  'docs/plans/paused/',
  'docs/plans/issue-fix/',
  'docs/plans/third-party/',
  'docs/repairs/',
  'docs/issues/',
  'references/',
  // Frozen decision records: they name rejected legacy vocabulary on purpose
  // ("any DTO carrying `memberId` fails with LEGACY_MEMBER_ID_REJECTED"). Scanning
  // them for the very terms they quarantine is a false positive by construction.
  'docs/contracts/freeze-confirmation.md',
  'docs/contracts/g3-report.md',
];

export function isHistorical(rel) {
  return HISTORICAL_PREFIXES.some((p) => rel === p || rel.startsWith(p));
}

export function isCurrentStateDoc(rel) {
  if (isHistorical(rel)) return false;
  if (PROPOSAL_PREFIXES.some((p) => rel.startsWith(p))) return false;
  if (CURRENT_STATE_FILES.includes(rel)) return true;
  return CURRENT_STATE_DIRS.some((d) => rel.startsWith(`${d}/`));
}

export function isProposalDoc(rel) {
  return PROPOSAL_PREFIXES.some((p) => rel.startsWith(p));
}

function listMarkdown(root, dirs, files = []) {
  for (const relDir of dirs) {
    const abs = join(root, relDir);
    if (!existsSync(abs)) continue;
    const st = statSync(abs);
    if (st.isFile()) {
      if (relDir.endsWith('.md')) files.push(relDir);
      continue;
    }
    for (const name of readdirSync(abs)) {
      const child = join(abs, name);
      const rel = relative(root, child).split(sep).join('/');
      if (statSync(child).isDirectory()) listMarkdown(root, [rel], files);
      else if (name.endsWith('.md')) files.push(rel);
    }
  }
  return [...new Set(files)].sort();
}

/** Markdown relative link targets that do not resolve. Code fences and inline
 *  code spans are removed first: a `foo(bar)` inside code is not a link, and
 *  matching there produced nonsense findings on the first run of this tool.
 *  Historical documents are skipped (preserved text). Anchors are ignored. */
export function checkLinks(root, relFiles) {
  const findings = [];
  for (const rel of relFiles) {
    if (isHistorical(rel)) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const stripped = readFileSync(abs, 'utf8')
      .replace(/^```[\s\S]*?^```/gm, '')
      .replace(/`[^`\n]*`/g, '');
    const re = /\[([^\]\n]{0,120})\]\((?!https?:\/\/|mailto:)([^)\s]{1,300})(?:\s+"[^"]*")?\)/g;
    let m;
    while ((m = re.exec(stripped))) {
      const target = m[2].split('#')[0].trim();
      if (!target || /\s/.test(target)) continue;
      if (!existsSync(resolve(dirname(abs), target))) {
        findings.push({ code: 'LINK_DANGLING', detail: `${rel}: [${m[1]}](${m[2]})` });
      }
    }
  }
  return findings;
}

// ─────────────────────────────────────────────────────────────────────────────────
// FIX-D (external-audit D4): cited design/evidence paths inside SOURCE code and
// READMEs must resolve. The link checker above scans documents; the U6 governance
// lane regressed exactly where documents are cited from CODE comments — a barrel
// header can cite a design document that exists only on an unmerged branch, and
// every docs gate stayed green while the citation pointed nowhere (a cold clone
// cannot open it). This check closes that gap where it actually bit, bounded:
//   scope   : files under CITED_PATH_ROOTS only (.ts/.tsx/.mts/.cts/.js/.mjs/.cjs/.json/.md)
//   tokens  : repo-relative `docs/**/*.md` and `dev/agent-workflow/evidence/**`
//             path-like citations, word-boundary anchored (no match mid-path or in URLs)
//   resolve : the path exists in the tree, OR is listed in RELOCATED-MANIFEST.tsv
//             (exact path, or the citation is a directory prefix of listed entries)
//   cost    : a few dozen small files; no git, no network — safe to run on every
//             docs:sync --check and every docs:probe.
// A finding is blocking (code prefix CITED_PATH_ in the shared list): a source
// comment that cites nothing is the same defect class as a claim that cites nothing.
// ─────────────────────────────────────────────────────────────────────────────────
export const CITED_PATH_ROOTS = ['packages/runtime/governance-center', 'tests/world-factory'];
const CITED_PATH_EXT = /\.(?:ts|tsx|mts|cts|js|mjs|cjs|json|md)$/;
const CITED_PATH_SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);
const RELOCATED_MANIFEST_REL = 'dev/agent-workflow/evidence/RELOCATED-MANIFEST.tsv';
// `docs/…md` or `dev/agent-workflow/evidence/…`; NOT preceded by a char that would
// make the match part of a longer path or URL (scheme, ../, another segment).
const CITED_TOKEN_RE = /(^|[^A-Za-z0-9_./@-])((?:docs|dev\/agent-workflow\/evidence)\/[A-Za-z0-9_@./-]+)/g;

function listCitationFiles(root, relDir, out) {
  const abs = join(root, relDir);
  let entries;
  try { entries = readdirSync(abs); } catch { return out; }
  for (const name of entries) {
    const child = join(relDir, name);
    if (CITED_PATH_SKIP_DIRS.has(name)) continue;
    const st = statSync(join(root, child), { throwIfNoEntry: false });
    if (!st) continue;
    if (st.isDirectory()) listCitationFiles(root, child, out);
    else if (st.isFile() && CITED_PATH_EXT.test(name)) out.push(child);
  }
  return out;
}

let relocatedCache = null; // { root, paths:Set<string> } — one read per process
function relocatedManifestPaths(root) {
  if (relocatedCache && relocatedCache.root === root) return relocatedCache.paths;
  const paths = new Set();
  try {
    for (const line of readFileSync(join(root, RELOCATED_MANIFEST_REL), 'utf8').split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const col = line.split('\t')[0];
      if (col) paths.add(col.trim());
    }
  } catch { /* absent manifest = empty list; the rule never reads it as "skip" */ }
  relocatedCache = { root, paths };
  return paths;
}

/** One finding per (file, token) that fails to resolve; first citing line is named. */
export function checkCitedPaths(root, relRoots = CITED_PATH_ROOTS) {
  const findings = [];
  const manifest = relocatedManifestPaths(root);
  for (const relRoot of relRoots) {
    for (const rel of listCitationFiles(root, relRoot, [])) {
      let text;
      try { text = readFileSync(join(root, rel), 'utf8'); } catch { continue; }
      const seen = new Set();
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        CITED_TOKEN_RE.lastIndex = 0;
        let m;
        while ((m = CITED_TOKEN_RE.exec(lines[i]))) {
          let tok = m[2].replace(/[.,;:)"'`\]]+$/, '');
          const dirCite = tok.endsWith('/');
          tok = tok.replace(/\/+$/, '');
          if (!tok || seen.has(tok)) continue;
          seen.add(tok);
          if (tok.startsWith('docs/') && !tok.endsWith('.md')) continue; // rule scope: docs/**/*.md
          const relNorm = tok.split(sep).join('/');
          if (existsSync(join(root, relNorm))) continue;
          const prefix = relNorm + '/';
          let inManifest = manifest.has(relNorm);
          if (!inManifest && (dirCite || !relNorm.includes('.'))) {
            for (const p of manifest) if (p.startsWith(prefix)) { inManifest = true; break; }
          }
          if (inManifest) continue;
          findings.push({
            code: 'CITED_PATH_MISSING',
            detail: `${rel}:${i + 1}: cites repo-relative path "${tok}" that exists neither in the tree nor in ${RELOCATED_MANIFEST_REL} — a design/evidence citation a cold clone cannot open`,
          });
        }
      }
    }
  }
  return findings;
}

/** Read the "do not write" column of docs/terminology.md as a derived rule set.
 *  The column is bare comma-separated tokens by contract (see that file); a cell
 *  containing a parenthesis is a data error and is reported, not guessed at. */
export function loadDeprecatedTerms(root) {
  const file = join(root, 'docs/terminology.md');
  if (!existsSync(file)) return [];
  const terms = [];
  const rows = readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => l.startsWith('|'));
  for (const row of rows.slice(2)) {
    const cells = row.split('|').map((c) => c.trim());
    const bad = cells[4];
    if (!bad || bad === 'do not write' || /^-+$/.test(bad)) continue;
    for (const piece of bad.split(',')) {
      const token = piece.replace(/`/g, '').trim();
      if (!token) continue;
      if (/[（()）]/.test(token)) continue; // qualifier in a prohibition cell: data error, ignore rather than guess
      if (token.length > 1) terms.push(token);
    }
  }
  return [...new Set(terms)];
}

/** Deprecated synonym used in a current-state document. Historical text and the
 *  rule-source file itself are skipped — a document that enumerates prohibited
 *  strings must not be flagged by its own list. */
export function checkDeprecatedTerms(root, relFiles) {
  const terms = loadDeprecatedTerms(root);
  const findings = [];
  for (const rel of relFiles) {
    if (!isCurrentStateDoc(rel)) continue;
    if (rel === 'docs/terminology.md') continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (line.trimStart().startsWith('>')) return;
      for (const term of terms) {
        if (line.includes(term)) {
          findings.push({ code: 'TERMINOLOGY_DEPRECATED', detail: `${rel}:${idx + 1}: "${term}" — see docs/terminology.md` });
        }
      }
    });
  }
  return findings;
}

/** A delivery or integrity claim that cites nothing is a refusal everywhere.
 *  docs:probe and the docs:sync --write gate import this list so the three entry
 *  points cannot disagree about what a refusal is: the earlier split let a claim be
 *  written by one tool and only warned about by another. */
export const BLOCKING_PREFIXES = [
  'NOTE', 'ID_', 'PLAN_CITATION', 'DOC_OWNER', 'LINK_DANGLING', 'TERMINOLOGY_DEPRECATED',
  'CLAIM_', 'CONTRACT_ANCHOR_MISSING', 'STALE_GENERATED_VIEW', 'STALE_GENERATED_CATALOG', 'STATE_BRIDGE', 'REGISTRY',
  'FAKE_VERIFICATION', 'ARTIFACT_', 'REF_', 'MERGED_CLAIM_', 'RELEASE_CLAIM_', 'SCHEMA_',
  'CONTRACT_FIELD_', 'CONTRACT_PAIR_', 'CONTRACT_V1_', 'CONTRACT_OPTIONAL_',
  // S2 candidate-mode codes classify in the ONE shared list (docs:probe's local
  // extension removed 2026-10-25 — no second classification exists now).
  // U2 (G2 switchover): POINTER_* names the live pointer's own refusals (invalid pointer,
  // pointer+graph two-current); TWO_CURRENT_* is the shared two-current guard name. Both
  // join this same list — no second classification exists here either.
  // FIX-D (D4): CITED_PATH_* names the cited-design/evidence-path resolution rule below.
  'CANDIDATE_', 'DUAL_READ_', 'POINTER_', 'TWO_CURRENT', 'CITED_PATH',
  // CANON §7 item 9: the design-set banners are graded against the register, not eyeballed.
  'BANNER_'];
/** Codes that name the *freshness of a derivative* rather than a defect in an input.
 *  Regenerating a derivative is precisely how these are repaired, so the write gates may
 *  act on them; every other blocking finding still refuses the write. The list is shared
 *  so that two write paths cannot disagree about what they are allowed to fix. */
/**
 * The contracts shape/field-set agreement, reachable from the gates rather than only from
 * its own CLI: a check nobody runs is a check that does not exist. When the product
 * package is not in this root at all -- a fixture, an exported subset -- the answer is
 * "not applicable", reported as such by the caller so a summary can never read like
 * coverage that did not happen.
 */
export function contractShapeFindings(root) {
  const res = checkContractsFieldAgreement(root);
  if (res.refused) return { findings: [], applicable: false, coverage: null };
  return { findings: res.findings, applicable: true, coverage: res.coverage };
}

export const SELF_UPDATE_CODES = ['STALE_GENERATED_VIEW', 'STALE_GENERATED_CATALOG'];

export function isBlockingFinding(f) {
  return BLOCKING_PREFIXES.some((p) => String(f.code).startsWith(p));
}

const CLAIM_RE = /(已实现|已交付|已支持|已验证|已测试|已发布|已通过|is delivered|is supported|has been implemented|is verified|is released|passes today|works today)/i;
// What counts as evidence for a current-behaviour claim, in descending strength:
// an evidence artifact, a runnable check, a source citation (existence checked;
// ".md" alone is NOT evidence — a doc citing a doc is the drift this rule exists
// to catch), or a commit that exists in this repository.
const CODE_RE = /((?:scripts|tests|packages|src)\/[\w./@-]+\.(?:mjs|ts|tsx|js|json|ya?ml))(?::\d+)?/g;
// Inside the controlled evidence directory a record is a record whatever its
// extension; a captured run log is the commonest one. Excluding .log/.txt/.md here
// made an honest sentence such as "see evidence/<x>/controls-run-1.log" read as an
// uncited claim. Outside that directory .md still does not count: a document
// citing another document is the drift this rule exists to catch.
const EVIDENCE_RE = /(dev\/agent-workflow\/evidence\/[\w./@-]+\.(?:log|txt|md|json|jsonl|csv|ya?ml|mjs|ts|tsx|js))(?::\d+)?/g;
const SHA_RE = /\b[0-9a-f]{7,40}\b/g;
const SUPPRESS_RE = /no-evidence-needed:/;

/**
 * A current-state document asserting present behaviour must cite something that
 * exists. Proposals and Ideas are exempt by construction (AC-EB-0001 positive
 * case). This is a review trigger over prose, not a proof: the marker
 * `no-evidence-needed: <reason>` suppresses it and is itself greppable.
 */
export function checkClaimsHaveEvidence(root, relFiles, { commitExists = null } = {}) {
  const findings = [];
  for (const rel of relFiles) {
    if (!isCurrentStateDoc(rel) || isProposalDoc(rel)) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const lines = readFileSync(abs, 'utf8').split(/\r?\n/);
    lines.forEach((line, idx) => {
      if (!CLAIM_RE.test(line)) return;
      // Table cells in these repositories are overwhelmingly definitional or
      // permission-granting ("what may enter master"), so a lexical match there is
      // a policy statement, not a delivery claim. Claims inside tables are NOT
      // covered — declared in docs:probe's limit output rather than hidden.
      if (/^\s*\|/.test(line)) return;
      const window = lines.slice(Math.max(0, idx - 3), idx + 8).join('\n');
      if (SUPPRESS_RE.test(window)) return;
      if (/verified_by:/.test(window)) return;
      const cited = [...(window.match(CODE_RE) || []), ...(window.match(EVIDENCE_RE) || [])].filter((p) => existsSync(join(root, p.split(':')[0])));
      if (cited.length) return;
      if (commitExists) {
        const shas = (window.match(SHA_RE) || []).filter((s) => /^[0-9a-f]{7,40}$/.test(s));
        if (shas.some((s) => commitExists(s))) return;
      }
      findings.push({ code: 'CLAIM_WITHOUT_EVIDENCE', detail: `${rel}:${idx + 1}: asserts current behaviour with no resolvable artifact, check, source citation or commit (NOT_VERIFIED)` });
    });
  }
  return findings;
}

/** Duplicate stable ids in the contract index, and duplicate glossary concepts. */
export function checkIdUniqueness(root) {
  const findings = [];
  const idsFile = join(root, 'docs/contracts/engineering-baseline/ids.yaml');
  if (existsSync(idsFile)) {
    const seen = new Map();
    readFileSync(idsFile, 'utf8').split(/\r?\n/).forEach((line, idx) => {
      const m = line.match(/^\s*-?\s*id:\s*(\S+)/);
      if (!m) return;
      if (seen.has(m[1])) findings.push({ code: 'ID_DUPLICATE', detail: `${relative(root, idsFile)}:${idx + 1}: ${m[1]} also at line ${seen.get(m[1])}` });
      else seen.set(m[1], idx + 1);
    });
  }
  const glossary = join(root, 'docs/glossary.md');
  if (existsSync(glossary)) {
    const seen = new Map();
    readFileSync(glossary, 'utf8').split(/\r?\n/).forEach((line, idx) => {
      const m = line.match(/^\|\s*(C-EB-\d{4})\s*\|/);
      if (!m) return;
      if (seen.has(m[1])) findings.push({ code: 'ID_DUPLICATE', detail: `docs/glossary.md:${idx + 1}: ${m[1]} also at line ${seen.get(m[1])}` });
      else seen.set(m[1], idx + 1);
    });
  }
  return findings;
}

/** Every `source_anchor:` in the id index must exist (a dead anchor is how a
 *  contract quietly stops being checkable). */
export function checkContractAnchors(root) {
  const file = join(root, 'docs/contracts/engineering-baseline/ids.yaml');
  if (!existsSync(file)) return [{ code: 'CONTRACT_INDEX_MISSING', detail: 'docs/contracts/engineering-baseline/ids.yaml' }];
  const findings = [];
  readFileSync(file, 'utf8').split(/\r?\n/).forEach((line, idx) => {
    const m = line.match(/^\s*source_anchor:\s*(\S+)/);
    if (!m) return;
    if (!existsSync(join(root, m[1]))) findings.push({ code: 'CONTRACT_ANCHOR_MISSING', detail: `ids.yaml:${idx + 1}: ${m[1]}` });
  });
  return findings;
}

/** Scope for `docs:sync --check`. Deliberately excludes the evidence tree and
 *  the append-only round log: they are historical (isHistorical) and scanning
 *  21k captured files is not a document check. `docs/plans/active/` IS included:
 *  it describes current work, so pre-existing findings there are real findings
 *  (reported as baseline debt, not silenced). */
export function allDocsForFullCheck(root) {
  const found = listMarkdown(root, ['docs', '.agents', 'dev/engineering', 'AGENTS.md', 'README.md']);
  return found.filter((rel) => !isHistorical(rel));
}

/** EB1-D phase-plan citation interface (v0).
 *
 *  A phase plan MAY declare machine-readable facts in a fenced block:
 *
 *      ```yaml eb-plan
 *      phase_id: alpha5-tool-io-governance
 *      baseline: 9b2ee57bc5afd30e89855e09d1769d2e5ec83912
 *      active_plan: docs/plans/active/<phase>/current-execution-plan.md
 *      evidence_root: dev/agent-workflow/evidence/<phase>/
 *      ```
 *
 *  Absence is NOT a finding: plans belong to the phase owner and this line may
 *  not rewrite them (the standing instruction says the existing plans stay as
 *  they are). Presence is checked, because a plan that cites a path nobody can
 *  open, or states a phase id that contradicts `graph.yaml`, is precisely the
 *  drift EB0-1 measured.
 */
export function checkPlanCitationBlocks(root, relFiles, { mirror = null, commitExists = null } = {}) {
  const findings = [];
  let declared = 0;
  for (const rel of relFiles) {
    if (!rel.startsWith('docs/plans/') || isHistorical(rel)) continue;
    const abs = join(root, rel);
    if (!existsSync(abs)) continue;
    const text = readFileSync(abs, 'utf8');
    const blocks = text.match(/```yaml eb-plan\n[\s\S]*?```/g) || [];
    for (const block of blocks) {
      declared += 1;
      const body = block.replace(/^```yaml eb-plan\n/, '').replace(/```$/, '');
      const fields = {};
      body.split(/\r?\n/).forEach((line) => {
        const m = line.match(/^([a-z_]+):\s*(.*)$/);
        if (m) fields[m[1]] = m[2].trim().replace(/^"|"$/g, '');
      });
      const line = text.slice(0, text.indexOf(block)).split('\n').length;
      for (const key of ['active_plan', 'backlog', 'matrix', 'evidence_root']) {
        if (fields[key] && !existsSync(join(root, fields[key]))) {
          findings.push({ code: 'PLAN_CITATION_MISSING', detail: `${rel}:${line}: ${key} -> ${fields[key]}` });
        }
      }
      if (fields.baseline && commitExists && !commitExists(fields.baseline)) {
        findings.push({ code: 'PLAN_CITATION_UNKNOWN_COMMIT', detail: `${rel}:${line}: baseline ${fields.baseline} is not an object in this repository` });
      }
      if (mirror && mirror.phase_id && fields.phase_id && fields.phase_id !== mirror.phase_id) {
        findings.push({ code: 'PLAN_CITATION_CONFLICT', detail: `${rel}:${line}: phase_id=${fields.phase_id} contradicts ${mirror.file}#current_contract phase_id=${mirror.phase_id}` });
      }
      if (!fields.phase_id) {
        findings.push({ code: 'PLAN_CITATION_INCOMPLETE', detail: `${rel}:${line}: eb-plan block without phase_id` });
      }
    }
  }
  return { findings, declared };
}

/** EB1-D ratification rule: an id may only leave `proposed-not-ratified` when it
 *  names a note that exists and is not itself proposed. This is the machine half
 *  of docs/contracts/engineering-baseline/promotion-rules.md. */
export function checkRatification(root) {
  const file = join(root, 'docs/contracts/engineering-baseline/ids.yaml');
  if (!existsSync(file)) return [];
  const text = readFileSync(file, 'utf8');
  const findings = [];
  const entryRe = /- id: ([A-Z]+-EB-\d{4})([\s\S]*?)(?=\n {2}- id: |\n[a-z_]+:|$)/g;
  let m;
  while ((m = entryRe.exec(text))) {
    const [, id, body] = m;
    const status = (body.match(/normative_status:\s*(\S+)/) || [])[1];
    if (!status) {
      findings.push({ code: 'ID_STATUS_MISSING', detail: `ids.yaml: ${id} has no normative_status` });
      continue;
    }
    if (!['proposed-not-ratified', 'ratified', 'retired'].includes(status)) {
      findings.push({ code: 'ID_STATUS_UNKNOWN', detail: `ids.yaml: ${id} normative_status=${status}` });
      continue;
    }
    if (status === 'proposed-not-ratified') continue;
    const by = (body.match(/ratified_by:\s*(\S+)/) || [])[1];
    if (!by) {
      findings.push({ code: 'ID_RATIFIED_WITHOUT_DECISION', detail: `ids.yaml: ${id} claims ${status} with no ratified_by note (refused; INV-EB-0009)` });
      continue;
    }
    const noteId = by.replace(/^EB-ADR-/, '');
    const noteFile = new RegExp(`id: ${by}\\b`).test(
      ['proposed', 'implemented', 'rejected', 'archived']
        .map((d) => {
          const dir = join(root, '.agents/notes', d);
          if (!existsSync(dir)) return '';
          return readdirSync(dir).filter((f) => f.endsWith('.md')).map((f) => readFileSync(join(dir, f), 'utf8')).join('\n');
        })
        .join('\n'),
    );
    if (!noteId || !noteFile) {
      findings.push({ code: 'ID_RATIFIED_BY_UNKNOWN_NOTE', detail: `ids.yaml: ${id} ratified_by=${by} which is not a note in any lifecycle directory` });
    }
  }
  return findings;
}


/** CANON §7 item 9 (design-set banners): every chapter of `docs/design/` must declare,
 *  in its first lines, exactly which rows of `04-decision-register.md` it carries, and the
 *  declaration must be TRUE — the ids must exist, the count must match the list, and a
 *  chapter that carries nothing must say why.
 *
 *  Why this is a machine rule and not a habit: the same sum was written three times by hand
 *  (146 → 168 → 218 cells) and each time the prose number and the actual id lists disagreed
 *  in one of the copies. A number typed by a human in two places is a number that will
 *  disagree with itself; here the register is the single source and the banner is graded
 *  against it. The two sentences CANON allows are `> 本篇承载 …` and `> 本篇不承载 …（原因）`;
 *  anything else is refused by form, because the freedom to invent a third wording is how
 *  the earlier "承载的登记行：…" form drifted out of the accepted set.
 *
 *  Coverage is deliberately NOT blocking: the register records rows that were judged NOT to
 *  belong to the design set (test protocol, VCS plumbing, dated status facts). Their absence
 *  from every chapter is a decision, not a defect — so it is reported as an advisory list,
 *  which is visible without inventing a red for something already ruled on. */
export const DESIGN_REGISTER = 'docs/design/04-decision-register.md';
const DESIGN_BANNER_LINE = /^>\s*本篇(承载|不承载)/;
const DESIGN_TOPIC = /^###\s*(T\d+)\b/;
const DESIGN_ROW = /^\|\s*(\d+)\s*\|/;

/** Row ids (`T<n> #<m>`) the register actually has, in document order. §2's topic tables
 *  are the only ones whose rows are `<n> | ruling | …` under `### T<n>`; the level-2 reset
 *  keeps §3's OPEN tables (whose first cell is also numeric) out of the set. */
export function designRegisterRows(root) {
  const abs = join(root, DESIGN_REGISTER);
  if (!existsSync(abs)) return null;
  const rows = [];
  const seen = new Set();
  let topic = null;
  for (const line of readFileSync(abs, 'utf8').split(/\r?\n/)) {
    if (/^##\s/.test(line)) { topic = null; continue; }
    const t = line.match(DESIGN_TOPIC);
    if (t) { topic = t[1]; continue; }
    if (!topic) continue;
    const r = line.match(DESIGN_ROW);
    if (!r) continue;
    const id = `${topic} #${r[1]}`;
    if (seen.has(id)) continue;
    seen.add(id);
    rows.push(id);
  }
  return rows;
}

/** Ids named by one banner line. Handles the range forms the chapters actually use
 *  (`T1 #1–#5`, `T12 #1–#9 / #15–#17 / #22`) — a parser that only understood the flat
 *  `T<n> #<m>` list would read 22 cells as 3 and bless exactly the drift this rule exists
 *  to catch. Ranges are expanded, and the topic of a bare `#m` comes from the nearest
 *  preceding `T<n>` in the same line. */
export function parseBannerIds(text) {
  const ids = [];
  let topic = null;
  const tokenRe = /T(\d+)|#(\d+)(?:\s*[–—-]\s*#?(\d+))?/g;
  let m;
  while ((m = tokenRe.exec(text))) {
    if (m[1]) { topic = `T${m[1]}`; continue; }
    if (!topic) continue;
    const from = Number(m[2]);
    const to = m[3] ? Number(m[3]) : from;
    if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) continue;
    for (let n = from; n <= to; n += 1) ids.push(`${topic} #${n}`);
  }
  return ids;
}

export function checkDesignBanners(root) {
  const rows = designRegisterRows(root);
  // Absent register = a fixture or an exported subset: "not applicable", never a green.
  if (!rows) return { applicable: false, findings: [], uncovered: [], chapters: 0 };
  const known = new Set(rows);
  const dir = join(root, 'docs/design');
  const findings = [];
  const carried = new Set();
  let chapters = 0;
  const files = existsSync(dir)
    ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort()
    : [];
  for (const name of files) {
    if (name === 'README.md' || name === 'CANON.md') continue;
    const rel = `docs/design/${name}`;
    chapters += 1;
    const lines = readFileSync(join(dir, name), 'utf8').split(/\r?\n/).slice(0, 15);
    const bannerAt = lines.findIndex((l) => DESIGN_BANNER_LINE.test(l));
    // A second carrier line AFTER the graded one. Searching the whole head for "any
    // carrier line" matched the banner itself and the duplicate was invisible -- the leg
    // that plants two `> 本篇承载 …` lines came back green, which is how this was found.
    const secondCarrier = lines.findIndex((l, i) => i > bannerAt && /^>\s*本篇/.test(l) && /承载/.test(l));
    if (bannerAt === -1) {
      findings.push({
        code: 'BANNER_MISSING',
        detail: `${rel}: no \`> 本篇承载 …\` / \`> 本篇不承载 …（原因）\` line in the first 15 lines (CANON §7 item 9)`,
      });
      continue;
    }
    const line = lines[bannerAt];
    if (secondCarrier !== -1) {
      findings.push({ code: 'BANNER_FORM', detail: `${rel}: a second \`> 本篇…\` carrier line at line ${secondCarrier + 1}; exactly one banner per chapter` });
    }
    if (/本篇不承载/.test(line)) {
      // CANON allows exactly one reason form: a parenthesised clause. A bare "does not
      // carry" would be a declaration with no reason, which is the thing item 9 forbids.
      const reason = (line.match(/[（(]([^）)]*)[）)]/) || [])[1];
      if (!reason || reason.trim().length < 4) {
        findings.push({ code: 'BANNER_REASON_MISSING', detail: `${rel}: \`本篇不承载\` without a parenthesised reason (CANON §7 item 9 requires one)` });
      }
      continue;
    }
    // `承载` form. Only the sentence that carries the declaration is graded: the ids it
    // lists, then the count it claims. The prose after the first `。` may name other rows
    // ("T8 #4–#5 的正本在 …"), and reading those as carried is how a correct banner gets
    // reported as a defect — the cross-reference and the declaration are different acts.
    const head = line.split('。')[0];
    if (name.startsWith('04-')) {
      findings.push({ code: 'BANNER_SELF_CARRIER', detail: `${rel}: is the register itself; it cannot declare that it carries its own rows` });
    }
    const ids = parseBannerIds(head);
    if (!ids.length) {
      findings.push({ code: 'BANNER_NO_IDS', detail: `${rel}: \`本篇承载\` lists no \`T<n> #<m>\` id` });
      continue;
    }
    const declared = Number((head.match(/的\s*(\d+)\s*条当前裁决/) || [])[1] || NaN);
    const unique = [...new Set(ids)];
    for (const id of unique) {
      if (!known.has(id)) {
        findings.push({ code: 'BANNER_UNKNOWN_ROW', detail: `${rel}: carries ${id}, which ${DESIGN_REGISTER} does not define` });
      }
      carried.add(id);
    }
    if (!Number.isFinite(declared)) {
      findings.push({ code: 'BANNER_NO_COUNT', detail: `${rel}: \`本篇承载\` does not state \`的 N 条当前裁决\`, so the declaration cannot be graded` });
    } else if (declared !== unique.length) {
      findings.push({
        code: 'BANNER_COUNT_MISMATCH',
        detail: `${rel}: declares ${declared} ruling(s) but lists ${unique.length} distinct id(s) (${unique.join(', ')})`,
      });
    }
    // The "补入 N 条" clause of the chapters written in later rounds is a SUBSET claim, not
    // a second total: it must name exactly N ids and every one of them must already be in
    // the declared set. Treating it as additive is an easy way to make the sum say 218 while
    // the banners say 25 + 4 for a chapter that carries 21.
    const added = head.match(/补入\s*(\d+)\s*条[:：]([^；;。]*)/);
    if (added) {
      const addedIds = [...new Set(parseBannerIds(added[2]))];
      const claim = Number(added[1]);
      if (addedIds.length !== claim || addedIds.some((id) => !unique.includes(id))) {
        findings.push({
          code: 'BANNER_COUNT_MISMATCH',
          detail: `${rel}: \`补入 ${claim} 条\` names ${addedIds.length} distinct id(s) not all present in the declared set (${addedIds.join(', ')})`,
        });
      }
    }
  }
  const uncovered = rows.filter((r) => !carried.has(r));
  return { applicable: true, findings, uncovered, chapters, rows: rows.length, carried: carried.size };
}

/** EB1-E support: source-to-owning-document map (dev/engineering/doc-ownership.yaml).
 *  A missing owner document is a finding; matching nothing is not — it is reported as
 *  unowned coverage, which is a measurement rather than a failure. */
export function selectOwningDocs(root, sourcePaths, changedDocs) {
  const file = join(root, 'dev/engineering/doc-ownership.yaml');
  if (!existsSync(file)) return { findings: [], owned: [], unowned: sourcePaths };
  const entries = [];
  let cur = null;
  readFileSync(file, 'utf8').split(/\r?\n/).forEach((line) => {
    const g = line.match(/^\s*-?\s*glob:\s*(\S+)/);
    if (g) { cur = { glob: g[1], docs: [], enforce: false }; entries.push(cur); return; }
    const doc = line.match(/^\s+-\s+(\S+)/);
    if (doc && cur && !/^(glob|enforce):/.test(doc[1])) { cur.docs.push(doc[1]); return; }
    // enforce:true marks a rule this line imposes on itself: a matching source change
    // that leaves the owner document untouched is a refusal, not a footnote. It is
    // declared per rule so the map stays advisory for code this line does not own.
    const enf = line.match(/^\s+enforce:\s*(\S+)/);
    if (enf && cur) cur.enforce = enf[1] === 'true';
  });
  // Escape first, expand second. The first version expanded '**' to '.*' and only
  // then escaped dots, producing a pattern that matched no path at all, which left
  // every wildcard rule dead while the exact-path control still passed.
  const toRe = (glob) => {
    const esc = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    const body = esc.split('**').join('\u0000').split('*').join('[^/]*').split('\u0000').join('.*');
    return new RegExp('^' + body + '$');
  };
  // The rule that means anything is the most specific one that matches, not the first one
  // written. The map used `entries.find`, and `packages/**` sat above the per-package rules
  // added later -- so those later rules could never fire and their owner documents were dead
  // text while looking configured. Declaration order must not be a hidden authority over
  // which rule applies: specificity decides, and the answer is the same whichever way the
  // file happens to be ordered.
  const rank = (e) => [-((e.glob.match(/\*/g) || []).length), e.glob.split('*')[0].length];
  const beats = (a, b) => {
    const [x, y] = [rank(a), rank(b)];
    if (x[0] !== y[0]) return x[0] > y[0];
    return x[1] !== y[1] ? x[1] > y[1] : a.order < b.order;
  };
  const pickRule = (path) => {
    let best = null;
    for (const e of entries) {
      if (!toRe(e.glob).test(path)) continue;
      if (!best || beats(e, best)) best = e;
    }
    return best;
  };
  entries.forEach((e, i) => { e.order = i; });
  const findings = [];
  const owned = [];
  const unowned = [];
  for (const p of sourcePaths) {
    const hit = pickRule(p);
    if (!hit) { unowned.push(p); continue; }
    for (const doc of hit.docs) {
      if (!existsSync(join(root, doc))) findings.push({ code: 'DOC_OWNER_DOC_MISSING', detail: `doc-ownership.yaml: ${hit.glob} -> ${doc} (owner document does not exist)` });
    }
    if (!hit.docs.length) findings.push({ code: 'DOC_OWNER_NO_DOCS', detail: `doc-ownership.yaml: ${hit.glob} declares no owner document` });
    owned.push({ source: p, docs: hit.docs, enforce: hit.enforce === true, touched: hit.docs.some((x) => changedDocs.includes(x)) });
  }
  return { findings, owned, unowned };
}
