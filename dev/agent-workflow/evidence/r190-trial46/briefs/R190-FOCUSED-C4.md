# WORLD-AGENT-BRIEF — round 190 / FOCUSED-C4（trial tag `v0.3.0-trial.46`）

你是这个世界的**唯一**测试员。你拿到的是一个从 tag 自己的字节干净安装出来的 DSH 世界
（插件 `dsh-agent-team@v0.3.0-trial.46`，宿主 rc.2 或 rc.5，见你的世界名）。
本轮**只改了一个错误码的映射**，别的东西都应当和上一轮一模一样。你的任务：证明这个改动在
**安装出来的字节上**真的成立，并且没有把上一轮已经修好的东西弄坏。

## 背景（一句话，看完就够了）

上一轮（`v0.3.0-trial.45`，六个世界）测出一个确定性缺陷：一个被**永久拒绝**的激活操作，
它的同 token 重放被报成 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（"存储坏了"），而实际上
**一次写都没有发生**，真正的身份是 `ACTIVATION_OPERATION_FAILED`（"这个逻辑操作已死，请换新 token"）。
`v0.3.0-trial.46` 新增了一个封闭错误码 `TEAM_RUNTIME_OPERATION_FAILED` 并把它接上了线。

## 铁律（违反即本次测试作废）

1. 不许说"通过了"除非你**真的看到证据**。每条都要留原始字节（HTTP 响应、落盘 JSON、宿主日志行、
   或安装目录里的源码文本）。`UNKNOWN`、`ENV_BLOCK`、跳过、超时**都不是 PASS**，必须原样记 UNKNOWN 并写原因。
2. **真实浏览器 GUI 没有打开过**（本机没有 `bsk`）。不许写"GUI 已修好"，不许对渲染下任何结论。
3. 只动你**自己的世界**：`tests/homes/<你的世界>` 和你的端口。**绝对不碰** `:3080`、`~/.dsh`、
   `~/.bsk`、其他世界（`tests/homes/r18*`/`r190-*` 里不是你的那些）、仓库 tracked 文件、git。
4. 不打印、不落盘任何 API key / `token=`；证据里必须 redact。
5. 收尾必须 kill 整个进程组，报告里写 `portAfter=<curl code> ss=<ss -ltnp 输出或 EMPTY>`，端口回 `000`。
6. 所有命令先 `unset HTTPS_PROXY HTTP_PROXY https_proxy http_proxy ALL_PROXY all_proxy NODE_USE_ENV_PROXY`。
7. **任何**结论必须来自同一个世界、同一份安装字节；不许改世界里的 blueprint 之后假装"重试成功"。

## 工具面（已在前几轮验证，直接用）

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
  `member.create` 的 `caller` **必须**是绑定的 root（`{kind:"human",humanId:"team-root"}`）。
  `catalog.get` 的 revision 参数名是 **`blueprintRevision`**（上一轮有世界写成 `revision` 被 `malformed-params` 拒）。
- 嵌套路径：remote 把插件域错误的细节放在 `details.cause.details.*`（**不是** `details.*`）。

## 先做的 C0：先证明"修好的字节真的装进去了"

在开测之前（只读，不碰世界）：

```
grep -c TEAM_RUNTIME_OPERATION_FAILED <你的 home>/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages/runtime/admission/errors.js
grep -c TEAM_RUNTIME_OPERATION_FAILED <你的 home>/profiles/web/node_modules/dsh-agent-team/packages/runtime/dist/packages/remote/src/handlers/dispatch.js
grep -c TEAM_RUNTIME_OPERATION_FAILED <你的 home>/profiles/web/node_modules/dsh-agent-team/packages/client/composition-shim/client-bundle.js
```

第三条是**必测**的：远端错误码白名单是**被整份内联**进客户端 composition bundle 的，
只重建 `dispatch.js` 而忘了重建 bundle 时，线上会悄悄降级成 `internal-error`。
（`gate.js` 里搜不到这个**字面量**是正常的——它引用 `TEAM_RUNTIME_ERROR_CODES.OPERATION_FAILED`
常量；要断言映射是否在，搜 `OPERATION_FAILED` 即可。）

（若路径不完全一样，就在 `profiles/web/node_modules/dsh-agent-team/` 下 `grep -rl TEAM_RUNTIME_OPERATION_FAILED | head`，
把真实路径记进报告。）断言：三处都 ≥1，且安装版本 `package.json` 是 `0.3.0-trial.46`。
**这两条不成立就别往下测，直接报 ENV_BLOCK 并说明。**

## 你要测的（C1–C8，每条 PASS / FAIL / UNKNOWN + 证据）

夹具：`.artifacts/r190/fixtures/C-ask-unenforceable.yaml`（**只读**；复制到你自己的
`$DSH_HOME/blueprints/` 再用；记 sha256）。`catalog.list` / `catalog.get`（id `r186.ask.unenforceable`，rev 1）
应成功。**拒绝发生在 `member.create`，不是 `team.create`** —— `team.create` 会成功（root + Leader）。

