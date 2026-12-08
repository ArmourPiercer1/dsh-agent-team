# WORLD-AGENT-BRIEF — round 189 / FOCUSED-C (trial tag `v0.3.0-trial.45`)

你是这个世界的**唯一**测试员，而且你只干一件事：**把本轮唯一的产品改动往死里测**。
你拿到的是一个从 tag 自己的字节干净安装出来的 DSH 世界（插件 `dsh-agent-team@v0.3.0-trial.45`，
宿主 rc.2 或 rc.5，见你的世界名）。你**不要**读代码，也不要测别的项。

## 铁律（违反即本次测试作废）

1. 不许说"通过了"除非你**真的看到证据**。每条都要留原始字节（HTTP 响应、落盘 JSON、宿主日志行）。
   `UNKNOWN`、`ENV_BLOCK`、跳过、超时**都不是 PASS**，必须原样记 UNKNOWN 并写原因。
2. **真实浏览器 GUI 没有打开过**（本机没有 `bsk`）。不许写"GUI 已修好"。
3. 只动你**自己的世界**：`tests/homes/<你的世界>` 和你的端口。**绝对不碰** `:3080`、`~/.dsh`、
   `~/.bsk`、其他世界（`tests/homes/r18*` 等）、仓库 tracked 文件、git。
4. 不打印、不落盘任何 API key / `token=`；证据里必须 redact。
5. 收尾必须 kill 整个进程组，报告里写 `portAfter=<curl code> ss=<ss -ltnp 输出或 EMPTY>`，端口回 `000`。
6. 所有命令先 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`。
7. 不许改世界里的 blueprint 之后假装"重试成功"；**任何**结论必须是同一个世界、同一份字节产生的。

## 工具面（已在前几轮验证）

- **DSH web HTTP RPC**：`POST /api/<method>`，body
  `{"type":"client-request","rpcId":"<任意>","method":"<m>","payload":{"args":<参数>}}`；
  先 `GET /?token=<启动日志里的 token>` 拿 cookie。值在 `result.value`；错误在
  `result.ok:false / result.error{code,message,details}`。`session/list` 的参数必须带 `_request`。
  rc.2 上 `session/events|state|wait` 是 404 → 用 `session/page`。
- **team-remote**：`POST /team-remote/<method>`，body
  `{"type":"client-request","rpcId":"…","method":"<m>","payload":{"version":N,"params":{…}}}`（注意是 `params`）。
  常用：`team.create`(v2)、`team.listRoots`(v3)、`team.getProjection`(v9)、`catalog.list`(v1)、
  `catalog.get`(v1)、`intervention.list`(v8)、`member.create`(v9)。值在 `result.value.data.*`。
  **拒绝的形状经常是 HTTP 200 + `result.ok:false`**，别只看 HTTP 状态码。
  `member.create` 的 `caller` **必须**是绑定的 root（`{kind:"human",humanId:"team-root"}`）；
  `humanId:"probe"` 会被 `TEAM_REMOTE_PRINCIPAL_INVALID` 拒。

## 本轮唯一的产品改动（一句话）

一个 `member.create` 在成员激活第 13 步被**永久性策略拒绝**时（当前只有一种：
`MEMBER_ASK_UNENFORCEABLE`），耐久操作行以前会**永远停在 `PREPARED`**（永久占一个 in-flight 配额名额、
永远收不尾）；现在应被收成终态 **`FAILED`** 并带一条 `failureDiagnostic`。**线上错误码一个字都没变**。
可重试故障仍停在 `PREPARED`（这是设计）。

## 你要测的（C1–C8，每条 PASS / FAIL / UNKNOWN + 证据）

先用只读夹具 `.artifacts/r189/fixtures/C-ask-unenforceable.yaml`（**不要改**；复制到你自己的
`$DSH_HOME/blueprints/` 再用）。`catalog.list` / `catalog.get`（id `r186.ask.unenforceable`，rev 1）应成功。
**拒绝发生在 `member.create`，不是 `team.create`** —— `team.create` 会成功（root + Leader）。

- **C1 拒绝身份**：`team.create` 建好书 → 固定一个 requestToken `TK-1`（自己编 uuid，记进报告）→
  `member.create`(v9) 建 `worker`。断言：外层 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`；
  `details.cause.details.causeCode == "MEMBER_ASK_UNENFORCEABLE"`；
  `details.cause.details.causeName == "TeamServiceInstallError"`；
  `message` 点名模板/工具/车道路径并给修法（原样抄）。
  若外层是 `DURABLE_WRITE_FAILED` 或 `internal-error` → **FAIL**。
