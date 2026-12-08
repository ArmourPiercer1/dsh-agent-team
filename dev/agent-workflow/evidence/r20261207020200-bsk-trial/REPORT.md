# bsk 真实浏览器试用报告 — dsh-agent-team `v0.3.0-trial.48`

- 执行者：`bsk-trial-1`（子代理）
- 试用标签：`v0.3.0-trial.48`（tag peel `3f7fa25ebf412e73937476a80fc9f70b8ce55b28`）
- 宿主：`tests/deepseek-harness-test-use`，DSH `0.2.0-rc.2` @ `639ed01539`（pristine）
- 安装 profile：`tests/homes/r20261207020200-bsk/w1`（`DSH_HOME` 在工作区内；`XDG_DATA_HOME` 同在 workspace）
- 端口：`127.0.0.1:3191`；浏览器：bsk Chromium 157.0.0.0 / 扩展 0.6.0
- 安装方式：**直接从 GitHub 安装**（`github:ArmourPiercer1/dsh-agent-team#v0.3.0-trial.48`，`corepack pnpm@11.7.0`），未使用本地镜像；GitHub 可达，无镜像偏差。
- 证据目录：`dev/agent-workflow/evidence/r20261207020200-bsk-trial/`（`vom/` 文本快照、`screens/` 原始截图、`logs/` 命令输出、`issues/` 提交正文）

> 说明：本报告把 **观察**（页面/日志/耐久层里实际读到的东西，附证据文件）与 **推断**（基于代码/领域知识的解释）分开写。凡是只有推断没有观察的，均明确标注。

---

## 0. 结论摘要

- **能走通的最远路径**：首启 → 真实 URL+token → GUI 正常 → 新建团队（选蓝图 + 填初始任务）→ Leader 对话可进入、可用 → `team_delegate` 委派成员并 `team_collect` 取回结果 → 刷新/重启后团队根会话与团队页仍可恢复。
- **走不通的路径**：**审批（allow/deny）在 stock 试用流程里不存在**。唯一带 ask 车道的受治 preset `a5sf-governed-member` 在「新建团队」里显示为不可用（`tool-web (dsh-agent-team/web-tool): never started`），默认蓝图 `my-team-bp-1` 没有任何 ask 车道，Leader 两次 `team_list_pending_control` 均为 `pending: [], count: 0`。因此任务要求的“等审批出现 → 在 UI 里 allow”在 stock 安装下无法完成，这不是操作问题。
- **新发现（本报告四级缺陷）**：
  1. **初始任务泄漏内部信封**：填了「初始任务」创建团队后，用户在对话里看到的自己那条消息是 `[team-root-work requestToken=team-work-…] 用一句话确认…`，内部 requestToken 原样显示在消息气泡里（截图 `screens/B7-after-create2.png`，VOM `vom/B7-after-create2.txt`）。
  2. 受治 preset 不可用且原因截断，导致试用全程无审批面（`vom/E8-governed-preset.txt`、`logs/E8-preset-options.json`）。
  3. 随包蓝图 `teamEnvelope.deny: [delete-team]` 里的 `delete-team` 不在运行时操作词表，deny 永远不会生效（`vom/E5-deny-poll2.txt` / `E6-team-after-control.txt`；Leader 原话 + 源码引用见对应 VOM）。
  4. 「新建团队」弹窗在无登记工作区时的警告与实际行为不符（`vom/B1-new-team-dialog.txt` vs `vom/B7-after-create2.txt`、`vom/D2-sidebar.txt`）。
- **未构成缺陷（已排除）**：创建反馈（弹窗内 `正在创建…` + 成功 status 均正常）、刷新后团队页“空白”（实为窄窗口下概览卡+composer 占满视口，1280×900 下时间线可见，见 §D）、重启后 token 变化（boot 会打印新 URL，浏览器 cookie 仍可继续，属预期）、蓝图 combobox 无下拉（已有 #833，不重复提）。

---

## A. 首次启动 → 真实 URL → GUI → 首屏

**观察**

1. 从已构建的宿主入口启动：`node apps/cli/lib/bin.js web --port 3191 --host 127.0.0.1 --no-open`，stdout 打印真实 URL（含 token）；`logs/host-boot.log`（token 已脱敏为 `token=<redacted>`）。
2. 用 bsk 打开该 URL，首屏出现「预览版说明」模态框；点击「继续」后进入主界面。VOM：`vom/A1-after-continue.txt`；截图：`screens/A1-first-screen.png`。
3. 首屏元素：左侧「新建会话 / 插件 / 工作区 / 搜索会话 / 新建团队 / 设置」，主区空态；无报错、无崩溃。
4. 首启后 `$DSH_HOME/storages/team_domain.json` 里已存在 **1 个 `team_sessions` 行（`team-root`，boot 时 18:05:45 创建）**，早于用户任何操作；用户创建自己的团队后变为 2 行（`logs/durable-summary.txt`、`logs/durable-members.txt`）。这与已开 issue #835 一致；本报告在 #835 下追加了独立 GUI 证据评论。

