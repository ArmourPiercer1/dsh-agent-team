#!/usr/bin/env bash
# r182-w3 boot 3 (LAST): frozen registry row tampered -> F2 catalog.get; one boot, then shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
W="$WT/tests/homes/r182-w3"
E="$WT/.artifacts/r182/fleet/evidence/r182-w3"
PORT=13103
BASE="http://127.0.0.1:$PORT"
BOOT="$WT/.artifacts/r169/boot-r182-w3.sh"
HOSTDIR="$WT/tests/deepseek-harness-next"
RAW="$W/host-raw-boot3.log"
PID=""
: > "$RAW"
cd "$WT" || exit 1

sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-boot3.log" 2>/dev/null || true
}
stop_host() {
  if [ -n "$PID" ]; then
    kill -TERM -"$PID" 2>/dev/null || kill -TERM "$PID" 2>/dev/null || true
    for _ in $(seq 1 60); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -"$PID" 2>/dev/null || true
    PID=""
  fi
  local code=000
  for _ in $(seq 1 60); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || echo 000)
    [ "$code" = "000" ] && break
    sleep 0.5
  done
  { echo "curl_root_after=$code"; echo "ss_after:"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss clean"; } | tee "$E/port-after-F2.txt"
}
cleanup() { stop_host; sanitize; rm -f "$E/jar3.txt" "$RAW"; }
trap cleanup EXIT

tm() {
  local m=$1 p=$2 v=$3 out=$4
  curl -s -m 180 -b "$E/jar3.txt" -X POST "$BASE/team-remote/$m" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"f2-$(date +%s%N)\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$p}}" \
    -o "$out" -w '%{http_code}'
}
show() { printf 'RESULT %s http=%s ' "$1" "$2"; jq -c 'if .result.ok==true then {ok:true} else {ok:false,code:.result.error.code,message:.result.error.message,details:.result.error.details} end' "$3" 2>/dev/null || echo NOJSON; echo; }

echo "== F2 precondition: tampered registry source validates as REFUSED =="
node -e '
const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
fs.writeFileSync(process.argv[2], JSON.parse(d.tables.blueprint_registry["r169-deny-officer@1"]).source);' "$W/storages/team_domain.json" "$E/F2-tampered-source.yaml"
node "$WT/scripts/blueprint-validate.mjs" "$E/F2-tampered-source.yaml" | tail -1 | tee "$E/F2-validator.txt"

echo "== BOOT3 =="
( cd "$HOSTDIR" && setsid bash "$BOOT" ) > "$RAW" 2>&1 &
PID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "BOOT_DIED"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then echo "FATAL no URL"; tail -40 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'; exit 1; fi
TOKEN="${URL#*token=}"
LCODE=000
for _ in $(seq 1 120); do
  LCODE=$(curl -s -c "$E/jar3.txt" -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/?token=$TOKEN" 2>/dev/null || echo 000)
  [ "$LCODE" = "200" ] || [ "$LCODE" = "303" ] && break
  sleep 0.25
done
echo "LOGIN_HTTP=$LCODE"
RCODE=000
for _ in $(seq 1 240); do
  RCODE=$(curl -s -b "$E/jar3.txt" -o /dev/null -w '%{http_code}' --max-time 5 -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready3","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null || echo 000)
  [ "$RCODE" = "200" ] && break
  sleep 0.5
done
echo "READY_HTTP=$RCODE"

h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":1}' 1 "$E/F2-get-frozen.json"); show F2-get-frozen "$h" "$E/F2-get-frozen.json"
h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":1}' 1 "$E/F2-get-frozen-rep2.json"); show F2-get-frozen-rep2 "$h" "$E/F2-get-frozen-rep2.json"
echo "== DONE F2 =="
