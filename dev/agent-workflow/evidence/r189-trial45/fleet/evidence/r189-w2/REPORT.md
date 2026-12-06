# r189-w2 — WORLD REPORT (tag `v0.3.0-trial.45`)

- world: `r189-w2`; host: DSH `0.2.0-rc.2` (rc.2); plugin: `dsh-agent-team@0.3.0-trial.45`
  (from `tests/homes/r189-w2/profiles/web/node_modules/dsh-agent-team/package.json`)
- port: `3295`; DSH_HOME: `<WT>/tests/homes/r189-w2`; install-time workspace:
  `<WT>/tests/homes/r189-w2/trial-workspace`
- token: only ever read from `.artifacts/r189/logs/boot-r189-w2.log`; **not printed and not stored**
  in any evidence file. Host log excerpts (`host-*.log`) are written through
  `sed -E 's/token=[A-Za-z0-9._-]+/token=REDACTED/g'`; the cookie jar lives at
  `$DSH_HOME/.probe/cookies.txt`, outside the evidence directory.
- every command ran with `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`.
- boots: `A1`, `A2` (A restart), `CD1`, `B1`, `EG1` — each in the same shell call as its probes;
  every stop killed the process group. Final teardown output (`port-after.txt`):
  `portAfter=000`, `ss=EMPTY`.
- **no real browser GUI was opened** (no `bsk` on this machine; no screenshot, no DOM). Every
  conclusion below comes from HTTP response bytes, host console text, or on-disk JSON.

Pre-existing world state (from provisioning, before any probe): one TeamSession `team-root`
(blueprint `trial-team` rev 4), its Officer member `inst-0se2hmp1dfk5`/child
`session-team-child-e899c402…`, and one `COMMITTED` operation. `workspace.json` had
`sessionIds: []`. Snapshotted in `baseline-team-domain.json`.

## Verdict table

