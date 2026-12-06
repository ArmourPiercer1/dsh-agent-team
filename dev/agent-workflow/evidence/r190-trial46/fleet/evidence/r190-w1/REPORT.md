# r190-w1 — FOCUSED-C4 world test report (tag `v0.3.0-trial.46`)

- World: `r190-w1`; port `13511`; `DSH_HOME` = `tests/homes/r190-w1`
- Host: DSH `0.2.2-rc.5` (`tests/deepseek-harness-next`, HEAD `9c2670d3`, tag `dsh-v0.2.2-rc.5`)
- Plugin under test: `dsh-agent-team@0.3.0-trial.46`, installed profile dependency
  `git+file:///home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/.artifacts/r190/mirror.git#v0.3.0-trial.46`
- Method: HTTP RPC (`POST /api/<m>`, `POST /team-remote/<m>`) + on-disk JSON + redacted host console text.
  **A real browser GUI was never opened (`bsk` is absent on this machine). Nothing below claims the GUI is fixed.**
- Fixture: `.artifacts/r190/fixtures/C-ask-unenforceable.yaml`, sha256
  `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`; copied unmodified to
  `tests/homes/r190-w1/blueprints/C-ask-unenforceable.yaml` (copy sha256 identical, recorded in `C0-bytes.txt` context).
- Request tokens (test inputs, not host tokens): `TK-1` = `ea94f55d-3a43-4fd0-b7a2-325bd04cb71f`,
  `TK-2` = `fb3d46b2-ff42-4bcb-a267-1548d24aca06`, `TK-3`/`TK-4`/`TK-5` in `C-TK*.txt`.
- Raw captures and scripts are all in this directory. The startup token is **never** written here; both
  captured host logs are redacted to `token=REDACTED`.

