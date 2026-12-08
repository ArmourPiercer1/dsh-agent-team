# r189-w4 — WORLD-AGENT-BRIEF-45 实测报告（插件 `dsh-agent-team@0.3.0-trial.45`，宿主 rc.2，port 3297）

世界：`tests/homes/r189-w4`；工作区 `…/tests/homes/r189-w4/trial-workspace`（唯一注册 workspace
`9dce7cbc-cfe6-4c89-9f1a-5cfe4e0494fc`）。所有证据在 `.artifacts/r189/fleet/evidence/r189-w4/`。
**真实浏览器 GUI 从未打开**（本机无 bsk）；全部结论来自 HTTP 响应字节、落盘 JSON、宿主 console 文本。

| 项 | 结论 |
| --- | --- |
| A 新建团队归属 / 重启后可见 | **PASS**（`session/page` records=0，见 A.6 说明） |
| B 运行中成员看见批准通知 | **PASS** |
| C 永久拒绝 + 账本收尾 + 重放 | **FAIL**（C1–C5/C7 PASS；**C6 同 token 重放错误码不符契约**） |
| D ask 无 request-control（加载期拒绝） | **PASS** |
| E 真实委派链 + 两个 team preset | **PASS** |
| F 诚实性自检 / PREPARED | 见 F（`PREPARED=none`） |
| G 徽标数据源是否卡在运行中 | **FAIL**（leader 成员行 6/6 采样 RUNNING，无活 turn） |
| H 已知边界（rc.5 空孤儿子会话） | 本世界 rc.2：**本轮 0 个**；既有 5 个子会话均有 COMMITTED operation 绑定 |

---

## A. 新建团队的归属与刷新后可见 — PASS

1. `workspace.json` 初始：`tables.workspaces.9dce7cbc…` → path `…/r189-w4/trial-workspace`，
   `sessionIds` 只有 `team-root`。
2. mint root `session-e9e1f280-bf45-4787-ae19-5d9e1e3ca931`（未调 `session/create`）。
3. `team.create` v2（`trial-team` rev 4）→ `result.ok:true`，`durable.teamSession.rootSessionId` =
   `session-e9e1f280…`，`defaultWorkspace` = 上述 path（`A-create.json`）。
4. **立刻**读 `workspace.json`（`A-workspace-after-create.json`）：该 workspace `sessionIds` =
   `["session-e9e1f280-bf45-4787-ae19-5d9e1e3ca931"]` → 立刻可见 ✅
5. `team.listRoots` v3（`A-listroots-after-create.json`）：新 root 在列，
   `live:true`、`memberCount:1`、`defaultWorkspace` 相同 ✅
6. `session/page`（`address={"kind":"session","sessionId":<root>}`，`throughSeq` 用 projection 游标）：
   `ok:true`，`records:0`（`A-page-after-create.json`）。**说明**：该 root 全程没收到任何
   `session/prompt`（A 项不需要），事件流本来就是空，因此 records=0 不是失败；端点是可用的。
7. **重启**（12:38:22Z 新 boot，`boot-r189-w4.log` 第 18 行起；登录新 token/cookie）后：
   - `workspace.json` 仍含该 root（`A-workspace-after-restart.json`）✅
   - `team.listRoots`：`live:true`、`memberCount:1`、`defaultWorkspace` 不变 ✅
   - 宿主日志第 24 行：`[dsh-agent-team] ISSUE #826: revived durable Team root
     'session-e9e1f280…' in-process (live Leader + team tool surface)` ✅
   - `session/page` 仍 `ok:true`、records=0（同上说明）✅

证据：`A-create.json` `A-workspace-after-create.json` `A-workspace-after-restart.json`
`A-listroots-after-create.json` `A-listroots-after-restart.json` `A-page-after-create.json`
`A-page-after-restart.json` `A-run.log`。

## B. 正在运行的成员能否看见“我的执行被批准了” — PASS

- 团队 = A 的 `session-e9e1f280…`；`member.create` v9 建 `worker-b` → `inst-0c53zpo1aaq3`，
  子会话 `session-team-child-9eadbfcb180920e92852b63347ea36b3`（`B-member-create.json`）。
