# R190 FOCUSED-C4 — world r190-w2 report

- world: `r190-w2` (DSH 0.2.0-rc.2 host, port 3301)
- plugin tag: `v0.3.0-trial.46`, installed version `0.3.0-trial.46`
- home: `tests/homes/r190-w2` (worktree `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`)
- fixture: `.artifacts/r190/fixtures/C-ask-unenforceable.yaml`, sha256 `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`, copied byte-identical to `tests/homes/r190-w2/blueprints/C-ask-unenforceable.yaml` (same sha256 recorded in `C0-install-proof.txt`)
- token: `token=REDACTED` everywhere; raw host log excerpt in `host-log-excerpt.txt` is redacted
- no real browser was opened at any point; no GUI/rendering claim is made anywhere in this report

Raw evidence files accompany this report in the same directory (`C0-install-proof.txt`, `C1-member-create.json`,
`C2-*.json`, `C3-ledger-after-create.json`, `C4-replay-TK1*.json`, `C4-verdict.json`, `C4-determinism.json`,
`C5-*.json`, `C6-*.json`, `C7-*.json`, `C8-*.json`, `host-log-excerpt.txt`, `run-C.log`, `run-C8.log`,
`run-verify.log`, `port-after.txt`, `result.json`).

## C0 — installed bytes really contain the fix — **PASS**

Commands and raw outputs (`C0-install-proof.txt`; `H = tests/homes/r190-w2/profiles/web/node_modules/dsh-agent-team`):

```
grep -c TEAM_RUNTIME_OPERATION_FAILED $H/packages/runtime/dist/packages/runtime/admission/errors.js
1
grep -c TEAM_RUNTIME_OPERATION_FAILED $H/packages/runtime/dist/packages/remote/src/handlers/dispatch.js
1
grep -c TEAM_RUNTIME_OPERATION_FAILED $H/packages/client/composition-shim/client-bundle.js
1
grep -c OPERATION_FAILED $H/packages/runtime/dist/packages/runtime/admission/gate.js   # constant reference, literal absent
4
node -p "require('./$H/package.json').version"
0.3.0-trial.46
```

`grep -rl TEAM_RUNTIME_OPERATION_FAILED $H` also lists both `.d.ts` files (dispatch/errors), which is consistent
with a rebuilt runtime + rebuilt client bundle (the third probe is the required one: the code is inlined in
`client-bundle.js`, not only in `dispatch.js`). The gate file contains no literal `TEAM_RUNTIME_OPERATION_FAILED`
but 4 `OPERATION_FAILED` constant references, exactly as the brief predicted.

## C1 — refusal identity — **PASS** (`C1-member-create.json`)

`team.create` (v2) succeeded (`C-create.json`, `result.ok=true`). `member.create` (v9) with TK-1
`TK-1-b43f4e19-4a55-4fa2-8967-a0c17b1d2283` returned HTTP 200, `result.ok=false`:

```
code      = TEAM_RUNTIME_POLICY_RESOLUTION_FAILED
causeCode = MEMBER_ASK_UNENFORCEABLE
causeName = TeamServiceInstallError
message   = activation: child-session creation failed for member 'inst-12oefob1lxdp': TeamServiceInstallError:
            MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool
            'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write
            (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. ... Authoring fix:
            move the hold into the lane the admission plane reads — add '/work/report.md' to
            memberIoCeilings[0].io.write.ask ... — or remove the ask rule from capabilities.permissions.ask.
```

The message names the template (`worker`), the tool (`write`), the path (`/work/report.md`) and gives the authoring
fix, byte-for-byte as in the response JSON. Outer code is neither `DURABLE_WRITE_FAILED` nor `internal-error`.

## C2 — zero side effects — **PASS** (`C2-projection.json`, `C2-interventions.json`, `C2-absence-check.txt`)

```
projection.members = [{"instanceId":"inst-leader","templateId":"leader","lifecycle":"RUNNING"}]
intervention.list  = {"items": []}   (pending = [])
ABSENT /work/report.md
ABSENT <workspace>/report.md
ABSENT <workspace>/work/report.md
member_instances for root: only inst-leader
```

## C3 — ledger wrap-up is FAILED, not PREPARED — **PASS** (`C3-ledger-after-create.json`)

Row key/id `op-1w38dgj15bukue0m4rz311fr` (the only operation row of the C root immediately after the refusal):

```
phase            = FAILED
childSessionId   = null
payload.label    = worker-c
payload.instanceId = inst-12oefob1lxdp
failureDiagnostic = activation: step 13 (child-session creation) was permanently refused for member
  'inst-12oefob1lxdp' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying
  under the same logical operation cannot succeed; fix the blueprint/template and start a new logical
  operation (a new requestToken)
```

