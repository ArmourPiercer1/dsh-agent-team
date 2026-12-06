#!/usr/bin/env bash
set -uo pipefail
cd "/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/deepseek-harness-next"
export DSH_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r183-w1"
export XDG_DATA_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r169/xdg-r183-w1"
set -a; . "/home/armourpiercer/projects/dsh-agent-team/.env"; set +a
exec node --import tsx/esm apps/cli/src/bin.ts web --port 13201 --host 127.0.0.1 --no-open
