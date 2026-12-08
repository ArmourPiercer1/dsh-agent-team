# R191 live verification — issues #845 / #846 / #847

Run: `r191mcp-2026-12-06T17-44-33`
Kit: `tests/kits/r191-mcp-face-live/r191-mcp-face-live.mjs`
Worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
Host: pristine test-use `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/deepseek-harness-test-use` @ `639ed01539`

## Witness table

| id | what was observed | verdict | evidence |
| --- | --- | --- | --- |
| W1-B | member model request lists the row server tool mcp__<S>__ping (the async handshake landed on the model-visible surface) | **OBSERVED** | mcpTools=["mcp__r191_row_srv__ping"] |
| W1-C | the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w1-mcp | **OBSERVED** | toolResults=["pong:s:w1-mcp","Error: ADMISSION_APPROVAL_DENIED: the durable control decision for \"ctrl-1d0ctep1s0gusc1gxyh8b171\" is deny; the call is refused","<path>/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w1/workspace/r847-ask-r191mcp-2026-12-06T17-44-33.txt</"] |
| W1-E | the host log carries NO "native tool shadow INVALIDATED" line for W1 — the .47 run observed that exact line on this same witness id; .48 claims the trio no longer counts as a surface change | **OBSERVED** | hitCount=0 hostLog="" |
| W1-F1 | the member's governed shell request is a REAL ask: a durable leader-approval pending row exists while the member call is BLOCKED, and the call is refused by the durable deny (its side-effect-free command never executed) | **OBSERVED** | count=1 kind="leader-approval" toolName="bash" bashDenied=true commandExecuted=false |
| W1-F2 | team_list_pending_control returns the stored intent: intent.command is the REAL command text (not only a hash), the intent carries NO `schema` key, and the row keeps its requestId/correlation identity | **OBSERVED** | intent={"command":"printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'","operationClass":"bash","timeoutMs":30000} requestId="ctrl-1d0ctep1s0gusc1gxyh8b171" correlation="admission:call-r191-bh8wv67d" |
| W1-F3 (advisory) | OPTIONAL second ask type (file write): the pending row's intent carries resourceKey + sha256 contentHash + byteLength and never the content itself | **NOT OBSERVED** | intent=null expectedBytes=50 |
| W1-F4 (advisory) | the Leader control-notification text carries the labelled "intent (non-authoritative display copy)" line with the REAL command | **OBSERVED** | notificationTurns=3 line="intent (non-authoritative display copy): bash printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'" |
| W1-INVALIDATION | after the MCP handshake there is NO A5SF_MEMBER_REALM_INVALIDATED in the host log / state / evidence sink / durable home text files | **OBSERVED** | hitCount=0 filesScanned=41 |
| W2-A | the LEADER request body carries ZERO mcp__<P>__* names although the host declares the profile server P registered in that scope (mcp: deny masks it) | **OBSERVED** | leaderMcpTools=[] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]." |
| W2-A | the MEMBER request body carries mcp__<S>__ping and NO mcp__<P>__* although both servers are registered in that scope (allow [S] masks P; the row-configured S is exempt) | **OBSERVED** | memberMcpTools=["mcp__r191_row_srv__ping"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]." |
| W2-B1 | the MEMBER runtime text carries the TEAM identity sentence naming its own instance id and root session, and no "You are the root agent" line | **OBSERVED** | memberHasTeam=true namesInstanceAndRoot=true memberRoot=null |
| W2-B2 | the LEADER runtime text carries NO TEAM identity sentence (the correction is member-only, the Leader is not overridden) | **OBSERVED** | leaderHasTeam=false leaderRootIdentityQuote=null |
| W2-C | the UNASSIGNED member instance calling team_list_pending_control gets status=pending-control-listed, count=0, pending=[] (not a refusal) | **OBSERVED** | pendingResult="{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T17-44-33\",\"pending\":[],\"count\":0,\"truncated\":false}" |
| W2-B-mask | the #846(2) mask observation is present (tools.restrict was applied at setup AND re-synced), naming the denied preset server not the row server | **OBSERVED** | observations=["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T17-44-33' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-2d57426c638e947c75904284abedca0b' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"] |
| W2-D | the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w2-mcp (the async-handshake tool call is really dispatched, not refused) | **OBSERVED** | toolResults=["pong:s:w2-mcp","{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T17-44-33\",\"pending\":[],\"count\":0,\"truncated\":false}"] |
| W2-E | BOUNDARY (unchanged by .48): with `mcp: deny` the LEADER surface still carries the three mcp-resources companion tools AND the system prompt still lists the registered server(s), even though every mcp__* name is masked | **OBSERVED** | leaderMcpTools=[] companionTools=["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]." |
| W2-F | BOUNDARY (unchanged by .48): the LIVE team_request_control input schema still has NO `operationPayload` input — .48 put the readable intent in the pending LISTING, not on the request tool | **OBSERVED** | requestControlOnSurface=true properties=["rootSessionId","requestToken","kind","targetInstanceId","actionName","toolName","summary"] |
| W2-INVALIDATION | after the MCP handshake there is NO A5SF_MEMBER_REALM_INVALIDATED in the host log / state / evidence sink / durable home text files | **OBSERVED** | hitCount=0 filesScanned=34 |

Gating witnesses observed 16/16; advisory witnesses 1/2.

Advisory rows are recorded but do NOT decide the exit code: `W1-F3` (the optional file-write ask type) and `W1-F4` (the Leader notification line, which only exists when the row wires the notification port).

## Exact witness quotes

### W1 — home `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w1`

- rootSessionId: `session-r191-w1-team-r191mcp-2026-12-06T17-44-33`
- member instanceId: `inst-1tfs3ht001cy`
- member childSessionId: `session-team-child-c4124c046c1970ab5c90547252acf982`
- leader request mcp tools: `[]`
- member request mcp tools: `["mcp__r191_row_srv__ping"]`
- leader harness-global root identity quote: `(this host emits none)`
- leader carries the team identity sentence: `false`
- member team identity present: `true`; member identity names its instance+root: `true`; member root-identity quote: `(none)`
- MCP servers the host declares REGISTERED in the leader scope: `null`
- MCP servers the host declares REGISTERED in the member scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_row_srv\"]."`
- mcp-resources companion tools on the member surface: `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`
- mcp-resources companion tools on the LEADER surface: `[]`
- #847 governed shell ask: `printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'`
- #847 pending asks captured: `1`; resolved status: `["control-resolved"]`
- #847 `pending[].intent.command`: `"printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'"`
- #847 intent carries a `schema` key: `false`
- #847 file-write intent: `null`
- #847 Leader control-notification turns observed: `3`
- #847 pending page (verbatim): `[{"requestId":"ctrl-1d0ctep1s0gusc1gxyh8b171","rootSessionId":"session-r191-w1-team-r191mcp-2026-12-06T17-44-33","kind":"leader-approval","requester":{"kind":"instance","instanceId":"inst-1tfs3ht001cy","role":"member"},"subject":{"kind":"instance","instanceId":"inst-1tfs3ht001cy"},"targetInstanceId":"inst-1tfs3ht001cy","actionName":"admission-ask","correlation":"admission:call-r191-bh8wv67d","status":"pending","createdAt":"2026-12-06T17:45:14.420Z","requestSequence":6,"toolName":"bash","summary":"admission ask: bash (process.exec on \"bash\" requires approval under policy generation a5sf1:d478bcc0183ba626047fba9acaea578a (executionBoundary=\"confined-subprocess\"))","reviewPayload":{"intent":{"command":"printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'","operationClass":"bash","timeoutMs":30000}},"executionCoupling":"inline","intent":{"command":"printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'","operationClass":"bash","timeoutMs":30000}}]`
- host native-invalidation report lines: `[]`
- #846(2) mask observations: `[]`
- A5SF_MEMBER_REALM_INVALIDATED scan: 0 hit(s) across 41 text file(s)

- W1-B: OBSERVED — mcpTools=["mcp__r191_row_srv__ping"]
- W1-C: OBSERVED — toolResults=["pong:s:w1-mcp","Error: ADMISSION_APPROVAL_DENIED: the durable control decision for \"ctrl-1d0ctep1s0gusc1gxyh8b171\" is deny; the call is refused","<path>/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w1/workspace/r847-ask-r191mcp-2026-12-06T17-44-33.txt</"]
- W1-E: OBSERVED — hitCount=0 hostLog=""
- W1-F1: OBSERVED — count=1 kind="leader-approval" toolName="bash" bashDenied=true commandExecuted=false
- W1-F2: OBSERVED — intent={"command":"printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'","operationClass":"bash","timeoutMs":30000} requestId="ctrl-1d0ctep1s0gusc1gxyh8b171" correlation="admission:call-r191-bh8wv67d"
- W1-F3: NOT OBSERVED (advisory) — intent=null expectedBytes=50
- W1-F4: OBSERVED (advisory) — notificationTurns=3 line="intent (non-authoritative display copy): bash printf '%s' 'R191_W1_847_ASK_r191mcp-2026-12-06T17-44-33'"
- W1-INVALIDATION: OBSERVED — hitCount=0 filesScanned=41

### W2 — home `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w2`

- rootSessionId: `session-r191-w2-team-r191mcp-2026-12-06T17-44-33`
- member instanceId: `inst-1kavcoj14x1r`
- member childSessionId: `session-team-child-2d57426c638e947c75904284abedca0b`
- leader request mcp tools: `[]`
- member request mcp tools: `["mcp__r191_row_srv__ping"]`
- leader harness-global root identity quote: `(this host emits none)`
- leader carries the team identity sentence: `false`
- member team identity present: `true`; member identity names its instance+root: `true`; member root-identity quote: `(none)`
- MCP servers the host declares REGISTERED in the leader scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]."`
- MCP servers the host declares REGISTERED in the member scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]."`
- mcp-resources companion tools on the member surface: `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`
- mcp-resources companion tools on the LEADER surface: `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`
- host native-invalidation report lines: `[]`
- #846(2) mask observations: `["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T17-44-33' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-2d57426c638e947c75904284abedca0b' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"]`
- A5SF_MEMBER_REALM_INVALIDATED scan: 0 hit(s) across 34 text file(s)

