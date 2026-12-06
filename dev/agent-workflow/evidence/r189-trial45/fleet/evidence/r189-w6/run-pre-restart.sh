#!/usr/bin/env bash
# Pre-restart snapshot of everything the restart assertions need.
set -uo pipefail
HERE=$(cd "$(dirname "$0")" && pwd)
source "$HERE/lib.sh"
login || exit 1

# root captured by run-c1-c5.sh
ROOT=$(awk -F= '/^root=/{print $2}' "$HERE/C-tokens.txt")
trpc team.getProjection 9 "$(jq -cn --arg s "$ROOT" '{teamSessionId:$s}')" "$HERE/C9-pre-projection.json" >/dev/null
trpc team.listRoots 3 '{}' "$HERE/C9-pre-roots.json" >/dev/null
dump_ops > "$HERE/C9-pre-operations.jsonl"
python3 - "$HERE/C9-pre-operations.jsonl" "$HERE/C3-op.json" <<'PY'
import json,sys
ops=[json.loads(l) for l in open(sys.argv[1])]
target=json.load(open(sys.argv[2]))
tid=target['operationId']
o=[x for x in ops if x.get('operationId')==tid]
print('pre_restart_matching_op_rows=',len(o))
if o: print('phase=',o[0].get('phase'),'diag_sha_len=',len(o[0].get('failureDiagnostic','')),'childSessionId=',o[0].get('childSessionId'))
print('PREPARED_all=', [x.get('operationId') for x in ops if x.get('phase')=='PREPARED'])
PY
echo "pre_projection_ok=$(jq -r '.result.ok' "$HERE/C9-pre-projection.json") members=$(jq -r '.result.value.data.projection.members|length // 0' "$HERE/C9-pre-projection.json" 2>/dev/null)"
echo "pre_roots_ok=$(jq -r '.result.ok' "$HERE/C9-pre-roots.json") root_visible=$(jq -r --arg r "$ROOT" '[.result.value.data.roots[]?|select((.teamSessionId//.rootSessionId//"")==$r)]|length' "$HERE/C9-pre-roots.json" 2>/dev/null)"
