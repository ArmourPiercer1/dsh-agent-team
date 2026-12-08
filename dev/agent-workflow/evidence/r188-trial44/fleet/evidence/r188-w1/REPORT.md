# r188-w1 — trial world test report (tag `v0.3.0-trial.44`)

- World: `r188-w1`
- Host: rc.5 (DSH 0.2.2-rc.5)
- Port: `13501`
- Plugin under test: `dsh-agent-team@0.3.0-trial.44` (clean install from the tag; provision log `.artifacts/r188/logs/provision-r188-w1.log`; installed `package.json` version read as `0.3.0-trial.44`)
- `DSH_HOME`: `tests/homes/r188-w1`
- Boot: the shipped `.artifacts/r169/boot-r188-w1.sh` sources `$WT/.env`, which does **not exist** in this worktree (the real file is `<repo>/.env`). To keep the boot command otherwise identical I used `boot-r188-w1-fixed.sh` in this directory, which differs **only** in that one path. All other boot/teardown conditions (setsid, own DSH_HOME, port 13501, kill process group) were followed.
- Method: HTTP only (`POST /api/<method>`, `POST /team-remote/<method>`) + on-disk JSON/JSONL. **A real browser GUI was never opened (no `bsk` on this machine).** No statement below says the GUI is fixed.
- Time base: UTC (`2026-12-06T…Z`).
- Cookie jar lived in `$DSH_HOME/.probe/` and was deleted before teardown; no token is written in this directory. `host-1.log` / `host-2.log` are the host console logs with `token=<REDACTED>`.

Verdict summary: **A PASS, B PASS, C FAIL (the new error identity is exactly right; the "zero side effects" clause is not), D PASS, E PASS, G UNKNOWN.**

---

## A. New team ownership + visibility after refresh — PASS

1. Registered workspace before create (`A00-workspace-before.json`): id `c57e79f2-d875-4be3-860c-4e1e0cc9749b`,
   path `.../tests/homes/r188-w1/trial-workspace`, `sessionIds: []`.
2. Minted `session-5ae9d1bc-6ba5-4879-9338-93459bb216bb` client-side (no `session/create`), then
   `team.create` v2 (`A01-team-create.json`, HTTP 200): `ok:true`, `data.path="fresh-root"`,
   `wrote:true`, `binding.kind="team-root"`, `admitted:true`, `admissionCode="ADMISSION_OPEN"`.
3. Immediately after (`A02-workspace-after-create.json`, updatedAt `11:11:18.719Z`):
   `sessionIds: ["session-5ae9d1bc-…b216bb"]` → step 4 **true immediately**.
4. `team.listRoots` v3 (`A03-listroots-before-restart.json`): the new root is listed with
   `defaultWorkspace` equal to the workspace path, `memberCount:1`, `live:true`.
5. `session/page` (`A04-session-page-before-restart.json`): `ok:true`, cursor 2, three records
   (`permission/preset`, `sandbox/mode`, `approval/policy`) — the record is readable.
6. Host restarted: kill job → `portBefore=000`, `ss` empty → reboot (`host-2.log`), new token, new cookie.
   - `A06-workspace-after-restart.json`: the minted id **is still** in `sessionIds`; path/updatedAt
     unchanged (`11:11:18.719Z`).
   - `A07-listroots-after-restart.json`: root still listed, `defaultWorkspace` unchanged, `live:true`.
   - `A08-session-page-after-restart.json`: `ok:true`, cursor 3 (adds `session/end-seed`), readable.

Observation (not an A criterion): the shipped profile's `bootPhase: create-or-open` root `team-root`
was created at `11:07:17.548Z` by the host boot itself; as in the previous round it is **not** in
`workspace.json.sessionIds`, while the client-minted root is.

**A = PASS.**

---

## B. Running member sees "my execution was approved" — PASS

Team: A root `session-5ae9d1bc-…`. Worker created with `member.create` v9
(`B00-member-create-worker.json`): `inst-0sqjz7d1vc03`, child `session-team-child-cc14f0201a85c4a532c954a33939d5f9`.
`member.send` delivered `sleep 45` (`B01-member-send.json`); worker `session/state` at that point:
`{"cursor":20,"active":true,"running":true,"queue":[]...}`.

