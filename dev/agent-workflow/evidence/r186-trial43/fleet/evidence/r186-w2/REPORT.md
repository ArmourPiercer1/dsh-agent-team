# r186-w2 — WORLD REPORT (tag v0.3.0-trial.43)

- world: `r186-w2`
- host: DSH `0.2.0-rc.2` (rc.2), plugin `dsh-agent-team@0.3.0-trial.43`
- port: `3271`; DSH_HOME: `.worktrees/vnext-a1-cut/tests/homes/r186-w2`
- workspace: `a130e21b-4ff3-4f8e-821f-b868b50299ea` → `.../tests/homes/r186-w2/trial-workspace`
- boot: 1st `2026-12-06T10:20:37Z`, restart `10:24:22Z`, teardown `10:33:42Z`
- 所有命令均先 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`；所有 HTTP 走 `127.0.0.1:3271`。
- 证据目录 = 本目录；`token=` 与 cookie 值已 redact（`host-*.log`、`cookies*.txt`）。

**一句话结论：A PASS / B PASS / C PASS（外层码偏差，见 C 节）/ D PASS / E1 PASS / E2 PASS；F 见诚实性自检。portAfter=000。**

---

## A. 新建团队的归属与刷新后可见 — PASS

步骤与原始字节：

1. 建团前 `storages/workspace.json`（`A-workspace-before.json`）：唯一 workspace
   `a130e21b-4ff3-4f8e-821f-b868b50299ea`，`sessionIds: []`，`updatedAt 10:14:59.281Z`。
2. 客户端自行 mint `session-ab767154-fbd3-43b5-8751-9ea4657b162f`（**没有**先 `session/create`；`A-root.txt`）。
3. `team.create` v2（`A-create-args.json`：`blueprintId:"trial-team"`，`blueprintRevision:4`，`workspace:<path>`）→
   `A-create.json`（HTTP 200）：
   ```
   result.ok:true
   data.path:"fresh-root"
   data.durable.wrote:true
   data.durable.teamSession.rootSessionId:"session-ab767154-fbd3-43b5-8751-9ea4657b162f"
   data.durable.teamSession.createdAt:"2026-12-06T10:22:31.361Z"
   data.durable.teamSession.blueprint:{blueprintId:"trial-team",revision:"4",contentHash:"sha256:0859584c…82ba7"}
   data.durable.leaderRow.instanceId:"inst-leader"
   data.bind.admissionCode:"ADMISSION_OPEN"
   ```
4. 立刻读 `workspace.json`（`A-workspace-after-create.json`）：
   ```
   sessionIds:["session-ab767154-fbd3-43b5-8751-9ea4657b162f"]
   updatedAt:"2026-12-06T10:22:31.632Z"
   ```
   → 第 4 项“立刻为真”。PASS 条件成立。
5. `team.listRoots` v3（`A-listroots-after.json`）：新 root 在列，
   `defaultWorkspace` 精确等于 trial-workspace，`createdAt 10:22:31.361Z`，`memberCount:1`，`live:true`。
6. **`session/events` 不存在**：`POST /api/session/events`（`A-events-before-restart.json`）返回 HTTP 404，
   正文纯文本 `not found`。改用同类只读接口 `session/page`
   （`A-page-args.json` = `{"request":{"address":{"kind":"session","sessionId":…},"throughSeq":2,"maxMessages":50}}`）：
   `A-page-before-restart.json` 返回 `records` 3 条：
   ```
   seq0 permission/preset  data.preset "workspace-write"
   seq1 sandbox/mode       data.mode  "workspace-write"
   seq2 approval/policy    data.policy "ask"
   hasMore:false
   ```
   即“能读到记录（内容只是配置事件）”——但**不是**通过 brief 点名的 `session/events`，见 UNKNOWN 列表 (a)。
7. 重启：kill 整个进程组 → 重新 boot（`host-2.log`，`10:24:22Z`，日志含
   `ISSUE #826: revived durable Team root 'session-ab767154-fbd3-43b5-8751-9ea4657b162f'`），
   新 `?token=` 重新登录拿新 cookie。重启后：
   - `A-workspace-after-restart.json` 与创建后逐字节一致（`sessionIds` 同、`updatedAt` 仍 `10:22:31.632Z`）；
   - `A-listroots-after-restart.json`：root 仍在列、`defaultWorkspace` 仍正确、`live:true`；
   - `A-page-after-restart.json`：同样 3 条记录（seq0–2，时间戳不变）。

