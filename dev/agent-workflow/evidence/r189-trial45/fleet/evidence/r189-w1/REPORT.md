# r189-w1 — trial world test report (tag `v0.3.0-trial.45`)

- World: `r189-w1`; port `13505`; `DSH_HOME` = `tests/homes/r189-w1`
- Host: DSH `0.2.2-rc.5` (`tests/deepseek-harness-next`, HEAD `9c2670d3`), per boot script and `package.json`
- Plugin under test: `dsh-agent-team@0.3.0-trial.45` (installed profile dependency `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.45`; installed `package.json` version `0.3.0-trial.45`)
- Method: HTTP RPC (`POST /api/<m>`, `POST /team-remote/<m>`) + on-disk JSON + host console text. **A real browser GUI was never opened (`bsk` absent).** No claim below says the GUI is fixed.
- Time base: UTC. All raw responses/JSON are in this directory; cookie jar lived in `$DSH_HOME/.probe/` and was deleted before teardown; no token is written in this directory.
- Scripts: `lib.sh` (helpers), `run-g.sh` (G sampling). A/B/C/D/E/F/H were run through the same helpers in the transcript fragments summarised below.

Environment fact (recorded, not a product verdict): when this session started (12:29Z) port 13505 was **down** (`curl` code `000`, no `ss` listener) although the provision log shows a boot at 12:27:45Z and the provisioning smoke team `team-root` exists in `team_domain.json`. I rebooted via the shipped `.artifacts/r189/boot-r189-w1.sh` (managed background job; writer lock reclaimed from the dead pid). A's own restart was a second boot at 12:34:32Z with a fresh token and a fresh cookie jar. Teardown mechanics are disclosed in §Teardown.

Fixtures: the brief's `.artifacts/r189/fixtures/` directory does **not exist** in this worktree. I used the byte-identical read-only copies from `.artifacts/r188/fixtures/` (sha256 `24916254…` for C, `c269fb2e…` for D), copied unmodified into `$DSH_HOME/blueprints/`; hashes of the copies match the sources.

**Verdict summary: A PASS, B PASS, C FAIL (C1–C5 PASS, C6 FAIL, C7 PASS), D PASS, E PASS (E1, E2), G UNKNOWN. H is a recorded known boundary, not judged.**

---

## A. New team ownership + visibility after refresh — PASS

1. Registered workspace before create (`A00-workspace-before.json`): id `1134e4fb-8208-496e-89da-7086994294a0`, path `…/tests/homes/r189-w1/trial-workspace`, `sessionIds: []`.
2. Minted client-side `session-af1b9992-0fbd-4541-abf3-21ec5eaed7b2` (no `session/create`), then `team.create` v2 (`A01-team-create.json`, HTTP 200):
   `ok:true`, `data.path="fresh-root"`, `wrote:true`, `binding.kind="team-root"`, `admitted:true`, `admissionCode="ADMISSION_OPEN"`.
3. Immediately after create (`A02-workspace-after-create.json`, `updatedAt 12:33:54.449Z`):
   `sessionIds: ["session-af1b9992-…ed7b2"]` → step 4 is true immediately.
4. `team.listRoots` v3 (`A03`): root listed, `defaultWorkspace` = the registered workspace path, `memberCount:1`, `live:true`.
5. `session/page` (`A04`): `ok:true`, cursor 2, 3 records (`permission/preset`, `sandbox/mode`, `approval/policy`) — readable.
6. Host restarted (kill managed job → port `000` → reboot → **new token** → new cookie):
   - `A06-workspace-after-restart.json`: minted id still in `sessionIds`, `updatedAt` unchanged.
   - `A07-listroots-after-restart.json`: root still listed, same `defaultWorkspace`, `memberCount:1`, `live:true`.
   - `A08-session-page-after-restart.json`: `ok:true`, cursor 3 (adds `session/end-seed`), readable.
   - Host console: `ISSUE #826: revived durable Team root 'session-af1b9992-…' in-process`.

Observation (not an A criterion): the boot-seeded `team-root` is in `team.listRoots` but was never in `workspace.json#sessionIds` before or after; see UNKNOWN.

**A = PASS.**

---

## B. A running member sees “my execution was approved” — PASS

Team = the A root. Worker created via `member.create` v9 (`B00-member-create-worker.json`):
`inst-1vz38ol1hcmx`, child `session-team-child-16ef7d477f88a92b4bfa63bc48656fb9`.
`member.send` delivered `sleep 45` (`B01`); `session/state` showed `running:true` (`B02`, cursor 6).

