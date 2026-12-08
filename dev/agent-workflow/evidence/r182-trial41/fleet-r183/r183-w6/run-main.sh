#!/usr/bin/env bash
# r183-w6 main pass: one bash call = boot -> probes A..L -> restart -> L2/L4/L5 -> shutdown.
set -uo pipefail
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w6; PORT=3255
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
RAW1="$E/host1-raw.log"; RAW2="$E/host2-raw.log"
PGID=""
mkdir -p "$E"
cd "$WT" || exit 1
date -Is > "$E/startedAt.txt"

sanitize() { sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$1" > "$2" 2>/dev/null || true; }
stop_host() {
  local tag=$1
  if [ -n "$PGID" ]; then
    kill -TERM -"$PGID" 2>/dev/null || kill -TERM "$PGID" 2>/dev/null || true
    for _ in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -"$PGID" 2>/dev/null || true
    PGID=""
  fi
  local c=000
  for _ in $(seq 1 60); do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || echo 000)
    [ "$c" = "000" ] && break
    sleep 0.5
  done
  echo "port_after=$c" > "$E/port-after-$tag.txt"
  ss -ltnp 2>/dev/null | grep ":$PORT " >> "$E/port-after-$tag.txt" || echo 'ss clean' >> "$E/port-after-$tag.txt"
}
cleanup() { stop_host trap; sanitize "$RAW1" "$E/host.log"; sanitize "$RAW2" "$E/host-restart.log"; rm -f "$RAW1" "$RAW2" "$E/jar.txt"; }
trap cleanup EXIT

boot_host() { # $1 raw $2 tag
  : > "$1"
  setsid bash "$BOOT" > "$1" 2>&1 &
  PGID=$!
  URL=""
  for _ in $(seq 1 3000); do
    URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$1" 2>/dev/null | head -1)
    [ -n "$URL" ] && break
    kill -0 "$PGID" 2>/dev/null || { echo "BOOT_DIED"; break; }
    sleep 0.02
  done
  if [ -z "$URL" ]; then echo "BOOT_NO_URL tag=$2" | tee -a "$E/boot-status.txt"; tail -60 "$1" | sed -E 's/token=[^ ]*/token=<redacted>/g' > "$E/boot-tail-$2.txt"; return 1; fi
  TOKEN="${URL#*token=}"; export TOKEN
  echo "URL_DETECTED tag=$2 ${URL%%\?*}" >> "$E/boot-status.txt"
  curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" >> "$E/boot-status.txt"
  return 0
}

wait_ready() { # $1 tag
  local c=000 tries=0
  for _ in $(seq 1 240); do
    tries=$((tries+1))
    c=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -m 5 -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
    [ "$c" = "200" ] && break
    sleep 0.25
  done
  echo "ready tag=$1 http=$c tries=$tries" >> "$E/boot-status.txt"
  [ "$c" = "200" ]
}

tm() { # $1 method $2 params $3 version $4 outfile $5 timeout
  curl -s -m "${5:-120}" -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}'
}
rec() { echo "$1=$2" | tee -a "$E/http-codes.txt"; }
uuid() { node -p 'require("node:crypto").randomUUID()'; }

echo "== BOOT 1 =="
boot_host "$RAW1" boot1 || { stop_host boot1; exit 42; }

# ---- L3 boot-window creates, immediately after token, before ready ----
l3_window() { # $1 index $2 blueprint
  local i=$1 bp=$2 root start now code attempts=0
  root=$(uuid); echo "$root" >> "$E/L3-roots.txt"
  start=$(date +%s%3N)
  while :; do
    attempts=$((attempts+1))
    code=$(tm team.create "{\"rootSessionId\":\"$root\",\"blueprintId\":\"$bp\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L3-window-$i-attempt$attempts.json" 20)
    now=$(date +%s%3N)
    echo "attempt=$attempts http=$code elapsed_ms=$((now-start)) reason=$(node -e 'try{const j=require(process.argv[1]);console.log(j.result?.error?.details?.reason??"-")}catch{console.log("?")}' "$E/L3-window-$i-attempt$attempts.json" 2>/dev/null)" >> "$E/L3-window-$i.txt"
    [ "$code" = "200" ] && break
    [ $((now-start)) -ge 10000 ] && break
    sleep 0.25
  done
  echo "root=$root blueprint=$bp final_http=$code elapsed_ms=$((now-start)) attempts=$attempts" >> "$E/L3-window-$i.txt"
  cp "$E/L3-window-$i-attempt$attempts.json" "$E/L3-window-$i.json"
}
l3_window 1 r169-legacy-plain
l3_window 2 r169-deny-officer

