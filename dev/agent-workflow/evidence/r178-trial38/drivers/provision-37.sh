#!/usr/bin/env bash
# provision four fresh v0.3.0-trial.37 worlds in parallel: rc2 x2, rc5 x2
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.37
mkdir -p "$WT/.artifacts/r177/logs"
rm -f "$WT/.artifacts/r177/logs/provision-status.txt"
prov() { # world host port
  local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r177/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r177/logs/provision-status.txt"
}
prov r177-w1 rc2 3213 & p1=$!
prov r177-w2 rc5 13065 & p2=$!
prov r177-w3 rc5 13066 & p3=$!
prov r177-w4 rc2 3214 & p4=$!
wait $p1 $p2 $p3 $p4
echo "provision-37 done"
cat "$WT/.artifacts/r177/logs/provision-status.txt"
