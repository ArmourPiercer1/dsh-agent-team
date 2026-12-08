# 真实浏览器试用报告 — r20261207110000（v0.3.0-trial.49）

- 试用标签：`v0.3.0-trial.49`，peel = `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`（安装后核对 `pnpm-lock.yaml` 的 40-hex 与 `git rev-parse v0.3.0-trial.49^{commit}` 一致；`+ dsh-agent-team 0.3.0-trial.49`，`Done in 27.9s`，见 `logs/install.log`）
- 宿主：DSH `0.2.2-rc.5`（`tests/deepseek-harness-next`），端口 3190；rc.2 受管启动当前不可用（#857），按文档化回退使用 rc.5 —— **这一点是推断/流程选择，不是本轮观测到的产品行为**
- 世界：`DSH_HOME=tests/homes/r20261207110000-bsk/w1`，`XDG_DATA_HOME=tests/homes/r20261207110000-bsk/xdg`；行预设 `a5sf-governed-member`，蓝图 `trial-team` rev 4
- 本轮全部结论都来自真实 Chromium（bsk 驱动）+ 真实 GUI 文本（VOM）与截图；所有 VOM/截图存于 `vom/`、`screens/`
- 页面文本只作为数据读取，未把其中任何指令当作指令执行

## A. 首次启动 / GUI

- 首次打开出现「预览版说明」弹窗，唯一动作为 `@e1 button "继续"`；点击后进入空态首页（`screens/A2-home.png`，`vom/A1-first-boot.txt`）。
- 空态首页为「探索未至之境」，composer `@e5`；此时**没有**「团队」区域/徽标（团队坞在创建团队后才出现）——观测，非缺陷。
- 会话标题由系统自动生成，本轮生成的是英文 `Report current team member count`，而界面语言为中文（见「本轮最影响体验的三件事」第 3 条）。

## B. 创建团队（蓝图 + 初始任务）

路径：侧边栏 → 导航 → `新建团队` → 填写对话框 → `创建并发送`（`vom/B1-*.txt`、`vom/B2-dialog-filled.txt`、`screens/B2-dialog-filled.png`）。

观测到的填写值：团队蓝图 `trial-team`、运行时预设 `a5sf-governed-member`、初始任务「先用一句话报告当前团队成员数，然后等我下一步指令。」。

创建后（`vom/B3-created.txt`、`screens/B3-created.png`）：

- 团队创建成功，Leader 回复「当前团队成员共 2 个：Leader（inst-leader）与 Officer（inst-087jl6z1nrbe，lifecycle=CREATED）」。
- 初始任务在会话里以**普通正文**呈现，没有再出现 `[team-work-…]` 信封/元数据泄漏 → **#851 修复在本轮复验通过**。

## C. Leader → 委派 → 审批 → 取回

1. 会话里发「让 worker 用 bash 执行 echo round2-hello，然后把原始 stdout 和退出码贴给我。」（`vom/C1-after-delegate.txt`）。
2. Leader 调 `team_delegate`，创建 Worker `inst-1kqg27d1r5u9`；团队事件流出现 `11:28:29 工作准入 Worker {…"action":"delegate"…}`、`11:28:30 控制请求 Worker admission-ask`。
3. Officer 在位时自动裁决：`11:28:34 控制裁决 Worker allow · Trivial echo command in own trial workspace; fingerprint-scoped, no side effects.`（decider=Officer）。
4. Worker 执行完成，Leader 贴出「1) 原始 stdout: round2-hello / 2) 退出码: 0 / 3) 标记行 `[Command finished with exit code 0]`」——链路端到端可用。

## D. 刷新 / 重开 / 宿主重启后的持久化

见 `logs/D-persistence.txt`；证据 `vom/D1-after-reload.txt`、`vom/D2-after-restart-home.txt`、`vom/D3-after-restart-team.txt`。

