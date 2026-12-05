# Round 136 — issue #825: a governed Team boots with zero Officers and its first ordinary ask dies silently

fix commit: `77d48697e` (`fix(vnext): provision the review Officer at creation, fail loudly when it cannot be
admitted (#825)`)
evidence head (the five fast gates, the full root suite and the full `ci-pr-gate` were run on this tree):
`d683ba39f` (`docs(evidence): round-136 full-suite green, and the three closed gate reds`), on top of the fix
commit `77d48697e` and the fence/bundle commit `e341036e7`
live legs head: `3a1d7365c` (the live transcripts in §5/§6 were produced on that tree, before the fence booking
and the client-bundle rebuild; those two commits change no runtime behaviour the live legs measured)
final head: the log-only commit that carries this file, the `gates/*.log` and the append-only router entry —
no product, test, dist or doc **statement** changes there; its SHA is recorded in the PR #822 settlement comment
tag: `v0.3.0-trial.8` → annotated tag on the final head (see §12)

All claims below are labelled **observed** (measured this round, with the artefact named) or **inferred**
(reasoned from code/other evidence, not measured).

---

## 1. Symptom and root cause (observed)

A v5 Blueprint that opts into Alpha.6 review routing declares a dedicated Officer:

```yaml
schemaVersion: 5
reviewRouting:
  enabled: true
  officerTemplateId: officer
  ordinaryToolApprovals: { default: officer }
  whenOfficerUnavailable: hold
```

The runtime honoured that declaration only **lazily**: the Officer was created by the Alpha.6 case path on the
first ordinary ask. Two failures follow from that (this issue):

1. `decideAlpha6Composition` saw a member set of `['leader']` only and refused with
   `officer-instance-count`, so the composition decision could never reach `alpha6` on a freshly booted Team;
2. when the runtime could not admit an Officer at all (quota / template / admission failure), the ask was
   dropped and the Team simply ran with zero Officers — silently, with nothing durable to query.

Both are **observed** in the pre-fix code path: `ensureReviewOfficer` did not exist at create time, and the
composition refusal `officer-instance-count` is the pure decision's own vocabulary
(`packages/runtime/alpha6/composition.ts`). This round's live positive leg *post-fix* observes the opposite
outcome on the same tree (§6).

## 2. Fix (CORE PATCH BUDGET = 0 — public seams only, no upstream file touched)

| file | change |
| --- | --- |
| `packages/runtime/src/plugin/vnext/root.ts` | `reviewOfficerPlanOf(bound)` — a pure structural preflight (binding is v5, `reviewRouting.enabled === true`, officer template exists in the Blueprint, is not the Leader, fits the team quota and the member quota). It throws typed `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE` with a machine reason BEFORE any durable write. `ensureReviewOfficer(rootSessionId, {strict, plan})` — admits the Officer through the ONE public member-creation entrance (`ActivationProvider` via `runtime.performAction({action:'create-member'})`, caller `{kind:'instance', instanceId: LEADER_INSTANCE_ID}`, idempotent `requestToken`) and wraps admission-time failures as `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`. Both create entrances call it: `createAndStartTeam()` (handoff and `team.create`; `gatedCreateRootAgent` for the Leader boot) and the boot path after `live.boot()` when `bootPhase === 'create'`; `bindFresh` runs the structural preflight only (it has no durable Team row yet). `recordReviewRoutingInactive()` records the `reviewRouting enabled but host opt-in absent` fact as a durable compatibility bootWarning. `recordReviewHold()` writes the durable `review-held` ledger fact and hands the Leader notice to the notifier port. |
| `packages/runtime/src/plugin/types.ts` | the two new typed codes: `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE` (structural, pre-write) and `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED` (admission-time, rolled back). `TeamPluginError.detail` carries `{reason, officerTemplateId, detail}`. |
| `packages/runtime/alpha6/notifier.ts` | new `renderLeaderReviewHoldNotice()`; the notifier's `onHold` port is invoked in the hold branch BEFORE the typed refusal, so a hold always leaves a durable fact + a Leader-visible notice and never a decision. |
| `packages/runtime/alpha6/root-router.ts` | re-exports the review-router's `ReviewHoldReason` (lane-hygiene: no production file imports `review-router` directly). |
| `packages/runtime/src/plugin/vnext/compatibility-notices.ts` | NEW pure module: projects durable `bootWarnings` into remote-safe notices (`code` + string fields only; malformed entries dropped). |
| `packages/runtime/src/plugin/s6-remote.ts` | `compatibility.get` now returns `notices[]` next to the verdict, so the `REVIEW_ROUTING_INACTIVE` fact is queryable/UI-visible instead of log-only. |
| `packages/runtime/src/plugin/projection-source.ts` + `packages/client/src/model/{ledger-adapter,team-ledger-model}.ts` | register the `review-held` fact type as category `control` (and hide it from the client ledger model), so the durable hold fact cannot break the projection with `LEDGER_CATEGORY_UNKNOWN`. |
| `.agents/skills/team-leader-operations/SKILL.md`, `docs/TRIAL-GUIDE.md` | state exactly what a stock install guarantees about the Officer, the two typed refusal codes, and that a hold is always a NOTICE (§9). |