**Verdict summary: C0 PASS, C1 PASS, C2 PASS, C3 PASS, C4 PASS (the round's acceptance point), C5 PASS,
C6 PASS, C7 PASS, C8 PASS. 8/8.**

---

## C0. Installed-byte proof — PASS

`C0-bytes.txt` (raw). Key lines, verbatim:

```
## installed version
0.3.0-trial.46
## grep -c TEAM_RUNTIME_OPERATION_FAILED admission/errors.js
1
## grep -c TEAM_RUNTIME_OPERATION_FAILED handlers/dispatch.js
1
## grep -c TEAM_RUNTIME_OPERATION_FAILED composition-shim/client-bundle.js
1
## grep -c OPERATION_FAILED admission/gate.js (constant reference, not literal)
4
```

Line context proving these are not accidental string comments:

```
errors.js:155:    OPERATION_FAILED: 'TEAM_RUNTIME_OPERATION_FAILED',
dispatch.js:170:    'TEAM_RUNTIME_OPERATION_FAILED',
client-bundle.js:16660:  'TEAM_RUNTIME_OPERATION_FAILED',
gate.js:195:  return new TeamRuntimeError(TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED, ...)
```

Installed-file hashes (`C0-bytes.txt`): errors.js `16a45434…e6904a`, dispatch.js `50be7dce…ee6a14`,
client-bundle.js `a25ab7a6…d7c`, gate.js `c85a61d8…4bf`. All three required locations are ≥1 and the
installed `package.json` version is `0.3.0-trial.46` → the fix's bytes are installed.

## C1. Refusal identity unchanged — PASS

`C1-team-create.json` (ok:true, `path:"fresh-root"`), then `member.create` v9 with TK-1 →
`C1-member-create.json`. HTTP 200 + `result.ok:false`:

- outer `code` = `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`
- `details.cause.details.causeCode` = `MEMBER_ASK_UNENFORCEABLE`
- `details.cause.details.causeName` = `TeamServiceInstallError`
- `details.cause.details.providerCode` = `ACTIVATION_CHILD_SESSION_CREATION_FAILED`
- refused instance: `inst-0nmezpn0ew7s`
- message (verbatim):
  `activation: child-session creation failed for member 'inst-0nmezpn0ew7s': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.`

It names template (`worker`), tool (`write`), path (`/work/report.md`) and the authoring fix. Not
`DURABLE_WRITE_FAILED`, not `internal-error`.

## C2. Zero side effects — PASS

`C2-verdict.json`, from `C2-projection.json` / `C2-interventions.json` / `C2-file-absence.txt`:

- `projection.members` = one entry, `inst-leader` (leader); refused `inst-0nmezpn0ew7s` absent.
- `intervention.list` → `{"items":[]}`, 0 pending.
- `/work/report.md`: `ls: cannot access '/work/report.md': No such file or directory`;
  `trial-workspace/report.md`: same (absent).

## C3. Ledger closeout — PASS

`C3-domain-after-member.json`, row `op-09mwqst08mb4ew0c2x1371pm` (raw row in `C3-verdict.json`):

- `phase` = `FAILED` (not `PREPARED`), `generation` = 2
- `childSessionId` **absent**
- `failureDiagnostic` (verbatim):
  `activation: step 13 (child-session creation) was permanently refused for member 'inst-0nmezpn0ew7s' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)`

It contains `MEMBER_ASK_UNENFORCEABLE`, `step 13`, `never created`. Operations before/after = 1 → 2.

## C4. Same-token replay — PASS (the round's only acceptance line)

The **identical** `member.create` v9 body (same team, same caller, same TK-1, same payload) was replayed
twice before restart. `C4-replay-TK1.json`, `C4-replay2-TK1.json`, verdict `C4-verdict.json`.
Full rejection JSON (also stored raw):

```json
{"type":"server-response","result":{"ok":false,"error":{
 "code":"TEAM_RUNTIME_OPERATION_FAILED",
 "message":"activation: the durable operation 'op-09mwqst08mb4ew0c2x1371pm' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken",
 "details":{"method":"member.create","endpoint":"member.create","contractVersion":9,
  "requestToken":"ea94f55d-3a43-4fd0-b7a2-325bd04cb71f","reason":"domain-error",
  "cause":{"code":"TEAM_RUNTIME_OPERATION_FAILED",
   "message":"activation: the durable operation 'op-09mwqst08mb4ew0c2x1371pm' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken",
   "details":{"source":"activation-provider","providerCode":"ACTIVATION_OPERATION_FAILED",
    "operationId":"op-09mwqst08mb4ew0c2x1371pm",
    "failureDiagnostic":"activation: step 13 (child-session creation) was permanently refused for member 'inst-0nmezpn0ew7s' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)"}}}}}}
```

Against the brief's seven assertions:

1. outer `code == "TEAM_RUNTIME_OPERATION_FAILED"` — **yes**
2. not `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not `internal-error` — **yes** (`isDurableWriteFailed:false`, `isInternalError:false`)
3. `details.cause.details.providerCode == "ACTIVATION_OPERATION_FAILED"` — **yes**
4. `details.cause.details.operationId` == C3 row id — **yes** (`op-09mwqst08mb4ew0c2x1371pm`, `operationIdMatchesC3:true`)
5. `details.cause.details.failureDiagnostic` byte-identical to C3 — **yes** (`diagnosticByteIdenticalToC3:true`)
6. message tells the caller to start a new logical operation / new token — **yes** (quoted above)
7. no second `TeamServiceInstallError`; no new operation row — **row count unchanged 2 → 2**; console
   `TeamServiceInstallError` count 0 → 0 (`C4-installerr-before.txt`/`-after.txt`; see UNKNOWN: this host
   does not log per-request install errors at all, so the console half is vacuous, while the ledger,
   member and binding counts are unchanged: `session_bindings` 3 → 3, `member_instances` 3 → 3).
   Second replay is identical (`C4-verdict.json`: `secondReplayOuterCode:"TEAM_RUNTIME_OPERATION_FAILED"`,
   same operation id and diagnostic).

Note: the brief says the diagnostic lives at `details.failureDiagnostic`; on this host the top-level
`details.failureDiagnostic` is `null` and the diagnostic is at `details.cause.details.failureDiagnostic`
(the nested remote path the brief also documents). The **outer error code**, which is what this round
changed, is exactly as required.

## C5. New token retry — PASS

`C5-new-token.json` with TK-2: outer `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`,
`causeCode` `MEMBER_ASK_UNENFORCEABLE` (new instance `inst-10o1k3f0qehl`). `C5-domain-after-new-token.json`
adds exactly one row `op-0491lig0wd48x10ne56vi1bw`, `phase:"FAILED"` (not `PREPARED`); operations 2 → 3.
Verdict `C5-verdict.json`.

## C6. No quota eaten — PASS

Fresh second team on the same blueprint (`C6-team-create-2.json` ok:true, root
`session-e18d029b-04ca-4183-b9d0-c7898ca40e42`) + `member.create` with TK-3 (`C6-member-create-2.json`):
rejected with `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` / `MEMBER_ASK_UNENFORCEABLE`, **not**
`QUOTA_EXCEEDED` (`isQuotaExceeded:false`), one new `FAILED` row (`C6-verdict.json`).

## C7. Normal flow not broken — PASS

Fresh `trial-team` rev 4 (`C7-team-create.json` ok:true) + `member.create` worker with TK-5
(`C7-member-create.json`): `ok:true`, `status:"executed"`, `effect.kind:"member-activated"`,
`childSessionId:"session-team-child-646b2d8f0a4aea6b7c9a0bfaafa0f54e"`. `C7-verdict.json`: the team's
two operations are both `COMMITTED`, `preparedRowsForTeam:[]`, `globalPreparedRows:[]`.

## C8. Post-restart determinism — PASS

Controlled restart: the managed host job was stopped, the port returned to `000`, the shipped
`.artifacts/r190/teardown-r190-w1.sh` was run (`port-after-c8-teardown.txt`:
`no live pid for r190-w1 (already down?)` / `teardown r190-w1: portAfter=000 ss=EMPTY`), then
`.artifacts/r169/boot-r190-w1.sh` was booted again into `host-afterrestart.log` with a **new token** and a
fresh cookie jar (`login=303`).

- `C8-domain-before-replay.json`: operations = 6 (same as before the restart, `PREPARED` = none).
- Host console lines 6–8 of `host-afterrestart-redacted.log` revive the three durable roots, including
  the C root `session-0651e0de-b52e-459a-8f65-b4907c9a0724`.
- Replay of the identical TK-1 call (`C8-replay-after-restart.json`): outer
  `TEAM_RUNTIME_OPERATION_FAILED`, nested `providerCode:"ACTIVATION_OPERATION_FAILED"`, same operation id
  `op-09mwqst08mb4ew0c2x1371pm`, diagnostic byte-identical to C3 (all `true` in `C8-verdict.json`).
- A third replay is identical (`C8-replay2-after-restart.json`); operations 6 → 6 → 6.

## Comparison with `v0.3.0-trial.45` (prior round `r189-w1`)

| Point | trial.45 (r189-w1) | trial.46 (r190-w1) | expected? |
| --- | --- | --- | --- |
| C1 refusal identity | `POLICY_RESOLUTION_FAILED` / `MEMBER_ASK_UNENFORCEABLE` / `TeamServiceInstallError` | same | unchanged ✔ |
| C2 zero side effects | only leader, 0 pending, no report.md | same | unchanged ✔ |
| C3 ledger closeout | `FAILED`, generation 2, no child, diagnostic contains step 13 / never created | same text shape; new op `op-09mwqst…` `FAILED` | unchanged ✔ |
| C4 same-token replay | outer **`TEAM_RUNTIME_DURABLE_WRITE_FAILED`**, top-level `details.failureDiagnostic:null`, nested diagnostic present | outer **`TEAM_RUNTIME_OPERATION_FAILED`**, nested diagnostic present and byte-identical to C3 | **the intended change** ✔ |
| C5 new token | `POLICY_RESOLUTION_FAILED` + second FAILED row | same | unchanged ✔ |
| C6 quota | prior world had no equivalent second-team case under this label (its "C6" label meant the replay) | second team + worker rejected for policy, not quota | new check ✔ |
| C7 normal trial-team member.create | prior `B00` / `E` succeeded | succeeded, no PREPARED | unchanged ✔ |
| C8 restart determinism | not run in r189-w1 | replay still `TEAM_RUNTIME_OPERATION_FAILED`, ledger unchanged | new check ✔ |

## Anomalies and unexplained observations

1. **The host was not running when this session started**, although the coordinator said it was started:
   `curl` returned `000` and `ss` had no listener on `13511`; only the 3-line boot banner was in the log.
   I booted it with the shipped boot script. A first boot launched from an ordinary bash call disappeared
   when that call's sandbox ended (the next call could not reach it); the host was then run as a managed
   background job and persisted. Not a product verdict — recorded as environment fact.
2. **PID namespace / teardown limitation**: every bash tool call runs under `bwrap --unshare-pid`, so a
   later call cannot see the host pid (`/proc` shows only that call's namespace) and the shipped teardown
   script reports `no live pid`. For C8 I stopped the host by cancelling its managed job instead, then ran
   the shipped script, which correctly reported `portAfter=000 ss=EMPTY`. Disclosed, not hidden.
3. **My script bug**: the first probe attempt used a `login` curl without `--max-time`; when the host was
   gone it hung ~135 s until the tool timeout. Fixed by adding `--max-time 30` to every curl helper; no
   product data was produced by that aborted run (it died before any RPC).
4. **No per-request console logging**: `TeamServiceInstallError` grep count is 0 both before and after
   every refusal/replay, and the host log contains only boot/revival lines. So "no second install error in
   the log" is true but carries no information on this host build; the no-second-install claim is based on
   the unchanged operation, member-instance and session-binding counts.
5. The intermediate `PREPARED → FAILED` transition was not caught (snapshot immediately after
   `member.create` already shows `FAILED`). Same observation as the prior round.

## Honesty section

- **Seen directly**: installed `package.json` version and the three grep counts; every HTTP response quoted
  above (raw files); the on-disk `team_domain.json` rows and their exact `phase`/diagnostic; projection and
  intervention payloads; the absence of `/work/report.md`; the redacted host console text; the teardown
  script output.
- **Inferred (not directly observed)**: that the successful `trial-team` `member.create` corresponds to a
  live worker beyond the returned `childSessionId`/ledger row (I did not open a browser or a model turn for
  it); that the unchanged binding/operation counts imply "no second install effect".
- **UNKNOWN**: the PREPARED intermediate state (not captured); any GUI/rendering behavior (no browser,
  `bsk` absent); whether the host console would ever print a `TeamServiceInstallError` (it logs none).
- **PREPARED now**: `PREPARED=none` — the full `team_domain.json` at the end of the run
  (`C8-domain-after-replay2.json`) contains no row with `phase == "PREPARED"`; all 6 rows are
  `COMMITTED` (3) or `FAILED` (3).

portAfter=401 still-running ss=LISTEN 0 511 127.0.0.1:13511 0.0.0.0:*
