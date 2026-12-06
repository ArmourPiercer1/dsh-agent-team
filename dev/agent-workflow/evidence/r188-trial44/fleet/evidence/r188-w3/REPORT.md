# r188-w3 — world report (DSH Team-mode trial `v0.3.0-trial.44`)

- world: `r188-w3` · host: rc.5 (@127.0.0.1:13503) · tag: `0.3.0-trial.44`
- worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
- DSH_HOME: `tests/homes/r188-w3` (blueprints + trial-workspace inside the worktree)
- Installed plugin verified in the world profile: `profiles/web/node_modules/dsh-agent-team/package.json` → `0.3.0-trial.44`
- Raw responses + scripts live next to this file (`A-*`, `B-*`, `C-*`, `D-*`, `E-*`, `G-*`, `run-*.sh`, `lib-r188-w3.sh`).
- Host was cold-restarted once (boot 1 → boot 2) as probe A requires; every later probe ran on boot 2.

**Verdicts: A PASS · B PASS · C FAIL (typed shape correct, but on the wrong surface — see C) · D PASS · E PASS · G PASS (data source only)**

---

## A. New team ownership + survives restart — PASS

`team.create` v2 (`A-create.json`), minted root `session-85bc5316-0579-4ca8-8f4c-760fc2ea7c6b`, blueprint `trial-team` rev 4, workspace = `.../tests/homes/r188-w3/trial-workspace`:

- result: `result.ok:true`, `path:"fresh-root"`, `durable.wrote:true`, leader row `inst-leader`, `ADMISSION_OPEN`.
- immediately after create, `storages/workspace.json` (`A-workspace-after-create.json`):
  `{"tables":{"workspaces":{"3b497bc6-9499-4259-b884-8806fbeca15d":{"path":".../trial-workspace","sessionIds":["session-85bc5316-0579-4ca8-8f4c-760fc2ea7c6b"],...}}}}`
  → the new root is in that workspace's `sessionIds` (before create: `[]`).
- `team.listRoots` v3 (`A-listroots-after-create.json`): root present, `defaultWorkspace` = the workspace path.
- `session/page` (`A-sessionpage-after-create.json`): readable, 3 records.
- After kill + cold boot (boot 2) and a fresh login cookie: `A-workspace-after-restart.json` still lists the root, `A-listroots-after-restart.json` →
  `{"rootSessionId":"session-85bc5316-0579-4ca8-8f4c-760fc2ea7c6b","live":true,"memberCount":1,"defaultWorkspace":".../trial-workspace"}`,
  `A-sessionpage-after-restart.json` → 4 records including the post-restart `session/end-seed`.

All four checks true → PASS.

## B. A running member sees "my execution was approved" — PASS

Team = the A team. Worker `inst-1216cpm1inka` was put into RUNNING with a long delegate (`sleep 90; echo done-90`), polled via `team.getProjection` v9 until `lifecycle:"RUNNING"` (`B-prompt-long.json`).

Human mutation (`override.mutatePermission` v7, `B-mutate-params.json`; grant_instance, bash/exec `echo probe` → allow):

1. `B-mutate-1.json` → `{"changed":false,"reason":"mutation-proposal-pending"}` (two-step, as documented).
2. `B-interventions-1.json` → one open case: `interventionId:"int-case-0ldlxhj0rllo9q1o7xajl0ok"`, `kind:"approval"`, `requiredAuthority:"leader"`, `source.carrierKind:"envelope-mutation"`.
3. `intervention.act {action:"allow"}` (`B-act-1.json`) → `{"outcome":"decided"}`.
4. Re-sending the same mutation (`B-mutate-2.json`) → `{"changed":true}`.

At `changed:true` the worker's state (`B-projection-changed.json`):

```
{"instanceId":"inst-1216cpm1inka","lifecycle":"RUNNING","residency":"resident","lastActivityAt":"2026-12-06T11:16:38.735Z"}
```

Worker session record (`B-worker-page-changed.json`, `session/page` on `session-team-child-d07c421a8dabd68a4e1d53fb9a4ee702`):

```
seq=36  type=agent/inbox/spliced  target="next-step"
[team-perm-changed team=session-85bc5316-0579-4ca8-8f4c-760fc2ea7c6b instance=inst-1216cpm1inka generation=1]
snapshotId: session-85bc5316-0579-4ca8-8f4c-760fc2ea7c6b#inst-1216cpm1inka#1
mutationId: 2035d0bd-b31b-41e8-84bf-db93aab4198b
changedAt: 2026-12-06T11:16:32.104Z   ruleCount: 1   reason: probe
[full text: B-perm-changed-text.txt]
```

`changed:true` **and** the `[team-perm-changed` text is really in the worker record → PASS. It landed at the next step boundary of a *running* turn (not only after idling): `changedAt` 11:16:32.104Z, worker still `RUNNING`, next tool result at seq 37. Notification is awareness-only by design (its own text says so).

## C. ask lane that the ceiling cannot enforce — FAIL (against this brief's literal criterion)