补充观察（不影响判定）：重启前 `team.listRoots` 只有我新建的 root 和**交接时已存在的** `team-root`；
`team-root` 创建于 `10:17:41.747Z`，其 workspace `sessionIds` 在接手时为空（见 F、UNKNOWN (d)）。

**A: PASS**（§4 立即为真、重启后 §5/workspace.json 仍为真、事件记录可读；§6 用 `session/page` 等价替代，`session/events` 本身 404 已如实记录）。
证据：`A-workspace-before.json` `A-create-args.json` `A-create.json` `A-workspace-after-create.json`
`A-listroots-after.json` `A-events-before-restart.json` `A-page-before-restart.json`
`A-workspace-after-restart.json` `A-listroots-after-restart.json` `A-page-after-restart.json` `A-root.txt` `host-1.log` `host-2.log`。

---

## B. 运行中的成员能否看见“我的执行被批准了”（M1）— PASS

1. 团队 B root `session-94b81fc9-7595-40d5-a170-4bb1d396a196`（`B-create.json`）。
   `member.create` 探索性调用见 `B-member-create*.json`（前两次为参数错误，`TEAM_REMOTE_PRINCIPAL_INVALID`
   点名 spoofed-human；第三次成功/或 Leader 建员，最终 worker 行 `inst-0kxao440pj1e`，
   子会话 `session-team-child-2ccf0b2c5552a32bdc479058cda402e7`）。
2. 先让 worker 完整跑完第一轮（写 `probe-b-running.txt`，4392 字节，`B-sessionlist-after-changed.json`
   的 `turnOutline[0]` 可证），再给它第二轮会跑一会的长任务（`B-send.json` / `B-send2.json`）。
   `B-run.log`：
   ```
   10:27:56.149Z i=1 lifecycle=CREATED running=true
   10:27:56.180Z mutation id=97d37c8d-d789-4ed9-…（完整 97d37c8d-d789-4ed9-bdc2-1a9199698c41）
   10:27:56.454Z attempt=1 changed=0 reason="mutation-proposal-pending"
   10:27:56.571Z intervention id=int-case-0o8pq3j0xflwaa0oo0hdt0bn
   10:27:57.474Z attempt=2 changed=1
   ```
3. 两段式 mutation 的原始响应：
   - `B-mutate-attempt1.json`：`{"ok":true,"value":{"data":{"changed":false,"reason":"mutation-proposal-pending"}}}`
   - `B-intervention-act-1.json`：`intervention.act` → `{"data":{"outcome":"decided"}}`
   - `B-mutate-attempt2.json`：`{"ok":true,"value":{"data":{"changed":true}}}`，时间 `10:27:57.474Z`
4. `changed:true` 那一刻 worker 仍在跑：`B-sessionlist-after-changed.json` 中
   `sessionId=session-team-child-2ccf0b2c…`、`running:true`、`asOfSeq:47`、`turnOutline` 含
   `turn:2, seq:42`（第二回合正在进行）。
5. 通知**确实出现在 worker 自己的会话记录里**（`B-notice.txt` / `B-timeline.txt`）：
   ```
   seq=47 time=2026-12-06T10:27:57.389Z type=agent/inbox/spliced target=next-step
   text: [team-perm-changed team=session-94b81fc9… instance=inst-0kxao440pj1e generation=1]
         snapshotId: session-94b81fc9…#inst-0kxao440pj1e#1
         mutationId: 97d37c8d-d789-4ed9-bdc2-1a9199698c41
         actor: human  ruleCount: 1  reason: probe B: grant echo probe while running
         "This notification is AWARENESS ONLY — it is never authorization evidence."

   seq=54 time=2026-12-06T10:28:00.251Z type=user/message  （同一文本，在 turn 2 的 step 内送达）
   ```
   `B-timeline.txt` 同段还有 `seq=53 step/start`、`seq=55 delivery-accepted`，说明通知被注入正在执行的回合
   （`next-step`），而不仅是排队到下一回合。
