#!/usr/bin/env bash
# r183-w2 pass 1: one boot -> probes A,B,C,D,E,F,G,H,I(a+b),J,K,L1,L4,L5 -> shutdown.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r183-w2; PORT=3251
W="$WT/tests/homes/$WORLD"
E="$WT/.artifacts/r182/fleet/evidence183/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"
BASE="http://127.0.0.1:$PORT"
export PATH="$WT/.artifacts/pnpm-117/bin:$PATH"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
cd "$WT" || exit 1
PGID=""; URL=""; TOKEN=""
S="$E/summary-1.txt"; : > "$S"
log() { echo "$@" | tee -a "$S"; }
STARTED=$(date -Is)

sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' -e 's/lt-v1-[A-Za-z0-9._~-]*/token=<redacted>/g' \
    "$E/host-raw.log" > "$E/host-main.log" 2>/dev/null || true
  rm -f "$E/host-raw.log" "$E/jar.txt"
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
  { echo "port_after=$c"; ss -ltnp 2>/dev/null | grep ":$PORT " || echo "ss_clean_no_listener_on_$PORT"; } | tee "$E/port-after-main.txt"
}
trap 'stop_host; sanitize' EXIT

if ss -ltnp 2>/dev/null | grep -q ":$PORT "; then
  log "ENV_BLOCK: port $PORT already in use"; echo ENV_BLOCK > "$E/ENV_BLOCK.txt"; exit 3
fi

boot() {
  : > "$E/host-raw.log"
  setsid bash "$BOOT" > "$E/host-raw.log" 2>&1 &
  PGID=$!
  URL=""
  for _ in $(seq 1 6000); do
    URL=$(grep -o "http://127.0.0.1:$PORT/?token=[A-Za-z0-9._~-]*" "$E/host-raw.log" 2>/dev/null | head -1)
    [ -n "$URL" ] && break
    kill -0 "$PGID" 2>/dev/null || { log "BOOT_DIED before URL"; break; }
    sleep 0.02
  done
  if [ -z "$URL" ]; then
    log "FATAL: no boot URL"
    tail -50 "$E/host-raw.log" | sed -E 's/token=[^ ]*/token=<redacted>/g' >> "$S"
    return 1
  fi
  TOKEN="${URL#*token=}"
  local lc
  lc=$(curl -s -m 30 -c "$E/jar.txt" -o /dev/null -w '%{http_code}' "$BASE/?token=$TOKEN")
  echo "login=$lc" | tee "$E/login.txt"
  log "URL_DETECTED=$BASE (token redacted) login=$lc"
  return 0
}
wait_ready() {
  local c=000
  for _ in $(seq 1 480); do
    c=$(curl -s -m 3 -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
      -H 'content-type: application/json' -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}' 2>/dev/null || echo 000)
    [ "$c" = "200" ] && break
    sleep 0.25
  done
  log "ready_agentPresets_http=$c"
  [ "$c" = "200" ]
}
tm() { # method params version outfile -> echoes http
  local method="$1" params="$2" version="$3" out="$4" http
  http=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$method" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$method\",\"payload\":{\"version\":$version,\"params\":$params}}" \
    -o "$out" -w '%{http_code}' 2>"$out.curl.err")
  [ -z "$http" ] && http=000
  echo "$http" > "$out.http"
  echo "$http"
}
esum() { # file -> compact JSON error summary incl cause.details
  if jq -e . "$1" >/dev/null 2>&1; then
    jq -c '{ok:(.result.ok//null),code:(.result.error.code//null),message:(.result.error.message//null),reason:(.result.error.details.reason//null),causeCode:(.result.error.details.cause.code//null),causeDetails:(.result.error.details.cause.details//null)}' "$1"
  else
    echo "NON_JSON: $(head -c 300 "$1" 2>/dev/null)"
  fi
}
newroot() { node -p 'require("node:crypto").randomUUID()'; }
scan() { node "$E/domain-scan.mjs" "$W/storages/team_domain.json" "${1:-}" > "$2"; }
listroots() { # outfile
  local http v
  for v in 4 3; do
    http=$(tm team.listRoots '{}' "$v" "$1")
    echo "$v" > "$1.version"
    if [ "$http" = "200" ] && jq -e '.result.ok==true' "$1" >/dev/null 2>&1; then echo "$v" >> "$1.version"; return 0; fi
  done
  return 1
}
projection() { # root outfile
  local http v
  for v in 6 5 4; do
    http=$(tm team.getProjection "{\"teamSessionId\":\"$1\"}" "$v" "$2")
    echo "$v" > "$2.version"
    if [ "$http" = "200" ] && jq -e '.result.ok==true' "$2" >/dev/null 2>&1; then echo "$v" >> "$2.version"; return 0; fi
    sleep 0.4
  done
  return 1
}
proj_sum() { jq -c '{ok:.result.ok,members:((.result.value.data.members//[])|map({templateId,role,state,label,instanceId}))}' "$1" 2>/dev/null || echo NON_JSON; }

