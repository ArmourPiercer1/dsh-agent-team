#!/usr/bin/env bash
# Probe A (r186-w3): team.create attribution + visibility after host restart.
# Requires a live host on $B with an auth cookie jar $J (see REPORT.md "how to run").
set -uo pipefail
EV=${EV:?set EV to the evidence dir}
B=${B:-http://127.0.0.1:13303}
J=${J:?set J to the cookie jar}
H=${H:?set H to DSH_HOME}
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
trpc() { # trpc <method> <version> <params-json>
  curl -sS --max-time 30 -b "$J" -H 'content-type: application/json' -X POST "$B/team-remote/$1" \
    --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}"
}
rpc() { # rpc <method> <args-json>
  curl -sS --max-time 30 -b "$J" -H 'content-type: application/json' -X POST "$B/api/$1" \
    --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}"
}

cp "$H/storages/workspace.json" "$EV/A-workspace-before.json"
WS=$(python3 -c "import json;d=json.load(open('$H/storages/workspace.json'));print(list(d['tables']['workspaces'].values())[0]['path'])")
SID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$SID" > "$EV/.a-sid"

# 3. team.create v2 with the registered workspace path (id minted client-side; no session/create)
trpc team.create 2 "{\"rootSessionId\":\"$SID\",\"blueprintId\":\"trial-team\",\"blueprintRevision\":4,\"workspace\":\"$WS\"}" > "$EV/A-create.json"

# 4. immediate workspace.json read
cp "$H/storages/workspace.json" "$EV/A-workspace-after-create.json"
# 5. listRoots v3
trpc team.listRoots 3 '{}' > "$EV/A-listroots-before-restart.json"
# 6. session/events (session/events requires {"request":{"address":...}})
rpc session/events "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$SID\"}}}" > "$EV/A-events-before-restart.json"

# 7. restart the host out of band (kill process group, boot again, re-login with the new token),
#    then repeat 4/5/6:
# cp "$H/storages/workspace.json" "$EV/A-workspace-after-restart.json"
# trpc team.listRoots 3 '{}' > "$EV/A-listroots-after-restart.json"
# rpc session/events "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$SID\"}}}" > "$EV/A-events-after-restart.json"
