#!/usr/bin/env bash
# Post-restart: the terminal FAILED row + its failureDiagnostic must survive a host restart;
# replaying TK-1 must still be a typed terminal refusal (not reinstall, not internal-error);
# the C1 team root must still be readable through team.getProjection.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib.sh"
login || exit 1

ROOT=$(awk -F= '/^root=/{print $2}' "$HERE/C-tokens.txt")
TK1=$(awk -F= '/^TK-1=/{print $2}' "$HERE/C-tokens.txt")
echo "root=$ROOT TK-1=$TK1"

dump_ops > "$HERE/R1-operations.jsonl"
python3 - "$HERE/R1-operations.jsonl" "$HERE/C3-op.json" "$HERE/R1-op.json" <<'PY'
import json,sys
ops=[json.loads(l) for l in open(sys.argv[1])]
t=json.load(open(sys.argv[2])); tid=t['operationId']
m=[o for o in ops if o.get('operationId')==tid]
json.dump(m,open(sys.argv[3],'w'),ensure_ascii=False,indent=1)
print('matching_rows=',len(m))
if m:
    o=m[0]
    print('phase=',o.get('phase'))
    print('diag_identical_to_C3=',o.get('failureDiagnostic')==t.get('failureDiagnostic'))
    print('childSessionId=',o.get('childSessionId'))
    print('failureDiagnostic=',o.get('failureDiagnostic'))
print('PREPARED_all=',[o.get('operationId') for o in ops if o.get('phase')=='PREPARED'])
PY

# replay TK-1 exactly (same body as C1)
MC1=$(jq -cn --arg s "$ROOT" --arg tk "$TK1" \
  '{teamSessionId:$s,caller:{kind:"human",humanId:"team-root"},requestToken:$tk,delegationTemplateId:"worker",payload:{label:"w-ask-tk1"}}')
trpc member.create 9 "$MC1" "$HERE/R2-replay-after-restart.json" >/dev/null
jq -c '{ok:.result.ok,code:.result.error.code,nestedDiag:(.result.error.details.cause.details.failureDiagnostic // null),topDiag:(.result.error.details.failureDiagnostic // null),providerCode:.result.error.details.cause.details.providerCode,message:.result.error.message}' "$HERE/R2-replay-after-restart.json"
dump_ops > "$HERE/R2-operations.jsonl"
echo "opsBeforeReplay=$(wc -l < "$HERE/R1-operations.jsonl") opsAfterReplay=$(wc -l < "$HERE/R2-operations.jsonl")"

# projection / roots readability after restart
trpc team.getProjection 9 "$(jq -cn --arg s "$ROOT" '{teamSessionId:$s}')" "$HERE/R3-projection.json" >/dev/null
trpc team.listRoots 3 '{}' "$HERE/R3-roots.json" >/dev/null
echo "projection_ok=$(jq -r '.result.ok' "$HERE/R3-projection.json") projection_err=$(jq -r '.result.error.code // "none"' "$HERE/R3-projection.json") members=$(jq -r '(.result.value.data.projection.members|length) // 0' "$HERE/R3-projection.json" 2>/dev/null)"
echo "roots_ok=$(jq -r '.result.ok' "$HERE/R3-roots.json") root_visible=$(jq -r --arg r "$ROOT" '[.result.value.data.roots[]?|select((.teamSessionId // .rootSessionId // .sessionId // "")==$r)]|length' "$HERE/R3-roots.json" 2>/dev/null)"
jq -c '{ok:.result.ok,err:.result.error.code,rootCount:(.result.value.data.roots|length)}' "$HERE/R3-roots.json" 2>/dev/null