wait_ready boot1 || true

# ---- A identity ----
{
  echo "== version =="; node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version" 2>&1
  echo "== install.log tag lines =="; grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -3
  P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
  echo "== grep counts (.42 markers) =="
  echo -n 'runtime/blueprint-authority TEAM_BLUEPRINT_SOURCE_INVALID='; grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js"
  echo -n 'runtime/blueprint-authority TEAM_BLUEPRINT_NOT_FOUND='; grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js"
  echo -n 'remote/dispatch TEAM_BLUEPRINT_SOURCE_INVALID='; grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js"
  echo "== boot log mount/skill lines =="; grep -nE 'registered .* bundled team skill|remote mount:' "$RAW1" 2>/dev/null
  echo "== BOOT_FAILED/bootstrap FAILED scan =="; grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW1" 2>/dev/null || echo 'none'
  echo "== installed root (readlink -f) =="; readlink -f "$W/profiles/web/node_modules/dsh-agent-team"
} > "$E/A-identity.txt" 2>&1
cat "$E/A-identity.txt"

rec A-catalog-list "$(tm catalog.list '{}' 1 "$E/A-catalog-list.json")"
node "$E/helpers/catalog-summary.mjs" "$E/A-catalog-list.json" > "$E/A-catalog-summary.txt" 2>&1 || true
cat "$E/A-catalog-summary.txt"

# ---- B baseline create ----
echo "== B =="
if [ -f "$W/storages/team_domain.json" ]; then
  cp "$W/storages/team_domain.json" "$E/B-domain-before.json"
  node "$E/helpers/domain-summary.mjs" "$E/B-domain-before.json" > "$E/B-domain-before.txt"
else
  echo '{"tables":{}}' > "$E/B-domain-before.json"
  echo 'team_domain.json ABSENT before first create' > "$E/B-domain-before.txt"
fi
B1=$(uuid); B2=$(uuid); echo "$B1" > "$E/B-root-deny-officer.txt"; echo "$B2" > "$E/B-root-legacy-plain.txt"
rec B-create-deny-officer "$(tm team.create "{\"rootSessionId\":\"$B1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-deny-officer.json")"
rec B-create-legacy-plain "$(tm team.create "{\"rootSessionId\":\"$B2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-legacy-plain.json")"
rec B-projection-deny-officer "$(tm team.getProjection "{\"teamSessionId\":\"$B1\"}" 6 "$E/B-projection-deny-officer.json")"
rec B-projection-legacy-plain "$(tm team.getProjection "{\"teamSessionId\":\"$B2\"}" 6 "$E/B-projection-legacy-plain.json")"
rec B-listRoots "$(tm team.listRoots '{}' 4 "$E/B-listRoots.json")"
cp "$W/storages/team_domain.json" "$E/B-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/B-domain-after.json" > "$E/B-domain-after.txt"
node -e '
const fs=require("fs");
const one=(f)=>{const j=JSON.parse(fs.readFileSync(f,"utf8"));const r=j.result;return {ok:r?.ok,code:r?.error?.code,members:(r?.value?.data?.members??[]).map(m=>({templateId:m.templateId,role:m.role,state:m.state}))}};
console.log("deny-officer",JSON.stringify(one(process.argv[1])));
console.log("legacy-plain",JSON.stringify(one(process.argv[2])));
' "$E/B-projection-deny-officer.json" "$E/B-projection-legacy-plain.json" > "$E/B-projection-summary.txt" 2>&1 || true
cat "$E/B-projection-summary.txt"

# ---- C unknown id via team.create ----
echo "== C =="
: > "$E/failed-roots.txt"
C1=$(uuid); echo "$C1" >> "$E/failed-roots.txt"
rec C-create-missing "$(tm team.create "{\"rootSessionId\":\"$C1\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing.json")"
C1b=$(uuid); echo "$C1b" >> "$E/failed-roots.txt"
rec C-create-missing-2 "$(tm team.create "{\"rootSessionId\":\"$C1b\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing-2.json")"
cp "$W/storages/team_domain.json" "$E/C-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/C-domain-after.json" "$E/failed-roots.txt" > "$E/C-residue.txt"

