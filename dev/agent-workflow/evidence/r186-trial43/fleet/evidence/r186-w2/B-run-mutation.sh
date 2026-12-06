#!/usr/bin/env bash
# Probe B: send a long task to the worker, catch it RUNNING, then mutate a permission
# while it is running and capture the notice in its session record.
set -uo pipefail
EV="$(cd "$(dirname "$0")" && pwd)"
cd "$EV"
BROOT=$(cat B-root.txt)
INST=inst-0kxao440pj1e
CHILD=session-team-child-2ccf0b2c5552a32bdc479058cda402e7
uuid() { node -e 'console.log(crypto.randomUUID())'; }
rpcq() { ./rpc.sh "$@" >/dev/null 2>&1; }

stamp() { date -u +%FT%T.%3NZ; }
echo "$(stamp) start" > B-run.log

# 1) send a long task (12 files, one write call each)
BODY='Create 12 files in your workspace named probe-b-step-01.txt through probe-b-step-12.txt. Each file must contain 100 lines; line M of file N reads "step N line M". Use ONE write call per file (so twelve write calls), in order. After all twelve exist, run bash "ls probe-b-step-*.txt | wc -l" and report that number.'
node -e '
const fs=require("fs");const p={teamSessionId:fs.readFileSync("B-root.txt","utf8").trim(),
caller:{kind:"human",humanId:fs.readFileSync("B-root.txt","utf8").trim()},
recipientInstanceId:"inst-0kxao440pj1e",body:process.argv[1],requestToken:"probe-b-send-2",subject:"probe-b-long"};
fs.writeFileSync("B-send2-args.json",JSON.stringify(p));' "$BODY"
echo "$(stamp) sending task2" >> B-run.log
rpcq team member.send B-send2-args.json B-send2.json 9
echo "$(stamp) sent rc=$?" >> B-run.log

# 2) poll for RUNNING
RUNNING=0
for i in $(seq 1 90); do
  rpcq team team.getProjection B-projection-args.json B-proj-poll.json 9
  LIFE=$(node -e 'try{const j=require("./B-proj-poll.json");const p=j.result.value.data.projection;const m=p.members.find(x=>x.instanceId==="inst-0kxao440pj1e");console.log(m?m.lifecycle:"none")}catch(e){console.log("parse-error")}')
  rpcq api session/list '{"_request":{}}' B-list-poll.json
  RUN=$(node -e 'try{const j=require("./B-list-poll.json");const s=j.result.value.items.find(x=>x.sessionId==="'"$CHILD"'");console.log(s?s.running:"none")}catch(e){console.log("parse-error")}')
  echo "$(stamp) i=$i lifecycle=$LIFE running=$RUN" >> B-run.log
  if [ "$LIFE" = "RUNNING" ] || [ "$RUN" = "true" ]; then
    RUNNING=1
    cp B-proj-poll.json B-running-projection.json
    cp B-list-poll.json B-running-sessionlist.json
    echo "$(stamp) RUNNING detected lifecycle=$LIFE running=$RUN" >> B-run.log
    break
  fi
  sleep 0.5
done

if [ "$RUNNING" != "1" ]; then
  echo "$(stamp) never observed RUNNING" >> B-run.log
  exit 3
fi

# 3) mutate permission while running
MUTID=$(uuid)
cat > B-mutate-args.json <<EOF
{"teamSessionId":"$BROOT","memberInstanceId":"$INST","kind":"grant_instance","mutationId":"$MUTID","reason":"probe B: grant echo probe while running","actor":{"kind":"human"},"rules":[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},"effect":"allow"}]}
EOF
echo "$(stamp) mutation id=$MUTID" >> B-run.log
CHANGED=0
for a in 1 2 3 4 5; do
  rpcq team override.mutatePermission B-mutate-args.json "B-mutate-attempt$a.json" 7
  echo "$(stamp) mutate attempt=$a http done" >> B-run.log
  CHANGED=$(node -e 'try{const j=require("./B-mutate-attempt'"$a"'.json");const v=j.result.value&&j.result.value.data;console.log(v&&v.changed===true?1:0)}catch(e){console.log(0)}')
  echo "$(stamp) attempt=$a changed=$CHANGED body=$(head -c 400 B-mutate-attempt$a.json | tr -d '\n')" >> B-run.log
  if [ "$CHANGED" = "1" ]; then break; fi
  # maybe a proposal pending: list interventions, allow the approval case, then resend
  rpcq team intervention.list B-intervention-args.json "B-intervention-$a.json" 8
  IID=$(node -e 'try{const j=require("./B-intervention-'"$a"'.json");const d=j.result.value.data;const arr=d.cases||d.interventions||d.items||[];const hit=arr.find(c=>c.kind==="approval"&&(c.status==="pending"||c.state==="pending"||c.open===true))||arr.find(c=>c.kind==="approval");console.log(hit?(hit.interventionId||hit.id||hit.caseId||""):"")}catch(e){console.log("")}')
  echo "$(stamp) intervention id=$IID" >> B-run.log
  if [ -n "$IID" ]; then
    printf '{"teamSessionId":"%s","interventionId":"%s","action":"allow","note":"probe B allows the permission-mutation proposal"}' "$BROOT" "$IID" > B-intervention-act-args.json
    rpcq team intervention.act B-intervention-act-args.json "B-intervention-act-$a.json" 8
    cp "B-intervention-act-$a.json" B-intervention-act.json
    sleep 0.5
  else
    sleep 1
  fi
done

# 4) snapshot around changed:true, still as close to the running window as possible
rpcq team team.getProjection B-projection-args.json B-projection-after-changed.json 9
rpcq api session/list '{"_request":{}}' B-sessionlist-after-changed.json
echo "$(stamp) done changed=$CHANGED" >> B-run.log
exit 0