1. `override.mutatePermission` v7 #1 (`B03-mutate-1.json`) → `{"changed":false,"reason":"mutation-proposal-pending"}`.
   Worker still `running:true` (`B04-state-at-mutate.json`).
2. `intervention.list` v8 (`B05-interventions.json`) → one open `kind:"approval"` case
   `int-case-0al4rq111jqd7g0hrrwj70gl`, legal actions allow/escalate/deny.
3. `intervention.act {action:"allow"}` (`B06-intervention-act.json`) → `outcome:"decided"`.
4. Resent the identical mutation (`B07-mutate-2.json`) → **`{"changed":true}`**.
   State at that instant (`B08-state-at-changed.json`): `cursor:21`, `running:true`, queue contains
   `[team-perm-changed team=session-5ae9d1bc-… instance=inst-0sqjz7d1vc03 generation=1]` with
   `mutationId: d0197d03-2d8f-4c05-b8a7-611abc9bf000`, `changedAt: 2026-12-06T11:14:37.224Z`, `ruleCount:1`.
5. Worker records (`B09-worker-page-after-mutation.json`): `seq=21`, type `agent/inbox/spliced`,
   time `11:14:37.234Z`, `data.target="next-step"`, inserted text starts
   `[team-perm-changed team=session-5ae9d1bc-… …]`.

**B = PASS**: `changed:true` while genuinely running, and the `[team-perm-changed` text is in the worker
inbox (next-step) with matching mutationId/changedAt.

---

## C. ask lane cannot be honoured: the refusal must say who it is — **FAIL** (error identity correct; zero-side-effect clause violated)

Fixture `C-ask-unenforceable.yaml` was **copied unmodified** from the read-only previous-world copy
(`tests/homes/r186-w1/blueprints/` — the brief's `.artifacts/r186/fixtures/` path does not exist in this
worktree) into `$DSH_HOME/blueprints/`. Blueprint `r186.ask.unenforceable` revision 1.

