#!/usr/bin/env bash
# check-remedy.sh — end-to-end proof of the bootstrap remedy (round 180, .40).
#
#   check-remedy.sh <world> <hostdir> <port> <A|B> <evid-root>
#
# The world must already be provisioned from the trial tag under test. `A`
# models a home whose FIRST start was interrupted (no team, no anchor session
# yet); `B` models a home that had already run a Team and then lost one
# baseline stamp (the unit still holds real rows).
#
#   A: BOOT-1 real unit -> drop `sessions/` and keep only 2 stamps
#      BOOT-2 must fail with the stamp diagnosis AND a remedy that names BOTH
#             cases (never "holds no Team data yet"), the unit paths, and no
#             path built from a logical table name
#      BOOT-3 follows the delete advice -> the unit comes back with its full
#             stamp set and the boot does NOT fail
#
#   B: BOOT-1 real unit -> remove the `member_instances` stamp, keep the rows
#      BOOT-2 must fail AND the remedy must tell the operator NOT to delete
#      BOOT-3 follows the advice (restore the kept copy) -> clean boot, rows
#             intact
#      BOOT-4 deletes the unit anyway -> the next boot must hit the anchor
#             conflict AND print the anchor-conflict remedy (this is the
#             dead end `.39` left behind with no hint at all)
#
# One lane = one world. Never writes repo sources. Tokens are redacted.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
WNAME="$1"; HOSTDIR="$2"; PORT="$3"; VARIANT="$4"; EVID_ROOT="$5"
EVID="$EVID_ROOT/$WNAME-remedy-$VARIANT"
HOME_DIR="$WT/tests/homes/$WNAME"
STORAGE="$HOME_DIR/storages/team_domain.json"
BOOT="$WT/.artifacts/r169/boot-$WNAME.sh"
mkdir -p "$EVID"
PGID=""
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy

stop_host () {
  if [ -n "${PGID}" ]; then
    kill -TERM -"$PGID" 2>/dev/null || true
    for _ in $(seq 1 40); do pgrep -g "$PGID" >/dev/null 2>&1 || break; sleep 0.5; done
    pgrep -g "$PGID" >/dev/null 2>&1 && kill -KILL -"$PGID" 2>/dev/null || true
  fi
  PGID=""
  for _ in $(seq 1 40); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)
    [ "$code" = "000" ] && break; sleep 0.5
  done
}
trap 'stop_host' EXIT

start_host () { # $1 = log file
  : > "$1"
  ( cd "$WT/$HOSTDIR" && setsid bash "$BOOT" ) > "$1" 2>&1 &
  PGID=$!
}
wait_for_log () { # $1 = log file, $2 = pattern, $3 = timeout seconds
  local i
  for i in $(seq 1 "$3"); do
    grep -q "$2" "$1" && return 0
    sleep 1
  done
  return 1
}
# A boot is only "up" once the host answers HTTP; the port answers only after
# the web runtime is composed, which is later than the plugin's apply, so this
# is the first moment at which a bootstrap failure is a real failure rather
# than an in-flight teardown (round 180: the first fleet stopped a healthy
# host 2 s after start and read the teardown as `TeamDomain is closed`).
wait_http () { # $1 = timeout seconds; returns 1 on timeout
  local i code
  for i in $(seq 1 "$1"); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)
    [ "$code" != "000" ] && return 0
    sleep 1
  done
  return 1
}
stamps () { node -e "const d=require('$STORAGE');console.log(Object.keys(d.tables.schema_meta).length)" 2>/dev/null || echo 0; }
rows () { node -e "const d=require('$STORAGE');const t=d.tables;console.log([t.team_sessions||{},t.member_instances||{},t.ledger||{}].map(o=>Object.keys(o).length).join(','))" 2>/dev/null || echo '?'; }
port_final () {
  local code ss_out
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)
  ss_out=$(ss -ltnp 2>/dev/null | grep ":${PORT} " || true)
  printf 'check=%s\ncurl_http=%s\nss=%s\nat=%s\n' "$1" "$code" "${ss_out:-<none>}" "$(date -Iseconds)" >> "$EVID/port-final.txt"
  echo "$1 curl=$code"
}

echo "=== check-remedy $WNAME variant=$VARIANT $(date -Iseconds) ==="
[ -x "$BOOT" ] || { echo "MISSING boot script $BOOT"; exit 2; }

# --- BOOT-1: unchanged world, so a real unit exists ------------------------
start_host "$EVID/host-1.log"
wait_http 90 || echo "WARN: boot1 never answered HTTP"
for _ in $(seq 1 180); do [ -f "$STORAGE" ] && break; sleep 1; done
sleep 2
stop_host
port_final boot1
[ -f "$STORAGE" ] || { echo "BOOT-1 produced no $STORAGE"; tail -20 "$EVID/host-1.log"; exit 1; }
cp "$STORAGE" "$EVID/team_domain.real.json"
node -e "
const d=require('$STORAGE');
require('fs').writeFileSync('$EVID/boot1-stamps.txt', Object.keys(d.tables.schema_meta).sort().join('\n')+'\n');
"
echo "BOOT-1 stamps=$(stamps) rows=$(rows)"
# The rows that BOOT-3 must still have are the rows THIS world had at
# boot1, not a constant: the driver runs on a world that may already hold
# Teams (round 181: a world with four Teams is 8,13,6, and the hardcoded
# 2,3,2 read a correct restore as a failure).
rows1=$(rows)

