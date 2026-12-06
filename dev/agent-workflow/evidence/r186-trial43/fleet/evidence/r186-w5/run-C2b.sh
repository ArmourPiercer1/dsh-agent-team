#!/usr/bin/env bash
set -u
cd "$(dirname "$0")"
. ./lib.sh
login || exit 1
CROOT=session-4f03673d-52a1-4a8f-9aae-783594729e13
trpc 9 team.getProjection "{\"teamSessionId\":\"$CROOT\"}" > "$EVID/C03-projection-after.json" 2>&1
echo "--- projection ---"
python3 - "$EVID/C03-projection-after.json" <<'PY'
import json,sys
raw=open(sys.argv[1]).read().rsplit("\nHTTP=",1)[0]
d=json.loads(raw); r=d["result"]
if not r.get("ok"): print("ERR", json.dumps(r.get("error"))[:400]); raise SystemExit
p=r["value"]["data"]["projection"]
print("members:", [(m["instanceId"],m["templateId"],m["label"],m.get("lifecycle")) for m in p.get("members",[])])
print("ledger:", json.dumps(p.get("ledger")))
print("generation:", p.get("durableGeneration"), "policyState:", p["root"].get("policyState"), "admission:", p["root"].get("admission"))
PY
trpc 8 intervention.list "{\"teamSessionId\":\"$CROOT\"}" > "$EVID/C03-intervention-list.json" 2>&1
echo "--- intervention ---"; head -c 700 "$EVID/C03-intervention-list.json"; echo
rpc team.listRoots '{}' > "$EVID/C03-list-roots.json" 2>&1
echo "--- listRoots (roots only) ---"
python3 - "$EVID/C03-list-roots.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]).read().rsplit("\nHTTP=",1)[0]); r=d["result"]
v=r.get("value",{}).get("data",r.get("value",{}))
roots=v.get("roots",v if isinstance(v,list) else [])
print(json.dumps([{k:x.get(k) for k in ("sessionId","defaultWorkspace","memberCount","bound") if k in x} for x in roots],indent=1)[:1200])
PY
echo "--- /work/report.md on disk? ---"
ls -la "$H/trial-workspace/work" 2>&1 | head -5
find "$H/trial-workspace" -name 'report.md' 2>/dev/null
echo "--- child session /team-remote? (skip) ---"
