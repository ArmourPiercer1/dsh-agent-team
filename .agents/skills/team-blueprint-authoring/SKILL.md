---
name: team-blueprint-authoring
description: Author a DSH Agent Team blueprint (a saved-source YAML document) and pre-flight it before creating a team — one complete schemaVersion 5 example (the recommended version) with the closed field sets, exactly one LeaderTemplate plus MemberTemplates, the capabilities block (teamTools / builtinToolDeny / skills / mcp / permissions with allow-ask-deny lanes, exact-subtree-any resources, shell-class rules), the v4-introduced memberIoCeilings and toolBindings I/O families inherited by v5, v5 reviewRouting, mutation envelopes, policyStates, quotas and the two authority documents, plus the deltas for authoring a legacy v3/v4 document, the draft-file convention and the static/live pre-flight commands. Use when asked to create, modify, review or validate a team blueprint or a new team design, or when a blueprint is refused and you need the exact rule it broke.
---

# Team Blueprint Authoring & Pre-flight

A **TeamBlueprint** is one YAML frontmatter document (no markdown body). A saved
source is listed by identity `(blueprintId, revision)`; resolving it binds a frozen
snapshot into a TeamSession. Validation is **strong and all-or-nothing**: any single
violation refuses the whole document with a typed code (`MALFORMED_DTO`,
`SCHEMA_VERSION_UNSUPPORTED`, `MIGRATION_REQUIRED`).

This skill describes the product on `vnext/a1-cut` **after the A1 retirement**: the
old tool plane, family kernels, confined shadows and the effect-face `team_grep` /
`team_glob` / `team_bash` tools are gone. Member I/O is judged by the **single
centre** at the native dispatch seam (see §7), compiled from the v4-introduced
`memberIoCeilings` / `toolBindings` families below (v5 inherits both). Do not author
against removed planes.

**Versions.** The one current answer — which version to write, what each version adds,
who accepts it and what it does at runtime — lives in
[`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md). This skill does
not restate that table. **Recommended version for new documents: `5`.**

## 1. Where a blueprint lives, and the draft convention

Three authorities, in order:

1. the per-team **bound snapshot** (durable; an existing team always runs the revision
   frozen at creation — saving a new revision does **not** rebind it);
2. the **saved sources** of the host row's `blueprintDir` (absolute, or relative to the
   host process cwd). Absent `blueprintDir` = no filesystem catalog: only the inline
   `blueprintSource` anchor resolves;
3. the inline bootstrap anchor (`blueprintSource` row config).

Saved-source rules (`packages/domain/blueprint/src/catalog.ts`):

- candidates are `*.yaml` / `*.yml` regular files; one file = one `(blueprintId, revision)`;
- `*.draft.yaml` / `*.draft.yml` are **ignored** by the index — the staging surface;
- the index is **stateless**: every catalog query rescans the directory (no watcher, no
  cache). A file added after boot is visible on the next `catalog.list`;
- a filename with path separators is rejected (traversal fence).

Draft loop (`docs/blueprint-authoring.md`, `scripts/blueprint-authoring.mjs`):

```text
node scripts/blueprint-authoring.mjs stage <blueprintId> [--dir <blueprintDir>]      # writes *.draft.yaml, NO validation
$EDITOR <blueprintDir>/<blueprintId>.draft.yaml
node scripts/blueprint-authoring.mjs validate-save <draft> [--dir <blueprintDir>]    # INSPECTOR ONLY (see §8)
```

`validate-save` runs the **format inspector** (identity-level structure), extracts
`{schemaVersion, blueprintId, revision}` and atomically writes
`<blueprintDir>/<blueprintId>.yaml`. It deliberately does **not** run the strong parser:
a document it accepts can still be refused at resolution. Use §8's
`blueprint-validate` for the strong static check.

## 2. Document anatomy — the closed top-level sets

Every field set is closed: an unknown key is `MALFORMED_DTO`. The production entry
accepts versions **`3`, `4`, `5`** (`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS`,
`schema.ts`), each as a complete document on its own.

**Version law:** one document declares exactly one `schemaVersion`; the grammars are
nested supersets (v5 ⊃ v4 ⊃ v3), not parallel dialects — a version never "coexists"
with another, and a document is never upgraded in place (author a new revision).
The single source of truth for versions — the table, runtime consequences and example
files — is [`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md); do not
write a second table. Deltas for legacy documents are in §6.1.