| item | verdict | one-line basis |
| --- | --- | --- |
| A ownership + restart visibility | **PASS** | root immediately in `workspace.json#sessionIds`; still there after host restart; `listRoots` + `session/page` still true |
| B running member sees permission approval | **PASS** | `changed:true` while worker `running:true`; worker records contain `[team-perm-changed` at seq 19 / `target=next-step` |
| C permanent `member.create` refusal | **FAIL (C6)** | C1–C5, C7 pass; C6 same-token replay returns `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not the required `TEAM_RUNTIME_OPERATION_FAILED` |
| C1 fixture copy + load | **PASS** | fixture sha256 unchanged by copy; `catalog.list`/`catalog.get` show rev 1 `current` |
| C2 catalog list/get | **PASS** | identity present, real source, `migrationState:"current"` |
| C3 `team.create` | **PASS** | `ok:true`, new root created |
| C4 refusal identity + zero side effects | **PASS** | all four error fields match; no member/binding/file/intervention |
| C5 ledger wrap-up | **PASS** | operation `phase:"FAILED"`, `generation:2`, `childSessionId:null`, full `failureDiagnostic` |
| C6 same-token replay | **FAIL** | outer code is `TEAM_RUNTIME_DURABLE_WRITE_FAILED`; `details.failureDiagnostic` absent (nested under `cause.details`) |
| C7 new-token retry | **PASS** | `POLICY_RESOLUTION_FAILED` + same `causeCode`; second `FAILED` row (no PREPARED) |
| D ask lane without `request-control` | **PASS** | `catalog.get` and `team.create` both `TEAM_BLUEPRINT_SOURCE_INVALID` / `MEMBER_ASK_WITHOUT_CONTROL` |
| E real delegation chain | **PASS** | ordered facts control→wake→decision→exec→result; worker stdout `hello`; no PREPARED |
| E2 both team presets | **PASS** | both listed; both `agentPresets/read` return real YAML (≥5.4 KB, different) |
| G badge data source staleness | **FAIL** | leader member row is `RUNNING` in 6/6 samples, while no session has a live turn from sample 3 |
| F honesty self-check | **PASS** | PREPARED=none; this section |
| H known boundary | **recorded (not FAIL)** | rc.2: **no** orphan child from the rejected `member.create`; all 8 child sessions are bound to members |

> C1–C7 follow the brief's seven numbered C steps: C1 fixture, C2 catalog, C3 team.create,
> C4 member.create refusal, C5 ledger, C6 same-token replay, C7 new-token retry.

---

## A. New-team ownership and visibility after restart — PASS

1. `A-workspace-before.json`: workspace `8ebfbb74-683f-44b6-8072-40536aa030c0`,
   path `<WT>/tests/homes/r189-w2/trial-workspace`, `sessionIds: []`.
2. Root minted client-side, no `session/create`: `session-ce697e6e-1cb7-4422-a0c8-f653914f9ed5`
   (`A-root.txt`).
3. `team.create` v2 (`A-create-args.json` → `A-create.json`, HTTP 200): `ok:true`,
   `data.path:"fresh-root"`, `data.durable.wrote:true`, `data.bind.admissionCode:"ADMISSION_OPEN"`.
4. Immediately after create (`A-workspace-after-create.json`):
   `sessionIds:["session-ce697e6e-1cb7-4422-a0c8-f653914f9ed5"]`.
5. `team.listRoots` v3 (`A-listroots-after.json`): root present,
   `defaultWorkspace:"<WT>/tests/homes/r189-w2/trial-workspace"`, `memberCount:1`, `live:true`.
6. `session/events` on rc.2: **HTTP 404** (`A-events-before-restart.json`), so used `session/page`
   (`A-page-before-restart.json`, `throughSeq:2`): 3 records, types
   `0:permission/preset, 1:sandbox/mode, 2:approval/policy`.
7. Full host restart (`stop` → `boot A2` → new login cookie → new token): 
   `A-workspace-after-restart.json` still has the root; `A-listroots-after-restart.json` still has it
   with the same `defaultWorkspace` and `createdAt:"2026-12-06T12:33:15.487Z"`; 
   `A-page-after-restart.json` again 3 records (same seq/types). **A: PASS.**

Evidence: `A-run.log`, `A-root.txt`, `A-create*.json`, `A-workspace-*.json`,
`A-listroots-*.json`, `A-page-*.json`, `A-events-before-restart.json`, `host-A1.log`, `host-A2.log`.

## B. A running member sees "my execution was approved" — PASS

- team `session-1a949df6-2ad9-409d-8b4d-962688448875` (`B-create.json`, `ok:true`);
  worker `inst-0sip42o1nbbo`, child `session-team-child-fb864e7ca8c00d92dfbaad21728394e0`
  (`B-member-create.json`, `ok:true`, `callerRole:"human"`, caller `humanId:"team-root"`).
- `member.send` (`B-send.json`, `ok:true`, `deliveredToInstanceId` = worker) with a 12-file long
  task; first poll already showed `running:true` (`B-running-sessionlist.json`, `B-run.log`).
- `override.mutatePermission` v7 (`mutationId bdb181bc-7936-4f8c-b078-2f79e89dd926`):
  attempt 1 `{"changed":false,"reason":"mutation-proposal-pending"}`; `intervention.list` gave
  `int-case-1ijgd3m1xgw4if0zgy55g18o`, `intervention.act allow`; attempt 2 `{"changed":true}`
  (`B-mutate-attempt2.json`) at `2026-12-06T12:40:19.449Z`.
- At `changed:true` the worker was live: `B-sessionlist-after-changed.json` → child `running:true`;
  projection row `lifecycle:"CREATED"`, `liveActivity.lastActivityAt:"2026-12-06T12:40:19.566Z"`.
- Worker's own records (`B-child-page-final.json`, summarized in `B-notice.txt`):
  ```
  records=20 permChangedHits=1
  seq=19 time=1796560819458 type=agent/inbox/spliced target=next-step
  [team-perm-changed team=session-1a949df6-… instance=inst-0sip42o1nbbo generation=1]
  mutationId: bdb181bc-7936-4f8c-b078-2f79e89dd926
  changedAt: 2026-12-06T12:40:19.449Z  actor: human  ruleCount: 1
  reason: probe B: grant echo probe while running
  "This notification is AWARENESS ONLY — it is never authorization evidence."
  ```
  **B: PASS.** `lifecycle` string was `CREATED` (the member never reached the `RUNNING` enum value)
  but the live-turn signal `session/list.running` was `true` at `changed:true`; that is the state
  fact this probe requires.
- Note: B's first submission was botched by my own probe script (wrong output path); it created a
  team+member that was never sent work. The run above is the corrected one; `B-run.log` is from it.

## C. Permanent `member.create` refusal: identity + ledger wrap-up — FAIL via C6

Fixtures: `.artifacts/r189/fixtures/` **does not exist** (brief path stale). `r189/README-infra.md`
says fixtures rolled to `.artifacts/r188/fixtures/`; those bytes were copied verbatim:
`C-ask-unenforceable.yaml` sha256 `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`,
`D-ask-without-control.yaml` sha256 `c269fb2e8a3a7348357eed7c66d17e3d8232b2f554d3cdd22f0daa7c9b667d10`
(before = after copy; `fixtures-sha256.txt`).

- **C1 fixture copy + load; C2 catalog: PASS.** `catalog.list` (`C-catalog-list.json`) lists `r186.ask.unenforceable` rev 1,
  `migrationState:"current"`; `catalog.get` (`C-catalog-get.json`) HTTP 200, `ok:true`, real source.
- **C3 `team.create`: PASS.** `C-create.json` `ok:true`; root
  `session-90cc6efa-7b44-4685-8176-7c92ba164fba` (`C-root.txt`).
- **C4 refusal identity + zero side effects: PASS.** `member.create` v9 (`C-member-create-args.json`, TK-C
  `4985690f-c362-4d98-88e4-583b94048aef`, caller `{kind:"human",humanId:"team-root"}`,
  `delegationTemplateId:"worker"`) → HTTP 200, `result.ok:false` (`C-member-create.json`):
  ```
  error.code = TEAM_RUNTIME_POLICY_RESOLUTION_FAILED
  error.details.cause.details.causeCode  = MEMBER_ASK_UNENFORCEABLE
  error.details.cause.details.causeName  = TeamServiceInstallError
  error.details.cause.details.providerCode = ACTIVATION_CHILD_SESSION_CREATION_FAILED
  error.details.cause.details.instanceId = inst-06jf0ud056ih
  message: "activation: child-session creation failed for member 'inst-06jf0ud056ih':
    TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares
    capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md' … Authoring fix:
    move the hold into the lane the admission plane reads — add '/work/report.md' to
    memberIoCeilings[0].io.write.ask … — or remove the ask rule from capabilities.permissions.ask."
  ```
  Message names template `worker`, tool `write`, locator `/work/report.md` and a concrete fix.
  Zero side effects (`C-absence-check.txt`): projection has only `inst-leader/leader`;
  `intervention.list` `items: []` (`C-after-interventions.json`); `/work/report.md`,
  `trial-workspace/report.md`, `trial-workspace/work/report.md` all `ABSENT`;
  `session_bindings` for this root only `{"kind":"team-root","sessionId":"session-90cc…"}`;
  `member_instances` for this root only `inst-leader` (`C-member-instances.json`).
- **C5 ledger wrap-up: PASS.** Immediately after the refusal
  (`C-ledger-after-create.json`, raw `C-operations-raw.json`):
  ```
  op-0fsqhzt14b2fnw15twvzz1jd  phase:"FAILED"  generation:2  childSessionId:null
  failureDiagnostic: "activation: step 13 (child-session creation) was permanently refused for
    member 'inst-06jf0ud056ih' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created,
    and retrying under the same logical operation cannot succeed; fix the blueprint/template and
    start a new logical operation (a new requestToken)"
  ```
  Contains `MEMBER_ASK_UNENFORCEABLE`, `step 13`, `never created`; `childSessionId` absent
  (`null`); no worker in `member_instances`; no `PREPARED`.
  Not independently verified: that `generation` grew from an intermediate PREPARED row — no
  intermediate snapshot was captured (final value is 2). See UNKNOWN.
- **C6 same-token replay: FAIL (literal criterion).** Re-sending the identical `member.create`
  with TK-C (`C-replay.json`) returns:
  ```
  error.code = TEAM_RUNTIME_DURABLE_WRITE_FAILED        ← not TEAM_RUNTIME_OPERATION_FAILED
  message: "activation: the durable operation 'op-0fsqhzt14b2fnw15twvzz1jd' for this logical
    activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row);
    start a new logical operation with a new requestToken"
  error.details.failureDiagnostic = undefined
  error.details.cause.details.providerCode    = ACTIVATION_OPERATION_FAILED
  error.details.cause.details.failureDiagnostic = <the same step-13/never-created text>
  ```
  There is **no** `TEAM_RUNTIME_OPERATION_FAILED` anywhere in the installed plugin
  (`grep -rn 'TEAM_RUNTIME_OPERATION_FAILED'` over `profiles/web/node_modules/dsh-agent-team` → 0
  hits; the closed wire set in `packages/runtime/dist/packages/remote/src/handlers/dispatch.js`
  contains only `TEAM_RUNTIME_DURABLE_WRITE_FAILED`). Two of the three intended facts hold:
  the diagnostic text is returned and no re-install happened — operation count for the root stayed
  **1** (`C-ledger-after-replay.json`: one row, `FAILED`), the same `operationId`/instanceId is
  reused, and the boot log contains **0** `TeamServiceInstallError` lines both before and after
  (the host does not log the refusal at all, so log absence alone would be weak evidence).
  The outer wire code is the defect: the brief promises `OPERATION_FAILED`, the wire says
  `DURABLE_WRITE_FAILED`; and the promised `details.failureDiagnostic` path is not where the text is.
- **C7 new-token retry: PASS.** New TK-C2 `fc21baa4-5dc3-4201-92ee-b04632a53e82`
  (`C-member-create-2.json`): `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` +
  `causeCode MEMBER_ASK_UNENFORCEABLE` again (permanent is per logical operation, not per team),
  and a **second** `FAILED` row appeared (`C-ledger-after-newtoken.json`:
  `phases ["FAILED","FAILED"]`, labels `worker-c`, `worker-c-2`, both `generation:2`,
  `childSessionId:null`, each with its own diagnostic). No PREPARED.

## D. ask lane without `request-control` — PASS

`catalog.get` for `r186.ask.without.control` (`D-catalog-get.json`) HTTP 200, `result.ok:false`:
```
error.code = TEAM_BLUEPRINT_SOURCE_INVALID
error.details.cause.details.code       = MEMBER_ASK_WITHOUT_CONTROL
error.details.cause.details.path       = $.memberEnvelopes[0].envelope.allow
error.details.cause.details.askTools   = ["write"]
error.details.cause.details.sourceName = D-ask-without-control.yaml
message: "… memberEnvelopes[0].envelope.allow does not include 'request-control' … Authoring fix:
  add 'request-control' to memberEnvelopes for 'worker' …"
