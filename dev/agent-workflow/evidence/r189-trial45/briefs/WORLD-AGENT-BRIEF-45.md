# WORLD-AGENT-BRIEF — round 189 (trial tag `v0.3.0-trial.45`)

你是这个世界的**唯一**测试员。你拿到的是一个从 tag 自己的字节干净安装出来的 DSH 世界
（插件 `dsh-agent-team@v0.3.0-trial.45`，宿主是 rc.2 或 rc.5，见你的世界名）。你的工作不是读代码，
而是**像真实用户一样把产品用坏**，并把看到的东西原样记下来。

## 本轮（`.45`）与上一轮（`.44`）的产品差异

只有一件事变了，都在**耐久账本收尾**这一层，**线上错误码一个字都没变**：

- **改了什么**：一个 `member.create` 在成员激活第 13 步（子会话创建 + 受治 realm 安装）被**永久性
  策略拒绝**时（当前只有一种：`MEMBER_ASK_UNENFORCEABLE`），耐久操作行以前会**永远停在
  `PREPARED`**（等于永久占一个名额、永远收不尾）；现在会被收成终态 **`FAILED`** 并写一条
  `failureDiagnostic`，点名原因码、说明"成员从未被创建"、以及"要修蓝图/模板并换新的逻辑操作（新的
  requestToken）"。用**同一个 requestToken** 重放会得到 `OPERATION_FAILED`（并带那条 diagnostic），
  不会再跑一次安装。
- **没改什么**：拒绝本身的身份（外层 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` +
  `details.cause.details.causeCode = MEMBER_ASK_UNENFORCEABLE`）；**可重试**的故障（例如未类型化的
  工厂故障、耐久屏障拒绝、绑定/提交故障）**仍然停在 `PREPARED`**，这是刻意的 roll-forward 契约，
  你在测试里不许把它当成 bug。
- **你这一轮真正要判的**：拒绝之后那条操作行的 `phase` 是 `FAILED` 而不是 `PREPARED`；同 token 重放
  是 `OPERATION_FAILED`；以及**没有任何**正常流程（E 项那条真实委派链）留下 `PREPARED` 残留。
- **本轮不承诺、也不许写成"已修好"的**：rc.5 宿主上被拒的那次 `member.create` 可能仍在磁盘上留下
  一个**空的孤儿子会话**（上一轮四个世界实测：rc.5 两个世界各留 1–2 个，rc.2 世界 0 个；根因是
  rc.5 的宿主先 announce 会话再跑 setup，而 setup 才抛拒绝；上游没有删除会话的 seam）。看到它就
  **原样记录**（id、路径、`seq` 是否全为 -1），记成"已知边界"，**不要**记成本轮 FAIL，也**不要**
  记成"已修好"。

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
7. 不许修改世界里的 blueprint 之后假装重试成功；也不许把 PREPARED→FAILED 的变化当成 GUI 已经修好（GUI 从未打开）。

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

### C. 被永久拒绝的 member.create：拒绝要说清自己是谁，而且账本要收尾（本轮修复对象，重点）

背景（上一轮 `.44` 的实测把两处搞错的地方订正了，**照这里做**）：
- 拒绝发生在 **`member.create`**，**不是** `team.create`。`team.create` 会**成功**（root + Leader 建好），
  因为受治 realm 是**按成员**在成员创建时编译的。
- 线上错误码路径是 `details.cause.details.causeCode`（多层嵌套），不是 `details.causeCode`。

1. 用只读夹具 `.artifacts/r189/fixtures/C-ask-unenforceable.yaml`（不要改它；复制到你自己的
   `$DSH_HOME/blueprints/` 再用）。它的 `worker` 模板 `permissions.ask` 要求写 `/work/report.md`
   之前问人，同时 `memberIoCeilings` 对 `/work` 给了 `write: restricted / allow`，而
   `memberEnvelopes` **有** `request-control`（所以不会在加载阶段被 D 的规则截住）。
2. `catalog.list` / `catalog.get`（蓝图 id `r186.ask.unenforceable`，revision 1）——**加载应当成功**。
3. `team.create`（v2，同 id/revision）——**应当成功**；记下新 root 与它自己的 requestToken。
4. **固定一个 requestToken `TK-C`（你自己编的 uuid，记进报告）**，用它发 `member.create`（v9）建 `worker`：
   `caller:{kind:"human",humanId:"team-root"}`（**必须用绑定的 root**；`humanId:"probe"` 这类会被
   `TEAM_REMOTE_PRINCIPAL_INVALID` 拒），带 `delegationTemplateId`。
   本轮 PASS 标准（**必须逐条对上**）：
   - 外层错误码 = `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`（**不是** `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，
     也**不是** `internal-error`）；
   - `details.cause.details.causeCode == "MEMBER_ASK_UNENFORCEABLE"`；
   - `details.cause.details.causeName == "TeamServiceInstallError"`（若层级不同，把你看到的完整层级抄下来）；
   - `message` 点名模板 / 工具 / 车道路径并给出修法（原样抄下来）；
   - 副作用仍然为零：没有成员、没有子会话的**绑定**、没有 `/work/report.md`、没有 pending intervention。
   **静默成功 = FAIL**；外层码仍是 `DURABLE_WRITE_FAILED` = **FAIL（就是上一轮修的那个洞，不许回归）**。
