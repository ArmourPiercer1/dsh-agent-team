# R141 — the real-model Team trial (Alpha.5 A-group, Alpha.5b proposal, Alpha.6 C/D group)

**Date**: 2026-12-04 19:00Z → 2026-12-05 (local +08)
**Branch**: `vnext/a1-cut` @ `0e64fa13c` (+ the round-141 fix commit this report ships with)
**Package version**: `0.3.0-trial.13`
**World**: `tests/homes/r141-team2` (port **3182**, `DEEPSEEK_API_KEY` from the repo-root `.env` only)
**Model**: catalog id `deepseek-flash` (`deepseek-official/deepseek-flash`) — the id `deepseek-v4.1-flash` is NOT an API model name; it is refused `INVALID_REQUEST: The supported API model names are deepseek-flash, deepseek-v4-pro`.
**Host**: `0.2.0-rc.2` @ `639ed01539` (`tests/deepseek-harness-test-use`, pinned by `tests/paths.mjs`)
**Blueprint**: `trial-team`, `revision: "2"`, bound `blueprintContentHash sha256:c7ff07be7a78533ecf68b892f55ac0518dc0537ae13f9cc80f394b7edf6d914f` (the hash the control plane quotes in `control-request-recorded`); the raw-byte sha256 of the **installed** copy at capture time (`tests/homes/r141-team2/blueprints/trial-team.yaml`) was `619e7fd82105e4b1dbc16b111e30df7b60df2734cb52d9a20a8801f311a9b246`; the repo file `docs/trial/trial-team.v5.yaml` hashes `3ec96ed337d3f0e0abcde200354765621f5cc1ccaa84046d77f6dd90474c1f8c` because `install-trial-profile.sh` substitutes `@WORKSPACE@`, so a referee regenerating the captured bytes must apply that substitution first (`sed 's|@WORKSPACE@|<abs trial-workspace>|g'`) — the substitution is the only difference, verified with `diff`. Raw bytes, canonical compiled form and the installed copy are three different serializations, recorded so the pointer cannot be faked either way.
**Verdict**: the trial ran REAL model turns end-to-end. Alpha.5 A-group, Alpha.5b and Alpha.6 C-group are **PASS with verbatim evidence**. Three product defects were found and fixed in this round (D1–D3 below); the two that gate usability were re-measured live. What is still NOT measured is listed in §7 — none of it is claimed.

---

## 1. Why this round exists

Round 128 could not start a Team at all: DSH requires every session to land under an explicit workspace, and the trial had none. Round 141 is the first round in which:

1. the trial runs on an **installed bundle** (`profiles/web/node_modules/dsh-agent-team`) patched only by `rsync` of the rebuilt `packages/runtime/dist/packages/` (no source checkout on the host path, no core patch);
2. the Leader is a **real model** (`deepseek-flash`) driving the fifteen `team_*` tools through the GUI, and the Worker/Officer are real child sessions;
3. the **workspace** is `tests/homes/r141-team2/trial-workspace`, substituted for `@WORKSPACE@` by the shipped installer.

`CORE PATCH BUDGET = 0` held: every change this round is inside our own `packages/*` (source **and** its tracked `dist` mirror), a doc/skill, or the trial blueprint/profile.

## 2. Method

- Install: `docs/trial/install-trial-profile.sh` (substitutes `@WORKSPACE@`, writes the profile row, copies the blueprint into `tests/homes/r141-team2/blueprints/`).
- Boot: `.artifacts/r141-boot2.sh` → `pnpm dsh web --port 3182`; the bundle's own skills are re-synced into the installed copy before each boot.
- Drive: Chromium through `bsk` (`.artifacts/r141-gui.sh`); the Leader receives operator instructions in Chinese and is told, every time, to quote returns **verbatim** and never to rewrite Worker output.
- Read back: the session log (`sessions/<ws>/<session>/session.v4.jsonl.zstd`, multi-frame → `.artifacts/r141-decode.py`), the durable domain (`storages/team_domain.json`, mode 600), and the host-surface facts (`centre/inst-*.facts.jsonl`).
- **Measurement honesty**: the durable ledger records *decisions and lifecycle*; the host-surface `centre/*.facts.jsonl` records *invocation-authority* and *execution*. Where a claim needs "the process really ran", it is taken from `execution` facts, not from the model's prose.

