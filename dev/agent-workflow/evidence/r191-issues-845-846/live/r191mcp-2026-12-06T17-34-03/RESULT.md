# R191 live verification — issues #845 / #846 / #847

Run: `r191mcp-2026-12-06T17-34-03`
Kit: `tests/kits/r191-mcp-face-live/r191-mcp-face-live.mjs`
Worktree: `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut`
Host: pristine test-use `/home/armourpiercer/projects/dsh-agent-team/.worktrees/vnext-a1-cut/tests/deepseek-harness-test-use` @ `639ed01539`

## Witness table

| id | what was observed | verdict | evidence |
| --- | --- | --- | --- |

Gating witnesses observed 0/0; advisory witnesses 0/0.

Advisory rows are recorded but do NOT decide the exit code: `W1-F3` (the optional file-write ask type) and `W1-F4` (the Leader notification line, which only exists when the row wires the notification port).

## Exact witness quotes

## Deviations / disclosures

- The worktree dist has NO `plugin/live/agent-bindings.mjs`; the production glue is `plugin/vnext/agent-bindings.mjs` in this build. The kit uses that measured path.
- The SHIPPED `a5sf-governed-member` preset row is mounted with its `tool-web` row dropped (the bare `dsh web` profile has no `web` service), and a deployment-level `@deepseek-ai/dsh-terminal` row is added because the preset's persistent-bash row injects `terminals`. Both accommodations are kit-side; the shipped `cordis.patch.yml` is not edited.
- Row-only MCP server S is in the team row `config.mcpServers`; profile/preset server P is mounted by a profile-patch `@deepseek-ai/dsh-mcp-client` row and is NOT in the team row.
- The harness-global root-identity text `You are the root agent. Your name is "lead".` is a FIELD measurement (pinned by the product unit test `d3-member-identity-context`); this DSH build (0.2.0-rc.2) emits no occurrence of it anywhere in its source tree, so the "Leader keeps the harness-global entry" half of #846(1) cannot be shown as byte-identity here. The observable Leader-side witness is "not overridden: carries no team identity sentence".
- #847 kit-side authoring (disclosed, not product behaviour): the W1 member template carries a STATIC permission policy (`default: ask`, `allow: []`, `ask: [{tool: bash, resource: {kind: any}}]`, `deny: []`) so its governed shell call lands in the ask lane; W2 keeps the .47 policy-free shape so the mask/identity witnesses stay comparable. The LEADER template gained `team_resolve_control` (to decide the ask it is shown) and `team_request_control` (so its LIVE input schema can be read for the boundary witness W2-F). None of these is product code; the blueprint is authored by the kit and archived under `w1/blueprint.yaml` / `w2/blueprint.yaml`.
- #847 the pending page is read through the REAL Team tool executor under the LEADER session id (`/__p6t6/tool` → `team_list_pending_control`, then `team_resolve_control` with `decision: deny`), because leaving the decision to a race between the Leader notification turn and the kit could lose the capture. When the row wires the control-notification port, the LEADER model turn ALSO lists the page; that model-visible copy is archived separately (`w1/r847-notification.json`) and is the basis of advisory witness W1-F4.