- `member.send` 派一条 12 文件读取任务后，worker 处于 RUNNING：`session/list` 该子会话
  `running:true`（`B-sessionlist-after-changed.json`），projection 该成员 `lifecycle:"CREATED"`、
  `childSessionId` 已绑定（`B-running-projection.json`）——这是我在 `changed:true` **当时**看到的状态。
- `override.mutatePermission` v7：第一次 `{"changed":false}`（proposal pending）→ `intervention.list`
  找到 approval → `intervention.act allow` → 原样重发 → `{"changed":true}`（`B-mutate-attempt2.json`）。
- worker 会话记录（`B-child-page-final.json`，共 158 条）里确实有通知：
  - seq 19 `agent/inbox/spliced`，`data.target:"next-step"`，time `1796560819559`；
  - seq 26 `user/message`，time `1796560827448`，文本
    `[team-perm-changed team=session-e9e1f280… instance=inst-0c53zpo1aaq3 generation=1]`（`B-notice.txt`）。

## C. 被永久拒绝的 member.create — FAIL（C6）

夹具 `C-ask-unenforceable.yaml` 从 `.artifacts/r188/fixtures/` 复制（**brief 写的
`.artifacts/r189/fixtures/` 不存在**，r189 README-infra 已说明夹具在 r188），sha256 一致
（`C-fixture-sha256.txt`）。

1. `catalog.list`：`r186.ask.unenforceable` revision 1 在列；`catalog.get`
   （`blueprintRevision:1`；**注意字段名是 `blueprintRevision`，不是 `revision`**）→ `ok:true`，
   rev "1"（`C-catalog-get.json`）✅
2. `team.create` v2 → `ok:true`，root `session-6d1aa1c4-62f3-4398-b57a-5279f5ca6004` ✅
3. 固定 requestToken `TK-C-3e56275e-f71d-42ff-85f8-6ede80aa9507`（写在 `C-token.txt`），
   `member.create` v9（`caller.kind:"human"`、`caller.humanId:"team-root"`、`delegationTemplateId:"worker"`、
   `payload.label:"w-ask-C"`）→ HTTP 200 / `result.ok:false`：
   - 外层 `code` = **`TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`** ✅
   - `details.cause.details.causeCode` = **`MEMBER_ASK_UNENFORCEABLE`** ✅
   - `details.cause.details.causeName` = **`TeamServiceInstallError`** ✅（同级字段：
     `source:"activation-provider"`、`providerCode:"ACTIVATION_CHILD_SESSION_CREATION_FAILED"`、
     `instanceId:"inst-1godrrj1hyb7"`、`rootSessionId:"session-6d1aa1c4…"`）
   - `message` 原文点名模板/工具/车道并给修法：“MemberTemplate 'worker' declares
     capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the bound
     blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS that same
     operation without asking. … Authoring fix: move the hold into the lane the admission plane reads —
     add '/work/report.md' to memberIoCeilings[0].io.write.ask … ”（全文见 `C-member-create.json`）✅
   - 副作用为零：projection members 只有 `["leader"]`（`C-projection.json`）；`intervention.list`
     `items: []`（`C-interventions.json`）；`member_instances` 无 `inst-1godrrj1hyb7`；
     `<workspace>/work/` 目录根本不存在 → 无 `/work/report.md` ✅
4. **账本收尾**（`team_domain.json#tables.operations`，值需 `JSON.parse`）：
   `operationId op-12gq5v41n4yrnd148zt621n2`，`phase:"FAILED"`，`generation:2`，
   `childSessionId:null`，`failureDiagnostic` 全文（`C-failureDiagnostic.txt`）：

   ```
   activation: step 13 (child-session creation) was permanently refused for member
   'inst-1godrrj1hyb7' with cause 'MEMBER_ASK_UNENFORCEABLE' — the member was never created, and
   retrying under the same logical operation cannot succeed; fix the blueprint/template and start
   a new logical operation (a new requestToken)
   ```

   含 `MEMBER_ASK_UNENFORCEABLE` / `step 13` / `never created` ✅ → **本轮主修复生效**。
