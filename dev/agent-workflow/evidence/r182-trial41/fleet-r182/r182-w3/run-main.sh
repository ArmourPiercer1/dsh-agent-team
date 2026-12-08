#!/usr/bin/env bash
# r182-w3 main pass (rc5, port 13103): one boot -> A,B,C,D,E,F,G,H,I,J,K,L(1,4,5) -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
W="$WT/tests/homes/r182-w3"
E="$WT/.artifacts/r182/fleet/evidence/r182-w3"
PORT=13103
BASE="http://127.0.0.1:$PORT"
BOOT="$WT/.artifacts/r169/boot-r182-w3.sh"
HOSTDIR="$WT/tests/deepseek-harness-next"
RAW="$W/host-raw-main.log"
PID=""
mkdir -p "$E"
: > "$RAW"
: > "$E/roots.txt"
cd "$WT" || exit 1

sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host.log" 2>/dev/null || true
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
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "$BASE/" 2>/dev/null || echo 000)
    [ "$code" = "000" ] && break
    sleep 0.5
  done
  { echo "curl_root_after=$code"; echo "ss_after:"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss clean"; } | tee "$E/port-after-main.txt"
}
cleanup() { stop_host; sanitize; rm -f "$E/jar.txt" "$RAW"; }
trap cleanup EXIT

tm() { # method params version outfile -> http code
  local m=$1 p=$2 v=$3 out=$4
  curl -s -m 180 -b "$E/jar.txt" -X POST "$BASE/team-remote/$m" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$m\",\"payload\":{\"version\":$v,\"params\":$p}}" \
    -o "$out" -w '%{http_code}'
}
show() { # tag http file
  printf 'RESULT %s http=%s ' "$1" "$2"
  jq -c 'if .result.ok==true then {ok:true,value:.result.value} else {ok:false,code:.result.error.code,message:.result.error.message,details:.result.error.details} end' "$3" 2>/dev/null || echo 'NOJSON'
  echo
}
preset() { # method args outfile
  curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/api/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"p-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"args\":$2}}" \
    -o "$3" -w '%{http_code}'
}
dump_domain() { # tag
  cp "$W/storages/team_domain.json" "$E/team_domain-$1.json" 2>/dev/null || { echo "NO_DOMAIN $1"; return; }
  python3 - "$E/team_domain-$1.json" "$1" <<'PY'
import json,sys
p,tag=sys.argv[1],sys.argv[2]
d=json.load(open(p));t=d.get('tables',{})
out=[f"domain_dump={tag}",f"tables={','.join(k for k in t)}"]
for name in ['team_sessions','member_instances','operations','blueprint_registry','session_bindings','ledger']:
    tab=t.get(name)
    if tab is None: out.append(f"{name}: absent"); continue
    if isinstance(tab,str): tab=json.loads(tab)
    out.append(f"{name}: {len(tab)} rows")
    if name=='operations':
        for k,v in tab.items():
            v=json.loads(v) if isinstance(v,str) else v
            out.append(f"  op {k} phase={v.get('phase')} team={v.get('teamSessionId')}")
    elif name=='team_sessions':
        for k,v in tab.items():
            v=json.loads(v) if isinstance(v,str) else v
            out.append(f"  session {k} bp={v.get('blueprintId')} rev={v.get('blueprintRevision')} members={len(v.get('members') or v.get('memberInstanceIds') or [])}")
    elif name=='blueprint_registry':
        out.append("  registry_keys="+",".join(tab.keys()))
print("\n".join(out))
PY
}

echo "== BOOT =="
START_ISO=$(date -Is)
( cd "$HOSTDIR" && setsid bash "$BOOT" ) > "$RAW" 2>&1 &
PID=$!
URL=""
for _ in $(seq 1 3000); do
  URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$RAW" 2>/dev/null | head -1)
  [ -n "$URL" ] && break
  kill -0 "$PID" 2>/dev/null || { echo "BOOT_DIED"; break; }
  sleep 0.02
done
if [ -z "$URL" ]; then echo "FATAL no URL"; tail -40 "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g'; exit 1; fi
echo "URL_DETECTED ${URL%%\?*} (token redacted)"
TOKEN="${URL#*token=}"

