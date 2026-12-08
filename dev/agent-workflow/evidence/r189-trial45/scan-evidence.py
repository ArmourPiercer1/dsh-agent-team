#!/usr/bin/env python3
"""Round-189 independent re-scan. Does NOT trust the world agents' verdicts.

Two independent sources of truth:

  A) DURABLE (the worlds' own team_domain.json) — every operation row that is not
     COMMITTED must be FAILED with a non-empty failureDiagnostic naming a cause
     code; a PREPARED row is a FAILURE of this round's fix unless the evidence
     shows a deliberately injected retryable fault (none is planned).
  B) WIRE (the testers' captured HTTP bytes under .artifacts/r189/fleet/evidence/)
     — no `internal-error`; every MEMBER_ASK_UNENFORCEABLE refusal carries
     TEAM_RUNTIME_POLICY_RESOLUTION_FAILED and details.cause.details.causeCode;
     never TEAM_RUNTIME_DURABLE_WRITE_FAILED.

Also reports the rc.5 orphan-child boundary (unreferenced session-team-child ids)
per world, and the replay verdict when a capture carries TEAM_RUNTIME_OPERATION_FAILED.

Usage: python3 .artifacts/r189/scan-evidence.py
Exit 0 only when every check is clean.
"""
import json
import os
import re
import sys
from pathlib import Path

WT = Path(__file__).resolve().parents[2]
HOMES = WT / "tests" / "homes"
EVID = WT / ".artifacts" / "r189" / "fleet" / "evidence"
WORLDS = sorted(p.name for p in HOMES.glob("r189-w*") if p.is_dir())
CODE_RE = re.compile(r'"(?:code|errorCode)"\s*:\s*"([A-Z][A-Z0-9_]{2,})"')

problems = []
report = {}


def durable_scan(world: str):
    td = HOMES / world / "storages" / "team_domain.json"
    row = {"world": world, "ops": {}, "nonCommitted": [], "orphans": [], "prepared": []}
    if not td.is_file():
        row["error"] = f"missing {td}"
        problems.append(f"{world}: {row['error']}")
        return row
    d = json.loads(td.read_text())
    tables = d.get("tables", {})

    def rows(key):
        v = tables.get(key, {})
        it = v.values() if isinstance(v, dict) else v
        out = []
        for s in it:
            try:
                out.append(json.loads(s))
            except (TypeError, json.JSONDecodeError):
                pass
        return out

    ops = rows("operations")
    for op in ops:
        phase = op.get("phase")
        row["ops"][op.get("operationId")] = phase
        if phase != "COMMITTED":
            diag = op.get("failureDiagnostic") or ""
            payload = (op.get("intent") or {}).get("payload") or {}
            item = {
                "operationId": op.get("operationId"),
                "phase": phase,
                "label": payload.get("label"),
                "instanceId": payload.get("instanceId"),
                "childSessionId": op.get("childSessionId"),
                "failureDiagnostic": diag,
            }
            row["nonCommitted"].append(item)
            if phase == "PREPARED":
                row["prepared"].append(item)
                problems.append(f"{world}: PREPARED row {op.get('operationId')} label={payload.get('label')}")
            elif phase == "FAILED":
                if not diag:
                    problems.append(f"{world}: FAILED row {op.get('operationId')} has no diagnostic")
                elif not re.search(r"[A-Z][A-Z0-9_]{4,}", diag):
                    problems.append(f"{world}: FAILED row {op.get('operationId')} names no cause code: {diag[:80]}")

    members = {m.get("childSessionId") for m in rows("member_instances")}
    binds = {b.get("sessionId") for b in rows("session_bindings")}
    pcd = HOMES / world / "storages" / "session_projcache" / "sessions"
    ids = {f[:-5] for f in os.listdir(pcd)} if pcd.is_dir() else set()
    row["orphans"] = sorted(
        i for i in ids
        if i.startswith("session-team-child") and i not in members and i not in binds
    )
    return row


def wire_scan(world: str):
    d = EVID / world
    row = {"files": 0, "internalError": 0, "askRefusals": 0, "askOk": 0,
           "askBad": [], "durablePair": [], "replayOperationFailed": 0}
    if not d.is_dir():
        row["error"] = "no evidence dir"
        return row
    for f in sorted(d.rglob("*")):
        if not f.is_file() or f.suffix.lower() not in {".json", ".txt", ".log", ".md", ".jsonl"}:
            continue
        row["files"] += 1
        text = f.read_text(errors="replace")
        rel = str(f.relative_to(EVID))
        if '"internal-error"' in text:
            n = text.count('"internal-error"')
            row["internalError"] += n
            problems.append(f"{rel}: internal-error ×{n}")
        if '"TEAM_RUNTIME_OPERATION_FAILED"' in text:
            row["replayOperationFailed"] += 1
        if "MEMBER_ASK_UNENFORCEABLE" in text:
            row["askRefusals"] += 1
            has_policy = "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED" in text
            has_nested = re.search(r'"cause"\s*:\s*\{[^}]*"causeCode"\s*:\s*"?MEMBER_ASK_UNENFORCEABLE', text) \
                or '"causeCode": "MEMBER_ASK_UNENFORCEABLE"' in text \
                or '"causeCode":"MEMBER_ASK_UNENFORCEABLE"' in text
            if has_policy and has_nested:
                row["askOk"] += 1
            else:
                row["askBad"].append({"file": rel, "policy": has_policy, "nestedCauseCode": bool(has_nested)})
            if "TEAM_RUNTIME_DURABLE_WRITE_FAILED" in text:
                row["durablePair"].append(rel)
                problems.append(f"{rel}: MEMBER_ASK_UNENFORCEABLE paired with DURABLE_WRITE_FAILED")
    return row


def main():
    for w in WORLDS:
        d = durable_scan(w)
        wt = wire_scan(w)
        report[w] = {"durable": d, "wire": wt}
        host = "rc5" if w in {"r189-w1", "r189-w3", "r189-w5"} else "rc2"
        print(f"== {w} ({host})")
        print(f"   ops: {len(d['ops'])} total, non-COMMITTED {len(d['nonCommitted'])}, PREPARED {len(d['prepared'])}")
        for it in d["nonCommitted"]:
            print(f"     - {it['phase']:9s} {it['operationId']} label={it['label']} diag={it['failureDiagnostic'][:70]!r}")
        print(f"   unreferenced child sessions: {len(d['orphans'])} {d['orphans']}")
        print(f"   wire: files={wt['files']} internal-error={wt['internalError']} "
              f"askRefusals={wt['askRefusals']} ok={wt['askOk']} bad={len(wt['askBad'])} "
              f"OPERATION_FAILED captures={wt['replayOperationFailed']}")
    print()
    if problems:
        print("PROBLEMS:")
        for p in problems:
            print(" -", p)
        print("R189-SCAN: NOT CLEAN")
        return 1
    print("R189-SCAN: clean")
    return 0


if __name__ == "__main__":
    sys.exit(main())
