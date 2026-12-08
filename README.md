# dsh-agent-team

Authoritative repository of the **DSH Agent Team** plugin set.

**Positioning.** This repo implements DSH Team-mode as an external plugin over the
*public* DSH surface only. **R1–R3** (2026-12-09; the earlier slogan
`CORE PATCH BUDGET = 0` is retired): the host tree is never written, no upstream
source modification, no private/internal API imports, no `patch-package` /
`pnpm patch` / postinstall rewrites, no vendored modified upstream copies, no Team
patches applied to the host tree; every wholesale fork of an upstream plugin is
registered in `dev/engineering/forked-upstream-plugins.yaml` with an exit
condition. Team control-plane facts are never carried as DSH SessionEvents.

The legacy fork (frozen at tag `legacy-agent-team-pre-vnext`) is a *read-only
reference* for behavior and provenance — see `docs/migration/` — and is **not a
dependency** of any package in this repo.

## Design documentation

Why the product behaves the way it does lives in [`docs/design/`](docs/design/README.md) — 21 篇正文
plus an index and a writing contract (`CANON.md`). It carries the per-topic decision register (`04`, the
only volume that records a decision date per row) and the delivery/release chapter (`12`) besides the
authority rule and the design generations, the constraints as written (including the ones no checker can grade), the product
behaviours (blueprint language and its two envelope families, the L0–L4 permission layers,
blueprint-time permission computation, the single-call admission point, lifecycle and control, the
execution plane, persistence and authority, remote/UI, the host seams), and a status cross-check of
every design claim against this tree. Reading order and the evidence discipline are in the index. It
**is the authoritative design set** (owner ruling, 2026-12-09): a design decision's authority lives
here, not in any `docs/plans/**` document. The governing rule is **last decision wins per topic** — a
document calling itself "frozen" is not an exception, and the four 20260829 documents in
`docs/plans/finished/` are historical baseline and evidence, not the current authority. Full procedure
(what counts as a repeal, same-day tie-breaks, the OPEN escalation path) is in `AGENTS.md` §文档权威序.

## 9-package layout (frozen)

The TaskDoc §11 package-boundary rule freezes this layout; a 10th production package
must not be created without a separate architecture decision.

| Package | Responsibility (one line) |
|---|---|
| `packages/contracts` | Frozen cross-package contract vocabulary: TeamBlueprint / TeamSession / MemberInstance record shapes and payload DTOs with `templateId` / `instanceId` addressing. |
| `packages/domain` | Pure domain logic: Blueprint completeness validation (exactly one complete LeaderTemplate), policy / quota / compatibility / admission rules — no I/O, no DSH imports. |
| `packages/storage` | TeamDomain — the Team-owned durable sidecar and the **sole persistent control-plane authority**, built over the public DSH StorageDomain seam. |
| `packages/runtime` | Runtime orchestration: Binder / Activation / Projection, MemberInstance lifecycle, and the host half of the dsh-agent-team Cordis plugin. |
| `packages/tools` | Model-callable team tools (roster, progress, messaging) redesigned against the contracts; state flows through TeamDomain, never SessionEvent writes. |
| `packages/remote` | Team remote: durable, replayable projection feeds for external consumers and the Web UI. |
| `packages/client` | Browser half: dsh-agent-team Cordis client plugin and Team UI, on the public client surface only. |
| `packages/legacy` | Frozen legacy session inspection: the read-only `session-reader` (legacy Team session files → inspection facts), built separately into the runtime dist mirror (`tsconfig.build.json`, noCheck) and loaded unconditionally by the host at plugin apply (fail-closed `TEAM_PLUGIN_GLUE_UNAVAILABLE`). No other legacy code lives here; Team mode never depends on legacy team logic (see `docs/migration`). |
| `packages/testkit` | Test infrastructure: fault-injection / restart fixtures, golden fixtures, shared assertions — never imported by production packages. |

## Object model (summary)

Details live in the frozen Detailed Architecture doc (`docs/plans/finished/DSH_Agent_Team_vNext_Detailed_Architecture_20260829.md`, tracked) — this section is a pointer summary, not the authority:

- A **TeamBlueprint** must contain **exactly one complete LeaderTemplate** (plus member
  templates / policy / quota definitions); a blueprint that only defines teammates is
  structurally invalid.
