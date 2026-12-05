#!/usr/bin/env bash
# r157 from-zero install + profile layer + workspace registry checks for v0.3.0-trial.26
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
ROOT=$PWD
export PATH="$ROOT/.artifacts/pnpm-117/bin:$PATH"
export DSH_HOME="$ROOT/tests/homes/r157-ship"
export XDG_DATA_HOME="$ROOT/.artifacts/xdg-data"
TAG26="$ROOT/.artifacts/r157/tag26"
LOG="$ROOT/.artifacts/r157/ship-verification.log"
: > "$LOG"
say() { echo "$@" | tee -a "$LOG"; }
run() { echo "\$ $*" >> "$LOG"; "$@" >> "$LOG" 2>&1; echo "EXIT=$?" >> "$LOG"; }

say "# v0.3.0-trial.26 — from-zero install + profile layer, world tests/homes/r157-ship (port 3197)"
say "# transcript $(date -Is)"
say "## install command (exactly this)"
say "  export PATH=\$PWD/.artifacts/pnpm-117/bin:\$PATH DSH_HOME=\$PWD/tests/homes/r157-ship XDG_DATA_HOME=\$PWD/.artifacts/xdg-data"
say "  rm -rf \$DSH_HOME && mkdir -p \$DSH_HOME"
say "  pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.26'"

rm -rf "$DSH_HOME"; mkdir -p "$DSH_HOME"
say "== install $(date -Is)"
run pnpm dsh plugin --profile web add 'github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.26'

say "== lock + version checks $(date -Is)"
say "tag peel        = $(git rev-parse v0.3.0-trial.26^{commit})"
say "lock tarball    = $(grep -o 'tar.gz/[0-9a-f]*' "$DSH_HOME/profiles/web/pnpm-lock.yaml" | head -1 | cut -d/ -f2)"
say "installed ver   = $(node -p "require('$DSH_HOME/profiles/web/node_modules/dsh-agent-team/package.json').version" 2>/dev/null)"
say "profile lock spec = $(grep -m1 'dsh-agent-team' "$DSH_HOME/profiles/web/package.json")"

say "== workspace registry BEFORE installer $(date -Is)"
if [ -f "$DSH_HOME/storages/workspace.json" ]; then
  node -e 'const d=require(process.argv[1]); console.log(JSON.stringify(d,null,2))' "$DSH_HOME/storages/workspace.json" 2>&1 | tee -a "$LOG"
else
  say "storages/workspace.json: absent"
fi

say "== install-trial-profile.sh (bytes FROM THE TAG worktree .artifacts/r157/tag26) $(date -Is)"
( cd "$TAG26" && DSH_HOME="$DSH_HOME" bash docs/trial/install-trial-profile.sh ) >> "$LOG" 2>&1
say "EXIT=$?"

say "== installer script identity vs repo file $(date -Is)"
say "tag26 installer sha = $(sha256sum "$TAG26/docs/trial/install-trial-profile.sh" | cut -d' ' -f1)"
say "repo  installer sha = $(sha256sum "$ROOT/docs/trial/install-trial-profile.sh" | cut -d' ' -f1)"

say "== workspace registry AFTER installer $(date -Is)"
node -e 'const d=require(process.argv[1]); const g=d.global??{}; const ws=d.tables?.workspaces??{}; console.log("initialized="+g.initialized); console.log("workspaceIds="+JSON.stringify(g.workspaceIds)); for (const [id,r] of Object.entries(ws)) console.log("workspace "+id+" path="+r.path+" title="+r.title+" sessions="+(r.sessionIds||[]).length)' "$DSH_HOME/storages/workspace.json" 2>&1 | tee -a "$LOG"

say "== trial-workspace directory $(date -Is)"
say "path = $DSH_HOME/trial-workspace exists=$( [ -d "$DSH_HOME/trial-workspace" ] && echo yes || echo no )"
say "realpath = $(realpath "$DSH_HOME/trial-workspace" 2>/dev/null)"

say "== byte identity vs tag worktree (installed files) $(date -Is)"
say "runtime/dist  = $(diff -r "$TAG26/packages/runtime/dist" "$DSH_HOME/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist" >/dev/null 2>&1 && echo RUNTIME-DIST-IDENTICAL || echo RUNTIME-DIST-DIFF)"
say "composition   = $(diff -r "$TAG26/packages/client/composition-shim" "$DSH_HOME/profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim" >/dev/null 2>&1 && echo COMPOSITION-IDENTICAL || echo COMPOSITION-DIFF)"
say "skills        = $(diff -r "$TAG26/.agents/skills" "$DSH_HOME/profiles/web/node_modules/dsh-agent-team/.agents/skills" >/dev/null 2>&1 && echo SKILLS-IDENTICAL || echo SKILLS-DIFF)"
say "client bundle workspace-hint present = $(grep -c 'intent.workspace.emptyHint' "$DSH_HOME/profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/client-bundle.js" || true)"
say "client bundle defaults-to-only-workspace present = $(grep -c 'R157' "$DSH_HOME/profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/client-bundle.js" || true)"
say "done $(date -Is)"
