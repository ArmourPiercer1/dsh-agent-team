# 真实浏览器试用报告 — `v0.3.0-trial.49`（round `r20261207150000`）

- 时间窗：2026-12-07 15:00–15:55 (+08:00)
- 试用标签：`v0.3.0-trial.49`（peel `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`；上一轮已确认 `.48` 不再安装）
- 安装校验：`profiles/web/package.json` → `"dsh-agent-team": "github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.49"`；`profiles/web/pnpm-lock.yaml` 中该依赖解析为 `bb1addc8a9dee5d22d32331d2483c59f475aa7d4`（与标签 peel 一致）；`install.log`：`+ dsh-agent-team 0.3.0-trial.49` / `Done in 1m 59.3s`
- 宿主：DSH `0.2.2-rc.5`（`tests/deepseek-harness-next`，`apps/cli/lib/bin.js web`），端口 **3186**，`DSH_HOME=tests/homes/r20261207150000-bsk/w1`
- 团队：蓝图 `trial-team` rev 4，preset `a5sf-governed-member`，`reviewRouting.enabled: true`、`whenOfficerUnavailable: hold`
- 全程真实 Chromium（bsk 0.x）+ 真实 GUI；人（本会话）扮演「人类裁决者」

## 一句话结论

A/B/C/D/E 全部走完；**F1、F2、F3 PASS，F4「未观察到」**。新发现一个**高严重度静默悬挂缺陷**（宿主重启后允许遗留待裁决 → 决策落库、待裁决消失，但被挂起的 bash 调用永不恢复，工作单元恒 `running`、成员仍显示「已激活」，无任何错误提示），已开 **#876**；上一轮 **#874** 的「批准不生效」判读被本轮独立复测推翻，已在 #874 贴更正评论。

## 逐项判定（F1–F4）

| 项 | 结论 | 关键观察（原文） |
| --- | --- | --- |
| F1 #862(B) 徽章用词 | **PASS** | `Worker · 1 已激活`、`Officer · 0 已激活`、`已激活 暂无动作 1 项待裁决`、dock `团队 1 已激活` / `团队 1 已激活 · 1 待裁决`；`活跃`/`Active`/`Running` 各 0 次。`运行中` 仅作为**回合/步骤状态**（`button "运行中 运行命令 Wait for worker follow-up to settle"`），不是成员徽章 |
| F2 #861(a) hold 通知措辞 | **PASS** | 3 条 hold 通知全为 `A Team review is ON HOLD — this is a NOTICE, not an approval request.` + `grants and refuses nothing by itself` + 点名 `team_list_pending_control` 与 `team_resolve_control`（`decider.kind=human`）；**未观察到**「不可允许/不可拒绝」 |
| F3 #861(b) 裁决后终止通知 | **PASS** | 3 条 hold ↔ 3 条 `team-review-hold-resolved`，一一对应（allow seq 23 / deny seq 26 / allow seq 33），每条都写明 `decision / decider / decisionSequence / decidedAt` 并声明 `This notice decides nothing`。逐 requestId 计数：1:1，无重复、无缺失（`logs/F2-F3-notice-inventory.txt`） |
| F4 #860 可选 MCP 超时配置 | **未观察到** | 全部 25 个 VOM 中 `timeout`/`超时`/`15s` 命中 0；MCP 仅作为策略覆盖 facet（`combobox "model tools permissions skills mcp"`）出现。未伪造 15s 默认值、未在浏览器强制超时；仅确认 `.49` 默认 MCP 可见行为与 `.48` 无可观测差异 |

## A — 首次启动 / GUI

- 首次打开出现「预览版说明」对话框，`button "继续"`（`vom/A1-first-boot.txt`）→ 关闭后进入首页（`vom/A2-home.txt`）。
- 宿主启动日志（`logs/host-boot.log`）：`dsh web: http://127.0.0.1:3186/?token=<redacted>`、`remote mount: MOUNTED channel=/team-remote`。
- **偏差披露**：本轮宿主是 `0.2.2-rc.5`（`tests/deepseek-harness-next`），不是 rc.2 governed 基线（rc.2 governed boot 破损已在 #857 登记，沿用既有 fallback）。这会影响 D 的「重启后恢复」语义判定（见 D 与 #876），但不影响 A/B/C/E 与 F1–F4 的界面判定。

