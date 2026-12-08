# r188-w4 — trial world report (`v0.3.0-trial.44`)

- **World**: `r188-w4`
- **Host**: DSH `0.2.0-rc.2` (rc.2), port `3293`
- **Plugin**: `dsh-agent-team@0.3.0-trial.44` — verified from the world's own install:
  `tests/homes/r188-w4/profiles/web/node_modules/dsh-agent-team/package.json` → `"version": "0.3.0-trial.44"`
  (copy in `plugin-package.json`; profile pins `github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.44`)
- **DSH_HOME**: `tests/homes/r188-w4`
- **Boot**: `.artifacts/r169/boot-r188-w4.sh` — `host-1.log` (initial), `host-2.log` (A restart),
  `host-3.log` (one extra short boot, see "Boots" below). Tokens never copied into evidence.
- **Teardown**: `portAfter=000`, `ss=EMPTY` (`port-after.txt`); no `dsh web` process left.
- **GUI**: no real browser was opened in this world (no `bsk`). Every statement below comes from
  HTTP response bytes, on-disk JSON, host console text or the model's own session records.
  **No claim is made that the GUI badge is fixed.**

Verdicts: **A PASS · B PASS · C PASS (fix verified; two wire-shape/step caveats) · D PASS · E PASS · G FAIL (badge data source keeps one member RUNNING with no live turn)**.

Boots in this world: `host-1` (provisioned clean world) → `host-2` (A restart) → `host-3`
(one extra boot after teardown to try a Leader-tool variant of C; the C fixture's Leader template
declares `teamTools.items: []`, so the Leader genuinely has no team tools and the variant was not
applicable; nothing durable changed in that boot — one message + title generation only).

---

## Tool-shape deviations observed (not worked around silently)

- `POST /api/session/events` → HTTP 404 on rc.2 (`A-session-events-404.http`). Used `session/page`
  with `{"request":{"address":{"kind":"session","sessionId":…},"throughSeq":N}}` throughout.
  `throughSeq` must be ≤ the session's current `asOfSeq`; `throughSeq:0` returns only seq 0.
- `team-remote` requires the login cookie: `GET /?token=…` (303) then `POST /team-remote/<m>`.
- The C/D fixtures named in the brief point at `.artifacts/r186/fixtures/{C,D}-*.yaml`; that
  directory does **not** exist in this worktree. I copied the two fixture files from
  `tests/homes/r186-w4/blueprints/` into `tests/homes/r188-w4/blueprints/` and verified their
  SHA-256 against all six r186 worlds (identical everywhere):
  `C-ask-unenforceable.yaml` = `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`,
  `D-ask-without-control.yaml` = `c269fb2e8a3a7348357eed7c66d17e3d8232b2f554d3cdd22f0daa7c9b667d10`
  (`fixtures-sha256.txt`). Fixtures were never edited.
- `team.create` v2 accepts only `blueprintId, blueprintRevision, rootSessionId, workspace`
  (no `caller`; `D02` first attempt shows the closed-field error).
- Domain refusals on the team-remote wire keep their details under
  `error.details.cause.details` (the remote layer wraps the backing error as `cause`, invariant 4b).
  So the C criterion value lives at `details.cause.details.causeCode`; there is **no**
  `details.causeCode` field on this wire (see C caveat 2). Same nesting for D's
  `details.cause.details.code`.

---

## A. New team ownership and visibility after refresh — PASS

1. `A0-workspace-before.json`: workspace `202e3eb9-3c4e-4ac2-9207-ab5c08b14655`,
   path `…/tests/homes/r188-w4/trial-workspace`, `sessionIds: []`.
2. Minted client-side root `session-ea2ebe8e-a721-4c6f-b034-a6a60ee59809` (`A-rootid.txt`); **no**
   `session/create` was called (GUI does exactly this).
3. `team.create` v2 (`A-create.json`): `ok:true`, `blueprintId:"trial-team"`, `revision:"4"`,
   `defaultWorkspace` = the workspace path, `durable.wrote:true`, `bind.bound:true`.
4. **Immediately** after create (`A-workspace-immediately-after.json`): `sessionIds` already equals
   `["session-ea2ebe8e-a721-4c6f-b034-a6a60ee59809"]` — true on the first read.
