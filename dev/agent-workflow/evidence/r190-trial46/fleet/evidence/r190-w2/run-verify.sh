#!/usr/bin/env bash
# Post-run verification: recompute the counters that run-C.sh printed as ERR:length
# (a probe-script bug: `jget file 'length'` instead of `jget file 'j.length'`),
# and add two more same-token replays after the C8 restart for determinism.
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/run-verify.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

CROOT=$(cat "$EV/C-root.txt"); TK1=$(cat "$EV/C-token.txt")
say "verify root=$CROOT"

nops() { node -e 'const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));console.log(Object.keys(j.tables.operations||{}).length)' "$1"; }
say "verify C3 ledger rows=$(nops "$EV/C3-ledger-after-create.json") (expect 1)"
say "verify C4 ledger-after-replay rows=$(nops "$EV/C4-ledger-after-replay.json") (expect 1)"
say "verify C5 ledger-after-newtoken rows=$(nops "$EV/C5-ledger-after-newtoken.json") (expect 2)"
say "verify current world ledger rows=$(nops "$H/storages/team_domain.json") (expect 6)"
say "verify C7 trial-team ledger rows=$(nops "$EV/C7-ledger.json") phases=$(jget "$EV/C7-ledger.json" 'j.map(o=>o.phase).join(",")')"
say "verify host log TeamServiceInstallError lines total=$(grep -c TeamServiceInstallError "$BLOG" 2>/dev/null || true)"
say "verify host log line numbers: $(grep -n 'dsh web:\|remote mount\|BOOT\|reclaimed' "$BLOG" | tail -8 | sed -E 's/token=[A-Za-z0-9._-]+/token=REDACTED/g' | tr '\n' '|')"

ensure_up VERIFY >/dev/null || { say "VERIFY BOOT FAILED"; exit 1; }
say "verify boot ok"
OPS_BEFORE=$(nops "$H/storages/team_domain.json")
for n in 4 5; do
  say "verify replay#$n TK1 $(rpc team member.create "$EV/C-member-create-args.json" "C4-replay-TK1-$n.json" 9 | tee -a "$LOG")"
done
OPS_AFTER=$(nops "$H/storages/team_domain.json")
say "verify ops rows before=$OPS_BEFORE after=$OPS_AFTER"
for n in 4 5; do
  say "verify #$n code=$(jget "$EV/C4-replay-TK1-$n.json" 'j.result.error&&j.result.error.code') providerCode=$(jget "$EV/C4-replay-TK1-$n.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.providerCode') opId=$(jget "$EV/C4-replay-TK1-$n.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.operationId')"
done

# byte comparison of the whole JSON minus the volatile rpcId
node -e '
const fs=require("fs");const ev=process.argv[1]+"/";
const load=n=>{const j=JSON.parse(fs.readFileSync(ev+"C4-replay-TK1-"+n+".json","utf8"));delete j.rpcId;return JSON.stringify(j)};
const base=load(1);const out={};
for(const n of [2,3,4,5]) out["replay"+n+"_identical_except_rpcId"]=load(n)===base;
fs.writeFileSync(ev+"C4-determinism.json",JSON.stringify(out,null,2));
console.log(JSON.stringify(out));
' "$EV" | tee -a "$LOG"
say "verify done"
