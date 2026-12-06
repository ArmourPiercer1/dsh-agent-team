#!/usr/bin/env bash
# r183-w6 F2: corrupt ONE frozen registry row's stored source text, boot, read it through catalog.get, stop. Last.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w6; PORT=3255
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
RAW="$E/host-f2-raw.log"; PGID=""
mkdir -p "$E"; cd "$WT" || exit 1
sanitize() { sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$1" > "$2" 2>/dev/null || true; }
stop_host() {
  if [ -n "$PGID" ]; then
    kill -TERM -"$PGID" 2>/dev/null || kill -TERM "$PGID" 2>/dev/null || true
    for _ in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -"$PGID" 2>/dev/null || true
    PGID=""
  fi
  local c=000
  for _ in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || echo 000); [ "$c" = "000" ] && break; sleep 0.5; done
  echo "port_after=$c" > "$E/port-after-f2.txt"
  ss -ltnp 2>/dev/null | grep ":$PORT " >> "$E/port-after-f2.txt" || echo 'ss clean' >> "$E/port-after-f2.txt"
}
cleanup() { stop_host; sanitize "$RAW" "$E/host-f2.log"; rm -f "$RAW" "$E/jar-f2.txt"; }
trap cleanup EXIT

echo "== pre-check port ==" | tee "$E/F2-run.txt"
curl -s -o /dev/null -w 'pre_boot_http=%{http_code}\n' --max-time 2 "$BASE/" | tee -a "$E/F2-run.txt"

echo "== tamper frozen row r169-legacy-plain@1 stored source ==" | tee -a "$E/F2-run.txt"
node -e '
const fs=require("fs"), p=process.argv[1], key=process.argv[2];
const d=JSON.parse(fs.readFileSync(p,"utf8")), row=JSON.parse(d.tables.blueprint_registry[key]);
const before=row.source;
row.source = row.source.replace("metadata: {}", "metadata: {}\nbogusTopLevelField: 1");
if (row.source === before) { console.error("TAMPER_NO_MATCH"); process.exit(3); }
d.tables.blueprint_registry[key]=JSON.stringify(row); fs.writeFileSync(p, JSON.stringify(d));
console.log("TAMPERED", key, /bogusTopLevelField/.test(row.source), "unknownTopLevelFieldInserted=true");
' "$W/storages/team_domain.json" 'r169-legacy-plain@1' >> "$E/F2-run.txt" 2>&1
cat "$E/F2-run.txt"

setsid bash "$BOOT" > "$RAW" 2>&1 & PGID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PGID" 2>/dev/null || { echo BOOT_DIED; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then echo "BOOT_NO_URL" >> "$E/F2-run.txt"; tail -60 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' > "$E/boot-tail-f2.txt"; exit 42; fi
TOKEN="${URL#*token=}"
curl -s -c "$E/jar-f2.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" >> "$E/F2-run.txt"
c=000
for _ in $(seq 1 240); do
  c=$(curl -s -b "$E/jar-f2.txt" -o /dev/null -w '%{http_code}' -m 5 -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$c" = "200" ] && break; sleep 0.25
done
echo "ready_http=$c" >> "$E/F2-run.txt"
grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW" >> "$E/F2-run.txt" 2>/dev/null || echo 'boot_fail_scan=none' >> "$E/F2-run.txt"

tm() { curl -s -m 120 -b "$E/jar-f2.txt" -X POST "$BASE/team-remote/$1" -H 'content-type: application/json' \
  --data "{\"type\":\"client-request\",\"rpcId\":\"f2-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" -o "$4" -w '%{http_code}'; }
echo "F2-get-frozen=$(tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/F2-get-frozen.json")" >> "$E/F2-run.txt"
echo "F2-get-frozen-2=$(tm catalog.get '{"blueprintId":"r169-legacy-plain","blueprintRevision":1}' 1 "$E/F2-get-frozen-2.json")" >> "$E/F2-run.txt"
echo "F2-list=$(tm catalog.list '{}' 1 "$E/F2-list.json")" >> "$E/F2-run.txt"
node "$E/helpers/catalog-summary.mjs" "$E/F2-list.json" > "$E/F2-summary.txt" 2>&1 || true
cat "$E/F2-summary.txt" >> "$E/F2-run.txt"
node "$E/helpers/cause.mjs" "$E/F2-get-frozen.json" "$E/F2-get-frozen-2.json" > "$E/_cause-details-f2.txt" 2>&1
cat "$E/_cause-details-f2.txt"
cat "$E/F2-run.txt"
stop_host
echo "== F2 DONE =="