Contains `MEMBER_ASK_UNENFORCEABLE`, `step 13`, `never created`; no `childSessionId`. The value is a JSON string in
`tables.operations`, parsed one level. `PREPARED` scan of the whole domain at that point: `{"total": 2, "prepared": []}`.

## C4 — same-token replay (the acceptance point) — **PASS** (`C4-replay-TK1.json`, `C4-replay-TK1-{1..5}.json`, `C4-verdict.json`, `C4-determinism.json`)

Replayed the exact same `member.create` body with the same TK-1 **five times** (three before the restart, two after;
the 4th/5th in `run-verify.log`). Every replay returned HTTP 200 + `result.ok=false` with the same error object
(the only difference between the five raw responses is the volatile `rpcId`; `C4-determinism.json` shows
`identical_except_rpcId: true` for replays 2–5 vs replay 1):

```
code         = TEAM_RUNTIME_OPERATION_FAILED        (NOT TEAM_RUNTIME_DURABLE_WRITE_FAILED, NOT internal-error)
details.cause.code = TEAM_RUNTIME_OPERATION_FAILED
details.cause.details.source = activation-provider
details.cause.details.providerCode = ACTIVATION_OPERATION_FAILED
details.cause.details.operationId  = op-1w38dgj15bukue0m4rz311fr   (== C3 row id)
details.cause.details.failureDiagnostic = <C3 text, byte-identical; verified in C4-verdict.json>
message = activation: the durable operation 'op-1w38dgj15bukue0m4rz311fr' for this logical activation is
          terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row);
          start a new logical operation with a new requestToken
```

- ledger rows for the C root before/after the three replays: 1 → 1 (no new operation row); world total 6 → 6 over
  replays 4–5 after the restart (`run-verify.log`).
- host log: `TeamServiceInstallError` occurrences in the **whole** boot log = 0 (see C4 caveat in §异常 5).
- `C4-verdict.json` records the field extraction and both byte-equality assertions.

## C5 — new token still refused, one more FAILED row — **PASS** (`C5-member-create.json`, `C5-ledger-after-newtoken.json`)

TK-2 `TK-2-e7688b69-b5cc-4cea-aa39-eac98abc79eb` → `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` +
`causeCode=MEMBER_ASK_UNENFORCEABLE`; root now has 2 rows, both `FAILED` (`worker-c`, `worker-c-2`), no `PREPARED`.

## C6 — quota not exhausted — **PASS** (`C6-create.json`, `C6-member-create.json`)

A second team from the same blueprint (`session-acb76bf4-d80d-4952-84e5-448b214cb147`) was created successfully
(`result.ok=true`), and its `member.create` worker was refused the same way — `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`
with `causeCode=MEMBER_ASK_UNENFORCEABLE`, **not** `QUOTA_EXCEEDED`. Ledger row `worker-c6` phase `FAILED`.

## C7 — healthy path not broken — **PASS** (`C7-create.json`, `C7-member-create.json`, `C7-ledger.json`)

`trial-team` rev 4 `team.create` + Leader `member.create` worker (label `worker-d7`) both `result.ok=true`; ledger
rows for that root: `Officer` COMMITTED, `worker-d7` COMMITTED — no `PREPARED` row. Whole-domain `PREPARED` scan after
C7: `{"total": 6, "prepared": []}`.

## C8 — determinism survives a host restart — **PASS** (`C8-ledger-before/after-restart.json`, `C8-replay-after-restart.json`, `C8-verdict.json`)

Stop (teardown script; see caveat) → boot with a fresh token/cookie (host log line 21, new boot section at
2026-12-06T13:31:25Z) → read the same domain from disk:

```
ops rows before = 6, after = 6
failureDiagnostic before == after (byte-identical, diagEqualsBefore=true)
PREPARED scan after restart = {"total": 6, "prepared": []}
replay TK-1 after restart: code = TEAM_RUNTIME_OPERATION_FAILED,
  providerCode = ACTIVATION_OPERATION_FAILED, operationId = op-1w38dgj15bukue0m4rz311fr,
  diagEqualsBefore = true
```

Host log lines 25–26 show the restarted host reviving the durable Team roots from disk, i.e. the replay really
went through a new process reading durable state.

## Comparison with the previous round (`v0.3.0-trial.45`, world `r189-w2` evidence)