5. `team.listRoots` v3 (`A-listroots-before-restart.json`): root present, `defaultWorkspace` matches,
   `live:true`, `memberCount:1`.
6. `session/page` (`A-session-page-before-restart.json`, `throughSeq:0`): readable, 1 record
   (`permission/preset` config).
7. **Restart** (host-2, fresh cookie), host console:
   `ISSUE #826: revived durable Team root 'session-ea2ebe8e-a721-4c6f-b034-a6a60ee59809'`.
   Re-read 4/5/6:
   - `A-workspace-after-restart.json`: `sessionIds` still contains the root.
   - `A-listroots-after-restart.json`: root present, `live:true`, `memberCount:1`, workspace matches.
   - `A-session-page-after-restart.json`: same record still readable (1 record).

PASS: every A criterion held before and after restart.

---

## B. Running member sees "my execution was approved" — PASS

Worker on `team-root` (shipped `trial-team` rev 4): `member.create` v9
(`B01-member-create.json`, `caller:{kind:"human",humanId:"team-root"}`, label `b-worker`) →
`inst-18xlyjr00o5h`, child `session-team-child-f99873fc80077607025b051382359602` (`B-inst.txt`, `B-child.txt`).

1. Long no-tool turn sent (`B02-member-send-long.json`); child `running=true` before the mutation
   (`run-B.sh` step 2, poll1).
2. Mutation #1 (`B-mutate-try1.json`):
   `{"data":{"changed":false,"reason":"mutation-proposal-pending"}}`; child still `running=true`.
3. `intervention.list` v8 (`B-intervention-list.json`): one open `kind:"approval"`,
   `int-case-1i9npe80t3fppr0x4j9hq0kq`, `requiredAuthority:"leader"`.
   `intervention.act allow` (`B-intervention-act.json`): `{"outcome":"decided"}`.
4. Same mutation redelivered (`B-mutate-retry.json`): `{"data":{"changed":true}}`.
   **At that moment** the child was `running=true`, `asOfSeq=19`
   (`B-session-list-at-changed.json`).
5. Child record (`B-child-page.json`, 20 records): `agent/inbox/spliced` **seq 19**,
   `target:"next-step"`, text starts
   `[team-perm-changed team=team-root instance=inst-18xlyjr00o5h generation=1]` with
   `mutationId: mut-ca10ddcd-5ddb-4de0-b8ae-88d4573303c5`, `generation: 1`,
   `changedAt: 2026-12-06T11:14:38.736Z`, `ruleCount: 1`, and the "AWARENESS ONLY" sentence.

PASS: `changed:true` while RUNNING **and** the in-record notice is present (seq 19, target next-step).

---

## C. Ask lane the ceiling also grants ("step-13 taxonomy fix") — PASS on the fix, with caveats

Per the brief's expected sequence, `catalog.list`/`catalog.get` load succeeds, then the governed
member is compiled. **Observed deviation from the brief's step 3**: `team.create` on this blueprint
returns `ok:true` (it compiles only the Leader; the Leader template of this fixture declares
`teamTools.items: []`, so it has no team tools and cannot create the worker itself). The refusal
arrives at the governed-member compile point, i.e. `member.create` — same as every r186 world.
It is **not** a silent success: nothing of the worker exists (see step 3 below).

1. `catalog.get` `r186.ask.unenforceable` rev 1 (`C-catalog-get.json`): **200 + content**. Load OK.
2. `team.create` v2 (`C-create.json`): `ok:true`; root
   `session-65644668-fcd7-4894-b7ca-6dbbc132936c` (`C-rootid.txt`); projection has only the Leader
   (`C-projection.json`); `intervention.list` empty (`C-intervention-list.json`);
   `/work/report.md` **ABSENT** (`C-work-report-exists.txt`).
3. `member.create` v9 (`C-member-create.json`), `delegationTemplateId:"worker"`, label `Worker`,
   `requestToken:"c-member-token-1"`, `caller:{kind:"human",humanId:<C root>}` — HTTP 200, `ok:false`:
   - outer `error.code`: **`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`** (not `DURABLE_WRITE_FAILED`,
     not `internal-error`)
   - `error.details.cause.code`: `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`
   - `error.details.cause.details.causeCode`: **`MEMBER_ASK_UNENFORCEABLE`**
   - `error.details.cause.details.causeName`: **`TeamServiceInstallError`**
   - `error.details.cause.details.providerCode`: **`ACTIVATION_CHILD_SESSION_CREATION_FAILED`**
   - `details.cause.details.instanceId`: `inst-0prpmat16lb7`
   - `message` (verbatim):
     ```
     activation: child-session creation failed for member 'inst-0prpmat16lb7': TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.
     ```
