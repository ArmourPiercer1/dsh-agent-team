#!/usr/bin/env bash
# r183-w5 cycle 1: pre-boot port proof -> boot -> L3 boot-window rep1 -> A
# identity -> B baseline create ×2 -> L1 presets -> durable summary ->
# shutdown + port proof. One bash call = one full boot/probe/shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w5; PORT=13205
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
RAW="$E/host-raw-1.log"; : > "$RAW"; PID=""

tm() { # $1 method $2 params-json $3 contract version $4 outfile
  local code
  code=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}')
  printf '%s\n' "$code" > "$4.http"
  printf '%s %s http=%s\n' "$1" "$4" "$code" >> "$E/K-calls.log"
  printf '%s' "$code"
}

sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/token=<redacted>[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-1.log" 2>/dev/null || true
}
stop_host() {
  if [ -n "$PID" ]; then
    kill -TERM -"$PID" 2>/dev/null || kill -TERM "$PID" 2>/dev/null || true
    for _ in $(seq 1 60); do kill -0 "$PID" 2>/dev/null || break; sleep 0.5; done
    kill -KILL -"$PID" 2>/dev/null || true
    PID=""
  fi
  local code=000
  for _ in $(seq 1 60); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null ); code=${code:-000}
    [ "$code" = "000" ] && break
    sleep 0.5
  done
  { echo "PORT_${PORT}_AFTER=${code}"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } | tee "$E/port-after-1.txt"
}
cleanup() { stop_host; sanitize; rm -f "$RAW" "$E/jar.txt"; }
trap cleanup EXIT

cd "$WT" || exit 1
: > "$E/K-calls.log"
PRE=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null ); PRE=${PRE:-000}
echo "pre_boot_http=$PRE"
ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'
if [ "$PRE" != "000" ]; then echo "ABORT: port still held"; exit 1; fi

echo "== BOOT 1 =="
( cd "$WT/tests/deepseek-harness-next" && setsid bash "$BOOT" ) > "$RAW" 2>&1 &
PID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:${PORT}/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "BOOT_DIED"; break; }
  sleep 0.02
done
URL_NS=$(date +%s%N)
echo "URL_DETECTED_AT=${URL_NS}"
if [ -z "$URL" ]; then echo "FATAL no URL"; tail -60 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'; exit 1; fi
TOKEN="${URL#*token=}"

# ---- L3 rep1: boot-window create, immediately, before readiness ----
ROOT_BW1=$(node -p 'require("node:crypto").randomUUID()')
printf 'L3-1 %s\n' "$ROOT_BW1" >> "$E/roots.txt"
START_NS="$URL_NS" ORIGIN="$BASE" TOKEN="$TOKEN" ROOT="$ROOT_BW1" \
  BLUEPRINT=r169-deny-officer WORKSPACE="$W/trial-workspace" \
  node "$E/boot-window.mjs" > "$E/L3-rep1.json" 2>"$E/L3-rep1.stderr.txt" || true
jq -c '{http,attempts,total_ms,first:{url_to_post_ms:.first_attempt.url_to_post_ms,http:.first_attempt.http,curl_error:.first_attempt.curl_error},success:{url_to_post_ms:.success_attempt.url_to_post_ms,wall_ms:.success_attempt.wall_ms,ok:.success_attempt.body.result.ok,code:.success_attempt.body.result.error.code}}' "$E/L3-rep1.json" 2>/dev/null || head -c 2000 "$E/L3-rep1.json"

# ---- login + ready ----
curl -s -c "$E/jar.txt" -o /dev/null -w 'login_http=%{http_code}\n' "$BASE/?token=$TOKEN"
READY=000
for _ in $(seq 1 600); do
  READY=$(curl -s -b "$E/jar.txt" -o "$E/ready.json" -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$READY" = "200" ] && break
  sleep 0.25
done
echo "READY_HTTP=$READY"

# ---- A identity ----
P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
{
  echo '== version =='; node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version" 2>&1
  echo '== install.log ref =='; grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -2
  echo '== grep -c SOURCE_INVALID blueprint-authority =='; grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js"
  echo '== grep -c NOT_FOUND blueprint-authority =='; grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js"
  echo '== grep -c SOURCE_INVALID dispatch =='; grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js"
  echo '== boot identity lines =='; grep -nE 'registered .* bundled team skill|remote mount:' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'
  echo '== installed root (readlink -f) =='; readlink -f "$W/profiles/web/node_modules/dsh-agent-team"
  echo '== skill path (readlink -f) =='; readlink -f "$W/profiles/web/node_modules/dsh-agent-team/.agents/skills"
  echo '== boot failure greps (expect none) =='; grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW" || echo 'none'
} > "$E/A-identity.txt" 2>&1
cat "$E/A-identity.txt"

# ---- catalog.list v1 (A readiness + B identity baseline) ----
HTTP_LIST=$(tm catalog.list '{}' 1 "$E/B-list-initial.json")
echo "catalog.list http=$HTTP_LIST"
jq -c '{ok:.result.ok, blueprints:(.result.value.data.blueprints // [] | map({id:.blueprintId, states:.revisionStates}))}' "$E/B-list-initial.json" | tee "$E/B-list-initial-summary.txt"

# ---- L1 presets ----
curl -s -b "$E/jar.txt" -o "$E/presets-list.json" -w 'presets_list_http=%{http_code}\n' -X POST "$BASE/api/agentPresets/list" \
  -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"pl","method":"agentPresets/list","payload":{"args":{}}}'