1. Loading succeeded: `catalog.list` 200 (`C00`), `catalog.get` 200 `ok:true` (`C01-catalog-get.json`).
2. `team.create` v2 on a fresh minted root `session-b43c638e-3bd5-44e1-b150-691ec10c461d`
   (`C02-team-create.json`): **accepted** (`fresh-root`, `wrote:true`, `ADMISSION_OPEN`). The
   refusal does **not** happen at `team.create`; it happens when the offending `worker` Member is
   activated. (Same location as the previous round; the brief's step said `team.create`.)
3. `member.create` v9 `worker` (`C03-member-create.json`, HTTP 200, `result.ok:false`) — exact bytes:
   - outer `code` = **`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`**
   - `details.cause.code` = `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`
   - `details.cause.details.causeCode` = **`MEMBER_ASK_UNENFORCEABLE`**
   - `details.cause.details.causeName` = **`TeamServiceInstallError`**
   - `details.cause.details.providerCode` = **`ACTIVATION_CHILD_SESSION_CREATION_FAILED`**
   - `details.cause.details.rootSessionId` = `session-b43c638e-…`, `instanceId` = `inst-14mtw0i1r92u`,
     `source` = `activation-provider`
   - There is **no** top-level `details.causeCode`; the fields above are the actual paths.
   - Message (verbatim; also in `C03-member-create.json`):
     > activation: child-session creation failed for member 'inst-14mtw0i1r92u': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.
4. Surfaces after the refusal: projection (`C05b`) shows only `inst-leader` (lifecycle RUNNING),
   `ledger.totalEntries:0`, `pendingControlCount:0`; `intervention.list` is empty (`C06b`);
   `/work/report.md` and `<workspace>/report.md` do not exist (`C07-file-absence.txt`).

**Why FAIL:** the error identity half is exactly what this round promised — outer
`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` (not `DURABLE_WRITE_FAILED`, not `internal-error`), with
`MEMBER_ASK_UNENFORCEABLE` / `TeamServiceInstallError` / `ACTIVATION_CHILD_SESSION_CREATION_FAILED`.
But the brief's "side effects still zero" clause does not hold, measured in durable bytes:
- an **orphan blank child session** `session-team-child-a20ccf302d9335cd981457bc8387504d` was created at
  `11:12:24.865Z` (the failed activation), has `agentAvailable:false`, `blank:true`, `cursor:-1`,
  and **0 references in `storages/team_domain.json`** (`C09-session-list.json`, page read returned no records);
- a durable **`operations` row `op-0w1a3i50rk2pw80hce25j0pt` remains `phase:"PREPARED"`** for
  `provision-member-instance` of `inst-14mtw0i1r92u` in `storages/team_domain.json`.
  World-wide there are 6 operation rows: 5 `COMMITTED` + this 1 `PREPARED` (only the failed C
  activation); it is not exposed by `team.getProjection`/`getLedgerPage`, which report 0 entries.
So a policy-resolved refusal still leaves the same durable residue a storage failure used to leave.

---

## D. ask lane but envelope lacks `request-control` — PASS

Fixture `D-ask-without-control.yaml` copied unmodified; blueprint `r186.ask.without.control` rev 1.

1. `catalog.get` (`D01-catalog-get.json`) HTTP 200, `ok:false`, outer code
   **`TEAM_BLUEPRINT_SOURCE_INVALID`**; `details.cause.details`:
   `{"path":"$.memberEnvelopes[0].envelope.allow","templateId":"worker","code":"MEMBER_ASK_WITHOUT_CONTROL",
   "reason":"member-ask-without-control","askTools":["write"],"domainCode":"MALFORMED_DTO",
   "sourceName":"D-ask-without-control.yaml"}`. Message names `request-control` and the authoring fix.
   `catalog.list` (`D02`) marks the revision broken with the same message.
2. `team.create` v2 on fresh root (`D03-team-create.json`): refused with the **same** outer code
   `TEAM_BLUEPRINT_SOURCE_INVALID` and nested `code:"MEMBER_ASK_WITHOUT_CONTROL"` — not `internal-error`.

**D = PASS.**

---

## E. Existing real flow regression — PASS

### E1. trial-team rev 4: Leader → worker → held bash → Officer allow → execution

Fresh root `session-d9309350-b93f-43fa-840a-634cf77a85fd` (`E00-team-create.json`), human prompt
`E01-prompt-leader.json` (`accepted:true`); real model turns.

| # | time (UTC) | fact | evidence |
|---|---|---|---|
| 1 | 11:15:03.829 | Leader delegates `echo hello`; worker `inst-15uuxkt1xehz` child `…5fa8641d…` | `E06-ledger.json` seq 15 |
| 2 | 11:15:05.757 | worker `tool/call` name=`bash` arguments `{"command":"echo hello"}` | `E05-worker-page.json` seq 20 |
| 3 | 11:15:05.845 | `control-request-recorded`, `approvalCaseId case-1tc4ga716neyb81nf337d0xu`, request `ctrl-1g6cra107su3ja1ugejc30ji` | `E06` seq 17 |
| 4 | 11:15:05.877 / .898 | `team-review-wake-routed` / `team-review-wake-delivered` to Officer `inst-0drwj6311qfr` | `E06` seq 18/19 |
| 5 | 11:15:05.9 | Officer `agent/inbox/spliced` `[team-review-wake …]` (target `next-turn`) | `E08-officer-page.json` seq 3 |
| 6 | 11:15:05.9 | Officer calls `team_list_pending_control` then `team_resolve_control` | `E08` seq 16/17, 22/23 |
| 7 | 11:15:13.441 | `control-decision-recorded` decision **allow**, decider `inst-0drwj6311qfr` | `E06` seq 20; `E08` seq 23 `status:"control-resolved"` |
| 8 | 11:15:13.981 | worker `tool/result` `hello\n[Command finished with exit code 0]`, `isError:false` | `E05` seq 21 |
| 9 | 11:15:15.818 / .824 | worker `turn/end` completed; `activity-interval-closed` | `E05` seq 27; `E06` seq 21 |

Residuals: final projection (`E09-projection-final.json`) `pendingControlCount:0`,
`totalEntries:10`; `intervention.list` empty (`E07`); for this root the durable `operations` table
has two rows, **both `COMMITTED`** (no `PREPARED`). Leader remained lifecycle `RUNNING` (see G).

**E1 = PASS.**

### E2. agent presets — PASS

`agentPresets/list` (`E10-presets-list.json`): `team-standard` (order 60) and `team-cordis` (order 61)
are both present next to the stock presets.
`agentPresets/read` returns real content: `team-standard` 5489 bytes (`E11-preset-team-standard.json`),
`team-cordis` 5376 bytes (`E11-preset-team-cordis.json`); neither empty nor broken.

---

## G. Does the badge data source get stuck "running"? — UNKNOWN (honest measurement, data source is not unambiguous)

Setup: E team after the `echo hello` task was confirmed complete (step E1 row 9; projection worker
`SETTLED`). Sampled 6 times, 10 s apart (`run-g.sh`, raw `G-proj-*.json`, `G-sessions-*.json`,
`G-roots-*.json`, bundle `G-samples.json`), 11:16:10Z–11:17:00Z:

| sample | at | members | child sessions running | pendingControl | latestSeq |
|---|---|---|---|---|---|
| 1 | 11:16:10Z | officer SETTLED, worker SETTLED, leader RUNNING | none (`running:false` for all 9) | 0 | 22 |
| 2 | 11:16:20Z | same | none | 0 | 22 |
| 3 | 11:16:30Z | same | none | 0 | 22 |
| 4 | 11:16:40Z | same | none | 0 | 22 |
| 5 | 11:16:50Z | same | none | 0 | 22 |
| 6 | 11:17:00Z | same | none | 0 | 22 |

Facts: worker and Officer are terminal (`SETTLED`) and stable; every `session/list` entry in this world
has `running:false` in all 6 samples; `team.listRoots` is byte-stable (`memberCount:2`, `live:true`);
the ledger does not advance. The **only** "running" marker is the root Leader
(`inst-leader`, `lifecycle:"RUNNING"`, `childSessionId:null`) — and that flag was already `RUNNING`
**before** the E task (A09 projection at 11:13) and its root session is `running:false` with an empty
queue (`E11b-leader-state.json`). So no entity became stuck *because of* completion, but the projection
never reports the Leader as terminal.

Why UNKNOWN rather than PASS/FAIL: the consumer semantics are not observable here. If the badge counts
`member.lifecycle`, it has a permanent "1 running" (strict reading: FAIL); if it counts
`session.running`/active turns, the answer is 0 (PASS). The machine has no browser (`bsk` absent) and I
did not read GUI source, so I cannot decide which field the badge consumes. **No claim is made that the
GUI badge is fixed.**

---

## F. Honesty self-check

**Actually seen (raw bytes in this directory):** all verdicts rest on HTTP response bodies, session
records, `workspace.json`, `storages/team_domain.json`, or host console logs. Specifically: A's
`workspace.json` before/after/restart and `session/page`; B's `changed:false → intervention allow →
changed:true`, worker `running:true` and `seq=21` `[team-perm-changed` splice; C's literal error object
and the durable `PREPARED` operation + orphan child session; D's two rejections; E's ordered ledger/Wake/
decision/tool-result chain and preset bodies; G's six samples.

**Inference (labelled):** "the GUI team list reads `workspace.json`" and "the badge counts X" are not
observed. The C judgement that an orphan blank child session plus a `PREPARED` operation is a
side effect is based on the durable store, not on a user-visible surface (the projection hides both).

**UNKNOWN:** (1) which field the GUI badge consumes (G); (2) whether the boot-seeded `team-root` being
absent from `workspace.json.sessionIds` is intended; (3) actual browser rendering/refresh — the real
browser GUI was **never opened**; that statement still holds.

---

## Teardown

- Boot job killed (process group); no listener remained: `port-after.txt` says
  `portAfter=000` and `ss=EMPTY`.
- `$DSH_HOME/.probe/` (cookie jar) deleted before the final check; host logs redacted; no token or API
  key in this directory (checked with a literal scan).
- No tracked file was modified, no git operation was run.