- A **TeamBlueprint** document is versioned and closed-world. **One document declares
  exactly one `schemaVersion`; the grammars are nested supersets — v5 ⊃ v4 ⊃ v3 — never
  coexisting versions.** The parser run set is **`[3, 4, 5]`**
  (`packages/domain/blueprint/src/schema.ts:95`), the **recommended version for new
  documents is `5`**, and `3`/`4` are accepted legacy. The ONE authoritative table (what
  each version adds, who accepts it, runtime consequences, example files) is
  [`docs/BLUEPRINT-VERSIONS.md`](docs/BLUEPRINT-VERSIONS.md) — this bullet is a pointer,
  not a second table. **DOCUMENT FACE, NOT EFFECT FACE**: a v4/v5 document parses,
  freezes, hash-binds and runs as a document (live-host leg 14/14,
  `dev/agent-workflow/evidence/alpha5/v4-flip/`), while the v4-introduced
  `toolBindings` lanes are not executed — dispatch fail-closes at the Tool Binding
  verification gate, the same-stroke M-3 envelope Scope tables are
  GRAMMAR-not-ACCEPTANCE (zero new rung), and the verified-effect feed is a later route.
  v1/v2 stay defined-but-retired (discoverable with identity, refused as
  operator-owns-the-migration).
- A blueprint revision instantiates a **TeamSession** with `id = RootSessionId` (no
  separate Team UUID; 0-or-1 TeamSession per root session) bound to an immutable
  blueprint snapshot.
- **TeamDomain** is the sole persistent control-plane authority: a Team-owned durable
  sidecar store. There are **no Team SessionEvents** — team facts never flow through
  the DSH SessionEvent vocabulary.
- A **MemberInstance**'s runtime identity is the pair `(rootSessionId, instanceId)`;
  `templateId` / `label` are not identity.
- An **AgentPreset** whose effective persona is `complete: true` is a structural
  **FATAL** for Team (no "continue anyway").
- Member lifecycle: `CREATED / RUNNING / SETTLED / ARCHIVED / DISPOSED`;
  **Restore = ARCHIVED → SETTLED** — it restores durable availability only: it does not
  resume the Agent, start a turn, or call a model. New work re-enters RUNNING.

## Release status

- **CURRENT (2026-12-09, owner merge ruling): the trial line is promoted onto `master`, which is
  now the base for all later development.** `master` had been **599 commits behind** `vnext/a1-cut`
  and **0 ahead** (its tip *was* the merge base), so the promoted **content** is exactly a
  fast-forward of the trial line. `master` is protected — required `pr-gate` / `ci-required` /
  `pr-settlement-gate`, `enforce_admins` — so the landing goes through **PR #888** instead of a
  direct push, and it is recorded as a **merge commit**: that merge commit's tree is byte-identical
  to the fast-forward it stands for, **no commit was rewritten**, and nothing was force-pushed. The
  promoted tree carries every commit `v0.3.0-trial.50` (annotated tag object
  `4b313cb34`, peel `a262adee0`) contains, plus what landed after it on the same line and nothing
  else — the 21-file `docs/design/` set, the 12-leg merge gate (new `eb3-governance` leg), the
  temporary-marker census gate with its vocabulary doctrine, comment normalisation across
  `packages/**`, and the rebuilt install-surface mirrors that normalisation forced. **The promotion
  itself changes no product behaviour.** `vnext/a1-cut` stays the integration branch that receives
  gated work; `stable` is untouched. `.50` did **not** move: it is still the trial a user installs,
  and this made no tag and no release. Review happened on **PR #888**; PR #822 — the earlier draft
  bridge of the same head to the same base — was **closed as superseded** (a second open PR on the
  same head makes the required check contexts ambiguous in the merge gate); it is reopenable and
  nothing was deleted.