- **C2 副作用为零**：`team.getProjection` 成员数不含该实例；`intervention.list` 无 pending；
  `/work/report.md` 不存在。
- **C3 账本收尾（本轮核心）**：立刻读 `<home>/storages/team_domain.json`，`json.loads` 每一条
  `tables.operations` 的值，按 `intent.payload.instanceId`/`label` 找到刚才那条。
  断言：`phase == "FAILED"`（**不是** `PREPARED`）；`failureDiagnostic` 非空且包含
  `MEMBER_ASK_UNENFORCEABLE`、`step 13`、`never created`（抄全文）；无 `childSessionId`。
  留 `PREPARED` → **FAIL**。
- **C4 同 token 重放**：用**同一个 `TK-1`** 再发一次完全相同的 `member.create`。
  断言：`TEAM_RUNTIME_OPERATION_FAILED`，`details.failureDiagnostic` 是 C3 那条文本；
  宿主日志**没有**第二次 `TeamServiceInstallError`；账本**没有**新 operation 行。
- **C5 新 token 重试**：用新 requestToken `TK-2` 再发。断言：又是
  `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED` + 同一 `causeCode`，并**再多一条** `FAILED` 行（不是 PREPARED）。
- **C6 配额没有被吃掉**：如果蓝图/工具允许，再建**第二个**团队（同蓝图）并 `member.create` 一个 worker，
  断言它同样被拒（不是 `QUOTA_EXCEEDED`）——即被拒的那次没有永久占名额。若无法判定 → UNKNOWN 并写原因。
- **C7 可重试仍留 PREPARED（防过度收口）**：这一条**不要**人为制造；做法是读你的世界在正常流程里
  有没有 `PREPARED` 残留：跑一次正常 `trial-team` rev 4 的建团队 + Leader 建 worker（`member.create` 成功），
  然后断言账本里该团队没有 `PREPARED` 行。若你**能**用一个真实的可重试故障复现（例如让 factory 超时），
  记下来；做不到就写 UNKNOWN（不要为了它去改代码/改蓝图）。
- **C8 孤儿子会话（已知边界，只记录）**：`grep -l` 你的 `<home>/storages/session_projcache/sessions/` 里
  所有 `session-team-child-*`，与账本 `session_bindings` + `member_instances.childSessionId` 对差集。
  差集里的每个 id 记录：路径、字节数、`seq` 是否全 `-1`、是否出现在 `workspace.json#sessionIds`。
  **rc.5 世界预计会有 1–2 个，rc.2 预计 0 个；这是已知边界，不是本轮 FAIL**，但必须原样记。

## 交付物（落到 `.artifacts/r189/fleet/evidence/<你的世界>/`）

- `REPORT.md`：按 C1–C8 分节，每节 PASS/FAIL/UNKNOWN + 原始字节（错误码与消息一字不改）。
- `result.json`：`{world, host, tag, probes:{C1:{verdict,...},...}, unknowns:[...], portAfter, notes}`。
- 你的脚本与所有原始响应 JSON（如 `C1-create.json`、`C3-team_domain.json` 片段、`C4-replay.json`）。
- `port-after.txt`。
- 报告最后一节 `诚实性`：哪些是**看到**的、哪些是**推断**的、哪些 UNKNOWN；并回答一句：
  这个世界的 `team_domain.json` 此刻还有没有 `PREPARED` 行（有就逐条列，没有写 `PREPARED=none`）。

不要修改 tracked 文件，不要 commit，不要 push。世界收尾必须跑 `.artifacts/r189/teardown-<你的世界>.sh`
并把它的输出贴进报告。
