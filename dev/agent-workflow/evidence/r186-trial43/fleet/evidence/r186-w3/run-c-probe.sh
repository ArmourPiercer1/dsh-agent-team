#!/usr/bin/env bash
# Probe C (r186-w3): ask lane that the ceiling also allows (Fix A).
# The governed member realm is compiled at member creation, not at team.create.
set -uo pipefail
EV=${EV:?set EV}; B=${B:-http://127.0.0.1:13303}; J=${J:?set J}; H=${H:?set H}
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
trpc() { curl -sS --max-time 60 -b "$J" -H 'content-type: application/json' -X POST "$B/team-remote/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}"; }

# load is expected to succeed (C and D are deliberately split fixtures)
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' > "$EV/C-catalog-get.json"

WS=$(python3 -c "import json;d=json.load(open('$H/storages/workspace.json'));print(list(d['tables']['workspaces'].values())[0]['path'])")
CSID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$CSID" > "$EV/.c-sid"
trpc team.create 2 "{\"rootSessionId\":\"$CSID\",\"blueprintId\":\"r186.ask.unenforceable\",\"blueprintRevision\":1,\"workspace\":\"$WS\"}" > "$EV/C-create.json"

# the verdict lives HERE: member creation / first realm compile
trpc member.create 9 "{\"teamSessionId\":\"$CSID\",\"caller\":{\"kind\":\"human\",\"humanId\":\"$CSID\"},\"requestToken\":\"c-member-token-1\",\"delegationTemplateId\":\"worker\",\"payload\":{\"label\":\"Worker\"}}" > "$EV/C03-member-create.json"
trpc intervention.list 8 "{\"teamSessionId\":\"$CSID\"}" > "$EV/C-intervention-list.json"
test -e /work/report.md && echo "FILE EXISTS" > "$EV/C-work-report-exists.txt" || echo "ABSENT" > "$EV/C-work-report-exists.txt"
