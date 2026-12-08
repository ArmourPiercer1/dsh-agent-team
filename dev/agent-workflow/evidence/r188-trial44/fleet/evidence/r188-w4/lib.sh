#!/usr/bin/env bash
# Shared helpers for r188-w4 probes. Never prints or stores the launch token.
W=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
EV=$W/.artifacts/r188/fleet/evidence/r188-w4
H=$W/tests/homes/r188-w4
BASE=http://127.0.0.1:3293
JAR=$H/.probe/cookie.jar
export PATH="$W/.artifacts/pnpm-117/bin:$PATH"

load_token() { # $1 = boot log (outside evidence)
  local log="$1"
  TOKEN=$(grep -o 'token=[A-Za-z0-9._~-]*' "$log" | head -1 | cut -d= -f2)
  [ -n "${TOKEN:-}" ] || { echo "NO_TOKEN_IN_LOG" >&2; return 1; }
}
login() { # $1 = cookie jar
  local jar="$1"
  rm -f "$jar"
  curl -sS -o /dev/null -w '%{http_code}' -c "$jar" "$BASE/?token=$TOKEN"
}
rpc() { # <jar> <outfile> <method> <args-json>
  local jar="$1" out="$2" method="$3" args="${4:-{\}}"
  local body
  body=$(printf '{"type":"client-request","rpcId":"r188-%s-%s","method":"%s","payload":{"args":%s}}' \
    "$method" "$RANDOM$RANDOM" "$method" "$args")
  curl -sS --max-time 120 -b "$jar" -H 'content-type: application/json' -X POST "$BASE/api/$method" \
    --data-binary "$body" -o "$out" -w '%{http_code}\n'
}
trpc() { # <jar> <outfile> <method> <version> <params-json>
  local jar="$1" out="$2" method="$3" ver="$4" params="${5:-{\}}"
  local body
  body=$(printf '{"type":"client-request","rpcId":"r188-%s-%s","method":"%s","payload":{"version":%s,"params":%s}}' \
    "$method" "$RANDOM$RANDOM" "$method" "$ver" "$params")
  curl -sS --max-time 180 -b "$jar" -H 'content-type: application/json' -X POST "$BASE/team-remote/$method" \
    --data-binary "$body" -o "$out" -w '%{http_code}\n'
}
ws_path() { python3 - "$H/storages/workspace.json" <<'PY'
import json,sys
d=json.load(open(sys.argv[1]))
print(list(d['tables']['workspaces'].values())[0]['path'])
PY
}
