---
name: team-leader-operations
description: Operate a DSH Agent Team as its Leader through the closed set of sixteen coordination team_* tools — list members/templates, inspect config, create member, delegate, follow up, collect, send message, report progress, request/resolve control, list pending controls, archive member, grant/revoke permission rules, run ONE one-shot permission-backed shell task — including requestToken discipline, sync vs async delegation, guard-blocked semantics, instance addressing, the ask → Officer review → Grant → one-shot execution approval flow, deny/escalate/handoff/Stop, and the durable fact and settlement locations. Use when you are the Leader of a bound team session (your session exposes team_* tools) and need to create members, delegate work, track results, coordinate with members, decide approval requests, move a member out of the active work set, or change a member's durable permission overlay — and when you must tell a member or the operator what the product will NOT promise.
---

# Team Leader Operations

The Leader is the only role that can create members, archive them, and grant or revoke
permission rules. This skill is the production behavior of the **sixteen coordination
tools** as registered on `vnext/a1-cut` — no other coordination tools exist and there is
no hidden side channel. They are **not** the whole `team_` namespace: the effect face
(files, shell, web, MCP) is the host's native tools, judged by the centre's admission
point and lane governance (§7). The retired plane's `team_grep` / `team_glob` /
`team_bash` tools no longer exist — do not promise them.

## 1. Preconditions and the two common arguments

- Your session exposes `team_*` (you are the Leader of a bound TeamSession). A plain chat
  session has none.
- Every call takes:
  - `rootSessionId` — the TeamSession root id this operation belongs to (max 255 chars);
  - `requestToken` — unique to THIS logical operation (non-empty, max 128 chars).
- `requestToken` discipline:
  - a fresh token for every new logical operation;
  - reuse the **exact same token** only to retry the **same** logical operation after a
    transient failure — same-token replay is how exactly-once admission and async resume
    work;
  - never reuse a token for a different operation (the token is also the control
    correlation and the work-unit identity).
- Addressing: member-targeting operations take the member **INSTANCE id**
  (`inst-…`). Labels and template ids are rejected by live resolution
  (`ACTION_ADDRESSING_REJECTED`) — resolve ids from `team_list_members` first.

## 2. The sixteen tools, as registered

| Tool | What it does | Required args (besides the two common) | Success status |
| --- | --- | --- | --- |
| `team_list_members` | every instance: template id, label, lifecycle state, bound child session id | — | `executed` |
| `team_list_templates` | templates of the bound blueprint (id, display name, context policy) | — | `executed` |
| `team_inspect_config` | ONE instance's effective policy (`effective`, `operationPermissions`, `policyState`, `requirement`, `recovery`) | `targetInstanceId` | `executed` |
| `team_create_member` | create a new instance from a template (no work yet) | `delegationTemplateId`, `label` | `executed` |
| `team_delegate` | create a member and delegate, OR delegate to an existing instance | exactly one of `delegationTemplateId` / `delegationInstanceId`, `label`, `prompt` | `executed` |
| `team_follow_up` | admit a follow-up unit on an existing instance (same bound child session kept) | `targetInstanceId`, `prompt` | `executed` |
| `team_collect` | durable state of admitted work units by request token | `requestTokens` (1..64) | `executed` |
| `team_send_message` | one message to an instance (relay policy mediates) | `recipientInstanceId`, `body` (≤8192) | `delivered` |
| `team_report_progress` | progress on one work subject | `instanceId`, `subject`, `progress` (`in-progress` \| `completed` \| `blocked`) | `progress-recorded` |
| `team_request_control` | ask for approval of one operation scope | `kind` (`leader-approval` \| `user-approval` \| `envelope-mutation`), `targetInstanceId`, `actionName` | `control-requested` |
| `team_resolve_control` | allow / deny / escalate / handoff ONE request | `requestId`, `decision` (`allow` \| `deny` \| `escalate` \| `handoff`) | `control-resolved` / `control-escalated` / `control-transferred` |
| `team_list_pending_control` | approvals visible to THIS caller (Leader: every open case at its current leg + pending legacy) | — (optional `limit` 1..100, default 50) | `pending-control-listed` |
| `team_archive_member` | quiesce then durably archive ONE instance (Leader-only) | `targetInstanceId` | `executed` |
| `team_grant_permission` | add durable instance permission rules (Leader-only) | `targetInstanceId`, `rules` | `permission-mutated` |
| `team_revoke_permission` | remove durable instance permission rules (Leader-only) | `targetInstanceId`, `rules` | `permission-mutated` |
| `team_shell_ask` | run ONE tool payload under a ONE-shot grant, on the CALLING Member's own governed shell; and list/read/kill the tasks that Member started | `action` (`run` \| `list` \| `read` \| `kill`); `run` also takes `tool` (closed: `bash`), `payload`, `scope` (`{locator, access}`), `reason` | `shell-task` |

