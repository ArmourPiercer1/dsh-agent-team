#!/usr/bin/env bash
# G: sample the badge data source 6x, 10s apart, after the E bash task completed.
set -u
. "$(dirname "$0")/lib.sh"
ROOT=$(cat "$E/E-session-id.txt")
OUT="$E/G-samples.jsonl"
: > "$OUT"
for i in $(seq 1 6); do
  ts=$(date -u +%Y-%m-%dT%H:%M:%SZ)
  trpc team.getProjection 9 "{\"teamSessionId\":\"$ROOT\"}" "$E/G-proj-$i.json" >/dev/null
  rpc  session/list '{"_request":{}}' "$E/G-sessions-$i.json" >/dev/null
  trpc team.listRoots 3 '{}' "$E/G-roots-$i.json" >/dev/null
  jq -cn \
    --arg ts "$ts" --argjson i "$i" \
    --slurpfile p "$E/G-proj-$i.json" \
    --slurpfile s "$E/G-sessions-$i.json" \
    --slurpfile r "$E/G-roots-$i.json" '
    {sample:$i, at:$ts,
     members:[$p[0].result.value.data.projection.members[]? | {t:.templateId,l:.lifecycle,id:.instanceId,cs:.childSessionId}],
     childRunning:[$s[0].result.value.items[]? | select(.sessionId|test("^(session-team-child|session-)")) | {id:.sessionId,running,blank}],
     rootMemberCount:[$r[0].result.value.data.roots[]? | select(.rootSessionId==$p[0].result.value.data.projection.teamSessionId) | {root:.rootSessionId,memberCount,live}],
     ledger:$p[0].result.value.data.projection.ledger}' >> "$OUT"
  [ "$i" -lt 6 ] && sleep 10
done
jq -s '.' "$OUT" > "$E/G-samples.json"
echo "samples=$(jq length "$E/G-samples.json")"
