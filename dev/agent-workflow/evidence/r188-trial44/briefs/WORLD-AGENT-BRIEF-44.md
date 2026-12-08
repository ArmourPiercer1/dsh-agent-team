# WORLD-AGENT-BRIEF — round 188 (trial tag `v0.3.0-trial.44`)

你是这个世界的**唯一**测试员。你拿到的是一个从 tag 自己的字节干净安装出来的 DSH 世界
（插件 `dsh-agent-team@v0.3.0-trial.44`，宿主是 rc.2 或 rc.5，见你的世界名）。你的工作不是读代码，
而是**像真实用户一样把产品用坏**，并把看到的东西原样记下来。

本轮与上一轮（`.43`）的唯一产品差异在 C 项：step-13 治理拒绝以前会伪装成"存储故障"
（`TEAM_RUNTIME_DURABLE_WRITE_FAILED`），现在应当以**策略拒绝**的身份到达线上，并把真正的安装期
错误码放在 `details.causeCode`。其余 A/B/D/E 是**回归**——不许被这次改动弄坏。

## 铁律（违反即本次测试作废）

1. **不许说"通过了"除非你真的看到证据**。每一项都要留下原始字节（HTTP 响应、落盘 JSON、宿主日志行）。
   `UNKNOWN`、`ENV_BLOCK`、跳过、超时都**不是 PASS**，必须原样记成 UNKNOWN 并写原因。
2. **真实浏览器 GUI 没有打开过**（本机没有 `bsk`）。所有结论只能来自：单元级行为 + 宿主 console 文本 +
   HTTP 响应字节 + 落盘 JSON。不许写"GUI 已修好"。
3. 只动你**自己的世界**：`tests/homes/<你的世界>` 和你的端口。**绝对不碰** `:3080`、`~/.dsh`、`~/.bsk`、
   其他世界（`tests/homes/r18*`、`r169-*` 等）、仓库的 tracked 文件、git。
4. 不打印、不落盘任何 API key / `token=`；证据文件里必须 redact。
5. 每次 boot 用 `setsid`，收尾 kill 整个进程组，并在报告里写
   `portAfter=<curl code> ss=<ss -ltnp 输出或 EMPTY>`。端口必须回到 `000`。
