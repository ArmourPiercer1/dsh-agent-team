# R133 — shipped Team presets (`team-standard` / `team-cordis`) — measured report

Round 133, worktree `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`), base HEAD `c5f862dd9`. Sole
writer. No upstream patch (CORE PATCH BUDGET = 0). Every boot used an isolated in-workspace
`DSH_HOME` (`tests/homes/*`) and the rc.5 port band `13000-13049`; **nothing touched :3080 or `~/.dsh`**.

## 1. What was shipped

Two new `@deepseek-ai/dsh-agent-preset` rows in the generated block of `cordis.patch.yml`:

| preset | base | order | removed rows | member roles |
| --- | --- | --- | --- | --- |
| `team-standard` (`preset-team-standard`) | host `standard` | 60 | `tool-subagent-control`, `tool-subagent`, `tool-subagent-fork`, `workflow-ptc`, `tool-workflow`, `tool-plugin-manager`, `tool-plugin-market` | implementer / reviewer / tester |
| `team-cordis` (`preset-team-cordis`) | host `cordis` | 61 | the same seven **+ `tool-cordis`** | plugin-author / composition-reviewer |

Each row's `config.plugins` is the pinned host base **minus** the rule's rows; the `delegation`
`cordis:group` disappears whole (every child was removed). The `persona` row is the only modified
row: base prefix preserved verbatim, wrapped in the Team prefix + suffix.

Single source of truth: `packages/runtime/src/plugin/vnext/team-preset-tools.mjs`
(`REASON_CODES`, `UNSUPPORTED_TOOL_ROWS`, `RETAINED_ROWS`, `TEAM_PRESET_SPECS`, derivation).
Pinned host bases: `packages/runtime/src/plugin/vnext/team-preset-bases.json` (rc.5 `standard` /
`cordis`, sha256 per file). Generator + drift gate: `scripts/gen-team-presets.mjs` (wired into
`build:composition` as `--check`). Doc: `docs/TEAM-PRESETS.md`.

Reason codes: `SIDE_CHANNEL` (delegation/agent-control outside the centre), `HOST_MUTATION`
(plugin install/remove/enable + marketplace), `PTC_UNSUPPORTED` (owner ruling 2026-11-24),
`HOST_INSPECTION_SIDE_CHANNEL` (`tool-cordis` — `cordisInspect` is not lane-governed by this plugin).

## 2. Live Member catalog — boot measurement

Driver: `tests/world-factory/drivers/r133-presets/run-boot.mjs`.
Host: **0.2.2-rc.5**, tree `tests/deepseek-harness-next`; shipped `dsh-agent-team/host` row;
scripted in-process mock (fixture; disclosed). Boots ran sequentially, each its own World/port/home.

| boot | kind | member tool count | removed names present in catalog | `subagent` call result |
| --- | --- | --- | --- | --- |
| `team-standard` | shipped preset | **41** | `[]` | typed `Error: unknown tool "subagent"` |
| `team-cordis` | shipped preset | **41** | `[]` | typed `Error: unknown tool "subagent"` |
| `standard` (host default) | **negative control** | **49** | `["subagent","subagent_fork","workflow"]` (+ `send_message`, `list_agents`, `wait_agent`, `plugin_manager`, `list_subagent_models`) | not called (would be dispatchable — the point of the control) |

