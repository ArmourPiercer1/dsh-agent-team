#!/usr/bin/env bash
# r183-w4 cycle 1: boot#1 (L3 boot-window, A,B,C,D,E,F,G,H,I,J,K,L1,L4,L5) -> stop
#                  boot#2 (L2 revive) -> stop.  One bash call, no host left alive.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w4; HOST=rc2; PORT=3253
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"; cd "$WT"
PGID=""; TOKEN=""
uuid() { node -p 'require("node:crypto").randomUUID()'; }
step() { echo "=== $*"; }

tm() { # method params version outfile
  local method=$1 params=$2 ver=${3:-1} out=$4
  curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$method" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$method\",\"payload\":{\"version\":$ver,\"params\":$params}}" \
    -o "$out" -w '%{http_code}'
}
api() { # method args outfile
  local m=$1 args=$2 out=$3
  curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/api/$m" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183api-$(date +%s%N)\",\"method\":\"$m\",\"payload\":{\"args\":$args}}" \
    -o "$out" -w '%{http_code}'
}
boot() { # rawlog
  ( cd "$WT" && setsid bash "$BOOT" ) > "$1" 2>&1 & PGID=$!
  TOKEN=""
  local i
  for i in $(seq 1 900); do
    TOKEN=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$1" | head -1 | sed 's/.*?token=//')
    [ -n "$TOKEN" ] && { echo "token_after_polls=$i"; return 0; }
    sleep 0.1
  done
  echo "TOKEN_NOT_FOUND"; return 1
}
login() {
  local code
  code=$(curl -s -c "$E/jar.txt" -o /dev/null -w '%{http_code}' --max-time 10 "$BASE/?token=$TOKEN")
  echo "login=$code"
}
ready() {
  local i rc; rc=000
  for i in $(seq 1 120); do
    rc=$(curl -s -b "$E/jar.txt" -o "$E/ready.json" -w '%{http_code}' --max-time 10 -X POST "$BASE/api/agentPresets/list" \
      -H 'content-type: application/json' \
      --data '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
    [ "$rc" = 200 ] && break
    sleep 0.5
  done
  echo "ready_http=$rc attempts=$i"
}
stop_host() {
  [ -n "$PGID" ] && { kill -TERM -"$PGID" 2>/dev/null || true; }
  local i c
  for i in $(seq 1 60); do pgrep -g "$PGID" >/dev/null 2>&1 || break; sleep 0.5; done
  kill -KILL -"$PGID" 2>/dev/null || true
  PGID=""
  c=000
  for i in $(seq 1 60); do
    c=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || true)
    [ "$c" = 000 ] && break; sleep 0.5
  done
  echo "port_after_stop=$c"; ss -ltnp | grep ":$PORT " || echo "ss_clean"
}
snap() { cp "$W/storages/team_domain.json" "$E/$1"; }
counts() { jq -c '{sessions:(.tables.team_sessions//{}|length),members:(.tables.member_instances//{}|length),ops:(.tables.operations//{}|length),prepared:([.tables.operations//{}|to_entries[]|select(.value.phase=="PREPARED")]|length)}' "$W/storages/team_domain.json"; }
resid() { # root outfile
  jq --arg r "$1" '{session_rows:([.tables.team_sessions//{}|to_entries[]|select(.key==$r or ((.value|tostring)|contains($r)))]|length),member_rows:([.tables.member_instances//{}|to_entries[]|select((.value|tostring)|contains($r))]|length),op_rows:([.tables.operations//{}|to_entries[]|select((.value|tostring)|contains($r))]|length),prepared:([.tables.operations//{}|to_entries[]|select(.value.phase=="PREPARED")]|length)}' "$W/storages/team_domain.json" > "$2"
}
jsum() { jq -c '{ok:.result.ok,code:(.result.error.code//null),message:(.result.error.message//null),reason:(.result.error.details.reason//null),cause:(.result.error.details.cause.code//null)}' "$1"; }
cdet() { jq -c '.result.error.details.cause.details // null' "$1"; }   # the round-183 verdict bag
errline() { # label file
  echo "$1 code=$(jq -r '.result.error.code // "none"' "$2") msg=$(jq -r '.result.error.message // ""' "$2")"
  echo "$1 causeDetails=$(cdet "$2")"
  cp "$2" "$2.bak" 2>/dev/null || true
}
cd "$WT"