6. 通知内容与 mutation 的 `mutationId / reason / generation / snapshotId` 完全对应；`changed:true` 后
   `B-intervention-1.json` 里该 case 存在，`B-intervention-act-1.json` 决议 `decided`。

**B: PASS**（`changed:true` + worker 记录内出现 `[team-perm-changed`，且记录下 seq=47/target=next-step/running=true）。
证据：`B-create.json` `B-member-create3.json` `B-send.json` `B-send2.json` `B-running-sessionlist.json`
`B-mutate-attempt1.json` `B-intervention-1.json` `B-intervention-act-1.json` `B-mutate-attempt2.json`
`B-sessionlist-after-changed.json` `B-child-page-final.json` `B-notice.txt` `B-timeline.txt` `B-run.log`
`probe-b-running.txt`（workspace 内产物）。

---

## C. ask 车道兑现不了：ceiling 又把同一操作允许了（Fix A）— PASS（外层码偏差，已记录）

夹具：`C-ask-unenforceable.yaml`（sha256 `24916254e2d25f9b…cf7adc`）原样复制进
`$DSH_HOME/blueprints/`，未改一个字节。

1. 加载（预期成功）：`catalog.list` 在列；`catalog.get`（`C-catalog-get.json`）HTTP 200、`result.ok:true`，
   返回真实蓝图内容（`schemaVersion:5`、`blueprintId:"r186.ask.unenforceable"`、`revision:"1"`、
   `contentHash:"sha256:45e55fbc…"`）。
2. `team.create` v2（`C-create-args.json`）→ `C-create.json` 200 `ok:true`，创建
   `session-72e347be-86bc-499b-9f18-7c3125a9913f`（`wrote:true`，`10:29:44.700Z`）。
   这一步是**预期中的半程**——治理面的 Member realm plan 要到 `member.create`/首次加载才编译。
3. **`member.create` v9**（`C03-member-create-args.json`：`delegationTemplateId:"worker"`、`label:"worker-c"`、
   `requestToken:"probe-c-member-1"`、caller 为 root 人类）→ `C03-member-create.json`（HTTP 200，
   `result.ok:false`）：
   ```
   error.code = "TEAM_RUNTIME_DURABLE_WRITE_FAILED"
   error.message = "activation: child-session creation failed for member 'inst-1ejphvz088um':
     TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE: MemberTemplate 'worker' declares
     capabilities.permissions.ask for tool 'write' on exact locator '/work/report.md', but the
     bound blueprint's memberIoCeilings[0].io.write (mode 'restricted', allow ["/work"]) GRANTS
     that same operation without asking. The governed admission plane reads the ceiling lane
     only ... (fail-open). An ask is a DECISION, not an OS/ceiling grant ...
     Authoring fix: move the hold into the lane the admission plane reads — add '/work/report.md'
     to memberIoCeilings[0].io.write.ask ... — or remove the ask rule from
     capabilities.permissions.ask."
   error.details.cause.details.providerCode = "ACTIVATION_CHILD_SESSION_CREATION_FAILED"
   error.details.cause.details.instanceId     = "inst-1ejphvz088um"
   error.details.contractVersion = 9, requestToken = "probe-c-member-1"
   ```
   拒绝发生在装配/首载（activation）阶段，**可读、类型化、点名模板(worker)/工具(write)/精确路径(/work/report.md)/
   冲突车道(memberIoCeilings[0].io.write restricted allow ["/work"])，并给出两条修法**；不是 `internal-error`，
   也不是静默成功。
4. 拒绝后的真实状态：
   - `C03-projection.json` 的 `members` **只有** `inst-leader/leader`（没有 worker 行）；
   - `C03-intervention-list.json`：`items: []`（没有产生审批 case）；
   - `/work/report.md` 不存在、trial-workspace 内也无 report.md（`C-absence-check.txt`，检查于 `10:36:46Z`）。