Base top-level fields (the v3 face, unchanged at v4/v5):

```text
schemaVersion blueprintId revision displayName description leader members requirements
teamEnvelope memberEnvelopes permissionMutationEnvelope policyStates quotas capabilityPolicy
metadata                        # + teamRequirements (v2)  + teamHardEnvelope (v3)
```

| block | closed fields | notes |
| --- | --- | --- |
| `leader` / `members[]` | `templateId displayName description persona modelPreference contextPolicy capabilities` | `leader` is exactly ONE complete LeaderTemplate; `members` is 0..N; `templateId` unique |
| `capabilities` | `teamTools builtinToolDeny skills mcp permissions` | all four of the first four are REQUIRED when the block is present; `permissions` optional |
| `requirements` / `teamRequirements[]` | v1 `{domain,name,optional}` / v2 `{requirementId,type,subjects,complete}` | declares capability needs, not grants |
| `teamEnvelope` / `memberEnvelopes[]` | `allow deny` (token arrays) | mutation-operation tokens, see §5 |
| `permissionMutationEnvelope` / `teamHardEnvelope` | `rules[]` of `{operationClass, matcher, maximumEffect}` | both `{rules: []}` = the honest zero; both REQUIRED at v3+ |
| `policyStates[]` | `id description fields` | `fields` references blueprint-owned top-level names only |
| `quotas` | `team`, `members`, each `{maxInstances,maxConcurrent}` | creation-time ceiling |
| `toolBindings[]` | `owner name authorization io execution` | v4-introduced; inherited unchanged by v5; per-tool authority |
| `memberIoCeilings[]` | `templateId io` | v4-introduced; inherited unchanged by v5; one row per template, a duplicate is refused |
| `reviewRouting` | `enabled officerTemplateId ordinaryToolApprovals whenOfficerUnavailable` | **v5 only**; `enabled` is literal `true`; `officerTemplateId` must name a MemberTemplate; default must be `officer`; `whenOfficerUnavailable` is `hold` or `leader` |
| `metadata` | string→string | interpretation only, never authority |

## 3. `capabilities` — the declared operation policy

Absent `capabilities` = legacy mode (rc.1 behavior, everything inherited): that template gets the
full team tool catalog — the sixteen `team_*` tools — with no builtin deny, no skill or MCP
narrowing and no permission rules. Declaring the block is what narrows a member's surface; an
empty-looking declaration is still a declaration, so write the four required sub-blocks when you
mean "nothing extra".

- `teamTools`: `{kind: allow, items: [team_* ...]}` or `{kind: deny}`. The items are the
  sixteen coordination tools (§9); a member only gets the ones it lists. `team_shell_task`
  is the one to grant when a Worker may need a single out-of-lane command: it asks the
  approval authority for ONE scope, spends ONE durable allow, and runs the payload on a
  task terminal of its own — so the grant must correspond to an authored `ask` locator on
  the process face (§4), and granting the tool never widens a lane by itself. The tool is
  ASYNC by default and settles on the command's own END marker (a silent long command
  stays `running`; `payload.run_in_background` does not change that), so it never holds
  the member's turn and never reports a quiet shell as finished.
