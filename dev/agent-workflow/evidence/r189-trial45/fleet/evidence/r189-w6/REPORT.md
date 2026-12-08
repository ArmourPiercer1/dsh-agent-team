# r189-w6 — FOCUSED-C report (tag `v0.3.0-trial.45`, plugin 0.3.0-trial.45)

- world: `r189-w6` · host: **rc.2** (`639ed01539`, repo-root `pnpm dsh`) · port **3299**
- DSH_HOME: `tests/homes/r189-w6` · tag: `v0.3.0-trial.45` · GUI: **never opened** (no bsk on box)
- evidence: this directory. Every probe is a raw HTTP response or a raw `team_domain.json` read.
- fixture: `.artifacts/r189/fixtures/` **does not exist**; used `.artifacts/r188/fixtures/C-ask-unenforceable.yaml`
  (sha256 `24916254…cf7adc`, identical copy installed into `$DSH_HOME/blueprints/`; `catalog.get`
  contentHash `sha256:45e55fbc…dd5a5e4` matches the r188 world's same fixture).

## Verdict table

| probe | verdict | one-line |
|---|---|---|
| C1 rejection identity | **PASS** | outer `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`, `causeCode=MEMBER_ASK_UNENFORCEABLE`, `causeName=TeamServiceInstallError`, self-describing message |
| C2 zero side effects | **PASS** | projection members=1 (Leader only), pending interventions=0, `/work/report.md` absent |
| C3 ledger terminal FAILED | **PASS** | row `op-0n27ych1d5xxec0iv3vz709n` `phase=FAILED`, full `failureDiagnostic`, no `childSessionId` |
| C4 same-token replay | **FAIL** | returns `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, **not** the asserted `TEAM_RUNTIME_OPERATION_FAILED`; diagnostic is nested, not `details.failureDiagnostic` |
| C5 new-token retry | **PASS** | same outer error/cause; **+1 FAILED** row (2→3), not PREPARED |
| C6 quota not eaten | **PASS** | 2nd team created; 2nd worker rejected with same typed error, **not** `QUOTA_EXCEEDED` |
| C7 retryable path / no PREPARED litter | **PASS** (normal-flow assertion) | `trial-team` rev 4 + worker **succeeded**; `PREPARED_rows_all=0`; positive retryable-failure reproduction = UNKNOWN (not fabricated) |
| C8 orphan child sessions | **RECORDED** (not a FAIL per brief) | 3 child files, **0 orphans**; all 3 bound and absent from `workspace.json#sessionIds`; seqs 2/2/3 (not `-1`) |
| restart: ledger memory | **PASS** | same row still `FAILED`, `failureDiagnostic` byte-identical, no childSessionId |
| restart: replay TK-1 | **PASS on persistence / FAIL on expected code** | still typed terminal refusal (`TEAM_RUNTIME_DURABLE_WRITE_FAILED` + `ACTIVATION_OPERATION_FAILED`), not reinstall, not internal-error; still not `TEAM_RUNTIME_OPERATION_FAILED` |
| restart: root readability | **PASS (observed)** | `team.getProjection` on the C1 root (and C6/C7 roots) readable; 1/1/3 members |

## C1 — rejection identity (PASS)

`team.create` (v2, `r186.ask.unenforceable` rev 1) succeeded: `{ok:true, path:"fresh-root"}`,
rootSessionId `session-cefd19b0-f338-47a8-8035-04709ce8f01f`.
`member.create` (v9) with fixed `requestToken` `TK-1=ead2bde3-6a10-4d2e-b97c-7befff196b46`,
`delegationTemplateId:"worker"`, label `w-ask-tk1`:

- `result.ok:false`; code **`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`**
- `details.cause.details.causeCode` = **`MEMBER_ASK_UNENFORCEABLE`**
- `details.cause.details.causeName` = **`TeamServiceInstallError`**
- `details.cause.details.providerCode` = `ACTIVATION_CHILD_SESSION_CREATION_FAILED`
- `message` (verbatim, `C1-member-create.json`):

```text
activation: child-session creation failed for member 'inst-0jdwerh09cra': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.
```

Names template (`worker`), tool (`write`), lane path (`/work/report.md` / ceiling `io.write`), and gives
two authoring fixes. Outer is NOT `DURABLE_WRITE_FAILED` and NOT `internal-error`.

## C2 — zero side effects (PASS)

- `team.getProjection` (v9): `result.ok:true`, `projection.members` length **1** (Leader only; rejected
  `inst-0jdwerh09cra` absent).
- `intervention.list` (v8): `result.ok:true`, pending list length **0**.
- `test -e /work/report.md` → absent; `test -e <home>/trial-workspace/report.md` → absent.

## C3 — ledger terminal FAILED (PASS) — core of the round

Raw ledger read (`C3-op.json`, extracted from `storages/team_domain.json` by `intent.payload.label`/`idempotencyKey`):

- `operationId = op-0n27ych1d5xxec0iv3vz709n`, `phase = FAILED`
- `idempotencyKey = provision:session-cefd19b0-…:inst-0jdwerh09cra:ead2bde3-…`
- `childSessionId` key absent (null) · `generation = 2` · `updatedAt = 2026-12-06T12:37:41.000Z`
- `failureDiagnostic` (full, verbatim):

```text
activation: step 13 (child-session creation) was permanently refused for member 'inst-0jdwerh09cra' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and retrying under the same logical operation cannot succeed; fix the blueprint/template and start a new logical operation (a new requestToken)
```

Contains `MEMBER_ASK_UNENFORCEABLE`, `step 13`, `never created`. Not `PREPARED`.

## C4 — same-token replay (`TK-1`) — **FAIL vs brief**

`C4-replay.json` (identical body, same `TK-1`), HTTP 200 + `result.ok:false`:

- code **`TEAM_RUNTIME_DURABLE_WRITE_FAILED`** — brief asserted `TEAM_RUNTIME_OPERATION_FAILED`.
- `details.failureDiagnostic` = **null** (missing at that path). The text lives at
  **`details.cause.details.failureDiagnostic`**, `details.cause.details.providerCode=ACTIVATION_OPERATION_FAILED`,
  `details.cause.details.operationId=op-0n27ych1d5xxec0iv3vz709n`, and the top message embeds it:
  `activation: the durable operation 'op-0n27ych1d5xxec0iv3vz709n' for this logical activation is terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row); start a new logical operation with a new requestToken`
- diagnostic text equals the C3 `failureDiagnostic` exactly (nested path).
- operation rows: **2 → 2** (no new row). No re-execution of activation.
- host log `TeamServiceInstallError` occurrences: **0 before, 0 after** — the log never contains this
  string (even for the first rejection), so "no second install error" is supported by the row count, not
  by the log (see UNKNOWN U1).

## C5 — new token `TK-2` (PASS)

- code `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`; `causeCode` `MEMBER_ASK_UNENFORCEABLE`;
  `causeName` `TeamServiceInstallError`; same message shape.
- ledger rows 2 → **3**; new row `op-0hv9c95023h9q813psf2f0zt` label `w-ask-tk2`, `phase=FAILED`
  (`hasDiag=True`). No new `PREPARED`.

## C6 — quota not consumed (PASS)

Second team on the same blueprint (`S2=session-ac208a60-…`) created `ok:true`.
Second `member.create` (`TK-3=812256d3-…`, label `w-ask-tk3`) →
`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + `MEMBER_ASK_UNENFORCEABLE`; `isQuota=false`,
no `QUOTA_EXCEEDED`. Third FAILED row `op-1flo1ev11coub60baxc610mi`.

## C7 — normal flow leaves no PREPARED (PASS) / retryable positive = UNKNOWN

- `trial-team` rev 4 team created (`S3=session-a421a352-…`), `member.create` worker **succeeded**:
  `{status:"executed", effect:{kind:"member-activated", instanceId:"inst-0818hnx0rmtr",
  childSessionId:"session-team-child-61b98e7aace4ec295f97045c313b58ce"}}`.
- ledger rows for that team: `COMMITTED Officer`, `COMMITTED w-normal`; `PREPARED_rows_all=0`.
- I did **not** manufacture a real retryable fault (brief forbids changing blueprint/code), so the
  positive "retryable fault stays PREPARED" branch is **UNKNOWN**, not PASS.

## C8 — orphan child sessions (recorded; rc.2 expectation = 0)

`storages/session_projcache/sessions/` child files vs `team_domain.json` `session_bindings` +
`member_instances.childSessionId` (`C8-inventory.json`):

| child session id | bytes | seq | in workspace.json | bound |
|---|---|---|---|---|
| `session-team-child-38faf57920632ce09e580f1c484f28bc` | 4411 | 2 | no | yes (Officer) |
| `session-team-child-61b98e7aace4ec295f97045c313b58ce` | 4411 | 2 | no | yes (w-normal) |
| `session-team-child-e899c4025fb8a19be3ff6cfbb626cc76` | 4410 | 3 | no | yes (pre-existing Officer) |

**orphans = 0** (rc.2 expected 0). None has all-`-1` seq; none appears in `workspace.json#sessionIds`.

## Restart test (host #1 → host #2) — the extra assignment

Restart was a real process stop + fresh boot on the same home (`teardown`/`job_kill`, then
`.artifacts/r189/boot-r189-w6.sh`; new token read from the new log line).

| | pre-restart (`C9/…`) | post-restart (`R1/…`) |
|---|---|---|
| operation `op-0n27ych1d5xxec0iv3vz709n` | `FAILED` | **`FAILED`** |
| `failureDiagnostic` | 313 chars | **byte-identical** (`diag_identical_to_C3=true`) |
| `childSessionId` | none | **none** |
| `PREPARED` rows | `[]` | **`[]`** |
| rows matching that op | 1 | **1** (still one) |
| C1-root `team.getProjection` | ok=true, members=1 | **ok=true, members=1** |

Post-restart replay (`R2-replay-after-restart.json`, same `TK-1`): `TEAM_RUNTIME_DURABLE_WRITE_FAILED`,
`providerCode=ACTIVATION_OPERATION_FAILED`, nested `failureDiagnostic` still the exact C3 text;
operation rows **6 → 6** (no new row, no reinstall, no `internal-error`). It is **still not**
`TEAM_RUNTIME_OPERATION_FAILED` — the C4 mismatch survives restart, deterministically.

### Item 5 — root readability after restart (observed, PASS)

`team.getProjection` (v9) after restart: C1 root `session-cefd19b0-…` **ok=true / 1 member**;
C6 root `session-ac208a60-…` ok=true / 1; C7 root `session-a421a352-…` ok=true / 3. `team.listRoots`
(v3) ok=true, 4 roots, C1 root visible. **No #838/#835-family "root unreadable after restart" observed
for this world.** Note (observation only): boot log emitted three `ISSUE #826: revived durable Team root`
lines — for `session-ac208a60-…` and `session-a421a352-…` (C6/C7) initially and a third later; the C1
root was never named in a revival line yet remained projection-readable.

## UNKNOWN

- **U1** — "host log has no second `TeamServiceInstallError`": the host log contains **0** occurrences of
  `TeamServiceInstallError` at all times (the first rejection is only in the HTTP body). The absence of a
  second install error can therefore not be read from the log; it is supported only indirectly
  (operation rows 2→2, no new member instance). Keep as UNKNOWN evidence path.
- **U2** — positive C7 branch (a real retryable fault leaves `PREPARED`): not reproduced; brief says do
  not manufacture it by editing code/blueprint. UNKNOWN.
- **U3** — `.artifacts/r189/fixtures/` missing; substituted `.artifacts/r188/fixtures/` (identical sha256
  and catalog contentHash). Not a product unknown, recorded for provenance.

## Teardown

```
$ bash .artifacts/r189/teardown-r189-w6.sh
no live pid for r189-w6 (already down?)
teardown r189-w6: portAfter=000 ss=EMPTY
$ curl -o /dev/null -w '%{http_code}' http://127.0.0.1:3299/   → 000
```

Environment note: every tool call runs in its own `bwrap --unshare-pid` namespace, so the boot pidfile
holds a namespace-local pid (2/3) and a direct `kill -TERM -- -<pid>` from a later shell kills that
shell's own group (first teardown attempt exited 143 with no output). The host was therefore stopped via
the managed background-job kill (equivalent full stop; port verified `000`), and the prescribed
`teardown-r189-w6.sh` was then run to capture `portAfter`/`ss` (it correctly reports no live pid).

## 诚实性

- **Seen**: every error code/message/ledger field above comes from a raw saved HTTP body or a raw
  `team_domain.json` read; `C1-member-create.json`, `C3-op.json`, `C4-replay.json`,
  `R2-replay-after-restart.json`, `C8-inventory.json`, `port-after.txt` are in this directory.
- **Inferred**: "no re-execution on replay" (no new row + no new member/child session); "restart did not
  reinstall" (no new `TeamServiceInstallError`/activation, same operationId retained).
- **Not examined**: product source code (per brief), GUI (never opened), other worlds/ports.
- Final ledger `PREPARED` rows: **`PREPARED=none`** (6 operations total: 1 pre-existing COMMITTED + 1
  pre-existing/created COMMITTED pair for C7 + 3 `FAILED` ask rows; zero `PREPARED`).
