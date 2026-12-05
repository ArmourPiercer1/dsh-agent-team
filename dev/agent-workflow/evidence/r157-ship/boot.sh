#!/usr/bin/env bash
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
ROOT=$PWD
export DSH_HOME="$ROOT/tests/homes/r157-ship"
export XDG_DATA_HOME="$ROOT/.artifacts/xdg-data"
export PATH="$ROOT/.artifacts/pnpm-117/bin:$PATH"
export DEEPSEEK_API_KEY=$(sed -n 's/^DEEPSEEK_API_KEY=//p' /home/armourpiercer/projects/dsh-agent-team/.env)
exec pnpm dsh web --port 3197 --host 127.0.0.1 --no-open