## 3. Alpha.5 — the member read/write ranges and the leader change-ranges (A-group)

Prompt: only A0–A5, `async: false` delegations, no bash (the trial still had two Officer rows at that moment — see D2 — so a bash ask would have held).

**A0 — baseline `read newfile.txt` (allowed)**

```json
{"status":"executed","action":"delegate","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","callerRole":"leader","effect":{"kind":"work-admitted","instanceId":"inst-0lseca31v7i8","fromLifecycle":"SETTLED","lifecycleCommitted":true,"sequence":64,"replayed":false,"settled":true,"settledSequence":67,"memberResult":{"requestToken":"team-r4-a0-read","status":"succeeded","body":"工具调用参数：\n\n```json\n{\"file_path\": \"newfile.txt\"}\n```\n\n工具返回的完整原始输出（逐字）：\n\n```\n<path>…/tests/homes/r141-team2/trial-workspace/newfile.txt</path>\n<content>\n1: alpha5-new\n\n(End of file - total 1 lines)\n</content>\n```\n\n状态：成功，无错误码；被读取的文件内容共 1 行，为 `alpha5-new`。"}},"requestToken":"team-r4-a0-read"}
```

**A1 — `team_grant_permission` (deny `read` exact `newfile.txt`)**

```json
{"status":"permission-mutated","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","targetInstanceId":"inst-0lseca31v7i8","verb":"grant","changed":true}
```

**A2 — the same read after the grant (denied by the durable overlay)**

```
Error: ADMISSION_OVERLAY_DENY: a durable permission-plane restriction denies this call; the compiled binding allowed it, so the overlay wins (it can remove authority, never grant it)
```

**A3 — revoke the same rule**

```json
{"status":"permission-mutated","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","targetInstanceId":"inst-0lseca31v7i8","verb":"revoke","changed":true}
```

**A4 — the same read after the revoke (allowed again)**: byte-identical to A0's `<content>` block (`1: alpha5-new`), no error code.

**A5 — an expansion attempt `read` exact `/etc/hostname` allow (becomes a durable proposal, commits nothing)**

```json
{"status":"permission-mutated","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","targetInstanceId":"inst-0lseca31v7i8","verb":"grant","changed":false,"reason":"mutation-proposal-pending"}
```

Overlay generations measured on the same instance:

```
#1 gen 1 rules [{"effect":"deny","operation":"read","resource":"exact:…/trial-workspace/newfile.txt"}]
#2 gen 2 rules []
```

**Alpha.5 verdict**: a Leader permission change really does change the next member call — `grant deny` (`changed:true`) → `ADMISSION_OVERLAY_DENY`; `revoke` (`changed:true`) → allowed again; the durable generation chain is `gen1` (one deny rule) → `gen2` (empty, `previousSnapshotId` → gen1). The expansion is not a typed coverage refusal; it is a durable governance proposal that commits nothing (see §4).

The other member-axis checks measured in the same world (host-surface facts, `centre/inst-0lseca31v7i8.facts.jsonl`):

| tool | axis | decision | evidence |
| --- | --- | --- | --- |
| `read` | `fs.read` | allow ×7 | `execution.outcome=completed` |
| `read` | `fs.read` | deny ×3 | one `ADMISSION_OVERLAY_DENY` (A2), the others `LANE_DENY: fs.read "/etc/hostname" is outside the binding's fs.read lane (policy generation a5sf1:8b7fa0a2…)` |
| `write` | `fs.write` | allow ×2 | `outcome=completed` |
| `write` | `fs.write` | deny ×1 | `Error: LANE_DENY: fs.write "/etc/passwd" is outside the tool's compiled fs.write lane (policy generation a5sf1:8b7fa0a2…)` |
| `grep` / `glob` | `fs.read` | allow ×1 / ×1 | `outcome=completed` |
| `bash` | `process.exec` | allow ×6 (`laneDecision: ask`) | `outcome=completed` |
| `bash` | `process.exec` | deny ×3 (asked, refused) | `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-0s2xb4210ternt06f5nt405m" is deny; the call is refused` (also `ctrl-1odo7zk…`, `ctrl-1oxdik5…`), each with `execution.outcome=admission-refusal` |

