#!/usr/bin/env bash
# r183-w2 pass 3: I2 — flip ONE frozen registry row (r169-deny-officer@1, created in B)
# to a RETIRED declared version (2), header otherwise intact, boot, resolve, list, stop.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w2; PORT=3251
W="$WT/tests/homes/$WORLD"
E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"
BASE="http://127.0.0.1:$PORT"
export PATH="$WT/.artifacts/pnpm-117/bin:$PATH"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
cd "$WT" || exit 1
PGID=""; URL=""
S="$E/summary-3.txt"; : > "$S"
log() { echo "$@" | tee -a "$S"; }
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' \
    "$E/host-raw3.log" > "$E/host-i2.log" 2>/dev/null || true
  rm -f "$E/host-raw3.log" "$E/jar.txt"
}
stop_host() {
  if [ -n "$PGID" ]; then
    kill -TERM -"$PGID" 2>/dev/null || kill -TERM "$PGID" 2>/dev/null || true
    for _ in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -"$PGID" 2>/dev/null || true
    PGID=""
  fi
  local c
  for _ in $(seq 1 60); do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null)
    [ -z "$c" ] && c=000
    [ "$c" = "000" ] && break
    sleep 0.5
  done
  { echo "port_after=$c"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss_clean_no_listener_on_$PORT"; } | tee "$E/port-after-i2.txt"
}
trap 'stop_host; sanitize' EXIT

if ss -ltnp 2>/dev/null | grep -q ":$PORT "; then log "ENV_BLOCK port busy"; exit 3; fi

cp "$W/storages/team_domain.json" "$E/I2-domain-before.json"
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source=row.source.replace(/^schemaVersion:\s*\d+$/m, "schemaVersion: 2");
if(row.source===before){console.error("REPLACE_NOOP");process.exit(2)}
d.tables.blueprint_registry[key]=JSON.stringify(row);
fs.writeFileSync(p, JSON.stringify(d));
console.log("VERSION-FLIPPED",key,before!==row.source);
' "$W/storages/team_domain.json" 'r169-deny-officer@1' > "$E/I2-tamper.txt" 2>&1
cat "$E/I2-tamper.txt" | tee -a "$S"
node -e '
const fs=require("fs"),d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const row=JSON.parse(d.tables.blueprint_registry["r169-deny-officer@1"]);
console.log("I2 row header:",JSON.stringify(row.source.slice(0,120)));
console.log("I2 blueprintId present:",/blueprintId: r169-deny-officer/.test(row.source));
' "$W/storages/team_domain.json" | tee "$E/I2-row-check.txt" | tee -a "$S"

log "===== PASS 3 (I2) START $(date -Is) ====="
: > "$E/host-raw3.log"
setsid bash "$BOOT" > "$E/host-raw3.log" 2>&1 &
PGID=$!
URL=""
for _ in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host-raw3.log" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PGID" 2>/dev/null || { log "BOOT_DIED"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then log "FATAL no URL"; tail -30 "$E/host-raw3.log" | sed -E 's/token=[^ ]*/token=<redacted>/g' >> "$S"; exit 4; fi
TOKEN="${URL#*token=}"
lc=$(curl -s -m 30 -c "$E/jar.txt" -o /dev/null -w '%{http_code}' "$BASE/?token=$TOKEN")
log "login=$lc"
code=000
for _ in $(seq 1 480); do
  code=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null)
  [ -z "$code" ] && code=000
  [ "$code" = "200" ] && break
  sleep 0.25
done
log "ready=$code"
http=000
for i in $(seq 1 300); do
  http=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' --data '{"type":"client-request","rpcId":"gate","method":"catalog.list","payload":{"version":1,"params":{}}}' 2>/dev/null)
  [ -z "$http" ] && http=000
  [ "$http" = "200" ] && break
  sleep 0.05
done
log "route_http=$http"

i2get() { # revision outfile -> http
  local h
  h=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/catalog.get" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"i2-$(date +%s%N)\",\"method\":\"catalog.get\",\"payload\":{\"version\":1,\"params\":{\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":$1}}}" \
    -o "$2" -w '%{http_code}')
  [ -z "$h" ] && h=000
  echo "$h" > "$2.http"
  echo "$h"
}
h=$(i2get 1 "$E/I2-get-frozen-v2.json"); log "I2 get frozen http=$h $(jq -c '{code:.result.error.code,message:.result.error.message,reason:.result.error.details.reason,causeCode:.result.error.details.cause.code,causeDetails:.result.error.details.cause.details}' "$E/I2-get-frozen-v2.json" 2>/dev/null)"
h=$(i2get 1 "$E/I2-get-frozen-v2-rep2.json"); log "I2 get rep2 http=$h $(jq -c '{code:.result.error.code,causeCode:.result.error.details.cause.code,causeDetails:.result.error.details.cause.details}' "$E/I2-get-frozen-v2-rep2.json" 2>/dev/null)"
http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' --data '{"type":"client-request","rpcId":"i2list","method":"catalog.list","payload":{"version":1,"params":{}}}' -o "$E/I2-list.json" -w '%{http_code}')
[ -z "$http" ] && http=000
log "I2 catalog.list http=$http ok=$(jq -r '.result.ok' "$E/I2-list.json" 2>/dev/null)"
jq -r '.result.value.data.blueprints[]|"  \(.blueprintId) -> \(.revisionStates|map("rev\(.revision) schema\(.schemaVersion) state=\(.migrationState) broken=\(.broken//"<absent>")")|join("; "))"' "$E/I2-list.json" 2>/dev/null | tee -a "$S"
echo "I2 causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/I2-get-frozen-v2.json" 2>/dev/null)" | tee -a "$S"
{
  echo "== boot lines =="
  grep -nE 'ISSUE #826|TEAM_BLUEPRINT|BOOT_FAILED|bootstrap FAILED' "$E/host-raw3.log" | sed -E 's/token=[^ ]*/token=<redacted>/g' | head -20 || echo '(none)'
} > "$E/I2-boot-lines.txt"
cat "$E/I2-boot-lines.txt" | tee -a "$S"
echo "FINISHED=$(date -Is)" > "$E/times-3.txt"
log "===== PASS 3 (I2) DONE $(date -Is) ====="
stop_host
sleep 1