# login (cookie)
LCODE=000
for _ in $(seq 1 120); do
  LCODE=$(curl -s -c "$E/jar.txt" -o /dev/null -w '%{http_code}' --max-time 5 "$BASE/?token=$TOKEN" 2>/dev/null || echo 000)
  [ "$LCODE" = "200" ] || [ "$LCODE" = "303" ] && break
  sleep 0.25
done
echo "LOGIN_HTTP=$LCODE"

# readiness: cookie + agentPresets/list 200
RCODE=000
for _ in $(seq 1 240); do
  RCODE=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' --max-time 5 -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null || echo 000)
  [ "$RCODE" = "200" ] && break
  sleep 0.5
done
echo "READY_HTTP=$RCODE"

# ---- A identity ----
{
  echo "== version (expect 0.3.0-trial.41) =="
  node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version" 2>&1
  echo "== install.log tag =="
  grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/r182-w3/install.log" | head -2
  P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
  echo "== grep TEAM_BLUEPRINT_SOURCE_INVALID blueprint-authority.js =="
  grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js" 2>&1
  echo "== grep TEAM_BLUEPRINT_NOT_FOUND blueprint-authority.js =="
  grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js" 2>&1
  echo "== grep TEAM_BLUEPRINT_SOURCE_INVALID remote dispatch.js =="
  grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js" 2>&1
  echo "== boot log mount/skill lines =="
  grep -nE 'registered .* bundled team skill|remote mount:' "$RAW" 2>/dev/null | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo 'no mount/skill line'
  echo "== installed root (readlink -f) =="
  readlink -f "$W/profiles/web/node_modules/dsh-agent-team"
  echo "== boot failure scan =="
  grep -nE 'BOOT_FAILED|bootstrap FAILED' "$RAW" 2>/dev/null || echo 'no BOOT_FAILED/bootstrap FAILED'
} > "$E/A-identity.txt" 2>&1
cat "$E/A-identity.txt"

# ---- L1 presets ----
echo "== L1 presets =="
pc=$(preset agentPresets/list '{}' "$E/L1-presets-list.json"); echo "presets_list_http=$pc" | tee "$E/L1-summary.txt"
for id in team-standard team-cordis; do
  c=$(preset agentPresets/read "{\"agentPreset\":\"$id\"}" "$E/L1-presets-read-$id.json")
  echo "preset_read $id http=$c" | tee -a "$E/L1-summary.txt"
  jq -r --arg id "$id" '.result.value.data | tostring' "$E/L1-presets-read-$id.json" 2>/dev/null | grep -o 'tool-schedule[^"]*' | head -1 | tee -a "$E/L1-summary.txt"
done

# ---- B baseline create ----
echo "== B1 catalog.list =="
bh=$(tm catalog.list '{}' 1 "$E/B-catalog-list.json"); show B-catalog-list "$bh" "$E/B-catalog-list.json"
jq -c '.result.value.data' "$E/B-catalog-list.json" > "$E/B-catalog-data.json" 2>/dev/null || true

echo "== B2 create deny-officer + legacy-plain =="
R1=$(node -p 'require("node:crypto").randomUUID()')
echo "R1_deny_officer=$R1" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$R1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-deny-officer.json"); show B-create-deny-officer "$h" "$E/B-create-deny-officer.json"
R2=$(node -p 'require("node:crypto").randomUUID()')
echo "R2_legacy_plain=$R2" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$R2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-legacy-plain.json"); show B-create-legacy-plain "$h" "$E/B-create-legacy-plain.json"

echo "== B3 projections =="
hp=$(tm team.getProjection "{\"teamSessionId\":\"$R1\"}" 6 "$E/B-projection-deny-officer.json"); show projection-deny-officer "$hp" "$E/B-projection-deny-officer.json"
hp=$(tm team.getProjection "{\"teamSessionId\":\"$R2\"}" 6 "$E/B-projection-legacy-plain.json"); show projection-legacy-plain "$hp" "$E/B-projection-legacy-plain.json"

echo "== B3 listRoots (v3 then v4 on rejection) =="
hr=$(tm team.listRoots '{}' 3 "$E/B-listRoots.json"); show listRoots-v3 "$hr" "$E/B-listRoots.json"
if jq -e '.result.ok==false' "$E/B-listRoots.json" >/dev/null 2>&1; then
  hr=$(tm team.listRoots '{}' 4 "$E/B-listRoots-v4.json"); show listRoots-v4 "$hr" "$E/B-listRoots-v4.json"