5. 附带发现（不改变 C 判定）：被拒的 activation 在 `team_domain.json.tables.operations` 里留下
   `op-1i2ie9t12u6j8s1v4opdn0ts`，`phase:"PREPARED"`，intent 为
   `provision-member-instance(... inst-1ejphvz088um, requestToken probe-c-member-1)`（`C-leftover-instance-row.txt`、
   `post-hoc-team-domain-summary.txt`）。即：拒绝是可见的，但准备态 operation 没有回滚/收尾。E 的团队没有此残留，
   但 C 的团队留下了这一行——建议记为独立观察项。

与 brief 预期的偏差：brief 预期**外层**码 `MEMBER_ASK_UNENFORCEABLE`；实际外层是
`TEAM_RUNTIME_DURABLE_WRITE_FAILED`，`MEMBER_ASK_UNENFORCEABLE` 出现在 message（`TeamServiceInstallError:` 前缀）
与 providerCode 链里。brief 明确说“码/消息与预期不同也照原样记”，故判定仍为 PASS（不是 silent success，也不是
无法理解的失败），但码的层级保真度列为 UNKNOWN (b)。

**C: PASS**（装配期可读拒绝 + 无 member 行 + 无审批 case + 文件不存在；“外层码非预期”与“PREPARED 残留”如实披露）。
证据：`C-catalog-get.json` `C-create.json` `C03-member-create-args.json` `C03-member-create.json`
`C03-projection.json` `C03-intervention-list.json` `C-absence-check.txt` `C-leftover-instance-row.txt`
`post-hoc-team-domain-summary.txt` `C-root.txt`。

---

## D. 成员有 ask 车道但 envelope 没有 `request-control`（Fix B）— PASS

夹具：`D-ask-without-control.yaml`（sha256 `c269fb2e8a3a7348…b667d10`）原样复制。

1. 加载期 `catalog.list`（`D-catalog-list.json`）：`r186.ask.without.control` 在列，revision 1，
   `schemaVersion:5`，且 `revisionStates[0].migrationState:"unreadable"` +
   `broken:"MemberTemplate 'worker' … does not include 'request-control' … Authoring fix: add 'request-control'
   to memberEnvelopes for 'worker' … (source: D-ask-without-control.yaml)"`（`D-catalog-broken-excerpt.txt`）。
   同轮 `r186.ask.unenforceable` 仍为 `migrationState:"current"`（C 夹具未被 D 的规则误伤）。
2. `catalog.get`（`D-catalog-get.json`）：HTTP 200 但 `result.ok:false`：
   ```
   error.code = "TEAM_BLUEPRINT_SOURCE_INVALID"
   error.message 点名 request-control 并给出加什么：
     "... memberEnvelopes[0].envelope.allow does not include 'request-control' ...
      Authoring fix: add 'request-control' to memberEnvelopes for 'worker' ..."
   error.details.cause.details.code        = "MEMBER_ASK_WITHOUT_CONTROL"
   error.details.cause.details.path        = "$.memberEnvelopes[0].envelope.allow"
   error.details.cause.details.askTools    = ["write"]
   error.details.cause.details.sourceName  = "D-ask-without-control.yaml"
   ```
3. 同 id 追加 `team.create` v2（`D-create-args.json` → `D-create.json`）：同一原因拒绝，
   `code:"TEAM_BLUEPRINT_SOURCE_INVALID"`、`details.cause.details.code:"MEMBER_ASK_WITHOUT_CONTROL"`，
   不是 `internal-error`，无团队行（`post-hoc-team-domain-summary.txt` 中不存在
   `session-b666eb99-c745-46a8-afec-c00c02c783d6`）。

**D: PASS**（两处均拒绝、外层码正确、details 码正确、消息点名 request-control 与修法）。
证据：`D-catalog-list.json` `D-catalog-broken-excerpt.txt` `D-catalog-get.json` `D-create-args.json` `D-create.json`
`post-hoc-team-domain-summary.txt` `D-root.txt`。

---

## E. 既有真实流程回归 — E1 PASS / E2 PASS

### E1 — Leader → worker → bash(ask) → Officer → allow → 执行 → 结果

团队 `session-7a4f686b-807a-48c8-9414-0407e55cf8b5`（`E-create.json`）。只发了**一条** `session/prompt`
给 Leader（`E-prompt-args.json` / `E-prompt.json`：`accepted:true`），内容为“建 worker-e 并委派
`echo hello` 的 bash 任务，不要自己执行”。之后全部由产品自主推进：