- `builtinToolDeny`: exact built-in tool names (`[]` is legal). No trimming and no case
  folding: whitespace, control characters and bidi/zero-width code points are refused at
  parse, because a typo would deny nothing. Each name must ALSO be in the denyable surface
  of the profile that will run the team: the global tools plus the agent's inherited
  (preset) tools. `intent.probe` refuses an un-denyable name with a `BLOCKED_FATAL` result
  carrying `TOOL_DENY_UNKNOWN_NAME` and the reason (`preset/agent-scope tool: not denyable
  here` or `not loaded in this profile`); `validate-save --tool-surface <names>` applies the
  same check, and without an observed surface a non-empty list is refused with
  `TOOL_DENY_SURFACE_UNAVAILABLE`. A live boot DEGRADES instead of dying: the un-denyable
  names are dropped and recorded as `bootWarnings` on the compatibility row. The safe
  authoring default is `builtinToolDeny: []`; add only names your target profile loads
  (agent-scope tools such as `subagent`/`send_message` are never denyable here).
- `skills` / `mcp`: `{kind: allow, items: [...]}` or `{kind: deny}`. `mcp` names servers;
  with a governed realm an MCP tool is additionally judged on the `net.fetch` axis with
  the server as locator (§7).
- `permissions`: `{default: ask|deny, allow: [], ask: [], deny: []}`. `allow` is NOT a
  legal default (it would widen privilege silently).

Permission rule = `{tool, resource}`:

| resource | shape | meaning |
| --- | --- | --- |
| `exact` | `{kind: exact, path: /abs/path}` | one path only |
| `subtree` | `{kind: subtree, path: /abs/path}` | that path and every canonical descendant |
| `any` | `{kind: any}` | the whole tool, no path |

Precedence is **deny → ask → allow**, and an uncovered locator falls to `default`.
`tool` is the closed set `read read_image write edit lsp bash pwsh` — nothing else parses.

**Shell-class rules (the part authors get wrong).** For `bash` / `pwsh`:

- a **member** may only say `ask` or `deny`, and only with `{kind: any}`. A member
  `allow` rule for a shell tool is refused at parse: *"alpha.2 grants no positive
  whole-tool permission for bash — the allow lane must not carry a bash rule"*.
- `exact` / `subtree` is refused for a shell tool in **every** lane: the shell carries
  no path resource, and a cwd never bounds what a process opens.
- the **Leader** may carry a whole-tool `allow` rule (`{tool: bash, resource: {kind:
  any}}`) — the leader-only exception. It is inert unless the Leader's effective
  mutation envelope also carries the matching exec token `bash` / `pwsh` (separate
  tokens; the runtime pre-execute dual gate). No envelope token = the call is
  downgraded to the `user-approval` ask path.

## 4. The I/O lane families (v4-introduced, inherited by v5) — what the governed centre compiles

These two families were introduced at v4 and are **inherited unchanged by v5**; they
are the authoring input of the centre's per-Member compiled
`EffectiveIO ⊆ AgentCeiling ∩ ToolRestriction` (`packages/runtime/member-io-policy/src/compile.ts`).
They are a **different** vocabulary from §3: §3 is the Alpha.4 operation-permission
policy; this is the file/network ceiling the confined providers enforce.

