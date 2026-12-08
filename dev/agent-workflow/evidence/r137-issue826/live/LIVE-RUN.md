# Issue #826 — LIVE real-host restart leg (round 137)

**VERDICT: PASS — 28/28 checks** (`driver.log` tail: `LIVE RESTART LEG PASSED: 28/28 checks`,
2026-12-04T13:05:05.718Z … 13:05:13.610Z, 7.9 s of measured host work).

This is the leg the previous round could not run. It exercises the real production host binary, the
real plugin row, the stock round-134 trial installer, a real `handoff.create`, and a real
SIGTERM → reboot cycle on the **same** durable home — no stubs, no fixtures, no injected ports.

## Environment (all inside the worktree; `:3080` and `~/.dsh` never touched)

| item | value |
| --- | --- |
| host binary | `dsh` from the round-134 trial install (pinned `pnpm` shim, `PATH=$PWD/.artifacts/r136-impl/bin:$PATH`) |
| plugin install | `dsh plugin --profile web add "file:$PWD"` → `plugin-add.log` (`dsh-agent-team` + 7 packages, pnpm 11.7.0) |
| profile layer | stock `docs/trial/install-trial-profile.sh` → `install-trial-profile.log` (`cordis.patch.yml` bytes=7730) |
| `DSH_HOME` | `.artifacts/r137-live/home` (isolated; workspace-write constraint satisfied — home lives inside the repo worktree) |
| port | **3189** (3180 band; `:3080` untouched; free-before / empty-after both asserted with `ss`) |
| model | `packages/tools/harness/mock-deepseek.mjs` on `127.0.0.1:45273` (deterministic replies + one real `team_list_members` tool call per boot) |
| token | redacted in every committed log file (`token=<REDACTED>`) |
| driver | `.artifacts/r137-live/driver.mjs` (scratch, untracked), wrapper `.artifacts/r137-live/run.sh` |

## Sequence actually executed

1. port 3189 free; stock trial profile layer present.
2. **boot 1** on `http://127.0.0.1:3189`; `/team-remote` MOUNTED.
3. anchor `team-root` live in `team.listRoots` (`generation: 3`, `live: true`).
4. ordinary plain session created + turn accepted (the handoff *source*, a NON-Team session).
5. `handoff.create` (v1) → materialized the non-anchor durable Team root
   `session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf`; durable `TeamSession` row + durable
   `team-root` binding both present.
6. Leader turn on that root: prompt accepted, **real** `team_list_members` executed
   (`{"status":"executed","action":"list-members",…}`), turn settled durably; live agent carries
   exactly the 15 `team_*` tools out of a 41-tool table.
7. SIGTERM; `ss` proves **no listener** remains on 3189; durable session log `lastSeq=33`.
8. **boot 2** — same `DSH_HOME`, same port. Host log line:
   `[dsh-agent-team] ISSUE #826: revived durable Team root 'session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf' in-process (live Leader + team tool surface)`
9. `team.listRoots` (v3) returns **both** roots `live: true`, `generation: 3`, **no `cold` record**.
10. durable TeamSession / `team-root` binding bytes identical before vs after (**428B → 428B**): the
    revival performed **no durable write**.
11. native `session/page` open of the non-anchor root succeeds (no demotion permit needed) and returns
    the pre-restart history (marker present).
12. post-restart Leader turn accepted, settled durably; **41 tools, exactly the same 15 `team_*`
    names** as before restart; a real `team_list_members` executed again on the restarted host.
13. SIGTERM; `ss` again proves no listener (`final-listeners.log` is empty).

## The decisive excerpt (verbatim, `driver.log`)

