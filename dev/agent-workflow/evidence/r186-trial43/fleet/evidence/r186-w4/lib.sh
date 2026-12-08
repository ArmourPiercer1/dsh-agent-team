#!/usr/bin/env bash
# Shared helpers for r186-w4 probes. Token is never printed.
W=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
EV=$W/.artifacts/r186/fleet/evidence/r186-w4
BASE=http://127.0.0.1:3273
export PATH="$W/.artifacts/pnpm-117/bin:$PATH"

# load_token <bootlog>  -> sets TOKEN (no output)
load_token() {
  local log="$1"
  TOKEN=$(grep -o 'token=[A-Za-z0-9._~-]*' "$log" | head -1 | cut -d= -f2)
  [ -n "${TOKEN:-}" ] || { echo "NO_TOKEN_IN_LOG" >&2; return 1; }
}

# login <jar>  (needs TOKEN set) -> stores cookie
login() {
  local jar="$1"
  rm -f "$jar"
  curl -sS -o /dev/null -w '%{http_code}' -c "$jar" "$BASE/?token=$TOKEN"
}

# rpc <jar> <outfile> <method> <json-args>
rpc() {
  local jar="$1" out="$2" method="$3" args="${4:-{\}}"
  local body
  body=$(printf '{"type":"client-request","rpcId":"r186-%s-%s","method":"%s","payload":{"args":%s}}' \
    "$method" "$RANDOM$RANDOM" "$method" "$args")
  curl -sS -b "$jar" -H 'content-type: application/json' -X POST "$BASE/api/$method" \
    --data-binary "$body" -o "$out" -w '%{http_code}\n'
}

# trpc <jar> <outfile> <method> <version> <params-json>
trpc() {
  local jar="$1" out="$2" method="$3" ver="$4" params="${5:-{\}}"
  local body
  body=$(printf '{"type":"client-request","rpcId":"r186-%s-%s","method":"%s","payload":{"version":%s,"params":%s}}' \
    "$method" "$RANDOM$RANDOM" "$method" "$ver" "$params")
  curl -sS -b "$jar" -H 'content-type: application/json' -X POST "$BASE/team-remote/$method" \
    --data-binary "$body" -o "$out" -w '%{http_code}\n'
}