**Officer provisioning path (the answer to requirement 1).** At creation, in this order: Blueprint bind →
`reviewOfficerPlanOf` structural preflight (typed refusal, zero durable writes) → durable Team row →
`live.boot()`/`start()` → `ensureReviewOfficer(strict: true)` → member row through the real
`ActivationProvider` (`create-member`, Leader caller, idempotent token). On any admission failure the fresh
create is rolled back (`delete` of the just-written rows) and the boot/handoff fails with
`TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED`, naming the original reason in `detail.reason`.

**Requirement 2 (every hold visible) — semantics stay NOTICE.** `recordReviewHold`:
`repos.ledger.allocateSequence()` + `ledger.put({factType: 'review-held', payload: {holdCode, reason,
requestId, kind, approvalCaseId?, legOrdinal?, currentLegId?, toolName?, targetInstanceId?, createdAt}})`,
then `live.deliverRootControlNotification?.({text: renderLeaderReviewHoldNotice(...)})` (delivery failure is
logged, never fatal, never a decision). The statement is also visible to clients through the compat notice;
it never approves, denies or grants. When the hold is unreachable because the host has no Alpha.6 opt-in, the
`REVIEW_ROUTING_INACTIVE` notice is the config fact that distinguishes "no Officer" from "Officer refused".

**Requirement 3 (`whenOfficerUnavailable` for the not-admitted case).** Chosen: the not-admitted hold is
**unconditional**; `whenOfficerUnavailable: leader` only governs an Officer that exists but cannot be used.
Justification: dropping to a Leader decision when *no Officer was ever admitted* would make the authored
routing silently disappear — exactly the class of bug this issue is about — and there is no review plane to
attribute the case to. Pinned by the router suite arm and by the SKILL text correction (§4/§9).

## 3. Typed refusals and durable facts (the contract this round adds)

| code / fact | when | payload / meaning |
| --- | --- | --- |
| `TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE` | structural preflight fails at creation (before any durable write) | reason ∈ `officer-template-missing`, `officer-template-is-leader`, `officer-template-unknown`, `officer-quota-team-max-instances`, `officer-quota-team-max-concurrent`, `officer-quota-member-max-instances`, `officer-quota-member-max-concurrent`. The message carries the code literal + the reason + "refusing to create a Team that would silently drop its first ordinary ask". |
| `TEAM_PLUGIN_REVIEW_OFFICER_NOT_ADMITTED` | the real admission fails at creation | `detail.reason` = the original code (e.g. activation/child-session failure); the fresh create is rolled back. |
| `review-held` (ledger fact, category `control`) | any Alpha.6 hold | `{holdCode, reason, requestId, kind, approvalCaseId?, legOrdinal?, currentLegId?, toolName?, targetInstanceId?, createdAt}` — durable, queryable, never a decision. |
| `REVIEW_ROUTING_INACTIVE` (compatibility notice) | v5 routing enabled, host did not opt into `alpha6ReviewRouting` | `{code, name:'review-routing', reason:'host-opt-in-absent', templateId, blueprintRevision, sessionId, detail}` in `compatibility.get().notices[]`; does not flip the verdict. |

## 4. Host-free tests

New file `packages/runtime/test/r136-issue825-officer.test.ts` (8 arms, the REAL root + REAL durable
repositories + REAL ActivationProvider + REAL projection fold; only the DSH-facing live layer is stubbed and
the child-session factory is the P6-T1 fake):

1. `boots the Team with a REAL Officer row, in the projection, without a hold fact`
2. `no longer refuses composition for the officer-count reason`
3. `records the config fact that the host review plane is inactive (stock install)`
4. `refuses the structural quota case BEFORE any durable write`
5. `surfaces an admission-time refusal as NOT_ADMITTED and rolls the fresh create back`
6. `projects REVIEW_ROUTING_INACTIVE (and the other boot warnings) as remote notices`
7. `never lets a malformed notice through (defensive: no code = dropped, no crash)`
8. `is a statement only: the verdict status/counts are not part of the projection`

