# R129 — TRIAL CANDIDATE evidence (`v0.3.0-trial.2`, third pinned host `0.2.3-alpha.3`)

**Round 129, 2026-12-03.** This directory is the measured evidence for the owner-facing trial candidate
`v0.3.0-trial.2`: the tag shape, the in-isolation install of that tag through the **rc.5 CLI**, the
composed-profile read, the non-3080 boot smoke, and the rollback. The owner-facing document is
`docs/TRIAL-GUIDE.md`; the release status surfaces are
`dev/agent-workflow/evidence/ute-a1/CANDIDATE-REPORT.md` and
`dev/agent-workflow/evidence/ute-a1/RC5-TEST-MATRIX.md`; the new-generation adaptation itself is measured
in `dev/agent-workflow/evidence/host-alpha-round129/`.

**What this evidence is NOT.** It is not candidate acceptance, not `PRODUCT-PROVEN`, not a release record.
No grade, `V@B` or matrix row moved. It proves "installable, bootable, rollback-able from the pushed tag
through a real rc.5 CLI in an isolated home". The release protection rule is untouched.

## Environment (fixed for every run below)

| item | value |
| --- | --- |
| worktree | `.worktrees/vnext-a1-cut` (branch `vnext/a1-cut`), sole writer |
| trial `DSH_HOME` | `.artifacts/trial129-home` (**inside** the workspace; wiped before every phase) |
| CLI / host | `tests/deepseek-harness-next` — `0.2.2-rc.5`, invoked as `apps/cli/lib/bin.js` |
| pnpm store/cache | `.artifacts/trial129-store`, `.artifacts/trial129-cache` (in-workspace; `HOME` is read-only here) |
| port | **3185** (never 3080; never `~/.dsh`) |
| node | v24.21.0 |

## Files

| file | what it measures |
| --- | --- |
| `00-tag.txt` | `v0.3.0-trial.2` is an **annotated** tag; `^{commit}` = `173cce43dc576a8f53213785f906f8adfb66b0cf` (annotated object `cbf9022543ffe9a3c51834369d1f79412baa2a82`; remote `ls-remote` peel agrees) |
| `01-rc5-cli-install.log` | the owner command run through the **rc.5 CLI**: `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.2` → **exit 0** (27.8 s), dependency written, no compatibility refusal |
| `02-profile-identity.txt` | profile `package.json` bundles (`@deepseek-ai/dsh-base`, `dsh-web-app`, `dsh-agent-team`); installed identity **`0.3.0-trial.2`**; `engines.dsh` and the single distinct `@deepseek-ai/dsh` peer requirement both read `0.2.0-rc.2 \|\| 0.2.2-rc.5 \|\| 0.2.3-alpha.3`; lock resolves to `codeload…/tar.gz/173cce43dc…` — **lock-resolved commit == tag peeled commit** |
| `03-dump-config.yml` / `.err` / `-rows.txt` | `--profile web --dump-config`: both Team bundle rows composed (`dsh-agent-team/host`, `dsh-agent-team/web-transport`), stderr empty |
| `04-boot-smoke.log` | boot line on **3185**, `/` **401**, **2** bundled team skills registered, `/team-remote` **MOUNTED**, SIGTERM → exit 0, process gone |
| `05-rollback.txt` | `plugin remove dsh-agent-team` exit 0: dependency gone, `dsh.profile.bundles` back to the two host bundles, **0** Team bundle rows in `--dump-config` |
| `06-boot-after-rollback.log` | the rolled-back host still boots on 3185 (401 on `/`, SIGTERM → exit 0) |
| `07-ci-pr-gate-full.log` | `ci-pr-gate --full --census-captures 2` at the trial commit: **PASS 10/10** (`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 refused=0`), census captured twice with identical identity sets |
| `08-truth-table.json` + `.mjs` | the REAL evaluators of all three pinned hosts × runtime candidates `0.2.1 / 0.2.2 / 0.2.2-rc.5 / 0.2.3-alpha.3 / 0.2.3-alpha.4 / 0.2.0-rc.2`: the shipped declaration admits **exactly** the three pinned versions and rejects `0.2.1`, `0.2.2`, `0.2.3-alpha.4` on every evaluator; the pinned three are admitted on every evaluator |

## Tag phase — the owner's exact command

- `git rev-parse v0.3.0-trial.2^{commit}` = **`173cce43dc576a8f53213785f906f8adfb66b0cf`**; annotated
  tag object `cbf9022543ffe9a3c51834369d1f79412baa2a82`; remote peel agrees.
- `v0.3.0-trial.1` was **not moved** (`git rev-parse 'v0.3.0-trial.1^{commit}'` still
  `c11ac09a3c74a8e9452ca6a9adf817511c5d07e9`).
- The lock in the installed profile resolves `dsh-agent-team` to
  `https://codeload.github.com/ArmourPiercer1/dsh-agent-team/tar.gz/173cce43dc576a8f53213785f906f8adfb66b0cf`
  — the **tag peel** — and that install boots.

## Relationship to the tag commit

The tag is annotated on the product/test commit `173cce43d` (the tree all measurements and the
`ci-pr-gate --full` PASS were taken on). This evidence directory was committed immediately **after** the
tag, because the install it records needs the tag to exist on the remote first. The tracked product tree at
the tag and at the evidence commit is identical except for this directory, `RC5-TEST-MATRIX.md`'s banner,
`SESSION_ROUTER_LOG.md`'s append, and the settlement comment.

## Disclosures

1. The trial home is `.artifacts/trial129-home`; `packages/client/dist` for the trial's tarball is the
   committed dist (the tarball ships committed `dist`, and the install above fetched it from GitHub —
   nothing was built or patched inside the profile).
2. `pnpm` printed its standing `Issues with peer dependencies found` warning for the profile; the
   installed identity above shows the Team peer requirement is the three-generation enumeration and the
   installation was not refused.
3. Nothing here touches `:3080` or `~/.dsh`; the only listening port in this evidence is **3185**.
