#!/usr/bin/env bash
# r183-w3 run-5: F2 frozen registry row whose stored text does not parse (last, own boot cycle).
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w3; PORT=13203
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E" || exit 1
: > "$E/run-5.log"
log() { echo "$*" | tee -a "$E/run-5.log"; }

if ss -ltn 2>/dev/null | grep -q ":$PORT "; then log "ABORT port $PORT still listening before tamper"; exit 1; fi

node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source = row.source.replace("metadata: {}", "metadata: {}\nbogusTopLevelField: 1");
if(row.source===before){console.error("TAMPER_MISSED");process.exit(3)}
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
fs.writeFileSync(process.argv[3], "TAMPERED "+key+" changed="+String(row.source!==before)+"\n--- stored source header ---\n"+row.source.split("\n").slice(0,8).join("\n")+"\n--- tampered tail ---\n"+row.source.split("\n").slice(-5).join("\n")+"\n");
console.log("TAMPERED", key, /bogusTopLevelField/.test(row.source));' "$W/storages/team_domain.json" 'r169-legacy-plain@1' "$E/F2-tamper.txt"
log "tamper_exit=$?"
grep -n 'bogusTopLevelField\|schemaVersion:\|blueprintId:\|revision:' "$E/F2-tamper.txt" | tail -8 | tee -a "$E/run-5.log"

setsid bash "$BOOT" > "$E/host5-raw.log" 2>&1 & PGID=$!
log "boot_pid=$PGID"
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host5-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.05
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -40 "$E/host5-raw.log" | tee -a "$E/run-5.log"; exit 1; fi
TOKEN="${URL#*token=}"; log "token_present=yes"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-5.log"
ready=000
for i in $(seq 1 600); do
  ready=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$ready" = 200 ] && break; sleep 0.2
done
log "ready=$ready"

tm() { local h=000 n=0
  while [ "$n" -lt 60 ]; do n=$((n+1))
    h=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" -H 'content-type: application/json' \
      --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$3,\"params\":$2}}" \
      -o "$4" -w '%{http_code}')
    if [ "$h" = "405" ] || [ "$h" = "000" ]; then sleep 0.5; continue; fi
    break
  done; echo "$h"; }

F2A=$(tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/F2-get-frozen.json"); log "F2_get_http=$F2A"
F2B=$(tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/F2-get-frozen-rep2.json"); log "F2_get_rep2_http=$F2B"
F2L=$(tm catalog.list '{}' 1 "$E/F2-list.json"); log "F2_list_http=$F2L"

kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-5.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host5-raw.log" > "$E/host5.log"
rm -f "$E/host5-raw.log" "$E/jar.txt"
log "done"
