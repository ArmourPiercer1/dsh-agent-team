#!/usr/bin/env bash
# Probe E1: observe the shipped trial-team chain from a single Leader prompt.
set -uo pipefail
EV="$(cd "$(dirname "$0")" && pwd)"
cd "$EV"
ER=$(cat E-root.txt)
stamp() { date -u +%FT%T.%3NZ; }
cursor_of() { # $1 sessionId
  printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":99000000,"maxMessages":1}}' "$1" > E-cur-args.json
  ./rpc.sh api session/page E-cur-args.json E-cur-probe.json >/dev/null 2>&1
  node -e 'try{const j=require("./E-cur-probe.json");const m=j.result.error&&j.result.error.message||"";const x=m.match(/cursor (\d+)/);console.log(x?x[1]:"none")}catch(e){console.log("err")}'
}
page_of() { # $1 sessionId $2 cursor $3 outfile
  printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":400}}' "$1" "$2" > E-page-args.json
  ./rpc.sh api session/page E-page-args.json "$3" >/dev/null 2>&1
}
echo "$(stamp) start root=$ER" > E-poll.log
CHILD=""
for i in $(seq 1 60); do
  # roots/workers via projection
  printf '{"teamSessionId":"%s"}' "$ER" > E-projection-args.json
  ./rpc.sh team team.getProjection E-projection-args.json E-projection-latest.json 9 >/dev/null 2>&1
  node -e 'const j=require("./E-projection-latest.json");const p=j.result.value&&j.result.value.data&&j.result.value.data.projection;if(!p){console.log("no-projection");process.exit(0)};console.log("generation="+p.generation+" ledger="+p.ledger.latestSequence+" pendingControl="+p.ledger.pendingControlCount);for(const m of p.members)console.log("  member",m.instanceId,m.templateId,m.label,m.lifecycle,m.childSessionId||"")' > E-members.txt 2>&1
  printf '{"teamSessionId":"%s"}' "$ER" > E-intervention-args.json
  ./rpc.sh team intervention.list E-intervention-args.json E-intervention-latest.json 8 >/dev/null 2>&1
  node -e 'const j=require("./E-intervention-latest.json");const d=j.result.value&&j.result.value.data;const arr=(d&&(d.items||d.cases));if(!arr){console.log("interventions=?");process.exit(0)};console.log("interventions="+arr.length);for(const c of arr)console.log("  case",c.interventionId||c.id,c.kind,c.status||c.state,JSON.stringify({subject:c.subject,requestId:c.requestId,requester:c.requesterInstanceId,reviewer:c.reviewerInstanceId,assignee:c.assignedReviewerInstanceId}).slice(0,260))' > E-interventions.txt 2>&1
  # find worker child
  CHILD=$(node -e 'try{const j=require("./E-projection-latest.json");const p=j.result.value.data.projection;const m=p.members.find(x=>x.templateId==="worker");console.log(m&&m.childSessionId||"")}catch(e){console.log("")}')
  ROOTFOUND=$(node -e 'try{const j=require("./E-projection-latest.json");const p=j.result.value.data.projection;console.log(p.members.some(x=>x.templateId==="officer")?"officer":"noofficer")}catch(e){console.log("?")}')
  echo "$(stamp) i=$i $ROOTFOUND $(head -1 E-members.txt) $(head -1 E-interventions.txt)" >> E-poll.log
  # if worker child has events, check for echo hello / bash results / decisions
  if [ -n "$CHILD" ]; then
    C=$(cursor_of "$CHILD")
    if [ "$C" != "none" ] && [ "$C" != "err" ]; then
      page_of "$CHILD" "$C" E-worker-page-latest.json
      node -e 'const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];const hits=[];for(const x of r){const e=x.event;if(!e)continue;if(e.type==="tool/call"&&/echo hello/.test(e.data.arguments||""))hits.push("call@"+e.seq);if(e.type==="tool/result")hits.push("result@"+e.seq+" err="+(e.data.error?JSON.stringify(e.data.error).slice(0,80):"no"));if(e.type==="turn/end")hits.push("turnEnd@"+e.seq);}console.log("workerEvents="+r.length+" "+hits.join(" "))' >> E-poll.log 2>&1
    fi
  fi
  # stop when: worker exists, its page shows turn/end, and control decisions are terminal
  DONE=$(node -e 'try{const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];let end=false,hello=false;for(const x of r){const e=x.event;if(!e)continue;if(e.type==="turn/end")end=true;if(e.type==="tool/result"){const t=JSON.stringify(e.data);if(t.includes("hello"))hello=true;}}console.log(end&&hello?"done":"no")}catch(e){console.log("no")}')
  if [ "$DONE" = "done" ]; then echo "$(stamp) saw hello+turnEnd, continuing one more poll" >> E-poll.log; break; fi
  sleep 5
done
echo "$(stamp) end" >> E-poll.log
tail -25 E-poll.log
