# r186-w1 — trial world test report

- World: `r186-w1`
- Host: rc.5 (DSH 0.2.2-rc.5)
- Port: `13301`
- Plugin under test: `dsh-agent-team@0.3.0-trial.43` (clean install from tag `v0.3.0-trial.43`, provision log `.artifacts/r186/logs/provision-r186-w1.log`)
- `DSH_HOME`: `tests/homes/r186-w1`
- Boot script: `.artifacts/r169/boot-r186-w1.sh`
- Test method: HTTP only (`/api/<method>` + `/team-remote/<method>`), no browser GUI. Real Chrome/`bsk` never opened.
- Time base for all timestamps below: UTC (`date -u`), 2026-12-06.

Raw evidence files are in this directory. `host-1.log` / `host-1b.log` / `host-2.log` are the
host console logs (token redacted to `token=<REDACTED>`).

Verdict summary: **A PASS, B PASS, C PASS (with a code-shape caveat), D PASS, E PASS**.
No UNKNOWN probes; one product observation (boot-seeded root not registered in `workspace.json`) and
several API-shape quirks are recorded under F / notes.

---

## A. New team ownership + visibility after refresh — PASS

Steps performed exactly as briefed: read `storages/workspace.json`, minted
`session-000840ce-a2a5-4a81-a5a9-aa8a88e4db26` client-side (no `session/create`), called
`team.create` v2 with `workspace=<trial-workspace path>`, `blueprintId=trial-team`, revision 4,
then restarted the host and repeated the reads.

1. Registered workspace **before** creation (`A00-workspace-before.json`):
   - id `fc5626e1-8f27-476c-98a0-1abdbb09a3a0`
   - path `.../tests/homes/r186-w1/trial-workspace`
   - `sessionIds: []`
2. `team.create` (`A01-team-create.json`, HTTP 200, `result.ok:true`):
   - `value.data.path = "fresh-root"`, `durable.wrote = true`,
     `binding.kind = "team-root"`, `bind.admitted = true`, `admissionCode = "ADMISSION_OPEN"`,
     `emittedEvents` = 3× `agent-setup/overlay-installed` + `agent-setup/admission-decided`.
3. **Immediately after** create (`A02-workspace-after-create.json`, same wall second):
   `sessionIds: ["session-000840ce-a2a5-4a81-a5a9-aa8a88e4db26"]`,
   `updatedAt: 2026-12-06T10:22:04.559Z`. → step 4 true immediately.
4. `team.listRoots` (`A03-listroots-before-restart.json`): new root present with
   `defaultWorkspace = <trial-workspace path>`, `live: true`, `memberCount: 1`.
5. `session/events` (`A04-session-events-before-restart.json`) returned
   `cursor: 2` with 3 config records: `permission/preset`, `sandbox/mode`, `approval/policy`.
6. Host restarted (process group killed, port returned to `000`, port re-checked before reboot;
   second boot is `host-2.log`). Re-login with the new boot's token (new cookie).
   - `A06-workspace-after-restart.json`: the minted root **is still** in the workspace
     `sessionIds`, byte-identical path and `updatedAt`.
   - `A07-listroots-after-restart.json`: root still listed, `defaultWorkspace` unchanged,
     `live: true`.
   - `A08-session-events-after-restart.json`: `cursor: 3`, records readable, now includes
     `session/end-seed` (seq 3).
   - `host-2.log` line: `ISSUE #826: revived durable Team root
     'session-000840ce-a2a5-4a81-a5a9-aa8a88e4db26' in-process (live Leader + team tool surface)`.

**Verdict A = PASS**: step 4 true immediately; after restart `workspace.json`, `listRoots`
and `session/events` are all still true (content is only configuration events, which the brief allows).

