#!/usr/bin/env bash
set -uo pipefail
cd "/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut"
export PATH="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/pnpm-117/bin:$PATH"
export DSH_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r183-w4"
export XDG_DATA_HOME="/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r169/xdg-r183-w4"
set -a; . "/home/armourpiercer/projects/dsh-agent-team/.env"; set +a
exec pnpm dsh web --port 3253 --host 127.0.0.1 --no-open