Two existing suites gained one arm each:

- `packages/runtime/test/a6-pr1-review-router.test.ts` — *the not-admitted Officer holds UNCONDITIONALLY
  (`whenOfficerUnavailable: leader` does not apply)* (requirement 3 arm);
- `packages/runtime/test/a6-pr6-notifier.test.ts` — *a HOLD invokes `onHold` before the typed refusal and
  records no decision* (the "hold is never a decision" arm).

Measured: the three files together **45/45 pass** (8 + 14 + 23) — `.artifacts/r136-impl/focused-final.log`
(copied to `gates/08-focused-vitest.log`). The 27-file regression batch (routers, activation, projection,
ledger, client fact-type closed set, lane hygiene) was re-run this round: **286/286 pass**. The full root
suite (all packages, 605 files / 7478 tests) was re-run after the client-map fix; see §8.

## 5. Live positive leg (observed)

Isolated home `.artifacts/r136-impl/home` (worktree-internal), stock round-134 installer
`docs/trial/install-trial-profile.sh` (which prints `ALPHA6-OPT-IN: absent` — the installer deliberately does
NOT set `alpha6ReviewRouting`), the trial blueprint `docs/trial/trial-team.v5.yaml` (v5,
`reviewRouting.enabled: true`, `officerTemplateId: officer`, `whenOfficerUnavailable: hold`), host on
**127.0.0.1:3186** (never `:3080`), deterministic mock model `packages/tools/harness/mock-deepseek.mjs`.

Driver: `.artifacts/r136-impl/e2e-driver.mjs` → **`E2E PASSED: 22/22 checks`** (`live/run.log`,
`live/transcript.json`, `live/projection.json`, `live/officer-row.json`, `live/handoff.json`).

Excerpts (verbatim from `live/run.log`):

```
CHECK PASS the BOOT-created team also carries a real Officer row (create path, not handoff-only) ::
  {"instanceId":"inst-0se2hmp1dfk5","rootSessionId":"team-root",
   "childSessionId":"session-team-child-e899c4025fb8a19be3ff6cfbb626cc76",
   "templateId":"officer","label":"Officer","lifecycle":"CREATED"}
CHECK PASS the durable compatibility row carries REVIEW_ROUTING_INACTIVE :: [{... "code":"REVIEW_ROUTING_INACTIVE",
  "reason":"host-opt-in-absent","templateId":"officer","blueprintRevision":"1", "detail":"…The Officer is
  provisioned; an ordinary ask is held and notified to the Leader through the ordinary (non-routed) path."}]
CHECK PASS compatibility.get (the UI-facing verdict) EXPOSES REVIEW_ROUTING_INACTIVE as a notice ::
  {"verdictStatus":"OPEN","notices":[{"code":"REVIEW_ROUTING_INACTIVE",…}]}
CHECK PASS the config fact does NOT flip the compatibility verdict (it is a statement, not a failure) ::
  {"status":"OPEN"}
CHECK PASS the FIRST ORDINARY ASK is accepted on the public chat path (no silent death) :: status=200
CHECK PASS the first ordinary ask settled with a durable assistant message (it did not die)
CHECK PASS team_list_pending_control answered (no fabricated control case) :: {"pending":[],"count":0}
CHECK PASS team_list_members shows the Officer instance to the Leader ::
  {"members":[{"instanceId":"inst-1ngo1dn0llho","templateId":"officer","label":"Officer",
   "lifecycle":"CREATED","childSessionId":"session-team-child-6e8d72b799f0ff992afec5443b941b5f"},
   {"instanceId":"inst-leader","templateId":"leader","label":"leader"}]}
CHECK PASS team.getProjection reports the SAME real Officer instance id (not a synthetic one) ::
  [{"instanceId":"inst-1ngo1dn0llho","templateId":"officer"},{"instanceId":"inst-leader","templateId":"leader"}]
CHECK PASS the projection shows no synthetic officer id at all :: no inst-officer-* placeholder in the projection
```

