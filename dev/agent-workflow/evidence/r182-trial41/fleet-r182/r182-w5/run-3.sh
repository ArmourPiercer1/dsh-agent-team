#!/usr/bin/env bash
# r182-w5 cycle 3 (F2 last): host is already stopped; corrupt ONE frozen
# blueprint_registry row's stored source (header intact), boot again, ask
# catalog.get for it, then stop and prove the port is 000.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w5; PORT=13105
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
RAW="$E/host-raw-3.log"; : > "$RAW"; PID=""

tm() {
  local code
  code=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}')
  printf '%s\n' "$code" > "$4.http"
  printf '%s %s http=%s\n' "$1" "$4" "$code" >> "$E/K-calls.log"
  printf '%s' "$code"
}
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/token=<redacted>[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-3.log" 2>/dev/null || true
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
  { echo "PORT_${PORT}_AFTER=${code}"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } | tee "$E/port-after-3.txt"
}
cleanup() { stop_host; sanitize; rm -f "$RAW" "$E/jar.txt"; }
trap cleanup EXIT

cd "$WT" || exit 1
echo "== PRE-BOOT: port must already be 000 =="
PRE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null ); PRE=${PRE:-000}
echo "pre_boot_http=$PRE"
{ echo "pre_boot_http=$PRE"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } > "$E/F2-pre-boot-port.txt"
if [ "$PRE" != "000" ]; then echo "ABORT: port still held"; exit 1; fi

# ---- F2 tamper: one frozen row's stored source, header kept intact ----
{
  node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source = row.source.replace("metadata: {}", "metadata: {}\nbogusTopLevelField: 1");
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("TAMPERED", key, "marker=", /bogusTopLevelField/.test(row.source), "changed=", before!==row.source);' "$W/storages/team_domain.json" 'r169-deny-officer@1'
  echo '== registry row header after tamper =='
  node -e '
const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const row=JSON.parse(d.tables.blueprint_registry["r169-deny-officer@1"]);
console.log(row.source.split("\n").slice(0,6).join("\n"));
console.log("...");
console.log(row.source.split("\n").filter(l=>/bogusTopLevelField|metadata:/.test(l)).join("\n"));' "$W/storages/team_domain.json"
} > "$E/F2-tamper.txt" 2>&1
cat "$E/F2-tamper.txt"

echo "== BOOT 3 (tampered registry) =="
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
TOKEN="${URL#*token=}"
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

tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":1}' 1 "$E/F2-get-frozen.json"
tm catalog.list '{}' 1 "$E/F2-list.json"
{
  echo "== F2 catalog.get http=$(cat "$E/F2-get-frozen.json.http") =="
  jq -c '{ok:.result.ok,code:.result.error.code,msg:.result.error.message,reason:.result.error.details.reason,causeCode:.result.error.details.cause.code,causeDetails:(.result.error.details.cause.details // "ABSENT")}' "$E/F2-get-frozen.json" 2>/dev/null
  echo '== F2 catalog.list marker for r169-deny-officer =='
  jq -c '.result.value.data.blueprints // [] | map(select(.blueprintId=="r169-deny-officer") | {id:.blueprintId,states:.revisionStates})' "$E/F2-list.json" 2>/dev/null
  echo '== boot revive lines =='
  grep -n 'ISSUE #826: revived durable Team root' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo none
  echo '== boot failure greps =='
  grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW" || echo none
} > "$E/F2-summary.txt" 2>&1
cat "$E/F2-summary.txt"

echo "== CYCLE 3 DONE =="
