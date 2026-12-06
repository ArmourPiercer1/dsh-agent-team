# shared helpers for r190-w1 probes. Never echo or persist the token.
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
W=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
E=$W/.artifacts/r190/fleet/evidence/r190-w1
HOME_DIR=$W/tests/homes/r190-w1
PORT=13511
BASE=http://127.0.0.1:$PORT
CJ=$HOME_DIR/.probe/cookies.txt
mkdir -p "$HOME_DIR/.probe"
# wait_token <logfile> [last]  — "last" takes the newest boot's token (for restarts)
wait_token() {
  local f=$1 which=${2:-first} n=0
  TOKEN=""
  while [ $n -lt 180 ]; do
    if [ "$which" = last ]; then
      TOKEN=$(grep -o 'http://127.0.0.1:13511/?token=[A-Za-z0-9_-]*' "$f" 2>/dev/null | tail -1 | sed 's/.*token=//')
    else
      TOKEN=$(grep -o 'http://127.0.0.1:13511/?token=[A-Za-z0-9_-]*' "$f" 2>/dev/null | head -1 | sed 's/.*token=//')
    fi
    [ -n "$TOKEN" ] && return 0
    sleep 1; n=$((n+1))
  done
  return 1
}
login() {
  rm -f "$CJ"
  curl -sS --max-time 30 --noproxy '*' -c "$CJ" "$BASE/?token=$TOKEN" -o "$HOME_DIR/.probe/login.html" -w '%{http_code}'
}
# rpc <method> <json-payload-args> <outfile>
rpc() {
  curl -sS --max-time 30 --noproxy '*' -b "$CJ" -H 'content-type: application/json' \
    -X POST "$BASE/api/$1" \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$(cat /proc/sys/kernel/random/uuid)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}" \
    -o "$3" -w '%{http_code}'
}
# trpc <method> <version> <params-json> <outfile>
trpc() {
  curl -sS --max-time 30 --noproxy '*' -b "$CJ" -H 'content-type: application/json' \
    -X POST "$BASE/team-remote/$1" \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$(cat /proc/sys/kernel/random/uuid)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}" \
    -o "$4" -w '%{http_code}'
}
uuid() { cat /proc/sys/kernel/random/uuid; }