Two create entrances were exercised in the SAME run: the cold boot (`bootPhase: create-or-open` resolved to
`create` on the fresh home → Leader `team-root`, officer `inst-0se2hmp1dfk5`) and `handoff.create` (root
`session-handoff-9a8ee627…`, officer `inst-1ngo1dn0llho`). Both produced a real `inst-*` id, a real
`session-team-child-*` session artifact under `home/sessions/--…-trial-workspace--/`, and the composition
decision over the OBSERVED member templates `['leader','officer']` came out
`{mode:'alpha6', officerTemplateId:'officer', officerInstanceCount:1}` (check "no longer refuses composition
for the officer-count reason"). Durable `review-held` facts: **0**. Durable team-domain tables of the positive
home: `team_sessions: 2, member_instances: 4, session_bindings: 4, ledger: 3` (the Leader+Officer of each
create path, plus the expected bootstrap facts) — `live/durable-team-domain.json`.

**LIMIT (observed):** the remote `catalog.get` projection does not surface `reviewRouting` (only the authored
document does), so the driver asserts the authored declaration by parsing the installed layer YAML with the
production `parseBlueprintV5` and records `reviewRoutingSurfacedByCatalog: false`. That is a catalog-surface
limit, not a provisioning claim.

## 6. Live negative leg (observed)

Same installer shape, fresh home `.artifacts/r136-impl/home-neg`; the installed layer's
`quotas.team.maxInstances`/`maxConcurrent` were rewritten from `12/12` to `1/1` (so the Leader alone fits and
the Officer cannot be admitted), then the host was booted on **127.0.0.1:3187**:

```
[dsh-agent-team] bootstrap FAILED: TeamPluginError: TEAM_PLUGIN_REVIEW_OFFICER_UNAVAILABLE: review routing:
Blueprint 'trial-team'@'1' declares a dedicated Officer but this runtime cannot admit one
(officer-quota-team-max-instances) — refusing to create a Team that would silently drop its first ordinary ask
```

(call stack through the production dist: `reviewOfficerPlanOf` → `bindFresh` → `createAndStartTeam` →
`bootOnce` → `host.bootstrap`; `live-negative/host.log`). Durable tables after the refusal
(`live-negative/durable-tables.json`): `team_sessions: 0, member_instances: 0, session_bindings: 0,
compatibility: 0, operations: 0, ledger: 0, blueprint_registry: 0` — **no orphan durable row**, exactly the
"no Team that silently drops its first ask" guarantee. The quota rewrite is the measured diff recorded in
`live-negative/trial-profile.log`.

## 7. The Alpha.6 hold itself — what is and is not measured

- **Measured (host-free):** the notifier hold branch invokes `onHold` BEFORE the typed refusal
  (`a6-pr6-notifier` arm); `recordReviewHold` writes one `review-held` ledger fact and calls
  `deliverRootControlNotification` (`r136-issue825-officer` arms + the ledger/projection registration); the
  not-admitted router arm holds unconditionally and produces no decision (`a6-pr1-review-router` arm).
- **UNVERIFIED (this round, explicitly):** one **real Alpha.6 case leg** whose hold is observed end to end on a
  live host (durable `review-held` fact + Leader notice + absence of any fabricated decision). Reason
  (observed): the stock trial blueprint's member `ask` lanes are empty, so every ordinary ask is refused by
  admission with `LANE_DENY` before any review routing runs — `team_list_pending_control` measured
  `count: 0` in the live run, and no case id was ever created. The negative live leg therefore exercises the
  *creation* refusal, not a case hold. This is blocked upstream by **#829** (deny surface) and **#830**
  (trial-blueprint `toolBindings`), both still open.

## 8. Gates

The five fast gates, the full root suite and the full `ci-pr-gate` were run **on the evidence head
`d683ba39f`** (fix `77d48697e` + the closed-red bookkeeping commit `e341036e7` + the evidence update). The commit
that adds these logs changes no product, test, dist or doc **statement** — only evidence files and the
append-only router log. Full outputs: `gates/01…09-*.log`.

| gate | command | result |
| --- | --- | --- |
| dispatch (ute-vnext-a1) | `node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1` | **pass** `292 tests / 291 pass / 0 fail / 1 source-declared skip`, suites=10 files=10, exit 0 (same population as round 135) |
| test catalog | `node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7` | **pass** `tests=797 refused=0 findings=0`; discovered-and-collected 745 / excluded 14 / uncollected 38 (round 135: 796 / 744 — the delta is this round's new collected test file) |
| cut closure | `node scripts/ute-cut-closure.mjs --check` | **pass** `deleted=148 references=3 prodRefs=0 distResiduals=0 cut=cut(0/148) dupNames=0 retiredSurfaces=12 placements=self findings=0` |
| P0 assets | `node scripts/ute-p0-assets.mjs --check` | **pass** `modules=37 files=180 lines=69512 cut=cut(148/148) findings=0` |
| docs sync | `node scripts/docs-sync.mjs --check` | **pass** `docs=196 notes=4 plans=152(0 declaring) findings=0 blocking=0 contracts=20` |
| full root suite | `pnpm exec vitest run` (root config, all 605 files), with the pinned-pnpm PATH shim | **pass** `605 files / 7478 tests passed, 0 failed` (exit 0, 134.8 s); a shim-less first run reddened exactly 3 `a4p7-merge-gate` legs that spawn bare `pnpm` and were refused by the 11.28.5-vs-11.7.0 corepack check — environment, not product; the shim run is the measured one. Log: `gates/09-full-root-suite.log` |
| ci-pr-gate (full) | `PATH=<pinned-pnpm shim> node scripts/ci-pr-gate.mjs --full --census-captures 2` | **pass** `DSH-CI-VERDICT pass pass=10 fail=0 refused=0 legs=10 seconds=297.2`; all ten legs PASS (graph-parse, kit-home-guard, state-freshness, append-only-log, install, blueprint-fence, typecheck incl. tests, lint-identities, artifacts-at-head `verdict=ok compared=1959 drift=0`, census 2 captures with the identity set **IDENTICAL** to the published baseline; counts moved `605f/7478l` vs the document's `626/7936` and the leg says so, the set is the verdict). Log: `gates/06-ci-pr-gate-full.log` |

### 8.1 Environment shim used by the full gate (not a product change)

`ci-pr-gate --full` invokes bare `pnpm` in child processes. This session's `pnpm` is 11.28.5 under corepack
while the repo pins 11.7.0, and `$HOME` is not writable, so the gate ran with a scratch shim
(`.artifacts/r136-impl/bin/pnpm`, **untracked**, not part of the deliverable) that execs
`corepack pnpm@11.7.0` with `pnpm_config_store_dir` / `pnpm_config_cache_dir` inside `.artifacts/` and
`CI=true`. Nothing in the repo depends on it.

### 8.2 Test-catalog booking (why the full suite reddened once)

`packages/testkit/test/p4t6-session-event-scan.test.ts` keeps the scanner ledger. This round adds two
scannable files, so a booking was required: `packages/testkit/test/p4t6-bookings/round136issue825.json`
(`from: 1338, to: 1340`), measured with the files on disk and no booking (`scanner counts 1340, ledger
derives 0 + 1338 = 1338`). No title literal or earlier lane was touched. `08-focused-vitest.log` and the
gates contain the green runs.

### 8.3 The first `ci-pr-gate --full` was RED — what it found and how it was closed

The first full run (at `3a1d7365c`) returned `DSH-CI-VERDICT fail pass=7 fail=3 legs=10`. All three FAILs were
this round's own bookkeeping, and all three were closed by the commit after that head (`e341036e7`), not by
weakening a leg:

1. **`blueprint-fence`** — `1 NEW offending path(s) … r136-issue825-officer.test.ts :: L60=v5`. Expected: the
   new test authors its own version-5 document, and the fence's gated class is exactly "a string carrier in
   a typed .ts file". Booked BY SUBJECT in the wrapper's Task 7.4 deferral set and in the fence baseline
   (`blueprint-fence-baseline-606a0be7.txt`, dated open note: one identity ADDED, nothing resolved).
2. **`artifacts-at-head`** — `content-drift (git add): packages/client/composition-shim/client-bundle.js`:
   the client source learned `review-held`, so the committed composition bundle was rebuilt by
   `scripts/build-client-composition.mjs` and committed **with** its source. Re-measured:
   `subject=commit rev=HEAD verdict=ok compared=1959 drift=0`.
3. **`census`** — `NEW RED(S) 2`, and both were the same two facts seen through the full root suite:
   `a4p7-blueprint-version-clean` (the fence above) and `a4p7-merge-gate` (`check:artifacts:head … drift=1`,
   the bundle above). No third cause. The baseline population is disclosed as moved in the gate's own detail
   (`605f/7478l` vs the document's `626/7936`), which is the recorded standing drift, not this round's.

Re-run at `d683ba39f` after those fixes: **PASS 10/10** (`gates/06-ci-pr-gate-full.log`, 297.2 s), with
`blueprint-fence` green, `artifacts-at-head` `compared=1959 drift=0`, and the census identity set identical to the
published baseline.

## 9. Docs truth pass

- `docs/TRIAL-GUIDE.md` — the §11 measured list gains two observed bullets (creation-time Officer at both
  entrances, 22/22; the quota negative control with zero orphans) and one host-free bullet (hold = NOTICE);
  the §11 "未测" list explicitly adds **a real Alpha.6 case-leg hold is UNVERIFIED** and names #829/#830.
  §4.2/§4/§5/§8 already describe the two typed refusal codes, the create-time admission, and that a hold is
  always a NOTICE. Trial identity now `v0.3.0-trial.8` (§1 table, install commands, evidence table, closing
  tag prose). It does **not** claim the Alpha.6 approval chain works end to end.
- `.agents/skills/team-leader-operations/SKILL.md` — §6 step 2 says what a stock install guarantees (the
  Officer is provisioned at creation; routing needs the host opt-in; without it the ask is
  `leader-approval` and `REVIEW_ROUTING_INACTIVE` is reported; a not-admitted Officer is an unconditional
  hold `officer-not-admitted`; a hold is a durable `review-held` fact + a Leader notice and never a grant).
  §6 step 3 gives the `[team-review-hold requestId=...]` notice shape; §9 gains the two refusal bullets.
- `docs/STATUS.md` — the dated CURRENT snapshot's trial identity line now names `v0.3.0-trial.8` and the #825
  guarantee.
- `package.json` — `version` = `0.3.0-trial.8`.

## 10. Not fixed / not proven this round (explicit)

- **UNVERIFIED**: a real Alpha.6 case-leg hold end to end (see §7; blocked by #829 and #830, both still open).
- **UNFIXED**: #826 (restart), #829 (deny surface), #830 (trial blueprint `toolBindings`), #831 (fresh-home
  first boot), #824 (GUI initial work) — all remain open. #831 was **not reproduced** in this round's runs
  (`bootPhase: create-or-open` on a fresh home resolved and minted successfully twice); that is a
  non-reproduction, not a fix, and #831 stays open.
- **UNPROVEN**: no `V@B`, no matrix grade, no `PRODUCT-PROVEN`; `release BLOCKED` unchanged. The live legs
  used the deterministic mock model, not a real provider turn.
- **CORE PATCH BUDGET = 0** holds: no upstream file was touched, no patch, no vendoring, no `CORE_SEAM_BLOCKER`
  required.

## 11. Invariants preserved

- No auto-approval, no implicit decision, no relaxed approval, no widened I/O, no identity shortcut, no
  settlement weakening, no skipped or weakened assertion. The hold branch only **notifies**; the one-shot grant
  path is untouched.
- `:3080` and `~/.dsh` untouched; every home is worktree-internal; the round used ports 3186/3187 only and both
  listeners were stopped (proof: `gates/07-listeners.log`, "no 318x listeners remain", taken after both runs).
- The repo-root `.env` was never read into argv or echoed, and no key was committed.

## 12. Release posture

- `release BLOCKED` unchanged; no `V@B`, no matrix grade, no `PRODUCT-PROVEN`.
- PR #822 stays **DRAFT**; no merge, no release.
- `v0.3.0-trial.1` … `.7` are **not moved**; `v0.3.0-trial.8` is a NEW annotated tag on this final evidence
  head, and its object + peel are recorded in the settlement comment on PR #822.

## 13. Reproduce from scratch

```bash
cd .worktrees/vnext-a1-cut       # branch vnext/a1-cut, HEAD = 77d48697e + evidence commits
# 1. host-free tests (the new file + the two arms)
PATH=$PWD/.artifacts/r136-impl/bin:$PATH .artifacts/r136-impl/bin/pnpm exec vitest run \
  packages/runtime/test/r136-issue825-officer.test.ts \
  packages/runtime/test/a6-pr1-review-router.test.ts \
  packages/runtime/test/a6-pr6-notifier.test.ts      # 45/45
# 2. gates (exact commands in §8; pnpm shim in §8.1)
node scripts/dispatch-tests.mjs --run --leg ute-vnext-a1
node scripts/test-catalog.mjs --max-uncollected 41 --max-excluded 7
# 3. live legs (isolated homes, own ports, mock model; writes go to .artifacts only)
bash .artifacts/r136-impl/run-positive.sh   # 3186, expects "E2E PASSED: 22/22 checks"
bash .artifacts/r136-impl/run-negative.sh   # 3187, expects the typed bootstrap failure
```
