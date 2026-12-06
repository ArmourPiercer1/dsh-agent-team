# r186-w5 probe helper library
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
BASE=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
H="$BASE/tests/homes/r186-w5"
EVID="$BASE/.artifacts/r186/fleet/evidence/r186-w5"
PORT=13305
BASEURL="http://127.0.0.1:$PORT"
JAR="$H/cookies.txt"

# token never echoed to stdout
_get_token() { grep -o 'token=[A-Za-z0-9._~%+-]*' "${HOSTLOG:-$H/host-current.log}" | head -1 | cut -d= -f2; }

login() {
  local t; t="$(_get_token)"
  [ -n "$t" ] || { echo "NO_TOKEN" >&2; return 1; }
  curl -sS -c "$JAR" "$BASEURL/?token=$t" -o /dev/null -w 'login_http=%{http_code}\n'
}

# rpc <method> <args-json> ; prints raw body
rpc() {
  local m="$1" args="${2:-{\}}" rid
  rid="rpc-$(date +%s%N)-$RANDOM"
  curl -sS -b "$JAR" -X POST "$BASEURL/api/$m" \
    -H 'content-type: application/json' \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"args\":$args}}"
}

# trpc <version> <method> <params-json> ; prints raw body
trpc() {
  local v="$1" m="$2" params="${3:-{\}}" rid
  rid="trpc-$(date +%s%N)-$RANDOM"
  curl -sS -b "$JAR" -X POST "$BASEURL/team-remote/$m" \
    -H 'content-type: application/json' \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$rid\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$params}}"
}