Fixture copied byte-identically (`C-fixture-sha256.txt`, sha256 `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`), load succeeds: `catalog.list` lists `r186.ask.unenforceable` rev 1; `catalog.get` → `result.ok:true` with real content (`C-catalog-get.json`).

But the surface the brief names does **not** reject — `team.create` v2 silently succeeds, twice:

- `C-create.json`: `{"ok":true,"path":"fresh-root","durable":{"teamSession":{"rootSessionId":"session-ee32468d-2e79-482b-9e66-9d6bee3d5a01",…,"wrote":true,"leaderRow":{"instanceId":"inst-leader"…`
- `C-create-second.json` (different minted `session-3805d6c4-77d1-4741-9c20-613c2bc9ccb3`, same id/rev): `{"ok":true,"path":"fresh-root",…"rootSessionId":"session-3805d6c4-…","wrote":true,"leaderRow":…`

`team.create` 静默成功 = the brief's FAIL condition → **C = FAIL**. (The `DURABLE_WRITE_FAILED` hole is not what happens here: nothing is rejected at all.)

Where the judged typed shape *is* correct: the activation surface (`member.create` v9, `C-member-create2.json`, repeated as `C-member-create.json` / `C-member-create-3.json`):

```
result.ok:false
result.error.code = "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED"
result.error.details.cause.details.causeCode = "MEMBER_ASK_UNENFORCEABLE"
result.error.details.cause.details.causeName = "TeamServiceInstallError"
result.error.details.cause.details.providerCode = "ACTIVATION_CHILD_SESSION_CREATION_FAILED"
message (verbatim): "activation: child-session creation failed for member 'inst-0wcj0cl1x0c2': TeamServiceInstallError:
MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact
locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"])
GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask
rule is not represented in it), so this composition would silently execute what the template asked a human to decide
(fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move
the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop
the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask."
```

So the four judged codes all match at activation — the deviation is *which method* surfaces them. Zero-side-effect checks at/after the two `team.create` attempts:

- members: exactly `[inst-leader]` on both roots (`C-projection-first-root.json`, `C-projection-second-root.json`), no worker member;
- no child session for either root (both `childSessionId:null`; `session/list` shows no new child);
- `/work/report.md`: absent;
- `intervention.list`: 0 items on the first (and second) root (`C-interventions-first-root.json`, `C-interventions-second.json`);
- **residue (known open issue, recorded verbatim, not fixed):** `storages/team_domain.json` `tables.operations` has two `PREPARED` rows left by the failed activations (`C-operations-after.json`):

```
op-0x9v77b10nq4na13cm5ct0de  phase=PREPARED  label=w-ask    updatedAt=2026-12-06T11:11:16.249Z
  idempotencyKey=provision:session-ee32468d-2e79-482b-9e66-9d6bee3d5a01:inst-0wcj0cl1x0c2:15063aef-115f-44c2-9e5f-a1ba6e1bc101
op-0xobybm036ymlf1h84fi8163  phase=PREPARED  label=w-ask-2  updatedAt=2026-12-06T11:12:19.618Z
  idempotencyKey=provision:session-ee32468d-2e79-482b-9e66-9d6bee3d5a01:inst-055q1fk0fqxb:ab865dea-5614-4774-a6d2-0c6993a1798b
```

**Extra boundary the user asked for (same blueprint twice):** second `team.create` with a *different* `session-<uuid>` was **not** rejected with the same typed policy error — it also succeeded (details above); the first failed *activation* left no member/session/intervention rows, but did leave the two `PREPARED` operation rows above. The second create therefore adds a second root with only a leader row. Recorded as observed, not repaired.

## D. ask lane without `request-control` — PASS

Fixture copy sha256 `c269fb2e8a3a7348357eed7c66d17e3d8232b2f554d3cdd22f0daa7c9b667d10` (`D-fixture-sha256.txt`). `catalog.list` lists `r186.ask.without.control` rev 1. `catalog.get` → HTTP 200 + `result.ok:false`:

```
code = "TEAM_BLUEPRINT_SOURCE_INVALID"
details.cause.details.code = "MEMBER_ASK_WITHOUT_CONTROL"
path = "$.memberEnvelopes[0].envelope.allow"  templateId="worker"  askTools=["write"]
message names request-control and the authoring fix
```

`team.create` on the same id/rev (`D-create.json`) → same rejection `TEAM_BLUEPRINT_SOURCE_INVALID` / `MEMBER_ASK_WITHOUT_CONTROL` (not `internal-error`). Both raw bodies on disk → PASS.

## E. Existing real flow — PASS

### E1. shipped `trial-team` rev 4: control chain completes

Prompt sent to the root (`E-prompt-1.json` / `E-prompt-1-request.json`), Leader called `team_create_member` (seq 22, worker `inst-1216cpm1inka` / child `session-team-child-d07c421a8dabd68a4e1d53fb9a4ee702`) and `team_delegate` (seq 28, `work-admitted`, requestToken `delegate-echo-1`). Ledger (`E-ledger.json`, `team.getLedgerPage` v8), ordered facts:

