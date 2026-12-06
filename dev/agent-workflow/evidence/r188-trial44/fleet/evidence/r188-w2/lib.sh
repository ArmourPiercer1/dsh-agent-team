#!/usr/bin/env bash
# lib.sh — world r188-w2 probe helpers (port 3291, DSH 0.2.0-rc.2, plugin trial.44)
# No secrets in this file or in evidence: cookie jar lives under $DSH_HOME/.probe/.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY

WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
EV="$WT/.artifacts/r188/fleet/evidence/r188-w2"
H="$WT/tests/homes/r188-w2"
LOGD="$WT/.artifacts/r188/logs"
BASE=http://127.0.0.1:3291
COOKIES="$H/.probe/cookies.txt"
mkdir -p "$EV" "$LOGD" "$H/.probe"

PORT_FREE=0
HOST_PID=""

stamp() { date -u +%FT%T.%3NZ; }

boot() { # $1 = tag
  local tag=$1 log="$LOGD/r188-w2-host-$1.log"
  : > "$log"
  setsid bash "$WT/.artifacts/r169/boot-r188-w2.sh" > "$log" 2>&1 &
  HOST_PID=$!
  local i
  for i in $(seq 1 90); do
    if grep -q 'dsh web: http://127.0.0.1:3291/?token=' "$log" 2>/dev/null && \
       ss -ltn 2>/dev/null | grep -q ':3291'; then break; fi
    sleep 1
  done
  local token
  token=$(grep -o 'token=[A-Za-z0-9._-]*' "$log" | head -1 | cut -d= -f2)
  if [ -z "${token:-}" ]; then echo "BOOT-FAIL no token (tag=$tag)"; tail -20 "$log"; return 1; fi
  rm -f "$COOKIES"
  local code
  code=$(curl -sS -L -m 15 -c "$COOKIES" -o /dev/null -w '%{http_code}' "$BASE/?token=$token")
  echo "boot tag=$tag pid=$HOST_PID login_http=$code at=$(stamp)"
  sed -E 's/token=[A-Za-z0-9._-]+/token=REDACTED/g' "$log" > "$EV/host-$tag.log"
  echo "$HOST_PID" > "$LOGD/r188-w2-host-$tag.pid"
  [ "$code" = "200" ]
}

stop() {
  if [ -n "${HOST_PID:-}" ]; then
    kill -TERM -- "-$HOST_PID" 2>/dev/null || kill -TERM "$HOST_PID" 2>/dev/null
    local i
    for i in $(seq 1 40); do
      ss -ltn 2>/dev/null | grep -q ':3291' || break
      sleep 0.5
    done
    kill -KILL -- "-$HOST_PID" 2>/dev/null
  fi
  sleep 1
  echo "stop at=$(stamp) listen=$(ss -ltn 2>/dev/null | grep ':3291' || echo EMPTY)"
}

# rpc <api|team> <method> <args-file-or-inline-json> <outfile> [version]
rpc() {
  local kind=$1 method=$2 arg=$3 out=$4 version=${5:-1}
  local args payload path
  [ -f "$arg" ] && args=$(cat "$arg") || args=$arg
  if [ "$kind" = api ]; then
    payload=$(printf '{"args":%s}' "$args"); path="/api/$method"
  else
    payload=$(printf '{"version":%s,"params":%s}' "$version" "$args"); path="/team-remote/$method"
  fi
  local rpcid="rpc-$(date +%s%N)-$$"
  local body
  body=$(printf '{"type":"client-request","rpcId":"%s","method":"%s","payload":%s}' "$rpcid" "$method" "$payload")
  local code
  code=$(curl -sS -m 240 -b "$COOKIES" -H 'content-type: application/json' \
    --data-binary "$body" "$BASE$path" -o "$EV/$out" -w '%{http_code}')
  echo "http=$code out=$out"
}

# node expression over a JSON file: jget <file> <js-expr-on-j> ; prints value or ERR
jget() {
  node -e '
    const fs=require("fs");
    try{const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
      const v=(function(j){ return eval(process.argv[2]); })(j);
      console.log(typeof v==="string"?v:JSON.stringify(v));
    }catch(e){console.log("ERR:"+e.message)}' "$1" "$2"
}

uuid() { node -e 'console.log(crypto.randomUUID())'; }

workspace_path() { jget "$H/storages/workspace.json" 'j.tables.workspaces[j.global.workspaceIds[0]].path'; }
workspace_id()   { jget "$H/storages/workspace.json" 'j.global.workspaceIds[0]}'; }
