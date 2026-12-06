#!/usr/bin/env bash
# Probe B (r186-w3): a RUNNING member receives the [team-perm-changed] notice.
# Shapes below are the ones that actually worked on rc.5 / plugin 0.3.0-trial.43.
set -uo pipefail
EV=${EV:?set EV}; B=${B:-http://127.0.0.1:13303}; J=${J:?set J}; SID=${SID:?set SID}
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
trpc() { curl -sS --max-time 30 -b "$J" -H 'content-type: application/json' -X POST "$B/team-remote/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}"; }
rpc() { curl -sS --max-time 30 -b "$J" -H 'content-type: application/json' -X POST "$B/api/$1" \
  --data "{\"type\":\"client-request\",\"rpcId\":\"rpc-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}"; }
CALLER="{\"kind\":\"human\",\"humanId\":\"$SID\"}"

# create worker; response carries instanceId + childSessionId
trpc member.create 9 "{\"teamSessionId\":\"$SID\",\"caller\":$CALLER,\"requestToken\":\"probe-b-create-1\",\"delegationTemplateId\":\"worker\",\"payload\":{\"label\":\"Worker\"}}" > "$EV/B-member-create.json"

# hold the member RUNNING with a long, tool-legal turn (bash is ask lane here, so it stays in a turn)
trpc member.send 9 "{\"teamSessionId\":\"$SID\",\"caller\":$CALLER,\"requestToken\":\"probe-b-send-1\",\"recipientInstanceId\":\"INSTANCE_ID\",\"body\":\"Run this exact bash command and nothing else: sleep 90. Then report the exit code.\"}" > "$EV/B-send-long.json"

# mutation (v7). First attempt returns {"changed":false,"reason":"mutation-proposal-pending"}.
MID=$(python3 -c 'import uuid;print(uuid.uuid4())')
BODY="{\"teamSessionId\":\"$SID\",\"memberInstanceId\":\"INSTANCE_ID\",\"kind\":\"grant_instance\",\"mutationId\":\"$MID\",\"reason\":\"probe B\",\"actor\":{\"kind\":\"human\"},\"rules\":[{\"operationClass\":\"bash\",\"matcher\":{\"kind\":\"exec\",\"intent\":{\"tool\":\"bash\",\"command\":\"echo probe\"}},\"effect\":\"allow\"}]}"
trpc override.mutatePermission 7 "$BODY" > "$EV/B-mutate-1.json"

# approve the envelope-mutation case (field is `note`, NOT `reason`)
trpc intervention.list 8 "{\"teamSessionId\":\"$SID\"}" > "$EV/B-intervention-list-2.json"
trpc intervention.act 8 "{\"teamSessionId\":\"$SID\",\"interventionId\":\"INT-CASE-ID\",\"action\":\"allow\",\"note\":\"probe B allow\"}" > "$EV/B-intervention-act.json"

# re-send the SAME mutation: {"changed":true}
trpc override.mutatePermission 7 "$BODY" > "$EV/B-mutate-2.json"
# record running at the moment of changed:true
rpc session/list '{"_request":{}}' > "$EV/B-session-list-at-change.json"

# worker records: subagent address is refused (subagent/unauthorized); session address works
rpc session/events "{\"request\":{\"address\":{\"kind\":\"subagent\",\"parentSessionId\":\"$SID\",\"childSessionId\":\"CHILD\",\"mode\":\"continuable\"}}}" > "$EV/B-events-subagent-address.json"
rpc session/events "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"CHILD\"}}}" > "$EV/B-events-worker-after-change.json"