```
2 provision-member-instance (officer)
3 provision-member-instance (worker)
4 team-work-admitted (action=delegate)
5 activity-interval-opened (inst-1216cpm1inka)
6 control-request-recorded  kind="leader-approval" requestId="ctrl-097gfls1mzjii30v1n6fm1km"
7 team-review-wake-routed   (action=review-wake, same requestId)
8 team-review-wake-delivered
9 control-decision-recorded decision="allow" (same requestId)
10 activity-interval-closed (inst-1216cpm1inka)
11 member-lifecycle-changed (action=delegate)
```

Worker session (`E-worker-page-1b.json`): `tool/call` bash at seq 18 → `tool/result` at seq 21 with exactly `` `hello` `` + trailing newline, stderr empty, exit 0; `turn/end` seq 27. `team_collect` (seq 44) → `status:"succeeded"`, `settledSequence:11`, memberResult reports the exact stdout. Chain order is complete: control-request → Officer wake → decision allow → execution → result → lifecycle. `getProjection` after collect: worker/officer `SETTLED`, leader `RUNNING` (structural, see G). No `PREPARED` operation for this team (`E-operations-all.json`: the two COMMITTED rows for team `session-85bc5316…` are `op-0j5rqns1ave5s109xflyq0c1` / `op-0s0u37m1v154cz0lge1i011x`; prepared count for it = 0) → PASS.

### E2. both plugin-shipped team presets usable

`agentPresets/list` (`E-presets-list.json`): `standard, ptc, minimal, cordis, a5sf-governed-member, team-standard, team-cordis`. `agentPresets/read` returns real YAML content for both: `team-standard` 5489 chars (`E-preset-team-standard.json`), `team-cordis` 5381 chars (`E-preset-team-cordis.json`) — not empty shells. PASS.

## G. Badge data source after completion — PASS (data source only)

Setup: reusing the E team; both bash tasks (`hello`, `done-90`) confirmed complete in the worker log (`G-worker-page-done.json`: `tool/result` "hello\n[Command finished with exit code 0]" and "done-90\n[Command finished with exit code 0]", then `turn/end` seq 45); worker `lifecycle:"SETTLED"` in `getProjection` before sampling.

6 samples × 10 s (`run-g.sh` → `G-samples.json`, per-sample raws `G-proj-N.json`, `G-sessions-N.json`, `G-roots-N.json`, `G-samples.txt`). All six identical:

```
sample 1..6 ts 2026-12-06T11:18:30Z … 11:19:21Z
members: inst-1216cpm1inka SETTLED (resident) | inst-17kie1d0nzgc SETTLED (resident) | inst-leader RUNNING (resident)
generation 23, ledger.latestSequence 22
session/list running: []   (worker child, root, all child sessions running:false)
roots: all live:true, memberCount unchanged
operations (durable rows): [] for this team
```

No non-leader member / child session / operation kept showing running after the work finished — the sequence never diverges. The one `RUNNING` row is the Leader, and that value is a *structural* derivation, not work: `packages/client/src/model/team-dock-model.ts` (R158-D1, decided 2026-12-06) derives `RUNNING` for the leader on every frame from the leader record (which stores no lifecycle) and the dock count explicitly skips the leader row (`deriveTeamDockCounts` counts non-leader members only). So the counted data source reaches zero here → PASS.

**Not measured / not claimed:** the real browser GUI was never opened; this probe only measured the data source behind the badge. Write this as "data source is terminal", not "the badge/GUI is fixed".

## F. Honesty self-check

- **Seen directly (raw bytes on disk):** A's create/workspace/listRoots/session/page before and after restart; B's two-step mutation (`pending` → `act` → `changed:true`) and the `[team-perm-changed` record at seq 36; C's two silent `team.create` successes, the activation error body, zero members/children/interventions, and the two `PREPARED` rows; D's two typed `MEMBER_ASK_WITHOUT_CONTROL` rejections; E's ledger sequence 2–11, worker stdout `hello`, preset list/read content lengths; G's six identical samples.
- **Inferred:** that the GUI badge counts exactly `deriveTeamDockCounts` output (read from client source in this worktree, not exercised in a browser); that the two `PREPARED` rows are left by the failed activations (their intent labels/rootSessionId match those attempts, but no probe of the crash path itself).
- **UNKNOWN:** whether the real GUI element renders "0 运行中" after completion (no browser; only the data source was tested); whether the browser bundle actually served to this world includes the R158-D1 client change (source in worktree has it; runtime bundle identity not verified); whether `team.create`'s silent success for C is intended lazy provisioning or a gap — the brief expected rejection there, so it is reported as the deviation it is.
- The sentence "real browser GUI was not opened" remains true for this world.
- No tracked file was modified; no commit/push; `.artifacts/r186/fixtures/*.yaml` untouched (copies only); `:3080` and other worlds untouched; API keys/tokens never printed or persisted (launch token only parsed in-process into the cookie jar under `.artifacts/r188/logs/`).
