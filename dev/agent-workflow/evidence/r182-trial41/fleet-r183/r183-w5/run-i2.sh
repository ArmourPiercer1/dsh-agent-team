#!/usr/bin/env bash
# r183-w5 cycle 3 (I2 = addendum I-b): host stopped; flip ONE frozen
# blueprint_registry row's declared schemaVersion to the retired v2 (header
# otherwise intact), boot again, ask catalog.get + catalog.list, then stop and
# prove the port is 000. This is the arm that actually reaches the version gate.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w5; PORT=13205
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
RAW="$E/host-raw-i2.log"; : > "$RAW"; PID=""

tm() {
  local code
  code=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}')
  printf '%s\n' "$code" > "$4.http"
  printf '%s %s http=%s\n' "$1" "$4" "$code" >> "$E/K-calls.log"
  printf '%s' "$code"
}
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/token=<redacted>[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-i2.log" 2>/dev/null || true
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
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null ); code=${code:-000}
    [ "$code" = "000" ] && break
    sleep 0.5
  done
  { echo "PORT_${PORT}_AFTER=${code}"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } | tee "$E/port-after-i2.txt"
}
cleanup() { stop_host; sanitize; rm -f "$RAW" "$E/jar.txt"; }
trap cleanup EXIT

cd "$WT" || exit 1
PRE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null ); PRE=${PRE:-000}
echo "pre_boot_http=$PRE"
{ echo "pre_boot_http=$PRE"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } > "$E/I2-pre-boot-port.txt"
if [ "$PRE" != "000" ]; then echo "ABORT: port still held"; exit 1; fi

# ---- I2 tamper: freeze-created legacy row, schemaVersion 5 -> 2 ----
KEY='r169-legacy-plain@1'
{
  echo "target_key=$KEY"
  node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8"));
if(!d.tables || !d.tables.blueprint_registry || !d.tables.blueprint_registry[key]){console.error("ROW MISSING", key);process.exit(4)}
const row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source = row.source.replace(/^schemaVersion:\s*\d+$/m, "schemaVersion: 2");
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("VERSION-FLIPPED", key, before!==row.source);' "$W/storages/team_domain.json" "$KEY"
  echo '== row header after tamper =='
  node -e '
const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const row=JSON.parse(d.tables.blueprint_registry[process.argv[2]]);
console.log(row.source.split("\n").slice(0,5).join("\n"));' "$W/storages/team_domain.json" "$KEY"
} > "$E/I2-tamper.txt" 2>&1
cat "$E/I2-tamper.txt"
if grep -q 'ROW MISSING' "$E/I2-tamper.txt"; then echo 'ABORT: I2 row missing'; exit 1; fi

echo "== BOOT I2 (tampered registry version) =="
( cd "$WT/tests/deepseek-harness-next" && setsid bash "$BOOT" ) > "$RAW" 2>&1 &
PID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:${PORT}/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "BOOT_DIED"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then echo "FATAL no URL"; tail -80 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'; exit 1; fi
URL_NS=$(date +%s%N)
TOKEN="${URL#*token=}"

# ---- L3 rep2 (second boot-window sample cannot ride the broken cycle 2 bug):
# fire team.create immediately after the token appears, before readiness. ----
ROOT_L32=$(node -p 'require("node:crypto").randomUUID()')
printf 'L3-4 %s\n' "$ROOT_L32" >> "$E/roots.txt"
START_NS="$URL_NS" ORIGIN="$BASE" TOKEN="$TOKEN" ROOT="$ROOT_L32" \
  BLUEPRINT=r169-deny-officer WORKSPACE="$W/trial-workspace" \
  node "$E/boot-window.mjs" > "$E/L3-rep2.json" 2>"$E/L3-rep2.stderr.txt" || true
jq -c '{http,attempts,total_ms,first:{url_to_post_ms:.first_attempt.url_to_post_ms,http:.first_attempt.http,curl_error:.first_attempt.curl_error},success:{url_to_post_ms:.success_attempt.url_to_post_ms,wall_ms:.success_attempt.wall_ms,ok:.success_attempt.body.result.ok,code:.success_attempt.body.result.error.code}}' "$E/L3-rep2.json" 2>/dev/null || head -c 2000 "$E/L3-rep2.json"

curl -s -c "$E/jar.txt" -o /dev/null -w 'login_http=%{http_code}\n' "$BASE/?token=$TOKEN"
READY=000
for _ in $(seq 1 600); do
  READY=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$READY" = "200" ] && break
  sleep 0.25
done
echo "READY_HTTP=$READY"

tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/I2-get-frozen-v2.json"
tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/I2-get-frozen-v2-rep2.json"
tm catalog.list '{}' 1 "$E/I2-list.json"
{
  echo "== I2 catalog.get http=$(cat "$E/I2-get-frozen-v2.json.http") =="
  jq -c '{ok:.result.ok,code:.result.error.code,msg:.result.error.message,reason:.result.error.details.reason,causeCode:.result.error.details.cause.code,causeDetails:(.result.error.details.cause.details // "ABSENT")}' "$E/I2-get-frozen-v2.json" 2>/dev/null
  echo '== I2 listing marker for r169-legacy-plain =='
  jq -c '.result.value.data.blueprints // [] | map(select(.blueprintId=="r169-legacy-plain") | {id:.blueprintId,states:.revisionStates})' "$E/I2-list.json" 2>/dev/null
  echo '== boot revive lines =='
  grep -n 'ISSUE #826: revived durable Team root' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo none
  echo '== cold lines (if any) =='
  grep -n 'is COLD' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo none
  echo '== boot failure greps =='
  grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW" || echo none
  echo '== L2 revive lines (from the completed sanitized log) =='
  grep -n 'ISSUE #826: revived durable Team root' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo none
} > "$E/I2-summary.txt" 2>&1
cat "$E/I2-summary.txt"

echo "== CYCLE I2 DONE =="
