# r177-w4 lane report

- Lane world: `r177-w4` (host `0.2.0-rc.2`, port `3214`, host dir `tests/deepseek-harness-test-use`)
- World tag / commit: `v0.3.0-trial.37` = `07fda2eed` (confirmed in `.artifacts/r177/logs/provision-r177-w4.log`, e.g. `tag worktree: .../.artifacts/r169/tag-v0.3.0-trial.37 (07fda2eed)`; installed package `dsh-agent-team@0.3.0-trial.37`)
- Run order: `preset` then `conflict`, sequentially, via `.artifacts/r176/run-world.sh`
- Home: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r177-w4`
- No retries were performed. No storage JSON was deleted. No tracked repository file was modified; only `.artifacts/r177/evidence/` was written.

## preset

- Exact verdict line (`r177-w4-preset/probe.log:19`):
  `[2026-12-06T01:11:55.899Z] VERDICT FAIL (4/7)`
- `00-RESULT.json` `verdict`: `FAIL` (4 pass / 7 total)
- FAIL check names (verbatim, from `00-RESULT.json.failed`):
  1. `a team with an officer-bearing blueprint STARTS on preset team-standard (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
  2. `a team with an officer-bearing blueprint STARTS on preset team-cordis (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
  3. `a team with an officer-bearing blueprint STARTS on preset <default> (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
- ERROR checks: none.
- Failure detail: all three `team.create` calls returned `ok=false`, `code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`; the message is `starting the root (leader) agent for 'session-...' failed: session "session-..." is already owned by an active write handle` — i.e. NOT the #838 `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED` code the check targets.
- Port after shutdown: `curl_http=000`, `ss=<none>`.

## conflict

- Exact verdict line (`r177-w4-conflict/probe.log:16`):
  `[2026-12-06T01:12:08.886Z] VERDICT PASS (6/6)`
- `00-RESULT.json` `verdict`: `PASS` (6 pass / 6 total)
- FAIL/ERROR check names: none.
- Port after shutdown: `curl_http=000`, `ss=<none>`.

## Evidence file paths (exact)

preset:
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/selfcheck-token.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/01-catalog.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/02-store-before.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/20-preset-default-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/20-preset-team-cordis-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/20-preset-team-standard-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/21-preset-default-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/21-preset-team-cordis-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/21-preset-team-standard-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-preset/23-preset-nosuch-session-create.json`

conflict:
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/selfcheck-token.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/01-catalog.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/02-store-before.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/03-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/04-session-list.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/05-workspace-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/06-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w4-conflict/07-store-after.json`

## Notes / anything surprising

- preset mode's two resolution checks and the unknown-preset negative control pass, but every officer-bearing `team.create` on a session freshly created by `session/create` fails before admission evaluation because the session is reported as "already owned by an active write handle". This is a different failure mode from the #838 officer-admission regression the check was written for.
- `conflict` mode passed cleanly on the same home after the preset run; `team.create` there uses a caller-supplied `rootSessionId` (not a `session/create` result), and it succeeded, including the typed `session/conflict` refusal and "attached nothing" (holders=0) checks.
- Both shut down cleanly (port `000`, no listener) and the runner's token self-check reported clean.
- Cross-lane observation (read-only, outside this lane's evidence): sibling `r177-w2` (rc5) and `r177-w3` (rc5) also recorded `VERDICT FAIL (4/7)` in preset mode, with the same `TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED` / "already owned by an active write handle" cause on all three blueprints (see `r177-w2-preset/21-*.json`, `r177-w3-preset/21-*.json`). So the preset failure is not rc2- or world-specific.