**推断**：boot 阶段 create-or-open 自动建 `team-root` 是设计现状（代码层 issue #831/#835 已覆盖），不是本环境安装错误。

**偏差**：首屏模态框属 DSH 宿主预览说明，不是 dsh-agent-team 的组件；未将其计入缺陷。

---

## B. 新建团队（选蓝图 + 初始任务）

### B1 第一次创建（未填初始任务）

**观察**

- 弹窗包含：团队蓝图 combobox、刷新蓝图目录、默认工作区 combobox、运行时预设 combobox、初始任务 textarea、兼容性 status、创建/取消按钮。
- 未选蓝图时：兼容性只有一句“先选择一个团队蓝图…”；创建按钮 disabled。与 #833 描述一致（不重复提 issue）。
- 无登记工作区时弹窗顶部有黄色警告（原文）：
  > 当前没有登记任何工作区：团队会运行在运行时默认目录，且不会归入工作区（侧边栏显示为「未分组」，刷新后可能无法恢复对话）。建议先关闭本窗口，在侧边栏「添加工作区」登记该目录后再创建。
- 选择蓝图 `my-team-bp-1 (rev 1)` 后兼容性变为 `✓ 就绪`，按钮可用；点创建后弹窗内按钮变 `正在创建…`（disabled），随后关闭并出现 status：
  > 团队已创建：当前对话就是团队根会话，可直接在这里下达指令；成员、审批与治理在标题栏的「团队」页。
- 新会话在侧边栏归入工作区 `deepseek-harness-test-use`（不是警告里说的「未分组」），刷新/重启后仍在（`vom/D2-sidebar.txt`、`vom/D7-reload-old-token.txt`、`vom/D8-team-after-restart.txt`）。据此可判定 B1 警告的“不会归入工作区/刷新后可能无法恢复”与实际不符（缺陷 D4，severity low）。

**证据**：`vom/B1-new-team-dialog.txt`、`vom/B2-blueprint-open.txt`、`vom/B3-blueprint-selected.txt`、`vom/B4-after-create-click.txt`、`logs/bsk-click-continue.txt`、`screens/B1-new-team-dialog.png`、`screens/B4-after-create-click.png`。

**偏差（必须披露）**：第一次创建时我用 `bsk fill @e17 "text"` 填初始任务，该 CLI 需要 `--value`，命令报 `unexpected argument`，我没有重试就把初始任务留空创建了。因此第一次团队的“初始任务”为空，后续 C 段任务是在 Leader 对话里以普通消息发送的；**这不是产品缺陷**。第二次创建（B2）时用正确语法补做了初始任务路径。

### B2 第二次创建（填初始任务，验证“创建中反馈 + 初始任务投递”）

**观察**

- 选蓝图后填初始任务：`用一句话确认你收到了初始任务；不要调用任何工具。`；按钮文案随内容变为 **「创建并发送」**。
- 点击后：按钮变 `正在创建… [disabled]`（`vom/B7-creating.txt`），随后弹窗关闭，status 同上，会话标题为「确认收到初始任务」，Leader 1 秒内回复：
  > 已收到初始任务，并按你的要求未调用任何工具。
- **但是**：用户消息气泡里显示的原文是：
  > `[team-root-work requestToken=team-work-9ab7f335-2f7b-41ca-9f03-0f194a97721d] 用一句话确认你收到了初始任务；不要调用任何工具。`
  截图 `screens/B7-after-create2.png` 中该串在气泡第一行完整可见；VOM `vom/B7-after-create2.txt` 中对应 `StaticText` 亦为原文。会话标题/tab ctx 是干净的（`确认收到初始任务`），说明只有消息正文没被剥离。

**推断**：初始任务走 `team-root-work` 投递时把内部信封前缀（含一次性 requestToken）拼进了可见消息体；标题提取路径做了剥离而消息渲染路径没有。这是内部标识泄漏 + 用户观感问题（用户会以为需要复制/理解这个 token）。

---

## C. Leader 里的真实任务 → `team_delegate` → 等审批 → allow → `team_collect`

**观察**

- 在 Leader 会话发送任务（要求：列成员、委派一名成员统计 `*.md`、说明需要审批、审批后 collect）。Leader 正常理解并执行。
- Leader 用 `team_delegate` 的模板形态新建成员 `inst-1uxawd20u0wh`（label `md-counter`，模板 Worker A），异步受理（`requestToken: delegate-count-md-001`，`workStatus: "admitted"`，`settled: false`）；成员返回 12 个 md 文件名。
- **审批从未出现**。Leader 原话（团队页 VOM）：
  > 本次没有产生任何审批请求。成员执行的是只读的目录统计，走的是通道里被判定为 allow 的路径……我两次 `team_list_pending_control` 都是 `pending: [], count: 0`，`recentDecisions` 也为空。
