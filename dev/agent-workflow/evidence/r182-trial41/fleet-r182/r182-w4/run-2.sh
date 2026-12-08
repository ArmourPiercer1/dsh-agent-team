#!/usr/bin/env bash
# r182-w4 cycle 2: boot#3 -> L3 boot-window creates (cookie, no ready wait) -> I v99 isolation -> stop
#                  boot#4 -> L2 revive check (4 roots) -> stop
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w4; PORT=3243
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$WT"
PGID=""; TOKEN=""
uuid() { node -p 'require("node:crypto").randomUUID()'; }
ROOT_B1=$(sed -n 's/^B1=//p' "$E/roots.txt")
ROOT_B2=$(sed -n 's/^B2=//p' "$E/roots.txt")
echo "roots from cycle1: B1=$ROOT_B1 B2=$ROOT_B2"
step() { echo "=== $*"; }
tm() {
  local method=$1 params=$2 ver=${3:-1} out=$4
  curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$method" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$method\",\"payload\":{\"version\":$ver,\"params\":$params}}" \
    -o "$out" -w '%{http_code}'
}
boot() {
  ( cd "$WT" && setsid bash "$BOOT" ) > "$1" 2>&1 & PGID=$!
  TOKEN=""
  local i
  for i in $(seq 1 900); do
    TOKEN=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$1" | head -1 | sed 's/.*?token=//')
    [ -n "$TOKEN" ] && { echo "token_after_polls=$i"; return 0; }
    sleep 0.1
  done
  echo "TOKEN_NOT_FOUND"; return 1
}
login() {
  local code
  code=$(curl -s -c "$E/jar.txt" -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/?token=$TOKEN")
  echo "login=$code"
}
ready() {
  local i rc; rc=000
  for i in $(seq 1 120); do
    rc=$(curl -s -b "$E/jar.txt" -o "$E/ready2.json" -w '%{http_code}' --max-time 10 -X POST "$BASE/api/agentPresets/list" \
      -H 'content-type: application/json' \
      --data '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
    [ "$rc" = 200 ] && break
    sleep 0.5
  done
  echo "ready_http=$rc attempts=$i"
}
stop_host() {
  [ -n "$PGID" ] && kill -TERM -"$PGID" 2>/dev/null || true
  local i c
  for i in $(seq 1 60); do pgrep -g "$PGID" >/dev/null 2>&1 || break; sleep 0.5; done
  kill -KILL -"$PGID" 2>/dev/null || true
  PGID=""
  c=000
  for i in $(seq 1 60); do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || true)
    [ "$c" = 000 ] && break; sleep 0.5
  done
  echo "port_after_stop=$c"; ss -ltnp | grep ":$PORT " || echo "ss_clean"
}
jsum() { jq -c '{ok:.result.ok,code:(.result.error.code//null),message:(.result.error.message//null),reason:(.result.error.details.reason//null),cause:(.result.error.details.cause.code//null)}' "$1"; }

step "BOOT3"
boot "$E/host-raw-3.log" || { echo "BOOT3 FAILED"; exit 1; }
login
step "L3 boot-window create x2 (cookie, immediately after token, no ready wait)"
for k in 1 2; do
  R=$(uuid); eval "ROOT_L3R_$k=$R"
  t0=$(date +%s%3N)
  h=$(curl -s -m 20 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.create" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"l3r-$k-$(date +%s%N)\",\"method\":\"team.create\",\"payload\":{\"version\":2,\"params\":{\"rootSessionId\":\"$R\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}}}" \
    -o "$E/L3R-bootwindow-$k.json" -w '%{http_code}')
  t1=$(date +%s%3N)
  echo "L3R-$k root=$R http=$h ms=$((t1-t0)) $(jsum "$E/L3R-bootwindow-$k.json")"
done
step "READY after boot-window probes"
ready
step "I v99 isolation (bogus field removed)"
sed -i '/^bogusTopLevelField: 1$/d' "$W/blueprints/r182-v99.yaml"
grep -nE '^(schemaVersion|blueprintId|bogusTopLevelField):' "$W/blueprints/r182-v99.yaml" > "$E/I-v99-no-bogus-file-lines.txt"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-nobogus.json")
echo "I v99 nobogus http=$h $(jsum "$E/I-get-v99-nobogus.json")"
h=$(tm catalog.list '{}' 1 "$E/I-list-nobogus.json")
echo "I list nobogus http=$h has_v99=$(jq -r '[.result.value.data.blueprints[]|select(.blueprintId=="r182-v99")]|length' "$E/I-list-nobogus.json")"
# restore bogus field so the world matches the report's recorded I setup
sed -i '/^metadata: {}$/a bogusTopLevelField: 1' "$W/blueprints/r182-v99.yaml"
step "STOP HOST3"
stop_host

step "BOOT4 revive"
boot "$E/host-raw-4.log" || { echo "BOOT4 FAILED"; exit 1; }
login
ready
# the revive lines are written during boot; poll for all 4 created roots
for i in $(seq 1 120); do
  n=$(grep -c 'ISSUE #826: revived durable Team root' "$E/host-raw-4.log" 2>/dev/null || true)
  [ "${n:-0}" -ge 4 ] && break
  sleep 0.5
done
grep -n 'ISSUE #826: revived durable Team root' "$E/host-raw-4.log" > "$E/L2-revive-lines.txt" || true
echo "revive_lines=$(wc -l < "$E/L2-revive-lines.txt")"
cat "$E/L2-revive-lines.txt"
for R in "$ROOT_B1" "$ROOT_B2" "$ROOT_L3R_1" "$ROOT_L3R_2"; do
  [ -n "$R" ] && echo "$R revived_line=$(grep -c "$R" "$E/L2-revive-lines.txt" || true)"
done | tee "$E/L2-revive-per-root.txt"
h=$(tm team.listRoots '{}' 4 "$E/L2-roots2.json"); echo "L2 listRoots http=$h"
jq -c '.result.value.data.roots[] | {rootSessionId,blueprintId,live}' "$E/L2-roots2.json" > "$E/L2-roots2-summary.json" 2>/dev/null || true
cat "$E/L2-roots2-summary.json"
step "STOP HOST4"
stop_host
step "REDACT"
for f in "$E/host-raw-3.log" "$E/host-raw-4.log"; do
  sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$f" > "${f/host-raw-/host-}.log.tmp"
done
mv "$E/host-3.log.tmp" "$E/host-3.log"; mv "$E/host-4.log.tmp" "$E/host-4.log"
rm -f "$E/host-raw-3.log" "$E/host-raw-4.log" "$E/jar.txt"
{ echo "===== boot 1 ====="; cat "$E/host-1.log"; echo "===== boot 2 (restart/revive) ====="; cat "$E/host-2.log"; echo "===== boot 3 ====="; cat "$E/host-3.log"; echo "===== boot 4 (restart/revive) ====="; cat "$E/host-4.log"; } > "$E/host.log"
# redact every JSON/text artefact (liveToken fields carry lt-v1-*)
find "$E" -maxdepth 1 -type f ! -name '*.sh' -print0 | while IFS= read -r -d '' f; do
  sed -i -E 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g; s/token=[A-Za-z0-9._~-]{4,}/token=<redacted>/g' "$f"
done
if grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E" 2>/dev/null | grep -q .; then echo "TOKEN_SELF_CHECK=MATCHES"; grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E"; else echo "TOKEN_SELF_CHECK=clean"; fi
echo "DONE"
