#!/usr/bin/env node
// verify-core-spec — is `docs/design/06-core-design-specification.md` still the text that
// the change ledger says it is, and does every registered conflict still point at a real line?
//
// WHY THIS EXISTS. `06` is the sole authority for product form and function (T14 #1–#3 in
// `04-decision-register.md`), and the authority rule in `AGENTS.md` is "the last decision
// wins" — which means the FIRST requirement on this volume is knowing which bytes the last
// decision actually ruled on. Git history answers "who changed what when" only for people
// who go looking; it does not answer "is the text I am reading the text that was approved".
// So the ledger (`dev/engineering/core-spec-control.md`) carries a `sha256` per revision and
// this gate makes an unrecorded byte change red instead of invisible.
//
// WHAT IS GRADED (all blocking):
//   CORE_SPEC_MISSING      `06` or the ledger is absent — authority with no text, or text
//                          with no ledger, is not a pass with a caveat.
//   LEDGER_NO_REVISION     §2 has no revision row, so nothing was ever recorded.
//   LEDGER_REV_SEQUENCE    revisions are not R1..Rn with no gap and no reuse. A gap means a
//                          revision was deleted; a repeat means two edits share one id and
//                          "which bytes did R4 approve" stops having an answer.
//   LEDGER_BAD_DATE        a revision or conflict date is not `YYYY-MM-DD`.
//   LEDGER_BAD_DIGEST      a digest cell is not 64 lowercase hex.
//   LEDGER_DIGEST_STALE    the newest revision's digest differs from the bytes on disk. This
//                          is the whole point: edit the text, record the edit, or both.
//   CONFLICT_SEQUENCE      conflict ids are not C1..Cn without gaps.
//   CONFLICT_BAD_VERDICT   判定 is outside the closed set {矛盾, 中心更弱, 中心更强, 对象挂错}.
//   CONFLICT_BAD_STATUS    status is outside {OPEN, 已排期, 已修, 已裁决}.
//   CONFLICT_NO_DISPOSITION 处置 is empty — a conflict that names no adjustment is a note,
//                          not a registration, and T14 #2 requires the adjustment.
//   CONFLICT_ANCHOR_*      a `对方位置` cell cites a path that does not exist, a line past
//                          end-of-file, or an inverted range. A conflict registered against
//                          a line that moved is the failure mode `verify-design-anchors`
//                          documents for citations, one turn nastier: the registration is
//                          what schedules the fix.
//
// WHAT IS NOT GRADED. Whether the conflicts registered are ALL the conflicts — that is a
// scanning-coverage question, and the ledger's §4 states its method and its bounds. Whether
// a 判定 is correct: that is an owner/ruling judgment, and the closed set exists so it cannot
// hide in free text. Exit 0 with `open=N` means "N conflicts are registered and unresolved",
// never "the design set is clean".
import { existsSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = 'docs/design/06-core-design-specification.md';
const LEDGER = 'dev/engineering/core-spec-control.md';
const VERDICTS = ['矛盾', '中心更弱', '中心更强', '对象挂错'];
const STATUSES = ['OPEN', '已排期', '已修', '已裁决'];
const args = process.argv.slice(2);
const rootArg = args.indexOf('--root');
const root = rootArg === -1 ? ROOT : resolve(args[rootArg + 1]);
const findings = [];

const read = (rel) => (existsSync(join(root, rel)) ? readFileSync(join(root, rel), 'utf8') : null);

/** Cells of one markdown table row, trimmed, backticks kept (anchor parsing strips them). */
const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** `## 2 修订记录` → rows until the next `## `. Level-3 headings inside a section are fine. */
function section(text, heading) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## ') && l.includes(heading));
  if (start === -1) return [];
  const out = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    if (/^## /.test(lines[i])) break;
    out.push(lines[i]);
  }
  return out;
}

const tableRows = (lines) => lines.filter((l) => /^\|\s*[^-\s|]/.test(l) && cells(l).length >= 3 && !/^\|\s*-+/.test(l) && !/^\|\s*修订\s*\|/.test(l) && !/^\|\s*id\s*\|/.test(l));