4. **Side effects after the refusal** (boundary added by the lead): re-ran `intervention.list` and
   `team.getProjection` (`C-intervention-list-after-member-reject.json` → `items: []`;
   `C-projection-after-member-reject.json` → only `inst-leader`, generation 2); `/work/report.md`
   still **ABSENT** (`C-work-report-after-member-reject.txt`); no member row and no child session
   for `inst-0prpmat16lb7` in `team_domain.json` (`C-team-domain-after-member-reject.json`).
   Retry with the same `requestToken` (`C07-member-create-retry-same-token.json`) is idempotent:
   same instance id, same error, still no member/child.
5. **Durable residue (pre-existing behaviour, unchanged by .44)**: the rejected create leaves the
   provision operation `op-0otme220g5shsv1ywdusc06k` at `phase:"PREPARED"` for
   `inst-0prpmat16lb7`, and the retry reuses the same row (generation 1) instead of adding a new one.

PASS on the round's criterion (policy refusal identity, not a storage blame), caveats:
- the brief's step 3 (`team.create` rejects) does not happen for this fixture — the refusal surfaces
  at `member.create`, which is where the governed member's realm is compiled; `team.create` only
  produced the root + Leader. No member / child session / file / approval was silently created.
- the brief's literal path `details.causeCode` does not exist on the team-remote wire: the remote
  layer nests backing details as `details.cause.details` (`C-member-create.json`; same for D).
  A gate matching the literal `error.details.causeCode` would miss it; a gate matching
  `error.code` or `error.details.cause.details.causeCode` matches.
- `PREPARED` operation row remains after the refused create (durable residue).

---

## D. Ask lane but no `request-control` envelope — PASS

1. `catalog.get` `r186.ask.without.control` rev 1 (`D01-catalog-get.json`): rejected, HTTP 200
   `ok:false` — outer `TEAM_BLUEPRINT_SOURCE_INVALID`; `details.cause.details.code` =
   **`MEMBER_ASK_WITHOUT_CONTROL`**; `details.cause.details.reason` = `member-ask-without-control`;
   `sourceName` = `D-ask-without-control.yaml`; message names `request-control` and the exact fix.
2. `team.create` v2 same id/rev (`D02-team-create.json`): rejected with the **same** typed error
   (`TEAM_BLUEPRINT_SOURCE_INVALID` / `MEMBER_ASK_WITHOUT_CONTROL`), not `internal-error`.

PASS: load and create both reject with the expected closed codes.

---

## E. Existing real flow regression — PASS

Shipped `trial-team` rev 4, fresh root `session-366581b4-df68-48a9-b30a-4aee09c5cd53`
(`E01-team-create.json`, `E-rootid.txt`). Human → Leader `member.send` asked for one worker
(`e-worker`) and one delegated `bash echo hello` (`E02-leader-send.json`). Ledger facts
(`E03-ledger.json`, from `team_domain.json`) in order:

- 9 `provision-member-instance` (Officer `inst-0pzadmz1gzwq`)
- 10 `team-coordination-recorded` (send-message) → 11 `team-message-delivered`
- 12 `provision-member-instance` (worker `inst-05bcz050g8ts`, label `e-worker`)
- 13 `team-work-admitted` (`action:"delegate"`, caller Leader)
- 14 `activity-interval-opened` (`correlation:"probe-e-delegate-1"`)
- 15 `control-request-recorded` (`approvalCaseId:"case-173nhlc169u3az0tidyua1p5"`)
- 16/17 `team-review-wake-routed` / `-delivered` to Officer
- 18 `control-decision-recorded` (`decision:"allow"`, decider Officer instance)
- 19 `activity-interval-closed` (`progress:"completed"`)
- 20 `member-lifecycle-changed` (`RUNNING` → `SETTLED`)