1. `override.mutatePermission` v7 #1 (`B03`, mutationId `b78c0578-e076-4235-8cbf-07e7f4335cc0`) →
   `{"changed":false,"reason":"mutation-proposal-pending"}`; worker still `running:true` (`B04`, cursor 20).
2. `intervention.list` v8 (`B05`) → one open `kind:"approval"` case `int-case-0sxl0qi0dts94v0jso3ro09r`, actions allow/escalate/deny.
3. `intervention.act {action:"allow"}` (`B06`) → `{"outcome":"decided"}`.
4. Resent the identical mutation (`B07`) → **`{"changed":true}`**.
   State at that instant (`B08`, cursor 21): `running:true`; queue item text begins
   `[team-perm-changed team=session-af1b9992-… instance=inst-1vz38ol1hcmx generation=1]`, with
   `mutationId: b78c0578-…`, `changedAt: 2026-12-06T12:38:21.384Z`, `ruleCount: 1`.
5. Worker records (`B09`): `seq=21`, type `agent/inbox/spliced`, `data.target="next-step"`, inserted text is the same
   `[team-perm-changed …]` block.

**B = PASS.**

---

## C. Permanently refused `member.create`: identity + ledger closeout — **FAIL** (C6 does not meet its contract)

Fixture copied byte-identically to `$DSH_HOME/blueprints/`; blueprint `r186.ask.unenforceable` revision 1.

1. Loading succeeds: `catalog.list` lists it (`C00`), `catalog.get` returns `ok:true` with contentHash `sha256:45e55fbc…` (`C01`).
2. `team.create` v2 accepts a fresh root (`C02`, `path:"fresh-root"`). The refusal happens at `member.create`, as the brief says.
3. `member.create` v9 with fixed **TK-C `fcf2b8d6-5e41-4a17-a086-2b6e2d1a3c9b`** (`C03`, HTTP 200 + `result.ok:false`):
   - outer `code` = **`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`**
   - `details.cause.details.causeCode` = **`MEMBER_ASK_UNENFORCEABLE`**
   - `details.cause.details.causeName` = **`TeamServiceInstallError`**
   - `details.cause.details.providerCode` = `ACTIVATION_CHILD_SESSION_CREATION_FAILED`; `source="activation-provider"`
   - message (verbatim start): `activation: child-session creation failed for member 'inst-0r1imfk1lryo': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. … Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask … or remove the ask rule from capabilities.permissions.ask.`
   - Zero side effects beyond the H boundary (`C15-side-effects.json`): only `inst-leader` in `member_instances`; 0 session bindings for the root; 0 pending interventions (`C06`); no `/work/report.md` and no `trial-workspace/report.md` (`C07`).
4. **Ledger closeout — PASS** (`C04-domain-immediately-after.json`): the new operation row is
   `op-00tivki0eyj62v1n4huvc0ug`, **`phase:"FAILED"`**, `generation:2`, `childSessionId` absent,
   `failureDiagnostic` (verbatim):
   > activation: step 13 (child-session creation) was permanently refused for member 'inst-0r1imfk1lryo' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)
   It contains `MEMBER_ASK_UNENFORCEABLE`, `step 13`, `never created`. The C team has no such member instance. (The intermediate PREPARED generation was not caught; this is listed under UNKNOWN.)
5. **Same-token replay — FAIL** (`C11-replay-same-token.json`): replaying the identical call with TK-C returns
   outer **`TEAM_RUNTIME_DURABLE_WRITE_FAILED`** — not the required `TEAM_RUNTIME_OPERATION_FAILED` — and
   `details.failureDiagnostic` is **`null`**. The diagnostic text does exist, but one level deeper at
   `details.cause.details.failureDiagnostic` (and `providerCode:"ACTIVATION_OPERATION_FAILED"`).
   The semantic half is right: no new operation row (3 → 3, `C12`), no new install effect (no new child
   session; the two orphan sessions correspond one-for-one to the two policy refusals, not to the replay),
   and the host console contains **zero** `TeamServiceInstallError` lines (so no second install is observable).
6. **New token — PASS** (`C13`, TK-C2 `0461db14-d1da-49f6-8495-a12ecfb2df1b`): again
   `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` with the same `causeCode`, and a **second `FAILED`** row
   `op-0fe6jar0a91ubu06gsj7x1y1` (`C14`); no new `PREPARED`.