5. **账本收尾（本轮新增，最关键的一条）**：立刻读 `<home>/storages/team_domain.json` 的
   `tables.operations`（值是 JSON 字符串，逐个 `json.loads` 后看 `intent.payload.instanceId` /
   `intent.payload.label` 找到刚才那条）。PASS 标准：
   - 那条 operation 的 `phase` **必须是 `FAILED`**（不是 `PREPARED`、不是 `COMMITTED`）；
   - `failureDiagnostic` **非空**，包含 `MEMBER_ASK_UNENFORCEABLE`、包含 `step 13`、包含
     `never created`（原样抄全文）；
   - `childSessionId` **不存在**（`null`/缺字段），`generation` 比"刚 PREPARED 时"大（如果你能抓到中间态；
     抓不到就只断言前三条）；
   - 同一团队的 `member_instances` 里没有这个实例。
   留下 `phase: "PREPARED"` = **FAIL**（本轮就是修这个）。
6. **同 token 重放**：用**同一个 `TK-C`** 再发一次**完全相同**的 `member.create`。PASS 标准：
   - 得到 `TEAM_RUNTIME_OPERATION_FAILED`（`details.failureDiagnostic` 非空且是第 5 步那条文本）；
   - 宿主日志里**没有**第二次安装尝试（看不到第二条 `TeamServiceInstallError`）；
   - 账本里**没有**多出新的 operation 行。
   若第二次又是 `POLICY_RESOLUTION_FAILED` 或又跑了一次安装 → **FAIL** 并原样贴两次响应。
7. **换新 token 重试**：用一个**新的** requestToken `TK-C2` 再发一次。PASS 标准：又得到
   `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + 同一 `causeCode`（说明"永久"是对**逻辑操作**说的，
   不是把整个团队拉黑），并**再多一条** `FAILED` 行（不是新 PREPARED）。

### D. 成员有 ask 车道但 envelope 没有 `request-control`（回归）
1. 用只读夹具 `/home/armourpiercer/projects/dsh-agent-team/.artifacts/r189/fixtures/D-ask-without-control.yaml`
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

### G. 团队徽标的数据源会不会"卡在运行中"（诚实测量：只测数据源，不测 GUI）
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
另外必须回答一句：`<home>/storages/team_domain.json` 里**此刻**还有没有 `phase: "PREPARED"` 的
operation 行？有的话逐条列出（id / intent label / 发生在哪个探测项）；没有就写 `PREPARED=none`。

### H. 本轮已知边界（**不要**记成 FAIL，但必须原样记录）
1. **rc.5 的空孤儿子会话**：被拒的那次 `member.create` 可能在磁盘上留一个空会话
   （`<home>/sessions/…/session-team-child-<hex>/session.v4.jsonl.zstd` 只有 header 行
   `isSeeded:false`，以及 `storages/session_projcache/sessions/session-team-child-<hex>.json`
   全 `seq:-1`）。这是宿主 rc.5 的 announce-先于-setup 顺序导致的（rc.2 不会），**本轮不承诺回收**。
   记录 id、路径、字节数、`seq` 是否全 -1、以及它是否出现在 `workspace.json#sessionIds` 里。
2. **GUI 从未打开**：任何"徽标/归属/刷新"的结论都只能来自落盘 JSON 与 RPC 响应。
3. **`lastActivityAt` 永远新鲜**：如果你在采样里看到某个成员的 `lastActivityAt` 一直等于"现在"，
   记录下来——这是已知的读面行为，不是你测错了。

## 交付物（落到 `.artifacts/r189/fleet/evidence/<你的世界>/`）
- `REPORT.md`：按 A–H 分节，每节 PASS/FAIL/UNKNOWN + 关键原始字节（可截断但保留错误码/seq/时间戳）。
- `result.json`：`{world, host, tag, probes:{A:{verdict,...},...}, unknowns:[...], portAfter, notes}`。
- 你的脚本（`run-*.sh`）与所有原始响应 JSON（文件名自解释，如 `A-create.json`、`C-create.json`、`G-samples.json`）。
- `port-after.txt`。
不要修改 tracked 文件，不要 commit，不要 push。
