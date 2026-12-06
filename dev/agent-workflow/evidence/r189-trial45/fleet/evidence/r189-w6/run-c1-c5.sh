#!/usr/bin/env bash
# C1-C5: permanent policy rejection at member activation step 13 (MEMBER_ASK_UNENFORCEABLE)
# must surface typed errors and leave a terminal FAILED ledger row with failureDiagnostic.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib.sh"
login || exit 1

FIX=$WT/.artifacts/r188/fixtures/C-ask-unenforceable.yaml
BP=$HOME_DIR/blueprints
install -m 0644 "$FIX" "$BP/C-ask-unenforceable.yaml"
sha256sum "$FIX" "$BP/C-ask-unenforceable.yaml" > "$HERE/C-fixture-sha256.txt"
trpc catalog.list 1 '{}' "$HERE/C00-catalog-list.json" >/dev/null
trpc catalog.get 1 '{"blueprintId":"r186.ask.unenforceable","revision":1}' "$HERE/C00-catalog-get.json" >/dev/null
jq -c '{listOk:.result.ok,getOk:(input.result.ok),getRev:(input.result.value.data.blueprint.revision // null)}' \
  "$HERE/C00-catalog-list.json" "$HERE/C00-catalog-get.json" 2>/dev/null || true

WS=$HOME_DIR/trial-workspace
S1="session-$(new_uuid)"
TK1=$(new_uuid); TK2=$(new_uuid)
printf 'root=%s\nTK-1=%s\nTK-2=%s\n' "$S1" "$TK1" "$TK2" > "$HERE/C-tokens.txt"
echo "S1=$S1 TK-1=$TK1 TK-2=$TK2"

# --- C1 team.create (must succeed: root + Leader) ---
trpc team.create 2 "$(jq -cn --arg s "$S1" --arg w "$WS" \
  '{rootSessionId:$s,blueprintId:"r186.ask.unenforceable",blueprintRevision:1,workspace:$w}')" \
  "$HERE/C01-team-create.json" >/dev/null
ROOT=$(jq -r '.result.value.data.durable.teamSession.rootSessionId // empty' "$HERE/C01-team-create.json")
[[ -n "$ROOT" ]] || ROOT=$S1
echo "team.create ok=$(jq -r '.result.ok' "$HERE/C01-team-create.json") rootSessionId=$ROOT"
jq -c '{ok:.result.ok,path:.result.value.data.path,err:.result.error.code}' "$HERE/C01-team-create.json"

# --- C1 member.create with fixed TK-1 (the rejection) ---
MC1=$(jq -cn --arg s "$ROOT" --arg tk "$TK1" \
  '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-tk1"}}')
trpc member.create 9 "$MC1" "$HERE/C1-member-create.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,causeName:.result.error.details.cause.details.causeName,providerCode:.result.error.details.cause.details.providerCode,message:.result.error.message}' \
  "$HERE/C1-member-create.json"

# --- C2 zero side effects ---
trpc team.getProjection 9 "$(jq -cn --arg s "$ROOT" '{teamSessionId:$s}')" "$HERE/C2-projection.json" >/dev/null
trpc intervention.list 8 "$(jq -cn --arg s "$ROOT" '{teamSessionId:$s}')" "$HERE/C2-interventions.json" >/dev/null
echo "members=$(jq -c '.result.value.data.projection.members|length' "$HERE/C2-projection.json") pending=$(jq -c '(.result.value.data.interventions // .result.value.data.pending // [])|length' "$HERE/C2-interventions.json")"
{ test -e /work/report.md && echo "host /work/report.md PRESENT"; } || echo "host /work/report.md absent"
{ test -e "$WS/report.md" && echo "workspace report.md PRESENT"; } || echo "workspace report.md absent"

# --- C3 ledger terminal FAILED + failureDiagnostic ---
dump_ops > "$HERE/C3-operations.jsonl"
python3 - "$HERE/C3-operations.jsonl" "$HERE/C3-op.json" "$TK1" "w-ask-tk1" <<'PY'
import json,sys
ops=[json.loads(l) for l in open(sys.argv[1])]
match=[o for o in ops if o.get('intent',{}).get('payload',{}).get('label')=='w-ask-tk1'
       or o.get('idempotencyKey')==sys.argv[3] or o.get('requestToken')==sys.argv[3]]
if not match:
    print('NO MATCHING OPERATION'); sys.exit(2)
o=match[-1]
json.dump(o,open(sys.argv[2],'w'),ensure_ascii=False,indent=1)
print('ledgerKey=',o.get('_ledgerKey'),'phase=',o.get('phase'),'childSessionId=',o.get('childSessionId'))
print('failureDiagnostic=',o.get('failureDiagnostic'))
PY
OPS_BEFORE=$(wc -l < "$HERE/C3-operations.jsonl")
LOG=$LOGDIR/boot-r189-w6.log
ERR_BEFORE=$(grep -c 'TeamServiceInstallError' "$LOG" || true)

# --- C4 replay with the SAME TK-1 ---
trpc member.create 9 "$MC1" "$HERE/C4-replay.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,failureDiagnostic:.result.error.details.failureDiagnostic,message:.result.error.message}' "$HERE/C4-replay.json"
dump_ops > "$HERE/C4-operations.jsonl"
ERR_AFTER=$(grep -c 'TeamServiceInstallError' "$LOG" || true)
echo "opsBefore=$OPS_BEFORE opsAfterReplay=$(wc -l < "$HERE/C4-operations.jsonl") installErrLogBefore=$ERR_BEFORE installErrLogAfter=$ERR_AFTER"

# --- C5 fresh token TK-2 ---
MC2=$(jq -cn --arg s "$ROOT" --arg tk "$TK2" \
  '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-tk2"}}')
trpc member.create 9 "$MC2" "$HERE/C5-member-create.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,causeCode:.result.error.details.cause.details.causeCode,causeName:.result.error.details.cause.details.causeName,message:.result.error.message}' \
  "$HERE/C5-member-create.json"
dump_ops > "$HERE/C5-operations.jsonl"
python3 - "$HERE/C5-operations.jsonl" <<'PY'
import json,sys
ops=[json.loads(l) for l in open(sys.argv[1])]
for o in ops:
    p=o.get('intent',{}).get('payload',{})
    if p.get('label') in ('w-ask-tk1','w-ask-tk2'):
        print('op',p.get('label'),'phase=',o.get('phase'),'hasDiag=',bool(o.get('failureDiagnostic')))
PY
echo "opsTotalAfter=$(wc -l < "$HERE/C5-operations.jsonl")"
