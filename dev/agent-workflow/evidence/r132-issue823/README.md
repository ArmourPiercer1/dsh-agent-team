# issue #823 — boot hard failure is recoverable (round 132)

Isolated trial home only: `DSH_HOME=<worktree>/.artifacts/home-prefix823`, port **3187**.
No `~/.dsh`, no `:3080`. Host generations used: rc.5 CLI (`tests/deepseek-harness-next`),
`dsh-agent-team@v0.3.0-trial.4` for the PRE-FIX build (extracted with `git archive`, not
built or modified) and the WORKTREE build (`file:<worktree>`) for the FIXED build.

## The exact reported scenario

The same durable Team identity (`rootSessionId: team-root`, generation 1) and the same v5
blueprint (`trial-team@1`) carry `capabilities.builtinToolDeny` with seven names:

`subagent, subagent_fork, interrupt_agent, list_agents, send_message, lsp, pwsh`

For the rc.5 tool runtime the denyable surface is `globals ∪ inherited preset names`; three of
those names (`interrupt_agent`, `lsp`, `pwsh`) are not loaded, so the pre-fix
`tools.restrict({deny})` threw. The four others ARE global in this profile and stayed applied.

## Artifacts (what each proves)

| file | proof |
| --- | --- |
| `01-prefix-boot-failure.log` | **PRE-FIX** host on the persisted row: `bootstrap FAILED: Error: tools.restrict() names unknown global tools "interrupt_agent", "lsp", "pwsh"` — the whole row stops at `failed` |
| `02-prefix-remote-failure.log` | PRE-FIX wire answer: `catalog.list` still serves; `intent.probe` / `compatibility.get` answer the generic `runtime is not ready (state: failed)` — **no code, no detail, no cause** |
| `04-fixed-boot-degraded.log` | **FIXED** host, SAME home and SAME persisted bad row: boot COMPLETES, `/team-remote` MOUNTED, no `bootstrap FAILED` |
| `05-fixed-remote-probe.log` | the fixed wire answer: `intent.probe` on the bad revision is `BLOCKED_FATAL` with six `builtinToolDeny:<templateId>:<name>` rows carrying `TOOL_DENY_UNKNOWN_NAME` + `not loaded in this profile`; `compatibility.get` is `OPEN` (the durable row is usable, warning only) |
| `06-fixed-boot-repaired.log` | same home, repaired `trial-team@2` anchor: `issue #823 recovery: TeamSession 'team-root' was re-bound from trial-team@1 to ... trial-team@2` |
| `07-recovered-remote.log` | after recovery: `catalog.list` has revisions [1,2]; `intent.probe` at rev 2 is `OPEN`; `compatibility.get` serves |
| `12-durable-after-recovery.json` | the durable rows after recovery: TeamSession ref is `trial-team@2`, generation 2; member/binding rows preserved |
| `09-authoring-and-invalid-controls.log` | control (a): `validate-save --tool-surface` refuses with `TOOL_DENY_UNKNOWN_NAME`; without a surface refuses `TOOL_DENY_SURFACE_UNAVAILABLE`; control (d): a malformed blueprint is still `inspection-rejected`, never degraded |
| `10-denyable-control-b.log` | control (b): the real adapter still APPLIES a denyable name and unwinds the mask exactly once (`issue2-builtin-deny-focused`, `rc2-team-deny-least-privilege`: 21 passed) |
| `11-boot-failed-and-retry.log` | control (c): a failed boot answers `boot failed: TEAM_PLUGIN_CREATE_FAILED ...` (built dist modules), one bounded retry runs, and the next call is dispatched rather than refused as not-ready |
| `08-layers-tests.log` | the new collected suites for layers 1–4 (10 tests, all pass) |
| `prove-boot-failed.mjs`, `probe-remote.mjs`, `write-layer.sh` | re-runnable evidence scripts |

## How the fixed boot was produced

1. `git archive v0.3.0-trial.4 | tar -x -C .artifacts/prefix823`
2. rc.5 CLI `plugin --profile web add file:<prefix823>`; `write-layer.sh` wrote the bad v5 blueprint + row.
3. Boot on 3187 → `01`/`02` (pre-fix failure + generic readiness answer).
4. `plugin remove`; `plugin add file:<worktree>` (built dist).
5. Boot on 3187 with the SAME `storages/team_domain.json` → `04`/`05`.
6. `write-layer.sh` with the repaired `trial-team@2`, boot again → `06`/`07`.

## What this evidence is NOT

- No model turn; no governed Worker execution. The claim is boot/readiness/authoring behavior.
- No `PRODUCT-PROVEN`, no capability grade move, no tag change, no upstream patch.
- The pre-fix build is the published `v0.3.0-trial.4` dist, not a hand-edited copy.
