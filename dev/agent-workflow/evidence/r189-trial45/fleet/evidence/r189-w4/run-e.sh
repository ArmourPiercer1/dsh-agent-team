#!/usr/bin/env bash
# Probe E: real leader->worker bash(ask)->officer control->allow->result chain
#          + E2 agent presets (team-standard / team-cordis / a5sf-governed-member).
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
BASE=http://127.0.0.1:3297
RPC="python3 ./rpc.py $BASE"
H="$WT/tests/homes/r189-w4"
WS="$H/trial-workspace"
LOG=E-run.log; : > "$LOG"
say(){ echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
jget(){ node -e 'try{const j=require("./"+process.argv[1]);console.log(eval("j."+process.argv[2])??"")}catch(e){console.log("ERR")}' "$1" "$2"; }
uuid(){ python3 -c 'import uuid;print(uuid.uuid4())'; }
cursor_of(){ printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":99000000,"maxMessages":1}}' "$1" > E-cur-args.json
  $RPC api session/page E-cur-args.json E-cur-probe.json >/dev/null 2>&1
  node -e 'try{const j=require("./E-cur-probe.json");const m=(j.result.error&&j.result.error.message)||"";const x=m.match(/cursor (\d+)/);console.log(x?x[1]:"none")}catch(e){console.log("err")}'; }
page_of(){ printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":500}}' "$1" "$2" > E-page-args.json
  $RPC api session/page E-page-args.json "$3" >/dev/null 2>&1; }

# ---- E2: presets (list already captured as E-presets-list.json) ----
say "E2 list=$(jq -c '[.result.value.presets[].id]' E-presets-list.json)"
for p in team-standard team-cordis a5sf-governed-member; do
  printf '{"agentPreset":"%s"}' "$p" > "E-preset-$p-args.json"
  $RPC api agentPresets/read "E-preset-$p-args.json" "E-preset-$p.json" | tee -a "$LOG"
  node -e '
    const j=require("./E-preset-"+process.argv[1]+".json");
    const c=(j.result&&j.result.value&&(j.result.value.content||j.result.value.text))||"";
    console.log(process.argv[1]+" len="+c.length+" lines="+(c?c.split("\n").length:0)+" head="+JSON.stringify(c.slice(0,60)));
  ' "$p" | tee -a "$LOG"
done

# ---- E1: real chain on a fresh trial-team root ----
ER="session-$(uuid)"; echo "$ER" > E-root.txt
jq -cn --arg s "$ER" --arg w "$WS" '{rootSessionId:$s,blueprintId:"trial-team",blueprintRevision:4,workspace:$w}' > E-create-args.json
$RPC team-remote team.create E-create-args.json E-create.json 2 | tee -a "$LOG"
say "E create ok=$(jget E-create.json 'result.ok')"
PROMPT='Create one worker member (label worker-e) and then delegate exactly this task to that worker: run the shell command `echo hello` and report the command stdout. Do not run the command yourself. Wait for the result and report it.'
node -e '
const fs=require("fs");const root=fs.readFileSync("E-root.txt","utf8").trim();
const p={request:{requestId:"req-e-1",sessionId:root,mode:"queue",content:[{type:"text",text:process.argv[1]}]}};
fs.writeFileSync("E-prompt-args.json",JSON.stringify(p));' "$PROMPT"
$RPC api session/prompt E-prompt-args.json E-prompt.json | tee -a "$LOG"
say "E prompt body=$(head -c 300 E-prompt.json)"

DONE=0
for i in $(seq 1 100); do
  $RPC team-remote team.getProjection "{\"teamSessionId\":\"$ER\"}" E-projection-latest.json 9 >/dev/null 2>&1
  $RPC team-remote team.getLedgerPage "{\"teamSessionId\":\"$ER\",\"afterSequence\":0,\"limit\":200}" E-ledger.json 6 >/dev/null 2>&1
  $RPC team-remote intervention.list "{\"teamSessionId\":\"$ER\"}" E-intervention-latest.json 8 >/dev/null 2>&1
  CHILD=$(jget E-projection-latest.json 'result.value.data.projection.members.find(m=>m.templateId==="worker").childSessionId' 2>/dev/null)
  OFFICER=$(jget E-projection-latest.json 'result.value.data.projection.members.find(m=>m.templateId==="officer").childSessionId' 2>/dev/null)
  [ -n "$CHILD" ] && [ "$CHILD" != "ERR" ] && { C=$(cursor_of "$CHILD"); [ "$C" != none ] && [ "$C" != err ] && page_of "$CHILD" "$C" E-worker-page-latest.json; }
  [ -n "$OFFICER" ] && [ "$OFFICER" != "ERR" ] && { O=$(cursor_of "$OFFICER"); [ "$O" != none ] && [ "$O" != err ] && page_of "$OFFICER" "$O" E-officer-page-latest.json; }
  HELLO=$(node -e 'try{const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];console.log(r.some(x=>JSON.stringify((x.event||x).data||{}).includes("hello"))?"hello":"no")}catch(e){console.log("no")}')
  DEC=$(jq -c '[.result.value.data.entries[]?|select(.factType=="control-decision-recorded")|{seq:.sequence,decision:.payload.decision}]' E-ledger.json 2>/dev/null)
  say "poll i=$i child=${CHILD:0:30} hello=$HELLO dec=$DEC"
  if [ "$HELLO" = hello ] && [ "$DEC" != "[]" ] && [ -n "$DEC" ]; then
    END=$(node -e 'try{const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];console.log(r.some(x=>(x.event||x).type==="turn/end")?"end":"open")}catch(e){console.log("open")}')
    say "hello+decision seen turnEnd=$END"
    [ "$END" = end ] && { DONE=1; break; }
  fi
  sleep 5
done
say "E poll done done=$DONE"

# final captures
$RPC team-remote team.getProjection "{\"teamSessionId\":\"$ER\"}" E-projection-final.json 9 >/dev/null
$RPC team-remote team.getLedgerPage "{\"teamSessionId\":\"$ER\",\"afterSequence\":0,\"limit\":200}" E-ledger-final.json 6 >/dev/null
$RPC team-remote intervention.list "{\"teamSessionId\":\"$ER\"}" E-interventions-final.json 8 >/dev/null
$RPC api session/list '{"_request":{}}' E-sessionlist-final.json >/dev/null
$RPC team-remote team.listRoots '{}' E-listroots-final.json 3 >/dev/null
CHILD=$(jget E-projection-final.json 'result.value.data.projection.members.find(m=>m.templateId==="worker").childSessionId' 2>/dev/null)
[ -n "$CHILD" ] && [ "$CHILD" != ERR ] && { C=$(cursor_of "$CHILD"); page_of "$CHILD" "$C" E-worker-page-final.json; }
OFFICER=$(jget E-projection-final.json 'result.value.data.projection.members.find(m=>m.templateId==="officer").childSessionId' 2>/dev/null)
[ -n "$OFFICER" ] && [ "$OFFICER" != ERR ] && { O=$(cursor_of "$OFFICER"); page_of "$OFFICER" "$O" E-officer-page-final.json; }
RS=$(jq -r '.result.value.data.projection.ledger.latestSequence // 0' E-projection-final.json 2>/dev/null)
printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":600}}' "$ER" "${RS:-0}" > E-root-page-args.json
$RPC api session/page E-root-page-args.json E-root-page.json >/dev/null 2>&1

# operations snapshot for this team
node -e '
const fs=require("fs");const root=fs.readFileSync("E-root.txt","utf8").trim();
const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const t=j.tables||{};
const rows=Object.entries(t.operations||{}).map(([k,v])=>({key:k,phase:v.phase,generation:v.generation,intent:JSON.stringify(v.intent||"").slice(0,300),failureDiagnostic:v.failureDiagnostic||null}));
const mine=rows.filter(r=>r.intent.includes(root)||r.intent.includes("worker-e"));
fs.writeFileSync("E-operations-all.json",JSON.stringify(rows,null,1));
fs.writeFileSync("E-operations-mine.json",JSON.stringify(mine,null,1));
console.log("ops all="+rows.length+" mine="+mine.length+" phases="+mine.map(r=>r.phase).join(","));
' "$H/storages/team_domain.json" | tee -a "$LOG"
say "E done done=$DONE root=$ER"
