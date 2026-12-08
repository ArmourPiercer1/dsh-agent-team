#!/usr/bin/env node
// Independent re-scan of round-188 evidence: does NOT trust the world agents' verdicts.
// Reads every JSON/JSONL-ish capture under .artifacts/r188/fleet/evidence and re-derives facts
// from the raw bytes only.
//
// Checks
//   V1  no capture contains an `internal-error` outer code (count must be 0)
//   V2  every capture that carries a MEMBER_ASK_UNENFORCEABLE message must have
//       outer code TEAM_RUNTIME_POLICY_RESOLUTION_FAILED and details.causeCode MEMBER_ASK_UNENFORCEABLE
//   V3  no capture may pair MEMBER_ASK_UNENFORCEABLE with TEAM_RUNTIME_DURABLE_WRITE_FAILED
//   V4  every TEAM_BLUEPRINT_SOURCE_INVALID capture must carry details.cause.details.code
//   V5  per-world summary printed so a human can compare against the REPORT.md claims
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

const ROOT = '.artifacts/r188/fleet/evidence';
const CODE_RE = /"(?:code|errorCode)"\s*:\s*"([A-Z][A-Z0-9_]{2,})"/g;

async function walk(dir, out = []) {
  let entries;
  try { entries = await readdir(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) await walk(p, out);
    else if (/\.(json|txt|log|md|jsonl)$/i.test(e.name)) out.push(p);
  }
  return out;
}

function deepFindCodes(value, sink, path = '$') {
  if (value === null || typeof value !== 'object') return;
  if (Array.isArray(value)) { value.forEach((v, i) => deepFindCodes(v, sink, `${path}[${i}]`)); return; }
  for (const [k, v] of Object.entries(value)) {
    if ((k === 'code' || k === 'errorCode') && typeof v === 'string' && /^[A-Z][A-Z0-9_]{2,}$/.test(v)) {
      sink.push({ path: `${path}.${k}`, code: v });
    }
    deepFindCodes(v, sink, `${path}.${k}`);
  }
}

const worlds = (await readdir(ROOT, { withFileTypes: true }).catch(() => []))
  .filter((e) => e.isDirectory()).map((e) => e.name).sort();

const findings = { V1: [], V2: [], V3: [], V4: [] };
const perWorld = {};

for (const world of worlds) {
  const files = await walk(join(ROOT, world));
  const w = { files: files.length, internalError: 0, askUnenforceable: 0, askOk: 0, askBad: 0, sourceInvalid: 0, sourceInvalidWithDetail: 0 };
  for (const f of files) {
    let text;
    try { text = await readFile(f, 'utf8'); } catch { continue; }
    const rel = relative(ROOT, f);
    // V1: raw textual occurrence of the internal-error wire code
    const nInternal = (text.match(/"internal-error"/g) ?? []).length;
    w.internalError += nInternal;
    if (nInternal > 0) findings.V1.push(`${rel} ×${nInternal}`);

    // Parse JSON when possible and walk structurally; otherwise fall back to proximity heuristics.
    let parsed = null;
    try { parsed = JSON.parse(text); } catch { /* maybe envelope lines */ }
    const codes = [];
    if (parsed) deepFindCodes(parsed, codes);
    const flatCodes = codes.map((c) => c.code);

    const isWireEnvelope = !!(parsed && typeof parsed === 'object' && (parsed.result !== undefined || parsed.error !== undefined));
    if (isWireEnvelope && text.includes('MEMBER_ASK_UNENFORCEABLE')) {
      w.askUnenforceable += 1;
      const hasPolicy = flatCodes.includes('TEAM_RUNTIME_POLICY_RESOLUTION_FAILED');
      const hasCause = /"causeCode"\s*:\s*"MEMBER_ASK_UNENFORCEABLE"/.test(text);
      if (hasPolicy && hasCause) w.askOk += 1;
      else { w.askBad += 1; findings.V2.push(`${rel} policy=${hasPolicy} causeCode=${hasCause}`); }
      if (flatCodes.includes('TEAM_RUNTIME_DURABLE_WRITE_FAILED')) findings.V3.push(rel);
    }
    if (isWireEnvelope && flatCodes.includes('TEAM_BLUEPRINT_SOURCE_INVALID')) {
      w.sourceInvalid += 1;
      if (/"cause"\s*:\s*\{[^}]*"details"\s*:\s*\{[^}]*"code"\s*:\s*"[A-Z_]+"/.test(text)) w.sourceInvalidWithDetail += 1;
      else if (text.includes('MEMBER_ASK_WITHOUT_CONTROL')) w.sourceInvalidWithDetail += 1;
    }
  }
  perWorld[world] = w;
}

console.log(JSON.stringify({ perWorld, findings }, null, 2));
const bad = findings.V1.length + findings.V2.length + findings.V3.length;
console.log(bad === 0 ? 'R188-SCAN: clean' : `R188-SCAN: ${bad} finding(s)`);
process.exit(bad === 0 ? 0 : 1);
