#!/usr/bin/env bash
# Probe B (regression) — a RUNNING member must see "my execution was approved".
# Prereq: an E-style team with a worker; env TEAM=<root sid> MID=<worker instance> CHILD=<worker child session>.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib-r188-w3.sh"
BOOTLOG=${BOOTLOG:-$LOGDIR/w3-boot-2.log}
login || exit 1
TEAM=${TEAM:-$(grep '^minted=' "$HERE/A-session.txt" | cut -d= -f2)}
MID=${MID:-inst-1216cpm1inka}
CHILD=${CHILD:-session-team-child-d07c421a8dabd68a4e1d53fb9a4ee702}
# 1) make the worker RUNNING with a long bash task (send to the Leader, which delegates)
api session/prompt "$(jq -cn --arg s "$TEAM" --arg rid "$(new_uuid)" --arg m "$MID" \
  '{request:{requestId:$rid,sessionId:$s,mode:"queue",content:[{type:"text",text:("Call team_delegate exactly once, targeting instance " + $m + ", with the task: run the bash command `sleep 90; echo done-90` and report its exact stdout. Use asynchronous delegation. Do not run bash yourself. Reply one short status line.")}]}}')" "$HERE/B-prompt-long.json" >/dev/null
for i in $(seq 1 20); do
  trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$LOGDIR/tmp-b-proj.json" >/dev/null
  st=$(jq -r --arg m "$MID" '.result.value.data.projection.members[]|select(.instanceId==$m)|.lifecycle' "$LOGDIR/tmp-b-proj.json")
  echo "poll $i worker=$st"
  [ "$st" = "RUNNING" ] && break
  sleep 5
done
# 2) human dynamic permission mutation (may be a two-step proposal)
MUT=$(new_uuid)
P=$(jq -cn --arg s "$TEAM" --arg m "$MUT" '{teamSessionId:$s,memberInstanceId:"inst-1216cpm1inka",kind:"grant_instance",mutationId:$m,reason:"probe",actor:{kind:"human"},rules:[{operationClass:"bash",matcher:{kind:"exec",intent:{tool:"bash",command:"echo probe"}},effect:"allow"}]}')
echo "$P" > "$HERE/B-mutate-params.json"
trpc override.mutatePermission 7 "$P" "$HERE/B-mutate-1.json" >/dev/null
jq -c '.result.value.data' "$HERE/B-mutate-1.json"
trpc intervention.list 8 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/B-interventions-1.json" >/dev/null
CASE=$(jq -r '.result.value.data.items[]|select(.kind=="approval" and .status=="open")|.interventionId' "$HERE/B-interventions-1.json" | head -1)
trpc intervention.act 8 "$(jq -cn --arg s "$TEAM" --arg c "$CASE" '{teamSessionId:$s,interventionId:$c,action:"allow"}')" "$HERE/B-act-1.json" >/dev/null
jq -c '.result.value.data' "$HERE/B-act-1.json"
trpc override.mutatePermission 7 "$P" "$HERE/B-mutate-2.json" >/dev/null
jq -c '.result.value.data' "$HERE/B-mutate-2.json"
# 3) worker state at changed:true + look for the awareness notification
trpc team.getProjection 9 "$(jq -cn --arg s "$TEAM" '{teamSessionId:$s}')" "$HERE/B-projection-changed.json" >/dev/null
jq -c --arg m "$MID" '.result.value.data.projection.members[]|select(.instanceId==$m)|{instanceId,lifecycle,residency:.liveActivity.residency,lastActivityAt:.liveActivity.lastActivityAt}' "$HERE/B-projection-changed.json"
api session/page "$(jq -cn --arg c "$CHILD" '{request:{address:{kind:"session",sessionId:$c},limit:400}}')" "$HERE/B-worker-page-changed.json" >/dev/null
jq -r '.result.value.records[]|select(.type=="event" and ((.event.data|tostring)|test("team-perm-changed")))|"seq=\(.event.seq) type=\(.event.type) target=\(.event.data.target)"' "$HERE/B-worker-page-changed.json"
