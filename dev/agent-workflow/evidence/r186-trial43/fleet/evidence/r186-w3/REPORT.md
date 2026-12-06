# r186-w3 — WORLD-AGENT REPORT (trial tag `v0.3.0-trial.43`, host rc.5)

- World: `r186-w3`
- Host: DSH `0.2.2-rc.5` (rc.5)
- Port: `13303` (my own world only)
- Plugin: `dsh-agent-team@0.3.0-trial.43` (clean install from tag `v0.3.0-trial.43`)
- DSH_HOME: `.../worktrees/vnext-a1-cut/tests/homes/r186-w3`
- Boot: `setsid`-equivalent isolated boot of `.artifacts/r169/boot-r186-w3.sh`, logs `host-1.log` (first boot) and `host-2.log` (restart for A.7). Tokens redacted in every evidence file.
- Teardown: `portAfter=000`, `ss=EMPTY` (`port-after.txt`).
- Real browser GUI: **never opened** (`bsk` is unavailable on this machine). All statements below come from HTTP response bytes, on-disk JSON, and host console text only.

## How a request was made

`POST /api/<method>` body `{"type":"client-request","rpcId":"…","method":"<m>","payload":{"args":<args>}}`;
`POST /team-remote/<method>` body `{"payload":{"version":N,"params":{…}}}`. Session-scoped reads use
`{"request":{"address":{…}}}` (the `_request`/`address` top-level forms are rejected by the typert gateway).
Discovery errors and accepted shapes are kept in the raw files. Auth cookie came from
`GET /?token=…`; the token itself is redacted everywhere and was never printed.

The fixture files were copied verbatim from `/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/`
into `$DSH_HOME/blueprints/`; they were not edited. `catalog.list` rescans the directory, no reboot needed.

---

## A. New team attribution + visibility after refresh — **PASS**

Evidence: `A-workspace-before.json`, `A-create.json`, `A-workspace-after-create.json`,
`A-listroots-before-restart.json`, `A-events-before-restart.json`, `A-workspace-after-restart.json`,
`A-listroots-after-restart.json`, `A-events-after-restart.json`, `host-2.log`.

1. Baseline `workspace.json`: one workspace
   `8d5ae6b1-dc2c-4fda-817f-15a6334952a1`, path `…/r186-w3/trial-workspace`, `sessionIds: []`
   (`A-workspace-before.json`).
2. Client-minted root (no `session/create`): `session-391d0ed4-c9fe-4677-8aaf-7cf3c7832758`.
3. `team.create` v2 with `workspace = <registered path>`, `trial-team` rev 4 → raw `A-create.json`:
   `"ok":true`, `value.data.path:"fresh-root"`, `durable.wrote:true`,
   `durable.teamSession.defaultWorkspace:"…/trial-workspace"`.
4. **Immediately** after the call, `workspace.json` contains the new root
   (`A-workspace-after-create.json`): `"sessionIds": ["session-391d0ed4-c9fe-4677-8aaf-7cf3c7832758", "session-"]`
   (the extra `"session-"` entry is from my own earlier malformed call, see Notes).
5. `team.listRoots` v3 (`A-listroots-before-restart.json`): root present,
   `"defaultWorkspace":"…/trial-workspace"`, `"live":true`, `"memberCount":1`.
   NOTE: there is no top-level `defaultWorkspace` in the payload (`data` keys = `["roots"]`); the attribute
   exists per root. That is the reading used for PASS.
6. `session/events` (`A-events-before-restart.json`): readable, `cursor:2`, 3 records
   `permission/preset`, `sandbox/mode`, `approval/policy`.
7. Host restarted (process group killed, booted again, fresh token/cookie). Host console
   (`host-2.log`) shows `[dsh-agent-team] ISSUE #826: revived durable Team root
   'session-391d0ed4-c9fe-4677-8aaf-7cf3c7832758' in-process`. After restart:
   - `workspace.json` still contains the root (`A-workspace-after-restart.json`),
   - `listRoots` still lists it with the same `defaultWorkspace`, `live:true`
     (`A-listroots-after-restart.json`),
   - `session/events` still readable: 4 records, including `session/end-seed`
     (`A-events-after-restart.json`).

All four PASS conditions of A held with raw bytes.

## B. A RUNNING member sees "my execution was approved" (M1) — **PASS**

Evidence: `B-member-create.json`, `B-send-long.json`, `B-mutate-idle.json`, `B-mutate-1.json`,
`B-intervention-list-2.json`, `B-intervention-act.json`, `B-mutate-2.json`,
`B-session-list-at-change.json`, `B-events-subagent-address.json`,
`B-events-worker-after-change.json`, `B-events-worker-final.json`, `B-notice.txt`.

- Worker `member.create` v9 (human principal = root id) → `inst-05q658u02dvw`,
  child session `session-team-child-d4f033cdf3f116b8432038bbf9760294` (`B-member-create.json`).
