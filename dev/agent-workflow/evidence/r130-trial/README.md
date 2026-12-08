# R130 — TRIAL CANDIDATE evidence (`v0.3.0-trial.3`, RC-line declaration)

**Round 130, 2026-11-29.** This directory is the measured evidence for the owner-facing trial candidate
`v0.3.0-trial.3`: the tag shape, the in-isolation install of that tag through the **rc.5 CLI** (and the
resolution check on the **rc.2 CLI**), the composed-profile read, the non-3080 boot smoke, the SIGTERM
behaviour, and the rollback. It also carries the compatibility truth table measured on the **real
evaluators** of all three pinned host trees after the owner's RC-line ruling, the acceptance lines of the
two validator-clean blueprints, and the gate outputs.

The owner-facing document is `docs/TRIAL-GUIDE.md`. The release status surfaces are
`dev/agent-workflow/evidence/ute-a1/CANDIDATE-REPORT.md`, `OWNER-DECISIONS.md` (round-130 ruling) and
`RC5-TEST-MATRIX.md`.

**What this evidence is NOT.** It is not candidate acceptance, not `PRODUCT-PROVEN`, not a release record.
No grade, `V@B` or matrix row moved. It proves "installable, bootable, rollback-able from the pushed tag
through a real RC CLI in an isolated home", plus "the declaration admits exactly the RC line on the real
evaluators". The release protection rule is untouched.

## Environment (fixed for every run below)

| item | value |
| --- | --- |
| worktree | `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`), sole writer |
| trial `DSH_HOME` (rc.5) | `.artifacts/trial130-home` (**inside** the workspace; wiped before the run) |
| trial `DSH_HOME` (rc.2) | `.artifacts/trial130-home-rc2` (**inside** the workspace; wiped before the run) |
| CLI / host (rc.5) | `tests/deepseek-harness-next` — `0.2.2-rc.5`, invoked as `apps/cli/lib/bin.js` |
| CLI / host (rc.2) | `tests/deepseek-harness-test-use` — `0.2.0-rc.2`, invoked as `apps/cli/lib/bin.js` |
| pnpm store/cache | `XDG_DATA_HOME=$PWD/.artifacts/xdg-r130`, `XDG_CACHE_HOME=$PWD/.artifacts/xdg-cache-r130` (inside the workspace; the default store under `~` is not writable under the sandbox) |
| port | **3185** (never 3080; never `~/.dsh`) |
| node | v24.21.0 |

## Files

| file | what it measures |
| --- | --- |
| `00-tag.txt` | `v0.3.0-trial.3` is an **annotated** tag; `^{commit}` = `4616b64c96ebec42cfe1029139cd4ae15a2f863d` (tag object `85e90dd106b7669225dab722b20a11f6d3f1db0d`); remote `ls-remote` peel agrees; `v0.3.0-trial.1` (`c11ac09a…`) and `.2` (`173cce43…`) were **not moved** |
| `01-rc5-cli-install.log` | the owner command run through the **rc.5 CLI**: `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.3` → **exit 0** (28.5 s), dependency written, no compatibility refusal |
| `02-profile-identity.txt` | profile bundles (`dsh-base`, `dsh-web-app`, `dsh-agent-team`); installed identity **`0.3.0-trial.3`**; `engines.dsh` and the single distinct `@deepseek-ai/dsh` peer requirement both read `0.2.0-rc.2 \|\| 0.2.2-rc.5`; **18** dsh peers, one distinct requirement, engines == peer; lock resolves to `codeload…/tar.gz/4616b64c96…` — **lock-resolved commit == tag peeled commit** |
| `03-dump-config.yml` / `.err` / `-rows.txt` | `--profile web --dump-config`: Team rows composed (`dsh-agent-team/host`, `dsh-agent-team/web-transport`, `dsh-agent-team-client`), stderr empty |
| `04-boot-smoke.log` | boot on **3185**, `/` **401**, **2** bundled team skills registered **from the installed profile**, `/team-remote` **MOUNTED**, SIGTERM → **exit 0**, port free |
| `05-rollback.txt` | `plugin remove dsh-agent-team` exit 0: dependencies `{}`, bundles back to the two host bundles, `node_modules/dsh-agent-team` gone |
| `06-boot-after-rollback.log` | the rolled-back host still boots on 3185 (401, SIGTERM exit 0), **0** of OUR bundle rows in `--dump-config` |
| `07-ci-pr-gate-full.log` | `ci-pr-gate --full --census-captures 2` at the trial commit: **PASS 10/10** (`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 refused=0`) |
| `08-rc2-resolution.log` | the same tag installed through the **rc.2 CLI** → exit 0; profile identity `0.3.0-trial.3`, same two-generation engines/peer string, lock resolves to the **same tag peel** `4616b64c96…` |
| `09-dispatch-ute-vnext-a1.log` | the bound vitest leg `ute-vnext-a1`: 273 pass, 0 fail, 1 skipped |
| `10-gates.txt` | every round-130 gate with its verdict line and the exact limits; includes the disclosed, pre-existing `check-install-manifest` red (dist audit, not a round-130 gate) |
| `11-blueprint-acceptance.txt` | the real parser accepts both the shipped trial blueprint (v4) and the authoring skill's Leader+Worker+Officer example (v5), with hashes |
| `12-skill-example.yaml` | the example extracted from `.agents/skills/team-blueprint-authoring/SKILL.md` (the contract test proves it extracts and parses) |
| `truth-table.mjs` / `.json` / `.txt` | the REAL evaluators of the three pinned hosts × `0.2.0-rc.2 / 0.2.1 / 0.2.2-rc.5 / 0.2.2 / 0.2.3-alpha.3 / 0.2.3-alpha.4`. rc.2 and rc.5 admit **exactly** the declared pair; every other version is refused. The alpha.3 evaluator refuses **its own** version against this manifest (`REFUSED`, no exemption) — that refusal is the withdrawal of the claim, not a regression |