6. 所有命令先 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`
   （这台机器的代理是死的，留着会让一切看起来像产品故障）。

## 你需要的两个工具面（已在前两轮验证）

- **DSH web HTTP RPC**：`POST /api/<method>`，body
  `{"type":"client-request","rpcId":"<任意>","method":"<m>","payload":{"args":<参数>}}`，
  先 `GET /?token=<启动日志里的 token>` 拿 cookie。值在 `result.value`；错误在
  `result.ok:false / result.error{code,message,details}`。`session/list` 的参数必须带 `_request`
  （否则 `gateway/arguments-invalid: missing "_request"`）。
  **注意**：rc.2 宿主上 `session/events`、`session/state`、`session/wait` 是 404 —— 用 `session/page` 代替。
- **team-remote**：`POST /team-remote/<method>`，body 形状是
  `{"type":"client-request","rpcId":"…","method":"<m>","payload":{"version":N,"params":{…}}}`（注意是 `params`）。
  常用：`team.create`(v2，参数 `rootSessionId/blueprintId/blueprintRevision`(数字)/`workspace`)、
  `team.listRoots`(v3)、`team.getProjection`(v9)、`catalog.list`(v1)、`catalog.get`(v1)、
  `override.mutatePermission`(v7)、`override.getPermission`(v7)、`intervention.list/act`(v8)、
  `member.create`(v9)、`member.send`。
  响应值在 `result.value.data.*`（例如 `data.roots`、`data.projection`、`data.blueprints`）。
  **拒绝的形状经常是 HTTP 200 + `result.ok:false`**，别只看 HTTP 状态码。
  做人身份调用时 `caller.humanId` 必须用已绑定的 root（`team-root`）；用 `probe` 会被
  `TEAM_REMOTE_PRINCIPAL_INVALID` 拒掉——这是设计，不是缺陷。

## 要测的七件事（每件都要 PASS / FAIL / UNKNOWN 三选一 + 证据）

### A. 新建团队的归属与刷新后可见（用户第一现场，回归）
1. 读 `<home>/storages/workspace.json`，记下已注册 workspace 的 id 与 path。
2. 自己 mint 一个 `session-<uuid>`（**不要**先 `session/create`；GUI 就是这么做的）。
3. `team.create` v2，带 `workspace = <该 workspace 的 path>`，蓝图用 `trial-team` revision 4。
4. 立刻读 `workspace.json`：新 root 是否出现在该 workspace 的 `sessionIds` 里？
5. `team.listRoots`：新 root 是否在列、`defaultWorkspace` 是否等于该 path？
6. `session/page`（`address={"kind":"session","sessionId":<root>}`）：能读到记录吗？
7. **重启宿主**（kill 进程组 → 重新 boot），重新登录（新 cookie），再读 4/5/6 一遍。
   PASS 标准：4 立刻为真、重启后 5 和 `workspace.json` 仍为真、6 仍能读到。
   任何一项假 → FAIL；宿主没起来 → UNKNOWN 并附 boot 日志尾部。

### B. 正在运行的成员能否看见"我的执行被批准了"（回归）
1. 用 shipped `trial-team` 蓝图建一个团队并让 Leader 建一个 worker（`team_create_member`），
   或直接 `member.create`（v9，`caller:{kind:"human",humanId:"team-root"}` + `delegationTemplateId`）。
2. 让 worker 处于 RUNNING。
3. 人给一个动态权限变更：`override.mutatePermission`（v7）：
   `{teamSessionId, memberInstanceId, kind:"grant_instance", mutationId:<uuid>, reason:"probe", actor:{kind:"human"},
     rules:[{operationClass:"bash", matcher:{kind:"exec", intent:{tool:"bash", command:"echo probe"}}, effect:"allow"}]}`。
   **可能两步**：第一次返回 `{"changed":false,"reason":"mutation-proposal-pending"}` 时，用 `intervention.list`
   找到 `kind:"approval"` 的 case，`intervention.act {action:"allow"}`，再原样重发同一条 mutation，直到 `changed:true`。
4. 在 `changed:true` 的那一刻记下 worker 当时的状态，然后翻 worker 的会话记录（`session/page`，
   子代理地址 `{"kind":"subagent","parentSessionId":<team root>,"childSessionId":<worker child>,"mode":"continuable"}`，
   失败再试 `{"kind":"session","sessionId":<child>}`），找 `agent/inbox/spliced`（`data.target`）与
   `user/message` 里含 `[team-perm-changed team=` 的文本。
   PASS 标准：`changed:true` 且 worker 记录里**确实出现** `[team-perm-changed` 文本，记下它的 `seq`、`target`
   与当时状态。只看到 `changed:true` 没有通知 → FAIL。
   （上一轮已知：空闲期改权限，通知要等下一个 step 边界才落地——这是设计，不是丢失；如实写明即可。）

### C. ask 车道兑现不了：拒绝必须说出自己是谁（本轮修复对象，重点）
1. 用只读夹具 `/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/C-ask-unenforceable.yaml`
   （不要改它；复制到你自己的 `$DSH_HOME/blueprints/` 再用）。它的 `worker` 模板 `permissions.ask` 要求写
   `/work/report.md` 之前问人，同时 `memberIoCeilings` 对 `/work` 给了 `write: restricted / allow`，
   而 `memberEnvelopes` **有** `request-control`（所以不会在加载阶段被 D 的规则截住）。
2. `catalog.list` / `catalog.get`（蓝图 id `r186.ask.unenforceable`，revision 1）——**加载应当成功**。
3. 然后 `team.create`（同 id/revision）。本轮 PASS 标准（**必须逐条对上**）：
   - 外层错误码 = `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`（**不是** `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，
     也**不是** `internal-error`）；
   - `details.causeCode == "MEMBER_ASK_UNENFORCEABLE"`；
   - `details.causeName == "TeamServiceInstallError"`；
   - `details.providerCode`（若出现）应为 `ACTIVATION_CHILD_SESSION_CREATION_FAILED`；
   - `message` 仍然点名模板 / 工具 / 车道路径并给出修法（原样抄下来）；
   - 副作用仍然为零：没有成员、没有子会话、没有 `/work/report.md`、没有 pending intervention。
   **静默成功 = FAIL**；外层码仍是 `DURABLE_WRITE_FAILED` = **FAIL（就是本轮要修的那个洞）**。
   记录：`team.create` 原始响应全文、`intervention.list`、`team.getProjection`（成员数应为 0）、
   以及 `GET /api/team/...` 无关；错误码与消息一字不改地抄进报告。

### D. 成员有 ask 车道但 envelope 没有 `request-control`（回归）
1. 用只读夹具 `/home/armourpiercer/projects/dsh-agent-team/.artifacts/r186/fixtures/D-ask-without-control.yaml`
   复制到你自己的 `$DSH_HOME/blueprints/`。
2. `catalog.list`（身份应在列）、`catalog.get`（蓝图 id `r186.ask.without.control`）。
   PASS 标准：`catalog.get` 被拒，外层码 `TEAM_BLUEPRINT_SOURCE_INVALID`，
   `details.cause.details.code == "MEMBER_ASK_WITHOUT_CONTROL"`，消息里点名 `request-control` 并给出加什么。
   若 `catalog.get` 返回 200 内容 → **FAIL**。
3. 再对同 id 发 `team.create`，应被同一原因拒绝（不是 `internal-error`）。两处原始字节都要留。

### E. 既有真实流程回归（不许修坏）
1. shipped `trial-team` rev 4：建团队 → Leader 建 worker → `team_delegate` 一条 `echo hello` 的 `bash` 任务
   （该蓝图的 bash 是 ask 车道）→ Officer 收到 control → `team_resolve_control allow`
   → worker 执行成功、输出 `hello`。
   PASS 标准：整条链有顺序事实（control-request → 唤醒 Officer → decision → 执行 → 结果），
   且团队里没有 `PREPARED` 残留的 operation。
2. `agentPresets/list`：必须同时包含 `team-standard` 与 `team-cordis`；`agentPresets/read` 两者都返回
   真实内容（不是空壳、不是 broken）。**这是本轮的硬性用户要求：两个插件附带的 team preset 必须可用。**

### G. 团队徽标的数据源会不会"卡在运行中"（本轮新增的诚实测量）
说明：GUI 上那个「N 运行中」的徽标本机**无法**用浏览器验证；这里只测它读的数据源会不会变陈旧。
1. 复用 E 里的团队，等那条 bash 任务**确认完成**（结果已落盘、`getProjection` 里该成员已有终态）。
2. 完成后立刻连续采样 6 次、间隔 10 秒（共约 1 分钟）：
   `team.getProjection`（v9）+ `session/list`（带 `_request`）+ `team.listRoots`（v3），
   记录每次里**仍然**标为 RUNNING/running 的成员实例、子会话、operation。
3. PASS 标准：执行完成之后，任何成员/子会话/operation 都不再显示为运行中（采样序列全部一致为终态）。
   若有东西一直显示运行中且没有对应的活 turn → **FAIL**，把 6 次采样的差异原样贴出来。
   若无法判定（例如宿主在 rc.2 上给不出 running 字段）→ UNKNOWN 并写清缺哪个字段。
   **不许**把这一项写成"GUI 徽标已修好"；你只测了数据源。

### F. 诚实性自检
报告最后一节写清楚：哪些是你**看到**的，哪些是**推断**的，哪些是 UNKNOWN；
以及"真实浏览器 GUI 未打开"这句话仍然成立。

## 交付物（落到 `.artifacts/r188/fleet/evidence/<你的世界>/`）
- `REPORT.md`：按 A–G 分节，每节 PASS/FAIL/UNKNOWN + 关键原始字节（可截断但保留错误码/seq/时间戳）。
- `result.json`：`{world, host, tag, probes:{A:{verdict,...},...}, unknowns:[...], portAfter, notes}`。
- 你的脚本（`run-*.sh`）与所有原始响应 JSON（文件名自解释，如 `A-create.json`、`C-create.json`、`G-samples.json`）。
- `port-after.txt`。
不要修改 tracked 文件，不要 commit，不要 push。
