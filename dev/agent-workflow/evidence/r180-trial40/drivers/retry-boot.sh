#!/usr/bin/env bash
# retry-boot.sh <world> <port> <evid-dir> — one more boot after following the remedy,
# to find out whether the second start recovers or keeps failing.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
W=$1; P=$2; E=$3
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy
( cd "$WT" && setsid bash "$WT/.artifacts/r169/boot-$W.sh" ) > "$E/host-4.log" 2>&1 &
PG=$!
sleep 45
kill -TERM -"$PG" 2>/dev/null || true
sleep 3
kill -KILL -"$PG" 2>/dev/null || true
for _ in $(seq 1 20); do [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 http://127.0.0.1:$P/ 2>/dev/null)" = "000" ] && break; sleep 0.5; done
grep -E "bootstrap FAILED|REMEDY:|team-root" "$E/host-4.log" | head -10 > "$E/host4-bootstrap.txt" || true
echo "--- host-4 bootstrap lines ---"; cat "$E/host4-bootstrap.txt"
