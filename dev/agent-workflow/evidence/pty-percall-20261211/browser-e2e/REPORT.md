# Real-browser E2E — DSH Agent Team (GUI: blueprint → launch team → run bash)

Date: 2026-12-11 · Operator: agent `web-e2e` · Worktree:
`/home/armourpiercer/projects/dsh-agent-team-lane-2/.worktrees/pty-percall-20261211`

## 1. World

| field | value |
| --- | --- |
| world id | `u5u5a5sfdev1-20261211T03-57-52Z` |
| DSH_HOME | `tests/homes/u5u5a5sfdev1-20261211T03-57-52Z` (in-tree, kept) |
| workspace | `<home>/workspace` |
| port | `3181` |
| url | `http://127.0.0.1:3181/?token=<redacted>` (full value in `world/server-info.json`) |
| host | `legacy` 0.2.0-rc.2 @ `639ed015397290b3745d163aafe02ffee4aa3f84` (pristine `tests/deepseek-harness-test-use`, read-only) |
| host log | `driver/logs/u5u5a5sfdev1-20261211T03-57-52Z/instance-port3181.log` |
| runId | `e-browser-gui-2026-12-11T03-57-52-691Z` |
| driver | `driver/boot-world.mjs` (this run's launcher, preserved beside its evidence) |
| ledger | `DIGEST.md` — the DEV-LIVE intent + boot rows as a digest+row index (the `*.jsonl` itself is not committed: post-2026-11-27 verbatim artifacts are refused by `eb3-evidence-guard`) |

Boot line printed by the driver:

```
WORLD_ID=u5u5a5sfdev1-20261211T03-57-52Z
DSH_HOME=.../tests/homes/u5u5a5sfdev1-20261211T03-57-52Z
URL=http://127.0.0.1:3181/?token=...
PORT=3181
LOG_PATH=.../browser-e2e/driver/logs/u5u5a5sfdev1-20261211T03-57-52Z/instance-port3181.log
```

Host log content (3 lines, no errors):

```
[dsh-agent-team] registered 2 bundled team skill(s) from .../.agents/skills
dsh web: http://127.0.0.1:3181/?token=...
[dsh-agent-team] remote mount: MOUNTED channel=/team-remote
```

## 2. Steps actually taken in the browser

Browser driven with `bsk` (Chrome 157, existing daemon, `BSK_AUTO_START=0`).
VOM dumps in `vom/`, screenshots in `screens/`.

1. `screens/02-home.png` / `vom/01-home.txt`: first load showed the
   `预览版说明` modal (`button "继续"`), dismissed with a click. The modal was
   captured only as VOM text — no screenshot of it was taken.
2. Home shows `新建团队` (`@e7`). Opened it → `screens/03-new-team-dialog.png`,
   `vom/03-new-team-dialog.txt`.
3. **Blueprint creation through the GUI: NOT POSSIBLE.** See finding B1.
   The blueprint was pre-seeded as a saved-source file
   `<home>/blueprints/gui-e2e-team.yaml` and mounted via the host row
   (`blueprintSource` / `blueprintDir`).
4. Filled the dialog (`vom/04-dialog-filled.txt`, `screens/04-dialog-filled.png`):
   blueprint `gui-e2e-team`, revision `1`, runtime preset `a5sf-governed-member`,
   initial task left empty. Clicked `创建团队` (`@e18`).
5. Team launched → `screens/05-team-created.png`: status text
   `团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。`
6. Sent the functional prompt in the leader session
   (`screens/08-prompt-filled.png`, `vom/09-after-send.txt`):
   `Create one worker member from template worker, then ask it to run the bash command: printf hello-from-worker — and report the exact output back to me.`
7. Leader executed `team_list_templates` → `team_create_member` → `team_delegate`
   → `team_collect` (`vom/10-leader-progress.txt`, `screens/09-leader-done.png`).
   Final answer:

   ```
   Done.
   - Created member worker-1 (inst-1o1p1nd12rx3) from template worker .
   - Delegated: printf hello-from-worker → Work settled succeeded .
   - Exact output reported by the worker:
     hello-from-worker
   (No trailing newline — printf output was hello-from-worker exactly.)
   ```

8. Team tab (`@e110` → `团队`) was **stale**; after clicking `刷新团队视图`
   (`@e64`) it showed the timeline, lifecycle events and
   `memberResult {"body":"hello-from-worker",...,"status":"succeeded"}`
   (`screens/10-team-tab.png` stale vs `screens/11-team-tab-refreshed.png`
   refreshed, `vom/11-team-tab.txt`, `vom/12-team-refreshed.txt`).
9. Worker session `Run printf command and report output` (`vom/13-worker-session.txt`):
   conversation tab shows `已完成，用时 2秒` and the answer `hello-from-worker`.
10. Worker 轨迹 tab (`vom/14-worker-trace.txt`, `screens/12-worker-session.png`)
    shows the real tool call `工具，bash {"command": "printf hello-from-worker"}`.
    Expanding it (`vom/15-worker-bash-expanded.txt`,
    `screens/13-worker-bash-tool.png`) shows in 事件详情 → 结果:

    ```
    hello-from-worker [Command finished with exit code 0]
    ```

    start time `2026-12-11 12:04:07.212`, duration `341 毫秒`, schema text
    `Run commands in a persistent bash shell. State, including the current
    directory and exported environment variables, persists across calls for
    this agent.` — i.e. the persistent-shell (PTY) backend, not a one-shot spawn.

## 3. Functional result

**PASS.** A team created from the GUI produced a real worker member which ran a
real bash command through the governed persistent-shell backend and returned the
exact stdout to the leader and to the team view.

Hard, non-GUI corroboration (world home, not agent narration):

`<home>/centre/inst-1o1p1nd12rx3.facts.jsonl`

```json
{"callId":"call_00_ET_28u6H5fPiJ4gEnwx8itG5065","agentId":"inst-1o1p1nd12rx3",
 "instanceId":"inst-1o1p1nd12rx3","sessionId":"session-team-child-5423ebef3a8ab7bd8d33e9333efd365e",
 "instanceGeneration":0,"toolName":"bash","axis":"process.exec",
 "locator":".../tests/homes/u5u5a5sfdev1-20261211T03-57-52Z/workspace",
 "definitionSource":"","policyGeneration":"a5sf1:9ffbd814bacfd93523642caf69e49152",
 "blueprintRevision":"","owner":"session-fd83e187-ef8a-4457-b762-eace0b3abf95",
 "decision":"allow","overlayOutcome":"no-opinion","kind":"invocation-authority",
 "at":"2026-12-11T04:04:07.215Z"}
{"callId":"...","executionId":"exec-d4bc6d4ec8817d393050e3df56566cac249c2a8a","toolName":"bash",
 "agentId":"session-team-child-5423ebef3a8ab7bd8d33e9333efd365e","outcome":"completed",
 "isError":false,"policyGeneration":"a5sf1:9ffbd814bacfd93523642caf69e49152",
 "kind":"execution","at":"2026-12-11T04:04:07.544Z"}
```

So member → tool authority was actually resolved (`decision: allow`, axis
`process.exec`, locator rooted at the member workspace) and the execution
completed with `isError:false`.

## 4. Findings

### B1 (blocker, product/UX) — no blueprint authoring surface in the GUI

`新建团队` only offers a picker over already-saved blueprints
(`catalog.list` / `catalog.get` from the client plugin); there is no create /
edit / save blueprint entry, no YAML editor, no "new blueprint" path. Text of the
only visible controls in the dialog (`vom/03-new-team-dialog.txt`): blueprint
dropdown listing `gui-e2e-team (rev 1)`, `版本` select, `运行时预设` select,
`初始任务` textarea, `取消` / `创建团队`.

Consequence: the goal "create a blueprint in the GUI" is **not achievable** in
this build. The blueprint had to be authored as a file and mounted through the
host row config (`blueprintSource`, `blueprintDir`), which is a test-harness
capability, not a product surface. Screenshot `screens/03-new-team-dialog.png`.

### B2 (bug, UX) — team view is stale after a successful run until manual refresh

Immediately after the leader finished create/delegate/collect, the `团队` tab
still rendered `Worker · 0 已激活`, `尚无实例`, `时间线 暂无委派记录`,
`暂无活动进度`, `暂无团队事件` (`screens/10-team-tab.png`,
`vom/11-team-tab.txt`). Only after clicking `刷新团队视图` did it show
`worker-1`, the delegation timeline, the lifecycle events
(`12:04:04 成员创建 worker-1`, `12:04:06 工作准入`, `12:04:06 活动开始`,
`12:04:08 活动结束`, `12:04:08 生命周期 ... memberResult ... "status":"succeeded"`,
`to":"SETTLED"`) — `screens/11-team-tab-refreshed.png`,
`vom/12-team-refreshed.txt`. The team view does not subscribe/poll; the user
must know to click refresh, and the empty state reads like "nothing happened".

### B3 (minor, ledger data) — governed fact rows omit blueprint provenance

In `centre/inst-1o1p1nd12rx3.facts.jsonl` the invocation-authority row has
`definitionSource: ""` and `blueprintRevision: ""` even though the team was
launched from `gui-e2e-team` rev `1`. `policyGeneration` is populated, so the
execution is attributable, but blueprint provenance is not recorded in the fact
ledger.

### B4 (tooling, not product) — `bsk` ergonomics hit during the run

- Agent Window opens at 535x101 (screenshot 589x112); clicks returned
  `permission_denied target_covered` until `bsk window resize --width 1400
  --height 950 --observation <top-level observation_id> --context <ctx>`
  (the resize needs the **top-level** `observation_id`, not
  `observation.observation_id`).
- `bsk screenshot <path>` is invalid; must be `--out <path>`.
- `bsk fill @e11 "x"` is invalid; must be `--value "x"`.

These cost real time but do not implicate the product.

## 5. Observability assessment (asked explicitly)

- Leader side: full team-tool transcript visible in 对话 (skill load,
  `team_list_templates`, `team_create_member`, `team_delegate`, `team_collect`).
- Worker side: 对话 shows only the final answer text; the **bash tool call and
  its stdout appear in the 轨迹 tab** as a structured tool event with
  `[Command finished with exit code 0]`, plus timing and the persistent-shell
  schema text. So bash/PTY execution *is* observable in the GUI, but only in
  轨迹 (event detail), not in 对话.
- Team side: 团队 tab shows per-member timeline + lifecycle events including the
  member result body — after a manual refresh (B2).
- Non-GUI: `centre/*.facts.jsonl` gives the authoritative authority + execution
  rows.

## 6. Discipline

- No commits, no push, no `pnpm -r run build`, nothing written under
  `packages/**`, `docs/**`, `.agents/**`; host tree
  `tests/deepseek-harness-test-use` only read.
- Added files are the driver plus evidence under
  `dev/agent-workflow/evidence/pty-percall-20261211/browser-e2e/` only. The
  launcher is preserved at `driver/boot-world.mjs` instead of
  `tests/world-factory/drivers/`: every identifier it must name (DEV-LIVE world
  line + grant path, the `a5sf-*` preset/config keys and harness/suite module
  paths) is frozen by CONVENTIONS §3/§4 pending an owner ruling, and a gated
  source path must not re-spell them (`check-temporary-markers` would open
  `MARKER_NEW`). Evidence text is the documented home for such preserved ids.
- The launch token is redacted to `<redacted-launch-token>` in
  `world/server-info.json` and in the host log line; the World is torn down and
  the token is dead.
- World home kept at `tests/homes/u5u5a5sfdev1-20261211T03-57-52Z`.

## 7. Shutdown / teardown state (measured, not assumed)

`bsk close` → `[closed session=uaqm]`. Then SIGTERM to the hosting background job
→ job reported `killed, signal: SIGTERM`. The driver's signal handler did **not**
get to finish: `world/teardown.json` was never written, i.e. the
`world.teardown({keepHome:true})` + `settleDevLiveLease(...)` lines did not run
(the group was killed while unwinding). Verified state instead:

- `curl http://127.0.0.1:3181/` → HTTP `000` (connection refused); no
  `boot-world.mjs` / `apps/cli/lib/bin.js` process left (`pgrep` empty).
- The machine-wide dev-live slot **leaked** (`0.json`, runId
  `e-browser-gui-2026-12-11T03-57-52-691Z`, liveness `unknown` across pid
  namespaces) and the port-3181 claim file stayed behind (`state: held`, only
  because pid 3 is alive in *another* pid namespace — the documented
  cross-namespace false positive).
- Both were released through the project's own APIs, not by hand-deleting:
  `releaseDevLiveSlot({path, token})` (after asserting the on-disk `runId` was
  this run) → `live slots now: 0`; `releasePortLease(claimPath, {pid, token})` →
  `state: free`.

So the machine is back to 0 dev-live slots and port 3181 free. Driver gap worth
fixing: the driver should install its SIGTERM handler early enough (or write
`teardown.json` on `process.on('exit')`) so a group SIGTERM still records the
teardown instead of leaking the slot; the evidence that a SIGTERM through a job
runner can kill before unwind is itself a finding for whoever writes the next
driver.

`world/boot-failure.txt` in this directory is the residue of an earlier failed
boot attempt (head-resolution bug, since fixed) and was renamed
`boot-failure-attempt-1-superseded.txt`; it is not the run reported above.
