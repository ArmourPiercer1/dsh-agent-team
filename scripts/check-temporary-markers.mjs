#!/usr/bin/env node
/**
 * check-temporary-markers.mjs — the anti-regression gate for temporary working
 * markers that became permanent residue (`vNext`, `a5sf`/`A5SF`, `p4t6`,
 * `ute`/`UTE`, `PD-NN`, `RNNN`, `round nnn`, `trial.n`).
 *
 * WHY THIS EXISTS. Those strings named a round, a phase, a lens or a trial tag.
 * They are legitimate in a dated comment or frozen evidence, and they are debt
 * everywhere else: in a path, a symbol, a JSON key, a test name, a preset id, or
 * a user-visible string. The owner's instruction is to stop the bleeding: no NEW
 * temporary marker may enter the tree, and every existing occurrence is accounted
 * for by the committed baseline at dev/engineering/vocabulary-baseline.json.
 *
 * THE RULE IS A SET EQUALITY, PER (marker, file, kind):
 *   observed == baseline  -> pass
 *   observed >  baseline  -> MARKER_NEW            (a new occurrence: FAIL)
 *   observed <  baseline  -> MARKER_STALE_BASELINE (an occurrence vanished: FAIL)
 * A shrinking set is still an explicit, reviewable edit to the baseline — never an
 * amnesia. There is deliberately NO percentage tolerance anywhere.
 *
 * EXEMPTIONS ARE DATA (see docs/CONVENTIONS.md):
 *   (a) isHistorical(rel) from scripts/doc-checks.mjs (reused, never re-implemented):
 *       append-only logs, evidence, finished/paused plans, references — preserved
 *       text is skipped whole, path and content.
 *   (b) docs/plans/memo/**: the FILENAME is frozen, so only the path scan is
 *       skipped; the content is still gated (a memo may not smuggle a new id).
 *   (c) packages/ * /dist/**: generated mirrors — skipped whole; the src is gated.
 *   (d) the `version` FIELD of package.json — skipped line-locally, not the file.
 *   (e) entries recorded in the committed baseline.
 *
 * DATED HISTORICAL STATEMENTS are allowed: a prose occurrence on a line carrying
 * an ISO/dotted date, or on a `>`-quoted snapshot line, is not counted. Identifier
 * occurrences are still counted on such lines.
 *
 * USAGE
 *   node scripts/check-temporary-markers.mjs [--root <dir>] [--baseline <path>]
 *   node scripts/check-temporary-markers.mjs --write-baseline
 *   node scripts/check-temporary-markers.mjs --self-test
 *   node scripts/check-temporary-markers.mjs --help
 *
 * EXIT CODES: 0 pass | 1 violations | 2 instrument error (never a silent pass).
 * Machine channel: the single `DSH-MARKERS-VERDICT key=value ...` line on stdout.
 * Controls:       `DSH-MARKERS-CONTROLS-VERDICT ...` (see --self-test).
 */

import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isHistorical } from './doc-checks.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = resolve(HERE, '..');
const DEFAULT_BASELINE = 'dev/engineering/vocabulary-baseline.json';
const SCHEMA_VERSION = 1;

