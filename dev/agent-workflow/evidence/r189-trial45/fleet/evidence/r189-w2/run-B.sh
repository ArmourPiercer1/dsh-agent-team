#!/usr/bin/env bash
# Probe B — a RUNNING member must see [team-perm-changed] in its own records
# after a human dynamic permission mutation reaches changed:true (r189-w2).
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="B-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }
WS=$(workspace_path)

ensure_up B1 || { say "ENSURE-UP FAILED"; exit 1; }
say "host up"

BROOT="session-$(uuid)"; echo "$BROOT" > "B-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"trial-team","blueprintRevision":4,"workspace":"%s"}' "$BROOT" "$WS" > "B-create-args.json"
say "B team.create $(rpc team team.create  "B-create-args.json" B-create.json 2 | tee -a "$LOG")"
say "B create ok=$(jget "B-create.json" 'j.result.ok')"

printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"probe-b-member-1","delegationTemplateId":"worker","payload":{"label":"worker-b"}}' "$BROOT" > "B-member-create-args.json"
say "B member.create $(rpc team member.create  "B-member-create-args.json" B-member-create.json 9 | tee -a "$LOG")"
say "B member.create ok=$(jget "B-member-create.json" 'j.result.ok') body=$(head -c 500 "B-member-create.json")"
INST=$(jget "B-member-create.json" 'j.result.value&&j.result.value.data&&j.result.value.data.outcome&&j.result.value.data.outcome.instanceId')
[ "$INST" = "ERR" -o "$INST" = "undefined" -o -z "$INST" ] && INST=""
if [ -z "$INST" ]; then
  printf '{"teamSessionId":"%s"}' "$BROOT" > "B-projection-args.json"
  rpc team team.getProjection  "B-projection-args.json" "B-proj-create.json" 9 >/dev/null
  INST=$(jget "B-proj-create.json" '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="worker")||{}).instanceId')
fi
say "B worker instance=$INST"
echo "$INST" > "B-instance.txt"
[ -z "$INST" ] && { say "no worker instance — aborting B"; exit 2; }

BODY='Create 12 files in your workspace named probe-b-step-01.txt through probe-b-step-12.txt. Each file must contain 100 lines; line M of file N reads "step N line M". Use ONE write call per file (so twelve write calls), in order. After all twelve exist, run bash "ls probe-b-step-*.txt | wc -l" and report that number.'
node -e '
const fs=require("fs");
const p={teamSessionId:fs.readFileSync("B-root.txt","utf8").trim(),
caller:{kind:"human",humanId:"team-root"},
recipientInstanceId:process.argv[1],body:process.argv[2],requestToken:"probe-b-send-1",subject:"probe-b-long"};
fs.writeFileSync("B-send-args.json",JSON.stringify(p));' "$INST" "$BODY"
say "B member.send $(rpc team member.send  "B-send-args.json" "B-send.json" 9 | tee -a "$LOG")"
say "B send body=$(head -c 600 "B-send.json")"

CHILD=""; RUNNING=0
for i in $(seq 1 120); do
  rpc team team.getProjection  "B-projection-args.json" "B-proj-poll.json" 9 >/dev/null 2>&1
  rpc api session/list '{"_request":{}}'  "B-list-poll.json" >/dev/null 2>&1
  CHILD=$(jget "B-proj-poll.json" '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="worker")||{}).childSessionId||""')
  LIFE=$(jget "B-proj-poll.json" '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="worker")||{}).lifecycle||"none"')
  RUN=$(jget "B-list-poll.json" '((j.result.value.items||[]).find(s=>s.sessionId==="'"${CHILD}"'")||{}).running')
  echo "$(stamp) i=$i lifecycle=$LIFE running=$RUN child=$CHILD" >> "$LOG"
  if [ "$RUN" = "true" ] || [ "$LIFE" = "RUNNING" ]; then
    RUNNING=1
    cp "B-proj-poll.json" "B-running-projection.json"
    cp "B-list-poll.json" "B-running-sessionlist.json"
    say "RUNNING detected i=$i lifecycle=$LIFE running=$RUN child=$CHILD"
    break
  fi
  sleep 0.5
done
[ "$RUNNING" != "1" ] && { say "never observed RUNNING"; exit 3; }
echo "$CHILD" > "B-child.txt"