5. **同 token 重放（C6）— FAIL**：完全相同的 `member.create`（同一 `TK-C-…`）返回
   HTTP 200 `result.ok:false`，`code` = **`TEAM_RUNTIME_DURABLE_WRITE_FAILED`**
   （`C-member-create-replay.json`），不是契约要求的 `TEAM_RUNTIME_OPERATION_FAILED`：

   ```
   activation: the durable operation 'op-12gq5v41n4yrnd148zt621n2' for this logical activation is
   terminally FAILED (abandoned — the journal protocol never roll-forwards a FAILED row);
   start a new logical operation with a new requestToken
   ```

   同响应里 `details.cause.details.providerCode:"ACTIVATION_OPERATION_FAILED"`，
   `details.cause.details.failureDiagnostic` 是上面那条正确文本；`details.failureDiagnostic`
   这一层**不存在**（brief 期望在 `details.failureDiagnostic`）。
   好消息（也逐条验证）：**没有**多出 operation 行（全库 7 行：5 COMMITTED + 2 FAILED，`TK-C` 只 1 行）、
   没有第二次安装、没有第二个子会话。
6. 换新 token `TK-C2-d6564220-eefa-4c0f-a827-074da25da7d5` 再建 → 又是
   `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + 同一 `causeCode`，并**多一条** `FAILED` 行
   `op-1x57rhd1uqav9o018ggwj033`（generation 2，`C2-failureDiagnostic.txt`）✅

**C 结论：FAIL**（唯一失败点 C6 的错误码与 diagnostic 层级不符契约；其余全 PASS）。
证据：`C-create.json` `C-member-create.json` `C-member-create-replay.json` `C-member-create2.json`
`C-projection.json` `C-interventions.json` `F-operations-all.json` `C-run.log`。

## D. 成员有 ask 车道但 envelope 无 `request-control` — PASS

- 夹具复制到 `$DSH_HOME/blueprints/`，sha256 与源一致（`D-fixture-sha256.txt`）。
- `catalog.list`：`r186.ask.without.control` 在列，`revisionStates[0].broken` 已写明原因、
  `migrationState:"unreadable"`（`D-catalog-list.json`）。
- `catalog.get`（`blueprintRevision:1`）→ HTTP 200 `result.ok:false`，
  `code:"TEAM_BLUEPRINT_SOURCE_INVALID"`，`details.cause.details.code:"MEMBER_ASK_WITHOUT_CONTROL"`，
  message 点名 `request-control` 并给出加什么（“add 'request-control' to memberEnvelopes for
  'worker' …”）（`D-catalog-get.json`）。
- 同 id `team.create` → 同一 `code` / 同一 causeCode / 同一 message（`D-create.json`），不是 internal-error。
- 副作用：`team_sessions/operations/member_instances/permission_overlays` 前后计数完全一致
  （3/5/6/1，`D-baseline-counts.json` vs `D-after-counts.json`），`sessions/` 目录差集为空
  （`D-sessions-diff.txt`），无 `/work/report.md`（`D-report-md.txt`）。

## E. 既有真实流程回归 — PASS

### E1 真实委派链（Leader → worker → bash(ask) → Officer → allow → 执行 → 结果）

团队 root `session-33675f7a-3164-4393-ba17-1434641a86db`（`E-create.json`）。只给 Leader 发了**一条**
`session/prompt`（`E-prompt-args.json` → `accepted:true`），之后产品自主推进：Leader 建出
`worker-e`（`inst-1wqg2mf02odf` / `session-team-child-633e2955…`）与 Officer
（`inst-0gt96zj062ti` / `session-team-child-f0cf4116…`），并委派 `echo hello`。

账本顺序事实（`E-ledger-final.json`，`E-ledger-facts.tsv`）：

```
seq51 team-work-admitted
seq52 activity-interval-opened
seq53 control-request-recorded      requestId ctrl-0yb79391r8zsjg06fi0jj06x
seq54 team-review-wake-routed       → Officer 子会话
seq55 team-review-wake-delivered
seq56 control-decision-recorded     decision "allow"
seq57 activity-interval-closed
seq58 member-lifecycle-changed
```

Worker 页（`E-worker-page-final.json`）：seq20 `tool/call bash {"command":"echo hello"}`
t=1796561317854 → seq21 `tool/result` 文本 `hello\n[Command finished with exit code 0]`
t=1796561323059 → seq27 `turn/end completed`。
Officer 页（`E-officer-page-final.json`）：seq16 `team_list_pending_control`（seq17 结果
`pending-control-listed`，含 `ctrl-0yb79391…`）→ seq22 `team_resolve_control`（t=1796561322690，
结果 seq23 `{"status":"control-resolved","decision":{…}}`）。
决策(t=…322690) 在 bash 结果(t=…323059) 之前；结果落盘后有 interval-closed + 生命周期终态
（worker/officer 都 `SETTLED`，`E-projection-final.json`）。
Operations：该团队 2 行均 `COMMITTED`（`worker-e`、`Officer`）；全库 `PREPARED=0`
（`F-operations-all.json`）。`intervention.list` `items: []`。

### E2 agentPresets

`agentPresets/list`（`E-presets-list.json`）含 `team-standard`(order 60)、`team-cordis`(61)，
以及 `a5sf-governed-member`(50)。
`agentPresets/read` 参数名是 **`agentPreset`**（`{"id":…}` 会被 `gateway/arguments-invalid` 拒）：
- `E-preset-team-standard.json`：content 5489 字符 / 100 行
- `E-preset-team-cordis.json`：content 5376 字符 / 97 行
- `E-preset-a5sf-governed-member.json`：content 4419 字符 / 79 行
三者都以真实 `- id: persona` 开头、内容不同，不是空壳/不是 broken ✅

## F. 诚实性自检

- **看到**（原始字节）：A/B/C/D/E/G 的所有 HTTP 响应（状态码、`result.ok`、`error.code`/`details`、
  `records`/`seq`）、`workspace.json`、`team_domain.json`、子会话 journal（zstd 多帧逐帧解码）、
  宿主 console 行、`ss`/`curl` 输出。
- **推断**：A 的“刷新后可见”以“重启后 workspace.json + listRoots + session/page 仍成立”代理
  （无浏览器渲染）；E1 的顺序由 ledger fact 序 + 子会话工具调用时间戳重建；G 的“无活 turn”以
  `session/list.running === false` 判定。
- **UNKNOWN**：见 `result.json#unknowns`（GUI 徽标真实读取字段；宿主日志里根本没有
  `TeamServiceInstallError` 字样，因此 C6“日志里没有第二次安装”这条只能用 operation 行数/子会话
  数代理；世界交接时就存在的 `team-root` 状态）。
