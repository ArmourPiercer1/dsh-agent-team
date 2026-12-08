#!/bin/sh
# Round-138 scratch provisioning (untracked): FRESH isolated home, install the
# worktree plugin, compose the STOCK trial profile, leaving DSH_HOME ready.
set -e
cd "$(dirname "$0")/../.."
export PATH="$PWD/.artifacts/r136-impl/bin:$PATH"
export DSH_HOME="$PWD/.artifacts/r138-live/home"
rm -rf "$DSH_HOME"
mkdir -p "$DSH_HOME"
./node_modules/.bin/dsh plugin --profile web add "file:$PWD" > .artifacts/r138-live/plugin-add.log 2>&1
TRIAL_WORKSPACE="$DSH_HOME/trial-workspace" docs/trial/install-trial-profile.sh > .artifacts/r138-live/trial-profile.log 2>&1
echo "PROVISIONED $DSH_HOME"
