# r189-w3 — world report (DSH Team-mode trial `v0.3.0-trial.45`)

- world: `r189-w3` · host: **rc.5** (`tests/deepseek-harness-next`, `dsh-v0.2.2-rc.5`) · port **13507**
- worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
- DSH_HOME: `tests/homes/r189-w3`; installed plugin `profiles/web/node_modules/dsh-agent-team/package.json` → `0.3.0-trial.45`
- Tag bytes verified in the world profile. All probes over DSH web HTTP RPC + team-remote; **no real browser GUI was opened**.
- Fixtures: brief names `.artifacts/r189/fixtures/`, which does not exist; `README-infra.md` says fixtures rolled to `.artifacts/r188/fixtures/`. Used the r188 copies read-only, sha256 recorded (`C-fixture-sha256.txt`, `D-fixture-sha256.txt`).
- Host restarted once (boot 1 → boot 2) for A; everything else ran on boot 2 except C/D, which ran on boot 1.
- **Pre-existing state before my first probe** (not mine): a `team-root` smoke team created at `2026-12-06T12:27:51Z` with one COMMITTED Officer operation and a bound child `session-team-child-e899c4025fb8a19be3ff6cfbb626cc76`; `workspace.json` had `sessionIds: []`. Recorded, left untouched.

**Verdicts: A PASS · B PASS · C FAIL (only sub-check C6 fails; C4/C5/C7 pass) · D PASS · E PASS · G PASS (data source; leader structural RUNNING — see G) · F self-check · H known boundary**

---

## A. New team ownership + survives restart — PASS

Minted root `session-e8b5627c-fe68-4c8d-9cd2-2cb27fb1d78e` (no prior `session/create`), `team.create` v2, `trial-team` rev 4, workspace = `.../tests/homes/r189-w3/trial-workspace`:

- `A-create.json`: `{"ok":true,"path":"fresh-root"}`, durable wrote Leader row.
- immediately after create, `A-workspace-after-create.json`:
  `{"path":".../r189-w3/trial-workspace","sessionIds":["session-e8b5627c-…"],"has":true}` (before: `sessionIds: []`).
- `A-listroots-after-create.json` → `{"rootSessionId":"session-e8b5627c-…","live":true,"memberCount":1,"defaultWorkspace":".../trial-workspace"}`.
- `A-sessionpage-after-create.json` → `ok:true`, 3 records.
- **cold restart** (host job killed, `port 13507` went `000`, boot 2 at `12:35:01Z`, fresh cookie):
  - `A-workspace-after-restart.json` still lists the root (`has:true`);
  - `A-listroots-after-restart.json` → same root, `live:true`, `defaultWorkspace` unchanged;
  - `A-sessionpage-after-restart.json` → `ok:true`, 4 records (post-restart `session/end-seed`).
  Boot 2 log: `ISSUE #826: revived durable Team root 'session-e8b5627c-…' in-process`.
  All four checks true → PASS.

## B. A RUNNING member sees "my execution was approved" — PASS

Worker `inst-10kf9n30g2sz` (child `session-team-child-f0be7d9918bd57976605e14c9182fe38`) put into RUNNING with a delegated `sleep 90; echo done-90` (`B-prompt-long.json`; polled `B-proj-poll.json` → poll 1 `SETTLED`, poll 2 `RUNNING`).

Two-step human mutation (`B-mutate-params.json`):
1. `B-mutate-1.json` → `{"changed":false,"reason":"mutation-proposal-pending"}`
2. `B-interventions-1.json` → open approval `int-case-006y4mf0brc0hi19smj7p0mt`; `B-act-1.json` → `{"outcome":"decided"}`
3. same mutation again (`B-mutate-2.json`) → `{"changed":true}`

At `changed:true` (`B-projection-changed.json`):
`{"instanceId":"inst-10kf9n30g2sz","lifecycle":"RUNNING","residency":"resident","lastActivityAt":"2026-12-06T12:36:43.120Z"}`

Worker record (`B-worker-page-changed.json`):
`seq=36 type=agent/inbox/spliced target="next-step"` with inserted text
`[team-perm-changed team=session-e8b5627c-… instance=inst-10kf9n30g2sz generation=1] … snapshotId: …#inst-10kf9n30g2sz#1 … mutationId: b3b2c473-… changedAt: 2026-12-06T12:36:42.993Z ruleCount: 1 reason: probe` (`B-perm-changed-text.txt`).
`changed:true` **and** the notification text is really in the worker log → PASS.

## C. Permanently rejected `member.create` — **FAIL** (C6 only)

