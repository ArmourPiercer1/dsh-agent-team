#!/usr/bin/env bash
# two .40 lanes, each: coldretry -> preset -> check-remedy-180 (A on rc.2, B on rc.5)
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$WT"
export EVID_ROOT="$WT/.artifacts/r180/evidence"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy
mkdir -p "$EVID_ROOT" "$WT/.artifacts/r180/logs"
rm -f "$WT/.artifacts/r180/logs/fleet-status.txt"
lane() { # world port hostdir variant
  local w=$1 p=$2 h=$3 v=$4
  for mode in coldretry preset; do
    bash "$WT/.artifacts/r176/run-world.sh" "$w" "$p" "$h" "$mode" > "$WT/.artifacts/r180/logs/run-$w-$mode.log" 2>&1
    echo "$w $mode rc=$?" >> "$WT/.artifacts/r180/logs/fleet-status.txt"
  done
  bash "$WT/.artifacts/r179/check-remedy-180.sh" "$w" "$h" "$p" "$v" "$EVID_ROOT" > "$WT/.artifacts/r180/logs/run-$w-remedy-$v.log" 2>&1
  echo "$w remedy-$v rc=$?" >> "$WT/.artifacts/r180/logs/fleet-status.txt"
}
lane r180-a 3223 tests/deepseek-harness-test-use A & a=$!
lane r180-b 13073 tests/deepseek-harness-next B & b=$!
wait $a $b
echo fleet-40-done
cat "$WT/.artifacts/r180/logs/fleet-status.txt"