- A 300-word essay turn ran; then a `sleep 90` bash turn was sent. `session/list` showed
  `running:true` for the child at `2026-12-06T10:29:05Z`.
- `override.mutatePermission` v7 (grant_instance, bash `echo probe`, human actor):
  first response `{"changed":false,"reason":"mutation-proposal-pending"}` (`B-mutate-1.json`).
  `intervention.list` v8 returned an `approval` case `int-case-1990k7k02vkaml12m9fpm1eu`,
  `carrierKind:"envelope-mutation"`. `intervention.act` with `action:"allow"` returned
  `{"outcome":"decided"}` (`B-intervention-act.json`); note the field is `note`, not `reason`
  (the `reason` form is rejected as unknown field).
- Same mutation re-sent → **`{"changed":true}`** (`B-mutate-2.json`), at `2026-12-06T10:29:35Z`.
- At that instant `session/list` recorded `running:true` for the worker child
  (`B-session-list-at-change.json`).
- Worker records contain the notice twice:
  - `seq=30 type=agent/inbox/spliced data.target="next-step"`:
    `[team-perm-changed team=session-391d0ed4-… instance=inst-05q658u02dvw generation=1]`,
    `mutationId: fdb585fe-12e9-4a5a-ba74-5cd2ab91981e`, `changedAt: 2026-12-06T10:29:35.288Z`,
    `reason: probe B`, `ruleCount: 1`, plus the "AWARENESS ONLY" caveat (`B-notice.txt`).
  - `seq=35 type=user/message` with the same text (arrived at `10:30:45.940Z`, after its busy turn),
    and `seq=37` assistant message acknowledging it.
- The subagent address form `{"kind":"subagent","parentSessionId":…,"childSessionId":…,"mode":"continuable"}`
  is refused with `subagent/unauthorized` (`B-events-subagent-address.json`); the brief's fallback
  `{"kind":"session","sessionId":<child>}` works.

PASS: `changed:true` while `running:true`, and the worker's own record contains `[team-perm-changed`.

## C. ask lane the ceiling also allows (Fix A) — **PASS** (readable typed rejection at member creation)

Evidence: `C-catalog-get.json`, `C-create.json`, `C03-member-create.json`,
`C-intervention-list.json`, `C-projection.json`, `C-work-report-exists.txt`.

- `catalog.get` for `r186.ask.unenforceable` rev 1 → **200 with content** (load succeeds, as expected;
  `C-catalog-get.json`).
- `team.create` v2 for that blueprint → `"ok":true`, `wrote:true` (`C-create.json`). This is the expected
  half only: the governed realm is compiled at member creation.
- `member.create` v9 (worker) on that root → **rejected** (`C03-member-create.json`):
  - outer `error.code = "TEAM_RUNTIME_DURABLE_WRITE_FAILED"`,
  - cause message: `activation: child-session creation failed for member 'inst-0ey4sam1ggqx':
    TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares
    capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound
    blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same
    operation without asking. … Authoring fix: move the hold into the lane the admission plane reads —
    add '/work/report.md' to memberIoCeilings[0].io.write.ask … or remove the ask rule …`,
  - `details.cause.details.providerCode = "ACTIVATION_CHILD_SESSION_CREATION_FAILED"`.
- No approval case appeared (`C-intervention-list.json`: `items: []`); `/work/report.md` does **not**
  exist (`C-work-report-exists.txt`: `ABSENT`). No silent grant.
- Code-path note (not a FAIL): the outer envelope code is `TEAM_RUNTIME_DURABLE_WRITE_FAILED`, not the
  anticipated `TEAM_RUNTIME_COMPATIBILITY_BLOCKED`; the install code `MEMBER_ASK_UNENFORCEABLE` is present
  in the message and the message names template, tool, path, cause and fix. The `DURABLE_WRITE_FAILED`
  label is semantically misleading for an authoring error, but the rejection is readable and typed, which
  is the Fix A behaviour under test.

## D. ask lane but envelope lacks `request-control` (Fix B) — **PASS**

Evidence: `D-catalog-list.json`, `D-catalog-get.json`, `D-team-create.json`.

- `catalog.list` includes `r186.ask.without.control` (`D-catalog-list.json`).
- `catalog.get` rev 1 → rejected (`D-catalog-get.json`):
  `error.code = "TEAM_BLUEPRINT_SOURCE_INVALID"`,
  `details.cause.details.code = "MEMBER_ASK_WITHOUT_CONTROL"`, `askTools:["write"]`,
  `sourceName:"D-ask-without-control.yaml"`; the message explicitly names `request-control` and the fix
  ("add 'request-control' to memberEnvelopes for 'worker' …").
- `team.create` on the same id → the **same** `TEAM_BLUEPRINT_SOURCE_INVALID` /
  `MEMBER_ASK_WITHOUT_CONTROL` rejection (`D-team-create.json`); not `internal-error`.

## E. Existing real flow regression — **PASS**

