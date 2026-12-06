#!/usr/bin/env bash
# run-world.sh --world r176-w1 --port 3211 --hostdir tests/deepseek-harness-next --mode attach
set -u
WNAME="$1"; PORT="$2"; HOSTDIR="$3"; MODE="${4:-attach}"   # attach|conflict|coldretry|regression|preset  (EVID_ROOT overrides the evidence root)
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
EVID="${EVID_ROOT:-$WT/.artifacts/r176/evidence}/$WNAME-$MODE"
BOOT="$WT/.artifacts/r169/boot-$WNAME.sh"
mkdir -p "$EVID"
PGID=""
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy
check_port () {
  local code ss_out
  code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:${PORT}/" 2>/dev/null || true)
  ss_out=$(ss -ltnp 2>/dev/null | grep ":${PORT} " || true)
  printf 'check=%s\ncurl_http=%s\nss=%s\nat=%s\n' "$1" "$code" "${ss_out:-<none>}" "$(date -Iseconds)" >> "$EVID/port-final.txt"
  echo "PORTCHECK $1 -> curl=$code ss=${ss_out:-<none>}"
}
stop_host () {
  if [ -n "${PGID}" ]; then
    # process GROUP kill: node is an exec'd grandchild, so killing the subshell orphans it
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
echo "=== run-world $WNAME mode=$MODE $(date -Iseconds) ==="
: > "$EVID/host.log"
( cd "$WT/$HOSTDIR" && setsid bash "$BOOT" ) > "$EVID/host.log" 2>&1 &
PGID=$!
node "$WT/.artifacts/r176/probe-attach.mjs" --port "$PORT" --home "$WT/tests/homes/$WNAME" --evid "$EVID" --boot "$EVID/host.log" --mode "$MODE"; rc=$?
echo "probe rc=$rc"
stop_host
check_port "final"
for f in "$EVID"/host.log "$EVID"/probe.log; do
  [ -f "$f" ] || continue
  sed -i -E 's/token=[A-Za-z0-9._~%+=-]+/token=<redacted>/g; s/lt-v1-[A-Za-z0-9._~-]+/lt-v1-<redacted>/g; s/dsh-auth-[A-Za-z0-9._~%+-]+/dsh-auth-<redacted>/g' "$f"
done
if grep -rEl 'token=[A-Za-z0-9._~%+-]{4,}|lt-v1-[A-Za-z0-9]{4,}' "$EVID" 2>/dev/null | grep -q .; then
  echo "TOKEN SELF-CHECK: MATCHES"; echo "MATCHES" > "$EVID/selfcheck-token.txt"
else
  echo "TOKEN SELF-CHECK: clean" > "$EVID/selfcheck-token.txt"; echo "TOKEN SELF-CHECK: clean"
fi
echo "=== run-world $WNAME mode=$MODE DONE rc=$rc $(date -Iseconds) ==="
exit $rc
