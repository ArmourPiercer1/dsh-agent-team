#!/usr/bin/env bash
# Probes C and D — install-time ask-lane refusals on the shipped rc.2 host.
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/CD-run.log"
: > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

WS=$(workspace_path)
boot 3 || { say "BOOT FAILED"; cp "$LOGD/r188-w2-host-3.log" "$EV/host-3-bootfail.log"; exit 1; }
say "boot3 ok workspace=$WS"

say "catalog.list $(rpc team catalog.list '{}' C-catalog-list.json 1 | tee -a "$LOG")"
say "C record: $(jget "$EV/C-catalog-list.json" 'JSON.stringify((j.result.value.data.blueprints||[]).find(b=>b.blueprintId==="r186.ask.unenforceable"))')"
say "D record: $(jget "$EV/C-catalog-list.json" 'JSON.stringify((j.result.value.data.blueprints||[]).find(b=>b.blueprintId==="r186.ask.without.control"))')"

# ---- C ----
say "C catalog.get $(rpc team catalog.get '{"blueprintId":"r186.ask.unenforceable"}' C-catalog-get.json 1 | tee -a "$LOG")"
say "C catalog.get ok=$(jget "$EV/C-catalog-get.json" 'j.result.ok')"
CROOT="session-$(uuid)"; echo "$CROOT" > "$EV/C-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"%s"}' "$CROOT" "$WS" > "$EV/C-create-args.json"
say "C team.create $(rpc team team.create "$EV/C-create-args.json" C-create.json 2 | tee -a "$LOG")"
say "C create body: $(cat "$EV/C-create.json")"
say "C create ok=$(jget "$EV/C-create.json" 'j.result.ok') code=$(jget "$EV/C-create.json" 'j.result.error&&j.result.error.code')"
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-intervention-args.json"
say "C intervention.list $(rpc team intervention.list "$EV/C-intervention-args.json" C03-intervention-list.json 8 | tee -a "$LOG")"
say "C intervention body: $(head -c 700 "$EV/C03-intervention-list.json")"
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-projection-args.json"
say "C getProjection $(rpc team team.getProjection "$EV/C-projection-args.json" C03-projection.json 9 | tee -a "$LOG")"
say "C projection body: $(head -c 700 "$EV/C03-projection.json")"
{
  echo "checked at $(stamp)"
  echo "C rootSessionId=$CROOT"
  for p in /work/report.md "$WS/report.md" "$WS/work/report.md"; do
    if [ -e "$p" ]; then echo "EXISTS $p"; else echo "ABSENT $p"; fi
  done
  echo "host-team-domain C root occurrences:"
  grep -c "$CROOT" "$H/storages/team_domain.json" 2>/dev/null || echo "team_domain.json absent"
} > "$EV/C-absence-check.txt"
say "C absence: $(tr '\n' ' ' < "$EV/C-absence-check.txt")"

# ---- D ----
say "D catalog.get $(rpc team catalog.get '{"blueprintId":"r186.ask.without.control"}' D-catalog-get.json 1 | tee -a "$LOG")"
say "D catalog.get body: $(cat "$EV/D-catalog-get.json")"
DROOT="session-$(uuid)"; echo "$DROOT" > "$EV/D-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.without.control","blueprintRevision":1,"workspace":"%s"}' "$DROOT" "$WS" > "$EV/D-create-args.json"
say "D team.create $(rpc team team.create "$EV/D-create-args.json" D-create.json 2 | tee -a "$LOG")"
say "D create body: $(cat "$EV/D-create.json")"
say "D create ok=$(jget "$EV/D-create.json" 'j.result.ok') code=$(jget "$EV/D-create.json" 'j.result.error&&j.result.error.code')"
{ echo "checked at $(stamp)"; echo "D rootSessionId=$DROOT"; grep -c "$DROOT" "$H/storages/team_domain.json" 2>/dev/null || echo "team_domain.json absent"; } > "$EV/D-absence-check.txt"
say "D absence: $(tr '\n' ' ' < "$EV/D-absence-check.txt")"

# raw domain summary for post-hoc inspection
node -e '
const fs=require("fs");
try{const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
  const t=j.tables||{};const out=[];
  for(const [k,v] of Object.entries(t)) out.push(k+" rows="+(Array.isArray(v)?v.length:Object.keys(v||{}).length));
  console.log(out.join("\n"));}catch(e){console.log("team_domain read error: "+e.message)}' "$H/storages/team_domain.json" > "$EV/post-hoc-team-domain-summary.txt" 2>&1

stop
CODE=$(curl -s -o /dev/null -w '%{http_code}' -m 3 "$BASE/" 2>/dev/null || echo 000); CODE=${CODE:-000}
SS=$(ss -ltnp 2>/dev/null | grep ':3291' || echo EMPTY)
printf 'portAfter=%s\nss=%s\ntime=%s\n' "$CODE" "$SS" "$(stamp)" > "$EV/CD-port-after.txt"
say "CD done portAfter=$CODE ss=$SS"
