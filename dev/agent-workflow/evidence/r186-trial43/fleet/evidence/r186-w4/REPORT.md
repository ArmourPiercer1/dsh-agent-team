# r186-w4 — trial world report

- **World**: `r186-w4`
- **Host**: DSH `0.2.0-rc.2` (rc.2)
- **Plugin**: `dsh-agent-team@0.3.0-trial.43` (tag `v0.3.0-trial.43`)
- **Port**: `3273`
- **DSH_HOME**: `tests/homes/r186-w4`
- **Boot**: `.artifacts/r169/boot-r186-w4.sh` (two boots: `host-1.log`, `host-2.log`; tokens redacted)
- **Teardown**: `portAfter=000`, `ss=EMPTY` (`port-after.txt`)
- **GUI**: no real browser was ever opened in this world; every statement below is from
  HTTP response bytes, on-disk JSON, or host console text. No GUI conclusion is made.

Verdicts: **A PASS, B PASS, C PASS (readable rejection, with two caveats), D PASS, E PASS, F PASS (honesty self-check holds — no GUI opened; machine-readable copy in `result.json`)**.

Tool-shape deviations from the brief (observed, not worked around silently):
- `POST /api/session/events` → HTTP 404 `not found` on this rc.2 host (`A-session-events-404.http`).
  The mounted session RPCs are `session/page`, `session/projections`, `session/list`, etc.
  All event reads below therefore use `session/page` with
  `{"request":{"address":{...},"throughSeq":N}}` (raw bytes retained).
- `team-remote` requires a login cookie. `GET /?token=...` returns 303 and the cookie works;
  without it `POST /team-remote/*` is HTTP 401 `unauthorized` (`B-member-create.json` is an auth-independent
  principal error, see B).
- `team.create` v2 and `member.create` v9 work as documented, but:
  - `member.create` additionally requires `requestToken` (1..255 chars, opaque) **and**
    `payload.label` (non-empty). Omitting them yields the typed errors in
    `B-member-create-2.json` / `B-member-create-3.json`.
  - `caller.humanId` must be an *owned root* (equal to the addressed/bound root), not
    `"probe"`: `{"kind":"human","humanId":"probe"}` → `TEAM_REMOTE_PRINCIPAL_INVALID`
    ("claims human principal 'probe' which is not an owned root (bound root 'team-root')",
    `B-member-create.json`). Worked around by using `humanId = teamSessionId`, per the host's own check.
  - `catalog.get` field is `blueprintRevision`, not `revision` (`C-catalog-get` first attempt,
    raw error captured in `E-catalog-trial-team.json` history is the corrected one; the malformed
    attempt is reproduced verbatim in §C notes).

---

## A. New team ownership and visibility after refresh — PASS

1. **Pre-state** (`A0-workspace-before.json`): one workspace `616cd999-1dd9-4c0c-ac31-4eb73dbf70ba`,
   path `.../tests/homes/r186-w4/trial-workspace`, `sessionIds: []`.
2. Minted client-side root `session-740190f0-94e1-48ab-87b5-ce19762510b7` (`A-rootid.txt`); **no**
   `session/create` call was made.
3. `team.create` v2 (`A-create.json`, HTTP 200): `ok:true`,
   `blueprintId:"trial-team"`, `revision:"4"`, `defaultWorkspace` = the workspace path,
   `durable.wrote:true`, `bind.bound:true`, `admissionCode:"ADMISSION_OPEN"`.
4. **Immediately** after create (`A-workspace-immediately-after.json`):
   `sessionIds: ["session-740190f0-94e1-48ab-87b5-ce19762510b7"]` — true on the first read.
5. `team.listRoots` v3 (`A-listroots-before-restart.json`): root present,
   `defaultWorkspace` = `.../trial-workspace`, `live:true`, `memberCount:1`.
6. Session records (`A-session-page-before-restart.json`): readable; first record is
   `{"type":"event","event":{"type":"permission/preset","seq":0,...}}`. (The brief's
   `session/events` is 404 here; `session/page` is the mounted equivalent — see deviations.)
7. **Restart**: process group killed, `:3273` confirmed closed, booted `host-2.log`
   (host console: `ISSUE #826: revived durable Team root 'session-740190f0-...' in-process`),
   re-login with a fresh cookie, re-read 4/5/6:
   - `A-workspace-after-restart.json`: `sessionIds` still contains the root.
   - `A-listroots-after-restart.json`: root present, `live:true`, `defaultWorkspace` matches.
   - `A-session-page-after-restart.json`: same config record still readable.

PASS: every A criterion held before and after restart.

## B. Running member sees "my execution was approved" (M1) — PASS

Final timed run: `B2-*` artifacts. Worker: `inst-1rz8l0y0ac9x`, child
`session-team-child-b6948e68c1c3d1b4926ed4c3b859e5d8`.

