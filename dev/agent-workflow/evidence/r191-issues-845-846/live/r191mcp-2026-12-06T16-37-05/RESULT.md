# R191 live verification — issues #845 / #846

Run: `r191mcp-2026-12-06T16-37-05`
Kit: `tests/kits/r191-mcp-face-live/r191-mcp-face-live.mjs`
Worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
Host: pristine test-use `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/deepseek-harness-test-use` @ `639ed01539`

## Witness table

| id | what was observed | verdict | evidence |
| --- | --- | --- | --- |
| W1-B | member model request lists the row server tool mcp__<S>__ping (the async handshake landed on the model-visible surface) | **OBSERVED** | mcpTools=["mcp__r191_row_srv__ping"] |
| W1-C | the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w1-mcp | **NOT OBSERVED** | toolResults=["Error: a5sf: the Member's managed realm is INVALIDATED — EVERY tool call is REFUSED. Member \"inst-0w8lf3t0jlth\" (team \"team.r191-w1-face\", generation 0) has an "] |
| W1-E | the host itself reports the native-shadow invalidation with uncovered=[] (the non-MCP surface-change branch), so the realm, not the handshake, is what refused the call | **OBSERVED** | hostLog="a5sf: native tool shadow INVALIDATED (a5sf-native-invalidation/1): the Member tool surface changed after the native mount settled; uncovered=[]; managed tools are now REFUSED at admission, disposing every router fiber to restore the preset surface" |
| W1-INVALIDATION | after the MCP handshake there is NO A5SF_MEMBER_REALM_INVALIDATED in the host log / state / evidence sink / durable home text files | **NOT OBSERVED** | hitCount=1 filesScanned=31 |
| W2-A | the LEADER request body carries ZERO mcp__<P>__* names although the host declares the profile server P registered in that scope (mcp: deny masks it) | **OBSERVED** | leaderMcpTools=[] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]." |
| W2-A | the MEMBER request body carries mcp__<S>__ping and NO mcp__<P>__* although both servers are registered in that scope (allow [S] masks P; the row-configured S is exempt) | **OBSERVED** | memberMcpTools=["mcp__r191_row_srv__ping"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]." |
| W2-B1 | the MEMBER runtime text carries the TEAM identity sentence naming its own instance id and root session, and no "You are the root agent" line | **OBSERVED** | memberHasTeam=true namesInstanceAndRoot=true memberRoot=null |
| W2-B2 | the LEADER runtime text carries NO TEAM identity sentence (the correction is member-only, the Leader is not overridden) | **OBSERVED** | leaderHasTeam=false leaderRootIdentityQuote=null |
| W2-C | the UNASSIGNED member instance calling team_list_pending_control gets status=pending-control-listed, count=0, pending=[] (not a refusal) | **OBSERVED** | pendingResult="{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T16-37-05\",\"pending\":[],\"count\":0,\"truncated\":false}" |
| W2-B-mask | the #846(2) mask observation is present (tools.restrict was applied at setup AND re-synced), naming the denied preset server not the row server | **OBSERVED** | observations=["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T16-37-05' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-84432257ce3d23f3c47f1bab2c713b55' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"] |
| W2-D | the member executed mcp__<S>__ping and the live mini-MCP returned pong:s:w2-mcp (the async-handshake tool call is really dispatched, not refused) | **OBSERVED** | toolResults=["pong:s:w2-mcp","{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T16-37-05\",\"pending\":[],\"count\":0,\"truncated\":false}"] |
| W2-INVALIDATION | after the MCP handshake there is NO A5SF_MEMBER_REALM_INVALIDATED in the host log / state / evidence sink / durable home text files | **OBSERVED** | hitCount=0 filesScanned=34 |

Observed 10/12 witness items.

## Exact witness quotes

### W1 — home `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w1`

- rootSessionId: `session-r191-w1-team-r191mcp-2026-12-06T16-37-05`
- member instanceId: `inst-0w8lf3t0jlth`
- member childSessionId: `session-team-child-151d3a86c78988300a3f9eb5d04b796b`
- leader request mcp tools: `[]`
- member request mcp tools: `["mcp__r191_row_srv__ping"]`
- leader harness-global root identity quote: `(this host emits none)`
- leader carries the team identity sentence: `false`
- member team identity present: `true`; member identity names its instance+root: `true`; member root-identity quote: `(none)`
- MCP servers the host declares REGISTERED in the leader scope: `null`
- MCP servers the host declares REGISTERED in the member scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_row_srv\"]."`
- mcp-resources companion tools on the member surface: `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`
- host native-invalidation report lines: `["a5sf: native tool shadow INVALIDATED (a5sf-native-invalidation/1): the Member tool surface changed after the native mount settled; uncovered=[]; managed tools are now REFUSED at admission, disposing every router fiber to restore the preset surface"]`
- #846(2) mask observations: `[]`
- A5SF_MEMBER_REALM_INVALIDATED scan: 1 hit(s) across 31 text file(s)

- W1-B: OBSERVED — mcpTools=["mcp__r191_row_srv__ping"]
- W1-C: NOT OBSERVED — toolResults=["Error: a5sf: the Member's managed realm is INVALIDATED — EVERY tool call is REFUSED. Member \"inst-0w8lf3t0jlth\" (team \"team.r191-w1-face\", generation 0) has an "]
- W1-E: OBSERVED — hostLog="a5sf: native tool shadow INVALIDATED (a5sf-native-invalidation/1): the Member tool surface changed after the native mount settled; uncovered=[]; managed tools are now REFUSED at admission, disposing every router fiber to restore the preset surface"
- W1-INVALIDATION: NOT OBSERVED — hitCount=1 filesScanned=31

### W2 — home `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/homes/r191-mcp-face-live/w2`

- rootSessionId: `session-r191-w2-team-r191mcp-2026-12-06T16-37-05`
- member instanceId: `inst-1fgi5gr1mecv`
- member childSessionId: `session-team-child-84432257ce3d23f3c47f1bab2c713b55`
- leader request mcp tools: `[]`
- member request mcp tools: `["mcp__r191_row_srv__ping"]`
- leader harness-global root identity quote: `(this host emits none)`
- leader carries the team identity sentence: `false`
- member team identity present: `true`; member identity names its instance+root: `true`; member root-identity quote: `(none)`
- MCP servers the host declares REGISTERED in the leader scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]."`
- MCP servers the host declares REGISTERED in the member scope: `"## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]."`
- mcp-resources companion tools on the member surface: `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`
- host native-invalidation report lines: `[]`
- #846(2) mask observations: `["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T16-37-05' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-84432257ce3d23f3c47f1bab2c713b55' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"]`
- A5SF_MEMBER_REALM_INVALIDATED scan: 0 hit(s) across 34 text file(s)

