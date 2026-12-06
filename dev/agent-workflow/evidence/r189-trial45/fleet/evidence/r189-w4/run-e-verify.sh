#!/usr/bin/env bash
# Probe E verification: ordered facts for the real chain; then G samples (6x, 10s).
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
RPC="python3 ./rpc.py http://127.0.0.1:3297"
H="$WT/tests/homes/r189-w4"
LOG=E-run.log
say(){ echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
ER=$(cat E-root.txt)
cursor_of(){ printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":99000000,"maxMessages":1}}' "$1" > E-cur-args.json
  $RPC api session/page E-cur-args.json E-cur-probe.json >/dev/null 2>&1
  node -e 'try{const j=require("./E-cur-probe.json");const m=(j.result.error&&j.result.error.message)||"";const x=m.match(/cursor (\d+)/);console.log(x?x[1]:"none")}catch(e){console.log("err")}'; }
page_of(){ printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":600}}' "$1" "$2" > E-page-args.json
  $RPC api session/page E-page-args.json "$3" >/dev/null 2>&1; }
w(){ local name=$1; shift; jq -cn "$*" > "E-args-$name.json"; $RPC team-remote "$name" "E-args-$name.json" "E-out-$name.json" "$@" >/dev/null 2>&1; }

# projections / ledger
jq -cn --arg t "$ER" '{teamSessionId:$t}' > E-proj-args.json
$RPC team-remote team.getProjection E-proj-args.json E-projection-final.json 9 >/dev/null
jq -cn --arg t "$ER" '{teamSessionId:$t,afterSequence:0,limit:300}' > E-ledger-args.json
$RPC team-remote team.getLedgerPage E-ledger-args.json E-ledger-final.json 6 >/dev/null
jq -cn --arg t "$ER" '{teamSessionId:$t}' > E-interventions-args.json
$RPC team-remote intervention.list E-interventions-args.json E-interventions-final.json 8 >/dev/null
$RPC api session/list '{"_request":{}}' E-sessionlist-final.json >/dev/null
$RPC team-remote team.listRoots '{}' E-listroots-final.json 3 >/dev/null

# child pages
for who in worker officer; do
  CS=$(jq -r --arg w "$who" '.result.value.data.projection.members[]|select(.templateId==$w)|.childSessionId//empty' E-projection-final.json)
  echo "$CS" > "E-$who-child.txt"
  C=$(cursor_of "$CS"); echo "$who child=$CS cursor=$C"
  [ "$C" != none ] && [ "$C" != err ] && page_of "$CS" "$C" "E-$who-page-final.json"
done

# ordered facts from ledger
jq -r '.result.value.data.entries[]? | "\(.sequence)\t\(.factType)\t\(.payload.decision//"")\t\(.payload.requestId//"")"' E-ledger-final.json > E-ledger-facts.tsv
say "E ledger facts:"; cat E-ledger-facts.tsv | tee -a "$LOG"

# worker tool call / result
node -e '
const fs=require("fs");
for(const who of ["worker","officer"]){
 let j={};try{j=JSON.parse(fs.readFileSync("E-"+who+"-page-final.json","utf8"))}catch(e){}
 const r=(j.result&&j.result.value&&j.result.value.records)||[];
 const keep=r.filter(x=>{const e=(x.event||x);return ["tool/call","tool/result","turn/end","user/message","team/notice"].includes(e.type)});
 console.log("== "+who+" records="+r.length);
 for(const x of keep){const e=x.event||x;const s=JSON.stringify(e.data||{});console.log("seq="+e.seq+" "+e.type+" t="+e.time+" "+s.slice(0,260));}
}' > E-child-facts.txt 2>&1
say "E child facts:"; cat E-child-facts.txt | tee -a "$LOG"

# operations (whole domain) - PREPARED check
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const t=j.tables||{};
const rows=Object.entries(t.operations||{}).map(([k,v])=>({key:k,phase:v.phase,generation:v.generation,operationId:v.operationId,intent:JSON.stringify(v.intent||"").slice(0,240),failureDiagnostic:v.failureDiagnostic||null}));
fs.writeFileSync("E-operations-all.json",JSON.stringify(rows,null,1));
const prepared=rows.filter(r=>r.phase==="PREPARED");
fs.writeFileSync("E-preppared-check.json",JSON.stringify({count:rows.length,prepared},null,1));
console.log("ops="+rows.length+" prepared="+prepared.length+" phases="+JSON.stringify(rows.map(r=>r.phase)));
' "$H/storages/team_domain.json" | tee -a "$LOG"

# ---- G: 6 samples after confirmed completion ----
: > G-samples.jsonl
for s in 1 2 3 4 5 6; do
  jq -cn --arg t "$ER" '{teamSessionId:$t}' > G-proj-args.json
  $RPC team-remote team.getProjection G-proj-args.json "G-proj-$s.json" 9 >/dev/null 2>&1
  $RPC api session/list '{"_request":{}}' "G-sessionlist-$s.json" >/dev/null 2>&1
  $RPC team-remote team.listRoots '{}' "G-roots-$s.json" 3 >/dev/null 2>&1
  node -e '
    const fs=require("fs");const s=process.argv[1];const ER=process.argv[2];
    let proj={},sl={},roots={};
    try{proj=JSON.parse(fs.readFileSync("G-proj-"+s+".json","utf8"))}catch(e){}
    try{sl=JSON.parse(fs.readFileSync("G-sessionlist-"+s+".json","utf8"))}catch(e){}
    try{roots=JSON.parse(fs.readFileSync("G-roots-"+s+".json","utf8"))}catch(e){}
    const p=(proj.result&&proj.result.value&&proj.result.value.data&&proj.result.value.data.projection)||{};
    const items=(sl.result&&sl.result.value&&sl.result.value.items)||[];
    const byId=Object.fromEntries(items.map(i=>[i.sessionId,i]));
    const members=(p.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle,
      lastActivityAt:m.lastActivityAt||null,
      childSessionId:m.childSessionId||null,sessionRunning:m.childSessionId&&byId[m.childSessionId]?byId[m.childSessionId].running:null}));
    const runningSessions=items.filter(i=>i.running===true).map(i=>i.sessionId);
    const root=(roots.result&&roots.result.value&&roots.result.value.data&&roots.result.value.data.roots||[]).find(r=>r.rootSessionId===ER);
    const out={sample:Number(s),at:new Date().toISOString(),members,runningSessions,
      runningMemberCount:members.filter(m=>m.lifecycle==="RUNNING").length,
      runningSessionOfTeam:members.filter(m=>m.childSessionId&&byId[m.childSessionId]&&byId[m.childSessionId].running).map(m=>m.childSessionId),
      pendingControlCount:(p.ledger||{}).pendingControlCount,root:root||null};
    fs.appendFileSync("G-samples.jsonl",JSON.stringify(out)+"\n");
    console.log("sample "+s+" runningMembers="+out.runningMemberCount+" runningTeamSessions="+out.runningSessionOfTeam.length+" pendingControl="+out.pendingControlCount+" lifecycles="+members.map(m=>m.templateId+":"+m.lifecycle).join(","));
  ' "$s" "$ER" | tee -a "$LOG"
  [ "$s" -lt 6 ] && sleep 10
done
say "E/G done"