function checkAnchor(cell, where) {
  // Strip the wrapping backticks per citation; a cell may hold several `a.md:1-2` spans.
  for (const m of cell.matchAll(/`?([A-Za-z0-9_][\w./-]*\.(?:md|mjs|ts|tsx|js|json|yaml|yml)):(\d+)(?:-(\d+))?`?/g)) {
    const [, rel, from, to] = m;
    const abs = join(root, rel);
    if (!existsSync(abs)) {
      findings.push({ code: 'CONFLICT_ANCHOR_FILE', detail: `${where}: cites ${rel}, which does not exist` });
      continue;
    }
    const total = readFileSync(abs, 'utf8').split(/\r?\n/).length;
    const a = Number(from);
    const b = to ? Number(to) : a;
    if (a < 1 || b < 1 || b < a || b > total) {
      findings.push({ code: 'CONFLICT_ANCHOR_RANGE', detail: `${where}: cites ${rel}:${from}${to ? `-${to}` : ''} but the file has ${total} lines` });
    }
  }
}

const spec = read(SPEC);
const ledger = read(LEDGER);
if (!spec || !ledger) {
  for (const [rel, text] of [[SPEC, spec], [LEDGER, ledger]]) {
    if (!text) findings.push({ code: 'CORE_SPEC_MISSING', detail: `${rel} is absent` });
  }
} else {
  const digest = createHash('sha256').update(spec).digest('hex');
  const revs = tableRows(section(ledger, '2 修订记录')).map(cells);
  if (!revs.length) findings.push({ code: 'LEDGER_NO_REVISION', detail: `${LEDGER} §2 has no revision row, so no revision of ${SPEC} was ever recorded` });
  revs.forEach((c, i) => {
    const where = `${LEDGER} §2 row ${i + 1}`;
    if (c[0] !== `R${i + 1}`) findings.push({ code: 'LEDGER_REV_SEQUENCE', detail: `${where}: revision id is ${c[0]}, expected R${i + 1} (ids are consecutive and never reused)` });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c[1])) findings.push({ code: 'LEDGER_BAD_DATE', detail: `${where}: date ${c[1]} is not YYYY-MM-DD` });
    if (!/^[0-9a-f]{64}$/.test(c[4])) findings.push({ code: 'LEDGER_BAD_DIGEST', detail: `${where}: digest is not 64 lowercase hex` });
  });
  if (revs.length) {
    const last = revs[revs.length - 1];
    if (last[4] !== digest) {
      findings.push({ code: 'LEDGER_DIGEST_STALE', detail: `${SPEC} hashes ${digest} but the newest revision (${last[0]}) recorded ${last[4]} — record this change as R${revs.length + 1} or revert it` });
    }
  }
  const conflicts = tableRows(section(ledger, '3 冲突登记')).map(cells);
  conflicts.forEach((c, i) => {
    const where = `${LEDGER} §3 ${c[0] || `row ${i + 1}`}`;
    if (c[0] !== `C${i + 1}`) findings.push({ code: 'CONFLICT_SEQUENCE', detail: `${where}: conflict id is ${c[0]}, expected C${i + 1}` });
    if (!VERDICTS.includes(c[4])) findings.push({ code: 'CONFLICT_BAD_VERDICT', detail: `${where}: 判定 ${c[4]} is outside ${VERDICTS.join(' / ')}` });
    if (!STATUSES.includes(c[6])) findings.push({ code: 'CONFLICT_BAD_STATUS', detail: `${where}: 状态 ${c[6]} is outside ${STATUSES.join(' / ')}` });
    if (!c[5] || c[5].length < 8) findings.push({ code: 'CONFLICT_NO_DISPOSITION', detail: `${where}: 处置 is empty; a registered conflict must name the adjustment it schedules` });
    checkAnchor(c[2], where);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(c[7] || '')) findings.push({ code: 'LEDGER_BAD_DATE', detail: `${where}: 登记日期 ${c[7]} is not YYYY-MM-DD` });
  });
  var revCount = revs.length;
  var conflictCount = conflicts.length;
  var openCount = conflicts.filter((c) => c[6] === 'OPEN' || c[6] === '已排期').length;
}

for (const f of findings) console.log(`FAIL ${f.code} ${f.detail}`);
console.log(`DSH-CORE-SPEC-VERDICT verdict=${findings.length ? 'fail' : 'pass'} rev=${revCount || 0} conflicts=${conflictCount || 0} open=${openCount || 0}`);
process.exit(findings.length ? 1 : 0);
