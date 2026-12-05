[dated settlement, 2026-12-04T08:20:00Z]

Settlement for the branch HEAD at posting time (round 133 — **two Team presets shipped with the plugin, and a trial tag that installs them**). Branch `vnext/a1-cut`, PR #822 **stays DRAFT** — no merge, no ready flip, no force-push, no non-topic push, no upstream source patched (**CORE PATCH BUDGET = 0**). Port `:3080` and its `~/.dsh` were never touched. Existing tags were not moved. This committed copy cannot name the covered head SHA (committing it is what moves the head); the POSTED comment names it on its first line.

The product/doc SHA is `ba0edb10a4f25f711989cad574a25b8a0e4e31be` = annotated tag **`v0.3.0-trial.5`** (tag object `86b7e733`, peel = that SHA, pushed). The tag deliberately stays on the shipped-content SHA because "install from the tag" must exist before its own install logs can be committed; `v0.3.0-trial.1`–`.4` object+peel are byte-for-byte unchanged.

## 1. What ships: two presets, derived from one closed table

`cordis.patch.yml` now inserts `preset-team-standard` (`order: 60`, base = host `standard`, 20 plugin rows) and `preset-team-cordis` (`order: 61`, base = host `cordis`, 19 rows). Both are **new** `@deepseek-ai/dsh-agent-preset` rows: they do not replace the host defaults (different ids, different `order`), and a Team row must select one via `memberPresetId` (root: `rootPresetId`) to use it. Each row's `config.plugins` is the pinned host base **minus** the rule's rows; the `delegation` `cordis:group` disappears whole because every child was removed; `persona` is the only modified row — base prefix byte-verbatim, wrapped in a Team prefix + suffix.

The rule, ids and reasons live in exactly one place: `packages/runtime/src/plugin/vnext/team-preset-tools.mjs` (`REASON_CODES`, `UNSUPPORTED_TOOL_ROWS`, `RETAINED_ROWS`, `TEAM_PRESET_SPECS`, `deriveTeamPresetPlugins`). Pinned base input: `packages/runtime/src/plugin/vnext/team-preset-bases.json` (rc.5 `standard` / `cordis`, per-file sha256). Generator + drift gate: `scripts/gen-team-presets.mjs` (`--check` wired into `build:composition`), so a hand edit or a re-pin without regeneration fails the build. Owner document: `docs/TEAM-PRESETS.md`, linked from `docs/TRIAL-GUIDE.md` and `README.md`.

| removed row | reason code | why |
| --- | --- | --- |
| `tool-subagent-control` | `SIDE_CHANNEL` | `send_message`/`interrupt_agent` reach an agent the TeamSession did not create; `list_agents` enumerates that other tree. The centre records none of the three. |
| `tool-subagent` | `SIDE_CHANNEL` | spawns a child agent the TeamSession never enumerates — no team row, no delegation record, no budget, no archive |
| `tool-subagent-fork` | `SIDE_CHANNEL` | copies the Member turn into a child the centre never sees |
| `workflow-ptc` | `PTC_UNSUPPORTED` | PTC/`run_code` closed for this generation by owner ruling (2026-11-24); removed rather than shipped as a guaranteed refusal |
| `tool-workflow` | `SIDE_CHANNEL` | fans work out to subagents from a script; neither children nor results pass the centre |
| `tool-plugin-manager` | `HOST_MUTATION` | install/remove/enable write the HOST profile — durable, invisible to a workspace lane |
| `tool-plugin-market` | `HOST_MUTATION` | the same host-profile write from a remote catalog, not a Team decision |
| `tool-cordis` | `HOST_INSPECTION_SIDE_CHANNEL` | `cordisInspect` is not lane-governed this plugin: live host service/event/slot state disclosed with no admission, denial or ledger row (removed from `team-cordis` only; the `standard` base does not carry it) |

This is a **removal**, not a policy: the row is not in the preset, so the tool is not in the catalog. Kept on purpose and stated as the retained work surface: `persona`, `agent-instructions`, `time-context`, `tool-bash`, `tool-pwsh`, `tool-fs`, `tool-fs-search`, `tool-jobs`, `tool-schedule`, `skill-filesystem`, `tool-skill`, `command-goal` + `tool-goal`, plan-mode, compaction, `tool-ask-user`, `tool-todo`, `tool-web`, `present`, `tool-office`, and the cordis skill-dir wiring.

## 2. Measured: the Member catalog, with controls

Three sequential boots against rc.5 `tests/deepseek-harness-next`, each its own world/port/home in the `13000-13049` band; scripted in-process mock (fixture, disclosed); driver `tests/world-factory/drivers/r133-presets/run-boot.mjs`.