fi

echo "== B4 durable after B =="
dump_domain after-B | tee "$E/B-domain-summary.txt"

# ---- L4 retry idempotence ----
echo "== L4 retry exact deny-officer payload =="
h=$(tm team.create "{\"rootSessionId\":\"$R1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L4-retry-deny-officer.json"); show L4-retry "$h" "$E/L4-retry-deny-officer.json"
dump_domain after-L4 | tee "$E/L4-domain-summary.txt"

# ---- C unknown id via team.create ----
echo "== C unknown blueprintId via create x2 =="
RC1=$(node -p 'require("node:crypto").randomUUID()'); echo "RC1=$RC1" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RC1\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing.json"); show C-create-missing "$h" "$E/C-create-missing.json"
RC2=$(node -p 'require("node:crypto").randomUUID()'); echo "RC2=$RC2" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RC2\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing-rep2.json"); show C-create-missing-rep2 "$h" "$E/C-create-missing-rep2.json"
dump_domain after-C | tee "$E/C-domain-summary.txt"

# ---- D unknown id via catalog.get ----
echo "== D catalog.get unknown x2 + list =="
h=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json"); show D-get-missing "$h" "$E/D-get-missing.json"
h=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing-rep2.json"); show D-get-missing-rep2 "$h" "$E/D-get-missing-rep2.json"
h=$(tm catalog.list '{}' 1 "$E/D-list.json"); show D-list "$h" "$E/D-list.json"

# ---- E unknown revision ----
echo "== E unknown revision x2 each =="
h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json"); show E-get-rev99 "$h" "$E/E-get-rev99.json"
h=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99-rep2.json"); show E-get-rev99-rep2 "$h" "$E/E-get-rev99-rep2.json"
RE1=$(node -p 'require("node:crypto").randomUUID()'); echo "RE1=$RE1" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RE1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99.json"); show E-create-rev99 "$h" "$E/E-create-rev99.json"
RE2=$(node -p 'require("node:crypto").randomUUID()'); echo "RE2=$RE2" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RE2\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99-rep2.json"); show E-create-rev99-rep2 "$h" "$E/E-create-rev99-rep2.json"

# ---- F broken saved source ----
echo "== F setup r182-broken.yaml =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
sed -i 's/kind: subtree, path: /kind: value, path: /; s/{kind: subtree/{kind: value/' "$W/blueprints/r182-broken.yaml"
# deny-officer has no resource.kind; fallback sanctioned by the brief: break a permissions.allow[] entry by hand.
sed -i '0,/^        allow: \[\]$/s//        allow: [{ tool: read, resource: { kind: bogus } }]/' "$W/blueprints/r182-broken.yaml"
grep -n 'resource.kind\|blueprintId:\|kind: bogus' "$W/blueprints/r182-broken.yaml" | head -5 > "$E/F-edit.txt"
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" >> "$E/F-edit.txt" 2>&1
cat "$E/F-edit.txt"
h=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json"); show F-get-broken "$h" "$E/F-get-broken.json"
h=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken-rep2.json"); show F-get-broken-rep2 "$h" "$E/F-get-broken-rep2.json"
RF1=$(node -p 'require("node:crypto").randomUUID()'); echo "RF1=$RF1" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RF1\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken.json"); show F-create-broken "$h" "$E/F-create-broken.json"
RF2=$(node -p 'require("node:crypto").randomUUID()'); echo "RF2=$RF2" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RF2\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken-rep2.json"); show F-create-broken-rep2 "$h" "$E/F-create-broken-rep2.json"
dump_domain after-F | tee "$E/F-domain-summary.txt"

# ---- G listing ----
echo "== G catalog.list with broken file =="
h=$(tm catalog.list '{}' 1 "$E/G-list.json"); show G-list "$h" "$E/G-list.json"