Optional arguments you will actually use: `delegate`/`follow_up` take `async`,
`taskSummary`, `attachedContext`; `create_member`/`delegate` take `groupId`, `workspace`;
`send_message` takes `subject`; `request_control` takes `toolName`, `summary`;
`resolve_control` takes `note`; `report_progress` takes `summary`, `lastAction`,
`correlation`; `shell_task` takes `approvalCorrelation` (the allow it consumes, default
this call's `requestToken`), and `taskId` plus `offset`/`count` for `read`/`kill`; permission rules are `{operationClass, matcher: {kind: exact|subtree,
value} | {kind: exec, intent: {tool: bash|pwsh, command, workdir?, …}}, effect:
allow|ask|deny}` and are canonicalized server-side at the target's workspace.

Result shapes (closed):

- `executed` — `action`, `callerRole`, `targetInstanceId?`, `effect`, `requestToken`;
- `delivered` — delivery ids + `factSequence` / `deliveredSequence` (the durable receipt);
- `blocked` — `reason`, `requestId?`, `decisionSequence?` — the last-mile guard refused;
- `rejected` — `code` + `message` (typed runtime/control/messaging/activity/args error);
- one tool-specific status (`progress-recorded`, `control-requested`, `control-resolved`,
  `control-escalated`, `control-transferred`, `pending-control-listed`,
  `permission-mutated`);
- `shell-task` — `action`, `memberInstanceId`, `requestToken`, and one of `task` (`run`),
  `tasks` (`list`), `output` (`read`), `killed` (`kill`). A refused `run` is still
  `shell-task` with `task.ok: false` and a typed `code`.

## 3. Sync vs async delegation

- **Default is ASYNCHRONOUS.** With no `async` argument, `team_delegate` / `team_follow_up`
  return as soon as the durable admission commits: `workStatus: "admitted"`, `settled:
  false`, and **no member result**. Read the terminal result back with `team_collect`
  using the **same** request token you delegated with.
- `async: false` blocks until the unit settles and returns the member result in the
  response. Reserve it for work you know will not wait on an approval the Leader cannot
  resolve from inside a blocked turn.
- `team_collect` reports `running` until settlement (a crashed chain also reads
  `running`; a same-token re-delegate RESUMES the unit instead of admitting a second
  one) or a terminal `succeeded` / `failed` / `unavailable` served from the durable
  settlement fact.
- Re-delegating with a used token is the resume path, not a second work unit. A new unit
  needs a new token.

## 4. Guard-blocked semantics

Every instance-targeting work operation consults the **last-mile guard** for the exact
scope before the runtime is called (`team_delegate` instance form, `team_follow_up`,
`team_send_message`, `team_archive_member`, permission tools). A pending control request
for that scope returns:

```json
{ "status": "blocked", "toolName": "team_follow_up", "correlation": "<token>",
  "reason": "<guard reason>", "requestId": "ctl-…" }