Observation (not part of the A criteria): the shipped trial profile's boot-time root `team-root`
(created at `10:17:54.840Z` by the profile's `bootPhase: create-or-open` row) is **not** present in
`workspace.json.tables.workspaces[*].sessionIds` at any point (A00/A02/A05/A06), while the
client-minted root is. The GUI "your teams" list reads `workspace.json`, so the pre-created trial
team appears to be invisible in the workspace list. Raw bytes: `A00-workspace-before.json`,
`A06-workspace-after-restart.json`, `A07-listroots-after-restart.json` (contains both roots).

API-shape quirk: `team.create` rejects `blueprintRevision:"4"` (string) with
`INVALID_BLUEPRINT_REVISION` ("must be a positive integer"); numeric `4` is required.

---

## B. Running member sees the human approval of a dynamic permission change — PASS

Team used: the A root (`session-000840ce-…`) with worker `inst-0l9fxy51sri6`
(child session `session-team-child-46331a411778318cd6863a277499529d`).

1. Worker driven to RUNNING with `member.send` v9 (`B01-member-send.json`; a 45 s `sleep` bash
   task). Human-caller detail: `caller:{kind:"human",humanId:"probe"}` is **refused** with
   `TEAM_REMOTE_PRINCIPAL_INVALID` ("claims human principal 'probe' which is not an owned root
   (bound root 'team-root')"); `humanId:"team-root"` (and the bound root session id) are accepted
   (`B01-member-send.json`, `B01-member-send-team-root.json`,
   `B01-member-send-session-000840ce-…json`).
2. While running: `B02-state-1.json` = `{"running":true,...}`, queue holds the relayed work.
3. `override.mutatePermission` v7 (`B03-mutate-1.json`) →
   `{"changed":false,"reason":"mutation-proposal-pending"}` (HTTP 200, `ok:true`).
   Worker still `running:true` (`B04-state-at-mutate.json`).
4. `intervention.list` (`B05-interventions.json`) → one open `kind:"approval"` case
   `int-case-18bkvpx1tr9y5w16utgkz0na`, `carrierKind:"envelope-mutation"`,
   `requiredAuthority:"leader"`, legal actions allow/escalate/deny.
5. `intervention.act {action:"allow"}` (`B06-intervention-act.json`) → `outcome:"decided"`.
6. Original mutation resent unchanged (`B07-mutate-2.json`) → **`{"changed":true}`**.
   State captured at that moment (`B08-state-at-changed.json`):
   `running:true`, cursor 43, and the worker queue already contains
   `[team-perm-changed team=session-000840ce-… instance=inst-0l9fxy51sri6 generation=1]`,
   `changedAt: 2026-12-06T10:28:29.507Z`, `mutationId: d7c22766-dd3a-460a-abf9-d65bf310e976`,
   `actor: human`, `ruleCount: 1`, `reason: probe`.
7. Worker session records (`B09-worker-events-after-mutation.json`):
   - `seq=43`, type `agent/inbox/spliced`, time `2026-12-06T10:28:29.515Z`,
     `data.target = "next-step"`, inserted user message begins
     `[team-perm-changed team=session-000840ce-… ...]` (source `plugin:dsh-agent-team`).
   - Later (`B10-worker-events-later.json`): `seq=48`, type `user/message`,
     time `2026-12-06T10:28:52.516Z`, same `[team-perm-changed …]` text now a consumed user message.

**Verdict B = PASS**: `changed:true` was observed, the worker was genuinely `running:true` at that
instant, and both the inbox-splice (`target:"next-step"`) and the later `user/message` carry the
`[team-perm-changed` text with matching `changedAt`/`mutationId`.

---

## C. ask lane cannot be honored because the ceiling grants the same operation (Fix A) — PASS (fail-closed, but the refusal location/code are not the two shapes the brief expected)

Setup: read-only fixture copied (not modified) into
`$DSH_HOME/blueprints/C-ask-unenforceable.yaml`; blueprint `r186.ask.unenforceable`, revision 1.

1. Load (`C01-catalog-get.json`): `catalog.get` returned **HTTP 200 / ok:true** with the blueprint
   content — loading succeeds, as the brief says is expected for fixture C.
2. `team.create` v2 on a fresh client-minted root `session-d5473ca8-d332-41b8-82ab-8a83ab443e2a`,
   same id/revision (`C02-team-create.json`): **accepted** (`fresh-root`, `wrote:true`,
   `admissionCode:"ADMISSION_OPEN"`). Per the lead's supplement this half-acceptance is expected:
   the governed realm plan is compiled when a Member is created/first loaded, not at `team.create`.
3. `member.create` v9 on that root (`C03-member-create.json`), `caller:{kind:"human",humanId:"team-root"}`,
   `delegationTemplateId:"worker"`, `payload:{label:"c-worker"}`:
   **refused** — HTTP 200, `result.ok:false`, outer
   `code = "TEAM_RUNTIME_DURABLE_WRITE_FAILED"`, message:
   > `activation: child-session creation failed for member 'inst-18nfdog0vwln':
   > TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares
   > capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound
   > blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same
   > operation without asking. The governed admission plane reads the ceiling lane only (the template
   > ask rule is not represented in it), so this composition would silently execute what the template
   > asked a human to decide (fail-open). An ask is a DECISION, not an OS/ceiling grant: it cannot be
   > compiled into a path lane. Authoring fix: move the hold into the lane the admission plane reads —
   > add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the overlapping allow entry if
   > both cannot be authored) — or remove the ask rule from capabilities.permissions.ask.`

   `details.cause.details` = `{"source":"activation-provider",
   "providerCode":"ACTIVATION_CHILD_SESSION_CREATION_FAILED",
   "rootSessionId":"session-d5473ca8-…","instanceId":"inst-18nfdog0vwln"}`.
4. After the refusal: projected members are still only the Leader (`C05-projection-after-reject.json`,
   ledger `totalEntries:0`, `pendingControlCount:0`); `intervention.list` is empty
   (`C06-interventions.json`); no `/work/report.md` and no `report.md` under the workspace
   (`C07-file-absence.txt`).

**Verdict C = PASS**: the composition is refused fail-closed at Member activation with a readable,
typed `MEMBER_ASK_UNENFORCEABLE` installation error that names the template, the tool, the exact
locator, the granting ceiling lane and the authoring fix. Nothing was executed and no ask was silently
dropped.

Caveat recorded for the reader (not a silent success): the refusal happens at **`member.create`**, not
at `team.create`; and the **outer** code is `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not one of the two
shapes the instruction named (`MEMBER_ASK_UNENFORCEABLE` as the install code, or
`TEAM_RUNTIME_COMPATIBILITY_BLOCKED` + a named cause). The `MEMBER_ASK_UNENFORCEABLE` token lives only
inside the message text; `details.cause.details` does not carry a `code` field for it. A consumer that
keys on outer codes would report this governance refusal as a "durable write failed".

---

## D. ask lane without `request-control` in the envelope (Fix B) — PASS

Fixture copied unmodified; blueprint `r186.ask.without.control`, revision 1. Load-only probe.

1. `catalog.get` (`D01-catalog-get.json`): HTTP 200, `result.ok:false`, outer code
   **`TEAM_BLUEPRINT_SOURCE_INVALID`**; `details.cause.details`:
   ```json
   {"path":"$.memberEnvelopes[0].envelope.allow","templateId":"worker",
    "code":"MEMBER_ASK_WITHOUT_CONTROL","reason":"member-ask-without-control",
    "askTools":["write"],"domainCode":"MALFORMED_DTO","sourceName":"D-ask-without-control.yaml"}
   ```
   Message names `request-control`, explains the case-less fallback, and gives the authoring fix
   ("add 'request-control' to memberEnvelopes for 'worker' ...").
   `catalog.list` also marks the revision `"broken"` with the same message (`D02-catalog-list.json`).
2. Additional `team.create` v2 with the same id on a fresh minted root (`D03-team-create.json`):
   refused with the **same** code/cause (`TEAM_BLUEPRINT_SOURCE_INVALID` +
   `MEMBER_ASK_WITHOUT_CONTROL`), not `internal-error`.

**Verdict D = PASS**. Both the read path and the create path reject with the expected outer code,
the expected nested cause code, a message that names `request-control`, and the fix.

---

## E. Existing real flow regression — PASS

### E1. trial-team rev 4: Leader → worker → held bash → Officer allow → execution

Setup: A root (`session-000840ce-…`) with shipped `trial-team` rev 4. A human prompt was injected with
`session/prompt` (`E01-prompt-leader.json`: `accepted:true`) asking the Leader to create one worker
and delegate `echo hello` with `team_delegate`.

Projection (`E03-projection-1.json`): worker `inst-0l9fxy51sri6` (child
`session-team-child-46331a411778318cd6863a277499529d`) and Officer `inst-1nfncbt0l8rm` (child
`session-team-child-ff5b99c51cde83e79ea465754aa4c82a`).

Ordered facts, from the team ledger (`E06-ledger.json`) and the two child transcripts:

| # | time (UTC) | fact | evidence |
|---|---|---|---|
| 1 | 10:25:38.191 | worker `tool/call` name=`bash` arguments `{"command":"echo hello"}` | `E05-worker-events.json` seq 20 |
| 2 | 10:25:38.298 | `control-request-recorded` `ctrl-0aash470ov3kf80a7quwp1f6` kind `leader-approval`, `approvalCaseId case-08ve9591urayry0qvusu31x7`, `executionCoupling: inline`, `reviewAuthority: leader`, `operationToolIdentity dsh.subprocess/bash` | `E06-ledger.json` seq 6 |
| 3 | 10:25:38.319 / .436 | `team-review-wake-routed` / `team-review-wake-delivered` to Officer `inst-1nfncbt0l8rm` (session `…ff5b…`), routeRole `officer` | `E06-ledger.json` seq 7/8 |
| 4 | 10:25:38.434 | Officer session `agent/inbox/spliced` `[team-review-wake wakeId=review-wake:…]` | `E08-officer-events.json` seq 4 |
| 5 | 10:25:40.540 | Officer calls `team_list_pending_control`; result `status:"pending…"` | `E08-officer-events.json` seq 17/18 |
| 6 | 10:25:45.227 / .283 | Officer calls `team_resolve_control`; result `control-res…` | `E08-officer-events.json` seq 23/24 |
| 7 | 10:25:45.265 | `control-decision-recorded` decision **allow**, decider `inst-1nfncbt0l8rm`, `reviewCapability.source:"blueprint-officer"`, `effectiveReviewAuthority:"leader"`, note "Routine worker bash exec ask … allow." | `E06-ledger.json` seq 9 |
| 8 | 10:25:45.595 | worker `tool/result`: `hello\n[Command finished with exit code 0]`, `isError:false` | `E05-worker-events.json` seq 21 |
| 9 | 10:25:48.4 / 10:25:49.9 | progress recorded, activity interval closed, member lifecycle changed; worker `turn/end` completed 10:25:49.879 | `E06-ledger.json` seq 10–13, `E05` seq 33 |

No residual: projection ledger `pendingControlCount: 0` (`E03-projection-1.json` / `E06`), and
`intervention.list` returned `items: []` (`E07-interventions.json`). No PREPARED operation left behind.

**E1 = PASS.**

### E2. agent presets

`agentPresets/list` (`E10-presets-list.json`) contains `team-standard` (order 60) and
`team-cordis` (order 61), plus the stock presets.
`agentPresets/read` returns real content for both:
`E11-preset-team-standard.json` (`{agentPreset, content}`, content 5640 bytes of persona/preset YAML)
and `E11-preset-team-cordis.json` (5520 bytes). Neither is empty and neither errors.

**E2 = PASS.**

---

## F. Honesty self-check

**What I actually saw (raw bytes on disk):**
- Every verdict above is backed by an HTTP response body or host log line in this directory;
  no verdict rests on reading source code.
- A: `workspace.json` before/after, `listRoots` before/after the restart, `session/events` before/after,
  and `host-2.log`'s "revived durable Team root" line.
- B: `changed:false → intervention allow → changed:true`, the worker `running:true` snapshot, and both
  the `agent/inbox/spliced` (`target:"next-step"`) and later `user/message` copies of the
  `[team-perm-changed …]` text.
- C/D: the literal error JSON (codes + full messages) and the post-refusal projection/intervention/file
  state.
- E: the ledger ordering table and the child transcripts, including the exact `hello` tool result.

**What is inference (clearly labelled as such):**
- "The GUI team list reads `workspace.json`" is my reading of the system's data model, not something I
  observed in a browser. The *raw fact* is only that the boot-created `team-root` is absent from
  `sessionIds` in every `workspace.json` snapshot I captured.
- The C caveat about a code-keyed consumer reporting "durable write failed" is an inference from the
  response shape, not an observed consumer.

**What is UNKNOWN (no probe here has an UNKNOWN verdict, but these were not measured):**
- Real browser / GUI rendering, refresh behaviour and team-list UI. **The real browser GUI was never
  opened; no statement in this report says "the GUI is fixed".** This machine has no `bsk`.
- Whether `member.create` in probe C would also refuse for a *different* member (only one template
  exists in the fixture).
- Whether the boot-seeded `team-root` absent-from-`workspace.json` observation is intended design or a
  defect — not adjudicated here, recorded only as raw bytes.

**Verdicts:** A PASS, B PASS, C PASS (caveat on refusal location/outer code), D PASS, E PASS.
**UNKNOWN list: empty.**

---

## Teardown

- Host process group killed after all probes; no `bin.ts web --port 13301` process remained.
- `port-after.txt`:
  - `portAfter=000`
  - `ss=EMPTY`
- Cookie jar (contained the session cookie) lived under `$DSH_HOME/.probe/` and was removed before the
  final check; no token was written into this evidence directory (log lines redacted).

## Notes / API-shape quirks encountered (not product failures, useful to the next tester)

- `session/list` requires `{"_request":{}}`; most other `/api` methods take `{"request":{…}}`
  (`session/events`, `session/state`, `session/prompt`); `agentPresets/*` take flat args.
- `/team-remote/*` takes `{"version":N,"params":{…}}`.
- `team.create` needs a **numeric** `blueprintRevision`; a string yields `INVALID_BLUEPRINT_REVISION`.
- `member.create` requires `payload.label` (non-empty) and a `requestToken`.
- `member.send` / `member.create` with `caller:{kind:"human",humanId:"probe"}` are refused by
  `TEAM_REMOTE_PRINCIPAL_INVALID` because the connection's bound root is `team-root`; the accepted
  human identity is the bound root (`"team-root"` or its root session id). The B probe therefore used
  `humanId:"team-root"`.
- The web-token cookie is invalidated across host restarts; a new `GET /?token=` login is required.
- The shipped trial profile boots `bootPhase: create-or-open` with `rootSessionId: team-root`
  (see `$DSH_HOME/profiles/web/cordis.patch.yml`), which is why `team-root` exists at 10:17:54 without
  any call of mine.