# ---- D unknown id via catalog.get ----
echo "== D =="
rec D-get-missing "$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json")"
rec D-get-missing-2 "$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing-2.json")"
rec D-list "$(tm catalog.list '{}' 1 "$E/D-list.json")"
node "$E/helpers/catalog-summary.mjs" "$E/D-list.json" > "$E/D-list-summary.txt" 2>&1 || true

# ---- E unknown revision ----
echo "== E =="
rec E-get-rev99 "$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json")"
rec E-get-rev99-2 "$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99-2.json")"
E1=$(uuid); echo "$E1" >> "$E/failed-roots.txt"
rec E-create-rev99 "$(tm team.create "{\"rootSessionId\":\"$E1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99.json")"
E1b=$(uuid); echo "$E1b" >> "$E/failed-roots.txt"
rec E-create-rev99-2 "$(tm team.create "{\"rootSessionId\":\"$E1b\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99-2.json")"
cp "$W/storages/team_domain.json" "$E/E-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/E-domain-after.json" "$E/failed-roots.txt" > "$E/E-residue.txt"

# ---- F broken saved source ----
echo "== F =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
sed -i 's/kind: subtree, path: /kind: value, path: /; s/{kind: subtree/{kind: value/' "$W/blueprints/r182-broken.yaml"
{
  echo '== header after copy+sed =='; grep -n 'schemaVersion:\|^blueprintId:\|^revision:\|kind: subtree\|kind: value' "$W/blueprints/r182-broken.yaml" | head -8
  echo '== hand edit: break worker permissions.allow[0] (sed above matched nothing: deny-officer has no "kind: subtree") =='
  node -e '
const fs=require("fs");const p=process.argv[1];let s=fs.readFileSync(p,"utf8");
const before="      permissions:\n        default: ask\n        allow: []";
if(!s.includes(before)){console.error("NO_MATCH");process.exit(3)}
s=s.replace(before,"      permissions:\n        default: ask\n        allow:\n          - {}");
fs.writeFileSync(p,s);console.log("EDIT_APPLIED permissions.allow: [] -> [{}] (first occurrence = worker)");
' "$W/blueprints/r182-broken.yaml"
  echo '== header+edit after =='; grep -n 'schemaVersion:\|^blueprintId:\|^revision:\|allow:' "$W/blueprints/r182-broken.yaml" | head -10
} > "$E/F-setup.txt" 2>&1
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" > "$E/F-validator.txt" 2>&1
rec F-get-broken "$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json")"
rec F-get-broken-2 "$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken-2.json")"
F1=$(uuid); echo "$F1" >> "$E/failed-roots.txt"
rec F-create-broken "$(tm team.create "{\"rootSessionId\":\"$F1\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken.json")"
F1b=$(uuid); echo "$F1b" >> "$E/failed-roots.txt"
rec F-create-broken-2 "$(tm team.create "{\"rootSessionId\":\"$F1b\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken-2.json")"
cp "$W/storages/team_domain.json" "$E/F-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/F-domain-after.json" "$E/failed-roots.txt" > "$E/F-residue.txt"

# ---- G listing survives ----
echo "== G =="
rec G-list "$(tm catalog.list '{}' 1 "$E/G-list.json")"
node "$E/helpers/catalog-summary.mjs" "$E/G-list.json" > "$E/G-summary.txt" 2>&1 || true

# ---- H I/O bright line ----
echo "== H =="
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
rec H0-get-ok "$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json")"
chmod 000 "$W/blueprints/r182-io.yaml"
rec H1-get-eacces "$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json")"
rec H1-get-eacces-2 "$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-2.json")"
rec H1-list-eacces "$(tm catalog.list '{}' 1 "$E/H1-list-eacces.json")"
chmod 644 "$W/blueprints/r182-io.yaml"
rec H1-get-restored "$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json")"
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
rec H2-get-dirname "$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json")"
rec H2-list "$(tm catalog.list '{}' 1 "$E/H2-list.json")"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
chmod 000 "$W/blueprints"
rec H3-list-dir "$(tm catalog.list '{}' 1 "$E/H3-list-dir.json")"
rec H3-list-dir-2 "$(tm catalog.list '{}' 1 "$E/H3-list-dir-2.json")"
chmod 755 "$W/blueprints"
rec H3-list-restored "$(tm catalog.list '{}' 1 "$E/H3-list-restored.json")"
ls -la "$W/blueprints" > "$E/H-dir-perms-after.txt"

