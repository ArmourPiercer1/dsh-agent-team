# r188-w2 — WORLD REPORT (tag `v0.3.0-trial.44`)

- world: `r188-w2`; host: DSH `0.2.0-rc.2` (rc.2); plugin: `dsh-agent-team@0.3.0-trial.44`
- port: `3291`; DSH_HOME: `<WT>/tests/homes/r188-w2`; workspace: `<WT>/tests/homes/r188-w2/trial-workspace`
- 全程 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`；
  无浏览器（无 `bsk`），无截图；所有结论只来自 HTTP 响应字节 + 宿主 console 文本 + 落盘 JSON。
- token / cookie 未写入证据：host 日志落盘前已 `token=REDACTED`；cookie jar 在 `$DSH_HOME/.probe/`，不在证据目录。
- 共 8 次 boot（tag 1–8），每次收尾 kill 整个进程组；最终 `portAfter=000`、`ss=EMPTY`（`port-after.txt`）。

**一句话结论：A PASS / B PASS / C PASS（码逐条对上；拒绝发生在 `member.create` 而非 brief 写的 `team.create`，见 C 与 UNKNOWN (b)）/ D PASS / E1 PASS / E2 PASS / G FAIL（leader 成员行 6/6 采样仍为 RUNNING 且无可对应活 turn）/ F 见末节。**

---

## A. 新建团队的归属与刷新后可见 — PASS

root `session-3be82910-1757-40c8-8b19-871ebf937e6e`（客户端自行 mint，`A-root.txt`；**没有**先 `session/create`）。

1. `workspace.json` 初始（`A-workspace-before.json`）：唯一 workspace `d5e1585c-…7489`，
   path=`<WT>/tests/homes/r188-w2/trial-workspace`，`sessionIds: []`。
2. `team.create` v2（`A-create-args.json` → `A-create.json`，HTTP 200）：
   ```
   result.ok:true
   data.path:"fresh-root"
   data.durable.wrote:true
   data.durable.teamSession.rootSessionId:"session-3be82910-…"
   data.durable.teamSession.createdAt:"2026-12-06T11:08:19.280Z"
   data.bind.admissionCode:"ADMISSION_OPEN"
   ```
3. 立刻读 `workspace.json`（`A-workspace-after-create.json`）：
   `sessionIds:["session-3be82910-…","session-03fa9c4d-…"]`（后者是第一次 A 尝试，见 `attempt1-A/`）
   → **新建 root 立刻出现**。
4. `team.listRoots` v3（`A-listroots-after.json`）：新 root 在列，
   `defaultWorkspace` 精确等于 trial-workspace，`createdAt 11:08:19.280Z`，`memberCount:1`，`live:true`。
5. `session/events` 在 rc.2 不存在：`POST /api/session/events` → **HTTP 404**，正文纯文本 `not found`
   （`A-events-before-restart.json`）。按已知 rc.2 差异改用 `session/page`
   （`A-page-args.json`，`throughSeq:2`）：`A-page-before-restart.json` 3 条记录
   `0:permission/preset 1:sandbox/mode 2:approval/policy`。
6. **整机重启**（kill 进程组 → boot tag 2 → 重新 `GET /?token=` 拿新 cookie）后：
   - `A-workspace-after-restart.json`：两个 root 仍在 `sessionIds`；
   - `A-listroots-after-restart.json`：root 仍在列，`defaultWorkspace` 不变，`live:true`；
   - `A-page-after-restart.json`：同样 3 条记录（seq0–2，类型相同，时间戳未变）。

**A: PASS**。证据：`A-workspace-before.json` `A-create-args.json` `A-create.json`
`A-workspace-after-create.json` `A-listroots-after.json` `A-events-before-restart.json`
`A-page-before-restart.json` `A-workspace-after-restart.json` `A-listroots-after-restart.json`
`A-page-after-restart.json` `A-root.txt` `host-1.log` `host-2.log` `attempt1-A/`。

---

## B. 正在运行的成员能否看见“我的执行被批准了” — PASS

团队/worker：`session-5654c9a9-…c9dce3` / `inst-1f0i8cv1ep8b`
（子会话 `session-team-child-0aa2da0fb59d0f15820981bd0081e30b`，`B-member-create.json`）。

1. 给 worker 发一条 12 文件长任务（`B-send-args.json` → `B-send.json`）后，第一次轮询即
   `lifecycle=CREATED running=true`（`B-run.log`；`B-running-sessionlist.json`）。
2. 动态权限变更 `override.mutatePermission`（v7，mutationId `c196feb5-254d-4c7a-9d22-e6fc6b46830a`）：
   - attempt 1（`B-mutate-attempt1.json`）：`{"changed":false,"reason":"mutation-proposal-pending"}`
   - `intervention.list` → `int-case-0y59ib11p1fc3o08oc55r0sb`；`intervention.act allow`
     （`B-intervention-act.json`）
   - attempt 2（`B-mutate-attempt2.json`）：`{"changed":true}`，时间 `2026-12-06T11:10:33.654Z`。
3. `changed:true` 的那一刻 worker 仍在跑：`B-sessionlist-after-changed.json` 中该子会话
   `running:true`（`B-run.log`: `after-changed running=true lifecycle=CREATED`）。
4. worker 自己的会话记录里**确实出现**通知（`B-notice.txt`，`B-child-page-final.json`）：
   ```
   seq=21 time=…433662 type=agent/inbox/spliced target=next-step
   [team-perm-changed team=session-5654c9a9-… instance=inst-1f0i8cv1ep8b generation=1]
   mutationId: c196feb5-254d-4c7a-9d22-e6fc6b46830a
   changedAt: 2026-12-06T11:10:33.654Z  actor: human  ruleCount: 1
   reason: probe B: grant echo probe while running
   "This notification is AWARENESS ONLY — it is never authorization evidence."
   ```
   命中数：`records=22 permChangedHits=1`。

**B: PASS**。证据：`B-create.json` `B-member-create.json` `B-send.json` `B-running-sessionlist.json`
`B-mutate-attempt1.json` `B-intervention-*.json` `B-mutate-attempt2.json` `B-sessionlist-after-changed.json`
`B-child-page-final.json` `B-notice.txt` `B-run.log`。

---

## C. ask 车道兑现不了：拒绝必须说出自己是谁 — PASS（码逐条对上；触发 RPC 有偏差）

夹具 sha256 `24916254e2d25f9b69f84f6102b318f1975d4de871b1e3f7658623266acf7adc`，只读原件
`/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/C-ask-unenforceable.yaml` **原样复制**到
`$DSH_HOME/blueprints/`（未改一字节）。

1. 加载成功：`catalog.list`（`C-catalog-list.json`）中 `r186.ask.unenforceable` revision 1
   `migrationState:"current"`；`catalog.get`（`C-catalog-get.json`）HTTP 200、`result.ok:true`、真实蓝图内容。
2. `team.create` v2（`C-create-args.json` → `C-create.json`）：HTTP 200 **`ok:true`**，创建 root
   `session-e24b1fcf-f593-4948-bd1b-be9c53eb50d7`（leader 行 `inst-leader`）。**这一步没有拒绝**
   （brief 第 3 步预期 `team.create` 即产生拒绝；实际拒绝在下面的 `member.create`，见 UNKNOWN (b)）。
3. 实例化该蓝图的 `worker`（`member.create` v9，`C-member-create-args.json` → `C-member-create.json`）：
   HTTP 200、`result.ok:false`，**逐条对上本轮判定重点**：
   ```
   error.code   = "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED"           ← 外层码（不是 DURABLE_WRITE_FAILED / internal-error）
   error.details.cause.code = "TEAM_RUNTIME_POLICY_RESOLUTION_FAILED"
   error.details.cause.details.causeCode   = "MEMBER_ASK_UNENFORCEABLE"
   error.details.cause.details.causeName   = "TeamServiceInstallError"
   error.details.cause.details.providerCode= "ACTIVATION_CHILD_SESSION_CREATION_FAILED"
   error.details.cause.details.source      = "activation-provider"
   error.details.cause.details.instanceId  = "inst-1m081an14o2w"
   ```
   消息原文（一字未改，节选完整句）：
   > `activation: child-session creation failed for member 'inst-1m081an14o2w': TeamServiceInstallError:
   > MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares capabilities.permissions.ask for tool 'write'
   > on exact locator '/work/report.md', but the bound blueprint's memberIoCeilings[0].io.write
   > (mode 'restricted', allow ["/work"]) GRANTS that same operation without asking. The governed admission
   > plane reads the ceiling lane only (the template ask rule is not represented in it), so this composition
   > would silently execute what the template asked a human to decide (fail-open). An ask is a DECISION, not
   > an OS/ceiling grant: it cannot be compiled into a path lane. Authoring fix: move the hold into the lane
   > the admission plane reads — add '/work/report.md' to memberIoCeilings[0].io.write.ask (and drop the
   > overlapping allow entry if both cannot be authored) — or remove the ask rule from
   > capabilities.permissions.ask.`
4. 副作用：
   - `team.getProjection`（`C-after-projection.json`）：members **只有** `inst-leader/leader/RUNNING`，
     **没有 worker 行**（`C03-projection.json` 为 create 后、member.create 前，同样只有 leader）；
   - `intervention.list`（`C03-intervention-list.json`、`C-after-interventions.json`）：`items: []`；
   - `/work/report.md`、`trial-workspace/report.md`、`trial-workspace/work/report.md` 均 **ABSENT**
     （`C-absence-check.txt`、`C2-absence-check.txt`）；
   - `session_bindings` 中该 root 只有 `team-root` 绑定（`final-run.log`），被拒实例无子会话；
   - **残留观察（不改变判定）**：被拒的装配在 `team_domain.json.tables.operations` 留下
     `op-1k35hrs0ajondd0bxy0oe0cy`，`phase:"PREPARED"`，intent=`provision-member-instance`
     （`C-leftover-operation.txt`）。与 r186 同型残留。

**C: PASS**（外层码 / causeCode / causeName / providerCode / 消息点名的模板·工具·路径·修法全部对上；
无 worker、无子会话、无文件、无 pending intervention）。偏差：拒绝发生于 `member.create`，`team.create` 本身成功。
证据：`C-catalog-list.json` `C-catalog-get.json` `C-create.json` `C-member-create.json`
`C-after-projection.json` `C03-intervention-list.json` `C-after-interventions.json` `C-absence-check.txt`
`C2-absence-check.txt` `C-leftover-operation.txt` `C-run.log`/`C2-run.log`。

---

## D. 有 ask 车道但 envelope 没有 `request-control` — PASS

夹具 sha256 `c269fb2e8a3a7348357eed7c66d17e3d8232b2f554d3cdd22f0daa7c9b667d10`，原样复制。

1. `catalog.list`（`C-catalog-list.json`）：`r186.ask.without.control` 在列，revision 1，
   `migrationState:"unreadable"`，`broken` 文本点名 `request-control` 与作者修法。
2. `catalog.get`（`D-catalog-get.json`）：HTTP 200、`result.ok:false`：
   ```
   error.code = "TEAM_BLUEPRINT_SOURCE_INVALID"
   error.details.cause.details.code       = "MEMBER_ASK_WITHOUT_CONTROL"
   error.details.cause.details.path       = "$.memberEnvelopes[0].envelope.allow"
   error.details.cause.details.askTools   = ["write"]
   error.details.cause.details.sourceName = "D-ask-without-control.yaml"
   ```
   消息点名 `request-control` 并给出“add 'request-control' to memberEnvelopes for 'worker' …”修法。
3. 同 id `team.create`（`D-create-args.json` → `D-create.json`）：同一原因拒绝，外层码与 details 路径同上，
   不是 `internal-error`；`D-absence-check.txt` 显示该 root 在 `team_domain.json` 中 0 次。

**D: PASS**。证据：`C-catalog-list.json` `D-catalog-get.json` `D-create.json` `D-absence-check.txt`。

---

## E. 既有真实流程回归 — E1 PASS / E2 PASS

### E1 — Leader → worker → bash(ask) → Officer → allow → 执行 → 结果

团队 `session-02d1f086-cc0f-45c2-a941-2056e9721e95`（`E-create.json`）。只给 Leader 发**一条**
`session/prompt`（`E-prompt-args.json` → `E-prompt.json`：`accepted:true`），此后由产品自主推进。

Ordered facts（`E-ledger-final.json`）：
```
seq18  control-request-recorded   requestId ctrl-0ycanx81g8fgpb0rmkh0a00k  case case-02yxk530jeisew0j23hy108r
seq19  team-review-wake-routed    → Officer 子会话
seq20  team-review-wake-delivered
seq21  control-decision-recorded  decision "allow"
seq22  activity-interval-closed   progress "completed"
seq23  member-lifecycle-changed   RUNNING→SETTLED  result {status:"succeeded", body:"stdout:\n\n```\nhello\n```…"}
```
Officer 页（`E-officer-page-final.json`）：seq17 `pending-control-listed`（含 ctrl-0ycanx…）→
seq22 `team_resolve_control`（11:12:13.377Z）→ seq23 `{"status":"control-resolved",…}`。
Worker 页（`E-worker-page-final.json`）：seq20 `tool/call bash` → seq21 `tool/result`
`"hello\nEXIT_CODE=0\n[Command finished with exit code 0]"`（11:12:13.780Z）→ seq27 `turn/end completed`。
决策(11:12:13.377Z) 在 bash 结果(11:12:13.780Z) 之前；结果落盘后 interval closed + lifecycle SETTLED。

Operations（`E-operations-status.txt`）：该团队仅 2 行，均 `phase:"COMMITTED"`，**无 `PREPARED` 残留**；
`intervention.list`（`E-interventions-final.json`）：`items: []`。

**E1: PASS**。

### E2 — agentPresets

`agentPresets/list`（`E2-agentpresets-list.json`）同时包含 `{"id":"team-standard","order":60}` 与
`{"id":"team-cordis","order":61}`。
`agentPresets/read`（参数名是 `agentPreset`；`{"id":…}` 会被 `gateway/arguments-invalid` 拒）两者均 HTTP 200：
`E2-preset-team-standard.json` content **5489 字符 / 100 行**；
`E2-preset-team-cordis.json` content **5376 字符 / 97 行**；均以真实
`- id: persona\n  name: '@deepseek-ai/dsh-persona'` 开头，内容不同，不是空壳。

**E2: PASS**。证据：`E-prompt.json` `E-ledger-final.json` `E-officer-page-final.json`
`E-worker-page-final.json` `E-operations-status.txt` `E-interventions-final.json` `E-sessionlist-final.json`
`E2-agentpresets-list.json` `E2-preset-team-standard.json` `E2-preset-team-cordis.json` `EG-run.log`。

---

## G. 团队徽标的数据源会不会“卡在运行中” — FAIL

复用 E 的团队；bash 任务确认完成（worker `SETTLED`，`turn/end completed`，operation COMMITTED）后
立即采样 6 次、间隔 10 秒（`G-samples.jsonl`，每次 `team.getProjection` v9 + `session/list` + `team.listRoots` v3）：

| # | 时间 (UTC) | officer | worker | leader | session/list running |
|---|---|---|---|---|---|
| 1 | 11:12:19 | SETTLED | SETTLED | **RUNNING** | `session-02d1f086…`（leader 根会话） |
| 2 | 11:12:29 | SETTLED | SETTLED | **RUNNING** | `session-02d1f086…` |
| 3 | 11:12:39 | SETTLED | SETTLED | **RUNNING** | 无 |
| 4 | 11:12:49 | SETTLED | SETTLED | **RUNNING** | 无 |
| 5 | 11:12:59 | SETTLED | SETTLED | **RUNNING** | 无 |
| 6 | 11:13:09 | SETTLED | SETTLED | **RUNNING** | 无 |

- worker/officer 已是终态；`pendingControlCount` 6 次均为 0；operation 全 COMMITTED。
- **leader 成员行 6/6 采样都是 `lifecycle:"RUNNING"`**；它的活 turn 只在 sample 1–2 存在
  （根会话 `running:true`），sample 3–6 已 `running:false`，但成员行没有回到终态。
  leader 是 root 绑定成员（无 `childSessionId`，`sessionRunning:null`）。
- 按 brief 的字面 PASS 标准（“任何成员/子会话/operation 都不再显示为运行中…若有东西一直显示为运行中且
  没有对应的活 turn → FAIL”）→ **FAIL**。

限定说明（诚实边界）：本轮只测数据源；**不知道 GUI 徽标实际读哪个字段**（member.lifecycle / session.running /
其他）。因此本项只能断言“`team.getProjection` 的 leader 成员行在任务完成后仍持续报 RUNNING”，
**不能**据此写“GUI 徽标已坏/已修好”。

证据：`G-samples.jsonl` `G-proj-1..6.json` `G-sessionlist-1..6.json` `G-roots-1..6.json`
`E-projection-final.json` `EG-run.log`。

---

## F. 诚实性自检

- **看到**：上列所有 HTTP 响应字节（HTTP 状态、`result.ok`、`error.code`/`details`、`records`/seq、
  `workspace.json`/`team_domain.json` 落盘字节、host 日志行、port/ss 输出）。
- **推断**：A 的“刷新后可见”以“重启后 workspace.json + listRoots + session/page 仍成立”代理（无浏览器渲染）；
  E 的链路顺序由 ledger fact 序 + Officer/Worker 工具调用时间戳重建；G 的“无活 turn”以
  `session/list.running === false` 判定。
- **UNKNOWN**：见 `result.json#unknowns`（`session/events` 等 rc.2 端点不存在；C 的拒绝触发 RPC 与 brief 不同；
  GUI 徽标真实数据源未知；世界内交接时已存在的 `team-root` 状态）。
- **真实浏览器 GUI 未打开**：本机无 `bsk`，全程没有 GUI、没有截图、没有 DOM 推断；
  任何“GUI 已修好/已坏”的结论都不由本报告提供。

---

## 文件索引（本目录）

脚本：`lib.sh` `run-A.sh` `run-CD.sh` `run-C2.sh` `run-B.sh` `run-EG.sh` `run-E2.sh` `run-final.sh`。
原始响应：`A-*.json` `B-*.json` `C-*.json` `D-*.json` `E-*.json` `E2-*.json` `G-*.json` `final-sessionlist.json`。
结果：`REPORT.md` `result.json` `port-after.txt`。