- **C1 拒绝身份（必须没变）**：`team.create` 建好书 → 固定 requestToken `TK-1`（自己编 uuid，记进报告）→
  `member.create`(v9) 建 `worker`。断言：外层 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`；
  `details.cause.details.causeCode == "MEMBER_ASK_UNENFORCEABLE"`；
  `details.cause.details.causeName == "TeamServiceInstallError"`；`message` 点名模板/工具/路径并给修法（原样抄）。
  外层是 `DURABLE_WRITE_FAILED` 或 `internal-error` → **FAIL**。
- **C2 副作用为零**：`team.getProjection` 成员数不含该实例；`intervention.list` 无 pending；
  `/work/report.md` 不存在。
- **C3 账本收尾（上一轮修复，必须仍成立）**：读 `<home>/storages/team_domain.json`，`json.loads` 每一条
  `tables.operations` 的值，按 `intent.payload.instanceId`/`label` 找到刚才那条。断言 `phase == "FAILED"`
  （**不是** `PREPARED`）；`failureDiagnostic` 非空且含 `MEMBER_ASK_UNENFORCEABLE`、`step 13`、`never created`
  （抄全文）；无 `childSessionId`。留 `PREPARED` → **FAIL**。
- **C4 同 token 重放（本轮的唯一验收点）**：用**同一个 `TK-1`** 再发一次完全相同的 `member.create`。断言：
  1. 外层 `code == "TEAM_RUNTIME_OPERATION_FAILED"` —— 这是本轮修复的**唯一**判定线；
  2. **不是** `TEAM_RUNTIME_DURABLE_WRITE_FAILED`，**不是** `internal-error`；
  3. `details.cause.details.providerCode == "ACTIVATION_OPERATION_FAILED"`；
  4. `details.cause.details.operationId` 等于 C3 那条 operation 的 id；
  5. `details.cause.details.failureDiagnostic` 与 C3 的文本**逐字节相同**；
  6. `message` 明确让调用方"换新的逻辑操作/token"（原样抄）；
  7. 宿主日志**没有**第二次 `TeamServiceInstallError`；账本**没有**新 operation 行（行数不变）。
  把整个响应 JSON 原样存档（`C4-replay-TK1.json`），并单独存一份"字段抽取"（`C4-verdict.json`）。
- **C5 新 token 重试**：用新 requestToken `TK-2` 再发。断言：又是 `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`
  + 同一 `causeCode`，并**再多一条** `FAILED` 行（不是 `PREPARED`）。
- **C6 配额没有被吃掉**：如果蓝图允许，再建**第二个**团队（同蓝图）+ `member.create` 一个 worker，
  断言它同样被拒（不是 `QUOTA_EXCEEDED`）。无法判定 → UNKNOWN 并写原因。
- **C7 正常流程没被弄坏**：跑一次正常 `trial-team` rev 4 的建团队 + Leader 建 worker（`member.create` 成功），
  断言该团队账本里**没有** `PREPARED` 行；若你的世界里有 `trial-team` 之外的正例也可用。
- **C8 重启后仍确定性成立**：用 `.artifacts/r190/teardown-<你的世界>.sh` 停宿主 → 用
  `.artifacts/r190/boot-<你的世界>.sh` 重起（新 token、新 cookie）→ 读账本（行数不变、diagnostic 逐字节相同、
  `PREPARED` 仍为空）→ 再用 `TK-1` 重放一次，断言**仍然是** `TEAM_RUNTIME_OPERATION_FAILED`（不是重启后变了）。
  重启后若端口/登录失败，记 ENV_BLOCK 并写清你做了什么。

## 交付物（落到 `.artifacts/r190/fleet/evidence/<你的世界>/`）

- `REPORT.md`：C0 与 C1–C8 分节，每节 PASS/FAIL/UNKNOWN + 原始字节（错误码与消息一字不改）。
- `result.json`：`{world, host, tag, installedVersion, probes:{C0:{...},C1:{verdict,...},...}, unknowns:[...], portAfter, notes}`。
- 你的脚本与所有原始响应 JSON（`C1-create.json`、`C4-replay-TK1.json`、`C4-verdict.json`、`C8-replay-after-restart.json` 等）。
- `port-after.txt`（teardown 输出）。
- 报告最后一节 `诚实性`：哪些是**看到**的、哪些是**推断**的、哪些 UNKNOWN；并回答一句：
  这个世界的 `team_domain.json` 此刻还有没有 `PREPARED` 行（有就逐条列，没有写 `PREPARED=none`）。

不要修改 tracked 文件，不要 commit，不要 push。世界收尾必须跑 `.artifacts/r190/teardown-<你的世界>.sh`
并把它的输出贴进报告。