for id in team-standard team-cordis; do
  curl -s -b "$E/jar.txt" -o "$E/presets-read-$id.json" -w "presets_read_${id}_http=%{http_code}\n" -X POST "$BASE/api/agentPresets/read" \
    -H 'content-type: application/json' \
    -d "{\"type\":\"client-request\",\"rpcId\":\"pr\",\"method\":\"agentPresets/read\",\"payload\":{\"args\":{\"agentPreset\":\"$id\"}}}"
done
node -e '
const fs=require("fs");
const rd=p=>{try{return JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){return {parseError:String(e)}}};
const list=rd(process.argv[1]);
const out=[];
const presets=list?.result?.value?.presets ?? [];
out.push("list_ok="+list?.result?.ok+" presets="+JSON.stringify(presets));
for(const id of ["team-standard","team-cordis"]){
  const r=rd(process.argv[2].replace("team-standard",id));
  const d=r?.result?.value ?? null;
  const content=String(d?.content ?? "");
  const lines=content.split("\n");
  const sched=lines.map((l,i)=>[i+1,l]).filter(([,l])=>/tool-schedule/.test(l));
  const office=lines.map((l,i)=>[i+1,l]).filter(([,l])=>/tool-office/.test(l));
  const entry=presets.find(p=>p.id===id);
  out.push(`--- ${id} read_ok=`+r?.result?.ok+" lines="+lines.length);
  out.push(`${id} list_entry=`+JSON.stringify(entry)+" broken_field_present="+(entry?Object.prototype.hasOwnProperty.call(entry,"broken"):"no-entry"));
  out.push(`${id} tool-schedule=`+JSON.stringify(sched)+" tool-office="+JSON.stringify(office));
}
fs.writeFileSync(process.argv[3],out.join("\n")+"\n");
' "$E/presets-list.json" "$E/presets-read-team-standard.json" "$E/L1-presets-summary.txt" 2>&1 | tee -a "$E/L1-presets-summary.txt"
cat "$E/L1-presets-summary.txt"

# ---- B baseline create ----
ROOT_B1=$(node -p 'require("node:crypto").randomUUID()')
ROOT_B2=$(node -p 'require("node:crypto").randomUUID()')
printf 'B1 r169-deny-officer %s\nB2 r169-legacy-plain %s\n' "$ROOT_B1" "$ROOT_B2" >> "$E/roots.txt"
echo "== B create deny-officer root=$ROOT_B1 =="
tm team.create "{\"rootSessionId\":\"$ROOT_B1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-deny-officer.json"
echo "== B create legacy-plain root=$ROOT_B2 =="
tm team.create "{\"rootSessionId\":\"$ROOT_B2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-legacy-plain.json"

tm team.getProjection "{\"teamSessionId\":\"$ROOT_B1\"}" 6 "$E/B-projection-deny-officer.json"
tm team.getProjection "{\"teamSessionId\":\"$ROOT_B2\"}" 6 "$E/B-projection-legacy-plain.json"
tm team.listRoots '{}' 3 "$E/B-listRoots.json"

cp "$W/storages/team_domain.json" "$E/B-domain.json"
{
  for f in B-create-deny-officer B-create-legacy-plain; do
    echo "== $f http=$(cat "$E/$f.json.http")"
    jq -c '{ok:.result.ok, code:.result.error.code, msg:.result.error.message, value:.result.value}' "$E/$f.json" | head -c 3000; echo
  done
  for f in B-projection-deny-officer B-projection-legacy-plain; do
    echo "== $f http=$(cat "$E/$f.json.http")"
    jq -c '{ok:.result.ok, members:(.result.value.data.members // [] | map({templateId,role,state})), error:.result.error.code}' "$E/$f.json" | head -c 3000; echo
  done
  echo "== B-listRoots http=$(cat "$E/B-listRoots.json.http")"
  jq -c '{ok:.result.ok, roots:(.result.value.data.roots // [] | map({rootSessionId,blueprintId,live,memberCount}))}' "$E/B-listRoots.json" | head -c 4000; echo
} > "$E/B-summary.txt" 2>&1
cat "$E/B-summary.txt"

node "$E/domain-report.mjs" "$E/B-domain.json" "$ROOT_B1" "$ROOT_B2" | tee "$E/B-domain-summary.txt"

echo "== CYCLE 1 DONE =="
