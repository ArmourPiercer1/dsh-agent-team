# r177-w3 — test lane record

- **Trial release**: v0.3.0-trial.37
- **World tag/commit**: `v0.3.0-trial.37` = `07fda2eed506480bb520e402bcc2eecc21ca833f` (`07fda2eed`)
- **World**: `r177-w3`; host `0.2.2-rc.5`; port `13066`; host dir `tests/deepseek-harness-next`
- **Worktree**: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
- **Runner**: `.artifacts/r176/run-world.sh r177-w3 13066 tests/deepseek-harness-next <mode>`
- **Run date**: 2026-12-06 (Asia/Shanghai)

## Verdicts

| Mode | Exact VERDICT line | Pass/total | 00-RESULT.json verdict |
| --- | --- | --- | --- |
| preset | `VERDICT FAIL (4/7)` | 4/7 | `FAIL` |
| conflict | `VERDICT PASS (6/6)` | 6/6 | `PASS` |

Raw probe.log lines (verbatim, with logger prefix):

```
[2026-12-06T01:11:59.973Z] VERDICT FAIL (4/7)
[2026-12-06T01:12:14.258Z] VERDICT PASS (6/6)
```

## FAIL / ERROR checks (verbatim names)

preset mode — 3 FAIL, no ERROR checks:

1. `a team with an officer-bearing blueprint STARTS on preset team-standard (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
   - detail: `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`
2. `a team with an officer-bearing blueprint STARTS on preset team-cordis (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
   - detail: `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`
3. `a team with an officer-bearing blueprint STARTS on preset <default> (no TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED)`
   - detail: `ok=false code=TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED`

conflict mode — no FAIL, no ERROR checks.

## Evidence paths

preset mode — `.artifacts/r177/evidence/r177-w3-preset/`:

- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/01-catalog.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/02-store-before.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/20-preset-team-standard-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/20-preset-team-cordis-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/20-preset-default-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/21-preset-team-standard-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/21-preset-team-cordis-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/21-preset-default-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/23-preset-nosuch-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-preset/selfcheck-token.txt`

conflict mode — `.artifacts/r177/evidence/r177-w3-conflict/`:

- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/00-RESULT.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/probe.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/host.log`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/01-catalog.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/02-store-before.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/03-team-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/04-session-list.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/05-workspace-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/06-session-create.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/07-store-after.json`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/port-final.txt`
- `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r177/evidence/r177-w3-conflict/selfcheck-token.txt`

## Cleanup / hygiene

- Both runs shut the host down and the final port check returned `curl_http=000`, `ss=<none>` (`port-final.txt` per mode).
- Token self-check: `TOKEN SELF-CHECK: clean` in both modes (`selfcheck-token.txt`).
- No tracked repository files were modified; no schema/storage files were deleted; no retries were needed.

## Surprising observations

- All three preset FAILs are **not** the expected `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED` shape; they are `TEAM_REMOTE_TEAM_CREATE_ROOT_START_FAILED` with
  `team.create: starting the root (leader) agent for 'session-…' failed: session "session-…" is already owned by an active write handle`.
- The sessions rejected by `team.create` are exactly the sessions just returned by `session/create` with `agentPreset=team-standard` / `team-cordis` / default (`session-945fe6d3-…`, `session-1d220e70-…`, `session-cdb0520e-…`). Creating a session on a team preset appears to start/own the durable Team root immediately, so the follow-up `team.create` on the same `rootSessionId` collides with that write handle before officer admission is reached.
- The conflict-mode host.log then reports those same three IDs as `ISSUE #826: revived durable Team root … in-process`, consistent with the preset run having persisted them as durable roots.
- conflict mode boot also logged `UTE2-WRITER-LOCK reclaimed previousPid=7 previousBootId=213cb31f-…`; it did not affect the 6/6 PASS.
