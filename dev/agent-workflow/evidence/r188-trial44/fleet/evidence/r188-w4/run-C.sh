#!/usr/bin/env bash
# Probe C (r188-w4): unenforceable ask lane must arrive as a POLICY rejection at team.create.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$W/.artifacts/r169/r188-w4/host-2.log" || exit 1
login "$JAR" >/dev/null
WS=$(ws_path)
CSID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$CSID" > "$EV/C-rootid.txt"

trpc "$JAR" "$EV/C-catalog-list.json" catalog.list 1 '{}' > "$EV/C-catalog-list-http.txt"
trpc "$JAR" "$EV/C-catalog-get.json" catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' > "$EV/C-catalog-get-http.txt"

python3 - "$EV/C-create-params.json" "$CSID" "$WS" <<'PY'
import json,sys
json.dump({"rootSessionId":sys.argv[2],"blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":sys.argv[3]},open(sys.argv[1],'w'),indent=2)
PY
trpc "$JAR" "$EV/C-create.json" team.create 2 "$(cat "$EV/C-create-params.json")" > "$EV/C-create-http.txt"

# immediately after the rejection: no pending approval may be left mid-air
trpc "$JAR" "$EV/C-intervention-list.json" intervention.list 8 "{\"teamSessionId\":\"$CSID\"}" > "$EV/C-intervention-list-http.txt"
trpc "$JAR" "$EV/C-projection.json" team.getProjection 9 "{\"teamSessionId\":\"$CSID\"}" > "$EV/C-projection-http.txt"
trpc "$JAR" "$EV/C-listroots-after.json" team.listRoots 3 '{}' > "$EV/C-listroots-after-http.txt"
test -e /work/report.md && echo EXISTS > "$EV/C-work-report-exists.txt" || echo ABSENT > "$EV/C-work-report-exists.txt"

# durable storage rows that mention this rejected root (raw copy)
cp "$H/storages/team_domain.json" "$EV/C-team-domain-after.json"
python3 - "$EV" "$CSID" <<'PY'
import json,sys
E,S=sys.argv[1],sys.argv[2]
c=json.load(open(E+'/C-create.json'))['result']
print('C create ok=',c.get('ok'))
print('C create error=',json.dumps(c.get('error'),ensure_ascii=False)[:1400])
for f in ['C-intervention-list.json','C-projection.json']:
    r=json.load(open(E+'/'+f))['result']
    print(f,'ok=',r.get('ok'),json.dumps(r.get('value',r.get('error')),ensure_ascii=False)[:700])
print('report.md',open(E+'/C-work-report-exists.txt').read().strip())
d=json.load(open(E+'/C-team-domain-after.json'))['tables']
hits={k:[kk for kk in d[k] if S in kk or S in str(d[k][kk])] for k in d}
print('domain rows mentioning root:',json.dumps(hits,ensure_ascii=False)[:1000])
PY