# ---- H I/O bright line ----
echo "== H setup r182-io.yaml =="
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json"); show H0-get-ok "$h" "$E/H0-get-ok.json"
chmod 000 "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json"); show H1-get-eacces "$h" "$E/H1-get-eacces.json"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-rep2.json"); show H1-get-eacces-rep2 "$h" "$E/H1-get-eacces-rep2.json"
h=$(tm catalog.list '{}' 1 "$E/H1-list-eacces.json"); show H1-list-eacces "$h" "$E/H1-list-eacces.json"
chmod 644 "$W/blueprints/r182-io.yaml"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json"); show H1-get-restored "$h" "$E/H1-get-restored.json"
echo "== H2 vanished / dir named .yaml =="
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
h=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json"); show H2-get-dirname "$h" "$E/H2-get-dirname.json"
h=$(tm catalog.list '{}' 1 "$E/H2-list.json"); show H2-list "$h" "$E/H2-list.json"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
echo "== H3 unreadable dir =="
chmod 000 "$W/blueprints"
h=$(tm catalog.list '{}' 1 "$E/H3-list-dir.json"); show H3-list-dir "$h" "$E/H3-list-dir.json"
h=$(tm catalog.list '{}' 1 "$E/H3-list-dir-rep2.json"); show H3-list-dir-rep2 "$h" "$E/H3-list-dir-rep2.json"
chmod 755 "$W/blueprints"
h=$(tm catalog.list '{}' 1 "$E/H3-list-restored.json"); show H3-list-restored "$h" "$E/H3-list-restored.json"

# ---- I version gate ----
echo "== I version gate =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
printf '\nbogusTopLevelField: 1\n' >> "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
printf '\nbogusTopLevelField: 1\n' >> "$W/blueprints/r182-v2.yaml"
grep -n 'schemaVersion\|blueprintId\|bogusTopLevelField' "$W/blueprints/r182-v99.yaml" | head -4 > "$E/I-edits.txt"
grep -n 'schemaVersion\|blueprintId\|bogusTopLevelField' "$W/blueprints/r182-v2.yaml" | head -4 >> "$E/I-edits.txt"
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v99.yaml" >> "$E/I-edits.txt" 2>&1
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v2.yaml" >> "$E/I-edits.txt" 2>&1
cat "$E/I-edits.txt"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json"); show I-get-v99 "$h" "$E/I-get-v99.json"
h=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-rep2.json"); show I-get-v99-rep2 "$h" "$E/I-get-v99-rep2.json"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json"); show I-get-v2 "$h" "$E/I-get-v2.json"
h=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-rep2.json"); show I-get-v2-rep2 "$h" "$E/I-get-v2-rep2.json"
h=$(tm catalog.list '{}' 1 "$E/I-list.json"); show I-list "$h" "$E/I-list.json"

# ---- J grammar ----
echo "== J grammar refusals x2 =="
for pair in 'space:has space' 'empty:' 'at:boss@1'; do
  name=${pair%%:*}; id=${pair#*:}
  body=$(python3 -c 'import json,sys;print(json.dumps({"blueprintId":sys.argv[1]}))' "$id")
  h=$(tm catalog.get "$body" 1 "$E/J-get-$name.json"); show "J-get-$name" "$h" "$E/J-get-$name.json"
  h=$(tm catalog.get "$body" 1 "$E/J-get-$name-rep2.json"); show "J-get-$name-rep2" "$h" "$E/J-get-$name-rep2.json"
done
RJ1=$(node -p 'require("node:crypto").randomUUID()'); echo "RJ1=$RJ1" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RJ1\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at.json"); show J-create-at "$h" "$E/J-create-at.json"
RJ2=$(node -p 'require("node:crypto").randomUUID()'); echo "RJ2=$RJ2" >> "$E/roots.txt"
h=$(tm team.create "{\"rootSessionId\":\"$RJ2\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at-rep2.json"); show J-create-at-rep2 "$h" "$E/J-create-at-rep2.json"

# ---- final state ----
echo "== final listRoots + domain =="
h=$(tm team.listRoots '{}' 3 "$E/L-final-listRoots.json"); show final-listRoots "$h" "$E/L-final-listRoots.json"
dump_domain final | tee "$E/final-domain-summary.txt"
END_ISO=$(date -Is)
echo "STARTED=$START_ISO ENDED=$END_ISO" | tee "$E/timing-main.txt"
echo "== DONE main =="
