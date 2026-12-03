[dated settlement, 2026-12-03T09:56:00Z]

Settlement for the branch HEAD at posting time (round 131 — **one blueprint-version answer, and a trial blueprint that actually exercises Alpha.6**). Branch `vnext/a1-cut`, PR #822 **stays DRAFT** — no merge, no ready flip, no force-push, no non-topic push, no upstream source patched (**CORE PATCH BUDGET = 0**). Port `:3080` and its `~/.dsh` were never touched. Existing tags were not moved.

Settlement source text for the branch HEAD at posting time. The POSTED comment names its exact covered
head SHA on the first line (`Settlement for \`<head>\``); this committed copy cannot name it because
committing the copy is what moves the head. Branch `vnext/a1-cut`, PR #822 **stays DRAFT** — no merge, no
ready flip, no force-push, no non-topic push, no upstream source patched (**CORE PATCH BUDGET = 0**). Port
`:3080` and its `~/.dsh` were never touched. Existing tags were not moved.

The product/doc SHA is `ab66bd24f0ad0fe53c6141b1fa54a62a6763b641` = annotated tag **`v0.3.0-trial.4`**
(tag object `b99263b0f7c1…`, peel = that SHA, pushed). The tag deliberately stays on the product/doc SHA
because "install from the tag" must exist before its own install logs can be committed; no tag was moved.

## 1. The defect, and the one answer

The docs and the authoring skill read as if v4 and v5 coexisted as the current input version. They do not. A blueprint document carries exactly **one** `schemaVersion`; the parser accepts any one of `[3, 4, 5]` **per document**, and the grammars are nested supersets (v5 ⊃ v4 ⊃ v3). Measured:

| fact | evidence |
| --- | --- |
| run set `[3, 4, 5]` | `packages/domain/blueprint/src/schema.ts:95` |
| defined-but-retired `1, 2` | `schema.ts:121`, `:148-150` |
| production entry `parseBlueprint()`; v4 dispatch `:1344`, v5 `:1356` | `packages/domain/blueprint/src/validate.ts:1691`, `:1344`, `:1356` |
| v3+ requires both authority envelopes | `validate.ts:1490-1491` |
| v4 adds the **two** optional families `toolBindings` + `memberIoCeilings` | `packages/domain/blueprint/src/blueprint-v4.ts:60`, `:87` |
| v5 adds the closed `reviewRouting` family | `packages/domain/blueprint/src/blueprint-v5.ts:41`, `:53` |
| Alpha.6 needs `schemaVersion === 5` **and** `reviewRouting.enabled === true` | `packages/runtime/src/plugin/vnext/centre-config.ts:64-70` |
| an opted-in row without it is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED` at boot | `centre-config.ts:91-118`; call site `root.ts:2508-2522` |

`docs/BLUEPRINT-VERSIONS.md` is now the **single** authoritative table (version → what it adds → who accepts it → runtime consequence → example file), with one canonical sentence — `Recommended version for new documents: `5`.` — and the version law: one document = one `schemaVersion`; nested supersets, not concurrent inputs; no in-place upgrade (a new revision is a new document). README, `docs/blueprint-authoring.md`, `docs/TRIAL-GUIDE.md`, the authoring skill, `docs/STATUS.md` and `CANDIDATE-REPORT.md` now point at it instead of restating versions. The old `[3,4]` claim in `docs/plans/issue-fix/alpha6-pr5-assigned-officer-evaluator-migration.md:74` is explicitly dated 2026-11-04 and superseded (no historical plan text was rewritten).

## 2. The trial blueprint is now v5, with routing ENABLED

`docs/trial/trial-team.v4.yaml` → **`docs/trial/trial-team.v5.yaml`** (`git mv`; every reference updated: `install-trial-profile.sh`, the skill, TRIAL-GUIDE, the skill-contract test). It keeps the governed realm keys, `@WORKSPACE@`, Leader + Worker + Officer, both `memberIoCeilings`, and both authority envelopes, and adds:

```yaml
reviewRouting:
  enabled: true
  officerTemplateId: officer
  ordinaryToolApprovals:
    default: officer
    leaderExceptions: []
  whenOfficerUnavailable: hold
```

**Acceptance through the production entry** (no mock grammar):

```
BLUEPRINT-VALIDATE ACCEPTED blueprintId=trial-team revision=1 schemaVersion=5
  contentHash=sha256:1dcb56cfbb948a77eccafd49f6023d1fd58caeeefccca9233904e9744cee5ef7
