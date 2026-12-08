#!/usr/bin/env bash
# r182-w5 cycle 2: boot -> L3 boot-window rep1+rep2 -> L2 revive -> L4 retry
# idempotence -> C D E F G H I J -> K vocabulary table -> shutdown + port proof.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WORLD=r182-w5; PORT=13105
W="$WT/tests/homes/$WORLD"; E="$WT/.artifacts/r182/fleet/evidence/$WORLD"
BOOT="$WT/.artifacts/r169/boot-$WORLD.sh"; BASE="http://127.0.0.1:$PORT"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY
mkdir -p "$E"
RAW="$E/host-raw-2.log"; : > "$RAW"; PID=""

tm() { # $1 method $2 params-json $3 contract version $4 outfile
  local code
  code=$(curl -s -m 120 -b "$E/jar.txt" -X POST "$BASE/team-remote/$1" \
    -H 'content-type: application/json' \
    --data "{\"type\":\"client-request\",\"rpcId\":\"r182-$(date +%s%N)\",\"method\":\"$1\",\"payload\":{\"version\":${3:-1},\"params\":${2:-{\}}}}" \
    -o "$4" -w '%{http_code}')
  printf '%s\n' "$code" > "$4.http"
  printf '%s %s http=%s\n' "$1" "$4" "$code" >> "$E/K-calls.log"
  printf '%s' "$code"
}
sanitize() {
  sed -E -e 's/token=[A-Za-z0-9._~-]*/token=<redacted>/g' \
         -e 's/token=<redacted>[A-Za-z0-9._~-]*/token=<redacted>/g' "$RAW" > "$E/host-2.log" 2>/dev/null || true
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
  { echo "PORT_${PORT}_AFTER=${code}"; ss -ltnp 2>/dev/null | grep ":${PORT} " || echo 'ss clean'; } | tee "$E/port-after-2.txt"
}
cleanup() { stop_host; sanitize; rm -f "$RAW" "$E/jar.txt"; }
trap cleanup EXIT

cd "$WT" || exit 1
echo "== BOOT 2 =="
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

# ---- L3 boot-window: two fresh roots, fired before readiness ----
ROOT_L31=$(node -p 'require("node:crypto").randomUUID()')
ROOT_L32=$(node -p 'require("node:crypto").randomUUID()')
printf 'L3-1 %s\nL3-2 %s\n' "$ROOT_L31" "$ROOT_L32" >> "$E/roots.txt"
for rep in 1 2; do
  ROOTVAR="ROOT_L3$rep"
  START_NS="$URL_NS" ORIGIN="$BASE" TOKEN="$TOKEN" ROOT="${!ROOTVAR}" \
    BLUEPRINT=r169-deny-officer WORKSPACE="$W/trial-workspace" \
    node "$E/boot-window.mjs" > "$E/L3-rep$rep.json" 2>"$E/L3-rep$rep.stderr.txt" || true
  echo "== L3 rep$rep root=${!ROOTVAR} =="
  jq -c '{http,attempts,total_ms,first_attempt:{url_to_post_ms:.first_attempt.url_to_post_ms,http:.first_attempt.http},success:{url_to_post_ms:.success_attempt.url_to_post_ms,wall_ms:.success_attempt.wall_ms,ok:.success_attempt.body.result.ok,code:.success_attempt.body.result.error.code}}' "$E/L3-rep$rep.json" 2>/dev/null || head -c 2000 "$E/L3-rep$rep.json"
done

