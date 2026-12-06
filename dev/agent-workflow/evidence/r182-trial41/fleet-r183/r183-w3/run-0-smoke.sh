#!/usr/bin/env bash
# run-0: boot/readiness/catalog.list/presets shape smoke; one boot -> probes -> shutdown.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w3; HOST=rc5; PORT=13203
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
mkdir -p "$E"; cd "$E" || exit 1
log(){ printf '%s\n' "$*" | tee -a "$E/run-0.log"; }
: > "$E/run-0.log"

setsid bash "$BOOT" > "$E/smoke-host-raw.log" 2>&1 & PGID=$!
URL=""
for i in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/smoke-host-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.02
done
if [ -z "$URL" ]; then log "NO_TOKEN"; tail -20 "$E/smoke-host-raw.log"; kill -TERM -"$PGID" 2>/dev/null; exit 1; fi
TOKEN="${URL#*token=}"
log "token_found=yes"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-0.log"
READY=""
for i in $(seq 1 120); do
  RC=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$RC" = "200" ] && READY=$RC && break; sleep 0.5
done
log "ready=$READY"

tm() { curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" -H 'content-type: application/json' \
  --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" -o "$4" -w '%{http_code}'; }

log "catalog.list http=$(tm catalog.list '{}' 1 "$E/smoke-list.json")"
jq -c '{ok:.result.ok, ids:[.result.value.data.blueprints[].blueprintId]}' "$E/smoke-list.json" | tee -a "$E/run-0.log"

curl -s -b "$E/jar.txt" -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"p1","method":"agentPresets/list","payload":{"args":{}}}' -o "$E/smoke-presets-list.json"
jq -c '.' "$E/smoke-presets-list.json" > "$E/smoke-presets-list.pretty.json"
head -c 1500 "$E/smoke-presets-list.pretty.json" | tee -a "$E/run-0.log"; log ""

kill -TERM -"$PGID" 2>/dev/null; for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done; kill -KILL -"$PGID" 2>/dev/null
c=""; for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-0.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/smoke-host-raw.log" > "$E/smoke-host.log"; rm -f "$E/smoke-host-raw.log" "$E/jar.txt"
