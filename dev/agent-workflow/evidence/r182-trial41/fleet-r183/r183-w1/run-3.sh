#!/usr/bin/env bash
# r183-w1 run-3: L3 boot-window create, L2 restart->revive, L5 member smoke. One boot -> probe -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w1; PORT=13201
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E"
: > "$E/run-3.log"
log() { echo "$*" | tee -a "$E/run-3.log"; }
ROOT1=$(cat "$E/root-deny-officer.txt"); ROOT2=$(cat "$E/root-legacy-plain.txt")

T0=$(date +%s%3N)
setsid bash "$BOOT" > "$E/host3-raw.log" 2>&1 &
PGID=$!
log "boot_pid=$PGID"
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host3-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.02
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -40 "$E/host3-raw.log" | tee -a "$E/run-3.log"; exit 1; fi
TOKEN="${URL#*token=}"
T_URL=$(date +%s%3N)
log "token_present=yes url_at_ms=$((T_URL-T0))"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-3.log"

# ---- L3 boot-window create: fired right after the token, before readiness ----
: > "$E/L3-bootwindow.txt"
bootwin_create() { # $1 label $2 root $3 outfile
  local label=$1 root=$2 out=$3
  local payload="{\"rootSessionId\":\"$root\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}"
  local attempt=0 http=000 start ms
  start=$(date +%s%3N)
  while [ "$attempt" -lt 200 ]; do
    attempt=$((attempt+1))
    http=$(curl -s -m 20 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.create" \
      -H 'content-type: application/json' \
      --data "{\"type\":\"client-request\",\"rpcId\":\"r183-bootwin-$attempt\",\"method\":\"team.create\",\"payload\":{\"version\":2,\"params\":$payload}}" \
      -o "$out" -w '%{http_code}')
    ms=$(( $(date +%s%3N) - start ))
    echo "$label attempt=$attempt http=$http ms=$ms" >> "$E/L3-bootwindow.txt"
    if [ "$http" != "405" ] && [ "$http" != "000" ]; then break; fi
    sleep 0.1
  done
  echo "$label root=$root final_http=$http elapsed_ms=$ms attempts=$attempt (since token url +$((start-T_URL))ms)" >> "$E/L3-bootwindow.txt"
}
RB1=$(node -p 'require("node:crypto").randomUUID()'); echo "$RB1" > "$E/root-bootwin-1.txt"
bootwin_create rep1 "$RB1" "$E/L3-bootwin-1.json"
RB2=$(node -p 'require("node:crypto").randomUUID()'); echo "$RB2" > "$E/root-bootwin-2.txt"
bootwin_create rep2 "$RB2" "$E/L3-bootwin-2.json"
cat "$E/L3-bootwindow.txt" | tee -a "$E/run-3.log"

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
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":$3,\"params\":$2}}" \
    -o "$4" -w '%{http_code}'; }
LR=$(tm team.listRoots '{}' 3 "$E/L2-listRoots.json"); log "L2_listRoots_http=$LR"
PJ1=$(tm team.getProjection "{\"teamSessionId\":\"$RB1\"}" 6 "$E/L3-projection-bootwin1.json"); log "L3_projection_bootwin1_http=$PJ1"
PJ2=$(tm team.getProjection "{\"teamSessionId\":\"$ROOT1\"}" 6 "$E/L5-projection-deny-officer.json"); log "L5_projection_deny_officer_http=$PJ2"
PJ3=$(tm team.getProjection "{\"teamSessionId\":\"$ROOT2\"}" 6 "$E/L5-projection-legacy-plain.json"); log "L5_projection_legacy_plain_http=$PJ3"
PJ4=$(tm team.getProjection "{\"teamSessionId\":\"$RB2\"}" 6 "$E/L3-projection-bootwin2.json"); log "L3_projection_bootwin2_http=$PJ4"

kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-3.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host3-raw.log" > "$E/host3.log"
rm -f "$E/host3-raw.log" "$E/jar.txt"
{ echo "ROOT1=$ROOT1"; echo "ROOT2=$ROOT2";
  grep -n 'ISSUE #826: revived durable Team root' "$E/host3.log"; } > "$E/L2-revive.txt" 2>/dev/null || true
log "revived_lines=$(grep -c 'ISSUE #826: revived durable Team root' "$E/host3.log")"
log "revived_root1=$(grep -c "$ROOT1" "$E/host3.log") revived_root2=$(grep -c "$ROOT2" "$E/host3.log")"
cp "$W/storages/team_domain.json" "$E/run3-durable-final.json" 2>/dev/null
log "done"
