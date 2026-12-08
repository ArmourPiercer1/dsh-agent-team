#!/usr/bin/env bash
set -uo pipefail
E=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r186/fleet/evidence/r186-w6
export R186_LOG=$E/host-2.log
source $E/bin/lib.sh
login >/dev/null
ROOT=$(cat $E/A-root-id.txt)
CHILD=$(jq -r '.result.value.data.outcome.effect.childSessionId' $E/B-member-create.json)
INST=$(jq -r '.result.value.data.outcome.effect.instanceId' $E/B-member-create.json)
TS=$(date -u +%FT%TZ)
echo "B start $TS root=$ROOT inst=$INST child=$CHILD" | tee $E/B-timeline.txt

# 1. long-running task
trpc_http member.send 9 "{\"teamSessionId\":\"$ROOT\",\"caller\":{\"kind\":\"human\",\"humanId\":\"$ROOT\"},\"requestToken\":\"probe-token-5\",\"recipientInstanceId\":\"$INST\",\"body\":\"Write a very detailed 1500-word design essay about sandboxed agent execution. Do not use tools. Keep writing until you reach roughly 1500 words, then reply FINISHED.\"}" > $E/B-member-send-2.json &
SENDPID=$!

# 2. poll for running
RUN=false
for i in $(seq 1 300); do
  api session/list '{"_request":{}}' > /tmp/sl.json 2>/dev/null
  R=$(jq -r --arg c "$CHILD" '.result.value.items[]? | select(.sessionId==$c) | .running' /tmp/sl.json 2>/dev/null)
  AS=$(jq -r --arg c "$CHILD" '.result.value.items[]? | select(.sessionId==$c) | .projections.asOfSeq' /tmp/sl.json 2>/dev/null)
  if [ "$R" = "true" ]; then RUN=true; cp /tmp/sl.json $E/B-running-when-true.json; echo "$(date -u +%FT%TZ) running=true asOfSeq=$AS" >> $E/B-timeline.txt; break; fi
  sleep 0.3
done
[ "$RUN" = "true" ] || echo "$(date -u +%FT%TZ) NEVER SAW running=true" >> $E/B-timeline.txt
wait $SENDPID

# 3. mutate permission
MID=$(cat /proc/sys/kernel/random/uuid)
BODY="{\"teamSessionId\":\"$ROOT\",\"memberInstanceId\":\"$INST\",\"kind\":\"grant_instance\",\"mutationId\":\"$MID\",\"reason\":\"probe\",\"actor\":{\"kind\":\"human\"},\"rules\":[{\"operationClass\":\"bash\",\"matcher\":{\"kind\":\"exec\",\"intent\":{\"tool\":\"bash\",\"command\":\"echo probe\"}},\"effect\":\"allow\"}]}"
trpc_http override.mutatePermission 7 "$BODY" > $E/B-mutate-1.json
echo "$(date -u +%FT%TZ) mutate-1 $(jq -c '.result.value.data.outcome // .result.error.code' $E/B-mutate-1.json 2>/dev/null)" >> $E/B-timeline.txt
CHANGED=$(jq -r '.result.value.data.outcome.effect.changed // .result.value.data.outcome.changed // "NA"' $E/B-mutate-1.json 2>/dev/null)
echo "changed1=$CHANGED"

# 4. if proposal pending, list interventions + allow
if grep -q 'mutation-proposal-pending' $E/B-mutate-1.json 2>/dev/null; then
  trpc_http intervention.list 8 "{\"teamSessionId\":\"$ROOT\"}" > $E/B-interventions-1.json
  CASE=$(jq -r '[.result.value.data.cases[]? // .result.value.data.interventions[]? | select(.kind=="approval")] | .[0].caseId // .[0].interventionId // empty' $E/B-interventions-1.json 2>/dev/null)
  echo "case=$CASE"
  echo "$CASE" > $E/B-case-id.txt
  if [ -n "$CASE" ]; then
    trpc_http intervention.act 8 "{\"teamSessionId\":\"$ROOT\",\"caseId\":\"$CASE\",\"action\":\"allow\",\"actor\":{\"kind\":\"human\"}}" > $E/B-intervention-act.json
    echo "$(date -u +%FT%TZ) intervention.act $(jq -c '.result.ok, (.result.error.code // "")' $E/B-intervention-act.json 2>/dev/null)" >> $E/B-timeline.txt
  fi
  trpc_http override.mutatePermission 7 "$BODY" > $E/B-mutate-2.json
  echo "$(date -u +%FT%TZ) mutate-2 $(jq -c '.result.value.data.outcome // .result.error.code' $E/B-mutate-2.json 2>/dev/null)" >> $E/B-timeline.txt
fi

# 5. running right after changed:true
api session/list '{"_request":{}}' > $E/B-running-at-change.json
jq -r --arg c "$CHILD" '.result.value.items[]? | select(.sessionId==$c) | "running=\(.running) asOfSeq=\(.projections.asOfSeq) updatedAt=\(.updatedAt)"' $E/B-running-at-change.json 2>/dev/null | tee -a $E/B-timeline.txt

# 6. worker records, latest cursor
api session/list '{"_request":{}}' > /tmp/sl.json
AS=$(jq -r --arg c "$CHILD" '.result.value.items[]? | select(.sessionId==$c) | .projections.asOfSeq' /tmp/sl.json 2>/dev/null)
[ -n "$AS" ] && [ "$AS" != "null" ] || AS=9999
api session/page "{\"request\":{\"address\":{\"kind\":\"session\",\"sessionId\":\"$CHILD\"},\"throughSeq\":$AS,\"maxMessages\":300}}" > $E/B-child-page-after.json
jq -r '.result.value.records[]? | "seq=\(.event.seq) \(.event.type) :: \(.event.data|tostring)"' $E/B-child-page-after.json > $E/B-child-records-after.txt 2>/dev/null
grep -n 'team-perm-changed' $E/B-child-records-after.txt | head
echo "$(date -u +%FT%TZ) B end" >> $E/B-timeline.txt
