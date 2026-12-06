# shared helpers for r186-w1 probes. Never echo the token.
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
W=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
E=$W/.artifacts/r186/fleet/evidence/r186-w1
HOME_DIR=$W/tests/homes/r186-w1
PORT=13301
BASE=http://127.0.0.1:$PORT
CJ=$HOME_DIR/.probe/cookies.txt
wait_token() {
  local f=$1 n=0
  while [ $n -lt 120 ]; do
    TOKEN=$(grep -o 'http://127.0.0.1:13301/?token=[A-Za-z0-9_-]*' "$f" 2>/dev/null | head -1 | sed 's/.*token=//')
    [ -n "$TOKEN" ] && return 0
    sleep 1; n=$((n+1))
  done
  return 1
}
login() {
  rm -f "$CJ"
  curl -sS --noproxy '*' -c "$CJ" "$BASE/?token=$TOKEN" -o "$HOME_DIR/.probe/login.html" -w '%{http_code}'
}
# rpc <method> <json-payload-args> <outfile>
rpc() {
  curl -sS --noproxy '*' -b "$CJ" -H 'content-type: application/json' \
    -X POST "$BASE/api/$1" \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$(cat /proc/sys/kernel/random/uuid)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}" \
    -o "$3" -w '%{http_code}'
}
# trpc <method> <version> <params-json> <outfile>
trpc() {
  curl -sS --noproxy '*' -b "$CJ" -H 'content-type: application/json' \
    -X POST "$BASE/team-remote/$1" \
    -d "{\"type\":\"client-request\",\"rpcId\":\"$(cat /proc/sys/kernel/random/uuid)\",\"method\":\"$1\",\"payload\":{\"version\":$2,\"params\":$3}}" \
    -o "$4" -w '%{http_code}'
}
jqget() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{const o=JSON.parse(s);let v=o;for(const k of process.argv[1].split(".")){v=v?.[k]}console.log(typeof v==="string"?v:JSON.stringify(v,null,2))}catch(e){console.log("PARSE_FAIL")}})' "$1"; }