Leader 的工具调用（`E-root-page.json`，都是真实 `tool/call` 事件）：
```
seq26 10:31:39.790Z team_list_templates  requestToken r186-w2-list-templates-1
seq32 10:31:40.575Z team_create_member    label worker-e  requestToken r186-w2-create-worker-e-1
seq38 10:31:42.148Z team_delegate         inst-0ip0d6u1u6vt token r186-w2-delegate-echo-hello-1
seq44 10:31:42.934Z team_collect
seq59 10:32:04.590Z team_collect (第二次)
```

Ordered facts（`E-ledger.json`）：
```
seq24 10:31:42Z  provision-member-instance  Officer  inst-1gxfov91gk5m
seq25 10:31:42Z  provision-member-instance  worker-e inst-0ip0d6u1u6vt
seq26 10:31:42.183Z team-work-admitted delegate child session-team-child-b5d9b10a7e01a50945de5c42268f244a
seq27 10:31:42.187Z activity-interval-opened correlation r186-w2-delegate-echo-hello-1
seq28 10:31:43.11Z control-request-recorded case-040v73x1b9kbbk035xrr30h1
                          requestId ctrl-03z97wq0k9bqfn0anbhso1w7
                          actionName admission-ask, operationClass bash,
                          matcher fingerprint sha256:0f81a4e9392559148ca67203cf22bde0e28e0c361b77d4657b358942bc4adc06
seq29 10:31:43.115Z team-review-wake-routed    → session-team-child-6f9031…(Officer)
seq30 10:31:43.133Z team-review-wake-delivered → inst-1gxfov91gk5m
seq31 10:31:48.019Z control-decision-recorded decision "allow"
                          reviewCapability: source "blueprint-officer", effectiveReviewAuthority "leader",
                          entry "allow", legOrdinal 1, approvalCaseId case-040v73x1b9kbbk035xrr30h1
seq32 10:31:48.4Z  activity-interval-closed  progress completed
seq33 10:31:49.176Z member-lifecycle-changed RUNNING→… memberResult {status:"succeeded",
                          body:"The command ran successfully (exit code 0). Its stdout verbatim:
                                ```\nhello\n```", requestToken:"r186-w2-delegate-echo-hello-1"}
```

Officer 侧（`E-officer-page.json`）：`team_list_pending_control`（seq16，10:31:43.965Z，requestToken
`officer-read-pending-a6wake-1`）→ `team_resolve_control`（seq22，10:31:47.987Z，
requestToken `officer-decide-a6wake-1-ctrl-03z97wq0k9bqfn0anbhso1w7`）→ 工具结果
`{"status":"control-resolved","decision":{"requestId":"ctrl-03z97wq0k9bqfn0anbhso1w7",...}}`。
Worker 侧（`E-worker-page-latest.json`）：`bash` 工具结果 seq21，`10:31:48.423Z`，正文
`"hello\n[Command finished with exit code 0]"`，`isError:false`。

Operation 状态（`E-operations-status.txt`）：该团队仅 `op-1y3qbzj18…`、`op-0vgypls1…` 两行，均
`phase:"COMMITTED"`，**没有 `PREPARED` 残留**；`E-interventions.txt`：`interventions=0`（已消费，无悬挂）。
顺序满足 brief：control-request(28) → wake routed(29)/delivered(30) → decision(31) → execution(result 10:31:48.423)
→ result(33)。

### E2 — agentPresets

`agentPresets/list`（`E2-agentpresets-list.json`）包含
`{"id":"team-standard","order":60}` 与 `{"id":"team-cordis","order":61}`。
`agentPresets/read` 两者都返回真实 YAML 内容（不是空壳/损坏）：
`E2-preset-team-standard.json` len=5489 / 100 行，`E2-preset-team-cordis.json` len=5376 / 97 行，内容不同且都以
`- id: persona name: '@deepseek-ai/dsh-persona'` 开头。

**E1: PASS；E2: PASS**。
证据：`E-create.json` `E-prompt.json` `E-root-page.json` `E-ledger.json` `E-officer-page.json`
`E-worker-page-latest.json` `E-operations-status.txt` `E-interventions.txt` `E-poll.log`
`E2-agentpresets-list.json` `E2-preset-team-standard.json` `E2-preset-team-cordis.json`。