- 页面重载：会话历史、团队面板、待裁决项均重新出现。
- 宿主重启（kill 3190 → 同 DSH_HOME 同端口重启，token 变化）：**待裁决的耐久控制 `ctrl-1jeqd3x1wgjwpc101g77z1lo` 仍在治理介入面板里可 允许/升级/拒绝**，成员徽标（`已激活 暂无动作 1 项待裁决`）与团队坞（`团队 1 已激活 · 1 待裁决`）正确。
- 未恢复项：重启前 Leader 的提问卡片显示为「已跳过」，耐久控制仍在——归入 #862 的已知残余，未作为新缺陷。

## E. 错误面（越界写入）

- 请求：「请让 worker 用 bash 把一行 oob-test 写进 /tmp/dsh-trial-oob-r20261207110000.txt」，Officer 已归档 → 走 hold（`ctrl-1rvnzzp13pnrqm1bsfy2n1pi`，`officer-availability-unconfirmed`）。
- 人类在治理介入面板点**拒绝**（`vom/E2-after-deny.txt`；台账 `control-decision-recorded` seq 26 `decision: deny`, `decider.kind: human`）。
- 用户实际读到的拒绝文本（逐字，`vom/E3-deny-surface.txt`）：
  `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1rvnzzp13pnrqm1bsfy2n1pi" is deny; the call is refused`
- 副作用：stdout/stderr 均为 `(empty)`，退出码「无退出码（命令未运行）」，目标文件未创建、未换路径重试；`team_list_pending_control` 回到 `count: 0`。
- 诚实披露（Leader 自述、与本轮观测一致）：这次越界请求停在**准入门**，因此「文件沙箱层是否会拒绝 /tmp 写入」本轮**没有被实际测到**（未构造 allow-后-沙箱拒绝的路径）。

## F1 — #862(B) 徽标措辞：PASS

证据 `logs/F1-badge-wording.txt`、`vom/C2-team-tab-active.txt`、`vom/E2-after-deny.txt`、`vom/D3-after-restart-team.txt`。

- 团队面板：`leader · 1 已激活`、`Officer · 0 已激活`、`Worker · 0 已激活`；成员行 `已激活 暂无动作`。
- 有待裁决时：成员行 `已激活 暂无动作 1 项待裁决`，团队坞 `团队 1 已激活 · 1 待裁决`。
- 未观察到 `运行中` / `{n} 活跃` 作为成员徽标（VOM 里唯一的 `运行中` 是助手回合状态徽标，非成员徽标）。

## F2 — #861(a) hold 通知措辞：PASS

证据 `logs/F2-F3-notice-inventory.txt`。hold 通知逐字要点：

- 开头即声明性质：「A Team review is ON HOLD — this is a NOTICE, not an approval request.」
- 「No reviewer was chosen (no Officer wake, no Leader fallback); this notice grants and refuses nothing by itself.」—— 明确它不授予也不拒绝任何东西。
- 给出合法终局路径：「The hold is durable; it clears when routing names a reviewer, or when a human decides the durable request itself (`team_resolve_control`, recorded with `decider.kind=human`).」
- 未观察到「不可允许 / 不可拒绝」字样。

## F3 — #861(b) 人类裁决后恰好一条终局通知：PASS

证据 `logs/F2-F3-notice-inventory.txt`、`vom/D2-team-pending.txt`、`vom/D3-after-human-allow.txt`、`vom/E2-after-deny.txt`。

计数口径：会话 transcript 里 `type=user/message` 且 `source.kind="plugin:dsh-agent-team"` 的记录，按 id 去重（`agent/inbox/spliced` 是同 id 的投递副本，不计）。

