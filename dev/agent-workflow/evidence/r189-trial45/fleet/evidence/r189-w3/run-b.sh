#!/usr/bin/env bash
# Probe B — a RUNNING member must see "my execution was approved" after a human grants a
# dynamic permission rule.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r189-w3.sh"
login || exit 1
TEAM=$(sed -E 's/minted=//' "$HERE/A-session.txt")
MID=$(grep '^worker=' "$HERE/E-worker-ids.txt" | cut -d= -f2)
CHILD=$(jq -r --arg m "$MID" 'select(.instanceId==$m)|.sessionId' "$HERE/E-bindings.json")
echo "B team=$TEAM worker=$MID child=$CHILD"
PROMPT="Call team_delegate exactly once, targeting instance $MID, with the task: run the bash command \`sleep 90; echo done-90\` and report its exact stdout. Use asynchronous delegation. Do not run bash yourself. Reply one short status line."
api session/prompt "$(jq -cn --arg s "$TEAM" --arg rid "$(new_uuid)" --arg m "$PROMPT" '{request:{requestId:$rid,sessionId:$s,mode:"queue",content:[{type:"text",text:$m}]}}')" "$HERE/B-prompt-long.json" >/dev/null
jq -c '{ok:.result.ok,err:.result.error}' "$HERE/B-prompt-long.json"

for i in $(seq 1 24); do
  trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/B-proj-poll.json" >/dev/null
  st=$(jq -r --arg m "$MID" '.result.value.data.projection.members[]|select(.instanceId==$m)|.lifecycle' "$HERE/B-proj-poll.json")
  echo "poll $i worker=$st"
  [[ "$st" == "RUNNING" ]] && break
  sleep 5
done
cp "$HERE/B-proj-poll.json" "$HERE/B-projection-running.json"

MUT=$(new_uuid)
P=$(jq -cn --arg s "$TEAM" --arg m "$MID" --arg u "$MUT" '{teamSessionId:$s,memberInstanceId:$m,kind:"grant_instance",mutationId:$u,reason:"probe",actor:{kind:"human"},rules:[{operationClass:"bash",matcher:{kind:"exec",intent:{tool:"bash",command:"echo probe"}},effect:"allow"}]}')
echo "$P" > "$HERE/B-mutate-params.json"
trpc override.mutatePermission 7 "$P" "$HERE/B-mutate-1.json" >/dev/null
jq -c '.result.value.data' "$HERE/B-mutate-1.json"
changed=$(jq -r '.result.value.data.changed' "$HERE/B-mutate-1.json")
if [[ "$changed" != "true" ]]; then
  trpc intervention.list 8 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/B-interventions-1.json" >/dev/null
  CASE=$(jq -r '.result.value.data.items[]|select(.kind=="approval" and .status=="open")|.interventionId' "$HERE/B-interventions-1.json" | head -1)
  echo "case=$CASE"
  if [[ -n "$CASE" ]]; then
    trpc intervention.act 8 "$(jq -cn --arg s "$TEAM" --arg c "$CASE" '{teamSessionId:$s,interventionId:$c,action:"allow"}')" "$HERE/B-act-1.json" >/dev/null
    jq -c '.result.value.data' "$HERE/B-act-1.json"
  fi
  trpc override.mutatePermission 7 "$P" "$HERE/B-mutate-2.json" >/dev/null
  jq -c '.result.value.data' "$HERE/B-mutate-2.json"
fi
# state exactly around changed:true
trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/B-projection-changed.json" >/dev/null
jq -c --arg m "$MID" '.result.value.data.projection.members[]|select(.instanceId==$m)|{instanceId,lifecycle,residency:.liveActivity.residency,lastActivityAt:.liveActivity.lastActivityAt}' "$HERE/B-projection-changed.json"
sleep 3
api session/page "$(jq -cn --arg c "$CHILD" '{request:{address:{kind:"session",sessionId:$c},limit:400}}')" "$HERE/B-worker-page-changed.json" >/dev/null
jq -r '.result.value.records[]|select(.type=="event" and ((.event.data|tostring)|test("team-perm-changed")))|"seq=\(.event.seq) type=\(.event.type) target=\(.event.data.target)"' "$HERE/B-worker-page-changed.json" | tee "$HERE/B-perm-changed-hit.txt"
jq -r '[.result.value.records[]|select(.type=="event")|(.event.data|tostring)]|join("\n")' "$HERE/B-worker-page-changed.json" | grep -A8 'team-perm-changed' | head -20 > "$HERE/B-perm-changed-text.txt" || true
cat "$HERE/B-perm-changed-text.txt"