log "===== PASS 1 START $STARTED ====="
boot || { log "boot failed"; exit 4; }
wait_ready || log "WARN: readiness not 200"

# ---------- A: catalog.list 200 with retry (405 warm-up documented) ----------
log "== A catalog.list retry =="
: > "$E/A-list-attempts.txt"
ahttp=000
for i in $(seq 1 200); do
  ahttp=$(tm catalog.list '{}' 1 "$E/B-list.json")
  echo "attempt=$i http=$ahttp" >> "$E/A-list-attempts.txt"
  [ "$ahttp" = "200" ] && break
  sleep 0.05
done
log "A catalog.list http=$ahttp"
jq -r '.result.value.data.blueprints[] | "  \(.blueprintId) revs=\(.revisions|join(",")) states=\(.revisionStates|map("\(.revision):schema\(.schemaVersion):\(.migrationState)"+(if has("broken") then ":BROKEN" else "" end))|join(";"))"' "$E/B-list.json" 2>/dev/null | tee -a "$S"

# ---------- A identity ----------
P="$W/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages"
SKLINE=$(grep -nE 'registered .* bundled team skill' "$E/host-raw.log" 2>/dev/null | head -1)
{
  echo "== package version =="
  node -p "require('$W/profiles/web/node_modules/dsh-agent-team/package.json').version" 2>&1
  echo "== install.log pin =="
  grep -n 'github:ArmourPiercer1/dsh-agent-team#' "$WT/.artifacts/r169/$WORLD/install.log" | head -2
  echo "== .42 source greps (expect >=1 each) =="
  echo "runtime/src/plugin/blueprint-authority.js TEAM_BLUEPRINT_SOURCE_INVALID=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/runtime/src/plugin/blueprint-authority.js" 2>&1)"
  echo "runtime/src/plugin/blueprint-authority.js TEAM_BLUEPRINT_NOT_FOUND=$(grep -c 'TEAM_BLUEPRINT_NOT_FOUND' "$P/runtime/src/plugin/blueprint-authority.js" 2>&1)"
  echo "remote/src/handlers/dispatch.js TEAM_BLUEPRINT_SOURCE_INVALID=$(grep -c 'TEAM_BLUEPRINT_SOURCE_INVALID' "$P/remote/src/handlers/dispatch.js" 2>&1)"
  echo "== plug.detail carrier reads in dispatch.js (the .42 fix) =="
  echo "dispatch.js 'typed.detail' occurrences=$(grep -c 'typed.detail' "$P/remote/src/handlers/dispatch.js" 2>&1)"
  echo "runtime authority 'detail:' occurrences=$(grep -c 'detail:' "$P/runtime/src/plugin/blueprint-authority.js" 2>&1)"
  echo "== boot identity lines (raw, redacted) =="
  grep -nE 'registered .* bundled team skill|remote mount:' "$E/host-raw.log" 2>/dev/null | sed -E 's/token=[^ ]*/token=<redacted>/g'
  echo "== skill path resolution =="
  echo "skillline: ${SKLINE}"
  SKPATH=$(printf '%s\n' "$SKLINE" | grep -oE '/[^ ]+' | head -1)
  echo "skillpath: ${SKPATH:-<none-parsed>}"
  [ -n "${SKPATH:-}" ] && echo "readlink_f: $(readlink -f "$SKPATH" 2>&1)"
  echo "installed_root_readlink_f: $(readlink -f "$W/profiles/web/node_modules/dsh-agent-team")"
  echo "== boot failure markers =="
  echo "BOOT_FAILED_or_bootstrap_FAILED_count=$(grep -cE 'BOOT_FAILED|bootstrap FAILED' "$E/host-raw.log" 2>/dev/null || true)"
  echo "catalog_list_http=$ahttp"
  echo "catalog_list_ok=$(jq -r '.result.ok' "$E/B-list.json" 2>/dev/null)"
} > "$E/A-identity.txt" 2>&1
cat "$E/A-identity.txt" | tee -a "$S"