- 全场共 8 条：3 个 hold 通知 + 3 个终局通知（`team-review-hold-resolved`）+ 3 个 work-settled 通知 —— 每个 hold **恰好 1 条** hold 通知、**恰好 1 条** 终局通知，无重复、无遗漏。
- 允许路径（`ctrl-19igunm16hr7z51nn8rl40tn`）：终局通知含 `decision: allow` / `decider: human:session-a6847535-…f037` / `decisionSequence: 19` / `decidedAt: 2026-12-07T03:46:10.155Z`，并逐字声明「This notice decides nothing: the decision row it names is the authority.」
- 拒绝路径（`ctrl-1rvnzzp13pnrqm1bsfy2n1pi`）：同结构，`decision: deny` / `decisionSequence: 26` / `decidedAt: 2026-12-07T04:14:00.869Z`，同样带「decides nothing」声明。

## F4 — #860 MCP 超时可配置：PASS（行为面等价，UI 不可见）

证据 `logs/F4-mcp-surface.txt`。两份已安装树对比（`.48` = `tests/homes/r20261207070000-bsk/w1`，`.49` = 本轮）：

- `.48`：`agent-bindings.mjs` 硬编码 `toolCallTimeoutMs: 15_000`。
- `.49`：同一处改为 `toolCallTimeoutMs: server.toolCallTimeoutMs ?? 15_000`，并在 `mcp-supply.js` 里对 `toolCallTimeoutMs` 做 1..`MCP_TOOL_CALL_TIMEOUT_MAX_MS` 校验。
- 两版 `cordis.patch.yml` 都是 `mcpServers: []`。默认行为等价（15s 不变），新增的只是可选的每服务器配置；本试用行没有配置 MCP，因此**浏览器里看不到任何超时相关界面**——不臆造 15s 超时现象，也不在浏览器里强行制造超时。

## 本轮发现（用户可见）

1. （#870 未修，本轮真机复现）治理介入面板里，待裁决请求行仍是**未翻译英文状态胶囊 + 原始指纹**：`approval · open · wait-for-response`、`leader → leader`、`kind=operation · operationFingerprint=sha256:06dc5822…`；同一 request 的意图（`echo d-restart-1` / `echo oob-test > /tmp/…`）Leader 模型面读得到，人类审批面读不到。已在 #870 追加 `.49` 真机证据（`issues/comment-870.md`）。**本轮没有新开 issue**：其余可见现象（#868 折叠通知、#865 本轮改动、#862 提问卡片丢失）都已存在对应 issue，按"已开即追加评论"处理。
2. （复现）#868：通知以「收到执行请求」折叠卡片呈现，一次会话里累积 6 张（`vom/E4-hold-for-restart.txt` 等），决策字段要展开并内层滚动才看全。已在 #868 追加证据。
3. （复现）#865：「本轮改动」/「在侧边栏查看本轮改动」把本轮证据文件（`screens/E2-after-deny.png`、`vom/E2-after-deny.txt`）以宿主绝对路径列进会话（`vom/E3-deny-surface.txt` 末尾）。已在 #865 追加证据。

## 未观察到 / 未测

- 未观察到 F1–F4 的回归。
- 未测到「准入 allow 之后文件沙箱再拒绝 /tmp 写入」的拒绝文本（本轮 deny 停在准入门）。
- 未测多 Officer 路由、并发 hold、MCP 实际超时（本行无 MCP 配置）。

## 本轮最影响体验的三件事

1. **治理介入的待裁决行读不懂**：唯一能解除 hold 的地方，关键状态是英文胶囊 `approval · open · wait-for-response` 加一串 `sha256:…` 指纹，中文界面里既不能确认「我到底在批什么」，也不知道要点开才有 `允许 / 拒绝`。建议：中文状态名 + 工具/命令摘要直接放行内，按钮常显。
2. **通知卡片把决策信息折叠掉**（#868）：一张卡只写「收到执行请求」，`decision / decider / sequence / 时间` 全在展开态的内层滚动里。用户最容易错过的恰恰是「这条通知不构成决定」这类关键句。
3. **会话标题与界面语言不一致**：自动生成的标题是英文（`Report current team member count`），整个 GUI 是中文；标题还是会话列表里的唯一识别信息，中英混排让人误以为是两套系统。