Officer record (`E06-officer-page.json`): `team_list_pending_control` tool call (seq 16) →
`team_resolve_control` → tool result `{"status":"control-resolved","decision":{…"allow"…}}` (seq 23).
Worker record (`E05-worker-page.json`): `tool/call` bash `{"command":"echo hello"}` (seq 20) →
`tool/result` (seq 21) text **`hello\n[Command finished with exit code 0]`**, `isError:false`.
Operations for this root: only `op-1sievyh17zgso40tf4ugn0ve` and `op-03c31we1k6nucb1560xs41oz`,
both `COMMITTED`; **no `PREPARED` residue** (`E02-team-domain.json`).

`agentPresets/list` (`E07-agentPresets-list.json`) contains **`team-standard`** (order 60) and
**`team-cordis`** (order 61). `agentPresets/read` returns real content: 5643 chars for
`team-standard`, 5523 for `team-cordis` (`E08-agentPreset-team-standard.json`,
`E08-agentPreset-team-cordis.json`), starting with a real `persona` persona block — not empty shells.

PASS on both criteria (ordered control chain with `hello` + no PREPARED residue; both team presets present and real).

---

## G. Team badge data source staleness — FAIL

Completed E above; sampled 6 times at 10 s (`G-samples.jsonl`, `G0-*`), each sample
`team.getProjection` v9 + `session/list` + `team.listRoots` v3:

| sample | at | RUNNING members | running sessions | E-root ops |
|---|---|---|---|---|
| 1 | 11:16:40Z | leader | 0 of 9 | COMMITTED |
| 2 | 11:16:50Z | leader | 0 of 9 | COMMITTED |
| 3 | 11:17:00Z | leader | 0 of 9 | COMMITTED |
| 4 | 11:17:10Z | leader | 0 of 9 | COMMITTED |
| 5 | 11:17:20Z | leader | 0 of 9 | COMMITTED |
| 6 | 11:17:30Z | leader | 0 of 9 | COMMITTED |

Facts (all from raw JSON above):

- `e-worker` and `Officer` are `SETTLED` from sample 1 on; all their child sessions report
  `running:false`. No operation is `PREPARED`.
- The **Leader member instance stays `lifecycle:"RUNNING"` in all six samples** although its
  session reports `running:false` (no live turn anywhere: `session/list` has `running:true` for
  0 sessions in all samples).
- `liveActivity.lastActivityAt` for the Leader is **refreshed at each read** to the sample's own
  timestamp (e.g. sample 1 `…11:16:40.382Z` for the `11:16:40Z` sample) — i.e. projection-read time,
  not a turn fact, so the "still running" signal can never decay by itself.

FAIL by the brief's rule ("anything still shown running with no corresponding live turn"): the
badge data source keeps the Leader `RUNNING` with no live session for the whole minute. Two honest
notes: (a) this is a **data-source** measurement only — the GUI badge was never opened, so this does
**not** say the badge is fixed or broken in the pixels; (b) Leader `RUNNING` may be intentional
persistent residency (it is the bound root and never settles), but the projection's
read-time-refreshed `lastActivityAt` means a client cannot tell "resident" from "actively working",
which is exactly the "stuck in running" symptom. No `PREPARED` operation and no running child
session remained, so only the member-level liveness field is stale.

---

## F. Honesty self-check

**Seen (bytes on disk / HTTP responses / session records):** every ID, code, sequence number,
timestamp, message and file state quoted above; the C/D error envelopes; the B notice at seq 19;
the E ledger sequence 9–20 and the worker's `tool/result` `hello\n[Command finished with exit code 0]`;
the G six-sample table; `portAfter=000`/`ss=EMPTY`; plugin version `0.3.0-trial.44` from the installed
package.json.

**Inferred (not directly observed):** that the refusals happen at member-realm compile time (read
from the product's message wording and the projection state, not from source); that Leader `RUNNING`
may be intentional residency (product judgement, unverified); that the GUI badge reads
`lifecycle`/`liveActivity` (the brief says so; no browser was opened).

**UNKNOWN / not testable here:** the actual GUI badge rendering; whether the literal
`details.causeCode` path (vs the nested `details.cause.details.causeCode`) is what any consumer
matches; the C Leader's inability to create members was not a defect probe — the fixture's Leader
template has `teamTools.items: []` by design.

**"No real browser was opened" still holds** for this world: no `bsk`, no screenshot, no DOM
inspection. No statement here should be read as "GUI fixed".