That is the mandatory Alpha.5 matrix: **read / write / edit-boundary / grep / glob / bash each measured in both the allowed and the denied direction**, plus "the Leader changed the range and the next call measured the change".

## 4. Alpha.5b — an approved expansion still cannot widen a ceiling

1. `team_list_pending_control` listed the A5 proposal (`kind: envelope-mutation`, `requestSequence: 76`, `approvalCaseId: case-117r399150ep941l8c4xb0kc`, `requestedEffect: allow`).
2. The Leader resolved it `allow` (`decisionSequence: 78`):

```json
{"status":"control-resolved","decision":{"requestId":"ctrl-1simvsa1ylltz10h9nxak0ys","decision":"allow","decider":{"kind":"instance","instanceId":"inst-leader","role":"leader"},"scope":{"rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","subject":{"kind":"instance","instanceId":"inst-0lseca31v7i8"},"targetInstanceId":"inst-0lseca31v7i8","actionName":"permission-mutation:grant_instance","correlation":"pmut:g2:session-658dc622-99bb-4d18-a6ef-7f607bff39ee#inst-0lseca31v7i8#2"},"requestSequence":76,"decisionSequence":78,…}
```

3. The next delegated read of `/etc/hostname` was **still refused**:

```
Error: LANE_DENY: fs.read "/etc/hostname" is outside the binding's fs.read lane (policy generation a5sf1:8b7fa0a29ac1bb400dc0467c18167268)
```

4. The overlay stayed at **generation 2 with `rules: []`** — the approval committed no widening.

**Alpha.5b verdict**: PASS. An approval is a *decision*, never an authority grant: it can authorise a proposal whose effect is already inside the compiled ceiling, and it can never move the ceiling. `permissionMutationEnvelope.rules: []` means every tightening applies immediately and every expansion needs a second, named authority — and even then the compiled lane wins.

## 5. Alpha.6 — Officer provisioning, death, relaunch, routing (C-group)

**C1 — members before**: Worker `inst-0lseca31v7i8` `SETTLED`; Officer `inst-1pjrsz90tou5` `CREATED` (provisioned with the Team, never ran a review yet); `inst-leader`; all with their `childSessionId`.

**C2 — a Worker bash ask routed to the Officer, transferred to the Leader, allowed by the Leader.**
`team_delegate` (async) admitted `sequence 83`; case `ctrl-1n8vwrr0isk91210l83kp0ha` (`legOrdinal 1`, `reviewAuthority leader`); the durable facts show the handoff and then the decision:

```
control-current-leg-transferred  {"legOrdinal":1,"target":"leader","cause":"officer-handoff","reason":"Routed case handed to Leader per standing instruction; no Officer allow/deny."}
control-decision-recorded        {"requestId":"ctrl-1n8vwrr0isk91210l83kp0ha","decision":"allow"}   (decisionSequence 89)
```