Persona probe (the mounted preset's own text reaching the Member request): both Team boots
`teamPrefixFound=true` **and** `basePrefixFound=true`; the control boot is
`teamPrefixFound=false`, `basePrefixFound=true`. So the probe distinguishes the derived preset from
the host default rather than matching common prose.

Leader turn per boot: `team_delegate` on the `worker` template, `team.create` settled
(`createSettled: true`, 6 model requests); member request count 3 for Team boots (delegate envelope →
`subagent` attempt → final text). The `team.create` call waits for the plugin's `runtime-not-ready`
gate to flip (typed refusal, retried; never treated as a preset failure).

Member surface of the Team presets (41 names, raw JSON has the exact array): `ask_user_question`,
`bash`, `create_goal`, `edit`, `get_goal`, `glob`, `grep`, `job_kill`, `job_list`, `job_output`,
`present`, `read`, `read_image`, `schedule_*` (4), `skill`, `team_*` (14), `todo_write`,
`update_goal`, `web_fetch`, `web_search`, `working_directory`, `write`, plus the WorldFactory
fixtures `u5_canary` / `u6fs_probe` (instrumentation, **not** product paths).
The control's extra 8 names are exactly the removed rows' tools.

Raw evidence: `raw/boot-team-standard.json`, `raw/boot-team-cordis.json`, `raw/boot-standard.json`,
`raw/boots-summary.json`, host logs under `raw/logs/`. Every World home was deleted at teardown
(`homeDeleted=true`); no `13000-13049` listener remained after each run.

## 3. Static / collected checks

`node --test tests/world-factory/team-presets.test.mjs` — 10/10 pass:

| test | what it pins |
| --- | --- |
| `R133-RULE` | closed reason vocabulary; every entry carries a specific sentence |
| `R133-DERIVATION` | shipped row deep-equals rule+pin derivation, both presets |
| `R133-DERIVATION` (identity) | preset ids/orders/row ids distinct from every other preset row |
| `R133-DRIFT` | committed generated block equals generator output; hand edit detected |
| `R133-SURFACE` | no removed row id/name anywhere in shipped preset; work surface present |
| `R133-SURFACE-CONTROL` | the pinned **host bases still declare** every removed row (removal has a source) |
| `R133-SURFACE-POSITIVE` | every retained row names a plugin the pinned install provides |
| `R133-PIN` | pinned base rows still hash to their recorded sha256 (rc.5 tree) |
| `R133-TYPED-REFUSAL` | `subagent`/`subagent_fork`/`workflow`/`plugin_add`/`cordis_inspect_query` → typed `unknown tool` |
| `R133-RULE-COVERAGE` | no phantom rule entry absent from both bases |

## 4. Gates (measured at `a87b41199` + the probe-fix commit; logs in `raw/gate-*.log`)

| gate | result |
| --- | --- |
| `dispatch-tests --run --leg ute-vnext-a1` | 289 tests / 288 pass / **0 fail** / 1 skipped, exit 0, set `sha256:1f22964a…` (10 suites/files) |
| `test-catalog --max-uncollected 41 --max-excluded 7` | `tests=795`, uncollected 38, excluded 14, `refused=0 findings=0`, digest `sha256:0c719c1e…` |
| `ute-cut-closure --check` | `pass` `cut(0/148)` findings=0 |
| `ute-p0-assets --check` | `pass` `cut(148/148)` findings=0 |
| `docs-sync --check` | `docs=196 … findings=0 blocking=0` |
| `eb3-ci-required` | `pass workflows=11 findings=0` |
| `eb3-run-manifest` | `pass records=769 strict=0 incomplete=11 findings=0` |
| bound vitest `ci-integration` | `EB3-LAYER … verdict=PASS suites=15 files=15 passed=238 failed=0 clock_ms=30000` |
| UTE G1 nine-file argv | **89/89 pass**, exit 0 (legacy default; the same argv `census-runtime.yml` runs) |
| `ute-a1-window --check` | `pass red=0/0` |
| blueprint validator | `BLUEPRINT-VALIDATE ACCEPTED blueprintId=team.r133.presets revision=1 schemaVersion=3` (`raw/blueprint-r133.yaml`, the exact document the three boots used) |
| skill-contract test (`packages/testkit/test/round130-skill-contract.test.ts`) | 9/9 pass |
| `place-dist-glue` / `gen-team-presets --check` / `check-artifacts-committed` | 40 placements byte-identical / ok / OK 1955 files |
| `ci-pr-gate --full --census-captures 2` | see the settlement comment for the final HEAD (transcript in `dev/agent-workflow/evidence/a4-pr7/ci-gate/`) |

### 4.1 One gate-side correction this round (disclosed, not a relaxation)

The new presets **retain** `tool-pwsh` inside `cordis.patch.yml`, and the UTE G1 process probe
(`tests/ute-g1-process/probe-composition.mjs`) answered "does the shipped governed preset remove
`tool-pwsh`?" with a **whole-file** regex — so it started reporting `MOUNTED` and red `PROC-6`/`PROC-8`
(measured: 87/89). The probe now reads the row out of the `preset-a5sf-governed-member` block only.
That is the question the probe was always asking ("the SHIPPED governed preset"), and it is *narrower*
than the old test: a second preset can no longer hide a pwsh mount from this check. The probe output is
byte-identical to the committed `composition-probe.txt` (host-only `PROBE-PWSH binary=` line aside),
so the G1 evidence transcripts were re-verified, not re-recorded; the lane is back to 89/89.

## 5. Not done / deferred (explicit)

- **issue #827** (stock trial profile does not compose `@deepseek-ai/dsh-terminal`, so
  `a5sf-governed-member`'s `tool-bash-persistent` cannot bind): **not fixed in this round**. The two
  new presets avoid the failure mode by construction (no persistent-bash row, see
  `docs/TEAM-PRESETS.md` §1.2); the documented trial profile was **not** changed.
- Alpha.6/Officer is not an out-of-the-box capability (stock install writes no opt-in; no ask lane is
  produced today) — `docs/TRIAL-GUIDE.md` §4.2 / §8 items 2 and 5 were corrected in this round.
- `tool-cordis` is removed only from `team-cordis` (the `standard` base does not carry it).

## 6. Tag and install evidence (`v0.3.0-trial.5`)

`v0.3.0-trial.5` is an annotated tag on the shipped-content commit; `v0.3.0-trial.1`–`.4` were not
moved. The tag is consumed and measured in `dev/agent-workflow/evidence/r133-trial/`: rc.5 CLI install
**exit 0**, lock tarball = the tag peel, `--dump-config` carries both preset rows with `order: 60/61`
and every removed row absent, isolated boot on 3185 mounts `/team-remote` (`/` 401, SIGTERM exit 0,
port released), and `plugin remove` returns the profile to the two host bundles with **0**
`preset-team-` rows and a still-bootable home.

That directory's README also states what the install evidence does **not** claim: stock install still
cannot create a Member (#827 remains open; the documented trial profile was not changed).

### 6.1 Where the gates ran, and what changed after them

The `ci-pr-gate` transcript was recorded at `1b3cf3d72` (the last commit that touches shipped content
or tests). The commits after it are **the p4t6 booking file, the gate log itself, the trial-install
evidence and this log entry** — no product, plugin, doc or test change. The booking file is the
compensation the census leg demanded (`scanner counts 1338, ledger derives 0 + 1337`); with it the
p4t6 suite is 20/20 and the census identity set matches the published baseline in both captures.
