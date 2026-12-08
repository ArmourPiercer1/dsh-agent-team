#!/usr/bin/env bash
# Probe B: a RUNNING member must see [team-perm-changed] after a human grant reaches changed:true.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
RPC="python3 ./rpc.py http://127.0.0.1:3297"
ROOT=$(cat B-root.txt)
WS="$WT/tests/homes/r189-w4/trial-workspace"
log(){ echo "$(date -u +%FT%TZ) $*" | tee -a B-run.log; }

if [ ! -s B-member-create.json ]; then
  jq -cn --arg t "$ROOT" '{teamSessionId:$t,caller:{kind:"human",humanId:$t},requestToken:"probe-b-member-1",delegationTemplateId:"worker",payload:{label:"worker-b"}}' > B-member-create-args.json
  $RPC team-remote member.create B-member-create-args.json B-member-create.json 9 | tee -a B-run.log
fi
INST=$(cat B-instance.txt 2>/dev/null || true)
echo "{\"teamSessionId\":\"$ROOT\"}" > B-projection-args.json
$RPC team-remote team.getProjection B-projection-args.json B-proj-create.json 9 >/dev/null
INST=$(jq -r --arg r "$ROOT" '.result.value.data.projection.members[] | select(.templateId=="worker") | .instanceId' B-proj-create.json | head -1)
log "worker instance=$INST"
echo "$INST" > B-instance.txt

BODY='Create 12 files in your workspace named probe-b-step-01.txt through probe-b-step-12.txt. Each file must contain 100 lines; line M of file N reads "step N line M". Use ONE write call per file (so twelve write calls), in order. After all twelve exist, run bash "ls probe-b-step-*.txt | wc -l" and report that number.'
jq -cn --arg t "$ROOT" --arg i "$INST" --arg b "$BODY" \
  '{teamSessionId:$t,caller:{kind:"human",humanId:$t},recipientInstanceId:$i,body:$b,requestToken:"probe-b-send-1",subject:"probe-b-long"}' \
  > B-send-args.json
$RPC team-remote member.send B-send-args.json B-send.json 9 | tee -a B-run.log

RUNNING=0; CHILD=""
for i in $(seq 1 120); do
  $RPC team-remote team.getProjection B-projection-args.json B-proj-poll.json 9 >/dev/null 2>&1
  echo '{"_request":{}}' > B-list-args.json
  $RPC api session/list B-list-args.json B-list-poll.json >/dev/null 2>&1
  CHILD=$(jq -r --arg r "$ROOT" '((.result.value.data.projection.members[]? | select(.templateId=="worker")) | .childSessionId) // ""' B-proj-poll.json 2>/dev/null)
  LIFE=$(jq -r --arg r "$ROOT" '((.result.value.data.projection.members[]? | select(.templateId=="worker")) | .lifecycle) // "none"' B-proj-poll.json 2>/dev/null)
  RUN=$(jq -r --arg c "$CHILD" '((.result.value.items[]? | select(.sessionId==$c)) | .running) // "none"' B-list-poll.json 2>/dev/null)
  log "i=$i lifecycle=$LIFE running=$RUN child=$CHILD" >> B-run.log
  if [ "$RUN" = "true" ] || [ "$LIFE" = "RUNNING" ]; then
    RUNNING=1; cp B-proj-poll.json B-running-projection.json; cp B-list-poll.json B-running-sessionlist.json
    log "RUNNING detected i=$i lifecycle=$LIFE running=$RUN child=$CHILD"
    break
  fi
  sleep 0.3
done
[ "$RUNNING" != "1" ] && { log "never observed RUNNING"; exit 3; }
echo "$CHILD" > B-child.txt

MUTID=$(python3 -c 'import uuid;print(uuid.uuid4())'); echo "$MUTID" > B-mutation-id.txt
jq -cn --arg t "$ROOT" --arg i "$INST" --arg m "$MUTID" \
 '{teamSessionId:$t,memberInstanceId:$i,kind:"grant_instance",mutationId:$m,reason:"probe B: grant echo probe while running",actor:{kind:"human"},rules:[{operationClass:"bash",matcher:{kind:"exec",intent:{tool:"bash",command:"echo probe"}},effect:"allow"}]}' \
 > B-mutate-args.json
echo "{\"teamSessionId\":\"$ROOT\"}" > B-intervention-args.json
CHANGED=0
for a in 1 2 3 4 5; do
  $RPC team-remote override.mutatePermission B-mutate-args.json "B-mutate-attempt$a.json" 7 >/dev/null
  CHANGED=$(jq -r 'if (.result.value.data.changed==true) then 1 else 0 end' "B-mutate-attempt$a.json")
  note=$(jq -r '.result.value.data.reason // ""' "B-mutate-attempt$a.json")
  log "mutate attempt=$a changed=$CHANGED reason=$note"
  [ "$CHANGED" = "1" ] && break
  $RPC team-remote intervention.list B-intervention-args.json "B-intervention-$a.json" 8 >/dev/null 2>&1
  IID=$(jq -r '((.result.value.data.cases // .result.value.data.items // .result.value.data.interventions // []) | map(select(.kind=="approval")) | .[0] | .interventionId // .id) // ""' "B-intervention-$a.json" 2>/dev/null)
  log "intervention id=$IID"
  if [ -n "$IID" ]; then
    jq -cn --arg t "$ROOT" --arg i "$IID" '{teamSessionId:$t,interventionId:$i,action:"allow",note:"probe B allows the permission-mutation proposal"}' > B-intervention-act-args.json
    $RPC team-remote intervention.act B-intervention-act-args.json "B-intervention-act-$a.json" 8 >/dev/null
    sleep 0.5
  else
    sleep 1
  fi
done
log "changed=$CHANGED"
$RPC team-remote team.getProjection B-projection-args.json B-projection-after-changed.json 9 >/dev/null
$RPC api session/list B-list-args.json B-sessionlist-after-changed.json >/dev/null
jq -c --arg i "$INST" '.result.value.data.projection.members[]|select(.instanceId==$i)|{lifecycle,liveActivity,childSessionId}' B-projection-after-changed.json | tee -a B-run.log
jq -c --arg c "$CHILD" '.result.value.items[]|select(.sessionId==$c)|{running,updatedAt}' B-sessionlist-after-changed.json | tee -a B-run.log

# read child records (throughSeq=-1 = current cursor)
if [ -n "$CHILD" ]; then
  jq -cn --arg c "$CHILD" '{request:{address:{kind:"session",sessionId:$c},throughSeq:-1,maxMessages:500}}' > B-child-page-args.json
  $RPC api session/page B-child-page-args.json B-child-page-final.json
  jq -r '
    (.result.value.records // []) as $recs
    | "records=\($recs|length) permChangedHits=\([$recs[]|select((.data|tostring)|contains("[team-perm-changed"))]|length)"
  ' B-child-page-final.json | tee -a B-run.log
  jq -r '
    (.result.value.records // [])[]
    | select((.data|tostring)|contains("[team-perm-changed"))
    | "seq=\(.seq) time=\(.time) type=\(.type) target=\(.data.target // "") text=\((.data|tostring)[0:900])"
  ' B-child-page-final.json > B-notice.txt
  cat B-notice.txt | tee -a B-run.log
fi
