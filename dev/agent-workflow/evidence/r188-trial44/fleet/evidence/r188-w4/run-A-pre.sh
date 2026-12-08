#!/usr/bin/env bash
# Probe A (r188-w4) pre-restart: create team with client-minted root, read ownership.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
. "$(dirname "$0")/lib.sh"
load_token "$W/.artifacts/r169/r188-w4/host-1.log" || exit 1
login "$JAR" >/dev/null

cp "$H/storages/workspace.json" "$EV/A0-workspace-before.json"
WS=$(ws_path)
SID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$SID" > "$EV/A-rootid.txt"
python3 - "$EV/A-create-params.json" "$SID" "$WS" <<'PY'
import json,sys
json.dump({"rootSessionId":sys.argv[2],"blueprintId":"trial-team","blueprintRevision":4,"workspace":sys.argv[3]},open(sys.argv[1],'w'),indent=2)
PY
trpc "$JAR" "$EV/A-create.json" team.create 2 "$(cat "$EV/A-create-params.json")" > "$EV/A-create-http.txt"
cp "$H/storages/workspace.json" "$EV/A-workspace-immediately-after.json"
trpc "$JAR" "$EV/A-listroots-before-restart.json" team.listRoots 3 '{}' > "$EV/A-listroots-before-restart-http.txt"
rpc "$JAR" "$EV/A-session-page-before-restart.json" session/page "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$SID\"},\"throughSeq\":0}}" > "$EV/A-session-page-before-restart-http.txt"
rpc "$JAR" "$EV/A-session-events-404.http" session/events "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$SID\"},\"throughSeq\":0}}" > "$EV/A-session-events-http.txt"
echo "SID=$SID WS=$WS"
python3 - "$EV/A-create.json" "$EV/A-workspace-immediately-after.json" "$EV/A-listroots-before-restart.json" <<'PY'
import json,sys
c=json.load(open(sys.argv[1]))['result']
print('create ok=',c.get('ok'))
if not c.get('ok'): print(json.dumps(c.get('error'))[:1200])
w=json.load(open(sys.argv[2]))['tables']['workspaces']
for k,v in w.items(): print('workspace',k,'sessionIds',v.get('sessionIds'))
l=json.load(open(sys.argv[3]))['result']
print('listRoots ok=',l.get('ok'))
PY