# --- build the faulty unit from the REAL file ------------------------------
node - "$STORAGE" "$EVID/team_domain.real.json" "$VARIANT" "$EVID" <<'NODE'
const fs = require('fs')
const [, , target, realPath, variant, evid] = process.argv
const real = JSON.parse(fs.readFileSync(realPath, 'utf8'))
const stamps = Object.keys(real.tables.schema_meta)
const out = JSON.parse(JSON.stringify(real))
if (variant === 'A') {
  // Interrupted FIRST create: only the first two stamps were written. The
  // session store is dropped so this home really looks like a home that never
  // finished its first start (no anchor session).
  const keep = stamps.slice(0, 2)
  for (const k of stamps) if (!keep.includes(k)) delete out.tables.schema_meta[k]
  fs.writeFileSync(`${evid}/fault.txt`, `variant=A kept stamps: ${keep.join(',')}\nremoved: ${stamps.filter((k) => !keep.includes(k)).join(',')}\n`)
} else {
  // Damaged home that HAD a working Team: one baseline stamp is gone, the
  // tables keep their rows (the storage error carries no row count for a
  // baseline store, which is exactly why the remedy must not guess).
  delete out.tables.schema_meta.member_instances
  fs.writeFileSync(`${evid}/fault.txt`, `variant=B removed stamp: member_instances; rows kept: team_sessions=${Object.keys(out.tables.team_sessions || {}).length} member_instances=${Object.keys(out.tables.member_instances || {}).length}\n`)
}
fs.writeFileSync(target, JSON.stringify(out, null, 2))
NODE
echo "FAULT: $(cat "$EVID/fault.txt")"
# Variant A also drops the whole session store: an interrupted first start
# cannot have created the anchor session yet.
[ "$VARIANT" = "A" ] && rm -rf "$HOME_DIR/sessions"

# --- BOOT-2: the host must diagnose AND print the remedy -------------------
start_host "$EVID/host-2.log"
fail_seen=0; remedy_seen=0
for _ in $(seq 1 180); do
  grep -q 'bootstrap FAILED' "$EVID/host-2.log" && fail_seen=1
  grep -q 'REMEDY:' "$EVID/host-2.log" && { remedy_seen=1; break; }
  sleep 1
done
sleep 2
stop_host
port_final boot2
grep -E 'bootstrap FAILED|REMEDY:' "$EVID/host-2.log" > "$EVID/diagnosis.txt" 2>/dev/null || true
echo "BOOT-2 fail_seen=$fail_seen remedy_seen=$remedy_seen"

# --- BOOT-3: follow the remedy ---------------------------------------------
cp "$STORAGE" "$EVID/team_domain.faulty.json"
mkdir -p "$HOME_DIR/storages"
if [ "$VARIANT" = "A" ]; then
  # The advice for a home that never ran a Team: remove the unit.
  rm -f "$STORAGE"
  rm -rf "$HOME_DIR/storages/team_domain"
else
  # The advice for a home that DID run a Team: restore the copy, never delete.
  cp "$EVID/team_domain.real.json" "$STORAGE"
fi
start_host "$EVID/host-3.log"
# The restored unit already carries its stamps, so "the file has 10 stamps" is
# true before the host has even started — it cannot be the recovery signal.
# Wait until the host answers HTTP, let the apply settle, then judge.
http3=0
wait_http 90 && http3=1
sleep 5
stop_host
port_final boot3
grep -c 'bootstrap FAILED' "$EVID/host-3.log" > "$EVID/host3-bootstrap-failures.txt" 2>/dev/null || echo 0 > "$EVID/host3-bootstrap-failures.txt"
recovered=0
if [ "$http3" = "1" ] && [ -f "$STORAGE" ] && [ "$(stamps)" -ge 10 ] 2>/dev/null \
   && [ "$(cat "$EVID/host3-bootstrap-failures.txt")" = "0" ]; then recovered=1; fi
rows3=$(rows)
echo "BOOT-3 http_up=$http3 recovered=$recovered failures=$(cat "$EVID/host3-bootstrap-failures.txt") rows=$rows3"

# --- BOOT-4 (variant B only): delete anyway -> anchor conflict must be named
anchor_seen=0; anchor_remedy=0
if [ "$VARIANT" = "B" ]; then
  rm -f "$STORAGE"
  rm -rf "$HOME_DIR/storages/team_domain"
  start_host "$EVID/host-4.log"
  for _ in $(seq 1 180); do
    grep -q 'SessionAlreadyExistsError' "$EVID/host-4.log" && anchor_seen=1
    grep -q 'REMEDY:' "$EVID/host-4.log" && { anchor_remedy=1; break; }
    sleep 1
  done
  sleep 2
  stop_host
  port_final boot4
  grep -E 'bootstrap FAILED|REMEDY:' "$EVID/host-4.log" > "$EVID/anchor-diagnosis.txt" 2>/dev/null || true
  echo "BOOT-4 anchor_seen=$anchor_seen anchor_remedy=$anchor_remedy"