- W2-A: OBSERVED — leaderMcpTools=[] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]."
- W2-A: OBSERVED — memberMcpTools=["mcp__r191_row_srv__ping"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]."
- W2-B1: OBSERVED — memberHasTeam=true namesInstanceAndRoot=true memberRoot=null
- W2-B2: OBSERVED — leaderHasTeam=false leaderRootIdentityQuote=null
- W2-C: OBSERVED — pendingResult="{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T17-44-33\",\"pending\":[],\"count\":0,\"truncated\":false}"
- W2-B-mask: OBSERVED — observations=["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T17-44-33' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-2d57426c638e947c75904284abedca0b' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"]
- W2-D: OBSERVED — toolResults=["pong:s:w2-mcp","{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T17-44-33\",\"pending\":[],\"count\":0,\"truncated\":false}"]
- W2-E: OBSERVED — leaderMcpTools=[] companionTools=["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]."
- W2-F: OBSERVED — requestControlOnSurface=true properties=["rootSessionId","requestToken","kind","targetInstanceId","actionName","toolName","summary"]
- W2-INVALIDATION: OBSERVED — hitCount=0 filesScanned=34

## Deviations / disclosures

- The worktree dist has NO `plugin/live/agent-bindings.mjs`; the production glue is `plugin/vnext/agent-bindings.mjs` in this build. The kit uses that measured path.
- The SHIPPED `a5sf-governed-member` preset row is mounted with its `tool-web` row dropped (the bare `dsh web` profile has no `web` service), and a deployment-level `@deepseek-ai/dsh-terminal` row is added because the preset's persistent-bash row injects `terminals`. Both accommodations are kit-side; the shipped `cordis.patch.yml` is not edited.
- Row-only MCP server S is in the team row `config.mcpServers`; profile/preset server P is mounted by a profile-patch `@deepseek-ai/dsh-mcp-client` row and is NOT in the team row.
- The harness-global root-identity text `You are the root agent. Your name is "lead".` is a FIELD measurement (pinned by the product unit test `d3-member-identity-context`); this DSH build (0.2.0-rc.2) emits no occurrence of it anywhere in its source tree, so the "Leader keeps the harness-global entry" half of #846(1) cannot be shown as byte-identity here. The observable Leader-side witness is "not overridden: carries no team identity sentence".
- #847 kit-side authoring (disclosed, not product behaviour): the W1 member template carries BOTH an authored static permission policy (`default: ask`, `allow: []`, `ask: [{tool: bash, resource: {kind: any}}]`, `deny: []`) AND — the mechanism that actually produced the ask — a Team-scoped `toolBindings[]` block (`dsh.subprocess/bash` authorization `ask` + `executionBoundary: confined-subprocess`, io = the ceiling lane; `dsh.fs/write` authorization `allow`, io = the workspace) copied from the shipped trial (`docs/trial/trial-team.v5.yaml`, issue #830). The static policy alone was MEASURED insufficient on a governed member in run 2 of this round: `bash` was refused pre-ask with `ADMISSION_EXECUTION_UNAUTHORIZED ... no compiled tool-level execution authorization`. The bindings carry `network: mode: allow` because this live composition installs no web face and a narrowed network lane is itself refused (`NETWORK_UNCONFINED_REALM`). The W1 team AND member envelopes admit `request-control` (the ask's own mutation) and the team envelope also admits `resolve-control` (the kit resolves as the Leader session); both were MEASURED refusals (`... outside the caller's mutation envelope`) before being authored. W2 keeps the .47 shape (no permissions, no toolBindings) so the mask/identity witnesses stay comparable. The LEADER template gained `team_resolve_control` (to decide the ask it is shown) and `team_request_control` (so its LIVE input schema can be read for the boundary witness W2-F). None of these is product code; the blueprint is authored by the kit and archived under `w1/blueprint.yaml` / `w2/blueprint.yaml`.
- #847 W1-F3 is ADVISORY and NOT OBSERVED on purpose, stated plainly: no SECOND ask type was exercised. `dsh.fs/write` is declared `authorization: allow` (the shipped trial shape), and the fs axis of the governed admission does not read the tool-level authorization at all — an fs ask needs an authored io-lane `ask` locator. The shell ask (W1-F1/F2) is the required witness and it is real; the file-write intent shape therefore remains UNVERIFIED live in this run (`intent: null`).
- #847 the LEADER request captured for the surface witnesses (W2-A/W2-E/W2-F) is the SECOND of the two marker-bearing model requests: measured in run 2 of this round, the first carries NO `tools` key (a pre-surface request) and the real Leader turn is the one that carries the tool array. The kit now prefers a `tools`-bearing match and says so, because the earlier "first match" capture was reading `[]` on a surface that did carry team tools.
- #847 the pending page is read through the REAL Team tool executor under the LEADER session id (`/__p6t6/tool` -> `team_list_pending_control`, then `team_resolve_control` with `decision: deny`), because leaving the decision to a race between the Leader notification turn and the kit could lose the capture. When the row wires the control-notification port, the LEADER model turn ALSO lists the page; that model-visible copy is archived separately (`w1/r847-notification.json`) and is the basis of advisory witness W1-F4.
- W1-E reuses the exact witness id from the .47 run with the OPPOSITE meaning: in .47 that id was OBSERVED because the invalidation line WAS there (and the member was then refused); in .48 the SAME id is OBSERVED because the line is ABSENT. Read it against the previous evidence dir `live/r191mcp-2026-12-06T16-37-05/` (still in this tree), which is the .47 measurement with the W1 defect in it.
