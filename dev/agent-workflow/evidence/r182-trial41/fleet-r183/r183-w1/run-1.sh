#!/usr/bin/env bash
# r183-w1 run-1: A identity, B baseline, C/D/E not-found, L1 presets, L4 retry. One boot -> probe -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w1; PORT=13201
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E"
: > "$E/run-1.log"
log() { echo "$*" | tee -a "$E/run-1.log"; }

setsid bash "$BOOT" > "$E/host1-raw.log" 2>&1 &
PGID=$!
log "boot_pid=$PGID"
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host1-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.05
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -40 "$E/host1-raw.log" | tee -a "$E/run-1.log"; exit 1; fi
TOKEN="${URL#*token=}"; log "token_present=yes"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-1.log"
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
ok_of() { node -e 'const j=require(process.argv[1]); process.exit(j&&j.result&&j.result.ok===true?0:1)' "$1"; }
dump_durable() { # $1 out  $2 summary-out
  cp "$W/storages/team_domain.json" "$1"
  node -e '
const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const t=d.tables||{};
const parse=v=>{try{return JSON.parse(v)}catch{return v}};
const ops=Object.values(t.operations||{}).map(parse);
const ms=Object.values(t.member_instances||{}).map(parse);
const ss=Object.values(t.team_sessions||{}).map(parse);
const out={operationPhases:ops.map(o=>o.phase),prepared:ops.filter(o=>o.phase==="PREPARED").length,
 operationCount:ops.length, sessionKeys:Object.keys(t.team_sessions||{}),
 sessionRoots:ss.map(s=>s.rootSessionId||s.id||null),
 memberCount:ms.length,
 members:ms.map(m=>({templateId:m.templateId,rootSessionId:m.rootSessionId,state:m.lifecycle||m.state})),
 registryKeys:Object.keys(t.blueprint_registry||{})};
fs.writeFileSync(process.argv[2],JSON.stringify(out,null,2));' "$1" "$2"
}