step "BOOT1"
boot "$E/host-raw-1.log" || { echo "BOOT FAILED"; exit 1; }
login

step "L3 boot-window create x2 (immediately after token, no ready wait)"
for k in 1 2; do
  R=$(uuid); eval "ROOT_L3_$k=$R"
  t0=$(date +%s%3N)
  h=$(curl -s -m 20 -b "$E/jar.txt" -X POST "$BASE/team-remote/team.create" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"l3-$k-$(date +%s%N)\",\"method\":\"team.create\",\"payload\":{\"version\":2,\"params\":{\"rootSessionId\":\"$R\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}}}" \
    -o "$E/L3-bootwindow-$k.json" -w '%{http_code}')
  t1=$(date +%s%3N)
  echo "L3-$k http=$h ms=$((t1-t0)) $(jsum "$E/L3-bootwindow-$k.json")"
done

step "READY"
ready
echo "team-remote probe: $(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/team-remote/catalog.list" -H 'content-type: application/json' --data '{"type":"client-request","rpcId":"tr","method":"catalog.list","payload":{"version":1,"params":{}}}')"

step "A identity"
{
  echo "version=$(node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version")"
  echo "-- install.log ref --"
  grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -2
  P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
  echo "grep_source_invalid_authority=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js")"
  echo "grep_not_found_authority=$(grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js")"
  echo "grep_source_invalid_dispatch=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js")"
  echo "pkg_realpath=$(readlink -f "$W/profiles/web/node_modules/dsh-agent-team")"
  echo "-- boot mount/skill lines --"
  grep -nE 'registered .* bundled team skill|remote mount:' "$E/host-raw-1.log" | head -10
  echo "-- boot failure scan --"
  grep -n 'BOOT_FAILED\|bootstrap FAILED' "$E/host-raw-1.log" || echo "none"
} > "$E/A-identity.txt" 2>&1
h=$(tm catalog.list '{}' 1 "$E/A-catalog-list.json"); echo "A catalog.list http=$h" | tee -a "$E/A-identity.txt"

step "B baseline create"
h=$(tm catalog.list '{}' 1 "$E/B-catalog-list.json"); echo "B list http=$h"
jq -c '.result.value.data.blueprints' "$E/B-catalog-list.json" > "$E/B-identities.json"
snap B-domain-before.json
echo "counts_before=$(counts)"

ROOT_B1=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_B1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-deny-officer.json")
echo "B create deny-officer root=$ROOT_B1 http=$h $(jsum "$E/B-create-deny-officer.json")"
tm team.getProjection "{\"teamSessionId\":\"$ROOT_B1\"}" 6 "$E/B-projection-deny-officer.json" > /dev/null
tm team.listRoots '{}' 4 "$E/B-roots.json" > /dev/null
jq -c '.result.value.data.projection.members | map({instanceId,templateId,label})' "$E/B-projection-deny-officer.json" > "$E/B-members-deny-officer.json"
snap B-domain-after1.json

ROOT_B2=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_B2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-legacy-plain.json")
echo "B create legacy-plain root=$ROOT_B2 http=$h $(jsum "$E/B-create-legacy-plain.json")"
tm team.getProjection "{\"teamSessionId\":\"$ROOT_B2\"}" 6 "$E/B-projection-legacy-plain.json" > /dev/null
tm team.listRoots '{}' 4 "$E/B-roots-after2.json" > /dev/null
jq -c '.result.value.data.projection.members | map({instanceId,templateId,label})' "$E/B-projection-legacy-plain.json" > "$E/B-members-legacy-plain.json"
snap B-domain-after2.json
echo "counts_after=$(counts)"
echo "B1=$ROOT_B1" > "$E/roots.txt"; echo "B2=$ROOT_B2" >> "$E/roots.txt"

step "C unknown id via team.create"
ROOT_C=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_C\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing.json")
echo "C http=$h $(jsum "$E/C-create-missing.json")"; errline C "$E/C-create-missing.json"
resid "$ROOT_C" "$E/C-residue.json"; cat "$E/C-residue.json"

