#!/usr/bin/env bash
# Probe C1-C7 for r190-w2: permanent member.create refusal, zero side effects,
# ledger FAILED wrap-up, same-token replay identity (THE acceptance point), new-token,
# quota, and a healthy trial-team positive control.
set -uo pipefail
cd "$(dirname "$0")"
. ./lib.sh
LOG="$EV/run-C.log"; : > "$LOG"
say() { echo "$(stamp) $*" | tee -a "$LOG"; }

WS=$(workspace_path)
ensure_up C1 || { say "ENSURE-UP FAILED"; exit 1; }
say "host up, workspace=$WS"

rpc team catalog.get '{"blueprintId":"r186.ask.unenforceable","blueprintRevision":1}' C-catalog-get.json 1 >/dev/null
say "C catalog.get ok=$(jget "$EV/C-catalog-get.json" 'j.result.ok')"

# ---------- C1: refusal identity ----------
CROOT="session-$(uuid)"; echo "$CROOT" > "$EV/C-root.txt"
say "C root=$CROOT"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"%s"}' "$CROOT" "$WS" > "$EV/C-create-args.json"
say "C team.create $(rpc team team.create "$EV/C-create-args.json" C-create.json 2 | tee -a "$LOG")"
say "C create ok=$(jget "$EV/C-create.json" 'j.result.ok') code=$(jget "$EV/C-create.json" 'j.result.error&&j.result.error.code')"

TK1="TK-1-$(uuid)"; echo "$TK1" > "$EV/C-token.txt"
say "C TK1=$TK1"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-c"}}' "$CROOT" "$TK1" > "$EV/C-member-create-args.json"
say "C member.create TK1 $(rpc team member.create "$EV/C-member-create-args.json" C1-member-create.json 9 | tee -a "$LOG")"

