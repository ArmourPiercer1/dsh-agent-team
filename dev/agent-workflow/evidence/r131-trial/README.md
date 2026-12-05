# R131 — TRIAL `v0.3.0-trial.4`, blueprint versions, and the Alpha.6 trial blueprint

**Round 131, 2026-12-03.** This directory is the measured evidence for `v0.3.0-trial.4` and for the
two fixes it carries:

1. **One blueprint-version answer.** The docs/skills no longer present v4 and v5 as coexisting "current"
   versions. `docs/BLUEPRINT-VERSIONS.md` is the single source of truth; the authoring skill, TRIAL-GUIDE,
   README, `docs/blueprint-authoring.md`, STATUS and CANDIDATE-REPORT point at it.
2. **The shipped trial blueprint exercises the real approval chain.** `docs/trial/trial-team.v4.yaml`
   became `docs/trial/trial-team.v5.yaml`: `schemaVersion: 5` with an ENABLED `reviewRouting` block whose
   reviewer is the Officer. A v4 document cannot express the family at all.

The owner-facing document is `docs/TRIAL-GUIDE.md`. The status surfaces are
`dev/agent-workflow/evidence/ute-a1/CANDIDATE-REPORT.md` and `docs/STATUS.md`. This is **not**
candidate acceptance, not `PRODUCT-PROVEN`, not a release record: no grade, `V@B` or matrix row moved,
PR #822 stays DRAFT, and the release protection rule is untouched.

## Environment (fixed for the runs below)

| item | value |
| --- | --- |
| worktree | `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`), sole writer |
| commit measured | **`ab66bd24f0ad0fe53c6141b1fa54a62a6763b641`** = `v0.3.0-trial.4^{commit}` (tag object `b99263b0`) |
| trial `DSH_HOME` | `.artifacts/trial131-home` (**inside** the workspace, wiped before the run) |
| CLI / host | `tests/deepseek-harness-next` — `0.2.2-rc.5`, invoked as `apps/cli/lib/bin.js` |
| pnpm store/cache | `XDG_DATA_HOME=$PWD/.artifacts/xdg-r131`, `XDG_CACHE_HOME=$PWD/.artifacts/xdg-cache-r131` (inside the workspace; the default store under `~` is not writable under the sandbox) |
| port | **3185** (never 3080; never `~/.dsh`) |
| node | v24.21.0 |

## The version facts this evidence rests on

`11-version-facts.txt` is the `grep -n` transcript. The decisive lines:

- `packages/domain/blueprint/src/schema.ts:95` — `SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS = [3, 4, 5]`
  (the run set; it accepts ANY ONE of those versions, **per document**);
- `packages/domain/blueprint/src/validate.ts:1691` — the production `parseBlueprint()` entry; v4 dispatch
  at `:1344`, v5 at `:1356`;
- `packages/domain/blueprint/src/validate.ts:1490-1491` — v3+ requires BOTH authority envelopes;
- `packages/domain/blueprint/src/blueprint-v4.ts:60,87` — the two optional v4 families
  (`toolBindings`, `memberIoCeilings`);
- `packages/domain/blueprint/src/blueprint-v5.ts:41,53` — the v5 stamp and the closed `reviewRouting`
  field list;
- `packages/runtime/src/plugin/vnext/centre-config.ts:64-70` — `alpha6RoutingAuthored` requires
  `schemaVersion === 5` AND `reviewRouting.enabled === true`;
