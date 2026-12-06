#!/usr/bin/env bash
# Probe C8 for r190-w2: full host restart -> ledger byte-stability -> same TK-1 replay
# must STILL be TEAM_RUNTIME_OPERATION_FAILED (not changed by the restart).
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/run-C8.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

CROOT=$(cat "$EV/C-root.txt"); TK1=$(cat "$EV/C-token.txt")
say "C8 root=$CROOT TK1=$TK1"

# snapshot before restart
cp "$H/storages/team_domain.json" "$EV/C8-ledger-before-restart.json"
OPS_BEFORE=$(node -e 'console.log(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).tables.operations||{}).length)' "$EV/C8-ledger-before-restart.json")
DIAG_BEFORE=$(ops_of_root "$CROOT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s);console.log(a.map(o=>o.failureDiagnostic).filter(Boolean)[0]||"")})')
printf '%s\n' "$DIAG_BEFORE" > "$EV/C8-before-diag.txt"
say "C8 before: opsTotal=$OPS_BEFORE"
say "C8 before diag=$DIAG_BEFORE"
say "C8 before PREPARED: $(prepared_scan | tr '\n' ' ')"
say "C8 before port: $(curl -s -o /dev/null -w '%{http_code}' -m 3 http://127.0.0.1:3301/)"

# --- the required restart path (r190 scripts; the r169 teardown file is empty) ---
say "C8 teardown: $(bash "$WT/.artifacts/r190/teardown-r190-w2.sh" 2>&1 | tee -a "$LOG")"
sleep 1
boot C8 || { say "C8 BOOT FAILED -> ENV_BLOCK"; exit 1; }
say "C8 boot ok (new token/cookie)"

# ledger after restart
cp "$H/storages/team_domain.json" "$EV/C8-ledger-after-restart.json"
OPS_AFTER=$(node -e 'console.log(Object.keys(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).tables.operations||{}).length)' "$EV/C8-ledger-after-restart.json")
DIAG_AFTER=$(ops_of_root "$CROOT" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const a=JSON.parse(s);console.log(a.map(o=>o.failureDiagnostic).filter(Boolean)[0]||"")})')
say "C8 after: opsTotal=$OPS_AFTER"
say "C8 after diag=$DIAG_AFTER"
say "C8 after PREPARED: $(prepared_scan | tr '\n' ' ')"
say "C8 diag byte-identical: $([ "$DIAG_BEFORE" = "$DIAG_AFTER" ] && echo YES || echo NO)"

# replay TK-1 after restart
say "C8 replay TK1 $(rpc team member.create "$EV/C-member-create-args.json" C8-replay-after-restart.json 9 | tee -a "$LOG")"
node -e '
const fs=require("fs");const ev=process.argv[1]+"/";
const rd=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const j=rd(ev+"C8-replay-after-restart.json");
const e=(j.result||{}).error||{};
const d=((e.details||{}).cause||{}).details||{};
const beforeDiag=fs.readFileSync(ev+"C8-before-diag.txt","utf8").replace(/\n$/,"");
const out={outerCode:e.code??null,providerCode:d.providerCode??null,operationId:d.operationId??null,
  diag:d.failureDiagnostic??null,diagEqualsBefore:d.failureDiagnostic===beforeDiag,message:e.message??null,
  opsBeforeRestart:Number(process.argv[2]),opsAfterRestart:Number(process.argv[3])};
fs.writeFileSync(ev+"C8-verdict.json",JSON.stringify(out,null,2));
console.log(JSON.stringify(out,null,1));
' "$EV" "$OPS_BEFORE" "$OPS_AFTER" | tee -a "$LOG"
say "C8 done (host left running)"