C1_CODE=$(jget "$EV/C1-member-create.json" 'j.result.error&&j.result.error.code')
C1_CAUSE=$(jget "$EV/C1-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeCode')
C1_NAME=$(jget "$EV/C1-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeName')
C1_MSG=$(jget "$EV/C1-member-create.json" 'j.result.error&&j.result.error.message')
say "C1 code=$C1_CODE causeCode=$C1_CAUSE causeName=$C1_NAME"
say "C1 message=$C1_MSG"

# ---------- C2: zero side effects ----------
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-projection-args.json"
rpc team team.getProjection "$EV/C-projection-args.json" C2-projection.json 9 >/dev/null
say "C2 projection members=$(jget "$EV/C2-projection.json" 'JSON.stringify((j.result.value&&j.result.value.data&&j.result.value.data.projection.members||[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,lifecycle:m.lifecycle})))')"
printf '{"teamSessionId":"%s"}' "$CROOT" > "$EV/C-intervention-args.json"
rpc team intervention.list "$EV/C-intervention-args.json" C2-interventions.json 8 >/dev/null
say "C2 interventions ok=$(jget "$EV/C2-interventions.json" 'j.result.ok') pending=$(jget "$EV/C2-interventions.json" 'JSON.stringify((j.result.value&&j.result.value.data&&(j.result.value.data.interventions||j.result.value.data.pending))||[])')"
{
  echo "checked at $(stamp)"
  echo "C rootSessionId=$CROOT  ws=$WS"
  for p in /work/report.md "$WS/report.md" "$WS/work/report.md"; do
    if [ -e "$p" ]; then echo "EXISTS $p"; else echo "ABSENT $p"; fi
  done
  echo -n "member_instances for root: "
  node -e '
    const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
    const root=process.argv[2];
    const rows=Object.entries(j.tables.member_instances||{}).map(([k,v])=>typeof v==="string"?JSON.parse(v):v).filter(r=>r.rootSessionId===root);
    console.log(JSON.stringify(rows));
  ' "$H/storages/team_domain.json" "$CROOT"
} > "$EV/C2-absence-check.txt"
say "C2 absence: $(tr '\n' ' ' < "$EV/C2-absence-check.txt")"

# ---------- C3: ledger FAILED wrap-up ----------
ops_of_root "$CROOT" > "$EV/C3-ledger-after-create.json"
say "C3 ops rows=$(jget "$EV/C3-ledger-after-create.json" 'JSON.stringify(j.map(o=>({id:o.id,phase:o.phase,child:o.childSessionId,label:o.payload&&o.payload.label,instanceId:o.payload&&o.payload.instanceId})))')"
say "C3 diagnostic=$(jget "$EV/C3-ledger-after-create.json" 'j.map(o=>o.failureDiagnostic).filter(Boolean).join("\n---\n")')"
say "C3 PREPARED-in-world: $(prepared_scan | tr '\n' ' ')"

# ---------- C4: same-token replay (acceptance point) ----------
BEFORE_ERR=$(grep -c 'TeamServiceInstallError' "$BLOG" 2>/dev/null || true); BEFORE_ERR=${BEFORE_ERR:-0}
BEFORE_OPS=$(jget "$EV/C3-ledger-after-create.json" 'length')
say "C4 pre: installErrorLines=$BEFORE_ERR ops=$BEFORE_OPS"
for n in 1 2 3; do
  say "C4 replay#$n TK1 $(rpc team member.create "$EV/C-member-create-args.json" "C4-replay-TK1-$n.json" 9 | tee -a "$LOG")"
done
cp "$EV/C4-replay-TK1-1.json" "$EV/C4-replay-TK1.json"
ops_of_root "$CROOT" > "$EV/C4-ledger-after-replay.json"
AFTER_OPS=$(jget "$EV/C4-ledger-after-replay.json" 'length')
AFTER_ERR=$(grep -c 'TeamServiceInstallError' "$BLOG" 2>/dev/null || true); AFTER_ERR=${AFTER_ERR:-0}
for n in 1 2 3; do
  say "C4 #$n code=$(jget "$EV/C4-replay-TK1-$n.json" 'j.result.error&&j.result.error.code') providerCode=$(jget "$EV/C4-replay-TK1-$n.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.providerCode')"
done
say "C4 post: installErrorLines=$AFTER_ERR ops=$AFTER_OPS (before $BEFORE_ERR/$BEFORE_OPS)"

# machine verdict: field extraction + byte compare diagnostic
node -e '
const fs=require("fs");
const rd=p=>JSON.parse(fs.readFileSync(p,"utf8"));
const ev=process.argv[1]+"/";
const led=rd(ev+"C3-ledger-after-create.json");
const ledgerDiag=led.map(o=>o.failureDiagnostic).filter(Boolean)[0]??null;
const ledgerOpId=led.map(o=>o.id)[0]??null;
const out={c3:{ops:led.length,ledgerOpId,ledgerDiag},replays:[]};
for(const n of [1,2,3]){
  const j=rd(ev+"C4-replay-TK1-"+n+".json");
  const e=(j.result||{}).error||{};
  const d=((e.details||{}).cause||{}).details||{};
  out.replays.push({n,outerCode:e.code??null,providerCode:d.providerCode??null,
    operationId:d.operationId??null,diag:d.failureDiagnostic??null,
    diagEqualsLedger:d.failureDiagnostic===ledgerDiag,
    operationIdEqualsLedger:d.operationId===ledgerOpId,
    message:e.message??null});
}
out.installErrorLinesBefore=Number(process.argv[2]);
out.installErrorLinesAfter=Number(process.argv[3]);
out.opsRowsAfter=rd(ev+"C4-ledger-after-replay.json").length;
fs.writeFileSync(ev+"C4-verdict.json",JSON.stringify(out,null,2));
console.log(JSON.stringify({c4:out.replays,opsAfter:out.opsRowsAfter,errBefore:out.installErrorLinesBefore,errAfter:out.installErrorLinesAfter},null,1));
' "$EV" "$BEFORE_ERR" "$AFTER_ERR" | tee -a "$LOG"

# ---------- C5: new token ----------
TK2="TK-2-$(uuid)"; echo "$TK2" > "$EV/C-token2.txt"
say "C5 TK2=$TK2"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-c-2"}}' "$CROOT" "$TK2" > "$EV/C-member-create2-args.json"
say "C5 member.create TK2 $(rpc team member.create "$EV/C-member-create2-args.json" C5-member-create.json 9 | tee -a "$LOG")"
ops_of_root "$CROOT" > "$EV/C5-ledger-after-newtoken.json"
say "C5 code=$(jget "$EV/C5-member-create.json" 'j.result.error&&j.result.error.code') causeCode=$(jget "$EV/C5-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeCode') ops=$(jget "$EV/C5-ledger-after-newtoken.json" 'length') phases=$(jget "$EV/C5-ledger-after-newtoken.json" 'JSON.stringify(j.map(o=>({phase:o.phase,label:o.payload&&o.payload.label})))')"

# ---------- C6: quota / second team ----------
C2ROOT="session-$(uuid)"; echo "$C2ROOT" > "$EV/C6-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"r186.ask.unenforceable","blueprintRevision":1,"workspace":"%s"}' "$C2ROOT" "$WS" > "$EV/C6-create-args.json"
say "C6 team.create #2 $(rpc team team.create "$EV/C6-create-args.json" C6-create.json 2 | tee -a "$LOG")"
say "C6 create2 ok=$(jget "$EV/C6-create.json" 'j.result.ok') code=$(jget "$EV/C6-create.json" 'j.result.error&&j.result.error.code') msg=$(jget "$EV/C6-create.json" 'j.result.error&&j.result.error.message')"
if [ "$(jget "$EV/C6-create.json" 'j.result.ok')" = "true" ]; then
  TK6="TK-6-$(uuid)"
  printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-c6"}}' "$C2ROOT" "$TK6" > "$EV/C6-member-create-args.json"
  say "C6 member.create $(rpc team member.create "$EV/C6-member-create-args.json" C6-member-create.json 9 | tee -a "$LOG")"
  say "C6 member code=$(jget "$EV/C6-member-create.json" 'j.result.error&&j.result.error.code') causeCode=$(jget "$EV/C6-member-create.json" 'j.result.error&&j.result.error.details&&j.result.error.details.cause&&j.result.error.details.cause.details&&j.result.error.details.cause.details.causeCode')"
fi

# ---------- C7: positive control trial-team rev 4 ----------
TROOT="session-$(uuid)"; echo "$TROOT" > "$EV/C7-root.txt"
printf '{"rootSessionId":"%s","blueprintId":"trial-team","blueprintRevision":4,"workspace":"%s"}' "$TROOT" "$WS" > "$EV/C7-create-args.json"
say "C7 team.create trial-team $(rpc team team.create "$EV/C7-create-args.json" C7-create.json 2 | tee -a "$LOG")"
say "C7 create ok=$(jget "$EV/C7-create.json" 'j.result.ok') code=$(jget "$EV/C7-create.json" 'j.result.error&&j.result.error.code')"
TKT="TK-7-$(uuid)"; echo "$TKT" > "$EV/C7-token.txt"
printf '{"teamSessionId":"%s","caller":{"kind":"human","humanId":"team-root"},"requestToken":"%s","delegationTemplateId":"worker","payload":{"label":"worker-d7"}}' "$TROOT" "$TKT" > "$EV/C7-member-create-args.json"
say "C7 member.create $(rpc team member.create "$EV/C7-member-create-args.json" C7-member-create.json 9 | tee -a "$LOG")"
say "C7 member ok=$(jget "$EV/C7-member-create.json" 'j.result.ok') code=$(jget "$EV/C7-member-create.json" 'j.result.error&&j.result.error.code') msg=$(jget "$EV/C7-member-create.json" 'j.result.error&&j.result.error.message')"
ops_of_root "$TROOT" > "$EV/C7-ledger.json"
say "C7 ledger phases=$(jget "$EV/C7-ledger.json" 'JSON.stringify(j.map(o=>({phase:o.phase,type:o.operationType,diag:o.failureDiagnostic})))')"

cp "$H/storages/team_domain.json" "$EV/C7-team-domain-snapshot.json"
say "C7 PREPARED-in-world: $(prepared_scan | tr '\n' ' ')"
say "C1-C7 done (host left running)"
