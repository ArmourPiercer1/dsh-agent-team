# r177-w2 lane report

- World: `r177-w2` — host `0.2.2-rc.5`, port `13065`, host dir `tests/deepseek-harness-next`
- Worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
- Worlds tag/commit: tag `v0.3.0-trial.37` = `07fda2eed506480bb520e402bcc2eecc21ca833f` (short `07fda2eed`)
- Runner: `.artifacts/r176/run-world.sh` (invoked with `EVID_ROOT=$PWD/.artifacts/r177/evidence`)
- Executed sequentially: mode `coldretry`, then mode `preset`. Each run booted the host, probed over HTTP, shut the host down, and confirmed the port returned `curl_http=000` (`port-final.txt`, `ss=<none>`). Token self-check: `clean` in both runs. No retries were needed (no `BOOT URL TIMEOUT`, no `VERDICT ERROR`); `tests/homes/r177-w2/storages/*.json` was not deleted or touched.
- Tracked repository files: none modified (only pre-existing untracked scratch files remain in `git status`).

## Verdict lines (verbatim from probe.log)

- coldretry: `VERDICT PASS (9/9)`
- preset: `VERDICT FAIL (4/7)`

## FAIL/ERROR check names

coldretry: none.

preset — `CHECK FAIL` lines verbatim:

1. `a team with an officer-bearing blueprint STARTS on preset team-standard (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)` — detail `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`
2. `a team with an officer-bearing blueprint STARTS on preset team-cordis (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)` — detail `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`
3. `a team with an officer-bearing blueprint STARTS on preset <default> (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)` — detail `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`

No `CHECK ERROR` lines occurred in either mode.

## Surprising / diagnostic notes

- The preset-mode failures are NOT the expected `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`. All three team.create calls returned `TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED` with message: `team.create: starting the root (leader) agent for 'session-…' failed: session "session-…" is already owned by an active write handle`. That points at session write-handle ownership/root-start contention, not officer admission. Preset resolution itself is real: `team-standard`, `team-cordis` and `<default>` (echo `standard`) all resolve via session/create, and an unknown preset is typed-refused with `agent-preset/not-found`.
- The preset run reused the same home after the coldretry run; its `host.log` shows `UTE2-WRITER-LOCK reclaimed previousPid=7 previousBootId=213cb31f-…` and `ISSUE #826: revived durable Team root 'r176-coldretry-root-mxb5c2ye' in-process`. The durable root revived from coldretry state while a session already held an active write handle — plausible cause of the root-start failure; worth a targeted follow-up (sequential-run state interaction) before calling preset support broken.

## Evidence paths (absolute)

coldretry:
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-coldretry/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-coldretry/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-coldretry/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-coldretry/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-coldretry/selfcheck-token.txt`
- `01-catalog.json`, `02-store-before.json`, `10-coldretry-create.json`, `11-coldretry-session-list-before.json`, `12-coldretry-workspace-create.json`, `13-coldretry-create-with-workspace.json`, `14-coldretry-store-after.json`, `15-coldretry-session-list-after.json`, `16-coldretry-create-again.json` (same directory)

preset:
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-preset/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-preset/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-preset/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-preset/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w2-preset/selfcheck-token.txt`
- `01-catalog.json`, `02-store-before.json`, `20-preset-team-standard-session-create.json`, `20-preset-team-cordis-session-create.json`, `20-preset-default-session-create.json`, `21-preset-team-standard-team-create.json`, `21-preset-team-cordis-team-create.json`, `21-preset-default-team-create.json`, `23-preset-nosuch-session-create.json` (same directory)