```
`team.create` with the same id/revision (`D-create.json`) is rejected with the same outer code and
the same `MEMBER_ASK_WITHOUT_CONTROL` inner code (not `internal-error`); the D root appears 0 times
in `team_domain.json` (`D-absence-check.txt`). **D: PASS.**

## E. Existing real flow — PASS (E1 + E2)

### E1 Leader → worker → bash(ask) → Officer → allow → exec → result

Team `session-420ae63b-e4e0-4400-9b24-91daf0c87b43` (`E-create.json`); one `session/prompt` to the
Leader (`E-prompt.json`: `accepted:true`); product-driven from there. Ledger
(`E-ledger-final.json`, 10 entries, ordered):
```
12 provision-member-instance  Officer   inst-0jc6kzn0mncj
13 provision-member-instance  worker-e  inst-0jjbelf1a4ro
14 team-work-admitted         delegate → child session-team-child-46a8d6f0155e…
15 activity-interval-opened   correlation delegate-echo-hello-001
16 control-request-recorded   case-02zum3b1bbdgpw1n443c90ke / ctrl-12xi8vr0lbwxm41lnvim11mt
17 team-review-wake-routed    → Officer child 227742bf…
18 team-review-wake-delivered
19 control-decision-recorded  decision "allow"
20 activity-interval-closed    progress "completed"
21 member-lifecycle-changed    RUNNING→SETTLED result {status:"succeeded",
   body:"Command `echo hello` ran; exit code 0.\n\nExact stdout:\n```\nhello\n```"}