// ── marker families ────────────────────────────────────────────────────────────
// `token`: what a tracked PATH segment may carry. `content`: what a text line may
// carry. Both are deliberately narrow enough not to match ordinary English
// (`compute`, `execute`) or random hex.
//
// kindOf() below decides whether a content hit is an identifier or prose. The
// distinction does not change pass/fail (both are baselined), it changes the
// message and the dated-statement waiver.
const FAMILIES = [
  {
    id: 'vNext',
    token: /vnext/i,
    content: /(?<![A-Za-z0-9])vnext(?![A-Za-z0-9])|[A-Za-z0-9_$]vnext|vnext[A-Za-z0-9_$]/gi,
  },
  {
    id: 'a5sf',
    token: /a5sf/i,
    content: /a5sf/gi,
  },
  {
    id: 'p4t6',
    token: /p4t6|p4-?t6/i,
    content: /p4t6|p4-?t6/gi,
  },
  {
    id: 'ute',
    token: /(?:^|[/_.-])(?:ute|UTE)(?=[/_.-]|$)/,
    content: /(?<![A-Za-z0-9])ute(?![a-z])/g,
  },
  {
    id: 'PD-NN',
    token: /(?:^|[/_.-])pd-?\d+/i,
    content: /(?<![A-Za-z0-9])PD-\d{1,3}(?![0-9])|(?<![A-Za-z0-9])pd\d{1,3}(?![0-9])/gi,
  },
  {
    id: 'RNNN',
    token: /(?:^|[/_.-])r\d{3}(?=[/_.-]|$)/i,
    content: /(?<![A-Za-z0-9])r\d{3}(?![0-9])/gi,
  },
  {
    id: 'round nnn',
    token: /(?:^|[/_.-])round[-_]?\d+/i,
    content: /(?<![A-Za-z0-9])round[ _-]?\d{1,3}(?![0-9])/gi,
  },
  {
    id: 'trial.n',
    token: /trial\.\d+/i,
    content: /(?<![A-Za-z0-9])trial\.\d{1,3}(?![0-9])/gi,
  },
];
const FAMILY_BY_ID = new Map(FAMILIES.map((f) => [f.id, f]));
const KINDS = ['path', 'identifier', 'prose'];
// Families whose hyphen/underscore/slash continuation is an identifier. `trial.n`
// is excluded: `0.3.0-trial.49` is a published version reference, i.e. archaeology.
const HYPHEN_ID = new Set(['vNext', 'a5sf', 'p4t6', 'ute', 'PD-NN', 'RNNN', 'round nnn']);
// Prose occurrences are gated for the families whose PROSE is itself the residue
// the owner wants stopped. For the debt/phase families (`PD-NN`, `RNNN`, `round nnn`,
// `trial.n`, `ute`) prose is archaeology (a dated citation); only their identifier
// forms are gated. This is the `docs/CONVENTIONS.md` rule, encoded once.
const PROSE_GATED = new Set(['vNext', 'a5sf', 'p4t6']);

const ID_CHAR = /[A-Za-z0-9_$]/;
const DATED = /(20\d\d[-/]\d\d[-/]\d\d|\b20\d{6}\b)/;

function isMemo(rel) {
  return rel.startsWith('docs/plans/memo/');
}
function isDistMirror(rel) {
  return /^packages\/.*\/dist\//.test(rel);
}
function isDatedLine(line) {
  return DATED.test(line) || line.trimStart().startsWith('>');
}

