#!/usr/bin/env bash
# Final capture + teardown proof: session/list after C/D/E, port state.
set -uo pipefail
cd "$(dirname "$0")"; . ./lib.sh
LOG="$EV/final-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }
boot 8 || { say "BOOT FAILED"; exit 1; }
say "boot8 ok"
say "session/list $(rpc api session/list '{"_request":{}}' final-sessionlist.json | tee -a "$LOG")"
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync("final-sessionlist.json","utf8"));const items=j.result.value.items||[];
console.log("sessions="+items.length+" running="+items.filter(i=>i.running).length);
fs.writeFileSync("final-sessionlist-summary.txt",items.map(i=>[i.sessionId,i.running,i.title||i.kind||""].join("\t")).join("\n")+"\n");
' | tee -a "$LOG"
CPROJ=$(jget C-after-projection.json '(j.result.value.data.projection.members||[]).map(m=>m.instanceId+":"+m.templateId+":"+m.lifecycle).join(",")')
say "C projection members=$CPROJ"
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const t=j.tables||{};const binds=t.session_bindings||{};
const rows=Object.entries(binds).map(([k,v])=>typeof v==="string"?JSON.parse(v):v);
const s=fs.readFileSync("C-root.txt","utf8").trim();
console.log("C bindings:",JSON.stringify(rows.filter(r=>JSON.stringify(r).includes(s))));
' "$H/storages/team_domain.json" | tee -a "$LOG"
stop
CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "$BASE/" 2>/dev/null); CODE=${CODE:-000}
SS=$(ss -ltnp 2>/dev/null | grep ':3291' || echo EMPTY)
printf 'portAfter=%s\nss=%s\ntime=%s\n' "$CODE" "$SS" "$(stamp)" > port-after.txt
say "FINAL portAfter=$CODE ss=$SS"