Evidence: `E-team-create.json`, `E-projection-initial.json`, `E-leader-send.json`,
`E-projection-final.json`, `E-session-list.json`, `E-events-root.json`,
`E-events-session-team-child-834c829d44640312ad87e8998268c708.json`,
`E-events-session-team-child-e8b4e79e5b22d38f0ff3fd058df88156.json`,
`E-agentpresets-list.json`, `E-agentpresets-read-team-standard.json`,
`E-agentpresets-read-team-cordis.json`.

Fresh `trial-team` rev 4 root `session-6d09369b-2b8d-4294-8e24-f0c43b39b30c`; a human message drove the
Leader, which used `team_create_member` (worker `inst-0t8bs1t1b8aw`) and `team_delegate`
(`echo hello ;`). Ordered facts (epoch-ms from the session records):

| # | fact | time (UTC) | raw location |
|---|---|---|---|
| 1 | worker `bash` tool/call `echo hello ;` | 10:31:53.815 | worker events seq 20 |
| 2 | control request `ctrl-07iuq4v0v9roek0dws5w91vu` (wake to Officer `inst-059r0m513b45`) | 10:31:53.955 | officer events seq 3 (`[team-review-wake …]`) |
| 3 | Officer reads the case (`team_list_pending_control`) and calls `team_resolve_control allow` | 10:31:58.356 | officer events seq 16/22 |
| 4 | decision recorded `allow`, `decider inst-059r0m513b45`, `decisionSequence 25`, `decidedAt 10:31:58.410` | 10:31:58.410 | leader tool result `recentDecisions` |
| 5 | worker bash result `hello\n[Command finished with exit code 0]` | 10:31:58.749 | worker events seq 21 |
| 6 | Leader `team_collect` → `status:"succeeded"`, `settledSequence:27`, memberResult body contains `stdout (exact): hello` | 10:32:00.923 | root events seq 55 |

The bash result appears **after** the allow decision (58.749 > 58.410), and the tool call was held
~4.9 s between 53.815 and 58.749 — i.e. execution really waited for the control decision. (The worker's
own prose "no tool call was blocked or held" is the model's inference and is contradicted by the timestamps.)
Final projection: `pendingControlCount:0`, ledger `byCategory.control:4`, no `PREPARED` and no `CREATED`
string anywhere in the projection (`E-projection-final.json`); the Leader's
`team_list_pending_control` at 10:32:01 returned no open cases (root events seq 61,
`E-events-root.json`).

`agentPresets/list` contains `team-standard` (order 60) and `team-cordis` (order 61); `agentPresets/read`
returns real content for both (5489 and 5376 bytes, 100/97 lines, real plugin rows such as `tool-bash`),
not empty shells (`E-agentpresets-*.json`).

## F. Honesty self-check

**Seen (raw bytes):** every verdict above is backed by an HTTP response file, a workspace/durable JSON
snapshot, or a host-log line listed in the section. Timestamps for the control chain come from the
persisted session records; the mutation notice text is quoted from `B-notice.txt`.

**Inferred:** (i) that the `[team-perm-changed]` splice at `seq=30 / target=next-step` is the mechanism by
which the busy worker later receives the `user/message` at `seq=35` — the two records are byte-identical
and the ordering is consistent, but I did not instrument the delivery code; (ii) that the pre-existing
`team-root` durable root (created `10:17:46Z`, defaultWorkspace `…/trial-workspace`) came from an earlier
pre-handoff probe, because it is absent from `workspace.json.sessionIds` at baseline and was not created by
any call of mine; (iii) `DURABLE_WRITE_FAILED` is an internal wrapping of the install error, inferred from
the nested cause.

**UNKNOWN / not observable:** the GUI renders nothing here — no browser was opened, so no claim is made
about visual behaviour ("GUI fixed" is **not** claimed). `session/state` was not used because its typert
descriptor rejected both shapes I tried; the running value was taken from `session/list` at the same
instant, which is the brief's allowed `session/wait`-class observation. The C fixture's outer code differs
from both codes named in the brief; recorded verbatim above rather than reinterpreted.

**Notes (other raw observations):**
- Public blueprint catalog rescans `$DSH_HOME/blueprints` on each `catalog.list`; copying the fixtures did
  not need a reboot.
- `team.create` accepted a literal malformed `rootSessionId` `"session-"` on my first attempt (my `uuidgen`
  was missing). The effects are visible in `A-workspace-*` and `A-listroots-*` (`"session-"` root, `live:true`);
  that raw create response was not retained, so no verdict rests on it, but the lack of root-id format
  validation is worth a look.
- After restart the host printed `UTE2-WRITER-LOCK reclaimed previousPid=…` twice per boot; benign here.
- The host never logged an error/exception line in boot 2 apart from the informational writer-lock reclaims.

## Teardown

```
portAfter=000
ss=EMPTY
```
`curl http://127.0.0.1:13303/` → exit 28 (connection refused/timeout after the listener was gone),
recorded in `port-after.txt` at `2026-12-06T10:38:18Z`. No `bin.ts web`/13303 process remains.