- W2-A: OBSERVED — leaderMcpTools=[] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\"]."
- W2-A: OBSERVED — memberMcpTools=["mcp__r191_row_srv__ping"] registeredServers="## MCP resource servers\n\nUse list_mcp_resources, list_mcp_resource_templates, or read_mcp_resource with one of these names as the server argument: [\"r191_profile_srv\",\"r191_row_srv\"]."
- W2-B1: OBSERVED — memberHasTeam=true namesInstanceAndRoot=true memberRoot=null
- W2-B2: OBSERVED — leaderHasTeam=false leaderRootIdentityQuote=null
- W2-C: OBSERVED — pendingResult="{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T16-37-05\",\"pending\":[],\"count\":0,\"truncated\":false}"
- W2-B-mask: OBSERVED — observations=["issue846: mcp capability mask on 'session-r191-w2-team-r191mcp-2026-12-06T16-37-05' denies 1 MCP tool name(s) (no allow-list)","issue846: mcp capability mask on 'session-team-child-84432257ce3d23f3c47f1bab2c713b55' denies 1 MCP tool name(s) (allow-list [r191_row_srv])"]
- W2-D: OBSERVED — toolResults=["pong:s:w2-mcp","{\"status\":\"pending-control-listed\",\"rootSessionId\":\"session-r191-w2-team-r191mcp-2026-12-06T16-37-05\",\"pending\":[],\"count\":0,\"truncated\":false}"]
- W2-INVALIDATION: OBSERVED — hitCount=0 filesScanned=34

## Deviations / disclosures

- The worktree dist has NO `plugin/live/agent-bindings.mjs`; the production glue is `plugin/vnext/agent-bindings.mjs` in this build. The kit uses that measured path.
- The SHIPPED `a5sf-governed-member` preset row is mounted with its `tool-web` row dropped (the bare `dsh web` profile has no `web` service), and a deployment-level `@deepseek-ai/dsh-terminal` row is added because the preset's persistent-bash row injects `terminals`. Both accommodations are kit-side; the shipped `cordis.patch.yml` is not edited.
- Row-only MCP server S is in the team row `config.mcpServers`; profile/preset server P is mounted by a profile-patch `@deepseek-ai/dsh-mcp-client` row and is NOT in the team row.
- The harness-global root-identity text `You are the root agent. Your name is "lead".` is a FIELD measurement (pinned by the product unit test `d3-member-identity-context`); this DSH build (0.2.0-rc.2) emits no occurrence of it anywhere in its source tree, so the "Leader keeps the harness-global entry" half of #846(1) cannot be shown as byte-identity here. The observable Leader-side witness is "not overridden: carries no team identity sentence".

## Why #845 still invalidates (diagnosis from the observed evidence)

- W1: the host logged `a5sf: native tool shadow INVALIDATED (a5sf-native-invalidation/1): the Member tool surface changed after the native mount settled; uncovered=[]; managed tools are now REFUSED at admission, disposing every router fiber to restore the preset surface`
  - the report says `uncovered=[]`, i.e. no managed native definition was lost: the invalidation is the "non-MCP model-visible name set changed" branch of the surface gate.
  - the only non-`mcp__` names the member surface carries that are MCP-related are the mcp-resources tools `["list_mcp_resource_templates","list_mcp_resources","read_mcp_resource"]`; they register on the FIRST MCP server of a scope (`@deepseek-ai/dsh-mcp-resources`: `registerTools` runs when the scope's provider set becomes non-empty), i.e. AFTER the first-macrotask baseline, and they do not match the `mcp__<server>__<tool>` filter added for #845.
  - so the #845 filter covers the `mcp__*` names but NOT their companion resource tools; in a world where the member's own row server is the first MCP server in its scope the realm is still invalidated. In the other observed world (W2) the companion tools pre-existed the baseline (the profile-level server P had already registered a provider in an ancestor scope), and that world shows no invalidation.