# ---- I version gate ordering (I-a v99; v2 saved file per main brief) ----
echo "== I =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
grep -n 'schemaVersion:\|^blueprintId:' "$W/blueprints/r182-v99.yaml" "$W/blueprints/r182-v2.yaml" > "$E/I-setup.txt"
rec I-get-v99 "$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json")"
rec I-get-v99-2 "$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-2.json")"
rec I-get-v2 "$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json")"
rec I-get-v2-2 "$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-2.json")"
rec I-list "$(tm catalog.list '{}' 1 "$E/I-list.json")"
node "$E/helpers/catalog-summary.mjs" "$E/I-list.json" > "$E/I-summary.txt" 2>&1 || true

# ---- J grammar ----
echo "== J =="
rec J-get-space "$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space.json")"
rec J-get-space-2 "$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space-2.json")"
rec J-get-empty "$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty.json")"
rec J-get-empty-2 "$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty-2.json")"
rec J-get-at "$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at.json")"
rec J-get-at-2 "$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at-2.json")"
J1=$(uuid); echo "$J1" >> "$E/failed-roots.txt"
rec J-create-at "$(tm team.create "{\"rootSessionId\":\"$J1\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at.json")"
J1b=$(uuid); echo "$J1b" >> "$E/failed-roots.txt"
rec J-create-at-2 "$(tm team.create "{\"rootSessionId\":\"$J1b\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at-2.json")"
cp "$W/storages/team_domain.json" "$E/J-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/J-domain-after.json" "$E/failed-roots.txt" > "$E/J-residue.txt"

# ---- cause.details dump for every failing call (round-183 verdict) ----
node "$E/helpers/cause.mjs" \
  "$E/C-create-missing.json" "$E/C-create-missing-2.json" \
  "$E/D-get-missing.json" "$E/D-get-missing-2.json" \
  "$E/E-get-rev99.json" "$E/E-get-rev99-2.json" "$E/E-create-rev99.json" "$E/E-create-rev99-2.json" \
  "$E/F-get-broken.json" "$E/F-get-broken-2.json" "$E/F-create-broken.json" "$E/F-create-broken-2.json" \
  "$E/H1-get-eacces.json" "$E/H1-get-eacces-2.json" "$E/H1-list-eacces.json" \
  "$E/H2-get-dirname.json" \
  "$E/H3-list-dir.json" "$E/H3-list-dir-2.json" \
  "$E/I-get-v99.json" "$E/I-get-v99-2.json" "$E/I-get-v2.json" "$E/I-get-v2-2.json" \
  "$E/J-get-space.json" "$E/J-get-empty.json" "$E/J-get-at.json" "$E/J-create-at.json" \
  > "$E/_cause-details-main.txt" 2>&1
cat "$E/_cause-details-main.txt"

# ---- L1 presets ----
echo "== L1 =="
curl -s -b "$E/jar.txt" -X POST "$BASE/api/agentPresets/list" -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"l1-list","method":"agentPresets/list","payload":{"args":{}}}' -o "$E/L1-presets-list.json" -w 'list_http=%{http_code}\n' >> "$E/L1-http.txt"
for id in team-standard team-cordis; do
  curl -s -b "$E/jar.txt" -X POST "$BASE/api/agentPresets/read" -H 'content-type: application/json' \
    -d "{\"type\":\"client-request\",\"rpcId\":\"l1-read-$id\",\"method\":\"agentPresets/read\",\"payload\":{\"args\":{\"agentPreset\":\"$id\"}}}" -o "$E/L1-presets-read-$id.json" -w "$id read_http=%{http_code}\n" >> "$E/L1-http.txt"
done
node -e '
const fs=require("fs");const E=process.argv[1];
const out=[];
const list=JSON.parse(fs.readFileSync(E+"/L1-presets-list.json","utf8"));
out.push("list_body="+JSON.stringify(list.result?.value).slice(0,3000));
for(const id of ["team-standard","team-cordis"]){
  const r=JSON.parse(fs.readFileSync(E+"/L1-presets-read-"+id+".json","utf8"));
  const content=r?.result?.value?.data?.content ?? "";
  const lines=content.split("\n");
  const i=lines.findIndex(l=>l.includes("tool-schedule"));
  out.push(id+" read_ok="+(r?.result?.ok)+" rows="+lines.length+" tool-schedule@line="+(i<0?"ABSENT":i+1)+" next="+JSON.stringify(lines.slice(i+1,i+3)));
}
fs.writeFileSync(E+"/L1-summary.txt",out.join("\n")+"\n");
' "$E"
cat "$E/L1-summary.txt"

