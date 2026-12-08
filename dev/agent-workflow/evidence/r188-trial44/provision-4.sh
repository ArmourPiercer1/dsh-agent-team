#!/usr/bin/env bash
# provision four fresh v0.3.0-trial.44 worlds (2 rc5 + 2 rc2) in parallel.
# New family r188-* and new port bands so a stale .43 world can never be misread.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.44
mkdir -p "$WT/.artifacts/r188/logs"
rm -f "$WT/.artifacts/r188/logs/provision-status.txt"
prov() { local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r188/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r188/logs/provision-status.txt"; }
prov r188-w1 rc5 13501 & p1=$!
prov r188-w2 rc2 3291 & p2=$!
prov r188-w3 rc5 13503 & p3=$!
prov r188-w4 rc2 3293 & p4=$!
wait $p1 $p2 $p3 $p4
echo "provision-188 done"
sort "$WT/.artifacts/r188/logs/provision-status.txt"
