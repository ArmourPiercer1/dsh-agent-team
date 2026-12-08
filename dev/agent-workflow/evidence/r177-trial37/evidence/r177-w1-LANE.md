# r177-w1 lane report

- World: `r177-w1`
- Host: `0.2.0-rc.2`, port `3213`
- Host dir: `tests/deepseek-harness-test-use`
- Worlds tag/commit: `v0.3.0-trial.37` = `07fda2eed` (worktree `.worktrees/vnext-a1-cut`)
- DSH_HOME: `tests/homes/r177-w1`
- Runner: `.artifacts/r176/run-world.sh` with `EVID_ROOT=$PWD/.artifacts/r177/evidence`
- Both runs: exit code 0, final port check `curl=000`, `ss=<none>`, token self-check clean.

## Mode `coldretry`

Exact verdict line (probe.log):
```
[2026-12-06T01:11:56.001Z] VERDICT PASS (9/9)
```

- `00-RESULT.json`: `"verdict": "PASS"`, `"failed": []`, 9/9 checks pass.
- FAIL/ERROR check names: none.

Evidence directory: `.artifacts/r177/evidence/r177-w1-coldretry/`
- `.artifacts/r177/evidence/r177-w1-coldretry/00-RESULT.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/probe.log`
- `.artifacts/r177/evidence/r177-w1-coldretry/host.log`
- `.artifacts/r177/evidence/r177-w1-coldretry/port-final.txt`
- `.artifacts/r177/evidence/r177-w1-coldretry/selfcheck-token.txt`
- `.artifacts/r177/evidence/r177-w1-coldretry/01-catalog.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/02-store-before.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/10-coldretry-create.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/11-coldretry-session-list-before.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/12-coldretry-workspace-create.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/13-coldretry-create-with-workspace.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/14-coldretry-store-after.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/15-coldretry-session-list-after.json`
- `.artifacts/r177/evidence/r177-w1-coldretry/16-coldretry-create-again.json`

## Mode `regression`

Exact verdict line (probe.log):
```
[2026-12-06T01:12:08.657Z] VERDICT PASS (4/4)
```

- `00-RESULT.json`: `"verdict": "PASS"`, `"failed": []`, 4/4 checks pass.
- FAIL/ERROR check names: none.

Evidence directory: `.artifacts/r177/evidence/r177-w1-regression/`
- `.artifacts/r177/evidence/r177-w1-regression/00-RESULT.json`
- `.artifacts/r177/evidence/r177-w1-regression/probe.log`
- `.artifacts/r177/evidence/r177-w1-regression/host.log`
- `.artifacts/r177/evidence/r177-w1-regression/port-final.txt`
- `.artifacts/r177/evidence/r177-w1-regression/selfcheck-token.txt`
- `.artifacts/r177/evidence/r177-w1-regression/01-catalog.json`
- `.artifacts/r177/evidence/r177-w1-regression/02-store-before.json`
- `.artifacts/r177/evidence/r177-w1-regression/10-deny-create.json`
- `.artifacts/r177/evidence/r177-w1-regression/11-store-after.json`
- `.artifacts/r177/evidence/r177-w1-regression/12-boot-signals.txt`

## Observations

- No BOOT URL TIMEOUT, no VERDICT ERROR, no retry needed; no storages/*.json was deleted.
- Regression boot (second sequential run, same home/port) logs `UTE2-WRITER-LOCK reclaimed previousPid=26 previousBootId=213cb31f-60a1-4435-bcc1-8f3983b37a0f` twice and `ISSUE #826: revived durable Team root 'r176-coldretry-root-mxb5c1k7' in-process`. This is the expected writer-lock reclaim + durable-root revival after the first run shut down; it did not affect the verdict. Note the revived root name carries the `r176-coldretry-root-` prefix from the shared boot naming, which is cosmetic.
- Tracked-file state unchanged (`git status --short --untracked-files=no` empty); HEAD `07fda2eed` = tag `v0.3.0-trial.37`.