C4/C5/C7 pass, C6 fails on the outer error code. Fixture copied byte-identically (`C-fixture-sha256.txt`, sha256 `24916254…7adc`); `catalog.list` lists `r186.ask.unenforceable`; `catalog.get` returns real content (`C-catalog-get-fixed.json`, rev 1) — **load succeeds**.
`team.create` v2 succeeds: `C-create.json` → `{"ok":true,"path":"fresh-root","root":"session-f76c4502-ab54-415d-a7d0-5a91f5437537"}`.
Tokens used: `TK-C = c1890000-0000-4000-8000-0000000000c1`, `TK-C2 = …c2` (`C-tokens.txt`).

**C4 — rejection identity (PASS).** `C-member-create.json`:
```
result.ok:false
result.error.code = "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED"
result.error.details.cause.details.causeCode = "MEMBER_ASK_UNENFORCEABLE"
result.error.details.cause.details.causeName = "TeamServiceInstallError"
result.error.details.cause.details.providerCode = "ACTIVATION_CHILD_SESSION_CREATION_FAILED"
```
message (verbatim, `C-member-create-message.txt`):
`activation: child-session creation failed for member 'inst-1ro2x2k1i6p1': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.`
Zero side effects: members `["inst-leader"]`, member bindings for root `0`, pending interventions `0`, `/work/report.md` absent.

**C5 — ledger close (PASS).** `C-op-matched.json` / `C-domain-after-attempt1.json`:
```
operationId op-1jy52y6170j55j0m6r65g1hu
phase "FAILED"   generation 2   childSessionId null
failureDiagnostic: "activation: step 13 (child-session creation) was permanently refused for member 'inst-1ro2x2k1i6p1' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)"
```
contains `MEMBER_ASK_UNENFORCEABLE` + `step 13` + `never created`; no `member_instances` row for that instance (0). Generation increase was **not** captured in an intermediate PREPARED state (see UNKNOWN).

