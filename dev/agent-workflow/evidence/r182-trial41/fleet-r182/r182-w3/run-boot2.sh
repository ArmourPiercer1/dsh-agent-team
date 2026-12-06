#!/usr/bin/env bash
# r182-w3 boot 2: revive check (L2) + boot-window create x2 (L3). One boot, then shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
W="$WT/tests/homes/r182-w3"
E="$WT/.artifacts/r182/fleet/evidence/r182-w3"
PORT=13103
BASE="http://127.0.0.1:$PORT"
BOOT="$WT/.artifacts/r169/boot-r182-w3.sh"
HOSTDIR="$WT/tests/deepseek-harness-next"
RAW="$W/host-raw-boot2.log"
PID=""
: > "$RAW"
cd "$WT" || exit 1

sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-boot2.log" 2>/dev/null || true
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
  { echo "curl_root_after=$code"; echo "ss_after:"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss clean"; } | tee "$E/port-after-boot2.txt"
}
cleanup() { stop_host; sanitize; rm -f "$E/jar2.txt" "$RAW"; }
trap cleanup EXIT

tm20() { # method params outfile -> http code (20s cap)
  local m=$1 p=$2 out=$3
  curl -s -m 20 -b "$E/jar2.txt" -X POST "$BASE/team-remote/$m" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"b2-$(date +%s%N)\",\"method\":\"$m\",\"payload\":{\"version\":2,\"params\":$p}}" \
    -o "$out" -w '%{http_code}'
}
tm() { # method params version outfile
  local m=$1 p=$2 v=$3 out=$4
  curl -s -m 180 -b "$E/jar2.txt" -X POST "$BASE/team-remote/$m" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"b2r-$(date +%s%N)\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$p}}" \
    -o "$out" -w '%{http_code}'
}
show() { printf 'RESULT %s http=%s ' "$1" "$2"; jq -c 'if .result.ok==true then {ok:true,value:.result.value} else {ok:false,code:.result.error.code,message:.result.error.message,details:.result.error.details} end' "$3" 2>/dev/null || echo NOJSON; echo; }

echo "== BOOT2 ==" > "$E/L2-summary.txt"
( cd "$HOSTDIR" && setsid bash "$BOOT" ) > "$RAW" 2>&1 &
PID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "BOOT_DIED" >> "$E/L2-summary.txt"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then echo "FATAL no URL" >> "$E/L2-summary.txt"; tail -30 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'; exit 1; fi
TOKEN="${URL#*token=}"
URL_NS=$(date +%s%N)
echo "URL_DETECTED=$(date -Is)" >> "$E/L2-summary.txt"
LCODE=000
for _ in $(seq 1 120); do
  LCODE=$(curl -s -c "$E/jar2.txt" -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/?token=$TOKEN" 2>/dev/null || echo 000)
  [ "$LCODE" = "200" ] || [ "$LCODE" = "303" ] && break
  sleep 0.25
done
echo "LOGIN_HTTP=$LCODE" >> "$E/L2-summary.txt"

echo "== L3 boot-window create x2 (before readiness) =="
for n in 1 2; do
  RB=$(node -p 'require("node:crypto").randomUUID()')
  echo "L3_root_$n=$RB" >> "$E/roots.txt"
  T0=$(date +%s%N)
  h=$(tm20 team.create "{\"rootSessionId\":\"$RB\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" "$E/L3-boot-window-$n.json")
  T1=$(date +%s%N)
  MS=$(( (T1 - T0) / 1000000 ))
  printf 'L3_%s http=%s ms=%s ' "$n" "$h" "$MS" | tee -a "$E/L2-summary.txt"
  jq -c 'if .result.ok==true then {ok:true,created:.result.value.data.rootSessionId} else {ok:false,code:.result.error.code,message:.result.error.message,reason:.result.error.details.reason} end' "$E/L3-boot-window-$n.json" 2>/dev/null | tee -a "$E/L2-summary.txt" || echo NOJSON | tee -a "$E/L2-summary.txt"
done

RCODE=000
for _ in $(seq 1 240); do
  RCODE=$(curl -s -b "$E/jar2.txt" -o /dev/null -w '%{http_code}' --max-time 5 -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready2","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null || echo 000)
  [ "$RCODE" = "200" ] && break
  sleep 0.5
done
echo "READY_HTTP=$RCODE" >> "$E/L2-summary.txt"

echo "== L2 revive lines ==" | tee -a "$E/L2-summary.txt"
grep -n 'ISSUE #826: revived durable Team root' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' | tee -a "$E/L2-summary.txt" || echo 'NO_REVIVE_LINE' | tee -a "$E/L2-summary.txt"

echo "== L2 listRoots v3 ==" | tee -a "$E/L2-summary.txt"
h=$(tm team.listRoots '{}' 3 "$E/L2-listRoots.json"); printf 'listRoots http=%s\n' "$h" | tee -a "$E/L2-summary.txt"
jq -c 'if .result.ok==true then {ok:true,roots:[.result.value.data.roots[]|{rootSessionId,blueprintId,live,memberCount}]} else {ok:false,code:.result.error.code,message:.result.error.message} end' "$E/L2-listRoots.json" 2>/dev/null | tee -a "$E/L2-summary.txt" || cat "$E/L2-listRoots.json" | head -20 | tee -a "$E/L2-summary.txt"

# ---- I version gate (re-run with the illegal field INSIDE the frontmatter) ----
echo "== I version gate ==" | tee -a "$E/L2-summary.txt"
grep -n 'schemaVersion\|blueprintId\|bogusTopLevelField' "$W/blueprints/r182-v99.yaml" | head -6 > "$E/I-edits.txt"
grep -n 'schemaVersion\|blueprintId\|bogusTopLevelField' "$W/blueprints/r182-v2.yaml" | head -6 >> "$E/I-edits.txt"
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v99.yaml" >> "$E/I-edits.txt" 2>&1
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v2.yaml" >> "$E/I-edits.txt" 2>&1
cat "$E/I-edits.txt"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json"); show I-get-v99 "$h" "$E/I-get-v99.json"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-rep2.json"); show I-get-v99-rep2 "$h" "$E/I-get-v99-rep2.json"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json"); show I-get-v2 "$h" "$E/I-get-v2.json"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-rep2.json"); show I-get-v2-rep2 "$h" "$E/I-get-v2-rep2.json"
h=$(tm catalog.list '{}' 1 "$E/I-list.json"); show I-list "$h" "$E/I-list.json"

echo "== L2 done =="
