#!/usr/bin/env bash
# Probes E (real delegation chain), E2 (presets), G (badge data source), and final
# PREPARED / orphan-session audit for r189-w2.
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/EG-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }
WS=$(workspace_path)

boot EG1 || { say "BOOT FAILED"; exit 1; }
say "boot EG1 ok"

ER="session-$(uuid)"; echo "$ER" > E-root.txt
printf '{"rootSessionId":"%s","blueprintId":"trial-team","blueprintRevision":4,"workspace":"%s"}' "$ER" "$WS" > E-create-args.json
say "E team.create $(rpc team team.create E-create-args.json E-create.json 2 | tee -a "$LOG")"
say "E create ok=$(jget E-create.json 'j.result.ok')"

PROMPT='Create one worker member (label worker-e) and then delegate exactly this task to that worker: run the shell command `echo hello` and report the command stdout. Do not run the command yourself. Wait for the result and report it.'
node -e '
const fs=require("fs");const root=fs.readFileSync("E-root.txt","utf8").trim();
const p={request:{requestId:"req-e-1",sessionId:root,mode:"queue",content:[{type:"text",text:process.argv[1]}]}};
fs.writeFileSync("E-prompt-args.json",JSON.stringify(p));' "$PROMPT"
say "E session/prompt $(rpc api session/prompt E-prompt-args.json E-prompt.json | tee -a "$LOG")"
say "E prompt body=$(head -c 400 E-prompt.json)"

PROJ=E-projection-latest.json
LEDGER=E-ledger.json
cursor_of() {
  printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":99000000,"maxMessages":1}}' "$1" > E-cur-args.json
  rpc api session/page E-cur-args.json E-cur-probe.json >/dev/null 2>&1
  node -e 'try{const j=require("./E-cur-probe.json");const m=(j.result.error&&j.result.error.message)||"";const x=m.match(/cursor (\d+)/);console.log(x?x[1]:"none")}catch(e){console.log("err")}'
}
page_of() {
  printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":500}}' "$1" "$2" > E-page-args.json
  rpc api session/page E-page-args.json "$3" >/dev/null 2>&1
}

DONE=0
for i in $(seq 1 90); do
  rpc team team.getProjection "{\"teamSessionId\":\"$ER\"}" "$PROJ" 9 >/dev/null 2>&1
  rpc team team.getLedgerPage "{\"teamSessionId\":\"$ER\",\"afterSequence\":0,\"limit\":200}" "$LEDGER" 6 >/dev/null 2>&1
  rpc team intervention.list "{\"teamSessionId\":\"$ER\"}" E-intervention-latest.json 8 >/dev/null 2>&1
  CHILD=$(jget "$PROJ" '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="worker")||{}).childSessionId||""')
  OFFICER=$(jget "$PROJ" '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="officer")||{}).childSessionId||""')
  if [ -n "$CHILD" ]; then
    C=$(cursor_of "$CHILD")
    if [ "$C" != "none" ] && [ "$C" != "err" ]; then page_of "$CHILD" "$C" E-worker-page-latest.json; fi
  fi
  if [ -n "$OFFICER" ]; then
    O=$(cursor_of "$OFFICER")
    if [ "$O" != "none" ] && [ "$O" != "err" ]; then page_of "$OFFICER" "$O" E-officer-page.json; fi
  fi
  HELLO=$(node -e 'try{const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];let h=false;for(const x of r){const ev=x.event||x;if(ev.type==="tool/result"&&JSON.stringify(ev.data||{}).includes("hello"))h=true;}console.log(h?"hello":"no")}catch(e){console.log("no")}')
  DEC=$(jget "$LEDGER" 'JSON.stringify((j.result.value.data.entries||[]).filter(e=>e.factType==="control-decision-recorded").map(e=>({seq:e.sequence,decision:e.payload&&e.payload.decision})))')
  say "poll i=$i worker=${CHILD:0:26} hello=$HELLO decision=$DEC"
  if [ "$HELLO" = "hello" ] && [ "$DEC" != "[]" ] && [ "$DEC" != "ERR:undefined" ] && [ "$DEC" != "undefined" ]; then
    END=$(node -e 'try{const j=require("./E-worker-page-latest.json");const r=(j.result.value&&j.result.value.records)||[];console.log(r.some(x=>(x.event||x).type==="turn/end")?"end":"open")}catch(e){console.log("open")}')
    CLOSED=$(jget "$LEDGER" '(j.result.value.data.entries||[]).some(e=>e.factType==="activity-interval-closed")')
    say "hello+decision seen, turnEnd=$END intervalClosed=$CLOSED"
    if [ "$END" = "end" ]; then DONE=1; break; fi
  fi
  sleep 5