| point | trial.45 (r189-w2) | trial.46 (r190-w2) | expected |
| --- | --- | --- | --- |
| C1 outer code / causeCode / causeName | `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` / `MEMBER_ASK_UNENFORCEABLE` / `TeamServiceInstallError` | identical | unchanged ✔ |
| C2 projection / interventions / report.md | leader only / `items: []` / absent | identical | unchanged ✔ |
| C3 operation phase / child / diagnostic | `FAILED` / none / step-13 text | identical | unchanged ✔ |
| C4 same-token replay outer code | **`TEAM_RUNTIME_DURABLE_WRITE_FAILED`** | **`TEAM_RUNTIME_OPERATION_FAILED`** | the one intended change ✔ |
| C4 providerCode / operationId / diagnostic / message | `ACTIVATION_OPERATION_FAILED` / op id / step-13 / "start a new logical operation…" | identical (message text unchanged) | unchanged ✔ |
| C5 new-token result | POLICY_RESOLUTION_FAILED, 2 FAILED rows | identical | unchanged ✔ |
| C6/C7 | not covered in r189-w2 C probe | PASS here (no quota exhaustion; trial-team positive control) | new coverage, no contradiction |
| C8 restart | not covered in r189-w2 C probe | PASS (OPERATION_FAILED survives restart) | new coverage |

Conclusion: the only observed behavioural delta vs `v0.3.0-trial.45` is the C4 outer error code (plus its
`details.cause.code`, which now follows it); the human-readable message and the diagnostic are unchanged.

## 异常与未解释现象（含本测试脚本的 bug）

1. **Coordinator-started host was already down when I arrived.** `ss` showed no listener on 3301 and `host.log`
   (`.artifacts/r169/r190-w2/host.log`) only had the startup lines. I booted via `.artifacts/r190/boot-r190-w2.sh`
   (the brief's script) and did not reinstall anything. All probes ran against that single install.
2. **The probe host does not survive the end of a bash tool call in this sandbox.** Every `boot` inside a tool call
   was reaped when the call returned (`UTE2-WRITER-LOCK reclaimed previousPid=...` lines at each boot), so the final
   state is `portAfter=000 ss=EMPTY` with no explicit teardown by me. This is also why the C8 `teardown-r190-w2.sh`
   printed `no live pid ... (already down?)` and `portAfter=000 ss=EMPTY`, then the fresh boot was performed. The C8
   assertions were therefore made against a genuine cold process restart reading the on-disk domain, but the stop was
   process-group reaping rather than an explicit SIGTERM from the teardown script — recorded as an anomaly, not hidden.
3. **`r169/teardown-r190-w2.sh` is empty (0 bytes).** I used `.artifacts/r190/teardown-r190-w2.sh` +
   `.artifacts/r190/boot-r190-w2.sh`, which are the scripts the brief names and which do work.
4. **My own probe-script bug.** In `run-C.sh` I wrote `jget <file> 'length'` instead of `jget <file> 'j.length'`;
   `BEFORE_OPS`/`AFTER_OPS`/C5 `ops` printed `ERR:length is not defined` in `run-C.log`. The raw evidence JSON files
   are unaffected (they are the server responses / ledger extracts), and `run-verify.sh` recomputed the counters
   correctly (array rows: C3=1, C4-after-replay=1, C5=2, C7=2; whole domain 6→6). The buggy log lines are left in
   `run-C.log` verbatim rather than edited.
5. **C4 "no second TeamServiceInstallError" is vacuous but true.** The whole boot log contains **zero**
   `TeamServiceInstallError` lines at all (36 lines at the end; `host-log-excerpt.txt`), so the assertion "no second
   one after replay" holds trivially — the durable diagnostic appears in the response body and ledger, not in this
   host log. I did not claim more than grep shows.
6. **`catalog.get` parameter name**: used `blueprintRevision` (per brief), not `revision` — accepted, `ok=true`.
7. **C6** did not hit a quota limit, so it exercised "second team is refused for the same reason" rather than
   "quota exhaustion is not misreported". No `QUOTA_EXCEEDED` was observed anywhere.

## 诚实性

- **看到（原始字节）**: C0 grep counts + version; C1/C4/C5/C6 error objects; C2 projection/intervention JSON and
  filesystem absence; C3/C5/C6/C7 ledger rows; C8 before/after ledger and replay; host-log lines (redacted).
- **推断**: that the client bundle being rebuilt means the remote whitelist is live (C0 only proves the literal is in
  the bundle; no real browser exercised it); that the replayed response after restart corresponds to the same
  process-independent durable state (supported by log lines 25–26 reviving the roots and by identical bytes).
- **UNKNOWN**: none. No GUI rendering was tested (out of scope by the brief).
- **PREPARED scan at end**: `PREPARED=none` (whole `team_domain.json`, 6 operations, none PREPARED).

portAfter=000 ss=EMPTY