/** Return the quote-enclosed substring containing `index`, or null. */
function quotedAround(line, index) {
  const re = /["'`]([^"'`\n]{0,200})["'`]/g;
  let m;
  while ((m = re.exec(line)) !== null) {
    if (m.index < index && m.index + m[0].length >= index) return m[1];
  }
  return null;
}

/**
 * Identifier vs prose. Identifier means: glued to a word character, continued by
 * `-`/`_`/`.`, reached from a path separator, sitting inside a space-free quoted
 * value that looks like an id/path, or written as an object key.
 */
function kindOf(line, match, familyId) {
  const start = match.index;
  const end = start + match[0].length;
  const prev = line[start - 1] || '';
  const next = line[end] || '';
  if (ID_CHAR.test(prev) || ID_CHAR.test(next)) return 'identifier';
  if (HYPHEN_ID.has(familyId) && (next === '-' || next === '_' || next === '.')) return 'identifier';
  if (next === '/' && PROSE_GATED.has(familyId)) return 'identifier'; // `vnext/`, `a5sf/`
  if (prev === '/' || prev === '\\' || prev === '-' || prev === '_' || prev === '.') return 'identifier';
  const quoted = quotedAround(line, start);
  if (quoted !== null && familyId !== 'trial.n' && !/\s/.test(quoted)) {
    if (/[/\\]/.test(quoted)) return 'identifier';
    if (/^[A-Za-z0-9_.$-]+$/.test(quoted) && quoted.length > 3) return 'identifier';
  }
  const before = line.slice(0, start);
  const after = line.slice(end);
  if (/["']?\s*$/.test(before.slice(-2)) && /^["']?\s*:/.test(after)) return 'identifier';
  return 'prose';
}

function resetLastIndex(re) {
  re.lastIndex = 0;
}

function familyMatches(rel, family) {
  const re = new RegExp(family.token.source, family.token.flags.includes('g') ? family.token.flags : `${family.token.flags}g`);
  let n = 0;
  let m;
  while ((m = re.exec(rel)) !== null) {
    n += 1;
    if (m.index === re.lastIndex) re.lastIndex += 1;
  }
  return n;
}

// ── scan ───────────────────────────────────────────────────────────────────────
/**
 * Scan the tracked tree under `root`. Returns:
 *   files: Map<marker, Map<rel, {path, identifier, prose}>>
 *   where: Map<`${marker}\0${rel}\0${kind}`, `${rel}:${line}: text`>
 *   tracked: number of tracked paths
 */
export function scan(root, baselineRel) {
  const trackedRaw = execFileSync('git', ['-C', root, 'ls-files', '-z'], {
    encoding: 'utf8',
    maxBuffer: 512 * 1024 * 1024,
  });
  const tracked = trackedRaw.split('\0').filter(Boolean);
  const files = new Map();
  const where = new Map();
  const bump = (marker, rel, kind, lineNo, text) => {
    if (!files.has(marker)) files.set(marker, new Map());
    const perFile = files.get(marker);
    if (!perFile.has(rel)) perFile.set(rel, { path: 0, identifier: 0, prose: 0 });
    perFile.get(rel)[kind] += 1;
    const key = `${marker}\0${rel}\0${kind}`;
    if (!where.has(key)) where.set(key, lineNo === null ? rel : `${rel}:${lineNo}: ${text}`);
  };

  for (const rel of tracked) {
    // (a) preserved text: skip whole file, path and content.
    if (isHistorical(rel)) continue;
    // (c) generated dist mirrors: skipped whole; their src is gated.
    if (isDistMirror(rel)) continue;
    // The baseline enumerates the markers; scanning it would be self-reference.
    if (rel === baselineRel) continue;

    const pathExempt = isMemo(rel); // (b) frozen memo filename only
    if (!pathExempt) {
      for (const family of FAMILIES) {
        const n = familyMatches(rel, family);
        for (let i = 0; i < n; i += 1) bump(family.id, rel, 'path', null);
      }
    }

    let st;
    try {
      st = lstatSync(join(root, rel));
    } catch {
      continue;
    }
    if (!st.isFile() || st.isSymbolicLink()) continue;
    let buf;
    try {
      buf = readFileSync(join(root, rel));
    } catch {
      continue;
    }
    if (buf.includes(0)) continue; // binary: no text scan
    const text = buf.toString('utf8');
    if (text.includes('\uFFFD')) continue; // not valid UTF-8
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      // (d) package.json version field: exempt line-locally.
      if (rel === 'package.json' && /^\s*"version"\s*:/.test(line)) continue;
      for (const family of FAMILIES) {
        const re = new RegExp(family.content.source, family.content.flags.includes('g') ? family.content.flags : `${family.content.flags}g`);
        resetLastIndex(re);
        let m;
        while ((m = re.exec(line)) !== null) {
          if (m.index === re.lastIndex) re.lastIndex += 1;
          const kind = kindOf(line, m, family.id);
          if (kind === 'prose' && !PROSE_GATED.has(family.id)) continue; // archaeology, not residue
          if (kind === 'prose' && isDatedLine(line)) continue; // dated historical statement
          bump(family.id, rel, kind, i + 1, line.trim().slice(0, 160));
        }
      }
    }
  }
  return { files, where, tracked: tracked.length };
}

function tally(files) {
  const out = {};
  let occurrences = 0;
  const allFiles = new Set();
  for (const family of FAMILIES) {
    const perFile = files.get(family.id) || new Map();
    const t = { files: perFile.size, path: 0, identifier: 0, prose: 0 };
    for (const [rel, c] of perFile) {
      allFiles.add(rel);
      for (const kind of KINDS) t[kind] += c[kind];
    }
    t.occurrences = t.path + t.identifier + t.prose;
    occurrences += t.occurrences;
    out[family.id] = t;
  }
  return { markers: out, occurrences, files: allFiles.size };
}

// ── baseline ──────────────────────────────────────────────────────────────────
function buildBaseline(root, scanned) {
  const markers = {};
  for (const family of FAMILIES) {
    const perFile = scanned.files.get(family.id) || new Map();
    const t = { files: perFile.size, path: 0, identifier: 0, prose: 0, occurrences: 0 };
    const files = {};
    for (const rel of [...perFile.keys()].sort()) {
      const c = perFile.get(rel);
      const entry = {};
      for (const kind of KINDS) {
        t[kind] += c[kind];
        if (c[kind] > 0) entry[kind] = c[kind];
      }
      if (Object.keys(entry).length === 0) continue;
      files[rel] = entry;
    }
    t.occurrences = t.path + t.identifier + t.prose;
    markers[family.id] = { totals: t, files };
  }
  let head = 'unknown';
  try {
    head = execFileSync('git', ['-C', root, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    head = 'unknown';
  }
  return {
    schema_version: SCHEMA_VERSION,
    generated_from: head,
    note: 'Committed occurrence census for temporary markers. Regenerate deliberately with `node scripts/check-temporary-markers.mjs --write-baseline`; counts may shrink through an explicit baseline edit, never grow silently. Exemptions and doctrine: docs/CONVENTIONS.md.',
    markers,
  };
}

/** Every `(marker, file, kind)` count that would INCREASE against `baseline`.
 *  A first-ever baseline makes everything growth: that is honest, not an error. */
function growthAgainst(scanned, baseline) {
  const rows = [];
  for (const family of FAMILIES) {
    const base = baseline && baseline.markers[family.id] ? baseline.markers[family.id].files : {};
    const obs = scanned.files.get(family.id) || new Map();
    for (const rel of [...obs.keys()].sort()) {
      const c = obs.get(rel);
      const b = base[rel] || {};
      for (const kind of KINDS) {
        const bv = b[kind] || 0;
        const ov = c[kind] || 0;
        if (ov > bv) {
          const key = `${family.id}\0${rel}\0${kind}`;
          rows.push({
            marker: family.id,
            kind,
            rel,
            baseline: bv,
            observed: ov,
            at: scanned.where.get(key) || rel,
          });
        }
      }
    }
  }
  return rows;
}

function loadBaseline(path) {
  if (!existsSync(path)) {
    throw new Error(`baseline not found: ${path} (run --write-baseline once, then commit it)`);
  }
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, 'utf8'));
  } catch (err) {
    throw new Error(`baseline is not valid JSON: ${path}: ${err.message}`);
  }
  if (parsed.schema_version !== SCHEMA_VERSION) {
    throw new Error(`baseline schema_version ${parsed.schema_version} != ${SCHEMA_VERSION}`);
  }
  if (!parsed.markers || typeof parsed.markers !== 'object') throw new Error('baseline lacks a markers object');
  for (const key of Object.keys(parsed.markers)) {
    if (!FAMILY_BY_ID.has(key)) throw new Error(`baseline names unknown marker family "${key}"`);
    if (!parsed.markers[key].files || typeof parsed.markers[key].files !== 'object') {
      throw new Error(`baseline marker "${key}" lacks a files object`);
    }
  }
  return parsed;
}

function compare(scanned, baseline) {
  const violations = [];
  const newCount = { occurrences: 0 };
  const staleCount = { occurrences: 0 };
  for (const family of FAMILIES) {
    const base = baseline.markers[family.id] ? baseline.markers[family.id].files : {};
    const obs = scanned.files.get(family.id) || new Map();
    const rels = new Set([...Object.keys(base), ...obs.keys()]);
    for (const rel of [...rels].sort()) {
      const b = base[rel] || {};
      const o = obs.get(rel) || { path: 0, identifier: 0, prose: 0 };
      for (const kind of KINDS) {
        const bv = b[kind] || 0;
        const ov = o[kind] || 0;
        if (ov > bv) {
          newCount.occurrences += ov - bv;
          const key = `${family.id}\0${rel}\0${kind}`;
          violations.push({
            code: 'MARKER_NEW',
            marker: family.id,
            kind,
            rel,
            line: scanned.where.get(key) || rel,
            baseline: bv,
            observed: ov,
            detail: `${family.id} ${kind} in ${scanned.where.get(key) || rel} (baseline ${bv}, observed ${ov})`,
          });
        } else if (ov < bv) {
          staleCount.occurrences += bv - ov;
          violations.push({
            code: 'MARKER_STALE_BASELINE',
            marker: family.id,
            kind,
            rel,
            line: rel,
            baseline: bv,
            observed: ov,
            detail: `${family.id} ${kind} in ${rel} (baseline ${bv}, observed ${ov}) — the baseline entry no longer exists; remove it in the same change that shrank the set`,
          });
        }
      }
    }
  }
  return { violations, newCount, staleCount };
}

function fmtVerdict(fields) {
  console.log(`DSH-MARKERS-VERDICT ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}
function fmtControlsVerdict(fields) {
  console.log(`DSH-MARKERS-CONTROLS-VERDICT ${Object.entries(fields).map(([k, v]) => `${k}=${v}`).join(' ')}`);
}

const USAGE = `usage: node scripts/check-temporary-markers.mjs [options]

  --root <dir>        scan this worktree (default: the repository containing this script)
  --baseline <path>   baseline file, relative to --root (default: ${DEFAULT_BASELINE})
  --check             verify the tree against the baseline (the default mode)
  --write-baseline    rewrite the baseline from the current tracked tree (deliberate act).
                      Refuses (exit 1, BASELINE_GROWTH) if any count would INCREASE.
  --allow-growth=<why> with --write-baseline: admit growth, recording <why> and an ISO date
                      in the baseline's growth_waivers. Shrinks never need this flag.
  --self-test         run the positive/negative controls; proves the rule can fail
  --help, -h          this text

exit 0 = pass | 1 = marker violations | 2 = instrument error (missing/invalid baseline,
not a git worktree, unknown argument). The machine channel is the single
DSH-MARKERS-VERDICT line; the prose above it is free to change.
`;

function parseArgs(argv) {
  const opts = {
    root: DEFAULT_ROOT,
    baseline: DEFAULT_BASELINE,
    writeBaseline: false,
    allowGrowth: null,
    selfTest: false,
    help: false,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--root') {
      opts.root = resolve(argv[++i] || '');
    } else if (a === '--baseline') {
      const v = argv[++i];
      if (!v) throw new Error('--baseline needs a path');
      opts.baseline = v;
    } else if (a === '--check') {
      // the default mode; accepted so scripts can be explicit.
    } else if (a === '--write-baseline') {
      opts.writeBaseline = true;
    } else if (a === '--allow-growth' || a.startsWith('--allow-growth=')) {
      const raw = a.includes('=') ? a.slice(a.indexOf('=') + 1) : argv[++i] || '';
      if (!raw || raw.trim() === '') throw new Error('--allow-growth needs a non-empty reason');
      opts.allowGrowth = raw.trim();
    } else if (a === '--self-test') {
      opts.selfTest = true;
    } else if (a === '--help' || a === '-h') {
      opts.help = true;
    } else {
      throw new Error(`unknown argument: ${a}`);
    }
  }
  return opts;
}