| boot | member tool count | removed names in catalog | `subagent` call |
| --- | --- | --- | --- |
| `team-standard` | **41** | `[]` | typed `Error: unknown tool "subagent"` |
| `team-cordis` | **41** | `[]` | typed `Error: unknown tool "subagent"` |
| host default `standard` (**negative control**) | **49** | `["subagent","subagent_fork","workflow"]` (+ `send_message`, `list_agents`, `wait_agent`, plugin-manager tools) | not called — the control exists to show the names are reachable there |

Positive control: `team-standard` still exposes the work surface above (bash/fs/search/skill/`present`/goal/schedule). The typed refusal is the host's tool router answering, not a Team policy: even if a Member obtained such a name, there is no execution path.

## 3. The trial tag, consumed

`v0.3.0-trial.5` (annotated, object `86b7e733`, peel `ba0edb10a`) installed into an isolated in-workspace `DSH_HOME` through the rc.5 CLI: `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.5` → **exit 0** (32.6 s), pnpm lock tarball = `ba0edb10a` = the tag peel, installed identity `0.3.0-trial.5`. `--dump-config` exits 0 with empty stderr and carries both rows with `order: 60/61`; every removed row is absent (7 for `team-standard`, 8 for `team-cordis`), no retained row missing, persona prefix+suffix present. Isolated boot on **3185**: `/team-remote` MOUNTED, `/` → 401, SIGTERM → **exit 0**, port released. Rollback: `plugin remove` exit 0, bundles back to the two host bundles, module directory gone, `--dump-config` has **0** `preset-team-` rows, the same home still boots. Evidence: `dev/agent-workflow/evidence/r133-trial/`.

## 4. Gates at this HEAD

Note on placement: the `ci-pr-gate` transcript was recorded at `1b3cf3d72`; the commits after it are the p4t6 booking file, the gate log, the trial-install evidence and the log entry — no product, plugin, doc or test change. The booking is the compensation the census leg demanded (`scanner counts 1338, ledger derives 0 + 1337`); with it p4t6 is 20/20 and both census captures produce the published identity set.

| gate | result |
| --- | --- |
| `dispatch-tests --run --leg ute-vnext-a1` | 289 tests / 288 pass / 0 fail / 1 skipped |
| `test-catalog --max-uncollected 41 --max-excluded 7` | tests=795, UNCOLLECTED 38, EXCLUDED 14, refused=0, findings=0 |
| `ute-cut-closure --check` / `ute-p0-assets --check` | pass cut(0/148) / pass cut(148/148) |
| `docs-sync --check` | docs=196, findings=0, blocking=0 |
| `eb3-ci-required` / `eb3-run-manifest` | workflows=11 / records=769, strict=0, incomplete=11, findings=0 |
| bound vitest leg | 15 suites / 238 passed / 0 failed |
| UTE G1 argv | **89/89** |
| `ute-a1-window --check` | red=0/0 |
| blueprint validator | `ACCEPTED blueprintId=team.r133.presets revision=1 schemaVersion=3 contentHash=sha256:965909a5…` |
| skill-contract | 9/9 |
| `ci-pr-gate --full --census-captures 2` | **PASS 10/10** (298.4 s; 604f/7468l twice, identity set identical to the published baseline) |
| collected preset tests / p4t6 | 10/10 / 20/20 |

One gate-side correction, disclosed as a narrowing rather than a relaxation: the UTE G1 process probe asked "does the shipped governed preset remove `tool-pwsh`?" with a whole-file regex, so the new presets' **retained** `tool-pwsh` made it report `MOUNTED` and red `PROC-6`/`PROC-8` (87/89). The probe now reads `tool-pwsh` out of the `preset-a5sf-governed-member` block only — the question it was always asking — and its output is byte-identical to the committed transcript; G1 back to 89/89.

## 5. What this does not claim

- **#827 is not fixed.** A stock install still cannot create a Member: `a5sf-governed-member`'s `tool-bash-persistent` needs its `terminals` ancestor, and the profile does not compose `@deepseek-ai/dsh-terminal` at the root. The presets avoid the failure mode by construction (no persistent-bash row), but the documented trial profile was not changed and no stock install was shown creating a member and running a tool call.
- Alpha.6/Officer is **not** out-of-the-box: a stock install writes neither `alpha6ReviewRouting: true` nor an absolute `alpha6WakeIntentPath`. `docs/TRIAL-GUIDE.md` §4.2 and §8 items 2/5 said otherwise and were corrected this round to match the measurement.
- No real-model Alpha.6 routed-wake turn was run; no capability row, grade, `V@B` or matrix row moved; **no `PRODUCT-PROVEN` claim**; no release. PR #822 remains DRAFT.
- `CORE PATCH BUDGET = 0`: upstream untouched, no patch/vendoring, both pins pristine. Worktree is the sole writer; every `DSH_HOME`/store/port for these runs was inside the workspace; no non-topic push.

Evidence roots: `dev/agent-workflow/evidence/r133-presets/` (report, live boot raws, gate logs, blueprint) and `dev/agent-workflow/evidence/r133-trial/` (tag, install, dump-config, boot, rollback).
