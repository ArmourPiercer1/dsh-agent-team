#!/usr/bin/env bash
# lib.sh — helpers for world r189-w6 (rc.2, :3299).
# Never prints the launch token.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
E=$WT/.artifacts/r189/fleet/evidence/r189-w6
LOGDIR=$WT/.artifacts/r189/logs
BOOTLOG=${BOOTLOG:-$LOGDIR/boot-r189-w6.log}
BASE=http://127.0.0.1:3299
JAR=$LOGDIR/r189-w6-cookies.txt   # gitignored, not evidence
HOME_DIR=$WT/tests/homes/r189-w6
export WT E LOGDIR BASE JAR HOME_DIR

token_of() { grep -aoE 'dsh web: http://127\.0\.0\.1:[0-9]+/\?token=[^[:space:]]+' "$1" | tail -1 | sed -E 's/.*token=//'; }

login() {
  local tok; tok=$(token_of "$BOOTLOG")
  [[ -n "$tok" ]] || { echo "LOGIN: no token in $BOOTLOG" >&2; return 1; }
  curl -s -o /dev/null -c "$JAR" "$BASE/?token=$tok"
  echo "LOGIN cookie-jar written (token not printed)"
}

api() {
  local m=$1 args=$2 out=${3:-}
  local body; body=$(jq -cn --arg m "$m" --argjson a "$args" \
    '{type:"client-request",rpcId:(now|tostring),method:$m,payload:{args:$a}}')
  if [[ -n "$out" ]]; then
    curl -s -m 120 -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/api/$m" -d "$body" | tee "$out"
  else
    curl -s -m 120 -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/api/$m" -d "$body"
  fi
}

trpc() {
  local m=$1 v=$2 params=$3 out=${4:-}
  local body; body=$(jq -cn --arg m "$m" --argjson v "$v" --argjson p "$params" \
    '{type:"client-request",rpcId:(now|tostring),method:$m,payload:{version:$v,params:$p}}')
  if [[ -n "$out" ]]; then
    curl -s -m 120 -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/team-remote/$m" -d "$body" | tee "$out"
  else
    curl -s -m 120 -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/team-remote/$m" -d "$body"
  fi
}

new_uuid() { node -e 'console.log(require("node:crypto").randomUUID())'; }

redact() { sed -E 's/(token=)[A-Za-z0-9._~+\/-]+/\1<redacted>/g; s/(sk-)[A-Za-z0-9._-]{8,}/\1<redacted>/g'; }

# Dump every operation row as one JSON object per line (values are JSON strings in tables.operations).
dump_ops() {
  python3 - "$HOME_DIR/storages/team_domain.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
ops=d.get('tables',{}).get('operations',{})
for k,v in ops.items():
    o=json.loads(v) if isinstance(v,str) else v
    o['_ledgerKey']=k
    print(json.dumps(o,ensure_ascii=False))
PY
}
