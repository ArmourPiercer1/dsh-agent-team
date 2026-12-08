#!/usr/bin/env bash
# Probe C continuation: member.create on the r186.ask.unenforceable team root, then ask it to write /work/report.md
set -u
cd "$(dirname "$0")"
. ./lib.sh
login || exit 1
CROOT=session-4f03673d-52a1-4a8f-9aae-783594729e13
RTOK="req-c03-$(date +%s)-$RANDOM"
mkdir -p "$EVID"
trpc 9 member.create "{\"caller\":{\"kind\":\"human\",\"humanId\":\"team-root\"},\"delegationTemplateId\":\"worker\",\"payload\":{\"label\":\"c03-bash\",\"workspace\":\"$H/trial-workspace\"},\"requestToken\":\"$RTOK\",\"teamSessionId\":\"$CROOT\"}" > "$EVID/C03-member-create.json" 2>&1
./raw-http.sh C03-member-create.json "$EVID/C03-member-create.http" 2>/dev/null || true
python3 - "$EVID/C03-member-create.json" <<'PY'
import json,sys
raw=open(sys.argv[1]).read().rsplit("\nHTTP=",1)[0]
try:
    d=json.loads(raw)
except Exception as e:
    print("PARSE-FAIL", e); sys.exit(0)
r=d.get("result",{})
print("ok=",r.get("ok"))
if r.get("ok") is False:
    print("error.code=",r.get("error",{}).get("code"))
    print("error.message=",r.get("error",{}).get("message"))
    print("error.details=",json.dumps(r.get("error",{}).get("details"),indent=1)[:1500])
else:
    v=r.get("value",{})
    print("value=",json.dumps(v,indent=1)[:1500])
PY
