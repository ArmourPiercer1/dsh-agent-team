#!/usr/bin/env bash
# r182-w2 pass 4 (extra, beyond the brief's I mechanism): the brief's saved-file
# v99 case is unidentifiable by design (inspector status "rejected" -> dropped),
# so exercise the same version gate through a FROZEN registry row: stamp the
# stored r169-legacy-plain@1 text schemaVersion: 99 (header/body kept), boot,
# resolve. Records whether BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED is reachable.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w2; PORT=3241
W="$WT/tests/homes/$WORLD"
E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"
BASE="http://127.0.0.1:$PORT"
export PATH="$WT/.artifacts/pnpm-117/bin:$PATH"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
cd "$WT" || exit 1
PGID=""; URL=""
S="$E/summary-4.txt"; : > "$S"
log() { echo "$@" | tee -a "$S"; }
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' \
    "$E/host-raw4.log" > "$E/host-iextra.log" 2>/dev/null || true
  rm -f "$E/host-raw4.log" "$E/jar.txt"
}
stop_host() {
  [ -n "$PGID" ] && { kill -TERM -"$PGID" 2>/dev/null || kill -TERM "$PGID" 2>/dev/null || true; for _ in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done; kill -KILL -"$PGID" 2>/dev/null || true; PGID=""; }
  local c=000
  for _ in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null); [ -z "$c" ] && c=000; [ "$c" = "000" ] && break; sleep 0.5; done
  { echo "port_after=$c"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss_clean_no_listener_on_$PORT"; } | tee "$E/port-after-iextra.txt"
}
trap 'stop_host; sanitize' EXIT

if ss -ltnp 2>/dev/null | grep -q ":$PORT "; then log "ENV_BLOCK port busy"; exit 3; fi

cp "$W/storages/team_domain.json" "$E/I-extra-domain-before.json"
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source=row.source.replace("schemaVersion: 3", "schemaVersion: 99");
if(row.source===before){console.error("REPLACE_NOOP");process.exit(2)}
d.tables.blueprint_registry[key]=JSON.stringify(row);
fs.writeFileSync(p, JSON.stringify(d));
console.log("TAMPERED",key,"schemaVersion99=",/schemaVersion: 99/.test(row.source));
' "$W/storages/team_domain.json" 'r169-legacy-plain@1' > "$E/I-extra-tamper.txt" 2>&1
cat "$E/I-extra-tamper.txt" | tee -a "$S"

log "===== PASS 4 (I-extra) START $(date -Is) ====="
: > "$E/host-raw4.log"
setsid bash "$BOOT" > "$E/host-raw4.log" 2>&1 &
PGID=$!
for _ in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host-raw4.log" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PGID" 2>/dev/null || { log "BOOT_DIED"; break; }
  sleep 0.02
done
[ -z "$URL" ] && { log "FATAL no URL"; exit 4; }
TOKEN="${URL#*token=}"
lc=$(curl -s -m 30 -c "$E/jar.txt" -o /dev/null -w '%{http_code}' "$BASE/?token=$TOKEN")
log "login=$lc"
for _ in $(seq 1 480); do
  code=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null)
  [ "$code" = "200" ] && break
  sleep 0.25
done
log "ready=$code"
for i in $(seq 1 300); do
  http=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' --data '{"type":"client-request","rpcId":"gate","method":"catalog.list","payload":{"version":1,"params":{}}}' 2>/dev/null)
  [ "$http" = "200" ] && break
  sleep 0.05
done
log "route_http=$http"
getlegacy() {
  curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/catalog.get" -H 'content-type: application/json' \
    --data '{"type":"client-request","rpcId":"iex-'"$(date +%s%N)"'","method":"catalog.get","payload":{"version":1,"params":{"blueprintId":"r169-legacy-plain","blueprintRevision":1}}}' \
    -o "$1" -w '%{http_code}' > "$1.http"
  echo "$(cat "$1.http")"
}
h=$(getlegacy "$E/I-extra-get-frozen-v99.json"); log "I-extra get http=$h $(jq -c '{code:.result.error.code,message:.result.error.message,reason:.result.error.details.reason,causeCode:.result.error.details.cause.code,causeDetails:.result.error.details.cause.details}' "$E/I-extra-get-frozen-v99.json" 2>/dev/null)"
h=$(getlegacy "$E/I-extra-get-frozen-v99-rep2.json"); log "I-extra get rep2 http=$h $(jq -c '{code:.result.error.code,causeCode:.result.error.details.cause.code}' "$E/I-extra-get-frozen-v99-rep2.json" 2>/dev/null)"
http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' --data '{"type":"client-request","rpcId":"iexlist","method":"catalog.list","payload":{"version":1,"params":{}}}' -o "$E/I-extra-list.json" -w '%{http_code}')
log "I-extra catalog.list http=$http ok=$(jq -r '.result.ok' "$E/I-extra-list.json" 2>/dev/null)"
jq -r '.result.value.data.blueprints[]|select(.blueprintId=="r169-legacy-plain")|"  legacy-plain states=\(.revisionStates|map("rev\(.revision) schema\(.schemaVersion) state=\(.migrationState) broken=\(.broken//"<absent>")")|join("; "))"' "$E/I-extra-list.json" 2>/dev/null | tee -a "$S"
log "===== PASS 4 (I-extra) DONE $(date -Is) ====="
stop_host