- **`PREPARED` 问题**：此刻 `team_domain.json` 里 **`PREPARED=none`**（共 7 行 operation：
  5 `COMMITTED` + 2 `FAILED`，逐条见 `F-operations-all.json`）。

## G. 团队徽标的数据源会不会“卡在运行中” — FAIL

复用 E1 的团队，worker 已 `SETTLED`（`turn/end completed`、结果已落盘、operation COMMITTED）。
采样 6 次、间隔 10 秒（`G-samples.jsonl`、`G-run.log`；每次 `getProjection` v9 + `session/list`
+ `listRoots` v3）。**诚实说明**：首次采样脚本把 `session/list` 参数当内联 JSON 传给 helper 导致
该路响应没落盘，故这一组是**重采**，起点在“确认完成”之后约 3.5 分钟（12:54:07Z 起），不是完成瞬间。

| # | 时间 (UTC) | officer | worker | leader | 团队子会话 running | `session/list` 全库 running |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | 12:54:07 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |
| 2 | 12:54:18 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |
| 3 | 12:54:28 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |
| 4 | 12:54:38 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |
| 5 | 12:54:48 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |
| 6 | 12:54:59 | SETTLED | SETTLED | **RUNNING** | 0 | 0 |

- worker/officer 终态、`pendingControlCount` 6 次均 0、operation 无 RUNNING、`listRoots` 的 root
  `live:true` 稳定。
