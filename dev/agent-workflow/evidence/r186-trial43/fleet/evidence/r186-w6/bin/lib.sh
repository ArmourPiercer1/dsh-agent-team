#!/usr/bin/env bash
# r186-w6 probe helper. Never prints the token.
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
E=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r186/fleet/evidence/r186-w6
BASE=http://127.0.0.1:3275
JAR=/tmp/r186-w6-cookies.txt
LOG=${R186_LOG:-$E/host-1.log}

tok() { grep -o 'token=[A-Za-z0-9._-]*' "$LOG" | head -1 | cut -d= -f2; }

login() {
  local t; t=$(tok)
  [ -n "$t" ] || { echo "NO_TOKEN" >&2; return 9; }
  curl -sS -c "$JAR" -b "$JAR" -o /dev/null -w '%{http_code}' "$BASE/?token=$t"
}

# api <method> <args-json>  -> raw body to stdout
api() {
  local m="$1" a="${2:-{\}}" rid="probe-$(date +%s%N)"
  curl -sS -c "$JAR" -b "$JAR" -H 'content-type: application/json' \
    -X POST "$BASE/api/$m" \
    --data-binary "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"args\":$a}}"
}

# trpc <method> <version> <params-json> -> raw body to stdout
trpc() {
  local m="$1" v="$2" p="${3:-{\}}" rid="probe-$(date +%s%N)"
  curl -sS -c "$JAR" -b "$JAR" -H 'content-type: application/json' \
    -X POST "$BASE/team-remote/$m" \
    --data-binary "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$p}}"
}

# trpc_http: prints body then \nHTTP:<code>
trpc_http() {
  local m="$1" v="$2" p="${3:-{\}}" rid="probe-$(date +%s%N)"
  curl -sS -c "$JAR" -b "$JAR" -H 'content-type: application/json' \
    -X POST "$BASE/team-remote/$m" -w '\nHTTP:%{http_code}\n' \
    --data-binary "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$p}}"
}

api_http() {
  local m="$1" a="${2:-{\}}" rid="probe-$(date +%s%N)"
  curl -sS -c "$JAR" -b "$JAR" -H 'content-type: application/json' \
    -X POST "$BASE/api/$m" -w '\nHTTP:%{http_code}\n' \
    --data-binary "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"args\":$a}}"
}

# api_file <method> <body-file> [extra curl args...] -> raw body; caller adds -w
api_file() {
  local m="$1" f="$2" rid="probe-$(date +%s%N)"
  jq -c --arg m "$m" --arg r "$rid" '{type:"client-request",rpcId:$r,method:$m,payload:{args:.}}' "$f" > /tmp/req.json
  curl -sS -c "$JAR" -b "$JAR" -H 'content-type: application/json' -X POST "$BASE/api/$m" --data-binary @/tmp/req.json
}