**C6 — same-token replay: FAIL.** `C-member-create-replay.json`:
```
result.ok:false
result.error.code = "TEAM_RUNTIME_DURABLE_WRITE_FAILED"        <-- expected TEAM_RUNTIME_OPERATION_FAILED
result.error.message = "activation: the durable operation 'op-1jy52y6170j55j0m6r65g1hu' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken"
result.error.details.failureDiagnostic = null                  <-- expected non-empty here
result.error.details.cause.details.providerCode = "ACTIVATION_OPERATION_FAILED"
result.error.details.cause.details.failureDiagnostic = "<the C5 text>"   (nested one level deeper)
```
No new operation row (`ops` 3 → 3, `C-ops-counts.txt`), no new orphan child session, and no second installation error in the response. `TEAM_RUNTIME_OPERATION_FAILED` does not exist in the installed closed set (`grep` over installed `dispatch.js`/`activation` dist finds only `ACTIVATION_OPERATION_FAILED`).
**C7 — new token (PASS).** `C-member-create-newtoken.json`: `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + same `causeCode`; ledger gets a **second FAILED row** `op-1p2dskl149mfm81bug457191` (label `w-ask-2`, `childSessionId:null`, same diagnostic text), `ops` 4, no PREPARED.

## D. ask lane without `request-control` — PASS

Fixture sha256 `c269fb2e…67d10`. `catalog.get` (`D-catalog-get.json`) → HTTP 200 + `result.ok:false`:
`code="TEAM_BLUEPRINT_SOURCE_INVALID"`, `details.cause.details.code="MEMBER_ASK_WITHOUT_CONTROL"`, `path="$.memberEnvelopes[0].envelope.allow"`, message names `request-control` and the authoring fix.
`team.create` same id/rev (`D-create.json`) → identical code/cause (not `internal-error`). PASS.

## E. Existing real flow — PASS

**E1 shipped `trial-team` rev 4** (reusing the A root): Leader prompt (`E-prompt-1.json` → `ok:true`) created worker `inst-10kf9n30g2sz` + Officer `inst-0bko4hx1wtxk`, delegated `echo hello`, control chain ran and the worker executed.
Ledger (`E-ledger.json`, `team.getLedgerPage` v8), ordered:
```
2 provision-member-instance (Officer)   3 provision-member-instance (worker)
4 team-work-admitted action=delegate    5 activity-interval-opened
6 control-request-recorded kind=leader-approval requestId=ctrl-0szwgpk1ttg22t1do8z821m2
7 team-review-wake-routed (review-wake) 8 team-review-wake-delivered
9 control-decision-recorded decision=allow (same requestId)
10 activity-interval-closed             11 member-lifecycle-changed action=delegate
```
Worker session (`E-worker-page-worker.json`): `tool/call` bash `echo hello` seq 20 → `tool/result` seq 21 text `"hello\n[Command finished with exit code 0]"`, `isError:false`; `turn/end` seq 27. Projection after: Officer SETTLED, worker SETTLED, leader RUNNING (structural).
No PREPARED operation for this team: `E-operations.json` = Officer COMMITTED + w-1 COMMITTED. PASS.
**E2 presets** (`E-presets-list.json`): `standard, ptc, minimal, cordis, a5sf-governed-member, team-standard, team-cordis`; `agentPresets/read` → `team-standard` 5489 chars, `team-cordis` 5376 chars, both `ok:true` real content. PASS.

## G. Badge data source after completion — PASS (data source only)

Last delegated task (`sleep 90; echo done-90`) confirmed done in the worker page (`G-worker-wait.json`: `done-90\n[Command finished with exit code 0]`, 2nd `turn/end`; worker `SETTLED`) before sampling.

6 samples × 10 s (`G-samples.json` / `G-proj-N.json` / `G-sessions-N.json` / `G-roots-N.json`), 12:38:30Z … 12:39:21Z, **all six identical**:
- members: Officer `SETTLED`, worker `SETTLED`, **leader `RUNNING`** (every sample, `residency:"resident"`);
- `session/list`: `running: []` (all 8 sessions `running:false`, including the root);
- `team.listRoots` v3: same 3 roots, `live:true`, memberCount stable;
- operations for the team: 2 rows, both `COMMITTED`; global PREPARED scan = 0.

No non-leader member / child session / operation stays running after completion, so the counted badge source is terminal. **Caveat:** the Leader row stays `RUNNING` in `getProjection` with no live turn; the literal "any member" wording of the brief is therefore not met by that row. This matches the known R158-D1 structural read (leader lifecycle is derived per frame, not work). This is a data-source measurement, **not** a GUI/badge verification.

## F. Honesty self-check

- **Seen directly (raw bytes on disk):** A create/workspace/listRoots/session-page before and after the cold restart; B's pending→act→changed:true and the seq-36 `[team-perm-changed` record at RUNNING; C's typed rejection, FAILED ledger row + full diagnostic, replay error body, second FAILED row on new token, `C-ops-counts.txt`; D's two `MEMBER_ASK_WITHOUT_CONTROL` refusals; E's ledger order 2–11, exact `hello` stdout, preset content; G's six identical samples; H's two empty child sessions.
- **Inferred:** that the GUI badge count excludes the leader row (from the known R158-D1 client derivation; not exercised in this world); that the two empty child sessions were left by C attempt 1 and C attempt 3 (ids/time/labels match the FAILED rows, but no crash-path trace).
- **UNKNOWN:** see list below.
- The sentence "real browser GUI was not opened" is still true for this world.
- **PREPARED rows in `<home>/storages/team_domain.json` right now: `PREPARED=none`** (`F-prepared-rows.json`, `prepared_count=0`). There are 4 rows total: 3 COMMITTED (one pre-existing smoke `team-root` Officer + A team Officer + A team w-1) and 2 from C are FAILED. No operation from A/B/E/D/G is PREPARED.

## H. Known boundaries (recorded, not FAIL)

1. **rc.5 empty orphan child sessions** left by the two permanently-refused `member.create` activations (no binding, not in `workspace.json`):
```
session-team-child-5ea46a6d0e83f3f36caa23646ad9e7d5  session.v4.jsonl.zstd=213B jsonlLines=1 projcache=5688B seqs=[-1] binding=false inWorkspace=0
session-team-child-20e5e60e2f3dcab77c7544e2e321c3ad  session.v4.jsonl.zstd=213B jsonlLines=1 projcache=5688B seqs=[-1] binding=false inWorkspace=0
```
Both decompress to exactly one header line: `{"type":"session","version":4,"id":"…","createdAt":…,"cwd":".../trial-workspace","isSeeded":false,"delegationDepth":0}` (`H-orphan-20e5-header.txt`). Paths in `H-orphan-sessions.txt`. The same-token replay produced **no** third session — supporting evidence that it did not re-run setup.
2. **GUI never opened** — all ownership/badge conclusions come from on-disk JSON and RPC bytes only.
3. **`lastActivityAt` is fresh in every sample** (equal to the sample time for all three members, 6/6). Known read-face behavior, recorded.