- **Current RC baseline:** `0.1.0-rc.1` (`origin/stable` @ `b0e5aeb4`, unchanged) — still the latest RC baseline; no RC tag newer than it exists (the `v0.1.6` tag is explicitly an **internal trial build**, not an RC). This baseline freezes the manually tested and Playwright-validated Team-mode product as the baseline for future work. **Current trial candidate:** `v0.3.0-trial.50` (round 219) — a trial, not a release.
- **Superseded (2026-12-08 by the CURRENT bullet above) — master before the trial-line promotion:**
  `0.1.1-alpha.2` (all 9 packages) at master @
  `2b86ee42` (2026-10-07 verified = origin/master; = Alpha.3 permission series
  PR #57–#61 + DSH 0.2.0-rc.2 host-upgrade PR #62, both fully merged) — the pre-Alpha.3 refactor
  series (PR-0 #37 + A #38 + B #39 + C #40 + D #41 + E #42 + w1a #43 + F15 #44 +
  F #45) is fully merged on master via series-closure merge `533dfcbb`
  (2026-09-30) + bookkeeping `5e1832a3` + skill sync `31ad828d`. Host pin
  `@deepseek-ai/dsh@0.2.0-rc.2` (root `peerDependencies`; moved from `0.1.7-rc.1`
  in the 2026-10-03 host upgrade round). `0.1.1-alpha.1`
  (frozen 2026-09-11) is superseded.
  **Superseded (2026-10-07):** the "master @ `31ad828d`" pointer above is history —
  Alpha.3 permission PR #57 `9e2ac40d` / #58 `8525b951` / #59 `d8953d6a` /
  #60 `940cd841` / #61 `6b2f401b` and the host-upgrade PR #62 `2b86ee42` landed
  after it. Per-round pointers are no longer maintained in this file: the sole
  sources are `dev/agent-workflow/graph.yaml` + `SESSION_ROUTER_LOG.md`
  (snapshot: `docs/STATUS.md`).
  **Superseded (2026-10-01 handoff closure):** the 2026-09-28 lines "master @
  `e22c659a`" and "Open PR = **PR #22**" — PR #22 is CLOSED as superseded
  (plan §8.6; the persona kind-matching semantics re-landed inside PR-E #42 of
  the pre-alpha3 series), and the series-closure merges moved master to
  `31ad828d`. **Superseded (2026-10-01 07:07Z):** master has since advanced via
  three user-authorized single-HEAD merges — #47 (E+G) → merge commit
  `2bfbca12c0b4b7260e8bc9b5b05cd339189c74e4` (06:24Z), then #46 (A) → merge commit
  `8e18819c4e589f685b99a86769251565ee4fc7ec` (07:07Z), then #48 (I+J) → merge commit
  `621fdba1f9feaf7dc192f8c8e89e2b9c848881b7` (08:07Z, = origin/master); each
  prechecked (head/base unchanged, MERGEABLE/CLEAN) + expectedHeadOid-guarded with
  reviewed-commit inclusion verified (15/15 for #48). Open work as of 2026-10-01:
  three fix lines (#47/#46/#48 MERGED; #49 B/C/D/H final batch in flight [external residual P2 + bounded C matrix + seriality + sync onto 621fdba1]; F = PR #50, external confirmed 1 residual P1 [first-mount pending window] — repro+fix in flight, then sync onto 621fdba1
  HEADs under final-HEAD review) + the unpublished F fix branch
  (`fix/mcp-target-materialization`) for the independently confirmed findings
  A–J (5 P1 + 5 P2) from the 2026-10-01 external review of the merged series — see
  `dev/agent-workflow/evidence/pre-alpha3-refactor/closure/final-series-report.md`.
  **Superseded (2026-10-01 closure-complete):** master has since advanced via the
  #49 authorized merge `26c48c87ff8687464636839d16e5303c275a202a` and the #50 authorized
  merge `c19af1954239c6b3933e708fd9bdb0d50dbe1ea4` (**= current origin/master**, user
  independently re-verified) — all five finding-fix PRs #46–#50 merged, each on an
  external-final-delta PASS + per-HEAD explicit user instruction + expectedHeadOid guard.
  Post-merge battery on c19af195 (independent ports; :3080/:3180 zero-touch): F15 10/10,
  pr-c PASS, pr-d 38/40 (2 host-bash side-effect legs environment-blocked, split-recorded),
  prf tracked t1 E.12 16/16 EXIT=0 / t2+t3 20 PASS + 1 G6 (environment-blocked) EXIT=2,
  zero-core bookends PASS. **DoD #20 = PARTIAL — 剩余环境验收 gate 需用户环境动作** *[2026-10-02 superseded: (a)(b)(c) all closed with recorded non-blocking constraints — see the 2026-10-02 CURRENT block below]*
  (host-bash side-effect legs: user self-installed landlock-run + restarted the DSH
  backend on 2026-10-01; an independent environment session performs the real
  verification — the main session has stopped environment probing; browser-rendering
  dimension: no browser binaries in this environment). Test-infra PR #51 (tracked kit
  fixes + tracked-run evidence) = **MERGED 2026-10-01 12:27:37Z (user-authorized guarded
  SQUASH)**: final HEAD `4757112c7153b12ed9a81f31699bb39d69c51fa7` → mergeSHA `427219e443ece4d57ac8558f13850c5f42ff8330`
  (base c19af195; external final delta PASS @ 509751ad + external exact-HEAD review PASS @ 4757112c;
  internal 3-review PASS @ 4757112c — delta re-review after the R3-F1 liveToken redaction fix;
  credential values from the 509751ad era remain in the fork branch history — NOT claimed
  cleared/invalidated). See
  `dev/agent-workflow/evidence/pre-alpha3-refactor/closure/final-series-report.md` and
  `…/realhost-battery-post-merge/` (battery logs + namespace-sandbox-diagnostics §1-9).
- **Pre-1.0 branch policy:** `master` carries ongoing alpha development; `stable` tracks only release-candidate baselines and RC-qualified fixes. Do not merge unqualified alpha work from `master` directly into `stable`.
- **Product foundation:** the full product (P0–P9 + T12 vertical +
  upstream-0.1.2-rc.1 compat + fresh-machine install chain, 1284 files / +85,679)
  landed on master. Before this merge, master carried the docs/evidence lineage
  while the product lived on the int/task branches; the gate for the closure
  passed **3/3 (final blind round, 4 rounds × 3 independent reviewers, 12 verdicts
  archived)** @ `d23c606`; master @ `4233816` includes the bookkeeping commit.
- Backend (P0–P8-S): complete — production composition, operation fencing,
  projection/remote principal closure; G8 round-2 3/3 通过; T12 Production Vertical
  Closure **VERDICT = GO** (re-stamped @ `c455c43`).
- P9 UI (legacy reuse): **P9_VERDICT = GO** (S9 independent review, audited tip
  `0738b45`; DoD 15/15; reuse audit 47/47 confirmed). Post-GO trial defects closed in
  P9-F1 (`d199d4d6`) + P9-F2 (`dc056d5`); production-host browser vertical S1–S9 all
  green.
- Fresh-machine installability (**era-scoped — the R125 wording was stale; disclosure added 2026-10-18**):
  clone → `pnpm install` → `pnpm build` → `pnpm build:composition` → mount per
  **`docs/INSTALL.md`** → `dsh web`. The R125-gate proof (clean-clone-equivalent
  trees, registry-only dependencies, 0 external junctions, byte-identical install
  surface; fresh production-world boot S8-READY + full browser vertical, zero
  failures) is a **pre-Alpha.5 measurement** and is not a claim about an
  arbitrary current commit. Alpha.5's own install-entry round (`fe829038`,
  PR #311) measured **RED-A** on the runtime package's *declared* face: a strict
  unfolding of `packages/runtime/package.json` `files: ["dist"]` boots RED with
  `ERR_MODULE_NOT_FOUND … /src/plugin/upstream-resolver.mjs`
  (`dev/agent-workflow/evidence/alpha5/install-entry/runs/2026-10-17T17-06-56Z/`
  → `install-manifest-red-evidence.log` + `red-a-facts.json`; that round's ②③④
  criteria ran on the aux face — strict dist + the two out-of-face `.mjs` +
  skills, 1732 files — and the round explicitly never claimed a pure-face pass).
  **Since `35bff836` (PR #318, GLUE-6) the strict face is self-sufficient**: both
  runtime `.mjs` ride the committed install face through the PLACEMENTS
  byte-copy (`scripts/place-dist-glue.mjs`) and the entry prefers the in-face
  candidate; the fix's own strict-face record is GREEN **15/15**
  (`dev/agent-workflow/evidence/alpha5/glue6/runs/green-2026-10-17T17-56-03Z`),
  and the merged-tree re-run `4552fba5` (RED-A strict **15/15**) is
  branch-local evidence on `alpha5-int-a5b`, not a master record.
- **One-command install**: since plugin-bundle-form the root manifest declares
  `dsh.bundle` + `dsh.client` (machine-agnostic bundle layer, no file:// rows),
  the install-surface build artifacts are committed prebuilt, and the package
  declares no lifecycle scripts (plugin-prebuilt-artifacts, R131;
  `docs/INSTALL.md` §2), so
  `pnpm dsh plugin --profile web add github:ArmourPiercer1/dsh-agent-team`
  installs and registers in ONE command with **no `allowBuilds` whitelist**.
  **Trial candidate (2026-12-07, round 219):** the owner trial tag installs with
  `pnpm dsh plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.50`;
  it is a TRIAL, not a release — the step-by-step trial (isolated `DSH_HOME`, governed
  Leader+Worker+Officer blueprint, durable artifacts, rollback, the `:3080` safety rule) is
  `docs/TRIAL-GUIDE.md`, and the measured results (including the UI gap that is still open)
  are in `docs/trial/TRIAL-REPORT.md`.
- **Shipped Team presets**: the bundle also ships `team-standard` / `team-cordis` — the host
  `standard` / `cordis` capability set with the delegation, workflow, plugin-manager and host-inspection
  rows **removed**, so a governed Member has no ungoverned side channel. These are removals, not a
  `builtinToolDeny` policy; the rule, the pinned host bases, the derivation and the drift check are
  documented in **`docs/TEAM-PRESETS.md`**.
  Two disclosed windows in this claim's history, each closed at a named commit:
  commits ≤ `e832d73` need the one-time `allowBuilds` key (INSTALL.md §6
  troubleshooting); and the **RED-A window** above — inside it the *runtime
  package's own* `files: ["dist"]` face was not self-sufficient (the two runtime
  `.mjs` lived outside it), so a strict install of such a commit fail-closes at
  boot. What the root git-dependency manifest ships (`.agents/skills`,
  `cordis.patch.yml`, `packages/client/composition-shim`,
  `packages/runtime/dist`, `packages/runtime/root-binding`,
  `packages/runtime/src/plugin/upstream-resolver.mjs` — the last two since
  `b3a7813f` / `89fccd72`) is why the one-command path itself measured GREEN on
  the aux face at `fe829038`; the strict-face gap it did **not** cover is closed
  only at `35bff836`, so install a commit ≥ `35bff836`. clone + mount remains
  the offline / manual path (§3).
- Test baseline: **0.2.0-rc.2 @ `639ed01539`** (test-use runtime checkout, from
  the 2026-10-03 host upgrade round; the anchor is the fork branch
  `stable-3-0.2.0-rc.2` tip — the fork carries no `dsh-v0.2.0-rc.2` tag;
  canonical pin = `tests/paths.mjs`: `DSH_BASELINE_VERSION` /
  `TEST_USE_BASELINE_SHA` / `CLIENT_COMMIT_HASH`). Every real-host kit reads
  that pin instead of hardcoding a generation (2026-10-03).
  The characterization fixture/CI pin remains 0.1.5-rc.2 @ `fb2c4b9e` — an
  intentional deferral per the upgrade plan U3 (see `docs/TEST_METHODS.md`
  §1/§4.2). History: 0.1.2-rc.1 @ `76fda72979` (2026-09-04, R122) →
  0.1.5-rc.2 @ `fb2c4b9e` (2026-09-17, rc2-repair) → 0.1.7-rc.1 (2026-09-24) →
  0.2.0-rc.2 @ `639ed01539` (2026-10-03).
- **CURRENT navigation (2026-10-23 EB-E0/E1 docs line; authority re-anchored 2026-10-25):** the
  only authority for the current contract's six fields is the pointer
  `dev/engineering/current-authority.json`, resolving to an immutable snapshot under
  `dev/engineering/authority-snapshots/`. It records phase `alpha5-tool-io-governance`, with
  `active_plan` / `backlog` / `matrix` under `docs/plans/active/alpha5-tool-io-governance/` and
  `baseline` / `baseline_collected` read live from the pointer-resolved snapshot at check time
  (values deliberately not copied here: the pointer owns them; a copy here would be a second
  baseline). `dev/agent-workflow/graph.yaml` remains the source of orchestration state
  (current_phase / state_pointers / ready / blocked); its old `current_contract` block was
  retired at the 2026-10-25 switch. Read the authority through `scripts/current-authority.mjs`. That baseline was checked here rather than
  copied: on `task/eb-e0-e1-doc-baseline-20261029`,
  `git merge-base --is-ancestor 9b2ee57bc5afd30e89855e09d1769d2e5ec83912 HEAD` returned RC=0.
  Reading order for a new agent: those three current-state plan files → `AGENTS.md` →
  `docs/STATUS.md` (snapshot, not authority) → `dev/engineering/README.md` (the four status
  axes, the acceptance levels, and what the document tools can and cannot see) →
  `dev/engineering/work-package-authorization.md` (what the Engineering-Baseline E0/E1 package
  is and is not authorized to touch) → the README of whichever package `docs:probe` names for a
  changed path (all nine now have one).
  **This bullet is navigation only**: it asserts no completion, CI, Host or release status.
  Two open items, stated as open — PR #361 (Engineering Baseline E0/E1 documents and checks) is
  **open and deliberately unmerged until E1 completes**; PR #355 (Alpha.5 Plan B) is **open,
  draft, unmerged at head `8f84a7845944964ef17e167aebfde8e2d9617570`** (state verified
  2026-10-23 23:03) — that PR is where the C1/C2/C3 acceptance-level definitions are written, so
  a reader who wants them reads them there. Boundary, because a pointer that cannot be followed
  is worse than a missing one: an earlier revision of this block claimed the four 20260829
  frozen documents (Architecture / UI / Development Plan / Task Decomposition) "were not found in
  the commit history visible from this checkout". That claim was **wrong and is corrected here**:
  the four frozen documents are tracked at `docs/plans/finished/` (moved there from
  `docs/plans/paused/` in the 2026-10-07 archival reorganization @ `b5c8d1dab`), and
  `docs/plans/paused/` now holds only alpha.1-era files. The earlier "not found" reading searched
  the pre-move `docs/plans/paused/` path and mistook its alpha.1-era contents for the whole set.
  `TaskDoc §11` / `Development Plan §17.2` style citations therefore resolve to
  `docs/plans/finished/DSH_Agent_Team_vNext_*_20260829.md`. Nothing is reconstructed here — only
  the path is fixed to match what git already tracks.

- Push: origin/master updated through 2026-10-01 under per-round one-shot user
  push authorizations — PRs #16–#21 and #23–#35 merged, then the pre-alpha3
  series PRs #37–#45 merged (latest: PR #45 (PR-F) merged @ `365f635c`,
  2026-09-30); **PR #22 CLOSED as superseded (2026-09-30, plan §8.6)**.
  2026-10-02 snapshot — **not CURRENT as of 2026-10-23; kept as history** — origin/master was `3262fbc88cecf5b389e4ed83e3c5d5613779f106` (2026-10-01 23:13:34Z = PR #56 guarded SQUASH @ approved head `284169779ec3be4a113fc2c4c47d7be9ff742ee1`; tree `f889abbb…` == pre-merge simulation; 36 files == reviewed diff; frozen blobs css `35d884486d18…` / client-bundle `38b136f8fc76…` byte-equal to the reviewed head) ← `57c044e3a91be24e8b119ded29cfc890a273eae1` (23:13:05Z = PR #54 guarded SQUASH @ `ac603c28c5ce77ce5830b8bac27be1626ad319e4` = reviewed source `034b7418…` + evidence-only import [non-evidence diff = 0]; tree `40ad8743…` == simulation; 63 files == reviewed diff) ← `d8953d6a…` (#57–#59) ← `1385f1ee…` (#53). Post-merge `check-artifacts-committed` = **OK 1392 files, real rc=0 (pipefail)**. **Browser lane CLOSED (2026-10-02): stage-2 LIVE run-7** (dedicated env session, MEMBER_MODE=1, real member perspective `session-team-child-6a296fb…`): observer **40/40**; kit **VERDICT PASS 16/16 criteria (59 PASS / 0 FAIL)**; runner=0 kit=0 paired=0; signals=0; runtime-restore proof captured; tested carrier `e63da125…`/tree `da83b95b…` is **local acceptance-carrier environment evidence, never pushed — not a remote-review object**; raw kept at carrier `dev/agent-workflow/evidence/pre-alpha3-refactor/pr-e/stage2-live-2026-10-01T22-46-27/`; tracked import = `ac603c28` (semantics in its `IMPORT-MANIFEST.md`). Semantics kept exact: observer only observed and **never clicked Allow/Deny** (`decisions[]` untouched); the marker = observation claim, **never HumanAllow**; the scripted `team.resolveControl` = a separate pre-planned kit step executed AFTER marker verification. Recorded constraints kept: DoD-20 **E4 remains historical unit/E2E — no new browser run of E4 and none claimed**; full-suite pre-existing baseline failures stand (not re-run this round; **no all-green claim**); (A) legacy control requests lacking payload+digest fields = accepted limitation; (B) backend-frozen-context hardening = deferred (no normally-reachable trigger), non-blocking. **DoD #20 (b) real-browser-rendering dimension = CLOSED** ((a) closed via landlock acceptance; (c) PR-B gate-meaning closed with #53). PR #52 (this branch) = **no merge authority** — this closure delta awaits parent doc review; PR #60 = **no merge authority** (sole writer implementing the ruled fix batch). Superseded 14:30Z snapshot, kept as history: origin/master was `1385f1ee060830bb0f550860d4bd81901c319063` (2026-10-01 14:30:21Z = PR #53 guarded SQUASH @ approved head `4200c4b6`, tree-identity verified; test-infra only); browser lane then: Chromium-1228 + headless-shell present under `tests/homes/.playwright-browsers/`; two sandbox:true probes failed (observed: AppArmor unprivileged_userns DENIED CAP_SYS_ADMIN); official-Chrome install lane in progress with no result claimed; real UI rendering pending. The line below is the 12:27Z snapshot, kept as history:
  [HISTORY — 12:27Z snapshot; not a current pointer — current state = the authority pointer (`dev/engineering/current-authority.json` → snapshot) + SESSION_ROUTER_LOG, never a SHA copy in this file] origin/master was `427219e443ece4d57ac8558f13850c5f42ff8330` (2026-10-01 12:27Z = PR #51 guarded SQUASH; history: `31ad828d` → 07:07Z `8e18819c…` (#47+#46) → 08:07Z `621fdba1…` (#48) → 10:0xZ `26c48c87…` (#49) → 11:02Z `c19af195…` (#50) → 12:27Z `427219e4…` (#51));
  **origin/stable @ `b0e5aeb4`** (0.1.0-rc.1 freeze, unchanged). Zero force-push
  on gated history; each push verified via ls-remote.
- [HISTORY — 2026-10-01 morning snapshot; superseded 12:3xZ — see CURRENT block below] Next (2026-10-01 handoff closure round): five fix PRs for findings
  A–J (5 P1 + 5 P2) confirmed by the 2026-10-01 independent external review of
  the merged series — `fix/persona-kind-preflight` (A) /
  `fix/control-authz-boundary` (B, C, D, H) / `fix/effective-policy-reset-fallback`
  (E, G) / `fix/mcp-target-materialization` (F) / `fix/runtime-template-consent`
  (I, J), all base `31ad828d`, plus the handoff-closure branch carrying the
  final DoD-20 series report — **NONE merged, NO auto-merge; merging waits
  exclusively on the user's explicit per-HEAD instruction after external review
  passes a specific HEAD**. **CURRENT (2026-10-01 12:3xZ, post-PR#51-merge):** all five fix PRs MERGED (#46 @ `8e18819c…` / #47 @ `2bfbca12…` / #48 @ `621fdba1…` / #49 @ `26c48c87…` / #50 @ `c19af195…`) + **test-infra PR #51 MERGED @ `427219e443ece4d57ac8558f13850c5f42ff8330`** (2026-10-01 12:27:37Z, user-authorized guarded SQUASH of final HEAD `4757112c7153b12ed9a81f31699bb39d69c51fa7`; internal 3-review PASS @ 4757112c (delta re-review) + external final delta PASS @ 509751ad + external exact-HEAD review PASS @ 4757112c + user per-HEAD authorization; final tree == approved head verified empty; credential values from the 509751ad era remain in the fork branch history — NOT claimed cleared/invalidated) + **closure PR #52 DRAFT published** (`task/pre-alpha3-handoff-closure`, docs/evidence-only; **NO merge authorization** — user's independent review + internal 3-review in progress; external exact-HEAD review @ a9bf52b4 = 4 doc-accuracy BLOCKs, closed by this bounded revision). [Superseded, 2026-09-28:] no in-flight task round;
  open PR = **PR #22** awaiting review/merge ruling. Still awaiting user
  direction: **G8-S (P9 proper
  line)** ruling (graph `blocked`, pending prototype outcome) and the
  registered follow-up backlog (per-PR `followups` in `graph.yaml`: c1/rc2 kit
  0.1.7 re-adaptation, g5 real-host re-run, p6t1-parallel load flake, F-rc1
  composer reconcile, P10 items). No further push without explicit
  authorization.
- Details, pending items and evidence pointers: **`docs/STATUS.md`**.

## Commands

| Command | Effect |
|---|---|
| `pnpm install` | Install the workspace (public npm registry only). |
| `pnpm build` | Build every package (`tsc` → `packages/*/dist`). |
| `pnpm setup` | Fresh-clone build chain: every package (`tsc`) + glue placement + client composition + install-surface artifact freshness check. |
| `pnpm check:artifacts` | Verify the working tree equals the **git index** for both install surfaces (`packages/runtime/dist`, `packages/client/composition-shim`); source changes affecting them must ship rebuilt artifacts in the same commit. It runs no build, so it cannot say a build produced those bytes — that question is the next row. |
| `pnpm check:artifacts:head` | Verify the **commit** carries its own build: materialises `HEAD` (or `--rev <r>`) in a throwaway worktree under `.scratch/`, installs and builds it there, and runs `check:artifacts` inside it. Four answers, never collapsed — exit 0 `verdict=ok`, 1 `verdict=stale`, 2 `verdict=refused`, 3 `verdict=not-run` — each also printed as one machine-readable line (`DSH-ARTIFACT-VERDICT script=check-artifacts-at-head subject=commit rev=… verdict=…`) that §7.6's merge-gate leg grades instead of prose. **A run that could not build its scratch says so and exits 3, never green**: on a runner whose discoverable pnpm store is unwritable, the leg's own output is `verdict=not-run reason=store-not-writable (exit 3) — a leg that never ran has no opinion about freshness and is never a pass` (captured, `dev/agent-workflow/evidence/a4-pr7/7-8-dist-rebase/`). |
| `pnpm typecheck` | Type-check every package (no emit). |
| `pnpm lint` | ESLint (flat config, minimal rule set) over the workspace. |
| `pnpm test` | Run all package unit tests (Vitest, workspace aggregation). |
| `pnpm test:node` | Plain-node test runner (`scripts/run-tests.mjs`) — the sanctioned in-sandbox chain (no child-process spawns). |
| `pnpm smoke:composition` | Verify the built plugin entries against the public Cordis plugin shape (production-dist degenerate-ctx contract pin; plain node, no harness). |

Toolchain: Node `^22.19.0 || >=24.0.0`, pnpm `11.7.0` (aligned with the DSH host
toolchain). The test runner is Vitest 4 pinned to the rolldown-based **vite 8**
line via `overrides.vite` in `pnpm-workspace.yaml` — its config loading and TS
transforms run in-process (no child-process spawns), which keeps the test
pipeline deterministic across restricted and normal environments.

## Plugin entries (production form)

- Host half: `packages/runtime/src/plugin/host.ts` (built → `packages/runtime/dist/packages/runtime/src/plugin/host.js`)
  — the production root binding (P8-S5 A01–A34 topology, P8-S6 completion): provides
  `teamRoot`, registers the `/team-remote` handler set (frozen Remote v1 catalog,
  facade-only command routing), the projection live overlay and server-side principal
  derivation (claims never trusted), and the Team operation fencing (P8-S5B shared
  per-team coordinator).
- Client half: `packages/client/src/plugin/client.ts` (built → `packages/client/dist/packages/client/src/plugin/client.js`)
  — the Team UI (P9, legacy reuse): registers `conversation.view` (Team tab),
  `conversation.input.dock`, `settings.section`, and the global New Team entry at
  `sidebar.footer.action`.

Both are plain modules following the public Cordis composition plugin shape — a stable
named `name` export plus a side-effect-free `apply(ctx, config?)` entrypoint. They are
verified by `scripts/composition-smoke.mjs` (production-dist degenerate-ctx contract
pin; fixture basis for the P1-T5 zero-core check), the package unit tests, and the S8
production-host vertical (real browser, port 3180).

## Provenance & discipline

- Provenance evidence (file/commit manifests, mixed-hunk report):
  `dev/agent-workflow/evidence/provenance/`.
- Legacy is reference-only: `docs/migration/` (reuse map, behavior inventory).
- Task graph, gates, and the package-boundary rule: Task Decomposition §11 in the frozen
  plan set (`docs/plans/finished/`, tracked).
- Current status, pending items and evidence pointers: **`docs/STATUS.md`** (snapshot;
  authority = `dev/agent-workflow/graph.yaml` + `SESSION_ROUTER_LOG.md`).
- Pre-release Git branch and RC promotion policy: **`docs/BRANCHING.md`**.

## Main-agent ruling 2026-10-27 (boot 7 voided; boot 8 granted)

Boot 7 died before any drive effect on a TDZ bug in our own dry-run plumbing → **VOID**, not a family FAIL. Exactly **ONE boot 8** is granted. **Binding condition:** if boot 8 fails again for our own harness/judge code, stop live boots for this round and hand back a defect list; **no boot 9**.
