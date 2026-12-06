#!/usr/bin/env bash
# provision two fresh v0.3.0-trial.40 worlds (rc2 + rc5) in parallel
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.40
mkdir -p "$WT/.artifacts/r180/logs"
rm -f "$WT/.artifacts/r180/logs/provision-status.txt"
prov() { # world host port
  local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r180/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r180/logs/provision-status.txt"
}
prov r180-a rc2 3223 & p1=$!
prov r180-b rc5 13073 & p2=$!
wait $p1 $p2
echo "provision-40 done"
cat "$WT/.artifacts/r180/logs/provision-status.txt"