function baselineRelFor(root, baselineOpt) {
  const abs = resolve(root, baselineOpt);
  return relative(root, abs).split(sep).join('/');
}

function runCheck(opts, { quiet = false } = {}) {
  const root = resolve(opts.root);
  if (!existsSync(root) || !statSync(root).isDirectory()) throw new Error(`--root is not a directory: ${root}`);
  const baselineRel = baselineRelFor(root, opts.baseline);
  const baselineAbs = resolve(root, baselineRel);
  const started = Date.now();
  const scanned = scan(root, baselineRel);
  const totals = tally(scanned.files);
  const wall = ((Date.now() - started) / 1000).toFixed(2);

  if (opts.writeBaseline) {
    const baseline = buildBaseline(root, scanned);
    const previous = existsSync(baselineAbs) ? loadBaseline(baselineAbs) : null;
    const growth = growthAgainst(scanned, previous);
    const growthOccurrences = growth.reduce((a, g) => a + (g.observed - g.baseline), 0);
    // Local ISO date (the tree's own clock), not UTC: a 02:00 commit is that day's work.
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

    if (growth.length > 0 && !opts.allowGrowth) {
      for (const g of growth) {
        console.log(`FAIL BASELINE_GROWTH marker=${JSON.stringify(g.marker)} kind=${g.kind} file=${g.rel} baseline=${g.baseline} observed=${g.observed}`);
        console.log(`     at ${g.at}`);
      }
      console.log(`REFUSED: ${growth.length} count(s) / ${growthOccurrences} occurrence(s) would grow the census. Growth is an explicit act:`);
      console.log(`  re-run with --allow-growth="<why this growth is legitimate>" so the reason and ${today}`);
      console.log('  are recorded in dev/engineering/vocabulary-baseline.json (growth_waivers) and in the verdict.');
      if (!quiet) {
        fmtVerdict({
          verdict: 'growth-refused',
          code: 'BASELINE_GROWTH',
          markers: FAMILIES.length,
          growth: growthOccurrences,
          growth_entries: growth.length,
          baseline: baselineRel,
          wall: `${wall}s`,
        });
      }
      return { code: 1, ...totals, violations: growth, growth };
    }

    if (growth.length > 0) {
      const prior = Array.isArray(previous && previous.growth_waivers) ? previous.growth_waivers : [];
      baseline.growth_waivers = [
        ...prior,
        {
          date: today,
          reason: opts.allowGrowth,
          occurrences: growthOccurrences,
          entries: growth.length,
          markers: [...new Set(growth.map((g) => g.marker))].sort(),
          files: [...new Set(growth.map((g) => g.rel))].length,
        },
      ];
      if (!quiet) {
        console.log(`GROWTH RECORDED date=${today} occurrences=${growthOccurrences} entries=${growth.length} reason=${JSON.stringify(opts.allowGrowth)}`);
      }
    } else if (previous && Array.isArray(previous.growth_waivers) && previous.growth_waivers.length > 0) {
      baseline.growth_waivers = previous.growth_waivers;
    }

    mkdirSync(dirname(baselineAbs), { recursive: true });
    writeFileSync(baselineAbs, `${JSON.stringify(baseline, null, 2)}\n`);
    if (!quiet) {
      fmtVerdict({
        verdict: 'baseline',
        markers: FAMILIES.length,
        files: totals.files,
        occurrences: totals.occurrences,
        baseline: baselineRel,
        growth: growthOccurrences,
        ...(growth.length > 0
          ? { growth_reason: JSON.stringify(opts.allowGrowth), growth_date: today }
          : {}),
        wall: `${wall}s`,
      });
    }
    return { code: 0, ...totals, violations: [] };
  }

  const baseline = loadBaseline(baselineAbs);
  const { violations, newCount, staleCount } = compare(scanned, baseline);
  const baselineFiles = new Set(
    Object.values(baseline.markers).flatMap((m) => Object.keys(m.files || {})),
  );

  for (const v of violations) {
    console.log(`FAIL ${v.code} marker=${JSON.stringify(v.marker)} kind=${v.kind} file=${v.rel} baseline=${v.baseline} observed=${v.observed}`);
    if (v.code === 'MARKER_NEW') console.log(`     at ${v.line}`);
  }
  if (violations.length === 0 && !quiet) {
    console.log('OK: every temporary-marker occurrence is accounted for by the committed baseline.');
  }
  if (!quiet) {
    fmtVerdict({
      verdict: violations.length === 0 ? 'pass' : 'fail',
      markers: FAMILIES.length,
      files: totals.files,
      occurrences: totals.occurrences,
      baseline_files: baselineFiles.size,
      new: newCount.occurrences,
      stale: staleCount.occurrences,
      violations: violations.length,
      wall: `${wall}s`,
    });
  }
  return {
    code: violations.length === 0 ? 0 : 1,
    ...totals,
    baselineFiles: baselineFiles.size,
    newOccurrences: newCount.occurrences,
    staleOccurrences: staleCount.occurrences,
    violations,
  };
}