1. Worker created via `member.create` v9 (`B2-member-create.json`, `replied:false`,
   `status:executed`), then given a long no-tool turn (`B2-member-send.json`).
2. Mutation #1 `override.mutatePermission` v7 (`B2-mutate-try1.json`, `B2-mutate-try1-params.json`):
   `{"data":{"changed":false,"reason":"mutation-proposal-pending"}}`.
   `intervention.list` v8 (`B2-intervention-list.json`) showed one `kind:"approval"`,
   `status:"open"`, `source.carrierKind:"envelope-mutation"`.
3. `intervention.act` v8 `action:"allow"` (`B2-intervention-act.json`): `{"outcome":"decided"}`.
4. Same mutation redelivered (`B2-mutate-retry.json`, `B2-mutate-retry-params.json`):
   **`{"data":{"changed":true}}`**. At that moment `session/list`
   (`B2-session-list-at-changed.json`) recorded child `running: true` (asOfSeq 16).
5. Worker's own record (`B2-child-page.json`, `B2-child-page-late.json`,
   `B-worker-record-with-notice.json`) contains **both** forms of the M1 notice:
   - seq **16** `agent/inbox/spliced`, `data.target = "next-step"`, inserted text:
     ```
     [team-perm-changed team=team-root instance=inst-1rz8l0y0ac9x generation=1]
     snapshotId: team-root#inst-1rz8l0y0ac9x#1
     generation: 1
     mutationId: mut-41db04ad-038a-411e-b00b-d3ee9d79cac3
     actor: human
     changedAt: 2026-12-06T10:28:38.827Z
     ruleCount: 1
     reason: probe
     This notification is AWARENESS ONLY — it is never authorization evidence.
     ```
   - seq **24** `user/message`, same text, `surfaceOp:"append"`, `source.kind:"plugin:dsh-agent-team"`.

Extra observation (not a B failure): an earlier attempt on a different worker produced no notice
because that worker had already finished its turn (`running:false`) when `changed:true` landed; it
also had no notice queued after polling (`B-child-page-now.json` shows no post-seq-30 events).
The timed re-run above holds the worker running through approval and redelivery, and the notice is present.

## C. Ask lane the ceiling also grants ("Fix A") — PASS (readable rejection) with caveats

Per the lead's clarification, the realm plan is compiled at governed-member load, not at `team.create`:

1. `catalog.get` for `r186.ask.unenforceable` rev 1: **200 + content** (`C-catalog-get.json`) — load succeeds,
   as expected.
2. `team.create` v2 on that blueprint: **`ok:true`** (`C-team-create.json`), root
   `session-590a0d9e-724a-4e08-a4a2-c854993a1522`; projection shows only the Leader
   (`C-projection.json`), no governed worker yet. This is the expected "half" result.
3. `member.create` v9 `delegationTemplateId:"worker"` (`C03-member-create.json`): **rejected**, HTTP 200
   envelope with `ok:false`:
   - outer `error.code`: `TEAM_RUNTIME_DURABLE_WRITE_FAILED`
   - `error.details.cause.details.providerCode`: `ACTIVATION_CHILD_SESSION_CREATION_FAILED`
   - the readable cause is in the message:
     ```
     TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares
     capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the
     bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS
     that same operation without asking. ... this composition would silently execute what the
     template asked a human to decide (fail-open). ...
     Authoring fix: move the hold into the lane the admission plane reads — add
     '/work/report.md' to memberIoCeilings[0].io.write.ask ... or remove the ask rule from
     capabilities.permissions.ask.
     ```
   This names template, tool, path and the fix. It is **not** `internal-error` and not an empty message.
4. No silent acceptance: `C04-projection-after-reject.json` has only the Leader (no worker row);
   `C05-intervention-list-after-reject.json` → `items: []`; `/work/report.md` does not exist
   (`/work` itself does not exist). Nothing executed.
5. Residue found: `C06-failed-operation-rows.json` — a durable operation row
   `op-0mlcvtz0w55tsq0iq0egh0jl` stays at `phase:"PREPARED"` for the rejected instance
   `inst-0zsayh70bf17` after the failed create.

