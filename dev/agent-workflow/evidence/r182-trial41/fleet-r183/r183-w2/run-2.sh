#!/usr/bin/env bash
# r183-w2 pass 2: restart boot -> L3 boot-window create x2, L2 revive/listRoots,
# A catalog.list 200 (405 warm-up recheck), L5 projections -> shutdown.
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
S="$E/summary-2.txt"; : > "$S"
log() { echo "$@" | tee -a "$S"; }
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' \
    "$E/host-raw2.log" > "$E/host-restart.log" 2>/dev/null || true
  rm -f "$E/host-raw2.log" "$E/jar.txt"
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
  { echo "port_after=$c"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss_clean_no_listener_on_$PORT"; } | tee "$E/port-after-restart.txt"
}
trap 'stop_host; sanitize' EXIT

if ss -ltnp 2>/dev/null | grep -q ":$PORT "; then
  log "ENV_BLOCK: port $PORT already in use"; echo ENV_BLOCK > "$E/ENV_BLOCK-restart.txt"; exit 3
fi

log "===== PASS 2 START $(date -Is) ====="
: > "$E/host-raw2.log"
setsid bash "$BOOT" > "$E/host-raw2.log" 2>&1 &
PGID=$!
URL=""
for _ in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host-raw2.log" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PGID" 2>/dev/null || { log "BOOT_DIED before URL"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then log "FATAL: no boot URL"; tail -50 "$E/host-raw2.log" | sed -E 's/token=[^ ]*/token=<redacted>/g' >> "$S"; exit 4; fi
TOKEN="${URL#*token=}"
T0=$(date +%s%N)
lc=$(curl -s -m 30 -c "$E/jar.txt" -o /dev/null -w '%{http_code}' "$BASE/?token=$TOKEN")
log "URL_DETECTED=$BASE (token redacted) login=$lc"

# L3: immediately after token, gate only on the /team-remote route (catalog.list 200),
# then create with -m 20; record milliseconds from token.
: > "$E/L3-timeline.txt"
route_ok=0; ms=0; http=000
for i in $(seq 1 500); do
  http=$(curl -s -m 3 -b "$E/jar.txt" -o "$E/L3-gate.json" -w '%{http_code}' -X POST "$BASE/team-remote/catalog.list" \
    -H 'content-type: application/json' \
    --data '{"type":"client-request","rpcId":"gate-'$i'","method":"catalog.list","payload":{"version":1,"params":{}}}' 2>/dev/null)
  [ -z "$http" ] && http=000
  now=$(date +%s%N); ms=$(( (now - T0) / 1000000 ))
  echo "gate attempt=$i at_ms=$ms http=$http" >> "$E/L3-timeline.txt"
  if [ "$http" = "200" ]; then route_ok=1; break; fi
  sleep 0.04
done
log "L3 route_gate_ok=$route_ok at_ms=$ms http=$http"
cp "$E/L3-gate.json" "$E/A-catalog-list-200.json"
echo "$http" > "$E/A-catalog-list-200.json.http"
L3ROOT1=$(node -p 'require("node:crypto").randomUUID()')
L3ROOT2=$(node -p 'require("node:crypto").randomUUID()')
printf 'L3a=%s\nL3b=%s\n' "$L3ROOT1" "$L3ROOT2" > "$E/L3-roots.txt"
create_window() { # root outfile
  local root="$1" out="$2" b e wall
  local http
  b=$(date +%s%N)
  http=$(curl -s -m 20 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.create" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"win-$(date +%s%N)\",\"method\":\"team.create\",\"payload\":{\"version\":2,\"params\":{\"rootSessionId\":\"$root\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}}}" \
    -o "$out" -w '%{http_code}' 2>"$out.curl.err")
  e=$(date +%s%N); wall=$(( (e - b) / 1000000 ))
  [ -z "$http" ] && http=000
  echo "$http" > "$out.http"
  echo "root=$root http=$http wall_ms=$wall body=$(jq -c '{ok:.result.ok,code:(.result.error.code//null),message:(.result.error.message//null),reason:(.result.error.details.reason//null)}' "$out" 2>/dev/null || head -c 200 "$out")" | tee -a "$S"
}
create_window "$L3ROOT1" "$E/L3-bootwindow-1.json"
create_window "$L3ROOT2" "$E/L3-bootwindow-2.json"
now=$(date +%s%N); log "L3 second_create_at_ms=$(( (now - T0) / 1000000 ))"

# readiness after the window creates
code=000
for _ in $(seq 1 480); do
  code=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null)
  [ -z "$code" ] && code=000
  [ "$code" = "200" ] && break
  sleep 0.25