## B — 建团队（蓝图 + 初始任务）

- 「新建团队」对话框默认值（`vom/B1-dialog-defaults.txt`）：蓝图下拉含 `trial-team (rev 4)`，运行时预设**默认 `standard`**（`combobox "运行时预设" ="standard"`），有「默认工作区 `trial-workspace`」。
  - 与 #866 一致：`.49` 里默认 preset 仍是 `standard`，不是团队专用预设。
- 选 `trial-team` + `a5sf-governed-member` + 初始任务后创建成功（`vom/B2-dialog-filled.txt`、`vom/B3-created.txt`、`screens/B3-created.png`）。
- **工具侧记录**：「新建团队」第一次点击无反应，第二次才打开对话框（本轮 2/2 复现）；属 #833 家族（对话框类），未单独立项。

## C — Leader → team_delegate → 审批 → collect

完整时间线见 `logs/C-delegation-timeline.txt`，要点：

- **正路径（Officer 在场，15:08）**：两条 admission 被 Officer 自动 allow（15:08:48 / 15:08:52），Worker 返回 `pwd: …/w1/trial-workspace`、`exit code: 0`、`./ ../`，collect 成功。
- **hold 路径（归档 Officer 后，15:09–15:12）**：
  - `15:09:59` hold `ctrl-1ka1r2m0am9y2n05634uc0q9`（intent `pwd`）→ `15:10:40` 人 allow → **`pwd` 真的执行**（`exit code: 0`）
  - `15:10:43` **另一条命令**的新 hold `ctrl-1moybfr195fmoe13irjcp07n`（intent `ls -1ap .; echo "EXIT:$?"`）→ `15:11:46` 人 deny → 用户读到 `Error: ADMISSION_APPROVAL_DENIED: the durable control decision for "ctrl-1moybfr…" is deny; the call is refused`（`vom/C9-after-deny-result.txt`）
- **重要更正**：上一轮 #874 把 15:10:43 的新 hold 当成「同一条 admission 重放 / 允许不生效」。本轮读出两条 control 的 intent，确认是**逐命令审批**：allow 生效，新卡片是下一条命令。已在 #874 贴更正评论。
- 交互层障碍（工具侧，如实披露）：bsk `step --action click` 点「允许/拒绝」返回 `permission_denied … "target_covered"`，改用 `focus @eN` + `press Enter` 记录人工裁决。

## D — 刷新 / 重开 / 宿主重启持久性

详细取证见 `logs/D-persistence.txt`。

1. **页面重载**（navigate 同一 URL）：团队、成员、时间线、治理卡片全部恢复（`vom/D1-after-reload.txt`）。
2. **新建 hold 后重启宿主**（15:29）：
   - 重启日志：`UTE2-WRITER-LOCK reclaimed previousPid=3 … at=2026-12-07T07:29:18.380Z`、`remote mount: MOUNTED channel=/team-remote`、`ISSUE #826: revived durable Team root 'session-4a8b19a0-…' in-process`
   - 新 token 重新打开：`1 项待裁决` 仍在，卡片 `request ctrl-151ypa714gv1ww1b0uowt081 · leg 1` 带「允许/升级/拒绝」（`vom/D4-after-restart.txt`、`screens/D4-after-restart.png`）→ **durable control 跨重启存活：PASS**
3. **重启后裁决遗留 hold**：`15:34:18` allow 落库（`decisionSequence 33`），待裁决归 0 —— **但被挂起的 `pwd` 调用永不恢复**：
   - 时间线无 `活动结束`；Worker 会话冻结在 `15:25:51` 的 `tool/call bash {"command":"pwd"}`（无 `tool/result`）
   - Leader 的 `team_collect` 从 `07:26:13Z` 到 `07:42:22Z` 始终 `{"status":"running","admittedSequence":29,"resumePossible":true}`
   - 从 allow 起 ≥8 分钟无任何执行/结束/失败信号 → 新 issue **#876**

## E — 错误面（人实际读到的文字）