step "D unknown id via catalog.get"
h=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json")
echo "D get http=$h $(jsum "$E/D-get-missing.json")"; errline D "$E/D-get-missing.json"
h=$(tm catalog.list '{}' 1 "$E/D-list.json"); echo "D list http=$h"

step "E unknown revision"
h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json")
echo "E get http=$h $(jsum "$E/E-get-rev99.json")"; errline E-get "$E/E-get-rev99.json"
ROOT_E=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_E\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99.json")
echo "E create http=$h $(jsum "$E/E-create-rev99.json")"; errline E-create "$E/E-create-rev99.json"
resid "$ROOT_E" "$E/E-residue.json"; cat "$E/E-residue.json"

step "F broken saved source"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
python3 - "$W/blueprints/r182-broken.yaml" <<'PY'
import sys
p=sys.argv[1]; s=open(p).read()
needle="      permissions:\n        default: ask\n        allow: []\n"
assert s.count(needle)>=1, "permissions.allow anchor not found"
s=s.replace(needle,"      permissions:\n        default: ask\n        allow:\n          - { tool: read, resource: { kind: not-a-kind } }\n",1)
open(p,'w').write(s)
print("hand-edit: first member permissions.allow got resource.kind=not-a-kind")
PY
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" > "$E/F-validate.txt" 2>&1
echo "F validator: $(tail -1 "$E/F-validate.txt")"
grep -n 'resource.kind\|blueprintId:' "$W/blueprints/r182-broken.yaml" | head -5 > "$E/F-file-lines.txt"
h=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json")
echo "F get http=$h $(jsum "$E/F-get-broken.json")"; errline F-get "$E/F-get-broken.json"
ROOT_F=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_F\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken.json")
echo "F create http=$h $(jsum "$E/F-create-broken.json")"; errline F-create "$E/F-create-broken.json"
resid "$ROOT_F" "$E/F-residue.json"; cat "$E/F-residue.json"

step "G listing survives broken file"
h=$(tm catalog.list '{}' 1 "$E/G-list.json"); echo "G list http=$h"
jq -c '.result.value.data.blueprints' "$E/G-list.json" > "$E/G-identities.json"

step "H I/O bright line"
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json")
echo "H0 http=$h $(jsum "$E/H0-get-ok.json")"
chmod 000 "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json")
echo "H1 get http=$h $(jsum "$E/H1-get-eacces.json")"; errline H1-get "$E/H1-get-eacces.json"
h=$(tm catalog.list '{}' 1 "$E/H1-list-eacces.json"); echo "H1 list http=$h $(jsum "$E/H1-list-eacces.json")"; errline H1-list "$E/H1-list-eacces.json"
chmod 644 "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json")
echo "H1 restored http=$h $(jsum "$E/H1-get-restored.json")"
# H2 vanished / .yaml is a directory
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json")
echo "H2 get http=$h $(jsum "$E/H2-get-dirname.json")"; errline H2-get "$E/H2-get-dirname.json"
h=$(tm catalog.list '{}' 1 "$E/H2-list.json"); echo "H2 list http=$h"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
chmod 644 "$W/blueprints/r182-io.yaml"
# H3 unreadable directory
chmod 000 "$W/blueprints"
h=$(tm catalog.list '{}' 1 "$E/H3-list-dir.json")
echo "H3 list http=$h $(jsum "$E/H3-list-dir.json")"; errline H3 "$E/H3-list-dir.json"
chmod 755 "$W/blueprints"
h=$(tm catalog.list '{}' 1 "$E/H3-list-restored.json")
echo "H3 restored http=$h $(jsum "$E/H3-list-restored.json")"

step "I version gate ordering (I-a saved file)"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
sed -i '/^metadata: {}$/a bogusTopLevelField: 1' "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
sed -i '/^metadata: {}$/a bogusTopLevelField: 1' "$W/blueprints/r182-v2.yaml"
grep -nE '^(schemaVersion|blueprintId|bogusTopLevelField):' "$W/blueprints/r182-v99.yaml" "$W/blueprints/r182-v2.yaml" > "$E/I-file-lines.txt"
cat "$E/I-file-lines.txt"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json")
echo "I v99 http=$h $(jsum "$E/I-get-v99.json")"; errline I-v99 "$E/I-get-v99.json"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json")
echo "I v2 http=$h $(jsum "$E/I-get-v2.json")"; errline I-v2 "$E/I-get-v2.json"
h=$(tm catalog.list '{}' 1 "$E/I-list.json"); echo "I list http=$h"
jq -c '.result.value.data.blueprints' "$E/I-list.json" > "$E/I-identities.json"