**C = FAIL**, solely because C6's public error identity/location does not match the stated contract.
C1–C5 and C7 pass.

---

## D. ask lane without `request-control` — PASS

Fixture copied byte-identically; blueprint `r186.ask.without.control` revision 1.

- `catalog.get` (`D01`, HTTP 200 + `ok:false`): outer `TEAM_BLUEPRINT_SOURCE_INVALID`;
  `details.cause.details.code == "MEMBER_ASK_WITHOUT_CONTROL"`; path `$.memberEnvelopes[0].envelope.allow`.
  Message names `request-control` and the fix: “… Authoring fix: add 'request-control' to memberEnvelopes for 'worker' (or, if the hold is not intended, drop the ask lane from capabilities.permissions.ask). (source: D-ask-without-control.yaml)”
- `catalog.list` (`D02`) still lists the id (the file is loadable; the document is rejected when parsed).
- `team.create` on the same id (`D03`): rejected with the same `TEAM_BLUEPRINT_SOURCE_INVALID` / `MEMBER_ASK_WITHOUT_CONTROL` (not `internal-error`).

**D = PASS.**

---

## E. Existing real flow regression — PASS

### E1. `trial-team` rev 4: Leader → worker → held `bash` → Officer allow → execution

Fresh root `session-dee7d7d7-15b4-40da-bcf7-bc6bce828526` (`E00`), human prompt `E01` (`accepted:true`), real model. Ordered facts from `E06-ledger.json`:

| seq | time (UTC) | fact |
|---|---|---|
| 13 | 12:38:39 | `provision-member-instance` Officer `inst-1ntrmqr1vesl` |
| 14 | 12:38:44 | `provision-member-instance` worker-1 `inst-0ty03eg07mr4` |
| 15 | 12:38:45.483 | `team-work-admitted` `bash echo hello` (leader delegate) |
| 16 | 12:38:45 | `activity-interval-opened` |
| 17 | 12:38:46 | `control-request-recorded` `case-0p16ztl0zyopt20w6aw1z06p` |
| 18/19 | 12:38:46.961/.978 | `team-review-wake-routed` / `-delivered` to Officer child `…5e9bfde1…` |
| 20 | 12:38:52 | `control-decision-recorded` decision **allow**, decider Officer |
| 21 | 12:38:52 | `team-coordination-recorded` progress completed |
| 22/23 | 12:38:52 | `activity-progress-recorded` / `activity-interval-closed` |
| 24 | 12:38:53 | `member-lifecycle-changed` worker → SETTLED |

Worker page (`E05`) `seq=20` `tool/call bash {"command":"echo hello"}` → `seq=21` `tool/result`
`"hello\n[Command finished with exit code 0]"`, `isError:false`. Officer page (`E08`) has the
`[team-review-wake …]` splice at `seq=3`, `team_list_pending_control` `seq=16`, and
`team_resolve_control` `seq=22` → `seq=23` `{"status":"control-resolved",…}`.
Final projection (`E09`): worker-1/Officer `SETTLED`, `pendingControlCount` not present; `intervention.list` empty (`E07`).
For this root, both `operations` rows are `COMMITTED` (`F-final-team-domain.json`) — **no `PREPARED` residual**.

### E2. agent presets

`agentPresets/list` (`E10`): `standard, ptc, minimal, cordis, a5sf-governed-member, team-standard (60), team-cordis (61)`.
`agentPresets/read` (`E11`): both return real content — `team-standard` 5489 chars, `team-cordis` 5376 chars (not empty shells).

**E = PASS.**

---

## G. Badge data source after completion — UNKNOWN (data source is not unambiguous)

The `echo hello` task is confirmed complete (E1). Sampled 6× at 10 s intervals (12:39:49Z–12:40:39Z) with
`team.getProjection` v9, `session/list`, `team.listRoots` v3 (`run-g.sh`, `G-samples.jsonl`, `G-proj-*`,
`G-sessions-*`, `G-roots-*`, `G-domain-*`):

| sample | members | child sessions running | operations | roots |
|---|---|---|---|---|
| 1–6 (identical) | worker-1 SETTLED, Officer SETTLED, leader RUNNING | **all 11 entries `running:false`** every sample | both `COMMITTED` | E root `live:true, memberCount:2` |