# ---- login + ready ----
curl -s -c "$E/jar.txt" -o /dev/null -w 'login_http=%{http_code}\n' "$BASE/?token=$TOKEN"
READY=000
for _ in $(seq 1 600); do
  READY=$(curl -s -b "$E/jar.txt" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/agentPresets/list" \
    -H 'content-type: application/json' \
    -d '{"type":"client-request","rpcId":"ready","method":"agentPresets/list","payload":{"args":{}}}')
  [ "$READY" = "200" ] && break
  sleep 0.25
done
echo "READY_HTTP=$READY"

# ---- L2 restart -> revive ----
{
  echo '== revive lines =='
  grep -n 'ISSUE #826: revived durable Team root' "$RAW" | sed -E 's/token=[^ ]*/token=<redacted>/g' || echo 'none'
  echo '== roots file =='
  cat "$E/roots.txt"
} > "$E/L2-revive.txt" 2>&1
cat "$E/L2-revive.txt"

tm team.listRoots '{}' 3 "$E/L2-listRoots.json"
{
  echo "http=$(cat "$E/L2-listRoots.json.http")"
  jq -c '{ok:.result.ok, roots:(.result.value.data.roots // [] | map({rootSessionId,blueprintId,live,memberCount,generation}))}' "$E/L2-listRoots.json" 2>/dev/null
} | tee "$E/L2-summary.txt"

# ---- L4 retry idempotence: exact payload of B1 successful create ----
B1_ROOT=$(awk '$1=="B1"{print $3}' "$E/roots.txt")
echo "== L4 retry B1 root=$B1_ROOT =="
tm team.create "{\"rootSessionId\":\"$B1_ROOT\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/L4-retry-create.json"
cp "$W/storages/team_domain.json" "$E/L4-domain.json"
tm team.getProjection "{\"teamSessionId\":\"$B1_ROOT\"}" 6 "$E/L4-projection.json"
tm team.listRoots '{}' 3 "$E/L4-listRoots.json"
{
  echo "== retry http=$(cat "$E/L4-retry-create.json.http")"
  jq -c '{ok:.result.ok, code:.result.error.code, msg:.result.error.message, wrote:.result.value.data.durable.wrote, gen:.result.value.data.durable.teamSession.generation}' "$E/L4-retry-create.json" 2>/dev/null
  echo '== domain before (cycle 1 B-domain.json) vs after =='
  node "$E/domain-report.mjs" "$E/B-domain.json" "$B1_ROOT"
  node "$E/domain-report.mjs" "$E/L4-domain.json" "$B1_ROOT"
} | tee "$E/L4-summary.txt"

# ---- C unknown blueprintId via team.create (x2) ----
C_ROOT=$(node -p 'require("node:crypto").randomUUID()')
printf 'C-create-missing %s\n' "$C_ROOT" >> "$E/probe-roots.txt"
for rep in 1 2; do
  tm team.create "{\"rootSessionId\":\"$C_ROOT\",\"blueprintId\":\"does-not-exist-xxx\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/C-create-missing$( [ $rep -eq 2 ] && echo -rep2).json"
done
cp "$W/storages/team_domain.json" "$E/C-domain.json"
node "$E/domain-report.mjs" "$E/C-domain.json" "$C_ROOT" | tee "$E/C-residue.txt"

# ---- D unknown blueprintId via catalog.get (x2) + list ----
for rep in 1 2; do
  tm catalog.get '{"blueprintId":"does-not-exist-xxx"}' 1 "$E/D-get-missing$( [ $rep -eq 2 ] && echo -rep2).json"
done
tm catalog.list '{}' 1 "$E/D-list.json"

# ---- E unknown revision (catalog.get + team.create, x2 each) ----
E_ROOT=$(node -p 'require("node:crypto").randomUUID()')
printf 'E-create-rev99 %s\n' "$E_ROOT" >> "$E/probe-roots.txt"
for rep in 1 2; do
  tm catalog.get '{"blueprintId":"r169-deny-officer","blueprintRevision":99}' 1 "$E/E-get-rev99$( [ $rep -eq 2 ] && echo -rep2).json"
  tm team.create "{\"rootSessionId\":\"$E_ROOT\",\"blueprintId\":\"r169-deny-officer\",\"blueprintRevision\":99,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/E-create-rev99$( [ $rep -eq 2 ] && echo -rep2).json"
done
cp "$W/storages/team_domain.json" "$E/E-domain.json"
node "$E/domain-report.mjs" "$E/E-domain.json" "$E_ROOT" | tee "$E/E-residue.txt"

# ---- F broken saved source (new identity r182-broken) ----
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-broken.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-broken/' "$W/blueprints/r182-broken.yaml"
{
  echo '== step 1: brief sed on resource kinds =='
  sed -i 's/kind: subtree, path: /kind: value, path: /; s/{kind: subtree/{kind: value/' "$W/blueprints/r182-broken.yaml" || true
  echo '== validator after brief sed (expect refusal; ACCEPTED means sed was a no-op here) =='
  node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" 2>&1 | tail -1
  echo '== hand edit: first member permissions.allow[] gets resource.kind=value =='
  node -e '
const fs=require("fs");const p=process.argv[1];let s=fs.readFileSync(p,"utf8");
const needle="      permissions:\n        default: ask\n        allow: []\n";
if(!s.includes(needle)){console.error("NEEDLE MISSING");process.exit(1)}
s=s.replace(needle,"      permissions:\n        default: ask\n        allow:\n          - { tool: read, resource: { kind: value, path: \"/tmp\" } }\n");
fs.writeFileSync(p,s);console.log("HAND-EDIT applied: worker permissions.allow=[{tool: read, resource: {kind: value, path: /tmp}}]")' "$W/blueprints/r182-broken.yaml"
  echo '== validator after hand edit (expect refusal) =='
  node "$WT/scripts/blueprint-validate.mjs" "$W/blueprints/r182-broken.yaml" 2>&1 | tail -1
  echo '== header + edit lines =='
  grep -n 'resource.kind\|blueprintId:\|schemaVersion:\|revision:' "$W/blueprints/r182-broken.yaml" | head -12
} > "$E/F-validator.txt" 2>&1
cat "$E/F-validator.txt"

F_ROOT=$(node -p 'require("node:crypto").randomUUID()')
printf 'F-create-broken %s\n' "$F_ROOT" >> "$E/probe-roots.txt"
for rep in 1 2; do
  tm catalog.get '{"blueprintId":"r182-broken"}' 1 "$E/F-get-broken$( [ $rep -eq 2 ] && echo -rep2).json"
  tm team.create "{\"rootSessionId\":\"$F_ROOT\",\"blueprintId\":\"r182-broken\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/F-create-broken$( [ $rep -eq 2 ] && echo -rep2).json"
done
cp "$W/storages/team_domain.json" "$E/F-domain.json"
node "$E/domain-report.mjs" "$E/F-domain.json" "$F_ROOT" | tee "$E/F-residue.txt"

# ---- G listing survives the broken file (x2) ----
tm catalog.list '{}' 1 "$E/G-list.json"
tm catalog.list '{}' 1 "$E/G-list-rep2.json"
jq -c '.result.value.data.blueprints // [] | map({id:.blueprintId, states:.revisionStates})' "$E/G-list.json" | tee "$E/G-summary.txt"

# ---- H I/O bright line ----
cp "$W/blueprints/r169-legacy-plain.yaml" "$W/blueprints/r182-io.yaml"
sed -i 's/^blueprintId: r169-legacy-plain$/blueprintId: r182-io/' "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H0-get-ok.json"
chmod 000 "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-eacces.json"
tm catalog.list '{}' 1 "$E/H1-list-eacces.json"
chmod 644 "$W/blueprints/r182-io.yaml"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H1-get-restored.json"
mv "$W/blueprints/r182-io.yaml" "$W/blueprints/r182-io.yaml.bak"
mkdir "$W/blueprints/r182-io.yaml" && touch "$W/blueprints/r182-io.yaml/keep"
tm catalog.get '{"blueprintId":"r182-io"}' 1 "$E/H2-get-dirname.json"
tm catalog.list '{}' 1 "$E/H2-list.json"
rm -rf "$W/blueprints/r182-io.yaml"; mv "$W/blueprints/r182-io.yaml.bak" "$W/blueprints/r182-io.yaml"
chmod 000 "$W/blueprints"
tm catalog.list '{}' 1 "$E/H3-list-dir.json"
chmod 755 "$W/blueprints"
tm catalog.list '{}' 1 "$E/H3-list-restored.json"
chmod 755 "$W/blueprints"/*.yaml 2>/dev/null || true
chmod 755 "$W/blueprints"
ls -la "$W/blueprints" > "$E/H-perms-restored.txt" 2>&1; cat "$E/H-perms-restored.txt"

# ---- I version gate ordering ----
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v99.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v99/; s/^schemaVersion: 5$/schemaVersion: 99/' "$W/blueprints/r182-v99.yaml"
cp "$W/blueprints/r169-deny-officer.yaml" "$W/blueprints/r182-v2.yaml"
sed -i 's/^blueprintId: r169-deny-officer$/blueprintId: r182-v2/; s/^schemaVersion: 5$/schemaVersion: 2/' "$W/blueprints/r182-v2.yaml"
grep -nE '^(schemaVersion|blueprintId|revision):' "$W/blueprints/r182-v99.yaml" "$W/blueprints/r182-v2.yaml" > "$E/I-headers.txt" 2>&1
cat "$E/I-headers.txt"
for rep in 1 2; do
  tm catalog.get '{"blueprintId":"r182-v99"}' 1 "$E/I-get-v99$( [ $rep -eq 2 ] && echo -rep2).json"
  tm catalog.get '{"blueprintId":"r182-v2"}' 1 "$E/I-get-v2$( [ $rep -eq 2 ] && echo -rep2).json"
done
tm catalog.list '{}' 1 "$E/I-list.json"
jq -c '.result.value.data.blueprints // [] | map(select(.blueprintId=="r182-v99" or .blueprintId=="r182-v2") | {id:.blueprintId, states:.revisionStates})' "$E/I-list.json" | tee "$E/I-summary.txt"

# ---- J malformed request grammar ----
J_ROOT=$(node -p 'require("node:crypto").randomUUID()')
printf 'J-create-at %s\n' "$J_ROOT" >> "$E/probe-roots.txt"
for pair in 'space:has space' 'empty:' 'at:boss@1'; do
  name="${pair%%:*}"; id="${pair#*:}"
  for rep in 1 2; do
    tm catalog.get "{\"blueprintId\":\"$id\"}" 1 "$E/J-get-$name$( [ $rep -eq 2 ] && echo -rep2).json"
  done
done
for rep in 1 2; do
  tm team.create "{\"rootSessionId\":\"$J_ROOT\",\"blueprintId\":\"boss@1\",\"blueprintRevision\":1,\"workspace\":\"$W/trial-workspace\"}" 2 "$E/J-create-at$( [ $rep -eq 2 ] && echo -rep2).json"
done
cp "$W/storages/team_domain.json" "$E/J-domain.json"
node "$E/domain-report.mjs" "$E/J-domain.json" "$J_ROOT" | tee "$E/J-residue.txt"

# ---- K vocabulary table ----
: > "$E/K-table.txt"
{
  echo 'probe|call|top-level code|details.reason|details.cause.code|internal-error?'
  for f in C-create-missing C-create-missing-rep2 D-get-missing D-get-missing-rep2 E-get-rev99 E-get-rev99-rep2 E-create-rev99 E-create-rev99-rep2 F-get-broken F-get-broken-rep2 F-create-broken F-create-broken-rep2 H1-get-eacces H3-list-dir J-get-space J-get-space-rep2 J-get-empty J-get-empty-rep2 J-get-at J-get-at-rep2 J-create-at J-create-at-rep2 I-get-v99 I-get-v99-rep2 I-get-v2 I-get-v2-rep2; do
    jq -r --arg f "$f" '[$f, (input_filename|split("/")|last), .result.error.code, (.result.error.details.reason // "—"), (.result.error.details.cause.code // "—"), (if .result.error.code=="internal-error" then "YES" else "no" end)] | @tsv' "$E/$f.json" 2>/dev/null || printf '%s\t%s\t<parse-fail>\t—\t—\t?\n' "$f" "$f"
  done
} >> "$E/K-table.txt"
cat "$E/K-table.txt"
{
  echo '== stability (rep1 vs rep2: top-level/cause) =='
  for base in D-get-missing E-get-rev99 E-create-rev99 F-get-broken F-create-broken J-get-space J-get-empty J-get-at J-create-at I-get-v99 I-get-v2; do
    a=$(jq -c '{c:.result.error.code,cc:(.result.error.details.cause.code//"—")}' "$E/$base.json" 2>/dev/null)
    b=$(jq -c '{c:.result.error.code,cc:(.result.error.details.cause.code//"—")}' "$E/$base-rep2.json" 2>/dev/null)
    if [ "$a" = "$b" ]; then echo "$base STABLE $a"; else echo "$base UNSTABLE rep1=$a rep2=$b"; fi
  done
  a=$(jq -c '{c:.result.error.code,cc:(.result.error.details.cause.code//"—")}' "$E/C-create-missing.json" 2>/dev/null)
  b=$(jq -c '{c:.result.error.code,cc:(.result.error.details.cause.code//"—")}' "$E/C-create-missing-rep2.json" 2>/dev/null)
  [ "$a" = "$b" ] && echo "C-create-missing STABLE $a" || echo "C-create-missing UNSTABLE rep1=$a rep2=$b"
} >> "$E/K-stability.txt" 2>&1
cat "$E/K-stability.txt"

echo "== CYCLE 2 DONE =="