step "J grammar"
h=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space.json"); echo "J space http=$h $(jsum "$E/J-get-space.json")"
h=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty.json"); echo "J empty http=$h $(jsum "$E/J-get-empty.json")"
h=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at.json"); echo "J at http=$h $(jsum "$E/J-get-at.json")"
ROOT_J=$(uuid)
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_J\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at.json")
echo "J create-at http=$h $(jsum "$E/J-create-at.json")"
resid "$ROOT_J" "$E/J-residue.json"; cat "$E/J-residue.json"

step "K stability repeats"
h=$(tm team.create "{\"rootSessionId\":\"$(uuid)\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing-rep.json"); echo "C rep http=$h $(jsum "$E/C-create-missing-rep.json")"
h=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing-rep.json"); echo "D rep http=$h $(jsum "$E/D-get-missing-rep.json")"
h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99-rep.json"); echo "E get rep http=$h $(jsum "$E/E-get-rev99-rep.json")"
h=$(tm team.create "{\"rootSessionId\":\"$(uuid)\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99-rep.json"); echo "E create rep http=$h $(jsum "$E/E-create-rev99-rep.json")"
h=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken-rep.json"); echo "F get rep http=$h $(jsum "$E/F-get-broken-rep.json")"
h=$(tm team.create "{\"rootSessionId\":\"$(uuid)\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken-rep.json"); echo "F create rep http=$h $(jsum "$E/F-create-broken-rep.json")"
chmod 000 "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-rep.json"); echo "H1 rep http=$h $(jsum "$E/H1-get-eacces-rep.json")"
chmod 644 "$W/blueprints/r182-io.yaml"
chmod 000 "$W/blueprints"
h=$(tm catalog.list '{}' 1 "$E/H3-list-dir-rep.json"); echo "H3 rep http=$h $(jsum "$E/H3-list-dir-rep.json")"
chmod 755 "$W/blueprints"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-rep.json"); echo "I v99 rep http=$h $(jsum "$E/I-get-v99-rep.json")"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-rep.json"); echo "I v2 rep http=$h $(jsum "$E/I-get-v2-rep.json")"
h=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space-rep.json"); echo "J space rep http=$h $(jsum "$E/J-get-space-rep.json")"
h=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty-rep.json"); echo "J empty rep http=$h $(jsum "$E/J-get-empty-rep.json")"
h=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at-rep.json"); echo "J at rep http=$h $(jsum "$E/J-get-at-rep.json")"
h=$(tm team.create "{\"rootSessionId\":\"$(uuid)\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at-rep.json"); echo "J create rep http=$h $(jsum "$E/J-create-at-rep.json")"

step "L1 presets"
h=$(api agentPresets/list '{}' "$E/L1-presets-list.json"); echo "L1 list http=$h"
h=$(api agentPresets/read '{"agentPreset":"team-standard"}' "$E/L1-read-team-standard.json"); echo "L1 read standard http=$h"
h=$(api agentPresets/read '{"agentPreset":"team-cordis"}' "$E/L1-read-team-cordis.json"); echo "L1 read cordis http=$h"
python3 - "$E" <<'PY' > "$E/L1-presets-summary.txt" 2>&1
import json,sys
E=sys.argv[1]
j=json.load(open(E+'/L1-presets-list.json'))
r=j.get('result',{})
print('list_result_ok=',r.get('ok'))
val=r.get('value'); items=[]
if isinstance(val,dict):
    print('list_value_keys=',list(val.keys()))
    for k,v in val.items():
        if isinstance(v,list):
            for item in v:
                if isinstance(item,dict) and str(item.get('name') or item.get('id') or '').startswith('team-'):
                    items.append(item)
print('team_entries=',len(items))
for it in items:
    print(str(it.get('name') or it.get('id')),'broken_field=',('broken' in it),'broken=',repr(it.get('broken','<absent>')))
