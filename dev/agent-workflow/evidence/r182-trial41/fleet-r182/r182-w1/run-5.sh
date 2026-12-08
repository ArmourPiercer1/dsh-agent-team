#!/usr/bin/env bash
# r182-w1 run-5: second observation for K stability on H1/H3 (and H2 record). One boot -> probe -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w1; PORT=13101
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E"
: > "$E/run-5.log"
log() { echo "$*" | tee -a "$E/run-5.log"; }
setsid bash "$BOOT" > "$E/host5-raw.log" 2>&1 &
PGID=$!
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host5-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.05
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -30 "$E/host5-raw.log" | tee -a "$E/run-5.log"; exit 1; fi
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
tm() { curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$3,\"params\":$2}}" \
    -o "$4" -w '%{http_code}'; }

chmod 000 "$W/blueprints/r182-io.yaml"
log "H1_get_rep2_http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-rep2.json")"
log "H1_list_rep2_http=$(tm catalog.list '{}' 1 "$E/H1-list-eacces-rep2.json")"
chmod 644 "$W/blueprints/r182-io.yaml"
log "H1_restored_rep2_http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored-rep2.json")"
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
log "H2_get_rep2_http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname-rep2.json")"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
chmod 000 "$W/blueprints"
log "H3_list_rep2_http=$(tm catalog.list '{}' 1 "$E/H3-list-dir-rep2.json")"
chmod 755 "$W/blueprints"
log "H3_restored_rep2_http=$(tm catalog.list '{}' 1 "$E/H3-list-restored-rep2.json")"

kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-5.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host5-raw.log" > "$E/host5.log"
rm -f "$E/host5-raw.log" "$E/jar.txt"
chmod 755 "$W/blueprints"; chmod 644 "$W/blueprints"/*.yaml 2>/dev/null
log "done"