# ---- restart -> L2 revive ; L4 retry idempotence ; L5 projection ----
echo "== restart =="
stop_host 1
echo "== BOOT 2 =="
boot_host "$RAW2" boot2 || { stop_host boot2; exit 43; }
wait_ready boot2 || true
{
  echo '== ISSUE #826 revived durable Team root lines =='
  grep -n 'ISSUE #826: revived durable Team root' "$RAW2" 2>/dev/null || echo 'none'
  echo '== revived roots that we created (window + B) =='
  for f in "$E/L3-roots.txt" "$E/B-root-deny-officer.txt" "$E/B-root-legacy-plain.txt"; do
    [ -f "$f" ] || continue
    while read -r r; do [ -n "$r" ] && echo "$r $(grep -c "$r" "$RAW2" 2>/dev/null)"; done < "$f"
  done
} > "$E/L2-revive.txt" 2>&1
rec L2-listRoots "$(tm team.listRoots '{}' 4 "$E/L2-listRoots.json")"
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const r=j.result;
if(r?.ok!==true){console.log("NOT_OK",JSON.stringify(r?.error));process.exit(0)}
for(const x of r.value.data.roots??[]) console.log(x.rootSessionId, x.blueprintId, "live="+x.live, "members="+x.memberCount, "gen="+x.generation);
' "$E/L2-listRoots.json" > "$E/L2-roots.txt" 2>&1 || true
cat "$E/L2-roots.txt"

echo "== L4 retry idempotence =="
cp "$W/storages/team_domain.json" "$E/L4-domain-before.json"
node "$E/helpers/domain-summary.mjs" "$E/L4-domain-before.json" > "$E/L4-domain-before.txt"
rec L4-retry-create "$(tm team.create "{\"rootSessionId\":\"$B1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L4-retry-create.json")"
cp "$W/storages/team_domain.json" "$E/L4-domain-after.json"
node "$E/helpers/domain-summary.mjs" "$E/L4-domain-after.json" > "$E/L4-domain-after.txt"
node -e '
const fs=require("fs"),E=process.argv[1];
const rd=f=>{const d=JSON.parse(fs.readFileSync(f,"utf8"));return d.tables??{}};
const a=rd(E+"/L4-domain-before.json"),b=rd(E+"/L4-domain-after.json");
const keys=o=>Object.keys(o??{}).sort();
console.log("team_sessions before="+keys(a.team_sessions).length+" after="+keys(b.team_sessions).length+" delta="+(keys(b.team_sessions).length-keys(a.team_sessions).length));
console.log("member_instances before="+keys(a.member_instances).length+" after="+keys(b.member_instances).length+" delta="+(keys(b.member_instances).length-keys(a.member_instances).length));
console.log("operations before="+keys(a.operations).length+" after="+keys(b.operations).length+" delta="+(keys(b.operations).length-keys(a.operations).length));
const prepared=Object.values(b.operations??{}).filter(v=>{try{return JSON.parse(v).phase==="PREPARED"}catch{return false}});
console.log("PREPARED after="+prepared.length);
' "$E" > "$E/L4-summary.txt" 2>&1 || true
cat "$E/L4-summary.txt"
echo "== L5 projection =="
rec L5-projection "$(tm team.getProjection "{\"teamSessionId\":\"$B1\"}" 6 "$E/L5-projection.json")"
node -e '
const fs=require("fs");const j=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const r=j.result;
if(r?.ok!==true){console.log("NOT_OK",JSON.stringify(r?.error));process.exit(0)}
console.log("members="+JSON.stringify((r.value.data.members??[]).map(m=>({instanceId:m.instanceId,templateId:m.templateId,role:m.role,state:m.state}))));
' "$E/L5-projection.json" > "$E/L5-summary.txt" 2>&1 || true
cat "$E/L5-summary.txt"

echo "== STOP 2 =="
stop_host 2
date -Is > "$E/finishedAt-main.txt"
echo "== MAIN DONE =="