- **leader 成员行 6/6 全是 `lifecycle:"RUNNING"`**，而 6 次采样里团队子会话 `running:true` 的数量都是 0
  （leader 是 root 绑定成员、无 `childSessionId`，没有活 turn 却持续 RUNNING）。
  按 brief 字面标准 → **FAIL**（与上一轮 .44 观察一致，本轮 `.45` 未改这一层）。
- 附带观察：6 次采样里 **三个成员的 `liveActivity.lastActivityAt` 都恰好等于采样时刻且逐次前移**
  （`2026-12-06T12:54:07.992Z` → `…12:54:59.154Z`），包括已 `SETTLED` 的 worker/officer —— 即 brief
  H.3 说的“`lastActivityAt` 永远新鲜”的已知读面行为，本轮**实测到**。
- 限定：只测数据源；**不知道** GUI 徽标实际读 member.lifecycle 还是 session.running，因此不能写
  “GUI 徽标已坏/已修好”。

## H. 本轮已知边界

1. **rc.5 空孤儿子会话**：本世界是 rc.2，**本轮被拒的 member.create 没有在磁盘上留下孤儿子会话**。
   磁盘上现有 5 个子会话**全部**被一条 `COMMITTED` operation 的 `childSessionId` 引用
   （`H-child-sessions.json`），不是孤儿：

   | 子会话 | 字节 | journal 记录数 | 绑定 operation |
   | --- | --- | --- | --- |
   | `…9eadbfcb180920e92852b63347ea36b3` | 79830 | 159 | worker-b（COMMITTED） |
   | `…0791cc1961ae617e6218acafcff6ce06` | 106763 | 221 | B 团队 Officer（COMMITTED） |
   | `…633e29552571b5c2a38a92787afce6f1` | 25593 | 29 | worker-e（COMMITTED） |
   | `…f0cf4116ab8f0c3f0c97f0474b40c8fa` | 32592 | 31 | E 团队 Officer（COMMITTED） |
   | `…e899c4025fb8a19be3ff6cfbb626cc76` | 441 | 5 | `team-root` 的 Officer（COMMITTED，世界交接时已存在） |

   `session_projcache/sessions/<id>.json` 的 `rows` 均为空对象（不是 `seq:-1`，是**没有行**）；
   5 个子会话都不在 `workspace.json#sessionIds` 里（符合“只有 root 会话注册”的设计）。
2. **GUI 从未打开**。
3. `lastActivityAt` 新鲜度：**观察到了**（见 G）——projection 成员的
   `liveActivity.lastActivityAt` 在 6 次采样里逐次等于“现在”，连已 `SETTLED` 的 worker/officer 也如此；
   成员对象本身没有 `lastActivityAt` 顶层字段（只有 `liveActivity.lastActivityAt` + `residency`）。

## 环境与收尾

- 每命令先 `unset` 七个代理变量；宿主 `setsid` 启动，日志 `.artifacts/r189/logs/boot-r189-w4.log`。
- 期间做过一次 A 项要求的内核重启（12:38:22Z），重启后重新登录（新 cookie）。
- 收尾：先停掉宿主作业，再独立复核端口（官方 `teardown-r189-w4.sh` 会连自己的进程组一起杀，
  返回 143 且无输出——它跑完后端口仍是 000，但为了可复核我用单独命令重测）：
  `portAfter=000`、`ss=EMPTY`（`port-after.txt`）；`ps` 中无 `dsh web --port 3297` 进程。
  过期的 `boot-r189-w4.pid`（内容 `2`，本环境的伪低 PID）已删除，避免下次 boot 被 double-boot 守卫拒。
- 未修改任何 tracked 文件、未做 git 操作。`git status` 里 `packages/remote/...`、`packages/runtime/...`
  及其 `dist/` 的改动是开发 lane 在本 worktree 的既有/并发改动（mtime 12:46Z 前后），
  **不是**本次测试产生；我的写入只落在 `.artifacts/r189/…` 与 `tests/homes/r189-w4/…`（均 gitignored）。