```

What to do: **stop and resolve the request** (`team_list_pending_control` →
`team_resolve_control`), or pick genuinely different work. What NOT to do: retry with a
new token, rephrase the same operation to dodge the guard, or report the work as done.
`blocked` is not a transient error. Malformed targets (labels/template ids) never form a
guard scope and are rejected by addressing resolution instead.

## 5. The effect face — native tools, with one `team_*` exception

A governed member's file/shell/web work runs through the host's **native tools** — `read`,
`write`, `edit`, `grep`, `glob`, `bash`, `web_fetch`, `mcp__<server>__<tool>` — judged
before the body by the single centre (`admission.ts`), never by a `team_*` tool:

| call class | axis | governed by |
| --- | --- | --- |
| `read` `read_image` `grep` `glob` | `fs.read` | the member's compiled read lane (blueprint `memberIoCeilings` ∩ per-tool `toolBindings`) |
| `write` `edit` `delete_file` `move_file` `patch_text` | `fs.write` | compiled write lane |
| `web_fetch` / `mcp__…` | `net.fetch` | network lane (+ template `mcp` grant / server locator) |
| `bash` `pwsh` | `process.exec` | `toolBindings[].authorization` + `executionBoundary`; NOT a path lane |
| `skill` `todo_write` goals `subagent` `send_message` `interrupt_agent` | `host.service` | bound-call record only (preserved host capabilities) |

**Member shell runtime boundary.** A governed member's `bash` is a persistent shell,
but its runtime image binds only `bash` plus its loader/libc/libtinfo. Do not ask members
to run `ls`, `mkdir`, `date`, `cat`, `python3`, or other coreutils/Python/system
commands, and `/dev/null` is unavailable; widening read allow to `/usr` or `/lib` does
not change that, and `team_shell_ask` does not add binaries. Ask members to use
`read`/`write`/`edit` (managed writes create allowed missing parent directories) and
route computation through an approved external compute/MCP service or the human.

Lane outcomes: `allow` runs; `deny` is refused with `LANE_DENY` / `NETWORK_DENY` before
the body; `ask` raises a real durable Control request and waits (§6). A call with no
binding is refused (`ADMISSION_NO_BINDING`), never forwarded to a composition provider.
`grep` is judged on `fs.read`, not as a process; a shell's cwd never bounds what the
process opens.

**The one exception is `team_shell_ask`** (§6, last block): it is a `team_*` tool whose
body runs a shell, but it never *bypasses* the centre — it asks the SAME approval
authority for ONE scope, spends ONE durable allow, and then starts the payload as a task
on a fresh governed terminal of the calling Member. Everything in the table above still
holds for the payload, and nothing about it is a standing grant.

Two statements that must not be merged: **PTC** (`run_code`) is a product-scope
refusal, typed `ADMISSION_PTC_UNAVAILABLE`. **Per-call process `ask`** is contested
ground: the approved ruling (`SCOPE-subprocess-ask.md`) still says it is unsupported and
fail-closed, and the failure it measured is the *persistent* `bash`/PTY realm
(`NO_BACKEND` after a real allow, settlement `FAILED`). Round 141 measured the
*confined-subprocess* realm instead: a blueprint `toolBindings[].authorization: ask` on
`dsh.subprocess/bash` raised a real durable Control request, an `allow` ran the command
(execution fact `outcome: completed`, real stdout, exit 0) and a `deny` gave
`outcome: admission-refusal` with zero execution. Operate on that measurement: an `ask`
on the process face is a normal §6 case routed to the Officer/Leader, but never describe
it as a promised support contract — the ruling's blanket sentence has not been re-ruled.
The measured `NO_BACKEND` failure was repaired for the governed Member shell (issue #856:
the approved call runs in the persistent governed PTY), and the one-shot task lane below is
the tool-shaped answer to the same gap; neither fact re-rules the ruling, so keep the
description behavioural ("an ask is a real durable case, an allow runs it once") and never
promise an OS-level prompt.

## 6. Approval flow end to end

1. A member's out-of-lane call hits the centre's pre-execute stage. The lane says `ask`,
   so the centre records a **durable Control request** (`control-request-recorded` in the
   team ledger) and waits for a durable decision.
2. Routing: an ordinary tool ask opens an Alpha.6 case **only when** the Team's v5
   Blueprint enables `reviewRouting` AND the HOST opted into the review plane
   (`alpha6ReviewRouting: true`). The case's current leg is assigned to the Officer
   template. `whenOfficerUnavailable` chooses `hold` or `leader` for an Officer that
   **exists but is not currently usable** (archived/disposed with admission history).
   An Officer that was **never admitted** is different: the route is
   **unconditionally `hold`** (`officer-not-admitted`) and `whenOfficerUnavailable`
   does not apply — the router never reassigns a declared reviewer's authority to the
   Leader on its own. A hold is a NOTICE: it writes a durable `review-held` fact, tells
   the Leader, and grants/denies nothing. Without the host opt-in no Alpha.6 case opens
   at all (ordinary asks resolve as `leader-approval`), and the boot records the
   compatibility warning `REVIEW_ROUTING_INACTIVE` so the absence is visible.
   Leader-approval and envelope-mutation kinds resolve with the Leader or a human;
   `user-approval` resolves with the human only.
3. The Leader sees a model-visible notification `[team-control requestId=<id>]` (delivery
   is at-least-once, so a repeated notification is the same request) and/or lists the open
   cases with `team_list_pending_control`. An assigned Officer sees only its own legs.
   A routed-hold performs no wake and no decision; it emits `[team-review-hold
   requestId=<id>]` naming the typed hold code and the contributed case/leg, and the
   durable `review-held` ledger row keeps that after the turn ends.
   **Who may sign**: the request row's `reviewAuthority` is the authority FLOOR for the
   leg, not an instruction saying "the Leader must decide". An Officer that is woken is
   told in the wake text that the leg "is yours to decide", and
   `team_resolve_control` accepts its call (`assignedOfficer: true` is forwarded for a
   non-Leader caller). So on a delegated leg **either** the Officer **or** the Leader may
   decide — first decision wins. If you call after someone else already decided you get
   `CONTROL_REQUEST_DECIDED`; do not retry. **Since `0.3.0-trial.24`** the answer is on the
   same read you already use: the Leader's `team_list_pending_control` response carries
   `recentDecisions` (last `decisionHistoryLimit` = 10 durable decisions, newest last) with
   `decision`, `decider`, `decidedAt`, `decisionSequence` and — for case legs —
   `approvalCaseId`/`legOrdinal`. Cite those fields instead of guessing (the ledger page is
   not a Leader tool).
   **A handoff is a separate notice**: when the Officer gives the leg back, you receive
   `[team-control-transferred requestId=<id>] … handedOffBy / cause / reason /
   transferredAt … It is now YOURS to decide`. That is a NEW fact, not the creation
   notice (before the fix both rendered the same bytes). It can be **queued behind a long
   turn of yours** — so when you are waiting in `team_collect`, also poll
   `team_list_pending_control`; a leg you thought was the Officer's may already be yours.
   **Do not assume the Officer's wake carried enough**: two runs of the same build decided
   differently only because one wake rendered the ask's summary and the other carried
   just the `requestId`. If the Officer hands off citing "insufficient detail", that is
   correct escalation behaviour, and the leg is yours to decide on the facts you hold.
   **Since `0.3.0-trial.22` the wake text names the read that fills that gap**: it tells
   the assigned reviewer that `team_list_pending_control` is scoped to that reviewer and
   returns exactly those rows (requester, subject, tool, kind, `reviewAuthority`), and
   that `handoff` moves the wait to you, possibly a long one. The payload is still
   id-only, so treat a handoff as "the reviewer chose to hand over", not as evidence
   about the facts — and note the one thing the text still does **not** fix: a control notice
   can still queue behind your busy turn (R149-D1).
   **CORRECTION (`0.3.0-trial.24`, R149-D2)**: the older sentence here said
   `team_list_pending_control` "does not project the decider" — that is no longer true and
   was measurably wrong on `.24`. The Leader view now returns `recentDecisions`; the
   assigned-Officer view deliberately does not (A6-PR5 scope). If another agent or an
   older note tells you the decider is unavailable, verify with one read before believing it.
4. `team_resolve_control`:
   - `allow` — records `control-decision-recorded` allow; authorizes that EXACT scope
     **exactly once**. The centre mints a one-shot grant that the last-mile guard spends
     immediately before the body; a recompiled policy between approval and body refuses at
     the spend. There is no standing grant.
   - `deny` — terminal refusal. The scope can never execute through that decision; record
     a `note` so the deny is reviewable.
   - `escalate` — closes THIS leg as deny(reason `escalated`) and passes the case up the
     closed successor ladder; the escalating reviewer can no longer act on it.
   - `handoff` — transfers the current Leader leg to the Leader (the former Officer loses
     signing authority for that case).
5. **Stop** is the operator's interrupt, not a team tool (there is no `team_stop`). A
   cancelled call refuses `ADMISSION_STOPPED` before its body; an in-flight execution is
   aborted and the settlement records the stop phases (`stops[]`, terminal `CANCELLED`); a
   waiting approval is durably **abandoned** (`control-request-abandoned`) and can never
   later become an allow. A Stop is not a rollback: already-executed effects stand.
6. Abandoned requests are deliberately absent from `team_list_pending_control`. Find them
   by id on the ledger page and re-issue the ask; do not try to resolve one.

**A Member can use `team_shell_ask` to run one approved command.** First use
`team_request_control` with `toolName: "team_shell_ask"`, `tool: "bash"`, the exact payload
and the requested scope. After approval, pass the request token as `approvalCorrelation`
to `team_shell_ask` with the same tool, payload and scope. This spends that approval once.

- Who: only a **Member instance** may call it (`TEAM_TOOL_SHELL_TASK_NOT_MEMBER`
  otherwise — a Leader or human has no governed Member shell to start a task on). It is
  in the blueprint's `capabilities.teamTools` like any other team tool, so a template that
  does not list it cannot call it.
- The shape of the request: `action: "run"` + `tool` (closed to `bash` in this slice) +
  `payload` (the exact tool payload, `{command, run_in_background?, timeoutMs?,
  workdir?}`) + `scope: {locator, access}` + `reason`. That is exactly
  "tool name + tool payload + the one-shot scope + why", which is what the approval
  authority is shown.
- **The name on the ask is the member's own choice, and the run spends THAT row**: the
  guard matches a durable allow by its FULL scope identity, so the `actionName` /
  `toolName` a member writes in `team_request_control` are the ones the run must
  present. `team_shell_ask` therefore resolves the request row named by
  `approvalCorrelation` (default: this call's `requestToken`) and consumes it verbatim —
  it does not synthesize its own scope. Exactly ZERO rows for that correlation fall
  back to defaults and the authority's own verdict decides (`APPROVAL_DENIED` /
  `APPROVAL_SCOPE_MISMATCH`); a plain "there is an allow somewhere" is never enough.
  Two or more rows under one correlation is `APPROVAL_SCOPE_AMBIGUOUS` (the report
  cannot say which row was allowed), and a durable read that faults is
  `APPROVAL_SCOPE_UNREADABLE` — both refuse before anything is spawned, because a
  default scope carries no fingerprint and the guard would treat it as a match for
  ANY resource.
- The lane must already say `ask` at that `locator`: an authored `deny` cannot be
  widened (`APPROVAL_CANNOT_WIDEN`); an authored `allow` needs no one-shot grant, so
  this tool REFUSES it (`APPROVAL_NOT_ASKED`) and the member should just use its plain
  `bash`; and a CHILD of an ask rule is refused (`APPROVAL_SCOPE_UNBOUND`) because
  granting it would silently widen the whole subtree. A `write` locator must be an
  EXISTING DIRECTORY (`SHELL_TASK_LOCATOR_NOT_A_ROOT` otherwise) — the OS profile has
  exactly one writable root, so single-file write precision belongs to the fs tools.
- **Default is asynchronous**: the call returns as soon as the terminal accepted the
  command (`task.ok: true`, `taskId`, `sessionId`, `cwd`, `mode`), and the payload's
  output is read later with `action: "read"`. There is no `async: false` on this tool —
  a long command must not hold the caller's turn.
- **Completion is the command's own END marker, never "the shell looks idle"**: the
  runner wraps the payload so the shell itself prints an END line carrying `$?`, and a
  task settles ONLY when that line arrives. A silent foreground `sleep 300` reads exactly
  like a prompt, so the PTY's idle signal is not evidence of anything; a task reported
  `running` really is running, and `payload.run_in_background` no longer changes
  settlement (both shapes end at the same marker). Round-162 live fact: the pre-fix
  runner reported a 5-minute `sleep` as `completed` in 3.2 s.
- **A caller's `kill` owns the final status**: the task ends `killed` — never `failed` —
  and carries no `exitStatus`, because the exit code of our own SIGINT is not the
  command's outcome. `kill` on an already-settled task answers `killed: false`.
- **One allow, one call**: the approval authority consumes ONE durable allow named by
  `approvalCorrelation` (default: this call's `requestToken`); a replay of a consumed
  allow is `APPROVAL_ALREADY_CONSUMED`, and nothing about the run becomes durable policy.
- **A separate terminal per run**: the payload runs on its OWN task shell with the granted
  locator as its working directory, never on the caller's resident shell. So a background
  task keeps running while the caller goes on using its own shell, and a payload
  `workdir` outside the granted root is refused. `action: "list"` / `"read"` / `"kill"`
  are scoped to the CALLER's own instance — a member can see and terminate its long tasks
  and nobody else's. `list` / `read` / `kill` take NO scope and consume NO allow: only
  `run` spends one.
- Refusals are typed and never fall back to an ungoverned shell: `SHELL_TASK_*` from the
  task lane, `APPROVAL_*` from the approval lane. `team_shell_ask` executes nothing when
  it refuses.

## 7. Durable observation points (where facts live)

| What | Where |
| --- | --- |
| Control requests / decisions / consumption, work units, lifecycle facts, permission overlays, blueprint registry | the team ledger in the storage domain — `$DSH_HOME/storages/team_domain.json` `tables.ledger`; read over RPC with `team.getLedgerPage` (`afterSequence`, `limit`) |
| Member admission facts (one record per controlled call, allows included) | `$DSH_HOME/centre/<capability>.host-surface.facts.jsonl` |
| Execution settlements (outcome, dispatch, `stops[]`) | `$DSH_HOME/centre/settlement/host-surface/<capability>/<executionId>.settlement.json` |
| Guard consultations | `$DSH_HOME/a5sf-evidence/consult.jsonl` |
| Member / session lifecycle rows | `$DSH_HOME/storages/team_domain.json` `tables.member_instances` |

The paths above hold only for a **governed** row (`centreStatePath` configured). An
ungoverned member produces no admission fact and no settlement — an empty centre
directory is evidence of ungoverned, never evidence of "nothing happened".

## 8. Instance addressing and permission overlays

- `team_inspect_config` is the per-member source of truth: `operationPermissions` is the
  ACTUAL static parameter-aware policy, `policyState` the committed state,
  `requirement` the durable compatibility/consent facts.
- `team_grant_permission` / `team_revoke_permission` are **Leader-only** and write a
  durable per-instance overlay (they are a permission surface, not a temporary bypass).
  They are rejected before any effect for a member caller
  (`TEAM_TOOL_PERMISSION_NOT_LEADER`) and when the host has no governance mutation port
  (`TEAM_TOOL_PERMISSION_UNWIRED`). File paths canonicalize at the target's effective
  workspace; an exec rule must arrive as a closed structured intent and becomes the exact
  execution fingerprint. A replay of an equal rule set commits nothing (`changed: false`).
- `team_archive_member` quiesces first: new admission closes, the member's next tool
  boundary refuses `LIFECYCLE_ADMISSION_CLOSED`, resident descendants drain, and the
  durable ARCHIVE (or SETTLE→ARCHIVE for a running member) commits. A pending control
  request blocks it (`blocked`). Archived members take no new work until restored.

## 9. What the Leader must NOT promise

- **PTC / `run_code`** — not available this generation; refused typed, no worker starts.
- **Per-call process approval** — an `ask` on the process face IS a real durable Control
  request this generation (blueprint `toolBindings[].authorization: ask`): it routes per
  §6, `allow` runs the command **once**, `deny` is terminal with zero execution
  (round-141 live facts: `allow` → execution `completed`; `deny` → `admission-refusal`).
  Do NOT promise the host's own per-call OS prompt, and do NOT repeat a "no process is
  ever created" guarantee — the approved ruling's fail-closed measurement is the
  persistent-PTY realm, not the confined subprocess realm.
- **Effect-face tools inside the sixteen** — `team_grep` / `team_glob` / `team_bash` do
  not exist, so do not tell a member to call them. The only `team_*` tool that runs a
  shell is `team_shell_ask`, and it is not `team_bash`: it never grants a shell session,
  only ONE allow for ONE payload on a task terminal it owns.
- **A one-shot task is not a standing shell** — approving a `team_shell_ask` run
  authorizes that ONE command on that ONE task terminal. It does not put the member's
  resident shell in an allow state, does not cover a second command, and does not survive
  as a rule; a member that needs more asks again with a new scope.
- **The task terminal is not the member's shell** — a background task keeps running while
  the member's own shell is used, and killing the task (`action: "kill"`) is not a Stop of
  the Member. Effects already executed by the task stand.
- **A quiet task is not a finished task** — the task settles on its own END marker, so do
  not tell a user "it's done" from `read` showing no new output, from a prompt-shaped
  terminal, or from `run_in_background: true`. Check `status` on `list`, or wait for
  `completed` / `failed` with an `exitStatus`. A killed task has no `exitStatus` by
  design — report `killed`, not an exit code.
- **Ungoverned rows as protected** — without `centreStatePath` a member runs the host's
  own permission model, `uteProtected=false`, and produces no admission fact or
  settlement. Never report such a member as governed.
- **Standing approvals** — an allow is one scope, one execution. A repeated operation
  needs a repeated decision. This holds for `team_shell_ask` too: the consumed allow is
  spent by the run and cannot be replayed.
- **Officer review depends on the install layer** — creating a v5 team provisions the
  authored Officer instance, but the review plane exists only when the host was launched
  with `alpha6ReviewRouting: true` and an absolute wake-intent path. The shipped
  `docs/trial/install-trial-profile.sh` writes that opt-in (it prints
  `ALPHA6-OPT-IN: present …`), so on the shipped trial profile an in-lane `ask` does reach
  the Officer; on an install layer without it, ordinary asks are Leader approvals and the
  boot warning `REVIEW_ROUTING_INACTIVE` records why. Also check that the blueprint's
  bound document actually carries the ask lane — since trial revision 2 that is
  `toolBindings[]` (`authorization: ask` on `dsh.subprocess/bash` + a
  `confined-subprocess` boundary), NOT an fs `write.ask` directory: an IO-lane ask makes
  the compiled OS profile uncompilable, so losing the warning does not apply here. With no
  ask lane at all the call is `LANE_DENY` / `ADMISSION_NO_BINDING` before any case exists.
  Do not promise Officer review from the Officer row alone.
- **The wake grants no authority** — false. The durable `reviewAuthority` is a floor, the
  wake text assigns the leg to the reviewing Officer, and `team_resolve_control` accepts
  the Officer's decision. Do not tell a user that "the Officer can only look, not sign",
  and do not explain a Leader-made decision that way: if the Leader decided first, the
  Officer's later call is refused `CONTROL_REQUEST_DECIDED`, which is ordering, not
  permission.
- **That the Officer saw everything you saw** — false in general. The wake payload can be
  minimal (only `requestId`), so an Officer handoff may mean "nothing judgeable was
  delivered", not "this is a Leader-only decision". Since `.22` the wake text points the
  reviewer at `team_list_pending_control` as its own scoped read — but the payload is
  unchanged, so do not claim the wake itself now carries the case.
- **A hold is not a decision** — never report `officer-not-admitted`, `officer-ambiguous`,
  `officer-availability-unconfirmed`, `config-invalid` or `leader-unavailable` as an
  approval, a denial or a grant. The request stays pending until a real decision.
- **Stop as undo** — a Stop fences future calls; effects already executed stand.
