# 第 186 轮实机测试汇总（六世界，tag v0.3.0-trial.43）

同一份已发布产物（`v0.3.0-trial.43`），六套彼此独立的 DSH_HOME，两台宿主版本各三个世界，
每个世界从 git tag 安装插件、单独 boot、单独跑同一套探针，结束即拆、端口回收。

| 世界 | 宿主 | 端口 | A | B | C | D | E | F | 端口回收 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| r186-w1 | rc.5 | 13301 | PASS | PASS | PASS† | PASS | PASS | PASS | 000 / EMPTY |
| r186-w2 | rc.2 | 3271 | PASS | PASS | PASS† | PASS | PASS | PASS | 000 / EMPTY |
| r186-w3 | rc.5 | 13303 | PASS | PASS | PASS† | PASS | PASS | N/A | 000 / EMPTY |
| r186-w4 | rc.2 | 3273 | PASS | PASS | PASS† | PASS | PASS | PASS | 000 / EMPTY |
| r186-w5 | rc.5 | 13305 | PASS | PASS | PASS† | PASS | PASS | PASS | 000 / EMPTY |
| r186-w6 | rc.2 | 3275 | PASS | PASS | PASS† | PASS | PASS | PASS | 000 / EMPTY |

† = 拒绝本身可读、零副作用、不是 `internal-error`；但外层码错报为
`TEAM_RUNTIME_DURABLE_WRITE_FAILED`（把治理裁决说成存储故障）。六世界一致复现，
本轮已修（见下 §4）。

## 1. 探针与被验证的行为

- **A 新建团队的会话归属**：客户端自带 root session id 调 `team.create` → 立即写进
  `workspace.json#sessionIds`、`team.listRoots.defaultWorkspace` 正确；杀掉宿主、重启、
  换 cookie 后仍成立。六世界全 PASS。这同时是前一轮（issue #826「revived durable Team
  root」）修复的回归证明：boot 日志可见该 revive 行。
- **B 权限变更通知到达正在运行的 Worker**：`override.mutatePermission` 首次返回
  `mutation-proposal-pending` → 人工/干预 allow → 同 mutationId 重发得 `changed:true`；
  Worker 会话记录里出现 `agent/inbox/spliced`（`target:"next-step"`）与 `user/message`
  两条 `[team-perm-changed …]` 文本。六世界全 PASS。
  - w5 的附注（实测细节，非缺陷判定）：成员空闲时改动**不**立刻插通知，通知落在下一个
    步进边界；这是「下一条消息携带」的设计，不是丢失。
- **C 治理域装不下的 ask**：`write /work/report.md` 而 ceiling 只放行 `/work` 的 fail-open
  形状，`catalog.get`/`team.create` 接受，`member.create` 在激活第 13 步被
  `TeamServiceInstallError: MEMBER_ASK_UNENFORCEABLE` 拒（点名模板、工具、locator、
  ceiling 与两种修法），无 member、无子会话、磁盘无 `/work/report.md`、无待批干预单。
- **D 信封根本不带 `request-control` 的 ask**：在蓝图装载期即拒不合法蓝图，
  `TEAM_BLUEPRINT_SOURCE_INVALID` + `details.cause.details.code = MEMBER_ASK_WITHOUT_CONTROL`、
  `path=$.memberEnvelopes[0].envelope.allow`，`catalog.list` 标该 revision
  `unreadable/broken`，不产生团队行。
- **E 出厂 `trial-team` rev 4 的完整批准链**：Worker 发起 bash（`ask` 类）→ 控制请求落账
  → 唤醒 Officer → `team_list_pending_control` 看到它 → 批准 → Worker 真的执行
  `echo hello`、拿到退出码 0 → 区间收尾，projection `pendingControlCount` 回到 0，
  无 `PREPARED` 残留。两个 preset（`team-standard` / `team-cordis`）在列且 `read`
  返回真实 YAML。
- **F 诚实自检**：每份报告都写清「只走 HTTP RPC + 落盘证据，从未打开真实浏览器 GUI」。

## 2. 六世界一致复现的唯一真缺陷（本轮已修）

拒绝本身没问题，**外层错误码**有问题：一次治理拒绝被报成
`TEAM_RUNTIME_DURABLE_WRITE_FAILED`（存储写失败）。客户端只能从消息文本里猜
`MEMBER_ASK_UNENFORCEABLE`，无法用稳定码把「你的蓝图写错了」和「磁盘坏了」分开。

根因不在存储器，而在链路：激活第 13 步（创建子会话）同时也是治理域编译与服务产品安装的
位置，于是安装拒绝从工厂接缝冒出来，被套成「子会话创建失败」，再被统一映射的兜底分支
归到「耐久写失败」。

## 3. 附带观察（未升级为缺陷，需裁定）

- **每次失败的 `member.create` 留下一条 `PREPARED` operation 行**（w2/w4/w5 明确观测到，
  w1/w6 未逐行核对）。该行永远不会收敛：同一 requestToken 重放仍是同样拒绝，新 token
  再来又是新的一行。是否应该把「确定性拒绝」在日志里标成终止态，是耐久协议层的设计
  问题，不是本轮修的范围。
- **boot 播种的锚点团队（`rootSessionId: "team-root"`、`blueprintId: "trial-team"`）不在
  `workspace.json#sessionIds` 里**（w1 快照）。用户新建的团队（UUID root）在。
  这到底是「GUI 团队列表看不见 trial 团队」的可见性缺陷，还是「锚点团队没有归属者、
  不该进 workspace」的既有设计，需要先与 issue #835 的裁定（trial 层设计而非损坏）
  对齐再决定，不能直接当 bug 报。

## 4. 本轮修复

`packages/runtime/activation/adapter.ts` 保留第 13 步的身份（失败确实发生在这一步），
并把原因原样带进 `details`（`causeName` / `causeCode`，只认非空字符串 code）；
`packages/runtime/admission/gate.ts#mapActivationError` 按原因分流：
- 有类型的原因 → `TEAM_RUNTIME_POLICY_RESOLUTION_FAILED`（本就在远端封闭码表内，
  语义即「有效策略解析失败，fail closed」）；
- 无类型的原因 → 仍是 `TEAM_RUNTIME_DURABLE_WRITE_FAILED`（p6t1 R8 原样不变）。

精确的安装码刻意**不**进远端封闭码表，而是走 `details.causeCode`（与 P7-T3 生命周期
映射用 `details.lifecycleCode` 同一分层）。回归腿写在既有 P6-T1 恢复套件里
（R187-C1..C3，8 条断言），因此扫描台账不需要新的 booking。

## 5. 证据位置

`<worktree>/dev/agent-workflow/evidence/r186-trial43/fleet/evidence/r186-w{1..6}/`：每世界 `REPORT.md`、`result.json`、
探针脚本、原始 HTTP 响应、`port-after.txt`。token 全部 `<REDACTED>`。
