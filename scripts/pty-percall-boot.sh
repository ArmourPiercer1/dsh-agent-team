#!/usr/bin/env bash
# scripts/pty-percall-boot.sh — ONE repeatable, isolated governed-Team boot that
# measures whether a Member's model-visible `bash` reaches its own governed PTY.
#
# WHAT IT RUNS
#   tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1
#   (the D4 driver from docs/plans/active/alpha5-sandbox-first/current-implementation-plan.md).
#   `--boots 1` is ONE probe iteration; the driver still performs the two host
#   starts that iteration needs (the coherent positive world + the refusal world,
#   `requiredBoots: 2` in preRegisterDevLiveBudget).
#
# ISOLATION (TEST_METHODS §1/§2/§5/§7; ROUTER_RULES §0.1 dev-live)
#   DSH_HOME  tests/homes/u5u5a5sfdev1-<UTC>   (gitignored, under THIS worktree)
#   port      leased from the 3181-3199 band by WorldFactory (3080 is never used)
#   host tree the pinned pristine rc.2 checkout (read-only; porcelain verified
#             before and after by the driver)
#   stable instance :3080 and ~/.dsh are never touched.
#
# PREREQUISITES (checked, with the documented repair command)
#   1. The pinned runtime checkout is installed/built somewhere on the path
#      `tests/paths.mjs#findTestRepoRoot` searches (the main checkout's
#      tests/deepseek-harness-test-use is used when this worktree has none).
#   2. The native sandbox assets match the committed pin (TEST_METHODS §9). The
#      host refuses to start on drift (DESTINATION_DIGEST_MISMATCH); repair with
#      the published-package transport (§9.1), never by copying a local build.
#
# EXIT: the driver's own exit code (0 = the probe iteration completed and wrote a
# valid RUN record; the per-judge result is in the summary/verdict files).
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

EVIDENCE="dev/agent-workflow/evidence/pty-percall-20261211"
RUNS="dev/agent-workflow/evidence/d-boot-feasibility/d4/runs/boot01"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
LOG="$EVIDENCE/boot-$STAMP.log"
mkdir -p "$EVIDENCE"

echo "[pty-percall-boot] worktree: $ROOT"

# 1. Native sandbox preflight (read-only). --check never writes.
if ! node tests/world-factory/provision-host-sandbox.mjs --check >/dev/null 2>&1; then
  echo "[pty-percall-boot] native sandbox assets are not at the pin; provisioning from the published package (§9.1)"
  node scripts/provision-host-assets.mjs --from-package --host legacy
  node tests/world-factory/provision-host-sandbox.mjs --check
fi

# 2. One governed-Team probe iteration. The driver owns DSH_HOME, port lease,
#    dev-live slot, archive-before-start and teardown-by-identity.
echo "[pty-percall-boot] running: probe-d4-routed-wake.mjs --boots 1"
set +e
node tests/world-factory/drivers/d-boot-feasibility/probe-d4-routed-wake.mjs --boots 1 2>&1 | tee "$LOG"
STATUS=${PIPESTATUS[0]}
set -e

# 3. Report where the proof is and fail loudly if the process arm did not run.
echo
echo "[pty-percall-boot] full log: $LOG"
if [ -f "$RUNS/summary.txt" ]; then
  echo "[pty-percall-boot] per-judge result: $RUNS/summary.txt"
  grep -E 'askExecuteProcess|^world=' "$RUNS/summary.txt" || true
fi
if [ -f "$RUNS/verdict-ask-execute-process.json" ]; then
  echo "[pty-percall-boot] governed-PTY verdict:"
  node -e '
    const v = require(process.argv[1]);
    const bash = (v.clauses ?? []).find((c) => c.id === "bash-tool-result-not-an-error");
    console.log(`  verdict=${v.verdict} failing=${JSON.stringify(v.failing)}`);
    if (bash) console.log(`  bash-result=${bash.detail}`);
  ' "$ROOT/$RUNS/verdict-ask-execute-process.json"
fi

exit "$STATUS"