- `packages/runtime/src/plugin/vnext/centre-config.ts:91-118` — `alpha6EnablementRefusal`; a row that
  opts in without an authored enabled v5 policy is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED`;
- `packages/runtime/src/plugin/vnext/root.ts:2508` — the boot-time call site.

## Files

| file | what it measures |
| --- | --- |
| `00-tag.txt` | `v0.3.0-trial.4` is an **annotated** tag (object `b99263b0`), peel `ab66bd24f` = the commit measured here; remote `ls-remote` agrees; `v0.3.0-trial.1/.2/.3` object+peel are byte-for-byte the round-130 values (not moved) |
| `01-rc5-cli-install.log` | `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.4` through the **rc.5 CLI** → **exit 0** (33.4 s), dependency written, no compatibility refusal |
| `02-profile-identity.txt` | installed identity **`0.3.0-trial.4`**; `engines.dsh` and the single distinct 18-peer requirement both read `0.2.0-rc.2 \|\| 0.2.2-rc.5`; lock tarball resolves to **`ab66bd24f…` = the tag peel**; three bundles registered |
| `03-dump-config-rows.txt` | `--dump-config`: the Team rows compose (`dsh-agent-team/host`, `web-transport`, `dsh-agent-team-client`), stderr empty |
| `08-trial-profile-install.log` | the governed trial layer + the **v5** blueprint written into the isolated home (`install-trial-profile.sh`, `@WORKSPACE@` substituted) |
| `04-boot-smoke.log` | governed boot on **3185** with the v5 blueprint: `/` 401, 2 bundled skills registered from the installed profile, `/team-remote` MOUNTED, `catalog.list` returns `trial-team` at **`schemaVersion: 5`**, `migrationState: "current"`, SIGTERM → **exit 0**, port free |
| `05-alpha6-enabled-boot.log` | the **Alpha.6 opt-in boot**: the same row plus `alpha6ReviewRouting: true` and an ABSOLUTE `alpha6WakeIntentPath`. The host **started and served `/team-remote`** — the boot-time coherence rule did not refuse (a missing/disabled authored policy would have thrown `TEAM_PLUGIN_CONFIG_INVALID` with `ADMISSION_ALPHA6_ROUTING_REQUIRED` at `root.ts:2508`); catalog still serves the v5 document; SIGTERM exit 0 |
| `09-blueprint-acceptance.txt` | the production entry (`scripts/blueprint-validate.mjs` → `parseBlueprint`) ACCEPTS the shipped file: `schemaVersion=5`, contentHash `sha256:1dcb56cf…`, exit 0 |
| `10-runtime-alpha6.txt` | the **same runtime functions** called with the parsed document: `alpha6RoutingAuthored(v5) = true`; `alpha6EnablementRefusal(v5, coherent row) = undefined` (= enabled). Negative control: the identical document stamped v4 with `reviewRouting` removed → `false` and `ADMISSION_ALPHA6_ROUTING_REQUIRED` |
| `06-rollback.txt` | `plugin remove dsh-agent-team` exit 0: dependencies `{}`, bundles back to the two host bundles, `node_modules/dsh-agent-team` gone |
| `07-boot-after-rollback.log` | after removing the generated layer: `--dump-config` has **0** of our rows, the host still boots on 3185 (401, SIGTERM exit 0), port free |
| `11-version-facts.txt` | the `grep -n` transcript of every code fact above |
| `12-gates.txt` | every round-131 gate output |
| `13-ci-pr-gate.log` | `ci-pr-gate --full --census-captures 2`: **`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10`** (307.5 s; census 602f/7457l twice, identity sets identical to the published baseline) |
| `prove-alpha6.mjs` | the re-runnable script behind `10-runtime-alpha6.txt` (production parser + the real `centre-config` functions; no mock grammar) |

## What this evidence is NOT

- **No real Alpha.6 routed-wake model turn.** The host boots with the opt-in enabled, and the shipped
  blueprint is proven to satisfy the coherence rule; no real model was asked to produce a routing
  decision and no wake was delivered to an Officer session. The real-model gap is the candidate's
  standing `ENV-LIMITED` item, not a round-131 claim.
- **No capability grade moved.** No `PRODUCT-PROVEN`, no `V@B`, no `CANDIDATE-C2`; PR #822 remains
  DRAFT; the version gate has not run at a frozen candidate SHA.
- **No full trial of the governed Member realm** (a Worker doing work under the ceiling): the boot smoke
  proves the row composes and the catalog serves the v5 document; §8 of TRIAL-GUIDE.md remains the
  manual procedure.
- **The `--dump-config` install surface** was exercised on the standard profile; the governed layer's
  own composition is proven by the actual boot, which is stronger.
