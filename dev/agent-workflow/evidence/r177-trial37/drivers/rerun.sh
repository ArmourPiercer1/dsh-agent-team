#!/usr/bin/env bash
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
cd "$WT"
export EVID_ROOT="$WT/.artifacts/r177/evidence"
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy
run() { # world port hostdir mode
  bash "$WT/.artifacts/r176/run-world.sh" "$1" "$2" "$3" "$4" > "$WT/.artifacts/r177/logs/run-$1-$4.log" 2>&1
  echo "$1 $4 rc=$?" >> "$WT/.artifacts/r177/logs/rerun-status.txt"
}
rm -f "$WT/.artifacts/r177/logs/rerun-status.txt"
run r177-w1 3213 tests/deepseek-harness-test-use presetrow & a=$!
run r177-w3 13066 tests/deepseek-harness-next presetrow & b=$!
run r177-w2 13065 tests/deepseek-harness-next preset & c=$!
run r177-w4 3214 tests/deepseek-harness-test-use preset & d=$!
wait $a $b $c $d
echo rerun-done
cat "$WT/.artifacts/r177/logs/rerun-status.txt"