```

**Runtime consequence, measured on the same production functions** (`centre-config.ts`, the ones `root.ts:2508` calls):

```
alpha6RoutingAuthored(v5)   = true
alpha6EnablementRefusal(v5, coherent row) = undefined          # = routing enabled
negative control — same document stamped v4, reviewRouting removed:
alpha6RoutingAuthored(v4)   = false
alpha6EnablementRefusal(v4) = {"piece":"ADMISSION_ALPHA6_ROUTING_REQUIRED", ...}
```

So a v4 document cannot express the family at all, and enabling the opt-in on one is refused by name. A v5 document without `reviewRouting` is likewise refused; only v5 + enabled is coherent.

## 3. Skills: one example, deltas only

`team-blueprint-authoring/SKILL.md` now has **one complete recommended-version (v5) example** that the real parser accepts, plus a short §6.1 "authoring a legacy v3/v4 document — deltas only" (the two v3 envelope requirements, the two v4 families, and what a legacy document must NOT claim). The v4-introduced I/O families are documented as **inherited by v5**, not as "the v4 lanes". The version tables are gone; §2 states the version law in one sentence and points at `docs/BLUEPRINT-VERSIONS.md`. §8/§9/§10 carry the v5 acceptance line and the `reviewRouting` refusal/absence rows.

**Control added** (`packages/testkit/test/round130-skill-contract.test.ts`, 7 → 9 collected arms):

1. the skill and `BLUEPRINT-VERSIONS.md` each name **exactly one** recommended version, and it equals `Math.max(...SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS)` derived from code, so the docs cannot drift from the parser; the cited file exists;
2. the shipped trial blueprint is on that version, carries `reviewRouting`, `enabled === true`, `officerTemplateId` names a MemberTemplate, `whenOfficerUnavailable === 'hold'`, `ordinaryToolApprovals.default === 'officer'`, `leaderExceptions` empty, ceilings cover `['officer','worker']`, and every cited `docs/trial/trial-team.vN.yaml` exists.

This is the "cannot silently regress to v4 / cannot silently disable routing" control. p4t6 booking changed only its reason (paths and expectedDelta unchanged; scanned-file count stays 1330).

## 4. Tag, isolated install, boot, rollback (rc.5 CLI)

- Annotated tag **`v0.3.0-trial.4`** on `ab66bd24f0ad…` (tag object `b99263b0…`; remote `ls-remote` tag + peel agree). `v0.3.0-trial.1/.2/.3` objects and peels are byte-for-byte the round-130 values.
- Fresh `DSH_HOME` **inside the workspace** (`.artifacts/trial131-home`), rc.5 host `tests/deepseek-harness-next` (`0.2.2-rc.5`):
  `plugin --profile web add github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.4` → **exit 0** (33.4 s).
- Installed identity `0.3.0-trial.4`; 18 `@deepseek-ai/dsh*` peers, one distinct requirement `0.2.0-rc.2 || 0.2.2-rc.5`, `engines.dsh` equal to it; the lock resolves to `codeload…/tar.gz/ab66bd24f0ad…` = **tag peel**; `--dump-config` exit 0 with the Team rows, stderr empty.
- Governed boot on **3185** with the shipped **v5** blueprint installed by `docs/trial/install-trial-profile.sh`: `/` 401, 2 bundled team skills registered from the installed profile, `/team-remote` MOUNTED, `catalog.list` returns `trial-team` at **`schemaVersion: 5`, `migrationState: "current"`**, SIGTERM → **exit 0**, port released.
- **Alpha.6 opt-in boot** (same home, row + `alpha6ReviewRouting: true` + an absolute `alpha6WakeIntentPath`): the host **started and served `/team-remote`**, i.e. the boot-time coherence rule did not refuse (an absent/disabled policy would have thrown `TEAM_PLUGIN_CONFIG_INVALID` with `ADMISSION_ALPHA6_ROUTING_REQUIRED` at `root.ts:2508`); catalog still serves the v5 document; SIGTERM exit 0.
- Rollback `plugin remove dsh-agent-team` → exit 0; dependencies `{}`; bundles back to `["@deepseek-ai/dsh-base","@deepseek-ai/dsh-web-app"]`; module gone. After removing the generated profile layer, `--dump-config` contains **0** of our rows and the host still boots on 3185.

Evidence: `dev/agent-workflow/evidence/r131-trial/` (`00-tag`, `01`–`13`, `prove-alpha6.mjs`, README).

## 5. Gates (this tree, HEAD)

`ci-pr-gate --full --census-captures 2` → **`DSH-CI-VERDICT pass pass=10 fail=0 skip=0 legs=10 refused=0`** (307.5 s; census captured twice, `602f/7457l`, identical identity sets, matching the published baseline identity set; counts are context, the set is the verdict). Plus: `dispatch-tests --run --leg ute-vnext-a1` 273 pass / 1 skipped / exit 0, same set digest `sha256:0b087a6a…`; `test-catalog --max-uncollected 41 --max-excluded 7` tests=791 uncollected=38 excluded=14 refused=0 findings=0 (no test **file** was added; the only test edit is the two new arms in the existing file, and the catalog's tracked-path set equals HEAD's); `ute-cut-closure --check` pass `cut(0/148)`; `ute-p0-assets --check` pass modules=37/files=180/lines=69512; `ute-a1-window --check` pass red=0/0; `docs-sync --check` exit 0 (docs=195, findings=0, blocking=0); `place-dist-glue` 38 byte-identical; `eb3-ci-required` pass workflows=11; `eb3-run-manifest` pass records=769 strict=0 incomplete=11 findings=0; bound vitest `EB3-LAYER layer=ci-integration PASS 14 suites / 222 passed / 0 failed`; UTE G1 argv **89/89**; skill-contract **9/9**; p4t6 **20/20**; blueprint validator ACCEPTED.

## 6. Boundaries — stated, not hidden

- **No real-model Alpha.6 routed-wake turn.** The host boots with the opt-in enabled and the shipped blueprint is proven to satisfy the coherence rule at boot and at unit level, but no real model produced a routing decision and no wake was delivered into an Officer session. That is the candidate's standing `ENV-LIMITED` gap, not a round-131 claim.
- No capability row moved: **0 PRODUCT-PROVEN**, no grade / `V@B` / matrix change; no release; the candidate acceptance gate remains non-required by owner ruling.
- The tag is on the product/doc SHA `ab66bd24f`; this evidence commit is the settlement HEAD and does not move the tag (installing "from the tag" requires the tag to exist before its own install logs can be committed).
- Not measured: a full governed Member turn under the ceiling with a real credential; real-browser pass over the trial UI; macOS/Windows.
- `check-install-manifest`'s pre-existing base-equal audit issues are untouched and not claimed green.

PR #822 remains DRAFT; nothing merged, released or deployed; no existing tag moved; `:3080`/`~/.dsh` untouched; all homes, stores and ports were workspace-local.