MUTID=$(uuid); echo "$MUTID" > "B-mutation-id.txt"
cat > "B-mutate-args.json" <<EOF
{"teamSessionId":"$BROOT","memberInstanceId":"$INST","kind":"grant_instance","mutationId":"$MUTID","reason":"probe B: grant echo probe while running","actor":{"kind":"human"},"rules":[{"operationClass":"bash","matcher":{"kind":"exec","intent":{"tool":"bash","command":"echo probe"}},"effect":"allow"}]}
EOF
printf '{"teamSessionId":"%s"}' "$BROOT" > "B-intervention-args.json"
say "mutation id=$MUTID at=$(stamp)"
CHANGED=0
for a in 1 2 3 4 5; do
  rpc team override.mutatePermission  "B-mutate-args.json" "B-mutate-attempt$a.json" 7 >/dev/null
  CHANGED=$(jget "B-mutate-attempt$a.json" 'j.result.value&&j.result.value.data&&j.result.value.data.changed===true?1:0')
  say "mutate attempt=$a changed=$CHANGED body=$(head -c 400 "B-mutate-attempt$a.json")"
  [ "$CHANGED" = "1" ] && break
  rpc team intervention.list  "B-intervention-args.json" "B-intervention-$a.json" 8 >/dev/null 2>&1
  IID=$(jget "B-intervention-$a.json" '((j.result.value.data.cases||j.result.value.data.items||j.result.value.data.interventions||[]).find(c=>c.kind==="approval")||{}).interventionId||((j.result.value.data.cases||j.result.value.data.items||j.result.value.data.interventions||[]).find(c=>c.kind==="approval")||{}).id||""')
  say "intervention id=$IID"
  if [ -n "$IID" ]; then
    printf '{"teamSessionId":"%s","interventionId":"%s","action":"allow","note":"probe B allows the permission-mutation proposal"}' "$BROOT" "$IID" > "B-intervention-act-args.json"
    rpc team intervention.act  "B-intervention-act-args.json" "B-intervention-act-$a.json" 8 >/dev/null
    cp "B-intervention-$a.json" "B-intervention.json" 2>/dev/null
    cp "B-intervention-act-$a.json" "B-intervention-act.json" 2>/dev/null
    sleep 0.5
  else
    sleep 1
  fi
done
say "changed=$CHANGED"
rpc team team.getProjection  "B-projection-args.json" "B-projection-after-changed.json" 9 >/dev/null
rpc api session/list '{"_request":{}}'  "B-sessionlist-after-changed.json" >/dev/null
say "after-changed running=$(jget "B-sessionlist-after-changed.json" '((j.result.value.items||[]).find(s=>s.sessionId==="'"$CHILD"'")||{}).running') lifecycle=$(jget "B-projection-after-changed.json" '((j.result.value.data.projection.members||[]).find(m=>m.instanceId==="'"$INST"'")||{}).lifecycle')"

# --- worker session records: locate the notice ---
if [ -n "$CHILD" ]; then
  for attempt in 1 2 3 4 5 6; do
    printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":99000000,"maxMessages":1}}' "$CHILD" > "B-cursor-args.json"
    rpc api session/page  "B-cursor-args.json" "B-cursor-probe.json" >/dev/null
    CUR=$(node -e 'try{const j=require("./B-cursor-probe.json");const m=(j.result.error&&j.result.error.message)||"";const x=m.match(/cursor (\d+)/);console.log(x?x[1]:"none")}catch(e){console.log("err")}')
    say "child cursor attempt=$attempt -> $CUR"
    if [ "$CUR" != "none" -a "$CUR" != "err" ]; then
      printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":500}}' "$CHILD" "$CUR" > "B-child-page-final-args.json"
      rpc api session/page  "B-child-page-final-args.json" "B-child-page-final.json" >/dev/null
      HITS=$(node -e '
        const fs=require("fs");
        let j={};try{j=JSON.parse(fs.readFileSync("B-child-page-final.json","utf8"))}catch(e){}
        const recs=(j.result&&j.result.value&&j.result.value.records)||[];
        const lines=[];let hits=0;
        for(const r of recs){const e=r.event||r;
          const text=JSON.stringify(e.data||{});
          if(text.includes("[team-perm-changed")){
            hits++;
            lines.push("seq="+e.seq+" time="+e.time+" type="+e.type+" target="+((e.data&&e.data.target)||"")+"\n"+text.slice(0,1200));
          }
        }
        fs.writeFileSync("B-notice.txt","records="+recs.length+" permChangedHits="+hits+"\n\n"+lines.join("\n\n---\n\n"));
        console.log(hits);
      ')
      say "child pages records/hits: $(head -1 "B-notice.txt") hits=$HITS"
      [ "$HITS" != "0" ] && break
    fi
    sleep 3
  done
fi
say "B capture state at notice: $(jget "B-projection-after-changed.json" 'JSON.stringify((j.result.value.data.projection.members||[]).find(m=>m.instanceId==="'"$INST"'"))')"
stop
say "B done"
