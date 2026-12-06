#!/usr/bin/env bash
set -uo pipefail
cd "/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut"
export PATH="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/pnpm-117/bin:$PATH"
export DSH_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r182-w6"
export XDG_DATA_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r169/xdg-r182-w6"
set -a; . "/home/armourpiercer/projects/dsh-agent-team/.env"; set +a
exec pnpm dsh web --port 3245 --host 127.0.0.1 --no-open