# ---------- B baseline creates ----------
log "== B baseline creates =="
ROOT1=$(newroot); ROOT2=$(newroot)
printf 'B1 deny-officer root=%s\nB2 legacy-plain root=%s\n' "$ROOT1" "$ROOT2" > "$E/B-roots.txt"
http=$(tm team.create "{\"rootSessionId\":\"$ROOT1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-deny-officer.json")
log "B1 team.create http=$http $(esum "$E/B-create-deny-officer.json")"
for _ in $(seq 1 24); do projection "$ROOT1" "$E/B-projection-deny-officer.json" && break; sleep 0.5; done
proj_sum "$E/B-projection-deny-officer.json" | tee -a "$S"
http=$(tm team.create "{\"rootSessionId\":\"$ROOT2\",\"blueprintId\":\"r169-legacy-plain\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/B-create-legacy-plain.json")
log "B2 team.create http=$http $(esum "$E/B-create-legacy-plain.json")"
for _ in $(seq 1 24); do projection "$ROOT2" "$E/B-projection-legacy-plain.json" && break; sleep 0.5; done
proj_sum "$E/B-projection-legacy-plain.json" | tee -a "$S"
listroots "$E/B-listRoots.json" && log "B listRoots v=$(head -1 "$E/B-listRoots.json.version") http=$(cat "$E/B-listRoots.json.http")"
jq -r '.result.value.data.roots[] | "  root=\(.rootSessionId) blueprint=\(.blueprintId) live=\(.live) members=\(.memberCount)"' "$E/B-listRoots.json" 2>/dev/null | tee -a "$S"
cp "$W/storages/team_domain.json" "$E/B-domain.json"
scan "" "$E/B-domain-scan.json"
node -e 'const d=require(process.argv[1]);console.log("B durable: phaseCounts="+JSON.stringify(d.phaseCounts)+" prepared="+d.preparedOps+" sessions="+d.sessions.length+" members="+d.members.length+" registry="+JSON.stringify(d.registry));for(const s of d.sessions)console.log("  session "+s.key+" blueprint="+s.blueprintId);for(const m of d.members)console.log("  member "+m.key+" template="+m.templateId+" role="+m.role+" state="+m.state+" team="+m.teamSessionId)' "$E/B-domain-scan.json" | tee -a "$S"

# ---------- C unknown blueprintId via team.create ----------
log "== C team.create missing id =="
CROOT=$(newroot); echo "C root=$CROOT" >> "$E/C-roots.txt"
http=$(tm team.create "{\"rootSessionId\":\"$CROOT\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing.json")
log "C create http=$http $(esum "$E/C-create-missing.json")"
http=$(tm team.create "{\"rootSessionId\":\"$(newroot)\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing-rep2.json")
log "C create rep2 http=$http $(esum "$E/C-create-missing-rep2.json")"
cp "$W/storages/team_domain.json" "$E/C-domain.json"
scan "$CROOT" "$E/C-domain-scan.json"
node -e 'const d=require(process.argv[1]);console.log("C residue: rootPresent="+JSON.stringify(d.rootPresent)+" prepared="+d.preparedOps+" sessions="+d.sessions.length+" ops="+d.operations.length)' "$E/C-domain-scan.json" | tee -a "$S"
echo "C causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/C-create-missing.json" 2>/dev/null)" | tee -a "$S"