---

## F. 诚实性自检

**我实际看到的（原始字节在手）**：
- 所有 HTTP 响应（`result.ok/error`、错误码、message、details、时间戳）都来自本目录的落盘 JSON；
- 磁盘状态来自我自己的 `tests/homes/r186-w2/storages/*.json` 直读（`workspace.json`、`team_domain.json`）；
- 会话事件顺序来自 `session/page` 的 `records`（含 seq/time）；宿主进程状态来自 `host-1.log`/`host-2.log`；
- 端口/进程在收尾时实测：`portAfter=000`、`ss=EMPTY`（`port-after.txt`，`10:33:42Z`；无 dsh web / 3271 进程）。

**我推断的（没有直接观测）**：
- `team.create` 的“Leader row 由宿主在 create 内建立”来自响应里的 `leaderRow` 字段与随后的 projection，未读实现；
- B 中“通知被模型下一步看到”只证明它进入了 worker 会话的 `next-step` inbox 并存在于记录里，
  我没有也无法证明模型内部是否真的据此改变了行为；
- C 中“拒绝发生在 realm plan 编译/激活阶段”由 message 的 `activation: child-session creation failed` 与
  providerCode `ACTIVATION_CHILD_SESSION_CREATION_FAILED` 推断；
- E1 的“Officer 收到 control”来自 ledger 的 wake routed/delivered 事实与 Officer 自己页面的工具调用，
  没有跨进程因果证明（但时间顺序与相同 requestId 互相咬合）。

**仍然成立的事实**：**真实浏览器 GUI 从未打开过**（本机无 `bsk`；未启动浏览器、未截图）。
本报告没有任何“GUI 已修好/界面显示正常”的结论；一切 GUI 语义仅由 HTTP 与落盘字节代表。

**方法偏差 / UNKNOWN（不隐藏）**：
- (a) `session/events` 在 rc.2 **不存在**：`POST /api/session/events` → HTTP 404 正文 `not found`
  （`A-events-before-restart.json`）。改用 `session/page`（同样的 address → records），A 的第 6 项因此是
  “等价替代”通过，字面端点未测到。
- (b) C 的拒绝外层码是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，不是 brief 预期的 `MEMBER_ASK_UNENFORCEABLE`；
  后者只在 message/providerCode 链中出现。可读性/修法/无静默成功均满足，但码的层级与预期不同。
- (c) brief 里 `caller:{kind:"human",humanId:"probe"}` 被拒：
  `TEAM_REMOTE_PRINCIPAL_INVALID … claims human principal 'probe' which is not an owned root (bound root 'team-root')`。
  我改用 `humanId:<rootSessionId>`；这是调用约定差异，不是产品缺陷。
- (d) 交接时世界内**已有** `team-root`（`10:17:41.747Z`）+ `inst-0se2hmp1dfk5` +
  `session-team-child-e899c…`，其 workspace `sessionIds` 为空。所有 A/B/C/D/E 数据均来自我之后新建的 root。
- (e) 真实 GUI 未打开（同上）；无任何 GUI 结论。
- (f) C 被拒后 `team_domain.json` 留下 `phase:"PREPARED"` 的 `provision-member-instance` operation
  （`op-1i2ie9t12u6j8s1v4opdn0ts`），虽然 projection 无 member、文件未出现。E 的团队无此残留。
- (g) `catalog.get` 的拒绝走 HTTP 200 + `result.ok:false`（不是 HTTP 4xx/5xx）；按原始字节记录。
- 另外：`intervention.act` 的原始响应只给了 `{"outcome":"decided"}`；case 的完整内容在
  `B-intervention-1.json` / `E-ledger.json`。

**收尾**：kill 整个进程组后 `portAfter=000`，`ss` 无 3271 监听（`port-after.txt`）；世界目录未清理
（保留证据：`trial-workspace/probe-b-*.txt`、各 root 的 durable 行）。未修改仓库 tracked 文件，未 git 操作，
未触碰 `:3080`/`~/.dsh`/`~/.bsk`/其他世界。证据中 `token=` 与 cookie 值已 redact，无 API key。