# ---- A identity ----
VER=$(node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version")
P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
G1=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js")
G2=$(grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js")
G3=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js")
REAL=$(readlink -f "$W/profiles/web/node_modules/dsh-agent-team")
{
  echo "version=$VER"
  echo "grep_authority_SOURCE_INVALID=$G1"
  echo "grep_authority_NOT_FOUND=$G2"
  echo "grep_dispatch_SOURCE_INVALID=$G3"
  echo "plugin_realpath=$REAL"
  echo "tag_grep_install_log:"; grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -2
} > "$E/A-identity.txt"
log "A version=$VER greps=$G1/$G2/$G3"
AH=$(tm catalog.list '{}' 1 "$E/A-catalog-list.json"); log "A_catalog_list_http=$AH"

# ---- B baseline create ----
ROOT1=$(node -p 'require("node:crypto").randomUUID()')
ROOT2=$(node -p 'require("node:crypto").randomUUID()')
echo "$ROOT1" > "$E/root-deny-officer.txt"; echo "$ROOT2" > "$E/root-legacy-plain.txt"
PAYLOAD_DO="{\"rootSessionId\":\"$ROOT1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}"
PAYLOAD_LP="{\"rootSessionId\":\"$ROOT2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}"
BH1=$(tm team.create "$PAYLOAD_DO" 2 "$E/B-create-deny-officer.json"); log "B_create_deny_officer_http=$BH1 root=$ROOT1"
BH2=$(tm team.create "$PAYLOAD_LP" 2 "$E/B-create-legacy-plain.json"); log "B_create_legacy_plain_http=$BH2 root=$ROOT2"
PH1=$(tm team.getProjection "{\"teamSessionId\":\"$ROOT1\"}" 6 "$E/B-projection-deny-officer.json"); log "B_projection_deny_officer_http=$PH1"
PH2=$(tm team.getProjection "{\"teamSessionId\":\"$ROOT2\"}" 6 "$E/B-projection-legacy-plain.json"); log "B_projection_legacy_plain_http=$PH2"
LR3=$(tm team.listRoots '{}' 3 "$E/B-listRoots-v3.json"); log "B_listRoots_v3_http=$LR3"
if ok_of "$E/B-listRoots-v3.json"; then log "B_listRoots_worked_version=3"; else
  LR4=$(tm team.listRoots '{}' 4 "$E/B-listRoots-v4.json"); log "B_listRoots_v4_http=$LR4"
  ok_of "$E/B-listRoots-v4.json" && log "B_listRoots_worked_version=4"
fi
dump_durable "$E/B-durable-after.json" "$E/B-durable-summary.json"

# ---- C unknown id via team.create (twice, fresh roots) ----
ROOTC=$(node -p 'require("node:crypto").randomUUID()'); echo "$ROOTC" > "$E/root-C.txt"
CH=$(tm team.create "{\"rootSessionId\":\"$ROOTC\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing.json"); log "C_http=$CH root=$ROOTC"
ROOTC2=$(node -p 'require("node:crypto").randomUUID()'); echo "$ROOTC2" > "$E/root-C-rep.txt"
CH2=$(tm team.create "{\"rootSessionId\":\"$ROOTC2\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing-rep2.json"); log "C_rep2_http=$CH2 root=$ROOTC2"
tm catalog.list '{}' 1 "$E/C-list-after.json" > /dev/null
cp "$W/storages/team_domain.json" "$E/C-durable-after.json"

# ---- D unknown id via catalog.get (twice) ----
DH=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json"); log "D_get_http=$DH"
DH2=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing-rep2.json"); log "D_get_rep2_http=$DH2"
DLH=$(tm catalog.list '{}' 1 "$E/D-list.json"); log "D_list_http=$DLH"

# ---- E unknown revision vs unknown id (twice each) ----
EH1=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json"); log "E_get_rev99_http=$EH1"
EH1b=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99-rep2.json"); log "E_get_rev99_rep2_http=$EH1b"
ROOTE=$(node -p 'require("node:crypto").randomUUID()'); echo "$ROOTE" > "$E/root-E.txt"
EH2=$(tm team.create "{\"rootSessionId\":\"$ROOTE\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99.json"); log "E_create_rev99_http=$EH2"
ROOTE2=$(node -p 'require("node:crypto").randomUUID()'); echo "$ROOTE2" > "$E/root-E-rep.txt"
EH2b=$(tm team.create "{\"rootSessionId\":\"$ROOTE2\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99-rep2.json"); log "E_create_rev99_rep2_http=$EH2b"

# ---- L1 presets ----
api() { curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/api/$1" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}" \
    -o "$3" -w '%{http_code}'; }
PLH=$(api agentPresets/list '{}' "$E/L1-presets-list.json"); log "L1_presets_list_http=$PLH"
PSH=$(api agentPresets/read '{"agentPreset":"team-standard"}' "$E/L1-preset-team-standard.json"); log "L1_preset_standard_read_http=$PSH"
PCH=$(api agentPresets/read '{"agentPreset":"team-cordis"}' "$E/L1-preset-team-cordis.json"); log "L1_preset_cordis_read_http=$PCH"

# ---- L4 retry idempotence: exact same successful payload/root ----
RH=$(tm team.create "$PAYLOAD_DO" 2 "$E/L4-retry-deny-officer.json"); log "L4_retry_http=$RH root=$ROOT1"
dump_durable "$E/L4-durable-after-retry.json" "$E/L4-durable-after-retry-summary.json"

# ---- residue check for failed creates ----
node -e '
const fs=require("fs");
const dom=JSON.parse(fs.readFileSync(process.argv[1],"utf8")).tables||{};
const ws=JSON.parse(fs.readFileSync(process.argv[2],"utf8"));
const sessions=dom.team_sessions||{}; const ops=Object.values(dom.operations||{}).map(v=>{try{return JSON.parse(v)}catch{return v}});
const wsSessions=Object.values(ws.tables.workspaces||{}).flatMap(w=>w.sessionIds||[]);
const roots={}; for(const f of fs.readdirSync(process.argv[3]).filter(f=>f.startsWith("root-"))){roots[f]=fs.readFileSync(process.argv[3]+"/"+f,"utf8").trim()}
const out={sessionKeys:Object.keys(sessions), operationPhases:ops.map(o=>o.phase), prepared:ops.filter(o=>o.phase==="PREPARED").length, wsSessionIds:wsSessions, roots};
out.residue={}; for(const [f,r] of Object.entries(roots)) out.residue[f]={inTeamSessions:Object.keys(sessions).some(k=>k===r||JSON.stringify(sessions[k]).includes(r)), inWorkspace:wsSessions.includes(r)};
fs.writeFileSync(process.argv[4],JSON.stringify(out,null,2));' \
  "$W/storages/team_domain.json" "$W/storages/workspace.json" "$E" "$E/run1-residue-summary.json" 2>&1 | tee -a "$E/run-1.log"

cp "$W/storages/team_domain.json" "$E/run1-durable-final.json"

# ---- shutdown ----
kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-1.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host1-raw.log" > "$E/host1.log"
rm -f "$E/host1-raw.log" "$E/jar.txt"
grep -nE 'registered .* bundled team skill|remote mount:' "$E/host1.log" >> "$E/A-identity.txt" 2>/dev/null || true
grep -cE 'BOOT_FAILED|bootstrap FAILED' "$E/host1.log" > "$E/A-bootfail-count.txt" 2>/dev/null || echo 0 > "$E/A-bootfail-count.txt"
log "done"
