#!/usr/bin/env bash
# Probe D (r186-w3): ask lane without request-control in the member envelope (Fix B).
set -uo pipefail
EV=${EV:?set EV}; B=${B:-http://127.0.0.1:13303}; J=${J:?set J}; H=${H:?set H}
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
trpc() { curl -sS --max-time 60 -b "$J" -H 'content-type: application/json' -X POST "$B/team-remote/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}"; }

trpc catalog.list 1 '{}' > "$EV/D-catalog-list.json"
trpc catalog.get 1 '{"blueprintId":"r186.ask.without.control","blueprintRevision":1}' > "$EV/D-catalog-get.json"

WS=$(python3 -c "import json;d=json.load(open('$H/storages/workspace.json'));print(list(d['tables']['workspaces'].values())[0]['path'])")
DSID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$DSID" > "$EV/.d-sid"
trpc team.create 2 "{\"rootSessionId\":\"$DSID\",\"blueprintId\":\"r186.ask.without.control\",\"blueprintRevision\":1,\"workspace\":\"$WS\"}" > "$EV/D-team-create.json"
