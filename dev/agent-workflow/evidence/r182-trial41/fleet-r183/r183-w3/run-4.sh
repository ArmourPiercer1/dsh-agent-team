#!/usr/bin/env bash
# r183-w3 run-4: I2 version gate on a frozen registry row (flip r169-deny-officer@1 to schemaVersion 2).
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w3; PORT=13203
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E" || exit 1
: > "$E/run-4.log"
log() { echo "$*" | tee -a "$E/run-4.log"; }

if ss -ltn 2>/dev/null | grep -q ":$PORT "; then log "ABORT port $PORT still listening before tamper"; exit 1; fi

node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source = row.source.replace(/^schemaVersion:\s*\d+$/m, "schemaVersion: 2");
if(row.source===before){console.error("VERSION_FLIP_MISSED");process.exit(3)}
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
fs.writeFileSync(process.argv[3], "VERSION-FLIPPED "+key+" changed="+String(row.source!==before)+"\n--- stored source header ---\n"+row.source.split("\n").slice(0,8).join("\n")+"\n");
console.log("VERSION-FLIPPED", key, /^schemaVersion: 2$/m.test(row.source));' "$W/storages/team_domain.json" 'r169-deny-officer@1' "$E/I2-tamper.txt"
log "tamper_exit=$?"
cat "$E/I2-tamper.txt" | tee -a "$E/run-4.log"

setsid bash "$BOOT" > "$E/host4-raw.log" 2>&1 & PGID=$!
log "boot_pid=$PGID"
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host4-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.05
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -40 "$E/host4-raw.log" | tee -a "$E/run-4.log"; exit 1; fi
TOKEN="${URL#*token=}"; log "token_present=yes"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-4.log"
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

G1=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":1}' 1 "$E/I2-get-frozen-v2.json"); log "I2_get_http=$G1"
G2=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":1}' 1 "$E/I2-get-frozen-v2-rep2.json"); log "I2_get_rep2_http=$G2"
L=$(tm catalog.list '{}' 1 "$E/I2-list.json"); log "I2_list_http=$L"

kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-4.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host4-raw.log" > "$E/host4.log"
rm -f "$E/host4-raw.log" "$E/jar.txt"
log "done"
