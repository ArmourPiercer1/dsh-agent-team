#!/usr/bin/env bash
# provision-6.sh — install the round-189 fleet (r189-w1..w6) from the tag's own bytes.
#
# Round 189: new world names and a fresh port band; TAG comes from the environment
# (default v0.3.0-trial.45). DO NOT run this before the tag exists — the guard below
# refuses with a clear message instead of letting four parallel installs fail.
#
# Usage:  TAG=v0.3.0-trial.45 .artifacts/r189/provision-6.sh
# Logs:   .artifacts/r189/logs/provision-<world>.log + provision-status.txt
set -uo pipefail
# The inherited proxy is dead on this box; pnpm then fails like a plugin/allowBuilds bug.
unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY

WT=/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut
R="$WT/.artifacts/r189"
TAG="${TAG:-v0.3.0-trial.45}"

mkdir -p "$R/logs"
rm -f "$R/logs/provision-status.txt"

# Fail before touching anything if the tag was never cut (round-189 is pre-tag).
if ! git -C "$WT" rev-parse -q --verify "refs/tags/$TAG" >/dev/null 2>&1; then
  echo "REFUSED: tag $TAG does not exist in $WT; cut the tag first, then re-run." >&2
  exit 1
fi

# Refuse to start four installers on top of an existing listener (r188 family stayed down).
check_free() {
  local p=$1
  if ss -ltn 2>/dev/null | awk -v pat=":$p" 'NR > 1 && $4 ~ pat"$" {found=1} END {exit !found}'; then
    echo "REFUSED: port $p is already listening; provision aborted." >&2
    exit 1
  fi
}
check_free 13505; check_free 3295; check_free 13507; check_free 3297; check_free 13509; check_free 3299

prov() { # world host port
  local w=$1 h=$2 p=$3 rc
  bash "$WT/.artifacts/r169/provision-world.sh" --world "$w" --host "$h" --port "$p" --tag "$TAG" --force \
    > "$R/logs/provision-$w.log" 2>&1
  rc=$?
  echo "$w host=$h port=$p rc=$rc" >> "$R/logs/provision-status.txt"
}
prov r189-w1 rc5 13505 & p1=$!
prov r189-w2 rc2 3295  & p2=$!
prov r189-w3 rc5 13507 & p3=$!
prov r189-w4 rc2 3297  & p4=$!
prov r189-w5 rc5 13509 & p5=$!
prov r189-w6 rc2 3299  & p6=$!
wait "$p1" "$p2" "$p3" "$p4" "$p5" "$p6"

echo "provision-189 done (six worlds) (tag=$TAG)"
sort "$R/logs/provision-status.txt"
# Non-zero if any world failed (wait above returns the last job's status only).
! grep -qv ' rc=0$' "$R/logs/provision-status.txt"