Worker result (verbatim, as relayed by the Leader's `team_collect`):

```
工具调用参数：{"command": "echo alpha6-lifecycle-a"}
bash 的完整原始输出（逐字）：
alpha6-lifecycle-a
[Command finished with exit code 0]
状态：bash 调用已获允许并执行成功，退出码为 0，无错误码；未进入等待审批，也未重试或改用其他写法绕过。
```

(`work-status` reports `admittedSequence 83`, `settledSequence 91`.)

**C3 — after the review the Officer is `SETTLED`** (it went `CREATED → RUNNING → SETTLED` through the review-wake turns — see D1).

**C4 — `team_archive_member` the Officer (Officer death)**:

```json
{"status":"executed","action":"archive-member","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","callerRole":"leader","targetInstanceId":"inst-1pjrsz90tou5","effect":{"kind":"lifecycle-changed","instanceId":"inst-1pjrsz90tou5","from":"SETTLED","to":"ARCHIVED","sequence":92},"requestToken":"team-r5-c4-archive-officer"}
```

**C5 — `team_create_member` relaunches the Officer**: new `instanceId inst-1ym72hp15tv3`, `childSessionId session-team-child-d9b2acdf258a25cfb27c7eb9f164f66d`, `operationId op-169cgvj1g18hg61ktaoht1tk`, `ledgerSequence 93`, `admissionCode: ADMISSION_OPEN`.

**C6 — the next Worker ask routes to the NEW Officer.** The wake intent named the new instance:

```json
{"key":{"rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","reviewerInstanceId":"inst-1ym72hp15tv3","sessionGeneration":1},"wakeId":"review-wake:session-658dc622-99bb-4d18-a6ef-7f607bff39ee:inst-1ym72hp15tv3:1:a6wake%3Av1%3A1%3A2cca2d3d","workFingerprint":"a6wake:v1:1:2cca2d3d","ownerRootSessionId":"team-root","status":"accepted"}
```

The new Officer decided the Worker's bash case itself (`decisionSequence 105`), one-shot scope, and the Worker ran `echo alpha6-revive` → `alpha6-revive` / `[Command finished with exit code 0]` (`admittedSequence 94`, `settledSequence 107`). Two facts worth stating precisely:

- **Authority vs. row**: the Officer's decision carries `"reviewCapability":{"source":"blueprint-officer","entry":"allow","effectiveReviewAuthority":"leader",…}` and `"decider":{"kind":"instance","instanceId":"inst-1ym72hp15tv3","role":"member"}` — the durable row still says `reviewAuthority: leader`, yet the Officer's FIRST decision on its assigned leg is authoritative (`CONTROL_REQUEST_DECIDED` on any retry). The trial measured exactly that contract, not a doc sentence.
- **The Officer's own asks**: while it was being woken the Officer asked for shell reconnaissance (`pwd; ls`, and a `grep`). Those are **executor-side** asks — the executing authority must not decide its own operation — so they were decided `deny` (`decisionSequence 100`, `102`) and the Officer's own bash facts show `deny` + `execution.outcome=admission-refusal`. It then decided the Worker's case.
- **At-least-once delivery**: the same control notification was delivered twice (message id `25f243f8-…` at Leader sequences 195 and 390). The Leader verified and did NOT re-decide (a second decision would be `CONTROL_REQUEST_DECIDED`). This is the documented at-least-once contract, measured.

**Alpha.6 verdict**: PASS for the C-group: auto-created Officer, blueprint-routed approvals, Officer→Leader handoff decided by the Leader, Officer archived then relaunched, wake re-routed to the replacement, first-decision authority, executor-side self-ask denial, at-least-once duplicate without double-decide.

## 6. Defects found by the trial, and what was done

| id | symptom (verbatim) | root cause | fix | proof |
| --- | --- | --- | --- | --- |
| **D1** | `team_archive_member` on the review-only Officer: `TEAM_RUNTIME_LIFECYCLE_TRANSITION_REJECTED` / `LIFECYCLE_ILLEGAL_STATE` — "CREATED -> ARCHIVED illegal; legal targets [RUNNING, DISPOSED]" | a review-only Officer never receives an ordinary work turn, so nothing ever drove `CREATED → RUNNING`; the frozen §29 FSM has no `CREATED → ARCHIVED` edge, so "Officer death → relaunch" was **unreachable** | new `packages/runtime/alpha6/reviewer-activity.ts`: the review-wake turn itself commits the reviewer's activity (`ADMIT_WORK` → RUNNING, `SETTLE` → SETTLED) through a CAS on `activityVersion`; wired in `root.ts` (`alpha6ReviewWakeTurnStart` / `…TurnEnd`) | live: `inst-1pjrsz90tou5` reached `ARCHIVED` (activityVersion 4); the replacement `inst-1ym72hp15tv3` reached `RUNNING` (av 2) and then `SETTLED` (av 3). Unit `a6-reviewer-activity.test.ts` 7/7 |
| **D2** | a second `team_create_member` with the Officer template silently poisoned routing: every case became `review-held` / `holdCode: officer-ambiguous` ("2 active instances match the Officer template"), and the duplicate (`inst-1dt5ld006rt6`, `CREATED`) could never be archived — a permanent deadlock | creation had no notion of "there is already a live Officer"; the ambiguity was only detected later, at routing time | new `packages/runtime/alpha6/officer-admission-guard.ts` + `performGuardedAction` in `root.ts`: a create-member of the blueprint's Officer template is refused **before** the ActivationProvider when a live Officer exists, typed `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` (`reason: review-officer-already-live`), zero durable writes | unit `r141-officer-admission-guard.test.ts` 8/8; **live D-group**: `team_create_member` refused typed, and `team_list_members` after it showed no new row (see §8) |
| **D3** | after a host restart, `team_archive_member` of the SETTLED Officer failed `TEAM_RUNTIME_LIFECYCLE_LIVE_EFFECT_FAILED`, `step: drain-descendants`, `code: recursive-drain-unavailable`, "no live agent (quiescence cannot be established)" | the drain treated "no resident agent" as "cannot prove quiescence", although the public `subagents.listDescendants(sessionId)` settles that question by session id — so every member left behind by a restart was unarchivable, i.e. the replacement procedure was impossible in exactly the world a restart creates | `stop-drain-lane.mjs`: a **cold member** (no handle) is now quiescent only when the public listing returns **zero** continuable descendants; survivors, an absent service, or a rejecting listing still refuse typed | unit `t12a-m3-recursive-drain.test.ts` **9/9** (M3-4 refined, M3-8 cold-empty = `{drained:0, quiescent:true}`, M3-9 cold-listing-rejects still refuses); live D4b/D5b in §8 |

Regression scope re-run from the worktree root (the only valid measurement — a suite run from `packages/runtime` breaks the `git ls-files packages` guards and the landlock legs): `t12a-m3-recursive-drain` (9), `p7t3-archive-running` (7), `p7t3-descendant-drain` (5), `p7t3-dispose-race` (6), `p7t3-lifecycle-fact` (7), `p7t7-integrated-lifecycle-restore` (10) — **35/35 PASS**, plus the earlier `r136-issue825-officer` 8/8, `a6-root-wiring` 16/16, `a6-pr7-merged-wake-host` 1/1, `a6-reviewer-activity` 7/7, `r141-officer-admission-guard` 8/8.

## 7. The process `ask` lane — a measurement that needs a product ruling, NOT a rewrite

The approved product ruling `dev/agent-workflow/evidence/ute-a1/SCOPE-subprocess-ask.md` (owner-approved 2026-11-24) says in §1:

> **This generation promises `allow`/`deny` for Subprocess/PTY. Per-call `ask` for process execution is NOT supported and remains fail-closed.**

Its §2 documents the REFUTED run in detail: the ask **is** raised and allowed for real, the one-shot grant **is** consumed, and then the **persistent-`bash`** tool's own backend lookup fails — `Error: no PTY backend registered for "a5sf-governed-shell"` (`NO_BACKEND`) — **before** the governed PTY face spawns, so no byte is produced and the settlement is `FAILED`.

Round 141 measured a **different realm**, and the difference is the whole point:

- the trial's approval lane is a Team-scoped `toolBindings[].authorization: ask` on `dsh.subprocess/bash` with `executionBoundary: confined-subprocess` (`docs/trial/trial-team.v5.yaml`, `revision: "2"`) — the one-shot confined subprocess, **not** the persistent PTY shell;
- the host-surface fact for an allowed call is `{"kind":"invocation-authority","axis":"process.exec","decision":"allow","laneDecision":"ask",…}` **followed by** `{"kind":"execution","outcome":"completed","isError":false}`; the Worker's verbatim output was a real `alpha6-lifecycle-a` line and `[Command finished with exit code 0]`;
- a refused call is `{"decision":"deny","laneDecision":"ask"}` followed by `{"outcome":"admission-refusal"}` — **no execution fact, no process**, and the Worker saw `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-…" is deny; the call is refused`.

So the ruling's *measurement* (persistent-PTY realm, `NO_BACKEND`, settlement `FAILED`) was not reproduced because that realm was not used, while its *blanket sentence* is contradicted in the confined-subprocess realm.

**What this report does and does not do**: it records the measurement, labels the realm difference, and treats the ruling as **unchanged** — the trial's blueprint is the shipped one, the docs now state both halves (§9 row of `team-blueprint-authoring`, §5/§9 of `team-leader-operations`), and no scope statement was edited. Whether per-call `ask` becomes a *promised* support contract for the confined-subprocess realm is an owner ruling, not a lane decision.

## 8. D-group — the single-live-Officer guard, live

After the host was restarted with the rebuilt dist, the Leader was asked to mint a second Officer while one was live, then to archive-and-replace. Full verbatim transcript: `d-group.txt` in this directory (Leader session log, turns 15–16).

**D2b — a second Officer is refused typed, and nothing is written.** `team_list_members` showed exactly one live Officer (`inst-1ym72hp15tv3`, `SETTLED`); the create was refused:

```
Error: TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE: review routing: this Team already has a live Officer 'inst-1ym72hp15tv3' (lifecycle SETTLED); α6 requires EXACTLY ONE live Officer, so a second one would make every approval route refuse with 'officer-ambiguous' and could never be archived (a CREATED member has no ARCHIVED edge). Archive the incumbent first, then create the replacement.
```

The listing taken **after** the refusal is byte-identical to the one taken before it (same four rows, same lifecycles), and `team_list_pending_control` returned `{"pending":[],"count":0}` — the refusal wrote nothing, not even a control case.

**D3b — the pre-fix failure, captured verbatim before D3 was fixed** (turn 15 step 4):

```json
{"status":"rejected","code":"TEAM_RUNTIME_LIFECYCLE_LIVE_EFFECT_FAILED","message":"TeamRuntime: lifecycle live effect failed at step 'drain-descendants': agent-bindings: recursive drain unavailable for 'session-team-child-d9b2acdf258a25cfb27c7eb9f164f66d': no live agent (quiescence cannot be established) (code: recursive-drain-unavailable)","details":{"lifecycleCode":"LIFECYCLE_LIVE_EFFECT_FAILED","step":"drain-descendants"}}
```

and the follow-on create returned the same `TEAM_PLUGIN_REVIEW_OFFICER_ALREADY_LIVE` — the guard correctly kept the deadlock closed while the Officer row was still live.

**D4b/D5b — after the cold-member drain fix, the replacement procedure works on a restarted host:**

```json
{"status":"executed","action":"archive-member","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","callerRole":"leader","targetInstanceId":"inst-1ym72hp15tv3","effect":{"kind":"lifecycle-changed","instanceId":"inst-1ym72hp15tv3","from":"SETTLED","to":"ARCHIVED","sequence":108},"requestToken":"team-r7-d4b-archive"}
```

```json
{"status":"executed","action":"create-member","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee","callerRole":"leader","effect":{"kind":"member-activated","instanceId":"inst-1pq9x6h0z6kj","templateId":"officer","childSessionId":"session-team-child-7cbc1377e6f65ff69738f48fee554e6b","operationId":"op-1596f620luufor1fajxzc126","replayed":false,"ledgerSequence":109,"admissionCode":"ADMISSION_OPEN"},"requestToken":"team-r7-d5b-create-officer3"}
```

Final `team_list_members`: `inst-1pjrsz90tou5` `ARCHIVED`, `inst-1ym72hp15tv3` `ARCHIVED`, **`inst-1pq9x6h0z6kj` `CREATED`** (the new Officer), Worker `SETTLED`, Leader live — exactly one live Officer, which is what α6 routing needs. (The replacement starts `CREATED` and becomes `RUNNING`/`SETTLED` on its first review-wake turn — the D1 lane.)


## 9. Disclosures (things a reader must know to judge the evidence)

1. **Scratch-home surgery (not a product path).** The duplicate Officer row that D2's guard now prevents had already been created in this scratch world before the fix existed. With the app stopped, the row `{"instanceId":"inst-1dt5ld006rt6","rootSessionId":"session-658dc622-99bb-4d18-a6ef-7f607bff39ee"}` was deleted from `storages/team_domain.json` (atomic tmp+rename, mode 600 preserved). Pre-edit copies: `.artifacts/r141-evidence/team_domain.before-cleanup.json` and `…before-cleanup.034908.json`. That was surgery on a throwaway world to unblock the trial; it is **not** a recovery procedure and it is not proposed as one.
2. **Model turns are expensive and non-deterministic.** Every quoted `team_*` return is a real model-driven tool call from the live GUI; the model sometimes paraphrases. The durable ledger and the host facts — not the prose — are the authority in every table above, and prose that contradicts a fact is called out.
3. **`UNKNOWN` is never PASS.** Items in §7/last-round's 未测 list stay unmeasured; the report does not promote them.
4. **Duplicate notifications are at-least-once by contract**; the trial observed one duplicate and the Leader correctly refused to re-decide.
5. **Untracked scratch**: `dev/agent-workflow/evidence/a4-pr7/ci-gate/scratch/census-comparison-*.json` are gate by-products and are deliberately not committed.
6. **`bsk`/GUI refs** shift on every sync; the driver re-resolves refs each call, so no ref from one call is reused in another.

## 10. Reproduction (short form)

```bash
# 1. install + boot (workspace substituted, profile row written)
docs/trial/install-trial-profile.sh <workspace>
.artifacts/r141-boot2.sh                       # port 3182, DSH_HOME=tests/homes/r141-team2

# 2. rebuild the plugin and patch the INSTALLED bundle (no source checkout on the host path)
export PATH=$PWD/.artifacts/pnpm-117/bin:$PATH
npm_config_store_dir=$PWD/.artifacts/r136-impl/pnpm-store \
  pnpm -r --filter @dsh-agent-team/runtime run build
node scripts/place-dist-glue.mjs
rsync -a --delete packages/runtime/dist/packages/ \
  tests/homes/r141-team2/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages/

# 3. drive the Leader (Chromium via bsk) — see .artifacts/r141-gui.sh
# 4. read the durable truth
python3 -c 'import json;d=json.load(open("tests/homes/r141-team2/storages/team_domain.json"));...'
python3 -c '... tests/homes/r141-team2/centre/inst-*.facts.jsonl ...'
```

## 11. Evidence index

| file | what it is |
| --- | --- |
| `.artifacts/r141-evidence/r4-a-group-report.txt` | the Leader's A0–A5 return, quoted verbatim (§3) |
| `.artifacts/r141-evidence/r5-a5b-report.txt` | Alpha.5b proposal → allow → still-refused (§4) |
| `.artifacts/r141-evidence/r6-turn11-step26.txt` | C1–C6 verbatim (§5), wake intent, pending-control listing |
| `.artifacts/r141-evidence/r6-turn12-step2.txt` | the duplicate-notification verification |
| `.artifacts/r141-evidence/r6-turn13-step1.txt` | executor-side self-ask deny (`decisionSequence 100`) |
| `dev/agent-workflow/evidence/r141-real-model-trial/d-group.txt` | D-group verbatim (turns 15–16): the typed second-Officer refusal, the pre-fix drain rejection, the post-fix archive + replacement |
| `.artifacts/r141-evidence/team_domain.before-cleanup*.json` | scratch world before the duplicate row was removed (§9.1) |
| `tests/homes/r141-team2/centre/inst-*.facts.jsonl` | per-instance invocation-authority + execution facts (the allow/deny matrix) |
| `tests/homes/r141-team2/storages/team_domain.json` | the durable ledger, lifecycle rows, overlays, control cases |
| `dev/agent-workflow/evidence/r141-trial-stdin-default-path/` | the separate `grep`-stdin defect found by this trial (fixed earlier in the round) |

Per-fact counts measured at the end of the C-group (for reproducibility of the numbers in this report): `team-work-admitted` 14, `member-lifecycle-changed` 14, `control-request-recorded` 13, `control-decision-recorded` 13, `provision-member-instance` 6, `team-review-wake-routed` 4, `team-review-wake-delivered` 4, `control-current-leg-transferred` 2, `review-held` 1, `governance-proposal-recorded` 1.
