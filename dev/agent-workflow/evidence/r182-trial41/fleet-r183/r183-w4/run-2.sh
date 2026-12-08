#!/usr/bin/env bash
# r183-w4 cycle 2 (I2): flip ONE frozen registry row's declared version to retired 2 -> boot -> catalog.get -> stop.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w4; PORT=3253
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
cd "$WT"
PGID=""; TOKEN=""
step() { echo "=== $*"; }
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
login() { curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' --max-time 10 "$BASE/?token=$TOKEN"; }
ready() {
  local i rc; rc=000
  for i in $(seq 1 120); do
    rc=$(curl -s -b "$E/jar.txt" -o "$E/I2-ready.json" -w '%{http_code}' --max-time 10 -X POST "$BASE/api/agentPresets/list" \
      -H 'content-type: application/json' \
      --data '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
    [ "$rc" = 200 ] && break; sleep 0.5
  done
  echo "ready_http=$rc attempts=$i"
}
tm() {
  local method=$1 params=$2 ver=${3:-1} out=$4
  curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$method" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$method\",\"payload\":{\"version\":$ver,\"params\":$params}}" \
    -o "$out" -w '%{http_code}'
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

step "I2 tamper frozen row r169-legacy-plain@1 (schemaVersion 3 -> 2)"
ss -ltnp | grep ":$PORT " && { echo "PORT BUSY"; exit 1; } || echo "port free"
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source; row.source = row.source.replace(/^schemaVersion:\s*\d+$/m, "schemaVersion: 2");
if (row.source === before) { console.error("VERSION ANCHOR NOT FOUND"); process.exit(3); }
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("VERSION-FLIPPED", key, before!==row.source);' "$W/storages/team_domain.json" 'r169-legacy-plain@1' | tee "$E/I2-tamper.txt"
cp "$W/storages/team_domain.json" "$E/I2-domain-tampered.json"
node -e '
const fs=require("fs"); const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));
const row=JSON.parse(d.tables.blueprint_registry["r169-legacy-plain@1"]);
console.log(row.source.split("\n").slice(0,6).join("\n"));' "$E/I2-domain-tampered.json" > "$E/I2-source-header.txt" 2>&1 || true
cat "$E/I2-source-header.txt"

step "BOOT3"
boot "$E/host-raw-3.log" || { echo "BOOT3 FAILED"; exit 1; }
login
ready
h=$(tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/I2-get-frozen-v2.json")
echo "I2 get http=$h"
jq -c '{ok:.result.ok,code:.result.error.code,message:.result.error.message,reason:.result.error.details.reason,causeCode:.result.error.details.cause.code}' "$E/I2-get-frozen-v2.json" | tee "$E/I2-summary.txt"
echo "I2 causeDetails=$(jq -c '.result.error.details.cause.details // null' "$E/I2-get-frozen-v2.json")" | tee -a "$E/I2-summary.txt"
h=$(tm catalog.list '{}' 1 "$E/I2-list.json")
echo "I2 list http=$h"
jq -c '.result.value.data.blueprints[] | select(.blueprintId=="r169-legacy-plain")' "$E/I2-list.json" > "$E/I2-list-row.json" 2>/dev/null || true
cat "$E/I2-list-row.json"
step "STOP HOST3"
stop_host
step "REDACT"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host-raw-3.log" > "$E/host-3.log"
rm -f "$E/host-raw-3.log" "$E/jar.txt"
{ echo "===== boot 3 (I2 tampered version) ====="; cat "$E/host-3.log"; } > "$E/host-3-full.log"
find "$E" -maxdepth 1 -type f ! -name '*.sh' -print0 | while IFS= read -r -d '' f; do
  sed -i -E 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g; s/token=[A-Za-z0-9._~-]{4,}/token=<redacted>/g' "$f"
done
if grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E" 2>/dev/null | grep -q .; then echo "TOKEN_SELF_CHECK=MATCHES"; grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E"; else echo "TOKEN_SELF_CHECK=clean"; fi
echo "DONE"
