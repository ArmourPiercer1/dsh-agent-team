#!/usr/bin/env bash
# Probe E (r186-w3): shipped trial-team regression + agent presets.
set -uo pipefail
EV=${EV:?set EV}; B=${B:-http://127.0.0.1:13303}; J=${J:?set J}; H=${H:?set H}
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
trpc() { curl -sS --max-time 60 -b "$J" -H 'content-type: application/json' -X POST "$B/team-remote/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}"; }
rpc() { curl -sS --max-time 60 -b "$J" -H 'content-type: application/json' -X POST "$B/api/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}"; }

WS=$(python3 -c "import json;d=json.load(open('$H/storages/workspace.json'));print(list(d['tables']['workspaces'].values())[0]['path'])")
ESID="session-$(python3 -c 'import uuid;print(uuid.uuid4())')"
echo "$ESID" > "$EV/.e-sid"
trpc team.create 2 "{\"rootSessionId\":\"$ESID\",\"blueprintId\":\"trial-team\",\"blueprintRevision\":4,\"workspace\":\"$WS\"}" > "$EV/E-team-create.json"
trpc team.getProjection 9 "{\"teamSessionId\":\"$ESID\"}" > "$EV/E-projection-initial.json"

# drive the Leader; it must create the worker and delegate; the Officer decides the bash ask
MSG='You are running probe E. Do exactly this, in order: (1) create exactly one worker with team_create_member using template "worker" and label "ProbeWorker"; (2) delegate to that worker a bash task whose command is exactly: echo hello ; (3) do NOT run bash yourself and do not pre-empt the Officer; the ask must be decided by the Officer; (4) after the worker finishes, report the final outcome and the worker output verbatim.'
trpc member.send 9 "$(python3 - "$ESID" "$MSG" <<'PY'
import json,sys
print(json.dumps({"teamSessionId":sys.argv[1],"caller":{"kind":"human","humanId":sys.argv[1]},"requestToken":"e-leader-send-1","recipientInstanceId":"inst-leader","body":sys.argv[2]}))
PY
)" > "$EV/E-leader-send.json"

# poll projection/control until settled; then pull the session records
trpc team.getProjection 9 "{\"teamSessionId\":\"$ESID\"}" > "$EV/E-projection-final.json"
trpc intervention.list 8 "{\"teamSessionId\":\"$ESID\"}" > "$EV/E-interventions-final.json"
rpc session/list '{"_request":{}}' > "$EV/E-session-list.json"
rpc session/events "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$ESID\"}}}" > "$EV/E-events-root.json"

# presets
rpc agentPresets/list '{}' > "$EV/E-agentpresets-list.json"
rpc agentPresets/read '{"agentPreset":"team-standard"}' > "$EV/E-agentpresets-read-team-standard.json"
rpc agentPresets/read '{"agentPreset":"team-cordis"}' > "$EV/E-agentpresets-read-team-cordis.json"
