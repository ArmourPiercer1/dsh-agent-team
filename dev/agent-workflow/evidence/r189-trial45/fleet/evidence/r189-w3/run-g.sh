#!/usr/bin/env bash
# Probe G — does the badge data source stay stale ("running") after the work is done?
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
TEAM=$(sed -E 's/minted=//' "$HERE/A-session.txt")
MID=$(grep '^worker=' "$HERE/E-worker-ids.txt" | cut -d= -f2)
CHILD=$(jq -r --arg m "$MID" 'select(.instanceId==$m)|.sessionId' "$HERE/E-bindings.json")
DOMAIN=$HOME_DIR/storages/team_domain.json
# 1) wait until the last delegated bash task is really finished
for i in $(seq 1 24); do
  trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/G-proj-wait.json" >/dev/null
  st=$(jq -r --arg m "$MID" '.result.value.data.projection.members[]|select(.instanceId==$m)|.lifecycle' "$HERE/G-proj-wait.json")
  api session/page "$(jq -cn --arg c "$CHILD" '{request:{address:{kind:"session",sessionId:$c},limit:400}}')" "$HERE/G-worker-wait.json" >/dev/null
  done90=$(jq -r '[.result.value.records[]|select(.type=="event" and ((.event.data|tostring)|test("done-90")))]|length' "$HERE/G-worker-wait.json")
  turnend=$(jq -r '[.result.value.records[]|select(.type=="event" and .event.type=="turn/end")]|length' "$HERE/G-worker-wait.json")
  echo "wait $i worker=$st done90=$done90 turnends=$turnend"
  [[ "$st" == "SETTLED" && "$done90" -ge 1 && "$turnend" -ge 2 ]] && break
  sleep 10
done
# 2) six samples, 10s apart
: > "$HERE/G-samples.txt"
for i in 1 2 3 4 5 6; do
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/G-proj-$i.json" >/dev/null
  api session/list '{"_request":{}}' "$HERE/G-sessions-$i.json" >/dev/null
  trpc team.listRoots 3 '{}' "$HERE/G-roots-$i.json" >/dev/null
  ops=$(jq -r --arg s "$TEAM" '[ .tables.operations // {} | to_entries[] | .value | fromjson | select(.intent.payload.rootSessionId==$s) | {operationId,phase,label:.intent.payload.label} ] | tojson' "$DOMAIN" 2>/dev/null)
  proj=$(jq -c --arg ts "$ts" --arg i "$i" '{ts:$ts,sample:($i|tonumber),
      members:[.result.value.data.projection.members[]|{instanceId,label,templateId,lifecycle,residency:.liveActivity.residency,lastActivityAt:.liveActivity.lastActivityAt}],
      generation:.result.value.data.projection.generation,
      ledgerSequence:.result.value.data.projection.ledger.latestSequence}' "$HERE/G-proj-$i.json")
  sess=$(jq -c '{ok:.result.ok,running:[.result.value.items[]|select(.running==true)|.sessionId],all:[.result.value.items[]|{sessionId,running}]}' "$HERE/G-sessions-$i.json")
  roots=$(jq -c '{roots:[.result.value.data.roots[]|{rootSessionId,live,memberCount}]}' "$HERE/G-roots-$i.json")
  printf '%s\n' "$proj" >> "$HERE/G-samples.txt"
  printf '  sessions %s\n  roots %s\n  ops %s\n' "$sess" "$roots" "$ops" >> "$HERE/G-samples.txt"
  [ "$i" -lt 6 ] && sleep 10
done
echo "G samples:"; cat "$HERE/G-samples.txt"