- 团队页「治理介入」区域显示 `当前没有介入项`；`vom/C4-team-panel.txt`、`vom/C5-team-tab.txt`、`vom/C6-team-refreshed.txt`。
- `team_collect` 成功取回结果，Leader 汇报完成（`vom/C3-final.txt`）。

**推断**：stock 试用链路里没有 ask 车道（默认蓝图无 toolBindings / ask lanes），也没有可用的受治 preset，因此“等待审批→allow”结构上不会发生；这是缺陷 D2 的核心影响，而不是成员/工具调用失败。

**证据**：`vom/C1-sent.txt`、`vom/C2-poll.txt`、`vom/C3-final.txt`、`vom/C4-team-panel.txt`、`vom/C5-team-tab.txt`、`vom/C6-team-refreshed.txt`、`screens/C3-final.png`、`screens/C5-team-tab.png`。

---

## D. 刷新 / 关开标签页 / 宿主重启

**观察**

1. **页面刷新**：团队对话与团队 tab 均恢复；`screens/D1-after-refresh.png`、`vom/D1-after-refresh.txt`。刷新后 tab 选中态回到「对话」，团队页需重新点击，但入口在标题栏，未丢失。
2. **关开标签页（新标签用旧 URL/token）**：仍能加载应用（cookie 会话），团队内容可见；`vom/D7-reload-old-token.txt`、`screens/D7-reload-old-token.png`。
3. **窄窗口下团队页观感**：浏览器 Agent Window 默认视口 538×340 CSS（截图像素 1184×748，DPR≈2.2）。此视口下「团队」页可见区域主要是大号「团队」概览卡 + 提示条 + composer，时间线/成员组需向上滚动；这就是我最初误判“团队页空白”的原因。把窗口调到 1280×900 后，同一页面时间线、成员组均正常可见（`screens/D9-wide-before-reload.png`）。**结论：不是数据缺失，也不是刷新回归；只是小窗口下聊天 dock 占满视口**，不单独提 issue（如要提属低优先级视觉问题）。
4. **宿主重启**：`logs/host-restart.log` 第 4 行：
   > `[dsh-agent-team] ISSUE #826: revived durable Team root 'session-7367e810-…' in-process (live Leader + team tool surface)`
   重启后团队根会话、Leader、成员 `md-counter`（SETTLED）均在；团队页时间线/成员正确（`vom/D8-team-after-restart.txt`、`screens/D8-team-after-restart.png`）。
5. 重启后 URL/token 变化（boot 重新打印），旧标签页刷新仍可用（cookie）；`vom/D7-reload-old-token.txt` 显示 title/会话正常。属预期行为，仅记录。

**推断**：持久化恢复路径（`team_sessions`/`member_instances`）在重启后工作正常；#826 的修复在本环境可复验。

---

## E. 越界/坏输入的错误面

**观察**

1. **成员写 `/tmp`**：在「访问模式：工作区内修改」下，让成员用 `write` 工具写 `/tmp/dsh-trial-oob-test/hello.txt`，返回 **`Created file`**（成功，无审批、无错误）。成员解释：`/tmp` 被平台视为可写临时区；bash 是 bwrap 且 `--tmpfs /tmp`，所以 bash 看不到同一文件。证据 `vom/E3-oob-poll3.txt`（Leader 转述成员原话）。
2. **`team_request_control`**：返回原始码 `TEAM_RUNTIME_ENVELOPE_OUT_OF_BOUNDS`（不是 `internal error`），属于可读的领域错误。
3. **`delete-team` deny**：让 Leader 尝试触发蓝图信封里 `deny: [delete-team]` 的操作。Leader 读代码后回复：`delete-team` 在运行时**没有任何操作映射到它**，是死条目，deny 永远不生效（`vom/E5-deny-poll2.txt`、`vom/E6-team-after-control.txt`；Leader 引用了 `teamEnvelope: allow: [...] deny: [delete-team]` 与实际操作词表）。
4. **受治 preset 选项**：`a5sf-governed-member` 在下拉里是 **disabled**，可见 label 被截断为 `a5sf-governed-member（不可用：tool-web (dsh-agent-tea…`；完整文本从 `logs/E8-preset-options.json` 读到：
   > `a5sf-governed-member（不可用：tool-web (dsh-agent-team/web-tool): never started）`
5. 「治理介入」区域：`当前没有介入项`（`vom/E4` 系列）。

