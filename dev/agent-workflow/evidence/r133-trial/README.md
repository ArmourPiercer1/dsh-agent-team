# R133 — TRIAL `v0.3.0-trial.5`: the two shipped Team presets, consumed through the tag

**Round 133, 2026-12-04.** This directory is the measured evidence that a user who installs
`github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.5` gets **both shipped Team presets** in the composed
profile — `preset-team-standard` (`order: 60`) and `preset-team-cordis` (`order: 61`) — and that removing
the plugin puts the profile back.

The presets themselves, their removed rows and per-row reasons are `docs/TEAM-PRESETS.md`; the live
Member catalog measurement (real boot, removed tools absent, typed unknown-tool refusal, host-base
negative control) is `dev/agent-workflow/evidence/r133-presets/`. This is **not** candidate acceptance,
not `PRODUCT-PROVEN`, not a release: no grade, `V@B` or matrix row moved, PR #822 stays DRAFT.

## Environment (fixed for the runs below)

| item | value |
| --- | --- |
| worktree | `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`), sole writer |
| commit measured | **`ba0edb10a4f25f711989cad574a25b8a0e4e31be`** = `v0.3.0-trial.5^{commit}` (tag object `86b7e733`) |
| trial `DSH_HOME` | `.artifacts/trial133-home` (**inside** the workspace, wiped before the run) |
| CLI / host | `tests/deepseek-harness-next` — `0.2.2-rc.5`, invoked as `apps/cli/lib/bin.js` |
| pnpm store/cache | `XDG_DATA_HOME=$PWD/.artifacts/xdg-r131`, `XDG_CACHE_HOME=$PWD/.artifacts/xdg-cache-r131` (inside the workspace; the default store under `~` is not writable under the sandbox) |
| port | **3185** (never 3080; never `~/.dsh`) |
| node | v24.21.0 |

## Files

| file | what it measures |
| --- | --- |
| `00-tag.txt` | `v0.3.0-trial.5` is an **annotated** tag (object `86b7e733`), peel `ba0edb10a` = the commit measured here; remote `ls-remote` agrees; `v0.3.0-trial.1/.2/.3/.4` object+peel are byte-for-byte the earlier-round values (not moved) |
| `01-rc5-cli-install.log` | `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.5` through the **rc.5 CLI** → **exit 0** (32.6 s), dependency written, no compatibility refusal |
| `02-profile-identity.txt` | installed identity **`0.3.0-trial.5`**; `engines.dsh` and the single distinct peer requirement both read `0.2.0-rc.2 \|\| 0.2.2-rc.5`; pnpm lock resolves the tarball to **`ba0edb10a…` = the tag peel**; bundle patch `./cordis.patch.yml`; two `preset-team-` rows in the installed artifact |
| `03-dump-config-rows.txt` | `--dump-config` (exit 0, empty stderr): both preset rows compose with their `order` (60/61); **every row the rule removes is absent** (7 for `team-standard`, 8 for `team-cordis` including `tool-cordis`); no retained row is missing; persona carries the Team prefix + suffix; Team rows (`dsh-agent-team/host`, transport, client) compose |
| `04-boot-smoke.log` | governed boot on **3185** with the installed profile: 2 bundled skills registered from the installed package, `/team-remote` **MOUNTED**, `/` → 401, SIGTERM → **exit 0**, port free afterwards |
| `05-rollback.txt` | `plugin --profile web remove dsh-agent-team` → **exit 0**; dependencies gone, bundles back to the two host bundles, module directory gone; `--dump-config` after rollback carries **0** `preset-team-` rows |
| `06-boot-after-rollback.log` | the same home still boots without the plugin (`/` 401, SIGTERM exit 0, port free) |

## What this proves, and what it does not

Proved here: the tag's content is what pnpm installs (`ba0edb10a`), the composed profile carries both
preset rows with the derived `config.plugins`, and the plugin's removal is clean.

Proved elsewhere (`r133-presets/`): selecting `team-standard`/`team-cordis` for a governed Member yields a
41-tool catalog with the removed names absent, a typed `unknown tool "subagent"` refusal, and a host-`standard`
negative control that still shows 49 tools including `subagent`/`subagent_fork`/`workflow`.

Not proved, and deliberately not claimed: **#827 is not fixed.** A stock install still cannot create a
member until `@deepseek-ai/dsh-terminal` is composed at the profile root (`tool-bash-persistent` needs its
`terminals` ancestor). These presets make the capability set correct for a governed Member; they do not
repair that composition gap.