for name in ['team-standard','team-cordis']:
    rd=json.load(open(E+'/L1-read-'+name+'.json'))
    rr=rd.get('result',{})
    print(name,'ok=',rr.get('ok'),'code=',(rr.get('error') or {}).get('code'))
    v=rr.get('value') or {}; doc=''
    if isinstance(v,dict):
        doc=v.get('content') or v.get('source') or ''
        print(name,'value_keys=',list(v.keys()),'line_count=',len(doc.splitlines()))
    for i,l in enumerate(doc.splitlines(),1):
        if 'tool-schedule' in l:
            print(' ',name,'L%d:'%i,l.strip()[:260])
PY
cat "$E/L1-presets-summary.txt"

step "L4 retry idempotence"
snap L4-before-retry.json
echo "counts_before_retry=$(counts)"
h=$(tm team.create "{\"rootSessionId\":\"$ROOT_B1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L4-retry.json")
echo "L4 retry http=$h $(jsum "$E/L4-retry.json")"
snap L4-after-retry.json
echo "counts_after_retry=$(counts)"

step "L5 member smoke"
tm team.getProjection "{\"teamSessionId\":\"$ROOT_B1\"}" 6 "$E/L5-projection.json" > /dev/null
h=$(tm team.listRoots '{}' 4 "$E/L5-roots.json"); echo "L5 roots http=$h"
jq -c '.result.value.data.projection.members | map({instanceId,templateId,label})' "$E/L5-projection.json" > "$E/L5-members.json" 2>/dev/null || true
cat "$E/L5-members.json" 2>/dev/null

echo "L3_1=$ROOT_L3_1" >> "$E/roots.txt"; echo "L3_2=$ROOT_L3_2" >> "$E/roots.txt"
echo "C=$ROOT_C" >> "$E/roots.txt"; echo "E=$ROOT_E" >> "$E/roots.txt"
echo "F=$ROOT_F" >> "$E/roots.txt"; echo "J=$ROOT_J" >> "$E/roots.txt"
cat "$E/roots.txt"

step "STOP HOST1"
stop_host

step "BOOT2 revive (L2)"
boot "$E/host-raw-2.log" || { echo "BOOT2 FAILED"; exit 1; }
login
ready
grep -n 'ISSUE #826: revived durable Team root' "$E/host-raw-2.log" > "$E/L2-revive-lines.txt" || true
echo "revive_lines=$(wc -l < "$E/L2-revive-lines.txt")"
cat "$E/L2-revive-lines.txt"
h=$(tm team.listRoots '{}' 4 "$E/L2-roots.json"); echo "L2 listRoots http=$h"
jq -c '.result.value.data.roots[] | {rootSessionId,blueprintId,live,memberCount}' "$E/L2-roots.json" > "$E/L2-roots-summary.json" 2>/dev/null || true
cat "$E/L2-roots-summary.json"
for R in "$ROOT_B1" "$ROOT_B2" "$ROOT_L3_1" "$ROOT_L3_2"; do
  [ -n "$R" ] && echo "$R revived_line=$(grep -c "$R" "$E/L2-revive-lines.txt" || true)"
done | tee "$E/L2-revive-per-root.txt"
tm team.getProjection "{\"teamSessionId\":\"$ROOT_B1\"}" 6 "$E/L2-projection-B1.json" > /dev/null

step "STOP HOST2"
stop_host

step "REDACT + CLEANUP"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host-raw-1.log" > "$E/host-1.log"
sed -E 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$E/host-raw-2.log" > "$E/host-2.log"
{ echo "===== boot 1 ====="; cat "$E/host-1.log"; echo "===== boot 2 (restart/revive) ====="; cat "$E/host-2.log"; } > "$E/host.log"
rm -f "$E/host-raw-1.log" "$E/host-raw-2.log" "$E/jar.txt"
find "$E" -maxdepth 1 -type f ! -name '*.sh' -print0 | while IFS= read -r -d '' f; do
  sed -i -E 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g; s/token=[A-Za-z0-9._~-]{4,}/token=<redacted>/g' "$f"
done
if grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E" 2>/dev/null | grep -q .; then echo "TOKEN_SELF_CHECK=MATCHES"; grep -rEl 'token=[A-Za-z0-9._~-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$E"; else echo "TOKEN_SELF_CHECK=clean"; fi
echo "FINAL_TEAM_DOMAIN_COUNTS=$(counts)"
echo "DONE"
