#!/usr/bin/env bash
# provision six fresh v0.3.0-trial.43 worlds (3 rc5 + 3 rc2) in parallel.
# New family r186-* and new port bands so a stale .42 world can never be misread.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.43
mkdir -p "$WT/.artifacts/r186/logs"
rm -f "$WT/.artifacts/r186/logs/provision-status.txt"
prov() { local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r186/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r186/logs/provision-status.txt"; }
prov r186-w1 rc5 13301 & p1=$!
prov r186-w2 rc2 3271 & p2=$!
prov r186-w3 rc5 13303 & p3=$!
prov r186-w4 rc2 3273 & p4=$!
prov r186-w5 rc5 13305 & p5=$!
prov r186-w6 rc2 3275 & p6=$!
wait $p1 $p2 $p3 $p4 $p5 $p6
echo "provision-186 done"
sort "$WT/.artifacts/r186/logs/provision-status.txt"