## The RC-line ruling as measured, not argued

The declaration is `0.2.0-rc.2 || 0.2.2-rc.5` in `engines.dsh` and in all 18 `@deepseek-ai/dsh*` peers
(byte-identical, `surfaceEquality: true` in `truth-table.json`). `0.2.3-alpha.3` remains pinned and
provisioned as **measurement-only** infrastructure: its host tree still evaluates manifests, but the
shipped manifest no longer admits it. Withdrawing a promise that the owner did not ask for is the
honest move; the product code is unchanged.

## Tag phase — the owner's exact command

- `git rev-parse v0.3.0-trial.3^{commit}` = **`4616b64c96ebec42cfe1029139cd4ae15a2f863d`**; annotated tag
  object `85e90dd106b7669225dab722b20a11f6d3f1db0d`; remote peel agrees.
- `v0.3.0-trial.1` / `v0.3.0-trial.2` were **not moved**.
- The lock in both installed profiles resolves `dsh-agent-team` to
  `https://codeload.github.com/ArmourPiercer1/dsh-agent-team/tar.gz/4616b64c96…` — the **tag peel** — and
  that install boots.

## Relationship to the tag commit

The tag is annotated on the product/test/documentation commit `4616b64c9` (the tree the gate battery and
the `ci-pr-gate --full` PASS were taken on). This evidence directory was committed immediately **after**
the tag, because the install it records needs the tag to exist on the remote first. The tracked tree at
the tag and at the evidence commit is identical except for this directory and the session-log/settlement
appends.

## Disclosures

1. The trial homes live under `.artifacts/` (gitignored); nothing was built or patched inside a profile —
   the tarball ships committed `dist`.
2. `pnpm` printed its standing `Issues with peer dependencies found` warning for the profile; the installed
   identity shows the Team peer requirement is the RC-line enumeration and the installation was not refused.
3. Two environment transient failures are recorded, not hidden: the first `git push` and the first rc.2
   install both hit the intermittent `GnuTLS, handshake failed` error; both succeeded on retry, and the
   rc.2 log contains the successful attempt only (the earlier failure is described here).
4. The `ci-pr-gate` install leg needs a writable pnpm store; see `10-gates.txt`. Under the sandbox the
   default store is read-only, which produced two `ERR_SQLITE_ERROR` failures of that leg before the
   workspace-store run passed all ten.
5. After rollback, `--dump-config` still contains the **host's own** plugin row
   `- id: agent-team / name: '@deepseek-ai/dsh-agent-team'` (from `@deepseek-ai/dsh-base`). It is upstream,
   present before install, and is not this bundle's row; OUR rows are zero.
6. Nothing here touches `:3080` or `~/.dsh`; the only listening port in this evidence is **3185**, and the
   stable development instance on 3080 was observed but never contacted or killed.
