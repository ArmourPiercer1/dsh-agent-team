#!/usr/bin/env bash
# Probe A (r188-w4) post-restart: membership / roots / records must survive.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$W/.artifacts/r169/r188-w4/host-2.log" || exit 1
login "$JAR" >/dev/null
SID=$(cat "$EV/A-rootid.txt")
cp "$H/storages/workspace.json" "$EV/A-workspace-after-restart.json"
trpc "$JAR" "$EV/A-listroots-after-restart.json" team.listRoots 3 '{}' > "$EV/A-listroots-after-restart-http.txt"
rpc "$JAR" "$EV/A-session-page-after-restart.json" session/page "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$SID\"},\"throughSeq\":0}}" > "$EV/A-session-page-after-restart-http.txt"
python3 - "$EV" "$SID" <<'PY'
import json,sys
E,S=sys.argv[1],sys.argv[2]
w=json.load(open(E+'/A-workspace-after-restart.json'))['tables']['workspaces']
for k,v in w.items(): print('workspace',k,'sessionIds',v.get('sessionIds'))
l=json.load(open(E+'/A-listroots-after-restart.json'))['result']
print('listRoots ok',l['ok'])
if l['ok']:
    for r in l['value']['data']['roots']:
        if r['rootSessionId']==S: print('root',json.dumps(r))
p=json.load(open(E+'/A-session-page-after-restart.json'))['result']
print('page ok',p['ok'],'records',len(p['value']['records']) if p['ok'] else p.get('error'))
PY
