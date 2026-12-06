#!/usr/bin/env bash
# two .38 lanes: rc.2 coldretry+preset, rc.5 coldretry+preset (sequential per world)
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$WT"
export EVID_ROOT="$WT/.artifacts/r178/evidence"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy
rm -f "$WT/.artifacts/r178/logs/rerun-status.txt"
lane() { # world port hostdir
  local w=$1 p=$2 h=$3
  for mode in coldretry preset; do
    bash "$WT/.artifacts/r176/run-world.sh" "$w" "$p" "$h" "$mode" > "$WT/.artifacts/r178/logs/run-$w-$mode.log" 2>&1
    echo "$w $mode rc=$?" >> "$WT/.artifacts/r178/logs/rerun-status.txt"
  done
}
lane r178-w1 3215 tests/deepseek-harness-test-use & a=$!
lane r178-w2 13067 tests/deepseek-harness-next & b=$!
wait $a $b
echo rerun-38-done
cat "$WT/.artifacts/r178/logs/rerun-status.txt"