**Read is not enforced on every face (issue #864).** The `read` lane binds the fs tools
and the `confined-subprocess` compiler, but the governed **PTY** face has no read
dimension at all: the PTY policy carries only `{mode, workspaceRoot}`, and the pinned
host sandbox grants reads on `/` in every confined mode. So a Member ceiling's `read`
lanes bound its file tools, **not** what its shell can read — declare read lanes for the
fs face; treat the shell's read surface as the host OS sandbox's, not as the ceiling's.

**The shell's write surface is SINGLE-ROOT (2026-12-11).** The PTY's OS profile takes the
longest declared lane root that contains the shell's cwd and makes that the only writable
root; every other path is read-only. So a `write` lane with several disjoint roots does
not give the shell several writable roots — the shell writes under ONE of them, the one it
starts in. If a Member must write into a second root, it needs a terminal whose cwd is
inside that root, not a wider lane.

`io` is ALWAYS three lanes, every lane explicit (no defaults):

| lane | mode | required keys |
| --- | --- | --- |
| `read` / `write` | `all` | `mode deny` (deny these paths anyway) |
| `read` / `write` | `restricted` | `mode allow[] ask[] deny[]` (all four) |
| `network` | `allow` | `mode` |
| `network` | `restricted` | `mode allow[] ask[] deny[] default: ask\|deny` |
| `network` | `deny` | `mode default: ask\|deny` |

Locators are absolute workspace paths; `..` segments and control characters are refused.
`network: restricted` is **not supported** by the compiler (typed refusal, never coerced).
Read and write are independent: a write grant never implies read.

**A single-file grant means different things in the two surfaces (2026-12-12).** The
`memberIoCeilings` / `toolBindings[].io` unit is a **locator**, and a locator is a subtree
root: `allow: ["/srv/ws/notes.md"]` grants that path AND any `<path>/…` under it (harmless
for a regular file — `ENOTDIR` — but a directory swapped in later would widen it). Its
real precision is "this path is not its siblings, not its parent, not `/notes.md.bak`",
and read/write stay separate rule sets, so one file can be readable and not writable. If
you need a guarantee that is exactly one path, use the operation-permission surface's
`{tool, resource: {kind: exact, path: …}}` rule (true string equality in the admission
kernel), not an io lane. Do not grant a single file inside a directory the Member itself
can restructure.

`toolBindings[]` adds per-tool authority:

- `authorization`: `allow | ask | deny`;
- `execution`: `{implementationOrigin, executionBoundary}` from the closed vocabularies
  (`dsh-native | team-trusted-extension | standalone-runner | remote-provider`;
  `trusted-host | confined-subprocess | delegated-remote`). Removed v2 fields `kind`,
  `adapterId`, `runnerId`, `shadowExecute` are refused BY NAME.

Absent `memberIoCeilings` row = **no ceiling declared**, and a governed member then
refuses to compile (`MEMBER_CEILING_UNDECLARED`). Absence is never `read: all`.

**What `toolBindings[]` actually authorises (issue #830).** The binding is the *tool-level
execution authorization*: an entry whose `authorization: allow` also carries
`execution.executionBoundary` is what lets a process-class call (`bash`/`pwsh`) reach the
confined runner. Without an entry — or with an entry missing `execution` — the admission
refuses `ADMISSION_EXECUTION_UNAUTHORIZED` (`no compiled tool-level execution
authorization (toolBindings[].authorization + execution.executionBoundary)`). So "the
Member can run a shell command" is authored HERE, not in the permission lanes. Scope it
as narrowly as the product allows: the per-tool `io` lanes on the same entry are still
the resource bound. `confined-subprocess` names the **execution-boundary category** (the
call reaches a confined runner) — it does NOT promise one fresh child per command: the
shipped governed `bash` is a **persistent governed PTY** whose cwd/env/background state
survive across calls (issue #856).

**A process-class binding's `io` lanes ARE enforced on that shell (2026-12-11).** An entry
with `execution.executionBoundary: confined-subprocess` may carry `io` lanes narrower than
the Member ceiling; they are compiled into the lane the governed PTY runs under, so a
write inside the binding's lane lands and a write inside the ceiling but outside that lane
is refused by the OS (`Read-only file system`). Until this round the assembly refused that
shape outright (`REALM_DECLARATION_INVALID`) — a narrower shell lane could not be expressed
at all. Two process-class bindings on one Member share ONE shell (a preset registers a
single `bash` definition, and an isolate shadows rather than adds one), so their lanes are
intersected for that shell: author them as one lane, and do not expect two shells.

**How to author a REAL ask lane.** The ask lives on the TOOL authorization, not in an IO
lane: `toolBindings[].authorization: ask` on the process tool (`dsh.subprocess/bash`, the
shipped trial's lone lane). Every shell call then opens a real Alpha.6 case leg when the
row opts into review routing (`alpha6ReviewRouting: true` plus the authored
`reviewRouting` block), the Officer receives a `[team-review-wake …]`, and the command
runs once after an `allow` (a `deny` is terminal, zero execution).

Do NOT author the ask as an IO lane (`memberIoCeilings.<template>.write.ask` /
`toolBindings[].io.write.ask`) — the OS profile compiler refuses that shape
(`SUBPROCESS_PROFILE_REFUSED` / `PATH_LANE_UNSUPPORTED`: an ask is a decision, never an
OS grant), and because the refusal belongs to every confined spawn of that Member, its
`grep`/`glob`/build tools all die while its file writes still work. That half-usable
state is the exact defect revision 2 of the shipped trial removed; the historical
`@WORKSPACE@/approvals` write-ask recipe is retired.

Two operational facts for the ask lane: (1) `authorization: ask` on a Team-scoped
`toolBindings[]` entry applies to EVERY Member template (the v4/v5 grammar has no
per-template tool bindings) — author it as a team-wide fact, not a Worker-only one; (2)
`reviewRouting` requires the host opt-in at launch; without it the install layer records
`REVIEW_ROUTING_INACTIVE` and ordinary asks fall back to Leader approvals. A routing hold
(`officer-not-admitted` / `officer-ambiguous` / `officer-availability-unconfirmed` /
`config-invalid` / `leader-unavailable`) is a NOTICE, never a decision.

## 5. Envelopes, policy states, quotas

- `teamEnvelope` / `memberEnvelopes` are **intersected** into the caller's effective
  mutation envelope. Closed operation tokens: `assign-task create-member send-message
  report-progress request-control resolve-control archive-member restore-member
  dispose-member`. A member entry narrows the team envelope; it never widens it.
  Exec tokens `bash` / `pwsh` live in the same fields and gate the §3 leader shell
  exception. Other slugs parse but are inert.
- `policyStates[]` — `{id, description, fields}`. `fields` may only name
  policy-referenceable top-level fields. A state declares what a transition MAY change;
  the committed state, not the file, is the durable read (`team_inspect_config`).
- `quotas` — creation-time ceilings for the team and per template family. Exceeding a
  quota is a creation refusal, not a runtime degradation.

## 6. The one complete example — a Leader + Worker + Officer blueprint (v5, the recommended version)

This document is verified against the real parser; §8 shows the acceptance line.
Replace `/srv/team-workspace` with your absolute workspace. It is a **v5** document:
the v4 I/O families (§4) plus the enabled `reviewRouting` block that Alpha.6 requires.

```yaml
---
schemaVersion: 5
blueprintId: example-team
revision: "1"
displayName: "Example Team (Leader + Worker + Officer)"
description: "Minimal governed team: one Leader, one Worker, one reviewing Officer."
leader:
  templateId: leader
  persona: |
    You lead this team. Delegate concrete work with team_delegate, read results
    with team_collect, and decide approval requests with team_resolve_control.
    Never do the Worker's task yourself.
  capabilities:
    teamTools:
      kind: allow
      items:
        - team_list_members
        - team_list_templates
        - team_inspect_config
        - team_create_member
        - team_delegate
        - team_follow_up
        - team_collect
        - team_send_message
        - team_report_progress
        - team_request_control
        - team_resolve_control
        - team_list_pending_control
        - team_archive_member
        - team_grant_permission
        - team_revoke_permission
    builtinToolDeny: []
    skills: { kind: deny }
    mcp: { kind: deny }
    permissions:
      default: ask
      allow:
        - { tool: read, resource: { kind: subtree, path: /srv/team-workspace } }
        - { tool: write, resource: { kind: subtree, path: /srv/team-workspace } }
      ask: []
      deny: []
members:
  - templateId: worker
    displayName: "Worker"
    persona: |
      You are the Worker. Do exactly the delegated task inside the workspace.
      Report progress and finish with a short result summary.
    capabilities:
      teamTools:
        kind: allow
        items:
          - team_report_progress
          - team_send_message
          - team_request_control
          - team_shell_task  # ONE allow per call; needs an authored ask locator on the process face
      builtinToolDeny: []  # add only names your profile really loads; an agent-scope name is refused
      skills: { kind: deny }
      mcp: { kind: deny }
      permissions:
        default: deny
        allow:
          - { tool: read, resource: { kind: subtree, path: /srv/team-workspace } }
          - { tool: write, resource: { kind: subtree, path: /srv/team-workspace } }
        ask: []
        deny: []
  - templateId: officer
    displayName: "Officer"
    persona: |
      You are the Officer. You do not do the Worker's task. When an approval case
      is routed to you, judge it against the team's rules and resolve it.
    capabilities:
      teamTools:
        kind: allow
        items:
          - team_list_pending_control
          - team_resolve_control
          - team_report_progress
          - team_send_message
      builtinToolDeny: []  # add only names your profile really loads; an agent-scope name is refused
      skills: { kind: deny }
      mcp: { kind: deny }
      permissions:
        default: deny
        allow:
          - { tool: read, resource: { kind: subtree, path: /srv/team-workspace } }
        ask: []
        deny: []
requirements: []
teamEnvelope:
  allow:
    - assign-task
    - create-member
    - send-message
    - report-progress
    - request-control
    - resolve-control
    - archive-member
    - restore-member
  deny: []
memberEnvelopes:
  - templateId: worker
    envelope:
      allow: [send-message, report-progress, request-control]
      deny: []
  - templateId: officer
    envelope:
      allow: [send-message, report-progress, request-control, resolve-control]
      deny: []
policyStates:
  - id: default
    description: "Default state."
quotas:
  team:
    maxInstances: 8
    maxConcurrent: 8
  members:
    maxInstances: 4
    maxConcurrent: 4
permissionMutationEnvelope:
  rules: []
teamHardEnvelope:
  rules: []
reviewRouting:
  enabled: true
  officerTemplateId: officer
  ordinaryToolApprovals:
    default: officer
    leaderExceptions: []
  whenOfficerUnavailable: hold
memberIoCeilings:
  - templateId: worker
    io:
      read:
        mode: restricted
        allow: ["/srv/team-workspace"]
        ask: []
        deny: []
      write:
        mode: restricted
        allow: ["/srv/team-workspace"]
        ask: []
        deny: []
      network: { mode: deny, default: deny }
  - templateId: officer
    io:
      read:
        mode: restricted
        allow: ["/srv/team-workspace"]
        ask: []
        deny: []
      write:
        mode: restricted
        allow: ["/srv/team-workspace"]
        ask: []
        deny: []
      network: { mode: deny, default: deny }
metadata: {}
---
```

Notes that are consequences, not style:

- `memberIoCeilings` must exist for **every** template the governed realm will mount.
  The realm is mounted for member agents (`memberPresetId`); the Leader runs as the team
  ROOT agent (`rootPresetId`) and is not a confined realm member, which is why the
  shipped trial blueprint declares ceilings for the two Member templates only.
- `whenOfficerUnavailable: hold` is the fail-closed choice. `leader` routes the case to
  the Leader instead; never pick it to make a demo pass.
- Author `permissionMutationEnvelope` / `teamHardEnvelope` as `{rules: []}` and widen
  deliberately. An empty list is exactly "no expansion authority".
- `requirements: []` claims no persona class, avoiding an unrelated
  `PERSONA_INCOMPATIBLE` at creation.

### 6.1 Authoring a legacy document (v3 / v4) — deltas only

Only do this when a consumer still pins an old version; the recommended version stays
`5`. Start from the §6 example and change exactly this:

- **v4:** stamp `schemaVersion: 4`, delete the whole `reviewRouting` block, keep
  everything else (the v4-introduced `toolBindings` / `memberIoCeilings` families and
  both authority envelopes are identical at v4 and v5). A v4 document cannot carry
  `reviewRouting` (unknown field) and cannot enable Alpha.6 routing — the runtime
  refuses `ADMISSION_ALPHA6_ROUTING_REQUIRED`.
- **v3:** stamp `schemaVersion: 3`, delete `reviewRouting`, `toolBindings` and
  `memberIoCeilings`, and keep **both** `permissionMutationEnvelope: {rules: []}` and
  `teamHardEnvelope: {rules: []}` — at v3 they are REQUIRED. A v3 document cannot
  declare a Member ceiling, so a governed realm refuses it (`REALM_DECLARATION_INVALID`)
  instead of granting a default.

A legacy document is a **new revision**; a live team keeps its bound snapshot.
Version facts and runtime consequences: [`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md).

## 7. How the governed centre judges a call (what the lanes mean at runtime)

`packages/runtime/src/plugin/vnext/admission.ts` is the ONE admission point. It runs
before any tool body, on every call:

| call | axis | governed by |
| --- | --- | --- |
| `read` `read_image` `grep` `glob` | `fs.read` | compiled read lane |
| `write` `edit` `delete_file` `move_file` `patch_text` | `fs.write` | compiled write lane |
| `web_fetch` | `net.fetch` | network lane |
| `mcp__<server>__<tool>` | `net.fetch`, locator = server | network lane + template `mcp` grant |
| `bash` `pwsh` | `process.exec` | `toolBindings[].authorization` + `executionBoundary`; NOT a path lane |
| the sixteen `team_*` tools | `team.control` | inside the centre (Leader-only checks, ControlService) |
| `skill` `todo_write` `get_goal` `create_goal` `update_goal` `subagent` `send_message` `interrupt_agent` | `host.service` | bound-call record only (preserved host capabilities) |

Refusal codes an author will actually meet: `ADMISSION_NO_BINDING` (row not wired),
`ADMISSION_TOOL_UNBOUND` (no axis / malformed MCP name), `ADMISSION_NO_LOCATOR`,
`LANE_DENY` (outside the lane), `NETWORK_DENY`, `ADMISSION_EXECUTION_UNAUTHORIZED` /
`ADMISSION_EXECUTION_DENIED` (process authority missing or denied),
`ADMISSION_EXECUTOR_UNAVAILABLE` (declared boundary has no ready executor),
`ADMISSION_STOPPED`, `ADMISSION_MEMBER_CLOSED`, `ADMISSION_PTC_UNAVAILABLE`.

## 8. Pre-flight — the exact commands

**Strong static parse (no host needed, no build step).** `scripts/blueprint-validate.mjs`
calls the production `parseBlueprint()` — the same function the host's blueprint
authority uses:

```bash
node scripts/blueprint-validate.mjs docs/trial/trial-team.v5.yaml
```

Acceptance line (byte shape; hash changes with content):

```text
BLUEPRINT-VALIDATE ACCEPTED blueprintId=trial-team revision=1 schemaVersion=5 contentHash=sha256:… file=…/docs/trial/trial-team.v5.yaml
```

Refusal is exit 1 with the parser's own diagnosis, e.g.:

```text
BLUEPRINT-VALIDATE REFUSED code=MALFORMED_DTO file=… message=permission rule $.members[0].capabilities.permissions.allow[0] (lane 'allow') is rejected: alpha.2 grants no positive whole-tool permission for bash …
```

Add `--json` for a machine-readable one-line object.

**Live catalog check (host running).** The saved-source index and the bound-snapshot
read are the `/team-remote` catalog category (`packages/remote/src/handlers/catalog.ts`):

```bash
curl -s -b /tmp/team-jar -X POST http://127.0.0.1:3180/team-remote/catalog.list \
  -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"1","method":"catalog.list","payload":{"version":4,"params":{}}}'

curl -s -b /tmp/team-jar -X POST http://127.0.0.1:3180/team-remote/catalog.get \
  -H 'content-type: application/json' \
  -d '{"type":"client-request","rpcId":"2","method":"catalog.get","payload":{"version":4,"params":{"blueprintId":"example-team","blueprintRevision":1}}}'
```

`catalog.list` shows every saved source with its identity and `migrationState`;
`catalog.get` returns the bound snapshot-ready document. Neither is a strong parse of
the file — a listed-but-broken file fails at RESOLUTION with the parser's exact code.
That is why §8's static check comes first.

## 9. What is refused, and how the refusal appears

| refusal | where it appears in a blueprint |
| --- | --- |
| **PTC** (`run_code`) | not expressible: `run_code` is outside `PERMISSION_TOOL_NAMES` (any rule naming it is `MALFORMED_DTO`), and the runtime refuses the call typed `ADMISSION_PTC_UNAVAILABLE` by product ruling (`ADR-ptc-unsupported.md`). Do not design a team around it. |
| **per-call process `ask`** | Split statement, do not collapse it. (a) The approved ruling (`SCOPE-subprocess-ask.md`, §1/§2) still says per-call `ask` for process execution is **not supported and remains fail-closed**; its REFUTED measurement is the *persistent* `bash`/PTY realm — the durable ask is raised and allowed for real, then the PTY spawn fails `NO_BACKEND` before any byte, settlement `FAILED`. (b) Round 141 measured a **different realm** end-to-end: a Team-scoped `toolBindings[].authorization: ask` on `dsh.subprocess/bash` + `confined-subprocess` raised a real durable Control request, an `allow` **ran the command** (execution fact `outcome: completed`, real stdout, exit 0) and a `deny` produced `outcome: admission-refusal` with zero execution. That is a measurement in tension with the ruling's blanket sentence, **not** a scope change — author the ask lane (§4) but never call it a promised support contract before the owner re-rules. What stays refused in every case: an `ask` inside an IO lane (`SUBPROCESS_PROFILE_REFUSED` / `PATH_LANE_UNSUPPORTED`). |
| **member whole-tool shell allow** | refused at parse (§3) — the error text names the rule path and says the allow lane must not carry a bash rule. |
| **shell `exact`/`subtree`** | refused at parse in every lane. |
| **default: allow** | refused: `default` must be `ask` or `deny`. |
| **v3/v4 doc without the two authority envelopes** | refused: both are required, `{rules: []}` is the zero. |
| **v5 `reviewRouting` naming a non-template Officer** | refused at the exact path. |
| **`reviewRouting` in a v3/v4 document** | `MALFORMED_DTO` at the unknown field — the family exists only in the v5 grammar. Alpha.6 opt-in on a v3/v4 row is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED`. |
| **two versions in one document** | not expressible: `schemaVersion` is a single integer and each grammar is closed, so a document is exactly one version. |
| **unknown version (e.g. `6`)** | `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`; a defined-but-retired version is `BLUEPRINT_MIGRATION_REQUIRED`. Different runbooks on purpose. |
| **same-revision re-save of a bound blueprint** | the file write is not authority: the bound snapshot keeps serving. Author a NEW revision to change a live team. |

## 10. The shipped trial blueprint

`docs/trial/trial-team.v5.yaml` is the owner trial's minimal Leader + Worker + Officer
document: **v5 (the recommended version)**, `blueprintId: trial-team`, `revision: "4"`,
`memberIoCeilings` for `worker` and `officer` restricted to one `@WORKSPACE@` path with NO
ask lane in the IO family, network `deny`, a minimal `toolBindings[]` (issue #830)
authorising `dsh.subprocess/bash` (`authorization: ask` + `confined-subprocess` — the ONE
approval lane) and `dsh.fs/write` (`allow` + `trusted-host`, matching the ceiling lanes),
an ENABLED `reviewRouting` block routing ordinary approvals to the `officer` template
(`whenOfficerUnavailable: hold`), `requirements: []`. Its top comments state exactly what
those bindings authorise and why the ask moved out of the IO lanes; live facts for the
authorisation + ask lane are in `dev/agent-workflow/evidence/r141-real-model-trial/`.
Revisions 1→4 changed **only persona text** (v1→v2 moved the ask from the IO family to
`toolBindings`; v2→v3 wrote "who decides an ordinary ask" into both personas; v3→v4 names
`team_list_pending_control` as the assigned Officer's own read). Schema, lanes, bindings and
`reviewRouting` are identical across rev 2–4, so a team bound to an older revision behaves
the same on the permission surface — which is why a same-revision re-save is NOT how you
change a live team; author a new revision.
`docs/trial/install-trial-profile.sh` substitutes the workspace path and writes it into
the profile's `blueprintDir`. Its acceptance line is §8's; its version facts are in
[`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md).
