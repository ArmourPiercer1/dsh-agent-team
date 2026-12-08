#!/usr/bin/env bash
# lib-r189-w3.sh — shared helpers for world r189-w3 (rc.5, :13507).
# Does NOT print the launch token.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
E=$WT/.artifacts/r189/fleet/evidence/r189-w3
LOGDIR=$WT/.artifacts/r189/logs
HOME_DIR=$WT/tests/homes/r189-w3
BOOTLOG=${BOOTLOG:-$LOGDIR/boot-r189-w3.log}
BASE=http://127.0.0.1:13507
JAR=$LOGDIR/w3-r189-cookies.txt
export WT E LOGDIR HOME_DIR BASE JAR

token_of() { grep -aoE 'dsh web: http://127\.0\.0\.1:[0-9]+/\?token=[^[:space:]]+' "$1" | tail -1 | sed -E 's/.*token=//'; }

login() {
  local tok; tok=$(token_of "$BOOTLOG")
  [[ -n "$tok" ]] || { echo "LOGIN: no token in $BOOTLOG" >&2; return 1; }
  curl -s -o /dev/null -D "$LOGDIR/w3-r189-login-headers.txt" -c "$JAR" "$BASE/?token=$tok"
  local code; code=$(awk 'NR==1{print $2}' "$LOGDIR/w3-r189-login-headers.txt")
  echo "LOGIN http=$code"
  rm -f "$LOGDIR/w3-r189-login-headers.txt"
}

api() {
  local m=$1 args=$2 out=${3:-}
  local body; body=$(jq -cn --arg m "$m" --argjson a "$args" \
    '{type:"client-request",rpcId:(now|tostring),method:$m,payload:{args:$a}}')
  if [[ -n "$out" ]]; then
    curl -s -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/api/$m" -d "$body" | tee "$out"
  else
    curl -s -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/api/$m" -d "$body"
  fi
}

trpc() {
  local m=$1 v=$2 params=$3 out=${4:-}
  local body; body=$(jq -cn --arg m "$m" --argjson v "$v" --argjson p "$params" \
    '{type:"client-request",rpcId:(now|tostring),method:$m,payload:{version:$v,params:$p}}')
  if [[ -n "$out" ]]; then
    curl -s -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/team-remote/$m" -d "$body" | tee "$out"
  else
    curl -s -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/team-remote/$m" -d "$body"
  fi
}

new_uuid() { node -e 'console.log(require("node:crypto").randomUUID())'; }

redact() { sed -E 's/(token=)[A-Za-z0-9._~+\/-]+/\1<redacted>/g; s/(sk-)[A-Za-z0-9._-]{8,}/\1<redacted>/g'; }