done
say "E polling done done=$DONE"

rpc team team.getProjection "{\"teamSessionId\":\"$ER\"}" E-projection-final.json 9 >/dev/null
rpc team team.getLedgerPage "{\"teamSessionId\":\"$ER\",\"afterSequence\":0,\"limit\":200}" E-ledger-final.json 6 >/dev/null
rpc team intervention.list "{\"teamSessionId\":\"$ER\"}" E-interventions-final.json 8 >/dev/null
rpc api session/list '{"_request":{}}' E-sessionlist-final.json >/dev/null
ER_ROOT_PAGE_SEQ=$(jget E-projection-final.json '(j.result.value.data.projection.ledger||{}).latestSequence')
printf '{"request":{"address":{"kind":"session","sessionId":"%s"},"throughSeq":%s,"maxMessages":600}}' "$ER" "$ER_ROOT_PAGE_SEQ" > E-root-page-args.json
rpc api session/page E-root-page-args.json E-root-page.json >/dev/null 2>&1
CHILD=$(jget E-projection-final.json '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="worker")||{}).childSessionId||""')
if [ -n "$CHILD" ]; then C=$(cursor_of "$CHILD"); page_of "$CHILD" "$C" E-worker-page-final.json; fi
OFFICER=$(jget E-projection-final.json '((j.result.value.data.projection.members||[]).find(m=>m.templateId==="officer")||{}).childSessionId||""')
if [ -n "$OFFICER" ]; then O=$(cursor_of "$OFFICER"); page_of "$OFFICER" "$O" E-officer-page-final.json; fi

# E2 presets
say "E2 agentPresets/list $(rpc api agentPresets/list '{}' E2-agentpresets-list.json | tee -a "$LOG")"
say "E2 list body=$(head -c 900 E2-agentpresets-list.json)"
for p in team-standard team-cordis; do
  say "E2 read $p $(rpc api agentPresets/read "{\"agentPreset\":\"$p\"}" "E2-preset-$p.json" | tee -a "$LOG")"
  node -e '
    const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
    const v=j.result&&j.result.value;const txt=typeof v==="string"?v:JSON.stringify(v&&v.content||v&&v.preset||v||"");
    console.log(process.argv[2]+" result.ok="+(j.result&&j.result.ok)+" valueType="+(typeof v)+" textLen="+txt.length+" lines="+txt.split("\n").length);
  ' "E2-preset-$p.json" "$p" | tee -a "$LOG"
done

# G: 6 samples, 10s apart (only after E completion)
say "G start (E done=$DONE)"
: > G-samples.jsonl
for s in $(seq 1 6); do
  rpc team team.getProjection "{\"teamSessionId\":\"$ER\"}" "G-proj-$s.json" 9 >/dev/null 2>&1
  rpc api session/list '{"_request":{}}' "G-sessionlist-$s.json" >/dev/null 2>&1
  rpc team team.listRoots '{}' "G-roots-$s.json" 3 >/dev/null 2>&1
  node -e '
    const fs=require("fs");const s=process.argv[1];
    let proj={},sl={},roots={};
    try{proj=JSON.parse(fs.readFileSync("G-proj-"+s+".json","utf8"))}catch(e){}
    try{sl=JSON.parse(fs.readFileSync("G-sessionlist-"+s+".json","utf8"))}catch(e){}
    try{roots=JSON.parse(fs.readFileSync("G-roots-"+s+".json","utf8"))}catch(e){}
    const p=proj.result&&proj.result.value&&proj.result.value.data&&proj.result.value.data.projection||{};
    const items=(sl.result&&sl.result.value&&sl.result.value.items)||[];
    const byId=Object.fromEntries(items.map(i=>[i.sessionId,i]));
    const members=(p.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle,
      childSessionId:m.childSessionId||null,sessionRunning:m.childSessionId&&byId[m.childSessionId]?byId[m.childSessionId].running:null,
      lastActivityAt:m.liveActivity&&m.liveActivity.lastActivityAt||null}));
    const runningSessions=items.filter(i=>i.running===true).map(i=>i.sessionId);
    const root=(roots.result&&roots.result.value&&roots.result.value.data&&roots.result.value.data.roots||[]).find(r=>r.rootSessionId===process.argv[2]);
    const out={sample:Number(s),at:new Date().toISOString(),members,
      runningSessions,runningMemberCount:members.filter(m=>m.lifecycle==="RUNNING").length,
      pendingControlCount:(p.ledger||{}).pendingControlCount,root:root||null};
    fs.appendFileSync("G-samples.jsonl",JSON.stringify(out)+"\n");
    console.log("sample "+s+" runningMembers="+out.runningMemberCount+" runningSessions="+runningSessions.length+" pendingControl="+out.pendingControlCount);
  ' "$s" "$ER" | tee -a "$LOG"
  [ "$s" -lt 6 ] && sleep 10
