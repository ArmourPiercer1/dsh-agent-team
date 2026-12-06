#!/usr/bin/env bash
# provision six fresh v0.3.0-trial.41 worlds (3 rc2 + 3 rc5) in parallel.
#
# Same shape as .artifacts/r181/provision-6.sh, with a new tag and a new port
# band so a still-running round-181 host can never be mistaken for a round-182
# one. Ports: rc5 13101/13103/13105, rc2 3241/3243/3245.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.41
mkdir -p "$WT/.artifacts/r182/logs"
rm -f "$WT/.artifacts/r182/logs/provision-status.txt"
prov() { # world host port
  local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r182/logs/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r182/logs/provision-status.txt"
}
prov r182-w1 rc5 13101 & p1=$!
prov r182-w2 rc2 3241 & p2=$!
prov r182-w3 rc5 13103 & p3=$!
prov r182-w4 rc2 3243 & p4=$!
prov r182-w5 rc5 13105 & p5=$!
prov r182-w6 rc2 3245 & p6=$!
wait $p1 $p2 $p3 $p4 $p5 $p6
echo "provision-182 done"
sort "$WT/.artifacts/r182/logs/provision-status.txt"
