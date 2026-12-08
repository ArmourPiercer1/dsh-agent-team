#!/usr/bin/env bash
# Probe E2 — both plugin-shipped team presets must be listed and readable.
set -uo pipefail
cd "$(dirname "$0")"; . ./lib.sh
LOG="$EV/E2-run.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }
boot 7 || { say "BOOT FAILED"; exit 1; }
say "boot7 ok"
say "list $(rpc api agentPresets/list '{}' E2-agentpresets-list.json | tee -a "$LOG")"
say "list body: $(cat E2-agentpresets-list.json)"
for p in team-standard team-cordis; do
  say "read $p $(rpc api agentPresets/read "{\"agentPreset\":\"$p\"}" "E2-preset-$p.json" | tee -a "$LOG")"
  say "$p body-start: $(head -c 320 "E2-preset-$p.json" | tr '\n' ' ')"
  node -e '
    const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
    const v=j.result&&j.result.value;const txt=typeof v==="string"?v:JSON.stringify(v&&v.content||v&&v.preset||v||"");
    console.log(process.argv[2]+" result.ok="+(j.result&&j.result.ok)+" valueType="+(typeof v)+" textLen="+txt.length+" lines="+txt.split("\n").length);
  ' "E2-preset-$p.json" "$p" | tee -a "$LOG"
done
stop
CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "$BASE/" 2>/dev/null); CODE=${CODE:-000}
SS=$(ss -ltnp 2>/dev/null | grep ':3291' || echo EMPTY)
printf 'portAfter=%s\nss=%s\ntime=%s\n' "$CODE" "$SS" "$(stamp)" > E2-port-after.txt
say "E2 done portAfter=$CODE ss=$SS"