# ---------- D unknown id via catalog.get ----------
log "== D catalog.get missing id =="
http=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing.json")
log "D get http=$http $(esum "$E/D-get-missing.json")"
http=$(tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing-rep2.json")
log "D get rep2 http=$http $(esum "$E/D-get-missing-rep2.json")"
http=$(tm catalog.list '{}' 1 "$E/D-list.json")
log "D list http=$http ok=$(jq -r '.result.ok' "$E/D-list.json" 2>/dev/null)"
echo "D bogus_row_present=$(jq -r '[.result.value.data.blueprints[]|select(.blueprintId=="does-not-exist-xxx")]|length' "$E/D-list.json" 2>/dev/null)" | tee -a "$S"
echo "D causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/D-get-missing.json" 2>/dev/null)" | tee -a "$S"

# ---------- E unknown revision ----------
log "== E unknown revision =="
http=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99.json")
log "E get http=$http $(esum "$E/E-get-rev99.json")"
http=$(tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99-rep2.json")
log "E get rep2 http=$http $(esum "$E/E-get-rev99-rep2.json")"
EROOT=$(newroot); echo "E root=$EROOT" >> "$E/E-roots.txt"
http=$(tm team.create "{\"rootSessionId\":\"$EROOT\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99.json")
log "E create http=$http $(esum "$E/E-create-rev99.json")"
http=$(tm team.create "{\"rootSessionId\":\"$(newroot)\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99-rep2.json")
log "E create rep2 http=$http $(esum "$E/E-create-rev99-rep2.json")"
cp "$W/storages/team_domain.json" "$E/E-domain.json"
scan "$EROOT" "$E/E-domain-scan.json"
node -e 'const d=require(process.argv[1]);console.log("E residue: rootPresent="+JSON.stringify(d.rootPresent)+" prepared="+d.preparedOps)' "$E/E-domain-scan.json" | tee -a "$S"
echo "E causeDetails(get)=$(jq -c '.result.error.details.cause.details//null' "$E/E-get-rev99.json" 2>/dev/null)" | tee -a "$S"
echo "E causeDetails(create)=$(jq -c '.result.error.details.cause.details//null' "$E/E-create-rev99.json" 2>/dev/null)" | tee -a "$S"

# ---------- F broken saved source ----------
log "== F broken saved source =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
sed -i 's/kind: subtree, path: /kind: value, path: /; s/{kind: subtree/{kind: value/' "$W/blueprints/r182-broken.yaml"
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" > "$E/F-validate-after-sed.txt" 2>&1
FEDITED=no
if grep -q 'ACCEPTED' "$E/F-validate-after-sed.txt"; then
  FEDITED=yes
  node -e '
const fs=require("fs");const p=process.argv[1];let s=fs.readFileSync(p,"utf8");
const needle="        allow: []\n";
const repl="        allow:\n          - { tool: read, resource: { kind: value, path: \"/tmp/r183\" } }\n";
if(!s.includes(needle)){console.error("NEEDLE_MISSING");process.exit(2)}
s=s.replace(needle,repl);fs.writeFileSync(p,s);console.log("EDITED first leader permissions.allow[] -> invalid resource.kind=value");
' "$W/blueprints/r182-broken.yaml" | tee "$E/F-edit.txt"
fi
node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" > "$E/F-validate-final.txt" 2>&1
cp "$W/blueprints/r182-broken.yaml" "$E/F-r182-broken.yaml"
{
  echo "sed_resource_kind_substitutions=$(grep -c 'kind: subtree, path: ' "$W/blueprints/r182-broken.yaml" || true) (0 means sed matched nothing)"
  echo "hand_edit_used=$FEDITED"
  echo "== header intact =="; grep -n '^schemaVersion:\|^blueprintId:\|^revision:' "$W/blueprints/r182-broken.yaml"
  echo "== validator after sed =="; tail -2 "$E/F-validate-after-sed.txt"
  echo "== validator final =="; tail -2 "$E/F-validate-final.txt"
} > "$E/F-setup.txt"
cat "$E/F-setup.txt" | tee -a "$S"
http=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken.json")
log "F get http=$http $(esum "$E/F-get-broken.json")"
http=$(tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken-rep2.json")
log "F get rep2 http=$http $(esum "$E/F-get-broken-rep2.json")"
FROOT=$(newroot); echo "F root=$FROOT" >> "$E/F-roots.txt"
http=$(tm team.create "{\"rootSessionId\":\"$FROOT\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken.json")
log "F create http=$http $(esum "$E/F-create-broken.json")"
http=$(tm team.create "{\"rootSessionId\":\"$(newroot)\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken-rep2.json")
log "F create rep2 http=$http $(esum "$E/F-create-broken-rep2.json")"
cp "$W/storages/team_domain.json" "$E/F-domain.json"
scan "$FROOT" "$E/F-domain-scan.json"
node -e 'const d=require(process.argv[1]);console.log("F residue: rootPresent="+JSON.stringify(d.rootPresent)+" prepared="+d.preparedOps+" sessions="+d.sessions.length)' "$E/F-domain-scan.json" | tee -a "$S"
echo "F causeDetails_keys(get)=$(jq -c '(.result.error.details.cause.details//{}|keys)' "$E/F-get-broken.json" 2>/dev/null)" | tee -a "$S"
echo "F causeDetails(get)=$(jq -c '.result.error.details.cause.details//null' "$E/F-get-broken.json" 2>/dev/null)" | tee -a "$S"
echo "F causeDetails(create)=$(jq -c '.result.error.details.cause.details//null' "$E/F-create-broken.json" 2>/dev/null)" | tee -a "$S"
echo "F domainCode=$(jq -r '.result.error.details.cause.details.domainCode//"<absent>"' "$E/F-get-broken.json" 2>/dev/null) sourceName=$(jq -r '.result.error.details.cause.details.sourceName//"<absent>"' "$E/F-get-broken.json" 2>/dev/null) path=$(jq -r '.result.error.details.cause.details.path//"<absent>"' "$E/F-get-broken.json" 2>/dev/null)" | tee -a "$S"

# ---------- G listing survives broken file ----------
log "== G catalog.list with broken file =="
http=$(tm catalog.list '{}' 1 "$E/G-list.json")
log "G list http=$http ok=$(jq -r '.result.ok' "$E/G-list.json" 2>/dev/null)"
jq -r '.result.value.data.blueprints[] | "  \(.blueprintId) -> \(.revisionStates|map("rev\(.revision) schema\(.schemaVersion) state=\(.migrationState) broken=\(.broken//"<absent>")")|join("; "))"' "$E/G-list.json" 2>/dev/null | tee -a "$S"

# ---------- H I/O bright line ----------
log "== H I/O bright line =="
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json")
log "H0 get http=$http $(esum "$E/H0-get-ok.json")"
chmod 000 "$W/blueprints/r182-io.yaml"
http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json")
log "H1 get http=$http $(esum "$E/H1-get-eacces.json")"
http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces-rep2.json")
log "H1 get rep2 http=$http $(esum "$E/H1-get-eacces-rep2.json")"
http=$(tm catalog.list '{}' 1 "$E/H1-list-eacces.json")
log "H1 list http=$http $(esum "$E/H1-list-eacces.json")"
chmod 644 "$W/blueprints/r182-io.yaml"
http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json")
log "H1 get restored http=$http $(esum "$E/H1-get-restored.json")"
echo "H1 causeDetails=get $(jq -c '.result.error.details.cause.details//null' "$E/H1-get-eacces.json" 2>/dev/null); list $(jq -c '.result.error.details.cause.details//null' "$E/H1-list-eacces.json" 2>/dev/null)" | tee -a "$S"
echo "H1 sourceFile(get)=$(jq -r '.result.error.details.cause.details.sourceFile//"<absent>"' "$E/H1-get-eacces.json" 2>/dev/null) sourceFile(list)=$(jq -r '.result.error.details.cause.details.sourceFile//"<absent>"' "$E/H1-list-eacces.json" 2>/dev/null)" | tee -a "$S"
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
http=$(tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json")
log "H2 get dirname http=$http $(esum "$E/H2-get-dirname.json")"
http=$(tm catalog.list '{}' 1 "$E/H2-list.json")
log "H2 list http=$http ok=$(jq -r '.result.ok' "$E/H2-list.json" 2>/dev/null)"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
chmod 000 "$W/blueprints"
http=$(tm catalog.list '{}' 1 "$E/H3-list-dir.json")
log "H3 list dir000 http=$http $(esum "$E/H3-list-dir.json")"
http=$(tm catalog.list '{}' 1 "$E/H3-list-dir-rep2.json")
log "H3 list dir000 rep2 http=$http $(esum "$E/H3-list-dir-rep2.json")"
chmod 755 "$W/blueprints"
http=$(tm catalog.list '{}' 1 "$E/H3-list-restored.json")
log "H3 list restored http=$http ok=$(jq -r '.result.ok' "$E/H3-list-restored.json" 2>/dev/null)"
echo "H3 causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/H3-list-dir.json" 2>/dev/null)" | tee -a "$S"
echo "H2 io_file_after_restore_mode=$(stat -c '%a' "$W/blueprints/r182-io.yaml") dir_mode=$(stat -c '%a' "$W/blueprints")" | tee -a "$S"
echo "H2 r182-io_in_list=$(jq -r '[.result.value.data.blueprints[]|select(.blueprintId=="r182-io")]|length' "$E/H2-list.json" 2>/dev/null)" | tee -a "$S"

# ---------- I version gate (I-a saved v99 + saved v2 arm) ----------
log "== I version gate =="
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
{
  echo "== r182-v99 header =="; grep -n '^schemaVersion:\|^blueprintId:\|^revision:' "$W/blueprints/r182-v99.yaml"
  echo "== r182-v2 header =="; grep -n '^schemaVersion:\|^blueprintId:\|^revision:' "$W/blueprints/r182-v2.yaml"
  echo "== validator v99 =="; node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v99.yaml" 2>&1 | tail -1
  echo "== validator v2 =="; node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-v2.yaml" 2>&1 | tail -1
} > "$E/I-setup.txt"
cat "$E/I-setup.txt" | tee -a "$S"
http=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99.json")
log "I get v99 http=$http $(esum "$E/I-get-v99.json")"
http=$(tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99-rep2.json")
log "I get v99 rep2 http=$http $(esum "$E/I-get-v99-rep2.json")"
http=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2.json")
log "I get v2 http=$http $(esum "$E/I-get-v2.json")"
http=$(tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2-rep2.json")
log "I get v2 rep2 http=$http $(esum "$E/I-get-v2-rep2.json")"
http=$(tm catalog.list '{}' 1 "$E/I-list.json")
log "I list http=$http ok=$(jq -r '.result.ok' "$E/I-list.json" 2>/dev/null)"
jq -r '.result.value.data.blueprints[]|select(.blueprintId=="r182-v99" or .blueprintId=="r182-v2")|"  \(.blueprintId) -> \(.revisionStates|map("rev\(.revision) schema\(.schemaVersion) state=\(.migrationState) broken=\(.broken//"<absent>")")|join("; "))"' "$E/I-list.json" 2>/dev/null | tee -a "$S"
echo "I v99_present_in_list=$(jq -r '[.result.value.data.blueprints[]|select(.blueprintId=="r182-v99")]|length' "$E/I-list.json" 2>/dev/null)" | tee -a "$S"
echo "I v99 causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/I-get-v99.json" 2>/dev/null)" | tee -a "$S"
echo "I v2 causeDetails=$(jq -c '.result.error.details.cause.details//null' "$E/I-get-v2.json" 2>/dev/null)" | tee -a "$S"

# ---------- J malformed request ----------
log "== J grammar =="
http=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space.json")
log "J space http=$http $(esum "$E/J-get-space.json")"
http=$(tm catalog.get '{"blueprintId":"has space"}' 1 "$E/J-get-space-rep2.json")
log "J space rep2 http=$http $(esum "$E/J-get-space-rep2.json")"
http=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty.json")
log "J empty http=$http $(esum "$E/J-get-empty.json")"
http=$(tm catalog.get '{"blueprintId":""}' 1 "$E/J-get-empty-rep2.json")
log "J empty rep2 http=$http $(esum "$E/J-get-empty-rep2.json")"
http=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at.json")
log "J at http=$http $(esum "$E/J-get-at.json")"
http=$(tm catalog.get '{"blueprintId":"boss@1"}' 1 "$E/J-get-at-rep2.json")
log "J at rep2 http=$http $(esum "$E/J-get-at-rep2.json")"
http=$(tm team.create "{\"rootSessionId\":\"$(newroot)\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at.json")
log "J create-at http=$http $(esum "$E/J-create-at.json")"
http=$(tm team.create "{\"rootSessionId\":\"$(newroot)\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at-rep2.json")
log "J create-at rep2 http=$http $(esum "$E/J-create-at-rep2.json")"

# ---------- K vocabulary table ----------
krow() { # label file
  if jq -e . "$2" >/dev/null 2>&1; then
    jq -r --arg l "$1" '"| "+$l+" | "+(.result.error.code//"—")+" | "+(.result.error.details.reason//"—")+" | "+(.result.error.details.cause.code//"—")+" | "+(if (.result.error.code//"")=="internal-error" then "YES" else "no" end)+" | "+((.result.error.details.cause.details//null)|tojson)+" |"' "$2"
  else
    echo "| $1 | <non-json> | — | — | — | <non-json> |"
  fi
}
stable() { # label rep1 rep2
  local ca cb
  ca=$(jq -r '.result.error.code//"—"' "$2" 2>/dev/null); cb=$(jq -r '.result.error.code//"—"' "$3" 2>/dev/null)
  if [ "$ca" = "$cb" ]; then echo "$1 stable=yes ($ca)"; else echo "$1 stable=NO ($ca vs $cb)"; fi
}
{
  echo "| probe | call | top-level code | details.reason | details.cause.code | internal-error? | cause.details (verbatim) |"
  echo "|---|---|---|---|---|---|---|"
  krow "C" "$E/C-create-missing.json"
  krow "D" "$E/D-get-missing.json"
  krow "E-get" "$E/E-get-rev99.json"
  krow "E-create" "$E/E-create-rev99.json"
  krow "F-get" "$E/F-get-broken.json"
  krow "F-create" "$E/F-create-broken.json"
  krow "H1-get" "$E/H1-get-eacces.json"
  krow "H1-list" "$E/H1-list-eacces.json"
  krow "H3-list" "$E/H3-list-dir.json"
  krow "I-get-v99" "$E/I-get-v99.json"
  krow "I-get-v2" "$E/I-get-v2.json"
  krow "J-space" "$E/J-get-space.json"
  krow "J-empty" "$E/J-get-empty.json"
  krow "J-at" "$E/J-get-at.json"
  krow "J-create-at" "$E/J-create-at.json"
  echo
  echo "stability (rep1 vs rep2):"
  stable C "$E/C-create-missing.json" "$E/C-create-missing-rep2.json"
  stable D "$E/D-get-missing.json" "$E/D-get-missing-rep2.json"
  stable E-get "$E/E-get-rev99.json" "$E/E-get-rev99-rep2.json"
  stable E-create "$E/E-create-rev99.json" "$E/E-create-rev99-rep2.json"
  stable F-get "$E/F-get-broken.json" "$E/F-get-broken-rep2.json"
  stable F-create "$E/F-create-broken.json" "$E/F-create-broken-rep2.json"
  stable H1 "$E/H1-get-eacces.json" "$E/H1-get-eacces-rep2.json"
  stable H3 "$E/H3-list-dir.json" "$E/H3-list-dir-rep2.json"
  stable I-v99 "$E/I-get-v99.json" "$E/I-get-v99-rep2.json"
  stable I-v2 "$E/I-get-v2.json" "$E/I-get-v2-rep2.json"
  stable J-space "$E/J-get-space.json" "$E/J-get-space-rep2.json"
  stable J-empty "$E/J-get-empty.json" "$E/J-get-empty-rep2.json"
  stable J-at "$E/J-get-at.json" "$E/J-get-at-rep2.json"
  stable J-create-at "$E/J-create-at.json" "$E/J-create-at-rep2.json"
} > "$E/K-vocabulary.txt"
cat "$E/K-vocabulary.txt" | tee -a "$S"

# ---------- L1 presets ----------
log "== L1 presets =="
api() { # method args-json outfile -> http
  local method="$1" args="$2" out="$3" http
  http=$(curl -s -m 60 -b "$E/jar.txt" -X POST "$BASE/api/$method" -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r183-$(date +%s%N)\",\"method\":\"$method\",\"payload\":{\"args\":$args}}" \
    -o "$out" -w '%{http_code}')
  [ -z "$http" ] && http=000
  echo "$http" > "$out.http"; echo "$http"
}
http=$(api agentPresets/list '{}' "$E/L-presets-list.json"); log "L presets/list http=$http"
jq -r '.result.value.presets[]?|select(.id=="team-standard" or .id=="team-cordis")|"  \(.id) order=\(.order) broken_field=\(if has("broken") then (.broken|tostring) else "ABSENT" end)"' "$E/L-presets-list.json" 2>/dev/null | tee -a "$S"
for id in team-standard team-cordis; do
  http=$(api agentPresets/read "{\"agentPreset\":\"$id\"}" "$E/L-presets-read-$id.json"); log "L presets/read $id http=$http"
  grep -n -A2 'id: tool-schedule' <(jq -r '.result.value.content//""' "$E/L-presets-read-$id.json" 2>/dev/null) | head -5 | sed "s/^/  $id /" | tee -a "$S"
done

# ---------- L4 retry idempotence ----------
log "== L4 retry idempotence (replay B1 payload) =="
cp "$W/storages/team_domain.json" "$E/L-domain-before-retry.json"
scan "$ROOT1" "$E/L-domain-before-retry-scan.json"
http=$(tm team.create "{\"rootSessionId\":\"$ROOT1\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L-retry-create.json")
log "L retry http=$http $(esum "$E/L-retry-create.json")"
cp "$W/storages/team_domain.json" "$E/L-domain-after-retry.json"
scan "$ROOT1" "$E/L-domain-after-retry-scan.json"
node -e '
const a=require(process.argv[1]),b=require(process.argv[2]);
const r=process.argv[3];
console.log("L4 before: sessions="+a.sessions.length+" members="+a.members.length+" ops="+a.operations.length+" prepared="+a.preparedOps);
console.log("L4 after : sessions="+b.sessions.length+" members="+b.members.length+" ops="+b.operations.length+" prepared="+b.preparedOps);
console.log("L4 session_rows_for_root="+(b.sessions.filter(s=>s.rootSessionId===r||s.key===r).length));
console.log("L4 member_rows_for_root="+(b.members.filter(m=>m.teamSessionId===r).length));
' "$E/L-domain-before-retry-scan.json" "$E/L-domain-after-retry-scan.json" "$ROOT1" | tee -a "$S"

# ---------- L5 member smoke ----------
log "== L5 member smoke =="
proj_sum "$E/B-projection-deny-officer.json" | tee -a "$S"
proj_sum "$E/B-projection-legacy-plain.json" | tee -a "$S"

cp "$W/storages/team_domain.json" "$E/L-domain-final.json"
scan "" "$E/L-domain-final-scan.json"
node -e 'const d=require(process.argv[1]);console.log("FINAL durable: phaseCounts="+JSON.stringify(d.phaseCounts)+" prepared="+d.preparedOps+" sessions="+d.sessions.length+" members="+d.members.length+" registry="+JSON.stringify(d.registry))' "$E/L-domain-final-scan.json" | tee -a "$S"

echo "STARTED=$STARTED FINISHED=$(date -Is)" > "$E/times-1.txt"
log "===== PASS 1 DONE $(date -Is) ====="
stop_host
sleep 1