done

# operations snapshot for E
node -e '
const fs=require("fs");const root=fs.readFileSync("E-root.txt","utf8").trim();
const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const t=j.tables||{};const ops=t.operations||{};
const rows=[];
for(const [k,v] of Object.entries(ops)){
  let o; try{o=typeof v==="string"?JSON.parse(v):v}catch(e){continue}
  const p=(o.intent||{}).payload||{};
  rows.push({key:k,phase:o.phase,generation:o.generation,childSessionId:o.childSessionId??null,label:p.label||null,root:p.rootSessionId||null,updatedAt:o.updatedAt});
}
const mine=rows.filter(r=>r.root===root||r.label==="worker-e");
fs.writeFileSync("E-operations-all.txt",JSON.stringify(rows,null,1));
fs.writeFileSync("E-operations-status.txt",JSON.stringify(mine,null,1));
console.log("operations all="+rows.length+" matching="+mine.length+" phases="+mine.map(r=>r.phase).join(","));
' "$H/storages/team_domain.json" | tee -a "$LOG"

# ---- H + F: orphan child sessions, workspace membership, PREPARED scan ----
node -e '
const fs=require("fs");const path=require("path");
const H=process.argv[1];
const ws=JSON.parse(fs.readFileSync(path.join(H,"storages/workspace.json"),"utf8"));
const allWsSessions=Object.values(ws.tables.workspaces||{}).flatMap(w=>w.sessionIds||[]);
const base=path.join(H,"sessions");
const out=[];
function walk(d){ for(const e of fs.readdirSync(d,{withFileTypes:true})){ const p=path.join(d,e.name); if(e.isDirectory()){ if(e.name.startsWith("session-team-child-")){ const f=path.join(p,"session.v4.jsonl.zstd"); const st=fs.existsSync(f)?fs.statSync(f):null; const pc=path.join(H,"storages/session_projcache/sessions",e.name+".json"); let seqs=null,identity=null; try{const j=JSON.parse(fs.readFileSync(pc,"utf8")); const rows=(j.record&&j.record.rows)||{}; seqs=[...new Set(Object.values(rows).map(r=>r.seq))]; identity=j.record&&j.record.identity||null;}catch(err){seqs="NO_PROJCACHE";} out.push({sessionId:e.name,path:p,bytes:st?st.size:null,seqs,identity,inWorkspace:allWsSessions.includes(e.name)}); } else walk(p); } } }
walk(base);
fs.writeFileSync("H-orphan-scan.json",JSON.stringify({orphans:out,workspaceSessionIds:allWsSessions},null,2));
console.log("orphan child sessions="+out.length+" "+out.map(o=>o.sessionId+"("+o.bytes+"B,seqs="+JSON.stringify(o.seqs)+",inWs="+o.inWorkspace+")").join(" "));
' "$H" | tee -a "$LOG"

node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const ops=j.tables.operations||{};
const rows=[];
for(const [k,v] of Object.entries(ops)){ let o; try{o=typeof v==="string"?JSON.parse(v):v}catch(e){continue} const p=(o.intent||{}).payload||{}; rows.push({key:k,phase:o.phase,label:p.label||null,root:p.rootSessionId||null,diagnostic:o.failureDiagnostic||null}); }
const prepared=rows.filter(r=>r.phase==="PREPARED");
fs.writeFileSync("F-prepared-scan.json",JSON.stringify({total:rows.length,prepared,all:rows},null,2));
console.log("F prepared="+prepared.length+" totalOps="+rows.length+" phases="+rows.map(r=>r.phase).join(","));
' "$H/storages/team_domain.json" | tee -a "$LOG"

stop
bash "$WT/.artifacts/r189/teardown-r189-w2.sh" > "$EV/port-after.txt" 2>&1
say "teardown: $(tr '\n' ' ' < "$EV/port-after.txt")"
CODE=$(grep -o 'portAfter=[0-9]*' "$EV/port-after.txt" | cut -d= -f2)
SS=$(grep -o 'ss=.*' "$EV/port-after.txt" | head -1)
say "EG done done=$DONE portAfter=$CODE $SS"