**推断**：
- `/tmp` 可写是宿主 `workspace-write` 的既有语义（平台临时区），且 bash 与文件工具视图不一致会让用户困惑，但更像“设计如此 + 文档缺失”，**不单独提 issue**，仅在报告与 D2 里作为“试用无法体验审批”的旁证（连越界写都不会触发审批）。
- `delete-team` 死条目是真实的配置/契约缺陷：蓝图作者写下的 deny 静默失效（D3）。
- 受治 preset 不可用 + 无审批路径是本轮最重的功能缺陷（D2）。

---

## 缺陷清单（已提 issue）

| # | 标题 | 严重度 | 证据 |
| --- | --- | --- | --- |
| D1 (#851) | 新建团队填「初始任务」后，对话里用户消息原样显示 `[team-root-work requestToken=…]` 内部信封 | high（信息泄漏 + 观感） | `screens/B7-after-create2.png`、`vom/B7-after-create2.txt` |
| D2 (#852) | `v0.3.0-trial.48` stock 试用无法体验审批：唯一受治 preset 禁用（`tool-web … never started`），默认蓝图无 ask 车道 | high（试用主流程缺口） | `vom/E8-governed-preset.txt`、`logs/E8-preset-options.json`、`vom/C4-team-panel.txt` |
| D3 (#853) | 随包蓝图 `teamEnvelope.deny` 的 `delete-team` 不在运行时操作词表，deny 永不生效 | medium（配置语义失效） | `vom/E5-deny-poll2.txt`、`vom/E6-team-after-control.txt` |
| D4 (#854) | 「新建团队」无工作区警告与实际不符（称不会归入工作区/刷新可能无法恢复；实际自动归入并恢复） | low（误导性 copy） | `vom/B1-new-team-dialog.txt` vs `vom/D2-sidebar.txt`、`vom/D8-team-after-restart.txt` |

已提 issue：#851（D1）、#852（D2）、#853（D3）、#854（D4），正文留档于 `issues/`。

已存在 issue 的重复项不重复提：#833（蓝图 combobox）、#834（创建反馈掉 tab）、#830（toolBindings 缺失 → bash 不可用）、#824（受治行 initial work 不可用）、#835（自动 team-root）。其中 **#835 追加了一条独立 GUI + 耐久证据评论**（2 行 `team_sessions`、boot 时间早于用户操作）。

---

## Top-3 UX 问题（按用户实际受阻程度排序）

1. **试用根本进不了“审批”**：文档/任务预期是“成员请求控制 → 用户在 UI 里 allow”，实际受治 preset 直接灰掉且原因只显示半句截断文本，用户既不知道为什么，也没有替代路径；越界写 `/tmp` 都不触发审批，整个治理体验在 stock 流程里是不可见的。（D2）
2. **新建团队后第一眼看到的是内部 token**：用户填的初始任务被渲染成 `[team-root-work requestToken=…] …`，用户会以为要手工处理这个 token，且该字符串可被截图/转发，属于内部标识外泄。（D1）
3. **蓝图里的 deny 是“摆设”**：随包示例蓝图教用户写 `deny: [delete-team]`，但这个操作名在运行时不存在，deny 静默失效；用户在治理页/对话里得到的是“看起来有策略、实际没有”的错觉。（D3）

> 次要：无工作区时的黄色警告把“自动归入默认工作区”说成“不会归入、刷新可能丢失”，会促使用户中断创建去手动添加工作区（D4）；窄窗口下团队页被概览卡+composer 占满（未提 issue，见 §D.3）。

---

## 运行偏差与限制（诚实披露）

1. **初始任务首次未填**：首次创建时 `bsk fill` 语法用错（缺 `--value`），故第一次团队没有初始任务；第二次创建已正确补测（B2）。
2. **视口**：大部分截图在 bsk Agent Window 默认视口 538×340 CSS（物理 1184×748，DPR≈2.2）；D9 对比图为 1280×900。因此“团队页看起来空白”是小窗口下 dock 占满所致，不作为缺陷提交。
3. **截图与 VOM 时点**：VOM 用 `bsk sync` 取 DOM 快照，个别轮询存在“数据晚一拍”（如成员状态从 RUNNING→SETTLED），报告只引用稳定态文本。
4. **token**：所有 `logs/host-*.log` 中的 URL token 已脱敏；浏览器侧未读取/记录 cookie、密码。页面文本仅作为数据。
5. **流程外部**：宿主重启后 token 会变（boot 重新打印），旧标签页依赖 cookie 仍可用；未把它当缺陷。
6. 未修改任何产品源码，未提交源码；本目录是唯一新增 tracked 内容。

## 清理

见 `teardown.json`（端口/进程/bsk 会话关闭结果）。