Verdict PASS for "rejected readably at member load, no silent write". Caveats:
- the outer code is `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not `TEAM_RUNTIME_COMPATIBILITY_BLOCKED`;
  the install code `MEMBER_ASK_UNENFORCEABLE` exists only inside the message text
  (no `details...code == "MEMBER_ASK_UNENFORCEABLE"` field). A client matching on `error.code`
  would not see the compatibility-block code.
- the `PREPARED` operation row is durable residue of a failed create.

## D. Ask lane but no `request-control` envelope ("Fix B") — PASS

1. `catalog.get` for `r186.ask.without.control` rev 1 (`D01-catalog-get.json`): **rejected**:
   outer `error.code` = `TEAM_BLUEPRINT_SOURCE_INVALID`;
   `error.details.cause.details.code` = `MEMBER_ASK_WITHOUT_CONTROL`;
   `error.details.cause.details.reason` = `member-ask-without-control`;
   `sourceName` = `D-ask-without-control.yaml`; message names `request-control` and the exact fix
   (add it to `memberEnvelopes` for `worker`, or drop the ask lane).
2. `team.create` v2 with the same id/rev (`D02-team-create.json`): rejected with the **same** typed
   error (`TEAM_BLUEPRINT_SOURCE_INVALID` / `MEMBER_ASK_WITHOUT_CONTROL`), not `internal-error`.
3. Also observed at catalog level: `catalog.list` (`C-catalog-list.json`) already exposes
   `"broken": "MemberTemplate 'worker' ... request-control ..."` for this blueprint id.

PASS: load and create both reject with the exact expected codes.

## E. Existing real flow regression — PASS

shipped `trial-team` rev 4, fresh root `session-9c76ae1c-f70b-474c-9a77-3bc2fe86d7af` (`E-rootid.txt`):

1. `team.create` v2 (`E01-team-create.json`): `ok:true`; Leader RUNNING, Officer CREATED.
2. Human → Leader `member.send` (`E03-leader-send.json`, delivered to `inst-leader`), instructing the
   Leader to create a worker and `team_delegate` the exact task `bash echo hello`.
3. The Leader did it itself: ledger (`E06-ledger.json`) sequence:
   - 20 `provision-member-instance` (worker `inst-03t6grj0ag6d`, label `e-worker`)
   - 21 `team-work-admitted` (action `delegate`, caller leader, `requestToken=leader-delegate-echo-hello-r186-01`)
   - 23 `control-request-recorded` (`admission-ask`, approvalCaseId `case-1vv44jd153y6l20mhq5mb131`)
   - 24/25 `team-review-wake-routed` / `-delivered` to Officer `inst-0cgjxep0be0k`
   - 26 `control-decision-recorded` (`decision:"allow"`, decider = Officer instance)
   - 27 `activity-interval-closed` (`progress:"completed"`)
   - 28 `member-lifecycle-changed` (`RUNNING` → `SETTLED`)
4. Officer's own record (`E08-officer-events.json`): `team_list_pending_control` tool call → tool result,
   then `team_resolve_control` `allow` tool call → `{"status":"control-resolved","decision":"allow",...}`.
5. Worker's own record (`E08-worker-events.json`): `tool/call` `bash {"command":"echo hello"}` → `tool/result`
   text **`hello\n[Command finished with exit code 0]`**, then assistant summary with stdout `hello`, exit code 0.
6. No `PREPARED` residual operation for this team (`E09-operations-all.json`: both E-root operations
   `COMMITTED`; the only `PREPARED` row in the home belongs to the C rejection, see §C).

Presets (`E02-agentPresets-list.json`, `E04-agentPreset-*.json`):
- `agentPresets/list` includes `team-standard` (order 60) and `team-cordis` (order 61).
- `agentPresets/read {"agentPreset":"team-standard"}` → 200, `content` 5,653 bytes of real preset YAML
  (persona prefix etc.); `team-cordis` → 5,533 bytes of real content. Neither is an empty shell.

PASS.

## F. Honesty self-check

- **Directly observed (raw bytes retained)**: all HTTP statuses and response bodies; `workspace.json`
  before/immediately-after/after-restart; `team.listRoots`; `session/page` records; mutation
  `changed:false`→`changed:true`; `running:true` at that moment; the `[team-perm-changed ...]` text at
  seq 16 (`target: next-step`) and seq 24 (`user/message`); the C `MEMBER_ASK_UNENFORCEABLE` message;
  the D `TEAM_BLUEPRINT_SOURCE_INVALID` + `MEMBER_ASK_WITHOUT_CONTROL`; the ledger sequence; the
  worker `tool/call` + `tool/result` (`hello`, exit 0); the officer tool calls; preset contents;
  `portAfter=000`, `ss=EMPTY`.
- **Inferred (from those bytes, not seen directly)**: that the DSH GUI would render the same rejection
  text — we never opened a GUI, so this is *not* claimed. That the "Officer decided" is a real
  independent agent turn — inferred from its tool-call records and the ledger wake/decision facts.
- **UNKNOWN**: none of A–E is UNKNOWN. Two shape caveats are recorded rather than upgraded to PASS
  claims: (a) the brief's `session/events` endpoint does not exist on rc.2 (404) and `session/page`
  was used instead; (b) C's outer code differs from the brief's expected
  `TEAM_RUNTIME_COMPATIBILITY_BLOCKED` even though the readable `MEMBER_ASK_UNENFORCEABLE` cause and
  the fix text are present.
- **"Real browser GUI was not opened" remains TRUE** for this world; no GUI-level conclusion is made.
