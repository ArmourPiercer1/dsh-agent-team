#!/usr/bin/env bash
# provision two fresh v0.3.0-trial.38 worlds (rc2 + rc5) in parallel
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.38
mkdir -p "$WT/.artifacts/r178/logs"
rm -f "$WT/.artifacts/r178/logs/provision-status.txt"
prov() { # world host port
  local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r178/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r178/logs/provision-status.txt"
}
prov r178-w1 rc2 3215 & p1=$!
prov r178-w2 rc5 13067 & p2=$!
wait $p1 $p2
echo "provision-38 done"
cat "$WT/.artifacts/r178/logs/provision-status.txt"