else
  echo "BOOT-4 skipped for variant A"
fi

# --- verdict ---------------------------------------------------------------
python3 - "$EVID" "$WNAME" "$VARIANT" "$fail_seen" "$remedy_seen" "$recovered" "$anchor_seen" "$anchor_remedy" "$rows3" "$rows1" <<'PY'
import json, os, re, sys
evid, world, variant, fail_seen, remedy_seen, recovered, anchor_seen, anchor_remedy, rows3, rows1 = sys.argv[1:11]
diag = open(os.path.join(evid, 'diagnosis.txt'), encoding='utf-8', errors='replace').read()
remedy_lines = [l for l in diag.splitlines() if 'REMEDY:' in l]
remedy = remedy_lines[-1] if remedy_lines else ''
fail_line = next((l for l in diag.splitlines() if 'bootstrap FAILED' in l), '')
anchor_diag = ''
anchor_path = os.path.join(evid, 'anchor-diagnosis.txt')
if os.path.exists(anchor_path):
    anchor_diag = open(anchor_path, encoding='utf-8', errors='replace').read()
anchor_remedy_line = next((l for l in anchor_diag.splitlines() if 'REMEDY:' in l), '')
fault_text = open(os.path.join(evid, 'fault.txt')).read()
checks = {
  'boot1_produced_a_stamped_unit': os.path.exists(os.path.join(evid, 'team_domain.real.json')),
  'boot2_bootstrap_failed': fail_seen == '1',
  'boot2_error_is_the_stamp_diagnosis': 'schema_meta stamp for store' in fail_line,
  'boot2_remedy_printed': remedy_seen == '1' and bool(remedy),
  'remedy_names_the_team_domain_unit': 'team_domain' in remedy and '/storages/team_domain' in remedy,
  'remedy_names_the_real_world_path': f'/tests/homes/{world}/storages/team_domain' in remedy,
  'remedy_never_names_a_logical_table_path': not re.search(r'/storages/(?!team_domain)', remedy),
  'remedy_never_claims_the_unit_is_data_free': 'holds no Team data yet' not in remedy,
  'boot3_follows_the_remedy_and_recovers': recovered == '1',
  'boot3_has_no_bootstrap_failure': open(os.path.join(evid, 'host3-bootstrap-failures.txt')).read().strip() == '0',
}
if variant == 'A':
    checks['partial_create_names_both_cases'] = (
        'If this home has never run a Team' in remedy and 'If a Team DID run in this home before' in remedy
    )
    checks['partial_create_advises_delete_for_a_fresh_home'] = 'delete ' in remedy
else:
    checks['damaged_home_remedy_forbids_deleting_rows'] = 'do not delete it' in remedy.lower() and 'rows' in remedy.lower()
    checks['boot3_restored_home_keeps_its_rows'] = rows3.strip() == rows1.strip()
    checks['delete_anyway_hits_the_anchor_conflict'] = anchor_seen == '1'
    checks['anchor_conflict_remedy_printed'] = anchor_remedy == '1' and bool(anchor_remedy_line)
    checks['anchor_remedy_names_the_anchor_and_its_way_out'] = (
        "'team-root'" in anchor_remedy_line
        and '/sessions' in anchor_remedy_line
        and 'Restore the unit' in anchor_remedy_line
        and 'Do not delete the session store' in anchor_remedy_line
    )
ok = all(checks.values())
out = {'world': world, 'variant': variant, 'ok': ok, 'checks': checks,
       'remedy': remedy.strip()[:700], 'anchor_remedy': anchor_remedy_line.strip()[:700],
       'fault': fault_text.strip()}
open(os.path.join(evid, '00-RESULT.json'), 'w').write(json.dumps(out, indent=2) + '\n')
print('REMEDY-E2E', world, 'variant=' + variant, 'ok=' + str(ok))
for k, v in checks.items():
    print(('  PASS ' if v else '  FAIL ') + k)
PY

# --- redact ---------------------------------------------------------------
for f in "$EVID"/*.log "$EVID"/*.txt; do
  [ -f "$f" ] || continue
  sed -i -E 's/token=[A-Za-z0-9._~%+=-]+/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]+/lt-v1-<redacted>/g; s/dsh-auth-[A-Za-z0-9._~%+-]+/dsh-auth-<redacted>/g' "$f"
done
if grep -rEl 'token=[A-Za-z0-9._~%+-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$EVID" 2>/dev/null | grep -q .; then
  echo "TOKEN SELF-CHECK: MATCHES" > "$EVID/selfcheck-token.txt"
else
  echo "TOKEN SELF-CHECK: clean" > "$EVID/selfcheck-token.txt"
fi
cat "$EVID/selfcheck-token.txt"
echo "=== check-remedy $WNAME variant=$VARIANT DONE $(date -Iseconds) ==="
grep -q '"ok": true' "$EVID/00-RESULT.json"
