---
name: team-blueprint-authoring
description: Author a DSH Agent Team blueprint (a saved-source YAML document) and pre-flight it before creating a team — one complete schemaVersion 6 example (the recommended version) with the closed field sets, exactly one LeaderTemplate plus MemberTemplates, the capabilities block (teamTools / builtinToolDeny / skills / mcp / permissions with allow-ask-deny lanes, exact-subtree-any resources, shell-class rules), the v4-introduced memberIoCeilings and toolBindings I/O families inherited by v6, reviewRouting, sandboxBackend, mutation envelopes, policyStates, quotas and the two authority documents, plus the deltas for authoring a legacy v3/v4/v5 document, the draft-file convention and the static/live pre-flight commands. Use when asked to create, modify, review or validate a team blueprint or a new team design, or when a blueprint is refused and you need the exact rule it broke.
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
`memberIoCeilings` / `toolBindings` families below (v5 and v6 inherit both). Do not author
against removed planes.

**Versions.** The one current answer — which version to write, what each version adds,
who accepts it and what it does at runtime — lives in
[`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md). This skill does
not restate that table. **Recommended version for new documents: `6`.**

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
accepts versions **`3`, `4`, `5`, `6`** (`SUPPORTED_BLUEPRINT_DOCUMENT_VERSIONS`,
`schema.ts`), each as a complete document on its own.

**Version law:** one document declares exactly one `schemaVersion`; the grammars are
nested supersets (v6 ⊃ v5 ⊃ v4 ⊃ v3), not parallel dialects — a version never "coexists"
with another, and a document is never upgraded in place (author a new revision).
The single source of truth for versions — the table, runtime consequences and example
files — is [`docs/BLUEPRINT-VERSIONS.md`](../../../docs/BLUEPRINT-VERSIONS.md); do not
write a second table. Deltas for legacy documents are in §6.1.

Base top-level fields (the v3 face, unchanged at v4/v5/v6):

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
| `toolBindings[]` | `owner name authorization io execution` | v4-introduced; inherited unchanged by v5 and v6; per-tool authority |
| `memberIoCeilings[]` | `templateId io` | v4-introduced; inherited unchanged by v5 and v6; one row per template, a duplicate is refused |
| `reviewRouting` | `enabled officerTemplateId ordinaryToolApprovals whenOfficerUnavailable` | **v5 and v6**; `enabled` is literal `true`; `officerTemplateId` must name a MemberTemplate; default must be `officer`; `whenOfficerUnavailable` is `hold` or `leader` |
| `sandboxBackend` | `landlock` or `bwrap` | Optional top-level scalar in v6 only. Omission always selects Landlock. |
| `metadata` | string→string | interpretation only, never authority |

`modelPreference` selects a host provider/model route; it does not choose a context window or change host compaction. A provider must declare its model `contextWindow` in the host configuration for DSH compaction to use it. For long-running work, choose a model with enough declared capacity or a compacting host policy. If a member ends with a terminal context-window rejection, Team closes its active work with a `CONTEXT_WINDOW_EXCEEDED` failure result, moves the member to `SETTLED`, and notifies the Leader; the Leader must archive it and create a replacement rather than continuing that exhausted session.

## 3. `capabilities` — the declared operation policy

Absent `capabilities` = legacy mode (rc.1 behavior, everything inherited): that template gets the
full team tool catalog — the sixteen `team_*` tools — with no builtin deny, no skill or MCP
narrowing and no permission rules. Declaring the block is what narrows a member's surface; an
empty-looking declaration is still a declaration, so write the four required sub-blocks when you
mean "nothing extra".

- `teamTools`: `{kind: allow, items: [team_* ...]}` or `{kind: deny}`. The items are the
  sixteen coordination tools (§9); a member only gets the ones it lists. `team_shell_ask`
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

## 4. The I/O lane families (v4-introduced, inherited by v5 and v6) — what the governed centre compiles

These two families were introduced at v4 and are **inherited unchanged by v5 and v6**; they
are the authoring input of the centre's per-Member compiled
`EffectiveIO ⊆ AgentCeiling ∩ ToolRestriction` (`packages/runtime/member-io-policy/src/compile.ts`).
They are a **different** vocabulary from §3: §3 is the Alpha.4 operation-permission
policy; this is the file/network ceiling the confined providers enforce.

**Sandbox selection.** In v6, use `sandboxBackend: bwrap` when a recursive process grant must exclude a secret subtree. Deny the subtree on both axes to keep the real contents inaccessible. For a read-only child, deny only writes. Keep a write-only drop directory outside every readable ancestor. That combination also needs Landlock with bwrap. An unsupported layout fails validation. The host must separately verify the actual paths and OS facilities before launch.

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

**Member shell runtime is intentionally minimal.** A governed member's `bash` image
binds only `bash` and its loader/libc/libtinfo. `ls`, `mkdir`, `date`, `cat`, `python3`,
package managers, and `/dev/null` are absent; widening read allow to `/usr` or `/lib`
does not add them, and `team_shell_ask` reuses the same minimal image. Author workflows
around `read`/`write`/`edit` (managed writes create allowed missing parent directories)
or an approved external compute/MCP service; do not promise member Python or CLI
execution. This is a deliberate runtime boundary, not a PATH or read-lane bug.

**Process permissions.** The effective policy intersects the member ceiling with the binding of the calling tool. Specify `authorization: ask` to require approval for the tool itself. A path listed in an I/O `ask` lane remains unavailable to ordinary processes. A separately approved scope only applies to that single task.

Two operational facts for the ask lane: (1) `authorization: ask` on a Team-scoped
`toolBindings[]` entry applies to EVERY Member template (the v4/v5/v6 grammar has no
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
  Every template that needs Team actions — including the LeaderTemplate — must have
  a `memberEnvelopes` entry: a template with no entry intersects to no actions,
  so its Leader or Member gets no Team tools at all.
  Exec tokens `bash` / `pwsh` live in the same fields and gate the §3 leader shell
  exception. Other slugs parse but are inert.
- `policyStates[]` — `{id, description, fields}`. `fields` may only name
  policy-referenceable top-level fields. A state declares what a transition MAY change;
  the committed state, not the file, is the durable read (`team_inspect_config`).
- `quotas` — creation-time ceilings for the team and per template family. Exceeding a
  quota is a creation refusal, not a runtime degradation.

## 6. The one complete example — a Leader + Worker + Officer blueprint (v6, the recommended version)

This document is verified against the real parser; §8 shows the acceptance line.
Replace `/srv/team-workspace` with your absolute workspace. It is a **v6** document:
the v4 I/O families (§4) plus the enabled `reviewRouting` block that Alpha.6 requires.

```yaml
---
schemaVersion: 6
sandboxBackend: landlock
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
          - team_shell_ask  # ONE allow per call; needs an authored ask locator on the process face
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
  - templateId: leader
    envelope:
      allow: [assign-task, create-member, send-message, resolve-control, archive-member, restore-member]
      deny: []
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

### 6.1 Authoring a legacy document (v3 / v4 / v5) — deltas only

Only do this when a consumer still pins an old version; the recommended version stays
`6`. Start from the §6 example and remove `sandboxBackend` for every older version.

- **v5** accepts the remaining fields with `schemaVersion: 5`.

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
node scripts/blueprint-validate.mjs docs/trial/trial-team.v6.yaml
```

Acceptance line (byte shape; hash changes with content):

```text
BLUEPRINT-VALIDATE ACCEPTED blueprintId=trial-team revision=5 schemaVersion=6 contentHash=sha256:… file=…/docs/trial/trial-team.v6.yaml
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
| **process exclusions** | An unapproved path stays excluded. A denial under a recursive grant requires an expressible bwrap layout. See §4. |
| **member whole-tool shell allow** | refused at parse (§3) — the error text names the rule path and says the allow lane must not carry a bash rule. |
| **shell `exact`/`subtree`** | refused at parse in every lane. |
| **default: allow** | refused: `default` must be `ask` or `deny`. |
| **v3/v4 doc without the two authority envelopes** | refused: both are required, `{rules: []}` is the zero. |
| **v5/v6 `reviewRouting` naming a non-template Officer** | refused at the exact path. |
| **`reviewRouting` in a v3/v4 document** | `MALFORMED_DTO` at the unknown field — the family exists only in v5 and v6. Alpha.6 opt-in on a v3/v4 row is refused `ADMISSION_ALPHA6_ROUTING_REQUIRED`. |
| **two versions in one document** | not expressible: `schemaVersion` is a single integer and each grammar is closed, so a document is exactly one version. |
| **unknown version (e.g. `7`)** | `BLUEPRINT_SCHEMA_VERSION_UNSUPPORTED`; a defined-but-retired version is `BLUEPRINT_MIGRATION_REQUIRED`. Different runbooks on purpose. |
| **same-revision re-save of a bound blueprint** | the file write is not authority: the bound snapshot keeps serving. Author a NEW revision to change a live team. |

## 10. Trial example

`docs/trial/trial-team.v6.yaml` uses `blueprintId: trial-team` and `revision: "5"`. Replace `@WORKSPACE@` with the intended absolute workspace. The example selects Landlock, disables network access, requires approval for `dsh.subprocess/bash` and allows mediated writes through `dsh.fs/write`. The Officer reviews ordinary requests. The trial holds those requests when the Officer is unavailable.
