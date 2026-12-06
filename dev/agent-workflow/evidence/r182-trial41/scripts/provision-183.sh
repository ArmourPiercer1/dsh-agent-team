#!/usr/bin/env bash
# provision six fresh v0.3.0-trial.42 worlds (3 rc2 + 3 rc5) in parallel.
#
# A NEW world family (r183-*) and a NEW port band, so a still-running .41
# world can never be mistaken for a .42 one. rc5: 13201/13203/13205,
# rc2: 3251/3253/3255.
set -uo pipefail
WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
TAG=v0.3.0-trial.42
mkdir -p "$WT/.artifacts/r182/logs183"
rm -f "$WT/.artifacts/r182/logs183/provision-status.txt"
prov() { # world host port
  local w=$1 h=$2 p=$3
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$WT/.artifacts/r182/logs183/provision-$w.log" 2>&1
  echo "$w rc=$?" >> "$WT/.artifacts/r182/logs183/provision-status.txt"
}
prov r183-w1 rc5 13201 & p1=$!
prov r183-w2 rc2 3251 & p2=$!
prov r183-w3 rc5 13203 & p3=$!
prov r183-w4 rc2 3253 & p4=$!
prov r183-w5 rc5 13205 & p5=$!
prov r183-w6 rc2 3255 & p6=$!
wait $p1 $p2 $p3 $p4 $p5 $p6
echo "provision-183 done"
sort "$WT/.artifacts/r182/logs183/provision-status.txt"