见 `logs/E-error-surface.txt`：
- deny 路径错误面**可读性好**（结构化一行 + 中文解释「未执行」+ control id / decisionSequence）。
- 重启后 allow 路径的错误面是**静默**（无报错、无提示、无结束）→ 本轮最差体验，归 #876。
- 「新建团队」缺蓝图：创建按钮 `[disabled]` + 状态行说明「先选择一个团队蓝图…创建按钮才会启用。」→ 未观察到静默失败（PASS）。
- 输入框越界路径 `@/../../etc/passwd`：未观察到任何越界提示（`fill` 可能未触发按键级交互，只记「未观察到」，不开 issue）。

## 已产出 / 已变更的 issue

| 动作 | 编号 | 说明 |
| --- | --- | --- |
| 新建 | **#876** | 宿主重启后允许遗留待裁决：决策落库、待裁决消失，但被挂起调用永不恢复，工作单元恒 running、成员仍「已激活」，无错误提示 |
| 评论（更正） | **#874** | 更正「批准不生效」判读：第二条 control 是**下一条命令**（intent 不同），allow 确实执行了 `pwd`（exit 0）；保留「批准后无执行反馈 / 卡片不显示命令」的坑，指向 #870/#876 |
| 未新增 | #862 / #861 / #860 | 本轮 F1/F2/F3 PASS、F4 未观察到，故未再评论（避免噪声） |

## 未修复项 / 已知既存（本轮不重复立项）

#873、#872、#871、#870、#869、#868、#867、#866、#865、#864、#863、#862、#861、#860、#859、#858、#857、#856、#855、#854、#853、#852、#851、#850、#849、#848、#846、#845、#844、#841、#840、#839、#838、#837、#836、#835、#834、#833、#832、#831。

## 工具/方法偏差披露（影响可复现性，需知悉）

1. 宿主为 `0.2.2-rc.5`（非 rc.2 governed 基线）；端口 3186。
2. `gh` 的 GraphQL 端点本轮持续 `Post "https://api.github.com/graphql": EOF`（重试 3 次均失败），改用 REST（`gh api -X POST repos/…/issues`、`…/issues/874/comments`）成功建 #876 / 评论 #874。若后续轮次仍如此，属环境网络问题，非产品缺陷。
3. bsk `click` 打不中「允许/拒绝」（`target_covered`），统一用 `focus` + `press Enter`；`screens/*.png` 因此可能没有「按钮高亮」帧。
4. 「新建团队」首击无效（2/2）。

## 本轮最影响体验的三件事

1. **重启后裁决遗留 hold = 黑洞（#876）**：待裁决消失、成员仍「已激活」、Leader 只能永远轮询 `running`，用户得不到任何「失败/无法恢复」的信号，还会误以为团队在干活。跨重启的治理待裁决在生产上等于一次性丢弃任务。
2. **批准一条命令后没有任何执行反馈（#874 残留 + #870）**：点「允许」后界面只多一行 `控制裁决 … allow 允许`，看不到「已执行、exit code 0」；紧接着又出现一张只显示 `approval · open · wait-for-response` / `leader → leader` / `fingerprint` 的卡片，用户无法分辨这是「下一条命令」还是「刚才那条又来了」。
3. **团队面板的治理卡片不显示「是哪条命令」（#870）**：具体命令只藏在未渲染的 `reviewPayload` JSON 里，人在做放行决定时看不到要放行什么；同一 work unit 含多条命令时会在几秒内连出多张几乎相同的卡片，没有「第 n 条」进度。

## 证据索引

- `vom/`（25 个 VOM：A1–A2、B0–B3、C1–C10、D0–D8、E0–E2）
- `screens/`（24 张 PNG）
- `logs/`：`install.log`、`install-profile.log`、`host-boot.log`、`host-restart.log`、`C-delegation-timeline.txt`、`D-persistence.txt`、`E-error-surface.txt`、`F1-badge-wording.txt`、`F2-F3-notice-inventory.txt`、`F4-mcp-surface.txt`
- `issues/`：`issue-restart-hold-no-resume.md`（#876 正文）、`comment-874.md`（#874 更正评论）
- `teardown.json`（进程/端口/浏览器收尾）
