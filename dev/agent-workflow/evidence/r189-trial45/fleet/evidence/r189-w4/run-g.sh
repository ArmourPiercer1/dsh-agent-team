#!/usr/bin/env bash
# Probe G (re-run, correct args files): 6 samples x 10s of getProjection v9 + session/list + listRoots v3.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$(dirname "$0")"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
export DSH_TOKEN=$(grep -o 'token=[A-Za-z0-9_-]*' "$WT/.artifacts/r189/logs/boot-r189-w4.log" | tail -1 | cut -d= -f2)
RPC="python3 ./rpc.py http://127.0.0.1:3297"
ER=$(cat E-root.txt)
LOG=G-run.log; : > "$LOG"
say(){ echo "$(date -u +%FT%TZ) $*" | tee -a "$LOG"; }
jq -cn --arg t "$ER" '{teamSessionId:$t}' > G-proj-args.json
echo '{"_request":{}}' > G-sl-args.json
: > G-samples.jsonl
for s in 1 2 3 4 5 6; do
  $RPC team-remote team.getProjection G-proj-args.json "G-proj-$s.json" 9 >/dev/null 2>&1
  $RPC api session/list G-sl-args.json "G-sessionlist-$s.json" >/dev/null 2>&1
  $RPC team-remote team.listRoots /tmp/empty.json "G-roots-$s.json" 3 >/dev/null 2>&1
  node -e '
    const fs=require("fs");const s=process.argv[1],ER=process.argv[2];
    const rd=f=>{try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch(e){return {}}};
    const proj=rd("G-proj-"+s+".json"), sl=rd("G-sessionlist-"+s+".json"), roots=rd("G-roots-"+s+".json");
    const p=(proj.result&&proj.result.value&&proj.result.value.data&&proj.result.value.data.projection)||{};
    const items=(sl.result&&sl.result.value&&sl.result.value.items)||[];
    const byId=Object.fromEntries(items.map(i=>[i.sessionId,i]));
    const members=(p.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle,
      liveActivity:m.liveActivity===undefined?null:m.liveActivity,
      childSessionId:m.childSessionId||null,sessionRunning:m.childSessionId&&byId[m.childSessionId]?byId[m.childSessionId].running:null,
      sessionBlank:m.childSessionId&&byId[m.childSessionId]?byId[m.childSessionId].blank:null}));
    const runningSessions=items.filter(i=>i.running===true).map(i=>i.sessionId);
    const root=((roots.result&&roots.result.value&&roots.result.value.data&&roots.result.value.data.roots)||[]).find(r=>r.rootSessionId===ER);
    const out={sample:Number(s),at:new Date().toISOString(),members,runningSessions,
      runningMemberCount:members.filter(m=>m.lifecycle==="RUNNING").length,
      runningTeamChildSessions:members.filter(m=>m.sessionRunning===true).map(m=>m.childSessionId),
      pendingControlCount:(p.ledger||{}).pendingControlCount,
      root:root?{live:root.live,memberCount:root.memberCount}:null};
    fs.appendFileSync("G-samples.jsonl",JSON.stringify(out)+"\n");
    console.log("sample "+s+" lifecycles="+members.map(m=>m.templateId+":"+m.lifecycle).join(",")
      +" liveActivity="+JSON.stringify(members.map(m=>m.liveActivity))
      +" teamChildRunning="+out.runningTeamChildSessions.length
      +" anyRunningSession="+runningSessions.length+" pendingControl="+out.pendingControlCount);
  ' "$s" "$ER" | tee -a "$LOG"
  [ "$s" -lt 6 ] && sleep 10
done
say "G done"