```
13:05:07.773Z CHECK PASS boot 1: the anchor Team root (team-root) is live in team.listRoots ::
             {"rootSessionId":"team-root",…,"generation":3,"memberCount":1,"live":true}
13:05:09.270Z CHECK PASS the handoff root is a NON-ANCHOR root (its session id is not the row
             config.rootSessionId) :: rootSessionId=session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf anchor=team-root
13:05:10.282Z CHECK PASS boot 1: the live Leader agent carries EXACTLY the fifteen team_* tools
             (baseline surface) :: toolCount=41 team=["team_archive_member",…,"team_send_message"]
13:05:12.424Z boot 2 up on http://127.0.0.1:3189 (same DSH_HOME); /team-remote MOUNTED
13:05:12.434Z CHECK PASS boot 2: THE #826 FIX — the non-anchor durable Team root is LIVE again
             (it was COLD before this round) ::
             {"rootSessionId":"session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf",…,"generation":3,"live":true}
13:05:12.434Z CHECK PASS boot 2: the revived root carries NO cold record (nothing was demoted silently) :: null
13:05:12.434Z CHECK PASS boot 2: every durable Team root is either LIVE or typed COLD (never plain) ::
             [{"id":"session-handoff-c6d2421954b6a57696d35930d3a4e316f0d66faf","live":true,"cold":null},
              {"id":"team-root","live":true,"cold":null}]
13:05:12.434Z CHECK PASS boot 2: the revival wrote NOTHING to the durable TeamSession / team-root
             binding set :: before=428B after=428B
13:05:12.444Z CHECK PASS boot 2: the native session/page open of the non-anchor root succeeds
             (no demotion permit needed) :: status=200
13:05:12.444Z CHECK PASS boot 2: the pre-restart history comes back through the native open :: marker present
13:05:13.461Z CHECK PASS boot 2: the Leader surface is INTACT after restart — EXACTLY the fifteen
             team_* tools are registered :: toolCount=41 team=[…same 15…]
13:05:13.461Z CHECK PASS boot 2: a REAL team_list_members call executes on the restarted host
             (durable result, not an error) :: {"status":"executed","action":"list-members",…}
13:05:13.608Z CHECK PASS boot2: every listener on :3189 is gone after stop :: ss grep empty
13:05:13.610Z LIVE RESTART LEG PASSED: 28/28 checks
```

## What this leg PROVED, and what it CORRECTED

Proved (OBSERVED): on a **stock** trial install, a durable non-anchor Team root survives a real
restart as a LIVE Leader with the full tool surface — the #826 symptom (`team.listRoots` with no
accounting + `prepareOrdinaryOpen` arming a permit for a dead root → plain-agent mount) does not
occur post-fix.

Corrected (this is why the leg had to be a real host): the first implementation compared the durable
generation to `config.generation` for **equality** and recorded the healthy handoff root COLD
(`generation-mismatch`) on boot 2 — a real measurement of a false demotion on a stock install
(`RED-baseline-equality-generation-rule.log`, 2 failures). The durable generation ADVANCES with fact
appends; the resumed anchor is itself generation 3 under a generation-1 row. The shipped rule is the
**floor** rule: only a durable generation *below* the row floor is refused (`stale-generation`). The
`generation: 3` rows in `boot2-roots.json` are the live proof that the corrected rule is the right one.

Not measured here: the browser-visible COLD badge (client render path pinned by unit-level
parser/render + locale evidence only), and the real-model Alpha.6 case-leg hold (#829/#830/#831/#824
remain open).

## Files in this directory

`driver.log` (timeline), `run.log` (same, pre-copy), `checks.json` (machine-readable 28 checks),
`boot1.log` / `boot2.log` (host stdout), `boot1-shutdown.log` / `boot2-shutdown.log`,
`final-listeners.log` (empty = no listener), `boot2-roots.json` (two `live: true` rows, generation 3),
`durable-identity-before.json` / `-after.json` (byte-identical), `boot1-leader.json` /
`boot2-leader.json` (tool tables), `handoff.json`, `mock-requests.json`, `tool-scan-debug.json`,
`plugin-add.log`, `install-trial-profile.log`.