```
Officer page (`E-officer-page-final.json`): seq15/16 `team_list_pending_control`, seq17 lists
`ctrl-12xi8vr…`, seq22 `team_resolve_control`, seq23 tool result `control-resolved`.
Worker page (`E-worker-page-final.json`): seq20 `tool/call bash {"command":"echo hello"}`,
seq21 `tool/result "hello\n[Command finished with exit code 0]"`, seq27 `turn/end completed`.
Decision precedes the bash result; the executor's operation rows are 2 × `COMMITTED`
(`E-operations-status.txt`), no PREPARED. **E1: PASS.**

### E2 agentPresets

`agentPresets/list` (`E2-agentpresets-list.json`) contains both `{"id":"team-standard","order":60}`
and `{"id":"team-cordis","order":61}`. `agentPresets/read` with parameter `agentPreset`
(`E2-preset-team-standard.json`, `E2-preset-team-cordis.json`) returns HTTP 200, `result.ok:true`,
`value.agentPreset` matching and `value.content` =
`"- id: persona\n  name: '@deepseek-ai/dsh-persona' …"`; content lengths 5480 / 5479 bytes and the
two texts differ (team-cordis adds the DSH-customizer sentence). Neither is empty. **E2: PASS.**
(These were read, not executed inside a member session — see UNKNOWN.)

## G. Badge data source staleness — FAIL

Reused E's team; E's own worker/officer reached `SETTLED`, `turn/end completed`, operation
`COMMITTED`. Six samples 10 s apart (`G-samples.jsonl`, plus `G-proj-*`, `G-sessionlist-*`,
`G-roots-*`):

| # | at (UTC) | officer | worker | leader | sessions running |
| --- | --- | --- | --- | --- | --- |
| 1 | 12:41:43.927 | SETTLED | SETTLED | **RUNNING** | root `session-420ae63b…` |
| 2 | 12:41:54.022 | SETTLED | SETTLED | **RUNNING** | root `session-420ae63b…` |
| 3 | 12:42:04.120 | SETTLED | SETTLED | **RUNNING** | none |
| 4 | 12:42:14.242 | SETTLED | SETTLED | **RUNNING** | none |
| 5 | 12:42:24.344 | SETTLED | SETTLED | **RUNNING** | none |
| 6 | 12:42:34.455 | SETTLED | SETTLED | **RUNNING** | none |

The leader member row never returns to a terminal lifecycle although its turn is over from sample 3
on (`session/list.running` false, `lastActivityAt` still equals each sample's "now"). The product
fact: `team.getProjection` for a finished team keeps `members[leader].lifecycle = "RUNNING"`.
This is the same shape as r188-w2. Per the brief's literal criterion (something still shows running
with no live turn) → **FAIL**. I did **not** test the GUI badge; this is only the data source.
Also recorded per H3: `lastActivityAt` is always "now" for every member in every sample
(`G-samples.jsonl`).

## Scope note: tracked-tree writes by another writer

`git status` in this worktree shows modified tracked files under `packages/remote/`,
`packages/runtime/` and `packages/runtime/test/` (mtimes 2026-12-06 12:46 UTC, i.e. during this
session's wall-clock window). **None of them were touched by this probe** — every write from this
session went to `.artifacts/r189/...` (gitignored). Recorded here so the lead can attribute them to
the concurrent writer in the same worktree and so no one reads a stale diff as probe output.

## F. Honesty self-check

- **seen**: all HTTP status codes / `result.ok` / `error.code` / nested `details` / seq / timestamps
  quoted above; `workspace.json`, `team_domain.json`, `session_projcache` bytes; `B-notice.txt`;
  host log excerpts; `portAfter`/`ss` output.
- **inferred**: A's "visible after refresh" is a proxy via a real host restart + fresh login (no
  browser rendering); E's ordering is reconstructed from ledger fact sequence + tool-call
  timestamps; G's "no live turn" is `session/list.running === false` for the root session.
- **UNKNOWN**: rc.5-only orphan behavior (this world is rc.2); whether an intermediate `PREPARED`
  row existed before the FAILED update (no snapshot in between); actual GUI badge field mapping;
  whether both team presets can be *used* to create a live session (only read/validated here);
  `session/events|state|wait` on rc.2 (404, used `session/page`).
- **`PREPARED` scan right now** (`F-prepared-scan.json`, `team_domain.json`): `PREPARED=none`.
  10 operation rows total — 8 `COMMITTED` (baseline/A/B×2/E) and 2 `FAILED` (the two C refusals);
  no other phase.
- **"真实浏览器 GUI 未打开" remains true**: no GUI, no screenshot, no DOM was used anywhere in this
  report; no claim of "GUI 已修好" is made.

## H. Known boundary — recorded, not FAIL

- This world is rc.2. The rejected `member.create` left **no** child-session directory and **no**
  binding: the only child sessions on disk are bound members from successful creations
  (`H-orphan-scan-detailed.json`):
  ```
  227742bf… 31759B seqs=[29] unbound=false officer/SETTLED op=COMMITTED
  3341fe55…   363B seqs=[2]  unbound=false worker/CREATED  op=COMMITTED  (B first attempt, no work sent)
  3941bb97…   362B seqs=[2]  unbound=false officer/CREATED op=COMMITTED
  46a8d6f0… 25543B seqs=[27] unbound=false worker/SETTLED  op=COMMITTED  (E)
  80eddb9e…   358B seqs=[2]  unbound=false officer/CREATED op=COMMITTED
  af41b417…   364B seqs=[2]  unbound=false officer/CREATED op=COMMITTED  (A)
  e899c402…   440B seqs=[3]  unbound=false officer/CREATED op=COMMITTED  (provisioning baseline)
  fb864e7c… 24402B seqs=[2]  unbound=false worker/CREATED  op=COMMITTED  (B, correctness run)
  ```
  None has `seq:-1`; none is in `workspace.json#sessionIds` (that store holds root session ids
  only). The rc.5 “empty orphan child” boundary was **not reproducible on rc.2** (as the brief
  itself says). Recorded as a known boundary, not as a FAIL and not as "fixed".
- `lastActivityAt` freshness: see G; recorded as the known read-face behavior, not treated as a
  probe error.
