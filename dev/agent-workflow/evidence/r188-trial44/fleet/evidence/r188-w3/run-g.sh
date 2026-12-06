#!/usr/bin/env bash
# Probe G — does the badge data source stay stale ("running") after the work is done?
# 6 samples x 10s over: team.getProjection v9, session/list (_request), team.listRoots v3.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=$LOGDIR/w3-boot-2.log
login || exit 1
SID=$(sed -E 's/minted=//' "$HERE/A-session.txt")
DOMAIN=$WT/tests/homes/r188-w3/storages/team_domain.json

: > "$HERE/G-samples.txt"
for i in 1 2 3 4 5 6; do
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  trpc team.getProjection 9 "$(jq -cn --arg s "$SID" '{teamSessionId:$s}')" "$HERE/G-proj-$i.json" >/dev/null
  api session/list '{"_request":{}}' "$HERE/G-sessions-$i.json" >/dev/null
  trpc team.listRoots 3 '{}' "$HERE/G-roots-$i.json" >/dev/null
  # operations rows for this team from durable domain (phase = PREPARED/COMMITTED/...)
  ops=$(jq -r --arg s "$SID" '
    [ .tables.operations // {} | to_entries[] | .value | fromjson
      | select(.teamSessionId==$s) | {operationId,phase,label} ] | tojson' "$DOMAIN" 2>/dev/null)
  proj=$(jq -c --arg ts "$ts" --arg i "$i" '{ts:$ts,sample:($i|tonumber),
      members:[.result.value.data.projection.members[]|{instanceId,templateId,label,lifecycle,residency:.liveActivity.residency}],
      generation:.result.value.data.projection.generation,
      ledgerSequence:.result.value.data.projection.ledger.latestSequence}' "$HERE/G-proj-$i.json")
  sess=$(jq -c '{running:[.result.value.items[]|select(.running==true)|.sessionId],
                 all:[.result.value.items[]|{sessionId,running}]}' "$HERE/G-sessions-$i.json")
  roots=$(jq -c '{roots:[.result.value.data.roots[]|{rootSessionId,live,memberCount}]}' "$HERE/G-roots-$i.json")
  printf '%s\n' "$proj" >> "$HERE/G-samples.txt"
  printf '  sessions %s\n  roots %s\n  ops %s\n' "$sess" "$roots" "$ops" >> "$HERE/G-samples.txt"
  [ "$i" -lt 6 ] && sleep 10
done
jq -s '.' "$HERE/G-samples.txt" > "$HERE/G-samples.json" 2>/dev/null || cat "$HERE/G-samples.txt"
echo "G done: $(wc -l < "$HERE/G-samples.txt") lines"