// ── self-test controls ────────────────────────────────────────────────────────
const FIXTURE = {
  'README.md': '# fixture\n\nThis mentions vNext in prose, and uses a5sfWidget.\n',
  'docs/legacy-a5sf.md': '# legacy\n\na5sf history lives here.\n',
  'docs/plans/memo/frozen-name-a5sf.md': '# memo\n\nThe memo says `round 7` and names A5SF_KEY.\n',
  'dev/agent-workflow/evidence/a5sf-evidence/note.md': '# evidence\n\nan a5sf new marker in preserved text\n',
  'package.json': '{\n  "name": "marker-fixture",\n  "version": "0.0.0-trial.9"\n}\n',
  'scripts/use-p4t6.mjs': 'export const p4t6Bookings = 1;\n',
};

function gitIn(dir, args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.email=ctl@invalid', '-c', 'user.name=ctl', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

function makeFixture(runRoot) {
  const dir = mkdtempSync(join(runRoot, 'case-'));
  for (const [rel, content] of Object.entries(FIXTURE)) {
    const abs = join(dir, rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content);
  }
  gitIn(dir, ['init', '-q', '-b', 'main']);
  gitIn(dir, ['add', '-A']);
  gitIn(dir, ['commit', '-q', '-m', 'fixture base']);
  return dir;
}

function spawnChecker(args) {
  try {
    const out = execFileSync(process.execPath, [fileURLToPath(import.meta.url), ...args], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { code: 0, out };
  } catch (err) {
    return { code: typeof err.status === 'number' ? err.status : 99, out: `${err.stdout || ''}${err.stderr || ''}` };
  }
}

function control(name, expected, fn) {
  let observed = 'crashed';
  let ok = false;
  try {
    observed = fn();
    ok = observed === expected;
  } catch (err) {
    observed = `crashed: ${(err && err.message) || err}`;
  }
  console.log(`CONTROL ${name} expected=${expected} observed=${observed} ${ok ? 'OK' : 'FAILED'}`);
  return { name, expected, observed, ok };
}

function runSelfTest() {
  const runRoot = mkdtempSync(join(tmpdir(), `dsh-markers-selftest-${process.pid}-`));
  const results = [];
  try {
    const withBaseline = (mutate) => {
      const dir = makeFixture(runRoot);
      const w = spawnChecker(['--write-baseline', '--root', dir, '--allow-growth=control fixture bootstrap']);
      if (w.code !== 0) throw new Error(`fixture baseline failed: ${w.out}`);
      mutate(dir);
      // The gate reads the index (`git ls-files`), i.e. the committed tree:
      // stage the mutation so the fixture models a real change request.
      gitIn(dir, ['add', '-A']);
      return spawnChecker(['--check', '--root', dir]);
    };
    const summarize = (res) => {
      if (res.code === 0) return 'exit0:pass';
      if (res.code === 2) return 'exit2:instrument';
      const codes = [...new Set((res.out.match(/^FAIL ((?:MARKER|BASELINE)_[A-Z_]+)/gm) || []).map((l) => l.slice(5)))];
      return `exit${res.code}:${codes.join('+') || 'no-code'}`;
    };

    results.push(control('POS-1 clean fixture passes the baseline', 'exit0:pass', () => {
      const res = withBaseline(() => {});
      return summarize(res);
    }));

    results.push(control('NEG-1 a new marker in a new path fails', 'exit1:MARKER_NEW', () => {
      const res = withBaseline((dir) => {
        writeFileSync(join(dir, 'docs/new-a5sf-note.md'), '# added after the baseline\n\nnothing here\n');
      });
      const named = res.out.includes('a5sf') && res.out.includes('docs/new-a5sf-note.md');
      return named ? summarize(res) : `${summarize(res)}:unnamed`;
    }));

    results.push(control('NEG-2 a baseline entry no longer on disk fails', 'exit1:MARKER_STALE_BASELINE', () => {
      const res = withBaseline((dir) => {
        rmSync(join(dir, 'docs/legacy-a5sf.md'));
      });
      const named = res.out.includes('docs/legacy-a5sf.md');
      return named ? summarize(res) : `${summarize(res)}:unnamed`;
    }));

    results.push(control('NEG-3 an exempted memo path carrying a new identifier fails', 'exit1:MARKER_NEW', () => {
      const res = withBaseline((dir) => {
        writeFileSync(
          join(dir, 'docs/plans/memo/frozen-name-a5sf.md'),
          `${FIXTURE['docs/plans/memo/frozen-name-a5sf.md']}const A5SF_SMUGGLED_KEY = 1;\n`,
        );
      });
      // The filename is exempt (frozen), the content is not: the new symbol must fire.
      const named = res.out.includes('frozen-name-a5sf.md') && res.out.includes('marker="a5sf"');
      return named ? summarize(res) : `${summarize(res)}:unnamed`;
    }));

    results.push(control('POS-2 a dated historical prose line is allowed', 'exit0:pass', () => {
      const res = withBaseline((dir) => {
        const p = join(dir, 'README.md');
        writeFileSync(p, `${readFileSync(p, 'utf8')}\n2026-12-08: round 77 was retired; vNext is just prose here.\n`);
      });
      return summarize(res);
    }));

    results.push(control('POS-3 a historical path stays exempt even with a new marker', 'exit0:pass', () => {
      const res = withBaseline((dir) => {
        writeFileSync(join(dir, 'dev/agent-workflow/evidence/a5sf-evidence/added.md'), '# added\n\na5sfNewSymbol\n');
      });
      return summarize(res);
    }));

    results.push(control('POS-4 the package.json version field is exempt', 'exit0:pass', () => {
      const res = withBaseline((dir) => {
        const p = join(dir, 'package.json');
        const j = JSON.parse(readFileSync(p, 'utf8'));
        j.version = '0.0.1-trial.10';
        writeFileSync(p, `${JSON.stringify(j, null, 2)}\n`);
      });
      return summarize(res);
    }));

    results.push(control('NEG-4 the same exempt file outside its version field still fails', 'exit1:MARKER_NEW', () => {
      const res = withBaseline((dir) => {
        const p = join(dir, 'package.json');
        const j = JSON.parse(readFileSync(p, 'utf8'));
        j.a5sfField = 1;
        writeFileSync(p, `${JSON.stringify(j, null, 2)}\n`);
      });
      return summarize(res);
    }));

    results.push(control('NEG-5 growth without --allow-growth is refused', 'exit1:BASELINE_GROWTH', () => {
      const dir = makeFixture(runRoot);
      const boot = spawnChecker(['--write-baseline', '--root', dir, '--allow-growth=control fixture bootstrap']);
      if (boot.code !== 0) throw new Error(`fixture baseline failed: ${boot.out}`);
      writeFileSync(join(dir, 'scripts/use-a5sf.mjs'), 'export const a5sfGrowthProbe = 1;\n');
      gitIn(dir, ['add', '-A']);
      return summarize(spawnChecker(['--write-baseline', '--root', dir]));
    }));

    results.push(control('POS-5 shrink passes; growth with a reason is recorded', 'exit0:pass', () => {
      const dir = makeFixture(runRoot);
      const boot = spawnChecker(['--write-baseline', '--root', dir, '--allow-growth=control fixture bootstrap']);
      if (boot.code !== 0) throw new Error(`fixture baseline failed: ${boot.out}`);

      // A shrink (dropping an occurrence) is the normal cleanup edit: no flag required.
      writeFileSync(join(dir, 'docs/legacy-a5sf.md'), '# legacy\n\nhistory lives here.\n');
      gitIn(dir, ['add', '-A']);
      const shrink = spawnChecker(['--write-baseline', '--root', dir]);
      if (shrink.code !== 0) return `shrink-refused:${summarize(shrink)}`;

      // A growth needs a reason, and the reason must land in the baseline itself.
      writeFileSync(join(dir, 'scripts/use-a5sf.mjs'), 'export const a5sfGrowthProbe = 1;\n');
      gitIn(dir, ['add', '-A']);
      const reason = 'control: exercised the growth waiver on a fixture';
      const grow = spawnChecker(['--write-baseline', '--root', dir, `--allow-growth=${reason}`]);
      if (grow.code !== 0) return `growth-refused:${summarize(grow)}`;
      const written = JSON.parse(readFileSync(join(dir, 'dev/engineering/vocabulary-baseline.json'), 'utf8'));
      const waivers = Array.isArray(written.growth_waivers) ? written.growth_waivers : [];
      const last = waivers[waivers.length - 1] || {};
      const recorded = last.reason === reason && /^\d{4}-\d{2}-\d{2}$/.test(String(last.date));
      const visible = grow.out.includes(reason) && /growth=\d+/.test(grow.out);
      return recorded && visible && summarize(grow) === 'exit0:pass' ? 'exit0:pass' : `waiver-missing:${JSON.stringify(last)}`;
    }));
  } finally {
    rmSync(runRoot, { recursive: true, force: true });
  }
  const failed = results.filter((r) => !r.ok).length;
  fmtControlsVerdict({ controls: results.length, failed, passed: results.length - failed });
  return failed === 0 ? 0 : 1;
}

// ── main ──────────────────────────────────────────────────────────────────────
function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`check-temporary-markers: ${err.message}`);
    process.stderr.write(USAGE);
    return 2;
  }
  if (opts.help) {
    process.stdout.write(USAGE);
    return 0;
  }
  if (opts.selfTest) {
    try {
      return runSelfTest();
    } catch (err) {
      console.error(`check-temporary-markers: self-test setup failed: ${(err && err.message) || err}`);
      fmtControlsVerdict({ controls: 0, failed: 1, passed: 0 });
      return 2;
    }
  }
  try {
    return runCheck(opts).code;
  } catch (err) {
    console.error(`check-temporary-markers: REFUSED ${(err && err.message) || err}`);
    fmtVerdict({ verdict: 'refused', reason: String((err && err.message) || err).replace(/\s+/g, '-').slice(0, 120) });
    return 2;
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(main(process.argv.slice(2)));
}
