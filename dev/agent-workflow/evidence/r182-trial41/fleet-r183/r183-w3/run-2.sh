#!/usr/bin/env bash
# r183-w3 run-2: F, G, H, I(a), J, K repeats. One boot -> probe -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w3; PORT=13203
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$E" || exit 1
: > "$E/run-2.log"
log() { echo "$*" | tee -a "$E/run-2.log"; }

setsid bash "$BOOT" > "$E/host2-raw.log" 2>&1 & PGID=$!
log "boot_pid=$PGID"
URL=""
for i in $(seq 1 6000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host2-raw.log" | head -1)
  [ -n "$URL" ] && break; sleep 0.05
done
if [ -z "$URL" ]; then log "BOOT_NO_TOKEN"; tail -40 "$E/host2-raw.log" | tee -a "$E/run-2.log"; exit 1; fi
TOKEN="${URL#*token=}"; log "token_present=yes"
curl -s -c "$E/jar.txt" -o /dev/null -w 'login=%{http_code}\n' "$BASE/?token=$TOKEN" | tee -a "$E/run-2.log"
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
dump_durable() { cp "$W/storages/team_domain.json" "$1" 2>/dev/null
  node -e '
const fs=require("fs");const d=JSON.parse(fs.readFileSync(process.argv[1],"utf8"));const t=d.tables||{};
const parse=v=>{try{return JSON.parse(v)}catch{return v}};
const ops=Object.values(t.operations||{}).map(parse);
const ms=Object.values(t.member_instances||{}).map(parse);
fs.writeFileSync(process.argv[2],JSON.stringify({operationPhases:ops.map(o=>o.phase),prepared:ops.filter(o=>o.phase==="PREPARED").length,
 sessionCount:Object.keys(t.team_sessions||{}).length,sessionKeys:Object.keys(t.team_sessions||{}),memberCount:ms.length,
 members:ms.map(m=>({templateId:m.templateId,rootSessionId:m.rootSessionId,state:m.lifecycle||m.state})),
 registryKeys:Object.keys(t.blueprint_registry||{})},null,2));' "$1" "${2:-${1%.json}-summary.json}"; }

# gate
tm catalog.list '{}' 1 "$E/run2-gate-list.json" > /dev/null

# ---------- setup files ----------
cd "$W/blueprints"
cp r169-deny-officer.yaml r182-broken.yaml
node -e '
const fs=require("fs");let s=fs.readFileSync("r182-broken.yaml","utf8");
s=s.replace(/^blueprintId: r169-deny-officer$/m,"blueprintId: r182-broken");
const before=s;
s=s.replace(/(\n      permissions:\n        default: ask\n        allow: )\[\]/,"$1\n        - { tool: read, resource: { kind: value, path: \"/tmp/r183\" } }");
if(s===before){console.error("F_SETUP_EDIT_MISSED");process.exit(3)}
fs.writeFileSync("r182-broken.yaml",s);console.log("F_SETUP_EDITED");'
cp r169-legacy-plain.yaml r182-io.yaml
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' r182-io.yaml
cp r169-deny-officer.yaml r182-v99.yaml
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' r182-v99.yaml
cp r169-deny-officer.yaml r182-v2.yaml
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' r182-v2.yaml
cd "$E"
{ echo "== r182-broken.yaml id/permissions =="; grep -n 'blueprintId:\|kind: value' "$W/blueprints/r182-broken.yaml" | head -8
  echo "== validator =="; node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" 2>&1 | tail -2
  echo "== headers of v99/v2/io =="; grep -n 'schemaVersion:\|blueprintId:' "$W/blueprints/r182-v99.yaml" "$W/blueprints/r182-v2.yaml" "$W/blueprints/r182-io.yaml"; } > "$E/F-setup.txt" 2>&1
log "F_setup_done"; tail -6 "$E/F-setup.txt" | tee -a "$E/run-2.log"

# ---------- F broken saved source ----------
FH1=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json"); log "F_get_http=$FH1"
RF1=$(node -p 'require("node:crypto").randomUUID()'); echo "$RF1" > "$E/root-F1.txt"
FH2=$(tm team.create "{\"rootSessionId\":\"$RF1\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken.json"); log "F_create_http=$FH2 root=$RF1"
FH1b=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken-rep2.json")
RF2=$(node -p 'require("node:crypto").randomUUID()'); echo "$RF2" > "$E/root-F2create.txt"
FH2b=$(tm team.create "{\"rootSessionId\":\"$RF2\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken-rep2.json")
log "F_rep2 get=$FH1b create=$FH2b"
dump_durable "$E/F-durable-after.json"

# ---------- G listing ----------
GH=$(tm catalog.list '{}' 1 "$E/G-list.json"); log "G_list_http=$GH"

# ---------- H I/O bright line ----------
H0=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json"); log "H0_get_http=$H0"
chmod 000 "$W/blueprints/r182-io.yaml"
H1G=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json"); log "H1_get_http=$H1G"
H1L=$(tm catalog.list '{}' 1 "$E/H1-list-eacces.json"); log "H1_list_http=$H1L"
H1G2=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-rep2.json"); log "H1_get_rep2_http=$H1G2"
H1L2=$(tm catalog.list '{}' 1 "$E/H1-list-eacces-rep2.json"); log "H1_list_rep2_http=$H1L2"
chmod 644 "$W/blueprints/r182-io.yaml"
H1R=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json"); log "H1_restored_http=$H1R"
H1R2=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored-rep2.json")
# H2 directory bearing the .yaml name
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
H2G=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json"); log "H2_get_http=$H2G"
H2L=$(tm catalog.list '{}' 1 "$E/H2-list.json"); log "H2_list_http=$H2L"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
# H3 unreadable directory
chmod 000 "$W/blueprints"
H3L=$(tm catalog.list '{}' 1 "$E/H3-list-dir.json"); log "H3_list_http=$H3L"
H3L2=$(tm catalog.list '{}' 1 "$E/H3-list-dir-rep2.json"); log "H3_list_rep2_http=$H3L2"
chmod 755 "$W/blueprints"
H3R=$(tm catalog.list '{}' 1 "$E/H3-list-restored.json"); log "H3_restored_http=$H3R"
H3R2=$(tm catalog.list '{}' 1 "$E/H3-list-restored-rep2.json")

# ---------- I version gate: saved files ----------
I99=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json"); log "I_v99_get_http=$I99"
I99b=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-rep2.json")
I2F=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json"); log "I_v2_get_http=$I2F"
I2Fb=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-rep2.json")
IL=$(tm catalog.list '{}' 1 "$E/I-list.json"); log "I_list_http=$IL"

# ---------- J grammar ----------
J1=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space.json"); log "J_space_http=$J1"
J1b=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space-rep2.json")
J2=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty.json"); log "J_empty_http=$J2"
J2b=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty-rep2.json")
J3=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at.json"); log "J_at_http=$J3"
J3b=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at-rep2.json")
RJ=$(node -p 'require("node:crypto").randomUUID()'); echo "$RJ" > "$E/root-J.txt"
J5=$(tm team.create "{\"rootSessionId\":\"$RJ\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at.json"); log "J_create_at_http=$J5"
RJ2=$(node -p 'require("node:crypto").randomUUID()')
J5b=$(tm team.create "{\"rootSessionId\":\"$RJ2\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at-rep2.json")

# ---------- K repeats of C/D/E ----------
CCC=$(tm team.create "{\"rootSessionId\":\"$(node -p 'require("node:crypto").randomUUID()')\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/K-C-create-rep.json"); log "K_C_rep_http=$CCC"
KDD=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/K-D-get-rep.json"); log "K_D_rep_http=$KDD"
KEE=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/K-E-get-rep.json"); log "K_E_rep_http=$KEE"
KEE2=$(tm team.create "{\"rootSessionId\":\"$(node -p 'require("node:crypto").randomUUID()')\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/K-E-create-rep.json"); log "K_E_create_rep_http=$KEE2"

dump_durable "$E/run2-durable-final.json"

# ---------- error summary incl cause.details ----------
node -e '
const fs=require("fs"),path=require("path");const dir=process.argv[1];const rows=[];
for(const f of fs.readdirSync(dir).filter(f=>f.endsWith(".json")&&/^[A-Z]/.test(f)&&!f.includes("durable")&&!f.startsWith("L1")&&!f.startsWith("L3")&&!f.startsWith("L4")).sort()){
 let j;try{j=JSON.parse(fs.readFileSync(path.join(dir,f),"utf8"))}catch{continue}
 if(!j||!j.result||j.result.ok===true)continue;
 const e=j.result.error||{},d=e.details||{},c=d.cause||{};
 rows.push([f,e.code,d.reason,c.code,(c.details===undefined?"ABSENT":JSON.stringify(c.details))].join("\t"));
}
fs.writeFileSync(path.join(dir,"run2-error-summary.tsv"),rows.join("\n")+"\n");console.log("errorRows="+rows.length);' "$E" | tee -a "$E/run-2.log"

# ---------- shutdown ----------
kill -TERM -"$PGID" 2>/dev/null
for i in $(seq 1 60); do kill -0 "$PGID" 2>/dev/null || break; sleep 0.5; done
kill -KILL -"$PGID" 2>/dev/null
c=999
for i in $(seq 1 60); do c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/"); [ "$c" = 000 ] && break; sleep 0.5; done
log "port_after=$c"
ss -ltnp 2>/dev/null | grep ":$PORT " | tee -a "$E/run-2.log" || log "ss_clean"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host2-raw.log" > "$E/host2.log"
rm -f "$E/host2-raw.log" "$E/jar.txt"
chmod 755 "$W/blueprints"; chmod 644 "$W/blueprints"/*.yaml 2>/dev/null
log "done"