done
log "ready_agentPresets_http=$code"

# A: catalog.list 200 (first boot saw 200 this round; record again after restart)
http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' \
  --data '{"type":"client-request","rpcId":"A-list2","method":"catalog.list","payload":{"version":1,"params":{}}}' \
  -o "$E/A-catalog-list-restart.json" -w '%{http_code}')
echo "$http" > "$E/A-catalog-list-restart.json.http"
log "A catalog.list restart http=$http ok=$(jq -r '.result.ok' "$E/A-catalog-list-restart.json" 2>/dev/null)"

# L2 revive lines + listRoots
{
  echo "== revive lines (#826) =="
  grep -nE 'ISSUE #826: revived durable Team root|revived durable Team root' "$E/host-raw2.log" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo "(none)"
  echo "== boot failure markers =="
  echo "BOOT_FAILED_or_bootstrap_FAILED_count=$(grep -cE 'BOOT_FAILED|bootstrap FAILED' "$E/host-raw2.log" 2>/dev/null || true)"
} > "$E/L-revive.txt"
cat "$E/L-revive.txt" | tee -a "$S"
http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.listRoots" -H 'content-type: application/json' \
  --data '{"type":"client-request","rpcId":"roots","method":"team.listRoots","payload":{"version":4,"params":{}}}' \
  -o "$E/L-listRoots.json" -w '%{http_code}')
echo "$http" > "$E/L-listRoots.json.http"
log "L listRoots http=$http"
jq -r '.result.value.data.roots[] | "  root=\(.rootSessionId) blueprint=\(.blueprintId) live=\(.live) members=\(.memberCount)"' "$E/L-listRoots.json" 2>/dev/null | tee -a "$S"

# L5 projections on roots created before the restart and the L3 roots
projection() { # root outfile
  local http v
  for v in 6 5 4; do
    http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.getProjection" -H 'content-type: application/json' \
      --data "{\"type\":\"client-request\",\"rpcId\":\"proj-$(date +%s%N)\",\"method\":\"team.getProjection\",\"payload\":{\"version\":$v,\"params\":{\"teamSessionId\":\"$1\"}}}" \
      -o "$2" -w '%{http_code}')
    echo "$v" > "$2.version"
    if [ "$http" = "200" ] && jq -e '.result.ok==true' "$2" >/dev/null 2>&1; then return 0; fi
    sleep 0.3
  done
  return 1
}
R1=$(sed -n 's/^B1 deny-officer root=//p' "$E/B-roots.txt")
R2=$(sed -n 's/^B2 legacy-plain root=//p' "$E/B-roots.txt")
for spec in "deny-officer:$R1" "legacy-plain:$R2" "L3a:$L3ROOT1" "L3b:$L3ROOT2"; do
  label=${spec%%:*}; root=${spec#*:}
  for _ in $(seq 1 24); do
    projection "$root" "$E/L-projection-$label.json"
    n=$(jq -r '((.result.value.data.projection.members)//[])|length' "$E/L-projection-$label.json" 2>/dev/null)
    [ "${n:-0}" -gt 0 ] && break
    sleep 0.5
  done
  jq -c --arg l "$label" --arg r "$root" '{label:$l,root:$r,ok:.result.ok,members:((.result.value.data.projection.members)//[]|map({instanceId,templateId,label,lifecycle}))}' "$E/L-projection-$label.json" 2>/dev/null | tee -a "$S"
done

cp "$W/storages/team_domain.json" "$E/L-domain-pass2.json"
node "$E/domain-scan.mjs" "$W/storages/team_domain.json" "" > "$E/L-domain-pass2-scan.json"
node -e 'const d=require(process.argv[1]);console.log("PASS2 durable: phaseCounts="+JSON.stringify(d.phaseCounts)+" prepared="+d.preparedOps+" sessions="+d.sessions.length+" members="+d.members.length+" registry="+JSON.stringify(d.registry))' "$E/L-domain-pass2-scan.json" | tee -a "$S"

echo "FINISHED=$(date -Is)" > "$E/times-2.txt"
log "===== PASS 2 DONE $(date -Is) ====="
stop_host
sleep 1