The only “running” marker is the root **Leader** (`inst-leader`, `lifecycle:"RUNNING"`, `childSessionId:null`,
`activity:null`); its root session is `running:false` with an empty queue (`E11b-leader-state.json`:
`{"cursor":48,"active":true,"running":false,"queue":[],"pendingInput":[]}`). If the badge consumes
`session.running`/active turns the answer is 0 (PASS); if it consumes `member.lifecycle`, it shows a permanent
1 running (FAIL). The consumer is not observable without the GUI/browser, which was never opened.

**G = UNKNOWN**, with the reason above. No claim is made about the GUI badge.

---

## F. Honesty self-check

- **Seen (raw bytes in this directory):** every verdict rests on HTTP response bodies, `session/page`
  records, `workspace.json`, `storages/team_domain.json`, `session_projcache/*.json`, or host console text.
  Specifically: A's workspace before/after/restart and `session/page`; B's `changed:false → allow → changed:true`,
  `running:true`, and the `seq=21` `[team-perm-changed` splice; C's literal error object, the `FAILED`
  operation row with its diagnostic, and the replay response; D's two rejections; E's ordered ledger/wake/
  decision/tool-result chain and preset bodies; G's six samples; H's orphan byte/seq facts.
- **Inferred (not observed):** that the GUI team list reads `workspace.json`, that the badge consumes a
  particular field, and that an empty orphan session is user-visible.
- **UNKNOWN:** (1) which field the GUI badge consumes (G); (2) the exact PREPARED→FAILED intermediate
  generation for C (only the final `generation:2` was captured); (3) whether the boot-seeded `team-root`
  being absent from `workspace.json.sessionIds` is intended; (4) browser rendering/refresh — **the real
  browser GUI was never opened, and that statement still holds.**
- **PREPARED question:** in `tests/homes/r189-w1/storages/team_domain.json` at the end of the run there are
  **no** `phase:"PREPARED"` operation rows — `PREPARED=none` (phases: 5 `COMMITTED`, 2 `FAILED`; `F-final-team-domain.json`).

---

## H. Known boundary — rc.5 empty orphan child sessions (recorded, **not** counted as FAIL)

Two blank orphan child sessions were left by the two policy refusals (one each; the same-token replay left none):

| id | file bytes | created (UTC) | `isSeeded` | projcache rows | all `seq:-1`? | in `workspace.json#sessionIds`? |
|---|---|---|---|---|---|---|
| `session-team-child-b5a0ef4d9383f473805c41e1b50ed826` | 214 | 12:36:31 | false | 31 | **yes** | **no** |
| `session-team-child-4e8db80373a9e644bc814b36cd49f7f5` | 214 | 12:37:18 | false | 31 | **yes** | **no** |

Raw details in `H-orphans.json`; paths are under
`tests/homes/r189-w1/sessions/--home-armourpiercer-…-trial-workspace--/<id>/session.v4.jsonl.zstd`.
The other two `session-team-child-*` directories (`d45427…`, `e899c4…`) are real child sessions with
`seq ≥ 2` (A's leader and the provisioning Officer), not orphans. This matches the brief's rc.5
“announce-before-setup” boundary; it is **not** marked fixed and not counted as a .45 regression.

---

## Product defects found

1. **Same-token replay of a terminally FAILED `member.create` is mislabelled on the wire.** With TK-C the
   replay returns `TEAM_RUNTIME_DURABLE_WRITE_FAILED` (contract wanted `TEAM_RUNTIME_OPERATION_FAILED`) and
   puts the diagnostic only at `details.cause.details.failureDiagnostic` (`details.failureDiagnostic` is null).
   Evidence: `C11-replay-same-token.json`, `C16-replay-verdict.json`; the terminal row and its text are
   correct in `C04-domain-immediately-after.json`.
2. **Known boundary (not a .45 regression):** two empty rc.5 orphan child sessions with all-`seq:-1`
   projection rows, one per permanently refused `member.create` (H table, `H-orphans.json`).
3. Observation only (not a defect verdict): `b-worker` in the B team ends as lifecycle `CREATED` while
   E's delegated `worker-1` ends as `SETTLED`; no criterion covers this and no user-visible effect was tested.

---

## Teardown

- Managed host job stopped; port waited to `000`; PID file cleared; shipped teardown script run for the record.
- `port-after.txt` (verbatim): `teardown r189-w1: portAfter=000 ss=EMPTY`
- Cookie jar deleted; host log copied redacted to `F-host-boot-redacted.log`; no token/API key in this directory.
- No tracked file was modified; no git operation was run; `:3080`, `~/.dsh`, `~/.bsk` and other worlds were not touched.
